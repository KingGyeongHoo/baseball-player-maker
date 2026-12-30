import type { ClubRecords, ProfessionalPlayer, ProWorld } from "./pro-types";
import type {EvaluationObservation,EvaluationSnapshot,EvaluationSystem,ReputationAssessment} from "./player-evaluation-types";
import type {ProAppearance,ProEventContext,ProEventResult,ProEventState} from "./pro-event-types";
export const statKeys = ["contact", "power", "speed", "defense", "velocity", "control", "movement", "stamina", "recovery", "arm", "bq"] as const;
export type Stat = typeof statKeys[number];
export type Stats = Record<Stat, number>;
export const ticketKeys = ["contact", "power", "speed", "defense", "velocity", "control", "movement", "physical"] as const;
export type Ticket = typeof ticketKeys[number];
export type Mode = "light" | "normal" | "hard" | "rest";
export type CareerMode = "college" | "pro";
export type ProLevel = "first" | "second";
export type ProSquad = ProLevel | "third" | "developmental";
export type Role = "코너 야수" | "센터라인" | "포수" | "선발" | "중간계투" | "마무리";
export type Position = "C" | "1B" | "2B" | "3B" | "SS" | "LF" | "CF" | "RF" | "DH" | "SP" | "RP" | "CP";
export type Hand = "R" | "L";
export type PlayerHands = {throws:Hand;bats:Hand|"B"};
export type Policy = {
  mode: Mode;
  tickets: Record<Ticket, number>;
  previousTraining?: {
    mode: Exclude<Mode, "rest">;
    tickets: Record<Ticket, number>;
  };
};
export type Stance = {
  batting: "down" | "level" | "up";
  pitching: "full" | "regular" | "command";
};
export type Batting = {
  SB?: number;
  CS?: number;
  PA: number;
  AB: number;
  H: number;
  "2B": number;
  "3B": number;
  HR: number;
  BB: number;
  SO: number;
  R: number;
  RBI: number;
};
export type Pitching = {
  pitches?:number;
  BF: number;
  outs: number;
  H: number;
  BB: number;
  SO: number;
  HR: number;
  R: number;
  ER: number;
};
export type RecordLine = {
  fielding?: {version:1;chances:number;plays:number;expectedPlays:number;outs:Partial<Record<Position,number>>};
  batting: Batting;
  pitching: Pitching;
  games?: Partial<Record<"batting"|"pitching"|"wins"|"losses"|"holds"|"saves",number>>;
};
export type Injury = {
  severity: import('./injury-rules').InjuryGrade;
  episodeId?:string;
  effects?:Partial<Stats>;
  startDate: string;
  unavailableUntil: string;
  originalPenalty: number;
  penaltyRemaining: number;
  penaltyRecoverDays: number;
};
export type Player = {
  proMaintenance?: import('./pro-maintenance').ProMaintenanceHistory;
  schoolAwards?: import('./school-awards').SchoolAward[];
  id: string;
  name: string;
  throws?: Hand;
  bats?: Hand|"B";
  teamId: number;
  grade: number;
  jerseyNumber?: number;
  /** 잔류군·육성선수로 100번대를 다는 동안 기억해 두는 1·2군 번호 */
  mainJerseyNumber?: number;
  jerseyKind?: "school" | "pro";
  freshmanReserve?: boolean;
  evaluationHistory?: EvaluationObservation[];
  evaluationAvailability?: {year:number;from:string;days:number;availableDays:number;injuredDays:number;firstDays:number;lastDate:string};
  age?: number;
  careerMode?: CareerMode;
  seasonByLevel?: Record<ProLevel, RecordLine>;
  primaryRole: Role;
  preferredRole: Role;
  position: Position;
  eligiblePositions: Position[];
  twoWay?: { pitchingPosition: Position; battingPosition: Position; nextAssignment: "pitching" | "batting"; reputationBonus: number };
  transferAdaptation?: { schoolId: number; weeksRemaining: number };
  proContract?: { status: "developmental" | "regular"; joinedDate: string; convertedDate?: string };
  professional?: ProfessionalPlayer;
  military?: PlayerMilitary;
  offseasonShop?: import('./offseason-shop').OffseasonShop;
  seasonPostseason?: RecordLine;
  seasonFarmPostseason?:RecordLine;
  seasonSpring?:RecordLine;
  seasonByClub?: Record<string,ClubRecords>;
  stats: Stats;
  initialStats: Stats;
  talent: {
    batting: number;
    pitching: number;
  };
  talentExposure: {
    batting: number;
    pitching: number;
  };
  fatigue: number;
  // 활동별(투구·야수) 경기 피로. 공통 피로(fatigue)와 별도로 쌓인다
  gameFatigue?: import("./activity-fatigue").GameFatigue;
  forcedRest: boolean;
  injury: Injury | null;
  injuryHistory?:import('./injury-system').InjuryEpisode[];
  injuryWorkload?:import('./injury-system').InjuryWorkload;
  injuryRetirement?:{episodeId:string;date:string;reason:string;handled:boolean};
  trainingPolicy: Policy;
  stance: Stance;
  seasonStats: RecordLine;
  /** 실제 프로 선수·역대 선수와 이름이 같아 받은 보너스(lib/sim/namesakes.ts) */
  namesake?: Namesake;
  career: {
    year: number;
    grade: number;
    records: RecordLine;
    stats?: Stats;
    schoolId?: number;
    schoolName?: string;
    careerMode?: CareerMode;
    age?: number;
    byLevel?: Record<ProLevel, RecordLine>;
    postseason?:RecordLine;
    farmPostseason?:RecordLine;
    spring?:RecordLine;
    byClub?:Record<string,ClubRecords>;
  }[];
  recentAppearances: import("./recent-records").RecentRecord[];
  reputation: number | null;
  performanceReputation?: number | null;
  reputationEvaluation?: ReputationAssessment;
  reputationBonus?: number;
  recentZ: number;
  lastPitched: string | null;
  roleOffer: Role | null;
  offerCandidate: Role | null;
  offerWeeks: number;
  offerCooldown: number;
};
export type Namesake = {
  /** 현역 / 현역 최고 / 역대 */
  kind: "active" | "star" | "legend";
  own: boolean;
  samePosition: boolean;
  /** 지금까지 적용한 능력치 배수 */
  multiplier: number;
  /** 구단 보너스를 받을 수 있는 구단 */
  clubs: number[];
  joinedClub?: number;
};
export type Team = {
  schoolPrestige?: number;
  id: number;
  name: string;
  shortName: string;
  wins: number;
  losses: number;
  draws: number;
};
export type Game = {
  finalEventOpened?:boolean;
  finalFocus?:{playerId:string;field:'pitching'|'batting';effect:MatchEffect};
  national?:{stage:string;group:number;knockout:boolean;youth:boolean;carried?:boolean;eventOpened?:boolean};
  proAppearances?:Record<string,ProAppearance>;
  proAppearanceComplete?:boolean;
  proPreparationChecked?:boolean;
  proPreparedLineup?:{field:string[];order:string[];starter:string;pitchers:string[]}[];
  evaluationEnvironment?: {version:1;date:string;teams:{teamId:number;batting:number;pitching:number;defense:number;arm:number}[];playerTeams?:Record<string,number>};
  id: string;
  date: string;
  homeTeamId: number;
  awayTeamId: number;
  competitionId: string;
  rulesetId: string;
  status: "scheduled" | "inProgress" | "completed" | "forfeit";
  score: [number, number];
  innings: [number[], number[]];
  lineup: string[][];
  boxScore: Record<string, RecordLine>;
  forfeitTeamId?: number;
  round?: number;
  advancingTeamId?: number;
  evaluationPlayers?:string[];
  tiebreaker?:boolean;
  exhibition?:"allstar"|"spring";
};
export type Competition = {
  id: string;
  name: string;
  kind: "league" | "tournament";
  startDate: string;
  endDate: string;
  entryRule: string;
  participantTeamIds: number[];
  initialized: boolean;
  round: number;
  roundDates: string[];
  byes: number[];
  championTeamId: number | null;
  tiebreaks?:LeagueTiebreak[];
  /** 2군 리그 지구(북부·남부). 순위는 지구별로 따로 계산한다 */
  divisions?:CompetitionDivision[];
};
export type CompetitionDivision={id:'north'|'south';name:string;teamIds:number[]};
/** 병역 상태(docs/military-and-farm-only-teams.md 6장) */
export type PlayerMilitary={
  status:'pending'|'serving'|'done'|'exempt';
  kind?:'sangmu'|'active';       // 복무 형태
  cohort?:number;                  // 기수
  enlist?:string; discharge?:string;
  club?:number;                    // 원소속 구단
  level?:ProSquad;                 // 입대 전 등록 군
  exemptReason?:string;
  /** 이번 신청 기간의 지원. drafted=지원자가 모자라 몰수패 방지용으로 선발, forced=연기 기한을 넘겨 강제 현역 */
  application?:{cohort:number;date:string;choice:'sangmu'|'active'|'defer';result?:'accepted'|'rejected'|'pending'|'withdrawn';drafted?:true;forced?:true};
  /** 합격(또는 현역 확정) 후 입대를 기다리는 기수 */
  next?:{cohort:number;kind:'sangmu'|'active';enlist:string;discharge:string};
  /** 상무 불합격 횟수 */
  rejections?:number;
  /** 1월 입대 현역이 7월에 전역하면 그해 시즌이 끝날 때까지 경기에 나가지 않는다 */
  restUntil?:string;
  /** 병역 비리 강제 은퇴(은퇴 예우 박탈) */
  scandal?:{date:string;year:number};
  /** 미계약 무소속 NPC가 연기 기한을 넘겨 한 번 받은 6개월 연기(다음 신청 기간까지) */
  unattachedDeferral?:{window:string;date:string};
  history?:{cohort:number;kind:'sangmu'|'active';enlist:string;discharge:string;club:number}[];
};
export type LeagueTiebreak={key:string;group:number;teams:number[];ordered:number[];next:number;low:number;high:number;gameCount:number;gameId?:string;done:boolean};
export type Calendar = {
  proSeriesVersion?:1;
  proFarmScheduleVersion?:1;
  proSpringScheduleVersion?:1;
  proAllstarScheduleVersion?:1;
  seasonYear: number;
  sourceKind: "reference" | "fictional";
  sourceUrl: string;
  referenceYear: number;
  competitions: Competition[];
  trainingDays: string[];
  events: Game[];
  draftDate: string;
  seasonEnd: string;
};
export type DraftPick = {
  position?:Position;
  playerId: string;
  playerName: string;
  teamName: string;
  club: string;
  overall: number;
  round: number;
  slot: number;
  role: Role;
  score: number;
  ability: number;
  abilityRank: number;
  reputation: number;
  talent: number;
  fit: number;
  components: { reputation: number; talent: number; fit: number;injury?:number;awards?:number };
  scoutingReport?: ScoutingReport;
};
export type ScoutingReport = {
  evaluation?: EvaluationSnapshot;
  evaluationParameters?:Record<string,number>;
  version:1;year:number;source:"draft"|"archive"|"evaluation";summary:string;
  tools:{stat:Stat;title:string;description:string;value:number;rank?:number;poolSize?:number}[];
  reasons:{title:string;description:string}[];development:string;
  statsSnapshot?:Stats;recordsSnapshot?:RecordLine;clubNeed?:number;
};
export type FatigueDay = {
  date: string;
  start: number;
  training: number;
  game: number;
  recovered: number;
  peak: number;
  end: number;
  events?: number;
};
export type FatigueReport = {
  training: number;
  game: number;
  recovered: number;
  peak: number;
  days: FatigueDay[];
  events?: number;
};
export type Report = {
  from: string;
  to: string;
  growth: Stats;
  fatigueBefore: number;
  fatigueAfter: number;
  fatigue?: FatigueReport;
  games: string[];
  messages: string[];
  records: RecordLine;
  reputationBefore: number | null;
  reputationAfter: number | null;
  processingMs?: number;
};
export type MatchEffect = { hit?: number; hr?: number; bb?: number; k?: number };
export type EventRewardWeeks = 1 | 3 | 4 | 6 | 8 | 12;
export type CareerEventBranch = {
  selectionBonus?: number;
  steal?: number;
  weight: number; message: string; stats?: Partial<Stats>; weeks?: Partial<Record<Stat, EventRewardWeeks>>;
  reputation?: number; fatigue?: number; injury?: { severity: Injury["severity"]; days: number };
  role?: Role; match?: MatchEffect;
  recoveryPercent?: { min: number; max: number };
  fatigueRange?: { min: number; max: number };
  skipTraining?: boolean;
  proRoleTrial?:Position;
  proAutoTransition?:true;
  proChanceRequest?:boolean;
  proTrialDecision?:"accept"|"keep";
  proResultId?:string;
  proTwoWayAction?:"start"|"defer"|"pitching"|"batting";
  proCallUp?:"accept"|"decline";
  nationalField?:'pitching'|'batting';
  opportunity?: { action: "twoWay" | "transfer"; teamId?: number };
};
export type TransferOffer = { teamId: number; name: string; strength: number; competition: number; kind: "strong" | "playingTime"; twoWay: boolean };
export type PendingTransfer = { offerId: string; fromTeamId: number; toTeamId: number; effectiveDate: string; kind: TransferOffer["kind"] };
export type CareerOpportunityState = {
  rng: number; qualifiedWeeks: number; lastCountedWeek?: number; twoWayOfferedGrades: number[];
  transferRollYears: number[]; transferOffered: boolean; pendingTransfer?: PendingTransfer;
};
export type EventOpportunity = { definitionId: string; date: string; field?:'pitching'|'batting'; competitionId?: string; gameId?: string; targetRole?: Role; story?:import("./event-stories").EventStory };
export type EventScene = {
  running?: boolean;
  gameId: string; inning: number; battingSide: number; outs: number; bases: (string | null)[];
  score: number[]; batting: boolean; batterName: string; pitcherName: string;
  batterId?:string;pitcherId?:string;
};
export type CareerEvent = {
  finalGameId?:string;
  finalField?:'pitching'|'batting';
  nationalContext?:{kind:import("./national-teams").NationalKind;year:number;phase:"preparation"|"match"|"result";gameId?:string};
  /** 병역 신청 기간 선택(military.ts militaryWindowEvent). forced=입영 연기 마감(만 29세 10월) */
  military?:{window:string;cohort:number;forced?:true};
  story?:import("./event-stories").EventStory;
  proEvent?:ProEventContext;
  id: string;
  rewardVersion?: number;
  definitionId: string;
  kind: "training" | "person" | "tournament" | "game" | "special";
  date: string;
  title: string;
  description: string;
  choices: { id: string; label: string; outcomes: CareerEventBranch[] }[];
  competitionId?: string; targetRole?: Role; scene?: EventScene;
  twoWayProposal?: { pitchingPosition: Position; battingPosition: Position };
  transferOffers?: TransferOffer[];
  /** 내가 요청한 트레이드의 수락/거절 대기(구단 번호, 교환 상대, 이적 후 소속) */
  tradeOffer?: { from: number; to: number; partnerId: string; squad: ProSquad };
};
export type CareerEventOutcome = {
  selectionBonus?: number;
  steal?: number;
  choiceId?:string;
  story?:import("./event-stories").EventStory;
  proEvent?:ProEventResult;
  id: string; kind: CareerEvent["kind"]; title: string; date: string; choice: string;
  stats: Partial<Stats>; reputation: number; fatigue: number;
  definitionId: string; message: string; awakened: Stat[];
  injury?: Injury; positionChange?: { from: Position; to: Position }; match?: MatchEffect; scene?: EventScene;
  twoWay?: { pitchingPosition: Position; battingPosition: Position };
  transfer?: { from: string; to: string; effectiveDate: string; status: "scheduled" | "joined" };
};
export type WeekProgress = {
  remainingDays: number; beforeStats: Stats; report: Report & { fatigue: FatigueReport };
  policy: Policy; stance: Stance; opportunity: EventOpportunity | null;
  twoWayQualified?: boolean; adaptationTrained?: boolean;
  fatigueRecoveryStats?: [string,number][];
  day?: {
    phase: "beforeGames" | "games" | "players" | "finish";
    fatigue: FatigueDay; recovery: [string, number][]; active: string[]; appearances: string[];
    gameIds: string[]; gameIndex: number; playerIndex: number;
    gameStartFatigue?: number; gameStartEventFatigue?: number;
    skipPlayerTraining?: boolean;
  };
};
export type MatchProgress = {
  proPitchWorkload?:import('./pro-pitching-fatigue').ProPitchWorkload;
  fieldingVersion?:1;
  scoring?: {stints:{id:string;side:number;starter:boolean;lead:number;runners:number;exitLead?:number;blown:boolean}[];winner?:string;loser?:string};
  proStarts?:Record<string,ProAppearance>;
  gameId: string; sides: { field: string[]; order: string[]; starter: string; pitchers: string[] }[];
  original: { id: string; fatigue: number; lastPitched: string | null }[];
  pitchers: string[]; usedPitchers: string[][]; battingIndex: number[]; pitchOuts: number[];
  recentEvents: { playerId: string; record: import("./recent-records").RecentRecord }[]; defense: number[]; arm: number[];
  inning: number; battingSide: number; outs: number; pa: number; runs: number;
  bases: ({ playerId: string; pitcherId: string } | null)[]; ready: boolean; eventFatigue: number;
  stealPending?: boolean;
  /** 현재 반이닝의 RE24 집계용 타석 기록(1~8회 정규시즌만) */
  runTrail?: import("./run-expectancy").RunTrailEntry[];
};
export type GameState = {
  schoolAwardSeasons?: import('./school-awards').SchoolAwardSeason[];
  /** 은퇴·미지명·졸업으로 선수단에서 빠진 선수의 연도별 기록(선수 ID → 접은 문자열, lib/record-archive.ts) */
  departedRecords?:Record<string,string>;
  savedRetiredNumbers?:{saveId:string;club:number;number:number;playerId:string;playerName:string}[];
  proClubNamesVersion?:1|2;
  proEvents?:ProEventState;
  evaluationSystem?:EvaluationSystem;
  schemaVersion: number;
  balanceVersion: string;
  seed: string;
  rngStates: Record<"generation" | "training" | "match" | "injury" | "draft" | "events", number>;
  date: string;
  phase: "weekStart" | "ended";
  playerId: string;
  teams: Team[];
  players: Player[];
  calendar: Calendar;
  records: RecordLine;
  pendingEvents: {
    type: "roleOffer" | "draft";
    date: string;
    playerId: string;
  }[];
  week: number;
  report: Report | null;
  history: {
    week: number;
    ovr: number;
    ovrScale?: 100;
    fatigue: number;
  }[];
  draftEvaluatedAt?:string;
  draft: DraftPick[];
  injuryDays: number;
  careerEvent?: CareerEvent | null;
  careerEventHistory?: CareerEventOutcome[];
  lastCareerEventWeek?: number;
  nationalTeams?:import("./national-teams").NationalSelection[];
  eventLedger?: { recent: string[]; centerGrades: number[]; nationalGrades: number[]; competitions: string[]; games: string[] };
  weekProgress?: WeekProgress; matchProgress?: MatchProgress;
  matchEffect?: MatchEffect & { gameId: string; batterId: string; pitcherId: string };
  stealEffect?: { gameId: string; runnerId: string; adjustment: number };
  careerOpportunities?: CareerOpportunityState;
  trainingFocus?: { rng: number; rolledWeek: number };
  careerMode?: CareerMode;
  draftOutcome?: { revealed: boolean; offer: DevelopmentalOffer | null; rejected?: boolean };
  careerNotice?: { id: string; date: string; kind: "entry" | "promoted" | "demoted" | "tryoutFailed" | "seasonComplete" | "registered" | "pro"; title: string; message: string; registrationChanges?:import("../pro-registration-notice").RegistrationChangeSet; code?:string;stoveReport?:import("./stove-report").StoveReport;militaryIntake?:import("./military").MungyeongIntake;award?:{year:number;title:string;bonus:number;before?:number;after:number;applied?:number};individualTitles?:{year:number;level:ProLevel;field:"batting"|"pitching"} };
  noticeQueue?: NonNullable<GameState["careerNotice"]>[];
  proWorld?:ProWorld;
  pendingEventOutcome?:CareerEventOutcome;
  postSchool?: {
    graduationYear: number; graduationSchool: string; collegeYears: number;
    collegeDraft?: DraftPick[];
    tryouts: { year: number; score: number; chance: number; success: boolean }[];
    pro?: {
      club: number; rookieYear: number; level: ProSquad; nextReviewDate: string;
      entry: "draft" | "tryout" | "collegeDraft" | "developmental" | "direct" | "pohang"; debutDate?: string;
      firstTeamWeeks: number; secondTeamWeeks: number;
      transactions: { date: string; from: ProSquad; to: ProSquad; reason: string; exchangedPlayerId: string }[];
    };
  };
};
export type DevelopmentalOffer = { club: string; reason: "nearCutoff" | "topSkill"; scoreGap: number | null; stat?: Stat; rank?: number };
