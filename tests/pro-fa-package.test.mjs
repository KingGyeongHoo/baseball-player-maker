import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js');
const market=require('../.test-build/lib/sim/pro-market.js'),save=require('../.test-build/lib/career-save.js');
const pack=require('../.test-build/lib/sim/pro-fa-package.js');
const {ProContractPanel}=require('../.test-build/app/components/pro-career-panels.js');
e.params['pro_events.enabled']=0;e.params['events.focus_chance']=0;
const template=pc.acknowledgeCareer(pc.createProfessionalDemo('fa-package','주포지션','3B'));

function faFixture(){
 const s=structuredClone(template),p=e.getPlayer(s),club=p.teamId%10;
 p.teamId=club;p.proContract.status='regular';p.professional.employment='active';p.professional.faEligible=true;p.professional.faDays=900;p.professional.contract.endYear=2028;
 p.age=27;p.fatigue=0;p.recentZ=0;delete p.professional.managedUntil;
 for(const key of Object.keys(p.stats))p.stats[key]=80;
 p.professional.assessments=[{year:2028,date:'2028-10-31',score:79,grade:'A',cumulative:79,cumulativeGrade:'A',ability:80,role:p.primaryRole,squad:'first',developmental:false,reserveSeason:false,firstTeam:true,secondOnly:false,firstGames:100,source:'season-end'}];
 s.phase='ended';s.date='2028-11-01';s.proWorld.stage='summary';s.proWorld.seasonClosed=true;s.careerNotice=undefined;s.noticeQueue=[];s.careerEvent=null;
 for(const c of s.proWorld.clubs)c.budget=1e12;
 s.players=s.players.filter(q=>q.id===p.id||q.teamId%10===club||q.position==='3B');
 return s;
}
const faOffers=s=>s.proWorld.clubs.flatMap(c=>market.offerFor(s,e.getPlayer(s),c.id,2029,'fa')??[]);

test('multi-year FA offers carry a signing bonus and options on top of the salary total',()=>{
 const s=faFixture(),offers=faOffers(s);assert.ok(offers.length);
 for(const offer of offers){
  assert.ok(offer.faPackage,'every regular FA offer has a package');
  const t=pack.faPackageTotals(offer.salary,offer.years,offer.faPackage);
  assert.equal(t.total,offer.salary*offer.years+offer.faPackage.signingBonus+offer.faPackage.optionPerSeason*offer.years);
  if(offer.years>=2)assert.ok(offer.faPackage.signingBonus>0);
  assert.equal(offer.faPackage.signingBonus%10_000_000,0);assert.equal(offer.faPackage.optionPerSeason%10_000_000,0);
 }
 assert.ok(offers.some(o=>o.years>=2));
});

test('the 10억 × 6년 example scales to roughly 100억 in total',()=>{
 const s=faFixture(),p=e.getPlayer(s);
 const offer={id:'x',club:0,year:2029,years:6,salary:1_000_000_000,role:'',kind:'fa',faTerms:{plan:'money',title:'',description:'',position:'3B',startingLevel:'first'},negotiated:false,final:false,competition:[]};
 const total=pack.faPackageTotals(offer.salary,offer.years,pack.faPackageFor(s.seed,p,offer)).total;
 assert.ok(total>=8_500_000_000&&total<=11_500_000_000,`${total}`);
 assert.equal(pack.moneyText(10_005_000_000),'100억 500만 원');
});

test('last-chance and non-FA offers have no bonus or options',()=>{
 const s=faFixture(),p=e.getPlayer(s);
 const base={id:'x',club:0,year:2029,years:1,salary:33_000_000,role:'',negotiated:false,final:true,competition:[]};
 assert.equal(pack.faPackageFor(s.seed,p,{...base,kind:'fa',lastChance:true}),undefined);
 assert.equal(pack.faPackageFor(s.seed,p,{...base,kind:'renewal'}),undefined);
});

test('signing pays the bonus once, options pay by registration and season grade, and the package survives a save',()=>{
 const s=faFixture(),p=e.getPlayer(s),pro=p.professional,offer=faOffers(s).find(o=>o.years>=2);
 const before=pro.earnings;market.signContract(s,p,offer);
 assert.equal(pro.earnings-before,offer.faPackage.signingBonus);
 assert.deepEqual(pro.contract.faPackage,offer.faPackage);
 pack.paySigningBonus(pro,pro.contract);assert.equal(pro.earnings-before,offer.faPackage.signingBonus,'not paid twice');
 const per=offer.faPackage.optionPerSeason,half=Math.floor(per/2/10_000_000)*10_000_000;
 const row=(year,firstDays,grade)=>({year,date:`${year}-10-31`,score:70,grade:'B',cumulative:70,cumulativeGrade:'B',ability:80,role:p.primaryRole,squad:'first',developmental:false,reserveSeason:false,source:'season-end',
  honorRegistration:{seasonDays:100,firstDaysByClub:{[offer.club]:firstDays}},seasonRank:{version:2,year,role:'batter',level:'first',war:1,rank:1,total:10,grade}});
 pro.assessments.push(row(2029,90,'A'));
 let paid=pro.earnings;pack.payOption(pro,pro.contract,2029);assert.equal(pro.earnings-paid,per);
 pack.payOption(pro,pro.contract,2029);assert.equal(pro.earnings-paid,per,'one option payment per season');
 pro.assessments.push(row(2030,90,'D'));
 paid=pro.earnings;pack.payOption(pro,pro.contract,2030);assert.equal(pro.earnings-paid,half);
 for(const r of pro.assessments)delete r.seasonRank;
 const restored=e.getPlayer(save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state);
 assert.deepEqual(restored.professional.contract.faPackage,offer.faPackage);
 // 입단 계약금 행은 신인 계약 것이라 이 FA 계약의 지급 행만 센다
 assert.equal(restored.professional.bonuses.filter(row=>row.contractId===pro.contract.id).length,3);
});

test('negotiation raises the bonus and options with the salary, and the offer card shows the total',()=>{
 const s=faFixture();market.openContractMarket(s);
 const offer=s.proWorld.market.offers.find(o=>o.faPackage&&o.years>=2)??s.proWorld.market.offers.find(o=>o.faPackage);assert.ok(offer);
 const old={...offer.faPackage},salary=offer.salary;market.negotiateOffer(s,offer.id);
 if(offer.salary>salary)assert.ok(offer.faPackage.signingBonus>=old.signingBonus&&offer.faPackage.optionPerSeason>=old.optionPerSeason);
 const html=renderToStaticMarkup(createElement(ProContractPanel,{state:s,disabled:false,onAction(){},onRetire(){}}));
 assert.match(html,/총액 /);assert.match(html,/계약금/);
});
