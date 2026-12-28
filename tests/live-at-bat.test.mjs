import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const e=require('../.test-build/lib/sim/engine.js');
const system=require('../.test-build/lib/sim/event-system.js');
const L=require('../.test-build/lib/sim/live-at-bat.js');
const save=require('../.test-build/lib/career-save.js');
const Dialog=require('../.test-build/app/components/career-event.js').default;

const scene={gameId:'g',inning:8,battingSide:0,outs:1,score:[2,3],batting:true,bases:['주자',null,null],batterName:'타자',pitcherName:'투수'};
const make=(mode,probs,control=60)=>L.createLiveAtBat({seed:'live',scene,mode,gameId:'g',batterId:'b',pitcherId:'p',batterName:'타자',pitcherName:'투수',control,velocity:70,probs});
const engineTargets=probs=>({BB:probs.bb,H:(1-probs.bb)*probs.hit,SO:(1-probs.bb)*(1-probs.hit)*probs.k});

test('the reference pitch-by-pitch policy reproduces the engine walk, hit and strikeout odds',()=>{
  for(const probs of [{bb:.08,hit:.25,hr:.08,double:.2,triple:.02,k:.3},{bb:.04,hit:.18,hr:.03,double:.15,triple:.01,k:.45},{bb:.1,hit:.3,hr:.1,double:.2,triple:.02,k:.25}])
    for(const mode of ['batting','pitching'])for(const control of [40,75]){
      const ab=make(mode,probs,control),d=L.liveReferenceDistribution(ab),t=engineTargets(probs);
      for(const key of ['BB','H','SO'])assert.ok(Math.abs(d[key]-t[key])<.006,`${mode} ${control} ${key} ${d[key]} vs ${t[key]}`);
      assert.ok(Math.abs(d.HR/d.H-probs.hr)<.01,`${mode} HR share ${d.HR/d.H}`);
      assert.ok(d.pitches>3&&d.pitches<4.5,`pitches ${d.pitches}`);
    }
});

test('each pitch follows the count, is fixed by seed and event, and ends with a single result',()=>{
  const ab=make('batting',{bb:.08,hit:.25,hr:.08,double:.2,triple:.02,k:.3});
  let a=ab,b=ab;
  for(let i=0;i<30&&!a.result;i++){a=L.throwLivePitch(a,'seed','ev','fast');b=L.throwLivePitch(b,'seed','ev','fast');assert.deepEqual(a,b);}
  assert.ok(a.result,'the at-bat finished');assert.equal(a.result.pitches,a.pitches.length);
  // 볼카운트 재구성: 볼넷은 4볼, 삼진은 3스트라이크째
  let balls=0,strikes=0;
  for(const [i,p] of a.pitches.entries()){
    const last=i===a.pitches.length-1;
    if(p.call==='ball'){balls++;if(!last)assert.ok(balls<4);}
    else if(p.call==='called'||p.call==='whiff'){strikes++;if(!last)assert.ok(strikes<3);}
    else if(p.call==='foul')strikes=Math.min(2,strikes+1);
    else assert.ok(last,'a ball in play ends the at-bat');
  }
  if(a.result.kind==='BB')assert.equal(balls,4);if(a.result.kind==='SO')assert.equal(strikes,3);
  assert.ok(L.validLiveAtBat(a));assert.throws(()=>L.throwLivePitch(a,'seed','ev','fast'),/끝난/);
  assert.throws(()=>L.throwLivePitch(ab,'seed','ev','F-Z'),/타격/);
  const pitching=make('pitching',{bb:.08,hit:.25,hr:.08,double:.2,triple:.02,k:.3});
  assert.throws(()=>L.throwLivePitch(pitching,'seed','ev','fast'),/투구/);
  const thrown=L.throwLivePitch(pitching,'seed','ev','B-C');assert.equal(thrown.pitches[0].type,'B');assert.equal(thrown.pitches[0].action,'C');
});

test('choices matter: grooving fastballs or only throwing chase pitches is worse than mixing',()=>{
  const probs={bb:.08,hit:.25,hr:.08,double:.2,triple:.02,k:.3},base=make('pitching',probs);
  const run=policy=>{let onBase=0,n=1500;for(let i=0;i<n;i++){let ab=base;while(!ab.result)ab=L.throwLivePitch(ab,'s'+i,'ev',policy(ab));if(!['SO','out'].includes(ab.result.kind))onBase++;}return onBase/n;};
  const mix=ab=>{const t=ab.pitches.at(-1)?.type==='F'?'B':'F';return ab.balls===3?`${t}-Z`:`${t}-E`;};
  const grooved=run(()=>'F-Z'),chase=run(()=>'B-C'),mixed=run(mix);
  assert.ok(grooved>mixed+.04,`grooved ${grooved} vs mixed ${mixed}`);assert.ok(chase>mixed+.15,`chase ${chase} vs mixed ${mixed}`);
});

test('real-time play: the pitch is fixed before it is thrown, and timing and bat position decide the swing',()=>{
  const probs={bb:.08,hit:.27,hr:.08,double:.2,triple:.02,k:.25},ab=make('batting',probs);
  const plan=L.liveNextPitch(ab,'seed','ev');assert.deepEqual(plan,L.liveNextPitch(ab,'seed','ev'));
  assert.ok(plan.flightMs>=600&&plan.flightMs<=1300);
  // 지켜보면 존 안은 스트라이크, 밖은 볼
  const taken=L.swingLivePitch(ab,'seed','ev',{swing:false}).pitches[0];
  assert.equal(taken.call,L.liveIsStrike(plan.x,plan.y)?'called':'ball');assert.equal(taken.x,plan.x);
  // 완전히 빗나간 스윙은 헛스윙, 정타는 헛스윙이 아니다
  assert.equal(L.swingLivePitch(ab,'seed','ev',{swing:true,timing:-400,x:plan.x,y:plan.y}).pitches[0].call,'whiff');
  assert.equal(L.swingLivePitch(ab,'seed','ev',{swing:true,timing:0,x:plan.x+2,y:plan.y}).pitches[0].call,'whiff');
  let contact=0,inplay=0;
  for(let i=0;i<400;i++){const p=L.liveNextPitch(ab,'s'+i,'ev');const r=L.swingLivePitch(ab,'s'+i,'ev',{swing:true,timing:0,x:p.x,y:p.y}).pitches[0];if(r.call!=='whiff')contact++;if(r.call==='inplay')inplay++;}
  assert.equal(contact,400);assert.ok(inplay>250,`perfect swings put the ball in play ${inplay}`);
  assert.throws(()=>L.pitchLiveThrow(ab,'seed','ev',{pitch:0,x:0,y:0}),/투구/);
});

test('real-time pitching: aimed location decides the zone, a far ball is never swung at, the game state saves mid at-bat',()=>{
  const probs={bb:.08,hit:.25,hr:.08,double:.2,triple:.02,k:.3},ab=make('pitching',probs);
  for(let i=0;i<50;i++){const p=L.pitchLiveThrow(ab,'s'+i,'ev',{pitch:1,x:0,y:2.4}).pitches[0];assert.equal(p.swing,false);assert.equal(p.call,'ball');assert.equal(p.name,ab.breaking[0]);}
  assert.equal(L.liveZoneOf(0,0),'M');assert.equal(L.liveZoneOf(.95,0),'E');assert.equal(L.liveZoneOf(0,1.4),'C');
  const corners=[[.95,.9],[-.95,.9],[.9,-.95]];let onBase=0,middle=0;
  for(let i=0;i<600;i++){
    let a=ab,b=ab;while(!a.result){const [x,y]=corners[a.pitches.length%3];a=L.pitchLiveThrow(a,'c'+i,'ev',{pitch:(a.pitches.length%2),x,y});}
    while(!b.result)b=L.pitchLiveThrow(b,'c'+i,'ev',{pitch:0,x:0,y:0});
    if(!['SO','out'].includes(a.result.kind))onBase++;if(!['SO','out'].includes(b.result.kind))middle++;
  }
  assert.ok(middle>onBase+60,`grooving the middle (${middle}) is worse than working corners (${onBase})`);
  const s={seed:'x',careerEvent:{id:'ev',choices:[],liveAtBat:ab}};
  const next=L.playLiveInput(s,{pitch:2,x:.2,y:.9});assert.equal(next.careerEvent.liveAtBat.pitches.length,1);assert.ok(L.validLiveAtBat(next.careerEvent.liveAtBat));
});

// ---- 실제 경기 연결 ----
const cache=new Map();
function gameFixture(position){
  if(!cache.has(position))cache.set(position,e.createGame('live-fixture-'+position,'직접플레이',position));
  const s=structuredClone(cache.get(position)),p=e.getPlayer(s);s.week=6;
  const g=s.calendar.events.find(g=>[g.homeTeamId,g.awayTeamId].includes(p.teamId));s.date=g.date;s.calendar.events=[g];s.calendar.competitions=[];
  for(const k of Object.keys(p.stats))p.stats[k]=90;p.talent={batting:5,pitching:5};p.reputation=e.reputationScore(p);return s;
}
function schedule(s,id){
  for(let seed=0;seed<50000;seed++){
    const probe={...s,rngStates:{...s.rngStates,events:seed},eventLedger:s.eventLedger?structuredClone(s.eventLedger):undefined};
    const planned=system.planEventWeek(probe);
    if(planned?.definitionId===id&&planned.date===s.date){s.rngStates.events=seed;return s;}
  }
  assert.fail(`could not schedule ${id}`);
}

test('a batting or pitching scene opens a live at-bat whose result is exactly what the game records',()=>{
  for(const [position,id,mode] of [['SS','G01','batting'],['SP','G04','pitching']]){
    const s=gameFixture(position),p=e.getPlayer(s);schedule(s,id);
    let paused=e.advanceWeek(s,p.trainingPolicy,p.stance);
    const ab=paused.careerEvent.liveAtBat;assert.ok(ab,'live at-bat attached');assert.equal(ab.mode,mode);assert.equal(ab.gameId,paused.calendar.events[0].id);
    assert.equal(mode==='batting'?ab.batterId:ab.pitcherId,s.playerId);assert.equal(paused.careerEvent.choices.length,2,'the original choices remain for older flows');
    // 화면: 상황판과 선택 버튼, 확률은 보이지 않는다
    const html=renderToStaticMarkup(createElement(Dialog,{event:paused.careerEvent,outcome:null,disabled:false,onChoose:()=>true,onDone:()=>{},onPitch:()=>{}}));
    assert.ok(html.includes('LIVE AT-BAT'));assert.ok(html.includes('스트라이크존'));assert.ok(html.includes(mode==='batting'?'투구 시작':'던질 곳'));assert.ok(!html.includes('%'));
    // 첫 공 뒤 저장·불러오기
    paused=L.playLivePitch(paused,mode==='batting'?'fast':'F-E');
    paused=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(paused))).state;
    assert.equal(paused.careerEvent.liveAtBat.pitches.length,1);
    const action=mode==='batting'?['fast','breaking','protect']:['F-E','B-C','F-Z'];
    for(let i=0;!paused.careerEvent.liveAtBat.result;i++)paused=L.playLivePitch(paused,action[i%3]);
    const result=paused.careerEvent.liveAtBat.result;assert.deepEqual(paused.careerEvent.choices.map(c=>c.id),['live-result']);
    const before=structuredClone(paused.calendar.events[0].boxScore[ab.batterId]?.batting??e.emptyRecord().batting);
    const answered=e.answerCareerEvent(paused,'live-result');assert.equal(answered.careerEvent,null);assert.equal(answered.matchEffect.live.kind,result.kind);
    assert.equal(answered.careerEventHistory.at(-1).message,result.text);
    // 재개: 멈춘 타석이 바로 그 결과로 기록된다
    const resumed=e.advanceWeek(answered,p.trainingPolicy,p.stance);
    const game=resumed.calendar.events[0],bat=game.boxScore[ab.batterId]?.batting,pit=game.boxScore[ab.pitcherId]?.pitching;
    assert.equal(resumed.matchEffect,undefined);assert.ok(bat&&pit);
    const expect={BB:'BB',SO:'SO','1B':'H','2B':'2B','3B':'3B',HR:'HR',out:'AB'}[result.kind];
    assert.ok(bat[expect]>=before[expect]+1,`${result.kind} recorded for the batter`);assert.ok(bat.PA>=before.PA+1);
  }
});

test('a live at-bat result is applied once to the paused plate appearance in a national game',()=>{
  const nt=require('../.test-build/lib/sim/national-tournament.js'),n=require('../.test-build/lib/sim/national-teams.js'),pc=require('../.test-build/lib/sim/pro-career.js');
  const template=pc.acknowledgeCareer(pc.createProfessionalDemo('live-national','대표','SS'));
  for(let k=0;k<40;k++){
    const s=structuredClone(template),year=2028;s.date=`${year}-08-01`;s.calendar.seasonYear=year;s.careerEvent=null;s.careerNotice=null;s.noticeQueue=[];delete s.nationalTeams;
    for(const p of s.players){p.fatigue=0;p.injury=null;p.age=24;p.proContract.status='regular';const r=e.emptyRecord();r.batting.PA=200;r.pitching.outs=150;p.seasonByLevel={first:r,second:e.emptyRecord()};}
    const me=e.getPlayer(s);for(const key of Object.keys(me.stats))me.stats[key]=95;s.seed=`live-national-${k}`;
    const roster=n.nationalRoster(s,p=>p.seasonByLevel.first,'olympics');const entry=n.rememberNational(s,'olympics',roster);entry.participated=true;
    if(!entry.roster.some(r=>r.id===me.id))continue;
    const t=nt.ensureNationalTournament(s,entry);
    for(let i=0;i<40&&!t.finished&&!s.careerEvent;i++){if(!nt.playNationalDay(s))s.date=e.addDays(s.date,1);}
    if(s.careerEvent?.definitionId!=='NT-CLUTCH')continue;
    assert.ok(s.careerEvent.liveAtBat,'national clutch scene is played live');
    let state=s;while(!state.careerEvent.liveAtBat.result)state=L.playLivePitch(state,state.careerEvent.liveAtBat.mode==='batting'?'fast':'F-E');
    const ab=state.careerEvent.liveAtBat,answered=e.answerCareerEvent(state,'live-result');
    const tt=answered.nationalTeams.find(row=>row.kind==='olympics').tournament;assert.equal(tt.effect.live.kind,ab.result.kind);
    return;
  }
  assert.fail('no national clutch scene found');
});
