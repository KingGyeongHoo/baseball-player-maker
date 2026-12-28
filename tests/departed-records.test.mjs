import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),fixture=require('./helpers/allstar-layout.cjs');
const e=require('../.test-build/lib/sim/engine.js');
const pc=require('../.test-build/lib/sim/pro-career.js');
const outcome=require('../.test-build/lib/sim/draft-outcome.js');
const save=require('../.test-build/lib/career-save.js');
const archive=require('../.test-build/lib/record-archive.js');
const {cloneGameState}=require('../.test-build/lib/sim/state-clone.js');
const {discardRetiredPlayers}=require('../.test-build/lib/sim/retired-records.js');
const {playerSeasonWar}=require('../.test-build/lib/player-season-war.js');
const {createProWarContext}=require('../.test-build/lib/sim/pro-war.js');
const {seasonRecordHonors}=require('../.test-build/lib/career-summary.js');
const Records=require('../.test-build/app/components/season-records.js').default;
const {DraftForecast,DraftRoundTable}=require('../.test-build/app/components/draft-board.js');
const OvrTop10=require('../.test-build/app/components/draft-ovr-top10.js').default;
const {GoldGloveAwards,SeasonAwards}=require('../.test-build/app/components/pro-awards.js');
const {IndividualAwardsTable}=require('../.test-build/app/components/individual-awards-table.js');
const ProLeague=require('../.test-build/app/components/pro-league.js').default;
const SchoolAwards=require('../.test-build/app/components/school-awards.js').default;
const PlayerLink=require('../.test-build/app/components/player-link.js').default;

const line=(PA,H,HR,outs=0,games={})=>{const r=e.emptyRecord();Object.assign(r.batting,{PA,AB:PA-5,H,'2B':3,HR,BB:5,SO:20,R:30,RBI:40,SB:2,CS:1});if(outs)Object.assign(r.pitching,{BF:outs+20,outs,H:18,BB:7,SO:33,HR:2,R:9,ER:8});r.games=games;return r;};
const sum=(a,b)=>{const r=e.emptyRecord();e.mergeRecord(r,a);e.mergeRecord(r,b);return r;};
/** 두 구단에서 뛰고, 군 복무를 하고, 투수로도 던진 베테랑 */
function veteran(){
  const s=fixture(),p=s.players[1],year=s.calendar.seasonYear;p.id='vet';p.name='노장이';p.position='1B';p.primaryRole='POWER';p.throws='L';p.bats='L';p.age=38;
  const season=(y,club,first,second,extra={})=>({year:y,grade:0,careerMode:'pro',age:38-(year-y),schoolId:club,schoolName:club?'서울 쌍둥이':'서울 베어스',records:sum(first,second),byLevel:{first,second},...extra});
  p.career=[{year:year-20,grade:3,schoolId:1,schoolName:'한밭고',records:line(80,31,4)},
    season(year-3,0,line(400,120,21,0,{batting:101}),line(30,9,1,0,{batting:8}),{postseason:line(18,6,2,0,{batting:4})}),
    season(year-2,0,e.emptyRecord(),e.emptyRecord()),
    season(year-1,1,line(350,98,17,60,{batting:90,pitching:20,wins:3,losses:0,holds:4,saves:1}),e.emptyRecord(),{farmPostseason:line(9,2,0)})];
  p.military={status:'done',history:[{cohort:1,kind:'active',enlist:`${year-3}-12-01`,discharge:`${year-1}-02-01`,club:0}]};
  p.professional.assessments=[];p.professional.service=[{club:0,from:year-3,to:year-2},{club:1,from:year-1,to:year-1}];p.professional.movements=[];
  p.seasonStats=e.emptyRecord();p.seasonByLevel={first:e.emptyRecord(),second:e.emptyRecord()};p.professional.employment='retired';p.professional.contract=null;p.teamId=-1;
  s.proWorld.seasons=[{year:year-1,endDate:`${year-1}-11-01`,standings:[],farmStandings:[],champion:1,awards:[{playerId:'vet',playerName:'노장이',kind:'시즌 MVP',category:'mvp',level:'first'}],draft:[],retirees:[]}];
  return {s,p,year};
}
const numbers=r=>{const x=structuredClone(r??e.emptyRecord());delete x.fielding;x.batting.SB??=0;x.batting.CS??=0;delete x.pitching.pitches;return {batting:x.batting,pitching:x.pitching,games:Object.fromEntries(Object.entries(x.games??{}).filter(([,n])=>n!==undefined))};};

test('a retired player leaves the roster but keeps every season line, team, WAR, award and title',()=>{
  const {s,p,year}=veteran(),before=structuredClone(p),context=createProWarContext(s),honors=seasonRecordHonors(s,p.id);
  assert.equal(discardRetiredPlayers(s),true);assert.ok(!s.players.some(q=>q.id==='vet'));
  const d=archive.departedPlayer(s,'vet');assert.equal(d.kind,'retired');assert.equal(d.year,year-1);assert.equal(d.team,'서울 쌍둥이');
  assert.deepEqual([d.player.name,d.player.position,d.player.throws,d.player.bats,d.player.age],['노장이','1B','L','L',38]);
  assert.deepEqual(d.seasons.map(r=>[r.year,r.schoolName,r.age]),[[year-20,'한밭고',undefined],[year-3,'서울 베어스',35],[year-2,'군 입대',36],[year-1,'서울 쌍둥이',37]]);
  for(const [i,row] of before.career.entries()){
    assert.deepEqual(numbers(d.seasons[i].records),numbers(row.records));
    if(row.byLevel)for(const key of ['first','second'])assert.deepEqual(numbers(d.seasons[i].byLevel[key]),numbers(row.byLevel[key]));
    if(row.careerMode==='pro')for(const key of ['postseason','farmPostseason'])assert.deepEqual(numbers(d.seasons[i][key]),numbers(row[key]));
    for(const scope of ['all','first','second','highSchool']){const a=playerSeasonWar(before,{...row,current:false},scope,'all',context),b=playerSeasonWar(d.player,d.seasons[i],scope);
      if(a===null)assert.equal(b,null);else{assert.ok(Math.abs(a.batting-b.batting)<.002);assert.ok(Math.abs(a.pitching-b.pitching)<.002);}}
  }
  assert.deepEqual(d.championYears,[year-1]);assert.deepEqual(seasonRecordHonors(s,'vet'),honors);assert.equal(honors.get(year-1).champion,true);
  // 한 번 더 정리해도 그대로다
  const kept=s.departedRecords;assert.equal(discardRetiredPlayers(s),false);assert.equal(s.departedRecords,kept);
});
test('a player released before retiring still shows the last club, not free agency',()=>{
  const {s,p,year}=veteran();p.career.push({year,grade:0,careerMode:'pro',age:38,schoolId:-1,schoolName:'무소속',records:e.emptyRecord(),byLevel:{first:e.emptyRecord(),second:e.emptyRecord()}});
  discardRetiredPlayers(s);const d=archive.departedPlayer(s,'vet');assert.equal(d.team,'서울 쌍둥이');assert.equal(d.year,year);assert.equal(d.seasons.at(-1).schoolName,'무소속');
});
test('seniors who are not drafted keep their school records when a new school year starts',()=>{
  const s=e.createGame('departed-school','기록이','SS'),me=e.getPlayer(s),seniors=s.players.filter(p=>p.grade===3&&p.id!==me.id),junior=s.players.find(p=>p.grade===1&&p.id!==me.id);
  for(const p of seniors.slice(0,150)){p.seasonStats=line(60,20,2);p.reputation=30;}const silent=seniors[200];junior.seasonStats=line(40,10,1);
  const rng={...s.rngStates},plain=structuredClone(s);e.promote(s);
  const kinds=seniors.slice(0,150).map(p=>archive.departedPlayer(s,p.id));assert.ok(kinds.every(Boolean));assert.ok(kinds.some(d=>d.kind==='undrafted'));assert.ok(kinds.every(d=>['undrafted','drafted'].includes(d.kind)));
  const row=kinds.find(d=>d.kind==='undrafted');assert.equal(row.seasons.at(-1).records.batting.H,20);assert.equal(row.year,plain.calendar.seasonYear);assert.equal(row.player.age,19);assert.equal(row.team,plain.teams.find(t=>t.id===seniors.find(p=>p.id===row.id).teamId).name);
  assert.equal(archive.departedPlayer(s,silent.id),undefined);assert.equal(archive.departedPlayer(s,junior.id),undefined);assert.ok(s.players.some(p=>p.id===junior.id));assert.equal(archive.departedPlayer(s,me.id),undefined);
  assert.equal(s.rngStates.draft,rng.draft);
});
test('turning pro keeps undrafted classmates, drafted classmates stay active',()=>{
  const s=e.createGame('departed-draft','지명이','SS'),me=e.getPlayer(s);s.phase='ended';s.date=s.calendar.draftDate;me.grade=3;me.seasonStats=line(90,30,5);
  const [picked,missed,younger]=s.players.filter(p=>p.id!==me.id);for(const [p,grade] of [[picked,3],[missed,3],[younger,2]]){p.grade=grade;p.seasonStats=line(70,22,3);}
  s.draft=[me,picked].map((p,i)=>({playerId:p.id,playerName:p.name,teamName:s.teams[p.teamId].name,club:e.draftClubs[i],overall:i+1,round:1,slot:i+1,role:p.primaryRole,score:90,ability:80,abilityRank:1,reputation:60,talent:5,fit:50,components:{reputation:48,talent:5,fit:5}}));
  s.draftOutcome={revealed:true,offer:null};const school=s.teams[missed.teamId].name,pro=pc.continueCareer(outcome.revealDraftResult(s),'join');
  assert.equal(pro.careerMode,'pro');assert.ok(pro.players.some(p=>p.id===picked.id));assert.equal(archive.departedPlayer(pro,picked.id),undefined);assert.equal(archive.departedPlayer(pro,me.id),undefined);
  const gone=archive.departedPlayer(pro,missed.id);assert.equal(gone.kind,'undrafted');assert.equal(gone.team,school);assert.equal(gone.seasons.at(-1).records.batting.HR,3);assert.equal(archive.departedPlayer(pro,younger.id).kind,'school');
  assert.ok(archive.hasPlayerRecords(pro,missed.id)&&archive.hasPlayerRecords(pro,picked.id)&&!archive.hasPlayerRecords(pro,'nobody'));
});
test('kept records travel with saves, are shared by state copies, and old or damaged saves are handled',()=>{
  const s=pc.acknowledgeCareer(pc.createProfessionalDemo('departed-save','저장이','SP'));
  assert.equal(s.departedRecords,undefined);assert.equal('departedRecords' in cloneGameState(s),false);assert.ok(save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))));
  const npc=s.players.find(p=>p.id!==s.playerId&&p.professional);npc.seasonStats=line(50,12,1);npc.seasonByLevel={first:npc.seasonStats,second:e.emptyRecord()};npc.professional.employment='retired';npc.professional.contract=null;npc.teamId=-1;
  discardRetiredPlayers(s);const copy=cloneGameState(s);assert.equal(copy.departedRecords,s.departedRecords);
  const loaded=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;assert.deepEqual(loaded.departedRecords,s.departedRecords);assert.equal(archive.departedPlayer(loaded,npc.id).seasons.at(-1).records.batting.H,12);
  for(const bad of [[],{x:1},{x:'{}'}])assert.throws(()=>save.validateCareerState({...s,departedRecords:bad}),/보관 기록/);
  assert.equal(archive.departedPlayer({departedRecords:{x:'[1,broken'}},'x'),undefined);
});
const view=(component,props)=>renderToStaticMarkup(createElement(component,props));
const linked=(html,name)=>html.includes(`<button class="player-name-button">${name}</button>`);
test('a retired player opens with the same yearly table and no extra tab or list',()=>{
  const {s,year}=veteran();discardRetiredPlayers(s);const departed=archive.departedPlayer(s,'vet');
  const html=view(Records,{state:s,player:departed.player,departed,year,school:'무소속',ended:true,mine:false,onMyRecords(){}});
  for(const text of ['노장이의 연도별 기록',`${year-1}년 은퇴 · 서울 쌍둥이`,'연도별 타자 기록','연도별 투수 기록','은퇴 시즌','champion-year','시즌 MVP','군 입대','내 기록 보기'])assert.ok(html.includes(text),text);
  for(const text of ['팀별 선택','시범경기','진행 중','은퇴·지난 선수'])assert.ok(!html.includes(text),text);
});
test('names of departed players open their records in awards and league, but not inside notice dialogs',()=>{
  const {s,year}=veteran();discardRetiredPlayers(s);const season=s.proWorld.seasons[0],award=(kind,category,extra={})=>({playerId:'vet',playerName:'노장이',kind,category,level:'first',year:year-1,club:1,field:'batting',...extra}),onRecords=()=>{};
  season.awards=[award('시즌 MVP','mvp'),award('골든글러브 · 1루수','goldGlove',{position:'1B'}),award('골든글러브 · 유격수','goldGlove',{position:'SS',playerId:'nobody',playerName:'기록없음'})];
  season.individualAwards=[{level:'first',field:'batting',metric:'HR',label:'홈런',value:17,format:'integer',winners:[{playerId:'vet',playerName:'노장이',club:1}]}];
  season.retirees=[{playerId:'vet',name:'노장이',age:38,position:'1B',club:1,proYears:20}];
  for(const [component,props] of [[GoldGloveAwards,{season}],[SeasonAwards,{season}],[IndividualAwardsTable,{season,level:'first',field:'batting'}],[IndividualAwardsTable,{season,level:'first',field:'batting',compact:true}]]){
    const html=view(component,{state:s,...props,onRecords});assert.ok(linked(html,'노장이'));assert.ok(!linked(html,'기록없음'));
    assert.ok(!view(component,{state:s,...props}).includes('player-name-button'));
  }
  assert.ok(view(GoldGloveAwards,{state:s,season,onRecords}).includes('기록없음'));assert.ok(view(ProLeague,{state:s,onRecords}).includes('은퇴 선수'));
  let opened;const link=PlayerLink({state:s,id:'vet',name:'노장이',onRecords:id=>{opened=id;}});link.props.onClick();assert.equal(opened,'vet');
});
test('draft results open player records from the name and the evaluation from the rest of the cell',()=>{
  const s=e.createGame('departed-links','연결이','SS'),me=e.getPlayer(s),forecast=e.draftForecast(s),pick={...forecast[0],overall:1,round:1,slot:1},onRecords=()=>{};
  assert.ok(linked(view(DraftForecast,{state:s,onRecords}),pick.playerName));assert.ok(!view(DraftForecast,{state:s}).includes('player-name-button'));
  assert.ok(view(OvrTop10,{state:s,onRecords}).includes('player-name-button'));
  const board={picks:[pick,{...forecast[1],overall:2,round:1,slot:2,playerId:'nobody',playerName:'기록없음'}],playerId:me.id,year:2027,onSelect(){},renderPlayerName:(id,name)=>createElement(PlayerLink,{state:s,id,name,onRecords})};
  const html=view(DraftRoundTable,board);assert.ok(linked(html,pick.playerName));assert.ok(!linked(html,'기록없음'));assert.equal(html.match(/지명 평가 보기/g).length,2);assert.ok(html.includes('이름을 누르면 선수 기록'));
  assert.ok(!/<button[^>]*>(?:(?!<\/button>).)*<button/.test(html),'버튼 안에 버튼이 없어야 한다');
  s.schoolAwardSeasons=[{year:2027,date:s.date,awards:[{title:'고교 MVP',playerId:pick.playerId,name:pick.playerName,school:'한밭고',grade:3,position:'SS'}]}];assert.ok(linked(view(SchoolAwards,{state:s,onRecords}),pick.playerName));
});
