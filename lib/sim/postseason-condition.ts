import {statKeys,type GameState,type Stats} from './types';

// 1군 포스트시즌 팀 컨디션(2026-12-10 사용자 지정).
// 경기를 치를 때마다 능력치가 1.5%씩 떨어지고, 경기가 없는 날(이동일·휴식일)마다 1%씩 회복한다.
// 원래 능력치(0%)를 넘어서 오르지는 않는다. 포스트시즌 첫 경기는 모든 팀이 0%로 시작한다.
export const POSTSEASON_CONDITION={gamePenalty:1.5,dailyRecovery:1} as const;

const dayNumber=(date:string):number=>Date.parse(`${date}T00:00:00Z`)/86_400_000;
// 두 날짜 사이에 경기가 없는 날 수만큼 회복한다
const recover=(condition:number,from:string,to:string):number=>
  Math.min(0,condition+Math.max(0,dayNumber(to)-dayNumber(from)-1)*POSTSEASON_CONDITION.dailyRecovery);

// 팀이 치른 경기 날짜로 `date` 경기 직전 컨디션(%, 0 이하)을 계산한다
export const postseasonCondition=(gameDates:readonly string[],date:string):number=>{
  const played=gameDates.filter(day=>day<date).sort();
  const last=played.reduce<{condition:number;previous?:string}>((state,day)=>({
    condition:(state.previous?recover(state.condition,state.previous,day):state.condition)-POSTSEASON_CONDITION.gamePenalty,
    previous:day,
  }),{condition:0});
  return last.previous?recover(last.condition,last.previous,date):0;
};

// 실제로 치른(기권 제외) 1군 포스트시즌 경기만 센다
export const teamPostseasonCondition=(s:GameState,teamId:number,date:string):number=>
  postseasonCondition(s.calendar.events
    .filter(game=>game.competitionId.startsWith('pro-playoffs-')&&game.status==='completed'&&(game.homeTeamId===teamId||game.awayTeamId===teamId))
    .map(game=>game.date),date);

// 피로 감점과 같은 범위(체력·회복 제외)의 능력치에 컨디션 배율을 곱한다
export const withPostseasonCondition=(stats:Stats,condition:number):Stats=>condition>=0?stats:
  Object.fromEntries(statKeys.map(key=>[key,key==='stamina'||key==='recovery'?stats[key]:stats[key]*(1+condition/100)])) as Stats; // fromEntries는 키 타입을 잃으므로 statKeys 전체를 채운 뒤 단언
