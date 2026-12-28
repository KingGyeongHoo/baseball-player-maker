"use client";
// 경기 중 타격·투구 이벤트를 3D로 직접 플레이하는 화면. 3D 장면은 live3d/view.ts가 그리고, 여기서는 점수판·안내·버튼과 입력을 맡는다.
import {useEffect,useRef,useState} from "react";
import type {LiveAtBat,LiveMove,LivePitch} from "../../lib/sim/live-at-bat";
import {liveCallLabels,liveRepertoire,liveResultLabels} from "../../lib/sim/live-at-bat";
import {pitchShapes} from "../../lib/sim/live-physics";
import type {AtBatView,LiveHud,LiveSpeed} from "./live3d/view";

export type {LiveMove};
const speedLabels:Record<LiveSpeed,[string,string]>={easy:["쉬움","공이 느리고 들어올 곳이 바로 보인다"],normal:["보통","공이 반쯤 왔을 때 들어올 곳이 보인다"],hard:["어려움","공이 빠르고 표시가 없다"]};
const settingsKey="baseball-life:live-settings";
type Settings={speed:LiveSpeed;muted:boolean};
function readSettings():Settings{
  try{const s=JSON.parse(window.localStorage.getItem(settingsKey)??"{}") as Partial<Settings>;return {speed:s.speed&&s.speed in speedLabels?s.speed:"normal",muted:s.muted===true};}catch{return {speed:"normal",muted:false};}
}
const dots=(count:number,max:number,kind:string)=>Array.from({length:max},(_,i)=><i key={i} className={`live-dot ${kind}${i<count?" on":""}`}/>);
const callLabel=(p:LivePitch)=>p.call==="inplay"?liveResultLabels[p.hit??"out"]:liveCallLabels[p.call];

/** 지금까지 던진 공의 위치(포수 시점) */
function PitchMap({pitches}:{pitches:LivePitch[]}){
  return <svg className="live-map" viewBox="-2.4 -2.4 4.8 4.8" role="img" aria-label="투구 위치"><rect x={-1} y={-1} width={2} height={2} fill="rgba(255,255,255,.07)" stroke="rgba(255,255,255,.8)" strokeWidth=".06"/>
    {[-1/3,1/3].map(t=><g key={t} stroke="rgba(255,255,255,.22)" strokeWidth=".03"><line x1={t} x2={t} y1={-1} y2={1}/><line x1={-1} x2={1} y1={t} y2={t}/></g>)}
    {pitches.map((p,i)=>{const x=Math.max(-2.1,Math.min(2.1,p.x)),y=Math.max(-2.1,Math.min(2.1,p.y));return <g key={i} className={`call-${p.call}`}><circle cx={x} cy={y} r=".3"/><text x={x} y={y+.13} textAnchor="middle">{i+1}</text></g>;})}</svg>;
}

export default function LiveAtBatPanel({ab,seed,eventId,description,night=true,disabled,onInput,onFinish,onSkip}:{
  ab:LiveAtBat;seed:string;eventId:string;description?:string;night?:boolean;disabled:boolean;onInput:(move:LiveMove)=>void;onFinish:()=>void;/** 직접 플레이하지 않고 원래 선택지로 진행한다 */onSkip?:()=>void;
}){
  const canvas=useRef<HTMLCanvasElement>(null),view=useRef<AtBatView|null>(null),input=useRef(onInput),initial=useRef({ab,night});
  const [hud,setHud]=useState<LiveHud>({phase:"intro",ab}),[loading,setLoading]=useState(true),[failed,setFailed]=useState(false),[paused,setPaused]=useState(false),[kind,setKind]=useState(0);
  const [settings,setSettings]=useState<Settings>({speed:"normal",muted:false});
  const batting=ab.mode==="batting",scene=ab.scene,shown=hud.ab,names=liveRepertoire(ab);
  useEffect(()=>{input.current=onInput;});
  useEffect(()=>{
    let gone=false,made:AtBatView|undefined,observer:ResizeObserver|undefined;const saved=readSettings(),el=canvas.current;if(!el)return;
    void import("./live3d/view").then(async({AtBatView:View})=>{
      if(gone)return;setSettings(saved);
      try{
        made=new View(el,{ab:initial.current.ab,seed,eventId,night:initial.current.night,speed:saved.speed,muted:saved.muted,onMove:move=>input.current(move),onHud:h=>{if(!gone)setHud(h);}});
        view.current=made;observer=new ResizeObserver(()=>made?.resize());observer.observe(el);setLoading(false);
        if(process.env.NODE_ENV!=="production")(window as unknown as {__live3d?:AtBatView}).__live3d=made;
      }catch(error){console.error(error);setFailed(true);setLoading(false);}
    }).catch(error=>{console.error(error);if(!gone){setFailed(true);setLoading(false);}});
    return ()=>{gone=true;observer?.disconnect();made?.dispose();view.current=null;};
  },[seed,eventId]);
  useEffect(()=>{view.current?.sync(ab);},[ab]);
  const change=(next:Settings)=>{setSettings(next);view.current?.setSpeed(next.speed);view.current?.sound.setMuted(next.muted);try{window.localStorage.setItem(settingsKey,JSON.stringify(next));}catch{/* 저장 못 해도 이번 타석에는 적용된다 */}};
  const pause=(p:boolean)=>{setPaused(p);view.current?.setPaused(p);};
  const choose=(i:number)=>{setKind(i);if(view.current)view.current.pitchKind=i;};
  const begin=()=>{if(disabled||loading||failed)return;view.current?.start();};
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      const v=view.current,shift=e.code==="ShiftLeft"||e.code==="ShiftRight";if(!v||(e.target as HTMLElement|null)?.closest?.("button,select,input")&&e.code!=="Space"&&!shift)return;
      if(e.code==="KeyP"&&v.phase!=="intro"&&v.phase!=="done"){const p=!v.paused;v.setPaused(p);setPaused(p);return;}
      if(v.phase==="intro"||v.phase==="done")return;
      // Shift: 공이 오기 전에는 강한 스윙 준비, 오는 중에는 바로 강한 스윙(타격)
      if(shift){if(!e.repeat)v.powerKey();return;}
      if(e.code==="Space"){e.preventDefault();if(!e.repeat)v.press("normal");return;}
      const step=.16,d:Record<string,[number,number]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
      if(d[e.code]){e.preventDefault();const sx=v.ab.mode==="pitching"?-1:1;v.nudge(d[e.code][0]*sx,d[e.code][1]);return;}
      const n=/^Digit([1-9])$/.exec(e.code);if(n&&v.ab.mode==="pitching"&&v.phase==="select"&&Number(n[1])<=v.repertoire.length){v.pitchKind=Number(n[1])-1;setKind(v.pitchKind);}
    };
    window.addEventListener("keydown",key);return ()=>window.removeEventListener("keydown",key);
  },[]);
  const last=hud.pitch,guide=hud.phase==="select"?"구종을 고르고 던질 곳을 클릭":hud.phase==="windup"&&!batting?"흰 원이 노란 원에 겹칠 때 클릭!":hud.phase==="ready"&&shown.pitches.length===0?"공이 들어올 곳에 노란 배트 커서를 맞추고 스윙":undefined;
  return <section className={`live3d ${ab.mode}${hud.power&&hud.phase!=="done"?" power":""}`} aria-label="직접 플레이 타석">
    <canvas ref={canvas} className={hud.phase==="play"||hud.phase==="done"||hud.phase==="intro"?"":"aiming"} role="application" aria-label={batting?"3D 타석. 마우스로 배트 커서를 움직이고 클릭해 스윙":"3D 마운드. 존을 클릭해 조준하고 다시 클릭해 던진다"}
      onContextMenu={e=>e.preventDefault()}
      onPointerMove={e=>view.current?.movePointer(e.clientX,e.clientY)}
      onPointerDown={e=>{const v=view.current;if(!v||paused)return;v.movePointer(e.clientX,e.clientY);if(e.pointerType==="touch"&&batting&&v.phase!=="play")return;if(e.button===2&&batting)v.powerKey();else v.press();}}/>
    <div className="live-top">
      <div className="live-score"><b>{scene.inning}회{scene.battingSide===1?"초":"말"}</b><span>원정 <strong>{scene.score[1]}</strong></span><span>홈 <strong>{scene.score[0]}</strong></span>
        <span className="live-diamond" aria-label={`주자 ${scene.bases.map((name,i)=>name?`${i+1}루`:null).filter(Boolean).join("·")||"없음"}`}>{[1,2,0].map(i=><span key={i} className={`live-base base-${i+1}${scene.bases[i]?" on":""}`}/>)}</span>
        <span className="live-count" aria-label={`${shown.balls}볼 ${shown.strikes}스트라이크 ${scene.outs}아웃`}><span><em>B</em>{dots(shown.balls,3,"ball")}</span><span><em>S</em>{dots(shown.strikes,2,"strike")}</span><span><em>O</em>{dots(scene.outs,2,"out")}</span></span></div>
      <div className="live-tools">{hud.phase!=="intro"&&hud.phase!=="done"&&<button type="button" onClick={()=>pause(!paused)}>{paused?"계속":"일시정지"}</button>}<button type="button" aria-pressed={settings.muted} onClick={()=>change({...settings,muted:!settings.muted})}>{settings.muted?"소리 켜기":"소리 끄기"}</button></div>
    </div>
    <div className="live-versus"><span>투수 <b>{ab.pitcherName}</b></span><span>타자 <b>{ab.batterName}</b></span></div>
    {shown.pitches.length>0&&hud.phase!=="done"&&<PitchMap pitches={shown.pitches}/>}
    {hud.call&&<div key={shown.pitches.length} className={`live-callout ${hud.call.tone}`} role="status"><b>{hud.call.text}</b>{last&&<span>{last.kmh}km/h {last.name} · {last.spot}</span>}{hud.detail&&<small>{hud.detail}</small>}</div>}
    {!hud.call&&guide&&!paused&&<p className="live-guide">{guide}</p>}
    {!batting&&hud.phase!=="intro"&&hud.phase!=="done"&&<div className="live-kinds" role="radiogroup" aria-label="구종">{names.map((n,i)=><button type="button" key={n} role="radio" aria-checked={kind===i} className={kind===i?"active":""} disabled={hud.phase!=="select"} onClick={()=>choose(i)}><small>{i+1}</small><b>{n}</b><em>{ab.kmh-pitchShapes[n].slower}km</em></button>)}</div>}
    {batting&&hud.phase!=="intro"&&hud.phase!=="done"&&<div className="live-swing" role="status" aria-label={hud.power?"강한 스윙":"일반 스윙"}><span className={hud.power?"":"on"}><b>일반 스윙</b><small>클릭 · 스페이스</small></span><span className={hud.power?"on strong":""}><b>강한 스윙</b><small>Shift · 오른쪽 클릭</small></span></div>}
    {batting&&hud.phase!=="intro"&&hud.phase!=="done"&&<div className="live-touch"><button type="button" onPointerDown={e=>{e.preventDefault();view.current?.press("normal");}}>스윙</button><button type="button" onPointerDown={e=>{e.preventDefault();view.current?.powerKey();}}>강하게</button></div>}
    {paused&&<div className="live-cover"><div className="live-card"><h3>일시정지</h3><button type="button" className="primary" onClick={()=>pause(false)}>계속하기</button></div></div>}
    {hud.phase==="intro"&&<div className="live-cover"><div className="live-card">
      <h3>{batting?"나의 타석":"나의 등판"}</h3>{description&&<p>{description}</p>}
      {failed?<p className="error" role="alert">이 브라우저에서 3D 화면을 열 수 없습니다. 선택지로 진행해 주세요.</p>:<>
        <ul className="live-how">{batting?<><li><b>마우스</b> 배트 커서를 공이 들어올 곳으로</li><li><b>왼쪽 클릭 · 스페이스</b> 스윙(공이 도착하기 직전에)</li><li><b>오른쪽 클릭 · Shift</b> 강한 스윙. 공이 오기 전에 누르면 준비(빨간 커서), 오는 중이면 바로 휘두른다. 커서가 작은 대신 타구가 빠르다</li><li>볼이다 싶으면 치지 않고 보낸다</li></>:<><li><b>1~{names.length}</b> 구종 선택</li><li><b>클릭</b> 던질 곳을 정하면 와인드업 시작</li><li><b>한 번 더 클릭 · 스페이스</b> 흰 원이 노란 원에 겹칠 때 릴리스</li><li>빠르면 공이 뜨고 늦으면 가라앉는다. 같은 공만 던지면 읽힌다</li></>}</ul>
        {batting&&<div className="live-speed" role="radiogroup" aria-label="난이도">{(Object.keys(speedLabels) as LiveSpeed[]).map(s=><button type="button" key={s} role="radio" aria-checked={settings.speed===s} className={settings.speed===s?"active":""} onClick={()=>change({...settings,speed:s})}><b>{speedLabels[s][0]}</b><small>{speedLabels[s][1]}</small></button>)}</div>}</>}
      <div className="live-start">{!failed&&!ab.result&&<button type="button" className="primary" disabled={disabled||loading} onClick={begin}>{loading?"경기장 준비 중…":ab.pitches.length?"이어서 시작":batting?"타석에 들어선다":"마운드에 오른다"}</button>}
        {onSkip&&ab.pitches.length===0&&<button type="button" className="secondary" disabled={disabled} onClick={onSkip}>직접 하지 않고 선택지로 진행</button>}
        {ab.result&&<button type="button" className="primary" disabled={disabled} onClick={onFinish}>{liveResultLabels[ab.result.kind]} · 경기로 돌아간다</button>}</div>
    </div></div>}
    {hud.phase==="done"&&shown.result&&<div className="live-cover done"><div className="live-card" role="status">
      <b className={`live-result-kind ${["SO","out"].includes(shown.result.kind)===batting?"bad":"good"}`}>{liveResultLabels[shown.result.kind]}</b><p>{shown.result.text}</p>
      <ol className="live-log">{shown.pitches.map((p,i)=><li key={i}><b>{i+1}구</b><span>{p.kmh}km {p.name} · {p.spot}</span><strong className={`call-${p.call}`}>{callLabel(p)}</strong></li>)}</ol>
      <button type="button" className="primary" disabled={disabled} onClick={onFinish}>경기로 돌아간다</button>
    </div></div>}
  </section>;
}
