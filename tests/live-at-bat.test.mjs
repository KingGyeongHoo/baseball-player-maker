import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const e=require('../.test-build/lib/sim/engine.js');
const system=require('../.test-build/lib/sim/event-system.js');
const L=require('../.test-build/lib/sim/live-at-bat.js');
const P=require('../.test-build/lib/sim/live-physics.js');
const save=require('../.test-build/lib/career-save.js');
const Dialog=require('../.test-build/app/components/career-event.js').default;

const scene={gameId:'g',inning:8,battingSide:0,outs:1,score:[2,3],batting:true,bases:['주자',null,null],batterName:'타자',pitcherName:'투수'};
const probs={bb:.08,hit:.27,hr:.08,double:.2,triple:.02,k:.25};
const make=(mode,over={})=>L.createLiveAtBat({seed:'live',scene,mode,gameId:'g',batterId:'b',pitcherId:'p',batterName:'타자',pitcherName:'투수',contact:60,power:60,speed:50,defense:50,control:60,velocity:65,movement:55,probs,...over});
const rng=seed=>()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
const gauss=r=>Math.sqrt(-2*Math.log(Math.max(1e-9,r())))*Math.cos(2*Math.PI*r());
const onBase=kind=>!['SO','out'].includes(kind);

test('batted balls fly, bounce, clear the wall and turn foul like real ones',()=>{
  const fly=(ev,la,spray=0)=>P.flyBall({ev,la,spray});
  const deep=fly(170,28);assert.ok(deep.landing.distance>118&&deep.landing.distance<145,`${deep.landing.distance}`);assert.ok(deep.landing.t>4&&deep.landing.t<6.5);
  assert.ok(fly(150,28).landing.distance<deep.landing.distance);assert.ok(fly(140,-5).landing.distance<12,'a grounder bounces near the plate');
  // 같은 타구도 가운데 담장은 멀고 폴대 쪽은 가깝다
  assert.equal(fly(156,28,0).homeRun,false);assert.equal(fly(156,28,43).homeRun,true);assert.equal(fly(170,28,60).homeRun,false);
  const play=(ev,la,spray,o={})=>P.resolveBattedBall({ev,la,spray},{bats:'R',speed:50,defense:50,...o});
  assert.equal(play(170,30,20).kind,'HR');assert.equal(play(130,40,0).fielder,'중견수');assert.equal(play(130,40,0).kind,'out');
  assert.equal(play(140,-4,-14).kind,'out');assert.equal(play(140,-4,-14).fielder,'유격수');assert.equal(play(170,28,70).kind,'foul');
  assert.deepEqual(play(150,14,8),play(150,14,8),'the replay and the ruling use the same play');
  // 실제에 가까운 타구 분포에서 안타 비율
  const r=rng(11),n=2500,c={};for(let i=0;i<n;i++){const la=12+gauss(r)*22,k=play(Math.max(60,140+gauss(r)*18-Math.abs(la-14)*.35),la,Math.max(-44,Math.min(44,gauss(r)*26))).kind;c[k]=(c[k]??0)+1;}
  assert.ok(c.out/n>.55&&c.out/n<.74,`outs ${c.out/n}`);assert.ok(c['1B']/n>.17&&c['1B']/n<.31);assert.ok(c['2B']/n>.03&&c['2B']/n<.12);assert.ok(c['3B']/n<.03);
});

test('pitches start at the hand and end exactly where the call is made',()=>{
  for(const throws of ['R','L'])for(const name of Object.keys(P.pitchShapes)){
    const path=P.pitchPath(name,throws,.5,-.4),end=P.pitchPosition(path,1),world=P.zoneToWorld(.5,-.4);
    for(let i=0;i<3;i++)assert.ok(Math.abs(end[i]-world[i])<1e-9);
    assert.equal(Math.sign(P.pitchPosition(path,0)[0]),throws==='R'?-1:1);
  }
  const drop=name=>{const p=P.pitchPath(name,'R',0,0);return P.pitchPosition(p,.5)[1]-(p.start[1]+p.end[1])/2;};
  assert.ok(drop('커브')>drop('직구'),'a curve drops more');
});

test('swings: timing and bat position decide contact, ability and swing type change the reach',()=>{
  const ab=make('batting'),plan=L.liveNextPitch(ab,'seed','ev');assert.deepEqual(plan,L.liveNextPitch(ab,'seed','ev'));
  const swing=(over,k='seed')=>{const p=L.liveNextPitch(ab,k,'ev');return L.swingLivePitch(ab,k,'ev',{swing:true,type:'normal',timing:0,x:p.x,y:p.y,...over}).pitches[0];};
  const taken=L.swingLivePitch(ab,'seed','ev',{swing:false}).pitches[0];assert.equal(taken.call,L.liveIsStrike(plan.x,plan.y)?'called':'ball');
  assert.equal(swing({timing:-400}).call,'whiff');assert.equal(swing({x:plan.x+2.5}).call,'whiff');
  let contact=0,early=0,late=0,n=0;for(let i=0;i<200;i++){const k='s'+i;if(swing({},k).call!=='whiff')contact++;const a=swing({timing:-45},k).batted,b=swing({timing:45},k).batted;if(a&&b){early+=a.spray;late+=b.spray;n++;}}
  assert.equal(contact,200,'a perfect swing always makes contact');assert.ok(early/n<late/n-20,'a right-handed batter pulls early swings to the left');
  const strong=P.batReach({contact:90,power:60},'normal'),weak=P.batReach({contact:30,power:60},'normal'),power=P.batReach({contact:90,power:60},'power');
  assert.ok(strong.rx>weak.rx&&strong.window>weak.window&&power.rx<strong.rx);assert.ok(P.maxExitVelo({contact:60,power:60},'power')>P.maxExitVelo({contact:60,power:60},'normal'));
  assert.throws(()=>L.pitchLiveThrow(ab,'seed','ev',{pitch:0,x:0,y:0,release:0}),/투구/);
});

test('playing well beats playing badly on both sides, close to the engine odds for an average player',()=>{
  const n=700,rate=(mode,policy)=>{const base=make(mode),r=rng(5);let good=0;for(let i=0;i<n;i++){let ab=base;while(!ab.result)ab=L.playLiveMove(ab,'q'+i,'ev',policy(ab,'q'+i,r));if(onBase(ab.result.kind))good++;}return good/n;};
  const spots=[[.85,.8],[-.85,.8],[.9,-.5],[0,1.25]],corners=(ab,_,r)=>{const [x,y]=ab.balls===3?[.5,.5]:spots[Math.floor(r()*4)];return {pitch:Math.floor(r()*4),x,y,release:Math.max(-1,Math.min(1,gauss(r)*.2))};};
  const worked=rate('pitching',corners),grooved=rate('pitching',(ab,_,r)=>({pitch:0,x:0,y:0,release:gauss(r)*.2})),wild=rate('pitching',()=>({pitch:1,x:.3,y:1.5,release:1}));
  assert.ok(worked>.18&&worked<.36,`working the corners ${worked}`);assert.ok(grooved>worked+.07,`grooved ${grooved} vs ${worked}`);assert.ok(wild>worked+.1,`wild ${wild} vs ${worked}`);
  const batter=(t,s,eye)=>(ab,k,r)=>{const p=L.liveNextPitch(ab,k,'ev'),strike=L.liveIsStrike(p.x,p.y);return (r()<eye?strike:!strike)?{swing:true,type:'normal',timing:gauss(r)*t,x:p.x+gauss(r)*s,y:p.y+gauss(r)*s}:{swing:false};};
  const sharp=rate('batting',batter(30,.16,.88)),poor=rate('batting',batter(75,.36,.6));assert.ok(sharp>poor+.1,`sharp ${sharp} vs poor ${poor}`);assert.ok(poor>.12&&sharp<.6);
});

test('the count, the result and the release follow the rules',()=>{
  const strike=make('pitching');let ab=strike;
  for(let i=0;i<60&&!ab.result;i++)ab=L.pitchLiveThrow(ab,'seed','ev',{pitch:i%4,x:.8,y:.7,release:0});
  assert.ok(ab.result);assert.equal(ab.result.pitches,ab.pitches.length);assert.ok(L.validLiveAtBat(ab));assert.throws(()=>L.pitchLiveThrow(ab,'seed','ev',{pitch:0,x:0,y:0,release:0}),/끝난/);
  assert.throws(()=>L.pitchLiveThrow(strike,'seed','ev',{pitch:9,x:0,y:0,release:0}),/구종/);
  let balls=0,strikes=0;for(const [i,p] of ab.pitches.entries()){const last=i===ab.pitches.length-1;if(p.call==='ball')balls++;else if(p.call==='foul')strikes=Math.min(2,strikes+1);else if(p.call!=='inplay')strikes++;if(!last)assert.ok(balls<4&&strikes<3);}
  if(ab.result.kind==='BB')assert.equal(balls,4);if(ab.result.kind==='SO')assert.equal(strikes,3);
  let walk=strike;while(!walk.result)walk=L.pitchLiveThrow(walk,'seed','ev',{pitch:0,x:2.6,y:2.6,release:1});assert.equal(walk.result.kind,'BB');
  // 빨리 놓으면 높게, 늦으면 낮게
  const spot=(release,k)=>L.liveThrowSpot(strike,k,'ev',{pitch:0,x:0,y:0,release}).y;let high=0,low=0;for(let i=0;i<60;i++){high+=spot(-1,'k'+i);low+=spot(1,'k'+i);}assert.ok(high/60<-.6&&low/60>.6);
  assert.ok(L.liveScatter(90)<L.liveScatter(40));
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
    const moves=mode==='batting'?[{swing:false},{swing:true,type:'normal',timing:0,x:0,y:.1}]:[{pitch:0,x:2.6,y:2.6,release:0},{pitch:1,x:.6,y:.6,release:.1}];
    let paused=e.advanceWeek(s,p.trainingPolicy,p.stance);
    const ab=paused.careerEvent.liveAtBat;assert.ok(ab,'live at-bat attached');assert.equal(ab.mode,mode);assert.equal(ab.gameId,paused.calendar.events[0].id);
    assert.equal(mode==='batting'?ab.batterId:ab.pitcherId,s.playerId);assert.equal(paused.careerEvent.choices.length,2,'the original choices remain for older flows');
    // 화면: 상황판과 선택 버튼, 확률은 보이지 않는다
    const html=renderToStaticMarkup(createElement(Dialog,{event:paused.careerEvent,outcome:null,disabled:false,onChoose:()=>true,onDone:()=>{},onPitch:()=>{},onSkipLive:()=>{}}));
    assert.ok(html.includes('LIVE AT-BAT'));assert.ok(html.includes('<canvas'));assert.ok(html.includes(mode==='batting'?'나의 타석':'나의 등판'));assert.ok(!html.includes('%'));
    assert.ok(html.includes('선택지로 진행'));
    // 직접 하지 않으면 원래 선택지 이벤트로 돌아간다
    const skipped=L.skipLiveAtBat(paused);assert.equal(skipped.careerEvent.liveAtBat,undefined);assert.equal(skipped.careerEvent.choices.length,2);assert.equal(e.answerCareerEvent(skipped,skipped.careerEvent.choices[0].id).careerEvent,null);
    // 첫 공 뒤 저장·불러오기
    paused=L.playLiveInput(paused,moves[0]);assert.throws(()=>L.skipLiveAtBat(paused),/끝까지/);
    paused=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(paused))).state;
    assert.equal(paused.careerEvent.liveAtBat.pitches.length,1);
    for(let i=1;!paused.careerEvent.liveAtBat.result;i++)paused=L.playLiveInput(paused,moves[i%moves.length]);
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
    let state=s;while(!state.careerEvent.liveAtBat.result)state=L.playLiveInput(state,state.careerEvent.liveAtBat.mode==='batting'?{swing:false}:{pitch:0,x:0,y:0,release:0});
    const ab=state.careerEvent.liveAtBat,answered=e.answerCareerEvent(state,'live-result');
    const tt=answered.nationalTeams.find(row=>row.kind==='olympics').tournament;assert.equal(tt.effect.live.kind,ab.result.kind);
    return;
  }
  assert.fail('no national clutch scene found');
});
