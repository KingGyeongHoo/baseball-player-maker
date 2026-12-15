import { addDays } from "./engine";
import { leagueTable } from "./calendar";
import {threeGameSchedule} from "./pro-schedule";
import {allstarDates} from "./pro-allstar-calendar";
import {springSchedule} from './pro-spring';
import {farmSchedule} from './pro-farm-schedule';
import type { Calendar, Competition, Game } from "./types";
import {farmDivision,farmDivisionNames,farmLeagueClubs,regularClubCount,secondTeamOf,teamClub,type FarmDivision} from "./team-ids";
export function careerLeagueTable(calendar:Calendar,id:string) {return leagueTable(calendar,id);}

function schedule(year: number, ids: number[], cycles: number, weekdays: number[], start: string, id: string) {
  const games: Game[] = [], ring = [...ids];
  let date = `${year}-${start}`;
  for (let cycle = 0; cycle < cycles; cycle++) for (let round = 0; round < ids.length - 1; round++) {
    while (!weekdays.includes(new Date(`${date}T00:00:00Z`).getUTCDay())) date = addDays(date, 1);
    for (let i = 0; i < ids.length / 2; i++) {
      const pair = [ring[i], ring[ids.length - 1 - i]];
      if ((cycle + round) % 2) pair.reverse();
      games.push({ id: `${year}-${id}-${cycle}-${round}-${i}`, date, homeTeamId: pair[0], awayTeamId: pair[1], competitionId: id,
        round: cycle * (ids.length - 1) + round + 1, rulesetId: "career-league-v0.6", status: "scheduled", score: [0, 0], innings: [[], []], lineup: [], boxScore: {} });
    }
    ring.splice(1, 0, ring.pop()!); date = addDays(date, 1);
  }
  return games;
}
/** 2군 리그 지구 구성(북부·남부). 12팀 리그에서만 쓴다 */
export function farmDivisions(ids:number[]){return (['north','south'] as FarmDivision[]).map(id=>({id,name:farmDivisionNames[id],teamIds:ids.filter(team=>farmDivision(teamClub(team))===id)}));}
/** farmLeague=true이면 2군 리그가 12팀(포항·문경 포함) 지구제다 */
export function developmentCalendar(year: number, pro: boolean, farmLeague = false): Calendar {
  const farmIds=(farmLeague?farmLeagueClubs:Array.from({ length: regularClubCount }, (_, i) => i)).map(secondTeamOf),divisions=farmLeague?farmDivisions(farmIds):undefined;
  const definitions = pro ? [{ id: "pro-first", name: "프로 정규리그", ids: Array.from({ length: regularClubCount }, (_, i) => i), cycles: 16, weekdays: [0,2,3,4,5,6] },
    { id: "pro-second", name: "프로 2군 육성리그", ids: farmIds, cycles: 13, weekdays: [0,1,2,3,5,6] }]
    : [{ id: "college", name: "대학 육성리그", ids: Array.from({ length: 12 }, (_, i) => i), cycles: 4, weekdays: [2,4,6] }];
  const events = definitions.flatMap(c => pro?c.id==='pro-second'?farmSchedule(year,c.ids,'03-22',divisions?[divisions[0].teamIds,divisions[1].teamIds]:undefined):threeGameSchedule(year,c.ids,c.cycles,"03-22",c.id,true):schedule(year, c.ids, c.cycles, c.weekdays, "03-22", c.id)).sort((a,b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const competitions: Competition[] = definitions.map(c => ({ id: c.id, name: c.name, kind: "league", startDate: events.find(g => g.competitionId === c.id)!.date,
    endDate: events.filter(g => g.competitionId === c.id).at(-1)!.date, entryRule: "가상 구단·게임용 라운드 로빈 일정", participantTeamIds: c.ids, initialized: true,
    round: 0, roundDates: [], byes: [], championTeamId: null, ...(c.id==="pro-second"&&divisions?{divisions}:{}) }));
  if(pro){events.push(...springSchedule(year));events.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));competitions.push({id:"pro-spring",name:"프로 시범경기",kind:"league",startDate:`${year}-03-04`,endDate:`${year}-03-20`,entryRule:"팀당 9경기 · 격일 · 모든 군 출전 가능",participantTeamIds:Array.from({length:regularClubCount},(_,i)=>i),initialized:true,round:0,roundDates:[],byes:[],championTeamId:null});}
  const seasonEnd = events.at(-1)!.date, trainingDays: string[] = [];
  for (let day = `${year}-${pro?"02":"03"}-01`; day <= seasonEnd; day = addDays(day, 1)) {
    const rest=allstarDates(year);if(pro&&day>=rest.restStart&&day<=rest.restEnd)continue;
    const weekday=new Date(`${day}T00:00:00Z`).getUTCDay();if (pro?weekday!==1:![0,6].includes(weekday)) trainingDays.push(day);
  }
  return { ...(pro?{proSeriesVersion:1 as const,proAllstarScheduleVersion:1 as const,proFarmScheduleVersion:1 as const,proSpringScheduleVersion:1 as const}:{}),seasonYear: year, sourceKind: "fictional", sourceUrl: "", referenceYear: year, competitions, events, trainingDays, draftDate: seasonEnd, seasonEnd };
}
