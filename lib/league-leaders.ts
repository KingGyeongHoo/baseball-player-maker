import {recordRates} from "./player-records";
import {clubTeam,teamClub} from "./sim/team-ids";
import {pitchingRole} from "./sim/engine";
import {careerLeagueTable} from "./sim/pro-calendar";
import type {GameState,Player,ProLevel,RecordLine} from "./sim/types";
import {createProWarContext} from './sim/pro-war';
import {playerSeasonWar} from './player-season-war';
import {playerSeasons} from './player-records';

export type LeaderField="batting"|"pitching";
export type LeaderMetric={id:string;label:string;value:(r:RecordLine)=>number|null;ascending?:boolean;format?:"rate"|"decimal"|"innings"|"percent";qualified?:boolean};
const batting:LeaderMetric[]=[
  {id:"avg",label:"타율",value:r=>recordRates(r).average,format:"rate",qualified:true},
  {id:"obp",label:"출루율",value:r=>recordRates(r).obp,format:"rate",qualified:true},
  {id:"slg",label:"장타율",value:r=>recordRates(r).slugging,format:"rate",qualified:true},
  {id:"ops",label:"OPS",value:r=>recordRates(r).ops,format:"rate"},
  {id:"SB",label:"도루",value:r=>r.batting.SB??0},
  ...([['HR','홈런'],['H','안타'],['RBI','타점'],['R','득점'],['2B','2루타'],['3B','3루타'],['BB','볼넷'],['AB','타수'],['SO','삼진']] as const).map(([id,label])=>({id,label,value:(r:RecordLine)=>r.batting[id],ascending:id==="SO"})),
];
const pitching:LeaderMetric[]=[
  {id:"era",label:"평균자책점",value:r=>recordRates(r).era,format:"decimal",ascending:true,qualified:true},
  {id:"whip",label:"WHIP",value:r=>recordRates(r).whip,format:"decimal",ascending:true},
  {id:"kRate",label:"탈삼진율",value:r=>r.pitching.BF?r.pitching.SO/r.pitching.BF:null,format:"percent"},
  {id:"outs",label:"이닝",value:r=>r.pitching.outs,format:"innings"},
  {id:"wins",label:"다승",value:r=>r.games?.wins??0},
  {id:"winRate",label:"승률",format:"percent",value:r=>{const wins=r.games?.wins??0;return wins>=10?wins/(wins+(r.games?.losses??0)):null;}},
  {id:"holds",label:"홀드",value:r=>r.games?.holds??0},
  {id:"saves",label:"세이브",value:r=>r.games?.saves??0},
  ...([['SO','탈삼진'],['BF','상대한 타자'],['H','피안타'],['BB','볼넷 허용'],['HR','피홈런'],['R','실점'],['ER','자책점']] as const).map(([id,label])=>({id,label,value:(r:RecordLine)=>r.pitching[id],ascending:!['SO','BF'].includes(id)})),
];
export const leaderMetrics:Record<LeaderField,LeaderMetric[]>={batting,pitching};
pitching.push({id:'losses',label:'패',value:r=>r.games?.losses??0});
for(const field of ['batting','pitching'] as const)leaderMetrics[field].push({id:'WAR',label:'WAR',format:'decimal',value:()=>null});
export const proRankingMetricIds={batting:['avg','H','HR','RBI','R','SB','obp','slg'],pitching:['wins','era','SO','winRate','holds','saves']} as const;
export type LeaderRow={player:Player;value:number;sample:number};
const battingCountingTitles=new Set(['H','HR','RBI','R','SB']);

export function eligibleLeaderSample(records:RecordLine,field:LeaderField,metric:LeaderMetric,requiredSample:number){
  const sample=field==='batting'?records.batting.PA:records.pitching.outs;
  const appeared=sample>0||(field==='batting'
    ?battingCountingTitles.has(metric.id)&&(metric.value(records)??0)>0
    :records.pitching.BF>0||(records.games?.pitching??0)>0);
  return appeared&&(!metric.qualified||sample>=requiredSample)?sample:null;
}

// Pitching samples are recorded as outs: one out per team game is G / 3 innings.
export function requiredLeaderSample(player:Player,field:LeaderField,games:number,pro=true,level:ProLevel='first'){
  if(field==="batting")return pro?Math.floor(games*(level==='first'?31:27)/10):Math.max(1,Math.ceil(games*3.1));
  const role=pitchingRole(player),bullpen=role==="중간계투"||role==="마무리";
  return Math.max(1,Math.ceil(games*(pro&&bullpen?1:3)));
}

export function leaderQualification(state:GameState,player:Player,competition:string,field:LeaderField){
  const level=competition==='pro-first'?'first':'second';
  const table=careerLeagueTable(state.calendar,competition),team=player.teamId>=0?clubTeam(teamClub(player.teamId),level==='second'?1:0):undefined;
  const row=table.find(row=>row.teamId===team),games=row?row.played:Math.max(0,...table.map(row=>row.played));
  const record=player.seasonByLevel?.[level],current=field==='batting'?(record?.batting.PA??0):(record?.pitching.outs??0);
  const required=requiredLeaderSample(player,field,games,true,level);
  return {games,current,required,qualified:games>0&&current>=required};
}

export function leagueLeaders(state:GameState,competition:string,field:LeaderField,metricIds?:readonly string[]){
  const pro=state.careerMode==="pro",level=competition==="pro-first"?"first":"second";
  const warContext=pro?createProWarContext(state):undefined;
  const games=new Map(careerLeagueTable(state.calendar,competition).map(row=>[row.teamId,row.wins+row.losses+row.draws]));
  const maxGames=Math.max(0,...games.values());
  const participants=new Set(state.calendar.competitions.find(c=>c.id===competition)?.participantTeamIds??[]);
  const candidates=state.players.filter(p=>p.professional?.employment!=="retired").map(player=>{
    const records=pro?player.seasonByLevel?.[level]:participants.has(player.teamId)?player.seasonStats:undefined;
    const teamId=pro?clubTeam(teamClub(player.teamId),level==="second"?1:0):player.teamId;
    const teamGames=(player.teamId>=0?games.get(teamId):undefined)??maxGames;
    return {player,records,requiredSample:requiredLeaderSample(player,field,teamGames,pro,level)};
  });
  return leaderMetrics[field].filter(metric=>!metricIds||metricIds.includes(metric.id)).map(metric=>({metric,rows:candidates.flatMap(({player,records,requiredSample})=>{
    if(!records)return [];
    const sample=eligibleLeaderSample(records,field,metric,requiredSample);
    if(sample===null)return [];
    const season=metric.id==='WAR'?playerSeasons(player,state.calendar.seasonYear).find(r=>r.year===state.calendar.seasonYear):undefined;
    const contribution=season&&pro?playerSeasonWar(player,season,level,'all',warContext):null;
    const value=metric.id==='WAR'?(contribution?.[field]??null):metric.value(records);
    return value===null||!Number.isFinite(value)?[]:[{player,value,sample}];
  }).sort((a,b)=>(metric.ascending?a.value-b.value:b.value-a.value)||b.sample-a.sample||a.player.id.localeCompare(b.player.id)).slice(0,10)}));
}
