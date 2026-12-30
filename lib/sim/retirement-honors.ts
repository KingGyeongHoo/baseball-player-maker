import {careerRegistrationRatio,clubAwardLevel,isBullpenSeason,meetsCareerRegistration,playerCareerEvaluation} from './pro-career-evaluation';
import {proTeamName} from './club-names';
import {buildCareerHonorBonusIndex,careerHonorBonusYears} from './career-honor-bonus';
import {levelWarValue,proWarRules} from './pro-war';
import {individualTitleFromKind,individualTitleName} from './pro-individual-titles';
import type {ProfessionalPlayer,ProSeasonAssessment,RetiredNumberAchievement,RetiredNumberAchievementEntry,RetirementHonorProgress} from './pro-types';
import type {GameState,Player,RecordLine} from './types';
import {isFarmOnlyClub,isFirstTeam,isLowerTeam,teamClub} from './team-ids';
import {militaryChampionshipExcluded} from './military-rules';

export const retirementHonorRules={rookieSeasons:3,rookieWarThreshold:3,registrationRatio:careerRegistrationRatio,ceremonyTotal:10,ceremonyConsecutive:7,tourTotal:13,tourConsecutive:10,debutCeremony:20,debutTour:23,debutTradeGrace:2,numberConsecutive:10,numberAfterTrade:13,
  // 영구결번은 선수 생활의 절반 이상을 그 구단에 몸담아야 한다. 통산 기록도 절반 이상을 그 구단에서 쌓아야 업적으로 센다(2026-12-30 사용자 지정)
  numberCareerShare:.5,milestoneClubShare:.5,numberWar:40,numberScore:50,
  // 은퇴 시 무소속이어도 마지막 소속 구단 기준으로 예우: 은퇴식은 무소속 2시즌, 은퇴 투어는 1시즌까지
  ceremonyUnattached:2,tourUnattached:1,
  // 은퇴식·은퇴 투어 단계(2026-12-11 사용자 지정): 마지막 구단 WAR과 업적 점수. 하나만 충족하면 된다(시즌 수 조건은 별도)
  ceremonyTiers:[{war:30,points:0},{war:20,points:3}],tourTiers:[{war:40,points:0},{war:30,points:5}],
  // 영구결번 단계(2026-12-11 사용자 지정): 구단 WAR이 높을수록 필요한 업적 점수가 낮다. 하나만 충족하면 된다
  numberTiers:[{war:80,points:7},{war:65,points:10},{war:50,points:15}],
  // 업적 점수: 해당 구단 소속 때의 1군 시즌 MVP·골든글러브·개인 타이틀, 그리고 커리어 1군 통산 기록 1개당
  // 국가대표(성인)·한국시리즈 우승·한국시리즈 MVP는 1회당 0.1점(2026-12-11 사용자 지정, 구단 최우수 선수는 제외)
  achievementPoints:{mvp:3,goldGlove:1,title:1,milestone:3,national:.1,championship:.1,seriesMvp:.1},
  // 통산 기록은 게임 기록 규모(타격 기록이 KBO보다 많이 쌓임)에 맞춘 값이다
  milestones:{homeRuns:600,hits:3000,wins:200,saves:250,strikeouts:2500,winsWithSaves:{wins:100,saves:150}}} as const;
export function validHonorDays(value:Record<string,number>,maximum:number){
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([club,days])=>/^(?:[0-9]|1[01])$/.test(club)&&Number.isInteger(days)&&days>=0&&days<=maximum)&&Object.values(value).reduce((sum,n)=>sum+n,0)<=maximum;
}
export function validHonorRegistration(value:{seasonDays:number;firstDaysByClub:Record<string,number>;injuryDaysByClub?:Record<string,number>}){
  return Number.isInteger(value.seasonDays)&&value.seasonDays>=0&&value.seasonDays<=366&&validHonorDays(value.firstDaysByClub,value.seasonDays)&&validHonorDays(value.injuryDaysByClub??{},value.seasonDays)
    &&[...Object.values(value.firstDaysByClub),...Object.values(value.injuryDaysByClub??{})].reduce((sum,n)=>sum+n,0)<=value.seasonDays;
}
export function regularSeasonDays(s:GameState){
  const season=s.calendar.competitions.find(row=>row.id==='pro-first');
  return season?Math.max(0,Math.round((Date.parse(season.endDate)-Date.parse(season.startDate))/86400000)+1):0;
}
export function markHonorInjuryLeave(s:GameState,p:Player,targetTeam:number){
  if(p.professional&&isFirstTeam(p.teamId)&&isLowerTeam(targetTeam)&&teamClub(targetTeam)===p.teamId&&p.injury&&s.date<p.injury.unavailableUntil)p.professional.honorInjuryLeave={club:p.teamId,from:s.date};
}
export function recordHonorRegistration(s:GameState,p:Player){
  const pro=p.professional,season=s.calendar.competitions.find(row=>row.id==='pro-first');
  if(!pro||!season||s.date<season.startDate||s.date>season.endDate||pro.employment!=='active'||p.teamId<0)return;
  if(pro.honorUsage?.year!==s.calendar.seasonYear)pro.honorUsage={year:s.calendar.seasonYear,firstDaysByClub:{}};
  const usage=pro.honorUsage!;if(usage.lastDate===s.date)return;usage.lastDate=s.date;
  if(pro.honorInjuryLeave&&(!p.injury||s.date>=p.injury.unavailableUntil||isFirstTeam(p.teamId)||teamClub(p.teamId)!==pro.honorInjuryLeave.club))delete pro.honorInjuryLeave;
  if(isFirstTeam(p.teamId))usage.firstDaysByClub[p.teamId]=(usage.firstDaysByClub[p.teamId]??0)+1;
  else if(pro.honorInjuryLeave){const days=usage.injuryDaysByClub??={};days[pro.honorInjuryLeave.club]=(days[pro.honorInjuryLeave.club]??0)+1;}
}

function recordedClubWar(p:Player,row:ProSeasonAssessment,club:number){
  // 현역 복무가 걸친 시즌은 은퇴 예우 누적 WAR에 넣지 않는다
  if(row.militaryService)return 0;
  if(row.firstWarByClub){
    const war=row.firstWarByClub[club]??0,pitching=row.firstPitchingWarByClub?.[club];
    // 실제 값으로 저장된 시즌만 누적 합산 시 구원 투구 WAR을 3배로 환산한다.
    return pitching!==undefined&&isBullpenSeason(row)?war+pitching*(proWarRules.relieverWinScale-1):war;
  }
  if(!row.war)return 0;
  const history=p.career.find(record=>record.careerMode==='pro'&&record.year===row.year);
  const registration=Object.entries(row.honorRegistration?.firstDaysByClub??{}).filter(([,days])=>days>0).map(([id])=>Number(id));
  const stints=p.professional!.service.filter(stint=>stint.from<=row.year&&row.year<=stint.to).map(stint=>stint.club);
  const recordedClub=registration.length===1?registration[0]:history?.schoolId!==undefined&&history.schoolId>=0?teamClub(history.schoolId):undefined;
  const possibleClubs=new Set([...registration,...stints,...(recordedClub===undefined?[]:[recordedClub])]);
  // The season-level WAR in old saves cannot be split after a midseason trade.
  const inSeasonTrade=p.professional!.movements.some(move=>move.from!==null&&move.to!==null&&move.from!==move.to&&move.date.startsWith(`${row.year}-`)&&move.date.slice(5,7)>='03'&&move.date.slice(5,7)<='10');
  if(possibleClubs.size!==1||!possibleClubs.has(club)||inSeasonTrade)return 0;
  return levelWarValue(row.war.first,['불펜','중간계투','마무리'].includes(row.role)||['bullpen','reliever','closer'].includes(row.seasonRank?.role??''));
}

// 프로에서 구단에 소속된 시즌 가운데 해당 구단에 몸담은 시즌의 비율. 무소속 시즌은 빼고, 군 복무는 원소속 구단으로 센다.
// 시즌 중 이적한 해는 두 구단 모두 몸담은 시즌으로 본다.
export function clubCareerShare(pro:ProfessionalPlayer,club:number,lastYear:number){
  const all=new Set<number>(),here=new Set<number>();
  for(const stint of pro.service)for(let year=stint.from;year<=Math.min(stint.to,lastYear);year++){all.add(year);if(stint.club===club)here.add(year);}
  return all.size?here.size/all.size:0;
}
function meetsRetiredNumberService(pro:ProfessionalPlayer,club:number,years:number[],lastYear:number){
  const {numberConsecutive,numberAfterTrade,numberCareerShare}=retirementHonorRules;
  if(years.length<numberConsecutive||clubCareerShare(pro,club,lastYear)<numberCareerShare)return false;
  const consecutive=pro.service.some(stint=>stint.club===club&&years.filter(year=>year>=stint.from&&year<=stint.to).length>=numberConsecutive);
  if(consecutive)return true;
  if(years.length<numberAfterTrade)return false;

  return clubTradeException(pro,club,years);
}
function clubTradeException(pro:ProfessionalPlayer,club:number,years:number[]){
  const departures=pro.movements.filter(move=>{
    const year=Number(move.date.slice(0,4));
    return move.from===club&&move.to!==club&&year>=years[0]&&year<years.at(-1)!;
  });
  // A departure can link separate stints only when the club traded the player away.
  return departures.length>0&&departures.every(move=>move.kind==='트레이드'&&move.to!==null&&!move.requestedTrade);
}

function retiredNumberCriteria(s:GameState,p:Player,rows:ProSeasonAssessment[],club:number,seasons:number){
  const clubWar=rows.reduce((sum,row)=>sum+recordedClubWar(p,row,club),0);
  const awardBonus=[...careerHonorBonusYears(buildCareerHonorBonusIndex(s,true),p.id,club,s.calendar.seasonYear).values()].reduce((sum,n)=>sum+n,0);
  return {clubWar,awardBonus,seasons};
}

type MilestoneTotals={homeRuns:number;hits:number;wins:number;saves:number;strikeouts:number};
const addMilestones=(sum:MilestoneTotals,r?:RecordLine):MilestoneTotals=>r?{homeRuns:sum.homeRuns+(r.batting.HR??0),hits:sum.hits+(r.batting.H??0),wins:sum.wins+(r.games?.wins??0),saves:sum.saves+(r.games?.saves??0),strikeouts:sum.strikeouts+(r.pitching.SO??0)}:sum;
// 커리어 1군 정규시즌 통산 기록과 그중 해당 구단에서 쌓은 몫(보관된 프로 시즌 + 아직 보관되지 않은 이번 시즌).
// 구단별 기록이 없는 시즌은 그해 마지막 소속 구단의 기록으로 본다.
const careerFirstTotals=(p:Player,year:number,club:number)=>{
  const rows=p.career.filter(row=>row.careerMode==='pro'&&row.year<=year&&row.byLevel).map(row=>({year:row.year,first:row.byLevel!.first,byClub:row.byClub,teamId:row.schoolId}));
  if(p.seasonByLevel&&!p.career.some(row=>row.careerMode==='pro'&&row.year===year))rows.push({year,first:p.seasonByLevel.first,byClub:p.seasonByClub,teamId:p.teamId});
  const none:MilestoneTotals={homeRuns:0,hits:0,wins:0,saves:0,strikeouts:0};
  return rows.reduce(({total,own},row)=>{
    const split=row.byClub&&Object.keys(row.byClub).length?row.byClub:undefined;
    const last=row.teamId!==undefined&&row.teamId>=0?teamClub(row.teamId):p.professional?.service.findLast(stint=>stint.from<=row.year&&stint.to>=row.year)?.club;
    return {total:addMilestones(total,row.first),own:addMilestones(own,split?split[String(club)]?.first:last===club?row.first:undefined)};
  },{total:none,own:none});
};
const MILESTONE_LABELS={homeRuns:'홈런',hits:'안타',wins:'승',saves:'세이브',strikeouts:'탈삼진'} as const;
// 통산 기록은 커리어 전체로 달성하되, 절반 이상을 해당 구단에서 쌓았을 때만 그 구단의 업적으로 센다
const careerMilestones=(p:Player,year:number,club:number):RetiredNumberAchievementEntry[]=>{
  const {total,own}=careerFirstTotals(p,year,club),rules=retirementHonorRules.milestones,combo=rules.winsWithSaves;
  const mostlyHere=(here:number,all:number)=>here>=all*retirementHonorRules.milestoneClubShare;
  const single=(Object.keys(MILESTONE_LABELS) as (keyof typeof MILESTONE_LABELS)[]).filter(key=>total[key]>=rules[key]&&mostlyHere(own[key],total[key]))
    .map(key=>({kind:'milestone' as const,label:`통산 ${total[key].toLocaleString('ko-KR')}${MILESTONE_LABELS[key]}`}));
  const both=total.wins>=combo.wins&&total.saves>=combo.saves&&mostlyHere(own.wins+own.saves,total.wins+total.saves)?[{kind:'milestone' as const,label:`통산 ${total.wins}승 · ${total.saves}세이브`}]:[];
  return [...single,...both];
};
// 구단 WAR로 들어갈 수 있는 가장 낮은 단계의 필요 업적 점수(어느 단계에도 못 들면 null)
// 구단 WAR과 업적 점수가 단계 중 하나를 채웠는지
export const meetsHonorTier=(tiers:readonly {war:number;points:number}[],clubWar:number,points:number)=>tiers.some(tier=>clubWar+1e-9>=tier.war&&points+1e-9>=tier.points);
export const requiredAchievementPoints=(clubWar:number)=>
  retirementHonorRules.numberTiers.filter(tier=>clubWar+1e-9>=tier.war).reduce<number|null>((need,tier)=>need===null?tier.points:Math.min(need,tier.points),null);

// 해당 구단 소속 때의 1군 수상·대표 선발·우승과 커리어 통산 기록으로 영구결번 업적 점수를 계산한다
function retiredNumberAchievement(s:GameState,p:Player,club:number,clubWar:number):RetiredNumberAchievement{
  const pro=p.professional!,inClub=(year:number)=>pro.service.some(stint=>stint.club===club&&stint.from<=year&&year<=stint.to);
  const entries:RetiredNumberAchievementEntry[]=[],titles=new Set<string>();
  for(const season of s.proWorld?.seasons??[]){
    if(season.year>s.calendar.seasonYear)continue;
    if(season.champion===club&&inClub(season.year)&&!militaryChampionshipExcluded(p,season.year))entries.push({kind:'championship',year:season.year,label:'한국시리즈 우승'});
    const addTitle=(title:string)=>{const key=`${season.year}:${title}`;if(titles.has(key))return;titles.add(key);entries.push({kind:'title',year:season.year,label:title});};
    for(const row of season.individualAwards??[]){const title=individualTitleName(row);if(row.level==='first'&&title&&row.winners.some(winner=>winner.playerId===p.id&&winner.club===club))addTitle(title);}
    for(const award of season.awards){
      if(award.playerId!==p.id||award.club!==club||award.level==='second')continue;
      // 구단 자체 시상(최우수 선수)은 업적 점수에 넣지 않는다
      if(clubAwardLevel(award.kind))continue;
      if(award.category==='seriesMvp'){if(award.series==='final')entries.push({kind:'seriesMvp',year:season.year,label:'한국시리즈 MVP'});continue;}
      if(award.category==='mvp'||award.kind==='시즌 MVP'){entries.push({kind:'mvp',year:season.year,label:'시즌 MVP'});continue;}
      if(award.category==='goldGlove'||award.kind.startsWith('골든글러브')){entries.push({kind:'goldGlove',year:season.year,label:award.kind});continue;}
      const title=individualTitleFromKind(award.kind);if(title)addTitle(title);
    }
  }
  // 성인 국가대표 선발(청소년 제외). 명단에 구단 번호가 없으면 팀 이름으로 소속 구단을 찾는다
  for(const entry of s.nationalTeams??[]){
    if(entry.kind==='youth'||entry.year>s.calendar.seasonYear)continue;
    const member=entry.roster.find(row=>row.id===p.id);if(!member)continue;
    const team=(member.team??'').replace(/ (?:1군|2군|잔류군\(3군\)|육성선수)$/,'');
    const memberClub=member.club??Array.from({length:10},(_,id)=>id).find(id=>proTeamName(id)===team);
    if(memberClub===club)entries.push({kind:'national',year:entry.year,label:`${NATIONAL_LABELS[entry.kind]} 국가대표`});
  }
  entries.push(...careerMilestones(p,s.calendar.seasonYear,club));
  const count=(kind:RetiredNumberAchievementEntry['kind'])=>entries.filter(row=>row.kind===kind).length;
  const value=retirementHonorRules.achievementPoints;
  // 0.1점 항목이 있으므로 10배 정수로 더한 뒤 되돌린다(부동소수 오차 방지)
  const points=Math.round(entries.reduce((sum,row)=>sum+value[row.kind]*10,0))/10;
  const requiredPoints=requiredAchievementPoints(clubWar);
  return {mvp:count('mvp'),goldGloves:count('goldGlove'),titles:count('title'),milestones:count('milestone'),nationals:count('national'),championships:count('championship'),seriesMvps:count('seriesMvp'),
    points,requiredPoints,met:requiredPoints!==null&&points+1e-9>=requiredPoints,entries};
}
const NATIONAL_LABELS={wbc:'WBC',olympics:'올림픽',premier12:'프리미어12',apbc:'APBC',youth:'청소년'} as const;

function debutClubSeasons(s:GameState,p:Player,pro:ProfessionalPlayer,club:number){
  const debut=pro.firsts.debut;
  if(!debut)return 0;
  // 데뷔 구단에서 방출된 뒤 무소속으로 은퇴하는 경우 그 방출 시점까지를 원클럽 기간으로 본다
  const finalRelease=pro.employment==='freeAgent'?pro.movements.findLast(move=>move.from!==move.to&&move.kind!=='은퇴'):undefined;
  const released=finalRelease?.from===club&&finalRelease.to===null?finalRelease:undefined;
  const firstYear=Number(debut.slice(0,4)),lastYear=Math.min(s.calendar.seasonYear-Number(!s.proWorld?.seasonClosed),released?Math.max(...pro.service.filter(stint=>stint.club===club).map(stint=>stint.to)):Infinity);
  if(!Number.isInteger(firstYear)||lastYear-firstYear+1<retirementHonorRules.debutCeremony)return 0;

  const debutAppearance=s.calendar.events.find(game=>game.date===debut&&game.competitionId==='pro-first'&&game.proAppearances?.[p.id])?.proAppearances?.[p.id];
  const debutMove=pro.movements.findLast(move=>move.date<=debut&&move.from!==move.to);
  const debutStints=new Set(pro.service.filter(stint=>stint.from<=firstYear&&stint.to>=firstYear).map(stint=>stint.club));
  const debutClub=pro.firsts.debutClub??debutAppearance?.teamId??(debutMove?debutMove.to:debutStints.size===1?[...debutStints][0]:undefined);
  if(debutClub!==club)return 0;

  let departed:string|undefined;
  const absences:{from:string;until:string}[]=[];
  for(const move of pro.movements){
    if(move===released)break;
    if(move.date<debut||move.date>s.date||move.from===move.to||move.kind==='은퇴')continue;
    if(move.from===club){
      if(move.kind!=='트레이드'||move.to===null||move.requestedTrade)return 0;
      departed=move.date;
    }else if(move.to===club&&departed){
      absences.push({from:departed,until:move.date});
      departed=undefined;
    }
  }
  if(departed)return 0;
  const competition=s.calendar.competitions.find(row=>row.id==='pro-first');
  const seasonStart=competition?.startDate.slice(4)??'-03-01',seasonEnd=competition?.endDate.slice(4)??'-10-31';
  let grace=0;
  for(let year=firstYear+1;year<=lastYear;year++){
    const away=absences.some(({from,until})=>from<=`${year}${seasonEnd}`&&until>`${year}${seasonStart}`);
    if(away){if(++grace>retirementHonorRules.debutTradeGrace)return 0;}
    else if(!pro.service.some(stint=>stint.club===club&&stint.from<=year&&stint.to>=year))return 0;
  }
  return lastYear-firstYear+1;
}

export function retirementEligibility(s:GameState,p:Player,withProgress=false){
  const pro=p.professional,activeClub=pro?.employment==='active'&&p.teamId>=0?(pro.contract?.club??teamClub(p.teamId)):undefined;
  // 무소속이면 마지막 소속 구단 기준(무소속 시즌 수 제한). 영구결번은 해당 구단 소속으로 은퇴해야 한다
  const unattached=pro?.employment==='freeAgent'?pro.unattachedYears:0;
  const lastClub=pro?.employment==='freeAgent'&&unattached<=retirementHonorRules.ceremonyUnattached?[...pro.service].sort((a,b)=>a.to-b.to||a.from-b.from).at(-1)?.club:undefined;
  const club=activeClub??lastClub,tourAllowed=unattached<=retirementHonorRules.tourUnattached;
  const rows=(pro?.assessments??[]).filter(row=>row.year<=s.calendar.seasonYear);
  const evaluation=playerCareerEvaluation(p,s.calendar.seasonYear,s,true).first,score=evaluation.score,grade=evaluation.grade;
  const clubs=new Set<number>();if(pro){if(pro.firstClub>=0)clubs.add(pro.firstClub);for(const row of pro.service)clubs.add(row.club);if(pro.contract)clubs.add(pro.contract.club);for(const row of pro.movements){if(row.from!==null)clubs.add(row.from);if(row.to!==null)clubs.add(row.to);}}
  const years=club===undefined?[]:[...new Set(rows.filter(row=>
    row.year>=(pro?.rookieYear??Infinity)&&meetsCareerRegistration(row.honorRegistration,club)&&
    (row.year>=(pro?.rookieYear??Infinity)+retirementHonorRules.rookieSeasons||
      !!row.war&&levelWarValue(row.war.first,isBullpenSeason(row))>retirementHonorRules.rookieWarThreshold)
  ).map(row=>row.year))].sort((a,b)=>a-b);
  const stint=pro?.service.findLast(row=>row.club===club&&row.from<=s.calendar.seasonYear);
  // Continuity belongs to the club stint. Uncredited seasons add nothing and never reset it.
  const consecutive=stint?years.filter(year=>year>=stint.from&&year<=stint.to).length:0;
  const cumulative=evaluation.cumulativeWar;
  const seasons=years.length,oneClub=club!==undefined&&clubs.size===1&&clubs.has(club);
  const serviceQualified=activeClub!==undefined&&!!pro&&meetsRetiredNumberService(pro,activeClub,years,s.calendar.seasonYear);
  // 은퇴식·은퇴 투어·영구결번 모두 마지막 구단의 WAR과 업적 점수로 판정한다
  const baseCriteria=club!==undefined&&pro?retiredNumberCriteria(s,p,rows,club,seasons):undefined;
  const achievement=club!==undefined&&baseCriteria?retiredNumberAchievement(s,p,club,baseCriteria.clubWar):undefined;
  const clubCriteria=baseCriteria&&achievement?{...baseCriteria,achievementPoints:achievement.points}:baseCriteria;
  const criteria=serviceQualified?clubCriteria:undefined;
  const debutSeasons=club===undefined||!pro?0:debutClubSeasons(s,p,pro,club);
  const progress:RetirementHonorProgress|undefined=withProgress?{club,cumulative,clubScore:(clubCriteria?.clubWar??0)+(clubCriteria?.awardBonus??0),clubWar:clubCriteria?.clubWar??0,seasons,consecutive,
    longest:Math.max(0,...(pro?.service??[]).filter(row=>row.club===club).map(row=>years.filter(year=>year>=row.from&&year<=row.to).length)),
    tradeException:club!==undefined&&!!pro&&clubTradeException(pro,club,years),debutClubSeasons:debutSeasons,...(achievement?{achievement}:{})}:undefined;
  // 2군 전용 구단(포항·문경)은 은퇴식·은퇴 투어·영구결번이 없다.
  // 병역 비리 강제 은퇴는 은퇴식·은퇴 투어·영구결번 자격을 모두 잃는다
  const farmOnly=club!==undefined&&isFarmOnlyClub(club)||!!p.military?.scandal;
  return {club,score,grade,seasons,consecutive,oneClub,criteria,debutSeasons,
    ...(progress?{progress}:{}),
    ceremony:!farmOnly&&(debutSeasons>=retirementHonorRules.debutCeremony||club!==undefined&&meetsHonorTier(retirementHonorRules.ceremonyTiers,clubCriteria?.clubWar??0,achievement?.points??0)&&(seasons>=retirementHonorRules.ceremonyTotal||consecutive>=retirementHonorRules.ceremonyConsecutive)),
    tour:!farmOnly&&tourAllowed&&(debutSeasons>=retirementHonorRules.debutTour||club!==undefined&&meetsHonorTier(retirementHonorRules.tourTiers,clubCriteria?.clubWar??0,achievement?.points??0)&&(seasons>=retirementHonorRules.tourTotal||consecutive>=retirementHonorRules.tourConsecutive)),
    retiredNumber:!farmOnly&&!!criteria&&!!achievement?.met};
}
