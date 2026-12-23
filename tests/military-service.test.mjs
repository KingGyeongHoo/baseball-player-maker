import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js');
const M=require('../.test-build/lib/sim/military.js'),MR=require('../.test-build/lib/sim/military-rules.js');
const farm=require('../.test-build/lib/sim/farm-clubs.js'),ids=require('../.test-build/lib/sim/team-ids.js');
const {individualAwards}=require('../.test-build/lib/sim/pro-individual-awards.js');
const {retirementEligibility}=require('../.test-build/lib/sim/retirement-honors.js');
const save=require('../.test-build/lib/career-save.js');
e.params['pro_events.enabled']=0;e.params['events.focus_chance']=0;

const template=pc.acknowledgeCareer(pc.createProfessionalDemo('military-tests','병역','SS'));
const fixture=()=>{const s=structuredClone(template);s.careerNotice=null;s.noticeQueue=[];s.careerEvent=null;delete s.weekProgress;delete s.matchProgress;return s;};
const line=(batting={},pitching={},games={})=>{const r=e.emptyRecord();Object.assign(r.batting,batting);Object.assign(r.pitching,pitching);r.games={...games};return r;};
const weekday=date=>new Date(date+'T00:00:00Z').getUTCDay();

test('상무 점수표: 1년·1~2년 열과 A·B·C 단계', ()=>{
  const S=M.militaryRecordScore;
  // 투수 A: 30경기 또는 40이닝
  assert.equal(S('A',true,line({},{outs:120,BF:170,ER:20},{pitching:12}),0),80);
  assert.equal(S('A',true,line({},{outs:120,BF:170,ER:20},{pitching:12}),1),74);
  assert.equal(S('A',true,line({},{outs:66,BF:100},{pitching:21}),0),74);
  assert.equal(S('A',true,line({},{outs:30,BF:45},{pitching:10}),1),62);
  assert.equal(S('A',true,line({},{outs:3,BF:4},{pitching:1}),0),62);
  assert.equal(S('A',true,line({},{},{}),0),null);
  // 투수 B: 10경기 30이닝 ERA 4.00 이하
  assert.equal(S('B',true,line({},{outs:90,BF:130,ER:13},{pitching:10}),0),62);
  assert.equal(S('B',true,line({},{outs:90,BF:130,ER:15},{pitching:10}),0),56);
  assert.equal(S('B',true,line({},{outs:30,BF:50,ER:10},{pitching:5}),1),44);
  assert.equal(S('B',true,line({},{outs:6,BF:10,ER:1},{pitching:2}),1),38);
  // 투수 C: 승수와 ERA
  assert.equal(S('C',true,line({},{outs:180,BF:250,ER:18},{pitching:12,wins:7}),0),44);
  assert.equal(S('C',true,line({},{outs:180,BF:250,ER:30},{pitching:12,wins:4}),1),26);
  // 타자 A: 50경기 50타석 타율 .230 또는 5홈런
  assert.equal(S('A',false,line({PA:200,AB:180,H:40,HR:2},{},{batting:55}),0),74);
  assert.equal(S('A',false,line({PA:200,AB:180,H:30,HR:6},{},{batting:55}),0),80);
  assert.equal(S('A',false,line({PA:45,AB:40,H:9},{},{batting:41}),1),68);
  assert.equal(S('A',false,line({PA:45,AB:40,H:8},{},{batting:25}),0),68);
  assert.equal(S('A',false,line({PA:10,AB:10,H:1},{},{batting:8}),1),56);
  // 타자 B
  assert.equal(S('B',false,line({PA:130,AB:120,H:40},{},{batting:52}),0),62);
  assert.equal(S('B',false,line({PA:110,AB:100,H:30},{},{batting:45}),1),50);
  assert.equal(S('B',false,line({PA:90,AB:80,H:10},{},{batting:31}),0),50);
  // 타자 C(고교·대학)
  assert.equal(S('C',false,line({PA:60,AB:50,H:21},{},{batting:20}),0),44);
  assert.equal(S('C',false,line({PA:35,AB:30,H:11},{},{batting:12}),1),32);
  assert.equal(S('C',false,line({PA:20,AB:18,H:9},{},{batting:8}),1),26);
});

test('상무 점수: 10월은 그해·전년, 4월은 전년·전전년 시즌을 쓰고 높은 점수를 고른다', ()=>{
  const s=fixture(),p=s.players.find(q=>q.id!==s.playerId&&q.professional&&!e.isPitcher(q.primaryRole));
  p.career=p.career.filter(row=>row.careerMode!=='pro');
  const year=s.proWorld.year;
  p.career.push({year:year-1,grade:0,careerMode:'pro',records:e.emptyRecord(),byLevel:{first:line({PA:200,AB:180,H:50,HR:6},{},{batting:60}),second:e.emptyRecord()}});
  p.career.push({year:year-2,grade:0,careerMode:'pro',records:e.emptyRecord(),byLevel:{first:e.emptyRecord(),second:line({PA:90,AB:80,H:10},{},{batting:31})}});
  p.seasonByLevel={first:e.emptyRecord(),second:e.emptyRecord()};
  // 4월: 전년(1년 열) A 최상 80
  assert.equal(M.militaryScore(s,p,{year,kind:'april'}),80);
  // 10월: 그해(1년 열)는 기록 없음, 전년은 1~2년 열 74
  assert.equal(M.militaryScore(s,p,{year,kind:'october'}),74);
  // 2041년 1월·7월 기수는 모두 2040 시즌을 1년 열로 본다
  assert.equal(M.militaryRecentYear(M.militaryWindow(2041,'april')),2040);
  assert.equal(M.militaryRecentYear(M.militaryWindow(2040,'october')),2040);
});

test('기수 날짜: 월요일 입대, 18개월 뒤 수요일 전역, 홀수 1월·짝수 7월 연번', ()=>{
  let previous;
  for(const year of [2027,2028,2029,2030,2031,2033,2041,2050])for(const half of [0,1]){
    const c=farm.cohortDates(year,half);
    assert.equal(weekday(c.enlist),1);assert.equal(weekday(c.discharge),3);
    assert.ok(Number(c.enlist.slice(8))<=7&&Number(c.discharge.slice(8))<=9);
    // 전역일은 같은 달 다음 기수 입대일(첫 월요일) 이틀 뒤(첫째 주 수요일)
    const successor=farm.cohortDates(half?year+2:year+1,half?0:1);assert.equal((Date.parse(c.discharge)-Date.parse(successor.enlist))/86400000,2);
    assert.equal(c.enlist.slice(0,7),`${year}-${half?'07':'01'}`);
    assert.equal(c.discharge.slice(0,7),half?`${year+2}-01`:`${year+1}-07`);
    assert.equal(c.cohort%2,half?0:1);
    if(previous&&previous.year===year)assert.equal(c.cohort,previous.cohort+1);previous={year,cohort:c.cohort};
  }
  // 짝수 기수 입대 이틀 뒤 홀수 기수가 전역한다
  const jul=farm.cohortDates(2041,1),jan=farm.cohortDates(2040,0);
  assert.equal((Date.parse(jan.discharge)-Date.parse(jul.enlist))/86400000,2);
  for(const year of [2040,2041]){
    const a=M.militaryWindow(year,'april'),o=M.militaryWindow(year,'october');
    assert.equal(weekday(a.open),1);assert.equal(a.open.slice(5,7),'04');assert.ok(Number(a.open.slice(8))<=7);
    assert.equal(weekday(a.result),1);assert.equal(a.result.slice(5,7),'05');assert.ok(Number(a.result.slice(8))>=25);
    assert.equal(o.result.slice(5,7),'11');assert.equal(a.cohort.enlist.slice(0,7),`${year}-07`);assert.equal(o.cohort.enlist.slice(0,7),`${year+1}-01`);
  }
});

test('나이 제한: 상무는 27세 4월까지, 연기는 29세 4월까지', ()=>{
  assert.ok(M.canApplySangmu(26,'october')&&M.canApplySangmu(27,'april'));
  assert.ok(!M.canApplySangmu(27,'october')&&!M.canApplySangmu(28,'april'));
  assert.ok(M.canDeferMilitary(28,'october')&&M.canDeferMilitary(29,'april'));
  assert.ok(!M.canDeferMilitary(29,'october')&&!M.canDeferMilitary(30,'april'));
  const s=fixture(),p=e.getPlayer(s),year=s.proWorld.year,win=M.militaryWindow(year,'october');
  p.professional.rookieYear=year-2;p.military={status:'pending'};p.age=29;
  s.date=win.open;M.reviewMilitaryCalendar(s);
  const options=M.militaryOptions(s,p);
  assert.ok(options.forced);assert.deepEqual(options.choices,['active','defer']);assert.equal(options.current,'defer');
  assert.throws(()=>M.applyMilitaryChoice(s,p,'sangmu'));
  M.applyMilitaryChoice(s,p,'active');assert.equal(p.military.application.choice,'active');
  // 입단 첫 시즌에는 묻지 않는다
  const t=fixture(),rookie=e.getPlayer(t);rookie.professional.rookieYear=year;rookie.military={status:'pending'};rookie.age=20;
  t.date=win.open;M.reviewMilitaryCalendar(t);assert.equal(M.militaryOptions(t,rookie),null);
});

test('상무 선발: 포지션별 TO를 점수순으로 채우고, 합격자가 빠지면 같은 포지션 다음 순위가 입대한다', ()=>{
  const s=fixture(),year=s.proWorld.year,win=M.militaryWindow(year,'april');
  assert.equal(s.proWorld.militaryVersion,1);
  const roster=()=>s.players.filter(p=>p.teamId===farm.MUNGYEONG_TEAM);
  assert.ok(roster().length>=29);
  for(const p of s.players)if(p.military?.status==='pending'&&p.id!==s.playerId)p.professional.rookieYear=Math.min(p.professional.rookieYear,year-1);
  s.date=win.open;M.reviewMilitaryCalendar(s);
  const applicants=s.players.filter(p=>p.military?.application?.cohort===win.cohort.cohort&&p.military.application.choice==='sangmu');
  assert.ok(applicants.length>20,String(applicants.length));
  const scores=new Map(applicants.map(p=>[p.id,M.militaryScore(s,p,win)]));
  s.date=win.result;M.reviewMilitaryCalendar(s);
  const book=s.proWorld.military.cohorts.find(c=>c.cohort===win.cohort.cohort);assert.ok(book);
  const leaving=roster().filter(p=>p.military.discharge<=e.addDays(win.cohort.enlist,30)).length;
  assert.ok(book.accepted.length>=leaving-2&&book.accepted.length<=leaving+3,`${book.accepted.length} vs ${leaving}`);
  // 같은 포지션에서 탈락자의 점수는 합격자보다 높지 않다
  for(const row of book.accepted){const p=s.players.find(q=>q.id===row.id);if(p.military.application.drafted)continue;
    for(const q of applicants)if(q.position===row.position&&q.military.application.result==='rejected')assert.ok(scores.get(q.id)<=scores.get(p.id));}
  assert.ok(applicants.filter(p=>p.military.application.result==='rejected').every(p=>p.military.rejections>=1));
  // 합격자 한 명이 장기 부상: 같은 포지션 예비 순위가 대신 입대
  const withReserve=book.accepted.find(row=>(book.reserves[row.position]??[]).length);assert.ok(withReserve);
  const hurt=s.players.find(p=>p.id===withReserve.id),reserve=book.reserves[withReserve.position][0];
  hurt.injury={severity:'severe',startDate:s.date,unavailableUntil:e.addDays(win.cohort.enlist,500),originalPenalty:0,penaltyRemaining:0,penaltyRecoverDays:0};
  s.date=win.cohort.enlist;M.reviewMilitaryCalendar(s);
  assert.notEqual(hurt.military.status,'serving');assert.equal(hurt.military.application.result,'withdrawn');
  const sub=s.players.find(p=>p.id===reserve);assert.equal(sub.military.status,'serving');assert.equal(sub.military.cohort,win.cohort.cohort);assert.equal(sub.teamId,farm.MUNGYEONG_TEAM);
  // 이틀 겹친 뒤 전역 기수가 빠지면 최소 인원은 유지된다
  s.date=farm.cohortDates(year-1,0).discharge;M.reviewMilitaryCalendar(s);
  const now=roster();for(const [pos,n] of Object.entries(M.militaryRules.minimum))assert.ok(now.filter(p=>p.position===pos).length>=n,pos);
  assert.ok(now.length>=26&&now.length<=32,String(now.length));
  // 전역자는 원소속 2군으로 복귀
  const back=s.players.filter(p=>p.military?.history?.some(h=>h.discharge===s.date));assert.ok(back.length);
  assert.ok(back.every(p=>p.military.status==='done'&&ids.isSecondTeam(p.teamId)));
  // 저장 왕복
  const restored=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s,true))).state;
  assert.equal(restored.proWorld.military.cohorts.length,s.proWorld.military.cohorts.length);
});

test('현역 입대: 잔류군에서 경기에 나가지 않고, 훈련은 본인 분야·피지컬 2, 1월 입대자는 7월 전역 후 시즌 끝까지 쉰다', ()=>{
  const s=fixture(),year=s.proWorld.year,win=M.militaryWindow(year-1,'october');
  const p=s.players.find(q=>q.id!==s.playerId&&q.military?.status==='pending'&&ids.isFirstTeam(q.teamId)&&e.isPitcher(q.primaryRole));
  const club=ids.teamClub(p.teamId);
  p.military.next={cohort:win.cohort.cohort,kind:'active',enlist:win.cohort.enlist,discharge:win.cohort.discharge};
  s.date=win.cohort.enlist;M.reviewMilitaryCalendar(s);
  assert.equal(p.military.status,'serving');assert.equal(p.teamId,ids.thirdTeamOf(club));
  assert.ok(!e.available(p,s.date));
  const policy=MR.militaryTrainingPolicy(p);
  assert.deepEqual(policy.tickets,{contact:0,power:0,speed:0,defense:0,velocity:2,control:2,movement:2,physical:2});
  assert.equal(MR.militaryTrainingRisk,1.3);
  assert.ok(MR.militaryAwardBlocked(p,year)&&MR.militaryAwardBlocked(p,year+1)&&!MR.militaryAwardBlocked(p,year+2));
  s.date=win.cohort.discharge;M.reviewMilitaryCalendar(s);
  assert.equal(p.military.status,'done');assert.equal(p.military.history.at(-1).kind,'active');
  assert.equal(p.teamId,ids.thirdTeamOf(club));assert.ok(!e.available(p,s.date));assert.equal(p.military.restUntil,`${year+2}-01-01`);
  s.date=`${year+2}-01-01`;M.reviewMilitaryCalendar(s);
  assert.equal(p.teamId,ids.secondTeamOf(club));assert.equal(p.military.restUntil,undefined);
});

test('현역 입대·전역 연도에는 개인 타이틀을 받지 못한다', ()=>{
  const s=fixture(),year=s.calendar.seasonYear;
  for(const q of s.players)q.seasonByLevel={first:e.emptyRecord(),second:e.emptyRecord()};
  const star=s.players.find(q=>q.id!==s.playerId&&q.professional&&!e.isPitcher(q.primaryRole));
  star.seasonByLevel.first=line({PA:600,AB:520,H:200,HR:70,RBI:150,R:120,BB:70},{},{batting:144});
  const hr=()=>individualAwards(s).find(row=>row.level==='first'&&row.metric==='HR');
  assert.ok(hr().winners.some(w=>w.playerId===star.id));
  star.military={status:'done',history:[{cohort:1,kind:'active',enlist:`${year-1}-07-07`,discharge:`${year}-01-05`,club:0}]};
  assert.ok(!hr()?.winners.some(w=>w.playerId===star.id));
  // 상무 복무는 시상 제한이 없다
  star.military={status:'done',history:[{cohort:1,kind:'sangmu',enlist:`${year-1}-07-07`,discharge:`${year}-01-05`,club:0}]};
  assert.ok(hr().winners.some(w=>w.playerId===star.id));
  assert.ok(!MR.militaryServiceYear(star,year));
});

test('면제: 올림픽 메달·WBC 4강 대회 명단의 미필 선수(벤치 포함)', ()=>{
  const s=fixture(),year=s.proWorld.year;
  const [a,b,c]=s.players.filter(p=>p.id!==s.playerId&&p.military?.status==='pending').slice(0,3);
  c.military={status:'done'};
  const member=(p,pa)=>({id:p.id,sourceId:p.id,name:p.name,position:p.position,records:line({PA:pa})});
  const olympics={kind:'olympics',year,tournament:{finished:`${year}-08-10`,champion:2,bronze:0,countries:[{id:0,name:'대한민국',players:[member(a,8),member(b,0),member(c,5)]}],games:[]}};
  // 벤치에만 있던 b도 메달 멤버라 면제, 이미 군필인 c는 그대로
  assert.equal(M.exemptNationalMedalists(s,olympics),2);
  assert.equal(a.military.status,'exempt');assert.match(a.military.exemptReason,/올림픽 동메달/);
  assert.equal(b.military.status,'exempt');assert.match(b.military.exemptReason,/올림픽 동메달/);assert.equal(c.military.status,'done');
  const [d]=s.players.filter(p=>p.id!==s.playerId&&p.military?.status==='pending');
  const wbc={kind:'wbc',year,tournament:{finished:`${year}-03-20`,champion:1,countries:[{id:0,name:'대한민국',players:[member(d,0)]}],games:[{homeTeamId:0,awayTeamId:1,status:'completed',advancingTeamId:1,national:{stage:'semi'}}]}};
  assert.equal(M.exemptNationalMedalists(s,wbc),1);assert.match(d.military.exemptReason,/WBC 4강/);
  // 예전 기준으로 벤치 선수가 빠진 저장 파일: 병역 제도 점검 때 지난 대회를 한 번 다시 확인한다
  const old=fixture(),[bench]=old.players.filter(p=>p.id!==old.playerId&&p.military?.status==='pending');
  old.nationalTeams=[{kind:'olympics',year,tournament:{finished:`${year}-08-10`,champion:2,bronze:0,countries:[{id:0,name:'대한민국',players:[member(bench,0)]}],games:[]}}];
  delete old.proWorld.military.exemptionVersion;M.ensureMilitarySystem(old);
  assert.equal(bench.military.status,'exempt');assert.equal(old.proWorld.military.exemptionVersion,2);
  const premier={kind:'premier12',year,tournament:{finished:`${year}-11-20`,champion:0,countries:[{id:0,players:[]}],games:[]}};
  assert.equal(M.exemptNationalMedalists(s,premier),0);
});

test('입영 연기 기한: 사용자 선수 5% 병역 비리 은퇴(예우 박탈), 95% 1월 강제 현역', ()=>{
  assert.equal(M.militaryRules.scandalChance,.05);
  const year=template.proWorld.year,win=M.militaryWindow(year,'october');
  const forced=fixture(),p=e.getPlayer(forced);p.military={status:'pending'};p.age=29;
  assert.equal(M.resolveMilitaryDeadline(forced,p,win,.5),'active');
  assert.equal(p.military.next.kind,'active');assert.equal(p.military.next.enlist,win.cohort.enlist);assert.ok(p.military.application.forced);
  const scandal=fixture(),q=e.getPlayer(scandal);q.military={status:'pending'};q.age=29;
  assert.equal(M.resolveMilitaryDeadline(fixture(),{...q,military:{status:'pending'}},win,.06),'active');
  assert.equal(M.resolveMilitaryDeadline(scandal,q,win,.04),'scandal');
  assert.ok(scandal.proWorld.retired);assert.match(scandal.proWorld.retired.reason,/병역 비리/);assert.ok(q.military.scandal);
  const honors=retirementEligibility(scandal,q);assert.ok(!honors.ceremony&&!honors.tour&&!honors.retiredNumber);
  // NPC는 기한을 넘기면 비리 없이 1월 현역
  const s=fixture();s.date=win.open;M.reviewMilitaryCalendar(s);
  const npc=s.players.find(x=>x.id!==s.playerId&&x.military?.status==='pending'&&x.professional.employment==='active'&&x.teamId>=0&&x.professional.rookieYear<year&&ids.teamClub(x.teamId)!==ids.MUNGYEONG_CLUB);
  npc.age=29;npc.military.application={cohort:win.cohort.cohort,date:s.date,choice:'defer',result:'pending'};
  s.date=win.result;M.reviewMilitaryCalendar(s);
  assert.equal(npc.military.next.kind,'active');assert.ok(!npc.military.scandal);assert.ok(!s.proWorld.retired);
});

test('NPC 상무 지원 성향: 1군급은 거의 지원하지 않고 25~27세 하위 군이 먼저 간다', ()=>{
  const s=fixture(),year=s.proWorld.year,win=M.militaryWindow(year,'april');
  const rules=M.militaryRules.npcSangmuChance;assert.ok(rules.core<=.05&&rules.shuttle<=.2&&rules.veteran>=.8&&rules.stuck>rules.young);
  const pending=s.players.filter(p=>p.id!==s.playerId&&p.military?.status==='pending'&&p.professional?.employment==='active'&&p.teamId>=0&&ids.teamClub(p.teamId)!==ids.MUNGYEONG_CLUB);
  const starter=pending.find(p=>ids.isFirstTeam(p.teamId));starter.age=24;
  starter.stats=Object.fromEntries(Object.keys(starter.stats).map(k=>[k,99]));
  assert.equal(M.militaryNpcTier(s,starter,win),'core');
  const lower=pending.find(p=>ids.isThirdTeam(p.teamId));lower.age=26;lower.stats=Object.fromEntries(Object.keys(lower.stats).map(k=>[k,20]));
  lower.career=lower.career.filter(r=>r.careerMode!=='pro');
  assert.equal(M.militaryNpcTier(s,lower,win),'veteran');lower.age=22;assert.equal(M.militaryNpcTier(s,lower,win),'stuck');
  // 신청 기간 결산에 성향별 [지원, 대상] 수가 남는다
  for(const p of s.players)if(p.military?.status==='pending'&&p.id!==s.playerId)p.professional.rookieYear=Math.min(p.professional.rookieYear,year-1);
  s.date=win.open;M.reviewMilitaryCalendar(s);const log=s.proWorld.military.log.at(-1);
  assert.ok(log.npc);const rate=t=>log.npc[t]?log.npc[t][0]/Math.max(1,log.npc[t][1]):0;
  assert.ok(rate('core')<.15&&(!log.npc.veteran||rate('veteran')>.6),JSON.stringify(log.npc));
});

test('무소속 NPC: 방출은 기한에 바로 강제 현역, 미계약은 6개월 한 번 연기, 5% 병역 비리 은퇴', ()=>{
  const s=fixture(),year=s.proWorld.year,win=M.militaryWindow(year,'october'),next=M.militaryWindow(year+1,'april');
  const pool=s.players.filter(p=>p.id!==s.playerId&&p.professional?.employment==='active'&&p.teamId>=0&&ids.teamClub(p.teamId)!==ids.MUNGYEONG_CLUB&&!p.injury);
  const make=(p,released)=>{const pro=p.professional,club=ids.teamClub(p.teamId);
    pro.movements.push({date:`${year}-08-01`,from:club,to:null,kind:'방출',reason:'test'});pro.employment='freeAgent';pro.contract=null;p.teamId=-1;
    if(released)(pro.guarantees??=[]).push({year,club,amount:3000});else{delete pro.nonRenewal;pro.guarantees=[];}
    p.age=29;p.military={status:'pending'};return p;};
  const released=make(pool[0],true),unsigned=make(pool[1],false);
  assert.equal(M.unattachedReason(released),'released');assert.equal(M.unattachedReason(unsigned),'unsigned');
  s.date=win.open;M.reviewMilitaryCalendar(s);s.date=win.result;M.reviewMilitaryCalendar(s);
  const log=s.proWorld.military.log.find(r=>r.key===win.key);
  if(released.military.scandal){assert.equal(released.professional.employment,'retired');}
  else {assert.equal(released.military.next.kind,'active');assert.ok(released.military.application.forced);}
  assert.ok(!unsigned.military.next);assert.equal(unsigned.military.unattachedDeferral.window,win.key);assert.ok(log.unattached.deferred>=1);
  // 입대: 무소속 그대로 복무(경기 불가), 구단 번호 없음
  if(released.military.next){s.date=win.cohort.enlist;M.reviewMilitaryCalendar(s);
    assert.equal(released.military.status,'serving');assert.equal(released.teamId,-1);assert.equal(released.military.club,undefined);assert.ok(MR.militaryUnavailable(released,s.date));
    const back=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s,true))).state;assert.equal(back.players.find(p=>p.id===released.id).military.status,'serving');}
  // 6개월 뒤에도 무소속이면 강제 현역(또는 5% 비리)
  s.date=next.open;M.reviewMilitaryCalendar(s);s.date=next.result;M.reviewMilitaryCalendar(s);
  assert.ok(unsigned.military.next?.kind==='active'||unsigned.military.scandal);
  // 비리 확률 5%: 많은 무소속 NPC 중 일부만 은퇴한다
  assert.equal(M.militaryRules.npcScandalChance,.05);
});

test('병역 상태 초기화: 30세 이상 군필, 사용자·신인 미필, 복무자는 유지', ()=>{
  const s=fixture();
  assert.equal(e.getPlayer(s).military.status,'pending');
  for(const p of s.players.filter(p=>p.professional&&(p.age??19)>=30&&!p.military?.history))assert.ok(['done','exempt','serving'].includes(p.military.status),p.id);
  assert.ok(s.players.filter(p=>p.teamId===farm.MUNGYEONG_TEAM).every(p=>p.military.status==='serving'&&p.military.kind==='sangmu'));
  const young=s.players.filter(p=>p.professional&&(p.age??19)<=22&&p.id!==s.playerId);
  assert.ok(young.filter(p=>p.military.status==='done').length<young.length*.15);
});
