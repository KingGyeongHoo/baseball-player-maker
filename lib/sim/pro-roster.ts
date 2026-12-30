import {assignRole,clamp,defaultPolicy,emptyRecord,hash,isPitcher,params,previewPlayer,random,reputationScore,roleFor} from './engine';
import {proPitchingFatigueRules} from './pro-pitching-fatigue';
import {seededPlayerName} from './player-names';
import {applyNamesake} from './namesakes';
import type {GameState,Player,Position} from './types';
import {applySwitchContact} from './handedness';

export const firstTeamCapacity=29;
export const postseasonTeamCapacity=firstTeamCapacity+3;
export const firstTeamRosterCapacity=(s:GameState,club:number)=>s.proWorld?.postseasonExpansion?.clubs.includes(club)?postseasonTeamCapacity:firstTeamCapacity;
export const proRosterPositions:Position[]=['C','C','1B','2B','2B','3B','SS','SS','LF','LF','CF','CF','RF','RF','1B',...Array<Position>(6).fill('SP'),...Array<Position>(8).fill('RP'),'CP'];
export const firstTeamSlotPosition=(position:Position):Position=>position==='CP'?'RP':position;
export function firstTeamSlots(seed:string,club:number):Position[]{
  const pitchers=12+hash(`${seed}:${club}:pitcher-depth`)%4,starters=5+hash(`${seed}:${club}:starter-depth`)%2;
  const hitters:Position[]=['C','SS','CF','2B','1B','3B','LF','RF','1B','C','SS','CF','2B','LF','RF','1B','3B'];
  return [...hitters.slice(0,firstTeamCapacity-pitchers),...Array<Position>(starters).fill('SP'),...Array<Position>(pitchers-starters-1).fill('RP'),'CP'];
}
export function organizationMinimum(seed:string,club:number,position:Position){
  return firstTeamSlots(seed,club).filter(pos=>pos===position).length
    +proRosterPositions.filter(pos=>pos===position).length;
}

export function createCareerNPC(seed:string,teamId:number,index:number,mode:'pro'|'college',first:boolean,position:Position):Player {
  const n=hash(`${seed}:name`),p=previewPlayer(seed,seededPlayerName(`${seed}:player-name`),position);
  // School previews auto-assign pitchers; professional recruitment must fill
  // the explicitly requested roster slot with an eligible pitcher.
  if(isPitcher(roleFor(position))){assignRole(p,roleFor(position));p.trainingPolicy=defaultPolicy(p.primaryRole);}
  p.id=`${mode}-npc-${teamId}-${index}`;p.teamId=teamId;p.grade=mode==='pro'?0:4;
  p.careerMode=mode;p.age=mode==='pro'?(first?24:20)+n%10:19+n%4;
  const main=isPitcher(p.primaryRole)?['velocity','control','movement']:['contact','power','speed','defense'];
  const source={rngStates:{generation:hash(seed),training:0,match:0,injury:0,draft:0,events:0}};
  const profile=mode==='pro'?(hash(`${seed}:ability-profile`)%10001/10000-.5)*(isPitcher(p.primaryRole)?22:26):0;
  for(const key of Object.keys(p.stats) as (keyof Player['stats'])[]){
    const core=main.includes(key),shared=['stamina','recovery','arm','bq'].includes(key);
    const center=core||shared?first?params['pro.first_mean']:mode==='college'?core?50.5:55.5:params['pro.second_mean']:params['pro.secondary_mean'];
    p.stats[key]=clamp(center+(core?profile:0)+(random(source,'generation')-.5)*(core&&mode==='pro'?(isPitcher(p.primaryRole)?25:28):core||shared?15:10),1);
  }
  if(mode==='pro'&&position==='SP')p.stats.stamina=Math.max(proPitchingFatigueRules.minimumStarterStamina,p.stats.stamina);
  applySwitchContact(p);applyNamesake(p,seed);p.initialStats={...p.stats};p.performanceReputation=null;p.reputation=reputationScore(p);
  if(mode==='pro')p.seasonByLevel={first:emptyRecord(),second:emptyRecord()};
  return p;
}

/** 처음 만드는 리그에 섞는 노장. 1군의 10%, 2군의 5%를 34~39세로 바꾼다(능력·포지션은 그대로) */
export const veteranStart={first:.10,second:.05,ages:[34,34,34,34,35,35,35,35,36,36,36,37,37,37,38,38,39]};
export function mixInitialVeterans(seed:string,players:Player[],first:(p:Player)=>boolean){
  for(const p of players){
    if(hash(`${seed}:${p.id}:veteran-start`)%1000>=(first(p)?veteranStart.first:veteranStart.second)*1000)continue;
    p.age=veteranStart.ages[hash(`${seed}:${p.id}:veteran-age`)%veteranStart.ages.length];
  }
  return players;
}
/** 35세 이상(다음 시즌부터 은퇴 심사)으로 시작하는 선수는 이전 시즌의 부진 여부를 정해 둔다. 없으면 3시즌을 채울 때까지 아무도 은퇴하지 않는다 */
export function seedVeteranHistory(s:GameState){
  for(const p of s.players){
    if(p.id===s.playerId||!p.professional||(p.age??19)<35)continue;
    const roll=hash(`${s.seed}:${p.id}:veteran-history`)%10,low=roll<5?2:roll<8?1:0;
    if(low)p.professional.priorLowSeasons=low;
  }
}
