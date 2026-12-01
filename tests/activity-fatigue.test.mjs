import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),f=require('../.test-build/lib/sim/activity-fatigue.js'),balance=require('../.test-build/lib/sim/pro-balance.js'),injury=require('../.test-build/lib/sim/injury-system.js');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function player(){const p=e.previewPlayer('split-fatigue','겸업','SP');p.careerMode='pro';p.twoWay={pitchingPosition:'SP',battingPosition:'DH',nextAssignment:'pitching',reputationBonus:0};p.fatigue=0;p.forcedRest=false;p.injury=null;p.lastPitched=null;for(const k of Object.keys(p.stats))p.stats[k]=75;return p;}
test('pitching and batting costs stay independent, while training affects both',()=>{
 const p=player();f.addGameFatigue(p,'pitching',95);
 close(p.fatigue,0);close(f.fatigueFor(p,'pitching'),95);close(f.fatigueFor(p,'fielding'),0);assert.equal(f.fieldingReady(p),true);
 const tired=e.effective(p);assert.ok(tired.velocity<75);close(tired.contact,75);
 f.addGameFatigue(p,'fielding',90);assert.equal(f.fieldingReady(p),false);
 p.gameFatigue.pitching=0;close(e.effective(p).velocity,75);assert.ok(e.effective(p).contact<75);
 p.fatigue=30;close(f.fatigueFor(p,'pitching'),30);close(f.fatigueFor(p,'fielding'),100);
 p.primaryRole='중간계투';p.position='RP';p.twoWay.pitchingPosition='RP';p.fatigue=0;p.gameFatigue={pitching:20,fielding:0};assert.equal(balance.proReliefReady(p,'2028-04-01'),false);
 p.gameFatigue={pitching:0,fielding:95};assert.equal(balance.proReliefReady(p,'2028-04-01'),true);
});
test('daily game recovery supports everyday hitters without erasing training fatigue',()=>{
 const p=player();p.fatigue=10;
 for(let day=0;day<28;day++){
  f.addGameFatigue(p,'fielding',f.fieldingFatigueCost(50,4,27,1));
  assert.ok(p.gameFatigue.fielding>0);f.recoverGameFatigue(p,50);close(p.gameFatigue.fielding,0);close(p.fatigue,10);
 }
 f.addGameFatigue(p,'pitching',80);f.recoverGameFatigue(p,50);close(p.gameFatigue.pitching,60);close(p.fatigue,10);
 f.recoverGameFatigue(p,50,3);close(p.gameFatigue.pitching,0);
});
test('injury risk uses only fatigue for the activities actually played',()=>{
 const p=player(),exposure={...injury.emptyInjuryLoad(),key:'game',date:'2028-04-01',cause:'game',fatigue:95,pitchingFatigue:95,fieldingFatigue:0,batting:1};
 const batterRisk=injury.injuryRiskEstimate(p,exposure).probability;
 close(injury.injuryRiskEstimate(p,{...exposure,pitchingFatigue:0}).probability,batterRisk);
 assert.ok(injury.injuryRiskEstimate(p,{...exposure,batting:0,pitching:1}).probability>batterRisk);
});
test('school fatigue and legacy common fatigue retain their original meaning',()=>{
 const p=player();delete p.careerMode;delete p.twoWay;p.fatigue=40;
 f.addGameFatigue(p,'pitching',10);close(p.fatigue,50);assert.equal(p.gameFatigue,undefined);
 p.careerMode='pro';close(f.fatigueFor(p,'pitching'),50);close(f.fatigueFor(p,'fielding'),50);
 f.addGameFatigue(p,'fielding',5);close(p.fatigue,50);close(p.gameFatigue.fielding,5);
 assert.equal(f.validGameFatigue({pitching:-1,fielding:0}),false);
 assert.equal(f.validGameFatigue({pitching:100,fielding:0}),true);
});
test('save/load preserves both game pools and accepts old saves without pools',()=>{
 const pc=require('../.test-build/lib/sim/pro-career.js'),save=require('../.test-build/lib/career-save.js');
 const s=pc.acknowledgeCareer(pc.createProfessionalDemo('split-save','피로저장','SP')),p=e.getPlayer(s);
 p.fatigue=12;p.gameFatigue={pitching:70,fielding:8};
 const load=()=>save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
 let restored=e.getPlayer(load());assert.deepEqual(restored.gameFatigue,p.gameFatigue);close(restored.fatigue,12);
 delete p.gameFatigue;restored=e.getPlayer(load());assert.equal(restored.gameFatigue,undefined);close(restored.fatigue,12);
});
test('week engine recovers all pools and reports their actual total without mixing training and games',()=>{
 const pc=require('../.test-build/lib/sim/pro-career.js');
 const keys=['pro_events.enabled','events.weekly_chance','events.focus_chance'],previous=keys.map(key=>e.params[key]);
 try{
  for(const key of keys)e.params[key]=0;
  const s=pc.acknowledgeCareer(pc.createProfessionalDemo('split-week','휴식','SS')),p=e.getPlayer(s);
  s.date=s.calendar.seasonYear+'-06-15';s.proWorld.stage='regular';s.calendar.events=[];s.calendar.competitions=[];s.careerEvent=null;delete s.careerNotice;
  p.fatigue=30;p.gameFatigue={pitching:80,fielding:20};p.stats.recovery=50;
  for(const key of Object.keys(p.trainingPolicy.tickets))p.trainingPolicy.tickets[key]=0;
  const out=e.advanceWeek(s,p.trainingPolicy,p.stance),report=out.report.fatigue;
  assert.equal(report.days.length,7);close(report.training,0);close(report.game,0);close(report.recovered,130);
  assert.deepEqual(e.getPlayer(out).gameFatigue,{pitching:0,fielding:0});close(e.getPlayer(out).fatigue,0);
  for(const day of report.days)close(day.start+day.training+day.game+(day.events??0)-day.recovered,day.end);
 }finally{keys.forEach((key,i)=>e.params[key]=previous[i]);}
});
test('a two-way player with a tired arm can still start at DH, and a tired hitter can still pitch',()=>{
 const pc=require('../.test-build/lib/sim/pro-career.js'),s=pc.acknowledgeCareer(pc.createProfessionalDemo('split-lineup','겸업','SP')),p=e.getPlayer(s);
 p.teamId=0;p.position='SP';p.primaryRole='선발';p.twoWay={pitchingPosition:'SP',battingPosition:'DH',nextAssignment:'pitching',reputationBonus:0};
 p.eligiblePositions=['SP','RP','CP','DH'];p.fatigue=0;p.forcedRest=false;p.injury=null;p.lastPitched=null;p.trainingPolicy.mode='normal';
 for(const key of Object.keys(p.stats))p.stats[key]=100;
 const roster=s.players.filter(q=>q.teamId===0);
 p.gameFatigue={pitching:95,fielding:0};let lineup=e.lineup(roster,'2028-04-01');
 assert.notEqual(lineup.starter?.id,p.id);assert.equal(lineup.field[8].id,p.id);
 p.gameFatigue={pitching:0,fielding:95};lineup=e.lineup(roster,'2028-04-01');
 assert.equal(lineup.starter.id,p.id);assert.ok(!lineup.order.includes(p));
});
test('scouting normal-condition tools exclude both game fatigue pools',()=>{
 const {normalStats}=require('../.test-build/lib/sim/evaluation-reference.js'),p=player(),fresh=normalStats(p);
 p.fatigue=80;p.gameFatigue={pitching:90,fielding:90};assert.deepEqual(normalStats(p),fresh);
});
