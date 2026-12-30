import {emptyRecord} from './sim/engine';
import {positionPlayerWar,proWarAssessment,type ProWarContext} from './sim/pro-war';
import type {PlayerSeason} from './player-records';
import type {Player} from './sim/types';
import type {ProWarLine} from './sim/pro-types';

export function playerSeasonWar(player:Player,season:PlayerSeason,scope:string,club='all',context?:ProWarContext){
  if(season.careerMode!=='pro'||scope==='highSchool')return null;
  if(season.archivedWar){
    const lines=(scope==='all'?['first','second']:[scope]).flatMap(key=>season.archivedWar![key]??[]);
    return {batting:lines.reduce((n,line)=>n+line.batting,0),pitching:lines.reduce((n,line)=>n+line.pitching,0)};
  }
  const regular=['all','first','second'].includes(scope);
  const frozen=club==='all'&&regular?player.professional?.assessments?.find(r=>r.year===season.year)?.war:undefined;
  const split=regular?season.byLevel:undefined;
  const second=scope==='second'||scope==='farmPostseason';
  const calculated=frozen??proWarAssessment({...player,seasonByLevel:split??{
    first:second?emptyRecord():season.records,second:second?season.records:emptyRecord(),
  }},context);
  const lines=scope==='all'?[calculated.first,calculated.second]:[second?calculated.second:calculated.first];
  const sum=(fn:(line:ProWarLine)=>number)=>lines.reduce((total,line)=>total+fn(line),0);
  // 시즌 표시·리더보드는 실제 WAR만 쓴다. 구원 3배는 누적 커리어 평가 전용이다.
  return {batting:sum(positionPlayerWar),pitching:sum(r=>r.pitching)};
}
