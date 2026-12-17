import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const require = createRequire(import.meta.url);
const e = require("../.test-build/lib/sim/engine.js");
const pc = require("../.test-build/lib/sim/pro-career.js");
const war = require("../.test-build/lib/sim/pro-war.js");
const a = require("../.test-build/lib/sim/pro-assessment.js");
const market = require("../.test-build/lib/sim/pro-market.js");
const life = require("../.test-build/lib/sim/pro-season.js");
const save = require("../.test-build/lib/career-save.js");
const { careerContractSummary } = require("../.test-build/lib/career-summary.js");
const Assessments = require("../.test-build/app/components/pro-assessments.js").default;
const retired = require("../.test-build/lib/sim/retired-records.js");
const fielding = require("../.test-build/lib/sim/fielding.js");
e.params["pro_events.enabled"]=0;e.params["events.focus_chance"]=0;
const template = pc.acknowledgeCareer(pc.createProfessionalDemo("war-adjustment", "기여도", "SS"));
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-7, `${x} != ${y}`);

function batting(kind = "average", scale = 1) {
  const r = e.emptyRecord();
  const lines = {
    average: { PA: 600, AB: 540, H: 145, "2B": 28, "3B": 3, HR: 18, BB: 60, SO: 100 },
    good: { PA: 600, AB: 510, H: 180, "2B": 40, "3B": 5, HR: 40, BB: 90, SO: 70 },
    bad: { PA: 600, AB: 570, H: 100, "2B": 15, "3B": 1, HR: 5, BB: 30, SO: 160 },
  };
  for (const [key, n] of Object.entries(lines[kind])) r.batting[key] = n * scale;
  r.games = { batting: 140 * scale };
  return r;
}
function pitching(kind = "average", scale = 1) {
  const r = e.emptyRecord();
  const lines = {
    average: { BF: 750, outs: 540, H: 180, BB: 60, SO: 170, HR: 20, ER: 80 },
    good: { BF: 690, outs: 540, H: 120, BB: 30, SO: 240, HR: 10, ER: 40 },
    bad: { BF: 900, outs: 540, H: 250, BB: 100, SO: 100, HR: 35, ER: 130 },
  };
  for (const [key, n] of Object.entries(lines[kind])) r.pitching[key] = n * scale;
  r.games = { pitching: 30 * scale };
  return r;
}
function fixture(base = 75) {
  const s = structuredClone(template), p = e.getPlayer(s);
  p.professional.assessments = [];
  p.professional.employment = "active";
  p.proContract.status = "regular";
  p.teamId = 0; p.fatigue = 0; p.recentZ = 0;
  delete p.professional.managedUntil;
  for (const key of Object.keys(p.stats)) p.stats[key] = base;
  // Use a large, real-record league reference. No calendar or ability baseline
  // is needed by the contribution model.
  const peer = structuredClone(s.players.find(q => q.id !== p.id));
  peer.seasonByLevel = { first: batting("average", 30), second: batting("average", 15) };
  peer.seasonByLevel.first.pitching = pitching("average", 30).pitching;
  peer.seasonByLevel.second.pitching = pitching("average", 15).pitching;
  s.players = [p, peer];
  p.seasonByLevel = { first: e.emptyRecord(), second: e.emptyRecord() };
  return s;
}

test("season contribution affects selection and WAR grades independently without changing raw abilities", () => {
  const good = fixture(), bad = fixture(), p = e.getPlayer(good), q = e.getPlayer(bad);
  p.seasonByLevel.first = batting("good"); q.seasonByLevel.first = batting("bad");
  const before = structuredClone(p), rng = structuredClone(good.rngStates);
  const estimate = a.currentSeasonAssessment(good, p);
  assert.deepEqual(p, before); assert.deepEqual(good.rngStates, rng);
  const high = a.recordSeasonAssessment(good, p), low = a.recordSeasonAssessment(bad, q);
  assert.ok(e.selectionScore(p)>e.selectionScore(q));
  assert.ok(high.score > 75 && low.score < 75);
  assert.ok(high.war.first.batting > low.war.first.batting);
  assert.notEqual(high.grade, low.grade);
  close(estimate.score, high.score);
  assert.ok(market.salaryQuote(p, good.calendar.seasonYear) > market.salaryQuote(q, bad.calendar.seasonYear));
  assert.deepEqual(p.stats, before.stats); assert.equal(p.fatigue, before.fatigue);
});

test("season WAR uses actual workload while career relief credit keeps the multiplier", () => {
  const s = fixture(), p = e.getPlayer(s), context = war.createProWarContext(s);
  p.position = "SP"; p.primaryRole = "선발";
  p.seasonByLevel.first = pitching("good");
  const starter = war.proWarAssessment(p, context);
  p.position = "RP"; p.primaryRole = "중간계투";
  p.seasonByLevel.first = pitching("good", 1 / 3);
  const relief = war.proWarAssessment(p, context);
  assert.ok(relief.first.pitching > 0 && relief.first.pitching < starter.first.pitching);
  close(war.levelWarValue(relief.first,true),relief.first.pitching*3);
  assert.ok(relief.score < starter.score);
  // 같은 기록이면 선발 대체 수준(.380 승률)이 구원(.470)보다 낮아 선발 WAR이 9이닝당 .09승 크다
  p.position = "SP";
  close(war.proWarAssessment(p, context).first.pitching - relief.first.pitching, (war.proWarRules.starterReplacementPerNine - war.proWarRules.relieverReplacementPerNine) * 60 / 9);
  p.position = "RP";
  p.seasonByLevel.first = pitching("bad", 1 / 3);
  assert.ok(war.proWarAssessment(p, context).score < 71);
  p.seasonByLevel.first = e.emptyRecord();
  Object.assign(p.seasonByLevel.first.pitching, { BF: 4, HR: 2, BB: 2, ER: 4 });
  const noOut = war.proWarAssessment(p, context);
  assert.ok(noOut.first.pitching < 0 && noOut.score < 71);
});

test("WAR accumulates with real playing time and combines both halves of a two-way season", () => {
  const s = fixture(), p = e.getPlayer(s), context = war.createProWarContext(s);
  p.seasonByLevel.first = batting("good");
  const full = war.proWarAssessment(p, context);
  p.seasonByLevel.first = batting("good", 0.5);
  const half = war.proWarAssessment(p, context);
  close(full.first.batting, half.first.batting * 2);
  p.twoWay = { pitchingPosition: "SP", battingPosition: "SS", nextAssignment: "batting", reputationBonus: 0 };
  p.seasonByLevel.first.pitching = pitching("good", 0.5).pitching;
  const both = war.proWarAssessment(p, context);
  close(both.first.batting, half.first.batting);
  assert.ok(both.first.pitching > 0 && both.score > half.score);
});

test("tiny samples never project a full-season WAR and the converted score stays within 0–100", () => {
  const s = fixture(), p = e.getPlayer(s);
  p.seasonByLevel.first.batting.PA = 1; p.seasonByLevel.first.batting.AB = 1;
  p.seasonByLevel.first.batting.H = 1; p.seasonByLevel.first.batting.HR = 1;
  const small = a.currentSeasonAssessment(s, p);
  assert.ok(Math.abs(small.score - 71) < 1);
  assert.ok(small.war.first.batting < 1);
  for (const ability of [1, 60, 75, 90, 100]) {
    for (const key of Object.keys(p.stats)) p.stats[key] = ability;
    for (const kind of ["good", "bad"]) {
      p.seasonByLevel.first = batting(kind, 10);
      const score = war.proWarAssessment(p, war.createProWarContext(s)).score;
      assert.ok(score >= 0 && score <= 100);
    }
  }
});

test("farm WAR is full value in season assessments without a cap or first-team coverage discount", () => {
  const farm = fixture(70), major = fixture(70), p = e.getPlayer(farm), q = e.getPlayer(major);
  p.seasonByLevel.second = batting("good"); q.seasonByLevel.first = batting("good");
  const low = a.currentSeasonAssessment(farm, p), high = a.currentSeasonAssessment(major, q);
  assert.equal(low.war.first.batting, 0);
  assert.ok(low.score > 71);
  close(low.war.equivalentWins,war.levelWarValue(low.war.second,false));
  close(high.war.equivalentWins,war.levelWarValue(high.war.first,false));
  p.seasonByLevel.first = batting("average");
  const context = war.createProWarContext(farm), before = war.proWarAssessment(p, context);
  p.seasonByLevel.second = batting("good", 10);
  const after=war.proWarAssessment(p,context);
  assert.ok(after.equivalentWins>before.equivalentWins);
  close(after.equivalentWins,war.levelWarValue(after.first,false)+war.levelWarValue(after.second,false));
});

test('old discounted season saves upgrade to raw WAR and re-rank once without changing records',()=>{
 const s=fixture(),p=e.getPlayer(s);p.teamId=10;p.seasonByLevel.second=batting('good');
 const row=a.recordSeasonAssessment(s,p),first=war.levelWarValue(row.war.first,false),second=war.levelWarValue(row.war.second,false);
 row.war.version=1;row.war.equivalentWins=first+Math.min(2,second*.35);row.war.score=Math.max(0,Math.min(100,71+2*row.war.equivalentWins));
 const regular=71+(row.war.equivalentWins>=0?3:2)*row.war.equivalentWins;
 row.seasonEvaluation={version:1,regular,postseason:0,national:0,honors:0,score:Math.max(0,Math.min(100,regular))};row.score=row.seasonEvaluation.score;
 const records=structuredClone(p.seasonByLevel),skills={...p.stats};
 assert.equal(market.needsContractUpgrade(s),true,'an already open career must detect the old discounted WAR');
 const inMemory=life.upgradeProfessionalState(s);
 assert.notStrictEqual(inMemory,s);assert.equal(e.getPlayer(inMemory).professional.assessments[0].war.version,4);
 close(e.getPlayer(inMemory).professional.assessments[0].war.equivalentWins,first+second);
 assert.equal(p.professional.assessments[0].war.version,1,'the original state remains untouched');
 const loaded=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state,q=e.getPlayer(loaded),fixed=q.professional.assessments[0];
 assert.equal(fixed.war.version,4);close(fixed.war.equivalentWins,first+second);
 assert.deepEqual(q.seasonByLevel,records);assert.deepEqual(q.stats,skills);
 const again=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(loaded))).state;
 assert.deepEqual(e.getPlayer(again).professional.assessments,q.professional.assessments);
});

test("league references normalize the run environment, isolate both levels and ignore wins, RBI, postseason and old years", () => {
  const s = fixture(), p = e.getPlayer(s), peer = s.players[1];
  p.seasonByLevel.first = batting("average");
  const before = war.createProWarContext(s);
  const snapshot = structuredClone(s);
  assert.deepEqual(war.createProWarContext(s), before); assert.deepEqual(s, snapshot);
  p.seasonByLevel.first.batting.RBI = 99999; p.seasonByLevel.first.batting.R = 99999;
  p.seasonByLevel.first.games.wins = 144;
  p.seasonPostseason = batting("good", 100);
  p.career.push({ year: 2027, careerMode: "pro", byLevel: { first: batting("good", 100) } });
  s.calendar.events = [{ id: "exhibition", competitionId: "pro-allstar", status: "completed", boxScore: { [p.id]: batting("good", 100) } }];
  s.proWorld.retiredRecords = { "2027:first": batting("good", 100) };
  assert.deepEqual(war.createProWarContext(s), before);
  peer.seasonByLevel.second = batting("good", 100);
  const changed = war.createProWarContext(s);
  assert.deepEqual(changed.first, before.first); assert.notDeepEqual(changed.second, before.second);
  const standard = war.proWarAssessment(p, changed);
  peer.seasonByLevel.first = batting("good", 100);
  const tough = war.proWarAssessment(p, war.createProWarContext(s));
  assert.ok(tough.first.batting < standard.first.batting);
});

test("retiring an NPC preserves this year's league run environment without double-counting their records", () => {
  const s = fixture(), peer = s.players[1];
  const before = war.createProWarContext(s);
  peer.professional.employment = "retired";
  peer.professional.agedYear = s.calendar.seasonYear;
  assert.equal(retired.discardRetiredPlayers(s), true);
  assert.deepEqual(war.createProWarContext(s), before);
  assert.equal(retired.discardRetiredPlayers(s), false);
  assert.deepEqual(war.createProWarContext(s), before);
});

test("live estimates retain zero-WAR points, while a finalized unplayed injury season is F and free agency stays unrated", () => {
  const s = fixture(), p = e.getPlayer(s);
  assert.equal(a.currentSeasonAssessment(s, p).score, 71);
  p.seasonByLevel.first.batting.PA = 100;
  assert.equal(a.currentSeasonAssessment(s, p).score, 71);
  p.seasonByLevel.first = e.emptyRecord();
  p.evaluationAvailability = { year: s.calendar.seasonYear, days: 200, availableDays: 0, injuredDays: 200 };
  assert.equal(a.currentSeasonAssessment(s, p).war.equivalentWins, 0);
  const row = a.recordSeasonAssessment(s, p);
  assert.equal(row.score, 71); assert.equal(row.grade,'F'); assert.equal(row.noAppearances,true); assert.equal(row.war.equivalentWins, 0);
  delete p.evaluationAvailability; p.professional.employment = "freeAgent";
  assert.equal(a.currentSeasonAssessment(s, p).score, null);
});

test("season projections and frozen career percentiles stay independent from the raw contract scoring basis", () => {
  const s = fixture(), p = e.getPlayer(s), year = s.calendar.seasonYear;
  p.professional.assessments = [{ year: year - 1, date: `${year - 1}-10-31`, score: 73, grade: "D", cumulative: 73, cumulativeGrade: "D", ability: 75, role: p.primaryRole, squad: "first", developmental: false, reserveSeason: false, firstTeam: true, secondOnly: false, firstGames: 140, source: "season-end" }];
  p.seasonByLevel.first = batting("good");
  const projection = careerContractSummary(s);
  const estimate = a.currentSeasonAssessment(s, p), row = a.recordSeasonAssessment(s, p);
  const contractAverage=(73+row.score)/2;
  require('../.test-build/lib/sim/pro-season-ranking.js').freezeSeasonRankings(s);
  close(projection.seasonScore,require('../.test-build/lib/sim/pro-career-evaluation.js').seasonPercentile(row.seasonRank)); close(projection.projected, row.cumulative);
  close(row.score, estimate.score);
  close(a.assessmentValue(p, year).score, row.score * 0.7 + contractAverage * 0.3);
  const frozen = structuredClone(row);
  p.fatigue = 100; p.stats.contact = 100; p.seasonByLevel.first = batting("bad");
  assert.equal(a.recordSeasonAssessment(s, p), row); assert.deepEqual(row, frozen);
  const summary = careerContractSummary(s);
  close(summary.projected, frozen.cumulative); assert.deepEqual(summary.war, frozen.war);
});

test("season settlement applies identical WAR calibration to NPCs and the player with one shared league snapshot", () => {
  const s = fixture(), p = e.getPlayer(s), peer = s.players[1];
  peer.seasonByLevel = structuredClone(p.seasonByLevel);
  p.seasonByLevel.first = batting("good"); peer.seasonByLevel.first = batting("good");
  peer.professional.assessments = []; peer.professional.employment = "active";
  peer.fatigue = p.fatigue; peer.recentZ = p.recentZ; peer.stats = structuredClone(p.stats);
  peer.primaryRole = p.primaryRole; peer.position = p.position; peer.proContract = structuredClone(p.proContract);
  delete peer.professional.managedUntil;
  const expected = a.currentSeasonAssessment(s, p);
  life.closeProfessionalSeason(s);
  close(p.professional.assessments[0].score, expected.score);
  close(peer.professional.assessments[0].score, expected.score);
  assert.deepEqual(p.professional.assessments[0].war, peer.professional.assessments[0].war);
});

test("new WAR snapshots survive save/load, reject corrupt conversions and leave old assessments, contracts and pay unchanged", () => {
  const s = fixture(), p = e.getPlayer(s);
  p.seasonByLevel.first = batting("good");
  const row = a.recordSeasonAssessment(s, p), contract = structuredClone(p.professional.contract);
  const restored = save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state;
  assert.deepEqual(e.getPlayer(restored).professional.assessments[0], row);
  assert.deepEqual(e.getPlayer(restored).professional.contract, contract);
  const corrupt = structuredClone(s);
  e.getPlayer(corrupt).professional.assessments[0].war.score = 99;
  assert.throws(() => save.validateCareerState(corrupt), /WAR/);
  e.getPlayer(corrupt).professional.assessments[0].war = null;
  assert.throws(() => save.validateCareerState(corrupt), /WAR/);
  delete row.war; delete row.seasonEvaluation;
  const old = structuredClone(row), salary = p.professional.contract.salary;
  a.hydrateAssessments(s, p);
  assert.deepEqual(a.recordSeasonAssessment(s, p), old);
  assert.equal(p.professional.contract.salary, salary);
  assert.deepEqual(e.getPlayer(save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state).professional.assessments[0], old);
});

test("the UI shows annual and cumulative grades without removed formula guidance", () => {
  const s = fixture(), p = e.getPlayer(s);
  p.seasonByLevel.first = batting("good"); a.recordSeasonAssessment(s, p);
  const html = renderToStaticMarkup(createElement(Assessments, { state: s }));
  for (const label of ["시즌 평가", "누적 평가", "시즌별 평가"]) assert.ok(html.includes(label));
  assert.match(html, /<th>시즌<\/th><th>팀명<\/th><th>시즌평가<\/th><th>점수<\/th><th>가용성 보정<\/th><th>연봉<\/th><th>최종 등록<\/th>/);
  assert.doesNotMatch(html,/→ 출전평가|올해 시즌 출전평가/);
});

test("WAR is the entire point rating: identical records stay identical when ability, fatigue, reputation or registration changes",()=>{
  const s=fixture(),p=e.getPlayer(s);p.seasonByLevel.first=batting("good");
  const context=war.createProWarContext(s),expected=war.proWarAssessment(p,context);
  for(const ability of [20,60,80,100]){
    for(const key of Object.keys(p.stats))p.stats[key]=ability;
    p.fatigue=100-ability;p.recentZ=ability/50-1;p.reputation=ability;
    p.proContract.status=ability<80?"developmental":"regular";
    assert.deepEqual(war.proWarAssessment(p,context),expected);
  }
  close(expected.score,Math.max(0,Math.min(100,71+2*expected.equivalentWins)));
  assert.equal(war.proWarRules.scoreAtZero+war.proWarRules.scorePerWin*1.5,74);
  assert.equal(war.proWarRules.scoreAtZero+war.proWarRules.scorePerWin*5.5,82);
});

test("fielding results and actual position innings affect WAR; missing old data and DH fielding never fabricate plays",()=>{
  const s=fixture(),p=e.getPlayer(s),context=war.createProWarContext(s);
  p.seasonByLevel.first=batting("average");const attack=war.proWarAssessment(p,context);
  p.seasonByLevel.first.fielding={version:1,chances:300,plays:220,expectedPlays:200,outs:{SS:3000}};
  const strong=war.proWarAssessment(p,context);
  assert.ok(strong.first.fielding>0&&strong.first.positional>0&&strong.score>attack.score);
  p.seasonByLevel.first.fielding.plays=180;
  const weak=war.proWarAssessment(p,context);assert.ok(weak.first.fielding<0&&weak.score<strong.score);
  p.seasonByLevel.first.fielding={version:1,chances:0,plays:0,expectedPlays:0,outs:{DH:3000}};
  const dh=war.proWarAssessment(p,context);assert.equal(dh.first.fielding,0);assert.ok(dh.first.positional<0);
  delete p.seasonByLevel.first.fielding;
  assert.deepEqual(war.proWarAssessment(p,context),attack);
  for(let n=0;n<100;n++)assert.ok(fielding.fieldingIndex(n)>=0&&fielding.fieldingIndex(n)<8);
});

test("fielding records merge across games and save/load without inventing missing historical innings",()=>{
  const s=fixture(),p=e.getPlayer(s),one=e.emptyRecord(),two=e.emptyRecord(),total=e.emptyRecord();
  one.fielding={version:1,chances:3,plays:2,expectedPlays:1.8,outs:{SS:27}};
  two.fielding={version:1,chances:4,plays:3,expectedPlays:2.5,outs:{CF:24}};
  e.mergeRecord(total,one);e.mergeRecord(total,two);e.mergeRecord(total,e.emptyRecord());
  assert.equal(total.fielding.chances,7);assert.equal(total.fielding.plays,5);close(total.fielding.expectedPlays,4.3);
  assert.deepEqual(total.fielding.outs,{SS:27,CF:24});assert.ok(fielding.validFieldingRecord(total.fielding));
  p.seasonByLevel.first=total;
  const restored=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state;
  assert.deepEqual(e.getPlayer(restored).seasonByLevel.first.fielding,total.fielding);
});

test("completed pro games record exactly the observed non-HR balls in play and defensive outs, once and reproducibly",()=>{
  const s=structuredClone(template),game=s.calendar.events.find(g=>g.competitionId==="pro-first"),copy=structuredClone(s);
  const run=(state,g)=>{
    state.careerNotice=undefined;state.noticeQueue=[];state.careerEvent=null;
    const rosters=[g.homeTeamId,g.awayTeamId].map(id=>state.players.filter(p=>p.teamId===id));
    assert.equal(e.simulateGame(state,g,rosters),true);assert.equal(g.status,"completed");
  };
  run(s,game);const other=copy.calendar.events.find(g=>g.id===game.id);run(copy,other);
  assert.deepEqual(game.boxScore,other.boxScore);assert.deepEqual(s.rngStates,copy.rngStates);
  const rows=Object.values(game.boxScore),sum=(fn)=>rows.reduce((n,r)=>n+fn(r),0);
  assert.equal(sum(r=>r.fielding?.chances??0),sum(r=>r.batting.AB-r.batting.HR-r.batting.SO));
  assert.equal(sum(r=>r.fielding?.plays??0),sum(r=>r.pitching.outs-r.pitching.SO));
  assert.equal(sum(r=>Object.values(r.fielding?.outs??{}).reduce((n,x)=>n+x,0)),sum(r=>r.pitching.outs)*9);
  for(const r of rows)if(r.fielding)assert.ok(fielding.validFieldingRecord(r.fielding));
  const before=structuredClone(s.players);run(s,game);assert.deepEqual(s.players,before);
});

test("defensive ability changes actual recorded fielding results rather than being added directly to WAR",()=>{
  const result=(defense)=>{
    let saved=0,chances=0;
    for(let i=0;i<8;i++){
      const s=structuredClone(template);s.seed+=`:defense:${i}`;
      s.careerNotice=undefined;s.noticeQueue=[];s.careerEvent=null;
      for(const p of s.players)if(!e.isPitcher(p.primaryRole))p.stats.defense=defense;
      const game=s.calendar.events.find(g=>g.competitionId==="pro-first");
      const rosters=[game.homeTeamId,game.awayTeamId].map(id=>s.players.filter(p=>p.teamId===id));
      assert.equal(e.simulateGame(s,game,rosters),true);assert.equal(game.status,"completed");
      for(const r of Object.values(game.boxScore))if(r.fielding){saved+=r.fielding.plays-r.fielding.expectedPlays;chances+=r.fielding.chances;}
    }
    return saved/chances;
  };
  const strong=result(100),weak=result(1);
  assert.ok(strong>weak,`${strong} should exceed ${weak}`);
});

const re = require("../.test-build/lib/sim/run-expectancy.js");

test("RE24 batting weights come from this season's state transitions and fall back to defaults on thin samples", () => {
  const s = fixture(), big = 1e6, year = s.calendar.seasonYear;
  assert.deepEqual(re.hitWeights(s, "first"), re.runExpectancyRules.defaultHitWeights);
  const zeros = n => Array(n).fill(0), tally = { states: zeros(24), runs: zeros(24), events: {} };
  for (const event of re.runEvents) tally.events[event] = { n: 0, runs: 0, start: zeros(24), end: zeros(25) };
  // 무사 주자 없음 RE .481, 1사 주자 없음 RE .254로 맞춘다
  tally.states[0] = big; tally.runs[0] = big * .481; tally.states[8] = big; tally.runs[8] = big * .254;
  Object.assign(tally.events.HR, { n: big, runs: big }); tally.events.HR.start[0] = big; tally.events.HR.end[0] = big;
  tally.events.out.n = big; tally.events.out.start[0] = big; tally.events.out.end[8] = big;
  s.proWorld.runExpectancy = { version: 1, year, levels: { first: tally } };
  const weights = re.hitWeights(s, "first");
  // 홈런 가치 1점, 아웃 가치 .254-.481 → 아웃 대비 1.227
  assert.ok(Math.abs(weights.HR - 1.227) < 1e-3, `${weights.HR}`);
  assert.equal(weights["1B"], re.runExpectancyRules.defaultHitWeights["1B"], "no singles observed: default weight");
  assert.deepEqual(re.hitWeights(s, "second"), re.runExpectancyRules.defaultHitWeights);
  s.proWorld.runExpectancy.year = year - 1;
  assert.deepEqual(re.hitWeights(s, "first"), re.runExpectancyRules.defaultHitWeights, "last season's tally is not reused");
  assert.equal(save.validateCareerState(s), undefined);
  s.proWorld.runExpectancy = { version: 1, year, levels: { first: { states: [1] } } };
  assert.throws(() => save.validateCareerState(s), /RE24/);
});

test("regular-season pro games tally innings 1-8 for RE24 once per completed half inning", () => {
  const s = structuredClone(template), game = s.calendar.events.find(g => g.competitionId === "pro-first");
  s.careerNotice = undefined; s.noticeQueue = []; s.careerEvent = null; delete s.proWorld.runExpectancy;
  const rosters = [game.homeTeamId, game.awayTeamId].map(id => s.players.filter(p => p.teamId === id));
  assert.equal(e.simulateGame(s, game, rosters), true);
  const tally = s.proWorld.runExpectancy.levels.first, events = Object.values(tally.events);
  const count = events.reduce((n, row) => n + row.n, 0);
  assert.ok(count > 40);
  assert.equal(tally.states.reduce((n, x) => n + x, 0), count);
  assert.equal(events.reduce((n, row) => n + row.end[re.INNING_OVER], 0), 16, "8 innings x 2 halves end with the third out");
  assert.equal(s.proWorld.runExpectancy.levels.second, undefined);
  assert.equal(s.matchProgress, undefined);
});

test("league WAR totals follow the FanGraphs replacement pool: 57% position players, 43% pitchers", () => {
  const s = fixture(), base = s.players[1], kinds = ["average", "good", "bad"];
  s.players = s.players.slice(0, 1);
  for (let i = 0; i < 90; i++) {
    const q = structuredClone(base); q.id = `league-${i}`; q.position = i % 2 ? "SP" : "RP";
    q.seasonByLevel = { first: batting(kinds[i % 3]), second: e.emptyRecord() };
    q.seasonByLevel.first.pitching = pitching(kinds[(i + 1) % 3]).pitching;
    q.seasonByLevel.first.games.pitching = 30;
    q.seasonByLevel.first.batting.SB = i % 5; q.seasonByLevel.first.batting.CS = i % 3;
    s.players.push(q);
  }
  const context = war.createProWarContext(s), rows = s.players.map(p => war.proWarAssessment(p, context).first);
  const ip = rows.reduce((n, r) => n + r.outs / 3, 0), pool = war.proWarRules.replacementWarPerGame * ip / 18;
  const batters = rows.reduce((n, r) => n + war.positionPlayerWar(r), 0), pitchers = rows.reduce((n, r) => n + r.pitching, 0);
  assert.ok(Math.abs(batters / (pool * .57) - 1) < .02, `${batters} vs ${pool * .57}`);
  assert.ok(Math.abs(pitchers / (pool * .43) - 1) < .02, `${pitchers} vs ${pool * .43}`);
  const p = e.getPlayer(s);
  p.seasonByLevel.first = batting("average"); p.seasonByLevel.first.batting.SB = 30;
  const steals = war.proWarAssessment(p, context).first;
  p.seasonByLevel.first.batting.SB = 0; p.seasonByLevel.first.batting.CS = 30;
  const caught = war.proWarAssessment(p, context).first;
  assert.ok(steals.baserunning > 0 && caught.baserunning < 0);
  close(steals.batting, caught.batting);
});

test("v3 saves recalculate only seasons whose whole league is still on record and keep older seasons", () => {
  const upgrade = require("../.test-build/lib/sim/pro-war-upgrade.js");
  const s = fixture(), p = e.getPlayer(s), year = s.calendar.seasonYear;
  const legacy = (y) => {
    const w = war.emptyProWarAssessment();
    for (const line of [w.first, w.second]) { delete line.baserunning; delete line.adjustment; }
    Object.assign(w, { version: 3, equivalentWins: 1, score: 73 }); w.first.batting = 1; w.first.pa = 600;
    return { year: y, date: `${y}-10-31`, score: 74, grade: "C", cumulative: 74, cumulativeGrade: "C", ability: 75, role: p.primaryRole, squad: "first", developmental: false, reserveSeason: false, firstTeam: true, secondOnly: false, firstGames: 140, source: "season-end", war: w };
  };
  for (const y of [year - 1, year - 5]) p.career.push({ year: y, careerMode: "pro", grade: 0, records: batting("good"), byLevel: { first: batting("good"), second: e.emptyRecord() } });
  p.professional.assessments = [legacy(year - 5), legacy(year - 1)];
  s.proWorld.retiredRecords = { [`${year - 1}:first`]: batting("average", 30) };
  assert.equal(upgrade.upgradeRawSeasonWar(s), true);
  const [old, recent] = p.professional.assessments;
  assert.equal(old.war.version, 4); assert.equal(old.war.equivalentWins, 1); assert.equal(old.war.first.baserunning, 0);
  assert.equal(recent.war.version, 4); assert.ok(recent.war.equivalentWins > 1, `${recent.war.equivalentWins}`);
  assert.ok(war.validProWarAssessment(old.war) && war.validProWarAssessment(recent.war));
  assert.equal(upgrade.upgradeRawSeasonWar(s), false);
});
