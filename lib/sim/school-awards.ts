import type {GameState,Player,Position} from './types';
import {teamById} from './club-names';

export type SchoolAward={year:number;title:string;playerId:string;name:string;school:string;grade:number;position:Position;score:number;bonus:number};
export type SchoolAwardSeason={year:number;date:string;awards:SchoolAward[]};
export const schoolAwardBonus=(p:Player)=>(p.schoolAwards??[]).reduce((sum,row)=>sum+row.bonus,0);
// Season run contribution: counting production rewards additional tournament games.
// No ability, talent or reputation is included in the award ranking.
export function schoolAwardScore(p:Player,field?:'batting'|'pitching'){
 const r=p.seasonStats,b=r.batting,q=r.pitching;
 const batting=b.H*.9+b['2B']*.4+b['3B']*.7+b.HR*1.2+b.BB*.7-b.PA*.25+(b.SB??0)*.2-(b.CS??0)*.4;
 const pitching=q.outs/3*.6-q.ER+q.SO*.15-q.BB*.1-q.HR*.5;
 const defense=r.fielding?(r.fielding.plays-r.fielding.expectedPlays)*.75:0;
 return field==='batting'?batting+defense:field==='pitching'?pitching:batting+pitching+defense;
}
export function settleSchoolAwards(s:GameState){
 const year=s.calendar.seasonYear;
 if(s.careerMode||s.date<s.calendar.draftDate||s.schoolAwardSeasons?.some(row=>row.year===year))return false;
 const candidates=s.players.filter(p=>!p.careerMode&&p.grade>=1&&p.grade<=3&&(p.seasonStats.batting.PA>0||p.seasonStats.pitching.BF>0));
 if(!candidates.length)return false;
 const awards:SchoolAward[]=[];
 function select(pool:Player[],title:string,bonus:number,position?:Position){
  const field=position?['SP','RP','CP'].includes(position)?'pitching':'batting':undefined;
  const p=[...pool].sort((a,b)=>schoolAwardScore(b,field)-schoolAwardScore(a,field)||a.id.localeCompare(b.id))[0];
  if(!p)return;
  const row:SchoolAward={year,title,bonus,playerId:p.id,name:p.name,school:teamById(s,p.teamId)?.name??'',grade:p.grade,position:position??p.position,score:schoolAwardScore(p,field)};
  awards.push(row);(p.schoolAwards??=[]).push({...row});
 }
 select(candidates,'고교 MVP',3);
 for(const grade of [1,2,3])select(candidates.filter(p=>p.grade===grade),`${grade}학년 최우수 선수`,2);
 for(const pos of ['SP','RP','CP','C','1B','2B','3B','SS','LF','CF','RF'] as Position[]){
  const pitching=['SP','RP','CP'].includes(pos);
  select(candidates.filter(p=>(p.twoWay?(pitching?p.twoWay.pitchingPosition:p.twoWay.battingPosition):p.position)===pos&&(pitching?p.seasonStats.pitching.BF>0:p.seasonStats.batting.PA>0)),'고교 베스트나인',1,pos);
 }
 (s.schoolAwardSeasons??=[]).push({year,date:s.date,awards});
 return true;
}

export function restoreSchoolAwards(input:GameState):GameState{
 if(input.careerMode||input.date<input.calendar.draftDate||input.date===input.calendar.draftDate&&input.phase!=='ended'&&!input.draftEvaluatedAt||input.schoolAwardSeasons?.some(row=>row.year===input.calendar.seasonYear))return input;
 const s=structuredClone(input);
 return settleSchoolAwards(s)?s:input;
}
