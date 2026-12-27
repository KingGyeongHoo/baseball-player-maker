// 경기 중 타격·투구 이벤트의 직접 플레이 화면: 상황판, 볼카운트, 투구 기록, 공마다 선택
import type {LiveAtBat} from "../../lib/sim/live-at-bat";
import {liveBatActions,liveCallLabels,livePitchLocations,liveResultLabels} from "../../lib/sim/live-at-bat";

const dots=(count:number,max:number,kind:string)=>Array.from({length:max},(_,i)=><i key={i} className={`live-dot ${kind}${i<count?" on":""}`}/>);
function pitchLine(ab:LiveAtBat,index:number){
  const p=ab.pitches[index],call=p.call==="inplay"?liveResultLabels[p.hit??"out"]:liveCallLabels[p.call];
  const intent=ab.mode==="batting"?liveBatActions.find(a=>a.id===p.action)?.label:`${livePitchLocations.find(l=>l.id===p.action)?.label??""} 의도`;
  return {text:`${p.kmh}km ${p.name} · ${p.spot}`,intent,call,swing:p.swing};
}
export default function LiveAtBatPanel({ab,disabled,onPitch,onFinish}:{ab:LiveAtBat;disabled:boolean;onPitch:(action:string)=>void;onFinish:()=>void}){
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
    {ab.pitches.length>0&&<ol className="live-log">{ab.pitches.map((_,i)=>{const row=pitchLine(ab,i);return <li key={i}><b>{i+1}구</b><span>{row.text}</span><small>{row.intent}</small><strong className={`call-${ab.pitches[i].call}`}>{row.call}</strong></li>;})}</ol>}
    {ab.result?<div className="live-result" role="status">
      <b className={`live-result-kind kind-${ab.result.kind}`}>{liveResultLabels[ab.result.kind]}</b>
      <p>{ab.result.text}</p><small>투구 수 {ab.result.pitches}개</small>
      <div className="modal-actions"><button className="primary" disabled={disabled} onClick={onFinish}>경기로 돌아간다</button></div>
    </div>:batting?<div className="live-actions batting">
      <p className="small muted">{ab.pitches.length?"다음 공":"초구"}를 어떻게 기다릴까? 상대 투수 직구 최고 {ab.kmh}km · {ab.breaking.join("·")}</p>
      {liveBatActions.map(a=><button key={a.id} disabled={disabled} onClick={()=>onPitch(a.id)}><b>{a.label}</b><small>{a.hint}</small></button>)}
    </div>:<div className="live-actions pitching">
      <p className="small muted">{ab.pitches.length?"다음 공":"초구"}은 무엇을 어디로 던질까? 같은 구종이 이어지면 타자가 노린다.</p>
      {(["F","B"] as const).map(type=><div className="live-pitch-row" key={type}><b>{type==="F"?`직구 ${ab.kmh}km`:`변화구 ${ab.breaking.join("·")}`}</b>
        {livePitchLocations.map(l=><button key={l.id} disabled={disabled} onClick={()=>onPitch(`${type}-${l.id}`)}>{l.label}</button>)}</div>)}
    </div>}
  </section>;
}
