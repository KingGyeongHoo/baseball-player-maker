import {markStarterReview,proMidseasonDate,starterReviewWindow} from "./pro-starter-review";
import {repairConversionRegistrations} from "./pro-conversion";
import {upgradeRawSeasonWar} from './pro-war-upgrade';
import {MIN_PRO_SALARY} from './pro-contract-rules';
import {seedNpcFaHistory} from './npc-fa-history';
import {canAssignProSquad,currentProPosition,guaranteedProStarter} from "./pro-positions";
import {registrationChangeNotice,summarizeRegistrationNotices} from '../pro-registration-notice';
import {ensurePlayableFarmRosters,farmMinimum} from "./pro-farm";
import {farmAssignmentPosition,farmGameRoster,farmSelectionTier} from "./pro-farm-roster";
import {canPromoteToFirst} from "./pro-squads";
import {firstTeamDemotionMargin,hydrateAssessments,recordAssessmentDay} from "./pro-assessment";
import {clearProfessionalReputation} from "./pro-selection";
import {addDays,available,canBatAsDH,compareDesignatedHitters,emptyRecord,getPlayer,hash,isPitcher,lineup,ovr,pitchingRole,roleFor,roleScore,selectionScore,gameSelectionScore} from "./engine";
import {updateEvaluationReputations} from "./evaluation-reputation";
import {initializeProTwoWay} from "./pro-two-way";
import {enforceProStarterStamina,reviewNpcPitchingRoles} from './pro-role-evaluation';
import {proPitchingFatigueRules} from './pro-pitching-fatigue';
import {initializeAgingProfile} from "./pro-growth";
import type {CareerEventBranch,GameState,Player,Position,ProSquad} from "./types";
import type {SalaryContract} from "./pro-types";
import {discardRetiredPlayers} from "./retired-records";
import {POHANG_CLUB,hasFirstTeam,inClub,isFirstTeam,isLowerTeam,isReserveTeam,regularClubCount,secondTeamOf,teamClub,thirdTeamOf} from "./team-ids";
import {markHonorInjuryLeave} from './retirement-honors';
import {clubLabel,syncProClubNames} from "./club-names";
import {ensureFarmClubTeams} from "./farm-clubs";
import {compareClosers,proPostseasonStarter,proRotationStarter,proStarterReady} from './pro-balance';
import {createCareerNPC,firstTeamRosterCapacity,firstTeamSlotPosition} from './pro-roster';
import {applyNamesakeClub} from './namesakes';
import {trimPostseasonRostersForOpening} from './pro-postseason-roster';
import {callUpDeclined,ensureProSquadTeams,needsProSquadUpgrade,normalizeFirstTeamRoster,proSquad,reorganizeProSquads,reservePromotionCandidates,restoreGuaranteedSquads,setProSquad} from "./pro-squads";
import {cachedScore} from './score-cache';

export const BASE_SALARY=50_000_000;
export function contractFor(club:number,year:number,salary:number,years=1,source:SalaryContract["source"]="rookie"):SalaryContract {
  return {id:`${year}:${club}:${salary}:${years}:${source}`,club,startYear:year,endYear:year+years-1,salary,source,segments:[{from:`${year}-01-01`,salary}]};
}
export function proNews(s:GameState,text:string,id=`${s.date}:${text}`) {
  const w=s.proWorld;if(!w||w.news.some(n=>n.id===id))return;
  w.news.push({id,date:s.date,text});if(w.news.length>300)w.news.splice(0,w.news.length-300);
}
export function proNotice(s:GameState,code:string,title:string,message:string|ReturnType<typeof registrationChangeNotice>,kind:NonNullable<GameState["careerNotice"]>["kind"]="pro") {
  const id=`${s.calendar.seasonYear}:${code}`;
  if(s.careerNotice?.id===id||s.noticeQueue?.some(n=>n.id===id))return;
  const next={id,date:s.date,kind,title,...(typeof message==='string'?{message}:message),code};
  if(s.careerNotice)(s.noticeQueue??=[]).push(next);else s.careerNotice=next;
  proNews(s,`${title} · ${next.message}`,id);
}
export function initializeProfessional(s:GameState,p:Player,club:number,entry="veteran") {
  if(p.professional){clearProfessionalReputation(p);initializeProTwoWay(s,p,true);initializeAgingProfile(p);seedNpcFaHistory(s,p);return;}
  applyNamesakeClub(p,club);
  const year=s.calendar.seasonYear,age=p.age??19,rookieYear=entry==="veteran"?year-Math.max(0,age-19):year;
  p.proContract??={status:"regular",joinedDate:`${rookieYear}-03-01`};
  const salary=entry!=="veteran"?(p.proContract.status==="developmental"?MIN_PRO_SALARY:BASE_SALARY):(!isLowerTeam(p.teamId)?2+Math.max(0,ovr(p)-66)*.2:1)*BASE_SALARY;
  p.professional={rookieYear,firstClub:club,entry,employment:club<0?"freeAgent":"active",contract:club<0?null:contractFor(club,year,Math.trunc(salary)),
    agingOffset:hash(`${s.seed}:${p.id}:aging`)%5-2,agedYear:year,faDays:0,faEligible:false,registration:{year,days:0},
    assessments:[],unattachedYears:0,entryReputation:p.reputation??50,proBonus:0,earnings:0,highestSalary:salary,peak:{...p.stats},
    firsts:{},movements:[{date:s.date,from:null,to:club<0?null:club,kind:"입단",reason:entry}],salaries:[],service:club<0?[]:[{club,from:year,to:year}]};
  p.seasonByLevel??={first:emptyRecord(),second:emptyRecord()};p.seasonPostseason??=emptyRecord();p.seasonByClub??={};
  initializeProTwoWay(s,p);
  initializeAgingProfile(p);
  clearProfessionalReputation(p);
  seedNpcFaHistory(s,p);
}
export function ensureProWorld(s:GameState) {
  syncProClubNames(s);
  if(s.careerMode!=="pro")return;
  discardRetiredPlayers(s);
  const year=s.calendar.seasonYear,p=getPlayer(s),info=s.postSchool?.pro;
  s.proWorld??={version:1,careerHonorRulesVersion:7,contractRulesVersion:9,year,stage:s.phase==="ended"?"summary":s.date<`${year}-03-22`?"camp":"regular",regularEnd:s.calendar.competitions.find(c=>c.id==="pro-first")?.endDate??s.calendar.seasonEnd,seasonClosed:false,
    clubs:Array.from({length:regularClubCount},(_,id)=>({id,direction:"balanced",budget:(220+hash(`${s.seed}:club-budget:${id}`)%81)*BASE_SALARY,deadMoney:{},nextReview:`${year}-03-15`})),
    seasons:[],archive:[],news:[],squadsVersion:s.teams.length>=40?2:undefined,goal:p.proContract?.status==="developmental"?"정식 선수 전환":"1군 정착",longGoal:"1군 데뷔와 꾸준한 출전",draftedYears:[year]};
  repairConversionRegistrations(s);
  const drafted=new Set([...s.draft,...s.postSchool?.collegeDraft??[]].map(pick=>pick.playerId));
  for(const q of s.players){initializeProfessional(s,q,teamClub(q.teamId),q.id===p.id?info?.entry??"draft":drafted.has(q.id)?"draft":"veteran");hydrateAssessments(s,q);}
  enforceProStarterStamina(s);
  upgradeRawSeasonWar(s);
  if(info&&p.professional){p.professional.rookieYear=info.rookieYear;if(info.debutDate)p.professional.firsts.debut??=info.debutDate;}
  ensureProSquadTeams(s);ensureFarmClubTeams(s);
  restoreGuaranteedSquads(s);
  if(needsProSquadUpgrade(s)){
    // Older worlds had only four middle relievers per level. Add minor-league
    // depth once; never rewrite an existing player's skills, role or records.
    for(let club=0;club<regularClubCount;club++){
      const count=s.players.filter(q=>inClub(q.teamId,club)&&q.position==='RP'&&q.professional?.employment==='active'&&q.proContract?.status!=='developmental').length;
      for(let i=count;i<16;i++){const q=createCareerNPC(`${s.seed}:bullpen-depth:${club}:${i}`,thirdTeamOf(club),1000+i,'pro',false,'RP');initializeProfessional(s,q,club,'veteran');s.players.push(q);}
    }
    reorganizeProSquads(s);
  }
  if(['camp','regular','summary','offseason'].includes(s.proWorld.stage)&&!s.weekProgress&&!s.matchProgress)for(let club=0;club<regularClubCount;club++)normalizeFirstTeamRoster(s,club);
}
export function clubName(s:GameState,club:number|null) {return club===null||club<0?"무소속":clubLabel(s,club,`구단 ${club+1}`);}
export function recordProfessionalDay(s:GameState) {
  const w=s.proWorld;if(!w||w.stage==="retired")return;
  const first=s.calendar.competitions.find(c=>c.id==="pro-first");
  for(const p of s.players){const pro=p.professional;if(!pro)continue;
    recordAssessmentDay(s,p);
    if(pro.registration.year!==w.year)pro.registration={year:w.year,days:0};
    if(first&&s.date>=first.startDate&&s.date<=first.endDate&&isFirstTeam(p.teamId)&&pro.employment==="active"&&p.proContract?.status!=="developmental"&&pro.registration.lastDate!==s.date&&pro.registration.days<150){
      pro.registration.days++;pro.registration.lastDate=s.date;pro.faDays++;
    }
    for(const key of Object.keys(p.stats) as (keyof Player["stats"])[])pro.peak[key]=Math.max(pro.peak[key],p.stats[key]);
  }
  const month=s.date.slice(0,7);if(w.lastMonthly&&w.lastMonthly!==month){
    const p=getPlayer(s);w.monthly={month:w.lastMonthly,text:`${p.name} · ${clubName(s,p.teamId<0?null:teamClub(p.teamId))} · ${p.seasonByLevel?.first.batting.AB??0}타수 / ${Math.floor((p.seasonByLevel?.first.pitching.outs??0)/3)}이닝 · 피로 ${Math.trunc(p.fatigue)}`};
  }w.lastMonthly=month;
}
export function reviewProMilestones(s:GameState){
  const w=s.proWorld;if(!w)return;
  const halfway=proMidseasonDate(s);
  if(w.stage==="regular"&&halfway&&s.date>=halfway&&w.midseasonShown!==w.year){w.midseasonShown=w.year;proNotice(s,`midseason:${w.year}`,"시즌 중간 점검","전반기 기록·컨디션과 포지션 경쟁을 확인하세요. 커리어 화면에서 현 역할의 기회, 보직 평가, 몸 관리 또는 이적 검토를 요청할 수 있습니다. 중간 점검 이후에는 트레이드 시장이 닫힙니다.");}
}
const retentionScore=(p:Player,year:number)=>selectionScore(p)+firstTeamDemotionMargin(p,year);

function designateCloser(s:GameState,club:NonNullable<GameState['proWorld']>['clubs'][number]){
  const relievers=s.players.filter(p=>p.teamId===club.id&&['중간계투','마무리'].includes(pitchingRole(p)));
  club.closerId=relievers.sort((a,b)=>Number(guaranteedProStarter(b,'CP',s.date))-Number(guaranteedProStarter(a,'CP',s.date))||compareClosers(a,b))[0]?.id;
}
export function prepareOpeningRegistrations(s:GameState){
  const changes=trimPostseasonRostersForOpening(s);
  const opening=s.calendar.competitions.find(c=>c.id==='pro-first')?.startDate;
  if(s.proWorld?.stage==='camp'&&opening&&s.date>=opening){
    for(const club of s.proWorld.clubs)designateCloser(s,club);
  }
  for(const {club,players} of changes)if(players.length){
    proNews(s,`${clubName(s,club)} · 개막 엔트리 29명 조정 · ${players.map(p=>p.name).join(', ')} 2군 이동`);
    if(players.some(p=>p.id===s.playerId))proNotice(s,`opening-roster:${s.proWorld!.year}`,"개막 엔트리 조정",registrationChangeNotice([],players),"demoted");
  }
  return changes.length>0;
}
// 부상으로 빠지는 선수는 2군이 아니라 잔류군(3군)에서 재활한다
const rehabTarget=(s:GameState,p:Player)=>!!p.injury&&s.date<p.injury.unavailableUntil&&p.proContract?.status!=="developmental"&&canAssignProSquad(p,"third",s.date);
function exchange(s:GameState,up:Player,down:Player,reason:string,rehab=false) {
  if(!canAssignProSquad(down,proSquad(up.teamId)!,s.date))return;
  const club=down.teamId,old=up.teamId,from=proSquad(down.teamId)!,downTeam=rehab&&rehabTarget(s,down)?thirdTeamOf(club):old;
  markHonorInjuryLeave(s,down,downTeam);up.teamId=club;down.teamId=downTeam;
  for(const p of [up,down])if(p.professional)p.professional.lastRegistration=s.date;
  if(downTeam!==old)down.professional!.injuryRehab={from,date:s.date};
  proNews(s,`${clubName(s,club)} · ${up.name} 1군 / ${down.name} ${downTeam===old?"2군":"잔류군(부상 재활)"}`,`${s.date}:registration:${up.id}:${down.id}`);
  if(up.id===s.playerId||down.id===s.playerId){const p=getPlayer(s),info=s.postSchool!.pro!,mineUp=p.id===up.id;info.level=proSquad(p.teamId)!;
    info.transactions.push({date:s.date,from:mineUp?"second":"first",to:info.level,reason,exchangedPlayerId:mineUp?down.id:up.id});
    proNotice(s,`registration:${s.date}:${p.id}`,mineUp?"1군 승격 통보":downTeam===old?"2군 조정 통보":"잔류군 재활 통보",registrationChangeNotice([up],[down]),mineUp?"promoted":"demoted");
  }
}
function fillFirstTeamVacancy(s:GameState,up:Player,club:number){
  up.teamId=club;up.professional!.lastRegistration=s.date;proNews(s,`${up.name} · ${clubName(s,club)}의 비어 있는 1군 자리를 보충했습니다.`);
  if(up.id===s.playerId){s.postSchool!.pro!.level="first";proNotice(s,`vacancy:${s.date}`,"1군 승격 통보",registrationChangeNotice([up],[]),"promoted");}
}
// 내 선수의 2군→1군 승격은 바로 옮기지 않고 수락/거절을 묻는다. 다른 선택 사건이 이미 열려 있으면 기존처럼 바로 옮긴다
function offerCallUp(s:GameState,up:Player,club:number,reason:string,down?:Player,rehab=false){
  if(up.id!==s.playerId||s.careerEvent||!up.professional)return false;
  up.professional.callUpOffer={date:s.date,club,reason,...(down?{downId:down.id}:{}),...(rehab?{rehab:true as const}:{})};
  const level=s.players.filter(p=>p.teamId===club).length;
  s.careerEvent={id:`${up.id}:${s.date}:PRO-CALLUP`,definitionId:"PRO-CALLUP",kind:"special",rewardVersion:2,date:s.date,title:"1군 콜업 제안",
    description:`${clubName(s,club)} 1군에서 콜업 제안이 왔다.${down?` 수락하면 오늘부터 1군에 등록되고 ${down.name} 선수가 ${rehab?"잔류군(부상 재활)":"2군"}으로 내려간다.`:` 수락하면 비어 있는 1군 자리(현재 ${level}명 등록)에 오늘부터 등록된다.`} 거절하면 2군에 남아 경기를 이어가며, 14일 동안은 다시 콜업되지 않는다.`,
    choices:[
      {id:"accept",label:"1군 콜업을 수락한다",outcomes:[{weight:100,message:"1군 엔트리에 합류했다. 이제 1군 무대에서 경쟁한다.",proCallUp:"accept"}]},
      {id:"decline",label:"2군에 남는다",outcomes:[{weight:100,message:"2군에서 경기를 이어가기로 했다. 14일 뒤 등록 심사부터 다시 콜업 대상이 된다.",proCallUp:"decline"}]}]};
  s.lastCareerEventWeek=s.week;
  return true;
}
export function applyProCallUpChoice(s:GameState,branch:CareerEventBranch){
  if(!branch.proCallUp||s.careerMode!=="pro")return;
  const p=getPlayer(s),pro=p.professional,offer=pro?.callUpOffer;if(!pro||!offer)return;
  delete pro.callUpOffer;
  if(branch.proCallUp==="decline"){pro.callUpDeclinedUntil=addDays(s.date,14);return;}
  delete pro.callUpDeclinedUntil;
  if(p.teamId!==secondTeamOf(offer.club))return;
  const down=offer.downId?s.players.find(q=>q.id===offer.downId&&q.teamId===offer.club):undefined;
  if(down)exchange(s,p,down,offer.reason,!!offer.rehab);
  else if(s.players.filter(q=>q.teamId===offer.club).length<firstTeamRosterCapacity(s,offer.club))fillFirstTeamVacancy(s,p,offer.club);
}
// 내 선수가 움직였을 때만 등록 기록·통보를 남긴다. reserve 코드는 2군 경계 기준으로 통보 명단을 정리한다
function rehabNotice(s:GameState,from:ProSquad,reason:string,calledUp:Player[],removed:Player[],exchanged?:Player){
  const p=getPlayer(s),info=s.postSchool?.pro;if(!info||![...calledUp,...removed].some(q=>q.id===p.id))return;
  const to=proSquad(p.teamId)!,up=calledUp.some(q=>q.id===p.id);info.level=to;
  info.transactions.push({date:s.date,from,to,reason,exchangedPlayerId:exchanged?.id??""});
  const title=up?(to==="first"?"1군 승격 통보":"2군 승격 통보"):to==="third"?"잔류군 재활 통보":"2군 조정 통보";
  proNotice(s,`${to==="first"||from==="first"?"registration":"reserve"}:${s.date}:${p.id}:rehab`,title,registrationChangeNotice(calledUp,removed),up?"promoted":"demoted");
}
// 2군 선수도 2주 이상 빠지는 부상이면 잔류군에서 재활하고, 2군 자리는 건강한 잔류군 선수에게 넘긴다
function sendInjuredFarmPlayersToRehab(s:GameState,club:number){
  const covered=(p:Player)=>{
    // 2군에 그 포지션을 맡을 다른 선수도, 올라올 건강한 잔류군 선수도 없으면 공백 보충이 다시 올려 보내므로 그대로 둔다
    const others=s.players.filter(q=>q.id!==p.id&&inClub(q.teamId,club)&&q.professional?.employment==="active"&&(q.teamId===secondTeamOf(club)||isReserveTeam(q.teamId)&&available(q,s.date)));
    return (Object.keys(farmMinimum) as Position[]).every(pos=>!farmMinimum[pos]||!currentProPosition(p,pos)||others.some(q=>currentProPosition(q,pos)));
  };
  for(const p of s.players.filter(p=>p.teamId===secondTeamOf(club)&&p.professional?.employment==="active"&&p.injury&&p.injury.unavailableUntil>=addDays(s.date,14)&&rehabTarget(s,p)&&covered(p))){
    markHonorInjuryLeave(s,p,thirdTeamOf(club));p.teamId=thirdTeamOf(club);p.professional!.lastRegistration=s.date;p.professional!.injuryRehab={from:"second",date:s.date};
    proNews(s,`${clubName(s,club)} · ${p.name} 잔류군(부상 재활)`,`${s.date}:rehab:${p.id}`);
    rehabNotice(s,"second","부상 재활을 위해 잔류군으로 이동했습니다.",[],[p]);
  }
}
// 2군 정원(30명)이 차 있으면 같은 포지션(없으면 여유 있는 포지션)의 가장 약한 건강한 선수를 잔류군으로 내린다
function makeSecondTeamRoom(s:GameState,club:number,position:Position,keep:Player){
  const second=s.players.filter(p=>p.teamId===secondTeamOf(club));if(second.length<30)return true;
  const movable=second.filter(p=>p.id!==keep.id&&canAssignProSquad(p,"third",s.date)&&s.date>=addDays(p.professional?.lastRegistration??"1900-01-01",14)).sort((a,b)=>selectionScore(a)-selectionScore(b)||a.id.localeCompare(b.id));
  const down=movable.find(p=>p.position===position)??movable.find(p=>second.filter(q=>q.position===p.position).length>(p.position==="SP"?5:p.position==="RP"?4:1));
  if(!down)return false;
  setProSquad(s,down,down.proContract?.status==="developmental"?"developmental":"third",true);
  rehabNotice(s,"second","부상 복귀 선수에게 2군 자리를 내줬습니다.",[keep],[down]);
  return true;
}
// 재활을 마친 선수는 정기 심사를 기다리지 않고 그날 바로 복귀한다.
// 같은 포지션 1군 최약체보다 낫거나 1군에 빈자리가 있으면 1군, 아니면 2군.
// 선발투수는 연 2회 심사 원칙을 지키되, 1군 로테이션에서 다쳐 내려간 경우에만 1군으로 바로 돌아갈 수 있다.
function returnRehabPlayers(s:GameState,club:number){
  const w=s.proWorld!;
  for(const p of s.players.filter(p=>p.professional?.injuryRehab&&inClub(p.teamId,club))){
    const pro=p.professional!,rehab=pro.injuryRehab!;
    if(!isReserveTeam(p.teamId)||Number(rehab.date.slice(0,4))!==w.year||pro.employment!=="active"||p.proContract?.status==="developmental"){delete pro.injuryRehab;continue;}
    if(!available(p,s.date))continue;
    const pos=p.position,fits=(q:Player)=>currentProPosition(q,pos)||pos==='RP'&&currentProPosition(q,'CP');
    const score=cachedScore((q:Player)=>selectionScore(q,roleFor(pos),pos));
    const registered=s.players.filter(q=>q.teamId===club),vacancy=registered.length<firstTeamRosterCapacity(s,club);
    // 복귀 선수가 더 나으면 최근에 올라온 대체 선수라도 바로 자리를 내준다(재등록 제한은 내려간 선수 쪽에만 적용)
    const weakest=registered.filter(q=>fits(q)&&canAssignProSquad(q,"second",s.date))
      .sort((a,b)=>score(a)-score(b)||a.id.localeCompare(b.id))[0];
    const firstReady=canAssignProSquad(p,"first",s.date)&&(pos!=='SP'||rehab.from==="first")&&(vacancy||!!weakest&&score(p)>score(weakest));
    if(firstReady&&(vacancy||makeSecondTeamRoom(s,club,pos,weakest!))){
      markHonorInjuryLeave(s,p,club);p.teamId=club;pro.lastRegistration=s.date;delete pro.injuryRehab;
      if(!vacancy){weakest!.teamId=secondTeamOf(club);weakest!.professional!.lastRegistration=s.date;}
      proNews(s,`${clubName(s,club)} · ${p.name} 부상 복귀 1군${vacancy?"":` / ${weakest!.name} 2군`}`,`${s.date}:rehab-return:${p.id}`);
      if(p.id===s.playerId)rehabNotice(s,"third","부상에서 회복해 바로 1군에 복귀했습니다.",[p],vacancy?[]:[weakest!],vacancy?undefined:weakest);
      else if(!vacancy)rehabNotice(s,"first","부상에서 돌아온 선수에게 1군 자리를 내줬습니다.",[p],[weakest!],p);
      continue;
    }
    if(!canAssignProSquad(p,"second",s.date)||!makeSecondTeamRoom(s,club,pos,p))continue;
    p.teamId=secondTeamOf(club);pro.lastRegistration=s.date;delete pro.injuryRehab;
    proNews(s,`${clubName(s,club)} · ${p.name} 부상 복귀 2군`,`${s.date}:rehab-return:${p.id}`);
    rehabNotice(s,"third","부상에서 회복해 2군에 복귀했습니다.",[p],[]);
  }
}
export function reviewLeagueRegistrations(s:GameState) {
  const w=s.proWorld;if(!w||!["camp","regular"].includes(w.stage))return false;
  const before=new Map(s.players.map(p=>[p.id,p.teamId])),priorNotices=new Set([s.careerNotice,...(s.noticeQueue??[])].flatMap(notice=>notice?[notice.id]:[]));
  restoreGuaranteedSquads(s);
  if(prepareOpeningRegistrations(s)){summarizeRegistrationNotices(s,before,priorNotices);return !!s.careerNotice;}
  if(w.openingRosterDate===s.date)return false;
  const previous=s.careerNotice?.id;let offered=false;
  const positions:Position[]=["C","1B","2B","3B","SS","LF","CF","RF","DH","SP","RP"];
  for(const club of w.clubs){
    returnRehabPlayers(s,club.id);sendInjuredFarmPlayersToRehab(s,club.id);
    const regular=s.date>=(club.nextReview??`${w.year}-03-15`);if(regular)club.nextReview=addDays(s.date,14);
    if(regular)reviewNpcPitchingRoles(s,club.id);
    const starterWindow=regular?starterReviewWindow(s,club,w.year):undefined;
    for(const pos of positions){
      const fits=(p:Player)=>currentProPosition(p,pos)||pos==='RP'&&currentProPosition(p,'CP');
      // Fill every earned place at this position in the same review, rather
      // than leaving the second-best farm player behind a weaker incumbent.
      while(true){
        // Registration moves happen between iterations; scores are fresh each pass.
        const score=cachedScore((p:Player)=>selectionScore(p,roleFor(pos),pos));
        const first=s.players.filter(p=>p.teamId===club.id&&fits(p)).sort((a,b)=>score(a)-score(b)||retentionScore(a,w.year)-retentionScore(b,w.year)||a.id.localeCompare(b.id));
        if(!first.length){
          const up=s.players.filter(p=>p.teamId===secondTeamOf(club.id)&&canPromoteToFirst(s,p)&&fits(p)&&available(p,s.date)).sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id))[0];
          if(up){const registered=s.players.filter(p=>p.teamId===club.id);if(registered.length>=firstTeamRosterCapacity(s,club.id)){const down=registered.filter(p=>canAssignProSquad(p,"second",s.date)&&registered.filter(q=>q.position===p.position).length>1).sort((a,b)=>retentionScore(a,w.year)-retentionScore(b,w.year)||a.id.localeCompare(b.id))[0];const reason="은퇴·이적 뒤 비어 있는 포지션을 보충했습니다.";if(down){if(offerCallUp(s,up,club.id,reason,down))offered=true;else exchange(s,up,down,reason);}}
            else if(offerCallUp(s,up,club.id,"비어 있는 1군 자리를 보충했습니다."))offered=true;else fillFirstTeamVacancy(s,up,club.id);
          }break;
        }
        const adjustable=first.filter(p=>canAssignProSquad(p,"second",s.date));
        // 피로로만 쉬는 선수는 원래 1군에 남긴다. 다만 그 때문에 1군이 수비 9명을 채우지 못하면
        // (회복 능력치가 바닥나 강제 휴식이 끝나지 않는 경우 등) 장기 부상처럼 즉시 교체해 몰수패 연쇄를 막는다.
        const shortHanded=pos!=='SP'&&pos!=='RP'&&first.some(p=>p.forcedRest)&&lineup(s.players.filter(p=>p.teamId===club.id),s.date).field.length<9;
        const injured=adjustable.find(p=>!!p.injury&&p.injury.unavailableUntil>=addDays(s.date,14))??(shortHanded?adjustable.find(p=>p.forcedRest):undefined);
        if(!regular&&!injured)break;
        if(pos==='SP'&&!injured&&!starterWindow)break;
        const down=injured??adjustable.find(p=>!p.forcedRest&&s.date>=addDays(p.professional?.lastRegistration??"1900-01-01",14));if(!down)break;
        const up=s.players.filter(p=>p.teamId===secondTeamOf(club.id)&&fits(p)&&p.proContract?.status!=="developmental"&&!callUpDeclined(s,p)&&available(p,s.date)&&(!p.professional?.lastRegistration||s.date>=addDays(p.professional.lastRegistration,14)))
          .sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id))[0];if(!up)break;
        if(!injured&&score(up)<=score(down))break;
        const reason=injured?(injured.injury?"부상 재활을 위해 잔류군으로 이동했습니다.":"컨디션 회복을 위해 2군에서 재정비합니다."):"1군·2군 등록 변경";
        if(offerCallUp(s,up,club.id,reason,down,!!injured?.injury)){offered=true;break;}
        exchange(s,up,down,reason,!!injured?.injury);
      }
    }
    if(starterWindow)markStarterReview(club,w.year,starterWindow);
    if(regular||!club.closerId||!s.players.some(p=>p.id===club.closerId&&p.teamId===club.id))designateCloser(s,club);
  }
  balanceSquadDepth(s);
  reviewReserveRegistrations(s);
  ensurePlayableFarmRosters(s);
  for(let club=0;club<regularClubCount;club++)normalizeFirstTeamRoster(s,club);
  summarizeRegistrationNotices(s,before,priorNotices);
  if(s.postSchool?.pro)s.postSchool.pro.nextReviewDate=w.clubs[s.postSchool.pro.club]?.nextReview??s.postSchool.pro.nextReviewDate;
  return offered||!!s.careerNotice&&s.careerNotice.id!==previous;
}
export function reviewReserveRegistrations(s:GameState){
  const w=s.proWorld;if(!w||!["camp","regular"].includes(w.stage))return;
  // 포항은 1군이 없지만 잔류군·육성 → 2군 등록 심사는 같은 규칙을 쓴다
  for(const club of [...w.clubs,...(w.farmLeagueVersion===1?[{id:POHANG_CLUB}]:[])]){
    if(s.date<`${w.year}-03-15`)continue;
    for(const up of reservePromotionCandidates(s,club.id)){
      if(up.professional?.lastRegistration&&s.date<addDays(up.professional.lastRegistration,14))continue;
      const second=s.players.filter(p=>p.teamId===secondTeamOf(club.id)),same=second.filter(p=>canAssignProSquad(p,"third",s.date)&&p.position===up.position&&(!p.professional?.lastRegistration||s.date>=addDays(p.professional.lastRegistration,14))).sort((a,b)=>selectionScore(a)-selectionScore(b)||a.id.localeCompare(b.id));
      const down=same[0];if(second.length>=30&&(!down||selectionScore(up)<=selectionScore(down)+3))continue;
      const from=proSquad(up.teamId)!;setProSquad(s,up,"second");if(down&&second.length>=30)setProSquad(s,down,down.proContract?.status==="developmental"?"developmental":"third");
      proNews(s,`${up.name} · 2군 승격`,`${s.date}:reserve:${up.id}`);
      if(up.id===s.playerId||down?.id===s.playerId){const mine=getPlayer(s),to=proSquad(mine.teamId)!;s.postSchool!.pro!.level=to;s.postSchool!.pro!.transactions.push({date:s.date,from:mine.id===up.id?from:"second",to,reason:"2군 등록 변경",exchangedPlayerId:mine.id===up.id?down?.id??"":up.id});proNotice(s,`reserve:${s.date}:${mine.id}`,mine.id===up.id?"2군 승격 통보":"잔류·육성군 조정",registrationChangeNotice([up],down&&second.length>=30?[down]:[]),mine.id===up.id?"promoted":"demoted");}
    }
  }
}
export function balanceSquadDepth(s:GameState){
  if(!s.proWorld)return;
  const previousTeam=getPlayer(s).teamId;
  const minimum=(pos:Position)=>pos==="C"?2:pos==="SP"?3:pos==="RP"?2:1;
  for(let club=0;club<regularClubCount;club++)for(const pos of ["C","SS","2B","CF","1B","3B","LF","RF","SP","RP"] as Position[]){
    // Keep the registered first-team staff intact. Lower squads are supplied
    // by reserve registration, rather than raiding a five-man rotation.
    for(const target of [club]){
      const source=target===club?secondTeamOf(club):club,needed=minimum(pos);
      while(s.players.filter(p=>p.teamId===target&&firstTeamSlotPosition(p.position)===pos&&p.proContract?.status!=="developmental").length<needed){
        const candidates=s.players.filter(p=>p.teamId===source&&canPromoteToFirst(s,p)&&firstTeamSlotPosition(p.position)===pos&&p.proContract?.status!=="developmental");if(candidates.length<=needed)break;
        const move=[...candidates].sort((a,b)=>isFirstTeam(target)?selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id):retentionScore(a,s.proWorld!.year)-retentionScore(b,s.proWorld!.year)||a.id.localeCompare(b.id))[0];
        const targets=s.players.filter(p=>p.teamId===target),capacity=isFirstTeam(target)?firstTeamRosterCapacity(s,target):30;
        if(targets.length>=capacity){const back=targets.filter(p=>canAssignProSquad(p,proSquad(source)!,s.date)&&targets.filter(q=>q.position===p.position&&q.proContract?.status!=="developmental").length>minimum(p.position)).sort((a,b)=>(isFirstTeam(target)?retentionScore(a,s.proWorld!.year)-retentionScore(b,s.proWorld!.year):selectionScore(a)-selectionScore(b))||a.id.localeCompare(b.id))[0];if(!back)break;move.teamId=target;back.teamId=source;if(back.professional)back.professional.lastRegistration=s.date;}
        else move.teamId=target;
        if(move.professional)move.professional.lastRegistration=s.date;
        proNews(s,`${move.name} · ${isFirstTeam(target)?"1군":"2군"}의 포지션 공백과 대체 인력을 보충했습니다.`,`${s.date}:depth:${move.id}:${target}`);
        const mine=getPlayer(s);if(mine.id===move.id){s.postSchool!.pro!.level=isFirstTeam(target)?"first":"second";proNotice(s,`depth:${s.date}`,isFirstTeam(target)?"1군 등록 조정":"2군 등록 조정",registrationChangeNotice(isFirstTeam(target)?[mine]:[],isFirstTeam(target)?[]:[mine]),isFirstTeam(target)?"promoted":"demoted");}
      }
    }
  }
  const mine=getPlayer(s);if(mine.teamId!==previousTeam&&s.postSchool?.pro){s.postSchool.pro.level=!isLowerTeam(mine.teamId)?"first":"second";if(!s.careerNotice)proNotice(s,`depth:${s.date}`,"등록 명단을 조정했습니다",registrationChangeNotice(!isLowerTeam(mine.teamId)?[mine]:[],!isLowerTeam(mine.teamId)?[]:[mine]),!isLowerTeam(mine.teamId)?"promoted":"demoted");}
}
export function prepareEvaluationOpportunities(s:GameState,gameIds:string[]){
  if(!s.proWorld||s.proWorld.seasonClosed||!['camp','regular'].includes(s.proWorld.stage))return;
  const farmClubs=[...new Set(gameIds.flatMap(id=>{const g=s.calendar.events.find(g=>g.id===id);return g?.competitionId==="pro-second"&&g.status==="scheduled"&&g.date===s.date?[teamClub(g.homeTeamId),teamClub(g.awayTeamId)]:[];}))];
  if(farmClubs.length){ensurePlayableFarmRosters(s,farmClubs);for(const club of farmClubs)if(hasFirstTeam(club))normalizeFirstTeamRoster(s,club);}
  for(const id of gameIds){const game=s.calendar.events.find(g=>g.id===id);if(!game||game.competitionId!=="pro-second"||game.status!=='scheduled'||game.date!==s.date||game.evaluationPlayers)continue;
    game.evaluationPlayers=[];
    const reserved=new Set(s.calendar.events.filter(g=>g.id!==game.id&&g.date===s.date&&['scheduled','inProgress'].includes(g.status)).flatMap(g=>g.evaluationPlayers??[]));
    for(const team of [game.homeTeamId,game.awayTeamId]){const roster=farmGameRoster(s,team);
      const candidates=evaluationCandidates(s,roster,s.date).filter(p=>!reserved.has(p.id)).sort((a,b)=>(a.professional?.lastAppearance??"1900-01-01").localeCompare(b.professional?.lastAppearance??"1900-01-01")||(a.professional?.lastEvaluation??"1900-01-01").localeCompare(b.professional?.lastEvaluation??"1900-01-01")||farmSelectionTier(a)-farmSelectionTier(b)||selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id)),positions=new Set<Position>();let batters=0,pitchers=0;
      for(const p of candidates){const position=farmAssignmentPosition(p),pitching=isPitcher(roleFor(position));if(pitching?pitchers>=1:batters>=2||positions.has(position))continue;
        if(pitching)pitchers++;else {batters++;positions.add(position);}game.evaluationPlayers.push(p.id);
      }
    }
  }
}
export function professionalLineup(s:GameState,roster:Player[],date:string,ids:string[]=[]){
  // lineup compacts missing positions. Writing an evaluation player at a fixed
  // position in that shortened array would create holes and hide a forfeit.
  let result=lineup(roster,date);
  if(s.careerMode==='pro'&&s.proWorld?.stage==='regular'){
    const starter=proRotationStarter(s,result.pitchers,date);
    if(starter?.twoWay||result.starter?.twoWay&&starter)result=lineup(roster,date,starter);
    result.starter=starter!;
  }
  // 1군 포스트시즌(2군 포스트시즌 제외)은 에이스 위주 4인 로테이션을 쓴다
  if(s.careerMode==='pro'&&s.proWorld?.stage==='postseason'&&roster.length&&roster.every(p=>isFirstTeam(p.teamId))){
    const ace=proPostseasonStarter(s,roster,date);
    if(ace&&ace!==result.starter&&(result.pitchers.includes(ace)||ace.twoWay)){
      if(ace.twoWay||result.starter?.twoWay)result=lineup(roster,date,ace);
      result.starter=ace;
    }
  }
  if(s.careerMode==='pro'&&result.field.length===9&&!ids.length){
    const farmGame=roster.length>0&&roster.every(p=>isLowerTeam(p.teamId));
    const slots:Position[]=['C','SS','CF','2B','1B','3B','LF','RF','DH'];
    const starters=new Set(result.field.map(p=>p.id));
    // Rest days give bench hitters real plate appearances, including at DH.
    for(let i=0;i<slots.length;i++){
      const current=result.field[i];if(slots[i]==='DH'||guaranteedProStarter(current,slots[i],date))continue;
      const restChance=Math.max(15,Math.min(60,53-((current.stats.contact+current.stats.power)/2-65)*2.5));
      const restRoll=hash(`${s.seed}:${date}:${current.id}:rest`)%100;
      if(restRoll>=restChance)continue;
      const benchScore=cachedScore((p:Player)=>gameSelectionScore(p,roleFor(slots[i]),date,slots[i])+hash(`${s.seed}:${date}:${p.id}:bench`)%24);
      const replacement=roster.filter(p=>available(p,date)&&(!isPitcher(p.primaryRole)||!!p.twoWay)&&!starters.has(p.id)&&!result.field.includes(p)&&currentProPosition(p,slots[i])&&(!p.twoWay||slots[i]==='DH'||pitchingRole(p)==='선발'&&p!==result.starter))
        .sort((a,b)=>farmSelectionTier(a)-farmSelectionTier(b)||benchScore(b)-benchScore(a)||a.id.localeCompare(b.id))[0];
      if(!replacement)continue;
      const role=roleFor(slots[i]),lead=Math.max(0,gameSelectionScore(current,role,date)-gameSelectionScore(replacement,role,date));
      // Farm development keeps at least a quarter of the normal rest chance,
      // even when the reserve is far behind the starter in current evaluation.
      const replacementChance=farmGame?restChance*Math.max(.25,1-lead/10):Math.max(10,restChance*Math.max(0,1-lead/10));
      if(restRoll>=replacementChance)continue;
      result.field[i]=replacement;result.order=result.order.map(p=>p===current?replacement:p);
    }
    // Rest-day changes can free a better hitter after defensive starters are set.
    const defenders=new Set(result.field.slice(0,8).map(p=>p.id));
    const dh=roster.filter(p=>available(p,date)&&canBatAsDH(p)&&!defenders.has(p.id)).sort((a,b)=>compareDesignatedHitters(a,b,date))[0];
    if(dh)result.field[8]=dh;
    const middle=[...result.field].sort((a,b)=>b.stats.power-a.stats.power||a.id.localeCompare(b.id)).slice(0,3);
    const top=result.field.filter(p=>!middle.includes(p)).sort((a,b)=>b.stats.contact+b.stats.bq-a.stats.contact-a.stats.bq||a.id.localeCompare(b.id)).slice(0,2);
    result.order=[...top,...middle,...result.field.filter(p=>!top.includes(p)&&!middle.includes(p)).sort((a,b)=>b.stats.contact-a.stats.contact||a.id.localeCompare(b.id))];
  }
  if(!s.proWorld||!ids.length||result.field.length!==9)return result;
  const positions:Position[]=["C","SS","CF","2B","1B","3B","LF","RF","DH"];
  for(const id of ids){const p=roster.find(q=>q.id===id);if(!p||!available(p,date))continue;
    if(p.twoWay?.pitchingPosition==='SP'&&result.pitchers.includes(p)&&proStarterReady(s,p,date)&&(!result.starter||!guaranteedProStarter(result.starter,result.starter.position,date))){result=lineup(roster,date,p);continue;}
    const position=farmAssignmentPosition(p);
    if(isPitcher(roleFor(position))){if(position==="SP"&&result.pitchers.includes(p)&&(!result.starter||result.starter.id===p.id||!guaranteedProStarter(result.starter,result.starter.position,date))&&proStarterReady(s,p,date)){if(p.twoWay)result=lineup(roster,date,p);else result.starter=p;}continue;}
    const slot=positions.indexOf(position);if(slot<0||!p.eligiblePositions.includes(positions[slot])||result.starter?.id===p.id)continue;
    if(result.field[slot]?.id!==p.id&&guaranteedProStarter(result.field[slot],positions[slot],date))continue;
    const previous=result.field.indexOf(p);if(previous>=0){if(previous===slot)continue;const displaced=result.field[slot];if(!displaced||(previous===8?!canBatAsDH(displaced):!displaced.eligiblePositions.includes(positions[previous])))continue;result.field[previous]=displaced;}
    result.field[slot]=p;
  }
  result.order=[...result.field];return result;
}
export function evaluationCandidates(s:GameState,roster:Player[],date:string) {
  return roster.filter(p=>isLowerTeam(p.teamId)&&p.professional?.employment==="active"&&available(p,date)
    &&(!p.professional.lastEvaluation||date>=addDays(p.professional.lastEvaluation,14))
    &&(!p.professional.managedUntil||date>p.professional.managedUntil)&&(isReserveTeam(p.teamId)&&!p.professional.lastAppearance||date>=addDays(p.professional.lastAppearance??`${s.calendar.seasonYear}-03-01`,14)||!!p.professional.requestedEvaluationUntil&&date<=p.professional.requestedEvaluationUntil)
    &&(farmAssignmentPosition(p)==='SP'?proStarterReady(s,p,date):isPitcher(roleFor(farmAssignmentPosition(p)))?p.fatigue<proPitchingFatigueRules.relieverLimit&&(!p.lastPitched||date>=addDays(p.lastPitched,5)):true))
    .sort((a,b)=>(a.professional!.lastAppearance??"1900").localeCompare(b.professional!.lastAppearance??"1900")||roleScore(b)-roleScore(a)||a.id.localeCompare(b.id));
}
export function reviewProfessionalReputation(s:GameState) {
  if(!s.proWorld)return;
  updateEvaluationReputations(s);
}
