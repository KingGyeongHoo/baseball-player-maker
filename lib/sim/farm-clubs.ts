// 2군 전용 구단: 포항 웨일즈(club 10)와 문경 피닉스(상무, club 11).
// 설계: docs/military-and-farm-only-teams.md. 병역 지원·선발·입대는 military.ts, 전역은 여기(dischargeMilitaryPlayers)에서 처리한다.
import {addDays,getPlayer,hash,isPitcher,ovr,selectionScore} from "./engine";
import {BASE_SALARY,contractFor,initializeProfessional,proNews,proNotice} from "./pro-world";
import {MIN_PRO_SALARY} from "./pro-contract-rules";
import {createCareerNPC,proRosterPositions} from "./pro-roster";
import {guaranteedProSquad,guaranteedProStarter} from "./pro-positions";
import {proSquad} from "./pro-squads";
import {proTeamName,clubLabel} from "./club-names";
import {syncJerseyNumbers} from "../jersey-numbers";
import {createPohangRoster,organizePohangSquads,pohangMembers,renewPohangRoster} from "./pohang-whales";
export {organizePohangSquads,renewPohangRoster} from "./pohang-whales";
import type {GameState,Player,Position} from "./types";
import {ensureMilitarySystem} from "./military";
import {MUNGYEONG_CLUB,POHANG_CLUB,clubTeam,developmentalTeamOf,hasFirstTeam,inClub,isLowerTeam,isSecondTeam,secondTeamOf,teamClub,thirdTeamOf} from "./team-ids";

/** 2군 전용 구단 팀 번호(포항 2군·잔류군·육성, 문경 2군) */
export const farmOnlyTeamIds=[clubTeam(POHANG_CLUB,1),clubTeam(MUNGYEONG_CLUB,1),clubTeam(POHANG_CLUB,2),clubTeam(POHANG_CLUB,3)];
export const MUNGYEONG_TEAM=secondTeamOf(MUNGYEONG_CLUB);
/** 문경 피닉스 정원(1군 정원과 같다) */
export const mungyeongCapacity=29;
// 함수로 둔다: pro-world와 순환 import라 모듈 초기화 시점에는 BASE_SALARY가 아직 없을 수 있다
export const pohangBudget=()=>60*BASE_SALARY;
export const farmLeagueActive=(s:Pick<GameState,"proWorld">)=>s.proWorld?.farmLeagueVersion===1;
/** 병역 복무 중(상무·현역). 원소속 구단 정원·연봉·계약 갱신·트레이드·방출에서 빠진다 */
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
export const firstWeekday=(year:number,month:number,weekday:number)=>{let date=`${year}-${String(month).padStart(2,"0")}-01`;while(new Date(date+"T00:00:00Z").getUTCDay()!==weekday)date=addDays(date,1);return date;};
/** 입대: 1월·7월 첫째 주 월요일. 전역: 18개월 뒤 7월·1월 첫째 주 수요일 */
// 전역일은 '첫째 주(첫 월요일이 있는 주) 수요일' = 다음 기수 입대일 이틀 뒤. 두 기수가 이틀 겹쳐 몰수패를 막는다.
// (달이 화·수요일로 시작해도 첫 수요일이 첫 월요일보다 앞서지 않게 '첫 월요일 + 2일'로 정한다)
export function cohortDates(year:number,half:0|1){
  const enlist=firstWeekday(year,half?7:1,1),discharge=addDays(half?firstWeekday(year+2,1,1):firstWeekday(year+1,7,1),2);
  return {cohort:(year-2000)*2+half+1,enlist,discharge};
}

// ---- 문경 피닉스(상무) ----
// 선수 영입이 없는 팀이라 휴식·부상·국가대표 차출 대비 여유 있게 둔다(military.ts 기본 편성과 같다)
const mungyeongNeeds:Position[]=["C","C","1B","2B","2B","3B","SS","SS","LF","CF","CF","RF","RF","SP","SP","SP","SP","SP","SP","SP","RP","RP","RP","RP","RP","RP","RP","RP","CP"];
const pitching=(p:Player)=>isPitcher(p.primaryRole)&&!p.twoWay;
function mungyeongCandidates(s:GameState){
  return s.players.filter(p=>p.id!==s.playerId&&p.professional?.employment==="active"&&!p.military
    &&isLowerTeam(p.teamId)&&hasFirstTeam(teamClub(p.teamId))&&(p.age??19)>=20&&(p.age??19)<=27
    &&!guaranteedProSquad(p,s.date)&&!guaranteedProStarter(p,p.position,s.date)
    &&!(p.injury&&p.injury.unavailableUntil>addDays(s.date,180))&&!p.injuryRetirement&&!!p.professional.contract)
    // 능력순이 아니라 고르게 뽑는다(하위 군 최상위만 모으면 2군 리그에서 지나치게 강해진다)
    .sort((a,b)=>hash(`${s.seed}:mungyeong-seed:${a.id}`)-hash(`${s.seed}:mungyeong-seed:${b.id}`)||a.id.localeCompare(b.id));
}
/**
 * 문경 피닉스 첫 선수단(새 커리어 생성·기존 세이브 이전 때 한 번). 10개 구단 하위 군(2군·잔류군·육성)의
 * 만 20~27세 비주전 NPC를 포지션 수요 우선으로 뽑아 29명을 채우고, 복무 중인 3개 기수(작년 1월·작년 7월·올해 1월 입대)에
 * 고르게 나눠 배정한다. 이후 기수는 military.ts의 지원·선발 절차로만 채운다.
 */
export function seedMungyeongRoster(s:GameState){
  if(!farmLeagueActive(s)||s.matchProgress)return 0;
  const roster=()=>s.players.filter(p=>p.teamId===MUNGYEONG_TEAM);
  const pool=mungyeongCandidates(s),picked:Player[]=[];const perClub=new Map<number,number>();
  const take=(p:Player)=>{picked.push(p);pool.splice(pool.indexOf(p),1);perClub.set(teamClub(p.teamId),(perClub.get(teamClub(p.teamId))??0)+1);};
  const current=()=>[...roster(),...picked];
  // 한 구단에서 너무 많이 데려가지 않도록 구단당 인원이 적은 쪽을 우선한다
  // 원소속 2군에서 그 포지션의 마지막 선수는 데려가지 않는다(2군 포지션 공백 방지)
  const leaves=(p:Player)=>!isSecondTeam(p.teamId)||s.players.filter(q=>q.teamId===p.teamId&&q.position===p.position&&!picked.includes(q)).length>1;
  const best=(fits:(p:Player)=>boolean,strict=true)=>pool.filter(p=>fits(p)&&(!strict||leaves(p))).sort((a,b)=>(strict?0:Number(isSecondTeam(a.teamId))-Number(isSecondTeam(b.teamId)))||(perClub.get(teamClub(a.teamId))??0)-(perClub.get(teamClub(b.teamId))??0))[0];
  const need=new Map<Position,number>();for(const pos of mungyeongNeeds)need.set(pos,(need.get(pos)??0)+1);
  // 수비 포지션은 최소 1명을 반드시 채운다(빈 수비 위치가 있으면 모든 경기를 몰수패한다). 원소속 2군의 공백은 그 구단이 보충한다.
  const fielding=(pos:Position)=>!["SP","RP","CP","DH"].includes(pos);
  for(const [pos,n] of need)while(current().filter(p=>p.position===pos).length<n){const p=best(q=>q.position===pos)??(fielding(pos)&&!current().some(q=>q.position===pos)?best(q=>q.position===pos,false):undefined);if(!p)break;take(p);}
  while(current().length<mungyeongCapacity){
    const arms=current().filter(pitching).length,bats=current().length-arms;
    const p=best(q=>arms<13?pitching(q):bats<13?!pitching(q):arms>=16?!pitching(q):bats>=16?pitching(q):true);if(!p)break;take(p);
  }
  if(!picked.length)return 0;
  const year=Number(s.date.slice(0,4));
  const cohorts=[cohortDates(year-1,0),cohortDates(year-1,1),cohortDates(year,0)];
  picked.forEach((p,i)=>{const c=cohorts[i%cohorts.length],club=teamClub(p.teamId),level=proSquad(p.teamId)!;
    // 원소속 2군에서 그 포지션의 마지막 선수였다면 보충 선수는 2군으로 바로 넣는다
    const lastInSecond=isSecondTeam(p.teamId)&&!s.players.some(q=>q.id!==p.id&&q.teamId===p.teamId&&q.position===p.position);
    p.military={status:"serving",kind:"sangmu",cohort:c.cohort,enlist:c.enlist,discharge:c.discharge,club,level};
    p.teamId=MUNGYEONG_TEAM;delete p.professional!.farmVacancyPosition;p.professional!.lastRegistration=s.date;
    proNews(s,`${p.name} · ${clubLabel(s,club)} → 문경 피닉스(상무) 입대 · ${c.discharge} 전역 예정`,`${s.date}:sangmu:${p.id}`);
    // 리그 확대 때 한꺼번에 입대한 인원은 원소속 구단 잔류군에 같은 포지션 신인급 NPC로 보충한다
    addReplacement(s,club,p.position,year,i,lastInSecond);
  });
  syncJerseyNumbers(s);
  return picked.length;
}
export function addReplacement(s:GameState,club:number,position:Position,year:number,index:number,second=false,suffix=""){
  const id=`sangmu-replacement:${year}:${club}:${index}${suffix}`;if(s.players.some(p=>p.id===id))return;
  const p=createCareerNPC(`${s.seed}:${id}`,second?secondTeamOf(club):thirdTeamOf(club),index,"pro",false,position);p.id=id;p.age=(second?22:19)+hash(`${s.seed}:${id}:age`)%3;
  // 2군 공백 보충 선수는 신인이 아닌 경력 선수(2군 기본 연봉)다
  initializeProfessional(s,p,club,second?"veteran":"farm-depth");p.professional!.contract=contractFor(club,year,second?BASE_SALARY:MIN_PRO_SALARY,1,second?"released":"rookie");if(!second)p.professional!.service=[{club,from:year,to:year}];
  s.players.push(p);
}
/** 병역 복무자(상무·현역)의 계약은 멈춰 있다. 만료된 계약은 같은 조건으로 1년씩 이어 두고(연봉은 지급하지 않음) 전역 후 정상 갱신한다. */
export function carryServingContracts(s:GameState,year:number){
  for(const p of s.players){const pro=p.professional;if(!isServingMilitary(p)||pro?.employment!=="active")continue;
    const club=p.military!.club??pro.contract?.club;if(club===undefined)continue;
    if(!pro.contract||pro.contract.endYear<year)pro.contract=contractFor(club,year,pro.contract?.salary??MIN_PRO_SALARY,1,"renewal");}
}
/**
 * 매일 실행: 전역일이 된 복무자를 원소속 구단 2군으로 돌려보낸다.
 * 1월에 입대한 현역은 7월에 전역하지만 그 시즌이 끝날 때까지 잔류군에서 쉰다(restUntil, military.ts가 다음 캠프 때 2군으로 올린다).
 */
export function dischargeMilitaryPlayers(s:GameState){
  if(s.careerMode!=="pro"||!s.proWorld)return 0;
  let count=0;
  for(const p of s.players){const m=p.military;if(m?.status!=="serving"||!m.discharge||s.date<m.discharge)continue;
    const club=m.club??p.professional?.contract?.club??teamClub(p.teamId),kind=m.kind??"sangmu";
    (m.history??=[]).push({cohort:m.cohort??0,kind,enlist:m.enlist??m.discharge,discharge:m.discharge,club});
    m.status="done";
    const pro=p.professional,label=kind==="active"?"현역":"문경 피닉스(상무)";
    if(pro?.employment==="active"&&club>=0&&club!==MUNGYEONG_CLUB){
      // 복무 중 만료된 계약은 carryServingContracts가 1년씩 이어 두었다. 전역하면 원소속 2군으로 돌아간다.
      const rest=kind==="active"&&m.discharge.slice(5,7)==="07";
      if(rest)m.restUntil=`${Number(m.discharge.slice(0,4))+1}-01-01`;
      p.teamId=rest?thirdTeamOf(club):secondTeamOf(club);pro.lastRegistration=s.date;
      if(p.id===s.playerId&&s.postSchool?.pro)s.postSchool.pro.level=rest?"third":"second";
      proNews(s,`${p.name} · ${label} 전역 · ${clubLabel(s,club)} ${rest?"잔류군(시즌 종료 후 2군 복귀)":"2군 복귀"}`,`${s.date}:discharge:${p.id}`);
      if(p.id===s.playerId)proNotice(s,`military-discharge:${m.cohort??0}`,"전역",`${label} 전역 · ${m.cohort??0}기 · ${clubLabel(s,club)} ${rest?"잔류군 합류. 이번 시즌이 끝날 때까지 경기에 나가지 않고 다음 시즌 2군으로 복귀합니다.":"2군으로 복귀합니다."}\n멈췄던 연봉·FA 일수·계약 기간이 다시 흐릅니다.`);
    }else if(p.teamId===MUNGYEONG_TEAM||kind==="active")p.teamId=-1;
    count++;
  }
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
  if(!pohangMembers(s).some(p=>p.id!==s.playerId))createPohangRoster(s,year);
  const date=s.date;if(s.date<`${year}-01-01`)s.date=`${year}-02-01`;
  seedMungyeongRoster(s);s.date=date;ensureMilitarySystem(s);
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
