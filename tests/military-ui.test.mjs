import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js');
const M=require('../.test-build/lib/sim/military.js'),MR=require('../.test-build/lib/sim/military-rules.js');
const MD=require('../.test-build/lib/military-display.js'),save=require('../.test-build/lib/career-save.js');
const {retirementEligibility}=require('../.test-build/lib/sim/retirement-honors.js');
const {retirementSummary}=require('../.test-build/lib/retirement-summary.js');
const SeasonRecords=require('../.test-build/app/components/season-records.js').default;
const TrainingCenter=require('../.test-build/app/components/training-center.js').default;
const Dialog=require('../.test-build/app/components/career-event-dialog.js').default;
const ProDashboard=require('../.test-build/app/components/pro-dashboard.js').default;
e.params['pro_events.enabled']=0;e.params['events.focus_chance']=0;

const template=pc.acknowledgeCareer(pc.createProfessionalDemo('military-ui','병역화면','SS'));
// 사용자 선수를 나이·입단 연차만 바꿔 신청 기간 첫날로 옮긴다
function windowFixture(age,kind='april',seasons=1){
  const s=structuredClone(template);s.careerNotice=null;s.noticeQueue=[];s.careerEvent=null;delete s.weekProgress;delete s.matchProgress;
  const p=e.getPlayer(s),year=s.proWorld.year,win=M.militaryWindow(year,kind);
  p.professional.rookieYear=year-seasons;p.military={status:'pending'};p.age=age;
  s.date=win.open;M.reviewMilitaryCalendar(s);
  return {s,p,win};
}
const notices=s=>[s.careerNotice,...(s.noticeQueue??[])].filter(Boolean);
const answer=(s,id)=>{const next=e.answerCareerEvent(s,id);delete next.pendingEventOutcome;return next;};

test('신청 기간 선택 이벤트: 나이에 따른 선택지(27세 4월 상무 마감, 29세 10월 연기 경고), 입단 첫 시즌 제외', ()=>{
  const ids=s=>s.careerEvent.choices.map(c=>c.id);
  const {s,win}=windowFixture(22);
  assert.ok(M.presentMilitaryWindow(s));
  assert.equal(s.careerEvent.title,'입대 여부 결정');assert.deepEqual(ids(s),['sangmu','active','defer']);
  assert.deepEqual(s.careerEvent.choices.map(c=>c.label),['문경 피닉스(상무) 지원','현역 입대','입영 연기']);
  for(const text of ['미필','만 22세','상무 지원 마감: 만 27세 4월','입영 연기 마감: 만 29세 10월',`${win.cohort.cohort}기`,`입대일 ${win.cohort.enlist}`,`전역일 ${win.cohort.discharge}`,'상무 점수'])
    assert.ok(s.careerEvent.description.includes(text),text);
  assert.ok(!s.careerEvent.description.includes('상무 점수 계산'));
  // 이번 기수 → 날짜 → 내 포지션 예상 모집 인원 → 내 상무 점수와 포지션 내 순위 순서
  const head=s.careerEvent.description.split('\n').slice(0,4);
  assert.equal(head[0],`이번 기수: ${win.cohort.cohort}기`);assert.equal(head[1],`입대일 ${win.cohort.enlist} | 전역일 ${win.cohort.discharge} | 결과 발표 ${win.result}`);
  assert.match(head[2],/^.+ 모집 인원: \d+명/);assert.match(head[3],/^나의 상무 점수: \d+점 \(\d+위 \/ \d+명\)$/);
  // 예상 계산은 선수 상태를 바꾸지 않는다
  const before=JSON.stringify(s.players.map(q=>q.military)),look=M.sangmuOutlook(s,e.getPlayer(s),win);
  assert.equal(JSON.stringify(s.players.map(q=>q.military)),before);assert.ok(look.rank>=1&&look.rank<=look.applicants);
  // 이미 열려 있던(옛 문구로 저장된) 모달도 현재 상태로 다시 그린다
  const stale={...s.careerEvent,description:'옛 문구'};assert.equal(M.liveMilitaryDescription(s,stale),s.careerEvent.description);
  const shown=renderToStaticMarkup(createElement(Dialog,{state:s,event:stale,outcome:null,disabled:false,onChoose(){},onDone(){},onRecover(){}}));
  assert.ok(shown.includes('모집 인원')&&!shown.includes('옛 문구'));
  assert.ok(!s.careerEvent.military.forced);
  // 같은 신청 기간에는 한 번만 묻는다
  s.careerEvent=null;assert.ok(!M.presentMilitaryWindow(s));
  const at=(age,kind)=>{const {s}=windowFixture(age,kind);assert.ok(M.presentMilitaryWindow(s),`${age} ${kind}`);return s;};
  assert.deepEqual(ids(at(27,'april')),['sangmu','active','defer']);
  assert.deepEqual(ids(at(27,'october')),['active','defer']);
  assert.deepEqual(ids(at(29,'april')),['active','defer']);assert.ok(!at(29,'april').careerEvent.military.forced);
  const last=at(29,'october');
  assert.deepEqual(ids(last),['active','defer']);assert.ok(last.careerEvent.military.forced);
  assert.match(last.careerEvent.choices[1].label,/병역 비리 연루 위험/);assert.match(last.careerEvent.description,/경고: 연기 시 병역 비리 위험/);
  // 입단 첫 시즌에는 묻지 않는다
  const rookie=windowFixture(22,'april',0);assert.ok(!M.presentMilitaryWindow(rookie.s));assert.equal(rookie.s.careerEvent,null);
  // 선택 화면: 마감 경고는 따로 강조한다
  const html=renderToStaticMarkup(createElement(Dialog,{state:last,event:last.careerEvent,outcome:null,disabled:false,onChoose(){return true;},onDone(){}}));
  assert.match(html,/military-event-description/);assert.match(html,/role="alert"[^>]*><b>경고: 연기 시 병역 비리 위험/);assert.match(html,/입영 연기 \(병역 비리 연루 위험\)/);
});

test('선택은 신청에 반영되고, 스토브리그(시즌 종료 뒤)에도 고를 수 있으며 세이브에 남는다', ()=>{
  for(const choice of ['sangmu','active','defer']){
    const {s,win}=windowFixture(24);M.presentMilitaryWindow(s);
    const next=answer(s,choice),application=e.getPlayer(next).military.application;
    assert.equal(application.choice,choice);assert.equal(application.cohort,win.cohort.cohort);assert.equal(application.result,'pending');
    assert.equal(next.careerEvent,null);assert.equal(next.careerEventHistory.at(-1).definitionId,M.MILITARY_EVENT_ID);
  }
  const {s}=windowFixture(25,'october');s.phase='ended';s.proWorld.stage='offseason';s.proWorld.seasonClosed=true;
  assert.ok(M.presentMilitaryWindow(s));
  const back=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s,true))).state;
  assert.equal(back.careerEvent.definitionId,M.MILITARY_EVENT_ID);assert.deepEqual(back.careerEvent.military,s.careerEvent.military);
  assert.equal(e.getPlayer(answer(back,'active')).military.application.choice,'active');
});

test('발표·입대 통보: 현역 확정과 입대(잔류군·경기 불가·훈련 고정)', ()=>{
  const {s,win}=windowFixture(24);M.presentMilitaryWindow(s);
  let t=answer(s,'active');t.date=win.result;M.reviewMilitaryCalendar(t);
  const p=e.getPlayer(t);assert.equal(p.military.next.kind,'active');
  assert.ok(notices(t).some(n=>n.title==='현역 입대 확정'&&n.message.includes(win.cohort.enlist)));
  assert.match(MD.militaryProfileLabel(t,p),/현역 입대 예정/);
  t.careerNotice=null;t.noticeQueue=[];t.date=win.cohort.enlist;M.reviewMilitaryCalendar(t);
  const enlisted=notices(t).find(n=>n.title==='현역 입대');assert.ok(enlisted);
  assert.match(enlisted.message,/원소속 구단 잔류군, 경기 출전 불가, 훈련 티켓 고정/);
  assert.equal(p.military.status,'serving');assert.match(MD.militaryProfileLabel(t,p),/^현역 복무 중 · .+ 잔류군 · \d{4}-\d{2}-\d{2} 전역$/);
  assert.ok(MR.militaryAwardBlocked(p,win.year));
});

test('29세 10월 연기: 병역 비리면 은퇴하고 은퇴 예우를 모두 잃는다, 아니면 1월 강제 현역', ()=>{
  const chance=M.militaryRules.scandalChance;
  try{
    M.militaryRules.scandalChance=1;
    const {s,win}=windowFixture(29,'october');M.presentMilitaryWindow(s);
    const t=answer(s,'defer');t.date=win.result;M.reviewMilitaryCalendar(t);
    const p=e.getPlayer(t);
    assert.ok(t.proWorld.retired);assert.equal(t.proWorld.stage,'retired');assert.equal(t.phase,'ended');assert.ok(p.military.scandal);
    const titles=notices(t).map(n=>n.title);
    assert.equal(titles[0],'병역 비리에 연루되었다');assert.ok(titles.some(title=>title.endsWith('선수 은퇴')));
    assert.match(notices(t)[0].message,/은퇴 예우 자격이 박탈/);
    const honors=retirementEligibility(t,p);assert.ok(!honors.ceremony&&!honors.tour&&!honors.retiredNumber);
    assert.ok(!t.proWorld.retirementHonors?.some(row=>row.playerId===p.id));assert.ok(!t.proWorld.retiredNumbers?.some(row=>row.playerId===p.id));
    assert.match(retirementSummary(t).milestones.find(m=>m.id==='retirement').detail,/병역 비리/);
    assert.equal(MD.militaryProfileLabel(t,p),'병역 비리 연루 · 강제 은퇴');

    M.militaryRules.scandalChance=0;
    const other=windowFixture(29,'october');M.presentMilitaryWindow(other.s);
    const u=answer(other.s,'defer');u.date=other.win.result;M.reviewMilitaryCalendar(u);
    const q=e.getPlayer(u);
    assert.ok(!u.proWorld.retired);assert.equal(q.military.next.kind,'active');assert.equal(q.military.next.enlist.slice(0,7),`${other.win.year+1}-01`);
    assert.ok(notices(u).some(n=>n.title==='입영 연기 기한 초과 · 현역 입대 확정'));
  }finally{M.militaryRules.scandalChance=chance;}
});

test('현역 복무 중 훈련 화면: 본인 분야·피지컬 2로 고정, 편집 잠금', ()=>{
  const s=structuredClone(template),p=e.getPlayer(s);s.careerNotice=null;delete s.weekProgress;
  p.military={status:'serving',kind:'active',cohort:61,enlist:'2030-01-07',discharge:'2031-07-09',club:0};
  const fixed=MR.militaryTrainingPolicy(p);
  assert.deepEqual(fixed.tickets,{contact:2,power:2,speed:2,defense:2,velocity:0,control:0,movement:0,physical:2});
  const html=renderToStaticMarkup(createElement(TrainingCenter,{state:s,policy:p.trainingPolicy,setPolicy(){},onSave(){}}));
  assert.match(html,/현역 복무 중 · \d{4}-\d{2}-\d{2} 전역까지 훈련 배분 고정/);
  assert.match(html,/<button class="primary" disabled="">훈련 설정 저장<\/button>/);
  // 전역하면 저장해 둔 기존 배분을 다시 쓴다
  p.military.status='done';assert.equal(MR.militaryTrainingPolicy(p),undefined);
  assert.ok(!renderToStaticMarkup(createElement(TrainingCenter,{state:s,policy:p.trainingPolicy,setPolicy(){},onSave(){}})).includes('현역 복무 중'));
});

test('연도별 기록표: 현역 복무 시즌은 "군 입대"(경기가 없어도 행을 남긴다)', ()=>{
  const s=structuredClone(template),p=e.getPlayer(s),year=s.calendar.seasonYear;
  const line=(PA,H)=>{const r=e.emptyRecord();r.batting.PA=PA;r.batting.AB=PA-5;r.batting.H=H;r.games={batting:Math.round(PA/4)};return r;};
  const row=(y,first)=>({year:y,grade:0,careerMode:'pro',age:24,records:first,schoolName:'서울 베어스',schoolId:0,byLevel:{first,second:e.emptyRecord()}});
  p.career=[...p.career.filter(r=>r.careerMode!=='pro'),row(year-3,line(300,80)),row(year-2,line(150,40)),row(year-1,e.emptyRecord())];
  p.military={status:'done',history:[{cohort:60,kind:'active',enlist:`${year-2}-07-02`,discharge:`${year}-01-08`,club:0}]};
  const html=renderToStaticMarkup(createElement(SeasonRecords,{state:s,player:p,year,school:'서울 베어스',ended:false,mine:true,onMyRecords(){}}));
  const cell=y=>html.match(new RegExp(`<th scope="row">${y}.*?<span class="table-school">([^<]*)</span>`))?.[1];
  assert.equal(cell(year-3),'서울 베어스');
  assert.equal(cell(year-2),'서울 베어스 · 군 입대');
  assert.equal(cell(year-1),'군 입대');
  assert.equal(cell(year),'서울 베어스');
  // 상무 복무자는 "문경 피닉스 (원소속)"으로, 기수·전역일 태그를 붙인다
  const mungyeong=s.players.find(q=>q.id!==p.id&&q.professional);mungyeong.teamId=111;
  mungyeong.military={status:'serving',kind:'sangmu',cohort:62,enlist:'2030-07-01',discharge:'2032-01-07',club:3};
  assert.equal(MD.militaryTeamName(s,mungyeong,'문경'),'문경 피닉스 (인천 랜더스)');assert.equal(MD.militaryCohortTag(mungyeong),'62기 · 32.01.07 전역');
  assert.equal(MD.militaryProfileLabel(s,mungyeong),'복무 중 · 문경 피닉스 · 2032-01-07 전역');
});

test('병역 상태 표기: 미필 단계별, 군필, 면제', ()=>{
  const s=structuredClone(template),p=e.getPlayer(s),year=Number(s.date.slice(0,4));
  s.date=`${year}-02-10`;
  p.military={status:'pending'};p.age=24;assert.equal(MD.militaryProfileLabel(s,p),'미필 · 상무 지원 가능(27세 4월까지)');
  p.age=27;assert.equal(MD.militaryProfileLabel(s,p),'미필 · 상무 지원 가능(27세 4월까지)');
  s.date=`${year}-06-10`;assert.equal(MD.militaryProfileLabel(s,p),'미필 · 입영 연기 가능(29세 10월까지)');
  p.age=29;assert.equal(MD.militaryProfileLabel(s,p),'미필 · 입대 결정 마감(29세 10월 신청)');
  s.date=`${year}-12-10`;assert.equal(MD.militaryProfileLabel(s,p),'미필 · 입영 연기 기한 초과');
  p.military={status:'done'};assert.equal(MD.militaryProfileLabel(s,p),'군필');
  p.military={status:'exempt',exemptReason:'2028 올림픽 동메달'};assert.equal(MD.militaryProfileLabel(s,p),'면제(올림픽 동메달)');
});

test('프로필 카드 병역 줄: 포지션·투타 아래에 미필 / 군필 / 면제(올림픽·WBC) / 복무 중', ()=>{
  const s=structuredClone(template),p=e.getPlayer(s),year=Number(s.date.slice(0,4));
  s.date=`${year}-02-10`;
  p.military={status:'pending'};p.age=24;assert.deepEqual(MD.militaryProfileStatus(s,p),{status:'미필',detail:'상무 지원 가능(27세 4월까지)'});
  p.military={status:'done'};assert.deepEqual(MD.militaryProfileStatus(s,p),{status:'군필'});
  p.military={status:'exempt',exemptReason:'2028 올림픽 동메달'};assert.equal(MD.militaryProfileStatus(s,p).status,'면제(올림픽)');
  p.military={status:'exempt',exemptReason:'2030 WBC 4강'};assert.equal(MD.militaryProfileStatus(s,p).status,'면제(WBC)');
  p.military={status:'serving',kind:'sangmu',discharge:'2031-01-08'};assert.deepEqual(MD.militaryProfileStatus(s,p),{status:'복무 중(상무)',detail:'2031-01-08 전역'});
  p.military={status:'done'};
  const html=renderToStaticMarkup(createElement(ProDashboard,{state:s,onTab(){},onTraining(){},records:null}));
  assert.match(html,/overview-position.*?<\/div><div class="overview-military"><span>병역<\/span><b>군필<\/b><\/div>/);
});

test('문경 피닉스 반기 입대 명단: 입대 선수(기수) | 전역 예정 선수(기수) · 이름·포지션·원소속', ()=>{
  const farm=require('../.test-build/lib/sim/farm-clubs.js');
  const {CareerNoticeDialog}=require('../.test-build/app/components/career-continuation.js');
  const run=(mine)=>{
    const s=structuredClone(template);s.careerNotice=null;s.noticeQueue=[];s.careerEvent=null;delete s.weekProgress;delete s.matchProgress;
    const year=s.proWorld.year,win=M.militaryWindow(year,'april'),p=e.getPlayer(s);
    for(const q of s.players)if(q.military?.status==='pending'&&q.id!==s.playerId)q.professional.rookieYear=Math.min(q.professional.rookieYear,year-1);
    s.date=win.open;M.reviewMilitaryCalendar(s);s.careerEvent=null;
    s.date=win.result;M.reviewMilitaryCalendar(s);s.careerNotice=null;s.noticeQueue=[];
    const club=ids().teamClub(p.teamId);
    if(mine){const book=s.proWorld.military.cohorts.find(c=>c.cohort===win.cohort.cohort);book.accepted.push({id:p.id,position:p.position});
      p.military.status='pending';p.military.next={cohort:win.cohort.cohort,kind:'sangmu',enlist:win.cohort.enlist,discharge:win.cohort.discharge};}
    else p.military={...p.military,status:'serving',kind:'sangmu',cohort:win.cohort.cohort-1,enlist:'2000-01-01',discharge:e.addDays(win.cohort.discharge,-180),club,level:'second'},p.teamId=farm.MUNGYEONG_TEAM;
    s.date=win.cohort.enlist;M.reviewMilitaryCalendar(s);
    return {s,win,p,club};
  };
  const ids=()=>require('../.test-build/lib/sim/team-ids.js');
  // 복무 중인 사용자: 새 기수 입대 때 명단을 받는다
  const {s,win}=run(false),notices=[s.careerNotice,...s.noticeQueue],notice=notices.find(n=>n?.militaryIntake);
  assert.ok(notice);const intake=notice.militaryIntake;
  assert.equal(notice.title,`문경 피닉스 ${win.cohort.cohort}기 입대`);assert.equal(intake.cohort,win.cohort.cohort);
  assert.ok(intake.enlisted.length>0&&intake.enlisted.every(r=>s.players.find(p=>p.id===r.playerId).military.cohort===win.cohort.cohort));
  assert.ok(intake.discharge&&intake.discharge.players.length>0);
  const leaving=intake.discharge.players.map(r=>s.players.find(p=>p.id===r.playerId));
  assert.ok(leaving.every(p=>p.military.discharge===intake.discharge.date&&p.military.cohort===intake.discharge.cohort));
  assert.ok(intake.enlisted.every(r=>r.club&&r.club!=='—'));
  s.careerNotice=notice;
  const html=renderToStaticMarkup(createElement(CareerNoticeDialog,{state:s,onChange(){}}));
  assert.ok(html.includes(`입대 선수 (${win.cohort.cohort}기)`));assert.ok(html.includes(`전역 예정 선수 (${intake.discharge.cohort}기)`));
  assert.ok(html.includes('<th scope="col">원소속</th>'));assert.ok(html.includes(intake.enlisted[0].name)&&html.includes(intake.enlisted[0].club));
  // 이번 기수로 입대하는 사용자: 한 번의 "문경 피닉스 입대" 통보에 명단이 함께 나온다
  const own=run(true),ownNotices=[own.s.careerNotice,...own.s.noticeQueue].filter(Boolean);
  assert.equal(own.p.military.status,'serving');
  const ownNotice=ownNotices.find(n=>n.militaryIntake);assert.equal(ownNotice.title,'문경 피닉스 입대');
  assert.ok(ownNotice.militaryIntake.enlisted.some(r=>r.playerId===own.p.id));
  assert.ok(!ownNotices.some(n=>n.code?.startsWith('military-enlist:')));
  // 문경 피닉스와 무관한 사용자에게는 띄우지 않는다
  const t=structuredClone(template);t.careerNotice=null;t.noticeQueue=[];const tw=M.militaryWindow(t.proWorld.year,'april');
  t.date=tw.open;M.reviewMilitaryCalendar(t);t.careerEvent=null;t.date=tw.result;M.reviewMilitaryCalendar(t);t.date=tw.cohort.enlist;M.reviewMilitaryCalendar(t);
  assert.ok(![t.careerNotice,...t.noticeQueue??[]].some(n=>n?.militaryIntake));
});
