import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js'),life=require('../.test-build/lib/sim/pro-season.js'),world=require('../.test-build/lib/sim/pro-world.js');
const q=require('../.test-build/lib/sim/pro-squads.js'),r=require('../.test-build/lib/roster-records.js'),{RosterTable}=require('../.test-build/app/components/player-roster.js');
e.params['pro_events.enabled']=0;
const template=pc.acknowledgeCareer(pc.createProfessionalDemo('four-squads','새신인','SS'));
const fixture=()=>structuredClone(template);
const skills=(p,n)=>{for(const key of Object.keys(p.stats))p.stats[key]=n;p.recentZ=0;p.fatigue=0;p.forcedRest=false;p.injury=null;};

test('a depleted first team repairs missing fielders and its five-man rotation during a live week',()=>{
 for(const date of ['2028-06-01','2028-09-10']){
  const s=fixture();s.date=date;s.proWorld.stage='regular';s.weekProgress={};delete s.proWorld.openingRosterDate;
  const before=new Map(s.players.map(p=>[p.id,structuredClone(p.stats)]));
  for(const p of s.players){p.injury=null;p.forcedRest=false;p.fatigue=0;p.trainingPolicy=e.defaultPolicy(p.primaryRole);delete p.professional.contract.faTerms;}
  const first=s.players.filter(p=>p.teamId===0),ss=first.filter(p=>p.position==='SS'),arms=first.filter(p=>p.position==='SP');
  for(const p of [...ss,...arms.slice(3)]){p.teamId=20;p.proContract.status='regular';p.professional.lastRegistration=date;}
  // Neither a just-moved third-team player nor a sole farm-position cover can
  // normally be promoted immediately; emergency vacancies still need filling.
  for(const p of s.players.filter(p=>p.teamId===10&&['SS','SP'].includes(p.position)))p.professional.farmVacancyPosition=p.position;
  q.normalizeFirstTeamRoster(s,0);
  const roster=s.players.filter(p=>p.teamId===0),side=world.professionalLineup(s,roster,date);
  assert.ok(roster.filter(p=>p.position==='SP').length>=5,date);assert.equal(side.field.length,9,date);assert.ok(side.starter,date);
  for(const p of s.players)assert.deepEqual(p.stats,before.get(p.id));
  const ids=roster.map(p=>p.id);q.normalizeFirstTeamRoster(s,0);assert.deepEqual(s.players.filter(p=>p.teamId===0).map(p=>p.id),ids);
 }
});

test('registration counts are exactly 29 or 32 despite cooldowns, missing reserves, and excess players',()=>{
 for(const capacity of [29,32])for(const count of [16,28,29,32,36]){
  const s=fixture();s.date='2028-06-10';s.proWorld.stage='regular';s.weekProgress={};
  if(capacity===32)s.proWorld.postseasonExpansion={year:2028,clubs:[0],calledUp:[]};
  const first=s.players.filter(p=>p.teamId===0);
  for(const p of first.slice(count))p.teamId=20;
  let i=0;while(s.players.filter(p=>p.teamId===0).length<count){const p=structuredClone(first[i++%first.length]);p.id=`excess-${i}`;s.players.push(p);}
  for(const p of s.players.filter(p=>p.teamId>=10&&p.teamId%10===0)){p.teamId=20;p.professional.lastRegistration=s.date;}
  q.normalizeFirstTeamRoster(s,0);
  assert.equal(s.players.filter(p=>p.teamId===0).length,capacity,`${capacity}/${count}`);
  const selected=s.players.filter(p=>p.teamId===0).map(p=>p.id);q.normalizeFirstTeamRoster(s,0);
  assert.deepEqual(s.players.filter(p=>p.teamId===0).map(p=>p.id),selected);
 }
});

test('an organization with too few regular players hires real minimum-salary depth without changing developmental status',()=>{
 const s=fixture(),p=e.getPlayer(s);s.players=[p];p.teamId=30;p.proContract.status='developmental';
 s.date='2028-06-10';s.proWorld.stage='regular';
 q.normalizeFirstTeamRoster(s,0);
 assert.equal(s.players.filter(p=>p.teamId===0).length,29);assert.equal(p.proContract.status,'developmental');assert.equal(p.teamId,30);
 const hired=s.players.filter(p=>p.id!==s.playerId);assert.ok(hired.every(p=>p.professional.contract.salary===33_000_000));
 const count=s.players.length;q.normalizeFirstTeamRoster(s,0);assert.equal(s.players.length,count);
});
test('regular rookies start in the third squad at full growth, with no independent third or developmental schedule',()=>{
 const s=fixture(),p=e.getPlayer(s);assert.equal(q.proSquad(p.teamId),'third');assert.equal(s.postSchool.pro.level,'third');assert.equal(e.growthMultiplier(p),1);assert.equal(s.teams.length,44);
 assert.ok(s.calendar.events.every(g=>[g.homeTeamId,g.awayTeamId].every(t=>t<20||t>=100&&t<200)));assert.ok(!s.calendar.competitions.some(c=>/third|developmental/.test(c.id)));
 for(const rookie of s.players.filter(p=>p.professional.rookieYear===s.calendar.seasonYear))assert.equal(q.proSquad(rookie.teamId),rookie.proContract.status==='developmental'?'developmental':'third');
});
test('annual intake is split 90/10, salaries and growth follow status, and repeated drafts add nobody',()=>{
 const s=fixture(),old=new Set(s.players.map(p=>p.id)),year=s.calendar.seasonYear+1;life.addRookieClass(s,year);const added=s.players.filter(p=>!old.has(p.id)&&p.professional.contract.club<10),dev=added.filter(p=>p.proContract.status==='developmental');
 assert.ok(added.length>=90&&added.length<=110);assert.equal(dev.length,Math.round(added.length*.1));
 for(const p of added){const d=p.proContract.status==='developmental';assert.equal(q.proSquad(p.teamId),d?'developmental':'third');assert.equal(e.growthMultiplier(p),d?.9:1);assert.equal(p.professional.contract.salary,d?33_000_000:50_000_000);}
 const ids=s.players.map(p=>p.id);life.addRookieClass(s,year);assert.deepEqual(s.players.map(p=>p.id),ids);life.settleNPCFreeAgents(s,year);assert.equal(s.players.filter(p=>!old.has(p.id)&&p.professional.rookieYear===year&&p.professional.contract?.club<10).length,added.length);
});
test('one-time organization respects the second-team promotion step and preserves records and contracts',()=>{
 const s=fixture();delete s.proWorld.squadsVersion;const club=0,members=s.players.filter(p=>p.teamId>=0&&p.teamId%10===club&&p.position==='SS');
 const high=members[0],low=members[1],dev=members[2];skills(high,90);skills(low,35);skills(dev,99);high.teamId=20;low.teamId=0;dev.teamId=0;dev.proContract.status='developmental';
 const before=new Map(s.players.map(p=>[p.id,{team:p.teamId,stats:structuredClone(p.stats),records:structuredClone(p.seasonStats),contract:structuredClone(p.professional.contract)}])),rng={...s.rngStates};
 assert.equal(q.reorganizeProSquads(s),true);assert.equal(q.proSquad(high.teamId),'second');assert.equal(q.proSquad(dev.teamId),'developmental');
 for(let club=0;club<10;club++){assert.ok(s.players.filter(p=>p.teamId===club).length<=30);assert.ok(s.players.filter(p=>p.teamId===club+10).length<=30);}
 for(const p of s.players){if(p.teamId>=0&&p.teamId<10)assert.ok(before.get(p.id).team<20);assert.deepEqual(p.stats,before.get(p.id).stats);assert.deepEqual(p.seasonStats,before.get(p.id).records);assert.deepEqual(p.professional.contract,before.get(p.id).contract);}
 assert.deepEqual(s.rngStates,rng);assert.equal(q.reorganizeProSquads(s),false);
});
test('at equal selection scores third-squad players precede developmental players for promotion',()=>{
 const s=fixture(),third=e.getPlayer(s),dev=s.players.find(p=>p.id!==third.id);skills(third,76);skills(dev,82);third.teamId=20;third.proContract.status='regular';dev.teamId=30;dev.proContract.status='developmental';s.players=[dev,third];
 assert.equal(e.selectionScore(third),e.selectionScore(dev));assert.deepEqual(q.reservePromotionCandidates(s,0).map(p=>p.id),[third.id,dev.id]);
});
test('a reserve can play a real second-team evaluation without changing squads and gets only real records',()=>{
 const s=fixture(),p=e.getPlayer(s),team=p.teamId,club=team%10;skills(p,80);const game=s.calendar.events.find(g=>g.competitionId==='pro-second'&&[g.homeTeamId,g.awayTeamId].includes(club+10));s.date=game.date;s.proWorld.stage='regular';
 // Isolate this reserve's turn; other players have already had real appearances.
 for(const other of s.players)if(other.id!==p.id&&other.professional)other.professional.lastAppearance=e.addDays(s.date,-1);
 for(const other of s.players)if(other.id!==p.id&&other.teamId>=10&&other.teamId%10===club&&other.position===p.position)other.trainingPolicy.mode='rest';
 world.prepareEvaluationOpportunities(s,[game.id]);assert.ok(game.evaluationPlayers.includes(p.id));e.simulateGame(s,game,[game.homeTeamId,game.awayTeamId].map(team=>s.players.filter(p=>p.teamId===team)));
 assert.equal(game.status,'completed');assert.equal(p.teamId,team);assert.ok(p.seasonByLevel.second.batting.PA>0);assert.equal(p.seasonStats.games.batting,1);assert.equal(game.proAppearances[p.id].teamId,club+10);assert.equal(p.professional.faDays,0);
 const later=s.calendar.events.find(g=>g.competitionId==='pro-second'&&g.date>game.date&&[g.homeTeamId,g.awayTeamId].includes(club+10));s.date=later.date;world.prepareEvaluationOpportunities(s,[later.id]);assert.ok(!later.evaluationPlayers.includes(p.id));
 const html=renderToStaticMarkup(createElement(RosterTable,{state:s,players:[p],field:'batting',level:'third',assignments:new Map([[p.id,true]]),onSelect(){}}));assert.match(html,/잔류/);assert.doesNotMatch(html,/주전|후보/);assert.match(html,/출전평가/);
});
test('position competition groups actual registrations and hides the affiliation column',()=>{
 const {PositionCompetition}=require('../.test-build/app/components/player-roster.js');
 const s=fixture(),mine=e.getPlayer(s),club=mine.teamId%10;
 const rival=(name,offset,developmental=false)=>{
  const p=structuredClone(mine);p.id=p.name=name;p.teamId=club+offset;
  p.proContract.status=developmental?'developmental':'regular';
  p.seasonByLevel.first.batting.PA=50;
  return p;
 };
 s.players=[mine,rival('1군예시',0),rival('2군육성예시',10,true),rival('잔류예시',20),rival('육성등록예시',30,true)];
 const html=renderToStaticMarkup(createElement(PositionCompetition,{state:s,player:mine,onSelect(){}}));
 const sections=[...html.matchAll(/<section aria-label="([^"]+)">([\s\S]*?)<\/section>/g)];
 assert.deepEqual(sections.map(([,label])=>label),['1군','2군','잔류군']);
 assert.ok(sections[0][2].includes('1군예시'));assert.ok(!sections[0][2].includes('2군육성예시'));
 assert.ok(sections[1][2].includes('2군육성예시'));assert.ok(!sections[1][2].includes('잔류예시'));
 assert.ok(sections[2][2].includes('잔류예시'));assert.ok(sections[2][2].includes('육성등록예시'));
 assert.ok(!html.includes('<th>소속</th>'));
});
test('pro grade boundaries center C on 76 and use the same rounded score shown in the roster',()=>{
 for(const [score,grade] of [[70.9,'F'],[71,'E'],[72.9,'E'],[73,'D'],[74.9,'D'],[75,'C'],[76,'C'],[76.9,'C'],[77,'B'],[78.9,'B'],[79,'A'],[81,'A'],[81.1,'S'],[81.04,'A'],[81.06,'S'],[null,'—']])assert.equal(r.rosterGrade(score,true),grade);
 assert.equal(r.rosterGrade(76,false),'A');
});
