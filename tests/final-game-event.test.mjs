import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js');
const {openFinalGameEvent}=require('../.test-build/lib/sim/final-game-event.js'),save=require('../.test-build/lib/career-save.js');
const template=e.createGame('final-game-event','결승선수','SS');
function fixture(){
 const s=structuredClone(template),p=e.getPlayer(s);s.careerEvent=null;s.careerNotice=null;s.noticeQueue=[];p.fatigue=0;p.injury=null;p.forcedRest=false;p.throws='R';
 for(const key of Object.keys(p.stats))p.stats[key]=80;
 const competition={id:'test-cup',name:'청룡기',kind:'tournament',startDate:s.date,endDate:s.date,entryRule:'test',participantTeamIds:[0,1,2,3,4,5,6,7],initialized:true,round:3,roundDates:[s.date,s.date,s.date],byes:[],championTeamId:null};
 const game={id:'test-cup-final',date:s.date,homeTeamId:p.teamId,awayTeamId:p.teamId===0?1:0,competitionId:competition.id,rulesetId:'test',round:3,status:'scheduled',score:[0,0],innings:[[],[]],lineup:[],boxScore:{}};
 s.calendar.events=[game];s.calendar.competitions=[competition];return {s,p,game,rosters:[game.homeTeamId,game.awayTeamId].map(team=>s.players.filter(p=>p.teamId===team))};
}
test('high-school finals always open one baseball choice before play and resume identically after saving',()=>{
 const {s,p,game,rosters}=fixture(),rng={...s.rngStates},stance={...p.stance};
 assert.equal(e.simulateGame(s,game,rosters),false);assert.equal(s.careerEvent.definitionId,'FINAL-GAME');assert.match(s.careerEvent.title,/청룡기 결승/);
 assert.equal(game.status,'scheduled');assert.equal(s.matchProgress,undefined);assert.deepEqual(game.boxScore,{});assert.deepEqual(s.rngStates,rng);
 const loaded=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state;
 let reference;
 for(const initial of [s,loaded]){
  const next=e.answerCareerEvent(initial,initial.careerEvent.choices[0].id),g=next.calendar.events[0],rows=rosters.map(side=>side.map(p=>next.players.find(row=>row.id===p.id)));
  assert.equal(g.finalFocus.field,'batting');assert.equal(g.finalFocus.playerId,p.id);assert.equal(g.finalFocus.effect.bb,.015);
  assert.equal(e.simulateGame(next,g,rows),true);assert.equal(g.status,'completed');assert.equal(next.careerEvent,null);assert.equal(next.careerEventHistory.filter(row=>row.definitionId==='FINAL-GAME').length,1);
  assert.ok(g.boxScore[p.id].batting.PA>0);assert.deepEqual(e.getPlayer(next).stance,stance);
  if(initial===s)reference=structuredClone(g);else assert.deepEqual(g,reference);
 }
});
test('the choice result names hits for a batter and hits allowed for a pitcher in finals and national games',()=>{
 const Dialog=require('../.test-build/app/components/career-event-dialog.js').default,show=outcome=>renderToStaticMarkup(createElement(Dialog,{event:null,outcome,disabled:false,onChoose(){},onDone(){}}));
 for(const [role,index,shown,hidden] of [['야수',0,['볼넷 <b>','홈런 <b>','결승전의 모든 타석에 적용'],['피홈런','볼넷 허용','상대 타자']],['야수',1,['홈런 <b>','삼진 <b>'],['피홈런','탈삼진']],['선발',0,['탈삼진 <b>','피안타 <b>','결승전에서 상대하는 모든 타자에 적용'],['모든 타석']],['선발',1,['피안타 <b>','볼넷 허용 <b>'],['모든 타석']]]){
  const {s,p,game,rosters}=fixture();if(role==='선발'){p.primaryRole='선발';p.position='SP';}
  assert.equal(openFinalGameEvent(s,game,rosters),true);const next=e.answerCareerEvent(s,s.careerEvent.choices[index].id),html=show(next.careerEventHistory.at(-1));
  for(const text of shown)assert.ok(html.includes(text),`${role} ${index}: ${text}`);for(const text of hidden)assert.ok(!html.includes(text),`${role} ${index}: ${text} 표시됨`);
 }
 const base={id:'x',kind:'game',title:'',date:'2027-07-01',choice:'',stats:{},reputation:0,fatigue:0,definitionId:'NT-CLUTCH',message:'',awakened:[]};
 const batter=show({...base,choiceId:'power',match:{hr:.015,k:.01}}),pitcher=show({...base,choiceId:'careful',match:{hit:-.008,bb:.015}});
 assert.ok(batter.includes('이번 타석에 적용')&&!batter.includes('피홈런'));assert.ok(pitcher.includes('이번 상대 타자에 적용')&&pitcher.includes('피안타'));
});
test('semifinals, bronze games and other countries never trigger the guaranteed final choice',()=>{
 const {s,game,rosters}=fixture();game.round=2;assert.equal(openFinalGameEvent(s,game,rosters),false);
 game.national={stage:'medals',group:1,knockout:true,youth:false};assert.equal(openFinalGameEvent(s,game,rosters),false);
 game.national.group=0;const observer={...s,playerId:'national-observer'};assert.equal(openFinalGameEvent(observer,game,rosters),false);
 assert.equal(openFinalGameEvent(s,game,rosters),true);assert.equal(s.careerEvent.definitionId,'FINAL-GAME');assert.equal(game.national.eventOpened,true);
 s.careerEvent=null;assert.equal(openFinalGameEvent(s,game,rosters),false);
});
