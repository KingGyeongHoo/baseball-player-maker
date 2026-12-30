import roster from './namesake-roster.json';
import {seededRandom} from './player-names';
import {hasFirstTeam} from './team-ids';
import type {Namesake,Player,Position,Stat} from './types';

// 실제 프로 선수·역대 선수와 성과 이름이 모두 같은 선수의 보너스(2026-12-30 사용자 지정).
// position·other는 선수를 만들 때, club은 같은 구단에 입단할 때 채우는 최종 배수다.
// NPC는 매년 쌓여 리그 상위권을 차지하므로 포지션이 같을 때만, 더 낮은 배수로 받는다.
// star(현역 최고 선수)는 내 선수와 NPC 모두 역대 선수와 똑같이 대우한다.
const legendOwn={other:1.2,position:1.35,club:1.5},legendNpc={position:1.15,club:1.25};
export const namesakeRules={
  own:{active:{other:1,position:1.2,club:1.35},star:legendOwn,legend:legendOwn},
  npc:{active:{position:1.05,club:1.1},star:legendNpc,legend:legendNpc},
  /** 포지션이 같으면 7~10, 다르면 5~10. 역대 선수 대우는 다르면 7~10, 같으면 9 또는 10 */
  talent:{active:{other:[5,10],position:[7,10]},legend:{other:[7,10]}},
  /** 역대 선수 대우로 포지션까지 같을 때 재능 10이 나올 확률(나머지는 9) */
  legendTopTalentChance:.25,
  /** 고교에서 시작하는 내 선수는 보너스로 이 값을 넘지 않는다(전국 고교생 1위 수준). 원래 더 높은 능력치는 그대로 둔다 */
  schoolStatLimit:75,
} satisfies {own:Record<Namesake['kind'],object>;npc:Record<Namesake['kind'],object>;talent:object;legendTopTalentChance:number;schoolStatLimit:number};

type Group='P'|'C'|'IF'|'OF';
type Kind=Namesake['kind'];
const groups:Partial<Record<Position,Group>>={SP:'P',RP:'P',CP:'P',C:'C','1B':'IF','2B':'IF','3B':'IF',SS:'IF',LF:'OF',CF:'OF',RF:'OF'};
export const positionGroupNames:Record<Group,string>={P:'투수',C:'포수',IF:'내야수',OF:'외야수'};
export const positionGroup=(position:Position)=>groups[position];
const byName=new Map<string,{kind:Kind;group:Group;club:number}[]>();
const kinds=['legend','star','active'] as const;
for(const kind of kinds)for(const [group,rows] of Object.entries(roster[kind]) as [Group,[string,number][]][])for(const [name,club] of rows)
  byName.set(name,[...byName.get(name)??[],{kind,group,club}]);

/** 이름이 같은 실제 선수 가운데 가장 좋은 보너스 하나. NPC는 포지션이 다르면 받지 않는다 */
export function findNamesake(name:string,position:Position,own:boolean):Namesake|undefined{
  const rows=byName.get(name)??[],group=positionGroup(position);
  const options=kinds.flatMap((kind):Namesake[]=>{
    const same=rows.filter(row=>row.kind===kind),matched=same.filter(row=>row.group===group);
    if(matched.length)return [{kind,own,samePosition:true,multiplier:namesakeRules[own?'own':'npc'][kind].position,clubs:matched.map(row=>row.club)}];
    return own&&same.length?[{kind,own,samePosition:false,multiplier:namesakeRules.own[kind].other,clubs:[]}]:[];
  });
  // 배수가 같으면 구단 보너스까지 받을 수 있는 쪽을 고른다
  return options.sort((a,b)=>b.multiplier-a.multiplier||Number(b.samePosition)-Number(a.samePosition))[0];
}

const sharedStats:readonly Stat[]=['stamina','recovery','arm','bq'];
const mainStats=(pitcher:boolean):readonly Stat[]=>pitcher?['velocity','control','movement']:['contact','power','speed','defense'];
// 주 보직 능력과 공통 능력만 올린다. 투수의 타격처럼 쓰지 않는 능력은 그대로 둔다
function scale(p:Player,ratio:number,limit=100){
  for(const key of [...mainStats(positionGroup(p.position)==='P'),...sharedStats])p.stats[key]=Math.max(1,Math.min(Math.max(limit,p.stats[key]),p.stats[key]*ratio));
}
/** 선수를 만들 때 한 번 적용한다. 원래 재능이 더 높으면 그대로 둔다 */
export function applyNamesake(p:Player,seed:string,own=false,statLimit=100){
  const found=findNamesake(p.name,p.position,own);if(!found||p.namesake)return;
  const random=seededRandom(`${seed}:namesake`),legend=found.kind!=='active';
  const [low,high]=legend?namesakeRules.talent.legend.other:namesakeRules.talent.active[found.samePosition?'position':'other'];
  const talent=legend&&found.samePosition?random()<namesakeRules.legendTopTalentChance?10:9:low+Math.floor(random()*(high-low+1));
  const field=positionGroup(p.position)==='P'?'pitching':'batting';
  scale(p,found.multiplier,statLimit);p.talent={...p.talent,[field]:Math.max(p.talent[field],talent)};
  p.namesake=found;
}
/** 처음 입단한 구단이 같으면 구단까지 같을 때의 배수가 되도록 나머지를 채운다. */
export function applyNamesakeClub(p:Player,club:number){
  const row=p.namesake;if(!row||row.joinedClub!==undefined||!row.clubs.includes(club))return false;
  const total=namesakeRules[row.own?'own':'npc'][row.kind].club;
  scale(p,total/row.multiplier);row.multiplier=total;row.joinedClub=club;
  return true;
}
/** 1군이 없는 포항에서 시작한 선수는 그 뒤 처음 들어간 KBO 구단을 입단 구단으로 본다. 이번에 보너스를 채웠으면 true */
export function settleNamesakeClub(p:Player){
  const pro=p.professional;if(!pro||!p.namesake)return false;
  const first=[pro.firstClub,...pro.service.map(stint=>stint.club)].find(hasFirstTeam);
  if(first===undefined||!applyNamesakeClub(p,first))return false;
  for(const key of Object.keys(p.stats) as Stat[])pro.peak[key]=Math.max(pro.peak[key],p.stats[key]);
  return true;
}
export function validNamesake(row:Namesake){
  const club=(value:unknown)=>Number.isInteger(value)&&(value as number)>=0&&(value as number)<10;
  return kinds.includes(row?.kind)&&typeof row.own==='boolean'&&typeof row.samePosition==='boolean'&&Number.isFinite(row.multiplier)&&row.multiplier>=1&&row.multiplier<=2
    &&Array.isArray(row.clubs)&&row.clubs.every(club)&&(row.joinedClub===undefined||club(row.joinedClub));
}

const who=(p:Player)=>`${p.name} 선수(${{legend:'역대',star:'현역 최고',active:'현역'}[p.namesake!.kind]})`;
/** 프로에서 바로 시작할 때 입단 안내에 붙이는 문장. 고교 시작은 따로 알리지 않는다 */
export function namesakeMessage(p:Player){
  const row=p.namesake;if(!row?.own)return '';
  const field=positionGroup(p.position)==='P'?'pitching':'batting',start=namesakeRules.own[row.kind][row.samePosition?'position':'other'];
  return `${who(p)}와 이름${row.samePosition?`·포지션(${positionGroupNames[positionGroup(p.position)!]})`:''}이 같아 ${start>1?`능력치 ${start}배, `:''}${field==='pitching'?'투구':'타격'} 재능 ${p.talent[field]}점으로 시작합니다.`;
}
/** 같은 구단에 입단했을 때의 안내 문장 */
export const namesakeClubMessage=(p:Player)=>p.namesake?.own&&p.namesake.joinedClub!==undefined?`${who(p)}와 구단까지 같아 동명이인 능력치 보너스가 ${p.namesake.multiplier}배로 올랐습니다.`:'';
