import type {Namesake} from "../../lib/sim/types";

const badges={active:["PRO","현역 프로 선수"],star:["STAR","현역 최고 선수"],legend:["LEGEND","역대 선수"]} satisfies Record<Namesake["kind"],[string,string]>;
/** 메인 대시보드에서 동명이인 보너스를 받은 내 선수의 이름 옆 딱지. 보너스가 없는 선수는 아무것도 보이지 않는다 */
export default function NamesakeBadge({player}:{player:{namesake?:Namesake}}){
  const kind=player.namesake?.kind;if(!kind)return null;
  const [text,description]=badges[kind];
  return <span className={`namesake-badge ${kind}`} title={`${description}와 동명이인`}>{text}</span>;
}
