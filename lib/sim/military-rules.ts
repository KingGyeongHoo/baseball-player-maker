// 병역 규칙 중 엔진·평가·시상이 함께 쓰는 순수 함수(docs/military-and-farm-only-teams.md 1·6장).
// engine.ts가 이 파일을 쓰므로 여기서는 타입만 가져온다(순환 import 방지).
import type {Player,Policy,RecordLine} from './types';

type Term={enlist:string;discharge:string};
const yearOf=(date:string)=>Number(date.slice(0,4));
/** 현역 복무 기간(끝난 복무, 복무 중, 입대 확정) */
function activeTerms(p:Player):Term[]{
  const m=p.military;if(!m)return [];
  const rows:Term[]=(m.history??[]).filter(row=>row.kind==='active');
  if(m.status==='serving'&&m.kind==='active'&&m.enlist&&m.discharge)rows.push({enlist:m.enlist,discharge:m.discharge});
  if(m.next?.kind==='active')rows.push(m.next);
  return rows;
}
/** 현역 복무 중 */
export const militaryActiveServing=(p:Player)=>p.military?.status==='serving'&&p.military.kind==='active';
/** 경기·등록 심사·승격에서 빠진다: 현역 복무 중이거나, 1월 입대자가 7월 전역한 뒤 그 시즌이 끝날 때까지 */
export function militaryUnavailable(p:Player,date:string){
  const m=p.military;return !!m&&(m.status==='serving'&&m.kind==='active'||!!m.restUntil&&date<m.restUntil);
}
/** 현역 입대 연도와 전역 연도에는 MVP·골든글러브·올스타·개인 타이틀 자격이 없다 */
export function militaryAwardBlocked(p:Player,year:number){
  return activeTerms(p).some(term=>yearOf(term.enlist)===year||yearOf(term.discharge)===year);
}
/** 현역 복무가 걸친 시즌(입대 연도~전역 연도). 누적 평가·은퇴 예우 누적 WAR에서 뺀다 */
export function militaryServiceYear(p:Player,year:number){
  return activeTerms(p).some(term=>yearOf(term.enlist)<=year&&year<=yearOf(term.discharge));
}
/** 현역 복무가 걸친 시즌에 1군 기록이 없으면 그해 한국시리즈 우승 기록을 받지 않는다(7월 입대자가 상반기 1군에서 뛰었으면 받는다) */
export function militaryChampionshipExcluded(p:Player,year:number,first?:RecordLine){
  if(!militaryServiceYear(p,year))return false;
  const line=first??p.career.find(row=>row.careerMode==='pro'&&row.year===year)?.byLevel?.first;
  return !line||!(line.batting.PA>0||line.pitching.BF>0||line.pitching.outs>0||(line.games?.batting??0)>0||(line.games?.pitching??0)>0);
}
/** 현역 복무 중 훈련 부상 위험 배율 */
export const militaryTrainingRisk=1.3;
const pitchingRoles=['선발','중간계투','마무리'];
/** 현역 복무 중 훈련: 본인 분야 항목과 피지컬은 2, 나머지는 0(사용자 선수의 훈련 방침도 복무 중에는 이 값을 쓴다) */
export function militaryTrainingPolicy(p:Player):Policy|undefined{
  if(!militaryActiveServing(p))return;
  const pitcher=pitchingRoles.includes(p.primaryRole);
  return {mode:'normal',tickets:{contact:pitcher?0:2,power:pitcher?0:2,speed:pitcher?0:2,defense:pitcher?0:2,velocity:pitcher?2:0,control:pitcher?2:0,movement:pitcher?2:0,physical:2}};
}
/** 입대 예정(합격·현역 확정, 또는 현역 지원 후 발표 대기). 구단은 입대 예정자를 방출·트레이드하지 않는다 */
export const militaryEnlistPending=(p:Player)=>!!p.military?.next||p.military?.status==='pending'&&p.military.application?.result==='pending'&&p.military.application.choice==='active';
