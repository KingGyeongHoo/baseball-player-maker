import type {GameState} from "./sim/types";
import type {ArchivedLeaderBoard,ProPostseason,ProSeasonArchive} from "./sim/pro-types";
import {leagueLeaders,proRankingMetricIds} from "./league-leaders";

export type PostseasonPlaces={gold?:number;silver?:number;bronze?:number};
export type MedalTier=keyof PostseasonPlaces;

// 진행된 포스트시즌 대진에서 금(한국시리즈 우승)·은(준우승)·동(플레이오프 패배) 팀을 구한다
export const placesFromPostseason=(post:Pick<ProPostseason,"series"|"champion">):PostseasonPlaces=>{
  const final=post.series.find(row=>row.stage==="final"),playoff=post.series.find(row=>row.stage==="playoff");
  const gold=final?.winner??post.champion;
  const silver=final?.winner!==undefined?final.clubs.find(club=>club!==final.winner):undefined;
  const bronze=playoff?.winner!==undefined?playoff.clubs.find(club=>club!==playoff.winner):undefined;
  return {...(gold!==undefined?{gold}:{}),...(silver!==undefined?{silver}:{}),...(bronze!==undefined?{bronze}:{})};
};

// 대진이 보관되지 않은 지난 시즌: 시리즈 MVP 소속팀(=시리즈 승자)과 정규시즌 1·2위로 복원한다
// 한국시리즈 = 정규 1위 vs 플레이오프 승자, 플레이오프 = 정규 2위 vs 준플레이오프 승자
const placesFromArchive=(season:ProSeasonArchive):PostseasonPlaces=>{
  if(season.postseasonPlaces)return season.postseasonPlaces;
  const winner=(stage:string)=>season.awards.find(row=>row.category==="seriesMvp"&&(row.level??"first")==="first"&&row.series===stage)?.club;
  const gold=season.champion??undefined,playoffWinner=winner("playoff"),semiWinner=winner("semi");
  const first=season.standings[0]?.teamId,second=season.standings[1]?.teamId;
  const silver=gold!==undefined&&playoffWinner!==undefined&&first!==undefined?[first,playoffWinner].find(club=>club!==gold):undefined;
  const bronze=playoffWinner!==undefined&&semiWinner!==undefined&&second!==undefined?[second,semiWinner].find(club=>club!==playoffWinner):undefined;
  return {...(gold!==undefined?{gold}:{}),...(silver!==undefined?{silver}:{}),...(bronze!==undefined?{bronze}:{})};
};

export const postseasonPlaces=(state:GameState,year:number):PostseasonPlaces=>{
  const world=state.proWorld;if(!world)return {};
  if(world.year===year&&world.postseason)return placesFromPostseason(world.postseason);
  const season=world.seasons.find(row=>row.year===year);
  return season?placesFromArchive(season):{};
};

export const medalTier=(places:PostseasonPlaces,teamId:number):MedalTier|undefined=>
  (["gold","silver","bronze"] as const).find(tier=>places[tier]===teamId);

// 리그 화면에서 고를 수 있는 연도: 진행 중인 시즌 + 보관된 프로 시즌(최신순)
export const leagueYears=(state:GameState):number[]=>{
  const years=new Set<number>([state.calendar.seasonYear,...(state.proWorld?.seasons.map(row=>row.year)??[])]);
  return [...years].sort((a,b)=>b-a);
};

// 시즌 결산 시 1·2군 타자·투수 개인 순위 TOP 10을 보관용으로 잘라 둔다
export const snapshotLeaders=(state:GameState):ArchivedLeaderBoard[]=>
  (["first","second"] as const).flatMap(level=>(["batting","pitching"] as const).flatMap(field=>
    leagueLeaders(state,level==="first"?"pro-first":"pro-second",field,proRankingMetricIds[field]).map(({metric,rows})=>({
      level,field,metric:metric.id,
      rows:rows.map(({player,value})=>({playerId:player.id,playerName:player.name,club:player.teamId>=0?player.teamId%10:player.professional?.contract?.club??-1,value})),
    }))));
