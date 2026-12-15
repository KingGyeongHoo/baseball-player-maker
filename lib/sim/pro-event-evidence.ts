import {addDays,emptyRecord,getPlayer,mergeRecord,roleFor,roleScore} from "./engine";
import {ensureProEvents} from "./pro-event-ledger";
import type {GameState,Player,Position} from "./types";
import {canPlayPosition} from './position-eligibility';
import {proRoleAptitudeIssue} from './pro-role-evaluation';
import {isFirstTeam,sameClub} from "./team-ids";

export function recentProEvidence(s:GameState,p:Player,date=s.date){
  const level=p.teamId<0||isFirstTeam(p.teamId)?"first":"second",competition=`pro-${level}`,from=addDays(date,-14),upper=date>s.date?s.date:date,records=emptyRecord();let starts=0,teamGames=0,startsKnown=true;
  for(const game of s.calendar.events){if(game.date<=from||game.date>upper||game.status!=="completed"||game.competitionId!==competition)continue;
    if([game.homeTeamId,game.awayTeamId].includes(p.teamId)){teamGames++;if(!game.proAppearanceComplete)startsKnown=false;}
    if(game.boxScore[p.id])mergeRecord(records,game.boxScore[p.id]);
    if(game.proAppearances?.[p.id]?.startedPitching)starts++;
  }
  const opening=s.calendar.competitions.find(c=>c.id===competition)?.startDate??`${s.calendar.seasonYear}-03-01`;
  const tracked=ensureProEvents(s).introducedAt<=from&&(s.proWorld?.stage==="camp"?`${s.calendar.seasonYear}-03-01`:opening)<=from&&(!p.professional?.lastRegistration||p.professional.lastRegistration<=from);
  return {records,starts,startsKnown,teamGames,tracked,from,level};
}
export function proFieldTarget(s:GameState,p:Player=getPlayer(s)):Position|undefined {
  const adjacent:Partial<Record<Position,Position[]>>={C:["1B"],"1B":["3B"],"2B":["SS"],"3B":["1B"],SS:["2B"],LF:["RF"],CF:["LF","RF"],RF:["LF"]},order:Position[]=["C","1B","2B","3B","SS","LF","CF","RF"];
  const candidates=[...new Set([...p.eligiblePositions,...(adjacent[p.position]??[])])].filter(pos=>canPlayPosition(p,pos)&&pos!==p.position&&!['SP','RP','CP','DH'].includes(pos)&&!proRoleAptitudeIssue(p,pos));
  const rivals=(position:Position)=>s.players.filter(q=>q.id!==p.id&&sameClub(q.teamId,p.teamId)&&q.professional?.employment==="active"&&q.position===position).length;
  return candidates.sort((a,b)=>roleScore(p,roleFor(b),b)-roleScore(p,roleFor(a),a)||rivals(a)-rivals(b)||order.indexOf(a)-order.indexOf(b))[0];
}
