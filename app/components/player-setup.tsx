import { useEffect, useRef, useState } from "react";
import PositionPicker from "./position-picker";
import Ballpark from './ballpark';
import { createRandomCareer, createRandomProCareer, kindForPosition, randomPlayerPosition, type PlayerKind } from "@/lib/player-creation";
import {generatePlayerName} from "@/lib/sim/player-names";
import {refreshSavedRetiredNumbers} from "../../lib/career-save";
import {randomJerseyNumber} from "@/lib/jersey-numbers";
import { positionName } from "@/lib/sim/engine";
import type { GameState, Position } from "@/lib/sim/types";

function RandomAssignmentCard({ name, position, mode, number, onReroll, disabled }: { name: string; position: Position | null; mode:"school"|"pro";number:number|null;onReroll:()=>void;disabled:boolean }) {
  return <aside className="random-assignment-card">
    <span className="eyebrow">YOUR FIRST CHAPTER</span><span className="unrevealed-number" aria-hidden="true">{number??"—"}</span>
    <div className="unrevealed-jersey"><svg viewBox="0 0 100 110" aria-hidden="true"><path d="m26 10 16-7q8 9 16 0l16 7 25 23-17 19-6-9v62H24V43l-6 9L1 33Z" fill="currentColor" /><text x="50" y="76" textAnchor="middle" fill="white" fontFamily="Arial, sans-serif" fontSize="30" fontWeight="700">{number??"—"}</text></svg></div>
    <h2>{name.trim() || "나의 선수"}</h2><p className="unrevealed-position">{position ? mode==="school"&&kindForPosition(position)==="pitcher"?"투수 · 보직 자동 배치":positionName(position,mode==="pro"?"pro":undefined) : "포지션을 선택하세요"} · 투타 손은 시작 시 무작위</p>
    <div className="jersey-setting"><span>등번호 <b aria-live="polite">{number??"—"}</b></span><button type="button" className="secondary" onClick={onReroll} disabled={disabled}>등번호 설정</button><p>{mode==="school"?"11~23번에서 무작위 재배정 · 주전이 되면 포지션 번호로 변경됩니다.":"1~69번에서 무작위로 다시 배정합니다. 육성선수로 입단하면 100번대를 달고, 1·2군에 올라가면 이 번호를 답니다."}</p></div>
  </aside>;
}

export default function PlayerSetup({ onStart }: { onStart: (state: GameState) => void }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState<PlayerKind | null>(null);
  const [choices, setChoices] = useState<Record<PlayerKind, Position | null>>({ batter: null, pitcher: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode,setMode]=useState<"school"|"pro">("school");
  const [jerseyNumber,setJerseyNumber]=useState<number|null>(null);
  useEffect(()=>{const timer=setTimeout(()=>setJerseyNumber(randomJerseyNumber("school")),0);return()=>clearTimeout(timer);},[]);
  const creating = useRef(false);
  const position = kind==="pitcher"&&mode==="school"?"SP":kind ? choices[kind] : null;
  const randomizeName = () => { setName(generatePlayerName(Math.random)); setError(""); };
  const randomizePlayer = () => {
    const nextPosition = randomPlayerPosition();
    const nextKind = kindForPosition(nextPosition);
    const nextName = generatePlayerName(Math.random);
    setName(nextName);
    setKind(nextKind);
    setChoices(previous => ({ ...previous, [nextKind]: nextPosition }));
    start(nextName, nextPosition, true);
  };
  // 이름까지 무작위로 정해지는 랜덤 시작만 동명이인 보너스를 받는다
  const start = (playerName = name, playerPosition = position, randomPlayer = false) => {
    if (creating.current) return;
    if (!playerName.trim()) { setError("선수 이름을 입력해 주세요."); return; }
    if (!playerPosition) { setError("투수·타자와 희망 포지션을 선택해 주세요."); return; }
    creating.current = true;
    setBusy(true);
    setError("");
    setTimeout(async () => {
      try { const created=mode==="school"?createRandomCareer(playerName,playerPosition,globalThis.crypto,jerseyNumber??undefined,undefined,randomPlayer):createRandomProCareer(playerName,playerPosition,jerseyNumber??undefined,globalThis.crypto,undefined,randomPlayer);onStart(await refreshSavedRetiredNumbers(created)); }
      catch (error) { setError(error instanceof Error ? error.message : "선수 생성에 실패했습니다. 다시 시도해 주세요."); creating.current = false; setBusy(false); }
    }, 30);
  };

  return <>
    <div className="page-kicker"><span>YOUR CAREER STARTS HERE</span><span>2027 HIGH SCHOOL SEASON</span></div>
    <section className="setup-hero creation-hero">
      <div className="hero-copy"><span className="outline-tag">고교 야구 인생 시뮬레이션</span><h1>선수 만들기</h1><p>학교와 능력치는 무작위로 결정됩니다.</p></div>
      <div className="creation-hero-field"><Ballpark /></div><div className="hero-caption">EVERY LEGEND<br /><b>STARTS SOMEWHERE.</b></div>
    </section>
    <div className="creation-layout">
      <section className="panel player-creation-panel">
        <div className="creation-mode-section"><div className="career-mode-picker" role="group" aria-label="시작할 커리어 선택">
          <button type="button" className={mode==="school"?"selected":""} aria-pressed={mode==="school"} disabled={busy} onClick={()=>{setMode("school");setJerseyNumber(randomJerseyNumber("school",jerseyNumber));}}><b>고교 선수로 시작하기</b><span>3년 동안 성장시켜 더 높은 능력치로 프로 입성을 노릴 수 있습니다.</span></button>
          <button type="button" className={mode==="pro"?"selected":""} aria-pressed={mode==="pro"} disabled={busy} onClick={()=>{setMode("pro");setJerseyNumber(randomJerseyNumber("pro",jerseyNumber));}}><b>프로 선수로 시작하기</b><span>무작위 능력치로 프로에 도전합니다. 현재 보직 기량에 따라 정식선수 또는 신고선수로 입단합니다.</span></button>
        </div></div>
        <div className="panel-heading"><div><span className="eyebrow">NEW PLAYER</span><h2>나의 선수 만들기</h2></div><button type="button" className="primary" disabled={busy} onClick={randomizePlayer}>{mode==="school"?"랜덤 고교 선수로 시작":"랜덤 프로 선수로 시작"}</button></div>
        <form className="player-creation-form" onSubmit={event => { event.preventDefault(); start(); }}>
          <div className="creation-name"><label htmlFor="creation-player-name">선수 이름</label><div className="creation-name-controls"><input id="creation-player-name" value={name} onChange={event => setName(event.target.value)} maxLength={16} placeholder="이름을 입력하세요" autoComplete="off" required disabled={busy} /><button type="button" className="secondary" onClick={randomizeName} disabled={busy}>랜덤 이름 생성</button></div></div>
          <PositionPicker kind={kind} value={position} onKindChange={setKind} onChange={value => { if (kind) setChoices(previous => ({ ...previous, [kind]: value })); }} disabled={busy} mode={mode}/>
          {error && <p role="alert" className="error">{error}</p>}
          <div className="creation-start"><button className="primary start-button" type="submit" disabled={busy || !name.trim() || !position}><span>{busy ? "나의 선수와 소속을 배정하는 중…" : "나의 커리어 시작하기"}</span><span aria-hidden="true">→</span></button>
          </div>
        </form>
      </section>
      <RandomAssignmentCard name={name} position={position} mode={mode} number={jerseyNumber} onReroll={()=>setJerseyNumber(randomJerseyNumber(mode,jerseyNumber))} disabled={busy}/>
    </div>
  </>;
}
