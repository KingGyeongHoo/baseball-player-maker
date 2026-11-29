import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),a=require('../.test-build/lib/sim/school-awards.js'),d=require('../.test-build/lib/sim/draft.js');
const positions=['SP','RP','CP','C','1B','2B','3B','SS','LF','CF','RF'];
function fixture(){
 const s=e.createGame('school-awards','수상검증','SS');s.players=positions.map((pos,i)=>{const p=e.previewPlayer(`award-${i}`,`선수${i}`,pos);p.id=`award-${i}`;p.position=pos;p.primaryRole=e.roleFor(pos);delete p.twoWay;p.teamId=i;p.grade=i%3+1;p.seasonStats=e.emptyRecord();if(i<3)Object.assign(p.seasonStats.pitching,{BF:100,outs:75,SO:30,ER:3});else Object.assign(p.seasonStats.batting,{PA:100,AB:90,H:40,HR:5,BB:10});return p;});s.playerId=s.players[3].id;s.date=s.calendar.draftDate;return s;
}
test('school awards select all grades and eleven non-DH positions once and preserve results',()=>{
 const s=fixture(),before=structuredClone(s.rngStates);assert.equal(a.settleSchoolAwards(s),true);
 const rows=s.schoolAwardSeasons[0].awards;assert.equal(rows.length,15);assert.equal(rows.filter(r=>r.title==='고교 MVP').length,1);
 assert.deepEqual(rows.filter(r=>r.title==='고교 베스트나인').map(r=>r.position),positions);
 assert.deepEqual(rows.filter(r=>r.title.includes('학년 최우수')).map(r=>r.grade),[1,2,3]);
 const snapshot=JSON.stringify(s.schoolAwardSeasons);assert.equal(a.settleSchoolAwards(s),false);assert.equal(JSON.stringify(s.schoolAwardSeasons),snapshot);assert.deepEqual(s.rngStates,before);
});
test('awards use production rather than ability and accumulate in draft assessment',()=>{
 const s=fixture(),p=s.players[3];p.grade=3;const before=d.draftAssessment(p,s.date);
 Object.assign(p.seasonStats.batting,{PA:200,AB:180,H:100,HR:30,BB:20});for(const key of Object.keys(p.stats))p.stats[key]=10;
 const base=d.draftAssessment(p,s.date);a.settleSchoolAwards(s);
 assert.equal(s.schoolAwardSeasons[0].awards[0].playerId,p.id);assert.equal(a.schoolAwardBonus(p),6);assert.ok(Math.abs(d.draftAssessment(p,s.date)-base-6)<1e-8);assert.ok(Number.isFinite(before));
 const picks=d.draftPlayers(s);const pick=picks.find(row=>row.playerId===p.id);assert.equal(pick.components.awards,6);assert.equal(pick.score,Object.values(pick.components).reduce((n,v)=>n+v,0));
 assert.equal(a.schoolAwardBonus(JSON.parse(JSON.stringify(p))),6);
});
test('no awards before the presentation or for zero-appearance players',()=>{
 const s=fixture();s.date=s.calendar.seasonYear+'-02-01';assert.equal(a.settleSchoolAwards(s),false);s.date=s.calendar.draftDate;for(const p of s.players)p.seasonStats=e.emptyRecord();assert.equal(a.settleSchoolAwards(s),false);
});

test('finished school saves restore missing awards once without rerolling draft results',()=>{
 const s=fixture();s.phase='ended';s.draft=d.draftPlayers(s);s.draftOutcome={revealed:true,offer:null};
 const before=structuredClone(s),restored=a.restoreSchoolAwards(s);
 assert.deepEqual(s,before);assert.equal(restored.schoolAwardSeasons[0].awards.length,15);
 assert.deepEqual(restored.draft,s.draft);assert.deepEqual(restored.rngStates,s.rngStates);
 assert.equal(a.restoreSchoolAwards(restored),restored);
 const save=require('../.test-build/lib/career-save.js');
 const loaded=save.decodeCareerSave(save.serializeCareerSave(save.encodeCareerSave(s))).state;
 assert.equal(loaded.schoolAwardSeasons[0].awards.length,15);assert.deepEqual(loaded.draft,s.draft);
});
