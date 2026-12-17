import {rawSeasonWar,proWarRules,emptyProWarAssessment,createProWarContext,proWarAssessment,firstTeamClubWar,type ProWarContext} from './pro-war';
import {refreshCareerEvaluation} from './pro-career-evaluation';
import {seasonEvaluation} from './pro-season-evaluation';
import {seasonRankGrade} from './pro-season-ranking';
import {rosterGrade} from '../roster-grades';
import type {GameState,Player} from './types';
import type {ProSeasonAssessment,ProWarAssessment} from './pro-types';

const PRO_WAR_VERSION=4;

/** 리그 전체 기록이 남아 있는 시즌: 현재 시즌과, 은퇴 선수 합계(retiredRecords)가 보관된 최근 시즌 */
export const recalculableWarYear=(s:GameState,year:number)=>year===s.calendar.seasonYear
  ||["first","second"].some(level=>s.proWorld?.retiredRecords?.[`${year}:${level}`]!==undefined);

/** 저장된 시즌 기록으로 그 해 WAR을 현재(v4, FanGraphs 방식) 공식으로 다시 계산한다. 리그 기록이 온전하지 않거나 선수 기록이 없으면 undefined */
function recalculatedWar(s:GameState,p:Player,row:ProSeasonAssessment,context:()=>ProWarContext){
  // 더 오래된 시즌은 은퇴 선수 기록이 빠져 남은(대체로 잘한) 선수만으로 리그 평균이 잡히므로 다시 계산하지 않는다
  if(!recalculableWarYear(s,row.year))return;
  const current=row.year===s.calendar.seasonYear;
  const career=current?undefined:p.career.find(r=>r.year===row.year&&r.careerMode==='pro');
  const levels=current?p.seasonByLevel:career?.byLevel;
  if(!levels)return;
  const starter=row.role?row.role==='선발':undefined;
  const season={...p,seasonByLevel:levels,seasonByClub:current?p.seasonByClub:career?.byClub};
  const c=context();
  return {war:proWarAssessment(season,c,starter),club:firstTeamClubWar(season,c,starter)};
}

// 예전 공식(v1~v3)으로 저장된 시즌 WAR을 실제 기록에서 다시 계산하고, 바뀐 시즌의 역할별 순위를 다시 매긴다.
// 기록은 그대로 두고 평가만 바꾼다. 리그 기록이 온전하지 않은 오래된 시즌은 기존 값을 v4 형식으로만 옮긴다.
export function upgradeRawSeasonWar(s:GameState){
  const changedYears=new Set<number>(),contexts=new Map<number,ProWarContext>();
  let touched=false;
  const contextFor=(year:number)=>{let c=contexts.get(year);if(!c){c=createProWarContext(s,year);contexts.set(year,c);}return c;};
  for(const p of s.players)for(const row of p.professional?.assessments??[]){
    if(!row.war||row.war.version===PRO_WAR_VERSION)continue;
    const rated=row.score!==null;
    let war:ProWarAssessment;
    if(row.noAppearances)war=emptyProWarAssessment();
    else{
      const fresh=recalculatedWar(s,p,row,()=>contextFor(row.year));
      if(fresh){
        war=fresh.war;
        if(row.firstWarByClub){row.firstWarByClub=fresh.club.total;row.firstPitchingWarByClub=fresh.club.pitching;}
      }else{
        const legacy=(line:ProWarAssessment['first'])=>({...line,baserunning:line.baserunning??0,adjustment:line.adjustment??0});
        const first=legacy(row.war.first),second=legacy(row.war.second),wins=rawSeasonWar({...row.war,first,second});
        war={version:PRO_WAR_VERSION,first,second,equivalentWins:wins,score:Math.max(0,Math.min(100,proWarRules.scoreAtZero+proWarRules.scorePerWin*wins))};
      }
    }
    const changed=Math.abs(war.equivalentWins-row.war.equivalentWins)>1e-9;
    touched=true;
    row.war=war;
    row.seasonEvaluation=seasonEvaluation(row.war,row.seasonEvaluation?.injury);if(rated)row.score=row.seasonEvaluation.score;
    row.grade=row.noAppearances?'F':row.seasonRank?.grade??rosterGrade(row.score,true);
    if(row.seasonRank)row.seasonRank.war=war.equivalentWins;
    if(changed)changedYears.add(row.year);
  }
  // 형식만 v4로 옮긴 시즌도 저장은 바뀌었으므로 true를 돌려준다
  if(!changedYears.size)return touched;
  const pools=new Map<string,ProSeasonAssessment[]>();
  for(const p of s.players)for(const row of p.professional?.assessments??[]){
    if(!changedYears.has(row.year))continue;
    if(row.noAppearances){row.grade='F';delete row.seasonRank;continue;}
    const rank=row.seasonRank;if(!rank)continue;
    const role=['reliever','closer'].includes(rank.role)?'bullpen':rank.role;
    const key=`${row.year}:${rank.level}:${role}`,pool=pools.get(key)??[];
    pool.push(row);pools.set(key,pool);
  }
  for(const rows of pools.values()){
    const incomplete=rows.some(row=>row.seasonRank!.total>rows.length||row.seasonRank!.basis==='retained-records');
    rows.sort((a,b)=>b.seasonRank!.war-a.seasonRank!.war);let rank=1;
    rows.forEach((row,index)=>{
      if(index&&Math.abs(row.seasonRank!.war-rows[index-1].seasonRank!.war)>1e-7)rank=index+1;
      row.seasonRank={...row.seasonRank!,version:2,rank,total:rows.length,grade:seasonRankGrade(rank,rows.length),...(incomplete?{basis:'retained-records' as const}:{})};
      row.grade=row.seasonRank.grade;
    });
  }
  for(const p of s.players)refreshCareerEvaluation(p);
  return true;
}
