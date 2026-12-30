import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url);
const n=require('../.test-build/lib/sim/namesakes.js'),e=require('../.test-build/lib/sim/engine.js'),creation=require('../.test-build/lib/player-creation.js'),world=require('../.test-build/lib/sim/pro-world.js'),roster=require('../.test-build/lib/sim/namesake-roster.json');
const career=require('../.test-build/lib/sim/pro-career.js'),season=require('../.test-build/lib/sim/pro-season.js'),names=require('../.test-build/lib/sim/player-names.js'),save=require('../.test-build/lib/career-save.js');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);
const player=(name,position)=>{const p=structuredClone(e.previewPlayer('namesake','이름',position));p.name=name;p.position=position;for(const k of Object.keys(p.stats))p.stats[k]=50;p.talent={batting:0,pitching:0};return p;};

test('the roster keeps 304 active players including 29 stars, and 51 past players in ten clubs without foreign players',()=>{
  const count=kind=>Object.values(roster[kind]).flat().length;assert.equal(count('active'),275);assert.equal(count('star'),29);assert.equal(count('legend'),51);
  for(const kind of ['active','star','legend'])for(const [name,club] of Object.values(roster[kind]).flat()){assert.ok(name.length>=2);assert.ok(Number.isInteger(club)&&club>=0&&club<10);}
  // 사용자가 지정한 소속
  const legend=Object.fromEntries(Object.values(roster.legend).flat());for(const [name,club] of [['정민태',2],['전준호',2],['이강철',4],['이범호',6],['마해영',7],['박진만',7],['김기태',3],['이호준',8]])assert.equal(legend[name],club,name);
  const infield=roster.active.IF.map(row=>row[0]);assert.ok(infield.includes('권광민')&&infield.includes('김태연'));
  // 2026-12-30 이적 반영
  const find=(name,group)=>['active','star'].flatMap(kind=>roster[kind][group].filter(row=>row[0]===name).map(row=>[kind,row[1]]));
  for(const [name,group,kind,club] of [['정철원','P','active',2],['임지열','OF','active',9],['구자욱','OF','star',3],['박시후','P','active',7],['홍창기','OF','star',6],['박민','IF','active',1],['김호령','OF','active',2],['박동원','C','star',0],['배정대','OF','active',0],['김기연','C','active',4],['천현재','OF','active',4],['박지훈','IF','active',1],['박지훈','P','active',4],['김현수','IF','star',4]])assert.deepEqual(find(name,group),[[kind,club]],name);
});
test('my player follows the position tiers, and the club tier is completed only by the first matching club',()=>{
  const rows=[['백정현','SP',1.2,1.35,7,'pitching',[7,10]],['백정현','SS',1,null,7,'batting',[5,10]],['김도영','3B',1.35,1.5,6,'batting',[9,10]],['김도영','SP',1.2,null,6,'pitching',[7,10]],['이승엽','1B',1.35,1.5,7,'batting',[9,10]],['이승엽','LF',1.2,null,7,'batting',[7,10]]];
  for(const [name,position,multiplier,total,club,field,[low,high]] of rows)for(let i=0;i<30;i++){
    const p=player(name,position),main=field==='pitching'?'velocity':'contact',other=field==='pitching'?'contact':'velocity';n.applyNamesake(p,`seed-${i}`,true);
    close(p.stats[main],50*multiplier);close(p.stats.bq,50*multiplier);assert.equal(p.stats[other],50);assert.ok(p.talent[field]>=low&&p.talent[field]<=high,`${name} ${p.talent[field]}`);assert.equal(p.talent[field==='pitching'?'batting':'pitching'],0);
    n.applyNamesakeClub(p,(club+1)%10);close(p.stats[main],50*multiplier);
    n.applyNamesakeClub(p,club);close(p.stats[main],50*(total??multiplier));
    const before={...p.stats};n.applyNamesakeClub(p,club);n.applyNamesake(p,'again',true);assert.deepEqual(p.stats,before);
    assert.ok(n.validNamesake(p.namesake));
  }
});
test('talent keeps a higher natural value, legends reach ten about a quarter of the time and abilities stop at 100',()=>{
  const gifted=player('백정현','SS');gifted.talent.batting=10;n.applyNamesake(gifted,'x',true);assert.equal(gifted.talent.batting,10);
  let top=0;for(let i=0;i<4000;i++){const p=player('이승엽','1B');n.applyNamesake(p,`legend-${i}`,true);top+=p.talent.batting===10?1:0;}
  assert.ok(top>880&&top<1120,`재능 10: ${top}/4000`);
  const strong=player('이승엽','1B');for(const k of Object.keys(strong.stats))strong.stats[k]=90;n.applyNamesake(strong,'y',true);n.applyNamesakeClub(strong,7);assert.equal(strong.stats.contact,100);
  const nobody=player('홍길동전','SS'),same=structuredClone(nobody);n.applyNamesake(nobody,'z',true);assert.deepEqual(nobody,same);
});
test('other players need the same position and use smaller multipliers',()=>{
  const p=player('이승엽','1B');n.applyNamesake(p,'npc');close(p.stats.power,57.5);assert.ok(p.talent.batting>=9);n.applyNamesakeClub(p,7);close(p.stats.power,62.5);
  const active=player('백정현','RP');n.applyNamesake(active,'npc');close(active.stats.control,52.5);const talent=active.talent.pitching;n.applyNamesakeClub(active,7);close(active.stats.control,55);assert.equal(active.talent.pitching,talent);
  // 현역 최고 선수는 역대 선수와 똑같이 대우한다
  for(let i=0;i<30;i++){const star=player('김도영','3B');n.applyNamesake(star,`star-${i}`);close(star.stats.power,57.5);assert.ok(star.talent.batting>=9);n.applyNamesakeClub(star,7);close(star.stats.power,57.5);n.applyNamesakeClub(star,6);close(star.stats.power,62.5);}
  const different=player('이승엽','LF'),before=structuredClone(different);n.applyNamesake(different,'npc');assert.deepEqual(different,before);
  // 역대와 현역에 모두 있는 이름은 유리한 쪽 하나만 쓴다
  assert.equal(n.findNamesake('김재현','LF',true).kind,'legend');assert.equal(n.findNamesake('김재현','C',true).samePosition,true);assert.equal(n.findNamesake('김재현','C',false).kind,'active');
});
test('only a fully random start gives my player the bonus, in school and in a direct pro start',()=>{
  const typed=e.createGame('typed','이승엽','1B',4),random=e.createGame('typed','이승엽','1B',4,true),a=e.getPlayer(typed),b=e.getPlayer(random);
  assert.equal(a.namesake,undefined);assert.equal(b.namesake.kind,'legend');close(b.stats.contact,Math.max(a.stats.contact,Math.min(75,a.stats.contact*1.35)));assert.ok(b.talent.batting>=9);
  // 내 선수 말고는 똑같다
  assert.deepEqual(typed.players.filter(p=>p.id!==a.id).map(p=>[p.name,p.stats]),random.players.filter(p=>p.id!==b.id).map(p=>[p.name,p.stats]));
  const school=creation.createRandomCareer('이승엽','1B',globalThis.crypto,undefined,undefined,true);assert.ok(e.getPlayer(school).namesake);assert.equal(school.careerNotice??null,null);
  assert.equal(creation.createRandomCareer('이승엽','1B').careerNotice??null,null);
  const pro=creation.createRandomProCareer('이승엽','1B',undefined,globalThis.crypto,undefined,true),mine=e.getPlayer(pro);assert.ok(mine.namesake);assert.match(pro.careerNotice.message,/^이승엽 선수\(역대\)와 이름·포지션\(내야수\)이 같아 능력치 1\.35배, 타격 재능 (9|10)점으로 시작합니다\./);
  assert.equal(mine.namesake.multiplier,mine.namesake.joinedClub===7?1.5:1.35);assert.equal(e.getPlayer(creation.createRandomProCareer('이승엽','1B')).namesake,undefined);
  assert.doesNotThrow(()=>save.validateCareerState(JSON.parse(JSON.stringify(pro))));mine.namesake.multiplier=9;assert.throws(()=>save.validateCareerState(JSON.parse(JSON.stringify(pro))),/동명이인/);
});
test('a school start never lifts an ability past 75, while pro starts and the club part stay uncapped',()=>{
  const p=player('김현수','1B');Object.assign(p.stats,{contact:50,power:60,speed:80,defense:75});n.applyNamesake(p,'cap',true,n.namesakeRules.schoolStatLimit);
  close(p.stats.contact,67.5);assert.equal(p.stats.power,75);assert.equal(p.stats.speed,80);assert.equal(p.stats.defense,75);assert.ok(p.talent.batting>=9);
  n.applyNamesakeClub(p,4);close(p.stats.contact,75);close(p.stats.power,75*1.5/1.35);
  const pro=player('김현수','1B');pro.stats.power=60;n.applyNamesake(pro,'cap',true);close(pro.stats.power,81);
  // 이름만 직접 넣은 같은 시드의 선수와 비교해 실제 생성 경로에서도 상한을 지킨다
  let reached=0;for(let i=0;i<12;i++){const a=e.getPlayer(e.createGame(`cap-${i}`,'김현수','1B',4)),b=e.getPlayer(e.createGame(`cap-${i}`,'김현수','1B',4,true));
    for(const k of ['contact','power','speed','defense','arm','bq','stamina','recovery']){close(b.stats[k],Math.max(a.stats[k],Math.min(75,a.stats[k]*1.35)));if(b.stats[k]===75)reached++;}}
  assert.ok(reached>0);
});
test('a badge sits between the name and the number on the main dashboard only, for players with the bonus',()=>{
  const Dashboard=require('../.test-build/app/components/career-dashboard.js').default,Roster=require('../.test-build/app/components/player-roster.js').default;
  const show=s=>renderToStaticMarkup(createElement(Dashboard,{state:s,onTab(){},onTraining(){},records:null,schedule:null,abilities:null}));
  for(const [name,position,kind,text] of [['백정현','SP','active','PRO'],['김현수','1B','star','STAR'],['이승엽','1B','legend','LEGEND']]){
    const s=creation.createRandomCareer(name,position,globalThis.crypto,undefined,undefined,true);
    assert.match(show(s),new RegExp(`<h1>${name}<span class="namesake-badge ${kind}"[^>]*>${text}</span><small class="overview-jersey">NO`));
    assert.ok(!show(creation.createRandomCareer(name,position)).includes('namesake-badge'));
  }
  const s=e.createGame('badge-roster','김현수','1B',4,true),mates=s.players.filter(p=>p.teamId===4&&p.namesake),html=renderToStaticMarkup(createElement(Roster,{state:s,selectedId:s.playerId,onSelect(){}}));
  assert.ok(mates.length>=1);assert.ok(html.includes('김현수')&&!html.includes('namesake-badge'));
});
test('generated players receive the bonus once at creation and the club part when they join',()=>{
  const s=e.createGame('npc-world','검증','SS'),marked=s.players.filter(p=>p.namesake);
  assert.ok(marked.length>=10&&marked.length<=80,`${marked.length}명`);
  for(const p of s.players)assert.equal(!!p.namesake,p.id!==s.playerId&&!!n.findNamesake(p.name,p.position,false),p.name);
  const pro=career.createProfessionalDemo('npc-pro','검증','SS'),inPro=pro.players.filter(p=>p.namesake);assert.ok(inPro.length>0);
  for(const p of inPro){assert.equal(p.namesake.own,false);const joined=p.namesake.joinedClub;if(joined===undefined)assert.ok(!p.namesake.clubs.includes(p.professional.firstClub));else assert.equal(joined,p.professional.firstClub);}
});
