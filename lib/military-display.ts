// 병역 상태의 화면 표기(대시보드·커리어·로스터·기록표). 규칙은 lib/sim/military.ts, military-rules.ts.
import {canApplySangmu,canDeferMilitary,militaryRules,militaryWindow} from "./sim/military";
import {clubLabel} from "./sim/club-names";
import {MUNGYEONG_CLUB,teamClub} from "./sim/team-ids";
import type {GameState,Player,RecordLine} from "./sim/types";

const choiceLabels={sangmu:"상무 지원",active:"현역 지원",defer:"입영 연기"} as const;
/** 프로필 한 줄: "미필 · 상무 지원 가능(27세 4월까지)", "복무 중 · 문경 피닉스 · 2046-07-01 전역", "군필", "면제(올림픽 금메달)" */
export function militaryProfileLabel(s:GameState,p:Player){
  const m=p.military;if(!m||!p.professional)return undefined;
  if(m.scandal)return "병역 비리 연루 · 강제 은퇴";
  if(m.status==="serving")return m.kind==="active"?`현역 복무 중 · ${m.club===undefined?"무소속":`${clubLabel(s,m.club)} 잔류군`} · ${m.discharge} 전역`:`복무 중 · 문경 피닉스 · ${m.discharge} 전역`;
  if(m.status==="done")return m.restUntil&&s.date<m.restUntil?"군필 · 시즌 종료 후 2군 복귀":"군필";
  if(m.status==="exempt")return `면제(${m.exemptReason?.replace(/^\d{4} /,"")??"국제대회"})`;
  if(m.next)return `${m.next.kind==="active"?"현역":"문경 피닉스(상무)"} 입대 예정 · ${m.next.enlist} 입대`;
  const age=p.age??19,year=Number(s.date.slice(0,4));
  const pending=m.application?.result==="pending"?` · 이번 신청: ${choiceLabels[m.application.choice]}`:"";
  // 아직 남은 신청 기간이 있는지(이번 해 4월·10월 기간의 발표 전이면 그 기간도 센다)
  const left=(allowed:(age:number,kind:"april"|"october")=>boolean)=>allowed(age+1,"april")||(["april","october"] as const).some(kind=>allowed(age,kind)&&s.date<militaryWindow(year,kind).result);
  if(left(canApplySangmu))return `미필 · 상무 지원 가능(${militaryRules.sangmuMaxAge}세 4월까지)${pending}`;
  if(left(canDeferMilitary))return `미필 · 입영 연기 가능(${militaryRules.deferMaxAge}세 10월까지)${pending}`;
  // 만 29세 10월 신청은 입영 연기 마감(연기하면 병역 비리 연루 위험)
  if(age<=militaryRules.deferMaxAge&&s.date<militaryWindow(year,"october").result)return `미필 · 입대 결정 마감(${militaryRules.deferMaxAge}세 10월 신청)${pending}`;
  return `미필 · 입영 연기 기한 초과${pending}`;
}
/** 프로필 카드 "병역" 상태: 미필 · 복무 중(상무/현역) · 군필 · 면제(올림픽/WBC) · 병역 비리. detail은 기한·일정 안내 */
export function militaryProfileStatus(s:GameState,p:Player):{status:string;detail?:string}|undefined{
  const m=p.military;if(!m||!p.professional)return undefined;
  if(m.scandal)return {status:"병역 비리",detail:"강제 은퇴"};
  if(m.status==="serving")return {status:`복무 중(${m.kind==="active"?"현역":"상무"})`,detail:`${m.discharge} 전역`};
  if(m.status==="done")return {status:"군필"};
  if(m.status==="exempt"){const reason=m.exemptReason?.replace(/^\d{4} /,"");
    return {status:`면제(${reason?.startsWith("올림픽")?"올림픽":reason?.startsWith("WBC")?"WBC":"국제대회"})`,...(reason?{detail:m.exemptReason}:{})};}
  // 미필은 신청 기한·이번 신청 같은 안내 없이 상태만 보인다. 입대 일정이 잡혔을 때만 날짜를 붙인다
  if(m.next)return {status:"미필",detail:militaryProfileLabel(s,p)!};
  return {status:"미필"};
}
/** 소속 표기: 상무 복무자는 "문경 피닉스 (원소속 구단)" */
export function militaryTeamName(s:GameState,p:Player,base:string){
  const m=p.military;
  return p.teamId>=0&&teamClub(p.teamId)===MUNGYEONG_CLUB&&m?.status==="serving"&&m.club!==undefined?`문경 피닉스 (${clubLabel(s,m.club)})`:base;
}
/** 기수 태그(로스터의 선수 이름 옆). 전역일은 붙이지 않고 툴팁·프로필에서 보여 준다 */
export function militaryCohortTag(p:Player){
  const m=p.military;if(m?.status!=="serving"||!m.discharge)return undefined;
  return `${m.cohort??"—"}기`;
}
const played=(r?:RecordLine)=>!!r&&(r.batting.PA>0||r.pitching.BF>0||r.pitching.outs>0||(r.games?.batting??0)>0||(r.games?.pitching??0)>0);
/**
 * 기록표 소속 칸: 현역 복무가 걸친 시즌(3~10월)은 "군 입대"(그해 경기 기록이 있으면 "원소속 · 군 입대"),
 * 상무 복무 시즌은 보관 기록의 소속(문경 피닉스)을 그대로 쓴다.
 */
export function militarySeasonClub(p:Player,year:number,schoolName:string|undefined,records?:RecordLine){
  const m=p.military;if(!m)return schoolName;
  const terms=[...(m.history??[]),...(m.status==="serving"&&m.enlist&&m.discharge?[{kind:m.kind,enlist:m.enlist,discharge:m.discharge}]:[])];
  const active=terms.some(t=>t.kind==="active"&&t.enlist<=`${year}-10-31`&&t.discharge>=`${year}-03-01`);
  if(!active)return schoolName;
  return played(records)&&schoolName?`${schoolName} · 군 입대`:"군 입대";
}
