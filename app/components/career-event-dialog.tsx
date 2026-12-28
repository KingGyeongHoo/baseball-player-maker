import { scoreText, changeText } from "../../lib/display";
import { useEffect, useId, useRef, useState } from "react";
import {submitChoice} from "../../lib/choice-submission";
import { dateLabel, getPlayer, labels, positions } from "../../lib/sim/engine";
import type { CareerEvent, CareerEventOutcome, EventScene, MatchEffect, Stat, GameState } from "../../lib/sim/types";
import AllstarResult from './allstar-result';
import NationalResult from './national-result';
import {nationalResultEntry} from '../../lib/sim/national-result';
import PositionOfferCompetition from './position-offer-competition';
import {liveMilitaryDescription} from "../../lib/sim/military";
import LiveAtBatPanel,{type LiveMove} from "./live-at-bat";

const awakeningPhrases: Record<Stat, string> = {
  contact: "정교한 타격에 눈을 떴다!", power: "공에 힘을 싣는 타격에 눈을 떴다!", speed: "폭발적인 첫발에 눈을 떴다!", defense: "타구를 읽는 수비에 눈을 떴다!",
  velocity: "힘을 전달하는 투구에 눈을 떴다!", control: "원하는 곳에 던지는 감각에 눈을 떴다!", movement: "공을 움직이는 손끝 감각에 눈을 떴다!",
  stamina: "오래 버티는 몸의 사용법에 눈을 떴다!", recovery: "자신의 몸을 회복시키는 요령에 눈을 떴다!", arm: "힘 있는 송구에 눈을 떴다!", bq: "경기를 읽는 눈을 떴다!",
};
// 경쟁자 표를 보여주지 않는 제안 대상(투수 보직·지명타자)
const fieldlessTargets=new Set(['SP','RP','CP','DH']);
function Scene({ scene }: { scene: EventScene }) {
  return <section className="event-scene" aria-label="현재 경기 상황"><b>{scene.inning}회{scene.battingSide === 1 ? "초" : "말"} · {scene.running ? "나의 주루" : scene.batting ? "나의 타석" : "나의 등판"}</b>
    <span>{scene.outs}아웃 · 홈 {scene.score[0]} : 원정 {scene.score[1]}</span>
    <span>타자 {scene.batterName} · 투수 {scene.pitcherName}</span>
    <span>{scene.bases.map((name, index) => `${index + 1}루 ${name ?? "없음"}`).join(" · ")}</span></section>;
}
function MatchChanges({ effect, batting }: { effect: MatchEffect; batting: boolean }) {
  // 투수 쪽 결과는 상대 타자 기준이므로 피안타·피홈런·볼넷 허용·탈삼진으로 표기한다
  const names: Record<keyof MatchEffect, string> = batting ? { hit: "안타", hr: "홈런", bb: "볼넷", k: "삼진" } : { hit: "피안타", hr: "피홈런", bb: "볼넷 허용", k: "탈삼진" };
  if(!Object.keys(effect).length)return null;
  return <div className="event-match-effect"><b>{batting ? "이번 타석" : "이번 상대 타자"}에 적용</b><div className="event-changes">{(Object.entries(effect) as [keyof MatchEffect, number][]).map(([key, amount]) => <span key={key}>{names[key]} <b>{changeText(amount * 100)}</b></span>)}</div></div>;
}
// 병역 신청: 줄마다 한 항목, 입영 연기 마감 경고는 강조한다
function MilitaryDescription({text}:{text:string}){
  const lines=text.split("\n"),warning=lines.filter(line=>line.startsWith("경고:"));
  return <div className="military-event-description"><p style={{whiteSpace:"pre-line"}}>{lines.filter(line=>!line.startsWith("경고:")).join("\n")}</p>{warning.map(line=><p key={line} className="error" role="alert"><b>{line}</b></p>)}</div>;
}
// 올스타전·국제대회 결산처럼 결과 화면을 이벤트 단계에서 이미 보여주는 이벤트.
// "확인"을 누르면 선택 결과 단계(같은 화면을 한 번 더)를 건너뛰고 바로 닫는다.
export const resultOnlyEvent=(definitionId:string)=>definitionId.startsWith('AS-RESULT-')||definitionId==='NT-RESULT';
/** 직접 플레이한 타석은 결과를 이미 보여 줬으므로 선택 결과 단계를 건너뛴다 */
export const liveResultEvent=(event:CareerEvent|null|undefined)=>!!event?.liveAtBat?.result;
export default function CareerEventDialog({ event, outcome, disabled, onChoose, onDone, onRecover,onPitch,onSkipLive,state }: {
  state?:GameState;
  /** 직접 플레이 타석에서 공 하나를 진행한다. onSkipLive는 직접 하지 않고 원래 선택지로 돌아간다 */
  onPitch?:(move:LiveMove)=>void;onSkipLive?:()=>void;
  event: CareerEvent | null; outcome: CareerEventOutcome | null; disabled: boolean;
  onChoose: (id: string) => boolean; onDone: () => void; onRecover?:()=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null), choosing = useRef(false);
  const titleId = useId();
  const [choiceError,setChoiceError]=useState("");
  useEffect(() => { const el = dialog.current; el?.showModal(); heading.current?.focus(); return () => el?.close(); }, []);
  useEffect(() => { choosing.current = false; }, [event?.id,disabled]);
  const live = !outcome && onPitch ? event?.liveAtBat : undefined;
  const scene = outcome?.scene ?? event?.scene;
  const allstarId=event?.definitionId??outcome?.definitionId;
  const allstarResult=!!state&&!!allstarId?.match(/^AS-RESULT-(first|second)$/);
  const allstarYear=Number((event?.date??outcome?.date)?.slice(0,4));
  const allstarSeason=state?.proWorld?.allstar?.year===allstarYear?state.proWorld.allstar:state?.proWorld?.seasons.find(row=>row.year===allstarYear)?.allstar;
  const allstarEntry=allstarResult?allstarSeason?.levels[allstarId?.endsWith('second')?'second':'first']:undefined;
  const nationalEntry=state&&allstarId==='NT-RESULT'?nationalResultEntry(state.nationalTeams,event?.id??outcome?.id):undefined;
  const resultView=allstarResult?(allstarEntry?<AllstarResult state={state!} entry={allstarEntry}/>:<p>올스타 경기 기록이 없습니다.</p>):nationalEntry?.tournament?.finished?<NationalResult state={state!} entry={nationalEntry}/>:null;
  const resultModal=!!resultView;
  if(live)return <dialog className="modal career-event-modal live-modal" ref={dialog} aria-labelledby={titleId} onCancel={e=>e.preventDefault()}>
    <div className="modal-header"><h2 id={titleId} ref={heading} tabIndex={-1}>{event!.title}</h2><span className="position-tag">LIVE AT-BAT</span></div>
    {choiceError&&<p className="error" role="alert">{choiceError}</p>}
    {disabled&&onRecover&&<div className="info-box"><p>선택을 기다리고 있습니다. 진행 잠금을 풀고 이 선택부터 이어갈 수 있습니다.</p><button className="secondary" onClick={()=>{choosing.current=false;setChoiceError("");onRecover();}}>선택 버튼 활성화</button></div>}
    <LiveAtBatPanel ab={live} seed={state?.seed??""} eventId={event!.id} description={event!.description} night={!!event!.proEvent||!!event!.nationalContext} disabled={disabled} onSkip={onSkipLive}
      onInput={move=>{try{setChoiceError("");onPitch!(move);}catch(error){setChoiceError(error instanceof Error?error.message:"투구를 처리하지 못했습니다.");}}}
      onFinish={()=>{try{setChoiceError("");submitChoice(choosing,disabled,()=>onChoose("live-result"));}catch(error){setChoiceError(error instanceof Error?error.message:"결과를 처리하지 못했습니다.");}}}/>
  </dialog>;
  return <dialog className={`modal career-event-modal${resultModal?' allstar-result-modal':''}${nationalEntry&&resultModal?' national-result-modal':''}`} ref={dialog} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); if (outcome) onDone(); }}>
    <div className="modal-header"><h2 id={titleId} ref={heading} tabIndex={-1}>{allstarResult?'올스타전 결과':nationalEntry&&resultModal?(event?.title??outcome?.title):outcome ? "선택의 결과" : event?.title}</h2><span className="position-tag">{allstarResult?'ALL-STAR':nationalEntry&&resultModal?'NATIONAL TEAM':'CAREER EVENT'}</span></div>
    <div className="guide-content">
      {choiceError&&<p className="error" role="alert">{choiceError}</p>}
      {disabled&&onRecover&&<div className="info-box"><p>선택을 기다리고 있습니다. 진행 잠금을 풀고 이 선택부터 이어갈 수 있습니다.</p><button className="secondary" onClick={()=>{choosing.current=false;setChoiceError("");onRecover();}}>선택 버튼 활성화</button></div>}
      {scene && <Scene scene={scene} />}
      {outcome&&resultModal?<>{resultView}<div className="modal-actions"><button className="primary" onClick={onDone}>확인</button></div></>:outcome ? <><p><b>{outcome.title}</b></p><p>{outcome.choice}</p><p className="event-result-message">{outcome.message}</p>
        {outcome.awakened.length > 0 && <div className="event-awakening" role="status"><b>{outcome.awakened.length === 11 ? "야구 전반의 새로운 감각에 눈을 떴다!" : outcome.awakened.length === 1 ? awakeningPhrases[outcome.awakened[0]] : `${outcome.awakened.map(key => labels[key]).join("·")}의 새로운 감각에 눈을 떴다!`}</b></div>}
        <div className="event-changes">{(Object.entries(outcome.stats) as [Stat, number][]).filter(([,amount])=>!outcome.proEvent||Math.abs(amount)>1e-9).map(([key, amount]) => <span key={key}>{labels[key]} <b>{changeText(amount)}</b></span>)}{outcome.reputation !== 0 && <span>평판 <b>{changeText(outcome.reputation)}</b></span>}{outcome.fatigue !== 0 && <span>피로 <b>{changeText(outcome.fatigue,10)}</b></span>}</div>
        {outcome.selectionBonus!==undefined&&<div className="event-changes"><span>출전평가 보정 <b>{changeText(outcome.selectionBonus)}</b></span></div>}
        {outcome.steal!==undefined&&<div className="event-match-effect">이번 도루 성공 확률 <b>{changeText(outcome.steal*100)}</b></div>}
        {!Object.keys(outcome.stats).length && !outcome.reputation && !outcome.selectionBonus && !outcome.fatigue && !outcome.injury && !outcome.positionChange && !outcome.match && outcome.steal===undefined && !outcome.twoWay && !outcome.transfer && !outcome.proEvent?.action && outcome.definitionId!=="MILITARY-WINDOW" && <p>능력치·피로 변화가 없습니다.</p>}
        {outcome.proEvent?.action&&<div className="info-box">{outcome.proEvent.action.kind==="trial"?<>{positions[outcome.proEvent.action.target!]} 평가 · {dateLabel(outcome.proEvent.action.until!)} 종료 예정</>:outcome.proEvent.action.kind==="request"?<>평가 출전 검토 · {dateLabel(outcome.proEvent.action.until!)}까지</>:<>보직 평가 결정 완료 · {outcome.proEvent.action.kind==="accepted"?positions[outcome.proEvent.action.target!]+"로 전환":"기존 역할 유지"}</>}</div>}
        {outcome.twoWay && <div className="info-box">투타 겸업 시작 · {positions[outcome.twoWay.pitchingPosition]} / {positions[outcome.twoWay.battingPosition]}</div>}
        {outcome.transfer && <div className="info-box">{outcome.transfer.from} → {outcome.transfer.to}<br />{outcome.transfer.status === "scheduled" ? `${dateLabel(outcome.transfer.effectiveDate)} 합류 예정 · 현재 학교에서 이번 시즌을 마무리합니다.` : "합류 완료 · 적응 기간은 실제 훈련에 참여한 첫 2주입니다."}</div>}
        {outcome.positionChange && <p>포지션 변경: {positions[outcome.positionChange.from]} → {positions[outcome.positionChange.to]}</p>}
        {outcome.match && <MatchChanges effect={outcome.match} batting={outcome.scene?.batting ?? (outcome.definitionId === "NT-CLUTCH" && ["patient", "power"].includes(outcome.choiceId ?? ""))} />}
        <div className="modal-actions"><button className="primary" onClick={onDone}>확인</button></div>
      </> : <>{resultModal?resultView:event?.military?<MilitaryDescription text={state?liveMilitaryDescription(state,event):event.description}/>:<p>{event?.description}</p>}{event?.proEvent?.target&&event.proEvent.channel!=="followup"&&<div className="info-box event-trial-info"><b>평가 대상 · {positions[event.proEvent.target]} · 14일 평가</b></div>}{state&&event?.proEvent?.target&&!fieldlessTargets.has(event.proEvent.target)&&<PositionOfferCompetition state={state} player={getPlayer(state)} target={event.proEvent.target}/>}{event?.transferOffers?.map(offer => <section className="event-scene" key={offer.teamId}><b>{offer.name} · {offer.kind === "strong" ? "전력 상위권 학교" : "포지션 경쟁이 적은 학교"}</b><span>현재 팀 전력 {scoreText(offer.strength)} · 다음 학년 포지션 경쟁 선수 능력 {scoreText(offer.competition)}</span>{offer.twoWay && <span>투타 겸업을 검토할 수 있는 선수로 관심을 보이고 있습니다.</span>}</section>)}<div className={resultModal?"modal-actions":"career-event-choices"}>{(resultModal?[{id:event?.choices.find(choice=>choice.id==="remember")?.id??event?.choices[0]?.id??"remember",label:"확인"}]:event?.choices)?.map(choice => <button key={choice.id} disabled={disabled} onClick={() => { try { setChoiceError(""); submitChoice(choosing,disabled,()=>onChoose(choice.id)); } catch(error) { setChoiceError(error instanceof Error?error.message:"선택을 처리하지 못했습니다. 다시 선택해 주세요."); } }}><b>{choice.label}</b></button>)}</div></>}
    </div>
  </dialog>;
}
