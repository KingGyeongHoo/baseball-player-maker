// 경기 중 타격·투구 이벤트를 3D로 직접 플레이하는 타석(라이브 타석).
// - 타격: 날아오는 공에 배트 커서를 맞추고 타이밍에 맞춰 스윙한다.
// - 투구: 구종과 코스를 고르고 릴리스 타이밍을 맞춰 던진다. 상대 타자는 공을 보고 판단한다.
// 안타·아웃은 확률표가 아니라 live-physics.ts의 충돌·타구 비행·수비 계산으로 정한다.
// 상대의 선택과 흔들림은 시드·이벤트·투구 번호로 고정된 난수라, 저장·불러오기로 다시 굴릴 수 없다.
import {clamp,hash} from "./engine";
import {hitBall,pitchShapes,resolveBattedBall,directionName} from "./live-physics";
import type {BattedBall,BatSkill,LivePlay,Side,SwingType} from "./live-physics";
import type {CareerEvent,EventScene,GameState} from "./types";

export type LivePitchType="F"|"B";
export type LiveResultKind="BB"|"SO"|"out"|"1B"|"2B"|"3B"|"HR";
export type LiveProbabilities={bb:number;hit:number;hr:number;double:number;triple:number;k:number};
export type LivePitch={
  type:LivePitchType;name:string;kmh:number;
  /** 홈플레이트를 지난 위치(존 좌표: -1~1이 스트라이크존, 포수 시점, y는 아래가 +) */
  x:number;y:number;spot:string;
  swing?:{type:SwingType;timing:number;x:number;y:number};
  /** 투구 모드: 겨냥한 곳과 릴리스 오차(-1~1) */
  aim?:{x:number;y:number;release:number};
  call:"ball"|"called"|"whiff"|"foul"|"inplay";
  batted?:BattedBall;hit?:LiveResultKind;
};
export type LiveResult={kind:LiveResultKind;pitches:number;text:string};
export type LiveAbility=BatSkill&{speed:number;defense:number;control:number};
export type LiveAtBat={
  version:2;mode:"batting"|"pitching";scene:EventScene;
  gameId:string;batterId:string;pitcherId:string;batterName:string;pitcherName:string;
  /** 유니폼에 새길 등번호 */batterNumber?:number;pitcherNumber?:number;
  bats:Side;throws:Side;ability:LiveAbility;
  /** 직구 최고 구속(km/h)과 변화구 이름 */
  kmh:number;breaking:string[];
  probs:LiveProbabilities;
  balls:number;strikes:number;pitches:LivePitch[];result?:LiveResult;
};
/** 상대 투수가 던질 공 */
export type LivePlan={type:LivePitchType;name:string;kmh:number;x:number;y:number};
export type LiveSwingInput={swing:false}|{swing:true;type:SwingType;timing:number;x:number;y:number};
export type LiveThrowInput={pitch:number;x:number;y:number;release:number};
export type LiveMove=LiveSwingInput|LiveThrowInput;

const roll=(seed:string,key:string)=>hash(`${seed}:${key}`)/4294967296;
type Rand=(key:string)=>number;
const randFor=(ab:LiveAtBat,seed:string,eventId:string):Rand=>{const key=`${eventId}:live3d:${ab.pitches.length}`;return k=>roll(seed,`${key}:${k}`);};
/** 고정 난수로 만든 표준정규 근사값 */
const normal=(r:Rand,k:string)=>Math.sqrt(-2*Math.log(Math.max(1e-6,r(k+":a"))))*Math.cos(2*Math.PI*r(k+":b"));
const round=(n:number,d=3)=>+n.toFixed(d);
const finite=(n:unknown,lim:number)=>typeof n==="number"&&Number.isFinite(n)?clamp(n,-lim,lim):0;

// ---- 시작 ----
const breakingNames=Object.keys(pitchShapes).filter(name=>name!=="직구");
export function createLiveAtBat(input:{seed:string;scene:EventScene;mode:"batting"|"pitching";gameId:string;batterId:string;pitcherId:string;batterName:string;pitcherName:string;
  batterNumber?:number;pitcherNumber?:number;bats?:Side|"B";throws?:Side;contact:number;power:number;speed:number;defense:number;control:number;velocity:number;movement:number;probs:LiveProbabilities}):LiveAtBat{
  // 구종은 투수마다 고정: 변화구 세 가지
  const pool=[...breakingNames],breaking:string[]=[];let h=hash(`${input.seed}:${input.pitcherId}:repertoire`);
  while(breaking.length<3){breaking.push(pool.splice(h%pool.length,1)[0]);h=Math.floor(h/7)+13;}
  const throws=input.throws??"R",bats=input.bats==="B"?(throws==="R"?"L":"R"):input.bats??"R";
  return {version:2,mode:input.mode,scene:input.scene,gameId:input.gameId,batterId:input.batterId,pitcherId:input.pitcherId,batterName:input.batterName,pitcherName:input.pitcherName,
    ...(input.batterNumber!==undefined?{batterNumber:input.batterNumber}:{}),...(input.pitcherNumber!==undefined?{pitcherNumber:input.pitcherNumber}:{}),bats,throws,ability:{contact:round(input.contact-(input.movement-50)*.25,1),power:round(input.power,1),speed:round(input.speed,1),defense:round(input.defense,1),control:round(input.control,1)},
    kmh:Math.round(clamp(120+input.velocity*.34,122,162)),breaking,probs:input.probs,balls:0,strikes:0,pitches:[]};
}
export const liveRepertoire=(ab:Pick<LiveAtBat,"breaking">)=>["직구",...ab.breaking];
const pitchSpeed=(ab:LiveAtBat,name:string,r:Rand)=>Math.round(ab.kmh-(pitchShapes[name]?.slower??12)-r("kmh")*4);

// ---- 코스 이름과 판정 ----
/** 지켜봤을 때 스트라이크인가. 공이 존에 걸치기만 해도 스트라이크 */
export const liveIsStrike=(x:number,y:number)=>Math.abs(x)<=1.14&&Math.abs(y)<=1.12;
export function liveSpotName(x:number,y:number,bats:Side="R"){
  const edge=Math.max(Math.abs(x),Math.abs(y)),inside=bats==="R"?x<0:x>0;
  if(edge<.34)return "한가운데";
  if(edge>2.1)return "크게 빠진 공";
  const where=[y<-.4?"높은":y>.4?"낮은":"",Math.abs(x)>.4?(inside?"몸쪽":"바깥쪽"):""].filter(Boolean).join(" ")||"가운데";
  return `${where} ${edge<.8?"스트라이크":liveIsStrike(x,y)?"꽉 찬 공":"볼"}`;
}

// ---- 상대 투수(타격 모드) ----
function fastShare(balls:number,strikes:number){return balls>strikes?.68:strikes===2&&balls<3?.42:.56;}
/** 다음에 상대 투수가 던질 공. 화면이 이 공을 그대로 날려 보낸다 */
export function liveNextPitch(ab:LiveAtBat,seed:string,eventId:string):LivePlan{
  const r=randFor(ab,seed,eventId),{balls,strikes}=ab,type:LivePitchType=r("type")<fastShare(balls,strikes)?"F":"B";
  const name=type==="F"?"직구":ab.breaking[Math.floor(r("name")*ab.breaking.length)];
  // 볼넷이 잦은 투수일수록 존에 덜 들어온다
  const zone=clamp(.6-(ab.probs.bb-.08)*1.6+(balls===3?.16:balls===2?.06:0)-(strikes===2&&balls<2?.16:0),.3,.85);
  const side=r("side")<.5?-1:1,scatter=clamp(.3-(ab.ability.control-40)*.003,.1,.42);
  let x:number,y:number;
  if(r("zone")<zone){x=(r("x")*2-1)*.85;y=(r("y")*2-1)*.85;}
  // 유인구: 변화구는 낮게, 직구는 높거나 옆으로
  else if(type==="B"&&r("low")<.62){x=(r("x")*2-1)*1.05;y=1.3+r("y")*.6;}
  else if(r("axis")<.55){x=side*(1.3+r("x")*.55);y=(r("y")*2-1)*1.05;}
  else{x=(r("x")*2-1)*1.05;y=(type==="F"?-1:side)*(1.3+r("y")*.5);}
  return {type,name,kmh:pitchSpeed(ab,name,r),x:round(clamp(x+normal(r,"sx")*scatter,-2.6,2.6)),y:round(clamp(y+normal(r,"sy")*scatter,-2.6,2.4))};
}

// ---- 투구 제구(투구 모드) ----
/** 릴리스가 완벽해도 남는 흔들림(존 좌표) */
export const liveScatter=(control:number)=>round(clamp(.36-(control-40)*.004,.1,.5));
/** 겨냥한 곳과 릴리스 오차(-1 빠름 ~ 1 늦음)로 실제 위치를 정한다. 빨리 놓으면 높게, 늦으면 낮게 빠진다 */
export function liveThrowSpot(ab:LiveAtBat,seed:string,eventId:string,input:LiveThrowInput){
  const r=randFor(ab,seed,eventId),release=finite(input.release,1),off=Math.max(0,Math.abs(release)-.1);
  const scatter=liveScatter(ab.ability.control)*(.45+1.5*off);
  return {x:round(clamp(finite(input.x,2.6)+normal(r,"sx")*scatter,-3,3)),y:round(clamp(finite(input.y,2.6)+normal(r,"sy")*scatter+Math.sign(release)*off*1.25,-3,2.6)),release};
}

// ---- 상대 타자(투구 모드) ----
/** 상대 타자의 스윙. 좋은 타자일수록 유인구를 참고 오차가 작다 */
export function liveBatterSwing(ab:LiveAtBat,pitch:LivePlan,release:number,r:Rand):Extract<LiveSwingInput,{swing:true}>|null{
  const {balls,strikes}=ab,edge=Math.max(Math.abs(pitch.x)/1.14,Math.abs(pitch.y)/1.12),{hit,k,bb}=ab.probs;
  const eye=clamp((bb-.08)*2.2,-.1,.16),two=strikes===2?.17:0;
  let swing=edge<.45?.74:edge<=1?.6:edge<1.35?.4-eye:edge<1.75?.2-eye:.03;
  if(pitch.type==="B"&&edge>1&&edge<1.75)swing+=.07;
  if(balls===3&&strikes===0)swing*=.25;else if(edge<1.75)swing+=two;
  if(r("swing")>=clamp(swing,.005,.96))return null;
  // 구종 읽기: 같은 구종이 이어지면 맞히기 쉽고, 구속·움직임이 바뀌면 흔들린다
  const last=ab.pitches[ab.pitches.length-1],before=ab.pitches[ab.pitches.length-2];
  let off=pitch.type==="F"?.94:1.08;
  if(last?.name===pitch.name)off*=before?.name===pitch.name?.74:.87;else if(last&&Math.abs(last.kmh-pitch.kmh)>=9)off*=1.13;
  if(last&&Math.hypot(last.x-pitch.x,last.y-pitch.y)<.45)off*=.93;
  off*=edge<.36?.8:edge>1?1.32:edge>.72?1.12:1;
  off*=clamp(1+(k-.25)*.45-(hit-.25)*1.1,.75,1.3);
  if(Math.abs(release)<=.1)off*=1.06;
  const type:SwingType=strikes<2&&r("power")<clamp(.2+ab.probs.hr*1.5,.1,.55)?"power":"normal",window=100;
  return {swing:true,type,timing:Math.round(normal(r,"t")*.58*off*window),x:round(pitch.x+normal(r,"u")*.36*off),y:round(pitch.y+normal(r,"v")*.265*off)};
}

// ---- 한 공의 결과 ----
/** 볼카운트 진행. 끝나면 end에 결과 */
function advance(balls:number,strikes:number,call:LivePitch["call"],hit?:LiveResultKind):{balls:number;strikes:number;end?:LiveResultKind}{
  if(call==="ball")return balls>=3?{balls:3,strikes,end:"BB"}:{balls:balls+1,strikes};
  if(call==="called"||call==="whiff")return strikes>=2?{balls,strikes:2,end:"SO"}:{balls,strikes:strikes+1};
  if(call==="foul")return {balls,strikes:Math.min(2,strikes+1)};
  return {balls,strikes,end:hit??"out"};
}
/** 기록된 타구의 비행·수비를 다시 계산한다. 화면 재생과 판정이 같은 결과를 쓴다 */
export const livePlay=(ab:Pick<LiveAtBat,"bats"|"ability">,batted:BattedBall):LivePlay=>resolveBattedBall(batted,{bats:ab.bats,speed:ab.ability.speed,defense:ab.ability.defense});
function settle(ab:LiveAtBat,pitch:Omit<LivePitch,"call">,r:Rand):LiveAtBat{
  let call:LivePitch["call"],hit:LiveResultKind|undefined,batted:BattedBall|undefined,play:LivePlay|undefined;
  const s=pitch.swing;
  if(!s)call=liveIsStrike(pitch.x,pitch.y)?"called":"ball";
  else{
    const {ball}=hitBall({timing:s.timing,batX:s.x,batY:s.y,ballX:pitch.x,ballY:pitch.y,swing:s.type,skill:ab.ability,bats:ab.bats,kmh:pitch.kmh},r);
    if(!ball)call="whiff";
    else{
      batted={ev:round(ball.ev,1),la:round(ball.la,1),spray:round(ball.spray,1)};play=livePlay(ab,batted);
      if(play.kind==="foul")call="foul";else{call="inplay";hit=play.kind;}
    }
  }
  const done:LivePitch={...pitch,call,...(batted?{batted}:{}),...(hit?{hit}:{})},next=advance(ab.balls,ab.strikes,call,hit),pitches=[...ab.pitches,done];
  return {...ab,balls:next.balls,strikes:next.strikes,pitches,...(next.end?{result:{kind:next.end,pitches:pitches.length,text:resultText(ab,done,next.end,play)}}:{})};
}
/** 받침에 맞는 조사 */
const josa=(word:string,closed:string,open:string)=>word+((word.charCodeAt(word.length-1)-0xAC00)%28?closed:open);
function resultText(ab:LiveAtBat,pitch:LivePitch,kind:LiveResultKind,play?:LivePlay){
  const what=`${ab.balls}-${ab.strikes}에서 ${pitch.kmh}km ${pitch.name}`;
  if(kind==="BB")return `${josa(what,"이","가")} 빠지며 볼넷`;
  if(kind==="SO")return pitch.call==="called"?`${what}에 루킹 삼진`:`${what}에 헛스윙 삼진`;
  const b=pitch.batted!,distance=Math.round(play!.flight.landing.distance),way=directionName(b.spray);
  if(kind==="HR")return `${josa(what,"을","를")} 받아쳐 ${way} 담장을 넘기는 ${distance}m 홈런!`;
  if(kind==="out")return `${josa(what,"을","를")} 쳤지만 ${play!.fielder} ${play!.caught?(b.la<16?"직선타":"뜬공"):"땅볼"} 아웃`;
  return `${josa(what,"을","를")} 받아쳐 ${way} ${({"1B":"안타","2B":"2루타","3B":"3루타"} as Record<string,string>)[kind]}`;
}

/** 타격 모드: 날아온 공에 대한 스윙(또는 지켜보기)을 판정한다 */
export function swingLivePitch(ab:LiveAtBat,seed:string,eventId:string,input:LiveSwingInput):LiveAtBat{
  if(ab.result)throw new Error("이미 끝난 타석입니다.");
  if(ab.mode!=="batting")throw new Error("타격 차례가 아닙니다.");
  const plan=liveNextPitch(ab,seed,eventId);
  return settle(ab,{...plan,spot:liveSpotName(plan.x,plan.y,ab.bats),
    ...(input.swing?{swing:{type:input.type==="power"?"power" as const:"normal" as const,timing:Math.round(finite(input.timing,2000)),x:round(finite(input.x,4)),y:round(finite(input.y,4))}}:{})},randFor(ab,seed,eventId));
}
/** 투구 모드: 고른 구종을 겨냥한 곳으로 던진다 */
export function pitchLiveThrow(ab:LiveAtBat,seed:string,eventId:string,input:LiveThrowInput):LiveAtBat{
  if(ab.result)throw new Error("이미 끝난 타석입니다.");
  if(ab.mode!=="pitching")throw new Error("투구 차례가 아닙니다.");
  const name=liveRepertoire(ab)[input.pitch];if(!Number.isInteger(input.pitch)||!name)throw new Error("유효하지 않은 구종입니다.");
  const r=randFor(ab,seed,eventId),{x,y,release}=liveThrowSpot(ab,seed,eventId,input);
  const plan:LivePlan={type:input.pitch===0?"F":"B",name,kmh:pitchSpeed(ab,name,r)+(Math.abs(release)<=.1?2:0),x,y};
  const swing=liveBatterSwing(ab,plan,release,r);
  return settle(ab,{...plan,spot:liveSpotName(x,y,ab.bats),aim:{x:round(finite(input.x,2.6)),y:round(finite(input.y,2.6)),release:round(release)},
    ...(swing?{swing:{type:swing.type,timing:swing.timing,x:swing.x,y:swing.y}}:{})},r);
}
export const playLiveMove=(ab:LiveAtBat,seed:string,eventId:string,move:LiveMove)=>"pitch" in move?pitchLiveThrow(ab,seed,eventId,move):swingLivePitch(ab,seed,eventId,move);

// ---- GameState 연결 ----
/** 한 공을 GameState에 반영한다. 타석이 끝나면 결과 확인 선택지(live-result)만 남긴다 */
export function playLiveInput(input:GameState,move:LiveMove):GameState{
  const event=input.careerEvent;if(!event?.liveAtBat)throw new Error("직접 플레이할 타석이 없습니다.");
  const ab=playLiveMove(event.liveAtBat,input.seed,event.id,move);
  return {...input,careerEvent:{...event,liveAtBat:ab,...(ab.result?{choices:[liveResultChoice(ab)]}:{})}};
}
/** 아직 한 공도 던지지 않았으면 직접 플레이 대신 원래 선택지로 진행할 수 있다 */
export function skipLiveAtBat(input:GameState):GameState{
  const event=input.careerEvent;if(!event?.liveAtBat)return input;
  if(event.liveAtBat.pitches.length)throw new Error("이미 시작한 타석은 끝까지 직접 플레이해야 합니다.");
  const next={...event};delete next.liveAtBat;return {...input,careerEvent:next};
}
export function liveResultChoice(ab:LiveAtBat):CareerEvent["choices"][number]{
  return {id:"live-result",label:"경기로 돌아간다",outcomes:[{weight:100,message:ab.result!.text,live:{kind:ab.result!.kind,pitches:ab.result!.pitches}}]};
}
export const liveResultLabels:Record<LiveResultKind,string>={BB:"볼넷",SO:"삼진",out:"아웃","1B":"안타","2B":"2루타","3B":"3루타",HR:"홈런"};
export const liveCallLabels:Record<LivePitch["call"],string>={ball:"볼",called:"스트라이크",whiff:"헛스윙",foul:"파울",inplay:"인플레이"};
export function validLiveAtBat(ab:unknown):ab is LiveAtBat{
  const a=ab as LiveAtBat,num=(n:unknown)=>typeof n==="number"&&Number.isFinite(n);
  return !!a&&a.version===2&&["batting","pitching"].includes(a.mode)&&!!a.scene&&typeof a.gameId==="string"&&typeof a.batterId==="string"&&typeof a.pitcherId==="string"
    &&["R","L"].includes(a.bats)&&["R","L"].includes(a.throws)&&num(a.kmh)&&Array.isArray(a.breaking)&&a.breaking.length>0&&a.breaking.every(name=>name in pitchShapes)
    &&!!a.ability&&(["contact","power","speed","defense","control"] as const).every(k=>num(a.ability[k]))
    &&!!a.probs&&(["bb","hit","hr","double","triple","k"] as const).every(k=>num(a.probs[k]))
    &&Number.isInteger(a.balls)&&a.balls>=0&&a.balls<=3&&Number.isInteger(a.strikes)&&a.strikes>=0&&a.strikes<=2
    &&Array.isArray(a.pitches)&&a.pitches.length<=80&&a.pitches.every(p=>num(p.x)&&num(p.y)&&num(p.kmh)&&typeof p.name==="string"&&["ball","called","whiff","foul","inplay"].includes(p.call))
    &&(!a.result||a.result.kind in liveResultLabels);
}
