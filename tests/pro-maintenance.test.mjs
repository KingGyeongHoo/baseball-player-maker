import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),m=require('../.test-build/lib/sim/pro-maintenance.js');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function fixture(position='SS'){
 const p=e.previewPlayer('maintenance-'+position,'유지',position);p.careerMode='pro';
 for(const key of Object.keys(p.stats))p.stats[key]=50;
 const policy=e.defaultPolicy(p.primaryRole);for(const key of Object.keys(policy.tickets))policy.tickets[key]=0;
 return {p,policy};
}
const step=(p,policy,day,extra={})=>m.applyProMaintenance(p,e.addDays('2028-03-01',day),{policy,participation:0,batting:false,pitching:false,exempt:false,...extra});
test('idle professionals lose only role-relevant stats after a full observation window',()=>{
 const {p,policy}=fixture();for(let day=0;day<27;day++)assert.deepEqual(step(p,policy,day),{});
 close(p.stats.contact,50);step(p,policy,27);close(p.stats.contact,49.9);close(p.stats.stamina,49.9);close(p.stats.velocity,50);close(p.stats.bq,50);
 for(let day=28;day<34;day++)step(p,policy,day);
 close(p.stats.contact,49.3);assert.equal(p.proMaintenance.days.length,28);
 const saved=JSON.parse(JSON.stringify(p));assert.equal(m.validProMaintenance(saved.proMaintenance),true);
 assert.deepEqual(step(saved,policy,33),{});assert.deepEqual(saved.stats,p.stats);
 step(saved,policy,34);step(p,policy,34);assert.deepEqual(saved.stats,p.stats);
});
test('completed training maintains each assigned stat independently',()=>{
 const {p,policy}=fixture();policy.tickets.contact=1;
 for(let day=0;day<40;day++)step(p,policy,day,{participation:1});
 close(p.stats.contact,50);assert.ok(p.stats.power<50);
 const balanced=fixture();for(const key of Object.keys(balanced.policy.tickets))balanced.policy.tickets[key]=1;
 for(let day=0;day<40;day++)step(balanced.p,balanced.policy,day,{participation:day%7<5?1:0});
 close(balanced.p.stats.contact,50);close(balanced.p.stats.recovery,50);
});
test('regular batting and starting pitching count as maintenance, independently for two-way players',()=>{
 for(const position of ['SS','SP']){
  const {p,policy}=fixture(position);
  for(let day=0;day<40;day++)step(p,policy,day,{batting:position==='SS'&&day%7<5,pitching:position==='SP'&&day%6===0});
  for(const stat of Object.values(p.stats))close(stat,50);
 }
 const {p,policy}=fixture('SP');p.twoWay={pitchingPosition:'SP',battingPosition:'SS',nextAssignment:'pitching',reputationBonus:0};
 for(let day=0;day<40;day++)step(p,policy,day,{batting:true});
 close(p.stats.contact,50);assert.ok(p.stats.control<50);close(p.stats.stamina,50);
});
test('protected rest cannot cause loss or an immediate post-injury penalty',()=>{
 const {p,policy}=fixture();for(let day=0;day<35;day++)step(p,policy,day,{exempt:true});
 for(let day=35;day<48;day++)step(p,policy,day);
 close(p.stats.contact,50);
 step(p,policy,48);assert.ok(p.stats.contact<50);
 const before=p.stats.contact;step(p,policy,49,{exempt:true});close(p.stats.contact,before);
});
test('school players, long calendar gaps, minimum stats and legacy saves are safe',()=>{
 const {p,policy}=fixture();delete p.careerMode;
 for(let day=0;day<40;day++)step(p,policy,day);assert.equal(p.proMaintenance,undefined);
 p.careerMode='pro';for(let day=0;day<28;day++)step(p,policy,day);
 const before=p.stats.contact;step(p,policy,100);close(p.stats.contact,before);assert.equal(p.proMaintenance.days.length,1);
 p.stats.contact=1;for(let day=101;day<140;day++)step(p,policy,day);close(p.stats.contact,1);
 assert.equal(m.validProMaintenance(undefined),true);
 assert.equal(m.validProMaintenance({days:[{date:'2028-03-01',credits:[NaN]}]}),false);
});
test('career save round trip preserves maintenance history and subsequent losses',()=>{
 const pc=require('../.test-build/lib/sim/pro-career.js'),save=require('../.test-build/lib/career-save.js');
 const state=pc.acknowledgeCareer(pc.createProfessionalDemo('maintenance-save','유지기록','SS'));
 const p=e.getPlayer(state),policy=e.defaultPolicy(p.primaryRole);for(const key of Object.keys(policy.tickets))policy.tickets[key]=0;
 for(let offset=27;offset>=0;offset--)m.applyProMaintenance(p,e.addDays(state.date,-offset),{policy,participation:0,batting:false,pitching:false,exempt:false});
 const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(state))).state,q=e.getPlayer(restored);
 assert.deepEqual(q.proMaintenance,p.proMaintenance);
 const next=e.addDays(state.date,1),activity={policy,participation:0,batting:false,pitching:false,exempt:false};
 m.applyProMaintenance(p,next,activity);m.applyProMaintenance(q,next,activity);assert.deepEqual(q.stats,p.stats);
});
