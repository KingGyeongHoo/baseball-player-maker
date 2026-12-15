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
// 지원자가 모자라 최소 인원(포수 2, 내·외야 각 1, 선발 5, 중계 5, 마무리 1)을 채우지 못하면
// 몰수패 방지를 위해 지원하지 않은 만 20~29세 미필 NPC 중에서 뽑는다(drafted).
import {addDays,getPlayer,hash,isPitcher,selectionScore} from "./engine";
import {proNews} from "./pro-world";
import {guaranteedProStarter} from "./pro-positions";
import {proSquad} from "./pro-squads";
import {clubLabel} from "./club-names";
import {syncJerseyNumbers} from "../jersey-numbers";
import {addReplacement,cohortDates,dischargeMilitaryPlayers,farmLeagueActive,firstWeekday,MUNGYEONG_TEAM,mungyeongCapacity} from "./farm-clubs";
import {retireProfessional} from "./pro-retirement";
import {nationalPodium} from "./national-result";
import type {NationalSelection} from "./national-teams";
import type {GameState,Player,PlayerMilitary,Position,RecordLine} from "./types";
import {MUNGYEONG_CLUB,isFirstTeam,isLowerTeam,isSecondTeam,isThirdTeam,secondTeamOf,teamClub,thirdTeamOf} from "./team-ids";

export type MilitaryChoice='sangmu'|'active'|'defer';
export type MilitaryWindowKind='april'|'october';
export type MilitaryWindow={key:string;year:number;kind:MilitaryWindowKind;open:string;result:string;cohort:{cohort:number;enlist:string;discharge:string}};
/** 신청 기간 결산(검증·화면 요약용) */
export type MilitaryWindowLog={key:string;cohort:number;applicants:{sangmu:number;active:number;defer:number};accepted:number;drafted:number;rejected:number;active:number;forced:number;replaced:number;enlisted?:number;scandal?:string};
export type MilitaryCohortBook={cohort:number;window:string;enlist:string;discharge:string;accepted:{id:string;position:Position}[];reserves:Partial<Record<Position,string[]>>;enlisted?:true};
export type MilitaryWorld={version:1;since:string;handled:string[];window?:MilitaryWindow;cohorts:MilitaryCohortBook[];log:MilitaryWindowLog[]};

export const militaryRules={
  sangmuMaxAge:27,deferMaxAge:29,scandalChance:.1,npcSangmuChance:.8,
  /** 기존 세이브·새 커리어의 NPC가 이미 군필일 확률(나이 상한별) */
  initialDone:[[22,.05],[25,.2],[27,.45],[29,.7]] as [number,number][],
  /** 문경 피닉스 기본 편성(29명). 시즌 중 보강이 없으므로 내·외야 핵심 위치 2명, 불펜 9명(연투·부상·국가대표 차출 대비) */
  plan:{C:2,"1B":2,"2B":2,"3B":1,SS:2,LF:1,CF:2,RF:2,SP:6,RP:8,CP:1} as Partial<Record<Position,number>>,
  /** 몰수패를 막는 최소 인원 */
  minimum:{C:2,"1B":1,"2B":1,"3B":1,SS:1,LF:1,CF:1,RF:1,SP:5,RP:5,CP:1} as Partial<Record<Position,number>>,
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
  if(first){for(const entry of s.nationalTeams??[])exemptNationalMedalists(s,entry);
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
function npcChoice(s:GameState,p:Player,win:MilitaryWindow):MilitaryChoice{
  const age=ageOf(p);
  if(!canDeferMilitary(age,win.kind))return "active";
  if(age>=20&&canApplySangmu(age,win.kind)&&!firmStarter(s,p,win)&&unit(s,`sangmu:${win.key}:${p.id}`)<militaryRules.npcSangmuChance)return "sangmu";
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

// ---- 신청·발표 ----
function openWindow(s:GameState,win:MilitaryWindow){
  const book=world(s);book.window=win;
  book.log.push({key:win.key,cohort:win.cohort.cohort,applicants:{sangmu:0,active:0,defer:0},accepted:0,drafted:0,rejected:0,active:0,forced:0,replaced:0});book.log=book.log.slice(-16);
  for(const p of s.players){if(!windowEligible(s,p,win))continue;
    // 사용자 선수는 선택하지 않으면 입영 연기다(3b 선택 화면에서 결과 발표 전까지 바꿀 수 있다)
    p.military!.application={cohort:win.cohort.cohort,date:s.date,choice:p.id===s.playerId?"defer":npcChoice(s,p,win),result:"pending"};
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
  if(p.id===s.playerId)retireProfessional(s,"병역 비리에 연루되었다. 입영 연기 기한을 넘긴 병역 문제로 선수 생활을 마칩니다. 은퇴 예우는 모두 박탈됩니다.");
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
  const selection=selectSangmuCohort(s,win,applicants);
  for(const p of applicants)if(!selection.accepted.includes(p)){p.military!.application!.result="rejected";p.military!.rejections=(p.military!.rejections??0)+1;}
  if(log){log.accepted=selection.accepted.length-selection.drafted.length;log.drafted=selection.drafted.length;log.rejected+=applicants.length-log.accepted;}
  book.cohorts=[...book.cohorts.filter(row=>row.cohort!==win.cohort.cohort),{cohort:win.cohort.cohort,window:win.key,enlist:win.cohort.enlist,discharge:win.cohort.discharge,accepted:selection.accepted.map(p=>({id:p.id,position:p.position})),reserves:selection.reserves}].slice(-6);
  const user=selection.accepted.find(p=>p.id===s.playerId);
  proNews(s,`${win.cohort.cohort}기 문경 피닉스(상무) 합격 ${selection.accepted.length}명 발표 · ${win.cohort.enlist} 입대${user?` · ${user.name} 합격`:""}`,`${win.result}:sangmu-result:${win.cohort.cohort}`);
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
  const staying=stayingAt(s,win.cohort.enlist),scores=new Map(applicants.map(p=>[p.id,militaryScore(s,p,win)]));
  const rank=(a:Player,b:Player)=>(scores.get(b.id)??0)-(scores.get(a.id)??0)||selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id);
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
  for(const p of accepted)accept(p,win,"sangmu",drafted.includes(p)?{drafted:true}:{});
  const reserves:Partial<Record<Position,string[]>>={};
  for(const p of pool())(reserves[p.position]??=[]).length<6&&reserves[p.position]!.push(p.id);
  return {accepted,drafted,reserves,scores};
}

// ---- 입대 ----
function validForEnlist(s:GameState,p:Player|undefined,kind:"sangmu"|"active"):p is Player{
  return !!p&&p.military?.status==="pending"&&p.professional?.employment==="active"&&p.teamId>=0&&teamClub(p.teamId)!==MUNGYEONG_CLUB&&!p.injuryRetirement&&(kind==="active"||!longInjured(p,s.date));
}
function enlist(s:GameState,p:Player,kind:"sangmu"|"active",cohort:{cohort:number;enlist:string;discharge:string}){
  const pro=p.professional!,club=pro.contract?.club??teamClub(p.teamId),m=p.military!;
  m.status="serving";m.kind=kind;m.cohort=cohort.cohort;m.enlist=cohort.enlist;m.discharge=cohort.discharge;m.club=club;m.level=proSquad(p.teamId)??"third";delete m.next;delete m.restUntil;
  if(m.application?.cohort===cohort.cohort)m.application.result="accepted";
  // 상무는 문경 피닉스(111), 현역은 원소속 구단 잔류군에 남아 경기에 나가지 않는다
  p.teamId=kind==="sangmu"?MUNGYEONG_TEAM:thirdTeamOf(club);delete pro.farmVacancyPosition;pro.lastRegistration=s.date;
  if(p.id===s.playerId&&s.postSchool?.pro)s.postSchool.pro.level=kind==="sangmu"?"second":"third";
  proNews(s,`${p.name} · ${clubLabel(s,club)} → ${kind==="sangmu"?"문경 피닉스(상무)":"현역"} 입대 · ${cohort.cohort}기 · ${cohort.discharge} 전역 예정`,`${s.date}:enlist:${p.id}`);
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
 * 올림픽 메달(금·은·동) 또는 WBC 4강: 대한민국 명단에서 실제로 출전한 미필 선수를 면제한다.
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
    if(!(member.records.batting.PA>0||member.records.pitching.BF>0))continue;
    const p=s.players.find(q=>q.id===(member.sourceId??member.id));if(!p?.professional)continue;
    const m=p.military;if(m&&m.status!=="pending")continue;
    p.military={...(m??{}),status:"exempt",exemptReason:reason};delete p.military.next;
    if(p.military.application?.result==="pending")p.military.application.result="withdrawn";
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
