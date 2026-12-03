'use client';
// 경기 중 타석 이벤트의 "직접 승부": 풀카운트 승부구를 직접 쳐서 이번 타석 결과를 정한다.
// 접촉 등급은 타이밍으로, 실제 타구 결과는 이번 타석의 엔진 확률(능력치·상대 투수·선택 효과)로 정한다.
import {useEffect, useRef, useState} from 'react';
import {applyMatchEffect} from '../../lib/sim/event-system';
import {effective, probabilities} from '../../lib/sim/engine';
import {matchSwingTarget, swingContactResult, type SwingResult} from '../../lib/sim/match-swing';
import type {GameState} from '../../lib/sim/types';
import {createAtBatScene, freshHud, type AtBatScene, type Hud, type InPlayOutcome} from './at-bat/scene';

export default function MatchSwing({state, onResult}: {state: GameState; onResult: (result: SwingResult) => void}) {
  const mount = useRef<HTMLDivElement>(null), sceneRef = useRef<AtBatScene | null>(null);
  const resultRef = useRef(onResult);
  const [hud, setHud] = useState<Hud>(freshHud);
  const [target] = useState(() => matchSwingTarget(state));
  useEffect(() => { resultRef.current = onResult; }, [onResult]);

  useEffect(() => {
    const host = mount.current; if (!host || !target) return;
    const scene = createAtBatScene(host, {hud: setHud, stats: () => {}});
    sceneRef.current = scene;
    const batter = effective(target.batter), pitcher = effective(target.pitcher);
    const chances = applyMatchEffect(probabilities(batter, pitcher, target.defense, target.arm), target.effect);
    const decide = (grade: 'perfect' | 'good' | 'weak') => swingContactResult(chances, grade, [Math.random(), Math.random(), Math.random()]) as InPlayOutcome;
    // 결과 연출이 끝나면 확정한다.
    scene.startAtBat({fullCount: true, velocity: pitcher.velocity, decide, onEnd: result => resultRef.current(result)});
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat) return;
      event.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); scene.swing();
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); sceneRef.current = null; scene.dispose(); };
  }, [target]);

  if (!target) return <p>이 타석은 이미 진행되어 직접 승부할 수 없습니다.</p>;
  return <section className="ab-embedded" aria-label="직접 승부">
    <div className="ab-stage" onPointerDown={event => { event.preventDefault(); sceneRef.current?.swing(); }}>
      <div ref={mount} className="ab-canvas"/>
      <div className="ab-scoreboard" aria-live="polite">
        <span>B <b>{'●'.repeat(Math.min(3, hud.balls))}{'○'.repeat(Math.max(0, 3 - hud.balls))}</b></span>
        <span>S <b>{'●'.repeat(Math.min(2, hud.strikes))}{'○'.repeat(Math.max(0, 2 - hud.strikes))}</b></span>
        {hud.speed !== null && <span className="ab-speed">{hud.pitchName ? `${hud.pitchName} ` : ''}{hud.speed} km/h</span>}
      </div>
      <div className="ab-stats">{target.batter.name} vs {target.pitcher.name}</div>
      {hud.feedback && <div key={hud.feedback} className="ab-feedback">{hud.feedback}</div>}
      {hud.result && <div key={hud.result} className="ab-result">{hud.result}</div>}
    </div>
    <p className="ab-embedded-hint">풀카운트 승부구입니다. 공이 플레이트에 닿는 순간 스페이스바나 화면을 눌러 스윙하세요. 존 밖 공은 참으면 볼넷, 존 안 공을 보내면 삼진, 파울이면 한 구 더 승부합니다.</p>
  </section>;
}
