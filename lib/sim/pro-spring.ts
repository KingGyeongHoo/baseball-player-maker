import {addDays,available,canBatAsDH,compareDesignatedHitters,isPitcher,roleFor,selectionScore,gameSelectionScore} from './engine';
import {proStarterEligible,proPitchingFatigueRules} from './pro-pitching-fatigue';
import {nationalAway} from './national-teams';
import {canPlayPosition} from './position-eligibility';
import type {Game,GameState,Player,Position} from './types';
import {cachedScore} from './score-cache';
import {inClub,isReserveTeam,isSecondTeam} from './team-ids';

export function springSchedule(year:number):Game[]{
  const ring=Array.from({length:10},(_,i)=>i),games:Game[]=[];
  for(let round=0;round<9;round++){
    for(let pair=0;pair<5;pair++){
      const a=ring[pair],b=ring[9-pair],home=(round+pair)%2?a:b,away=home===a?b:a;
      games.push({id:`${year}-pro-spring-${round}-${pair}`,competitionId:'pro-spring',date:addDays(`${year}-03-04`,round*2),round:round+1,homeTeamId:home,awayTeamId:away,exhibition:'spring',rulesetId:'pro-spring-v1',status:'scheduled',score:[0,0],innings:[[],[]],lineup:[],boxScore:{}});
    }
    ring.splice(1,0,ring.pop()!);
  }return games;
}
export function ensureSpringSchedule(s:GameState){
  if(s.careerMode!=='pro'||s.calendar.proSpringScheduleVersion===1||!['camp','regular'].includes(s.proWorld?.stage??''))return false;
  const year=s.calendar.seasonYear,games=springSchedule(year).filter(g=>g.date>=s.date&&!s.calendar.events.some(row=>row.id===g.id));
  s.calendar.events.push(...games);s.calendar.events.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  if(games.length&&!s.calendar.competitions.some(c=>c.id==='pro-spring'))s.calendar.competitions.push({id:'pro-spring',name:'프로 시범경기',kind:'league',startDate:`${year}-03-04`,endDate:`${year}-03-20`,participantTeamIds:Array.from({length:10},(_,i)=>i),entryRule:'팀당 9경기 · 격일 · 모든 군 출전 가능',initialized:true,round:0,roundDates:[],byes:[],championTeamId:null});
  s.calendar.proSpringScheduleVersion=1;return true;
}
export function springRoster(s:GameState,club:number){return s.players.filter(p=>inClub(p.teamId,club)&&p.professional?.employment==='active'&&!nationalAway(s,p));}
export function springPriority(s:GameState,p:Player){
  return springPriorities(s,[p]).get(p.id)!;
}
// First-team players share one ranking per team and pitcher/hitter group.
function springPriorities(s:GameState,players:Player[]){
  const result=new Map<string,number>(),groups=new Map<string,string[]>(),score=cachedScore((q:Player)=>selectionScore(q));
  for(const p of players){
    if(isSecondTeam(p.teamId)){result.set(p.id,0);continue;}
    if(isReserveTeam(p.teamId)){result.set(p.id,1);continue;}
    const key=`${p.teamId}:${isPitcher(p.primaryRole)}`;
    let ranked=groups.get(key);
    if(!ranked){
      ranked=s.players.filter(q=>q.teamId===p.teamId&&isPitcher(q.primaryRole)===isPitcher(p.primaryRole)).sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id)).map(q=>q.id);
      groups.set(key,ranked);
    }
    result.set(p.id,ranked.indexOf(p.id)>=Math.floor(ranked.length/2)?2:3);
  }
  return result;
}
// Equal third/developmental opportunity: omit the regular-league registration penalty.
export const springSelectionScore=(p:Player,position:Position=p.position,date?:string)=>gameSelectionScore(p,roleFor(position),date,position)+(p.proContract?.status==='developmental'?6:0);
export function springLineup(s:GameState,roster:Player[],date:string){
  const ready=roster.filter(p=>available(p,date)),priority=springPriorities(s,ready),used=new Set<string>();
  const ranked=(rows:Player[],position:Position)=>{const score=cachedScore((p:Player)=>springSelectionScore(p,position,date));return rows.sort((a,b)=>priority.get(a.id)!-priority.get(b.id)!||score(b)-score(a)||a.id.localeCompare(b.id));};
  const field:Player[]=[];
  const pitchingPool=ready.filter(p=>(isPitcher(p.primaryRole)||!!p.twoWay)&&((p.twoWay?.pitchingPosition??p.position)==='SP'||p.fatigue<proPitchingFatigueRules.relieverLimit)),starter=ranked(pitchingPool.filter(p=>(p.twoWay?.pitchingPosition??p.position)==='SP'&&proStarterEligible(p)&&p.fatigue<65&&(!p.lastPitched||date>=addDays(p.lastPitched,5))),'SP')[0];
  for(const position of ['C','SS','CF','2B','1B','3B','LF','RF','DH'] as Position[]){const candidates=ready.filter(p=>!used.has(p.id)&&canBatAsDH(p)&&canPlayPosition(p,position)&&(position==='DH'||p.eligiblePositions.includes(position)&&(!p.twoWay||p!==starter&&p.twoWay.pitchingPosition==='SP')));const player=position==='DH'?candidates.sort((a,b)=>compareDesignatedHitters(a,b,date))[0]:ranked(candidates,position)[0];if(player){field.push(player);used.add(player.id);}}
  const pitchers=pitchingPool.filter(p=>!used.has(p.id)||!!p.twoWay);
  return {field,order:[...field],pitchers:ranked(pitchers,'RP'),starter};
}
