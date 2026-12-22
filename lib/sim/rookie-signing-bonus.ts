// 신인 입단 계약금: 드래프트 순위(라운드·순번)로 기본액을 정하고,
// 지명 당시 OVR과 재능이 함께 높을수록 라운드별 상한까지 끌어올린다.
// 신고선수(육성)·포항 웨일즈·직접 입단에는 계약금이 없다.
import type {DraftPick} from "./types";
import type {ProfessionalPlayer} from "./pro-types";

const ramp=(value:number,low:number,high:number)=>Math.min(1,Math.max(0,(value-low)/(high-low)));
const roundTo=(amount:number,unit:number)=>Math.round(amount/unit)*unit;

/** OVR 70→80, 재능 6→10 구간에서 0→1. OVR 쪽은 제곱이라 최상위권에서만 크게 오른다 */
export const rookieEliteFactor=(ability:number,talent:number)=>ramp(ability,70,80)**2*ramp(talent,6,10);

export function rookieSigningBonus(pick:Pick<DraftPick,"overall"|"ability"|"talent">&Partial<Pick<DraftPick,"round"|"slot">>){
  const round=pick.round??Math.ceil(pick.overall/10),slot=pick.slot??((pick.overall-1)%10)+1;
  const order=ramp(slot,1,10);
  // [기본액(순번 1→10), 최고 평가 상한]
  const [base,cap]=round===1?[300_000_000-200_000_000*order,1_000_000_000]
    :round===2?[80_000_000-10_000_000*order,300_000_000]
    :round===3?[70_000_000-10_000_000*order,200_000_000]
    :round<=6?[55_000_000-15_000_000*ramp((round-4)*10+slot-1,0,29),100_000_000]
    :[35_000_000-5_000_000*ramp((round-7)*10+slot-1,0,59),70_000_000];
  const elite=rookieEliteFactor(pick.ability,pick.talent);
  return roundTo(base+elite*Math.max(0,cap-base),round===1?10_000_000:1_000_000);
}

/** 입단 계약(첫 연봉 계약)에 계약금을 한 번만 지급한다 */
export function payRookieSigningBonus(pro:ProfessionalPlayer,amount:number){
  const contract=pro.contract;if(!contract||amount<=0)return 0;
  if(pro.bonuses?.some(row=>row.contractId===contract.id&&row.kind==="signing"))return 0;
  (pro.bonuses??=[]).push({year:contract.startYear,club:contract.club,contractId:contract.id,kind:"signing",amount});
  pro.earnings+=amount;
  return amount;
}
