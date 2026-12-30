import test from 'node:test';
import {attachTestRanks} from './helpers/career-ranks.mjs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js');
const honors=require('../.test-build/lib/sim/retirement-honors.js'),retirement=require('../.test-build/lib/sim/pro-retirement.js'),assess=require('../.test-build/lib/sim/pro-assessment.js');
const jersey=require('../.test-build/lib/jersey-numbers.js'),save=require('../.test-build/lib/career-save.js'),locks=require('../.test-build/lib/retired-number-reservations.js');
const {createElement}=require('react'),{renderToStaticMarkup}=require('react-dom/server'),Retirement=require('../.test-build/app/components/pro-retirement-dashboard.js').default;
const squads=require('../.test-build/lib/sim/pro-squads.js');
const honorStatus=require('../.test-build/lib/sim/retirement-honor-status.js');
const template=pc.acknowledgeCareer(pc.createProfessionalDemo('retirement-honors','구단의전설','SP'));
// 이번 시즌 1군 기록에 통산 기록 기준(600홈런·3000안타·200승·250세이브·2500탈삼진)을 채우거나 비운다
function setMilestones(p,on){
 const first=p.seasonByLevel.first;
 first.batting.HR=on?600:0;first.batting.H=on?3000:0;first.pitching.SO=on?2500:0;first.games={...(first.games??{}),wins:on?200:0,saves:on?250:0};
}
function fixture(count=21,score=80){
 const s=structuredClone(template),p=e.getPlayer(s),pro=p.professional,club=pro.contract.club,rookie=2028,year=rookie+count-1;
 s.date=`${year}-10-31`;s.calendar.seasonYear=year;s.proWorld.year=year;s.proWorld.seasonClosed=true;s.proWorld.stage='summary';s.careerNotice=null;s.noticeQueue=[];
 pro.rookieYear=rookie;pro.firstClub=club;pro.service=[{club,from:rookie,to:year}];pro.movements=[];pro.employment='active';p.teamId=club;p.jerseyNumber=67;pro.contract.endYear=year;
 pro.assessments=Array.from({length:count},(_,i)=>({year:rookie+i,date:`${rookie+i}-10-31`,score,grade:'A',cumulative:score,cumulativeGrade:'A',ability:80,role:p.primaryRole,squad:'first',developmental:false,reserveSeason:false,firstTeam:true,secondOnly:false,firstGames:0,source:'season-end',firstWarByClub:{[club]:i===0?50:0},honorRegistration:{seasonDays:100,firstDaysByClub:{[club]:90}}}));
 attachTestRanks(p);
 // 영구결번 업적 점수는 통산 기록(5개 + 복합 1개 = 18점)으로 기본 충족시켜 기간·WAR 경로를 독립적으로 검증한다(통산 기록은 수상 가산점과 무관)
 setMilestones(p,true);
 s.proWorld.seasons.push(...Array.from({length:Math.min(count,7)},(_,i)=>({year:rookie+i,awards:[],individualAwards:[],draft:[],standings:[],farmStandings:[],champion:club})));
 // General service tests use ordinary rookie seasons. Exception tests set stronger WAR explicitly.
 for(const row of pro.assessments.slice(0,3))row.war.first.batting=Math.min(3,row.war.first.batting);
 return {s,p,pro,club};
}
test('the first three seasons qualify individually only with 90 percent registration and first-team WAR above three',()=>{
 const {s,p,pro,club}=fixture(4);
 const setWar=(row,value)=>{row.war.first={...row.war.first,batting:value,pitching:0,fielding:0,positional:0};};
 for(const row of pro.assessments)setWar(row,0);
 const [first,second,third]=pro.assessments;
 setWar(first,3);setWar(second,3.01);setWar(third,5);third.honorRegistration.firstDaysByClub[club]=89;
 assert.equal(honors.retirementEligibility(s,p).seasons,2); // Second and fourth seasons only.
 third.honorRegistration.firstDaysByClub[club]=90;assert.equal(honors.retirementEligibility(s,p).seasons,3);
 setWar(first,3.000001);assert.equal(honors.retirementEligibility(s,p).seasons,4);
 delete first.war;assert.equal(honors.retirementEligibility(s,p).seasons,3);
 setWar(second,0);second.war.second.batting=100;assert.equal(honors.retirementEligibility(s,p).seasons,2);
});

test('older honor snapshots recalculate qualifying rookie seasons once without counting the unfinished year',()=>{
 const {s,p,pro}=fixture(10),upgrade=require('../.test-build/lib/sim/career-honor-upgrade.js');
 for(const row of pro.assessments.slice(0,3))row.war.first.batting=3.1;
 pro.retirementHonorStatus={...honorStatus.seasonEndHonorStatus(s,p),rulesVersion:2};
 pro.retirementHonorStatus.progress.seasons-=3;pro.retirementHonorStatus.progress.consecutive-=3;
 s.proWorld.careerHonorRulesVersion=6;const completed=s.calendar.seasonYear;s.calendar.seasonYear++;s.proWorld.year++;s.proWorld.seasonClosed=false;s.date=`${completed+1}-02-01`;
 const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state,status=e.getPlayer(restored).professional.retirementHonorStatus;
 assert.equal(status.rulesVersion,3);assert.equal(status.year,completed);assert.equal(status.progress.seasons,10);assert.equal(status.progress.consecutive,10);assert.equal(restored.proWorld.careerHonorRulesVersion,7);assert.equal(upgrade.needsCareerHonorUpgrade(restored),false);
});

test('honor badges keep the completed season snapshot through training and a new season',()=>{
 const {s,p,pro}=fixture(16);
 pro.firsts.debut='2028-06-01';
 const snapshot=honorStatus.seasonEndHonorStatus(s,p);
 assert.equal(snapshot.debutSeasons,16);
 pro.retirementHonorStatus=snapshot;
 s.calendar.seasonYear++;s.proWorld.seasonClosed=false;
 pro.assessments=[];pro.service=[];
 assert.deepEqual(honorStatus.displayedHonorStatus(s,p),snapshot);
 const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
 assert.deepEqual(e.getPlayer(restored).professional.retirementHonorStatus,snapshot);
});
test('legacy honor badges exclude an unfinished season and count ten completed debut seasons',()=>{
 const {s,p,pro}=fixture(10);
 pro.firsts.debut='2028-06-01';
 const closed=honorStatus.displayedHonorStatus(s,p);
 assert.equal(closed.debutSeasons,10);
 s.proWorld.seasonClosed=false;
 const open=honorStatus.displayedHonorStatus(s,p);
 assert.equal(open.debutSeasons,9);
 assert.equal(open.year,s.calendar.seasonYear-1);
});
test('ceremony and tour use club WAR tiers with achievement points, and the tour accepts thirteen total credited seasons',()=>{
 const {s,p,pro,club}=fixture(16);setMilestones(p,false);for(const row of s.proWorld.seasons)row.champion=null;
 const clubWar=war=>{pro.assessments[0].firstWarByClub={[club]:war};};
 const award=(kind,category)=>({year:2028,playerId:p.id,playerName:p.name,club,kind,category,value:1});
 // 은퇴식: 구단 WAR 30+ 또는 20+ & 업적 3점, 은퇴 투어: 40+ 또는 30+ & 5점
 clubWar(30);let eligible=honors.retirementEligibility(s,p);assert.equal(eligible.ceremony,true);assert.equal(eligible.tour,false);
 clubWar(20);assert.equal(honors.retirementEligibility(s,p).ceremony,false);
 s.proWorld.seasons[0].awards.push(award('시즌 MVP','mvp'));assert.equal(honors.retirementEligibility(s,p).ceremony,true);
 clubWar(30);assert.equal(honors.retirementEligibility(s,p).tour,false);
 s.proWorld.seasons[1].awards.push({...award('골든글러브 투수','goldGlove'),year:2029});s.proWorld.seasons[2].awards.push({...award('골든글러브 투수','goldGlove'),year:2030});
 assert.equal(honors.retirementEligibility(s,p).tour,true);
 for(const season of s.proWorld.seasons)season.awards=[];clubWar(40);
 // Break the ten-year streak while retaining thirteen total credited seasons.
 pro.service=[{club:pro.firstClub,from:s.calendar.seasonYear-4,to:s.calendar.seasonYear}];
 eligible=honors.retirementEligibility(s,p);assert.equal(eligible.seasons,13);assert.equal(eligible.consecutive,5);assert.equal(eligible.tour,true);
 pro.assessments[3].honorRegistration.firstDaysByClub={};assert.equal(honors.retirementEligibility(s,p).tour,false);
});
test('debut-club tenure grants a farewell at twenty seasons and a tour at twenty-three without a career grade',()=>{
 for(const [count,ceremony,tour] of [[19,false,false],[20,true,false],[22,true,false],[23,true,true]]){
  const {s,p,pro,club}=fixture(count,71);
  pro.firsts={debut:'2028-07-01',debutClub:club};
  pro.assessments[0].honorRegistration.firstDaysByClub[club]=40;
  for(const row of pro.assessments){delete row.seasonRank;row.firstWarByClub={[club]:0};}
  const eligible=honors.retirementEligibility(s,p);
  assert.equal(eligible.grade,'—');assert.equal(eligible.ceremony,ceremony);assert.equal(eligible.tour,tour);
  assert.equal(eligible.retiredNumber,false);
  if(tour){
   retirement.retireProfessional(s);
   const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
   assert.equal(restored.proWorld.retirementHonors[0].debutClubSeasons,23);
   assert.equal(restored.proWorld.retirementHonors[0].score,null);
   assert.equal(restored.proWorld.retirementHonors[0].tour,true);
  }
 }
});
test('only a club-initiated trade from the debut club bridges up to two seasons before returning',()=>{
 for(const gap of [1,2,3]){
  const {s,p,pro,club}=fixture(23,71),other=(club+1)%10;
  // 구단 WAR 단계로는 은퇴 투어를 못 받게 해 데뷔 구단 근속 경로만 검증한다
  for(const row of pro.assessments)row.firstWarByClub={[club]:0};
  pro.firsts={debut:'2028-03-25'};
  pro.movements=[
   {date:'2028-02-01',from:null,to:club,kind:'입단',reason:'지명'},
   {date:'2035-12-01',from:club,to:other,kind:'트레이드',reason:'구단 주도'},
   {date:`${2035+gap}-12-01`,from:other,to:club,kind:'FA 이적',reason:'복귀'}
  ];
  for(const row of pro.assessments)if(row.year>2035&&row.year<=2035+gap)row.honorRegistration.firstDaysByClub={[other]:90};
  const hasTour=()=>honors.retirementEligibility(s,p).tour;
  assert.equal(hasTour(),gap<=2);
  pro.movements[1].requestedTrade=true;assert.equal(hasTour(),false);
  delete pro.movements[1].requestedTrade;
  pro.movements[1].kind='FA 이적';assert.equal(hasTour(),false);
  pro.movements[1].kind='트레이드';pro.firsts.debutClub=other;assert.equal(hasTour(),false);
 }
});

test('a 24-season debut-club veteran earns a farewell despite farm years, and a retired v3 save repairs it once',()=>{
 const {s,p,pro,club}=fixture(24,0);
 pro.firsts={debut:'2028-07-01',debutClub:club};
 for(const row of pro.assessments){row.honorRegistration.firstDaysByClub={};delete row.seasonRank;row.firstWarByClub={[club]:0};}
 const eligible=honors.retirementEligibility(s,p);
 assert.equal(eligible.seasons,0);assert.equal(eligible.debutSeasons,24);
 assert.equal(eligible.ceremony,true);assert.equal(eligible.tour,true);assert.equal(eligible.retiredNumber,false);
 retirement.retireProfessional(s);
 s.proWorld.careerHonorRulesVersion=3;s.proWorld.retirementHonors=[];
 const original=structuredClone(p.career),rng=structuredClone(s.rngStates);
 const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
 assert.equal(restored.proWorld.careerHonorRulesVersion,7);
 assert.equal(restored.proWorld.retirementHonors.length,1);
 assert.equal(restored.proWorld.retirementHonors[0].debutClubSeasons,24);
 assert.equal(restored.proWorld.retirementHonors[0].ceremony,true);assert.equal(restored.proWorld.retirementHonors[0].tour,true);
 assert.deepEqual(e.getPlayer(restored).career,original);assert.deepEqual(restored.rngStates,rng);
 const again=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(restored))).state;
 assert.deepEqual(again.proWorld.retirementHonors,restored.proWorld.retirementHonors);
});

test('season-end retirement waits for all awards and the stove button, then shows retirement before the highest honor',()=>{
 const life=require('../.test-build/lib/sim/pro-season.js');
 // Use a year without a November national tournament to isolate the awards/retirement flow.
 const {s,p,pro,club}=fixture(25,0);
 p.age=44;pro.firsts={debut:'2028-07-01',debutClub:club};
 for(const row of pro.assessments){row.honorRegistration.firstDaysByClub={};delete row.seasonRank;row.firstWarByClub={[club]:0};}
 pro.assessments.pop();s.proWorld.seasonClosed=false;s.proWorld.stage='regular';s.phase='weekStart';
 Object.assign(p.seasonByLevel.first.batting,{PA:550,AB:500,H:200,HR:40,BB:50,RBI:100});
 p.seasonStats=structuredClone(p.seasonByLevel.first);
 life.closeProfessionalSeason(s);
 assert.equal(s.proWorld.pendingRetirement,undefined);assert.equal(s.proWorld.retired,undefined);
 assert.equal(s.proWorld.stage,'summary');assert.equal(pro.employment,'active');assert.equal(p.teamId,club);
 assert.equal(life.canEnterNextProCamp(s),false);
 assert.throws(()=>life.actOnProCareer(s,{type:'market'}),/먼저/);
 let next=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
 while(next.careerNotice)next=pc.acknowledgeCareer(next);
 next=life.actOnProCareer(next,{type:'awards'});
 assert.equal(next.proWorld.pendingRetirement,undefined);
 const seen=[];
 for(let guard=0;next.careerNotice&&guard<20;guard++){
  seen.push(next.careerNotice.code);next=pc.acknowledgeCareer(next);
  assert.equal(next.proWorld.retired,undefined);
 }
 assert.ok(seen.includes(`awards:${s.calendar.seasonYear}`));
 assert.ok(seen.includes(`awards-summary:${s.calendar.seasonYear}`));
 assert.equal(next.careerNotice,undefined);assert.equal(next.careerEvent,null);
 const records=structuredClone(e.getPlayer(next).career);
 next=life.actOnProCareer(next,{type:'market'});
 assert.equal(next.proWorld.stage,'retired');assert.equal(next.proWorld.pendingRetirement,undefined);
 assert.equal(next.careerNotice.code,`retirement:${s.calendar.seasonYear}`);
 assert.match(next.careerNotice.title,/선수 은퇴$/);
 assert.equal(next.noticeQueue.filter(n=>n.code?.startsWith('retirement-honor:')).length,1);
 next=pc.acknowledgeCareer(next);assert.match(next.careerNotice.title,/은퇴 투어$/);
 next=pc.acknowledgeCareer(next);assert.equal(next.careerNotice,undefined);
 assert.deepEqual(e.getPlayer(next).career,records);
 const html=renderToStaticMarkup(createElement(Retirement,{state:next,onRecords(){},onNew(){},onSave(){}}));
 assert.match(html,/은퇴 커리어 저장/);assert.match(html,/선수 재생성/);assert.match(html,/야구인생 통산 기록/);
});

test('farewell notices select exactly one tier: retired number, tour, ceremony, or no honor',()=>{
 for(const [count,number,expected] of [[24,true,/영구결번$/],[24,false,/은퇴 투어$/],[20,false,/은퇴식$/],[4,false,null]]){
  const {s,p,pro,club}=fixture(count,0);pro.firsts={debut:'2028-07-01',debutClub:club};
  if(!number)for(const row of pro.assessments){row.honorRegistration.firstDaysByClub={};delete row.seasonRank;row.firstWarByClub={[club]:0};}
  retirement.retireProfessional(s);
  assert.match(s.careerNotice.title,/선수 은퇴$/);
  const next=pc.acknowledgeCareer(s);
  if(expected){assert.match(next.careerNotice.title,expected);assert.equal(next.noticeQueue.length,0);assert.equal(pc.acknowledgeCareer(next).careerNotice,undefined);}
  else assert.equal(next.careerNotice,undefined);
 }
});
test('old retired bullpen saves recalculate honors and retired numbers once without changing original WAR, records or RNG',()=>{
 const {s,p,pro,club}=fixture(16);
 for(const row of pro.assessments){row.role='불펜';row.seasonRank.role='bullpen';row.war.first.batting=0;row.war.first.pitching=1;row.firstWarByClub={[club]:row===pro.assessments[0]?65:0};}
 for(const row of pro.assessments.slice(0,4))s.proWorld.seasons.push({year:row.year,awards:[{year:row.year,playerId:p.id,playerName:p.name,club,kind:'시즌 MVP',category:'mvp',value:1},{year:row.year,playerId:p.id,playerName:p.name,club,kind:'골든글러브',category:'goldGlove',value:1},...['홈런왕','타점왕','도루왕'].map(kind=>({year:row.year,playerId:p.id,playerName:p.name,club,kind,value:1}))],draft:[],standings:[],farmStandings:[],champion:null});
 retirement.retireProfessional(s);delete s.proWorld.careerHonorRulesVersion;delete s.proWorld.retirementHonors;delete s.proWorld.retiredNumbers;
 const records=structuredClone(p.seasonByLevel),war=structuredClone(pro.assessments.map(r=>r.war)),rng=structuredClone(s.rngStates),news=structuredClone(s.proWorld.news);
 const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state,q=e.getPlayer(restored);
 assert.equal(restored.proWorld.stage,'retired');assert.equal(q.teamId,-1);assert.equal(q.professional.employment,'retired');
 assert.equal(restored.proWorld.retirementHonors[0].ceremony,true);assert.equal(restored.proWorld.retirementHonors[0].tour,true);
 assert.equal(restored.proWorld.retiredNumbers[0].criteria.clubWar,65);assert.equal(restored.proWorld.retiredNumbers[0].criteria.awardBonus,12);
 assert.deepEqual(q.professional.assessments.map(r=>r.war),war);assert.deepEqual(q.seasonByLevel,records);assert.deepEqual(restored.rngStates,rng);assert.deepEqual(restored.proWorld.news,news);
 const again=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(restored))).state;
 assert.deepEqual(again.proWorld.retirementHonors,restored.proWorld.retirementHonors);assert.deepEqual(again.proWorld.retiredNumbers,restored.proWorld.retiredNumbers);
});
test('raw club WAR is stored per season and bullpen pitching is tripled only when summed for retired numbers',()=>{
 const {s,p,pro,club}=fixture(16);
 for(const row of pro.assessments){row.role='불펜';row.seasonRank.role='bullpen';row.war.first.batting=0;row.war.first.pitching=1;const first=row===pro.assessments[0];row.firstWarByClub={[club]:first?15:0};row.firstPitchingWarByClub={[club]:first?15:0};}
 assert.equal(honors.retirementEligibility(s,p,true).progress.clubWar,45);assert.equal(pro.assessments[0].firstWarByClub[club],15);
 // 투구 WAR이 없는 구버전 값은 이미 환산된 것으로 보고 그대로 합산한다
 delete pro.assessments[0].firstPitchingWarByClub;assert.equal(honors.retirementEligibility(s,p,true).progress.clubWar,15);
 for(const row of pro.assessments)row.role=p.primaryRole,row.seasonRank.role='starter',row.firstPitchingWarByClub={[club]:row===pro.assessments[0]?15:0};
 assert.equal(honors.retirementEligibility(s,p,true).progress.clubWar,15);
});
test('a live legacy career upgrades cached grades once and preserves the input state',()=>{
 const {s,p,pro}=fixture(13);delete s.proWorld.careerHonorRulesVersion;
 for(const row of pro.assessments){row.role='불펜';row.seasonRank.role='bullpen';row.war.first.batting=0;row.war.first.pitching=1;row.cumulativeGrade='F';}
 const original=structuredClone(s),life=require('../.test-build/lib/sim/pro-season.js'),next=life.upgradeProfessionalState(s);
 assert.deepEqual(s,original);assert.equal(e.getPlayer(next).professional.assessments.at(-1).cumulativeGrade,'C');assert.equal(next.proWorld.careerHonorRulesVersion,7);
 assert.deepEqual(e.getPlayer(next).seasonByLevel,p.seasonByLevel);assert.equal(life.upgradeProfessionalState(next),next);
});
test('a legacy retired number with missing career evidence retains its recorded grade and reservation',()=>{
 const {s,pro}=fixture();retirement.retireProfessional(s);const original=structuredClone(s.proWorld.retiredNumbers[0]);pro.assessments=[];delete s.proWorld.careerHonorRulesVersion;
 require('../.test-build/lib/sim/career-honor-upgrade.js').upgradeCareerHonors(s);
 assert.deepEqual(s.proWorld.retiredNumbers[0],original);assert.doesNotThrow(()=>save.encodeCareerSave(s));
});
test('loading a doubled-WAR save restores raw grades and removes only a provably bonus-only retired number',()=>{
 const {s,p,pro,club}=fixture(16);
 for(const row of pro.assessments){row.role='불펜';row.seasonRank.role='bullpen';row.war.first.batting=0;row.war.first.pitching=1;row.firstWarByClub={[club]:row===pro.assessments[0]?20:0};row.cumulativeGrade='S';}
 retirement.retireProfessional(s);s.proWorld.careerHonorRulesVersion=1;
 s.proWorld.retiredNumbers=[{club,number:67,playerId:p.id,playerName:p.name,date:s.date,grade:'S',score:90,criteria:{clubWar:40,awardBonus:12,seasons:13}}];
 const raw=structuredClone(pro.assessments.map(r=>r.war));
 const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
 assert.equal(e.getPlayer(restored).professional.assessments.at(-1).cumulativeGrade,'B');assert.equal(restored.proWorld.careerHonorRulesVersion,7);
 assert.deepEqual(restored.proWorld.retiredNumbers,[]);assert.equal(restored.proWorld.retirementHonors[0].tour,true);
 assert.deepEqual(e.getPlayer(restored).professional.assessments.map(r=>r.war),raw);
 const next=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(restored))).state;assert.deepEqual(next.proWorld.retiredNumbers,[]);
});
test('retired numbers require ten credited seasons when the initial three do not meet the rookie exception',()=>{
 for(const [score,count,eligible] of [[82,12,false],[78,13,true]]){
  const {s,p}=fixture(count,score),result=honors.retirementEligibility(s,p);assert.equal(result.seasons,count-3);assert.equal(result.retiredNumber,eligible,`${score}:${count}`);
 }
});
test('a completed ten-season streak remains valid through a shorter final season',()=>{
 const {s,p,pro,club}=fixture(14);
 pro.assessments.at(-1).honorRegistration.firstDaysByClub[club]=89;
 assert.equal(honors.retirementEligibility(s,p).retiredNumber,true);
});
test('thirteen split seasons qualify only when a club-initiated trade interrupted the stint',()=>{
 const {s,p,pro,club}=fixture(17);
 const other=(club+1)%10;
 pro.service=[{club,from:2028,to:2036},{club:other,from:2037,to:2037},{club,from:2038,to:s.calendar.seasonYear}];
 pro.assessments.find(row=>row.year===2037).honorRegistration.firstDaysByClub={[other]:90};
 pro.movements=[
  {date:'2036-12-01',from:club,to:other,kind:'트레이드',reason:'구단 간 교환'},
  {date:'2037-12-01',from:other,to:club,kind:'FA 이적',reason:'원소속 구단 복귀'}
 ];
 const eligible=()=>honors.retirementEligibility(s,p).retiredNumber;
 assert.equal(honors.retirementEligibility(s,p).seasons,13);
 assert.equal(eligible(),true);
 const final=pro.assessments.at(-1).honorRegistration.firstDaysByClub;
 final[club]=89;assert.equal(eligible(),false);
 final[club]=90;
 pro.movements[0].requestedTrade=true;assert.equal(eligible(),false);
 delete pro.movements[0].requestedTrade;
 pro.movements[0].kind='FA 이적';assert.equal(eligible(),false);
 pro.movements=[];assert.equal(eligible(),false);
});
test('retired number tiers trade club WAR for achievement points: 80/7, 65/10, 50/15',()=>{
 const {s,p,pro,club}=fixture(13);setMilestones(p,false);
 const other=(club+1)%10,years=pro.assessments.slice(0,4).map(row=>row.year);
 pro.assessments[0].firstWarByClub={[club]:50,[other]:60};
 const award=(year,kind,extra={})=>({year,playerId:p.id,playerName:p.name,club,kind,value:1,...extra});
 s.proWorld.seasons=years.map(year=>({year,awards:[award(year,'시즌 MVP',{category:'mvp'})],individualAwards:[],draft:[],champion:null}));
 // MVP 4회 = 12점. 2군 MVP·다른 구단 골든글러브는 업적이 아니다
 s.proWorld.seasons[0].awards.push(award(years[0],'2군 시즌 MVP',{category:'mvp',level:'second'}),award(years[0],'골든글러브 · 투수',{category:'goldGlove',club:other}));
 const result=()=>honors.retirementEligibility(s,p,true);
 assert.equal(result().progress.clubWar,50);assert.equal(result().progress.achievement.points,12);assert.equal(result().progress.achievement.requiredPoints,15);assert.equal(result().retiredNumber,false);
 // 같은 시즌 같은 타이틀은 한 번만: 시상 기록과 개인 타이틀 표가 겹쳐도 1점
 s.proWorld.seasons[1].awards.push(award(years[1],'도루왕'));s.proWorld.seasons[1].individualAwards=[{level:'first',field:'batting',metric:'SB',winners:[{playerId:p.id,club}]}];
 for(const year of years.slice(2))s.proWorld.seasons.find(row=>row.year===year).awards.push(award(year,'골든글러브 · 투수',{category:'goldGlove'}));
 assert.equal(result().progress.achievement.points,15);assert.equal(result().retiredNumber,true);
 assert.deepEqual(result().criteria,{clubWar:50,awardBonus:result().criteria.awardBonus,seasons:10,achievementPoints:15});
 pro.assessments[0].firstWarByClub[club]=49.99;assert.equal(result().progress.achievement.requiredPoints,null);assert.equal(result().retiredNumber,false);
 // WAR 65면 10점, 80이면 7점
 for(const row of s.proWorld.seasons)row.awards=row.awards.filter(a=>a.category!=='goldGlove');s.proWorld.seasons[1].individualAwards=[];s.proWorld.seasons[1].awards=s.proWorld.seasons[1].awards.filter(a=>a.kind!=='도루왕');
 pro.assessments[0].firstWarByClub[club]=65;assert.equal(result().progress.achievement.points,12);assert.equal(result().progress.achievement.requiredPoints,10);assert.equal(result().retiredNumber,true);
 s.proWorld.seasons=s.proWorld.seasons.slice(0,2);s.proWorld.seasons[0].awards.push(award(years[0],'골든글러브 · 투수',{category:'goldGlove'}));
 assert.equal(result().progress.achievement.points,7);assert.equal(result().retiredNumber,false);
 pro.assessments[0].firstWarByClub[club]=80;assert.equal(result().progress.achievement.requiredPoints,7);assert.equal(result().retiredNumber,true);
 s.proWorld.seasons[0].awards.pop();assert.equal(result().retiredNumber,false);
});
test('veteran retirement waits until the remaining contract is served',()=>{
 const life=require('../.test-build/lib/sim/pro-season.js');
 const {s,p,pro,club}=fixture(25,0),year=s.calendar.seasonYear;
 p.age=44;pro.firsts={debut:'2028-07-01',debutClub:club};
 for(const row of pro.assessments){row.honorRegistration.firstDaysByClub={};delete row.seasonRank;row.firstWarByClub={[club]:0};}
 pro.assessments.pop();s.proWorld.seasonClosed=false;s.proWorld.stage='regular';s.phase='weekStart';
 Object.assign(p.seasonByLevel.first.batting,{PA:550,AB:500,H:200,HR:40,BB:50,RBI:100});
 p.seasonStats=structuredClone(p.seasonByLevel.first);
 pro.contract.endYear=year+1;
 assert.equal(retirement.retirementDeferredByContract(p,year),true);
 assert.equal(retirement.retirementDeferredByContract(p,year+1),false);
 life.closeProfessionalSeason(s);
 assert.ok(retirement.veteranRetirementReason(p,year));
 let next=s;
 while(next.careerNotice)next=pc.acknowledgeCareer(next);
 next=life.actOnProCareer(next,{type:'awards'});
 for(let guard=0;next.careerNotice&&guard<20;guard++)next=pc.acknowledgeCareer(next);
 next=life.actOnProCareer(next,{type:'market'});
 const me=e.getPlayer(next);
 assert.equal(next.proWorld.pendingRetirement,undefined);assert.equal(next.proWorld.retired,undefined);
 assert.notEqual(next.proWorld.stage,'retired');
 assert.equal(me.professional.employment,'active');assert.equal(me.professional.contract.endYear,year+1);
 assert.equal(next.proWorld.seasons.find(row=>row.year===year).retirees?.some(row=>row.playerId===me.id)??false,false);
});
test('veteran retirement counts consecutive low grades or short registration with age-specific thresholds',()=>{
 const {s,p,pro,club}=fixture(),year=s.calendar.seasonYear;
 const [third,previous,current]=pro.assessments.slice(-3);
 previous.seasonRank.grade='C';
 current.honorRegistration.firstDaysByClub[club]=89;
 for(const age of [35,36,39]){p.age=age;assert.equal(retirement.veteranRetirementReason(p,year),undefined);}
 p.age=40;assert.match(retirement.veteranRetirementReason(p,year),/2시즌/);
 p.age=41;assert.match(retirement.veteranRetirementReason(p,year),/2시즌/);
 previous.seasonRank.grade='B';assert.equal(retirement.veteranRetirementReason(p,year),undefined);
 p.age=36;third.seasonRank.grade='F';previous.seasonRank.grade='C';
 assert.equal(retirement.veteranRetirementReason(p,year),undefined);
 previous.seasonRank.grade='D';assert.match(retirement.veteranRetirementReason(p,year),/3시즌/);
 p.age=42;assert.ok(retirement.veteranRetirementReason(p,year));
 current.honorRegistration.firstDaysByClub[club]=90;
 current.seasonRank.grade='B';assert.ok(retirement.veteranRetirementReason(p,year));
 current.seasonRank.grade='A';assert.equal(retirement.veteranRetirementReason(p,year),undefined);
 current.seasonRank.level='second';assert.ok(retirement.veteranRetirementReason(p,year));
 // 44~45세는 S 평가만, 46세 이상은 1군 보직별 순위 TOP 10만 현역 유지
 current.seasonRank.level='first';p.age=44;assert.match(retirement.veteranRetirementReason(p,year),/S 시즌 평가/);
 current.seasonRank.grade='S';assert.equal(retirement.veteranRetirementReason(p,year),undefined);
 p.age=46;current.seasonRank.rank=11;assert.match(retirement.veteranRetirementReason(p,year),/TOP 10/);
 current.seasonRank.rank=10;assert.equal(retirement.veteranRetirementReason(p,year),undefined);
 current.honorRegistration.firstDaysByClub[club]=89;assert.ok(retirement.veteranRetirementReason(p,year));
});
test('90 percent registration applies equally to pitchers, uses exact days and never invents missing historical days',()=>{
 const {s,p,pro,club}=fixture(13);assert.equal(honors.retirementEligibility(s,p).retiredNumber,true);
 pro.assessments.at(-1).honorRegistration.firstDaysByClub[club]=89;assert.equal(honors.retirementEligibility(s,p).retiredNumber,false);
 delete pro.assessments.at(-1).honorRegistration;assert.equal(honors.retirementEligibility(s,p).seasons,9);
 for(const row of pro.assessments)row.honorRegistration={seasonDays:100,firstDaysByClub:{}};
 assert.equal(honors.retirementEligibility(s,p).seasons,0);
});
test('ceremony and tour service skip uncredited seasons within the same club stint',()=>{
 const {s,p,pro}=fixture(18,79),selected=new Set([3,4,5,7,8,9,11,12,14,17]);
 pro.assessments.forEach((row,i)=>{if(!selected.has(i))row.honorRegistration.firstDaysByClub={};});
 let result=honors.retirementEligibility(s,p);assert.equal(result.seasons,10);assert.equal(result.consecutive,10);assert.equal(result.ceremony,true);assert.equal(result.tour,true);
 const consecutive=fixture(10,79);assert.equal(honors.retirementEligibility(consecutive.s,consecutive.p).ceremony,true);
 consecutive.pro.assessments[5].honorRegistration.firstDaysByClub={};assert.equal(honors.retirementEligibility(consecutive.s,consecutive.p).ceremony,false);
});

test('injury demotion days are removed from the denominator, with zero eligible days never earning credit',()=>{
 const {s,p,pro,club}=fixture(13);const row=pro.assessments.at(-1);
 row.honorRegistration={seasonDays:100,firstDaysByClub:{[club]:72},injuryDaysByClub:{[club]:20}};
 assert.equal(honors.retirementEligibility(s,p).retiredNumber,true,'72 / (100 - 20) is exactly 90 percent');
 row.honorRegistration.firstDaysByClub[club]=71;assert.equal(honors.retirementEligibility(s,p).retiredNumber,false);
 row.honorRegistration={seasonDays:100,firstDaysByClub:{},injuryDaysByClub:{[club]:100}};assert.equal(honors.retirementEligibility(s,p).seasons,9);
 row.honorRegistration={seasonDays:100,firstDaysByClub:{[club]:90},injuryDaysByClub:{[club]:20}};assert.throws(()=>save.encodeCareerSave(s),/은퇴 예우/);
});

test('daily evidence excludes actual injury demotions and stops excluding days on recovery',()=>{
 const {s,p,pro,club}=fixture(4);pro.assessments=[];delete pro.honorUsage;
 const season=s.calendar.competitions.find(row=>row.id==='pro-first');season.startDate='2031-03-01';season.endDate=e.addDays(season.startDate,99);s.calendar.seasonYear=2031;
 for(let day=0;day<100;day++){
  s.date=e.addDays(season.startDate,day);
  if(day===72){p.injury={severity:'mild',startDate:s.date,unavailableUntil:e.addDays(season.startDate,92),originalPenalty:0,penaltyRemaining:0,penaltyRecoverDays:0};assert.equal(squads.setProSquad(s,p,'second'),true);}
  assess.recordAssessmentDay(s,p);assess.recordAssessmentDay(s,p);
 }
 assert.equal(pro.honorUsage.firstDaysByClub[club],72);assert.equal(pro.honorUsage.injuryDaysByClub[club],20);assert.equal(pro.honorInjuryLeave,undefined);
 const recorded=assess.recordSeasonAssessment(s,p);assert.equal(recorded.honorRegistration.injuryDaysByClub[club],20);
});

test('injury while already in the farm team does not masquerade as an injury demotion',()=>{
 const {s,p,pro,club}=fixture(4);delete pro.honorUsage;p.teamId=club+10;s.date='2031-04-01';
 const season=s.calendar.competitions.find(row=>row.id==='pro-first');season.startDate=s.date;season.endDate='2031-05-01';
 p.injury={severity:'mild',startDate:s.date,unavailableUntil:'2031-04-10',originalPenalty:0,penaltyRemaining:0,penaltyRecoverDays:0};
 honors.markHonorInjuryLeave(s,p,club+10);assess.recordAssessmentDay(s,p);assert.equal(pro.honorUsage.injuryDaysByClub,undefined);
 p.teamId=club;s.date='2031-04-02';assess.recordAssessmentDay(s,p);assert.equal(pro.honorUsage.firstDaysByClub[club],1);assert.equal(pro.honorUsage.injuryDaysByClub,undefined);
});
test('a tour requires the club WAR tier and thirteen total or ten consecutive credited seasons',()=>{
 const {s,p,pro}=fixture(25,80),selected=new Set([3,4,5,7,8,9,11,12,13,15,16,17,19,21,24]);
 pro.assessments.forEach((row,i)=>{if(!selected.has(i))row.honorRegistration.firstDaysByClub={};});
 assert.equal(honors.retirementEligibility(s,p).tour,true);
 const consecutive=fixture(13,80);assert.equal(honors.retirementEligibility(consecutive.s,consecutive.p).tour,true);
 setMilestones(consecutive.p,false);for(const row of consecutive.s.proWorld.seasons)row.champion=null;
 consecutive.pro.assessments[0].firstWarByClub={[consecutive.club]:39};assert.equal(honors.retirementEligibility(consecutive.s,consecutive.p).tour,false);
});
test('same-club release and reentry preserve one-club status and totals but restart the consecutive period',()=>{
 const {s,p,pro,club}=fixture();pro.movements=[{date:'2038-01-01',from:club,to:null,kind:'방출',reason:'계약 불가'},{date:'2039-02-01',from:null,to:club,kind:'계약',reason:'신고 재입단'}];
 pro.service=[{club,from:2028,to:2037},{club,from:2039,to:s.calendar.seasonYear}];
 let result=honors.retirementEligibility(s,p);assert.equal(result.oneClub,true);assert.equal(result.seasons,18);assert.equal(result.consecutive,10);assert.equal(result.retiredNumber,true);
 pro.service.push({club:(club+1)%10,from:2038,to:2038});assert.equal(honors.retirementEligibility(s,p).retiredNumber,true);
});
test('unattached retirees keep farewells from their last club, but a retired number requires retiring with that club',()=>{
 const {s,p,pro,club}=fixture();pro.employment='freeAgent';pro.contract=null;p.teamId=-1;pro.unattachedYears=1;
 let result=honors.retirementEligibility(s,p);assert.equal(result.club,club);assert.equal(result.ceremony,true);assert.equal(result.tour,true);assert.equal(result.retiredNumber,false);
 pro.unattachedYears=2;result=honors.retirementEligibility(s,p);assert.equal(result.ceremony,true);assert.equal(result.tour,false);
 pro.unattachedYears=3;result=honors.retirementEligibility(s,p);assert.equal(result.ceremony,false);assert.equal(result.tour,false);
});
test('national selections, Korean Series wins and Korean Series MVP add 0.1 points each at the club, club MVP adds nothing',()=>{
 const {s,p,club}=fixture();setMilestones(p,false);
 const other=(club+1)%10,seasons=s.proWorld.seasons,years=seasons.map(row=>row.year);
 for(const row of seasons){row.champion=null;row.awards=[];row.individualAwards=[];}
 const achievement=()=>honors.retirementEligibility(s,p,true).progress.achievement;
 const award=(year,kind,extra={})=>({year,playerId:p.id,playerName:p.name,club,kind,value:1,...extra});
 seasons[0].champion=club;seasons[1].champion=other;
 seasons[0].awards.push(award(years[0],'한국시리즈 MVP',{category:'seriesMvp',series:'final'}),award(years[0],'플레이오프 MVP',{category:'seriesMvp',series:'playoff'}));
 seasons[1].awards.push(award(years[1],'1군 최우수 선수'),award(years[1],'2군 최우수 선수'));
 s.nationalTeams=[{year:years[2],kind:'wbc',roster:[{id:p.id,club}]},{year:years[3],kind:'olympics',roster:[{id:p.id,club:other}]},{year:years[3],kind:'youth',roster:[{id:p.id,club}]}];
 const result=achievement();
 assert.deepEqual([result.championships,result.seriesMvps,result.nationals],[1,1,1]);assert.ok(!result.entries.some(row=>row.label.includes('최우수')));
 assert.equal(result.points,.3);assert.equal(result.titles,0);
});
test('career first-team milestones add three achievement points each, including 100 wins with 150 saves',()=>{
 const {s,p}=fixture();setMilestones(p,false);for(const row of s.proWorld.seasons)row.champion=null;
 const result=()=>honors.retirementEligibility(s,p,true).progress.achievement;
 assert.equal(result().points,0);assert.equal(honors.retirementEligibility(s,p).retiredNumber,false);
 const first=p.seasonByLevel.first;
 first.batting.HR=599;assert.equal(result().milestones,0);
 first.batting.HR=600;assert.equal(result().milestones,1);assert.deepEqual(result().entries.find(row=>row.kind==='milestone'),{kind:'milestone',label:'통산 600홈런'});
 // 보관된 지난 시즌 기록도 합산한다
 first.batting.HR=0;p.career.push({year:2030,careerMode:'pro',byLevel:{first:{...structuredClone(first),batting:{...first.batting,HR:600}},second:structuredClone(p.seasonByLevel.second)}});assert.equal(result().milestones,1);
 first.games={...first.games,wins:100,saves:150};assert.equal(result().milestones,2);assert.equal(result().points,6);
 first.batting.H=3000;first.pitching.SO=2500;first.games={...first.games,wins:200,saves:250};
 assert.equal(result().milestones,6);assert.equal(result().points,18);assert.equal(honors.retirementEligibility(s,p).retiredNumber,true);
});
test('a retired number needs at least half of the professional career at that club',()=>{
 // A팀 3년 → B팀 7년 → FA로 C팀 10년이면 딱 절반이라 자격이 있고, 그 전에 한 해라도 더 뛰었으면 없다
 for(const [before,here,eligible] of [[[3,7],10,true],[[4,7],10,false],[[4,7],11,true],[[],10,true]]){
  const total=before.reduce((sum,n)=>sum+n,0)+here,{s,p,pro,club}=fixture(total),others=[(club+1)%10,(club+2)%10];
  let year=2028;pro.service=before.map((length,i)=>{const row={club:others[i],from:year,to:year+length-1};year+=length;return row;});
  for(const row of pro.assessments)if(row.year<year){const from=pro.service.find(stint=>stint.from<=row.year&&stint.to>=row.year).club;row.honorRegistration.firstDaysByClub={[from]:90};row.firstWarByClub={[from]:0};}
  pro.service.push({club,from:year,to:s.calendar.seasonYear});
  for(const row of pro.assessments)if(row.year>=year){row.firstWarByClub={[club]:row.year===year?50:0};row.war.first.batting=5;}
  const result=honors.retirementEligibility(s,p);assert.equal(result.seasons,here);
  assert.equal(honors.clubCareerShare(pro,club,s.calendar.seasonYear),here/total);assert.equal(result.retiredNumber,eligible,`${before}+${here}`);
  // 무소속으로 보낸 해는 선수 생활 시즌에 넣지 않는다
  if(before.length&&!eligible){pro.service[0].to--;assert.equal(honors.retirementEligibility(s,p).retiredNumber,true);}
 }
});
test('a career milestone counts only for the club where at least half of it was built',()=>{
 const {s,p,pro,club}=fixture();setMilestones(p,false);for(const row of s.proWorld.seasons)row.champion=null;const other=(club+1)%10,first=p.seasonByLevel.first;
 const line=(HR,games={})=>({...structuredClone(first),batting:{...first.batting,HR},games:{...first.games,...games}}),blank=()=>structuredClone(p.seasonByLevel.second);
 const labels=()=>honors.retirementEligibility(s,p,true).progress.achievement.entries.filter(row=>row.kind==='milestone').map(row=>row.label);
 const career=(elsewhere,here)=>{p.career=[{year:2030,careerMode:'pro',schoolId:other,byLevel:{first:elsewhere,second:blank()}},{year:2031,careerMode:'pro',schoolId:club,byLevel:{first:here,second:blank()}}];};
 career(line(350),line(250));assert.deepEqual(labels(),[]);
 career(line(300),line(300));assert.deepEqual(labels(),['통산 600홈런']);
 // 시즌 중 이적한 해는 구단별 기록으로 나눈다
 p.career=[{year:2030,careerMode:'pro',schoolId:club,byLevel:{first:line(600),second:blank()},byClub:{[other]:{first:line(301),second:blank(),postseason:blank()},[club]:{first:line(299),second:blank(),postseason:blank()}}}];assert.deepEqual(labels(),[]);
 delete p.career[0].byClub;assert.deepEqual(labels(),['통산 600홈런']);
 // 100승+150세이브는 승과 세이브를 합쳐 절반을 본다
 career(line(0,{wins:100,saves:10}),line(0,{wins:0,saves:140}));assert.deepEqual(labels(),['통산 100승 · 150세이브']);
 career(line(0,{wins:100,saves:50}),line(0,{wins:0,saves:100}));assert.deepEqual(labels(),[]);
});
test('regular registration is counted once per day, excludes spring/postseason and freezes per-club evidence',()=>{
 const {s,p,pro,club}=fixture(4);pro.assessments=[];delete pro.honorUsage;
 const competition=s.calendar.competitions.find(row=>row.id==='pro-first');competition.startDate='2031-03-01';competition.endDate=e.addDays(competition.startDate,99);s.calendar.seasonYear=2031;
 s.date='2031-02-28';assess.recordAssessmentDay(s,p);assert.equal(pro.honorUsage,undefined);
 for(let day=0;day<100;day++){s.date=e.addDays(competition.startDate,day);p.teamId=day<90?club:club+10;assess.recordAssessmentDay(s,p);assess.recordAssessmentDay(s,p);}
 s.date=e.addDays(competition.endDate,1);assess.recordAssessmentDay(s,p);assert.equal(pro.honorUsage.firstDaysByClub[club],90);
 const row=assess.recordSeasonAssessment(s,p);assert.deepEqual(row.honorRegistration,{seasonDays:100,firstDaysByClub:{[club]:90}});
 pro.honorUsage.firstDaysByClub[club]=0;assert.equal(row.honorRegistration.firstDaysByClub[club],90);
});
test('the existing retirement action decides ceremony, tour and number together without a separate declaration',()=>{
 const {s,p,pro}=fixture(13,80);delete pro.assessments[0].firstWarByClub;retirement.retireProfessional(s);assert.equal(s.proWorld.stage,'retired');assert.equal(s.proWorld.retirementHonors[0].ceremony,true);assert.equal(s.proWorld.retirementHonors[0].tour,true);assert.equal(s.proWorld.retiredNumbers,undefined);
 const restored=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state;assert.equal(restored.proWorld.retirementHonors[0].tour,true);
 const html=renderToStaticMarkup(createElement(Retirement,{state:restored,onRecords(){},onNew(){}}));assert.match(html,/은퇴식/);assert.match(html,/은퇴 투어/);assert.doesNotMatch(html,/은퇴 선언/);
});
test('retirement criteria render, and saved careers reserve a number across games until removed',()=>{
 const {s,p,club}=fixture();retirement.retireProfessional(s);assert.equal(s.proWorld.retirementHonors[0].ceremony,true);assert.equal(s.proWorld.retiredNumbers[0].number,67);
 const html=renderToStaticMarkup(createElement(Retirement,{state:s,onRecords(){},onNew(){}}));assert.match(html,/은퇴식/);assert.match(html,/구단 WAR 50.0/);
 const claims=locks.retiredNumberClaims(s);assert.equal(claims.length,1);const other=fixture().s;other.seed='another-career';
 const locked=locks.applyRetiredNumberClaims(other,claims);assert.throws(()=>jersey.choosePlayerJersey(locked,67),/영구결번/);assert.equal(e.getPlayer(locked).jerseyNumber===67,false);
 const released=locks.applyRetiredNumberClaims(locked,[]);jersey.choosePlayerJersey(released,67);assert.equal(e.getPlayer(released).jerseyNumber,67);
 assert.equal(save.encodeCareerSave(locked).state.savedRetiredNumbers,undefined,'foreign save locks must be refreshed from storage, not copied into exported files');
 const restored=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state;assert.deepEqual(restored.proWorld.retirementHonors,s.proWorld.retirementHonors);
});
test('invalid registration and farewell evidence is rejected before saving',()=>{
 const {s,pro}=fixture();pro.assessments[3].honorRegistration.firstDaysByClub={'0':101};assert.throws(()=>save.encodeCareerSave(s),/은퇴 예우/);
 pro.assessments[3].honorRegistration.firstDaysByClub={};s.proWorld.retirementHonors=[{club:0,playerId:s.playerId,playerName:'검증',date:s.date,score:80,grade:'A',seasons:10,consecutive:11,ceremony:true,tour:true}];assert.throws(()=>save.encodeCareerSave(s),/은퇴 예우/);
});


test('same-club registration shortfalls and fully injured seasons add zero without resetting honor service',()=>{
 const {s,p,pro,club}=fixture(15);
 pro.assessments[6].honorRegistration={seasonDays:100,firstDaysByClub:{[club]:84}};
 pro.assessments[9].honorRegistration={seasonDays:100,firstDaysByClub:{},injuryDaysByClub:{[club]:100}};
 let result=honors.retirementEligibility(s,p);
 assert.equal(result.seasons,10);assert.equal(result.consecutive,10);assert.equal(result.retiredNumber,true);assert.equal(result.tour,true);
 pro.assessments.at(-1).honorRegistration.firstDaysByClub={[club]:89};
 result=honors.retirementEligibility(s,p);assert.equal(result.seasons,9);assert.equal(result.consecutive,9);assert.equal(result.retiredNumber,false);
});
test('actually leaving the club still separates credited stints even when twelve seasons were earned in total',()=>{
 const {s,p,pro,club}=fixture(16),other=(club+1)%10;
 pro.service=[{club,from:2028,to:2037},{club:other,from:2038,to:2038},{club,from:2039,to:2043}];
 pro.assessments.find(row=>row.year===2038).honorRegistration.firstDaysByClub={[other]:90};
 pro.movements=[{date:'2038-01-01',from:club,to:other,kind:'FA 이적',reason:'이적'},{date:'2039-01-01',from:other,to:club,kind:'FA 이적',reason:'복귀'}];
 const result=honors.retirementEligibility(s,p);
 assert.equal(result.seasons,12);assert.equal(result.consecutive,5);assert.equal(result.retiredNumber,false);
});
test('legacy honor badges rebuild at the last season boundary and remain frozen through the current season',()=>{
 const {s,pro}=fixture(16);pro.assessments[12].honorRegistration.firstDaysByClub={};
 pro.firsts.debut='2028-03-29';const year=s.calendar.seasonYear;
 pro.retirementHonorStatus={year,debutSeasons:16,ceremony:true,tour:false,retiredNumber:false};
 s.proWorld.careerHonorRulesVersion=5;
 s.calendar.seasonYear++;s.proWorld.year++;s.proWorld.seasonClosed=false;s.proWorld.stage='camp';s.date=`${year+1}-02-01`;
 const seasons=structuredClone(pro.assessments),restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state,q=e.getPlayer(restored);
 assert.equal(restored.proWorld.careerHonorRulesVersion,7);
 const status=q.professional.retirementHonorStatus;
 assert.equal(status.year,year);assert.equal(status.rulesVersion,3);assert.equal(status.tour,true);assert.equal(status.retiredNumber,true);
 assert.deepEqual(q.professional.assessments.map(row=>row.honorRegistration),seasons.map(row=>row.honorRegistration));
 q.professional.assessments=[];assert.deepEqual(honorStatus.displayedHonorStatus(restored,q),status);
});

test('honor progress exposes club points before service qualification and renders gold medals with club contribution and seasons',()=>{
 const {s,p,pro}=fixture(12);pro.firsts.debut='2028-03-29';
 assert.equal(honors.retirementEligibility(s,p).criteria,undefined);
 const status=honorStatus.seasonEndHonorStatus(s,p);pro.retirementHonorStatus=status;
 assert.equal(status.progress.clubScore,50);assert.equal(status.progress.clubWar,50);
 assert.equal(status.progress.seasons,9);assert.equal(status.progress.consecutive,9);
 const Panel=require('../.test-build/app/components/retirement-honors-panel.js').RetirementHonorsPanel;
 const html=renderToStaticMarkup(createElement(Panel,{state:s}));
 // 구단 WAR 50·연속 9시즌: 은퇴식만 충족(은퇴 투어는 연속 10시즌, 영구결번은 연속 10시즌 필요)
 const medal=title=>html.match(new RegExp(`<span class="retirement-honor-badge ([^"]+)" aria-label="${title} `))[1];
 assert.equal(medal('은퇴식'),'honor-qualified');assert.equal(medal('은퇴 투어'),'honor-pending');assert.equal(medal('영구결번'),'honor-pending');
 assert.ok(html.includes('<dt>누적 성적</dt><dd>50</dd>'));assert.ok(html.includes(`<dt>개인 수상</dt><dd>${status.progress.achievement.points}</dd>`));assert.ok(html.includes('<dt>소속 연수</dt><dd>9</dd>'));
 const Assessments=require('../.test-build/app/components/pro-assessments.js').default;
 assert.ok(!/인정 \d+시즌 \/ 전체/.test(renderToStaticMarkup(createElement(Assessments,{state:s}))));
 status.progress.seasons=-1;assert.throws(()=>save.encodeCareerSave(s),/은퇴 예우 진행/);
});
test('honor progress selects a valid combined-service path after a club-initiated trade',()=>{
 const {s,p,pro,club}=fixture(17),other=(club+1)%10;pro.firsts.debut='2028-03-29';
 pro.service=[{club,from:2028,to:2036},{club:other,from:2037,to:2037},{club,from:2038,to:s.calendar.seasonYear}];
 pro.assessments.find(row=>row.year===2037).honorRegistration.firstDaysByClub={[other]:90};
 pro.movements=[{date:'2036-12-01',from:club,to:other,kind:'트레이드',reason:'구단 간 교환'},{date:'2037-12-01',from:other,to:club,kind:'FA 이적',reason:'복귀'}];
 const status=honorStatus.seasonEndHonorStatus(s,p);pro.retirementHonorStatus=status;
 assert.equal(status.retiredNumber,true);assert.equal(status.progress.longest,7);assert.equal(status.progress.seasons,13);assert.equal(status.progress.tradeException,true);
 const Panel=require('../.test-build/app/components/retirement-honors-panel.js').RetirementHonorsPanel;
 const html=renderToStaticMarkup(createElement(Panel,{state:s}));
 assert.ok(html.includes('<span class="retirement-honor-badge honor-qualified" aria-label="영구결번 기준 충족">'));assert.ok(html.includes('<dt>소속 연수</dt><dd>13</dd>'));
});
test('version-six saves without numeric honor progress restore the last season snapshot exactly once',()=>{
 const {s,pro}=fixture(16);pro.firsts.debut='2028-03-29';const year=s.calendar.seasonYear;
 pro.retirementHonorStatus={rulesVersion:2,year,debutSeasons:16,ceremony:true,tour:true,retiredNumber:true};
 s.proWorld.careerHonorRulesVersion=6;s.calendar.seasonYear++;s.proWorld.year++;s.proWorld.seasonClosed=false;s.proWorld.stage='camp';s.date=`${year+1}-02-01`;
 const upgrade=require('../.test-build/lib/sim/career-honor-upgrade.js');assert.equal(upgrade.needsCareerHonorUpgrade(s),true);
 const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state,q=e.getPlayer(restored);
 const status=q.professional.retirementHonorStatus;assert.equal(status.year,year);assert.equal(status.progress.clubScore,50);assert.equal(upgrade.needsCareerHonorUpgrade(restored),false);
 q.seasonByLevel.first.batting.HR=99;q.professional.assessments=[];
 assert.deepEqual(honorStatus.displayedHonorStatus(restored,q),status);
});
test('a star who retires from the reserve squad is honored with the main-squad number, not the 100s one',()=>{
 const {s,p,club}=fixture();p.jerseyKind='pro';p.teamId=club+20;jersey.syncJerseyNumbers(s);assert.ok(p.jerseyNumber>=100);assert.equal(p.mainJerseyNumber,67);
 retirement.retireProfessional(s);assert.equal(s.proWorld.retiredNumbers[0].number,67);jersey.syncJerseyNumbers(s);assert.equal(p.jerseyNumber,67);
});
