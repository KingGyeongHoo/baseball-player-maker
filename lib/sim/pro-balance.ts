import {addDays,available,hash,params,pitchingRole,roleScore,gameSelectionScore} from './engine';
import type {Game,GameState,Player} from './types';
import {guaranteedProStarter} from './pro-positions';
import {cachedScore} from './score-cache';
import {isLowerTeam} from './team-ids';
import {farmSelectionTier,proGameTeam} from './pro-farm-roster';
import {proPitchingFatigueRules,proStarterEligible} from './pro-pitching-fatigue';
export const PRO_BALANCE_VERSION=6;
export const proPitchingWorkloadTargets={SP:{games:26.8,innings:146.4,perGame:5.46},RP:{games:56,innings:53.3,perGame:.95},CP:{games:59.5,innings:61.1,perGame:1.03}} as const;
export const proPowerHomeRunTargets={plateAppearances:600,contact:77,bq:75,pitching:65,defense:70,arm:70,
  levels:[{power:80,homeRuns:[30,35]},{power:90,homeRuns:[40,45]}]} as const;

// Calibration targets are diagnostics, never caps on a player's records.
export const proSeasonTargets={
  hitters:{H:{max:[185,205],mean:[75,85]},HR:{max:[35,55],mean:[7,11]},RBI:{max:[118,158],mean:[36,44]},AVG:{max:[.350,.380],mean:[.260,.280]},OPS:{max:[.978,1.138],mean:[.710,.770]}},
  pitching:{ERA:{min:[1.3,1.8],mean:[3.9,4.2]},SP:{winsMax:[17,23],winsMean:[9,12],lossesMax:[13,17],lossesMean:[6,9]},RP:{holdsMax:[32,41],holdsMean:[5,8]},CP:{savesMax:[31,37],savesMean:[20,28]}},
} as const;

export function proMatchParameters(base:Record<string,number>):Record<string,number>{
  return {...base,'pro.balance.version':PRO_BALANCE_VERSION,'match.hit_base':.254,'match.hit_slope':.003,'match.defense_center':65,
    'match.hr_base':.0485,'match.hr_slope':.0045,'match.hr_min':.015,'match.hr_max':.3,
    'match.hr_power_bonus_start':70,'match.hr_power_bonus_full':80,'match.hr_power_bonus':.09,'match.hr_elite_slope':.0012,
    'match.double_base':.175,'match.k_base':.29,'match.k_slope':.003,'match.k_max':.48};
}

export const compareClosers=(a:Player,b:Player)=>roleScore(b,'마무리')-roleScore(a,'마무리')||a.id.localeCompare(b.id);

export function proBullpenPlan(pitchers:Player[],seed:string,date:string,side:number,recent:Game[]=[],eligibleIds?:Set<string>,evaluationIds?:Set<string>,designatedCloser?:string|null){
  const byAbility=(a:Player,b:Player)=>Number(evaluationIds?.has(b.id)??false)-Number(evaluationIds?.has(a.id)??false)||farmSelectionTier(a)-farmSelectionTier(b)||Number(guaranteedProStarter(b,b.position,date))-Number(guaranteedProStarter(a,a.position,date))||roleScore(b,pitchingRole(b))-roleScore(a,pitchingRole(a))||a.id.localeCompare(b.id);
  const closers=pitchers.filter(p=>pitchingRole(p)==='마무리').sort(byAbility);
  const relief=pitchers.filter(p=>pitchingRole(p)==='중간계투').sort(byAbility);
  const pooled=designatedCloser!==undefined;
  const bullpen=pooled?[...closers,...relief].sort((a,b)=>farmSelectionTier(a)-farmSelectionTier(b)||compareClosers(a,b)):relief;
  const club=pitchers[0]?proGameTeam(pitchers[0]):side,key=`${seed}:${date}:${club}:${side}`;
  const mainCloser=pooled?(bullpen.find(p=>p.id===designatedCloser)??bullpen[0]):closers[0];
  const ready=(p:Player|undefined)=>!!p&&(!eligibleIds||eligibleIds.has(p.id))&&available(p,date)&&p.fatigue<params['coach.replace_fatigue']&&proReliefReady(p,date,undefined,recent,true);
  const others=bullpen.filter(p=>p.id!==mainCloser?.id);
  const backupCloser=pooled?others.find(ready):relief[0];
  const closer=ready(mainCloser)?mainCloser:ready(backupCloser)?backupCloser:undefined;
  const middle=others.filter(p=>p.id!==closer?.id).sort(byAbility);
  const closerId=closer?.id,mainCloserId=mainCloser?.id,backupCloserId=backupCloser?.id;
  const setupId=middle.find(p=>guaranteedProStarter(p,p.position,date))?.id??middle[hash(`${key}:setup`)%Math.max(1,Math.min(3,middle.length))]?.id;
  const bridgeId=middle.find(p=>p.id!==setupId)?.id;
  const longReliefId=[...middle].sort((a,b)=>farmSelectionTier(a)-farmSelectionTier(b)||b.stats.stamina-a.stats.stamina||a.id.localeCompare(b.id))[0]?.id;
  const earlyCloser=!!closerId&&hash(`${seed}:${date}:${closerId}:length`)%100<30;
  return {closerId,mainCloserId,backupCloserId,setupId,bridgeId,longReliefId,earlyCloser};
}

export function proReliefPriority(p:Player,date:string,inning:number,lead:number,closerId?:string,longReliefId?:string,setupId?:string,bridgeId?:string,teamGames=144){
  const role=pitchingRole(p),save=inning>=9&&lead>=1&&lead<=3;
  const days=p.lastPitched?(Date.parse(date)-Date.parse(p.lastPitched))/86400000:10;
  // Reserve the closer for saves; distribute middle relief rather than exhausting
  // the strongest pitcher every day. Starters are emergency long relief only.
  const record=p.seasonByLevel?.[!isLowerTeam(p.teamId)?'first':'second']??p.seasonStats;
  const outings=record.games?.pitching??record.pitching.outs/3,innings=record.pitching.outs/3;
  const closing=p.id===closerId;
  const excess=Math.max(0,outings-(closing?59.5:56)*Math.min(1,(teamGames+1)/144));
  return -1000*farmSelectionTier(p)+gameSelectionScore(p,role,date)*.35+(guaranteedProStarter(p,p.position,date)?15:0)+(closing?(save?100:-200):15)
    +(p.id===setupId&&inning>=7&&inning<9&&lead>=1&&lead<=3?15:0)
    +(p.id===bridgeId&&inning>=6&&inning<7?10:0)+(p.id===longReliefId&&inning<5?15:0)
    -(days<=1?30:days<3?8:0)-outings*.65-innings*.35-excess*(closing?25:8);
}
export function proReliefReady(p:Player,date:string,_longReliefId?:string,recent:Game[]=[],closing=false){
  if(pitchingRole(p)==='선발'||p.lastPitched===date||(p.careerMode==='pro'||p.professional)&&p.fatigue+1e-9>=proPitchingFatigueRules.relieverLimit)return false;
  if(recent.length>=12){
    const record=p.seasonByLevel?.[!isLowerTeam(p.teamId)?'first':'second'],target=closing?59.5:56;
    if((record?.games?.pitching??0)>target*Math.min(1,recent.length/144)+2)return false;
  }
  if(p.lastPitched!==addDays(date,-1))return true;
  // Two consecutive days require a day off. Holidays and rainouts are not
  // appearances; inspect actual pitching records instead of dates alone.
  return !recent.some(g=>g.date===addDays(date,-2)&&(g.boxScore[p.id]?.pitching.BF??0)>0);
}

export function proRecentTeamGames(s:GameState,team:number,date:string){
  const competition=!isLowerTeam(team)?'pro-first':'pro-second';
  return s.calendar.events.filter(g=>(g.competitionId===competition||competition==='pro-second'&&g.competitionId.startsWith('pro-farm-playoffs-'))&&!g.exhibition&&g.status==='completed'&&g.date<=date&&[g.homeTeamId,g.awayTeamId].includes(team)).sort((a,b)=>a.date.localeCompare(b.date));
}
export function proStarterReady(s:GameState,p:Player,date:string,team=proGameTeam(p),recent?:Game[]){
  if(pitchingRole(p)!=='선발'||!proStarterEligible(p)||!available(p,date)||p.fatigue>=params['coach.starter_fatigue']||p.lastPitched&&date<addDays(p.lastPitched,params['coach.starter_rest']+1))return false;
  return !(recent??proRecentTeamGames(s,team,date)).slice(-4).some(g=>g.lineup[g.homeTeamId===team?0:1]?.[9]===p.id||(g.boxScore[p.id]?.pitching.BF??0)>0);
}
// 로테이션 순서: 등록 단계·보장 선발 여부·선발 기량 순. 앞 5명이 1~5선발이다.
export const proRotationOrder=(pitchers:Player[],date:string)=>{
  const guaranteed=cachedScore((p:Player)=>Number(guaranteedProStarter(p,p.position,date))),score=cachedScore((p:Player)=>roleScore(p,pitchingRole(p)));
  return [...pitchers].filter(p=>pitchingRole(p)==='선발').sort((a,b)=>farmSelectionTier(a)-farmSelectionTier(b)||guaranteed(b)-guaranteed(a)||score(b)-score(a)||a.id.localeCompare(b.id));
};
// 로테이션 밖 선발(오프너·대체 선발 등)은 6번째로 본다.
export const proRotationSlot=(pitchers:Player[],id:string,date:string)=>{
  const index=proRotationOrder(pitchers,date).findIndex(p=>p.id===id);
  return index<0?6:index+1;
};
export function proRotationStarter(s:GameState,pitchers:Player[],date:string){
  if(s.proWorld?.stage==='postseason')return undefined;
  if(!pitchers.length)return undefined;
  const team=proGameTeam(pitchers[0]),starts=new Map<string,number>(),recent=proRecentTeamGames(s,team,date);
  for(const game of recent){
    const id=game.lineup[game.homeTeamId===team?0:1]?.[9];if(id)starts.set(id,(starts.get(id)??0)+1);
  }
  const starters=proRotationOrder(pitchers,date);
  const ready=starters.slice(0,5).filter(p=>proStarterReady(s,p,date,team,recent));
  const backup=starters.slice(5).find(p=>proStarterReady(s,p,date,team,recent));
  if(backup&&!ready.length)return backup;
  const score=cachedScore((p:Player)=>gameSelectionScore(p,pitchingRole(p),date));
  if(ready.length)return ready.sort((a,b)=>farmSelectionTier(a)-farmSelectionTier(b)||(starts.get(a.id)??0)-(starts.get(b.id)??0)||score(b)-score(a)||a.id.localeCompare(b.id))[0];
  // A vacancy must be covered by a genuine reserve starter. Neither an opener
  // nor a closer can bypass the rotation's role and rest requirements.
  // 다만 '팀 최근 4경기' 기준만으로 쉰 선발이 하나도 없으면(부상으로 선발이 4명뿐이거나, 구원 등판 직후 선발로
  // 전환된 투수만 남은 경우) 몰수 대신 임시 선발을 낸다. 몰수 경기는 팀 경기로 세지 않아 그대로 두면 몰수가 이어진다.
  //  1) 휴식일(4일)을 채운 선발 보직 투수  2) 없으면 전날·당일 등판하지 않은 선발 보직 투수. 가장 오래 쉰 투수부터
  const fit=starters.filter(p=>proStarterEligible(p)&&available(p,date)&&p.fatigue<params['coach.starter_fatigue']);
  const restedDays=(p:Player)=>!p.lastPitched||date>=addDays(p.lastPitched,params['coach.starter_rest']+1);
  const yesterday=addDays(date,-1),oldest=(a:Player,b:Player)=>(a.lastPitched??'').localeCompare(b.lastPitched??'')||a.fatigue-b.fatigue||a.id.localeCompare(b.id);
  return fit.filter(restedDays).sort(oldest)[0]??fit.filter(p=>!p.lastPitched||p.lastPitched<yesterday).sort(oldest)[0];
}
// 포스트시즌은 선발 기량 상위 4명으로 로테이션을 줄인다.
export const proPostseasonRotationSize=4;
// 1군 포스트시즌 선발: 시리즈 명단의 선발 중 기량 상위 4명 안에서 등판 가능한 가장 강한 투수를 낸다.
// 오래 쉰 상위 시드는 1차전부터 에이스를 쓰고, 사다리를 오른 팀은 앞 시리즈에서 에이스를 소모한다.
// 상위 4명이 모두 등판 불가면 undefined를 돌려 기존 선발 선택에 맡긴다.
export function proPostseasonStarter(s:GameState,roster:Player[],date:string){
  if(s.proWorld?.stage!=='postseason'||!roster.length)return undefined;
  const starterScore=cachedScore((p:Player)=>roleScore(p,'선발'));
  const rotation=roster.filter(p=>pitchingRole(p)==='선발'&&proStarterEligible(p))
    .sort((a,b)=>starterScore(b)-starterScore(a)||a.id.localeCompare(b.id)).slice(0,proPostseasonRotationSize);
  // 정규시즌의 "팀 최근 4경기" 기준은 긴 휴식을 반영하지 못하므로, 포스트시즌은 실제 휴식일·피로만 본다
  const rested=(p:Player)=>available(p,date)&&p.fatigue<params['coach.starter_fatigue']&&(!p.lastPitched||date>=addDays(p.lastPitched,params['coach.starter_rest']+1));
  return rotation.find(rested);
}
