// 병역 제도: 문경 피닉스(상무) 지원·선발, 현역 입대, 입영 연기, 면제.
// 설계: docs/military-and-farm-only-teams.md 1·2·6장. 전역은 farm-clubs.ts dischargeMilitaryPlayers.
//
// 일정(매년, reviewMilitaryCalendar가 지난 일정을 날짜순으로 모두 따라잡는다)
// - 4월 첫째 주 월요일: 같은 해 7월 기수 신청 → 5월 마지막 월요일 결과 발표 → 7월 첫째 주 월요일 입대
// - 10월 첫째 주 월요일: 다음 해 1월 기수 신청 → 11월 마지막 월요일 결과 발표 → 1월 첫째 주 월요일 입대
// - 전역: 입대 18개월 뒤 첫째 주 수요일(cohortDates). 짝수 기수 입대 이틀 뒤 홀수 기수가 전역한다(몰수패 방지용 겹침).
// 비시즌에는 스토브리그 주 단위 진행과 캠프 이동(1월 입대·전역) 때 처리한다.
//
// 상무 선발: 기수마다 전역 예정이 아닌 복무자를 뺀 포지션별 부족 인원(TO)을 정하고, 지원자를 80점 표 점수순으로 뽑는다.
// 지원자가 모자라 최소 인원(포수 2, 내·외야 각 1, 선발 6, 중계 5, 마무리 1)을 채우지 못하면
// 몰수패 방지를 위해 지원하지 않은 만 20~29세 미필 NPC 중에서 뽑는다(drafted).
import {addDays,getPlayer,hash,isPitcher,positions,selectionScore} from "./engine";
import {proNews,proNotice} from "./pro-world";
import {guaranteedProStarter} from "./pro-positions";
import {proSquad} from "./pro-squads";
import {clubLabel} from "./club-names";
import {syncJerseyNumbers} from "../jersey-numbers";
import {addReplacement,cohortDates,dischargeMilitaryPlayers,farmLeagueActive,firstWeekday,MUNGYEONG_TEAM,mungyeongCapacity} from "./farm-clubs";
import {recordSeasonRetiree,retireProfessional} from "./pro-retirement";
import {nationalPodium} from "./national-result";
import type {NationalSelection} from "./national-teams";
import type {CareerEvent,GameState,Player,PlayerMilitary,Position,RecordLine} from "./types";
import {MUNGYEONG_CLUB,isFirstTeam,isLowerTeam,isSecondTeam,isThirdTeam,secondTeamOf,teamClub,thirdTeamOf} from "./team-ids";

export type MilitaryChoice='sangmu'|'active'|'defer';
export type MilitaryWindowKind='april'|'october';
export type MilitaryWindow={key:string;year:number;kind:MilitaryWindowKind;open:string;result:string;cohort:{cohort:number;enlist:string;discharge:string}};
/** 신청 기간 결산(검증·화면 요약용) */
/** NPC 상무 지원 성향: core=1군 핵심·1군 수준 능력, shuttle=1·2군 오가는 선수, veteran=25~27세 하위 군, stuck=20~24세 하위 군 정체·능력 격차·3군, young=그 밖의 20~24세 */
export type MilitaryNpcTier='core'|'shuttle'|'veteran'|'stuck'|'young';
/** 신청 기간 결산(검증·화면 요약용). npc=성향별 [상무 지원, 대상], unattached=무소속 NPC 기한 처리 */
export type MilitaryWindowLog={key:string;cohort:number;applicants:{sangmu:number;active:number;defer:number};accepted:number;drafted:number;rejected:number;active:number;forced:number;replaced:number;enlisted?:number;scandal?:string;
  npc?:Partial<Record<MilitaryNpcTier,[number,number]>>;unattached?:{deferred:number;forced:number;scandal:number}};
export type MilitaryCohortBook={cohort:number;window:string;enlist:string;discharge:string;accepted:{id:string;position:Position}[];reserves:Partial<Record<Position,string[]>>;enlisted?:true};
export type MilitaryWorld={version:1;since:string;
  /** 2: 메달 면제를 출전 여부와 관계없이 대회 명단 전원에게 준다(예전 저장은 지난 대회를 한 번 다시 확인) */
  exemptionVersion?:2;handled:string[];window?:MilitaryWindow;cohorts:MilitaryCohortBook[];log:MilitaryWindowLog[]};

export const militaryRules={
  sangmuMaxAge:27,deferMaxAge:29,scandalChance:.05,
  /** NPC 상무 지원 확률(성향별). 1군급은 거의 지원하지 않고 25~27세 하위 군 선수가 먼저 간다. shuttle은 25세 이상이면 .2 */
  npcSangmuChance:{core:.03,shuttle:.1,veteran:.85,stuck:.6,young:.12} as Record<MilitaryNpcTier,number>,
  /** 무소속 NPC가 연기 기한을 넘겨 강제 현역 입대할 때 병역 비리로 은퇴할 확률 */
  npcScandalChance:.05,
  /** 기존 세이브·새 커리어의 NPC가 이미 군필일 확률(나이 상한별) */
  initialDone:[[22,.05],[25,.2],[27,.45],[29,.7]] as [number,number][],
  /** 문경 피닉스 기본 편성(29명). 시즌 중 보강이 없으므로 포수·내야 중앙·중견·우익 2명, 투수 16명(선발 7, 중계 8, 마무리 1). 투수진이 바닥나면 경기 중 몰수패가 난다 */
  plan:{C:2,"1B":1,"2B":2,"3B":1,SS:2,LF:1,CF:2,RF:2,SP:7,RP:8,CP:1} as Partial<Record<Position,number>>,
  /** 몰수패를 막는 최소 인원 */
  minimum:{C:2,"1B":1,"2B":1,"3B":1,SS:1,LF:1,CF:1,RF:1,SP:6,RP:5,CP:1} as Partial<Record<Position,number>>,
};

// ---- 날짜 ----
const lastWeekday=(year:number,month:number,weekday:number)=>{let date=addDays(`${month===12?year+1:year}-${String(month===12?1:month+1).padStart(2,"0")}-01`,-1);while(new Date(date+"T00:00:00Z").getUTCDay()!==weekday)date=addDays(date,-1);return date;};
/** 신청 기간: 4월(7월 기수)·10월(다음 해 1월 기수) 첫째 주 월요일. 결과 발표는 5월·11월 마지막 월요일 */
export function militaryWindow(year:number,kind:MilitaryWindowKind):MilitaryWindow{
  const april=kind==="april";
  return {key:`${year}-${april?"04":"10"}`,year,kind,open:firstWeekday(year,april?4:10,1),result:lastWeekday(year,april?5:11,1),cohort:april?cohortDates(year,1):cohortDates(year+1,0)};
}
/** 점수표의 "1년" 시즌. 10월 신청은 그해 시즌, 4월 신청은 전년 시즌(둘 다 다음 기수 입대 연도의 전년) */
export const militaryRecentYear=(win:Pick<MilitaryWindow,"year"|"kind">)=>win.kind==="october"?win.year:win.year-1;
const unit=(s:GameState,key:string)=>hash(`${s.seed}:military:${key}`)/4294967296;
const ageOf=(p:Player)=>p.age??19;
/** 상무 지원 가능: 만 27세 시즌 4월 신청까지 */
export const canApplySangmu=(age:number,kind:MilitaryWindowKind)=>age<militaryRules.sangmuMaxAge||age===militaryRules.sangmuMaxAge&&kind==="april";
/** 입영 연기 가능: 만 29세 시즌 4월까지. 29세 10월의 연기는 기한 초과(사용자 10% 병역 비리 은퇴, 나머지 1월 강제 현역) */
export const canDeferMilitary=(age:number,kind:MilitaryWindowKind)=>age<militaryRules.deferMaxAge||age===militaryRules.deferMaxAge&&kind==="april";

// ---- 점수표(80점 만점) ----
export type MilitaryLevel="A"|"B"|"C";
const table:Record<MilitaryLevel,number[]>={A:[80,74,68,62],B:[62,56,50,44],C:[44,38,32]};
const avg=(r:RecordLine)=>r.batting.AB?r.batting.H/r.batting.AB:0;
const era=(r:RecordLine)=>r.pitching.outs?r.pitching.ER*27/r.pitching.outs:Infinity;
const ip=(r:RecordLine)=>r.pitching.outs/3;
const pitchingGames=(r:RecordLine)=>r.games?.pitching??Math.round(r.pitching.outs/12);
const battingGames=(r:RecordLine)=>r.games?.batting??Math.round(r.batting.PA/3.8);
const pitched=(r:RecordLine)=>r.pitching.outs>0||r.pitching.BF>0||(r.games?.pitching??0)>0;
const batted=(r:RecordLine)=>r.batting.PA>0||(r.games?.batting??0)>0;
/**
 * 한 시즌 한 단계 기록의 점수. column 0="1년", 1="1~2년"(6점 낮다). 그 단계에서 뛰지 않았으면 null.
 * A=프로 1군, B=프로 2군, C=고교·대학
 */
export function militaryRecordScore(level:MilitaryLevel,pitching:boolean,r:RecordLine|undefined,column:0|1):number|null{
  if(!r||!(pitching?pitched(r):batted(r)))return null;
  const G=pitching?pitchingGames(r):battingGames(r),PA=r.batting.PA,AVG=avg(r),HR=r.batting.HR,IP=ip(r),ERA=era(r),W=r.games?.wins??0;
  const tier=pitching
    ?level==="A"?G>=30||IP>=40?0:G>=20||IP>=30?1:G>=10||IP>=20?2:3
    :level==="B"?G>=10&&IP>=30&&ERA<=4?0:G>=10&&IP>=20&&ERA<=4.5?1:G>=5&&IP>=10?2:3
    :W>=6&&ERA<=3?0:W>=4&&ERA<=3.5?1:2
    :level==="A"?G>=50&&PA>=50&&(AVG>=.23||HR>=5)?0:G>=40&&PA>=40&&(AVG>=.22||HR>=3)?1:G>=20&&PA>=40&&AVG>=.2?2:3
    :level==="B"?G>=50&&PA>=120&&(AVG>=.32||HR>=10)?0:G>=40&&PA>=100&&AVG>=.3?1:G>=30&&PA>=80?2:3
    :PA>=50&&AVG>=.4?0:PA>=30&&AVG>=.35?1:2;
  return table[level][tier]-column*6;
}
/** 그 시즌의 1군·2군·아마추어 기록(보관된 시즌, 없으면 진행 중인 시즌) */
export function militarySeasonLines(s:GameState,p:Player,year:number){
  const pro=p.career.find(row=>row.careerMode==="pro"&&row.year===year);
  const live=!pro&&p.professional&&s.proWorld?.year===year?p.seasonByLevel:undefined;
  return {first:pro?.byLevel?.first??live?.first,second:pro?.byLevel?.second??live?.second,amateur:p.career.find(row=>row.careerMode!=="pro"&&row.year===year)?.records};
}
/** 상무 선발 점수: 최근 두 시즌을 각 열로 계산해 높은 점수(뛴 기록이 없으면 0) */
export function militaryScore(s:GameState,p:Player,win:Pick<MilitaryWindow,"year"|"kind">){
  const recent=militaryRecentYear(win),fields=p.twoWay?[true,false]:[isPitcher(p.primaryRole)];
  let best=0;
  for(const column of [0,1] as const){const lines=militarySeasonLines(s,p,recent-column);
    for(const pitching of fields)for(const [level,line] of [["A",lines.first],["B",lines.second],["C",lines.amateur]] as const)best=Math.max(best,militaryRecordScore(level,pitching,line,column)??0);}
  return best;
}

// ---- 상태 ----
const world=(s:GameState)=>s.proWorld!.military!;
const isPitchingSlot=(pos:Position)=>pos==="SP"||pos==="RP"||pos==="CP";
const longInjured=(p:Player,date:string)=>!!p.injuryRetirement||!!p.injury&&p.injury.unavailableUntil>addDays(date,365);
function initialStatus(s:GameState,p:Player,year:number):PlayerMilitary{
  const age=ageOf(p);
  if(age>=30)return {status:"done"};
  // 사용자 선수와 고졸·대졸 신인은 미필. 시즌 중 새로 계약한 경력 선수는 나이대로 정한다
  if(p.id===s.playerId||age<=23&&(p.professional?.rookieYear??year)>=year)return {status:"pending"};
  const chance=militaryRules.initialDone.find(([limit])=>age<=limit)?.[1]??.7;
  return {status:unit(s,`initial:${p.id}`)<chance?"done":"pending"};
}
/**
 * 병역 제도 시작(militaryVersion 1)과 새로 생긴 프로 선수의 병역 상태 지정.
 * 만 30세 이상은 군필, 더 어린 NPC는 나이가 많을수록 군필 확률이 높다. 사용자 선수와 신인은 미필로 시작한다.
 * 이미 복무 중인 선수(문경 첫 선수단)는 그대로 둔다. 고교 선수는 프로가 된 뒤에 정한다.
 */
export function ensureMilitarySystem(s:GameState){
  const w=s.proWorld;if(s.careerMode!=="pro"||!w||!farmLeagueActive(s))return false;
  const first=w.militaryVersion!==1||!w.military;
  if(first){w.militaryVersion=1;w.military={version:1,since:s.date,handled:[],cohorts:[],log:[]};}
  for(const p of s.players)if(p.professional&&!p.military)p.military=initialStatus(s,p,w.year);
  // 지난 메달 대회의 면제를 현재 기준(명단 전원)으로 한 번 다시 적용한다. 벤치에만 있던 선수가 예전 기준으로 빠졌을 수 있다
  if(w.military!.exemptionVersion!==2){w.military!.exemptionVersion=2;for(const entry of s.nationalTeams??[])exemptNationalMedalists(s,entry);}
  if(first){
    // 첫 선수단에서 최소 인원이 모자란 포지션은 가장 최근 기수로 보충한다(몰수패 방지)
    const latest=s.players.filter(p=>p.teamId===MUNGYEONG_TEAM&&p.military?.status==="serving").sort((a,b)=>(b.military!.cohort??0)-(a.military!.cohort??0))[0]?.military;
    if(latest?.cohort&&latest.enlist&&latest.discharge)fillMungyeongMinimum(s,{cohort:latest.cohort,enlist:latest.enlist,discharge:latest.discharge},{year:w.year,kind:"april"},new Set(),true);
    for(const p of s.players)if(p.professional&&!p.military)p.military=initialStatus(s,p,w.year);}
  return first;
}
/** 신청 기간에 지원할 수 있는 선수(미필, 구단 소속, 입단 첫 시즌 아님) */
// 입단 첫 시즌에는 묻지 않는다. 다만 연기 기한을 넘긴 NPC(뒤늦게 입단한 경력 선수)는 첫 시즌이어도 현역으로 보낸다
function windowEligible(s:GameState,p:Player,win:MilitaryWindow){
  const m=p.military,pro=p.professional;
  return m?.status==="pending"&&!m.next&&pro?.employment==="active"&&p.teamId>=0&&teamClub(p.teamId)!==MUNGYEONG_CLUB&&(pro.rookieYear<win.year||p.id!==s.playerId&&!canDeferMilitary(ageOf(p),win.kind))&&!p.injuryRetirement;
}
/** 팀 내 확고한 주전(상무에 지원하지 않는다) */
function firmStarter(s:GameState,p:Player,win:Pick<MilitaryWindow,"year"|"kind">){
  if(guaranteedProStarter(p,p.position,s.date))return true;
  if(!isFirstTeam(p.teamId))return false;
  const first=militarySeasonLines(s,p,militaryRecentYear(win)).first;
  return !!first&&(first.batting.PA>=300||first.pitching.outs>=240||(first.games?.pitching??0)>=45);
}
/** 포지션별 1군 수준 능력: 1군 등록 선수 능력의 하위 25%(1군 막차 수준). 표본이 적은 투수 보직은 투수 전체로 본다 */
function firstTeamLevels(s:GameState){
  const rows=new Map<Position,number[]>();
  for(const p of s.players)if(p.professional?.employment==="active"&&p.teamId>=0&&isFirstTeam(p.teamId)){const row=rows.get(p.position)??[];row.push(selectionScore(p,p.primaryRole,p.position));rows.set(p.position,row);}
  const pitchers=[...rows.entries()].filter(([pos])=>isPitchingSlot(pos)).flatMap(([,row])=>row);
  const quartile=(row:number[])=>[...row].sort((a,b)=>a-b)[Math.floor((row.length-1)*.25)];
  const levels=new Map<Position,number>();
  for(const pos of Object.keys(positions) as Position[]){const row=rows.get(pos)??[],use=row.length>=5||!isPitchingSlot(pos)?row:pitchers;if(use.length)levels.set(pos,quartile(use));}
  return levels;
}
/**
 * NPC 상무 지원 성향. 1군 핵심이거나 능력이 포지션 1군 수준이면 core(거의 지원하지 않는다),
 * 1군 등록·최근 1군 출전·1군 수준에 근접하면 shuttle(조금), 그 밖의 25~27세는 veteran(먼저 간다),
 * 20~24세는 3군·입단 3년 이상 하위 군·1군 수준과 격차 8 이상이면 stuck, 아니면 young.
 */
export function militaryNpcTier(s:GameState,p:Player,win:Pick<MilitaryWindow,"year"|"kind">,levels=firstTeamLevels(s)):MilitaryNpcTier{
  const level=levels.get(p.position),gap=level===undefined?10:level-selectionScore(p,p.primaryRole,p.position);
  if(firmStarter(s,p,win)||gap<=0)return "core";
  const first=militarySeasonLines(s,p,militaryRecentYear(win)).first;
  if(isFirstTeam(p.teamId)||!!first&&(first.batting.PA>=30||first.pitching.outs>=30)||gap<=3)return "shuttle";
  if(ageOf(p)>=25)return "veteran";
  return isThirdTeam(p.teamId)||win.year-(p.professional?.rookieYear??win.year)>=3||gap>=8?"stuck":"young";
}
function npcChoice(s:GameState,p:Player,win:MilitaryWindow,levels:Map<Position,number>,log?:MilitaryWindowLog):MilitaryChoice{
  const age=ageOf(p);
  if(!canDeferMilitary(age,win.kind))return "active";
  if(age>=20&&canApplySangmu(age,win.kind)){
    const tier=militaryNpcTier(s,p,win,levels),chance=tier==="shuttle"&&age>=25?.2:militaryRules.npcSangmuChance[tier];
    const apply=unit(s,`sangmu:${win.key}:${p.id}`)<chance;
    if(log){const row=(log.npc??={})[tier]??=[0,0];row[1]++;if(apply)row[0]++;}
    if(apply)return "sangmu";
  }
  const active=(age<=23?.04:age<=25?.08:age<=27?.15:age===28?.3:.45)+Math.min(3,p.military?.rejections??0)*.05;
  return unit(s,`active:${win.key}:${p.id}`)<active?"active":"defer";
}
/** 지금 열려 있는 신청 기간 */
export function openMilitaryWindow(s:GameState){const win=s.proWorld?.military?.window;return win&&s.date>=win.open&&s.date<win.result?win:undefined;}
/**
 * 사용자 선수가 지금 고를 수 있는 병역 진로(3b 선택 화면용). 신청 기간이 아니거나 대상이 아니면 null.
 * forced=true이면 입영 연기 기한(만 29세 10월)이라 연기를 고르면 10% 병역 비리 은퇴, 90% 1월 강제 현역이다.
 * 아무것도 고르지 않으면 입영 연기(defer)로 처리한다.
 */
export function militaryOptions(s:GameState,p:Player=getPlayer(s)){
  const win=openMilitaryWindow(s);if(!win||!p.military||!(windowEligible(s,p,win)||p.military.application?.cohort===win.cohort.cohort&&p.military.status==="pending"))return null;
  const age=ageOf(p),application=p.military.application?.cohort===win.cohort.cohort?p.military.application:undefined;
  const choices:MilitaryChoice[]=[...(canApplySangmu(age,win.kind)?["sangmu" as const]:[]),"active","defer"];
  return {window:win,choices,forced:!canDeferMilitary(age,win.kind),current:application?.choice??"defer",score:militaryScore(s,p,win)};
}
/** 사용자 선수의 병역 진로 선택(결과 발표 전까지 바꿀 수 있다) */
export function applyMilitaryChoice(s:GameState,p:Player,choice:MilitaryChoice){
  const options=militaryOptions(s,p);
  if(!options)throw new Error("지금은 병역 신청 기간이 아닙니다.");
  if(!options.choices.includes(choice))throw new Error("선택할 수 없는 병역 진로입니다.");
  p.military!.application={cohort:options.window.cohort.cohort,date:s.date,choice,result:"pending"};
  return p.military!.application;
}

// ---- 사용자 선택 화면(커리어 이벤트) ----
export const MILITARY_EVENT_ID="MILITARY-WINDOW";
const choiceText:Record<MilitaryChoice,string>={sangmu:"문경 피닉스(상무) 지원",active:"현역 입대",defer:"입영 연기"};
/** 신청 기간 선택 이벤트. 마감(만 29세 10월)의 연기는 병역 비리 연루 위험을 경고한다 */
export function militaryWindowEvent(s:GameState,p:Player,options:NonNullable<ReturnType<typeof militaryOptions>>):CareerEvent{
  const win=options.window,c=win.cohort,age=ageOf(p),sangmu=options.choices.includes("sangmu");
  const outlook=sangmu?sangmuOutlook(s,p,win):undefined,label=positions[p.position];
  const lines=[
    `이번 기수: ${c.cohort}기`,
    `입대일 ${c.enlist} | 전역일 ${c.discharge} | 결과 발표 ${win.result}`,
    ...(outlook?[
      `${label} 모집 인원: ${outlook.quota}명 (현재 지원 현황 기준 예상)`,
      `나의 상무 점수: ${outlook.score}점 (${outlook.rank}위 / ${outlook.applicants}명)`,
    ]:[`나의 상무 점수: ${options.score}점 (상무 지원 기한이 지났습니다)`]),
    "",
    `병역 상태: ${militaryStatusLabel(p)??"미필"} · 만 ${age}세 · ${win.year}년 ${win.kind==="april"?"4월":"10월"} 신청 기간`,
    `상무 지원 마감: 만 ${militaryRules.sangmuMaxAge}세 4월 신청${sangmu?"":" (지원 기한이 지났습니다)"} / 입영 연기 마감: 만 ${militaryRules.deferMaxAge}세 10월 신청${options.forced?" (이번이 마지막 신청 기간입니다)":""}`,
    ...(options.forced?[`경고: 연기 시 병역 비리 위험(${Math.round(militaryRules.scandalChance*100)}% 강제 은퇴)`]:[]),
  ];
  const message:Record<MilitaryChoice,string>={
    sangmu:`${c.cohort}기 문경 피닉스(상무)에 지원했다. ${win.result} 합격자 발표 · 상무 점수 ${options.score}점.`,
    active:`현역 입대를 신청했다. ${c.enlist} 입대 · ${c.discharge} 전역 예정. 복무 중에는 원소속 구단 잔류군에 남아 경기에 나가지 않는다.`,
    defer:options.forced?`입영 연기 기한을 넘겼다. ${win.result} 결과 발표 때 병역 문제가 정리된다.`:"입영을 연기했다. 다음 신청 기간에 다시 결정한다.",
  };
  return {id:`military:${win.key}:${p.id}`,definitionId:MILITARY_EVENT_ID,rewardVersion:3,kind:"special",date:s.date,title:"입대 여부 결정",description:lines.join("\n"),
    military:{window:win.key,cohort:c.cohort,...(options.forced?{forced:true as const}:{})},
    choices:options.choices.map(choice=>({id:choice,label:choice==="defer"&&options.forced?"입영 연기 (병역 비리 연루 위험)":choiceText[choice],outcomes:[{weight:100,message:message[choice]}]}))};
}
/**
 * 열려 있는 입대 결정 모달의 설명을 현재 상태로 다시 만든다(저장된 설명은 이벤트가 열린 시점의 문구라
 * 화면 개편·지원 현황 변화가 반영되지 않는다). 같은 신청 기간이 아니면 저장된 설명을 쓴다.
 */
export function liveMilitaryDescription(s:GameState,event:CareerEvent){
  if(event.definitionId!==MILITARY_EVENT_ID||!s.proWorld?.military)return event.description;
  const p=getPlayer(s),options=militaryOptions(s,p);
  return options&&options.window.key===event.military?.window?militaryWindowEvent(s,p,options).description:event.description;
}
/**
 * 신청 기간이 열리면 사용자 선수에게 한 번 묻는다(입단 첫 시즌·대상 아님이면 묻지 않는다).
 * 시즌 중에는 하루 시작, 비시즌에는 스토브리그 진행 때 부른다. 다른 선택·통보가 있으면 다음 기회로 미룬다.
 */
export function presentMilitaryWindow(s:GameState){
  if(s.careerMode!=="pro"||!s.proWorld?.military||s.proWorld.retired||s.careerEvent||s.careerNotice||s.pendingEventOutcome||s.matchProgress)return false;
  const p=getPlayer(s),options=militaryOptions(s,p);if(!options)return false;
  const book=world(s),key=`asked:${options.window.key}`;if(book.handled.includes(key))return false;
  book.handled.push(key);s.careerEvent=militaryWindowEvent(s,p,options);return true;
}
/** 선택 이벤트의 답을 병역 신청에 반영한다(resolveCareerEvent에서 호출) */
export function resolveMilitaryEvent(s:GameState,event:CareerEvent,choiceId:string){
  if(event.definitionId!==MILITARY_EVENT_ID)return;
  applyMilitaryChoice(s,getPlayer(s),choiceId as MilitaryChoice);
}

// ---- 신청·발표 ----
function openWindow(s:GameState,win:MilitaryWindow){
  const book=world(s);book.window=win;
  book.log.push({key:win.key,cohort:win.cohort.cohort,applicants:{sangmu:0,active:0,defer:0},accepted:0,drafted:0,rejected:0,active:0,forced:0,replaced:0});book.log=book.log.slice(-16);
  const levels=firstTeamLevels(s),log=book.log.at(-1);
  for(const p of s.players){if(!windowEligible(s,p,win))continue;
    // 사용자 선수는 선택하지 않으면 입영 연기다(3b 선택 화면에서 결과 발표 전까지 바꿀 수 있다)
    p.military!.application={cohort:win.cohort.cohort,date:s.date,choice:p.id===s.playerId?"defer":npcChoice(s,p,win,levels,log),result:"pending"};
  }
}
function accept(p:Player,win:MilitaryWindow,kind:"sangmu"|"active",extra:{drafted?:true;forced?:true}={}){
  const m=p.military!;m.next={cohort:win.cohort.cohort,kind,enlist:win.cohort.enlist,discharge:win.cohort.discharge};
  m.application={...(m.application??{cohort:win.cohort.cohort,date:win.result,choice:kind}),cohort:win.cohort.cohort,result:"accepted",...extra};
}
/** 입영 연기 기한을 넘긴 사용자 선수: 10% 병역 비리 강제 은퇴, 90% 1월 강제 현역. roll은 테스트용 */
export function resolveMilitaryDeadline(s:GameState,p:Player,win:MilitaryWindow,roll=unit(s,`scandal:${win.key}:${p.id}`)){
  if(roll<militaryRules.scandalChance){militaryScandalRetire(s,p);return "scandal" as const;}
  accept(p,win,"active",{forced:true});return "active" as const;
}
/** 병역 비리 강제 은퇴. 은퇴식·은퇴 투어·영구결번 자격을 모두 잃는다(retirementEligibility가 scandal을 본다) */
export function militaryScandalRetire(s:GameState,p:Player=getPlayer(s)){
  const m=p.military??={status:"pending"};m.scandal={date:s.date,year:s.proWorld!.year};delete m.next;
  if(m.application)m.application.result="withdrawn";
  const log=s.proWorld!.military?.log.at(-1);if(log)log.scandal=p.id;
  if(p.id!==s.playerId)return;
  proNotice(s,`military-scandal:${m.scandal.year}`,"병역 비리에 연루되었다",`입영 연기 기한(만 29세 10월 신청)을 넘긴 병역 문제가 드러나 선수 생활이 끝났습니다.\n은퇴식·은퇴 투어·영구결번 등 모든 은퇴 예우 자격이 박탈됩니다.`);
  retireProfessional(s,"병역 비리에 연루되었다. 입영 연기 기한을 넘긴 병역 문제로 선수 생활을 마칩니다. 은퇴 예우는 모두 박탈됩니다.");
}
function settleWindow(s:GameState,win:MilitaryWindow){
  const book=world(s),log=book.log.find(row=>row.key===win.key);if(book.window?.key===win.key)delete book.window;
  const applicants:Player[]=[];
  for(const p of s.players){const m=p.military,application=m?.application;
    if(!m||application?.cohort!==win.cohort.cohort||application.result!=="pending")continue;
    if(m.status!=="pending"||m.next||p.professional?.employment!=="active"||p.teamId<0||p.injuryRetirement){application.result="withdrawn";continue;}
    if(log)log.applicants[application.choice]++;
    const deadline=!canDeferMilitary(ageOf(p),win.kind);
    if(application.choice==="active"){accept(p,win,"active",deadline?{forced:true}:{});if(log){log.active++;if(deadline)log.forced++;}}
    else if(application.choice==="defer"){
      if(!deadline){delete m.application;continue;}
      if(p.id===s.playerId){const outcome=resolveMilitaryDeadline(s,p,win);if(outcome==="active"&&log){log.active++;log.forced++;}if(s.proWorld!.retired)return;}
      else {accept(p,win,"active",{forced:true});if(log){log.active++;log.forced++;}}
    }else if(longInjured(p,win.cohort.enlist)){application.result="rejected";m.rejections=(m.rejections??0)+1;if(log)log.rejected++;}
    else applicants.push(p);
  }
  settleUnattached(s,win,log);
  const selection=selectSangmuCohort(s,win,applicants);
  for(const p of applicants)if(!selection.accepted.includes(p)){p.military!.application!.result="rejected";p.military!.rejections=(p.military!.rejections??0)+1;}
  if(log){log.accepted=selection.accepted.length-selection.drafted.length;log.drafted=selection.drafted.length;log.rejected+=applicants.length-log.accepted;}
  book.cohorts=[...book.cohorts.filter(row=>row.cohort!==win.cohort.cohort),{cohort:win.cohort.cohort,window:win.key,enlist:win.cohort.enlist,discharge:win.cohort.discharge,accepted:selection.accepted.map(p=>({id:p.id,position:p.position})),reserves:selection.reserves}].slice(-6);
  const user=selection.accepted.find(p=>p.id===s.playerId);
  proNews(s,`${win.cohort.cohort}기 문경 피닉스(상무) 합격 ${selection.accepted.length}명 발표 · ${win.cohort.enlist} 입대${user?` · ${user.name} 합격`:""}`,`${win.result}:sangmu-result:${win.cohort.cohort}`);
  noticeMilitaryResult(s,win,applicants,selection.scores);
}
/** 사용자 선수의 신청 결과 통보: 상무 합격·불합격(점수와 포지션 내 순위), 현역 입대 확정 */
function noticeMilitaryResult(s:GameState,win:MilitaryWindow,applicants:Player[],scores:Map<string,number>){
  const p=getPlayer(s),m=p.military,application=m?.application,c=win.cohort;
  if(!m||application?.cohort!==c.cohort||s.proWorld!.retired)return;
  const code=`military-result:${c.cohort}`,dates=`${c.enlist} 입대 · ${c.discharge} 전역 예정`;
  if(application.choice==="sangmu"){
    const score=scores.get(p.id)??militaryScore(s,p,win);
    const peers=applicants.filter(q=>q.position===p.position).sort(sangmuOrder(scores));
    const rank=peers.findIndex(q=>q.id===p.id)+1;
    const quota=peers.filter(q=>q.military?.application?.result==="accepted").length,label=positions[p.position];
    const detail=rank?`상무 점수 ${score}점 · ${label} 지원자 ${peers.length}명 중 ${rank}위 · ${quota?`${label} 합격 ${quota}명`:`이번 기수는 ${label} 복무 인원이 충분해 ${label}를 뽑지 않았습니다`}`:`상무 점수 ${score}점 · 1년 이상 걸리는 장기 부상으로 선발 대상에서 빠졌습니다`;
    if(application.result==="accepted")proNotice(s,code,"문경 피닉스(상무) 합격",`${c.cohort}기 · ${detail}.\n${dates}. 복무 중에는 문경 피닉스 소속으로 2군 리그에 출전하고, 전역하면 원소속 구단 2군으로 돌아옵니다.`);
    else if(application.result==="rejected"){
      const age=p.age??19,next=win.kind==="april"?"10월":"내년 4월",again=win.kind==="april"?canApplySangmu(age,"october"):canApplySangmu(age+1,"april");
      proNotice(s,code,"문경 피닉스(상무) 불합격",`${c.cohort}기 · ${detail}.\n${again?`${next} 신청 기간에 다시 지원할 수 있습니다.`:"상무 지원 기한(만 27세 4월)이 지났습니다. 남은 길은 현역 입대 또는 입영 연기입니다."}`);
    }
  }else if(application.result==="accepted"&&m.next?.kind==="active")
    proNotice(s,code,application.forced?"입영 연기 기한 초과 · 현역 입대 확정":"현역 입대 확정",`${c.cohort}기 · ${dates}.${application.forced?" 입영 연기 기한(만 29세 10월)을 넘겨 현역으로 입대합니다.":""}\n복무 중에는 원소속 구단 잔류군에 남아 경기에 나가지 않습니다.`);
}
/** 기수 입대일에 남아 있는 복무자(그 주에 전역하는 기수는 뺀다) */
function stayingAt(s:GameState,enlist:string){
  const until=addDays(enlist,30);
  return s.players.filter(p=>p.teamId===MUNGYEONG_TEAM&&p.military?.status==="serving"&&(p.military.discharge??"")>until);
}
/** 지원자가 모자랄 때 몰수패 방지용 후보: 지원하지 않은 만 20~29세 미필 NPC(하위 군 우선) */
function fallbackCandidates(s:GameState,position:Position,win:Pick<MilitaryWindow,"year"|"kind">,exclude:Set<string>,enlist:string){
  return s.players.filter(p=>p.id!==s.playerId&&!exclude.has(p.id)&&p.position===position&&p.military?.status==="pending"&&!p.military.next&&p.professional?.employment==="active"
    &&p.teamId>=0&&teamClub(p.teamId)!==MUNGYEONG_CLUB&&ageOf(p)>=20&&ageOf(p)<=29&&p.professional.rookieYear<win.year&&!longInjured(p,enlist)&&!firmStarter(s,p,win))
    .sort((a,b)=>Number(isLowerTeam(b.teamId))-Number(isLowerTeam(a.teamId))||militaryScore(s,b,win)-militaryScore(s,a,win)||selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id));
}
/**
 * 상무 기수 선발. 1) 남는 복무자 대비 최소 인원 → 2) 기본 편성 → 3) 29명까지 자유(투수·타자 13~16명) 순으로
 * 포지션별 점수순 합격. 최소 인원을 지원자로 못 채우면 몰수패 방지 후보에서 뽑는다. 포지션별 남은 순위는 예비 합격자다.
 */
export function selectSangmuCohort(s:GameState,win:MilitaryWindow,applicants:Player[]){
  const plan=planSangmuCohort(s,win,applicants);
  for(const p of plan.accepted)accept(p,win,"sangmu",plan.drafted.includes(p)?{drafted:true}:{});
  return plan;
}
/** 상무 지원자 순위: 상무 점수, 같으면 출전평가 */
const sangmuOrder=(scores:Map<string,number>)=>(a:Player,b:Player)=>(scores.get(b.id)??0)-(scores.get(a.id)??0)||selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id);
/** 상무 기수 선발 계산(선수 상태는 바꾸지 않는다). selectSangmuCohort와 신청 화면의 예상 모집 인원이 함께 쓴다 */
function planSangmuCohort(s:GameState,win:MilitaryWindow,applicants:Player[]){
  const staying=stayingAt(s,win.cohort.enlist),scores=new Map(applicants.map(p=>[p.id,militaryScore(s,p,win)]));
  const rank=sangmuOrder(scores);
  const accepted:Player[]=[],drafted:Player[]=[],taken=new Set<string>();
  const roster=()=>[...staying,...accepted],count=(pos:Position)=>roster().filter(p=>p.position===pos).length;
  const pool=(pos?:Position)=>applicants.filter(p=>!taken.has(p.id)&&(!pos||p.position===pos)).sort(rank);
  const take=(p:Player,draft=false)=>{accepted.push(p);taken.add(p.id);if(draft)drafted.push(p);};
  for(const [pos,n] of Object.entries(militaryRules.minimum) as [Position,number][])while(count(pos)<n){
    const p=pool(pos)[0];if(p){take(p);continue;}
    const fallback=fallbackCandidates(s,pos,win,taken,win.cohort.enlist)[0];if(!fallback)break;take(fallback,true);
  }
  for(const [pos,n] of Object.entries(militaryRules.plan) as [Position,number][])while(count(pos)<n&&roster().length<mungyeongCapacity){const p=pool(pos)[0];if(!p)break;take(p);}
  while(roster().length<mungyeongCapacity){
    const arms=roster().filter(p=>isPitchingSlot(p.position)).length,bats=roster().length-arms;
    const p=pool().find(q=>arms<13?isPitchingSlot(q.position):bats<13?!isPitchingSlot(q.position):arms>=16?!isPitchingSlot(q.position):bats>=16?isPitchingSlot(q.position):true);if(!p)break;take(p);
  }
  const reserves:Partial<Record<Position,string[]>>={};
  for(const p of pool())(reserves[p.position]??=[]).length<6&&reserves[p.position]!.push(p.id);
  return {accepted,drafted,reserves,scores};
}
/**
 * 신청 화면용 상무 예상: 지금까지 상무에 지원한 선수에 사용자 선수를 더해 선발을 미리 돌린다(상태는 바꾸지 않는다).
 * quota=내 포지션 예상 모집 인원, rank/applicants=내 포지션 지원자 중 순위와 인원(나 포함). NPC는 신청 기간 시작 때 이미 지원을 마친다.
 */
export function sangmuOutlook(s:GameState,p:Player,win:MilitaryWindow){
  const applicants=s.players.filter(q=>{const m=q.military,a=m?.application;
    return q.id!==p.id&&m?.status==="pending"&&!m.next&&a?.cohort===win.cohort.cohort&&a.choice==="sangmu"&&a.result==="pending"&&q.professional?.employment==="active"&&q.teamId>=0&&!longInjured(q,win.cohort.enlist);});
  applicants.push(p);
  const plan=planSangmuCohort(s,win,applicants),peers=applicants.filter(q=>q.position===p.position).sort(sangmuOrder(plan.scores));
  return {quota:plan.accepted.filter(q=>q.position===p.position).length,rank:peers.indexOf(p)+1,applicants:peers.length,score:plan.scores.get(p.id)??0};
}

// ---- 입대 ----
// ---- 무소속 NPC ----
/** 무소속이 된 사유: 방출(남은 계약 기간 중 해지 또는 재계약 불가 판정) / 미계약(계약 만료 후 어느 구단과도 계약하지 못함) */
export function unattachedReason(p:Player):"released"|"unsigned"{
  const pro=p.professional!,move=[...pro.movements].reverse().find(row=>row.to===null&&row.from!==null&&row.kind!=="은퇴");
  if(!move)return "unsigned";
  const year=Number(move.date.slice(0,4));
  if(pro.nonRenewal&&pro.nonRenewal.year>=year-1)return "released";
  return pro.guarantees?.some(row=>row.club===move.from&&row.year>=year)?"released":"unsigned";
}
const unattachedNpc=(s:GameState,p:Player)=>p.id!==s.playerId&&p.professional?.employment==="freeAgent"&&p.teamId<0&&!p.injuryRetirement;
/**
 * 연기 기한(만 29세 10월 신청)을 넘긴 무소속 NPC. 구단 소속 선수처럼 신청 기간 결과 발표일에 처리한다.
 * 방출 선수는 바로 다음 기수로 강제 현역. 미계약 선수는 한 번만 6개월(다음 신청 기간까지) 연기하고, 그때도 무소속이면 강제 현역.
 * 강제 현역이 정해질 때 5%는 병역 비리로 은퇴한다(은퇴 예우 박탈). 무소속 현역 복무자는 무소속 그대로(teamId -1, club 없음) 복무하고 전역 후 무소속 선수로 돌아간다.
 */
function settleUnattached(s:GameState,win:MilitaryWindow,log?:MilitaryWindowLog){
  for(const p of s.players){const m=p.military;
    if(!m||m.status!=="pending"||m.next||m.scandal||!unattachedNpc(s,p)||canDeferMilitary(ageOf(p),win.kind)&&!m.unattachedDeferral)continue;
    const row=log?(log.unattached??={deferred:0,forced:0,scandal:0}):undefined;
    if(unattachedReason(p)==="unsigned"&&!m.unattachedDeferral){m.unattachedDeferral={window:win.key,date:s.date};if(row)row.deferred++;continue;}
    if(unit(s,`npc-scandal:${win.key}:${p.id}`)<militaryRules.npcScandalChance){militaryNpcScandalRetire(s,p);if(row)row.scandal++;continue;}
    m.application={cohort:win.cohort.cohort,date:s.date,choice:"active",result:"pending"};accept(p,win,"active",{forced:true});
    if(row)row.forced++;if(log){log.active++;log.forced++;}
  }
}
/** NPC 병역 비리 은퇴: 뉴스 한 줄을 남기고 은퇴한다. 은퇴식·영구결번 등 예우는 없다(military.scandal) */
function militaryNpcScandalRetire(s:GameState,p:Player){
  const m=p.military!,pro=p.professional!,reason="병역 비리 연루 · 은퇴 예우 박탈";
  m.scandal={date:s.date,year:s.proWorld!.year};delete m.next;delete m.unattachedDeferral;
  recordSeasonRetiree(s,p,reason);
  pro.movements.push({date:s.date,from:p.teamId>=0?teamClub(p.teamId):null,to:null,kind:"은퇴",reason});
  pro.employment="retired";pro.contract=null;p.teamId=-1;
  proNews(s,`${p.name} · 병역 비리에 연루되어 선수 생활 마감 · 은퇴 예우 박탈`,`${s.date}:military-scandal:${p.id}`);
}

// 입대 가능: 구단 소속(문경 제외) 미필 선수. 현역은 무소속 NPC도 입대한다
function validForEnlist(s:GameState,p:Player|undefined,kind:"sangmu"|"active"):p is Player{
  if(!p||p.military?.status!=="pending"||p.injuryRetirement)return false;
  if(kind==="active"&&unattachedNpc(s,p))return true;
  return p.professional?.employment==="active"&&p.teamId>=0&&teamClub(p.teamId)!==MUNGYEONG_CLUB&&(kind==="active"||!longInjured(p,s.date));
}
function enlist(s:GameState,p:Player,kind:"sangmu"|"active",cohort:{cohort:number;enlist:string;discharge:string}){
  const pro=p.professional!,club=pro.contract?.club??teamClub(p.teamId),m=p.military!;
  m.status="serving";m.kind=kind;m.cohort=cohort.cohort;m.enlist=cohort.enlist;m.discharge=cohort.discharge;delete m.next;delete m.restUntil;delete m.unattachedDeferral;
  // 무소속 NPC 현역: 소속 없이 복무한다(경기·영입 대상 제외). 전역하면 무소속 선수로 돌아간다
  if(club<0){delete m.club;delete m.level;
    if(m.application?.cohort===cohort.cohort)m.application.result="accepted";
    proNews(s,`${p.name} · 무소속 → 현역 입대 · ${cohort.cohort}기 · ${cohort.discharge} 전역 예정`,`${s.date}:enlist:${p.id}`);return;}
  m.club=club;m.level=proSquad(p.teamId)??"third";
  if(m.application?.cohort===cohort.cohort)m.application.result="accepted";
  // 상무는 문경 피닉스(111), 현역은 원소속 구단 잔류군에 남아 경기에 나가지 않는다
  p.teamId=kind==="sangmu"?MUNGYEONG_TEAM:thirdTeamOf(club);delete pro.farmVacancyPosition;pro.lastRegistration=s.date;
  if(p.id===s.playerId&&s.postSchool?.pro)s.postSchool.pro.level=kind==="sangmu"?"second":"third";
  proNews(s,`${p.name} · ${clubLabel(s,club)} → ${kind==="sangmu"?"문경 피닉스(상무)":"현역"} 입대 · ${cohort.cohort}기 · ${cohort.discharge} 전역 예정`,`${s.date}:enlist:${p.id}`);
  // 상무 입대 통보는 기수 입대 명단(presentMungyeongIntake)으로 띄운다
  if(p.id===s.playerId&&kind==="active")proNotice(s,`military-enlist:${cohort.cohort}`,"현역 입대",`${cohort.cohort}기 · 현역 입대 · 원소속 구단 잔류군, 경기 출전 불가, 훈련 티켓 고정 · ${cohort.discharge} 전역 예정.\n훈련은 본인 분야와 피지컬 티켓 2로 고정되고 부상 위험이 높아집니다. 입대·전역 연도에는 MVP·골든글러브·올스타·개인 타이틀 자격이 없습니다.`);
}
function enlistCohort(s:GameState,book:MilitaryCohortBook){
  book.enlisted=true;
  const win={year:Number(book.window.slice(0,4)),kind:(book.window.endsWith("-04")?"april":"october") as MilitaryWindowKind};
  const log=world(s).log.find(row=>row.key===book.window),taken=new Set(book.accepted.map(row=>row.id));let count=0;
  const replace=(position:Position)=>{
    for(const id of book.reserves[position]??[]){const q=s.players.find(p=>p.id===id);
      if(taken.has(id)||!validForEnlist(s,q,"sangmu")||q.military!.next)continue;
      taken.add(id);q.military!.application={cohort:book.cohort,date:s.date,choice:"sangmu",result:"accepted"};return q;}
  };
  for(const row of book.accepted){const p=s.players.find(q=>q.id===row.id);
    if(validForEnlist(s,p,"sangmu")&&p.military!.next?.cohort===book.cohort){enlist(s,p,"sangmu",book);count++;continue;}
    // 포기·부상·방출·면제로 빠진 합격자는 같은 포지션 다음 순위가 합격한다
    if(p?.military?.next?.cohort===book.cohort){delete p.military.next;if(p.military.application)p.military.application.result="withdrawn";}
    const next=replace(row.position);if(next){enlist(s,next,"sangmu",book);count++;if(log)log.replaced++;}
  }
  const drafted=fillMungyeongMinimum(s,book,win,taken);
  if(log){log.drafted+=drafted;log.enlisted=(log.enlisted??0)+count+drafted;}
  presentMungyeongIntake(s,book);
}
export type MungyeongIntakePlayer={playerId:string;name:string;position:Position;club:string};
/** 문경 피닉스 기수 입대 명단: 이번 입대 기수와 다음 전역 예정 기수(이름·포지션·원소속) */
export type MungyeongIntake={cohort:number;enlisted:MungyeongIntakePlayer[];discharge?:{cohort:number;date:string;players:MungyeongIntakePlayer[]}};
// engine과 순환 참조라 모듈 로드 시점이 아니라 호출 때 순서를 읽는다
const positionIndex=(pos:Position)=>Object.keys(positions).indexOf(pos);
/** 사용자가 문경 피닉스에서 복무 중(이번 기수 입대 포함)이면 반기 입대 때 입대·전역 예정 명단을 띄운다 */
function presentMungyeongIntake(s:GameState,book:MilitaryCohortBook){
  const me=s.players.find(p=>p.id===s.playerId);
  if(me?.military?.status!=="serving"||me.military.kind!=="sangmu"||me.teamId!==MUNGYEONG_TEAM)return;
  const serving=s.players.filter(p=>p.teamId===MUNGYEONG_TEAM&&p.military?.status==="serving"&&p.military.kind==="sangmu");
  const row=(p:Player):MungyeongIntakePlayer=>({playerId:p.id,name:p.name,position:p.position,club:p.military?.club===undefined?"—":clubLabel(s,p.military.club)});
  const sorted=(list:Player[])=>list.sort((a,b)=>positionIndex(a.position)-positionIndex(b.position)||a.name.localeCompare(b.name,"ko")).map(row);
  const enlisted=serving.filter(p=>p.military!.cohort===book.cohort),staying=serving.filter(p=>p.military!.cohort!==book.cohort&&p.military!.discharge);
  const date=staying.map(p=>p.military!.discharge!).sort()[0],leaving=staying.filter(p=>p.military!.discharge===date);
  const intake:MungyeongIntake={cohort:book.cohort,enlisted:sorted(enlisted),...(date&&leaving.length?{discharge:{cohort:leaving[0].military!.cohort??0,date,players:sorted(leaving)}}:{})};
  const code=`military-intake:${book.cohort}`,mine=me.military.cohort===book.cohort;
  proNotice(s,code,mine?"문경 피닉스 입대":`문경 피닉스 ${book.cohort}기 입대`,`${book.cohort}기 입대 ${intake.enlisted.length}명${intake.discharge?` · ${intake.discharge.cohort}기 ${intake.discharge.date} 전역 예정 ${intake.discharge.players.length}명`:""}`);
  const notice=[s.careerNotice,...s.noticeQueue??[]].find(n=>n?.code===code);
  if(notice)notice.militaryIntake=intake;
}
/** 몰수패 방지: 최소 인원이 모자라면 지원하지 않은 미필 NPC를 그 기수로 바로 입대시킨다 */
// bootstrap=true(첫 선수단): 첫 선수단 선발처럼 원소속 구단에 같은 포지션 보충 선수를 넣는다
function fillMungyeongMinimum(s:GameState,cohort:{cohort:number;enlist:string;discharge:string},win:Pick<MilitaryWindow,"year"|"kind">,taken:Set<string>,bootstrap=false){
  let count=0;
  for(const [pos,n] of Object.entries(militaryRules.minimum) as [Position,number][])
    while(stayingAt(s,cohort.enlist).filter(p=>p.position===pos).length<n){
      const p=fallbackCandidates(s,pos,win,taken,cohort.enlist)[0];if(!p)break;taken.add(p.id);
      const club=teamClub(p.teamId),lastInSecond=isSecondTeam(p.teamId)&&!s.players.some(q=>q.id!==p.id&&q.teamId===p.teamId&&q.position===p.position);
      p.military!.application={cohort:cohort.cohort,date:s.date,choice:"sangmu",result:"accepted",drafted:true};enlist(s,p,"sangmu",cohort);count++;
      if(bootstrap)addReplacement(s,club,pos,win.year,100+count,lastInSecond,":minimum");
    }
  return count;
}
function enlistDue(s:GameState){
  let changed=false;
  for(const book of world(s).cohorts)if(!book.enlisted&&s.date>=book.enlist){enlistCohort(s,book);changed=true;}
  for(const p of s.players){const next=p.military?.next;if(p.military?.status!=="pending"||!next||s.date<next.enlist)continue;
    if(next.kind==="active"&&validForEnlist(s,p,"active"))enlist(s,p,"active",next);
    else {delete p.military.next;if(p.military.application?.cohort===next.cohort)p.military.application.result="withdrawn";}
    changed=true;
  }
  return changed;
}
/** 7월 전역 후 쉬던 현역 출신은 다음 해(캠프 준비)부터 원소속 2군으로 올라간다 */
function releaseRested(s:GameState){
  let changed=false;
  for(const p of s.players){const m=p.military;if(!m?.restUntil||s.date<m.restUntil)continue;delete m.restUntil;
    if(p.professional?.employment==="active"&&isThirdTeam(p.teamId)){p.teamId=secondTeamOf(teamClub(p.teamId));p.professional.lastRegistration=s.date;if(p.id===s.playerId&&s.postSchool?.pro)s.postSchool.pro.level="second";}
    changed=true;
  }
  return changed;
}

/**
 * 매일(시즌 중)·스토브리그 주마다·캠프 이동 때 실행. 지난 병역 일정(신청·발표)을 날짜순으로 처리하고,
 * 입대일이 된 합격자를 입대시키고, 전역일이 된 복무자를 전역시킨다.
 */
export function reviewMilitaryCalendar(s:GameState){
  if(s.careerMode!=="pro"||!s.proWorld)return;
  if(!farmLeagueActive(s)){dischargeMilitaryPlayers(s);return;}
  ensureMilitarySystem(s);const w=s.proWorld,book=world(s),year=Number(s.date.slice(0,4));
  const events=[year-1,year].flatMap(y=>(["april","october"] as const).map(kind=>militaryWindow(y,kind)))
    .flatMap(win=>[{date:win.open,key:`open:${win.key}`,win,open:true},{date:win.result,key:`result:${win.key}`,win,open:false}])
    .filter(e=>e.date<=s.date&&!book.handled.includes(e.key)).sort((a,b)=>a.date.localeCompare(b.date));
  for(const e of events){book.handled.push(e.key);
    // 병역 제도가 시작되기 전의 일정, 발표일까지 이미 지나 버린 신청 기간(날짜를 크게 건너뛴 경우)은 처리하지 않는다.
    // 신청을 처리하지 않은 기간은 발표도 하지 않는다.
    if(e.date<book.since||e.open&&s.date>=e.win.result||!e.open&&!book.handled.includes(`opened:${e.win.key}`))continue;
    if(e.open){openWindow(s,e.win);book.handled.push(`opened:${e.win.key}`);}else settleWindow(s,e.win);
    if(w.retired)return;
  }
  book.handled=book.handled.filter(key=>Number(key.slice(-7,-3))>=year-2);
  const changed=enlistDue(s);
  const discharged=dischargeMilitaryPlayers(s);
  if(releaseRested(s)||changed&&!discharged)syncJerseyNumbers(s);
}

// ---- 면제 ----
/**
 * 올림픽 메달(금·은·동) 또는 WBC 4강: 대한민국 대회 명단에 든 미필 선수를 면제한다. 실제 출전 여부는 따지지 않는다(벤치 선수도 메달 멤버).
 * 국제대회 결산(finishNational) 때, 그리고 병역 제도 시작 때 지난 대회에 대해 실행한다.
 */
export function exemptNationalMedalists(s:GameState,entry:NationalSelection){
  const t=entry.tournament;if(!t?.finished||!["olympics","wbc"].includes(entry.kind))return 0;
  let reason:string|undefined;
  if(entry.kind==="olympics"){const podium=nationalPodium(entry);
    reason=podium?.gold?.id===0?"금메달":podium?.silver?.id===0?"은메달":podium?.bronze.some(row=>row.id===0)?"동메달":undefined;
    if(reason)reason=`${entry.year} 올림픽 ${reason}`;}
  else if(t.games.some(g=>(g.national?.stage==="semi"||g.national?.stage==="final")&&[g.homeTeamId,g.awayTeamId].includes(0)))reason=`${entry.year} WBC 4강`;
  if(!reason)return 0;
  let count=0;
  for(const member of t.countries[0]?.players??[]){
    const p=s.players.find(q=>q.id===(member.sourceId??member.id));if(!p?.professional)continue;
    const m=p.military;if(m&&m.status!=="pending")continue;
    p.military={...(m??{}),status:"exempt",exemptReason:reason};delete p.military.next;
    if(p.military.application?.result==="pending")p.military.application.result="withdrawn";
    if(p.id===s.playerId)proNotice(s,`military-exempt:${entry.year}:${entry.kind}`,"병역 면제",`${reason} · 대회 출전으로 병역이 면제됐습니다. 더 이상 입대 신청을 하지 않습니다.`);
    count++;
  }
  if(count)proNews(s,`${reason} · 출전 선수 ${count}명 병역 면제`,`${entry.year}:${entry.kind}:exempt`);
  return count;
}

/** 화면 표시용 병역 상태 */
export function militaryStatusLabel(p:Player){
  const m=p.military;if(!m)return undefined;
  if(m.status==="serving")return m.kind==="active"?"현역 복무":"상무 복무";
  return m.status==="done"?"군필":m.status==="exempt"?"면제":m.next?`${m.next.kind==="active"?"현역":"상무"} 입대 예정`:"미필";
}
