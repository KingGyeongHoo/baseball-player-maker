import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),preview=require('../.test-build/lib/sim/injury-preview.js');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
test('training load scales daily recovery: 0%=x1.2, 25%=x1, 100%=x0.4',()=>{
 const f=require('../.test-build/lib/sim/pro-pitching-fatigue.js');
 close(f.proRecoveryMultiplier(0),1.2);close(f.proRecoveryMultiplier(.25),1);close(f.proRecoveryMultiplier(.625),.7);close(f.proRecoveryMultiplier(1),.4);
 // 컨디셔닝 코치는 줄어든 회복분만 절반으로 줄이고 휴식 보너스는 그대로 둔다
 close(f.proRecoveryMultiplier(1,.5),.7);close(f.proRecoveryMultiplier(0,.5),1.2);
 close(f.proOverloadBurden(.25),0);close(f.proOverloadBurden(1),10);close(f.proOverloadBurden(1,.5),5);
 close(f.proDailyRecovery(50),20);close(f.proDailyRecovery(50,false),10);
});
test('professional training never adds fatigue; it slows recovery by role',()=>{
 close(e.trainingFatigueDay(50,50,40,1,true,true).end,42);
 close(e.trainingFatigueDay(50,50,40,1,true,false).end,46);
 // 타자의 경기일 참여율 25%는 회복 배율에도 반영된다(풀 부하→균형 부하 ×1.0). 투수는 그대로다.
 close(e.trainingFatigueDay(50,50,40,1,true,false,.25).end,40);close(e.trainingFatigueDay(50,50,40,1,true,true,.25).end,42);
 close(e.trainingFatigueDay(50,50,40,1,true,false,.25).burden,10);
 close(e.trainingFatigueDay(50,50,0,1,true,true).end,26);
 close(e.trainingFatigueDay(50,50,10,1,true,false).end,40);
 close(e.trainingFatigueDay(2,50,40,1,true,true).end,0);
 for(const tickets of [0,10,20,40]){const day=e.trainingFatigueDay(30,0,tickets,1,true,true);close(day.training,0);close(day.end,30);}
 close(e.trainingFatigueDay(30,50,40,1,true,true).burden,10);close(e.trainingFatigueDay(30,50,10,1,true,true).burden,0);
});
test('preview uses weighted ticket load and keeps game fatigue independent of recovery',()=>{
 const p=e.previewPlayer('risk-tickets','훈련','SS');p.careerMode='pro';p.fatigue=30;p.injury=null;p.forcedRest=false;
 for(const key of Object.keys(p.stats))p.stats[key]=50;
 const policy=e.defaultPolicy(p.primaryRole);for(const key of Object.keys(policy.tickets))policy.tickets[key]=0;
 close(preview.injuryActionPreview(p,policy,'2028-05-01').training.probability,0);
 for(const key of Object.keys(policy.tickets))policy.tickets[key]=5;
 close(e.proTrainingRecovery(50,policy,1,false).loadRatio,1);
 close(preview.injuryActionPreview(p,policy,'2028-05-01').trainingFatigue,30);
 const game=preview.injuryActionPreview(p,policy,'2028-05-01').gameFatigue;
 assert.ok(game>30);
 p.stats.recovery=0;
 close(preview.injuryActionPreview(p,policy,'2028-05-01').gameFatigue,game);
});

const fixture=()=>{
 const p=e.previewPlayer('weekly-fatigue','주간','SS');p.careerMode='pro';p.fatigue=0;p.forcedRest=false;p.injury=null;
 p.stats.stamina=49;p.stats.recovery=55;
 const policy=e.defaultPolicy(p.primaryRole);for(const key of Object.keys(policy.tickets))policy.tickets[key]=5;
 return {p,policy};
};
test('weekly injury risk compounds daily overload burden while fatigue only recovers',()=>{
 const {p,policy}=fixture(),before=structuredClone(p);p.fatigue=60;before.fatigue=60;
 const week=preview.injuryTrainingWeekPreview(p,policy,'2028-05-01');
 // 타자 회복력 55: 하루 11 × 0.4 = 4.4
 close(week.daily[0].fatigue,55.6);close(week.daily[1].fatigue,51.2);
 assert.ok(week.daily[1].probability>week.daily[0].probability);
 close(week.probability,1-week.daily.reduce((survival,day)=>survival*(1-day.probability),1));
 assert.ok(week.probability>week.daily[0].probability);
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
 close(coached.daily[0].fatigue,0);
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
 assert.ok(preview.injuryTrainingWeekPreview(fixture().p,fixture().policy,'2028-05-01').probability>0);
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
