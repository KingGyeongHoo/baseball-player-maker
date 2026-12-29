import {syncClubAwardCounts} from './pro-career-evaluation';
import {goldGloveAwards,seasonMvpAward} from "./pro-evaluation";
import {individualAwards} from "./pro-individual-awards";
import {proNotice} from "./pro-world";
import {syncAwardBonuses} from './pro-award-bonuses';
import {backfillSeasonHonors} from './pro-historical-awards';
import type {GameState} from "./types";
import {refreshSeasonEvaluations} from './pro-season-evaluation';

export const awardsDate=(year:number)=>`${year}-12-06`;
export function pendingSeasonAwards(s:GameState){
  const w=s.proWorld,season=w?.seasons.find(row=>row.year===w.year);
  return !!w?.seasonClosed&&!!season&&!season.awardsCeremony?.presentedAt&&s.date<=`${w.year}-12-31`;
}
export const seasonEndActionLabel=(s:GameState)=>pendingSeasonAwards(s)?'골든글러브 시상식':'스토브리그';
// 개인 수상 축하 모달은 띄우지 않는다. 수상은 시즌 어워드와 커리어에 남고, 예전 저장에 남은 축하 알림은 건너뛴다
export const isRemovedAwardCelebration=(notice:GameState['careerNotice'])=>!!notice?.award;

export function ensureAwardsCeremony(s:GameState){
  const w=s.proWorld,season=w?.seasons.find(row=>row.year===w.year);
  if(!w?.seasonClosed||!season||s.date>`${w.year}-12-31`)return;
  backfillSeasonHonors(s);
  season.individualAwards??=individualAwards(s);
  if(!season.awardsCeremony?.presentedAt&&!season.awards.some(row=>row.category==='mvp'&&row.level==='second')){
    const mvp=seasonMvpAward(s,'second',season.individualAwards);if(mvp)season.awards.push(mvp);
  }
  if(season.awardsCeremony)return;
  // An ongoing legacy winter still has its season records. Preserve announced
  // MVPs and add only the new positional awards, never reroll past trophies.
  if(!season.awards.some(row=>row.category==="goldGlove"))season.awards.push(...goldGloveAwards(s));
  for(const row of season.awards)if(row.kind==="시즌 MVP"){
    row.category="mvp";
    const p=s.players.find(p=>p.id===row.playerId);if(p&&!row.records){row.records=structuredClone(p.seasonByLevel!.first);row.field=p.seasonByLevel!.first.pitching.outs>0&&p.seasonByLevel!.first.batting.PA===0?"pitching":"batting";}
  }
  if(season.awards.length||season.individualAwards?.length)season.awardsCeremony={version:1,scheduledAt:awardsDate(season.year)};
}
export function presentAwardsCeremony(s:GameState,seasonFarewell=false){
  ensureAwardsCeremony(s);const season=s.proWorld?.seasons.find(row=>row.year===s.proWorld!.year),ceremony=season?.awardsCeremony;
  if(!season||!ceremony||ceremony.presentedAt)return false;
  if(seasonFarewell&&s.date<ceremony.scheduledAt)s.date=ceremony.scheduledAt;
  if(s.date<ceremony.scheduledAt)return false;
  ceremony.presentedAt=s.date;
  syncAwardBonuses(s);
  syncClubAwardCounts(s);
  refreshSeasonEvaluations(s,season.year);
  proNotice(s,`awards:${season.year}`,`${season.year} 골든글러브 시상식`,"포지션별 골든글러브 수상자를 발표합니다.");
  return true;
}
