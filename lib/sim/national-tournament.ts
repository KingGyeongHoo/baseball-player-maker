import {copyInjuryOutcome} from './injury-system';
import {addDays,available,compareDesignatedHitters,clamp,defaultPolicy,emptyRecord,getPlayer,hash,mergeRecord,params,pitchingRole,roleFor,simulateGame} from './engine';
import {settleInjuryRetirements} from './injury-career';
import {canPlayPosition} from './position-eligibility';
import {randomPlayerHands} from './handedness';
import {statKeys} from './types';
import {eventTrainingReward} from './event-system';
import {nationalRoster,nationalRules,type NationalSelection} from './national-teams';
import {drawNationalGroups,korea,nationalCountryTools,youthEntrants} from './national-draw';
import {runNationalQualifying} from './national-qualifying';
import {compactNationalTournament} from './national-storage';
import {nationalBestTeamSlots} from './national-result';
import {refreshSeasonEvaluations} from './pro-season-evaluation';
import {exemptNationalMedalists} from './military';
import type {Game,GameState,Player,Position,RecordLine,Stats} from './types';

export type NationalAthlete={id:string;name:string;position:Position;stats:Stats;age:number;sourceId?:string;fatigue:number;lastPitched:string|null;records:RecordLine;injury?:Player['injury'];injuryHistory?:Player['injuryHistory'];injuryWorkload?:Player['injuryWorkload'];injuryRetirement?:Player['injuryRetirement']};
export type NationalCountry={id:number;name:string;players:NationalAthlete[]};
export type NationalStage={id:string;name:string;groups:number[][];knockout?:boolean;byes?:number[]};
export type NationalTournament={version:1;strengthVersion?:2;lastDay?:string;countries:NationalCountry[];games:Game[];stages:NationalStage[];current:number;finished?:string;champion?:number;bronze?:number;returned?:string;rewarded?:boolean;prepared:string[];scenes:string[];rng?:number;progress?:GameState['matchProgress'];effect?:GameState['matchEffect'];awards?:{title:string;id:string;name:string;country:number;score:number;reason:string}[]};
const slots:Position[]=['SP','SP','SP','SP','SP','RP','RP','RP','RP','RP','RP','RP','RP','CP','CP','C','C','1B','2B','3B','SS','1B','2B','3B','LF','CF','RF','LF','RF','DH'];
const surnames=['Smith','Garcia','Rodriguez','Martinez','Lopez','Brown','Wilson','Davis'];
// Game balance targets, anchored by country tier rather than drifting downward each
// time an old youth international reappears in a senior tournament.
export function nationalOpponentStats(name:string,position:Position,seed:number,youth:boolean,ageLimited=false):Stats{
  const pitching=['SP','RP','CP'].includes(position),base=youth?47:nationalCountryTools(name,ageLimited);
  return Object.fromEntries(statKeys.map(key=>{
    const opposite=pitching?['contact','power','speed','defense'].includes(key):['velocity','control','movement'].includes(key);
    return [key,clamp((opposite?15:base)+(hash(`${seed}:${key}`)%13-6),1)];
  })) as Stats;
}
const athlete=(p:Player,position=p.position):NationalAthlete=>({id:p.id,name:p.name,position,stats:{...p.stats},age:p.age??18,sourceId:p.id,fatigue:p.fatigue,lastPitched:p.lastPitched,records:emptyRecord()});
// One stable draw per game: 20% a possible late close-game scene, otherwise
// uninterrupted play. A reload or another plate appearance
// must not reroll the decision or consume the match simulation's RNG.
export function nationalGameChoiceKind(s:Pick<GameState,'seed'|'playerId'>,game:Pick<Game,'id'>){
  const roll=hash(`${s.seed}:${s.playerId}:${game.id}:national-choice`)/4294967296;
  return roll<.2?'match':undefined;
}
export const nationalStageName=(game:Game)=>game.national?.stage??'';
export function nationalTable(t:NationalTournament,stage:NationalStage,group:number[]){
  const games=t.games.filter(g=>g.national?.stage===stage.id&&g.status==='completed'&&group.includes(g.homeTeamId)&&group.includes(g.awayTeamId));
  return group.map(id=>{let wins=0,losses=0,runs=0,allowed=0;for(const g of games){const side=g.homeTeamId===id?0:g.awayTeamId===id?1:-1;if(side<0)continue;const own=side===0?g.score[0]:g.score[1],against=side===0?g.score[1]:g.score[0];runs+=own;allowed+=against;if(own>against)wins++;else losses++;}return {id,wins,losses,runs,allowed};}).sort((a,b)=>b.wins-a.wins||a.losses-b.losses||headToHead(games,b.id,a.id)-headToHead(games,a.id,b.id)||(b.runs-b.allowed)-(a.runs-a.allowed)||b.runs-a.runs||a.id-b.id);
}
function headToHead(games:Game[],a:number,b:number){return games.filter(g=>[g.homeTeamId,g.awayTeamId].includes(a)&&[g.homeTeamId,g.awayTeamId].includes(b)&&g.advancingTeamId===a).length;}
function schedule(entry:NationalSelection,stage:NationalStage,date:string){
  const t=entry.tournament!;t.stages.push(stage);t.current=t.stages.length-1;
  stage.groups.forEach((group,gi)=>{if(stage.knockout){for(let i=0;i<group.length;i+=2)game(group[i],group[i+1],date,gi);return;}
    // Circle scheduling: every country plays at most once on a day.
    const ring=[...group];if(ring.length%2)ring.push(-1);
    for(let round=0;round<ring.length-1;round++){for(let i=0;i<ring.length/2;i++){const a=ring[i],b=ring[ring.length-1-i];if(a>=0&&b>=0)game(a,b,addDays(date,round),gi);}ring.splice(1,0,ring.pop()!);}
  });
  function game(a:number,b:number,d:string,group:number){t.games.push({id:`national:${entry.year}:${entry.kind}:${stage.id}:${a}:${b}`,date:d,homeTeamId:a,awayTeamId:b,competitionId:`national-${entry.kind}`,rulesetId:'national-v1',status:'scheduled',score:[0,0],innings:[[],[]],lineup:[],boxScore:{},national:{stage:stage.id,group,knockout:!!stage.knockout,youth:entry.kind==='youth'}});}
}
function koreanTournamentRoster(s:GameState,entry:NationalSelection){
  const preferred=new Map(entry.roster.map(row=>[row.id,row.position]));
  const excludedId=entry.participated===false?s.playerId:undefined;
  const records=(p:Player)=>entry.kind==='youth'?p.seasonStats:entry.kind==='wbc'
    ?p.career.find(row=>row.year===entry.year-1&&row.careerMode==='pro')?.byLevel?.first
    :p.seasonByLevel?.first;
  const roster=nationalRoster(s,records,entry.kind,{preferred,excludedId});
  const players=new Map(s.players.map(p=>[p.id,p]));
  return roster.map(row=>athlete(players.get(row.id)!,row.position));
}
// 본선 진출국. 예선이 생기기 전에 명단을 발표한 저장은 한국이 이미 나가기로 했으므로 마지막 한 자리를 한국에 준다.
function tournamentEntrants(s:GameState,entry:NationalSelection):string[]{
  if(entry.kind==='apbc')return [korea,'일본','대만','호주'];
  if(entry.kind==='youth')return youthEntrants(`${entry.year}:youth:${s.seed}`);
  if(entry.qualifying)return entry.qualifying.qualified;
  const names=runNationalQualifying(s.seed,entry.kind,entry.year)!.qualified;
  return names.includes(korea)?names:[korea,...names.slice(0,-1)];
}
export function ensureNationalTournament(s:GameState,entry:NationalSelection){
  if(entry.tournament)return entry.tournament;
  if(!entry.simulationVersion&&entry.settled&&s.date>entry.end)return;
  // Settled saves from the former instant-result system remain historical.
  if(!entry.simulationVersion&&entry.settled&&entry.result&&!['participate','choice-1'].includes(entry.result))return;
  // 0번은 언제나 대한민국이다. 예선에서 떨어졌으면 선수도 조도 없이 자리만 남긴다.
  const names=tournamentEntrants(s,entry),absent=!names.includes(korea),ageLimited=entry.kind==='olympics'||entry.kind==='apbc';
  const countries:NationalCountry[]=[korea,...names.filter(name=>name!==korea)].map((name,id)=>({id,name,players:[]}));
  if(!absent)countries[0].players=koreanTournamentRoster(s,entry);
  const templates=s.players.filter(p=>available(p,s.date));if(!templates.length)return;
  for(const country of countries.slice(1))country.players=slots.map((position,i)=>{
    const p=templates.find(p=>p.position===position)??templates[i%templates.length],row=athlete(p,position),seed=hash(`${s.seed}:${country.name}:${entry.year}:${i}`);
    row.id=`nt:${entry.year}:${entry.kind}:${country.id}:${i}`;row.name=country.name==='일본'?`${['Sato','Suzuki','Takahashi','Tanaka'][i%4]} ${['Haruto','Ren','Yuto','Kaito'][Math.floor(i/4)%4]}`:`${surnames[seed%surnames.length]} ${String.fromCharCode(65+i%26)}.`;
    row.age=entry.kind==='youth'?17:19+seed%7;delete row.sourceId;row.fatigue=0;row.lastPitched=null;
    row.stats=nationalOpponentStats(country.name,position,seed,entry.kind==='youth',ageLimited);
    return row;
  });
  entry.simulationVersion=1;entry.tournament={version:1,strengthVersion:2,countries,games:[],stages:[],current:0,prepared:[],scenes:[]};
  const groups=(entry.kind==='apbc'?[names]:drawNationalGroups(names,entry.kind==='wbc'||entry.kind==='olympics'?4:2,`${entry.year}:${entry.kind}:${s.seed}`)).map(group=>group.map(name=>countries.findIndex(c=>c.name===name)));
  schedule(entry,{id:'opening',name:'조별리그',groups},addDays(entry.start,entry.kind==='wbc'?4:entry.kind==='premier12'?7:entry.kind==='olympics'?2:entry.kind==='apbc'?11:4));
  return entry.tournament;
}
function advanceRound(s:GameState,entry:NationalSelection){
  const t=entry.tournament!,stage=t.stages[t.current],games=t.games.filter(g=>g.national?.stage===stage.id);
  if(!games.length||games.some(g=>g.status!=='completed'))return;
  const date=addDays(games.map(g=>g.date).sort().at(-1)!,2),top=(n:number)=>stage.groups.map(group=>nationalTable(t,stage,group).slice(0,n).map(r=>r.id)),winners=()=>games.map(g=>g.advancingTeamId!),losers=()=>games.map(g=>g.advancingTeamId===g.homeTeamId?g.awayTeamId:g.homeTeamId);
  if(stage.id==='medals'||stage.id==='final'){
    t.champion=games[0].advancingTeamId;t.bronze=games[1]?.advancingTeamId;t.finished=s.date;finishNational(s,entry);return;
  }
  // 올림픽도 WBC처럼 4개 조 상위 2팀이 8강에 오르고, 준결승 뒤에 3·4위전까지 치른다.
  // 예전 방식(6개국 2개 조)으로 이미 편성된 올림픽은 아래쪽 원래 순서로 끝낸다.
  if(entry.kind==='wbc'||entry.kind==='olympics'&&t.stages[0].groups.length===4){
    if(stage.id==='opening'){const rows=top(2),pairs=[[rows[0][0],rows[1][1],rows[1][0],rows[0][1]],[rows[2][0],rows[3][1],rows[3][0],rows[2][1]]];schedule(entry,{id:'quarter',name:'8강',groups:pairs,knockout:true},date);}
    else if(stage.id==='quarter')schedule(entry,{id:'semi',name:'준결승',groups:[winners()],knockout:true},date);
    else if(entry.kind==='olympics')medals([...winners(),...losers()]);
    else schedule(entry,{id:'final',name:'결승',groups:[winners()],knockout:true},date);
  }else if(entry.kind==='premier12'){
    if(stage.id==='opening'){
      // New tournaments: two opening groups, then their top two in one super round.
      // Keep an already drawn four-group save on its original path.
      if(stage.groups.length===2){schedule(entry,{id:'super',name:'슈퍼라운드',groups:[top(2).flat()]},date);return;}
      const r=top(2);schedule(entry,{id:'second',name:'2차 라운드',groups:[[...r[0],...r[1]],[...r[2],...r[3]]]},date);
      // Carry the opening head-to-head result into round two without another appearance.
      for(const g of t.games.filter(g=>g.national?.stage==='second')){const old=games.find(o=>[o.homeTeamId,o.awayTeamId].includes(g.homeTeamId)&&[o.homeTeamId,o.awayTeamId].includes(g.awayTeamId));if(old){g.status='completed';g.national!.carried=true;g.score=old.homeTeamId===g.homeTeamId?[...old.score]:[old.score[1],old.score[0]];g.advancingTeamId=old.advancingTeamId;}}
    }else if(stage.id==='second')schedule(entry,{id:'super',name:'슈퍼라운드',groups:[top(2).flat()]},date);
    else medals(top(4)[0]);
  }else if(entry.kind==='youth'){
    if(stage.id==='opening'){
      const r=top(3);schedule(entry,{id:'super',name:'슈퍼라운드',groups:[r.flat()]},date);
      for(const g of t.games.filter(g=>g.national?.stage==='super')){const old=games.find(o=>[o.homeTeamId,o.awayTeamId].includes(g.homeTeamId)&&[o.homeTeamId,o.awayTeamId].includes(g.awayTeamId));if(old){g.status='completed';g.national!.carried=true;g.score=old.homeTeamId===g.homeTeamId?[...old.score]:[old.score[1],old.score[0]];g.advancingTeamId=old.advancingTeamId;}}
    }else medals(top(4)[0]);
  }else if(entry.kind==='apbc')medals(top(4)[0]);
  else if(stage.id==='opening'){
    const r=top(3);t.stages[t.current].byes=[r[0][0],r[1][0]];
    schedule(entry,{id:'quarter',name:'준준결승',groups:[[r[0][1],r[1][2],r[1][1],r[0][2]]],knockout:true},date);
  }else if(stage.id==='quarter'){
    const byes=t.stages[0].byes!,w=winners();schedule(entry,{id:'semi',name:'준결승',groups:[[byes[0],w[1],byes[1],w[0]]],knockout:true},date);
  }else medals([...winners(),...losers()]);
  function medals(ids:number[]){schedule(entry,{id:'medals',name:'메달 결정전',groups:[ids.slice(0,2),ids.slice(2,4)],knockout:true},date);}
}
const battingMerit=(r:RecordLine)=>r.batting.H+2*r.batting.HR+.6*r.batting.BB+.7*r.batting.RBI+.4*r.batting.R-.18*(r.batting.AB-r.batting.H);
const pitchingMerit=(r:RecordLine)=>r.pitching.outs*.45+r.pitching.SO*.5-r.pitching.ER*2-r.pitching.BB*.35-r.pitching.H*.25;
export function nationalCandidates(t:NationalTournament){
  const rows=t.countries.flatMap(c=>c.players.filter(p=>p.records.batting.PA||p.records.pitching.BF).map(p=>{
    const pitching=['SP','RP','CP'].includes(p.position),base=Math.max(0,pitching?pitchingMerit(p.records):battingMerit(p.records));
    const clutch=t.games.filter(g=>g.national?.knockout&&g.boxScore[p.id]).reduce((sum,g)=>sum+Math.max(0,pitching?pitchingMerit(g.boxScore[p.id]):battingMerit(g.boxScore[p.id])),0);
    return {p,country:c.id,pitching,base,clutch,score:0};
  }));
  for(const row of rows){const peers=rows.filter(r=>r.pitching===row.pitching),max=Math.max(1,...peers.map(r=>r.base)),clutchMax=Math.max(1,...peers.map(r=>r.clutch));
    const sample=row.pitching?Math.min(1,row.p.records.pitching.outs/(row.p.position==='SP'?9:3)):Math.min(1,row.p.records.batting.PA/10);
    row.score=sample*(70*row.base/max+20*row.clutch/clutchMax+(t.champion===row.country?10:0));
  }
  return rows.sort((a,b)=>b.score-a.score||a.p.id.localeCompare(b.p.id));
}
function finishNational(s:GameState,entry:NationalSelection){
  const t=entry.tournament!;if(t.rewarded)return;t.rewarded=true;
  const ranked=nationalCandidates(t),awards:NonNullable<NationalTournament['awards']>=[];
  function award(title:string,row:typeof ranked[number]|undefined){if(!row)return;const r=row.p.records;awards.push({title,id:row.p.id,name:row.p.name,country:row.country,score:row.score,reason:row.pitching?`${Math.floor(r.pitching.outs/3)}.${r.pitching.outs%3}이닝 ${r.pitching.SO}탈삼진 ${r.pitching.ER}자책점`:`${r.batting.AB}타수 ${r.batting.H}안타 ${r.batting.HR}홈런 ${r.batting.RBI}타점`});}
  // 수상은 MVP와 베스트나인(투수=선발, 포수·내야·외야, 지명타자)만 뽑는다. 저장 키는 기존과 같은 '베스트팀 <포지션>'
  award('MVP',ranked[0]);
  for(const pos of nationalBestTeamSlots)award(`베스트팀 ${pos}`,ranked.find(r=>r.p.position===pos));t.awards=awards;
  for(const member of t.countries[0].players){const p=s.players.find(p=>p.id===member.sourceId);if(!p)continue;const played=member.records.batting.PA>0||member.records.pitching.BF>0;if(!played)continue;
    const rule=nationalRules[entry.kind],mvp=awards[0]?.id===p.id,merit=ranked.find(r=>r.p.id===p.id)?.score??0,weeks=mvp?rule.advanced:rule.weeks*(.4+.6*Math.min(1,merit/60));
    const keys=['SP','RP','CP'].includes(member.position)?['velocity','control','movement'] as const:['contact','power','speed','defense'] as const;
    for(const key of keys)p.stats[key]=clamp(p.stats[key]+eventTrainingReward(p,key,weeks),1);
    p.stats.bq=clamp(p.stats.bq+eventTrainingReward(p,'bq',mvp?3:awards.some(a=>a.id===p.id)?2:1),1);
  }
  entry.result=`${t.countries[t.champion!]?.name??'미정'} 우승 · MVP ${awards[0]?.name??'없음'}`;
  if(entry.participated&&entry.roster.some(p=>p.id===s.playerId))s.careerEvent={id:`nt-result:${entry.year}:${entry.kind}`,definitionId:'NT-RESULT',rewardVersion:3,kind:'special',date:s.date,nationalContext:{kind:entry.kind,year:entry.year,phase:'result'},title:`${nationalRules[entry.kind].name} 대회 결산`,description:entry.result,choices:[{id:'remember',label:'대회 기록과 수상을 확인하고 복귀한다',outcomes:[{weight:100,message:'실제 경기 성적에 따른 경험과 수상이 커리어에 기록됐다.'}]}]};
  // 올림픽 메달·WBC 4강: 출전한 미필 선수 병역 면제
  exemptNationalMedalists(s,entry);
  Object.assign(t,compactNationalTournament(t));
  refreshSeasonEvaluations(s,entry.year);
}
export function playNationalDay(s:GameState){
  if(s.careerEvent||s.careerNotice)return false;
  for(const entry of s.nationalTeams??[]){
    if(s.date<entry.start||entry.tournament?.finished||entry.roster.some(p=>p.id===s.playerId)&&entry.participated===undefined)continue;
    const t=ensureNationalTournament(s,entry);if(!t)continue;
    if(t.lastDay!==s.date){const days=t.lastDay?Math.max(0,(Date.parse(s.date)-Date.parse(t.lastDay))/86400000):0;for(const c of t.countries.slice(1))for(const p of c.players)p.fatigue*=.85**days;t.lastDay=s.date;}
    for(const game of t.games.filter(g=>g.date<=s.date&&g.status!=='completed')){
      if(!playGame(s,entry,game))return true;
    }
    advanceRound(s,entry);if(s.careerEvent)return true;
    const latest=t.games.filter(g=>[g.homeTeamId,g.awayTeamId].includes(0)&&g.status==='completed').at(-1);
    const stage=t.stages[t.current],alive=stage.groups.some(g=>g.includes(0));
    if(!alive&&latest)t.returned??=addDays(latest.date,2);
  }return false;
}
// Match sandboxes are discarded after each game; only fatigue and injury
// outcomes return. Skip fields that are replaced or deleted right after the
// copy, and long career history a non-professional match never reads. Foreign
// players use the user's player as a template, so this is copied ~60 times.
const sandboxSkipped=['professional','careerMode','seasonStats','recentAppearances','stats','trainingPolicy','injury','eligiblePositions','career','evaluationHistory','evaluationAvailability','seasonByClub'] as const;
function sandboxPlayer(source:Player):Player{
  const copy:Partial<Player>={...source};
  for(const key of sandboxSkipped)delete copy[key];
  return {...structuredClone(copy),career:[]} as Player;
}
function playGame(s:GameState,entry:NationalSelection,game:Game){
  const t=entry.tournament!,template=getPlayer(s),ids=[game.homeTeamId,game.awayTeamId];
  if(ids.includes(0)&&!t.progress&&!t.games.some(g=>[g.homeTeamId,g.awayTeamId].includes(0)&&g.lineup.length)){
    const players=new Map(s.players.map(p=>[p.id,p]));
    const roster=t.countries[0].players;
    if(roster.length<30||roster.some(row=>{
      const source=players.get(row.sourceId??row.id);
      return !source||!available(source,s.date)||entry.participated===false&&row.id===s.playerId;
    })){
      t.countries[0].players=koreanTournamentRoster(s,entry);
    }
  }
  const sources=new Map(s.players.map(p=>[p.id,p]));
  const rosters=ids.map((id,side)=>t.countries[id].players.map(row=>{const original=row.sourceId?sources.get(row.sourceId):undefined,p=sandboxPlayer(original??template);if(!original){delete p.offseasonShop;p.injuryHistory=structuredClone(row.injuryHistory??[]);p.injuryWorkload=structuredClone(row.injuryWorkload??[]);p.injuryRetirement=structuredClone(row.injuryRetirement);let handDraw=0;Object.assign(p,randomPlayerHands(row.position,()=>hash(`${s.seed}:${row.id}:national-hands:${handDraw++}`)/4294967296));}p.id=row.id;p.name=row.name;p.stats={...row.stats};if(id===0&&entry.kind!=='youth'&&t.strengthVersion===2)for(const key of statKeys)p.stats[key]=clamp(p.stats[key]*.98,1);p.age=row.age;p.position=row.position;p.primaryRole=roleFor(row.position);p.trainingPolicy=defaultPolicy(p.primaryRole);p.teamId=side;p.fatigue=original?.fatigue??row.fatigue;p.lastPitched=row.lastPitched;p.seasonStats=emptyRecord();p.recentAppearances=[];p.injury=structuredClone(original?.injury??row.injury??null);p.forcedRest=false;p.eligiblePositions=[row.position];if(original?.twoWay&&!(row.id===s.playerId&&entry.participationField))p.eligiblePositions=[...new Set([...p.eligiblePositions,original.twoWay.battingPosition,'SP','RP','CP','DH'] as Position[])];else delete p.twoWay;delete p.professional;delete p.careerMode;return p;}));
  if(!t.progress){game.proPreparedLineup=rosters.map(rows=>{
    const pitchers=rows.filter(p=>['선발','중간계투','마무리'].includes(pitchingRole(p))&&available(p,s.date));
    const starters=pitchers.filter(p=>pitchingRole(p)==='선발');
    const rested=starters.filter(p=>p.fatigue<params['coach.replace_fatigue']&&(!p.lastPitched||addDays(p.lastPitched,4)<=game.date));
    const ready=pitchers.filter(p=>p.fatigue<params['coach.replace_fatigue']);
    const starter=(rested.length?rested:ready.length?ready:pitchers).sort((a,b)=>a.fatigue-b.fatigue||b.stats.control-a.stats.control)[0];
    const used=new Set<string>(),field=(['C','SS','CF','2B','1B','3B','LF','RF','DH'] as Position[]).flatMap(pos=>{
      const eligible=rows.filter(p=>!used.has(p.id)&&(!['SP','RP','CP'].includes(p.position)||!!p.twoWay)&&available(p,s.date)&&canPlayPosition(p,pos)&&(!p.twoWay||pos==='DH'||p!==starter&&pitchingRole(p)==='선발'));
      const p=pos==='DH'?eligible.sort(compareDesignatedHitters)[0]:eligible.filter(p=>p.position===pos||p.twoWay?.battingPosition===pos).sort((a,b)=>b.stats.contact-a.stats.contact)[0]??eligible.sort((a,b)=>b.stats.defense-a.stats.defense)[0];if(p)used.add(p.id);return p?[p.id]:[];
    });
    return {field,order:[...field],pitchers:pitchers.map(p=>p.id),starter:starter?.id??''};
  });}
  const sandbox:GameState={...s,players:rosters.flat(),teams:ids.map((id,i)=>({id:i,name:t.countries[id].name,shortName:t.countries[id].name,wins:0,losses:0,draws:0})),careerMode:undefined,proWorld:undefined,proEvents:undefined,nationalTeams:undefined,playerId:entry.participated?s.playerId:'national-observer',careerEvent:null,careerNotice:undefined,weekProgress:undefined,matchProgress:t.progress,matchEffect:t.effect,rngStates:{...s.rngStates,match:t.rng??hash(`${s.seed}:${game.id}`)}};
  const complete=simulateGame(sandbox,game,rosters);t.rng=sandbox.rngStates.match;t.progress=sandbox.matchProgress;t.effect=sandbox.matchEffect;s.rngStates.injury=sandbox.rngStates.injury;
  for(const p of sandbox.players){const row=t.countries[ids[p.teamId]].players.find(row=>row.id===p.id)!;row.fatigue=p.fatigue;row.lastPitched=p.lastPitched;copyInjuryOutcome(row as Pick<Player,'stats'|'injury'|'injuryHistory'|'injuryWorkload'|'injuryRetirement'>,p);if(row.sourceId){const source=sources.get(row.sourceId);if(source){source.fatigue=p.fatigue;source.lastPitched=p.lastPitched;copyInjuryOutcome(source,p);}}}
  if(!complete){s.careerEvent=sandbox.careerEvent;if(s.careerEvent)s.careerEvent.nationalContext={kind:entry.kind,year:entry.year,phase:'match',gameId:game.id};return false;}
  delete t.rng;delete t.progress;delete t.effect;
  settleInjuryRetirements(s);
  if(game.status==='forfeit'){game.score=game.forfeitTeamId===game.homeTeamId?[0,9]:[9,0];game.status='completed';}
  game.advancingTeamId=game.score[0]>game.score[1]?game.homeTeamId:game.awayTeamId;
  for(const country of t.countries)for(const row of country.players){const record=game.boxScore[row.id];if(record){mergeRecord(row.records,record);

  }}
  return true;
}
export function openNationalMatchChoice(s:GameState,game:Game,batter:Player,pitcher:Player){
  if(!game.national||game.national.eventOpened||nationalGameChoiceKind(s,game)!=='match'||s.matchProgress!.inning<7||Math.abs(game.score[0]-game.score[1])>2||![batter.id,pitcher.id].includes(s.playerId))return false;
  game.national.eventOpened=true;const batting=batter.id===s.playerId,m=s.matchProgress!;
  s.careerEvent={id:`${game.id}:clutch`,definitionId:'NT-CLUTCH',rewardVersion:3,kind:'game',date:s.date,title:batting?'국제무대의 승부처 타석':'국제무대의 실점 위기',description:`${m.inning}회 ${m.outs}아웃 · ${game.score[0]}:${game.score[1]}. ${batting?'출루와 장타 중 무엇에 집중할까?':'타자와 어떻게 승부할까?'}`,choices:batting?[{id:'patient',label:'출루에 집중한다',outcomes:[{weight:100,message:'공을 끝까지 보며 출루를 노린다.',match:{bb:.015,hr:-.01}}]},{id:'power',label:'장타를 노린다',outcomes:[{weight:100,message:'강한 스윙으로 승부한다.',match:{hr:.015,k:.01}}]}]:[{id:'attack',label:'적극적으로 정면 승부한다',outcomes:[{weight:100,message:'삼진을 노리고 힘 있게 승부한다.',match:{k:.015,hit:.008}}]},{id:'careful',label:'유인구로 신중하게 승부한다',outcomes:[{weight:100,message:'위험한 코스를 피한다.',match:{hit:-.008,bb:.015}}]}]};return true;
}
export function resolveNationalContext(s:GameState,event:NonNullable<GameState['careerEvent']>,outcome:{match?:import('./types').MatchEffect},choice:string){
  const ctx=event.nationalContext;if(!ctx)return;const entry=s.nationalTeams?.find(e=>e.kind===ctx.kind&&e.year===ctx.year),t=entry?.tournament;if(!t)return;
  if(ctx.phase==='match'&&outcome.match&&t.progress){const m=t.progress;t.effect={...outcome.match,gameId:ctx.gameId!,batterId:m.sides[m.battingSide].order[m.battingIndex[m.battingSide]%9],pitcherId:m.pitchers[1-m.battingSide]};}
  if(ctx.phase==='preparation'&&choice==='analyze'){const row=t.countries[0].players.find(p=>p.id===s.playerId);if(row)row.stats.bq=clamp(row.stats.bq+.5,1);}
  if(ctx.phase==='result')t.returned=addDays(s.date,1);
}
export function validNationalTournament(t:NationalTournament){
  if(t.version!==1||!Array.isArray(t.countries)||t.countries.length<4||t.countries.length>20||!Array.isArray(t.games)||t.games.length>200||!Array.isArray(t.stages)||!t.stages[t.current]||!Array.isArray(t.prepared))return false;
  const ids=new Set<string>();
  for(const [index,c] of t.countries.entries()){
    if(c.id!==index||typeof c.name!=='string'||!Array.isArray(c.players)||c.players.length>30)return false;
    for(const p of c.players){if(ids.has(p.id)||typeof p.id!=='string'||!slots.includes(p.position)||!statKeys.every(k=>Number.isFinite(p.stats?.[k]))||!Number.isFinite(p.fatigue)||!p.records?.batting||!p.records?.pitching)return false;ids.add(p.id);}
  }
  if(new Set(t.games.map(g=>g.id)).size!==t.games.length)return false;
  for(const g of t.games)if(!t.countries[g.homeTeamId]||!t.countries[g.awayTeamId]||g.homeTeamId===g.awayTeamId||!g.national||!t.stages.some(stage=>stage.id===g.national!.stage)||!Array.isArray(g.score)||g.score.length!==2||g.score.some(n=>!Number.isFinite(n)||n<0)||Object.keys(g.boxScore).some(id=>!ids.has(id)))return false;
  if(t.progress&&(!t.games.some(g=>g.id===t.progress!.gameId&&g.status==='inProgress')||t.progress.sides.some(side=>[...side.field,...side.order,...side.pitchers,side.starter].some(id=>!ids.has(id)))))return false;
  return t.champion===undefined||!!t.countries[t.champion];
}
export const pendingNationalOffseason=(s:GameState)=>s.nationalTeams?.find(e=>e.year===s.calendar.seasonYear&&['premier12','apbc'].includes(e.kind)&&!e.tournament?.finished&&(e.simulationVersion===1||!e.settled||!e.result||['participate','choice-1'].includes(e.result)));
export function nationalOffseasonActionLabel(s:GameState){
  const entry=pendingNationalOffseason(s);if(!entry)return;
  const name=nationalRules[entry.kind].name.replace(' 국가대표',''),selected=entry.roster.some(row=>row.id===s.playerId),started=!!entry.tournament?.games.some(game=>game.status!=='scheduled');
  return {name,label:`${name} ${selected&&entry.participated!==false?started?'다음 경기':'참가':'결과 확인'} →`};
}
// Korea's own games, without earlier results carried into a later round.
const koreaGames=(t:NationalTournament|undefined)=>t?.games.filter(game=>[game.homeTeamId,game.awayTeamId].includes(0)&&!game.national?.carried)??[];
const playsForKorea=(s:GameState,entry:NationalSelection)=>entry.participated!==false&&entry.roster.some(row=>row.id===s.playerId);
// The latest Korea result and the next scheduled Korea game, for the career panel.
export function nationalOffseasonProgress(s:GameState){
  const entry=pendingNationalOffseason(s),t=entry?.tournament;if(!t)return;
  const stage=(game:Game)=>t.stages.find(row=>row.id===game.national?.stage)?.name??'',opponent=(game:Game)=>t.countries[game.homeTeamId===0?game.awayTeamId:game.homeTeamId].name;
  const games=koreaGames(t),played=games.filter(game=>game.status==='completed').sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  const last=played.at(-1),next=games.filter(game=>game.status!=='completed').sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))[0];
  const wins=played.filter(game=>game.advancingTeamId===0).length;
  return {wins,losses:played.length-wins,
    last:last?{date:last.date,stage:stage(last),opponent:opponent(last),score:last.homeTeamId===0?[last.score[0],last.score[1]]:[last.score[1],last.score[0]],won:last.advancingTeamId===0}:undefined,
    next:next?{date:next.date,stage:stage(next),opponent:opponent(next)}:undefined};
}
// A participating player advances one Korea game per request, so every
// result can be seen. Other countries' games up to that day are played first.
// Without the player, the whole tournament is settled in one request.
export function advanceNationalOffseason(s:GameState){
  const entry=pendingNationalOffseason(s);
  if(!entry)return false;
  if(entry.roster.some(p=>p.id===s.playerId)&&entry.participated===undefined)return false;
  s.date=[s.date,entry.start].sort().at(-1)!;
  const step=playsForKorea(s,entry),played=()=>koreaGames(entry.tournament).filter(game=>game.status==='completed').length,before=played();
  for(let i=0;i<40;i++){if(playNationalDay(s))return true;if(entry.tournament?.finished)return true;if(step&&played()>before)return true;s.date=addDays(s.date,1);}return true;
}
