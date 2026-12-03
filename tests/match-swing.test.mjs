import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),swing=require('../.test-build/lib/sim/match-swing.js');
const base={bb:.09,hit:.26,hr:.08,double:.2,triple:.015,k:.28};
// 엔진의 타석 판정 순서(볼넷 → 안타 → 종류, 아웃 → 삼진)를 그대로 흉내 낸다.
function engineResult(p,rolls){
 if(rolls.bb<p.bb)return 'walk';
 if(rolls.hit<p.hit){const k=rolls.kind;return k<p.hr?'homerun':k<p.hr+p.double?'double':k<p.hr+p.double+p.triple?'triple':'single';}
 return rolls.k<p.k?'strikeout':'out';
}
test('forced probabilities send every engine roll to the chosen result',()=>{
 for(const result of swing.swingResults){
  for(const roll of [0,.37,.999999]){
   const got=engineResult(swing.forcedSwingProbabilities(base,result),{bb:roll,hit:roll,kind:roll,k:roll});
   assert.equal(got,['groundout','flyout'].includes(result)?'out':result,`${result} @ ${roll}`);
  }
 }
 assert.equal(swing.forcedSwingProbabilities(base,undefined),base);
});
test('contact grade sets hit chance; ability probabilities still decide the kind of hit',()=>{
 const r=swing.swingContactRules;
 assert.ok(Math.abs(r.perfect.hit(.26)-.888)<1e-9);assert.equal(r.perfect.hit(.4),.95);assert.equal(r.perfect.hit(.05),.7);
 assert.ok(Math.abs(r.good.hit(.26)-.52)<1e-9);assert.ok(Math.abs(r.weak.hit(.26)-.117)<1e-9);
 // perfect 홈런 비율은 장타력(엔진 hr 비율)에 비례한다
 assert.ok(r.perfect.hr(.17)>r.perfect.hr(.08));assert.equal(r.weak.hr(.17),0);
 assert.equal(swing.swingContactResult(base,'perfect',[.5,0,0]),'homerun');
 assert.equal(swing.swingContactResult(base,'perfect',[.5,.99,0]),'single');
 assert.equal(swing.swingContactResult(base,'perfect',[.9,0,.1]),'groundout');
 assert.equal(swing.swingContactResult(base,'perfect',[.9,0,.9]),'flyout');
 assert.equal(swing.swingContactResult(base,'weak',[.05,0,0]),'double');
 assert.equal(swing.swingContactResult(base,'weak',[.5,0,.1]),'groundout');
 // 많이 굴리면 perfect가 good보다, good이 weak보다 안타가 많다
 const rate=grade=>{let hits=0;for(let i=0;i<4000;i++){const x=(i*.618034)%1,y=(i*.414214)%1;if(!['groundout','flyout'].includes(swing.swingContactResult(base,grade,[x,y,.5])))hits++;}return hits/4000;};
 assert.ok(rate('perfect')>rate('good')&&rate('good')>rate('weak'));
});
