// 경기 중 타석 이벤트의 "직접 승부"(풀카운트 타격 미니게임) 규칙.
// 미니게임은 접촉 등급(타이밍)만 정하고, 실제 타구 결과는 이번 타석의 엔진 확률(능력치·상대 투수·선택 효과)로 굴린다.
// 그렇게 정한 최종 결과를 matchEffect.swing에 저장하면 경기 엔진이 그 타석을 그대로 기록한다.
import {clamp} from './engine';
import type {GameState, Player} from './types';

export const swingResults = ['walk', 'strikeout', 'single', 'double', 'triple', 'homerun', 'groundout', 'flyout'] as const;
export type SwingResult = typeof swingResults[number];
export type SwingContactGrade = 'perfect' | 'good' | 'weak';
type HitProbabilities = {bb: number; hit: number; hr: number; double: number; triple: number; k: number};

// hit: 볼넷이 아닐 때 안타 확률. hr·double·triple: 안타 중 비율(엔진과 같은 의미).
export const swingContactRules: Record<SwingContactGrade, {hit: (base: number) => number; hr: (base: number) => number; double: (base: number) => number; triple: (base: number) => number; groundShare: number}> = {
  perfect: {hit: h => clamp(.55 + h * 1.3, .7, .95), hr: r => clamp(r * 3 + .05, .08, .65), double: d => d * 1.3, triple: t => t, groundShare: .3},
  good: {hit: h => clamp(h * 2, .3, .75), hr: r => r * 1.2, double: d => d, triple: t => t, groundShare: .45},
  weak: {hit: h => h * .45, hr: () => 0, double: d => d * .4, triple: () => 0, groundShare: .6},
};

// rolls는 0~1 난수 세 개: 안타 여부, 안타 종류, 아웃 종류(땅볼/뜬공).
export function swingContactResult(probabilities: HitProbabilities, grade: SwingContactGrade, rolls: [number, number, number]): SwingResult {
  const rule = swingContactRules[grade];
  if (rolls[0] >= rule.hit(probabilities.hit)) return rolls[2] < rule.groundShare ? 'groundout' : 'flyout';
  const hr = clamp(rule.hr(probabilities.hr), 0, 1), double = Math.min(1 - hr, rule.double(probabilities.double)), triple = Math.min(1 - hr - double, rule.triple(probabilities.triple));
  const kind = rolls[1];
  return kind < hr ? 'homerun' : kind < hr + double ? 'double' : kind < hr + double + triple ? 'triple' : 'single';
}

// 엔진의 타석 판정(볼넷 → 안타 → 종류, 아웃 → 삼진)이 정해진 결과로만 흐르도록 확률을 고정한다.
// 난수는 평소처럼 소비하므로 이후 경기 진행의 난수 순서는 일반 타석과 같다.
export function forcedSwingProbabilities<T extends HitProbabilities>(base: T, result?: SwingResult): T {
  if (!result) return base;
  const none = {...base, bb: 0, hit: 0, hr: 0, double: 0, triple: 0, k: 0};
  switch (result) {
    case 'walk': return {...none, bb: 1};
    case 'strikeout': return {...none, k: 1};
    case 'groundout': case 'flyout': return none;
    case 'single': return {...none, hit: 1};
    case 'double': return {...none, hit: 1, double: 1};
    case 'triple': return {...none, hit: 1, triple: 1};
    case 'homerun': return {...none, hit: 1, hr: 1};
  }
}

// 방금 선택한 이벤트 결과가 프로 타석 장면이고, 그 타석이 아직 진행 전이면 직접 승부를 할 수 있다.
export function matchSwingTarget(s: GameState) {
  const outcome = s.pendingEventOutcome, scene = outcome?.scene, m = s.matchProgress;
  if (s.careerMode !== 'pro' || !outcome?.proEvent || !scene?.batting || scene.running || !m || m.gameId !== scene.gameId) return;
  const batterId = m.sides[m.battingSide].order[m.battingIndex[m.battingSide] % 9], pitcherId = m.pitchers[1 - m.battingSide];
  if (batterId !== s.playerId || batterId !== scene.batterId || pitcherId !== scene.pitcherId) return;
  if (s.matchEffect?.swing && s.matchEffect.gameId === m.gameId && s.matchEffect.batterId === batterId) return;
  const player = (id: string) => s.players.find(p => p.id === id) as Player;
  return {gameId: m.gameId, batter: player(batterId), pitcher: player(pitcherId), defense: m.defense[1 - m.battingSide], arm: m.arm[1 - m.battingSide], effect: s.matchEffect?.gameId === m.gameId && s.matchEffect.batterId === batterId ? s.matchEffect : undefined};
}

export function applyMatchSwing(input: GameState, result: SwingResult): GameState {
  if (!swingResults.includes(result)) throw new Error('유효하지 않은 승부 결과입니다.');
  const target = matchSwingTarget(input);
  if (!target) throw new Error('직접 승부할 수 있는 타석이 아닙니다.');
  const s = structuredClone(input);
  // 선택지의 확률 효과는 결과를 정할 때 이미 반영했으므로, 같은 타석 효과에 최종 결과만 덧붙인다.
  s.matchEffect = {...target.effect, swing: result, gameId: target.gameId, batterId: target.batter.id, pitcherId: target.pitcher.id};
  if (s.pendingEventOutcome) s.pendingEventOutcome = {...s.pendingEventOutcome, swing: result};
  return s;
}
