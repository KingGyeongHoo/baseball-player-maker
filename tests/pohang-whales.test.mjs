import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js');
const outcome=require('../.test-build/lib/sim/draft-outcome.js'),{revealDraftResult}=outcome;
const d=require('../.test-build/lib/sim/draft.js');
const Continuation=require('../.test-build/app/components/career-continuation.js').default;
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const market=require('../.test-build/lib/sim/pro-market.js'),life=require('../.test-build/lib/sim/pro-season.js');
const ph=require('../.test-build/lib/sim/pohang-whales.js'),ids=require('../.test-build/lib/sim/team-ids.js');
const {proRegistrationStatus}=require('../.test-build/lib/sim/pro-registration-status.js');
const save=require('../.test-build/lib/career-save.js');
e.params['pro_events.enabled']=0;e.params['events.focus_chance']=0;

const inPohang=p=>p.teamId>=0&&ids.inClub(p.teamId,ids.POHANG_CLUB)&&p.professional?.employment==='active';
const draftPick=q=>({playerId:q.id,playerName:q.name,teamName:'고교',club:e.draftClubs[0],overall:1,round:1,slot:1,role:q.primaryRole,score:80,ability:60,abilityRank:1,reputation:50,talent:5,fit:60,components:{reputation:60,talent:10,fit:10}});
/** 지명받지 못한 고3. offered면 마지막 지명자와 평가가 같고 기량도 그 이상이라(신고선수·포항 제의 기준 충족), 아니면 기준에 크게 못 미친다 */
function undrafted(seed='pohang-undrafted-user',offered=true){
  const s=e.createGame(seed,'포항선수','SS'),p=e.getPlayer(s);p.grade=3;s.phase='ended';s.date=s.calendar.draftDate;
  const last=s.players.find(q=>q.id!==p.id);last.grade=3;
  if(offered)for(const key of Object.keys(p.stats))p.stats[key]=Math.max(p.stats[key],Math.ceil(e.roleScore(last)));
  if(offered)p.reputation+=(d.draftAssessment(last,s.date)-d.draftAssessment(p,s.date))/e.params['draft.reputation_weight'];
  else{for(const key of Object.keys(p.stats))p.stats[key]=1;p.reputation=0;}
  s.draft=[draftPick(last)];
  return revealDraftResult(s);
}
const pohangTemplate=pc.acknowledgeCareer(pc.continueCareer(undrafted(),'pohang'));
const regularTemplate=pc.acknowledgeCareer(pc.createProfessionalDemo('pohang-regular-world','주포지션','3B'));
function offseason(s){
  s.phase='ended';s.date=`${s.proWorld.year}-11-01`;s.proWorld.stage='summary';s.proWorld.seasonClosed=true;s.careerNotice=undefined;s.noticeQueue=[];s.careerEvent=null;
  return s;
}
const boost=(p,value)=>{for(const key of Object.keys(p.stats))p.stats[key]=value;p.fatigue=0;delete p.injury;};

test('an undrafted high-school player can join the Pohang Whales instead of retiring',()=>{
  const s=structuredClone(pohangTemplate),p=e.getPlayer(s);
  assert.equal(ids.teamClub(p.teamId),ids.POHANG_CLUB);assert.ok([110,210].includes(p.teamId));
  assert.equal(p.professional.contract.club,ids.POHANG_CLUB);assert.equal(p.professional.contract.endYear,s.proWorld.year);
  assert.equal(s.postSchool.pro.entry,'pohang');assert.equal(s.postSchool.pro.club,ids.POHANG_CLUB);
  assert.equal(s.proWorld.goal,'프로 구단 영입 제안');
  assert.equal(e.growthMultiplier(p),1);
  const members=s.players.filter(inPohang);assert.ok(members.length>=45&&members.length<=56,`pohang ${members.length}`);
  assert.ok(s.players.filter(q=>q.teamId===110).length<=30);
  assert.doesNotMatch(proRegistrationStatus(s,p),/1군 등록 심사|1군에 올라가려면/);
  // A drafted player must join the drafting club.
  const drafted=undrafted('pohang-drafted');const q=e.getPlayer(drafted);
  drafted.draft=[draftPick(q)];
  assert.throws(()=>pc.continueCareer(drafted,'pohang'),/지명받은 구단/);
});

test('Pohang keeps a rookie standard: median drafted ability is required after going undrafted or rejecting a pick',()=>{
  const offered=undrafted('pohang-offer-yes');
  assert.ok(outcome.developmentalOffer(offered));assert.equal(outcome.pohangOffer(offered),true);
  const html=renderToStaticMarkup(createElement(Continuation,{state:offered,onChange(){},onRetire(){}}));
  assert.match(html,/신고선수 입단/);assert.match(html,/포항 웨일즈 입단/);
  const missed=undrafted('pohang-offer-no',false);
  assert.equal(outcome.developmentalOffer(missed),null);assert.equal(outcome.pohangOffer(missed),false);
  assert.throws(()=>pc.continueCareer(missed,'pohang'),/입단 제의가 없습니다/);
  const none=renderToStaticMarkup(createElement(Continuation,{state:missed,onChange(){},onRetire(){}}));
  assert.ok(!none.includes('포항 웨일즈'));assert.match(none,/은퇴/);
  // 신고선수 제의를 받아도 기량이 지명 선수 중간 수준에 못 미치면 포항 제의는 없다
  const weak=undrafted('pohang-offer-weak');for(const key of Object.keys(e.getPlayer(weak).stats))e.getPlayer(weak).stats[key]=20;
  assert.ok(weak.draftOutcome.offer);assert.equal(outcome.pohangOffer(weak),false);
  const weakHtml=renderToStaticMarkup(createElement(Continuation,{state:weak,onChange(){},onRetire(){}}));
  assert.match(weakHtml,/신고선수 입단/);assert.ok(!weakHtml.includes('포항 웨일즈'));
  // 지명 거부도 마찬가지다: 지명 선수 중간 이상이면 포항을 고를 수 있고, 아래면 신고선수 제안만 남는다
  const low=undrafted('pohang-rejected-low'),lp=e.getPlayer(low),others=low.players.filter(q=>q.id!==lp.id).slice(0,2);
  for(const q of others)for(const key of Object.keys(q.stats))q.stats[key]=70;for(const key of Object.keys(lp.stats))lp.stats[key]=60;
  low.draft=[lp,...others].map(draftPick);const lowRejected=outcome.rejectDraftPick(low);
  assert.equal(outcome.rejectedDraftOffers(lowRejected).length,3);assert.equal(outcome.pohangOffer(lowRejected),false);
  assert.throws(()=>pc.continueCareer(lowRejected,'pohang'),/입단 제의가 없습니다/);
  // 지명 구단 신인으로 남지 않는다
  const source=undrafted('pohang-rejected');source.draft=[draftPick(e.getPlayer(source))];
  const rejected=outcome.rejectDraftPick(source);assert.equal(outcome.pohangOffer(rejected),true);
  const joined=pc.continueCareer(rejected,'pohang'),p=e.getPlayer(joined);
  assert.equal(ids.teamClub(p.teamId),ids.POHANG_CLUB);assert.equal(joined.players.filter(q=>q.id===p.id).length,1);
});

test('Pohang signs released free agents and keeps a 45-55 roster with positional coverage',()=>{
  const s=offseason(structuredClone(regularTemplate)),year=s.proWorld.year+1;
  const released=s.players.filter(p=>p.id!==s.playerId&&(p.teamId===12||p.teamId===13)&&p.professional?.contract).slice(0,12);
  for(const p of released){boost(p,64);p.age=24;market.releasePlayer(s,p,'테스트 방출',year);}
  // Strong released players usually wait for a pro club or retire instead of choosing Pohang.
  assert.ok(ph.pohangAcceptChance(released[0])>ph.pohangAcceptChance({...released[0],stats:Object.fromEntries(Object.keys(released[0].stats).map(k=>[k,90]))}));
  assert.ok(released.every(p=>p.professional.employment==='freeAgent'));
  ph.renewPohangRoster(s,year);
  const members=s.players.filter(inPohang);
  assert.ok(members.length>=45&&members.length<=55,`pohang ${members.length}`);
  const joined=released.filter(p=>inPohang(p));
  assert.ok(joined.length>=2&&joined.length<=6,`joined ${joined.length}`);
  for(const p of joined){
    const c=p.professional.contract;assert.equal(c.club,ids.POHANG_CLUB);assert.equal(c.startYear,year);assert.equal(c.endYear,year);assert.ok(c.salary<=50_000_000);
    assert.match(p.professional.movements.at(-1).reason,/무소속/);
  }
  for(const [pos,n] of Object.entries({C:3,SS:2,CF:2,SP:8,RP:9}))assert.ok(members.filter(p=>p.position===pos).length>=n,pos);
  assert.ok(members.every(p=>p.professional.contract?.endYear>=year));
  assert.equal(s.proWorld.farmClub.log.find(r=>r.year===year).joined.freeAgent,joined.length);
});

test('Pohang offers contracts to a few undrafted high-school graduates after the rookie draft',()=>{
  const s=offseason(structuredClone(regularTemplate)),year=s.proWorld.year+1;
  const before=s.players.filter(inPohang).length;
  life.addRookieClass(s,year);
  const rookies=s.players.filter(p=>inPohang(p)&&p.professional.movements.some(m=>/미지명/.test(m.reason)));
  assert.ok(rookies.length>=3&&rookies.length<=6,`undrafted ${rookies.length}`);
  assert.equal(s.players.filter(inPohang).length,before+rookies.length);
  for(const p of rookies){assert.equal(p.professional.contract.club,ids.POHANG_CLUB);assert.equal(p.professional.contract.startYear,year);assert.ok([210,310].includes(p.teamId));assert.equal(p.age,19);}
  const draft=s.proWorld.seasons.at(-1)?.draft??[];assert.ok(rookies.every(p=>!draft.some(d=>d.playerId===p.id)));
});

test('pro-club offer slots follow a rare, heavy-tailed distribution',()=>{
  const counts=[0,0,0,0,0];let total=0,longestDry=0,dry=0;
  for(let year=2000;year<6000;year++){const n=ph.pohangOfferSlots('mc-seed',year);counts[n]++;total+=n;dry=n?0:dry+1;longestDry=Math.max(longestDry,dry);}
  const share=counts.map(n=>n/4000);
  assert.ok(share[0]>.4&&share[0]<.52,`P0 ${share[0]}`);assert.ok(share[1]>.28&&share[1]<.4);
  assert.ok(share[3]+share[4]>.03&&share[3]+share[4]<.11);
  assert.ok(total/4000>.7&&total/4000<.95,`mean ${total/4000}`);assert.ok(longestDry>=5);
});

test('qualified Pohang NPCs move to pro clubs with a starting level; nobody moves without merit',()=>{
  const s=offseason(structuredClone(pohangTemplate)),year=s.proWorld.year+1;
  // Weak Pohang roster: no offers even in a year with open slots.
  for(const p of s.players.filter(inPohang))if(p.id!==s.playerId)boost(p,40);
  boost(e.getPlayer(s),40);
  const weak=structuredClone(s);ph.reviewPohangScouting(weak,year);
  assert.equal(weak.proWorld.farmClub.log.find(r=>r.year===year).proSignings.length,0);
  // Find a year with offer slots and make two NPCs outstanding.
  let target=year;while(ph.pohangOfferSlots(s.seed,target)<2)target++;
  s.proWorld.year=target-1;
  const stars=s.players.filter(p=>p.teamId===110&&p.id!==s.playerId&&p.proContract?.status!=='developmental').slice(0,2);
  for(const p of stars){boost(p,92);p.age=25;}
  ph.reviewPohangScouting(s,target);
  const signed=s.proWorld.farmClub.log.find(r=>r.year===target).proSignings;
  assert.ok(signed.length>=1&&signed.length<=4,`signed ${signed.length}`);
  for(const row of signed){const p=s.players.find(q=>q.id===row.playerId);
    assert.ok(ids.hasFirstTeam(row.club));assert.equal(p.professional.contract.club,row.club);assert.equal(ids.teamClub(p.teamId),row.club);
    assert.equal(row.level==='first',ids.isFirstTeam(p.teamId));assert.ok(s.proWorld.news.some(n=>n.text.includes(p.name)&&n.text.includes('포항 웨일즈')));}
  // Idempotent within one offseason.
  ph.reviewPohangScouting(s,target);assert.equal(s.proWorld.farmClub.log.find(r=>r.year===target).proSignings.length,signed.length);
});

test('the user on Pohang sees pro-club offers with a starting level and can accept or renew',()=>{
  const s=offseason(structuredClone(pohangTemplate)),year=s.proWorld.year+1,p=e.getPlayer(s);
  boost(p,95);p.age=21;
  ph.reviewPohangScouting(s,year);
  market.openContractMarket(s);
  const offers=s.proWorld.market.offers;
  const scout=offers.filter(o=>o.pohang==='scout'),renewal=offers.find(o=>o.pohang==='renewal');
  assert.ok(scout.length>=1,'scout offer');assert.ok(renewal,'pohang renewal');assert.equal(renewal.club,ids.POHANG_CLUB);
  // FA처럼 여러 구단이 경쟁한다: 구단마다 FA 플랜이 있고 다년 계약도 가능하며 재협상할 수 있다
  assert.ok(scout.length>=2&&scout.length<=3,`bidders ${scout.length}`);assert.equal(new Set(scout.map(o=>o.club)).size,scout.length);
  assert.ok(scout.every(o=>ids.hasFirstTeam(o.club)&&['first','second'].includes(o.startingLevel)&&o.kind==='fa'&&o.faTerms&&o.years>=1&&o.years<=3&&!o.negotiated));
  const moved=life.actOnProCareer(s,{type:'accept',id:scout[0].id}),q=e.getPlayer(moved);
  assert.equal(q.professional.contract.club,scout[0].club);assert.equal(ids.teamClub(q.teamId),scout[0].club);assert.equal(moved.postSchool.pro.club,scout[0].club);
  assert.equal(q.professional.contract.endYear,year+scout[0].years-1);
  assert.ok(moved.proWorld.farmClub.log.find(r=>r.year===year).proSignings.some(r=>r.playerId===q.id));
  // 이동 기록은 FA 이적이지만 FA 자격을 쓴 계약은 아니다(재FA 기간 없음, N차 FA에 세지 않음)
  assert.equal(q.professional.movements.at(-1).kind,'FA 이적');assert.equal(q.professional.lastFaTerm,undefined);assert.notEqual(q.professional.contract.source,'fa');
  const stayed=life.actOnProCareer(s,{type:'accept',id:renewal.id}),r=e.getPlayer(stayed);
  assert.equal(r.professional.contract.club,ids.POHANG_CLUB);assert.equal(r.professional.contract.endYear,year);assert.ok(life.canEnterNextProCamp(stayed));
  assert.throws(()=>market.careerRequest(structuredClone(s),'trade'),/트레이드/);
  const back=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(stayed,true)));
  assert.equal(back.state.proWorld.farmClub.scouting.year,year);
});

test('the first KBO club after Pohang completes the namesake bonus once, also in saves made before the rule',()=>{
  const s=offseason(structuredClone(pohangTemplate)),year=s.proWorld.year+1,p=e.getPlayer(s);boost(p,95);p.age=21;
  ph.reviewPohangScouting(s,year);market.openContractMarket(s);
  const scout=s.proWorld.market.offers.filter(o=>o.pohang==='scout'),renewal=s.proWorld.market.offers.find(o=>o.pohang==='renewal'),club=scout[0].club;
  const mark=(q,clubs)=>{q.namesake={kind:'star',own:true,samePosition:true,multiplier:1.35,clubs};q.stats.bq=54;q.professional.peak.bq=54;};
  mark(p,[club]);
  const stayed=e.getPlayer(life.actOnProCareer(s,{type:'accept',id:renewal.id}));assert.equal(stayed.stats.bq,54);assert.equal(stayed.namesake.joinedClub,undefined);
  const moved=life.actOnProCareer(s,{type:'accept',id:scout[0].id}),q=e.getPlayer(moved);
  assert.ok(Math.abs(q.stats.bq-60)<1e-9,`${q.stats.bq}`);assert.equal(q.namesake.multiplier,1.5);assert.equal(q.namesake.joinedClub,club);assert.ok(Math.abs(q.professional.peak.bq-60)<1e-9);
  assert.ok([moved.careerNotice,...moved.noticeQueue??[]].some(row=>row?.message.includes('구단까지 같아 동명이인 능력치 보너스가 1.5배로')));
  // 규칙이 생기기 전에 옮긴 저장: 불러올 때 한 번만 채운다
  const reload=state=>save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(state,true))).state,old=structuredClone(moved);mark(e.getPlayer(old),[club]);
  const once=reload(old),twice=reload(once);
  for(const state of [once,twice]){const r=e.getPlayer(state);assert.ok(Math.abs(r.stats.bq-60)<1e-9,`${r.stats.bq}`);assert.equal(r.namesake.joinedClub,club);}
  // 처음 들어간 KBO 구단이 다르면 나중에 같은 구단으로 옮겨도 주지 않는다
  const other=(club+1)%10,late=structuredClone(moved),r=e.getPlayer(late);mark(r,[other]);r.professional.service.push({club:other,from:year,to:year});
  assert.equal(e.getPlayer(reload(late)).stats.bq,54);
});
test('pro clubs bid for a Pohang player only when he is a first-team starter for that club',()=>{
  const winter=(strongClubs)=>{
    const s=offseason(structuredClone(pohangTemplate)),year=s.proWorld.year+1,p=e.getPlayer(s);boost(p,95);p.age=21;
    for(const q of s.players)if(q.id!==p.id&&strongClubs.includes(q.teamId)&&q.position===p.position)boost(q,99);
    ph.reviewPohangScouting(s,year);return {s,p,scout:s.proWorld.farmClub.scouting.offers};
  };
  const all=structuredClone(pohangTemplate).proWorld.clubs.map(c=>c.id).filter(ids.hasFirstTeam);
  // 모든 구단 1군 같은 포지션 주전이 더 강하면 제안이 없다
  const none=winter(all);assert.equal(none.scout.length,0);
  // 한 구단만 주전급 기준 아래면 그 구단만 제안하고, 1군에서 시작한다
  const open=all[0],one=winter(all.filter(c=>c!==open));
  assert.ok(one.scout.length>=1);assert.ok(one.scout.every(o=>o.club===open&&o.startingLevel==='first'),JSON.stringify(one.scout.map(o=>[o.club,o.startingLevel])));
  assert.ok(ph.meetsFirstTeamStarterBar(one.s,open,one.p));assert.ok(!ph.meetsFirstTeamStarterBar(one.s,all[1],one.p));
});

test('Pohang renews a user who holds the roster standard and releases one who does not, without re-offering that winter',()=>{
  const winter=(ability,age=21)=>{const s=offseason(structuredClone(pohangTemplate)),p=e.getPlayer(s);boost(p,ability);p.age=age;market.openContractMarket(s);return {s,p,offers:s.proWorld.market.offers};};
  const kept=winter(60);assert.ok(kept.offers.some(o=>o.pohang==='renewal'));assert.equal(kept.p.professional.employment,'active');
  const cut=winter(30);assert.equal(cut.p.professional.employment,'freeAgent');assert.equal(cut.s.proWorld.market.kind,'released');
  assert.ok(!cut.offers.some(o=>o.club===ids.POHANG_CLUB));
  assert.ok([cut.s.careerNotice,...(cut.s.noticeQueue??[])].some(n=>n?.title==='포항 웨일즈와 재계약하지 못했습니다'));
  // 기량을 회복해도 같은 겨울에는 다시 제의하지 않는다
  boost(cut.p,90);assert.equal(ph.pohangOffer(cut.s,cut.p,cut.s.proWorld.year+1,'join'),null);
  // NPC와 같은 노장 정리 기준
  assert.equal(winter(61,34).p.professional.employment,'freeAgent');
  // 이미 제시한 재계약은 시장이 갱신돼도 유지한다
  boost(kept.p,30);market.refreshOffers(kept.s);assert.ok(kept.s.proWorld.market.offers.some(o=>o.pohang==='renewal'));
});
test('a user serving with Mungyeong sees the Mungyeong roster instead of the parent club',()=>{
  const Roster=require('../.test-build/app/components/player-roster.js').default;
  const s=structuredClone(regularTemplate),p=e.getPlayer(s),parent=s.postSchool.pro.club;
  p.teamId=111;p.military={...p.military,status:'serving',kind:'sangmu',club:parent};s.postSchool.pro.level='second';
  s.players.find(q=>q.teamId===111&&q.id!==p.id&&!e.isPitcher(q.primaryRole)).name='상무동료';
  s.players.find(q=>q.teamId===ids.secondTeamOf(parent)&&!e.isPitcher(q.primaryRole)).name='원소속동료';
  const html=renderToStaticMarkup(createElement(Roster,{state:s,onSelect(){}}));
  assert.match(html,/상무동료/);assert.ok(!html.includes('원소속동료'));
  assert.ok(!/>1군<\/button>/.test(html)&&!html.includes('육성선수</button>'));assert.match(html,/>2군<\/button>/);
});

function releasedUser(ability,change=()=>{}){
  const s=offseason(structuredClone(regularTemplate)),year=s.proWorld.year+1,p=e.getPlayer(s);
  boost(p,ability);p.age=29;change(s,p,year);
  market.releasePlayer(s,p,'테스트 방출',year);
  // 다른 구단이 제안하지 못하는 상황을 만든다
  for(const club of s.proWorld.clubs)club.budget=0;
  delete s.proWorld.market;market.openContractMarket(s);
  return {s,p,year};
}
test('a released user below the Pohang roster standard gets no Pohang offer',()=>{
  const join=({s})=>s.proWorld.market.offers.find(o=>o.pohang==='join');
  assert.equal(join(releasedUser(30)),undefined,'too weak');
  assert.ok(join(releasedUser(60)),'good enough');
  // 포항 2군 수준이 오르면 같은 기량으로는 못 간다
  const raise=s=>{for(const q of s.players.filter(q=>q.teamId===110))for(const key of Object.keys(q.stats))q.stats[key]=70;};
  assert.equal(join(releasedUser(60,raise)),undefined,'standard follows the roster');
  // 더 나은 무소속 선수가 시장에 많으면 밀린다
  const rivals=(count,level)=>s=>{for(const q of s.players.filter(q=>ids.isSecondTeam(q.teamId)&&ids.hasFirstTeam(ids.teamClub(q.teamId))&&q.id!==s.playerId).slice(0,count)){q.teamId=-1;q.professional.employment='freeAgent';q.professional.contract=null;q.age=28;boost(q,level);}};
  assert.equal(join(releasedUser(60,rivals(12,70))),undefined,'better free agents');assert.ok(join(releasedUser(60,rivals(12,57))),'ahead of the market');
  // 같은 포지션이 꽉 차 있으면 최약체보다 8점 이상 나아야 한다
  const crowd=level=>(s,p)=>{const rest=s.players.filter(q=>inPohang(q)&&q.position!==p.position).slice(0,3);for(const q of [...rest,...s.players.filter(q=>inPohang(q)&&q.position===p.position)]){q.position=p.position;for(const key of Object.keys(q.stats))q.stats[key]=level;}};
  assert.equal(join(releasedUser(60,crowd(55))),undefined,'no room');assert.ok(join(releasedUser(64,crowd(55))),'clearly better than the weakest');
});
test('a released user who fits the roster receives a one-year Pohang offer',()=>{
  const {s}=releasedUser(60);
  const offer=s.proWorld.market.offers.find(o=>o.pohang==='join');
  assert.ok(offer,'pohang join offer');assert.equal(offer.years,1);assert.ok(offer.salary<=50_000_000);
  const next=life.actOnProCareer(s,{type:'accept',id:offer.id}),q=e.getPlayer(next);
  assert.equal(q.professional.contract.club,ids.POHANG_CLUB);assert.ok(inPohang(q));assert.equal(next.postSchool.pro.club,ids.POHANG_CLUB);
});

test('Pohang never trades and never takes part in NPC free-agent bidding',()=>{
  const s=offseason(structuredClone(pohangTemplate)),year=s.proWorld.year+1;
  const npc=s.players.find(p=>p.teamId===110&&p.id!==s.playerId);npc.professional.contract.endYear=year;
  assert.equal(market.tradePlayer(s,npc),false);
  const free=s.players.find(p=>p.teamId===12&&p.professional?.contract);boost(free,85);market.releasePlayer(s,free,'테스트',year);
  life.settleNPCFreeAgents(s,year);
  assert.notEqual(free.professional.contract?.club,ids.POHANG_CLUB);
});
