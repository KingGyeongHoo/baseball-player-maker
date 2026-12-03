'use client';
// 3D 타석 시범 페이지: 직접 타격과 결과 연출. 장면 로직은 at-bat/scene.ts에 있다.
import {useEffect, useRef, useState} from 'react';
import {createAtBatScene, freshHud, freshStats, outcomes, weighted, type AtBatScene, type BatStats, type Hud, type Outcome} from './at-bat/scene';

type Mode = 'bat' | 'watch';
const idle = {start: () => {}, swing: () => {}, busy: () => false, stop: () => {}, playWatch: () => {}, setSpeed: () => {}};

export default function AtBatDemo() {
  const mount = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Pick<AtBatScene, 'swing' | 'busy' | 'stop' | 'playWatch' | 'setSpeed'> & {start: () => void}>(idle);
  const [hud, setHud] = useState<Hud>(freshHud);
  const [slow, setSlow] = useState(false);
  const [current, setCurrent] = useState<Outcome | null>(null);
  const [mode, setMode] = useState<Mode>('bat');
  const [stats, setStats] = useState<BatStats>(freshStats);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const host = mount.current; if (!host) return;
    const scene = createAtBatScene(host, {hud: setHud, stats: setStats});
    sceneRef.current = {...scene, start: () => scene.startAtBat()};
    return () => { sceneRef.current = idle; scene.dispose(); };
  }, []);

  useEffect(() => { sceneRef.current.setSpeed(slow ? .4 : 1); }, [slow]);
  // ?play=homerun 처럼 링크로 바로 재생한다.
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('play');
    const outcome = outcomes.find(o => o.id === requested)?.id;
    if (!outcome) return;
    const timer = window.setTimeout(() => { setMode('watch'); setCurrent(outcome); sceneRef.current.playWatch(outcome); }, 300);
    return () => window.clearTimeout(timer);
  }, []);

  const play = (outcome: Outcome) => { setCurrent(outcome); sceneRef.current.playWatch(outcome); };
  const random = () => play(weighted(outcomes.map(o => [o.id, o.weight] as [Outcome, number])));
  // 스페이스바·화면 탭: 타석 중이면 스윙, 아니면 새 타석 시작
  const act = () => {
    if (sceneRef.current.busy()) sceneRef.current.swing();
    else { setStarted(true); sceneRef.current.start(); }
  };
  useEffect(() => {
    if (mode !== 'bat') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      event.preventDefault(); (document.activeElement as HTMLElement | null)?.blur();
      if (sceneRef.current.busy()) sceneRef.current.swing();
      else { setStarted(true); sceneRef.current.start(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode]);
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    sceneRef.current.stop(); setCurrent(null); setStarted(false); setMode(next);
  };
  const average = stats.pa - stats.bb ? (stats.hits / (stats.pa - stats.bb)).toFixed(3).replace(/^0/, '') : '.000';

  return <main className="ab-page">
    <header className="ab-header">
      <h1>타석 3D <span>시범</span></h1>
      <div className="ab-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'bat'} onClick={() => switchMode('bat')}>직접 타격</button>
        <button type="button" role="tab" aria-selected={mode === 'watch'} onClick={() => switchMode('watch')}>결과 연출</button>
      </div>
      <p>{mode === 'bat'
        ? '공이 플레이트에 닿는 순간에 맞춰 스페이스바(또는 화면 탭)로 스윙하세요. 직구·체인지업·커브는 구속이 달라 타이밍이 다르고, 존 밖 공은 참으면 볼입니다.'
        : '경기 엔진이 정한 타석 결과를 3D로 보여줍니다. 아직 실제 경기 기록과는 연결되지 않았습니다.'}</p>
    </header>
    <div className="ab-stage" onPointerDown={mode === 'bat' ? event => { event.preventDefault(); act(); } : undefined}>
      <div ref={mount} className="ab-canvas"/>
      <div className="ab-scoreboard" aria-live="polite">
        <span>B <b>{'●'.repeat(Math.min(3, hud.balls))}{'○'.repeat(Math.max(0, 3 - hud.balls))}</b></span>
        <span>S <b>{'●'.repeat(Math.min(2, hud.strikes))}{'○'.repeat(Math.max(0, 2 - hud.strikes))}</b></span>
        {hud.speed !== null && <span className="ab-speed">{hud.pitchName ? `${hud.pitchName} ` : ''}{hud.speed} km/h</span>}
      </div>
      {mode === 'bat' && stats.pa > 0 && <div className="ab-stats">{stats.pa}타석 {stats.hits}안타 · 타율 {average} · 홈런 {stats.hr} · 삼진 {stats.k} · 볼넷 {stats.bb}</div>}
      {hud.feedback && <div key={hud.feedback} className="ab-feedback">{hud.feedback}</div>}
      {hud.result && <div key={hud.result} className="ab-result">{hud.result}</div>}
      {mode === 'bat' && !hud.playing && <div className="ab-hint">{started ? '스페이스바나 화면을 눌러 다음 타석' : '스페이스바나 화면을 눌러 타석 시작'}</div>}
      {mode === 'watch' && !current && <div className="ab-hint">아래에서 결과를 골라 타석을 시작하세요</div>}
    </div>
    <div className="ab-controls">
      {mode === 'bat' ? <>
        <button type="button" className="ab-primary" onClick={() => { setStarted(true); sceneRef.current.start(); }} disabled={hud.playing}>{started ? '다음 타석' : '타석 시작'}</button>
        <button type="button" className="ab-swing" onPointerDown={event => { event.preventDefault(); sceneRef.current.swing(); }} disabled={!hud.playing}>스윙</button>
        <button type="button" onClick={() => setStats(freshStats)} disabled={hud.playing || stats.pa === 0}>기록 초기화</button>
      </> : <>
        <button type="button" className="ab-primary" onClick={random} disabled={hud.playing}>랜덤 타석</button>
        {outcomes.map(o => <button type="button" key={o.id} onClick={() => play(o.id)} disabled={hud.playing} aria-pressed={current === o.id}>{o.label}</button>)}
      </>}
      <label className="ab-toggle"><input type="checkbox" checked={slow} onChange={e => setSlow(e.target.checked)}/> 슬로모션</label>
    </div>
  </main>;
}
