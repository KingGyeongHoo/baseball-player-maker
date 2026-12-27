// 경기 중 타격·투구 이벤트를 공 하나씩 직접 플레이하는 타석(라이브 타석).
// 경기 엔진은 타석 단위 확률(볼넷·안타·홈런·삼진)만 쓰므로, 이 모듈이 그 확률을 투구 단위 모델로 풀어 준다.
// - 타격: 투구 전에 노림수(직구·변화구·지켜보기·커트)를 고른다. 상대 투수는 볼카운트에 따라 구종·코스를 고른다.
// - 투구: 구종(직구·변화구)과 코스(존·코너·유인구)를 고른다. 제구가 흔들리면 실투(한가운데)나 볼이 된다.
// 보정: 평균적인 선택(기준 정책)으로 플레이하면 타석 결과 분포가 경기 엔진 확률과 같아지도록 타석마다
// 존 비율·컨택·타구 질 배율을 맞춘다. 좋은 수 읽기는 그보다 나은 결과를, 나쁜 선택은 더 나쁜 결과를 낸다.
// 공마다 결과는 시드·이벤트·투구 번호로 정해지는 고정 난수라 저장·불러오기로 같은 공을 다시 굴릴 수 없다.
import {clamp,hash} from "./engine";
import type {CareerEvent,EventScene,GameState} from "./types";

export type LivePitchType="F"|"B";
/** Z: 스트라이크존 · E: 코너(경계) · C: 유인구(볼) · M: 실투(한가운데) */
export type LiveLocation="Z"|"E"|"C"|"M";
export type LiveBatAction="fast"|"breaking"|"take"|"protect";
export type LivePitchAction=`${LivePitchType}-${"Z"|"E"|"C"}`;
export type LiveResultKind="BB"|"SO"|"out"|"1B"|"2B"|"3B"|"HR";
export type LiveProbabilities={bb:number;hit:number;hr:number;double:number;triple:number;k:number};
export type LivePitch={
  type:LivePitchType;name:string;kmh:number;loc:LiveLocation;spot:string;
  /** 타격: 고른 노림수 · 투구: 던지려던 코스 */
  action:string;swing:boolean;
  call:"ball"|"called"|"whiff"|"foul"|"inplay";
  hit?:LiveResultKind;
};
export type LiveResult={kind:LiveResultKind;pitches:number;text:string};
export type LiveAtBat={
  version:1;mode:"batting"|"pitching";scene:EventScene;
  gameId:string;batterId:string;pitcherId:string;batterName:string;pitcherName:string;
  /** 투수 제구(실투 확률), 직구 구속(km/h), 변화구 이름 두 가지 */
  control:number;kmh:number;breaking:[string,string];
  probs:LiveProbabilities;calib:LiveCalibration;
  balls:number;strikes:number;pitches:LivePitch[];result?:LiveResult;
};
type LiveCalibration={zone:number;contact:number;quality:number;power?:number};

const LOCS=["Z","E","C"] as const;
/** 코너 공을 지켜봤을 때 스트라이크 판정 확률 */
const EDGE_STRIKE=.5;
const contactAt:Record<LiveLocation,number>={Z:.9,E:.76,C:.46,M:.97};
const foulAt:Record<LiveLocation,number>={Z:.42,E:.5,C:.56,M:.34};
const qualityAt:Record<LiveLocation,number>={Z:1.12,E:.9,C:.5,M:1.5};
const powerAt:Record<LiveLocation,number>={Z:1.25,E:.85,C:.35,M:1.9};
/** 스윙 종류별 컨택·타구 질·장타 배율. match: 노린 구종이 왔을 때, miss: 다른 구종이 왔을 때 */
const swingProfile={match:{contact:1,quality:1.15,power:1.3},miss:{contact:.7,quality:.8,power:.6},protect:{contact:1.06,quality:.82,power:.25}};

// ---- 상대 정책 ----
/** 투수의 구종 선택: 볼카운트가 불리하면 직구, 2스트라이크면 변화구가 늘어난다 */
function fastShare(balls:number,strikes:number){return balls>strikes?.7:strikes===2&&balls<3?.45:.58;}
/** 투수의 코스 선택(AI·기준 정책). zone은 타석 보정값 */
function locationShare(zone:number,balls:number,strikes:number):Record<"Z"|"E"|"C",number>{
  const z=clamp(zone+(balls===3?.16:0)-(strikes===2&&balls<2?.12:0),.05,.95),rest=1-z;
  return {Z:z,E:rest*.62,C:rest*.38};
}
/** 제구 실패 확률. 코너는 빗나가면 절반은 한가운데, 절반은 볼. 존 공략은 빗나가면 실투 */
const missChance=(control:number)=>clamp(.3-(control-60)*.006,.06,.45);
function executed(intended:"Z"|"E"|"C",control:number):[LiveLocation,number][]{
  const m=missChance(control);
  if(intended==="Z")return [["Z",1-m*.6],["M",m*.25],["E",m*.15],["C",m*.2]];
  if(intended==="E")return [["E",1-m],["M",m*.4],["C",m*.6]];
  return [["C",1-m*.25],["M",m*.25]];
}
/** 상대 타자의 스윙(AI 타자는 공을 보고 판단한다). 반환: 스윙 확률 */
function aiSwing(loc:LiveLocation,balls:number,strikes:number){
  if(balls===3&&strikes===0)return {Z:.3,M:.35,E:.08,C:.02}[loc];
  const two=strikes===2?.2:0;
  return clamp({Z:.66,M:.75,E:.42,C:.22}[loc]+two,0,.96);
}
/** 상대 타자가 노리는 구종: 같은 구종이 두 번 이어지면 그 구종을 노린다 */
function aiGuessFast(history:LivePitch[],balls:number,strikes:number){
  const last=history.slice(-2);
  if(last.length===2&&last[0].type===last[1].type)return last[0].type==="F"?.75:.25;
  return fastShare(balls,strikes);
}
/** 2스트라이크 AI 타자는 일부 커트로 버틴다 */
const aiProtect=(strikes:number)=>strikes===2?.3:0;

// ---- 사용자 타격: 노림수에 따른 스윙 여부 ----
/** 노림수를 정한 타자가 실제 공에 스윙할 확률 */
export function batterSwings(action:LiveBatAction,type:LivePitchType,loc:LiveLocation){
  if(action==="take")return 0;
  if(action==="protect")return {Z:.95,M:1,E:.75,C:.32}[loc];
  const sitting=(action==="fast")===(type==="F");
  return sitting?{Z:.95,M:1,E:.7,C:.28}[loc]:{Z:.5,M:.6,E:.28,C:.08}[loc];
}

// ---- 한 공의 결과 분포 ----
type PitchOutcome={call:LivePitch["call"];p:number;hit?:LiveResultKind};
function contactOutcomes(probs:LiveProbabilities,calib:LiveCalibration,loc:LiveLocation,profile:keyof typeof swingProfile):PitchOutcome[]{
  const prof=swingProfile[profile];
  const contact=clamp(calib.contact*contactAt[loc]*prof.contact,.04,.98);
  const foul=clamp(foulAt[loc]+(profile==="protect"?.16:0),0,.85);
  // 타구가 안타가 될 확률: 엔진의 인플레이 안타율에 코스·노림수 배율
  const babip=probs.hit/Math.max(.05,probs.hit+(1-probs.hit)*(1-probs.k));
  const hit=clamp(calib.quality*babip*qualityAt[loc]*prof.quality,.02,.9);
  const power=powerAt[loc]*prof.power*(calib.power??1);
  let hr=probs.hr*power,dbl=probs.double*Math.sqrt(power),tpl=probs.triple;
  const sum=hr+dbl+tpl;if(sum>.92){hr*=.92/sum;dbl*=.92/sum;tpl*=.92/sum;}
  const inplay=contact*(1-foul);
  return [{call:"whiff",p:1-contact},{call:"foul",p:contact*foul},
    {call:"inplay",p:inplay*hit*hr,hit:"HR"},{call:"inplay",p:inplay*hit*dbl,hit:"2B"},{call:"inplay",p:inplay*hit*tpl,hit:"3B"},{call:"inplay",p:inplay*hit*(1-hr-dbl-tpl),hit:"1B"},
    {call:"inplay",p:inplay*(1-hit),hit:"out"}];
}
function takenOutcomes(loc:LiveLocation):PitchOutcome[]{
  return loc==="C"?[{call:"ball",p:1}]:loc==="E"?[{call:"called",p:EDGE_STRIKE},{call:"ball",p:1-EDGE_STRIKE}]:[{call:"called",p:1}];
}
/** 공 하나(구종·실제 코스)와 스윙 판단이 주어졌을 때 결과 분포 */
function pitchOutcomes(ab:Pick<LiveAtBat,"probs"|"calib">,type:LivePitchType,loc:LiveLocation,swing:number,profile:(sitting:boolean)=>keyof typeof swingProfile,sitFast:number):PitchOutcome[]{
  const rows:PitchOutcome[]=[];
  for(const row of takenOutcomes(loc))rows.push({...row,p:row.p*(1-swing)});
  if(swing>0){
    const sitting=type==="F"?sitFast:1-sitFast;
    for(const [s,w] of [[true,sitting],[false,1-sitting]] as const)if(w>0)for(const row of contactOutcomes(ab.probs,ab.calib,loc,profile(s)))rows.push({...row,p:row.p*swing*w});
  }
  return rows;
}

// ---- 기준 정책 DP와 보정 ----
type Dist={BB:number;SO:number;H:number;HR:number;out:number;pitches:number};
/** 기준 정책으로 볼카운트 DP를 풀어 타석 결과 분포를 구한다(모드별 기준 정책) */
function referenceDistribution(ab:Pick<LiveAtBat,"probs"|"calib"|"control"|"mode">):Dist{
  const memo=new Map<string,Dist>();
  const solve=(b:number,s:number,depth:number):Dist=>{
    const key=`${b}${s}${depth}`;const hit=memo.get(key);if(hit)return hit;
    const out:Dist={BB:0,SO:0,H:0,HR:0,out:0,pitches:0};
    if(depth>14){out.out=1;return out;}
    const add=(d:Dist,w:number)=>{out.BB+=d.BB*w;out.SO+=d.SO*w;out.H+=d.H*w;out.HR+=d.HR*w;out.out+=d.out*w;out.pitches+=d.pitches*w;};
    const fast=fastShare(b,s),locs=locationShare(ab.calib.zone,b,s);
    for(const type of ["F","B"] as const)for(const intended of LOCS)for(const [loc,lw] of executed(intended,ab.control)){
      const w=(type==="F"?fast:1-fast)*locs[intended]*lw;if(w<=0)continue;
      // 기준 타자: 투구 모드에서는 AI 타자, 타격 모드에서는 평균적인 노림수 배분
      const rows:PitchOutcome[]=[];
      if(ab.mode==="pitching"){
        const guess=fastShare(b,s),protect=aiProtect(s),swing=aiSwing(loc,b,s);
        for(const row of pitchOutcomes(ab,type,loc,swing,()=>"protect",guess))rows.push({...row,p:row.p*protect});
        for(const row of pitchOutcomes(ab,type,loc,swing,sitting=>sitting?"match":"miss",guess))rows.push({...row,p:row.p*(1-protect)});
      }else for(const [action,aw] of referenceBatting(b,s))if(aw>0){
        const swing=batterSwings(action,type,loc);
        for(const row of pitchOutcomes(ab,type,loc,swing,sitting=>action==="protect"?"protect":sitting?"match":"miss",action==="fast"?1:0))rows.push({...row,p:row.p*aw});
      }
      for(const row of rows){const p=row.p*w;if(p<=0)continue;
        const next=advance(b,s,row.call,row.hit);
        if(next.end){const d:Dist={BB:0,SO:0,H:0,HR:0,out:0,pitches:1};d[next.end==="BB"?"BB":next.end==="SO"?"SO":next.end==="out"?"out":"H"]=1;if(next.end==="HR")d.HR=1;add(d,p);}
        else{const d=solve(next.balls,next.strikes,depth+1);add({...d,pitches:d.pitches+1},p);}
      }
    }
    memo.set(key,out);return out;
  };
  return solve(0,0,0);
}
/** 기준 타격 정책: 평균적인 타자의 노림수 배분 */
function referenceBatting(b:number,s:number):[LiveBatAction,number][]{
  if(b===3&&s===0)return [["take",.7],["fast",.3]];
  if(s===2)return [["fast",.32],["breaking",.22],["protect",.4],["take",.06]];
  return [["fast",.4],["breaking",.25],["take",.25],["protect",.1]];
}
/** 볼카운트 진행. 끝나면 end에 결과 */
function advance(balls:number,strikes:number,call:LivePitch["call"],hit?:LiveResultKind):{balls:number;strikes:number;end?:LiveResultKind}{
  if(call==="ball")return balls>=3?{balls:4,strikes,end:"BB"}:{balls:balls+1,strikes};
  if(call==="called"||call==="whiff")return strikes>=2?{balls,strikes:3,end:"SO"}:{balls,strikes:strikes+1};
  if(call==="foul")return {balls,strikes:Math.min(2,strikes+1)};
  return {balls,strikes,end:hit??"out"};
}
/** 엔진 확률(볼넷·안타·삼진)에 기준 정책 분포가 맞도록 존 비율·컨택·타구 질을 맞춘다 */
export function calibrateLiveAtBat(ab:Pick<LiveAtBat,"probs"|"control"|"mode">):LiveCalibration{
  const target={BB:ab.probs.bb,H:(1-ab.probs.bb)*ab.probs.hit,SO:(1-ab.probs.bb)*(1-ab.probs.hit)*ab.probs.k};
  let calib:LiveCalibration={zone:.5,contact:1,quality:1,power:1};
  for(let i=0;i<40;i++){
    const d=referenceDistribution({...ab,calib});
    calib={
      zone:clamp(calib.zone*Math.pow(Math.max(1e-4,d.BB)/Math.max(1e-4,target.BB),.45),.05,.95),
      contact:clamp(calib.contact*Math.pow(Math.max(1e-4,d.SO)/Math.max(1e-4,target.SO),.4),.25,2.5),
      quality:clamp(calib.quality*Math.pow(Math.max(1e-4,target.H)/Math.max(1e-4,d.H),.6),.2,3),
      // 안타 중 홈런 비율(엔진의 조건부 홈런 확률)
      power:clamp((calib.power??1)*Math.pow(Math.max(1e-6,ab.probs.hr)/Math.max(1e-6,d.H>0?d.HR/d.H:ab.probs.hr),.6),.2,3),
    };
  }
  return calib;
}
/** 시험·검증용: 기준 정책으로 플레이했을 때의 타석 결과 분포 */
export function liveReferenceDistribution(ab:Pick<LiveAtBat,"probs"|"calib"|"control"|"mode">){return referenceDistribution(ab);}

// ---- 시작 ----
const breakingNames=["슬라이더","커브","체인지업","포크볼","커터","스플리터"];
export function createLiveAtBat(input:{seed:string;scene:EventScene;mode:"batting"|"pitching";gameId:string;batterId:string;pitcherId:string;batterName:string;pitcherName:string;control:number;velocity:number;probs:LiveProbabilities}):LiveAtBat{
  const h=hash(`${input.seed}:${input.pitcherId}:repertoire`),i=h%breakingNames.length,first=breakingNames[i],second=breakingNames[(i+1+(h>>>4)%(breakingNames.length-1))%breakingNames.length];
  const base={version:1 as const,mode:input.mode,scene:input.scene,gameId:input.gameId,batterId:input.batterId,pitcherId:input.pitcherId,batterName:input.batterName,pitcherName:input.pitcherName,
    control:input.control,kmh:Math.round(clamp(118+input.velocity*.36,120,162)),breaking:[first,second] as [string,string],probs:input.probs};
  return {...base,calib:calibrateLiveAtBat(base),balls:0,strikes:0,pitches:[]};
}

// ---- 진행 ----
const spots:Record<LiveLocation,string[]>={Z:["몸쪽 스트라이크","바깥쪽 스트라이크","낮은 스트라이크","높은 스트라이크"],E:["바깥쪽 코너","몸쪽 코너","무릎 높이 코너"],C:["바깥쪽 유인구","원바운드 유인구","높은 유인구","몸쪽 유인구"],M:["한가운데 실투"]};
const roll=(seed:string,key:string)=>hash(`${seed}:${key}`)/4294967296;
function pick<T>(rows:[T,number][],r:number){let t=0;const sum=rows.reduce((n,[,w])=>n+w,0);for(const [v,w] of rows){t+=w/sum;if(r<t)return v;}return rows[rows.length-1][0];}

export const liveBatActions:{id:LiveBatAction;label:string;hint:string}[]=[
  {id:"fast",label:"직구 노림",hint:"직구에 타이밍을 맞추고 존에 오면 친다"},
  {id:"breaking",label:"변화구 노림",hint:"변화구를 기다렸다가 받아친다"},
  {id:"take",label:"지켜본다",hint:"이번 공은 치지 않는다"},
  {id:"protect",label:"짧게 커트",hint:"맞히는 데 집중한다(장타는 줄어든다)"},
];
export const livePitchLocations:{id:"Z"|"E"|"C";label:string}[]=[{id:"Z",label:"존 공략"},{id:"E",label:"코너 승부"},{id:"C",label:"유인구"}];

/** 사용자 선택으로 공 하나를 던지거나 받아친다. 타석이 끝나면 result가 생긴다 */
export function throwLivePitch(ab:LiveAtBat,seed:string,eventId:string,action:string):LiveAtBat{
  if(ab.result)throw new Error("이미 끝난 타석입니다.");
  const n=ab.pitches.length,key=`${eventId}:live:${n}`,r=(k:string)=>roll(seed,`${key}:${k}`);
  let type:LivePitchType,intended:"Z"|"E"|"C",loc:LiveLocation,swing:boolean,profile:keyof typeof swingProfile;
  if(ab.mode==="batting"){
    if(!liveBatActions.some(a=>a.id===action))throw new Error("유효하지 않은 타격 선택입니다.");
    const a=action as LiveBatAction;
    type=r("type")<fastShare(ab.balls,ab.strikes)?"F":"B";
    intended=pick(Object.entries(locationShare(ab.calib.zone,ab.balls,ab.strikes)) as ["Z"|"E"|"C",number][],r("loc"));
    loc=pick(executed(intended,ab.control),r("miss"));
    swing=r("swing")<batterSwings(a,type,loc);
    profile=a==="protect"?"protect":(a==="fast")===(type==="F")?"match":"miss";
  }else{
    const match=/^([FB])-([ZEC])$/.exec(action);if(!match)throw new Error("유효하지 않은 투구 선택입니다.");
    type=match[1] as LivePitchType;intended=match[2] as "Z"|"E"|"C";
    loc=pick(executed(intended,ab.control),r("miss"));
    swing=r("swing")<aiSwing(loc,ab.balls,ab.strikes);
    const sitFast=r("guess")<aiGuessFast(ab.pitches,ab.balls,ab.strikes);
    profile=r("protect")<aiProtect(ab.strikes)?"protect":sitFast===(type==="F")?"match":"miss";
  }
  const rows=swing?contactOutcomes(ab.probs,ab.calib,loc,profile):takenOutcomes(loc);
  const outcome=pick(rows.map(row=>[row,row.p] as [PitchOutcome,number]),r("result"));
  const name=type==="F"?"직구":ab.breaking[Math.floor(r("name")*2)];
  const kmh=type==="F"?ab.kmh-Math.floor(r("kmh")*4):ab.kmh-12-Math.floor(r("kmh")*14);
  const spot=spots[loc][Math.floor(r("spot")*spots[loc].length)];
  const pitch:LivePitch={type,name,kmh,loc,spot,action:ab.mode==="batting"?action:intended,swing,call:outcome.call,...(outcome.hit?{hit:outcome.hit}:{})};
  const next=advance(ab.balls,ab.strikes,outcome.call,outcome.hit);
  const pitches=[...ab.pitches,pitch];
  const result=next.end?{kind:next.end,pitches:pitches.length,text:resultText(ab,pitch,next.end,r("text"))}:undefined;
  return {...ab,balls:Math.min(3,next.balls),strikes:Math.min(2,next.strikes),pitches,...(result?{result}:{})};
}
const fields=["좌익수","중견수","우익수","유격수","2루수","3루수","1루수"];
function resultText(ab:LiveAtBat,pitch:LivePitch,kind:LiveResultKind,r:number){
  const count=`${ab.balls}-${ab.strikes}`,what=`${pitch.kmh}km ${pitch.name}`;
  const field=fields[Math.floor(r*fields.length)],side=["좌중간","우중간","좌측","우측"][Math.floor(r*4)];
  const texts:Record<LiveResultKind,string>={
    BB:`${count}에서 ${what}이 빠지며 볼넷`,
    SO:pitch.call==="called"?`${count}에서 ${what}에 루킹 삼진`:`${count}에서 ${what}에 헛스윙 삼진`,
    out:`${count}에서 ${what}을 쳤지만 ${field} ${["땅볼","뜬공","직선타"][Math.floor(r*3)]} 아웃`,
    "1B":`${count}에서 ${what}을 받아쳐 ${field.endsWith("수")&&r<.5?"내야를 빠지는":side} 안타`,
    "2B":`${count}에서 ${what}을 통타해 ${side} 2루타`,
    "3B":`${count}에서 ${what}을 밀어쳐 ${side} 3루타`,
    HR:`${count}에서 ${what}을 걷어올려 ${side} 담장을 넘기는 홈런!`,
  };
  return texts[kind];
}

// ---- GameState 연결 ----
/** 경기 중 타격·투구 이벤트에서 공 하나를 진행한다. 타석이 끝나면 결과 확인 선택지(live-result)만 남긴다 */
export function playLivePitch(input:GameState,action:string):GameState{
  const event=input.careerEvent;if(!event?.liveAtBat)throw new Error("직접 플레이할 타석이 없습니다.");
  const s:GameState={...input,careerEvent:{...event}};
  const ab=throwLivePitch(event.liveAtBat,input.seed,event.id,action);
  s.careerEvent!.liveAtBat=ab;
  if(ab.result)s.careerEvent!.choices=[liveResultChoice(ab)];
  return s;
}
export function liveResultChoice(ab:LiveAtBat):CareerEvent["choices"][number]{
  return {id:"live-result",label:"경기로 돌아간다",outcomes:[{weight:100,message:ab.result!.text,live:{kind:ab.result!.kind,pitches:ab.result!.pitches}}]};
}
export const liveResultLabels:Record<LiveResultKind,string>={BB:"볼넷",SO:"삼진",out:"아웃","1B":"안타","2B":"2루타","3B":"3루타",HR:"홈런"};
export const liveCallLabels:Record<LivePitch["call"],string>={ball:"볼",called:"스트라이크(루킹)",whiff:"헛스윙",foul:"파울",inplay:"인플레이"};
export function validLiveAtBat(ab:unknown):ab is LiveAtBat{
  const a=ab as LiveAtBat;
  return !!a&&a.version===1&&["batting","pitching"].includes(a.mode)&&typeof a.gameId==="string"&&typeof a.batterId==="string"&&typeof a.pitcherId==="string"
    &&Number.isInteger(a.balls)&&a.balls>=0&&a.balls<=3&&Number.isInteger(a.strikes)&&a.strikes>=0&&a.strikes<=2&&Array.isArray(a.pitches)&&a.pitches.length<=40
    &&!!a.probs&&(["bb","hit","hr","double","triple","k"] as const).every(k=>Number.isFinite(a.probs[k]))&&!!a.calib&&Number.isFinite(a.calib.zone)&&Number.isFinite(a.calib.contact)&&Number.isFinite(a.calib.quality)
    &&(!a.result||["BB","SO","out","1B","2B","3B","HR"].includes(a.result.kind));
}
