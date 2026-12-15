import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js'),n=require('../.test-build/lib/sim/national-teams.js'),nt=require('../.test-build/lib/sim/national-tournament.js');
const result=require('../.test-build/lib/sim/national-result.js');
const Dialog=require('../.test-build/app/components/career-event-dialog.js').default;
const template=pc.acknowledgeCareer(pc.createProfessionalDemo('national-result','대표','SS'));

function finished(kind,year){
  const s=structuredClone(template);s.date=`${year}-${n.nationalRules[kind].month}-01`;s.calendar.seasonYear=year;s.careerEvent=null;s.careerNotice=null;s.noticeQueue=[];delete s.nationalTeams;
  for(const p of s.players){p.fatigue=0;p.lastPitched=null;p.injury=null;p.age=24;p.proContract.status='regular';const r=e.emptyRecord();r.batting.PA=200;r.pitching.outs=150;p.seasonByLevel={first:r,second:e.emptyRecord()};}
  const entry=n.rememberNational(s,kind,n.nationalRoster(s,p=>p.seasonByLevel.first,kind),year);entry.participated=false;entry.settled=true;entry.result='choice-2';
  const t=nt.ensureNationalTournament(s,entry);
  for(let i=0;i<40&&!t.finished;i++){nt.playNationalDay(s);s.date=e.addDays(s.date,1);}
  assert.ok(entry.tournament.finished);
  return {s,entry};
}
const render=(s,entry,outcome=false)=>{
  const event={id:`nt-result:${entry.year}:${entry.kind}`,definitionId:'NT-RESULT',kind:'special',date:s.date,title:`${n.nationalRules[entry.kind].name} 대회 결산`,description:entry.result,choices:[{id:'remember',label:'대회 기록과 수상을 확인하고 복귀한다',outcomes:[]}]};
  const done=outcome?{...event,choice:'remember',stats:{},reputation:0,fatigue:0,message:'실제 경기 성적에 따른 경험과 수상이 커리어에 기록됐다.',awakened:[]}:null;
  return renderToStaticMarkup(createElement(Dialog,{state:s,event:outcome?null:event,outcome:done,disabled:false,onChoose(){return true;},onDone(){}}));
};

test('premier12 result modal shows the podium, MVP and a full best team instead of a one-line summary',()=>{
  const {s,entry}=finished('premier12',2027),t=entry.tournament,podium=result.nationalPodium(entry);
  assert.equal(podium.gold.id,t.champion);assert.equal(podium.bronze.length,1);assert.equal(podium.bronze[0].id,t.bronze);
  assert.notEqual(podium.silver.id,podium.gold.id);assert.notEqual(podium.silver.id,t.bronze);
  const html=render(s,entry);
  assert.match(html,/national-result-modal/);assert.match(html,/NATIONAL TEAM/);
  for(const text of ['1위','2위','3위','대회 MVP','대회 베스트나인',podium.gold.name,podium.silver.name,podium.bronze[0].name,t.awards[0].name])assert.ok(html.includes(text),text);
  for(const label of ['투수','포수','1루수','2루수','3루수','유격수','좌익수','중견수','우익수','지명타자'])assert.ok(html.includes(`>${label}<`),label);
  // 수상은 MVP와 베스트나인만: 최우수 투수·타자, 중계·마무리 베스트팀은 뽑지도 보여주지도 않는다
  assert.deepEqual(t.awards.map(a=>a.title).filter(title=>!title.startsWith('베스트팀 ')),['MVP']);
  assert.ok(t.awards.filter(a=>a.title.startsWith('베스트팀 ')).every(a=>!['RP','CP'].includes(a.title.slice(5))));
  for(const text of ['최우수 투수','최우수 타자','>중계<','>마무리<'])assert.ok(!html.includes(text),text);
  assert.equal((html.match(/<button/g)??[]).length,1);assert.match(html,/>확인<\/b>/);
  assert.match(render(s,entry,true),/대회 베스트나인/);
});

test('WBC has no bronze game, so both semifinal losers share third place',()=>{
  const {s,entry}=finished('wbc',2030),podium=result.nationalPodium(entry);
  assert.equal(podium.shared,true);assert.equal(podium.bronze.length,2);
  assert.ok(podium.bronze.every(team=>team.id!==podium.gold.id&&team.id!==podium.silver.id));
  assert.match(render(s,entry),/공동 3위/);
});

test('other career events keep their normal dialog',()=>{
  const {s}=finished('apbc',2029);
  const html=renderToStaticMarkup(createElement(Dialog,{state:s,event:{id:'x',definitionId:'NT-CLUTCH',kind:'game',date:s.date,title:'승부처',description:'설명',choices:[{id:'a',label:'A',outcomes:[]}]},outcome:null,disabled:false,onChoose(){return true;},onDone(){}}));
  assert.ok(!html.includes('national-result-modal'));assert.ok(html.includes('설명'));
});
