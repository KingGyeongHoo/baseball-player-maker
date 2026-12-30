import type {Stat} from "./types";

const physicalStats:readonly Stat[]=["power","speed","velocity","arm","stamina","recovery"];
export const isPhysicalStat=(key:Stat)=>physicalStats.includes(key);
// 노화 유지 한도(최고치 − 누적 노화 차감)를 받는 능력. 야구 지능만 제외한다
export const isAgingCappedStat=(key:Stat)=>key!=="bq";

// 연간 노화 감소량(점). 하락 시작 해에 first, 이후 해마다 step씩 커지고 max에서 멈춘다.
// 특정 나이에 갑자기 꺾이는 배수는 두지 않는다(2026-12-30 사용자 지정). 실제 노화와 스카우팅 전망이 같은 값을 쓴다
export const agingLossRules={
  // 스피드·구속
  fast:{first:1,step:.45,max:4.5},
  // 파워·어깨·스태미나·회복력
  body:{first:.7,step:.35,max:3.75},
  // 컨택·수비·제구·변화구
  skill:{first:.3,step:.25,max:3},
} as const;

export function yearlyAgingLoss(key:Stat,age:number,declineStart:number){
  const elapsed=age-declineStart;
  if(elapsed<0)return 0;
  // 야구 지능은 하락 시작 8년 뒤부터 아주 조금만 내려간다
  if(key==="bq")return elapsed<8?0:Math.min(.2,.05+.025*(elapsed-8));
  const rule=agingLossRules[key==="speed"||key==="velocity"?"fast":isPhysicalStat(key)?"body":"skill"];
  return Math.min(rule.max,rule.first+rule.step*elapsed);
}
