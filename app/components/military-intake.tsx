import {positions} from '../../lib/sim/engine';
import type {MungyeongIntake,MungyeongIntakePlayer} from '../../lib/sim/military';

/** 문경 피닉스 반기 입대 명단: 입대 선수(기수) | 전역 예정 선수(기수) */
export default function MilitaryIntake({intake,playerId}:{intake:MungyeongIntake;playerId:string}){
  const column=(direction:'promoted'|'removed',heading:string,players:MungyeongIntakePlayer[])=><section className={`registration-column military-intake-column ${direction}`} aria-label={heading}>
    <h3><span className="registration-direction" aria-hidden="true">{direction==='promoted'?'↑':'↓'}</span>{heading}</h3>
    {players.length?<div className="table-scroll"><table><thead><tr><th scope="col">이름</th><th scope="col">포지션</th><th scope="col">원소속</th></tr></thead>
      <tbody>{players.map(p=><tr key={p.playerId} className={p.playerId===playerId?'registration-mine':''}><th scope="row">{p.name}</th><td>{positions[p.position]}</td><td>{p.club}</td></tr>)}</tbody></table></div>
      :<p className="registration-empty">없음</p>}
  </section>;
  return <div className="registration-changes military-intake" role="group" aria-label="문경 피닉스 입대·전역 예정 명단">
    {column('promoted',`입대 선수 (${intake.cohort}기)`,intake.enlisted)}
    {column('removed',intake.discharge?`전역 예정 선수 (${intake.discharge.cohort}기)`:'전역 예정 선수',intake.discharge?.players??[])}
  </div>;
}
