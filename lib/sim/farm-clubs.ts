// 2군 전용 구단: 포항 웨일즈(club 10)와 문경 피닉스(상무, club 11).
// 설계: docs/military-and-farm-only-teams.md (단계 1 — 12팀 2군 리그. 포항 특수 영입·병역 제도는 이후 단계)
import {addDays,getPlayer,hash,isPitcher,ovr,selectionScore} from "./engine";
import {BASE_SALARY,contractFor,initializeProfessional,proNews} from "./pro-world";
import {MIN_PRO_SALARY} from "./pro-contract-rules";
import {createCareerNPC,proRosterPositions} from "./pro-roster";
import {guaranteedProSquad,guaranteedProStarter} from "./pro-positions";
import {proSquad} from "./pro-squads";
import {proTeamName,clubLabel} from "./club-names";
import {syncJerseyNumbers} from "../jersey-numbers";
import type {GameState,Player,Position} from "./types";
import {MUNGYEONG_CLUB,POHANG_CLUB,clubTeam,developmentalTeamOf,hasFirstTeam,inClub,isLowerTeam,isSecondTeam,secondTeamOf,teamClub,thirdTeamOf} from "./team-ids";

/** 2군 전용 구단 팀 번호(포항 2군·잔류군·육성, 문경 2군) */
export const farmOnlyTeamIds=[clubTeam(POHANG_CLUB,1),clubTeam(MUNGYEONG_CLUB,1),clubTeam(POHANG_CLUB,2),clubTeam(POHANG_CLUB,3)];
export const MUNGYEONG_TEAM=secondTeamOf(MUNGYEONG_CLUB);
/** 문경 피닉스 정원(1군 정원과 같다) */
export const mungyeongCapacity=29;
// 함수로 둔다: pro-world와 순환 import라 모듈 초기화 시점에는 BASE_SALARY가 아직 없을 수 있다
const pohangBudget=()=>60*BASE_SALARY;
export const farmLeagueActive=(s:Pick<GameState,"proWorld">)=>s.proWorld?.farmLeagueVersion===1;
/** 상무(문경) 복무 중. 원소속 구단 정원·연봉에서 빠진다 */
export const isServingMilitary=(p:Player)=>p.military?.status==="serving";
/** 구단 예산·잔여 연봉 장부. 포항은 proWorld.farmClub, 1군 구단은 proWorld.clubs */
export function farmClubFinance(s:GameState,club:number):{budget:number;deadMoney:Record<string,number>}|undefined{
  const w=s.proWorld;if(!w)return undefined;
  return club===POHANG_CLUB?w.farmClub:w.clubs[club];
}
export function ensureFarmClubTeams(s:GameState){
  if(s.careerMode!=="pro"||!farmLeagueActive(s))return;
  const club=s.proWorld!.farmClub;if(club&&!Number.isFinite(club.budget))club.budget=pohangBudget();
  for(const id of farmOnlyTeamIds)if(!s.teams.some(t=>t.id===id))s.teams.push({id,name:proTeamName(id),shortName:proTeamName(id),wins:0,losses:0,draws:0});
}

// ---- 날짜·기수 ----
const firstWeekday=(year:number,month:number,weekday:number)=>{let date=`${year}-${String(month).padStart(2,"0")}-01`;while(new Date(date+"T00:00:00Z").getUTCDay()!==weekday)date=addDays(date,1);return date;};
/** 입대: 1월·7월 첫째 주 월요일. 전역: 18개월 뒤 7월·1월 첫째 주 수요일 */
export function cohortDates(year:number,half:0|1){
  const enlist=firstWeekday(year,half?7:1,1),discharge=half?firstWeekday(year+2,1,3):firstWeekday(year+1,7,3);
  return {cohort:(year-2000)*2+half+1,enlist,discharge};
}
/** date 시점에 가장 최근 입대한 기수 */
function currentCohort(date:string){const year=Number(date.slice(0,4));const jul=cohortDates(year,1);return date>=jul.enlist?jul:date>=cohortDates(year,0).enlist?cohortDates(year,0):cohortDates(year-1,1);}

// ---- 포항 웨일즈 ----
const pohangReserve:Position[]=["C","SS","2B","CF","3B","LF","1B","RF","SP","SP","RP","RP"];
const pohangDevelopmental:Position[]=["C","SS","CF","SP","RP","RP"];
const pohangSalary=(p:Player)=>p.proContract?.status==="developmental"||p.teamId!==secondTeamOf(POHANG_CLUB)?MIN_PRO_SALARY:BASE_SALARY;
function signPohang(s:GameState,p:Player,year:number){
  p.professional!.contract=contractFor(POHANG_CLUB,year,pohangSalary(p),1,"rookie");
  p.professional!.highestSalary=Math.max(p.professional!.highestSalary,p.professional!.contract.salary);
}
function createPohangPlayer(s:GameState,key:string,team:number,index:number,position:Position,year:number,age?:number,veteran=false){
  const id=`pohang:${key}:${index}`;
  const p=createCareerNPC(`${s.seed}:${id}`,team,index,"pro",veteran,position);p.id=id;
  if(age!==undefined)p.age=age;
  if(team===developmentalTeamOf(POHANG_CLUB))p.proContract={status:"developmental",joinedDate:`${year}-02-01`};
  initializeProfessional(s,p,POHANG_CLUB,team===developmentalTeamOf(POHANG_CLUB)?"developmental":"veteran");
  signPohang(s,p,year);p.professional!.service=[{club:POHANG_CLUB,from:year,to:year}];
  s.players.push(p);return p;
}
function createPohangRoster(s:GameState,year:number){
  // 2군의 4분의 1은 1군 경험이 있는 방출 베테랑급(단계 2에서 실제 방출 선수 영입으로 바뀐다)
  proRosterPositions.forEach((pos,i)=>createPohangPlayer(s,`${year}:second`,secondTeamOf(POHANG_CLUB),i,pos,year,undefined,i%4===0));
  pohangReserve.forEach((pos,i)=>createPohangPlayer(s,`${year}:third`,thirdTeamOf(POHANG_CLUB),i,pos,year));
  pohangDevelopmental.forEach((pos,i)=>createPohangPlayer(s,`${year}:developmental`,developmentalTeamOf(POHANG_CLUB),i,pos,year));
}
const pohangMembers=(s:GameState)=>s.players.filter(p=>inClub(p.teamId,POHANG_CLUB)&&p.professional?.employment==="active");
const pohangMinimum:Partial<Record<Position,number>>={C:3,"1B":2,"2B":2,"3B":2,SS:2,LF:2,CF:2,RF:2,SP:8,RP:9,CP:1};
/**
 * 포항 비시즌 정리(다음 시즌 캠프 직전). 1년 계약을 갱신하고, 노장·저평가 선수는 은퇴·방출해
 * 45~55명과 포지션별 최소 인원을 유지한다. 포항은 FA 경쟁·트레이드·1군 운영에 참여하지 않는다.
 */
export function renewPohangRoster(s:GameState,year:number){
  const w=s.proWorld!;w.farmClub??={id:POHANG_CLUB,budget:pohangBudget(),deadMoney:{}};
  let members=pohangMembers(s);
  for(const p of members){if(p.id===s.playerId)continue;
    const age=p.age??19,score=ovr(p);
    if(age>=35||age>=31&&score<55){
      p.professional!.movements.push({date:s.date,from:POHANG_CLUB,to:null,kind:"은퇴",reason:"포항 웨일즈에서 선수 생활을 마쳤습니다."});
      p.professional!.employment="retired";p.professional!.contract=null;p.teamId=-1;
      proNews(s,`${p.name} 은퇴 · 포항 웨일즈`,`retirement:${p.id}`);
    }
  }
  members=pohangMembers(s);
  // 정원 초과는 나이 많고 평가 낮은 선수부터 계약 종료(포지션 최소 인원은 지킨다)
  const excess=members.filter(p=>p.id!==s.playerId).sort((a,b)=>selectionScore(a)-selectionScore(b)||(b.age??19)-(a.age??19)||a.id.localeCompare(b.id));
  for(const p of excess){if(pohangMembers(s).length<=55)break;
    if(pohangMembers(s).filter(q=>q.position===p.position).length<=(pohangMinimum[p.position]??1))continue;
    const pro=p.professional!;pro.movements.push({date:s.date,from:POHANG_CLUB,to:null,kind:"방출",reason:"포항 웨일즈 선수단 정리",squad:proSquad(p.teamId)??undefined});
    pro.lastSquad=proSquad(p.teamId)??pro.lastSquad;pro.contract=null;pro.employment="freeAgent";p.teamId=-1;
    proNews(s,`${p.name} · 포항 웨일즈 계약 종료`,`${year}:release:${p.id}`);
  }
  let index=0;
  const add=(pos:Position)=>{while(s.players.some(p=>p.id===`pohang:${year}:intake:${index}`))index++;createPohangPlayer(s,`${year}:intake`,thirdTeamOf(POHANG_CLUB),index++,pos,year,19+hash(`${s.seed}:pohang-age:${year}:${index}`)%4);};
  for(const [pos,n] of Object.entries(pohangMinimum) as [Position,number][])while(pohangMembers(s).filter(p=>p.position===pos).length<n)add(pos);
  const filler:Position[]=["SP","RP","C","SS","CF","2B","3B","1B","LF","RF"];
  for(let i=0;pohangMembers(s).length<45;i++)add(filler[i%filler.length]);
  for(const p of pohangMembers(s)){const contract=p.professional!.contract;if(!contract||contract.endYear<year){signPohang(s,p,year);const stint=p.professional!.service.at(-1);if(stint?.club===POHANG_CLUB)stint.to=year;else p.professional!.service.push({club:POHANG_CLUB,from:year,to:year});}}
  organizePohangSquads(s);
}
/** 포항 2군 30명을 포지션 우선·평가순으로 다시 고른다(육성선수는 육성 유지) */
export function organizePohangSquads(s:GameState){
  const regular=pohangMembers(s).filter(p=>p.proContract?.status!=="developmental").sort((a,b)=>selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id));
  const chosen=new Set<string>();
  for(const pos of proRosterPositions){const p=regular.find(q=>!chosen.has(q.id)&&q.position===pos);if(p)chosen.add(p.id);}
  for(const p of regular)if(chosen.size<30&&!chosen.has(p.id))chosen.add(p.id);
  for(const p of regular)p.teamId=chosen.has(p.id)?secondTeamOf(POHANG_CLUB):thirdTeamOf(POHANG_CLUB);
}

// ---- 문경 피닉스(상무) ----
// 선수 영입이 없는 팀이라 휴식·부상 대비 수비 포지션마다 2명 이상(포수 3명)을 둔다
const mungyeongNeeds:Position[]=["C","C","C","1B","2B","2B","3B","3B","SS","SS","LF","CF","CF","RF","SP","SP","SP","SP","SP","SP","RP","RP","RP","RP","RP","RP","RP","CP"];
const pitching=(p:Player)=>isPitcher(p.primaryRole)&&!p.twoWay;
function mungyeongCandidates(s:GameState){
  return s.players.filter(p=>p.id!==s.playerId&&p.professional?.employment==="active"&&!p.military
    &&isLowerTeam(p.teamId)&&hasFirstTeam(teamClub(p.teamId))&&(p.age??19)>=20&&(p.age??19)<=27
    &&!guaranteedProSquad(p,s.date)&&!guaranteedProStarter(p,p.position,s.date)
    &&!(p.injury&&p.injury.unavailableUntil>addDays(s.date,180))&&!p.injuryRetirement&&!!p.professional.contract)
    .sort((a,b)=>selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id));
}
/**
 * [단계 1 임시] 문경 피닉스 선수 선발. 실제 지원·합격 절차(단계 3)가 생기기 전까지 10개 구단의
 * 하위 군(2군·잔류군·육성)에서 만 20~27세 비주전 NPC를 포지션 수요 우선으로 뽑아 29명을 채운다.
 * initial=true이면 복무 중인 3개 기수(작년 1월·작년 7월·올해 1월 입대)에 고르게 나눠 배정한다.
 * 단계 3에서 기수별 선발로 교체한다.
 */
export function seedMungyeongRoster(s:GameState,initial=false){
  if(!farmLeagueActive(s)||s.matchProgress)return 0;
  const roster=()=>s.players.filter(p=>p.teamId===MUNGYEONG_TEAM);
  const pool=mungyeongCandidates(s),picked:Player[]=[];const perClub=new Map<number,number>();
  const take=(p:Player)=>{picked.push(p);pool.splice(pool.indexOf(p),1);perClub.set(teamClub(p.teamId),(perClub.get(teamClub(p.teamId))??0)+1);};
  const current=()=>[...roster(),...picked];
  // 한 구단에서 너무 많이 데려가지 않도록 구단당 인원이 적은 쪽을 우선한다
  // 원소속 2군에서 그 포지션의 마지막 선수는 데려가지 않는다(2군 포지션 공백 방지)
  const leaves=(p:Player)=>!isSecondTeam(p.teamId)||s.players.filter(q=>q.teamId===p.teamId&&q.position===p.position&&!picked.includes(q)).length>1;
  const best=(fits:(p:Player)=>boolean)=>pool.filter(p=>fits(p)&&leaves(p)).sort((a,b)=>(perClub.get(teamClub(a.teamId))??0)-(perClub.get(teamClub(b.teamId))??0))[0];
  const need=new Map<Position,number>();for(const pos of mungyeongNeeds)need.set(pos,(need.get(pos)??0)+1);
  for(const [pos,n] of need)while(current().filter(p=>p.position===pos).length<n){const p=best(q=>q.position===pos);if(!p)break;take(p);}
  while(current().length<mungyeongCapacity){
    const arms=current().filter(pitching).length,bats=current().length-arms;
    const p=best(q=>arms<13?pitching(q):bats<13?!pitching(q):arms>=16?!pitching(q):bats>=16?pitching(q):true);if(!p)break;take(p);
  }
  if(!picked.length)return 0;
  const year=Number(s.date.slice(0,4));
  const cohorts=initial?[cohortDates(year-1,0),cohortDates(year-1,1),cohortDates(year,0)]:[currentCohort(s.date)];
  picked.forEach((p,i)=>{const c=cohorts[i%cohorts.length],club=teamClub(p.teamId),level=proSquad(p.teamId)!;
    p.military={status:"serving",kind:"sangmu",cohort:c.cohort,enlist:c.enlist,discharge:c.discharge,club,level};
    p.teamId=MUNGYEONG_TEAM;delete p.professional!.farmVacancyPosition;p.professional!.lastRegistration=s.date;
    proNews(s,`${p.name} · ${clubLabel(s,club)} → 문경 피닉스(상무) 입대 · ${c.discharge} 전역 예정`,`${s.date}:sangmu:${p.id}`);
    // 리그 확대 때 한꺼번에 입대한 인원은 원소속 구단 잔류군에 같은 포지션 신인급 NPC로 보충한다
    if(initial)addReplacement(s,club,p.position,year,i);
  });
  syncJerseyNumbers(s);
  return picked.length;
}
function addReplacement(s:GameState,club:number,position:Position,year:number,index:number){
  const id=`sangmu-replacement:${year}:${club}:${index}`;if(s.players.some(p=>p.id===id))return;
  const p=createCareerNPC(`${s.seed}:${id}`,thirdTeamOf(club),index,"pro",false,position);p.id=id;p.age=19+hash(`${s.seed}:${id}:age`)%3;
  initializeProfessional(s,p,club,"farm-depth");p.professional!.contract=contractFor(club,year,MIN_PRO_SALARY,1,"rookie");p.professional!.service=[{club,from:year,to:year}];
  s.players.push(p);
}
/** 상무 복무자의 계약은 멈춰 있다. 만료된 계약은 같은 조건으로 1년씩 이어 두고(연봉은 지급하지 않음) 전역 후 정상 갱신한다. */
export function carryServingContracts(s:GameState,year:number){
  for(const p of s.players){const pro=p.professional;if(!isServingMilitary(p)||pro?.employment!=="active")continue;
    const club=p.military!.club??pro.contract?.club;if(club===undefined)continue;
    if(!pro.contract||pro.contract.endYear<year)pro.contract=contractFor(club,year,pro.contract?.salary??MIN_PRO_SALARY,1,"renewal");}
}
/** 매일 실행: 전역일이 된 상무 선수를 원소속 구단 2군으로 돌려보낸다. 부족해진 문경 선수단은 임시 선발로 채운다. */
export function dischargeMilitaryPlayers(s:GameState){
  if(s.careerMode!=="pro"||!s.proWorld)return 0;
  let count=0;
  for(const p of s.players){const m=p.military;if(m?.status!=="serving"||!m.discharge||s.date<m.discharge)continue;
    const club=m.club??p.professional?.contract?.club??teamClub(p.teamId);
    (m.history??=[]).push({cohort:m.cohort??0,kind:m.kind??"sangmu",enlist:m.enlist??m.discharge,discharge:m.discharge,club});
    m.status="done";
    const pro=p.professional;
    if(pro?.employment==="active"&&hasFirstTeam(club)){
      // 복무 중 만료된 계약은 carryServingContracts가 1년씩 이어 두었다. 전역하면 원소속 2군으로 돌아간다.
      p.teamId=secondTeamOf(club);pro.lastRegistration=s.date;
      proNews(s,`${p.name} · 문경 피닉스(상무) 전역 · ${clubLabel(s,club)} 2군 복귀`,`${s.date}:discharge:${p.id}`);
    }else if(p.teamId===MUNGYEONG_TEAM)p.teamId=-1;
    count++;
  }
  if(farmLeagueActive(s)&&["camp","regular"].includes(s.proWorld.stage)&&s.players.filter(p=>p.teamId===MUNGYEONG_TEAM).length<mungyeongCapacity)count+=seedMungyeongRoster(s);
  if(count)syncJerseyNumbers(s);
  return count;
}

/**
 * 2군 전용 구단을 세계에 추가한다(새 커리어 생성 시, 또는 기존 세이브의 다음 시즌 개막 준비 때).
 * 시즌 중에는 호출하지 않는다. 이미 추가됐으면 아무것도 하지 않는다.
 */
export function installFarmLeagueClubs(s:GameState,year:number){
  const w=s.proWorld;if(s.careerMode!=="pro"||!w||w.farmLeagueVersion===1)return false;
  w.farmLeagueVersion=1;w.farmClub??={id:POHANG_CLUB,budget:pohangBudget(),deadMoney:{}};
  ensureFarmClubTeams(s);
  if(!pohangMembers(s).length)createPohangRoster(s,year);
  const date=s.date;if(s.date<`${year}-01-01`)s.date=`${year}-02-01`;
  seedMungyeongRoster(s,true);s.date=date;
  syncJerseyNumbers(s);
  proNews(s,`${year} 시즌부터 2군 리그가 12팀(북부·남부)으로 확대됩니다 · 포항 웨일즈·문경 피닉스 합류`,`${year}:farm-league`);
  return true;
}
/** 다음 시즌 캠프 직전(startNextProSeason): 기존 세이브 이전, 포항 계약 갱신, 1월 전역 처리 */
export function prepareFarmClubsForSeason(s:GameState,year:number){
  if(s.careerMode!=="pro"||!s.proWorld)return;
  if(!installFarmLeagueClubs(s,year)&&farmLeagueActive(s)){ensureFarmClubTeams(s);renewPohangRoster(s,year);}
  carryServingContracts(s,year);
}
