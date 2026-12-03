import { scoreText, changeText } from "../../lib/display";
import { useEffect, useId, useRef, useState } from "react";
import {submitChoice} from "../../lib/choice-submission";
import { dateLabel, labels, positions } from "../../lib/sim/engine";
import type { CareerEvent, CareerEventOutcome, EventScene, MatchEffect, Stat, GameState } from "../../lib/sim/types";
import AllstarResult from './allstar-result';
import dynamic from "next/dynamic";
import {matchSwingTarget, type SwingResult} from "../../lib/sim/match-swing";
// 3D 미니게임은 직접 승부를 누를 때만 불러온다.
const MatchSwing = dynamic(() => import("./match-swing"), {ssr: false, loading: () => <p>승부 화면을 불러오는 중…</p>});
const swingLabels: Record<SwingResult, string> = {walk: '볼넷', strikeout: '삼진', single: '안타', double: '2루타', triple: '3루타', homerun: '홈런', groundout: '땅볼 아웃', flyout: '뜬공 아웃'};

const awakeningPhrases: Record<Stat, string> = {
  contact: "정교한 타격에 눈을 떴다!", power: "공에 힘을 싣는 타격에 눈을 떴다!", speed: "폭발적인 첫발에 눈을 떴다!", defense: "타구를 읽는 수비에 눈을 떴다!",
  velocity: "힘을 전달하는 투구에 눈을 떴다!", control: "원하는 곳에 던지는 감각에 눈을 떴다!", movement: "공을 움직이는 손끝 감각에 눈을 떴다!",
  stamina: "오래 버티는 몸의 사용법에 눈을 떴다!", recovery: "자신의 몸을 회복시키는 요령에 눈을 떴다!", arm: "힘 있는 송구에 눈을 떴다!", bq: "경기를 읽는 눈을 떴다!",
};
function Scene({ scene }: { scene: EventScene }) {
  return <section className="event-scene" aria-label="현재 경기 상황"><b>{scene.inning}회{scene.battingSide === 1 ? "초" : "말"} · {scene.running ? "나의 주루" : scene.batting ? "나의 타석" : "나의 등판"}</b>
    <span>{scene.outs}아웃 · 홈 {scene.score[0]} : 원정 {scene.score[1]}</span>
    <span>타자 {scene.batterName} · 투수 {scene.pitcherName}</span>
    <span>{scene.bases.map((name, index) => `${index + 1}루 ${name ?? "없음"}`).join(" · ")}</span></section>;
}
function MatchChanges({ effect, batting }: { effect: MatchEffect; batting: boolean }) {
  const names: Record<'hit' | 'hr' | 'bb' | 'k', string> = { hit: "안타", hr: "홈런", bb: "볼넷", k: "삼진" };
  const rows = (Object.keys(names) as (keyof typeof names)[]).filter(key => effect[key] !== undefined);
  if(!rows.length)return null;
  return <div className="event-match-effect"><b>{batting ? "이번 타석" : "이번 상대 타자"}에 적용</b><div className="event-changes">{rows.map(key => <span key={key}>{names[key]} <b>{changeText(effect[key]! * 100)}</b></span>)}</div></div>;
}
// 결과 화면에서 이번 타석을 직접 승부할 수 있다. 맡기면(확인) 평소처럼 엔진이 판정한다.
function SwingChoice({ state, outcome, onSwing }: { state?: GameState; outcome: CareerEventOutcome; onSwing?: (result: SwingResult) => void }) {
  const [playing, setPlaying] = useState(false);
  if (outcome.swing) return <div className="event-match-effect"><b>직접 승부 결과</b><div className="event-changes"><span>이번 타석 <b>{swingLabels[outcome.swing]}</b></span></div><p>경기 기록에 이 결과가 그대로 반영됩니다.</p></div>;
  if (!state || !onSwing || !matchSwingTarget(state)) return null;
  if (playing) return <MatchSwing state={state} onResult={onSwing}/>;
  return <div className="info-box"><b>이 타석, 직접 승부할까요?</b><br/>풀카운트 승부구를 직접 칩니다. 타이밍이 좋을수록 잘 맞고, 결과는 선수 능력과 상대 투수에 따라 달라집니다. 확인을 누르면 평소처럼 자동으로 진행합니다.<div className="modal-actions"><button className="primary" onClick={() => setPlaying(true)}>직접 승부</button></div></div>;
}
export default function CareerEventDialog({ event, outcome, disabled, onChoose, onDone, onRecover,state,onSwing }: {
  state?:GameState; onSwing?: (result: SwingResult) => void;
  event: CareerEvent | null; outcome: CareerEventOutcome | null; disabled: boolean;
  onChoose: (id: string) => boolean; onDone: () => void; onRecover?:()=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null), heading = useRef<HTMLHeadingElement>(null), choosing = useRef(false);
  const titleId = useId();
  const [choiceError,setChoiceError]=useState("");
  useEffect(() => { const el = dialog.current; el?.showModal(); heading.current?.focus(); return () => el?.close(); }, []);
  useEffect(() => { choosing.current = false; }, [event?.id,disabled]);
  const scene = outcome?.scene ?? event?.scene;
  const allstarId=event?.definitionId??outcome?.definitionId;
  const allstarResult=!!state&&!!allstarId?.match(/^AS-RESULT-(first|second)$/);
  const allstarYear=Number((event?.date??outcome?.date)?.slice(0,4));
  const allstarSeason=state?.proWorld?.allstar?.year===allstarYear?state.proWorld.allstar:state?.proWorld?.seasons.find(row=>row.year===allstarYear)?.allstar;
  const allstarEntry=allstarResult?allstarSeason?.levels[allstarId?.endsWith('second')?'second':'first']:undefined;
  return <dialog className={`modal career-event-modal${allstarResult?' allstar-result-modal':''}`} ref={dialog} aria-labelledby={titleId} onCancel={e => { e.preventDefault(); if (outcome) onDone(); }}>
    <div className="modal-header"><h2 id={titleId} ref={heading} tabIndex={-1}>{allstarResult?'올스타전 결과':outcome ? "선택의 결과" : event?.title}</h2><span className="position-tag">{allstarResult?'ALL-STAR':'CAREER EVENT'}</span></div>
    <div className="guide-content">
      {choiceError&&<p className="error" role="alert">{choiceError}</p>}
      {disabled&&onRecover&&<div className="info-box"><p>선택을 기다리고 있습니다. 진행 잠금을 풀고 이 선택부터 이어갈 수 있습니다.</p><button className="secondary" onClick={()=>{choosing.current=false;setChoiceError("");onRecover();}}>선택 버튼 활성화</button></div>}
      {scene && <Scene scene={scene} />}
      {!outcome&&event?.proEvent?.target&&event.proEvent.channel!=="followup"&&<div className="info-box">평가 대상: {positions[event.proEvent.target]} · 14일 평가<br/>현재 역할과 훈련 배분을 유지합니다. 평가를 마치면 전환 여부를 직접 선택하며 출전은 보장되지 않습니다.</div>}
      {outcome&&allstarResult?<>{allstarEntry?<AllstarResult state={state!} entry={allstarEntry}/>:<p>올스타 경기 기록이 없습니다.</p>}<div className="modal-actions"><button className="primary" onClick={onDone}>확인</button></div></>:outcome ? <><p><b>{outcome.title}</b></p><p>{outcome.choice}</p><p className="event-result-message">{outcome.message}</p>
        {outcome.awakened.length > 0 && <div className="event-awakening" role="status"><b>{outcome.awakened.length === 11 ? "야구 전반의 새로운 감각에 눈을 떴다!" : outcome.awakened.length === 1 ? awakeningPhrases[outcome.awakened[0]] : `${outcome.awakened.map(key => labels[key]).join("·")}의 새로운 감각에 눈을 떴다!`}</b></div>}
        <div className="event-changes">{(Object.entries(outcome.stats) as [Stat, number][]).filter(([,amount])=>!outcome.proEvent||Math.abs(amount)>1e-9).map(([key, amount]) => <span key={key}>{labels[key]} <b>{changeText(amount)}</b></span>)}{outcome.reputation !== 0 && <span>평판 <b>{changeText(outcome.reputation)}</b></span>}{outcome.fatigue !== 0 && <span>피로 <b>{changeText(outcome.fatigue,10)}</b></span>}</div>
        {outcome.selectionBonus!==undefined&&<div className="event-changes"><span>출전평가 보정 <b>{changeText(outcome.selectionBonus)}</b></span></div>}
        {outcome.steal!==undefined&&<div className="event-match-effect">이번 도루 성공 확률 <b>{changeText(outcome.steal*100)}</b></div>}
        {!Object.keys(outcome.stats).length && !outcome.reputation && !outcome.selectionBonus && !outcome.fatigue && !outcome.injury && !outcome.positionChange && !outcome.match && outcome.steal===undefined && !outcome.twoWay && !outcome.transfer && !outcome.proEvent?.action && <p>능력치·피로 변화가 없습니다.</p>}
        {outcome.proEvent?.action&&<div className="info-box">{outcome.proEvent.action.kind==="trial"?<>{positions[outcome.proEvent.action.target!]} 평가 · {dateLabel(outcome.proEvent.action.until!)} 종료 예정<br/>현재 역할과 훈련 배분을 유지하며 정상 훈련과 적성을 확인한 뒤 전환 여부를 직접 선택합니다.</>:outcome.proEvent.action.kind==="request"?<>평가 출전 검토 · {dateLabel(outcome.proEvent.action.until!)}까지<br/>실제 자격·경쟁·몸 상태에 따라 기회를 검토합니다. 출전·승격·정식 전환은 보장되지 않습니다.</>:<>보직 평가 결정 완료 · {outcome.proEvent.action.kind==="accepted"?positions[outcome.proEvent.action.target!]+"로 전환":"기존 역할 유지"}<br/>실제 기록과 훈련 배분을 이어갑니다.</>}</div>}
        {outcome.twoWay && <div className="info-box">투타 겸업 시작 · {positions[outcome.twoWay.pitchingPosition]} / {positions[outcome.twoWay.battingPosition]}<br />양쪽 출전 기록을 모두 보관합니다. 한 주에 타격·투구 모두 출전하면 추가 피로가 쌓입니다.</div>}
        {outcome.transfer && <div className="info-box">{outcome.transfer.from} → {outcome.transfer.to}<br />{outcome.transfer.status === "scheduled" ? `${dateLabel(outcome.transfer.effectiveDate)} 합류 예정 · 현재 학교에서 이번 시즌을 마무리합니다.` : "합류 완료 · 적응 기간은 실제 훈련에 참여한 첫 2주입니다."}</div>}
        {outcome.positionChange && <p>포지션 변경: {positions[outcome.positionChange.from]} → {positions[outcome.positionChange.to]}</p>}
        {outcome.match && <MatchChanges effect={outcome.match} batting={outcome.scene?.batting ?? false} />}
        <SwingChoice state={state} outcome={outcome} onSwing={onSwing}/>
        <div className="modal-actions"><button className="primary" onClick={onDone}>확인</button></div>
      </> : <>{allstarResult?(allstarEntry?<AllstarResult state={state!} entry={allstarEntry}/>:<p>올스타 경기 기록이 없습니다.</p>):<p>{event?.description}</p>}{event?.transferOffers?.map(offer => <section className="event-scene" key={offer.teamId}><b>{offer.name} · {offer.kind === "strong" ? "전력 상위권 학교" : "포지션 경쟁이 적은 학교"}</b><span>현재 팀 전력 {scoreText(offer.strength)} · 다음 학년 포지션 경쟁 선수 능력 {scoreText(offer.competition)}</span>{offer.twoWay && <span>투타 겸업을 검토할 수 있는 선수로 관심을 보이고 있습니다.</span>}</section>)}<div className={allstarResult?"modal-actions":"career-event-choices"}>{(allstarResult?[{id:event?.choices.find(choice=>choice.id==="remember")?.id??event?.choices[0]?.id??"remember",label:"확인"}]:event?.choices)?.map(choice => <button key={choice.id} disabled={disabled} onClick={() => { try { setChoiceError(""); submitChoice(choosing,disabled,()=>onChoose(choice.id)); } catch(error) { setChoiceError(error instanceof Error?error.message:"선택을 처리하지 못했습니다. 다시 선택해 주세요."); } }}><b>{choice.label}</b></button>)}</div></>}
    </div>
  </dialog>;
}
