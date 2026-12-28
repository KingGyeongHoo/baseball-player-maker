// 게임에서 빠지는 선수(은퇴·미지명·졸업)의 연도별 최종 기록 보관함.
// 한 명을 문자열 하나로 접어 두므로 진행 중 상태 복사에 부담이 거의 없다. 한 번 넣은 기록은 바뀌지 않는다.
import {championshipSeasons} from './career-summary';
import {militarySeasonClub} from './military-display';
import type {PlayerSeason} from './player-records';
import {playerSeasonWar} from './player-season-war';
import {teamById} from './sim/club-names';
import {emptyRecord,mergeRecord} from './sim/engine';
import {createProWarContext} from './sim/pro-war';
import type {DraftPick,GameState,Player,RecordLine} from './sim/types';

/** retired 프로 은퇴 · undrafted 미지명 · drafted 지명(이후 기록 없음) · school 고교 재학 · college 대학 */
export type DepartureKind='retired'|'undrafted'|'drafted'|'school'|'college';
export const departureLabels:Record<DepartureKind,string>={retired:'은퇴',undrafted:'미지명',drafted:'지명',school:'고교 재학',college:'대학'};
export type DepartedPlayer={id:string;kind:DepartureKind;/** 마지막 시즌 */year:number;/** 마지막 소속(지명 선수는 지명 구단) */team:string;player:Player;seasons:PlayerSeason[];championYears:number[]};

const battingKeys=['PA','AB','H','2B','3B','HR','BB','SO','R','RBI','SB','CS'] as const;
const pitchingKeys=['BF','outs','H','BB','SO','HR','R','ER'] as const;
const gameKeys=['batting','pitching','wins','losses','holds','saves'] as const;
const modes=[undefined,'college','pro'] as const;
const warScopes=['first','second','postseason','farmPostseason'] as const;
type PackedLine=0|[batting:number[]|0,pitching:number[]|0,games?:(number|null)[]];
type PackedRow=[year:number,grade:number,mode:number,age:number,team:string|0,total:PackedLine,first:PackedLine,second:PackedLine,postseason:PackedLine,farmPostseason:PackedLine,war:([number,number]|0)[]];
type Packed=[version:1,name:string,kind:DepartureKind,team:string,position:Player['position'],role:Player['primaryRole'],twoWay:[Player['position'],Player['position']]|0,throws:string,bats:string,age:number,grade:number,schoolAwards:Player['schoolAwards']|0,champion:number[],rows:PackedRow[]];

const appeared=(r?:RecordLine)=>!!r&&(r.batting.PA>0||r.pitching.BF>0||Object.values(r.games??{}).some(n=>!!n));
const trim=(n:(number|null)[])=>{let end=n.length;while(end&&!n[end-1])end--;return n.slice(0,end);};
function packLine(r?:RecordLine):PackedLine{
  if(!appeared(r))return 0;
  const batting=trim(battingKeys.map(k=>r!.batting[k]??0)) as number[],pitching=trim(pitchingKeys.map(k=>r!.pitching[k])) as number[],games=r!.games?gameKeys.map(k=>r!.games![k]??null):undefined;
  return [batting.length?batting:0,pitching.length?pitching:0,...(games?[games]:[])] as PackedLine;
}
function unpackLine(line:PackedLine):RecordLine{
  const r=emptyRecord();if(!line)return r;
  battingKeys.forEach((k,i)=>{const n=(line[0]||[])[i]??0;if(n||k!=='SB'&&k!=='CS')r.batting[k]=n;});
  pitchingKeys.forEach((k,i)=>{r.pitching[k]=(line[1]||[])[i]??0;});
  if(line[2])r.games=Object.fromEntries(gameKeys.flatMap((k,i)=>line[2]![i]==null?[]:[[k,line[2]![i]!]]));
  return r;
}
const bothLevels=(first:RecordLine,second:RecordLine)=>{const total=emptyRecord();mergeRecord(total,first);mergeRecord(total,second);return total;};

/** 연도별 행. 아직 커리어에 옮기지 않은 이번 시즌 기록도 포함한다 */
function finalSeasons(s:GameState,p:Player):PlayerSeason[]{
  const rows:PlayerSeason[]=p.career.map(row=>({...row,current:false}));
  if(!p.career.some(row=>row.year===s.calendar.seasonYear)&&appeared(p.seasonStats))rows.push({year:s.calendar.seasonYear,grade:p.grade,current:false,records:p.seasonStats,schoolName:teamById(s,p.teamId)?.name,
    ...(p.careerMode?{careerMode:p.careerMode,age:p.age}:{}),...(p.seasonByLevel?{byLevel:p.seasonByLevel}:{}),...(p.seasonPostseason?{postseason:p.seasonPostseason}:{}),...(p.seasonFarmPostseason?{farmPostseason:p.seasonFarmPostseason}:{})});
  return rows.sort((a,b)=>a.year-b.year);
}
function pack(s:GameState,p:Player,kind:DepartureKind,team:string|undefined,context:ReturnType<typeof createProWarContext>|undefined):string|undefined{
  const seasons=finalSeasons(s,p);
  if(!seasons.some(row=>appeared(row.records)||appeared(row.postseason)||appeared(row.farmPostseason)))return undefined;
  // 방출 뒤 무소속으로 은퇴했어도 마지막으로 몸담은 팀을 남긴다
  let previous='',lastTeam='무소속';
  const rows=seasons.map((row):PackedRow=>{
    const name=(row.careerMode==='pro'?militarySeasonClub(p,row.year,row.schoolName,row.records):row.schoolName)??'무소속',same=name===previous;previous=name;if(row.schoolName&&row.schoolName!=='무소속')lastTeam=row.schoolName;
    const first=packLine(row.byLevel?.first),second=packLine(row.byLevel?.second),total=packLine(row.records);
    // 1군+2군 합과 같은 시즌 합계는 다시 계산할 수 있으므로 생략한다
    const derived=!!row.byLevel&&JSON.stringify(packLine(bothLevels(row.byLevel.first,row.byLevel.second)))===JSON.stringify(total);
    const war=row.careerMode==='pro'?warScopes.map((scope):[number,number]|0=>{
      const records=scope==='postseason'||scope==='farmPostseason'?row[scope]:row.byLevel?.[scope];if(!appeared(records))return 0;
      const value=playerSeasonWar(p,{...row,records:records!},scope,'all',context);return value?[+value.batting.toFixed(3),+value.pitching.toFixed(3)]:0;
    }):[];
    return [row.year,row.grade,Math.max(0,modes.indexOf(row.careerMode)),row.age??0,same?0:name,derived?0:total,first,second,packLine(row.postseason),packLine(row.farmPostseason),war];
  });
  const packed:Packed=[1,p.name,kind,team??lastTeam,p.position,p.primaryRole,p.twoWay?[p.twoWay.pitchingPosition,p.twoWay.battingPosition]:0,p.throws??'R',p.bats??'R',p.age??16+seasons.at(-1)!.grade,seasons.at(-1)!.grade,p.schoolAwards?.length?p.schoolAwards:0,
    championshipSeasons(s,p).map(row=>row.year),rows];
  return JSON.stringify(packed);
}
/** 곧 선수단에서 빠질 선수들의 기록을 보관한다. 출전 기록이 전혀 없는 선수와 내 선수는 제외 */
export function archiveDepartures(s:GameState,players:Player[],classify:(p:Player)=>{kind:DepartureKind;team?:string}){
  const added:Record<string,string>={},context=players.some(p=>p.professional)?createProWarContext(s):undefined;
  for(const p of players){
    if(p.id===s.playerId)continue;
    const {kind,team}=classify(p),text=pack(s,p,kind,team,context);if(text)added[p.id]=text;
  }
  // 상태끼리 이 객체를 공유하므로 고치지 않고 새로 만든다
  if(Object.keys(added).length)s.departedRecords={...s.departedRecords,...added};
}
/** 고교·대학을 떠나는 시점의 구분. 졸업반은 그해 드래프트 지명 여부로 나눈다 */
export function schoolDeparture(draft:DraftPick[]){
  const picks=new Map(draft.map(pick=>[pick.playerId,pick.club]));
  return (p:Player):{kind:DepartureKind;team?:string}=>p.careerMode==='college'?{kind:'college'}
    :p.grade<3?{kind:'school'}:picks.has(p.id)?{kind:'drafted',team:picks.get(p.id)}:{kind:'undrafted'};
}
function unpack(id:string,text:string):DepartedPlayer|undefined{
  let value:Packed;try{value=JSON.parse(text);}catch{return undefined;}
  if(!Array.isArray(value)||value[0]!==1||!Array.isArray(value[13]))return undefined;
  const [,name,kind,team,position,primaryRole,twoWay,throws,bats,age,grade,schoolAwards,championYears,rows]=value;
  let previous='';
  const seasons=rows.map(([year,rowGrade,mode,rowAge,rowTeam,total,first,second,postseason,farmPostseason,war]):PlayerSeason=>{
    previous=rowTeam||previous;const careerMode=modes[mode],pro=careerMode==='pro',byLevel=pro?{first:unpackLine(first),second:unpackLine(second)}:undefined;
    return {year,grade:rowGrade,current:false,schoolName:previous,records:total||!byLevel?unpackLine(total):bothLevels(byLevel.first,byLevel.second),
      ...(careerMode?{careerMode,age:rowAge}:{}),...(byLevel?{byLevel,postseason:unpackLine(postseason),farmPostseason:unpackLine(farmPostseason)}:{}),
      ...(pro?{archivedWar:Object.fromEntries(warScopes.flatMap((scope,i)=>war[i]?[[scope,{batting:(war[i] as [number,number])[0],pitching:(war[i] as [number,number])[1]}]]:[]))}:{})};
  });
  const last=seasons.at(-1);if(!last)return undefined;
  // 기록 화면이 읽는 항목만 갖춘 선수. 경기·평가 계산에는 넣지 않는다
  const player={id,name,position,primaryRole,eligiblePositions:[position],throws,bats,age,grade,teamId:-1,career:[],seasonStats:emptyRecord(),
    ...(last.careerMode?{careerMode:last.careerMode}:{}),...(twoWay?{twoWay:{pitchingPosition:twoWay[0],battingPosition:twoWay[1]}}:{}),...(schoolAwards?{schoolAwards}:{})} as unknown as Player;
  return {id,kind,year:last.year,team,player,seasons,championYears};
}
export function departedPlayer(state:Pick<GameState,'departedRecords'>,id:string|null|undefined){
  const text=id&&state.departedRecords&&Object.hasOwn(state.departedRecords,id)?state.departedRecords[id]:undefined;return text?unpack(id!,text):undefined;
}
export const departedPlayers=(state:Pick<GameState,'departedRecords'>)=>Object.entries(state.departedRecords??{}).flatMap(([id,text])=>unpack(id,text)??[]);
/** 현역이거나 보관된 기록이 있어 기록 화면을 열 수 있는 선수 */
export const hasPlayerRecords=(state:GameState,id:string|undefined)=>!!id&&(state.players.some(p=>p.id===id)||!!state.departedRecords&&Object.hasOwn(state.departedRecords,id));
export const validDepartedRecords=(value:unknown)=>value===undefined||!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.values(value).every(text=>typeof text==='string'&&text.startsWith('[1,'));
