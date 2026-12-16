import {restoreSchoolAwards} from './school-awards';
import { draftAssessment, draftClubs } from "./draft";
import { getPlayer, hash } from "./engine";
import { statKeys, type DevelopmentalOffer, type DraftPick, type GameState, type Player } from "./types";

export function rejectedDraftOffers(s: GameState): string[] {
  const p=getPlayer(s),pick=s.draft.find(row=>row.playerId===p.id);
  if(s.careerMode||s.phase!=="ended"||p.grade!==3||!s.draftOutcome?.revealed||!pick)return [];
  return draftClubs.filter(club=>club!==pick.club)
    .map(club=>({club,order:hash(`${s.seed}:rejected-draft:${s.calendar.seasonYear}:${p.id}:${club}`)}))
    .sort((a,b)=>a.order-b.order||a.club.localeCompare(b.club)).slice(0,3).map(row=>row.club);
}
export function rejectDraftPick(input: GameState): GameState {
  if(input.careerEvent||input.careerNotice||rejectedDraftOffers(input).length!==3)throw new Error("고3 드래프트 결과를 확인한 뒤 지명을 거부할 수 있습니다.");
  if(input.draftOutcome?.rejected)return input;
  const s=structuredClone(input);
  s.draftOutcome!.rejected=true;
  return s;
}

/**
 * 지명받지 못한 선수에게 입단 제의(신고선수·포항 웨일즈)가 가는 기준. 둘은 같은 기준을 쓴다:
 * 마지막 지명자와 드래프트 평가 차이 2점 이내이거나, 능력치 하나가 같은 졸업 대상 중 TOP5.
 */
export function undraftedOfferBasis(p:Player,cutoff:number,pool:Player[],date:string):Omit<DevelopmentalOffer,"club">|null{
  const scoreGap=Math.max(0,cutoff-draftAssessment(p,date));
  if(scoreGap<=2+1e-9)return {reason:"nearCutoff",scoreGap};
  for(const stat of statKeys){
    const rank=1+pool.filter(other=>other.id!==p.id&&other.stats[stat]>p.stats[stat]).length;
    if(rank<=5)return {reason:"topSkill",scoreGap,stat,rank};
  }
  return null;
}
function draftTail(board:DraftPick[],players:Player[],date:string){
  return board.flatMap(pick=>{const player=players.find(other=>other.id===pick.playerId);return player?[{pick,score:draftAssessment(player,date)}]:[];})
    .sort((a,b)=>a.score-b.score||b.pick.overall-a.pick.overall)[0];
}
export function developmentalOffer(s: GameState): DevelopmentalOffer | null {
  const p = getPlayer(s);
  if (s.careerMode || s.phase !== "ended" || p.grade !== 3 || !s.draft.length || s.draft.some(d => d.playerId === p.id)) return null;
  const tail=draftTail(s.draft,s.players,s.date);if(!tail)return null;
  const basis=undraftedOfferBasis(p,tail.score,s.players.filter(other=>!other.careerMode),s.date);
  return basis?{club:tail.pick.club,...basis}:null;
}
/**
 * 2군 전용 구단 포항 웨일즈의 입단 제의. 신고선수 제의와 같은 기준이다(포항은 남는 선수를 받는 곳이 아니다).
 * 고교: 신고선수 제의를 받았거나 지명을 거부해 신고선수 제안을 받은 선수. 대학: 재도전 드래프트 기준 같은 판정.
 */
export function pohangOffer(s:GameState):boolean{
  if(s.phase!=="ended")return false;
  const p=getPlayer(s);
  if(!s.careerMode){
    if(p.grade!==3||!s.draftOutcome?.revealed)return false;
    if(s.draft.some(d=>d.playerId===p.id))return s.draftOutcome.rejected===true;
    return !!(s.draftOutcome.offer??developmentalOffer(s));
  }
  if(s.careerMode!=="college")return false;
  const board=s.postSchool?.collegeDraft??[];
  if(!board.length||board.some(d=>d.playerId===p.id))return false;
  const tail=draftTail(board,s.players,s.date);
  return !!tail&&!!undraftedOfferBasis(p,tail.score,s.players,s.date);
}
export function revealDraftResult(input: GameState): GameState {
  if (input.phase !== "ended" || input.careerMode) throw new Error("고교 드래프트가 끝난 뒤 결과를 확인할 수 있습니다.");
  input=restoreSchoolAwards(input);
  if (input.draftOutcome?.revealed) return input;
  const s = structuredClone(input);
  s.draftOutcome = {revealed:true,offer:input.draftOutcome?.offer ?? developmentalOffer(input)};
  return s;
}
