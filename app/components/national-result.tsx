import {nationalRules,type NationalSelection} from '../../lib/sim/national-teams';
import {nationalPodium,nationalResultAwards} from '../../lib/sim/national-result';
import type {GameState,Position} from '../../lib/sim/types';
import {nationalTeamResult} from './national-honors';

const slotLabels:Record<Position,string>={SP:'선발',RP:'중계',CP:'마무리',C:'포수','1B':'1루수','2B':'2루수','3B':'3루수',SS:'유격수',LF:'좌익수',CF:'중견수',RF:'우익수',DH:'지명타자'};
const KOREA=0;

export default function NationalResult({state,entry}:{state:GameState;entry:NationalSelection}){
  const t=entry.tournament,podium=nationalPodium(entry);
  if(!t||!podium)return <p className="empty-note">대회 결과 기록이 없습니다.</p>;
  const {mvp,pitcher,batter,bestTeam}=nationalResultAwards(entry);
  const country=(id:number)=>t.countries[id]?.name??'—';
  const places=[
    {rank:'1위',medal:'gold',teams:podium.gold?[podium.gold]:[]},
    {rank:'2위',medal:'silver',teams:podium.silver?[podium.silver]:[]},
    {rank:podium.shared?'공동 3위':'3위',medal:'bronze',teams:podium.bronze},
  ];
  const mine=(id:string)=>id===state.playerId;
  return <div className="national-result">
    <p className="national-result-summary">{entry.year} {nationalRules[entry.kind].name} · 대한민국 <b>{nationalTeamResult(entry)}</b></p>
    <ol className="national-podium" aria-label="최종 순위">{places.map(place=><li key={place.medal} className={`national-place national-${place.medal}${place.teams.some(team=>team.id===KOREA)?' national-korea':''}`}>
      <span className="national-medal">{place.rank}</span>
      <strong>{place.teams.length?place.teams.map(team=>team.name).join(' · '):'—'}</strong>
    </li>)}</ol>
    <article className={`awards-mvp national-mvp${mvp&&mine(mvp.id)?' awards-mine':''}`} aria-label="대회 MVP">
      <span>TOURNAMENT MVP · 대회 MVP</span>
      {mvp?<><h3>{mvp.name}{mine(mvp.id)&&<small>나의 선수</small>}</h3><p>{country(mvp.country)} · {mvp.reason}</p></>:<><h3>선정 없음</h3><p>출전 기록이 충분한 선수가 없습니다.</p></>}
      {(pitcher||batter)&&<div className="national-sub-awards">{[{label:'최우수 투수',award:pitcher},{label:'최우수 타자',award:batter}].map(({label,award})=>award&&<p key={label}><b>{label}</b> {award.name}{mine(award.id)&&<small className="national-mine-tag">나의 선수</small>} <small>{country(award.country)} · {award.reason}</small></p>)}</div>}
    </article>
    <section className="national-best-team" aria-label="대회 베스트팀">
      <h3>대회 베스트팀</h3>
      <ul>{bestTeam.map(({slot,award})=><li key={slot} className={award&&mine(award.id)?'allstar-mine':award?.country===KOREA?'national-korea':undefined}>
        <span className="national-best-slot">{slotLabels[slot]}</span>
        {award?<><span className="national-best-name">{award.name}{mine(award.id)&&<small className="national-mine-tag">나의 선수</small>}<small>{country(award.country)}</small></span><small className="national-best-reason">{award.reason}</small></>:<span className="muted">—</span>}
      </li>)}</ul>
    </section>
  </div>;
}
