import type {Player} from './types';
export type GameFatigue={pitching:number;fielding:number};
export type FatigueField=keyof GameFatigue;
const bounded=(n:number)=>Math.max(0,Math.min(100,n));
export const splitFatigue=(p:Player)=>p.careerMode==='pro'||!!p.professional||!!p.gameFatigue;
// Legacy fatigue stays in the common pool; no invented split or lost fatigue.
export const fatigueFor=(p:Player,field:FatigueField)=>bounded(p.fatigue+(splitFatigue(p)?p.gameFatigue?.[field]??0:0));
export const fatigueTotal=(p:Player)=>p.fatigue+(p.gameFatigue?.pitching??0)+(p.gameFatigue?.fielding??0);
export const playingFatigue=(p:Player)=>p.twoWay?Math.max(fatigueFor(p,'pitching'),fatigueFor(p,'fielding')):fatigueFor(p,['선발','중간계투','마무리'].includes(p.primaryRole)?'pitching':'fielding');
export const fieldingReady=(p:Player)=>!splitFatigue(p)||fatigueFor(p,'fielding')<90;
export function addGameFatigue(p:Player,field:FatigueField,amount:number){
  if(!splitFatigue(p)){const before=p.fatigue;p.fatigue=bounded(before+amount);return p.fatigue-before;}
  const pools=p.gameFatigue??={pitching:0,fielding:0},before=pools[field];pools[field]=bounded(before+amount);return pools[field]-before;
}
export function recoverGameFatigue(p:Player,recovery:number,days=1){
  if(!p.gameFatigue)return 0;
  let recovered=0;
  for(const field of ['pitching','fielding'] as const){const before=p.gameFatigue[field];p.gameFatigue[field]=Math.max(0,before-bounded(recovery)*.4*days);recovered+=before-p.gameFatigue[field];}
  return recovered;
}
export function fieldingFatigueCost(stamina:number,plateAppearances:number,outs:number,runningAttempts=0,multiplier=1){
  return (plateAppearances*.6+outs/3*.6+runningAttempts*.8)*(.9-.006*bounded(stamina))*multiplier;
}
export const validGameFatigue=(value:unknown):value is GameFatigue=>!!value&&typeof value==='object'&&['pitching','fielding'].every(key=>{const n=(value as Record<string,unknown>)[key];return typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100;});
