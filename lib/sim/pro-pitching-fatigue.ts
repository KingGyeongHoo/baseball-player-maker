import type {Player} from './types';
import {equipmentStats} from './offseason-shop';

const PITCH_CAPS=[105,100,95,95,90];
export const proPitchingFatigueRules={
  minimumStarterStamina:50,starterLimit:80,relieverLimit:20,
  fatigueAt50:.865,fatigueAt100:.4325,continuationRatio:.3,recoveryPerPoint:.4,
  // 선발 순번(기량순 1~5선발)별 교체 기준: 피로 한도 비율(starterLimit 기준), 실점 강판 기준, 투구수 한도.
  // 투구수 한도에 이르면 다음 타석 전에 교체한다. 6번째 이후 대체 선발은 5선발 기준을 쓴다.
  rotationLeash:[{limitRatio:1.25,runs:6,pitches:PITCH_CAPS[0]},{limitRatio:1.2,runs:5,pitches:PITCH_CAPS[1]},{limitRatio:1.15,runs:5,pitches:PITCH_CAPS[2]},{limitRatio:1,runs:4,pitches:PITCH_CAPS[3]},{limitRatio:.85,runs:3,pitches:PITCH_CAPS[4]}],
};
// 프로 훈련은 피로를 직접 더하지 않고 하루 회복량 배율만 바꾼다.
// 가중 훈련 부하 0%=×1.2, 25%=×1.0, 100%=×0.4 (구간별 선형)
export const proFatigueRules={
  batterRecoveryPerPoint:.2,restMultiplier:1.2,neutralLoad:.25,fullLoadMultiplier:.4,
  // 균형 부하 초과분에 비례한 하루 훈련 부상 부담(풀 부하=10)
  // 주간 위험: 항목당 3개 이하 낮음, 4개 보통, 5개 높음
  overloadBurden:10,
  // 9이닝 기준 프로 타자 출전 피로(수비 위치별)
  batterGame:{C:9,SS:7,CF:7,DH:4,other:6},
  // 프로 타자는 피로 50부터 능력이 완만하게 하락한다(100에서 effective_min)
  batterPenaltyStart:50,
  // 프로 타자는 피로가 이 값 이상이면 대체 선수가 있을 때 선발 라인업에서 쉰다
  batterRestFatigue:80,
};
export const proStarterEligible=(p:Player)=>equipmentStats(p).stamina>=proPitchingFatigueRules.minimumStarterStamina;
export const proDailyRecovery=(recovery:number,pitcher=true)=>Math.max(0,Math.min(100,recovery))*(pitcher?proPitchingFatigueRules.recoveryPerPoint:proFatigueRules.batterRecoveryPerPoint);
export const proRecoveryMultiplier=(loadRatio:number,conditioning=1)=>{
  const r=proFatigueRules,load=Math.max(0,Math.min(1,loadRatio));
  const base=load<=r.neutralLoad?r.restMultiplier-(r.restMultiplier-1)*load/r.neutralLoad:1-(1-r.fullLoadMultiplier)*(load-r.neutralLoad)/(1-r.neutralLoad);
  // 컨디셔닝 코치는 훈련으로 줄어든 회복분만 conditioning 비율로 줄인다
  return base<1?1-(1-base)*conditioning:base;
};
export const proOverloadBurden=(loadRatio:number,conditioning=1)=>{
  const r=proFatigueRules;
  return Math.max(0,(Math.min(1,loadRatio)-r.neutralLoad)/(1-r.neutralLoad))*r.overloadBurden*conditioning;
};
export const proBatterGameFatigue=(fieldIndex:number)=>{
  // fieldPositions 순서: C, SS, CF, 2B, 1B, 3B, LF, RF, DH
  const g=proFatigueRules.batterGame;
  return fieldIndex===0?g.C:fieldIndex===1?g.SS:fieldIndex===2?g.CF:fieldIndex===8?g.DH:g.other;
};
export const proRotationLeash=(slot:number)=>{
  const leash=proPitchingFatigueRules.rotationLeash;
  return leash[Math.min(leash.length,Math.max(1,Math.floor(slot)))-1];
};
export const proPitcherCollapsed=(starter:boolean,runs:number,batters:number,starterRuns=4)=>runs>=(starter?starterRuns:2)&&batters>=(starter?12:5);
export function proPitchFatigueRate(stamina:number,multiplier=1){
  const r=proPitchingFatigueRules,s=Math.max(0,Math.min(100,stamina));
  return (r.fatigueAt50+(s-50)*(r.fatigueAt100-r.fatigueAt50)/50)*multiplier;
}
// The game resolves plate appearances, not individual pitches. A separate
// seeded roll estimates pitch count without consuming the outcome RNG stream.
export function estimatedProPitches(result:'walk'|'strikeout'|'inPlay',control:number,roll:number){
  const minimum=result==='walk'?4:result==='strikeout'?3:1;
  const spread=result==='inPlay'?6:4;
  // 제구 보정은 타석 절반에만 1구씩(제구 80 이상 -1, 40 미만 +1). 매 타석 -1이면 9이닝 100구 안팎으로 너무 적다
  const half=(roll*7)%1<.5,extra=roll>.92?2:0,command=!half?0:control<40?1:control>=80?-1:0;
  return Math.max(minimum,minimum+Math.floor(roll*spread)+extra+command);
}
export type ProPitchStint={rate:number;budget:number;inningPitches:number;mustExit:boolean};
export type ProPitchWorkload={version:1;stints:Record<string,ProPitchStint>};
export function proPitchStint(fatigue:number,rate:number,starter:boolean):ProPitchStint{
  const limit=starter?proPitchingFatigueRules.starterLimit:proPitchingFatigueRules.relieverLimit;
  return {rate,budget:Math.max(0,Math.floor((limit-fatigue)/rate+1e-9)),inningPitches:0,mustExit:false};
}
export function finishProPitchingInning(stint:ProPitchStint,starter:boolean){
  if(!starter)stint.mustExit=stint.inningPitches>stint.budget*proPitchingFatigueRules.continuationRatio+1e-9;
  stint.inningPitches=0;
}
export function validProPitchWorkload(value:unknown):value is ProPitchWorkload{
  if(!value||typeof value!=='object')return false;
  const w=value as ProPitchWorkload;
  return w.version===1&&!!w.stints&&typeof w.stints==='object'&&!Array.isArray(w.stints)&&Object.values(w.stints).every(row=>
    !!row&&Number.isFinite(row.rate)&&row.rate>0&&Number.isInteger(row.budget)&&row.budget>=0
    &&Number.isInteger(row.inningPitches)&&row.inningPitches>=0&&typeof row.mustExit==='boolean');
}
