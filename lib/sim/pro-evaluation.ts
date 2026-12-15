import {clamp,emptyRecord,isPitcher,mergeRecord,ops,ovr,positions,roleScore,proSelectionScore} from "./engine";
import type {GameState,Player,Position,ProLevel,RecordLine} from "./types";
import type {ProAward,ProIndividualAward} from "./pro-types";
import {individualAwards} from './pro-individual-awards';
import {createProWarContext,levelWarValue,proWarAssessment,type ProWarContext} from './pro-war';
import {clubAwardNames} from './pro-career-evaluation';
import {injuryRiskAssessment} from './injury-system';
import {farmLeagueClubs,hasFirstTeam,inClub,teamClub} from "./team-ids";
import {militaryAwardBlocked} from "./military-rules";

export function performanceValue(p:Player,records:RecordLine,farm=false) {
  const r=records,pit=r.pitching,b=r.batting;
  const value=isPitcher(p.primaryRole)?pit.BF?50+((pit.SO-1.5*pit.BB-2*pit.HR)/pit.BF-.13)*120:50:b.PA?50+((ops(r)??.72)-.72)*65:50;
  return clamp(value,0,farm?70:100);
}
export function contractValue(p:Player,year:number,date=`${year}-12-31`) {
  const rows=[{year,first:p.seasonByLevel?.first,second:p.seasonByLevel?.second},...p.career.filter(r=>r.careerMode==="pro").map(r=>({year:r.year,first:r.byLevel?.first,second:r.byLevel?.second}))];
  let performance=0,weights=0;
  for(let ago=0;ago<3;ago++){const r=rows.find(r=>r.year===year-ago);if(!r)continue;const weight=[.6,.3,.1][ago],first=r.first??emptyRecord(),second=r.second??emptyRecord();
    const n=isPitcher(p.primaryRole)?first.pitching.outs/3:first.batting.PA,target=isPitcher(p.primaryRole)?30:100,blend=Math.min(1,n/target);
    performance+=weight*(blend*performanceValue(p,first)+(1-blend)*performanceValue(p,second,true));weights+=weight;
  }
  const age=p.age??19,potential=age<=23?80:age<=29?65:Math.max(15,65-(age-29)*5),availability=100-p.fatigue*.3;
  return .45*(weights?performance/weights:50)+.3*roleScore(p)+.1*potential+.1*availability+.05*proSelectionScore(p)-injuryRiskAssessment(p,date).interestPenalty;
}
function recordAwardMerit(r:RecordLine,league:RecordLine,pitching:boolean) {
  const b=r.batting,q=r.pitching,n=pitching?q.outs/3:b.PA;
  const raw=pitching?q.outs?((league.pitching.outs?league.pitching.ER*27/league.pitching.outs:4.5)-q.ER*27/q.outs)*n*.4+q.SO*.2-q.BB*.15:0
    :((ops(r)??0)-(ops(league)??.72))*n+(b.HR+b.RBI)*.15;
  return {raw,n,pitching};
}
export const rookieRulesVersion=2;
const rookieRecordThreshold={batting:60,pitching:30*3};
export function rookieEligibility(p:Player,year:number,field:'batting'|'pitching'){
  const entry=p.professional?.rookieYear,prior=emptyRecord();
  for(const row of p.career)if(row.careerMode==='pro'&&row.year<year&&row.byLevel)mergeRecord(prior,row.byLevel.first);
  const season=entry===undefined?0:year-entry+1;
  return season>=1&&season<=5&&(field==='batting'?prior.batting.PA<=60:prior.pitching.outs<=90);
}
export function rookieOfYearAward(s:GameState):ProAward|undefined{
  const year=s.calendar.seasonYear,players=s.players.filter(p=>p.professional&&p.seasonByLevel),league=emptyRecord();
  for(const p of players)mergeRecord(league,p.seasonByLevel!.first);
  const merits=players.flatMap(p=>(['batting','pitching'] as const).flatMap(field=>{
    const records=p.seasonByLevel!.first,sample=field==='batting'?records.batting.PA:records.pitching.outs;
    return sample>=rookieRecordThreshold[field]?[{p,field,...recordAwardMerit(records,league,field==='pitching')}]:[];
  }));
  const ranked=merits.filter(row=>rookieEligibility(row.p,year,row.field)).map(row=>{
    const group=merits.filter(other=>other.field===row.field),mean=group.reduce((sum,m)=>sum+m.raw,0)/group.length;
    const sd=Math.sqrt(group.reduce((sum,m)=>sum+(m.raw-mean)**2,0)/group.length);
    return {...row,score:(sd?(row.raw-mean)/sd:0)*10+Math.log1p(row.n)*3};
  }).sort((a,b)=>b.score-a.score||b.n-a.n||a.p.id.localeCompare(b.p.id));
  const best=ranked[0];
  return best?{year,kind:'신인왕',category:'rookie',playerId:best.p.id,playerName:best.p.name,club:awardClub(best.p),value:best.score,field:best.field,records:structuredClone(best.p.seasonByLevel!.first)}:undefined;
}
export const goldGlovePositions=["P","C","1B","2B","3B","SS","LF","CF","RF","DH"] as const;
// 외야 골든글러브 자리: 순위 1~3위가 차례로 LF·CF·RF 자리에 배치된다
export const goldGloveOutfield:readonly string[]=["LF","CF","RF"];
// Full-season first-team qualification is 446 PA; two thirds requires 298 DH PA.
export const goldGloveDhMinimumPA=Math.ceil(Math.floor(144*3.1)*2/3);
const awardClub=(p:Player)=>p.teamId<0?p.professional!.contract?.club??p.professional!.firstClub:teamClub(p.teamId);
export function goldGloveAwards(s:GameState):ProAward[]{
  const players=s.players.filter(p=>p.professional&&p.seasonByLevel),league=emptyRecord();
  for(const p of players)mergeRecord(league,p.seasonByLevel!.first);
  const starts=new Map<string,Map<Position,number>>(),dhPA=new Map<string,number>();
  for(const game of s.calendar.events){if(game.competitionId!=="pro-first"||game.exhibition||game.tiebreaker||game.status!=="completed"||!game.date.startsWith(`${s.calendar.seasonYear}-`))continue;
    for(const [id,row] of Object.entries(game.proAppearances??{})){
      if(row.level!=="first")continue;
      if(row.startedField){const counts=starts.get(id)??new Map<Position,number>();counts.set(row.position,(counts.get(row.position)??0)+1);starts.set(id,counts);}
      // Legacy starts can be recovered from the actual game's box score.
      const plateAppearances=row.dhPA??(row.startedField&&row.position==='DH'?game.boxScore?.[id]?.batting.PA??0:0);
      dhPA.set(id,(dhPA.get(id)??0)+plateAppearances);
    }
  }
  const position=(p:Player)=>{const counts=starts.get(p.id);return counts?.size?[...counts].sort((a,b)=>b[1]-a[1]||goldGlovePositions.indexOf(a[0] as typeof goldGlovePositions[number])-goldGlovePositions.indexOf(b[0] as typeof goldGlovePositions[number]))[0][0]:p.position;};
  const rank=(slot:typeof goldGlovePositions[number])=>{
    const pitching=slot==="P",outfield=goldGloveOutfield.includes(slot);
    return players.filter(p=>!militaryAwardBlocked(p,s.calendar.seasonYear)).filter(p=>pitching?p.seasonByLevel!.first.pitching.outs>=90:slot==='DH'?p.seasonByLevel!.first.batting.PA>=goldGloveDhMinimumPA&&(dhPA.get(p.id)??0)>=goldGloveDhMinimumPA:p.seasonByLevel!.first.batting.PA>=200&&(outfield?goldGloveOutfield.includes(position(p)):position(p)===slot))
      .map(p=>({p,...recordAwardMerit(p.seasonByLevel!.first,league,pitching)})).sort((a,b)=>b.raw-a.raw||b.n-a.n||a.p.id.localeCompare(b.p.id));
  };
  // 외야수는 좌·중·우 구분 없이 외야수 전체에서 상위 3명이 받는다(같은 세부 포지션 3명도 가능)
  const outfielders=rank("LF");
  return goldGlovePositions.flatMap(slot=>{
    const pitching=slot==="P",outfield=goldGloveOutfield.indexOf(slot);
    const best=outfield>=0?outfielders[outfield]:rank(slot)[0];
    return best?[{year:s.calendar.seasonYear,kind:`골든글러브 · ${slot==="P"?"투수":outfield>=0?"외야수":positions[slot]}`,category:"goldGlove" as const,position:slot,field:pitching?"pitching" as const:"batting" as const,playerId:best.p.id,playerName:best.p.name,club:awardClub(best.p),value:best.raw,records:structuredClone(best.p.seasonByLevel!.first)}]:[];
  });
}
// MVP 타이틀 점수: 핵심 타이틀일수록 무겁다. 투타 점수를 합산한다.
export const mvpTitleRules={
  points:{
    batting:{avg:2,HR:2,RBI:2,H:2,obp:1,slg:1,R:.5,SB:.5} as Record<string,number>,
    pitching:{wins:2.5,era:2.5,SO:2.5,winRate:.5,holds:.5,saves:.5} as Record<string,number>,
  },
  // 이 점수 미만은 타이틀 점수 없이 WAR만 비교한다
  minimumPoints:3,
  // WAR 1위의 무조건 MVP 조건(트리플 크라운보다 우선)
  // 시즌 WAR 10 이상, 2위와 2 이상 차이, 또는 1 이상 차이 + 해당 리그 타이틀 1개 이상
  dominantWar:10,clearWarGap:2,titledWarGap:1,
  tripleCrown:{batting:['avg','HR','RBI'],pitching:['wins','era','SO']},
};
export function seasonMvpAward(s:GameState,level:ProLevel,titles=individualAwards(s),context=createProWarContext(s)):ProAward|undefined{
  const crowns=new Map<string,{batting:number;pitching:number;points:number;metrics:Set<string>}>();
  for(const title of titles)if(title.level===level)for(const {playerId} of title.winners){
    const count=crowns.get(playerId)??{batting:0,pitching:0,points:0,metrics:new Set<string>()};
    count[title.field]++;
    count.points+=mvpTitleRules.points[title.field][title.metric]??0;
    count.metrics.add(`${title.field}:${title.metric}`);
    crowns.set(playerId,count);
  }
  const tripleCrown=(id:string)=>(['batting','pitching'] as const).some(field=>mvpTitleRules.tripleCrown[field].every(metric=>crowns.get(id)?.metrics.has(`${field}:${metric}`)));
  const candidates=s.players.flatMap(p=>{
    const records=p.seasonByLevel?.[level];
    if(!p.professional||!records||militaryAwardBlocked(p,s.calendar.seasonYear)||!(records.batting.PA||records.pitching.BF||records.pitching.outs||records.games?.pitching||Object.values(records.fielding?.outs??{}).some(Boolean)))return [];
    const line=proWarAssessment(p,context)[level];
    const {batting=0,pitching=0,points=0}=crowns.get(p.id)??{};
    // MVP는 화면에 표시되는 실제 시즌 WAR로 비교한다(구원 3배 미적용).
    return [{p,records,batting,pitching,points,war:levelWarValue(line,false),pitchingWar:line.pitching,battingWar:line.batting+line.fielding+line.positional}];
  }).sort((a,b)=>b.war-a.war||a.p.id.localeCompare(b.p.id));
  const [leader,runnerUp]=candidates;if(!leader)return;
  const gap=runnerUp?leader.war-runnerUp.war:Infinity,titled=leader.batting+leader.pitching>0;
  const leaderOverride=leader.war>=mvpTitleRules.dominantWar||gap>=mvpTitleRules.clearWarGap||gap>=mvpTitleRules.titledWarGap&&titled;
  // WAR 1위 무조건 조건 > 트리플 크라운 > 타이틀 점수(3점 이상) > WAR 순
  const priority=(row:typeof leader)=>{
    if(row===leader&&leaderOverride)return 2000;
    if(tripleCrown(row.p.id))return 1000+row.points;
    return row.points>=mvpTitleRules.minimumPoints?row.points:0;
  };
  // 후보는 이미 WAR 순으로 정렬되어 있어 같은 우선순위에서는 WAR이 높은 선수가 남는다
  const best=candidates.reduce((highest,row)=>priority(row)>priority(highest)?row:highest,leader);
  const pitch=best.pitching!==best.batting?best.pitching>best.batting:best.pitchingWar>best.battingWar;
  return {year:s.calendar.seasonYear,kind:level==='second'?'2군 시즌 MVP':'시즌 MVP',category:'mvp',...(level==='second'?{level}:{}),playerId:best.p.id,playerName:best.p.name,club:awardClub(best.p),value:best.war,field:pitch?'pitching':'batting',records:structuredClone(best.records)};
}
export function regularAwards(s:GameState,titles:ProIndividualAward[]=individualAwards(s),context:ProWarContext=createProWarContext(s)):ProAward[] {
  // 현역 입대·전역 연도에는 MVP(구단 MVP 포함)·골든글러브 자격이 없다
  const year=s.calendar.seasonYear,players=s.players.filter(p=>p.professional&&p.seasonByLevel&&!militaryAwardBlocked(p,year)),awards:ProAward[]=[];
  const add=(kind:string,p:Player,value:number)=>awards.push({year,kind,playerId:p.id,playerName:p.name,club:p.teamId<0?p.professional!.contract?.club??p.professional!.firstClub:teamClub(p.teamId),value});
  for(const title of titles.filter(row=>row.level==='first'))for(const winner of title.winners){
    const p=players.find(p=>p.id===winner.playerId);if(p)add(title.label,p,title.value);
  }
  for(const level of ['first','second'] as const){const mvp=seasonMvpAward(s,level,titles,context);if(mvp)awards.push(mvp);}
  const rookie=rookieOfYearAward(s);if(rookie)awards.push(rookie);
  const firstTeamAwards=new Map<number,ProAward>();
  for(const p of players){
    const splits=Object.entries(p.seasonByClub??{});
    const playedForMultipleClubs=p.professional!.movements.some(row=>row.kind==='트레이드'&&row.date.startsWith(`${year}-`));
    const position=p.twoWay?.pitchingPosition??p.position;
    const relief=position==='RP'||position==='CP';
    const firstRecords=splits.length?splits.map(([club,row])=>[Number(club),row.first] as const):playedForMultipleClubs?[]:[[awardClub(p),p.seasonByLevel!.first] as const];
    for(const [club,first] of firstRecords){
      if(!hasFirstTeam(club)||!first||first.batting.PA<50&&first.pitching.outs<30)continue;
      const war=proWarAssessment({...p,seasonByLevel:{first,second:emptyRecord()}},context).first;
      const value=levelWarValue(war,relief),previous=firstTeamAwards.get(club);
      if(!previous||value>previous.value||value===previous.value&&p.id.localeCompare(previous.playerId)<0){
        firstTeamAwards.set(club,{year,kind:clubAwardNames.first,playerId:p.id,playerName:p.name,club,value,level:'first'});
      }
    }
  }
  // 1군 구단 MVP는 1군이 있는 구단만, 2군 최우수 선수는 2군 리그 12개 구단(포항·문경 포함) 모두
  for(const club of farmLeagueClubs){
    const first=firstTeamAwards.get(club);if(first)awards.push(first);
    const farm=players.filter(p=>inClub(p.teamId,club)&&(p.seasonByLevel!.second.batting.PA>=50||p.seasonByLevel!.second.pitching.outs>=30)).sort((a,b)=>performanceValue(b,b.seasonByLevel!.second,true)-performanceValue(a,a.seasonByLevel!.second,true)||ovr(b)-ovr(a)||a.id.localeCompare(b.id));
    if(farm[0])add(clubAwardNames.second,farm[0],performanceValue(farm[0],farm[0].seasonByLevel!.second,true));
  }
  return [...awards,...goldGloveAwards(s)];
}
