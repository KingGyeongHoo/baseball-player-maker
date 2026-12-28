import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const e=require('../.test-build/lib/sim/engine.js');
const pc=require('../.test-build/lib/sim/pro-career.js');
const roster=require('../.test-build/lib/sim/pro-roster.js');
const retirement=require('../.test-build/lib/sim/pro-retirement.js');
const {isFirstTeam}=require('../.test-build/lib/sim/team-ids.js');
const save=require('../.test-build/lib/career-save.js');
const ProLeague=require('../.test-build/app/components/pro-league.js').default;
const demo=pc.acknowledgeCareer(pc.createProfessionalDemo('initial-veterans','노장검증','SS'));

test('a new league starts with some 34 to 39 year olds without changing their abilities or my player',()=>{
  const pros=demo.players.filter(p=>p.professional&&p.id!==demo.playerId),old=pros.filter(p=>p.age>=34);
  assert.ok(old.length>=25&&old.length<=75,`노장 ${old.length}명`);assert.ok(old.every(p=>p.age<=39));assert.ok(old.some(p=>isFirstTeam(p.teamId)));
  for(const p of old)assert.equal(p.professional.rookieYear,demo.calendar.seasonYear-(p.age-19));
  assert.equal(e.getPlayer(demo).age,pc.createProfessionalDemo('initial-veterans','노장검증','SS').players.find(p=>p.id===demo.playerId).age);assert.equal(e.getPlayer(demo).professional.priorLowSeasons,undefined);
  const base=Array.from({length:400},(_,i)=>{const p=roster.createCareerNPC(`mix-${i}`,0,i,'pro',true,'SS');p.id=`mix-${i}`;return p;}),mixed=roster.mixInitialVeterans('mix',structuredClone(base),()=>true);
  assert.deepEqual(mixed.map(p=>({...p,age:0})),base.map(p=>({...p,age:0})));assert.deepEqual(roster.mixInitialVeterans('mix',structuredClone(base),()=>true),mixed);
  const share=mixed.filter(p=>p.age>=34).length/400;assert.ok(share>.05&&share<.16);
});
test('seasons before the league existed count only for starting veterans and only next to recorded low seasons',()=>{
  const s=structuredClone(demo),year=s.calendar.seasonYear,p=s.players.find(p=>p.professional&&p.id!==s.playerId);
  const low=y=>({year:y,grade:'F',seasonRank:{grade:'F',rank:90,level:'second'}});
  p.age=36;p.professional.assessments=[low(year)];delete p.professional.priorLowSeasons;assert.equal(retirement.veteranRetirementReason(p,year),undefined);
  p.professional.priorLowSeasons=1;assert.equal(retirement.veteranRetirementReason(p,year),undefined);
  p.professional.priorLowSeasons=2;assert.match(retirement.veteranRetirementReason(p,year),/3시즌 연속/);
  p.professional.priorLowSeasons=1;p.professional.assessments=[low(year),low(year+1)];assert.match(retirement.veteranRetirementReason(p,year+1),/3시즌 연속/);
  // 리그 기록이 시작된 뒤에 빠진 시즌은 메우지 않는다
  p.professional.priorLowSeasons=2;p.professional.assessments=[low(year),low(year+2)];assert.equal(retirement.veteranRetirementReason(p,year+2),undefined);
  p.age=35;p.professional.assessments=[low(year)];assert.equal(retirement.veteranRetirementReason(p,year),undefined);
  const loaded=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(demo))).state;
  assert.deepEqual(loaded.players.map(p=>p.professional?.priorLowSeasons),demo.players.map(p=>p.professional?.priorLowSeasons));assert.ok(demo.players.some(p=>p.professional?.priorLowSeasons===2));assert.ok(demo.players.every(p=>p.age>=35||p.professional?.priorLowSeasons===undefined));
});
test('Pohang retirements join the season list',()=>{
  const pohang=require('../.test-build/lib/sim/pohang-whales.js'),s=structuredClone(demo),year=s.calendar.seasonYear,p=pohang.pohangMembers(s).find(p=>p.id!==s.playerId);
  assert.ok(p,'포항 선수');p.age=38;s.proWorld.seasons.push({year,endDate:`${year}-10-30`,standings:[],farmStandings:[],champion:0,awards:[],draft:[]});
  pohang.renewPohangRoster(s,year+1);const row=s.proWorld.seasons.at(-1).retirees.find(r=>r.playerId===p.id);
  assert.equal(row.name,p.name);assert.equal(row.age,38);assert.match(row.reason,/포항 웨일즈/);assert.equal(p.professional.employment,'retired');
  const {clubLabel}=require('../.test-build/lib/sim/club-names.js');assert.match(clubLabel(s,row.club),/포항/);
});
test('the league tab shows last season retirees until this year is decided',()=>{
  const s=structuredClone(demo),year=s.calendar.seasonYear,html=()=>renderToStaticMarkup(createElement(ProLeague,{state:s,onRecords(){}}));
  assert.match(html(),new RegExp(`<h2>${year} 은퇴 선수</h2>`));assert.match(html(),/시즌 결산 후 은퇴 선수가 정해집니다/);
  s.proWorld.seasons=[{year:year-1,endDate:`${year-1}-10-30`,standings:[],farmStandings:[],champion:0,awards:[],draft:[],retirees:[{playerId:'gone',name:'떠난노장',age:38,position:'SS',club:0,proYears:18,reason:'은퇴'}]}];
  assert.match(html(),new RegExp(`<h2>${year-1} 은퇴 선수</h2>`));assert.match(html(),/떠난노장/);assert.match(html(),new RegExp(`${year}년 은퇴 선수는 스토브리그에서 정해집니다`));
  s.proWorld.stove={version:1,year:year+1,openedAt:`${year}-11-01`,closesAt:`${year+1}-01-01`,nextUpdate:`${year}-11-08`,round:0,closed:false,movedIds:[]};
  assert.match(html(),new RegExp(`<h2>${year} 은퇴 선수</h2>`));assert.ok(!html().includes('떠난노장'));
});
