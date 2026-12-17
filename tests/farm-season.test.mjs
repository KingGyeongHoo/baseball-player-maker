import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js');
const pc=require('../.test-build/lib/sim/pro-career.js'),world=require('../.test-build/lib/sim/pro-world.js'),life=require('../.test-build/lib/sim/pro-season.js');
const {developmentCalendar}=require('../.test-build/lib/sim/pro-calendar.js');
const {upgradeFarmSchedule}=require('../.test-build/lib/sim/pro-farm-schedule.js');
const {threeGameSchedule}=require('../.test-build/lib/sim/pro-schedule.js');
const {allstarBreak}=require('../.test-build/lib/sim/pro-allstar-calendar.js');
const {reviewFarmPostseason,farmPlayoffRoster,isFarmPostseason,farmPostseasonOpeningDate,upgradeFarmPostseasonDates}=require('../.test-build/lib/sim/pro-farm-postseason.js');
const {finishCompetitionDay}=require('../.test-build/lib/sim/calendar.js');
const {archiveProfessionalSeason}=require('../.test-build/lib/sim/pro-retirement.js');
const {playerSeasons}=require('../.test-build/lib/player-records.js');
const save=require('../.test-build/lib/career-save.js');
const {StateTransferCache}=require('../.test-build/lib/sim/state-transfer.js');
const {proGeneralCandidates}=require('../.test-build/lib/sim/pro-event-runtime.js');
const Bracket=require('../.test-build/app/components/farm-postseason-bracket.js').default;
const Records=require('../.test-build/app/components/season-records.js').default;
const template=pc.acknowledgeCareer(pc.createProfessionalDemo('farm-117-tests','검증','SS'));
const farm=calendar=>calendar.events.filter(g=>g.competitionId==='pro-second'&&!g.tiebreaker);
function verify(calendar){
  const games=farm(calendar);assert.equal(games.length,585);
  for(let team=10;team<20;team++){
    const mine=games.filter(g=>[g.homeTeamId,g.awayTeamId].includes(team));assert.equal(mine.length,117);assert.equal(new Set(mine.map(g=>g.date)).size,117);
    assert.ok([58,59].includes(mine.filter(g=>g.homeTeamId===team).length));
    for(let opponent=10;opponent<20;opponent++)if(team!==opponent)assert.equal(mine.filter(g=>[g.homeTeamId,g.awayTeamId].includes(opponent)).length,13);
  }
  assert.ok(games.every(g=>new Date(g.date).getUTCDay()!==4&&!allstarBreak(g.date,calendar.seasonYear)));
}
// 2군 12팀 확대 전(기존 세이브) 형식: 10팀 단일 리그와 상위 4팀 토너먼트
// 12팀 북부·남부 형식: 같은 지구 15경기, 다른 지구 7경기(3연전 2번 + 단판 1번)
function verifyDivisions(calendar){
  const games=farm(calendar),divisions=calendar.competitions.find(c=>c.id==='pro-second').divisions;assert.equal(games.length,702);
  assert.deepEqual(divisions.map(d=>d.name),['북부리그','남부리그']);assert.deepEqual(divisions.map(d=>d.teamIds.length),[6,6]);
  const ids=divisions.flatMap(d=>d.teamIds);assert.deepEqual([...ids].sort((a,b)=>a-b),[10,11,12,13,14,15,16,17,18,19,110,111]);
  for(const team of ids){
    const mine=games.filter(g=>[g.homeTeamId,g.awayTeamId].includes(team)),own=divisions.find(d=>d.teamIds.includes(team)).teamIds;
    assert.equal(mine.length,117);assert.equal(new Set(mine.map(g=>g.date)).size,117);const home=mine.filter(g=>g.homeTeamId===team).length;assert.ok(home>=57&&home<=60,String(home));
    for(const opponent of ids)if(opponent!==team)assert.equal(mine.filter(g=>[g.homeTeamId,g.awayTeamId].includes(opponent)).length,own.includes(opponent)?15:7);
  }
  assert.ok(games.every(g=>new Date(g.date).getUTCDay()!==4&&!allstarBreak(g.date,calendar.seasonYear)));
}
function legacyFixture(){const s=fixture(),w=s.proWorld;
  for(const p of s.players){if(p.military?.status==='serving'&&p.military.kind!=='active')p.teamId=p.military.club+10;delete p.military;}
  s.players=s.players.filter(p=>p.teamId<100);s.teams=s.teams.filter(t=>t.id<100);delete w.farmLeagueVersion;delete w.farmClub;delete w.militaryVersion;delete w.military;
  const year=s.calendar.seasonYear;s.calendar=developmentCalendar(year,true);w.regularEnd=s.calendar.competitions.find(c=>c.id==='pro-first').endDate;return s;}
function fixture(){const s=structuredClone(template);s.proWorld.stage='regular';s.careerNotice=null;s.noticeQueue=[];s.careerEvent=null;delete s.weekProgress;delete s.matchProgress;return s;}
function endRegular(s){const c=s.calendar.competitions.find(c=>c.id==='pro-second');s.date=c.endDate;for(const g of farm(s.calendar)){g.status='completed';g.score=[2,1];}reviewFarmPostseason(s);}
function completePlayoffs(s,ties=false){
  for(let guard=0;guard<20&&s.proWorld.farmPostseason?.champion===undefined;guard++){
    const pending=s.calendar.events.filter(g=>isFarmPostseason(g.competitionId)&&g.status==='scheduled');assert.ok(pending.length);
    const date=pending[0].date;s.date=date;
    for(const g of pending.filter(g=>g.date===date)){g.status='completed';g.score=ties?[1,1]:g.round%2?[1,0]:[0,1];}
    finishCompetitionDay(s.calendar,s.date);reviewFarmPostseason(s);
  }
  assert.ok(s.proWorld.farmPostseason.champion!==undefined);
}

test('117 games mean 13 against every opponent, 58/59 home dates, same opening and Thursday rest',()=>{
  for(let year=2027;year<=2040;year++){
    const c=developmentCalendar(year,true);verify(c);assert.equal(c.events.length,1350);
    const [first,second]=c.competitions;assert.equal(first.startDate,second.startDate);assert.ok(second.endDate<first.endDate);
    const s=fixture();s.calendar=c;s.proWorld.year=year;s.proWorld.regularEnd=first.endDate;endRegular(s);
    const opening=s.calendar.events.filter(g=>isFarmPostseason(g.competitionId));
    assert.equal(opening.length,2);assert.ok(opening.every(g=>g.date>=`${year}-09-01`&&g.date<=`${year}-09-07`));
    assert.ok(opening.every(g=>new Date(g.date).getUTCDay()!==4));
    completePlayoffs(s,true);
    assert.ok(s.date<first.endDate,`${year}: farm playoffs must finish before first-team regular season`);
    assert.equal(s.calendar.events.filter(g=>isFarmPostseason(g.competitionId)).length,11);assert.ok(!c.events.some(g=>g.tiebreaker));
  }
});

test('12-team farm league: two divisions, 117 games, single-game final between division winners with the better record at home',()=>{
  for(let year=2027;year<=2040;year++){const c=developmentCalendar(year,true,true);verifyDivisions(c);assert.equal(c.events.length,1467);}
  const s=fixture();verifyDivisions(s.calendar);const north=s.calendar.competitions.find(c=>c.id==='pro-second').divisions[0].teamIds;
  const c=s.calendar.competitions.find(c=>c.id==='pro-second');s.date=c.endDate;
  // 북부 1위(10)는 전승, 남부 1위(14)는 그다음 성적
  for(const g of farm(s.calendar)){g.status='completed';const winner=[10,14].find(t=>[g.homeTeamId,g.awayTeamId].includes(t))??g.homeTeamId;g.score=g.homeTeamId===winner?[3,1]:[1,3];}
  reviewFarmPostseason(s);const post=s.proWorld.farmPostseason;assert.equal(post.format,'final-v1');assert.deepEqual(post.seeds,[10,14]);assert.ok(north.includes(10));
  const finals=s.calendar.events.filter(g=>isFarmPostseason(g.competitionId));assert.equal(finals.length,1);assert.equal(finals[0].homeTeamId,10);assert.equal(finals[0].awayTeamId,14);
  // 무승부는 재경기, 결판이 나면 단판으로 끝난다
  let date=finals[0].date;s.date=date;finals[0].status='completed';finals[0].score=[2,2];finishCompetitionDay(s.calendar,date);reviewFarmPostseason(s);assert.equal(post.champion,undefined);
  const replay=s.calendar.events.filter(g=>isFarmPostseason(g.competitionId)&&g.status==='scheduled');assert.equal(replay.length,1);assert.equal(replay[0].homeTeamId,10);
  s.date=replay[0].date;replay[0].status='completed';replay[0].score=[1,4];finishCompetitionDay(s.calendar,s.date);reviewFarmPostseason(s);assert.equal(s.proWorld.farmPostseason.champion,14);
});

test('farm playoffs respect September opening, Thursday rest and delayed regular-season completion',()=>{
  assert.equal(farmPostseasonOpeningDate(2033),'2033-09-02');
  assert.equal(farmPostseasonOpeningDate(2027),'2027-09-01');
  const s=fixture(),year=s.calendar.seasonYear,c=s.calendar.competitions.find(c=>c.id==='pro-second');
  c.endDate=`${year}-09-12`;endRegular(s);
  const expected=farmPostseasonOpeningDate(year,`${year}-09-13`);
  assert.ok(s.calendar.events.filter(g=>isFarmPostseason(g.competitionId)).every(g=>g.date===expected));
});

function oldFarmBracket(){
  const s=legacyFixture();endRegular(s);const early=e.addDays(s.date,1);
  for(const g of s.calendar.events.filter(g=>isFarmPostseason(g.competitionId)))g.date=early;
  for(const c of s.calendar.competitions.filter(c=>isFarmPostseason(c.id)))c.startDate=c.endDate=early;
  for(const row of s.proWorld.farmPostseason.series)row.lastDate=early;
  return s;
}

test('unstarted saved farm brackets move to September once and preserve teams, rosters, records and RNG',()=>{
  const s=oldFarmBracket(),before=structuredClone(s),year=s.calendar.seasonYear;
  const restored=life.upgradeProfessionalState(s);
  assert.notEqual(restored,s);assert.deepEqual(s,before);
  assert.ok(restored.calendar.events.filter(g=>isFarmPostseason(g.competitionId)).every(g=>g.date===farmPostseasonOpeningDate(year)));
  assert.deepEqual(restored.players,s.players);assert.deepEqual(restored.rngStates,s.rngStates);
  assert.deepEqual(restored.calendar.events.filter(g=>!isFarmPostseason(g.competitionId)),s.calendar.events.filter(g=>!isFarmPostseason(g.competitionId)).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id)));
  assert.deepEqual(restored.proWorld.farmPostseason.series.map(row=>row.rosters),s.proWorld.farmPostseason.series.map(row=>row.rosters));
  for(const row of restored.proWorld.farmPostseason.series){
    const c=restored.calendar.competitions.find(c=>c.id===`pro-farm-playoffs-${row.id}`);
    assert.equal(c.startDate,row.lastDate);assert.equal(c.endDate,row.lastDate);
  }
  const snapshot=structuredClone(restored);assert.equal(upgradeFarmPostseasonDates(restored),false);assert.deepEqual(restored,snapshot);
  const loaded=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(restored))).state;
  assert.deepEqual(loaded.proWorld.farmPostseason,restored.proWorld.farmPostseason);
  assert.equal(upgradeFarmPostseasonDates(loaded),false);
});

test('farm date migration preserves started and finished playoffs and waits for a paused day',()=>{
  for(const status of ['inProgress','completed','forfeit']){
    const s=oldFarmBracket();s.calendar.events.find(g=>isFarmPostseason(g.competitionId)).status=status;
    const before=structuredClone(s);assert.equal(upgradeFarmPostseasonDates(s),false);assert.deepEqual(s,before);
  }
  const s=oldFarmBracket();s.proWorld.farmPostseason.champion=10;
  const finished=structuredClone(s);assert.equal(upgradeFarmPostseasonDates(s),false);assert.deepEqual(s,finished);
  delete s.proWorld.farmPostseason.champion;s.weekProgress={day:{phase:'games'}};
  assert.equal(upgradeFarmPostseasonDates(s),false);delete s.weekProgress;
  assert.equal(upgradeFarmPostseasonDates(s),true);
});

test('72-game save upgrades preserve played games and records and fill every pair to thirteen',()=>{
  for(const midseason of [false,true]){
    const s=legacyFixture(),year=s.calendar.seasonYear;
    const old=threeGameSchedule(year,Array.from({length:10},(_,i)=>i+10),8,'03-22','pro-second',true);
    s.calendar.events=s.calendar.events.filter(g=>g.competitionId!=='pro-second').concat(old).sort((a,b)=>a.date.localeCompare(b.date));delete s.calendar.proFarmScheduleVersion;
    s.date=midseason?`${year}-05-20`:`${year}-02-01`;
    for(const g of old)if(g.date<s.date){g.status='completed';g.score=[4,2];}
    const played=structuredClone(old.filter(g=>g.status==='completed')),players=structuredClone(s.players);
    assert.equal(upgradeFarmSchedule(s),true);verify(s.calendar);
    assert.deepEqual(s.calendar.events.filter(g=>g.competitionId==='pro-second'&&g.status==='completed').sort((a,b)=>a.id.localeCompare(b.id)),played.sort((a,b)=>a.id.localeCompare(b.id)));
    assert.deepEqual(s.players,players);assert.equal(upgradeFarmSchedule(s),false);
    const pending=farm(s.calendar).filter(g=>g.status==='scheduled');assert.ok(pending.every(g=>g.date>=s.date));
    assert.ok(pending[0].date>=s.calendar.competitions.find(c=>c.id==='pro-first').startDate);
  }
});

test('no game, off-date game, completed game and offseason never announce an evaluation appearance',()=>{
  for(const kind of ['absent','future','completed','offseason']){
    const s=fixture(),p=e.getPlayer(s);p.teamId=30;p.age=20;delete p.professional.lastAppearance;delete p.professional.lastEvaluation;
    s.date=`${s.calendar.seasonYear}-11-12`;if(kind==='offseason'){s.proWorld.stage='stove';s.proWorld.seasonClosed=true;}
    const g={id:'no-opportunity',date:kind==='future'?e.addDays(s.date,1):s.date,homeTeamId:10,awayTeamId:11,competitionId:'pro-second',status:kind==='completed'?'completed':'scheduled',score:[0,0],innings:[[],[]],lineup:[],boxScore:{}};
    s.calendar.events=kind==='absent'?[]:[g];world.prepareEvaluationOpportunities(s,[g.id]);
    assert.equal(g.evaluationPlayers,undefined);assert.equal(s.careerNotice,null);assert.ok(!proGeneralCandidates(s).some(c=>c.id==='PE12'));
  }
  const s=fixture(),p=e.getPlayer(s);p.teamId=30;p.age=20;s.date=`${s.calendar.seasonYear}-04-12`;p.professional.lastRegistration=`${s.calendar.seasonYear}-03-01`;
  require('../.test-build/lib/sim/pro-event-ledger.js').ensureProEvents(s).introducedAt=`${s.calendar.seasonYear}-03-01`;
  s.calendar.events=[{id:'today',date:s.date,homeTeamId:10,awayTeamId:11,competitionId:'pro-second',status:'scheduled'}];
  assert.ok(proGeneralCandidates(s).some(c=>c.id==='PE12'));
});

test('farm postseason entry includes all lower squads, excludes first team and preserves selection priority',()=>{
  const s=legacyFixture();
  // Explicitly supply each lower tier; generated depth no longer reserves a DH job.
  for(let club=0;club<10;club++)for(const tier of [20,30])if(!s.players.some(p=>p.teamId===club+tier)){
    const p=structuredClone(s.players.find(p=>p.teamId===club+10));p.id=`farm-entry-${club}-${tier}`;p.teamId=club+tier;p.proContract.status=tier===30?'developmental':'regular';s.players.push(p);
  }
  endRegular(s);const post=s.proWorld.farmPostseason;assert.equal(post.seeds.length,4);assert.equal(post.series.length,2);
  const g=s.calendar.events.find(g=>isFarmPostseason(g.competitionId));const club=g.homeTeamId%10;
  for(const tier of [10,20,30])assert.ok(s.players.some(p=>p.teamId===club+tier&&post.series[0].rosters[String(g.homeTeamId)]?.includes(p.id)));
  assert.ok(farmPlayoffRoster(s,g).flat().every(p=>p.teamId>=10));
  const second=farmPlayoffRoster(s,g)[0].find(p=>p.position==='SS');assert.ok(second);const third=structuredClone(second),dev=structuredClone(second);
  third.id='farm-third';third.teamId=club+20;dev.id='farm-dev';dev.teamId=club+30;for(const p of [second,third,dev]){p.fatigue=0;p.injury=null;p.forcedRest=false;p.throws='R';p.trainingPolicy.mode='train';delete p.twoWay;p.eligiblePositions=['SS'];}
  for(const p of [third,dev]){s.players.push(p);post.series.find(row=>row.clubs.includes(g.homeTeamId)).rosters[String(g.homeTeamId)].push(p.id);}
  const pool=()=>farmPlayoffRoster(s,g)[0];s.date=g.date;
  // Isolate the three candidates for this position while keeping other roles playable.
  for(const p of pool())if(p.id!==second.id&&p.id!==third.id&&p.id!==dev.id&&p.eligiblePositions?.includes('SS'))p.eligiblePositions=p.eligiblePositions.filter(x=>x!=='SS');
  assert.equal(e.lineup(pool(),s.date).field[1].id,second.id);
  second.trainingPolicy.mode='rest';assert.equal(e.lineup(pool(),s.date).field[1].id,third.id);
  third.trainingPolicy.mode='rest';assert.equal(e.lineup(pool(),s.date).field[1].id,dev.id);
  const html=renderToStaticMarkup(createElement(Bracket,{state:s}));assert.match(html,/2군 포스트시즌/);assert.ok(!html.includes('postseason-note'));
});

test('farm postseason notices use the team name with one squad suffix, including saved notices',()=>{
 const s=fixture(),p=e.getPlayer(s),team=10+(p.teamId%10),year=s.calendar.seasonYear;
 const {farmRegularFinishNotice}=require('../.test-build/lib/sim/pro-farm-postseason.js');
 const {CareerNoticeDialog}=require('../.test-build/app/components/career-continuation.js');
 p.teamId=team;s.teams[team].name='검증 구단 2군';
 s.proWorld.farmPostseason={seeds:[team],series:[]};
 assert.equal(farmRegularFinishNotice(s).title,'검증 구단 2군 포스트시즌 진출!');
 s.careerNotice={id:'legacy-farm',code:`farm-postseason:${year}`,date:s.date,kind:'pro',title:'검증 구단 2군 2군 포스트시즌 진출!',message:'준결승 진출'};
 const html=renderToStaticMarkup(createElement(CareerNoticeDialog,{state:s,onChange(){}}));
 assert.ok(html.includes('검증 구단 2군 포스트시즌 진출!'));
 assert.doesNotMatch(html,/2군 2군/);
 s.proWorld.farmPostseason.seeds=[];
 assert.equal(farmRegularFinishNotice(s).title,'검증 구단 2군 정규시즌 종료');
});

test('actual farm playoff records stay separate and survive saves, worker transfer, career archive and rollover',()=>{
  const s=legacyFixture();endRegular(s);const g=s.calendar.events.find(g=>isFarmPostseason(g.competitionId)),club=g.homeTeamId%10;
  // A full rested real roster, including third/developmental players, avoids fixture fatigue.
  for(const p of s.players){p.fatigue=0;p.forcedRest=false;p.injury=null;p.lastPitched=null;p.trainingPolicy.mode='train';}
  s.date=g.date;const before=new Map(s.players.map(p=>[p.id,structuredClone({season:p.seasonStats,levels:p.seasonByLevel,post:p.seasonPostseason})]));
  const enabled=e.params['pro_events.enabled'];try{e.params['pro_events.enabled']=0;assert.equal(e.simulateGame(s,g,[]),true);}finally{e.params['pro_events.enabled']=enabled;}
  assert.equal(g.status,'completed');let n=0;
  for(const [id,r] of Object.entries(g.boxScore)){
    const p=s.players.find(p=>p.id===id);assert.deepEqual(p.seasonStats,before.get(id).season);assert.deepEqual(p.seasonByLevel,before.get(id).levels);assert.deepEqual(p.seasonPostseason,before.get(id).post);
    if(r.batting.PA||r.pitching.BF){assert.deepEqual(p.seasonFarmPostseason,r);assert.deepEqual(p.seasonByClub[String(p.teamId%10)].farmPostseason,r);n++;}
  }
  assert.ok(n>18);const p=s.players.find(p=>p.teamId===club+10&&p.seasonFarmPostseason?.batting.PA);assert.ok(p);
  const restored=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state;assert.deepEqual(restored.proWorld.farmPostseason,s.proWorld.farmPostseason);assert.deepEqual(restored.players.find(q=>q.id===p.id).seasonFarmPostseason,p.seasonFarmPostseason);
  const sender=new StateTransferCache(),receiver=new StateTransferCache();receiver.decode(structuredClone(sender.encode(s)));const transferred=receiver.decode(structuredClone(sender.encode(s)));assert.deepEqual(transferred.players.find(q=>q.id===p.id).seasonFarmPostseason,p.seasonFarmPostseason);
  archiveProfessionalSeason(s,p);assert.deepEqual(p.career.at(-1).farmPostseason,p.seasonFarmPostseason);assert.deepEqual(playerSeasons(p,s.calendar.seasonYear).at(-1).farmPostseason,p.seasonFarmPostseason);
  assert.match(renderToStaticMarkup(createElement(Records,{player:p,year:s.calendar.seasonYear,school:'검증',ended:false,mine:true,onMyRecords(){}})),/2군 포스트시즌/);
  reviewFarmPostseason(s);completePlayoffs(s);const champ=s.proWorld.farmPostseason.champion;
  s.date=s.proWorld.regularEnd;s.proWorld.postseason={format:'kbo-v1',seeds:[0,1,2,3,4],series:[],champion:0};life.closeProfessionalSeason(s);assert.equal(s.proWorld.seasons.at(-1).farmChampion,champ);
  // Start a fresh campaign with the already contracted demo player.
  s.careerNotice=null;s.noticeQueue=[];const mine=e.getPlayer(s);mine.professional.employment='active';mine.professional.contract={...mine.professional.contract,club:mine.teamId%10,startYear:s.calendar.seasonYear,endYear:s.calendar.seasonYear+2};life.startNextProSeason(s);assert.equal(s.proWorld.farmPostseason,undefined);assert.ok(s.players.every(p=>!p.seasonFarmPostseason?.batting.PA&&!p.seasonFarmPostseason?.pitching.BF));verifyDivisions(s.calendar);assert.equal(s.proWorld.farmLeagueVersion,1);
});

test('first-team and late farm playoffs run independently without freezing either competition',()=>{
  const s=fixture();endRegular(s);s.date=s.proWorld.regularEnd;life.finishProfessionalDay(s);assert.equal(s.proWorld.stage,'postseason');assert.ok(s.proWorld.postseason);
  completePlayoffs(s);assert.notEqual(s.proWorld.farmPostseason.champion,undefined);assert.equal(s.proWorld.stage,'postseason');
});


test('each farm semifinal and final selects an MVP immediately, displays it and archives all three separately',()=>{
  const s=legacyFixture();endRegular(s);
  const expected=new Map();
  for(let guard=0;guard<20&&s.proWorld.farmPostseason.champion===undefined;guard++){
    const pending=s.calendar.events.filter(g=>isFarmPostseason(g.competitionId)&&g.status==='scheduled');
    assert.ok(pending.length);s.date=pending[0].date;
    for(const g of pending.filter(g=>g.date===s.date)){
      const series=s.proWorld.farmPostseason.series.find(row=>g.competitionId===`pro-farm-playoffs-${row.id}`);
      const winner=series.clubs[0],batter=s.players.find(p=>series.rosters[String(winner)].includes(p.id)&&!['SP','RP','CP'].includes(p.position));
      const losing=s.players.find(p=>series.rosters[String(series.clubs[1])].includes(p.id));
      assert.ok(batter&&losing);expected.set(series.id,batter.id);
      g.status='completed';g.score=g.homeTeamId===winner?[8,1]:[1,8];
      const records=e.emptyRecord(),loser=e.emptyRecord();Object.assign(records.batting,{PA:4,AB:4,H:3,HR:2,RBI:5,R:2});Object.assign(loser.batting,{PA:20,AB:20,H:20,HR:20});
      g.boxScore={[batter.id]:records,[losing.id]:loser};
    }
    finishCompetitionDay(s.calendar,s.date);reviewFarmPostseason(s);
    for(const row of s.proWorld.farmPostseason.series.filter(row=>row.winner!==undefined)){
      assert.equal(row.mvp?.playerId,expected.get(row.id));assert.equal(row.mvp.level,'second');assert.equal(row.mvp.seriesId,row.id);
      const winner=s.players.find(p=>p.id===row.mvp.playerId);
      assert.ok(winner.professional.awardBonuses.some(bonus=>bonus.level==='second'&&bonus.seriesId===row.id&&bonus.points===1));
    }
  }
  const post=s.proWorld.farmPostseason;assert.equal(post.series.length,3);assert.equal(post.series.filter(row=>row.mvp).length,3);
  const html=renderToStaticMarkup(createElement(Bracket,{state:s}));assert.equal((html.match(/시리즈 MVP/g)??[]).length,3);
  for(const row of post.series)assert.ok(html.includes(row.mvp.playerName));
  s.date=s.proWorld.regularEnd;s.proWorld.postseason={format:'kbo-v1',seeds:[0,1,2,3,4],series:[],champion:0};life.closeProfessionalSeason(s);
  const season=s.proWorld.seasons.at(-1);assert.equal(season.awards.filter(row=>row.category==='seriesMvp'&&row.level==='second').length,3);
  assert.deepEqual(season.farmPostseason.series.map(row=>row.mvp),post.series.map(row=>row.mvp));
  const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
  assert.equal(restored.proWorld.seasons.at(-1).awards.filter(row=>row.category==='seriesMvp'&&row.level==='second').length,3);
});
