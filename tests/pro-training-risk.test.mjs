import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),preview=require('../.test-build/lib/sim/injury-preview.js');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
test('stamina and recovery have independent per-ticket endpoints',()=>{
 const half=e.proTrainingFatigue(50,50,20);close(half.training,30);close(half.recovered,10);close(half.delta,20);
 const full=e.proTrainingFatigue(100,100,20);close(full.training,6);close(full.recovered,20);close(full.delta,-14);
 close(e.proTrainingFatigue(75,75,20).delta,3);
 close(e.proTrainingFatigue(0,0,20).delta,54);
});
test('training fatigue accumulates, balances or recovers without changing game fatigue calculations',()=>{
 close(e.trainingFatigueDay(30,50,20,1,true,50).end,50);
 close(e.trainingFatigueDay(30,50,20,1,true,91.66666666666667).end,30);
 close(e.trainingFatigueDay(30,25,20,1,true,50).end,55);
 close(e.trainingFatigueDay(30,100,20,1,true,100).end,16);
 close(e.trainingFatigueDay(0,100,20,1,true,100).end,0);
 close(e.trainingFatigueDay(99,50,20,1,true,50).end,100);
 close(e.trainingFatigueDay(30,50,20,.5,true,50).end,35);
 assert.ok(e.trainingFatigueDay(30,50,0,1,true,50).end<30);
});
test('preview uses raw ticket allocation and the same fatigue calculation',()=>{
 const p=e.previewPlayer('risk-tickets','훈련','SS');p.careerMode='pro';p.fatigue=30;p.injury=null;p.forcedRest=false;
 for(const key of Object.keys(p.stats))p.stats[key]=50;
 const policy=e.defaultPolicy(p.primaryRole);for(const key of Object.keys(policy.tickets))policy.tickets[key]=0;
 close(preview.injuryActionPreview(p,policy,'2028-05-01').training.probability,0);
 policy.tickets.contact=5;policy.tickets.power=5;
 close(preview.injuryActionPreview(p,policy,'2028-05-01').trainingFatigue,40);
 const game=preview.injuryActionPreview(p,policy,'2028-05-01').gameFatigue;
 p.stats.recovery=0;
 close(preview.injuryActionPreview(p,policy,'2028-05-01').trainingFatigue,45);
 close(preview.injuryActionPreview(p,policy,'2028-05-01').gameFatigue,game);
 policy.tickets.contact=0;policy.tickets.velocity=5;
 close(e.proTrainingFatigue(50,0,policy).training,15);
});

const fixture=()=>{
 const p=e.previewPlayer('weekly-fatigue','주간','SS');p.careerMode='pro';p.fatigue=0;p.forcedRest=false;p.injury=null;
 p.stats.stamina=49;p.stats.recovery=55;
 const policy=e.defaultPolicy(p.primaryRole);for(const key of Object.keys(policy.tickets))policy.tickets[key]=5;
 return {p,policy};
};
test('weekly injury risk compounds daily risks as fatigue accumulates, preserving daily cost',()=>{
 const {p,policy}=fixture(),before=structuredClone(p);
 const dailyCost=e.proTrainingFatigue(49,55,policy);close(dailyCost.delta,38.96);close(dailyCost.delta*7,272.72);
 const week=preview.injuryTrainingWeekPreview(p,policy,'2028-05-01');
 close(week.daily[0].fatigue,38.96);close(week.daily[1].fatigue,77.92);
 assert.ok(week.daily[1].probability>week.daily[0].probability);
 close(week.probability,1-week.daily.reduce((survival,day)=>survival*(1-day.probability),1));
 assert.ok(week.probability>week.daily[0].probability);
 assert.ok(week.daily.some(day=>!day.training));
 for(const day of week.daily)if(!day.training)close(day.probability,0);
 assert.deepEqual(p,before);
});
test('weekly preview respects training dates, rest and conditioning',()=>{
 const {p,policy}=fixture(),date='2028-05-01';
 close(preview.injuryTrainingWeekPreview(p,policy,date,[]).probability,0);
 const once=preview.injuryTrainingWeekPreview(p,policy,date,[date]);
 close(once.probability,preview.injuryActionPreview(p,policy,date).training.probability);
 const resting={...policy,mode:'rest'};close(preview.injuryTrainingWeekPreview(p,resting,date).probability,0);
 const ordinary=preview.injuryTrainingWeekPreview(p,policy,date);
 p.professional={agedYear:2028};p.offseasonShop={spent:0,items:{},active:{id:'conditioning',year:2028}};
 const coached=preview.injuryTrainingWeekPreview(p,policy,date);
 close(coached.daily[0].fatigue,8.48);
 assert.ok(coached.probability<ordinary.probability);
});
test('actual risk includes uncapped seven-day training strain, while game risk stays separate',()=>{
 const injury=require('../.test-build/lib/sim/injury-system.js');
 const {p}=fixture();
 const exposure={...injury.emptyInjuryLoad(),key:'training:2028-05-07',date:'2028-05-07',cause:'training',fatigue:100,training:1.25,trainingFatigue:38.96};
 const first=injury.injuryRiskEstimate(p,exposure);
 p.injuryWorkload=[{date:'2028-05-01',load:1.25,keys:['old'],trainingFatigue:116.88}];
 const repeated=injury.injuryRiskEstimate(p,exposure);
 close(repeated.trainingFatigue,155.84);assert.ok(repeated.probability>first.probability);
 const game={...exposure,cause:'game',training:0,fielding:1,trainingFatigue:undefined};
 const gameRisk=injury.injuryRiskEstimate(p,game).probability;
 delete p.injuryWorkload[0].trainingFatigue;
 close(injury.injuryRiskEstimate(p,game).probability,gameRisk);
 p.injuryWorkload[0].trainingFatigue=116.88;p.injuryWorkload[0].date='2028-04-30';
 close(injury.injuryRiskEstimate(p,exposure).probability,first.probability);
 assert.ok(preview.injuryTrainingWeekPreview(fixture().p,fixture().policy,'2028-05-01').probability>.30);
});
test('live injury assessments retain training strain across saves and avoid duplicate recording',()=>{
 const injury=require('../.test-build/lib/sim/injury-system.js');
 const s=e.createGame('training-strain-record','누적','SS'),p=e.getPlayer(s);p.careerMode='pro';
 const exposure={...injury.emptyInjuryLoad(),key:'training:'+s.date,date:s.date,cause:'training',fatigue:39,training:1.25,trainingFatigue:38.96};
 injury.assessInjuryExposure(s,p,exposure);
 const restored=JSON.parse(JSON.stringify(p));
 close(restored.injuryWorkload[0].trainingFatigue,38.96);assert.equal(injury.validInjuryData(restored),true);
 injury.assessInjuryExposure(s,p,exposure);close(p.injuryWorkload[0].trainingFatigue,38.96);
 const next={...exposure,key:'next',date:e.addDays(s.date,1)};
 close(injury.injuryRiskEstimate(restored,next).trainingFatigue,77.92);
 delete restored.injuryWorkload[0].trainingFatigue;assert.equal(injury.validInjuryData(restored),true);
});
