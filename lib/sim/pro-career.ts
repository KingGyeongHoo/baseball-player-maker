import {equipmentStats} from './offseason-shop';
import {proDailyRecovery} from './pro-pitching-fatigue';
import {advanceInjuryRecovery} from './injury-system';
import {settleInjuryRetirements} from './injury-career';
import {registrationChangeNotice} from "../pro-registration-notice";
import {currentProPosition} from "./pro-positions";
import {rosterGrade} from '../roster-grades';
import {createProWarContext,proWarAssessment,type ProWarContext} from './pro-war';
import {firstTeamRetention} from "./pro-assessment";
import { addDays,assignRole,clamp,createGame,defaultPolicy,draftClubs,draftPlayers,emptyRecord,getPlayer,hash,isPitcher,params,pitchingRole,positions,proRecoversAsPitcher,random,recovery,reputationScore,roleFor,roleScore,selectionScore } from "./engine";
import { careerLeagueTable, developmentCalendar } from "./pro-calendar";
import { developmentalOffer, pohangOffer, rejectedDraftOffers, revealDraftResult } from "./draft-outcome";
import { clubName,ensureProWorld,proNews,proNotice,reviewLeagueRegistrations,BASE_SALARY } from "./pro-world";
import {payRookieSigningBonus,rookieSigningBonus} from "./rookie-signing-bonus";
import {moneyText} from "./pro-fa-package";
import { continueToNextProCamp,finishProfessionalDay } from "./pro-season";
import type { GameState, Player, Position, ProLevel, Team } from "./types";
import {syncJerseyNumbers} from "../jersey-numbers";
import {capturePlayerEvaluations} from "./evaluation-lifecycle";
import {tryProNationalInvitation} from "./pro-national-events";
import {syncProClubNames,proTeamName} from "./club-names";
import {createCareerNPC,mixInitialVeterans,proRosterPositions,seedVeteranHistory} from './pro-roster';
import {namesakeClubMessage} from './namesakes';
import {rookieDevelopmentalIds,setProSquad} from "./pro-squads";
import {isRemovedAwardCelebration} from './pro-awards-ceremony';
import {clubAwardLevel,clubAwardNames} from './pro-career-evaluation';
import {archiveDepartures,schoolDeparture} from '../record-archive';
import {pendingNationalOffseason} from './national-tournament';
import {cloneGameState} from './state-clone';
import {installFarmLeagueClubs} from './farm-clubs';
import {organizePohangSquads} from './pohang-whales';
import {teamById} from './club-names';
import {POHANG_CLUB,inClub,regularClubCount,isGameTeam,isFirstTeam,thirdTeamOf,developmentalTeamOf,isDevelopmentalTeam,isSecondTeam,secondTeamOf} from "./team-ids";

export type CareerChoice = "join" | "tryout" | "college" | "developmental" | "direct" | "pohang";
const slots: Position[] = ["C","C","C","1B","1B","2B","2B","3B","3B","SS","SS","LF","LF","CF","CF","RF","RF","1B","SP","SP","SP","SP","SP","SP","RP","RP","RP","RP","CP","CP"];
const notice = (s: GameState, kind: NonNullable<GameState["careerNotice"]>["kind"], title: string, message: string|ReturnType<typeof registrationChangeNotice>) => {
  s.careerNotice = { id: `${s.date}:${s.week}:${kind}`, date: s.date, kind, title, ...(typeof message==='string'?{message}:message) };
};
export const acknowledgeCareer = (input: GameState): GameState => {
  const s=cloneGameState(input),notice=s.careerNotice;
  if(s.noticeQueue)s.noticeQueue=s.noticeQueue.filter(row=>!row.individualTitles&&!row.code?.startsWith('individual-titles:')&&!isRemovedAwardCelebration(row));
  const ceremony=notice?.code?.match(/^awards(-summary)?:(\d{4})$/);
  const awardYear=ceremony?Number(ceremony[2]):undefined;
  const season=ceremony?s.proWorld?.seasons.find(row=>row.year===awardYear):undefined;
  if(notice&&season&&ceremony&&!ceremony[1]){
    s.careerNotice={...notice,id:`${notice.id}:summary`,code:`awards-summary:${awardYear}`,title:`${awardYear} 시즌 어워드`,message:''};
    return s;
  }
  if(notice&&season&&ceremony?.[1]){
    const clubAwards=new Set(season.awards.flatMap(award=>{
      const level=clubAwardLevel(award.kind);
      return level&&award.playerId===s.playerId?[`${clubName(s,award.club)} · ${clubAwardNames[level]}`]:[];
    }));
    if(clubAwards.size){
      const code=`club-award:${season.year}`;
      const message=['한 해 동안의 활약을 인정받아 구단 최우수 선수로 선정되었습니다!',...clubAwards,'커리어 탭의 개인 수상에 기록됩니다.'].join('\n\n');
      s.careerNotice={id:code,code,date:notice.date,kind:'pro',title:'구단 최우수 선수 선정',message};
      return s;
    }
  }
  delete s.careerNotice;
  const next=s.noticeQueue?.shift();
  if(next)s.careerNotice=next;
  else {
    settleInjuryRetirements(s);
    if(!s.careerNotice){
      if(s.proWorld?.resumeCampAfterAwards&&!s.careerEvent&&!pendingNationalOffseason(s))continueToNextProCamp(s);
      else tryProNationalInvitation(s);
    }
  }
  return s;
};
function path(s: GameState) {
  const p = getPlayer(s);
  return s.postSchool ??= { graduationYear: s.calendar.seasonYear, graduationSchool: teamById(s,p.teamId)!.name, collegeYears: 0, tryouts: [] };
}
export function archiveCareerSeason(s: GameState, p: Player) {
  const year = s.calendar.seasonYear;
  if (p.career.some(row => row.year === year)) return;
  p.career.push({ year, grade: p.grade, records: structuredClone(p.seasonStats), stats: { ...p.stats }, schoolId: p.teamId, schoolName: teamById(s,p.teamId)?.name ?? "무소속",
    ...(s.careerMode ? { careerMode: s.careerMode, age: p.age } : {}), ...(p.seasonByLevel ? { byLevel: structuredClone(p.seasonByLevel) } : {}),...(p.seasonSpring?{spring:structuredClone(p.seasonSpring)}:{}),...(p.seasonFarmPostseason?{farmPostseason:structuredClone(p.seasonFarmPostseason)}:{}),...(p.seasonPostseason?{postseason:structuredClone(p.seasonPostseason),byClub:structuredClone(p.seasonByClub??{})}:{}) });
}
function offSeason(p: Player, from: string, to: string) {
  const days = Math.max(0, (Date.parse(to) - Date.parse(from)) / 86400000);
  p.fatigue = p.careerMode==='pro'||p.professional?Math.max(0,p.fatigue-days*proDailyRecovery(equipmentStats(p).recovery,proRecoversAsPitcher(p))):clamp(p.fatigue * Math.max(0, 1 - params["fatigue.recovery_policy"] * recovery(equipmentStats(p).recovery)) ** days);
  advanceInjuryRecovery(p,to);
  p.forcedRest = p.fatigue >= params["fatigue.force_rest"]; p.seasonStats = emptyRecord(); p.recentAppearances = []; p.recentZ = 0; p.lastPitched = null;
  p.roleOffer = null; p.offerCandidate = null; p.offerWeeks = 0; delete p.transferAdaptation;
}
function npc(seed: string, teamId: number, index: number, mode: "pro" | "college", first = false) {
  return createCareerNPC(seed,teamId,index,mode,first,(mode==='pro'?proRosterPositions:slots)[index]);
}
function resetWorld(s: GameState, p: Player, year: number, pro: boolean) {
  const oldDate = s.date;
  const campDate=`${year}-${pro?"02":"03"}-01`;
  offSeason(p,oldDate,campDate); s.date = campDate; s.careerMode = pro ? "pro" : "college";
  p.careerMode = s.careerMode; p.grade = pro ? 0 : 4; p.age = 18 + year - path(s).graduationYear;
  p.seasonByLevel = pro ? { first: emptyRecord(), second: emptyRecord() } : undefined;
  s.calendar = developmentCalendar(year,pro,pro); s.phase = "weekStart"; s.report = null; s.records = emptyRecord(); s.pendingEvents = [];
  s.careerEvent = null; s.lastCareerEventWeek = s.week; delete s.weekProgress; delete s.matchProgress; delete s.matchEffect; delete s.careerOpportunities;
}
export function continueCareer(input: GameState, choice: CareerChoice, developmentalClub?: string): GameState {
  if (input.phase !== "ended" || input.careerEvent || input.careerNotice) throw new Error("시즌 결과와 알림을 확인한 뒤 진로를 선택해 주세요.");
  if (input.careerMode === "pro") throw new Error("프로의 다음 시즌은 계약 화면에서 선택해 주세요.");
  if(getPlayer(input).injuryRetirement)throw new Error('부상으로 은퇴한 커리어입니다.');
  if (!input.careerMode && !input.draftOutcome?.revealed) throw new Error("드래프트 결과를 먼저 확인해 주세요.");
  const s = structuredClone(input);syncProClubNames(s);
  const p = getPlayer(s), info = path(s);
  const board = choice==="direct"?[]:s.careerMode === "college" ? info.collegeDraft ?? [] : s.draft;
  const pick = board.find(row => row.playerId === p.id);
  let club = pick ? draftClubs.indexOf(pick.club) : -1;
  let entry: "draft" | "tryout" | "collegeDraft" | "developmental" | "direct" | "pohang" = s.careerMode === "college" ? "collegeDraft" : "draft";
  if(choice==="direct"){club=hash(`${s.seed}:direct-club`)%regularClubCount;entry="direct";}
  // 포항 웨일즈(2군 전용 구단)는 그해 지명 선수 중간 수준 이상의 기량을 갖춘 선수에게만 입단을 제의한다(지명 거부 포함)
  if(choice==="pohang"){
    if(pick&&!s.draftOutcome?.rejected)throw new Error("지명받은 구단 입단을 먼저 확인해 주세요.");
    if(!pohangOffer(s))throw new Error("포항 웨일즈의 입단 제의가 없습니다.");
    club=POHANG_CLUB;entry="pohang";
  }
  if (choice === "developmental") {
    if(pick){
      if(s.draftOutcome?.rejected!==true||!developmentalClub||!rejectedDraftOffers(s).includes(developmentalClub))throw new Error("지명 거부 후 제안받은 세 구단 중에서 선택해 주세요.");
      club=draftClubs.indexOf(developmentalClub);
    }else{
      const offer = developmentalOffer(s);
      if (!offer||developmentalClub&&developmentalClub!==offer.club) throw new Error("신고선수 입단 제의가 없습니다.");
      club = draftClubs.indexOf(offer.club);
    }
    entry = "developmental";
  }
  if (choice === "join" && s.draftOutcome?.rejected) throw new Error("지명을 거부했습니다. 신고선수 제안을 선택해 주세요.");
  if (choice === "join" && !pick) throw new Error("지명받은 구단이 없습니다. 대학 진학이나 입단 테스트로 도전하세요.");
  if (choice === "tryout") {
    if (pick) throw new Error("지명 구단 입단을 선택해 주세요.");
    if (info.tryouts.some(t => t.year === s.calendar.seasonYear)) throw new Error("올해 입단 테스트에는 이미 참가했습니다.");
    const score = roleScore(p), chance = clamp(.15 + (score - 40) * .025, .1, .85), success = random(s,"draft") < chance;
    info.tryouts.push({ year: s.calendar.seasonYear, score, chance, success });
    if (!success) { notice(s,"tryoutFailed","입단 테스트 결과","이번에는 구단의 선택을 받지 못했습니다. 능력치와 평판은 유지됩니다. 대학 육성 시즌을 보내고 다시 도전할 수 있습니다."); return s; }
    club = Math.floor(random(s,"draft") * draftClubs.length); entry = "tryout";
  }
  if (choice === "college") {
    if (pick) throw new Error("현재 지명 구단 입단을 먼저 확인해 주세요.");
    if (info.collegeYears >= 4) throw new Error("대학 육성 시즌은 최대 네 번까지 진행합니다.");
    archiveCareerSeason(s,p);archiveDepartures(s,s.players,schoolDeparture(s.draft));const year = s.calendar.seasonYear + 1; info.collegeYears++;
    s.teams = Array.from({ length: 12 },(_,id) => ({ id,name: `${["서울","부산","인천","대구","광주","대전","수원","창원","청주","전주","강릉","제주"][id]}야구대`,shortName:`대학 ${id+1}`,wins:0,losses:0,draws:0 }));
    p.teamId = hash(`${s.seed}:college`) % 12;
    s.players = s.teams.flatMap(t => slots.map((_,i) => npc(`${s.seed}:college:${year}:${t.id}:${i}`,t.id,i,"college")));
    s.players.push(p); resetWorld(s,p,year,false);
    notice(s,"entry","대학에서 다시 시작합니다",`${teamById(s,p.teamId)?.name}에서 ${info.collegeYears}번째 육성 시즌을 시작합니다. 시즌 뒤 게임용 재도전 드래프트와 입단 테스트 기회가 주어집니다.`); return s;
  }
  if (club < 0) throw new Error("입단할 구단을 확인할 수 없습니다.");
  // Preserve the actual draft class, including its personal school records.
  const rookies = board.filter(d=>entry!=="developmental"&&entry!=="pohang"||d.playerId!==p.id).map(d => ({ pick:d, player:s.players.find(other => other.id === d.playerId) })).filter(row => row.player);
  for (const row of rookies) archiveCareerSeason(s,row.player!);
  if(choice!=="direct")archiveCareerSeason(s,p);
  // 함께 프로에 가지 않는 고교·대학 선수의 기록은 보관한다
  {const staying=new Set(rookies.map(row=>row.player!.id));archiveDepartures(s,s.players.filter(other=>!staying.has(other.id)),schoolDeparture(s.draft));}
  const year = s.calendar.seasonYear + 1, oldDate = s.date;
  const teams: Team[] = Array.from({ length:40 },(_,id) => ({ id,name:proTeamName(id),shortName:proTeamName(id),wins:0,losses:0,draws:0 }));
  s.teams = teams; s.players = mixInitialVeterans(s.seed,teams.filter(t=>isGameTeam(t.id)).flatMap(t => proRosterPositions.map((_,i) => npc(`${s.seed}:pro:${year}:${t.id}:${i}`,t.id,i,"pro",isFirstTeam(t.id)))),q=>isFirstTeam(q.teamId));
  const developmentalRookies=rookieDevelopmentalIds(s.seed,year,rookies.filter(row=>row.player!.id!==p.id).map(row=>row.player!.id));
  for (const row of rookies) {
    const rookie = row.player!,developmental=developmentalRookies.has(rookie.id);rookie.teamId = (developmental?developmentalTeamOf:thirdTeamOf)(draftClubs.indexOf(row.pick.club));rookie.proContract={status:developmental?"developmental":"regular",joinedDate:`${year}-02-01`};
    if(rookie.id!==p.id)offSeason(rookie,oldDate,`${year}-02-01`); rookie.age = 19 + info.collegeYears; rookie.grade = 0; rookie.careerMode = "pro"; rookie.seasonByLevel = { first:emptyRecord(),second:emptyRecord() };
    s.players.push(rookie);
  }
  p.teamId = thirdTeamOf(club); if (!s.players.some(other => other.id === p.id)) s.players.push(p);
  const pohang=choice==="pohang";
  info.pro = { club,rookieYear:year,level:"third",nextReviewDate:`${year}-03-15`,entry,firstTeamWeeks:0,secondTeamWeeks:0,transactions:[] };
  resetWorld(s,p,year,true);
  const developmentalEntry=entry==="developmental"||choice==="direct"&&roleScore(p)<params["pro.second_mean"];
  p.proContract={status:developmentalEntry?"developmental":"regular",joinedDate:s.date};
  if(developmentalEntry){p.teamId=developmentalTeamOf(club);info.pro.level="developmental";}
  ensureProWorld(s);seedVeteranHistory(s);
  // 지명 순위·지명 당시 OVR·재능으로 정한 입단 계약금을 서명할 때 한 번 지급한다
  const signingBonus=pick&&!developmentalEntry&&!pohang&&(entry==="draft"||entry==="collegeDraft")&&p.professional?payRookieSigningBonus(p.professional,rookieSigningBonus(pick)):0;
  if(signingBonus)proNews(s,`${p.name} · ${draftClubs[club]} 입단 계약금 ${moneyText(signingBonus)}(전체 ${pick!.overall}순위)`,`rookie-bonus:${p.id}`);
  installFarmLeagueClubs(s,year);
  if(pohang){
    // 포항은 2군·잔류군 중 능력에 맞는 곳에서 시작한다
    organizePohangSquads(s);info.pro.level=isSecondTeam(p.teamId)?"second":"third";
    s.proWorld!.goal="프로 구단 영입 제안";s.proWorld!.longGoal="2군 리그 활약으로 프로 구단 입단";
  }
  syncJerseyNumbers(s);
  capturePlayerEvaluations(s,"entry");
  if(pohang)notice(s,"entry","포항 웨일즈에 입단했습니다",`2군 전용 구단 포항 웨일즈의 ${isSecondTeam(p.teamId)?"2군":"잔류군(3군)"}에서 시작합니다. 포항은 1군이 없어 2군 리그에서만 뜁니다. 계약은 1년씩이며, 능력과 2군 성적이 뛰어나면 시즌 후 프로 구단의 영입 제안을 받을 수 있습니다. 고교 능력치와 개인 기록은 그대로 이어집니다.`);
  else notice(s,"entry",developmentalEntry ? "신고선수로 프로에 입단했습니다" : "프로 유니폼을 입었습니다",developmentalEntry
    ? `${draftClubs[club]} 육성선수로 시작합니다. ${choice==="direct"?"현재 보직 기량을 평가받아 신고선수로 입단했습니다. ":""}성장은 일반 선수의 90%입니다. 기량·컨디션 평가로 2군 출전 기회를 얻고 실제 경기 성과로 정식 선수 전환에 도전합니다.`
    : `${signingBonus?`${pick!.round}라운드 전체 ${pick!.overall}순위 지명으로 입단 계약금 ${moneyText(signingBonus)}을 받았습니다. `:""}${draftClubs[club]} 잔류군(3군)에서 신인 시즌을 시작합니다. 성장 효율은 처음부터 100%이며, 같은 평가에서는 육성선수보다 먼저 2군 승격 기회를 얻습니다. ${entry==="direct"?"배정된 능력치로 프로 커리어를 시작합니다.":"고교 능력치와 개인 기록은 그대로 이어집니다."}`);
  if(namesakeClubMessage(p))s.careerNotice!.message+=` ${namesakeClubMessage(p)}`;
  if(p.professional?.twoWayHistory?.some(row=>row.action==="단일 역할 입단"))s.careerNotice!.message+=` 프로 겸업은 낮은 OVR이 높은 OVR의 75% 이상이어야 하므로 ${positions[p.position]}에 집중합니다. 양쪽 능력을 키워 겸업에 다시 도전할 수 있습니다.`;
  return s;
}
export const developmentalBattingThresholds = [
  {plateAppearances:105,homeRuns:10,hits:25,average:.275},
] as const;
export const developmentalBattingPlateAppearancesRequired = developmentalBattingThresholds[0].plateAppearances;
export const developmentalPitchingThresholds = {
  starter:[{innings:20,required:3,era:4},{innings:30,required:3,era:5},{innings:40,required:3,era:6}],
  relief:[{innings:8,required:5,era:4},{innings:12,required:4,era:5},{innings:16,required:4,era:6}],
  closer:[{innings:8,required:4,era:4},{innings:12,required:3,era:5},{innings:16,required:2,era:6}],
} as const;
export function developmentProgress(p: Player, year?:number,warContext?:ProWarContext) {
  const records = p.seasonByLevel?.second ?? emptyRecord(), b = records.batting, pitch = records.pitching;
  const pitchingThresholds=developmentalPitchingThresholds[pitchingRole(p)==='선발'?'starter':pitchingRole(p)==='마무리'?'closer':'relief'];
  const pitchingInningsRequired = pitchingThresholds[0].innings;
  const pitchingMilestone=pitchingRole(p)==='선발'?{key:'wins' as const,required:pitchingThresholds[0].required,label:'승'}:pitchingRole(p)==='마무리'?{key:'saves' as const,required:pitchingThresholds[0].required,label:'세이브'}:{key:'holds' as const,required:pitchingThresholds[0].required,label:'홀드'};
  const pitchingMilestoneCount=records.games?.[pitchingMilestone.key]??0;
  const average=b.AB>0?b.H/b.AB:null;
  const battingMinimumMet = b.PA >= developmentalBattingPlateAppearancesRequired;
  const batting = developmentalBattingThresholds.some(rule=>b.PA>=rule.plateAppearances&&(b.HR>=rule.homeRuns||b.H>=rule.hits||average!==null&&average>=rule.average));
  const pitchingERA = pitch.outs>0?pitch.ER*27/pitch.outs:null;
  const pitching = pitch.BF>0&&pitchingThresholds.some(rule=>pitch.outs>=rule.innings*3&&pitchingERA!==null&&pitchingERA<=rule.era&&pitchingMilestoneCount>=rule.required);
  const allstar=year!==undefined&&!!p.professional?.allstarHistory?.some(row=>row.year===year&&row.level==='second');
  const selectionGrade=rosterGrade(selectionScore(p),true),rating=['S','A','B','C'].includes(selectionGrade);
  const warWins=proWarAssessment(p,warContext).equivalentWins,war=warWins>=1.5;
  const minimumSample = isPitcher(p.primaryRole) || battingMinimumMet || !!p.twoWay && pitching;
  const qualified = minimumSample && (allstar || rating || war || (p.twoWay ? batting || pitching : isPitcher(p.primaryRole) ? pitching : batting));
  return {qualified,minimumSample,battingPlateAppearancesRequired:developmentalBattingPlateAppearancesRequired,battingThresholds:developmentalBattingThresholds,allstar,rating,selectionGrade,war,warWins,batting,pitching,PA:b.PA,AB:b.AB,H:b.H,HR:b.HR,average,outs:pitch.outs,pitchingERA,pitchingThresholds,pitchingInningsRequired,pitchingMilestone,pitchingMilestoneCount};
}
export function reviewDevelopmentContract(s: GameState) {
  if(s.careerMode!=='pro'||(s.proWorld?!s.proWorld.seasonClosed:s.phase!=='ended'))return false;
  const p = getPlayer(s);
  if(s.proWorld){
    const candidates=s.players.filter(q=>q.proContract?.status==='developmental'&&q.professional?.employment==='active'&&q.teamId>=0);
    if(!candidates.length)return false;
    const warContext=createProWarContext(s);
    let notified=false;
    for(const q of candidates){if(!q.proContract||!developmentProgress(q,s.calendar.seasonYear,warContext).qualified)continue;
      q.proContract.status="regular";q.proContract.convertedDate=s.date;if(isDevelopmentalTeam(q.teamId))setProSquad(s,q,"third");if(q.id===s.playerId){if(s.postSchool?.pro)s.postSchool.pro.level=isFirstTeam(q.teamId)?"first":isSecondTeam(q.teamId)?"second":"third";if(s.proWorld.goal==="정식 선수 전환")s.proWorld.goal=inClub(q.teamId,POHANG_CLUB)?"프로 구단 영입 제안":"1군 승격";}const contract=q.professional?.contract;if(contract){contract.segments.push({from:s.date,salary:BASE_SALARY});contract.salary=Math.max(contract.salary,BASE_SALARY);}
      if(q.id===p.id){proNotice(s,`registered:${s.calendar.seasonYear}:${q.id}`,"정식 선수 전환!","정식 전환 요건을 충족하여 정식 선수로 전환되었습니다.","registered");notified=true;}
      proNews(s,`${q.name} · 2군 성과로 정식 선수 전환`,`${s.calendar.seasonYear}:registered:${q.id}`);
    }return notified;
  }
  if (s.careerMode !== "pro" || s.careerNotice || p.proContract?.status !== "developmental" || !developmentProgress(p,s.calendar.seasonYear).qualified) return false;
  p.proContract.status = "regular"; p.proContract.convertedDate = s.date;
  notice(s,"registered","정식 선수 전환!","정식 전환 요건을 충족하여 정식 선수로 전환되었습니다.");
  return true;
}
export function reviewProRoster(s: GameState) {
  if(s.proWorld)return reviewLeagueRegistrations(s);
  const info = s.postSchool?.pro;
  if (s.careerMode !== "pro" || !info || s.date < info.nextReviewDate) return false;
  info.nextReviewDate = addDays(s.date,14);
  const p = getPlayer(s), first = info.club, second = secondTeamOf(info.club);
  if (p.proContract?.status === "developmental") return false;
  const score = (other: Player) => roleScore(other,p.primaryRole) + clamp(other.recentZ,-2,2) * 2 - other.fatigue * .05;
  const eligible = (other: Player) => currentProPosition(other,p.position) && other.id !== p.id;
  let exchange: Player | undefined, reason = "";
  if (p.teamId === second) {
    const weakest = s.players.filter(other => other.teamId === first && eligible(other)).sort((a,b) => score(a)-score(b)||a.id.localeCompare(b.id))[0];
    const best = s.players.filter(other => other.teamId === second && eligible(other)).sort((a,b) => score(b)-score(a)||a.id.localeCompare(b.id))[0];
    if (!p.forcedRest && !(p.injury && s.date < p.injury.unavailableUntil) && (!best || score(p)>=score(best)) && weakest && score(p)>score(weakest)+1+firstTeamRetention(weakest,s.calendar.seasonYear).bonus) {
      exchange=weakest; reason="현재 능력과 최근 성적이 포지션 경쟁 선수를 앞서 1군 기회를 얻었습니다.";
    }
  } else {
    const best = s.players.filter(other => other.teamId === second && eligible(other) && !other.forcedRest && !(other.injury && s.date < other.injury.unavailableUntil)).sort((a,b) => score(b)-score(a)||a.id.localeCompare(b.id))[0];
    const longInjury = !!p.injury && p.injury.unavailableUntil >= addDays(s.date,14);
    if (best && (longInjury || !p.forcedRest&&score(best)>score(p)+3+firstTeamRetention(p,s.calendar.seasonYear).bonus)) {
      exchange=best;reason=longInjury?"장기 부상 회복을 위해 2군에서 몸을 만들기로 했습니다.":p.forcedRest?"컨디션 회복을 위해 2군에서 재정비합니다.":"최근 성적과 포지션 경쟁을 반영해 2군에서 다시 기회를 준비합니다.";
    }
  }
  if (!exchange) return false;
  const from:ProLevel = p.teamId===first?"first":"second",to:ProLevel=from==="first"?"second":"first",old=p.teamId;
  p.teamId=exchange.teamId;exchange.teamId=old;info.level=to;
  info.transactions.push({date:s.date,from,to,reason,exchangedPlayerId:exchange.id});
  notice(s,to==="first"?"promoted":"demoted",to==="first"?"1군 승격 통보":"2군 조정 통보",registrationChangeNotice([to==="first"?p:exchange],[to==="first"?exchange:p]));return true;
}
export function finishDevelopmentSeason(s: GameState) {
  if(s.careerMode==="pro"&&s.proWorld)return finishProfessionalDay(s);
  if (!s.careerMode || s.date < s.calendar.seasonEnd) return false;
  s.phase="ended";
  for(const competition of s.calendar.competitions)competition.championTeamId=careerLeagueTable(s.calendar,competition.id)[0]?.teamId??null;
  if (s.careerMode==="college") {
    const draftState = {...s,players:s.players.map(p=>({...p,grade:3}))};
    path(s).collegeDraft=draftPlayers(draftState);
    const chosen=path(s).collegeDraft!.find(p=>p.playerId===s.playerId);
    notice(s,"seasonComplete","대학 육성 시즌 종료",chosen?`${chosen.club}의 선택을 받았습니다. 입단을 결정하면 다음 해 프로 신인 시즌으로 이어집니다.`:"재도전 드래프트에서 지명받지 못했습니다. 입단 테스트나 다음 대학 육성 시즌을 선택할 수 있습니다.");
  } else {
    reviewDevelopmentContract(s);
    proNotice(s,`season:${s.calendar.seasonYear}`,"프로 신인 시즌을 마쳤습니다","1군·2군 출전 기록과 최종 순위를 확인하세요. 고교부터 이어온 연도별 기록은 개인 기록에 보관됩니다.","seasonComplete");
  }
  return true;
}
export const careerLabel = (p: Player) => p.careerMode==="pro" ? `${p.age ?? 19}세 · 프로` : p.careerMode==="college" ? `${p.age ?? 19}세 · 대학` : `고교 ${p.grade}학년`;
export function createProfessionalDemo(seed:string,name:string,position:Position) {
  const s=createGame(seed,name,position),p=getPlayer(s);p.grade=3;
  if(isPitcher(roleFor(position))){assignRole(p,roleFor(position));p.trainingPolicy=defaultPolicy(p.primaryRole);}
  delete p.evaluationHistory;delete p.evaluationAvailability;
  const main=isPitcher(p.primaryRole)?["velocity","control","movement"]:["contact","power","speed","defense"];
  for(const key of main)p.stats[key as keyof Player["stats"]]=76;
  for(const key of ["stamina","recovery","arm","bq"] as const)p.stats[key]=68;
  p.initialStats={...p.stats};p.talent={batting:10,pitching:10};p.reputation=reputationScore(p);
  s.date=s.calendar.draftDate;capturePlayerEvaluations(s,"draft",[p.id]);s.draft=draftPlayers(s);s.phase="ended";
  if(!s.draft.some(d=>d.playerId===p.id))throw new Error("샘플 선수의 지명 결과를 만들지 못했습니다.");
  return continueCareer(revealDraftResult(s),"join");
}
