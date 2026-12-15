import type {GameState} from "./sim/types";
import {teamClub} from "./sim/team-ids";
import type {ArchivedLeaderBoard,ProPostseason,ProSeasonArchive,SeasonRetiree} from "./sim/pro-types";
import {leagueLeaders,proRankingMetricIds} from "./league-leaders";
import {clubName} from "./sim/pro-world";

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
      rows:rows.map(({player,value})=>({playerId:player.id,playerName:player.name,club:player.teamId>=0?teamClub(player.teamId):player.professional?.contract?.club??-1,value})),
    }))));

// 리그 화면에 표시할 그해 은퇴 선수. 요약이 없는 예전 세이브는 은퇴 뉴스(최근 300건)에서 이름·사유만 복원한다
export type LeagueRetiree=Partial<Omit<SeasonRetiree,"name"|"reason">>&Pick<SeasonRetiree,"name"|"reason">;
export const seasonRetirees=(state:GameState,year:number):LeagueRetiree[]=>{
  const world=state.proWorld;if(!world)return [];
  const saved=world.seasons.find(row=>row.year===year)?.retirees;
  if(saved?.length)return saved;
  // 예전 세이브: 은퇴식·투어·영구결번 기록은 계속 남아 있으므로 예우를 받은 선수는 그 기록으로 복원한다
  const honored=new Map<string,LeagueRetiree>();
  for(const row of world.retirementHonors??[])if(Number(row.date.slice(0,4))===year)honored.set(row.playerId,{playerId:row.playerId,name:row.playerName,club:row.club,proYears:row.seasons,reason:""});
  for(const row of world.retiredNumbers??[])if(Number(row.date.slice(0,4))===year&&!honored.has(row.playerId))honored.set(row.playerId,{playerId:row.playerId,name:row.playerName,club:row.club,proYears:row.criteria?.seasons,reason:""});
  const fromNews=world.news.flatMap(row=>{
    if(Number(row.date.slice(0,4))!==year)return [];
    const injury=row.id.startsWith("injury-retired:")?/^(.+?) · 부상으로 은퇴 · (.+)$/.exec(row.text):null;
    const regular=row.id.startsWith("retirement:")?/^(.+?) 은퇴 · (.+)$/.exec(row.text):null;
    const match=injury??regular;if(!match)return [];
    const playerId=row.id.slice(row.id.indexOf(":")+1);
    return honored.has(playerId)?[]:[{playerId,name:match[1],reason:match[2]}];
  });
  return [...honored.values(),...fromNews];
};

// 은퇴 예우 문구: 영구결번 > 은퇴 투어 > 은퇴식 중 가장 높은 하나만, 해당 없으면 빈칸
export const retireeHonorText=(state:GameState,playerId?:string):string=>{
  const world=state.proWorld;if(!world||!playerId)return "";
  const number=world.retiredNumbers?.find(row=>row.playerId===playerId);
  if(number)return `${clubName(state,number.club)}의 ${number.number}번, 영구결번으로 전설이 되다`;
  const honor=world.retirementHonors?.find(row=>row.playerId===playerId);
  if(honor?.tour)return "전국 구장을 도는 은퇴 투어, 기립박수 속에 작별하다";
  if(honor?.ceremony)return "팬들의 함성 속 은퇴식, 마지막 인사를 건네다";
  return "";
};
