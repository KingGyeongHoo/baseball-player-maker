"use client";
// 경기 중 타격·투구 이벤트의 실시간 플레이 화면
// - 타격: 투수가 던진 공이 날아온다. 배트(노란 원)를 공이 들어올 곳에 두고, 공이 홈플레이트에 닿는 순간 클릭(스페이스)한다.
// - 투구: 구종을 고르고 존을 클릭해 조준한 뒤, 흔들리는 조준점이 원하는 곳에 왔을 때 클릭해 던진다.
import {useEffect,useRef,useState} from "react";
import type {LiveAtBat,LivePitch,LivePlan,LiveSwingInput,LiveThrowInput} from "../../lib/sim/live-at-bat";
import {liveAimWobble,liveBatRadius,liveBreaks,liveCallLabels,liveFlightMs,liveNextPitch,liveResultLabels,liveTimingWindow} from "../../lib/sim/live-at-bat";

export type LiveMove=LiveSwingInput|LiveThrowInput;
// 화면 좌표: 존 중심과 반폭·반높이(px). 존 좌표 -1~1이 스트라이크존
const W=320,H=300,CX=160,CY=200,HX=40,HY=50,RELEASE_Y=-2.5;
const px=(x:number)=>CX+x*HX,py=(y:number)=>CY+y*HY;
const WINDUP=650,AFTER=220,FEEDBACK=1200;

const dots=(count:number,max:number,kind:string)=>Array.from({length:max},(_,i)=><i key={i} className={`live-dot ${kind}${i<count?" on":""}`}/>);
function callText(p:LivePitch){return p.call==="inplay"?liveResultLabels[p.hit??"out"]:p.call==="called"?"스트라이크":liveCallLabels[p.call];}
function timingText(t:number){return Math.abs(t)<=25?"타이밍 완벽":t<0?`${-t}ms 빠름`:`${t}ms 늦음`;}
function intentText(p:LivePitch){
  if(p.action==="swing")return p.timing!==undefined?timingText(p.timing):"스윙";
  if(p.action==="take")return "지켜봄";
  if(p.action==="aim")return p.swing?"타자 스윙":"타자 지켜봄";
  return p.action;
}
/** 진행도 p(0~1)일 때 공의 위치·크기. 끝점이 실제 도착 위치이고 휘는 양은 후반에 몰린다 */
function ballAt(end:{x:number;y:number},name:string,p:number){
  const b=liveBreaks[name]??{x:0,y:0},late=Math.pow(p,2.6);
  const ex=end.x-b.x,ey=end.y-b.y;
  return {x:ex*p+b.x*late,y:RELEASE_Y+(ey-RELEASE_Y)*p+b.y*late,r:2.5+7*p*p};
}
function toZone(svg:SVGSVGElement,clientX:number,clientY:number){
  const box=svg.getBoundingClientRect();
  const sx=(clientX-box.left)/box.width*W,sy=(clientY-box.top)/box.height*H;
  return {x:(sx-CX)/HX,y:(sy-CY)/HY};
}
/** requestAnimationFrame으로 매 프레임 현재 시각을 갱신한다 */
function useFrame(active:boolean,onFrame:(t:number)=>boolean|void){
  const [now,setNow]=useState(0),cb=useRef(onFrame);
  useEffect(()=>{cb.current=onFrame;});
  useEffect(()=>{
    if(!active)return;
    let id=0;const tick=()=>{const t=performance.now();setNow(t);if(cb.current(t)===false)return;id=requestAnimationFrame(tick);};
    id=requestAnimationFrame(tick);return ()=>cancelAnimationFrame(id);
  },[active]);
  return now;
}

function Field({children,onMove,onDown,cursor}:{children:React.ReactNode;onMove:(z:{x:number;y:number})=>void;onDown:(z:{x:number;y:number})=>void;cursor:string}){
  const ref=useRef<SVGSVGElement>(null);
  return <svg ref={ref} className="live-field" viewBox={`0 0 ${W} ${H}`} style={{cursor}} role="application" aria-label="스트라이크존"
    onPointerMove={e=>ref.current&&onMove(toZone(ref.current,e.clientX,e.clientY))}
    onPointerDown={e=>{if(!ref.current)return;e.preventDefault();const z=toZone(ref.current,e.clientX,e.clientY);onMove(z);onDown(z);}}>
    <defs><linearGradient id="live-grass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1d3b2a"/><stop offset=".45" stopColor="#2f6b3f"/><stop offset="1" stopColor="#3d7d4b"/></linearGradient></defs>
    <rect width={W} height={H} fill="url(#live-grass)"/>
    <path d={`M${CX-70} ${H} L${CX-26} ${py(RELEASE_Y)+30} L${CX+26} ${py(RELEASE_Y)+30} L${CX+70} ${H} Z`} fill="#b98a5a" opacity=".4"/>
    <ellipse cx={CX} cy={py(RELEASE_Y)+14} rx={46} ry={11} fill="#b98a5a"/>
    <ellipse cx={CX} cy={py(RELEASE_Y)+12} rx={10} ry={3} fill="#e8dcc6"/>
    <g opacity=".85"><circle cx={CX} cy={py(RELEASE_Y)-8} r={5} fill="#d9d4c8"/><rect x={CX-6} y={py(RELEASE_Y)-3} width={12} height={15} rx={3} fill="#d9d4c8"/></g>
    <path d={`M${CX-34} ${H-26} h68 v8 l-34 14 l-34 -14 z`} fill="#f4f1ea" opacity=".9"/>
    <rect x={px(-1)} y={py(-1)} width={HX*2} height={HY*2} fill="rgba(255,255,255,.06)" stroke="rgba(255,255,255,.85)" strokeWidth="1.5"/>
    {[-1/3,1/3].map(t=><g key={t}><line x1={px(t)} x2={px(t)} y1={py(-1)} y2={py(1)} stroke="rgba(255,255,255,.22)"/><line x1={px(-1)} x2={px(1)} y1={py(t)} y2={py(t)} stroke="rgba(255,255,255,.22)"/></g>)}
    {children}
  </svg>;
}
const Ball=({x,y,r}:{x:number;y:number;r:number})=><circle cx={px(x)} cy={py(y)} r={r} fill="#fff" stroke="#c0392b" strokeWidth={r>5?1.2:0} pointerEvents="none"/>;

type Swing={timing:number;x:number;y:number};
function BattingPlay({ab,seed,eventId,disabled,onInput}:{ab:LiveAtBat;seed:string;eventId:string;disabled:boolean;onInput:(m:LiveMove)=>void}){
  const [phase,setPhase]=useState<"ready"|"windup"|"flight"|"feedback">("ready");
  const [bat,setBat]=useState({x:0,y:0});
  // 이번 공: 계획과 투구 시작 시각, 스윙 입력(한 공에 한 번)
  const [cur,setCur]=useState<{plan:LivePlan;start:number;swing?:Swing}|null>(null);
  const swingRef=useRef<Swing|null>(null),count=useRef(ab.pitches.length),radius=liveBatRadius(ab.probs);
  const active=phase==="windup"||phase==="flight";
  const now=useFrame(active,t=>{
    if(!cur)return false;
    if(phase==="windup"&&t-cur.start>=WINDUP)setPhase("flight");
    if(t-cur.start<WINDUP+cur.plan.flightMs+AFTER)return;
    const s=swingRef.current;setPhase("feedback");
    onInput(s?{swing:true,...s}:{swing:false});return false;
  });
  const begin=()=>{
    if(disabled||ab.result||phase!=="ready")return;
    swingRef.current=null;setCur({plan:liveNextPitch(ab,seed,eventId),start:performance.now()});setPhase("windup");
  };
  const doSwing=(z:{x:number;y:number})=>{
    if(phase!=="flight"||swingRef.current||!cur)return;
    const s={timing:Math.round(performance.now()-(cur.start+WINDUP+cur.plan.flightMs)),x:+z.x.toFixed(3),y:+z.y.toFixed(3)};
    swingRef.current=s;setCur({...cur,swing:s});
  };
  // 새 공이 기록되면 잠시 결과를 보여 주고 다음 공 준비. 처리에 실패해 기록이 늘지 않아도 멈추지 않는다
  useEffect(()=>{
    if(phase!=="feedback")return;
    const changed=ab.pitches.length!==count.current;count.current=ab.pitches.length;
    if(ab.result)return;
    const id=window.setTimeout(()=>setPhase("ready"),changed?FEEDBACK:2500);return ()=>clearTimeout(id);
  },[phase,ab.pitches.length,ab.result]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.code!=="Space"&&e.code!=="Enter")return;e.preventDefault();if(phase==="ready")begin();else doSwing(bat);};
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key);
  });

  const p=cur?.plan,elapsed=cur?now-cur.start:0,last=phase==="feedback"?ab.pitches.at(-1):undefined;
  const progress=p&&phase==="flight"?Math.min(1.08,(elapsed-WINDUP)/p.flightMs):0;
  const ball=p&&phase==="flight"&&progress<=1.05?ballAt(p,p.name,progress):null;
  const swung=!!cur?.swing&&active;
  return <div className="live-play">
    <Field cursor="none" onMove={setBat} onDown={z=>{if(phase==="ready")begin();else doSwing(z);}}>
      {phase==="windup"&&<g className="live-windup" pointerEvents="none"><circle cx={CX} cy={py(RELEASE_Y)} r={4} fill="#fff" opacity={.3+.6*Math.min(1,Math.max(0,elapsed)/WINDUP)}/><text x={CX} y={py(RELEASE_Y)-18} textAnchor="middle">와인드업…</text></g>}
      {ball&&<Ball {...ball}/>}
      {phase==="feedback"&&p&&<g pointerEvents="none">
        <Ball x={p.x} y={p.y} r={8}/>
        {cur?.swing&&<ellipse cx={px(cur.swing.x)} cy={py(cur.swing.y)} rx={radius*HX} ry={radius*HX*.6} fill="none" stroke="#f5c242" strokeWidth="2" strokeDasharray="4 3"/>}
      </g>}
      {phase!=="feedback"&&!ab.result&&<g pointerEvents="none">
        <ellipse cx={px(bat.x)} cy={py(bat.y)} rx={radius*HX} ry={radius*HX*.6} fill={swung?"rgba(245,194,66,.5)":"rgba(245,194,66,.16)"} stroke="#f5c242" strokeWidth="2"/>
        <circle cx={px(bat.x)} cy={py(bat.y)} r={2.5} fill="#f5c242"/>
      </g>}
      {last&&<text className="live-call" x={CX} y={40} textAnchor="middle">{callText(last)}</text>}
      {phase==="ready"&&!ab.result&&<text className="live-hint" x={CX} y={40} textAnchor="middle">클릭 또는 스페이스 → 투구 시작</text>}
    </Field>
    {last?<p className="live-feedback">{last.kmh}km {last.name} · {last.spot} → <b>{callText(last)}</b>{last.timing!==undefined&&<> · {timingText(last.timing)}</>}</p>
      :<p className="live-help small muted">노란 원이 배트입니다. 공이 들어올 곳에 원을 맞추고, 공이 가장 커지는 순간(홈플레이트 도착)에 클릭하세요. 볼은 치지 말고 보내면 됩니다. 타이밍 여유 ±{liveTimingWindow(ab.probs)}ms · 상대 직구 최고 {ab.kmh}km, {ab.breaking.join("·")}</p>}
  </div>;
}

type Throw={aim:{x:number;y:number};start:number;release?:{x:number;y:number};name:string;kmh:number};
function PitchingPlay({ab,disabled,onInput}:{ab:LiveAtBat;disabled:boolean;onInput:(m:LiveMove)=>void}){
  const [kind,setKind]=useState<0|1|2>(0);
  const [phase,setPhase]=useState<"select"|"aim"|"flight"|"feedback">("select");
  const [hover,setHover]=useState({x:0,y:0});
  const [cur,setCur]=useState<Throw|null>(null);
  const count=useRef(ab.pitches.length),wobble=liveAimWobble(ab.control),names=["직구",ab.breaking[0],ab.breaking[1]];
  const wobbleAt=(aim:{x:number;y:number},ms:number)=>{const s=ms/1000,a=wobble*(.3+.7*Math.abs(Math.sin(s*1.7)));return {x:aim.x+a*Math.sin(s*5.3),y:aim.y+a*Math.cos(s*3.9)};};
  const now=useFrame(phase==="aim"||phase==="flight",t=>{
    if(!cur)return false;
    if(phase!=="flight"||!cur.release||t-cur.start<liveFlightMs(cur.kmh)+AFTER)return;
    setPhase("feedback");onInput({pitch:kind,x:+cur.release.x.toFixed(3),y:+cur.release.y.toFixed(3)});return false;
  });
  const click=(z:{x:number;y:number})=>{
    if(disabled||ab.result)return;
    const t=performance.now();
    if(phase==="select"){setCur({aim:z,start:t,name:names[kind],kmh:kind===0?ab.kmh-1:ab.kmh-18});setPhase("aim");}
    else if(phase==="aim"&&cur){setCur({...cur,release:wobbleAt(cur.aim,t-cur.start),start:t});setPhase("flight");}
  };
  useEffect(()=>{
    if(phase!=="feedback")return;
    const changed=ab.pitches.length!==count.current;count.current=ab.pitches.length;
    if(ab.result)return;
    const id=window.setTimeout(()=>setPhase("select"),changed?FEEDBACK:2500);return ()=>clearTimeout(id);
  },[phase,ab.pitches.length,ab.result]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(phase==="select"&&["Digit1","Digit2","Digit3"].includes(e.code)){setKind(Number(e.code.at(-1))-1 as 0|1|2);return;}
      if((e.code==="Space"||e.code==="Enter")&&(phase==="aim"||phase==="select")){e.preventDefault();click(hover);}
    };
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key);
  });

  const elapsed=cur?now-cur.start:0,last=phase==="feedback"?ab.pitches.at(-1):undefined;
  const cross=phase==="aim"&&cur?wobbleAt(cur.aim,Math.max(0,elapsed)):null;
  const flight=phase==="flight"&&cur?Math.min(1.08,Math.max(0,elapsed)/liveFlightMs(cur.kmh)):0;
  const ball=phase==="flight"&&cur?.release&&flight<=1.05?ballAt(cur.release,cur.name,flight):null;
  return <div className="live-play">
    <div className="live-pitch-kinds" role="radiogroup" aria-label="구종">
      {names.map((n,i)=><button key={n+i} role="radio" aria-checked={kind===i} className={kind===i?"active":""} disabled={disabled||phase!=="select"} onClick={()=>setKind(i as 0|1|2)}><small>{i+1}</small> {n}{i===0?` ${ab.kmh}km`:""}</button>)}
    </div>
    <Field cursor={phase==="select"?"crosshair":"default"} onMove={setHover} onDown={click}>
      {phase==="select"&&!ab.result&&<circle cx={px(hover.x)} cy={py(hover.y)} r={6} fill="none" stroke="#f5c242" strokeWidth="1.5" pointerEvents="none"/>}
      {cross&&cur&&<g pointerEvents="none">
        <circle cx={px(cur.aim.x)} cy={py(cur.aim.y)} r={wobble*HX} fill="rgba(245,194,66,.08)" stroke="rgba(245,194,66,.4)" strokeDasharray="3 3"/>
        <g transform={`translate(${px(cross.x)} ${py(cross.y)})`} stroke="#f5c242" strokeWidth="2"><line x1={-9} x2={9}/><line y1={-9} y2={9}/><circle r={5} fill="none"/></g>
      </g>}
      {ball&&<Ball {...ball}/>}
      {phase==="feedback"&&cur?.release&&<Ball x={cur.release.x} y={cur.release.y} r={8}/>}
      {last&&<text className="live-call" x={CX} y={40} textAnchor="middle">{callText(last)}</text>}
      {phase==="select"&&!ab.result&&<text className="live-hint" x={CX} y={40} textAnchor="middle">던질 곳을 클릭해 조준</text>}
      {phase==="aim"&&<text className="live-hint" x={CX} y={40} textAnchor="middle">조준점이 원하는 곳에 올 때 클릭!</text>}
    </Field>
    {last?<p className="live-feedback">{last.kmh}km {last.name} · {last.spot} → <b>{callText(last)}</b> ({intentText(last)})</p>
      :<p className="live-help small muted">구종(숫자키 1~3)을 고르고 존을 클릭해 조준한 뒤, 흔들리는 조준점이 원하는 곳에 왔을 때 한 번 더 클릭(스페이스)하면 던집니다. 제구가 좋을수록 덜 흔들립니다. 한가운데는 장타 위험, 존 밖은 타자가 참으면 볼. 같은 구종이 이어지면 타자가 노립니다.</p>}
  </div>;
}

export default function LiveAtBatPanel({ab,seed,eventId,disabled,onInput,onFinish}:{ab:LiveAtBat;seed:string;eventId:string;disabled:boolean;onInput:(move:LiveMove)=>void;onFinish:()=>void}){
  const scene=ab.scene,batting=ab.mode==="batting";
  return <section className={`live-at-bat ${ab.mode}`} aria-label="직접 플레이 타석">
    <div className="live-board">
      <div className="live-situation">
        <b>{scene.inning}회{scene.battingSide===1?"초":"말"} · {batting?"나의 타석":"나의 등판"}</b>
        <span>홈 {scene.score[0]} : 원정 {scene.score[1]}</span>
        <span>{batting?`투수 ${ab.pitcherName}`:`타자 ${ab.batterName}`}</span>
      </div>
      <div className="live-diamond" aria-label={`주자 ${scene.bases.map((name,i)=>name?`${i+1}루`:null).filter(Boolean).join("·")||"없음"}`}>
        {[1,2,0].map(i=><span key={i} className={`live-base base-${i+1}${scene.bases[i]?" on":""}`} title={scene.bases[i]??`${i+1}루 비어 있음`}/>)}
      </div>
      <div className="live-count" aria-label={`${ab.balls}볼 ${ab.strikes}스트라이크 ${scene.outs}아웃`}>
        <span><em>B</em>{dots(ab.balls,3,"ball")}</span>
        <span><em>S</em>{dots(ab.strikes,2,"strike")}</span>
        <span><em>O</em>{dots(scene.outs,2,"out")}</span>
      </div>
    </div>
    {batting?<BattingPlay ab={ab} seed={seed} eventId={eventId} disabled={disabled} onInput={onInput}/>:<PitchingPlay ab={ab} disabled={disabled} onInput={onInput}/>}
    {ab.result&&<div className="live-result" role="status">
      <b className={`live-result-kind kind-${ab.result.kind}`}>{liveResultLabels[ab.result.kind]}</b>
      <p>{ab.result.text}</p><small>투구 수 {ab.result.pitches}개</small>
      <div className="modal-actions"><button className="primary" disabled={disabled} onClick={onFinish}>경기로 돌아간다</button></div>
    </div>}
    {ab.pitches.length>0&&<ol className="live-log">{ab.pitches.map((p,i)=><li key={i}><b>{i+1}구</b><span>{p.kmh}km {p.name} · {p.spot}</span><small>{intentText(p)}</small><strong className={`call-${p.call}`}>{callText(p)}</strong></li>)}</ol>}
  </section>;
}
