import type {ProSeries} from "./sim/pro-types";
import {isFirstTeam,isLowerTeam,teamClub} from "./sim/team-ids";
import type {GameState} from "./sim/types";
import {teamById,clubLabel} from "./sim/club-names";

export const postseasonRounds=[
  {stage:"wildcard",id:"wildcard",label:"와일드카드",target:2,games:2,seed:3,from:null,home:[0,0]},
  {stage:"semi",id:"semi",label:"준플레이오프",target:3,games:5,seed:2,from:"wildcard",home:[0,0,1,1,0]},
  {stage:"playoff",id:"playoff",label:"플레이오프",target:3,games:5,seed:1,from:"semi",home:[0,0,1,1,0]},
  {stage:"final",id:"final",label:"한국시리즈",target:4,games:7,seed:0,from:"playoff",home:[0,0,1,1,1,0,0]},
] as const;
export const postseasonRound=(stage:ProSeries["stage"])=>postseasonRounds.find(round=>round.stage===stage)!;
// 예정 경기를 모두 치를 때 1차전부터 마지막 차전까지의 일수(같은 홈 연속은 다음 날, 구장 이동은 하루 휴식)
export const postseasonPlannedSpan=(stage:ProSeries["stage"])=>{
  const {home}=postseasonRound(stage);
  return home.slice(1).reduce((days:number,club,i)=>days+(club===home[i]?1:2),0);
};

export function postseasonSeriesResult(state:GameState,series:ProSeries){
  if(series.stage!=='wildcard')return {wins:series.wins,draws:0,drawAdvance:false};
  const year=state.proWorld?.year??state.calendar.seasonYear;
  const games=state.calendar.events.filter(game=>game.competitionId===`pro-playoffs-${series.id}`&&['completed','forfeit'].includes(game.status));
  const processed=series.processedGame??(series.winner!==undefined?series.game-1:-1);
  const complete=processed>=0&&Array.from({length:processed+1},(_,i)=>`${year}:${series.id}:${i}`).every(id=>games.some(game=>game.id===id));
  const wins:[number,number]=complete?[1,0]:[...series.wins],draws=games.filter(game=>game.status==='completed'&&game.score[0]===game.score[1]).length;
  if(complete)for(const game of games){
    const winner=game.status==='forfeit'?(game.forfeitTeamId===game.homeTeamId?game.awayTeamId:game.homeTeamId):game.score[0]===game.score[1]?undefined:game.score[0]>game.score[1]?game.homeTeamId:game.awayTeamId;
    if(winner!==undefined)wins[series.clubs.indexOf(winner)]++;
  }
  return {wins,draws,drawAdvance:series.winner===series.clubs[0]&&draws>0&&wins[0]<series.target};
}

export function regularSeasonFinishText(team:string,rank:number,firstTeam:boolean){
  const qualified=rank>=1&&rank<=5;
  const last=team.charCodeAt(team.length-1),subject=last>=0xac00&&last<=0xd7a3&&(last-0xac00)%28!==0?"은":"는";
  const title=rank===1?`${team} 정규시즌 우승!`:qualified?`${team} 포스트시즌 진출 성공 !`:`${team}${subject} 포스트 시즌 진출에 실패했습니다.`;
  const entry=rank===1?"1위로 한국시리즈에 진출합니다":rank===2?"2위로 플레이오프에 진출합니다.":rank===3?"3위로 준플레이오프에 직행합니다":rank===4||rank===5?`${rank}위로 와일드카드 결정전에 진출합니다`:"포스트시즌 종료 후 시즌이 종료됩니다.";
  const message=[entry,...(firstTeam?[]:["아쉽게도 포스트시즌 엔트리에는 등록되지 못했습니다"])].filter(Boolean).join("\n\n");
  return {title,message};
}

export function regularSeasonFinishNotice(state:GameState){
  const p=state.players.find(player=>player.id===state.playerId)!;
  const club=p.teamId>=0?teamClub(p.teamId):p.professional?.contract?.club??state.postSchool?.pro?.club??null;
  const rank=(state.proWorld?.postseason?.seeds.indexOf(club??-1)??-1)+1;
  const team=club===null?"무소속":clubLabel(state,club,"무소속");
  const notice=regularSeasonFinishText(team,rank,isFirstTeam(p.teamId));
  if(state.proWorld?.postseasonExpansion?.calledUp.includes(p.id))notice.message+='\n\n포스트시즌 특별 엔트리에 선발되어 1군으로 합류했습니다.';
  return notice;
}

export function professionalSeasonFinishNotice(state:GameState,year=state.proWorld?.year??state.calendar.seasonYear){
  const world=state.proWorld,archived=world?.seasons.find(season=>season.year===year);
  const player=state.players.find(p=>p.id===state.playerId);
  if(player&&isLowerTeam(player.teamId)){
    const winner=archived?.farmChampion??(world?.year===year?world.farmPostseason?.champion:undefined);
    const team=winner==null?'미정':teamById(state,winner)?.name??'미정';
    return {title:winner==null?`${year} 2군 시즌 결산`:`${team} 2군 챔피언결정전 우승!`,message:`${year} 시즌이 종료되었습니다. 2군 포스트시즌 성적은 정규시즌 기록과 별도로 보관합니다. 이제 다음 시즌을 준비할 시간입니다.`};
  }
  const champion=archived?archived.champion:world?.year===year?world.postseason?.champion:undefined;
  const team=champion==null?"미정":clubLabel(state,champion,"미정");
  return {title:`${team} 한국시리즈 우승!`,message:`${year} 시즌이 종료되었습니다. 이제 다음 시즌을 준비할 시간입니다.`};
}
