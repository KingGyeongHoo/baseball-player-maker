import {nationalRules,type NationalSelection} from '../../lib/sim/national-teams';
import {nationalPodium,nationalResultAwards,type NationalBestTeamSlot} from '../../lib/sim/national-result';
import type {GameState} from '../../lib/sim/types';
import {nationalTeamResult} from './national-honors';
import Ballpark from './ballpark';
import type {CSSProperties,ReactNode} from 'react';

const slotLabels:Record<NationalBestTeamSlot,string>={SP:'투수',C:'포수','1B':'1루수','2B':'2루수','3B':'3루수',SS:'유격수',LF:'좌익수',CF:'중견수',RF:'우익수',DH:'지명타자'};
// 야구장 위 카드 중심 좌표(%). 골든글러브와 같은 자리(투수는 마운드)
const bestTeamSpots:Record<NationalBestTeamSlot,[number,number]>={CF:[50,15],LF:[20,29],RF:[80,29],SS:[31,46],'2B':[69,46],'3B':[18,64],'1B':[82,64],SP:[50,65],C:[50,88],DH:[18,88]};
const KOREA=0;

type RenderPlayerName=(id:string,name:string)=>ReactNode;
// 대회 MVP 카드. 결산 모달과 국제대회 탭이 함께 쓴다
export function NationalMvp({entry,playerId,renderPlayerName}:{entry:NationalSelection;playerId?:string;renderPlayerName?:RenderPlayerName}){
  const t=entry.tournament;if(!t)return null;
  const {mvp}=nationalResultAwards(entry),mine=!!mvp&&mvp.id===playerId;
  return <article className={`awards-mvp national-mvp${mine?' awards-mine':''}`} aria-label="대회 MVP">
    <span>TOURNAMENT MVP · 대회 MVP</span>
    {mvp?<><h3>{renderPlayerName?.(mvp.id,mvp.name)??mvp.name}{mine&&<small>나의 선수</small>}</h3><p>{t.countries[mvp.country]?.name??'—'} · {mvp.reason}</p></>:<><h3>선정 없음</h3><p>출전 기록이 충분한 선수가 없습니다.</p></>}
  </article>;
}

// 대회 베스트나인: 골든글러브처럼 야구장 위 포지션 자리에 놓는다. 결산 모달과 국제대회 탭이 함께 쓴다
export function NationalBestNine({entry,playerId,renderPlayerName}:{entry:NationalSelection;playerId?:string;renderPlayerName?:RenderPlayerName}){
  const t=entry.tournament;if(!t)return null;
  const {bestTeam}=nationalResultAwards(entry);
  if(!bestTeam.some(row=>row.award))return null;
  const country=(id:number)=>t.countries[id]?.name??'—',mine=(id:string)=>id===playerId;
  return <section className="national-best-team" aria-label="대회 베스트나인">
    <h3>대회 베스트나인</h3>
    <div className="gold-glove-field national-best-field">
      <Ballpark showCaption={false} stretch/>
      {bestTeam.map(({slot,award})=>{
        const [x,y]=bestTeamSpots[slot];
        return <div key={slot} className={`gold-glove-player${award&&mine(award.id)?' gold-glove-player-mine':award?.country===KOREA?' national-best-korea':''}`} style={{'--field-x':`${x}%`,'--field-y':`${y}%`} as CSSProperties}>
          <span className="gold-glove-position">{slotLabels[slot]}</span>
          {award?<>
            <b>{renderPlayerName?.(award.id,award.name)??award.name}{mine(award.id)&&<small>나</small>}</b>
            <span className="gold-glove-club">{country(award.country)}</span>
            <span className="gold-glove-record" title={award.reason}><span>{award.reason}</span></span>
          </>:<b className="muted">—</b>}
        </div>;
      })}
    </div>
  </section>;
}

export default function NationalResult({state,entry}:{state:GameState;entry:NationalSelection}){
  const t=entry.tournament,podium=nationalPodium(entry);
  if(!t||!podium)return <p className="empty-note">대회 결과 기록이 없습니다.</p>;
  const places=[
    {rank:'1위',medal:'gold',teams:podium.gold?[podium.gold]:[]},
    {rank:'2위',medal:'silver',teams:podium.silver?[podium.silver]:[]},
    {rank:podium.shared?'공동 3위':'3위',medal:'bronze',teams:podium.bronze},
  ];
  return <div className="national-result">
    <p className="national-result-summary">{entry.year} {nationalRules[entry.kind].name} · 대한민국 <b>{nationalTeamResult(entry)}</b></p>
    <ol className="national-podium" aria-label="최종 순위">{places.map(place=><li key={place.medal} className={`national-place national-${place.medal}${place.teams.some(team=>team.id===KOREA)?' national-korea':''}`}>
      <span className="national-medal">{place.rank}</span>
      <strong>{place.teams.length?place.teams.map(team=>team.name).join(' · '):'—'}</strong>
    </li>)}</ol>
    <NationalMvp entry={entry} playerId={state.playerId}/>
    <NationalBestNine entry={entry} playerId={state.playerId}/>
  </div>;
}
