import type { Competition, DraftPick, Game, Player, Position, RecordLine, Stats, Role, ProSquad } from "./types";
import type {ProRoleTrial} from "./pro-event-types";
import type {LeagueStanding} from "./league-standings";
import type {AllstarSelection,ProAllstarSeason} from "./pro-allstar-types";

export type ProStage = "camp" | "regular" | "postseason" | "summary" | "offseason" | "retired";
export type FaTerms={plan:"starter"|"money"|"contender"|"security"|"rebuild"|"continuity";title:string;description:string;position:Position;startingLevel:ProSquad;starterGuaranteed?:boolean;recentRecord?:{seasons:number;rank:number;winPercentage:number}};
// FA 계약금(서명 시 지급)과 시즌별 최대 옵션
export type FaPackage={signingBonus:number;optionPerSeason:number};
export type SalaryContract = { id:string; club:number; startYear:number; endYear:number; salary:number; segments:{from:string;salary:number}[]; source:"rookie"|"renewal"|"fa"|"released";faTerms?:FaTerms;faPackage?:FaPackage };
export type AgingProfile={version:1;physical:number;peakStart:number;declineStart:number;loss:Partial<Stats>};
// 영구결번 업적 점수(해당 구단 소속 때의 1군 시즌 MVP·골든글러브·개인 타이틀·국가대표·KS 우승·KS MVP + 커리어 통산 기록)
export type RetiredNumberAchievementEntry={kind:'mvp'|'goldGlove'|'title'|'milestone'|'national'|'championship'|'seriesMvp';year?:number;label:string};
// requiredPoints: 현재 구단 WAR로 들어갈 수 있는 가장 낮은 단계의 필요 점수(WAR 부족이면 null)
export type RetiredNumberAchievement={mvp:number;goldGloves:number;titles:number;milestones:number;nationals:number;championships:number;seriesMvps:number;points:number;requiredPoints:number|null;met:boolean;entries:RetiredNumberAchievementEntry[]};
export type RetirementHonorProgress={club?:number;cumulative:number|null;clubScore:number;clubWar:number;seasons:number;consecutive:number;longest:number;tradeException:boolean;debutClubSeasons:number;achievement?:RetiredNumberAchievement};
export type ProfessionalPlayer = {
  farmVacancyPosition?:Position;
  /** 부상으로 잔류군(3군) 재활 중. 회복하면 원래 있던 군(from) 대신 그날 경쟁 상황에 따라 1군 또는 2군으로 바로 복귀한다 */
  injuryRehab?:{from:ProSquad;date:string};
  eventSelectionBonus?: number;
  retirementHonorStatus?:{rulesVersion?:2|3|4|5|6;year:number;debutSeasons:number;ceremony:boolean;tour:boolean;retiredNumber:boolean;progress?:RetirementHonorProgress};
  careerHonorBonuses?:{year:number;points:number}[];
  awardBonuses?:{year:number;category:"mvp"|"goldGlove"|"rookie"|"wildcardMvp"|"semiMvp"|"playoffMvp"|"finalMvp";points:number;level?:"second";seriesId?:string}[];
  nationalBonus?:number;
  wildcardDeclines?:{year:number;kind:'apbc'|'olympics'}[];
  allstarBonus?:number;allstarHistory?:AllstarSelection[];
  assessments?:ProSeasonAssessment[];
  lastSquad?:ProSquad;
  assessmentUsage?:{year:number;activeDays:number;lowerDays:number;upperDays:number;firstDays?:number;lastDate?:string};
  honorUsage?:{year:number;lastDate?:string;firstDaysByClub:Record<string,number>;injuryDaysByClub?:Record<string,number>};
  honorInjuryLeave?:{club:number;from:string};
  nonRenewal?:{year:number;kind:"reserve"|"limited-appearances"|"post-rookie-evaluation"|"second-team"|"low-evaluation";reason:string;club:number};
  developmentalRetry?:{year:number;deadlineYear:number;club:number};
  rookieYear:number; firstClub:number; entry:string; employment:"active"|"freeAgent"|"retired";
  contract:SalaryContract|null; agingOffset:number; agingProfile?:AgingProfile; agedYear:number; ageChanges?:Partial<Stats>;
  faDays:number; faEligible:boolean; registration:{year:number;days:number;lastDate?:string};
  faSeasons?:number[];faHistorySeeded?:true;lastFaTerm?:{start:number;end:number};
  lastAppearance?:string; lastRegistration?:string; lastEvaluation?:string; requestAfter?:string; tradeRequestAfter?:string; positionRequestYear?:number;
  /** 구단이 먼저 꺼내는 보직·포지션 변경 제안을 받지 않는다(훈련 센터 설정) */
  refuseRoleOffers?:true;
  /** 수락/거절을 기다리는 1군 콜업 제안(내 선수만) */
  callUpOffer?:{date:string;club:number;downId?:string;reason:string;rehab?:true};
  /** 콜업을 거절한 뒤 다시 콜업되지 않는 마지막 날의 다음 날 */
  callUpDeclinedUntil?:string;
  managedUntil?:string; roleTrial?:ProRoleTrial; unattachedYears:number;
  /** 리그가 만들어지기 전에 이미 은퇴 기준에 미치지 못한 연속 시즌 수(처음부터 있던 노장만) */
  priorLowSeasons?:number;
  requestedEvaluationUntil?:string;
  twoWayReview?:{positions:{pitchingPosition:Position;battingPosition:Position};qualifiedDays:number;belowDays:number;lastDate?:string;nextProposalDate?:string};
  twoWayHistory?:{date:string;action:string;positions:{pitchingPosition:Position;battingPosition:Position};reason:string}[];
  entryReputation:number; proBonus:number; earnings:number; highestSalary:number; peak:Stats;
  firsts:{debut?:string;debutClub?:number;start?:string;hit?:string;homeRun?:string;strikeout?:string};
  movements:{date:string;from:number|null;to:number|null;kind:string;reason:string;registration?:'developmental'|'regular';squad?:ProSquad;requestedTrade?:true;exchange?:{id:string;name:string;position:Position}}[];
  salaries:{year:number;club:number;amount:number;salary:number}[];
  guarantees?:{year:number;club:number;amount:number}[];
  bonuses?:{year:number;club:number;contractId:string;kind:"signing"|"option";amount:number;registration?:boolean;performance?:boolean}[];
  service:{club:number;from:number;to:number}[];
};
export type ClubRecords = {first:RecordLine;second:RecordLine;postseason:RecordLine;farmPostseason?:RecordLine};
export type ProAward = {year:number;kind:string;playerId:string;playerName:string;club:number;value:number;category?:"goldGlove"|"mvp"|"rookie"|"seriesMvp";series?:ProSeries['stage'];seriesId?:string;level?:"first"|"second";position?:Position|"P";field?:"pitching"|"batting";records?:RecordLine};
export type Standing = LeagueStanding;
export type ProIndividualAward={level:"first"|"second";field:"batting"|"pitching";metric:string;label:string;value:number;format?:"rate"|"decimal"|"innings"|"percent";winners:{playerId:string;playerName:string;club:number}[]};
export type ProSeasonArchive = {year:number;endDate?:string;standings:Standing[];farmStandings:Standing[];champion:number|null;farmChampion?:number|null;farmPostseason?:ProFarmPostseason;farmDivisions?:{id:'north'|'south';name:string;standings:Standing[]}[];awards:ProAward[];draft:DraftPick[];allstar?:ProAllstarSeason;awardsCeremony?:{version:1;scheduledAt:string;presentedAt?:string;celebrationsQueued?:true;individualTitlesQueued?:true};individualAwards?:ProIndividualAward[];rookieRulesVersion?:1|2;postseasonPlaces?:{gold?:number;silver?:number;bronze?:number};leaders?:ArchivedLeaderBoard[];retirees?:SeasonRetiree[]};
// 시즌 결산 시점의 개인 순위 TOP 10 스냅샷(은퇴 선수가 정리돼도 지난 순위를 보존)
// 그 시즌을 끝으로 은퇴한 선수(은퇴 NPC는 다음 시즌에 명단에서 지워지므로 요약만 보관한다)
export type SeasonRetiree={playerId:string;name:string;age:number;position:import("./types").Position;club:number;proYears:number;reason:string};
export type ArchivedLeaderBoard={level:"first"|"second";field:"batting"|"pitching";metric:string;rows:{playerId:string;playerName:string;club:number;value:number}[]};
export type ProSeries = {id:string;stage:"wildcard"|"semi"|"playoff"|"final";clubs:[number,number];wins:[number,number];target:number;game:number;lastDate:string;winner?:number;mvp?:ProAward;rosters:Record<string,string[]>;excluded:string[];drawHomes?:number[];processedGame?:number};
export type ContractOffer = {id:string;club:number;year:number;years:number;salary:number;salaryBeforeMinimum?:number;role:string;kind:"renewal"|"fa"|"released";faRetention?:boolean;faTerms?:FaTerms;faPackage?:FaPackage;startingLevel?:ProSquad;lastChance?:true;negotiated:boolean;final:boolean;competition:string[];registration?:"developmental";/** 포항 웨일즈 관련 제안: scout=프로 구단 영입 제안, renewal=포항 재계약, join=포항 입단 */pohang?:"scout"|"renewal"|"join";assessment?:{current:number|null;cumulative:number|null;score:number}};
// achievementPoints는 업적 점수 기준(2026-12-11) 이후 지정된 영구결번에만 있다
export type RetiredNumberCriteria={clubWar:number;awardBonus:number;seasons:number;achievementPoints?:number};
export type RetiredNumber={club:number;number:number;playerId:string;playerName:string;date:string;score:number;grade?:string;criteria?:RetiredNumberCriteria};
export type RetirementHonor={club:number;playerId:string;playerName:string;date:string;score:number|null;grade:string;seasons:number;consecutive:number;debutClubSeasons?:number;ceremony:boolean;tour:boolean};
/** format 'final-v1': 북부 1위와 남부 1위의 단판 결승. seeds는 [북부 1위, 남부 1위] */
export type ProFarmPostseason={format?:'final-v1';seeds:number[];series:ProSeries[];champion?:number};
export type ProPostseason={format?:"kbo-v1";rosterVersion?:1;seeds:number[];series:ProSeries[];champion?:number};
export type ProWorld = {
  /** 이번 시즌 RE24 집계(WAR 타격 가중치) */
  runExpectancy?:import("./run-expectancy").RunExpectancyBook;
  retiredInjuries?:Record<string,{name:string;history:import('./injury-system').InjuryEpisode[];retirement?:Player['injuryRetirement']}>;
  careerHonorRulesVersion?:1|2|3|4|5|6|7;
  offseasonContinuation?:'national'|'market'|'wait'|'nextSeason';
  departedStoveMoves?:import('./stove-report').StoveMove[];
  resumeCampAfterAwards?:true;
  tradeActivity?:{year:number;regular:number;winter:number;lastReview?:string};
  stove?:{version:1;year:number;openedAt:string;closesAt:string;nextUpdate:string;round:number;closed:boolean;movedIds:string[];reported?:true};
  allstar?:ProAllstarSeason;
  version:1; contractRulesVersion?:1|2|3|4|5|6|7|8|9; year:number; stage:ProStage; regularEnd:string; seasonClosed:boolean;
  clubs:{id:number;direction:"contend"|"balanced"|"rebuild";budget:number;deadMoney:Record<string,number>;nextReview?:string;closerId?:string;starterReviews?:{year:number;done:("opening"|"midseason")[]}}[];
  seasons:ProSeasonArchive[]; archive:Player[]; retiredRecords?:Record<string,RecordLine>; news:{id:string;date:string;text:string}[];
  postseason?:ProPostseason;
  farmPostseason?:ProFarmPostseason;
  postseasonExpansion?:{year:number;clubs:number[];calledUp:string[]};
  openingRosterDate?:string;
  replacedPostseason?:{year:number;date:string;postseason:ProPostseason;games:Game[];competitions:Competition[];records:{playerId:string;records:RecordLine;byClub:Record<string,RecordLine>}[]};
  market?:{year:number;kind:"renewal"|"fa"|"released";round:number;offers:ContractOffer[];settled:boolean;requestedRelease?:boolean;retentionOnly?:true};
  retiredNumbers?:RetiredNumber[];
  retirementHonors?:RetirementHonor[];
  goal:string; longGoal:string; customGoal?:string; campShown?:number; midseasonShown?:number;
  retired?:{date:string;reason:string;forfeited:number;summary:string};
  pendingRetirement?:{year:number;reason:string};
  monthly?:{month:string;text:string}; lastMonthly?:string; draftedYears:number[];
  squadsVersion?:1|2;
  /** 1이면 12팀(북부·남부) 2군 리그와 2군 전용 구단(포항·문경)이 있다. 기존 세이브는 다음 시즌 개막 때 1로 바뀐다 */
  farmLeagueVersion?:1;
  /** 2군 전용 구단 포항 웨일즈의 예산·잔여 연봉 부담. clubs에는 1군이 있는 10개 구단만 둔다 */
  farmClub?:{id:10;budget:number;deadMoney:Record<string,number>;scouting?:{year:number;offers:ContractOffer[]};log?:PohangYearLog[]};
  rookieCandidates?:Player[];
  /** 1이면 병역 제도가 켜져 있다(선수마다 병역 상태가 있다). 2군 리그 확대 뒤 첫 병역 일정 처리 때 정한다 */
  militaryVersion?:1;
  military?:import('./military').MilitaryWorld;
};

/** 포항 웨일즈 비시즌 기록(year = 다음 시즌) */
export type PohangYearLog={year:number;joined:{freeAgent:number;undrafted:number;veteran:number;draft:number};proSignings:{playerId:string;name:string;club:number;level:'first'|'second'}[];draftIn:string[];draftOut:string[];released:number;retired:number};
export type ProWarLine={batting:number;pitching:number;fielding:number;positional:number;
  /** v4: 도루·도루실패(wSB), 리그·대체 선수 보정(야수). v3 이전 기록에는 없다 */
  baserunning?:number;adjustment?:number;pa:number;outs:number;bf:number;fieldingChances:number;fieldingOuts:number};
export type ProWarAssessment={version:1|2|3|4;score:number;equivalentWins:number;first:ProWarLine;second:ProWarLine};
export type ProSeasonEvaluation={version:1;regular:number;postseason:number;national:number;honors:number;score:number;injury?:import('./injury-system').InjurySeasonAdjustment};
export type ProSeasonAssessment={
  noAppearances?:true;
  seasonRank?:ProSeasonRank;
  clubAwardCounts?:Record<'first'|'second',number>;
  seasonEvaluation?:ProSeasonEvaluation;
  honorRegistration?:{seasonDays:number;firstDaysByClub:Record<string,number>;injuryDaysByClub?:Record<string,number>};
  clubGamesShortage?:boolean;
  /** 현역 복무가 걸친 시즌(입대~전역 연도). 누적 평가·은퇴 예우 누적 WAR에서 뺀다 */
  militaryService?:true;
  war?:ProWarAssessment;
  firstWarByClub?:Record<string,number>;
  // 있으면 firstWarByClub이 실제 시즌 WAR이고, 없으면 구원 3배가 이미 반영된 구버전 값이다.
  firstPitchingWarByClub?:Record<string,number>;
  salary?:number|null;
  year:number;date:string;score:number|null;grade:string;cumulative:number|null;cumulativeGrade:string;
  ability:number;role:Role;squad:ProSquad|null;developmental:boolean;reserveSeason:boolean;firstTeam?:boolean;secondOnly?:boolean;firstGames?:number|null;
  source:"season-end"|"reconstructed";
};
export type ProSeasonRank={version:1|2;year:number;role:'batter'|'starter'|'bullpen'|'reliever'|'closer';level:'first'|'second';war:number;rank:number;total:number;grade:'S'|'A'|'B'|'C'|'D'|'E'|'F';basis?:'retained-records'};
