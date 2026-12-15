import {addDays,getPlayer} from './engine';
import {careerLeagueTable} from './pro-calendar';
import {nextFarmDate} from './pro-farm-schedule';
import {farmGameRoster,proGameTeam} from './pro-farm-roster';
import {isLowerTeam} from './team-ids';
import {teamById} from './club-names';
import {compareLeagueRecords,divisionStandings} from './league-standings';
import {proNews,proNotice} from './pro-world';
import {settleSeriesMvp} from './pro-series-awards';
import type {GameState,Game} from './types';
import type {ProSeries} from './pro-types';
export const isFarmPostseason=(id:string)=>id.startsWith('pro-farm-playoffs-');
export const farmPostseasonActive=(s:GameState)=>!!s.proWorld?.farmPostseason&&s.proWorld.farmPostseason.champion===undefined;
export const farmPostseasonOpeningDate=(year:number,earliest=`${year}-09-01`)=>nextFarmDate(earliest<`${year}-09-01`?`${year}-09-01`:earliest,year);
export function needsFarmPostseasonDateUpgrade(s:GameState){
  const post=s.proWorld?.farmPostseason;
  if(s.careerMode!=='pro'||s.proWorld?.seasonClosed||!post||post.champion!==undefined||s.matchProgress||s.weekProgress?.day)return false;
  const games=s.calendar.events.filter(g=>isFarmPostseason(g.competitionId));
  return games.length>0&&games.every(g=>g.status==='scheduled')&&post.series.every(row=>row.stage==='semi'&&row.game===1&&row.winner===undefined)
    &&games.some(g=>g.date<`${s.calendar.seasonYear}-09-01`);
}
export function upgradeFarmPostseasonDates(s:GameState){
  if(!needsFarmPostseasonDateUpgrade(s))return false;
  const year=s.calendar.seasonYear,regularEnd=s.calendar.competitions.find(c=>c.id==='pro-second')?.endDate??s.date;
  const date=farmPostseasonOpeningDate(year,[s.date,addDays(regularEnd,1)].sort().at(-1)!);
  for(const game of s.calendar.events.filter(g=>isFarmPostseason(g.competitionId)))game.date=date;
  for(const row of s.proWorld!.farmPostseason!.series)row.lastDate=date;
  for(const c of s.calendar.competitions.filter(c=>isFarmPostseason(c.id)))c.startDate=c.endDate=date;
  s.calendar.events.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
  if(date>s.calendar.seasonEnd)s.calendar.seasonEnd=date;
  return true;
}
/** 지구제 2군 리그(12팀)의 포스트시즌: 북부 1위와 남부 1위의 단판 결승 */
export const isFarmFinalFormat=(s:GameState)=>s.proWorld?.farmPostseason?.format==='final-v1';
export function farmRegularFinishNotice(s:GameState){
  const p=getPlayer(s),team=proGameTeam(p),rank=(s.proWorld?.farmPostseason?.seeds.indexOf(team)??-1)+1,name=teamById(s,team)?.name??'소속 2군';
  if(isFarmFinalFormat(s))return rank?{title:`${name} 2군 챔피언결정전 진출!`,message:'지구 1위로 북부·남부 1위 단판 결승에 출전합니다. 무승부면 다음 날 다시 치릅니다. 포스트시즌 진행중에도 엔트리 변경이 있을 수 있습니다.'}:
    {title:`${name} 정규시즌 종료`,message:'지구 1위를 차지하지 못해 2군 챔피언결정전에 나가지 못했습니다. 다른 구단의 남은 경기가 끝나면 시즌을 결산합니다.'};
  return rank?{title:`${name} 포스트시즌 진출!`,message:`2군 정규시즌 ${rank}위로 준결승에 출전합니다. 준결승 3전 2선승·결승 5전 3선승입니다. 포스트시즌 진행중에도 엔트리 변경이 있을 수 있습니다.`}:
    {title:`${name} 정규시즌 종료`,message:'2군 상위 4팀 포스트시즌 진출에 실패했습니다. 다른 구단의 남은 경기가 끝나면 시즌을 결산합니다.'};
}
function schedule(s:GameState,series:ProSeries,date:string){
  date=nextFarmDate(date,s.calendar.seasonYear);const number=series.game++,pattern=series.target===1?[0,0,0,0,0]:series.stage==='final'?[0,0,1,1,0]:[0,1,0],home=series.clubs[pattern[number]],away=series.clubs[1-series.clubs.indexOf(home)];
  const game:Game={id:`${s.calendar.seasonYear}:farm:${series.id}:${number}`,date,competitionId:`pro-farm-playoffs-${series.id}`,homeTeamId:home,awayTeamId:away,round:number+1,rulesetId:'pro-farm-postseason-v1',status:'scheduled',score:[0,0],innings:[[],[]],lineup:[],boxScore:{}};
  s.calendar.events.push(game);s.calendar.events.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));series.lastDate=date;
  const name=series.stage==='final'?'2군 챔피언결정전':'2군 준결승';let c=s.calendar.competitions.find(c=>c.id===game.competitionId);
  if(!c){c={id:game.competitionId,name,kind:'league',startDate:date,endDate:date,entryRule:'2군·3군·신고선수 엔트리 · 2군→3군→신고 우선 · 동률은 정규 순위 우선',participantTeamIds:[...series.clubs],initialized:true,round:0,roundDates:[],byes:[],championTeamId:null};s.calendar.competitions.push(c);}c.endDate=date;
  if(date>s.calendar.seasonEnd)s.calendar.seasonEnd=date;
}
function series(s:GameState,id:string,stage:'semi'|'final',clubs:[number,number],date:string,target=stage==='final'?3:2){
  const row:ProSeries={id,stage,clubs,wins:[0,0],target,game:0,lastDate:date,rosters:Object.fromEntries(clubs.map(club=>[club,farmGameRoster(s,club).map(p=>p.id)])),excluded:[]};
  s.proWorld!.farmPostseason!.series.push(row);schedule(s,row,date);
}
export function reviewFarmPostseason(s:GameState){
  const w=s.proWorld,c=s.calendar.competitions.find(c=>c.id==='pro-second');if(!w||!c||w.seasonClosed||!['camp','regular','postseason'].includes(w.stage))return;
  if(!w.farmPostseason){
    const games=s.calendar.events.filter(g=>g.competitionId==='pro-second');
    if(!games.length||s.date<c.endDate||games.some(g=>!['completed','forfeit'].includes(g.status)))return;
    if(c.divisions?.length){
      // 북부 1위 vs 남부 1위 단판. 홈은 정규시즌 성적이 더 좋은 팀(같으면 득실차, 그래도 같으면 북부).
      const leaders=divisionStandings(s.calendar,'pro-second').map(d=>d.standings[0]).filter(Boolean);if(leaders.length<2)return;
      const [home,away]=[...leaders].sort((a,b)=>compareLeagueRecords(a,b)||b.difference-a.difference);
      w.farmPostseason={format:'final-v1',seeds:leaders.map(row=>row.teamId),series:[]};c.championTeamId=home.teamId;
      const opening=farmPostseasonOpeningDate(w.year,addDays(s.date,1));
      series(s,'final','final',[home.teamId,away.teamId],opening,1);
      proNews(s,`2군 정규시즌 종료 · ${teamById(s,leaders[0].teamId)?.name}(북부 1위)–${teamById(s,leaders[1].teamId)?.name}(남부 1위) 챔피언결정전 ${opening} 단판`);
      if(isLowerTeam(getPlayer(s).teamId)){const notice=farmRegularFinishNotice(s);proNotice(s,`farm-postseason:${w.year}`,notice.title,notice.message);}
    }else{
    const seeds=careerLeagueTable(s.calendar,'pro-second').slice(0,4).map(row=>row.teamId);if(seeds.length<4)return;
    c.championTeamId=seeds[0];w.farmPostseason={seeds,series:[]};
    const opening=farmPostseasonOpeningDate(w.year,addDays(s.date,1));
    series(s,'semi-a','semi',[seeds[0],seeds[3]],opening);series(s,'semi-b','semi',[seeds[1],seeds[2]],opening);
    proNews(s,`2군 정규시즌 종료 · 상위 4팀 포스트시즌 ${opening} 개막 · 준결승 3전 2선승 / 결승 5전 3선승`);
    if(isLowerTeam(getPlayer(s).teamId)){const notice=farmRegularFinishNotice(s);proNotice(s,`farm-postseason:${w.year}`,notice.title,notice.message);}
    }
  }
  const post=w.farmPostseason;
  for(const row of post.series){
    if(row.winner!==undefined||row.lastDate>s.date||row.processedGame===row.game-1)continue;
    const g=s.calendar.events.find(g=>g.id===`${w.year}:farm:${row.id}:${row.game-1}`);if(!g||!['completed','forfeit'].includes(g.status))continue;row.processedGame=row.game-1;
    const winner=g.status==='forfeit'?(g.forfeitTeamId===g.homeTeamId?g.awayTeamId:g.homeTeamId):g.score[0]===g.score[1]?undefined:g.score[0]>g.score[1]?g.homeTeamId:g.awayTeamId;
    if(winner!==undefined)row.wins[row.clubs.indexOf(winner)]++;
    // 단판(target 1)은 승부가 날 때까지 다음 날 재경기한다(최대 5경기, 그래도 무승부면 홈 팀)
    if(row.wins.some(n=>n>=row.target)||row.game>=(row.target===1||row.stage==='final'?5:3))row.winner=row.clubs[row.wins[0]>=row.wins[1]?0:1];
    if(row.winner!==undefined){s.calendar.competitions.find(c=>c.id===g.competitionId)!.championTeamId=row.winner;settleSeriesMvp(s,row,true,{level:'second'});}
    else schedule(s,row,addDays(s.date,1));
  }
  const semis=post.series.filter(r=>r.stage==='semi');
  if(semis.length===2&&semis.every(r=>r.winner!==undefined)&&!post.series.some(r=>r.stage==='final')){
    const clubs=semis.map(r=>r.winner!).sort((a,b)=>post.seeds.indexOf(a)-post.seeds.indexOf(b)) as [number,number];series(s,'final','final',clubs,addDays(s.date,1));
  }
  const final=post.series.find(r=>r.stage==='final');if(final?.winner!==undefined&&post.champion===undefined){
    post.champion=final.winner;proNews(s,`${teamById(s,final.winner)?.name??'2군'} · 2군 포스트시즌 우승`);
    if(isLowerTeam(getPlayer(s).teamId)&&post.seeds.includes(proGameTeam(getPlayer(s))))proNotice(s,`farm-finish:${w.year}`,'2군 포스트시즌 종료',`${teamById(s,final.winner)?.name??'2군'}이 우승했습니다. 2군 포스트시즌 기록은 정규시즌과 별도로 보관합니다.`);
  }
}
export function farmPlayoffRoster(s:GameState,game:Game){
  const row=s.proWorld?.farmPostseason?.series.find(r=>game.competitionId===`pro-farm-playoffs-${r.id}`);
  return [game.homeTeamId,game.awayTeamId].map(team=>farmGameRoster(s,team).filter(p=>!row||row.rosters[String(team)]?.includes(p.id)));
}
