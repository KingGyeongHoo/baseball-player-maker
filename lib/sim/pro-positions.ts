import type { Player, Position,ProSquad } from "./types";
import type {FaTerms} from "./pro-types";
import {canPlayPosition} from './position-eligibility';
import {proStarterEligible} from './pro-pitching-fatigue';
import {inClub,teamLevel,sameClub} from "./team-ids";
const squadOrder:ProSquad[]=["first","second","third","developmental"];

// Eligibility is a list of positions a player may request, not simultaneous
// competition for every one of those jobs. Two-way roles are explicit jobs.
export function currentProPosition(p: Player, position: Position) {
  return canPlayPosition(p,position)&&(position!=='SP'||proStarterEligible(p))&&(p.position === position || p.twoWay?.battingPosition === position || p.twoWay?.pitchingPosition === position);
}
export function guaranteedProSquad(p:Player,date:string):ProSquad|undefined {
  const contract = p.professional?.contract, terms = contract?.faTerms, year = Number(date.slice(0, 4));
  // An accepted next-year contract already protects offseason registrations.
  // A mistaken demotion must not erase the promise itself.
  return contract&&terms?.starterGuaranteed&&p.professional?.employment==="active"&&inClub(p.teamId,contract.club)
    &&year<=contract.endYear&&currentProPosition(p,terms.position)?terms.startingLevel:undefined;
}
export function guaranteedProStarter(p: Player, position: Position, date: string) {
  const squad=guaranteedProSquad(p,date);
  return !!squad&&p.professional?.contract?.faTerms?.position===position
    &&teamLevel(p.teamId)===squadOrder.indexOf(squad);
}
export function canAssignProSquad(p:Player,level:ProSquad,date:string){
  // 병역 복무 중이거나 7월 전역 후 쉬는 선수는 등록 군을 바꾸지 않는다
  if(p.military?.status==='serving'||p.military?.restUntil&&date<p.military.restUntil)return false;
  const promised=guaranteedProSquad(p,date);
  return !promised||squadOrder.indexOf(level)<=squadOrder.indexOf(promised)
    ||p.teamId>=0&&squadOrder.indexOf(level)<teamLevel(p.teamId);
}
// position을 주면 같은 구단에서 그 포지션을 맡는 선수(제안받은 포지션의 경쟁자)를 찾는다
export function positionRivals(players: Player[], player: Player, position: Position = player.position) {
  return players.filter(p => sameClub(p.teamId, player.teamId)
    && p.professional?.employment !== "retired" && currentProPosition(p, position));
}
export function validFaTerms(value:unknown):value is FaTerms{
  if(!value||typeof value!=="object")return false;const t=value as FaTerms;
  return ["starter","money","contender","security","rebuild","continuity"].includes(t.plan)
    &&typeof t.title==="string"&&typeof t.description==="string"&&["C","1B","2B","3B","SS","LF","CF","RF","DH","SP","RP","CP"].includes(t.position)
    &&["first","second","third","developmental"].includes(t.startingLevel)&&(t.starterGuaranteed===undefined||typeof t.starterGuaranteed==="boolean")
    &&(t.recentRecord===undefined||Number.isInteger(t.recentRecord.seasons)&&t.recentRecord.seasons>0&&t.recentRecord.seasons<=3
      &&Number.isFinite(t.recentRecord.rank)&&t.recentRecord.rank>=1&&t.recentRecord.rank<=10
      &&Number.isFinite(t.recentRecord.winPercentage)&&t.recentRecord.winPercentage>=0&&t.recentRecord.winPercentage<=1);
}
