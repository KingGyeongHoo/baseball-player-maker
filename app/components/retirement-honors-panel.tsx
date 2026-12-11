import {getPlayer} from '../../lib/sim/engine';
import {displayedHonorStatus} from '../../lib/sim/retirement-honor-status';
import {clubName} from '../../lib/sim/pro-world';
import type {GameState} from '../../lib/sim/types';

// 0.1점 항목의 부동소수 오차를 없앤 점수 표기
const pointText=(value:number)=>Number(value.toFixed(1)).toLocaleString('ko-KR');

// 은퇴식·은퇴 투어·영구결번 메달(충족하면 금색)과 마지막 구단 기준 누적 성적·개인 수상·소속 연수만 보여준다
export function RetirementHonorsPanel({state}:{state:GameState}){
  const player=getPlayer(state),status=displayedHonorStatus(state,player);
  if(!status||status.debutSeasons<10||!state.proWorld)return null;
  const retired=player.professional?.employment==='retired';
  const honor=state.proWorld.retirementHonors?.find(row=>row.playerId===player.id);
  const number=state.proWorld.retiredNumbers?.find(row=>row.playerId===player.id);
  const progress=status.progress;
  const medals=[
    {title:'은퇴식',met:retired?!!honor?.ceremony:status.ceremony},
    {title:'은퇴 투어',met:retired?!!honor?.tour:status.tour},
    {title:'영구결번',met:retired?!!number:status.retiredNumber},
  ];
  // 판정에 쓰는 세 값: 마지막 구단 WAR(누적 성적), 업적 점수(개인 수상), 구단 인정 시즌(소속 연수)
  const points=progress?.achievement?.points;
  return <section className="panel career-retirement-honors" aria-label="은퇴 예우">
    <div className="panel-heading"><h2>은퇴 예우</h2><span className="small muted">{status.year}시즌 종료 기준{progress?.club!==undefined?` · ${clubName(state,progress.club)}`:''}</span></div>
    <ul className="retirement-medal-row">{medals.map(medal=><li key={medal.title}><span className={`retirement-honor-badge ${medal.met?'honor-qualified':'honor-pending'}`} aria-label={`${medal.title} ${medal.met?'기준 충족':'기준 미충족'}`}><span className="retirement-medal-face">{medal.title}</span></span></li>)}</ul>
    <dl className="retirement-honor-summary">
      <div><dt>누적 성적</dt><dd>{progress?pointText(progress.clubWar):'—'}</dd></div>
      <div><dt>개인 수상</dt><dd>{points===undefined?'—':pointText(points)}</dd></div>
      <div><dt>소속 연수</dt><dd>{progress?progress.seasons:'—'}</dd></div>
    </dl>
  </section>;
}
