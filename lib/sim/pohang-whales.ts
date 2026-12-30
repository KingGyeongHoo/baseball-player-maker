// 포항 웨일즈(2군 전용 구단, club 10) 선수 수급과 프로 구단 제안.
// 설계: docs/military-and-farm-only-teams.md 3절.
// - 무소속(방출) 선수 영입, 고교 미지명 선수 입단 제의, 은퇴 대신 현역을 잇는 베테랑
// - 드물게 열리는 2차 드래프트(포항 ↔ 일반 구단)
// - 시즌 후 프로 구단 제안(시즌당 평균 0.6~0.8명, 0명인 해가 흔하고 드물게 3~4명)
// 포항은 FA 경쟁 입찰·트레이드·1군 운영에 참여하지 않는다. 포항 선수가 프로 구단으로 갈 때는 FA처럼 경쟁 영입된다.
import {addDays,hash,isPitcher,reputationScore,roleScore,selectionScore} from "./engine";
import {BASE_SALARY,clubName,contractFor,initializeProfessional,proNews} from "./pro-world";
import {MIN_PRO_SALARY} from "./pro-contract-rules";
import {createCareerNPC,proRosterPositions} from "./pro-roster";
import {recordSeasonRetiree} from "./pro-retirement";
import {guaranteedProSquad,guaranteedProStarter} from "./pro-positions";
import {proSquad,setProSquad} from "./pro-squads";
import {canAfford,canRemove,clubCost,contractPlacement,signContract} from "./pro-market";
import {farmLeagueActive,isServingMilitary,pohangBudget} from "./farm-clubs";
import type {ContractOffer,PohangYearLog,SalaryContract} from "./pro-types";
import type {GameState,Player,Position,ProSquad} from "./types";
import {POHANG_CLUB,developmentalTeamOf,hasFirstTeam,inClub,isFirstTeam,isSecondTeam,secondTeamOf,teamClub,thirdTeamOf} from "./team-ids";
import {settleNamesakeClub} from "./namesakes";
import {draftAssessment} from "./draft";
import {undraftedOfferBasis} from "./draft-outcome";
import {faProposal} from "./pro-fa-terms";
import {faPackageFor} from "./pro-fa-package";

const PH2=()=>secondTeamOf(POHANG_CLUB),PH3=()=>thirdTeamOf(POHANG_CLUB),PH4=()=>developmentalTeamOf(POHANG_CLUB);
const active=(s:GameState)=>s.careerMode==="pro"&&!!s.proWorld&&farmLeagueActive(s);
/** 0~1 고정 난수(시드·연도·키로 결정) */
const roll=(key:string)=>hash(key)%10000/10000;
const age=(p:Player)=>p.age??19;
const pitches=(p:Player)=>isPitcher(p.primaryRole);
export const isPohangPlayer=(p:Player)=>p.teamId>=0&&inClub(p.teamId,POHANG_CLUB);
/** 사용자 선수가 포항 소속(또는 포항과 계약)인가 */
export const userOnPohang=(s:GameState,p:Player)=>p.professional?.employment==="active"&&(isPohangPlayer(p)||p.professional.contract?.club===POHANG_CLUB);
// 현역 복무 중인 포항 선수(포항 잔류군에 있다)는 재계약·편성·방출에서 빠진다
export const pohangMembers=(s:GameState)=>s.players.filter(p=>inClub(p.teamId,POHANG_CLUB)&&p.professional?.employment==="active"&&!isServingMilitary(p));
function ledger(s:GameState){return s.proWorld!.farmClub??={id:POHANG_CLUB,budget:pohangBudget(),deadMoney:{}};}
/** 비시즌 기록(연도 = 다음 시즌). 시뮬레이션 검증·화면 요약에 쓴다 */
export function pohangLog(s:GameState,year:number):PohangYearLog{
  const club=ledger(s),logs=club.log??=[];
  let row=logs.find(r=>r.year===year);
  if(!row){row={year,joined:{freeAgent:0,undrafted:0,veteran:0,draft:0},proSignings:[],draftIn:[],draftOut:[],released:0,retired:0};logs.push(row);if(logs.length>40)logs.splice(0,logs.length-40);}
  return row;
}

// ---- 계약 ----
const pohangReserve:Position[]=["C","SS","2B","CF","3B","LF","1B","RF","SP","SP","RP","RP"];
const pohangDevelopmental:Position[]=["C","SS","CF","SP","RP","RP"];
const pohangSalary=(p:Player)=>p.proContract?.status==="developmental"||p.teamId!==PH2()?MIN_PRO_SALARY:BASE_SALARY;
function signPohang(p:Player,year:number,source:SalaryContract["source"]="rookie"){
  p.professional!.contract=contractFor(POHANG_CLUB,year,pohangSalary(p),1,source);
  p.professional!.highestSalary=Math.max(p.professional!.highestSalary,p.professional!.contract.salary);
}
/** 무소속·타 구단 선수를 포항과 1년 계약시킨다(2군 수준 연봉) */
function joinPohang(s:GameState,p:Player,year:number,team:number,salary:number,kind:string,reason:string,source:SalaryContract["source"]="released"){
  const pro=p.professional!,old=pro.employment==="active"?pro.contract?.club??(p.teamId>=0?teamClub(p.teamId):null):null;
  const stint=pro.service.at(-1);
  if(old!==POHANG_CLUB){
    if(stint&&pro.employment==="active")stint.to=Math.max(stint.from,Math.min(stint.to,year-1));
    pro.service.push({club:POHANG_CLUB,from:year,to:year});
    pro.movements.push({date:s.date,from:old,to:POHANG_CLUB,kind,reason,...(p.proContract?.status?{registration:p.proContract.status}:{})});
  }else if(stint?.club===POHANG_CLUB)stint.to=year;
  pro.contract=contractFor(POHANG_CLUB,year,salary,1,source);
  pro.employment="active";pro.unattachedYears=0;pro.highestSalary=Math.max(pro.highestSalary,salary);pro.lastRegistration=s.date;
  // 포항은 새 출발이다. 이전 구단의 신고 재계약 조건은 이어지지 않는다.
  delete pro.nonRenewal;delete pro.developmentalRetry;delete pro.farmVacancyPosition;
  p.teamId=p.proContract?.status==="developmental"?PH4():team;
  if(s.proWorld?.stove&&!s.proWorld.stove.closed&&!s.proWorld.stove.movedIds.includes(p.id))s.proWorld.stove.movedIds.push(p.id);
  if(p.id===s.playerId&&s.postSchool?.pro){s.postSchool.pro.club=POHANG_CLUB;s.postSchool.pro.level=proSquad(p.teamId)!;}
}
function leavePohang(s:GameState,p:Player,year:number,reason:string){
  const pro=p.professional!;pro.movements.push({date:s.date,from:POHANG_CLUB,to:null,kind:"방출",reason,squad:proSquad(p.teamId)??undefined});
  pro.lastSquad=proSquad(p.teamId)??pro.lastSquad;pro.contract=null;pro.employment="freeAgent";p.teamId=-1;
  const stint=pro.service.at(-1);if(stint?.club===POHANG_CLUB)stint.to=Math.max(stint.from,Math.min(stint.to,year-1));
  proNews(s,`${p.name} · 포항 웨일즈 계약 종료`,`${year}:release:${p.id}`);
  pohangLog(s,year).released++;
}
function retirePohang(s:GameState,p:Player,year:number){
  recordSeasonRetiree(s,p,"포항 웨일즈에서 선수 생활을 마쳤습니다.");
  p.professional!.movements.push({date:s.date,from:POHANG_CLUB,to:null,kind:"은퇴",reason:"포항 웨일즈에서 선수 생활을 마쳤습니다."});
  p.professional!.employment="retired";p.professional!.contract=null;p.teamId=-1;
  proNews(s,`${p.name} 은퇴 · 포항 웨일즈`,`retirement:${p.id}`);
  pohangLog(s,year).retired++;
}

// ---- 선수단 생성·갱신 ----
function createPohangPlayer(s:GameState,key:string,team:number,index:number,position:Position,year:number,ageValue?:number,veteran=false){
  const id=`pohang:${key}:${index}`;
  const p=createCareerNPC(`${s.seed}:${id}`,team,index,"pro",veteran,position);p.id=id;
  if(ageValue!==undefined)p.age=ageValue;
  // 다른 구단에서 자리를 얻지 못한 선수들이다. 2군은 일반 2군보다 낮고(주력 능력 -8),
  // 잔류군·육성은 고교 미지명·방출 신인급이다(-10). 생성 선수만 해당하고 실제 영입 선수는 그대로다.
  if(!veteran){const drop=team===PH2()?8:10;for(const key of (pitches(p)?["velocity","control","movement"]:["contact","power","speed","defense"]) as (keyof Player["stats"])[])p.stats[key]=Math.max(1,p.stats[key]-drop);p.initialStats={...p.stats};p.reputation=reputationScore(p);}
  if(team===PH4())p.proContract={status:"developmental",joinedDate:`${year}-02-01`};
  initializeProfessional(s,p,POHANG_CLUB,team===PH4()?"developmental":"veteran");
  signPohang(p,year);p.professional!.service=[{club:POHANG_CLUB,from:year,to:year}];
  s.players.push(p);return p;
}
/** 리그 확대 때 만드는 첫 선수단(2군 30·잔류군 12·육성 6). 이후에는 실제 방출·미지명 선수로 바뀐다 */
export function createPohangRoster(s:GameState,year:number){
  // 2군 몇 명(8분의 1)은 1군 경험이 있는 베테랑급이다. 이후에는 실제 방출·미지명 선수로 채운다.
  proRosterPositions.forEach((pos,i)=>createPohangPlayer(s,`${year}:second`,PH2(),i,pos,year,undefined,i%8===0));
  pohangReserve.forEach((pos,i)=>createPohangPlayer(s,`${year}:third`,PH3(),i,pos,year));
  pohangDevelopmental.forEach((pos,i)=>createPohangPlayer(s,`${year}:developmental`,PH4(),i,pos,year));
  // 리그 수준에 맞춘다: 새 커리어와 오래된 세이브의 2군 수준이 다르므로 생성 선수의 주력 능력을 옮긴다.
  // 포항 2군 목표는 일반 구단 2군 중앙값 -4, 잔류군·육성은 -9이고, 개인차는 절반으로 줄여 -8~+4 안에 둔다(특급 선수 없음).
  const median=(a:number[])=>{a.sort((x,y)=>x-y);return a[Math.floor(a.length/2)]??60;};
  const league=median(s.players.filter(p=>isSecondTeam(p.teamId)&&hasFirstTeam(teamClub(p.teamId))&&p.professional?.employment==="active").map(p=>roleScore(p)));
  const generated=s.players.filter(p=>p.id.startsWith(`pohang:${year}:`));
  for(const [group,target] of [[generated.filter(p=>p.teamId===PH2()),league-4],[generated.filter(p=>p.teamId!==PH2()),league-9]] as [Player[],number][]){
    const mid=median(group.map(p=>roleScore(p)));
    for(const p of group){const goal=target+Math.max(-8,Math.min(4,(roleScore(p)-mid)*.5));
      for(let pass=0;pass<5;pass++){const shift=goal-roleScore(p);if(Math.abs(shift)<.3)break;
        for(const key of (pitches(p)?["velocity","control","movement"]:["contact","power","speed","defense"]) as (keyof Player["stats"])[])p.stats[key]=Math.max(1,Math.min(99,p.stats[key]+shift));}
      p.initialStats={...p.stats};p.reputation=reputationScore(p);p.professional!.peak={...p.stats};}}
}
const pohangMinimum:Partial<Record<Position,number>>={C:3,"1B":2,"2B":2,"3B":2,SS:2,LF:2,CF:2,RF:2,SP:8,RP:9,CP:1};
// 무소속 영입 때 포지션별 최대 인원(합 54)
const pohangCap:Partial<Record<Position,number>>={C:4,"1B":3,"2B":3,"3B":3,SS:4,LF:3,CF:4,RF:3,SP:11,RP:13,CP:2,DH:1};
/** 이번 비시즌에 이미 다음 시즌 계약을 맺은 선수(미지명 신인·은퇴 대신 합류한 베테랑·사용자)는 정리 대상이 아니다 */
const committed=(s:GameState,p:Player,year:number)=>p.id===s.playerId||(p.professional?.contract?.endYear??0)>=year;
function fillPohang(s:GameState,year:number){
  let index=0;
  const add=(pos:Position)=>{while(s.players.some(p=>p.id===`pohang:${year}:intake:${index}`))index++;createPohangPlayer(s,`${year}:intake`,PH3(),index++,pos,year,19+hash(`${s.seed}:pohang-age:${year}:${index}`)%4);};
  for(const [pos,n] of Object.entries(pohangMinimum) as [Position,number][])while(pohangMembers(s).filter(p=>p.position===pos).length<n)add(pos);
  const filler:Position[]=["SP","RP","C","SS","CF","2B","3B","1B","LF","RF"];
  for(let i=0;pohangMembers(s).length<45;i++)add(filler[i%filler.length]);
}
/**
 * 포항 비시즌 정리(다음 시즌 캠프 직전, FA 시장 마감 뒤). 노장·저평가 선수 은퇴, 무소속 선수 영입,
 * 정원(45~55명)·포지션 최소 인원 유지, 1년 계약 갱신, 드물게 2차 드래프트.
 */
export function renewPohangRoster(s:GameState,year:number){
  ledger(s);const log=pohangLog(s,year);
  for(const p of pohangMembers(s)){if(committed(s,p,year))continue;
    const score=roleScore(p);
    if(age(p)>=38||age(p)>=34&&score<62||age(p)>=30&&score<50)retirePohang(s,p,year);
  }
  signFreeAgents(s,year,log);
  trimPohang(s,year,false);
  fillPohang(s,year);
  for(const p of pohangMembers(s)){const contract=p.professional!.contract;if(!contract||contract.endYear<year){signPohang(p,year,"renewal");const stint=p.professional!.service.at(-1);if(stint?.club===POHANG_CLUB)stint.to=year;else p.professional!.service.push({club:POHANG_CLUB,from:year,to:year});}}
  specialDraft(s,year,log);
  fillPohang(s,year);
  // 미지명 신인·현역 연장 베테랑까지 합쳐 55명을 넘으면 평가 낮은 선수부터 정리한다(사용자·2차 드래프트 영입 제외)
  trimPohang(s,year,true);
  organizePohangSquads(s);
}
/** 정원(55명) 초과는 평가 낮고 나이 많은 선수부터 계약 종료(포지션 최소 인원은 지킨다) */
function trimPohang(s:GameState,year:number,includeCommitted:boolean){
  const log=pohangLog(s,year);
  const excess=pohangMembers(s).filter(p=>p.id!==s.playerId&&!log.draftIn.includes(p.id)&&(includeCommitted||!committed(s,p,year))).sort((a,b)=>selectionScore(a)-selectionScore(b)||age(b)-age(a)||a.id.localeCompare(b.id));
  for(const p of excess){if(pohangMembers(s).length<=55)break;
    if(pohangMembers(s).filter(q=>q.position===p.position).length<=(pohangMinimum[p.position]??1))continue;
    leavePohang(s,p,year,"포항 웨일즈 선수단 정리");
  }
}
/** 포항 2군 30명을 포지션 우선·평가순으로 다시 고른다(육성선수는 육성 유지) */
export function organizePohangSquads(s:GameState){
  const regular=pohangMembers(s).filter(p=>p.proContract?.status!=="developmental").sort((a,b)=>selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id));
  const chosen=new Set<string>();
  for(const pos of proRosterPositions){const p=regular.find(q=>!chosen.has(q.id)&&q.position===pos);if(p)chosen.add(p.id);}
  for(const p of regular)if(chosen.size<30&&!chosen.has(p.id))chosen.add(p.id);
  const mine=regular.find(p=>p.id===s.playerId),before=mine?.teamId;
  for(const p of regular)p.teamId=chosen.has(p.id)?PH2():PH3();
  if(mine&&before!==mine.teamId&&s.postSchool?.pro){s.postSchool.pro.level=proSquad(mine.teamId)!;mine.professional!.lastRegistration=s.date;}
}

// ---- 무소속 선수 영입 ----
/** 영입 우선순위: 능력 + 기회가 적었던 젊은 선수 + 커리어를 잇는 베테랑 */
export function pohangIntakeScore(p:Player){
  const a=age(p),score=roleScore(p),career=p.career.filter(r=>r.careerMode==="pro").reduce((n,r)=>n+(r.byLevel?.first?.batting.PA??0)+(r.byLevel?.first?.pitching.outs??0)/3,0);
  let value=score;
  if(a<=22)value+=5;else if(a<=25)value+=3;
  if(a<=25&&career<100)value+=1.5;
  if(a>=33&&score>=66)value+=2;
  if(a>=35)value-=(a-34)*2.5;
  return value;
}
/** 무소속 선수 영입 하한(영입 우선순위 점수): 포항 2군 중간 수준, 최소 56 */
export const pohangStandard=(s:GameState)=>Math.max(56,pohangSecondCut(s));
const hasPohangRoom=(members:Player[],same:Player[],position:Position)=>members.length<50&&same.length<(pohangCap[position]??3);
const weakestPohang=(s:GameState,same:Player[],year:number)=>same.filter(q=>!committed(s,q,year)).sort((a,b)=>roleScore(a)-roleScore(b)||a.id.localeCompare(b.id))[0];
const recovered=(p:Player,year:number)=>!(p.injury&&p.injury.unavailableUntil>`${year}-05-01`);
/**
 * 방출된 사용자 선수에게 입단을 제의할 만한가. NPC 무소속 영입처럼 하한을 넘고, 자리가 있거나 같은 포지션 최약체보다 8점 이상 나아야 한다.
 * NPC는 영입 점수가 높은 순서로 연 6명까지만 뽑히므로, 사용자는 함께 시장에 나온 무소속 선수(10명 이상일 때)의 중앙값도 넘어야 한다.
 */
export function pohangWants(s:GameState,p:Player,year:number){
  const value=pohangIntakeScore(p),market=freeAgentPool(s,year).filter(r=>r.p.id!==p.id);
  if(releasedByPohang(p,year)||!recovered(p,year)||value<pohangStandard(s)||market.length>=10&&value<market[Math.floor(market.length/2)].value)return false;
  const members=pohangMembers(s).filter(q=>q.id!==p.id),same=members.filter(q=>q.position===p.position),weakest=weakestPohang(s,same,year);
  return hasPohangRoom(members,same,p.position)||!!weakest&&roleScore(p)>=roleScore(weakest)+8;
}
/**
 * 사용자 선수 재계약 기준. 입단보다 낮은 포항 2군 하위 25% 선이며, 영입 점수에 그해 성적 보정을 더한 값을 동료의 같은 값과 비교한다.
 * NPC 정리 기준(34세 이상 62 미만, 30세 이상 50 미만)도 똑같이 적용한다.
 */
export function pohangKeeps(s:GameState,p:Player){
  const score=roleScore(p),a=age(p);if(a>=34&&score<62||a>=30&&score<50)return false;
  const value=(q:Player)=>pohangIntakeScore(q)+selectionScore(q)-roleScore(q);
  const values=s.players.filter(q=>q.id!==p.id&&q.teamId===PH2()&&q.professional?.employment==="active").map(value).sort((x,y)=>x-y);
  return !values.length||value(p)>=values[Math.floor((values.length-1)/4)];
}
/** 이번 비시즌에 포항에서 방출됐는가(같은 겨울에 다시 입단 제의를 받지 않는다) */
const releasedByPohang=(p:Player,year:number)=>!!p.professional?.movements.some(m=>m.from===POHANG_CLUB&&m.kind==="방출"&&m.date>=`${year-1}-10-01`);
function freeAgentPool(s:GameState,year:number){
  const standard=pohangStandard(s);
  return s.players.filter(p=>p.id!==s.playerId&&p.teamId<0&&p.professional?.employment==="freeAgent"&&!p.injuryRetirement&&!isServingMilitary(p)&&age(p)<=37&&recovered(p,year))
    .map(p=>({p,value:pohangIntakeScore(p)})).filter(r=>r.value>=standard).sort((a,b)=>b.value-a.value||a.p.id.localeCompare(b.p.id));
}
/**
 * 무소속 선수가 포항 입단 제의를 받아들일 확률. 기량이 좋은 방출 선수일수록 다른 구단을 기다리거나 은퇴를 택해
 * 포항에 잘 오지 않는다(출전평가 65 이하 60% → 75 이상 15%).
 */
export const pohangAcceptChance=(p:Player)=>Math.max(.15,Math.min(.6,.6-(roleScore(p)-65)*.045));
function signFreeAgents(s:GameState,year:number,log:PohangYearLog){
  let signed=0,swaps=0;const budget=ledger(s).budget;
  for(const {p} of freeAgentPool(s,year)){if(signed>=6)break;
    if(roll(`${s.seed}:pohang-accept:${year}:${p.id}`)>=pohangAcceptChance(p))continue;
    const members=pohangMembers(s),same=members.filter(q=>q.position===p.position);
    const team=roleScore(p)>=pohangSecondCut(s)?PH2():PH3(),salary=team===PH2()?BASE_SALARY:MIN_PRO_SALARY;
    if(clubCost(s,POHANG_CLUB,year)+salary>budget)break;
    const sign=()=>{joinPohang(s,p,year,team,salary,"계약","포항 웨일즈 · 무소속 선수 영입");signed++;log.joined.freeAgent++;proNews(s,`${p.name} · 포항 웨일즈 입단 · 무소속에서 재도전`,`${year}:pohang-join:${p.id}`);};
    if(hasPohangRoom(members,same,p.position)){sign();continue;}
    const weakest=weakestPohang(s,same,year);
    if(weakest&&swaps<2&&roleScore(p)>=roleScore(weakest)+8){leavePohang(s,weakest,year,"포항 웨일즈 선수단 정리 · 무소속 선수 영입");sign();swaps++;}
  }
}
/** 포항 2군 주전급 기준(현재 2군 등록 선수의 출전평가 중앙값) */
function pohangSecondCut(s:GameState){
  const values=s.players.filter(p=>p.teamId===PH2()&&p.professional?.employment==="active").map(p=>roleScore(p)).sort((a,b)=>a-b);
  return values[Math.floor(values.length/2)]??60;
}

// ---- 고교 미지명 선수 ----
/** 신인 드래프트 직후: 지명받지 못한 고교 졸업 예정자 중 3~6명에게 입단을 제의한다(잔류군·육성) */
export function signUndraftedForPohang(s:GameState,year:number,candidates:Player[],drafted:Set<string>,prepare:(p:Player,club:number,developmental:boolean)=>void){
  if(!active(s))return [];
  const count=3+hash(`${s.seed}:pohang-undrafted:${year}`)%4;
  const need=(p:Player)=>pohangMembers(s).filter(q=>q.position===p.position).length<(pohangCap[p.position]??3)?2:0;
  // 신고선수 제의와 같은 기준(마지막 지명자와 평가 2점 이내 또는 능력치 TOP5)을 넘은 미지명 선수에게만 제의한다
  const cutoff=Math.min(...candidates.filter(p=>drafted.has(p.id)).map(p=>draftAssessment(p,s.date)));
  const pool=Number.isFinite(cutoff)?candidates.filter(p=>!drafted.has(p.id)&&undraftedOfferBasis(p,cutoff,candidates,s.date))
    .sort((a,b)=>roleScore(b)+need(b)-roleScore(a)-need(a)||a.id.localeCompare(b.id)):[];
  const picked:Player[]=[];const per=new Map<Position,number>();
  for(const p of pool){if(picked.length>=count)break;if((per.get(p.position)??0)>=2)continue;picked.push(p);per.set(p.position,(per.get(p.position)??0)+1);}
  picked.forEach((p,i)=>{
    const developmental=i>=Math.ceil(picked.length/2);prepare(p,POHANG_CLUB,developmental);
    p.professional!.movements=[{date:s.date,from:null,to:POHANG_CLUB,kind:"입단",reason:"고교 미지명 · 포항 웨일즈 입단 제의"}];
  });
  if(picked.length){pohangLog(s,year).joined.undrafted+=picked.length;proNews(s,`포항 웨일즈 · 고교 미지명 선수 ${picked.length}명 입단 (${picked.map(p=>p.name).join(", ")})`,`${year}:pohang-undrafted`);}
  return picked;
}

// ---- 은퇴 대신 포항에서 현역 연장 ----
/** 노장 은퇴 판정을 받은 NPC 일부(연 3명 이내)가 포항에서 한 해 더 뛴다 */
export function pohangKeepsVeteran(s:GameState,p:Player,year:number){
  if(!active(s)||p.id===s.playerId||isServingMilitary(p)||age(p)>39||roleScore(p)<62||p.injuryRetirement)return false;
  const pro=p.professional!;if(pro.contract&&pro.contract.endYear>=year)return false;
  if(pohangLog(s,year).joined.veteran>=2||roll(`${s.seed}:pohang-veteran:${year}:${p.id}`)>=Math.min(.3,pohangAcceptChance(p)))return false;
  const old=pro.contract?.club;
  joinPohang(s,p,year,PH2(),BASE_SALARY,"계약","은퇴 대신 포항 웨일즈에서 현역 연장");
  pohangLog(s,year).joined.veteran++;
  proNews(s,`${p.name} · ${old!==undefined?`${clubName(s,old)} 떠나 `:""}포항 웨일즈에서 현역 연장`,`${year}:pohang-veteran:${p.id}`);
  return true;
}

// ---- 2차 드래프트 ----
const DRAFT_EVENT_CHANCE=.55,REVERSE_PICK_CHANCE=.06;
function transferContract(s:GameState,p:Player,from:number,to:number,year:number,team:number){
  const pro=p.professional!;pro.contract!.club=to;
  const stint=pro.service.at(-1);if(stint)stint.to=Math.max(stint.from,Math.min(stint.to,year-1));
  pro.service.push({club:to,from:year,to:year});
  pro.movements.push({date:s.date,from,to,kind:"2차 드래프트",reason:to===POHANG_CLUB?"포항 웨일즈 2차 드래프트 지명":`${clubName(s,to)} 2차 드래프트 지명`});
  p.teamId=team;pro.lastRegistration=s.date;delete pro.farmVacancyPosition;settleNamesakeClub(p);
}
/**
 * 2차 드래프트(낮은 빈도). 열리는 해에 포항은 일반 구단의 보호 밖 선수(1년 남은 저연봉, 같은 포지션에서 밀렸거나
 * 나이 든 백업, 1군 선수 포함)를 0~2명 지명하고, 일반 구단은 낮은 확률로 포항 선수를 지명한다(최대 2명).
 * 사용자 선수는 대상에서 뺀다. 계약은 남은 연봉 그대로 옮긴다.
 */
export function specialDraft(s:GameState,year:number,log=pohangLog(s,year)){
  if(!active(s)||roll(`${s.seed}:pohang-draft:${year}`)>=DRAFT_EVENT_CHANCE)return;
  const w=s.proWorld!,date=`${year}-03-01`;
  const r=roll(`${s.seed}:pohang-draft-picks:${year}`),picks=r<.3?0:r<.78?1:2;
  const blocked=(p:Player)=>{const club=teamClub(p.teamId),rivals=s.players.filter(q=>q.id!==p.id&&inClub(q.teamId,club)&&q.position===p.position&&(isFirstTeam(q.teamId)||isSecondTeam(q.teamId))&&q.professional?.employment==="active"&&selectionScore(q)>selectionScore(p)).length;
    return rivals>=2||age(p)>=31&&isFirstTeam(p.teamId)&&rivals>=1;};
  const pool=s.players.filter(p=>p.id!==s.playerId&&p.teamId>=0&&hasFirstTeam(teamClub(p.teamId))&&p.professional?.employment==="active"&&!isServingMilitary(p)&&p.proContract?.status!=="developmental"
    &&p.professional.contract?.club===teamClub(p.teamId)&&p.professional.contract.endYear===year&&p.professional.contract.salary<=2.5*BASE_SALARY&&age(p)>=27&&age(p)<=35&&roleScore(p)>=63
    &&!guaranteedProSquad(p,date)&&!guaranteedProStarter(p,p.position,date)&&!w.stove?.movedIds.includes(p.id)&&canRemove(s,p)&&blocked(p))
    .sort((a,b)=>roleScore(b)-Math.max(0,age(b)-31)*1.5-(roleScore(a)-Math.max(0,age(a)-31)*1.5)||a.id.localeCompare(b.id));
  const fromClubs=new Set<number>();
  for(const p of pool){if(log.draftIn.length>=picks)break;const from=teamClub(p.teamId);if(fromClubs.has(from))continue;
    if(clubCost(s,POHANG_CLUB,year,[p.id])+p.professional!.contract!.salary>ledger(s).budget)continue;
    fromClubs.add(from);transferContract(s,p,from,POHANG_CLUB,year,PH2());log.draftIn.push(p.id);log.joined.draft++;
    proNews(s,`2차 드래프트 · 포항 웨일즈, ${clubName(s,from)} ${p.name} 지명`,`${year}:pohang-draft-in:${p.id}`);
  }
  const clubs=[...w.clubs].sort((a,b)=>hash(`${s.seed}:pohang-draft-order:${year}:${a.id}`)-hash(`${s.seed}:pohang-draft-order:${year}:${b.id}`));
  for(const club of clubs){if(log.draftOut.length>=2)break;
    if(roll(`${s.seed}:pohang-draft-out:${year}:${club.id}`)>=REVERSE_PICK_CHANCE)continue;
    const farm=(pos:Position)=>s.players.filter(q=>q.teamId===secondTeamOf(club.id)&&q.position===pos).map(q=>roleScore(q)).sort((a,b)=>a-b);
    const target=pohangMembers(s).filter(p=>p.id!==s.playerId&&p.proContract?.status!=="developmental"&&age(p)<=31&&!log.draftIn.includes(p.id)&&p.professional?.contract?.endYear===year
      &&roleScore(p)>=(farm(p.position)[Math.floor(farm(p.position).length/2)]??60)+2)
      .sort((a,b)=>roleScore(b)-roleScore(a)||a.id.localeCompare(b.id))[0];
    if(!target||!canAfford(s,club.id,target.professional!.contract!.salary,year,1,[target.id]))continue;
    const placement=contractPlacement(s,target,club.id,false,[],"second");if(!placement)continue;
    for(const move of placement.moves)setProSquad(s,move.player,move.level);
    transferContract(s,target,POHANG_CLUB,club.id,year,placement.team);log.draftOut.push(target.id);
    proNews(s,`2차 드래프트 · ${clubName(s,club.id)}, 포항 웨일즈 ${target.name} 지명`,`${year}:pohang-draft-out:${target.id}`);
  }
}

// ---- 프로 구단 제안 ----
/** 1군 선수 출전평가 중앙값(타자·투수 따로) */
function firstTeamBench(s:GameState){
  const bats:number[]=[],arms:number[]=[];
  for(const p of s.players)if(p.professional?.employment==="active"&&isFirstTeam(p.teamId)&&hasFirstTeam(teamClub(p.teamId)))(pitches(p)?arms:bats).push(roleScore(p));
  const median=(a:number[])=>{a.sort((x,y)=>x-y);return a[Math.floor(a.length/2)]??72;};
  return {bat:median(bats),arm:median(arms)};
}
/**
 * 구단 1군 주전급 기준(같은 포지션 출전평가). 포항 선수는 이 기준 이상이어야 그 구단의 영입 제안을 받는다.
 * 야수: 같은 포지션 1군 주전(최고 평가). 그 포지션 1군 선수가 없으면 1군 야수 9번째(주전 라인업 최하위).
 * 선발: 1군 선발 5번째(로테이션 마지막). 불펜(중간계투·마무리): 1군 불펜 4번째(필승조 마지막).
 */
export function firstTeamStarterBar(s:GameState,club:number,p:Player){
  const first=s.players.filter(q=>q.id!==p.id&&q.teamId===club&&q.professional?.employment==="active");
  const nth=(rows:Player[],n:number)=>{const a=rows.map(q=>roleScore(q)).sort((x,y)=>y-x);return a.length?a[Math.min(n,a.length)-1]:0;};
  if(p.position==="SP")return nth(first.filter(q=>q.position==="SP"),5);
  if(pitches(p))return nth(first.filter(q=>q.position==="RP"||q.position==="CP"),4);
  const same=first.filter(q=>q.position===p.position);
  return same.length?nth(same,1):nth(first.filter(q=>!pitches(q)),9);
}
export const meetsFirstTeamStarterBar=(s:GameState,club:number,p:Player)=>roleScore(p)>=firstTeamStarterBar(s,club,p);
/** 공로 점수: 1군 중앙값 대비 능력 + 2군 시즌 순위 등급 + 나이. PRO_OFFER_THRESHOLD 이상이 제안 대상 */
export const PRO_OFFER_THRESHOLD=-4;
export function pohangMerit(s:GameState,p:Player,season:number,bench=firstTeamBench(s)){
  const row=p.professional?.assessments?.find(r=>r.year===season),rank=row?.seasonRank;
  const perf=rank?.level==="second"?({S:8,A:5,B:2,C:0,D:-1,E:-2,F:-2} as Record<string,number>)[rank.grade]??0:-1;
  const a=age(p),ageAdj=a<=23?2:a<=27?0:-(a-27)*1.2;
  return roleScore(p)-(pitches(p)?bench.arm:bench.bat)+perf+ageAdj;
}
/**
 * 한 해 제안 인원. 5년 단위 구간의 10%는 "찬바람" 구간으로 5년 내내 0명이다(구간 경계는 시드마다 다르다).
 * 나머지 해: 0명 42% · 1명 37% · 2명 13% · 3명 5% · 4명 3%. 전체 평균 약 0.8명, 0명인 해 약 48%.
 * 자격자가 모자라거나 받아줄 구단이 없으면 실제 인원은 더 적다.
 */
export function pohangOfferSlots(seed:string,year:number){
  const block=Math.floor((year+hash(`${seed}:pohang-scout-cycle`)%5)/5);
  if(roll(`${seed}:pohang-scout-cold:${block}`)<.1)return 0;
  const r=roll(`${seed}:pohang-scout-slots:${year}`);
  return r<.42?0:r<.79?1:r<.92?2:r<.97?3:4;
}
/**
 * 포항 선수 영입 제안. 포항 선수는 계약이 1년이고 이적 보상이 없어 FA처럼 영입한다:
 * 구단마다 FA 플랜(주전 보장·높은 연봉·우승 도전 등)·다년 계약·계약금이 다르다.
 * 단, FA 자격을 쓴 계약이 아니므로 N차 FA·재FA 기간에는 넣지 않는다(signContract 참고).
 */
function scoutOffer(s:GameState,p:Player,club:number,year:number,level:"first"|"second",merit:number):ContractOffer|null{
  if(!hasFirstTeam(club)||!meetsFirstTeamStarterBar(s,club,p))return null;
  let start:ProSquad=level;
  let placement=contractPlacement(s,p,club,false,[],start);
  if(!placement&&start==="first"){start="second";placement=contractPlacement(s,p,club,false,[],start);}
  if(!placement)return null;
  const over=Math.max(0,merit-PRO_OFFER_THRESHOLD),key=`${s.seed}:pohang-fa:${year}:${p.id}:${club}`;
  // 공로가 높고 젊을수록 다년 계약(최대 3년)
  const baseYears=age(p)<=27&&over>=6?2+hash(`${key}:years`)%2:over>=3&&age(p)<=30?1+hash(`${key}:years`)%2:1;
  const proposal=faProposal(s,p,club,year,roleScore(p),baseYears);
  const base=start==="first"?70_000_000:BASE_SALARY;
  const quote=(years:number)=>Math.max(MIN_PRO_SALARY,Math.min(3*base,Math.floor(base*(1+.04*over)*proposal.multiplier/100_000)*100_000));
  let years=Math.min(3,proposal.years);const salary=quote(years);
  while(years>1&&!canAfford(s,club,salary,year,years,[p.id]))years--;
  if(!canAfford(s,club,salary,year,years,[p.id]))return null;
  const competition=s.players.filter(q=>inClub(q.teamId,club)&&q.position===p.position&&q.professional?.employment==="active").sort((a,b)=>roleScore(b)-roleScore(a)).slice(0,3).map(q=>q.name);
  const offer:ContractOffer={id:`${year}:pohang-scout:${p.id}:${club}`,club,year,years,salary,role:`포항 웨일즈 출신 FA 영입 · ${proposal.terms.title}`,kind:"fa",faRetention:false,pohang:"scout",
    faTerms:{...proposal.terms,startingLevel:start},startingLevel:start,negotiated:false,final:false,competition};
  const pack=faPackageFor(s.seed,p,offer);if(pack)offer.faPackage=pack;
  return offer;
}
/** 제안 가치(연봉 총액 + 계약금). NPC는 가장 큰 제안을 받아들인다 */
const offerValue=(o:ContractOffer)=>o.salary*o.years+(o.faPackage?.signingBonus??0);
/** 영입 경쟁에 나서는 구단 수: 공로가 높을수록 많다(1~4개 구단) */
function bidderCount(s:GameState,p:Player,year:number,merit:number){
  const over=merit-PRO_OFFER_THRESHOLD;
  return Math.min(4,1+(over>=3?1:0)+(over>=7?1:0)+(hash(`${s.seed}:pohang-bidders:${year}:${p.id}`)%3===0?1:0));
}
/** 포지션 수요가 큰 구단부터(같은 포지션 1·2군 최고 평가가 낮은 순) */
function clubsByNeed(s:GameState,p:Player,year:number){
  const best=(club:number)=>Math.max(0,...s.players.filter(q=>(q.teamId===club||q.teamId===secondTeamOf(club))&&q.position===p.position).map(q=>roleScore(q)));
  return s.proWorld!.clubs.map(c=>c.id).sort((a,b)=>best(a)-best(b)||hash(`${s.seed}:pohang-scout-club:${year}:${p.id}:${a}`)-hash(`${s.seed}:pohang-scout-club:${year}:${p.id}:${b}`));
}
/**
 * 시즌 후(스토브리그 시작) 포항 선수에 대한 프로 구단 제안. 공로 점수 자격자 중에서 그해 제안 인원만큼
 * 가중 추첨한다. NPC는 바로 계약하고, 사용자 선수는 계약 시장 제안으로 받는다(시작 군 포함).
 * 사용자 선수가 자격 기준을 크게 넘으면 추첨과 관계없이 제안을 받는다.
 */
export function reviewPohangScouting(s:GameState,year:number){
  if(!active(s))return;
  const club=ledger(s);if(club.scouting?.year===year)return;
  const season=year-1,bench=firstTeamBench(s),log=pohangLog(s,year),userOffers:ContractOffer[]=[];
  const rows=pohangMembers(s).filter(p=>p.proContract?.status!=="developmental"&&age(p)<=34&&!p.injuryRetirement&&!(p.injury&&p.injury.unavailableUntil>`${year}-04-01`))
    .map(p=>({p,merit:pohangMerit(s,p,season,bench)})).filter(r=>r.merit>=PRO_OFFER_THRESHOLD&&s.proWorld!.clubs.some(c=>hasFirstTeam(c.id)&&meetsFirstTeamStarterBar(s,c.id,r.p))).sort((a,b)=>b.merit-a.merit||a.p.id.localeCompare(b.p.id));
  const slots=pohangOfferSlots(s.seed,year),chosen:typeof rows=[];
  const user=rows.find(r=>r.p.id===s.playerId);if(user&&user.merit>=PRO_OFFER_THRESHOLD+8)chosen.push(user);
  const pool=rows.filter(r=>!chosen.includes(r));
  for(let k=0;k<slots&&pool.length;k++){
    const weight=(r:typeof rows[number])=>Math.exp((r.merit-PRO_OFFER_THRESHOLD)/4)*(r.p.id===s.playerId?2:1);
    let target=roll(`${s.seed}:pohang-scout-pick:${year}:${k}`)*pool.reduce((n,r)=>n+weight(r),0);
    const pick=pool.find(r=>(target-=weight(r))<0)??pool.at(-1)!;
    chosen.push(pick);pool.splice(pool.indexOf(pick),1);
  }
  // 선정된 선수마다 여러 구단이 FA처럼 경쟁 입찰한다. NPC는 가장 큰 제안을, 사용자는 직접 고른다.
  for(const {p,merit} of chosen){
    // 주전급 기준을 넘은 선수만 제안받으므로 1군에서 시작한다(자리가 없으면 scoutOffer가 2군으로 낮춘다)
    const level="first";
    // 사용자 선수의 계약 화면은 제안을 최대 3개까지 보여 준다
    const want=Math.min(p.id===s.playerId?3:4,bidderCount(s,p,year,merit)),bids:ContractOffer[]=[];
    for(const id of clubsByNeed(s,p,year)){if(bids.length>=want)break;const offer=scoutOffer(s,p,id,year,level,merit);if(offer)bids.push(offer);}
    if(p.id===s.playerId){userOffers.push(...bids);continue;}
    for(const offer of [...bids].sort((a,b)=>offerValue(b)-offerValue(a)||a.club-b.club)){
      try{signContract(s,p,offer);}catch{continue;}
      log.proSignings.push({playerId:p.id,name:p.name,club:offer.club,level:offer.startingLevel==="first"?"first":"second"});
      const total=Math.round(offerValue(offer)/10_000_000)/10;
      proNews(s,`포항 웨일즈 ${p.name} · FA ${bids.length>1?`${bids.length}개 구단 경쟁 끝에 `:""}${clubName(s,offer.club)} 입단 · ${offer.years}년 총액 ${total}억 원 · ${offer.startingLevel==="first"?"1군":"2군"}에서 시작`,`${year}:pohang-scout:${p.id}`);
      break;
    }
  }
  club.scouting={year,offers:userOffers};
}
/** 포항 재계약·입단 제안(1년, 2군 수준 연봉). 38세 이상이나 은퇴 부상 선수에게는 없고, 입단은 pohangWants, 재계약은 pohangKeeps 기준을 넘어야 한다 */
export function pohangOffer(s:GameState,p:Player,year:number,kind:"renewal"|"join"):ContractOffer|null{
  if(!active(s)||age(p)>=38||p.injuryRetirement||kind==="join"&&!pohangWants(s,p,year))return null;
  // 한 번 제시한 재계약은 같은 겨울 시장이 갱신돼도 거둬들이지 않는다
  if(kind==="renewal"&&!(s.proWorld!.market?.year===year&&s.proWorld!.market.offers.some(o=>o.pohang==="renewal"))&&!pohangKeeps(s,p))return null;
  const second=roleScore(p)>=pohangSecondCut(s),salary=second&&p.proContract?.status!=="developmental"?BASE_SALARY:MIN_PRO_SALARY;
  if(clubCost(s,POHANG_CLUB,year,[p.id])+salary>ledger(s).budget)return null;
  const start:ProSquad=p.proContract?.status==="developmental"?"developmental":second?"second":"third";
  return {id:`${year}:pohang-${kind}:${p.id}`,club:POHANG_CLUB,year,years:1,salary,role:kind==="renewal"?"포항 웨일즈 1년 재계약 · 2군 리그 출전":"포항 웨일즈 1년 계약 · 2군 리그에서 재도전",kind:kind==="renewal"?"renewal":"released",pohang:kind,startingLevel:start,negotiated:true,final:true,competition:[]};
}
/** 사용자 선수가 포항 소속일 때의 시장 제안: 프로 구단 제안(있으면) + 포항 재계약 */
export function pohangMarketOffers(s:GameState,p:Player,year:number){
  const scout=(ledger(s).scouting?.year===year?ledger(s).scouting!.offers:[]).filter(o=>canAfford(s,o.club,o.salary,year,1,[p.id])&&!!contractPlacement(s,p,o.club,false,[],o.startingLevel));
  const own=pohangOffer(s,p,year,"renewal");
  return [...scout,...own?[own]:[]];
}
/** 포항 제안 수락(재계약·입단). 프로 구단 제안은 signContract로 처리한다 */
export function acceptPohangOffer(s:GameState,p:Player,offer:ContractOffer){
  const team=offer.startingLevel==="second"?PH2():offer.startingLevel==="developmental"?PH4():PH3();
  const pro=p.professional!,renewal=pro.employment==="active"&&pro.contract?.club===POHANG_CLUB;
  if(renewal){signPohang(p,offer.year,"renewal");pro.contract!.salary=offer.salary;pro.contract!.segments=[{from:`${offer.year}-01-01`,salary:offer.salary}];pro.highestSalary=Math.max(pro.highestSalary,offer.salary);}
  else joinPohang(s,p,offer.year,team,offer.salary,"계약","포항 웨일즈 입단 · 2군 리그에서 재도전");
  proNews(s,`${p.name} · 포항 웨일즈 ${renewal?"재계약":"입단"} · 1년`,`${offer.id}:signed`);
}
/** 프로 구단 제안을 수락한 사용자 선수 안내 */
export function noticePohangGraduation(s:GameState,offer:ContractOffer){
  const p=s.players.find(q=>q.id===s.playerId)!;
  pohangLog(s,offer.year).proSignings.push({playerId:p.id,name:p.name,club:offer.club,level:offer.startingLevel==="first"?"first":"second"});
  proNews(s,`포항 웨일즈 ${p.name} · ${clubName(s,offer.club)} 입단 · ${offer.startingLevel==="first"?"1군":"2군"}에서 시작`,`${offer.year}:pohang-scout:${p.id}`);
}
/** 포항 소속 사용자 선수 등록 상태 안내 */
export function pohangRegistrationStatus(s:GameState,p:Player){
  if(p.proContract?.status==="developmental")return "포항 웨일즈 육성선수입니다. 2군 경기 성과로 정식 선수 전환과 2군 등록에 도전합니다.";
  if(!isSecondTeam(p.teamId)){const after=p.professional?.lastRegistration&&addDays(p.professional.lastRegistration,14);return `포항 웨일즈는 1군이 없습니다. 잔류군에서 출전평가를 높이면 2군 등록 심사를 받습니다.${after&&after>s.date?` 재등록 제한으로 ${after}부터 심사를 받습니다.`:""}`;}
  return "포항 웨일즈는 1군이 없어 2군 리그에서만 뜁니다. 능력과 2군 성적이 뛰어나면 시즌 후 프로 구단의 영입 제안을 받을 수 있습니다.";
}
