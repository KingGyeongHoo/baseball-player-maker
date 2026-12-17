import type { GameState, Player, ProLevel, RecordLine } from "./types";
import type { ProWarAssessment, ProWarLine } from "./pro-types";
import { validFieldingRecord } from "./fielding";
import {teamClub} from "./team-ids";
import {hitWeights,runExpectancyRules,type HitEvent} from "./run-expectancy";

// FanGraphs fWAR 방식. 능력치·피로·평판·등록 상태는 넣지 않고 실제 기록만 쓴다.
//  야수: (wRAA + wSB + 수비 + 포지션 보정 + 리그 보정 + 대체 선수) ÷ 1승당 득점
//  투수: FIP 기준 실점 ÷ 투수별 1승당 득점 + 대체 선수(선발 .380·구원 .470 승률) + 리그 보정
//  타격 가중치는 그 시즌 RE24 집계(run-expectancy)에서, 대체 선수 총량은 2430경기당 1000승(야수 57%·투수 43%)으로 잡는다.
//  시뮬레이션에 없는 사구·희생타·병살·주루 추가 진루와, 기록하지 않는 레버리지(gmLI)는 빠진다.
export const proWarRules = {
  replacementWarPerGame: 1000 / 2430,
  positionPlayerShare: .57,
  pitcherShare: .43,
  starterReplacementPerNine: .12,
  relieverReplacementPerNine: .03,
  runSB: .2,
  caughtStealingPenalty: .075,
  // 시즌 초 표본이 0에 가까울 때만 쓰는 리그 기준값
  leaguePriorPA: 600,
  leaguePriorIP: 180,
  leagueBattingRate: .28,
  leagueFipCore: .9,
  leagueRa9: 4,
  scoreAtZero: 71,
  scorePerWin: 2,
  farmWeight: 0.35,
  relieverWinScale: 3,
  fieldingRunValue: 0.75,
  /** 한 시즌 전 경기 기준 포지션 보정(점) */
  positionalRuns: { C:12.5,SS:7.5,CF:2.5,"2B":2.5,"1B":-12.5,"3B":2.5,LF:-7.5,RF:-7.5,DH:-17.5 },
  /** 일정표가 없을 때 팀당 경기 수 */
  scheduleGames: { first: 144, second: 117 },
  fieldingPriorChances: 500,
} as const;

type League = {
  weights: Record<HitEvent, number>; battingRate: number;
  runSB: number; runCS: number; stealRate: number;
  fipCore: number; ra9: number; runsPerWin: number;
  fieldingResidual: number; seasonOuts: number;
  /** 타석당 리그 보정 + 대체 선수 득점 */
  batterAdjustment: number;
  /** 9이닝당 투수 리그 보정(승) */
  pitcherCorrection: number;
};
export type ProWarContext = { year: number } & Record<ProLevel, League>;
type Source = { record: RecordLine; starter: boolean };
const rules = proWarRules;
function validBatting(r: RecordLine) {
  const b = r.batting;
  return [b.PA, b.AB, b.H, b.BB, b["2B"], b["3B"], b.HR].every(n => Number.isFinite(n) && n >= 0)
    && b.PA > 0 && b.AB + b.BB > 0 && b.PA >= b.AB + b.BB && b.H <= b.AB
    && b["2B"] + b["3B"] + b.HR <= b.H;
}
function validPitching(r: RecordLine) {
  const q = r.pitching;
  return [q.BF, q.outs, q.HR, q.BB, q.SO, q.ER].every(n => Number.isFinite(n) && n >= 0)
    && q.BF > 0 && q.SO <= q.outs && q.outs <= q.BF && q.HR + q.BB + q.SO <= q.BF;
}
const singles = (r: RecordLine) => r.batting.H - r.batting["2B"] - r.batting["3B"] - r.batting.HR;
function weightedHits(r: RecordLine, w: Record<HitEvent, number>) {
  const b = r.batting;
  return b.BB * w.BB + singles(r) * w["1B"] + b["2B"] * w["2B"] + b["3B"] * w["3B"] + b.HR * w.HR;
}
const fipCoreRuns = (r: RecordLine) => 13 * r.pitching.HR + 3 * r.pitching.BB - 2 * r.pitching.SO;
const isStarter = (p: Player) => (p.twoWay?.pitchingPosition ?? p.position) === "SP";

function gamesPerTeam(s: GameState, level: ProLevel) {
  const games = s.calendar.events.filter(g => g.competitionId === (level === "first" ? "pro-first" : "pro-second"));
  const teams = new Set(games.flatMap(g => [g.homeTeamId, g.awayTeamId])).size;
  return teams ? games.length * 2 / teams : rules.scheduleGames[level];
}

type Runs = { batting: number; baserunning: number; fielding: number; positional: number };
function positionRuns(r: RecordLine, league: Pick<League, "weights" | "battingRate" | "runSB" | "runCS" | "stealRate" | "fieldingResidual" | "seasonOuts">): Runs {
  const runs: Runs = { batting: 0, baserunning: 0, fielding: 0, positional: 0 };
  if (validBatting(r)) {
    const b = r.batting;
    runs.batting = weightedHits(r, league.weights) - league.battingRate * b.PA;
    runs.baserunning = (b.SB ?? 0) * league.runSB + (b.CS ?? 0) * league.runCS - league.stealRate * (singles(r) + b.BB);
  }
  if (validFieldingRecord(r.fielding)) {
    const f = r.fielding;
    runs.fielding = (f.plays - f.expectedPlays - league.fieldingResidual * f.chances) * rules.fieldingRunValue;
    for (const [pos, outs] of Object.entries(f.outs))
      runs.positional += (rules.positionalRuns[pos as keyof typeof rules.positionalRuns] ?? 0) * outs! / league.seasonOuts;
  }
  return runs;
}
/** 투수 FIP 기준 실점(리그 평균 대비)과 투수별 1승당 득점 */
function pitcherRuns(r: RecordLine, league: Pick<League, "fipCore" | "ra9" | "runsPerWin">) {
  const ip = r.pitching.outs / 3, runs = (league.fipCore * ip - fipCoreRuns(r)) / 9;
  const appearances = r.games?.pitching;
  if (!ip || !appearances) return { runs, ip, runsPerWin: league.runsPerWin };
  // FanGraphs 투수별 RPW: 그 투수가 던진 이닝만큼은 자기 FIP 환경으로 계산한다
  const fip = fipCoreRuns(r) / ip + league.ra9 - league.fipCore, perGame = Math.min(9, ip / appearances);
  const runsPerWin = Math.max(league.runsPerWin / 2, (((18 - perGame) * league.ra9 + perGame * fip) / 18 + 2) * 1.5);
  return { runs, ip, runsPerWin };
}
const replacementPerNine = (starter: boolean) => starter ? rules.starterReplacementPerNine : rules.relieverReplacementPerNine;

function leagueFor(sources: Source[], weights: Record<HitEvent, number>, seasonOuts: number): League {
  let pa = 0, weighted = 0, ip = 0, core = 0, runs = 0, chances = 0, residual = 0, sb = 0, cs = 0, onFirst = 0;
  for (const { record: r } of sources) {
    if (validBatting(r)) { pa += r.batting.PA; weighted += weightedHits(r, weights); sb += r.batting.SB ?? 0; cs += r.batting.CS ?? 0; onFirst += singles(r) + r.batting.BB; }
    if (validPitching(r)) { ip += r.pitching.outs / 3; core += fipCoreRuns(r); runs += r.pitching.ER; }
    if (validFieldingRecord(r.fielding)) { chances += r.fielding.chances; residual += r.fielding.plays - r.fielding.expectedPlays; }
  }
  const ra9 = (runs * 9 + rules.leagueRa9 * rules.leaguePriorIP) / (ip + rules.leaguePriorIP);
  const runCS = -(2 * ra9 / 27 + rules.caughtStealingPenalty);
  const base = {
    weights,
    battingRate: (weighted + rules.leagueBattingRate * rules.leaguePriorPA) / (pa + rules.leaguePriorPA),
    runSB: rules.runSB, runCS, stealRate: onFirst ? (sb * rules.runSB + cs * runCS) / onFirst : 0,
    fipCore: (core + rules.leagueFipCore * rules.leaguePriorIP) / (ip + rules.leaguePriorIP),
    ra9, runsPerWin: 1.5 * ra9 + 3,
    fieldingResidual: residual / (chances + rules.fieldingPriorChances),
    seasonOuts,
  };
  // 리그 전체 야수 WAR = 총량의 57%, 투수 WAR = 43%가 되도록 대체 선수·리그 보정을 맞춘다.
  // 시즌 초 기준값(가상 600타석·180이닝, 평균 선수)도 리그에 넣어 한두 명이 리그 전체가 되지 않게 한다.
  const pool = rules.replacementWarPerGame * ip / 18;
  let batterRuns = 0, pitcherWins = 0;
  for (const { record: r, starter } of sources) {
    const n = positionRuns(r, base);
    batterRuns += n.batting + n.baserunning + n.fielding + n.positional;
    if (validPitching(r)) { const p = pitcherRuns(r, base); pitcherWins += p.runs / p.runsPerWin + replacementPerNine(starter) * p.ip / 9; }
  }
  return {
    ...base,
    batterAdjustment: (rules.positionPlayerShare * pool * base.runsPerWin - batterRuns) / (pa + rules.leaguePriorPA),
    pitcherCorrection: (rules.pitcherShare * pool - pitcherWins) / ((ip + rules.leaguePriorIP) / 9),
  };
}

function seasonSources(s: GameState, level: ProLevel, year: number): Source[] {
  const current = year === s.calendar.seasonYear, seen = new Set<string>(), rows: Source[] = [];
  for (const p of current ? s.players : [...s.players, ...(s.proWorld?.archive ?? [])]) {
    if (!p.professional || seen.has(p.id)) continue;
    seen.add(p.id);
    const record = current ? p.seasonByLevel?.[level] : p.career.find(row => row.year === year && row.careerMode === "pro")?.byLevel?.[level];
    if (!record) continue;
    const role = current ? undefined : p.professional.assessments?.find(row => row.year === year)?.role;
    rows.push({ record, starter: role ? role === "선발" : isStarter(p) });
  }
  const retired = s.proWorld?.retiredRecords?.[`${year}:${level}`];
  if (retired) rows.push({ record: retired, starter: false });
  return rows;
}

// 시즌 정산과 화면 표시가 같은 리그 기준을 쓴다. 은퇴 선수 합계도 넣어 은퇴로 기준이 바뀌지 않게 한다.
// 지난 시즌(year)은 선수별 시즌 기록과 보관된 은퇴 합계로 다시 만든다.
export function createProWarContext(s: GameState, year = s.calendar.seasonYear): ProWarContext {
  const league = (level: ProLevel) => leagueFor(seasonSources(s, level, year), hitWeights(s, level, year),
    (year === s.calendar.seasonYear ? gamesPerTeam(s, level) : rules.scheduleGames[level]) * 27);
  return { year, first: league("first"), second: league("second") };
}

const emptyLine = (): ProWarLine => ({ batting: 0, baserunning: 0, pitching: 0, fielding: 0, positional: 0, adjustment: 0, pa: 0, outs: 0, bf: 0, fieldingChances: 0, fieldingOuts: 0 });
function warLine(r: RecordLine | undefined, league: League, starter: boolean): ProWarLine {
  const line = emptyLine();
  if (!r) return line;
  const runs = positionRuns(r, league), rpw = league.runsPerWin;
  line.batting = runs.batting / rpw; line.baserunning = runs.baserunning / rpw;
  line.fielding = runs.fielding / rpw; line.positional = runs.positional / rpw;
  if (validBatting(r)) { line.pa = r.batting.PA; line.adjustment = league.batterAdjustment * line.pa / rpw; }
  if (validPitching(r)) {
    line.outs = r.pitching.outs; line.bf = r.pitching.BF;
    const p = pitcherRuns(r, league);
    line.pitching = p.runs / p.runsPerWin + (replacementPerNine(starter) + league.pitcherCorrection) * p.ip / 9;
  }
  if (validFieldingRecord(r.fielding)) {
    line.fieldingChances = r.fielding.chances;
    line.fieldingOuts = Object.values(r.fielding.outs).reduce((sum, n) => sum + n!, 0);
  }
  return line;
}

const defaultLeague = (level: ProLevel): League => ({
  weights: { ...runExpectancyRules.defaultHitWeights }, battingRate: rules.leagueBattingRate,
  runSB: rules.runSB, runCS: -(2 * rules.leagueRa9 / 27 + rules.caughtStealingPenalty), stealRate: 0,
  fipCore: rules.leagueFipCore, ra9: rules.leagueRa9, runsPerWin: 1.5 * rules.leagueRa9 + 3,
  fieldingResidual: 0, seasonOuts: rules.scheduleGames[level] * 27, batterAdjustment: 0, pitcherCorrection: 0,
});

// WAR accumulates from actual events, without annualizing a small sample or
// mixing in OVR, fatigue, reputation or registration status.
export function proWarAssessment(p: Player, context: ProWarContext = { year: 0, first: defaultLeague("first"), second: defaultLeague("second") }, starter = isStarter(p)): ProWarAssessment {
  const first = warLine(p.seasonByLevel?.first, context.first, starter);
  const second = warLine(p.seasonByLevel?.second, context.second, starter);
  const equivalentWins = levelWarValue(first, false) + levelWarValue(second, false);
  const score = Math.max(0, Math.min(100, rules.scoreAtZero + rules.scorePerWin * equivalentWins));
  return { version: 4, score, equivalentWins, first, second };
}

export function emptyProWarAssessment(): ProWarAssessment {
  return { version: 4, score: rules.scoreAtZero, equivalentWins: 0, first: emptyLine(), second: emptyLine() };
}

// Components are raw even in old saves. Season rankings and salary never
// inherit the bullpen multiplier used for career credit.
export function rawSeasonWar(war: ProWarAssessment) {
  return levelWarValue(war.first, false) + levelWarValue(war.second, false);
}

/** 야수 WAR: 타격 + 주루 + 수비 + 포지션 보정 + 리그·대체 선수 보정 */
export function positionPlayerWar(line: ProWarLine) {
  return line.batting + (line.baserunning ?? 0) + line.fielding + line.positional + (line.adjustment ?? 0);
}
export function levelWarValue(line: ProWarLine, relief: boolean) {
  return positionPlayerWar(line) + line.pitching * (relief ? rules.relieverWinScale : 1);
}

export function singleGameWar(record: RecordLine, context: ProWarContext, level: ProLevel, starter = false) {
  return levelWarValue(warLine(record, context[level], starter), false);
}

// 구단별 1군 시즌 WAR은 실제 값으로 저장한다. 구원 3배는 누적 합산 때만
// 적용하도록 투구 WAR을 따로 남긴다.
export function firstTeamClubWar(p: Player, context: ProWarContext, starter = isStarter(p)) {
  const entries = Object.entries(p.seasonByClub ?? {}).filter(([, row]) => row.first.batting.PA > 0 || row.first.pitching.BF > 0 || row.first.fielding?.chances);
  const club = p.professional?.contract?.club ?? teamClub(p.teamId);
  const seasonLine = warLine(p.seasonByLevel?.first, context.first, starter);
  const lines: [string, ProWarLine][] = entries.length ? entries.map(([id, row]) => [id, warLine(row.first, context.first, starter)])
    : club >= 0 && (seasonLine.pa || seasonLine.bf || seasonLine.fieldingOuts) ? [[String(club), seasonLine]] : [];
  return {
    total: Object.fromEntries(lines.map(([id, line]) => [id, levelWarValue(line, false)])),
    pitching: Object.fromEntries(lines.map(([id, line]) => [id, line.pitching])),
  };
}

export function validProWarAssessment(value: unknown): value is ProWarAssessment {
  if (!value || typeof value !== "object") return false;
  const w = value as ProWarAssessment;
  return [1, 2, 3, 4].includes(w.version) && Number.isFinite(w.score) && w.score >= 0 && w.score <= 100 && Number.isFinite(w.equivalentWins)
    && Math.abs(w.score - Math.max(0, Math.min(100, rules.scoreAtZero + rules.scorePerWin * w.equivalentWins))) < 1e-7
    && [w.first, w.second].every(r => r && [r.batting, r.pitching, r.fielding, r.positional].every(Number.isFinite)
      && [r.baserunning, r.adjustment].every(n => n === undefined || Number.isFinite(n))
      && (w.version !== 4 || r.baserunning !== undefined && r.adjustment !== undefined)
      && [r.pa, r.outs, r.bf, r.fieldingChances, r.fieldingOuts].every(n => Number.isInteger(n) && n >= 0))
    && (w.version < 3 || Math.abs(w.equivalentWins - rawSeasonWar(w)) < 1e-7);
}
