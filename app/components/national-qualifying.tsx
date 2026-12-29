import type {NationalQualifying} from '../../lib/sim/national-qualifying';

const korea='대한민국';
/** 국제대회 예선 결과: 라운드별 시리즈 전적과 조별 순위 */
export default function NationalQualifyingView({qualifying}:{qualifying:NationalQualifying}){
  const passed=qualifying.qualified.includes(korea),direct=qualifying.direct.includes(korea);
  return <div className="national-qualifying">
    <p className={`national-qualifying-result${passed?'':' failed'}`}><b>대한민국 {direct?'본선 직행':passed?'예선 통과':'예선 탈락'}</b><span>본선 진출 {qualifying.qualified.length}개국{qualifying.direct.length>0&&` · 직행 ${qualifying.direct.length}개국`}</span></p>
    {qualifying.rounds.map(round=><section className="national-qualifying-round" key={round.name} aria-label={round.name}>
      <h3>{round.name}<small>{round.note}</small></h3>
      {round.series&&<div className="national-qualifying-grid">{round.series.map(row=>{
        const upperWon=row.wins[0]>row.wins[1];
        return <div className={`national-qualifying-series${[row.upper,row.lower].includes(korea)?' my-game':''}`} key={row.upper}>{([[row.upper,row.wins[0],upperWon],[row.lower,row.wins[1],!upperWon]] as const).map(([name,wins,won])=><div key={name} className={won?'won':''}><span>{name}{won&&<small>승리</small>}</span><b>{wins}</b></div>)}</div>;
      })}</div>}
      {!!round.byes?.length&&<p className="national-qualifying-bye">부전승 · {round.byes.join(', ')}</p>}
      {round.groups&&<div className="national-qualifying-grid">{round.groups.map((group,i)=><div className="table-scroll national-qualifying-group" key={i}><table>
        <thead><tr><th>{round.groups!.length>1?`${String.fromCharCode(65+i)}조`:'순위'}</th><th>국가</th><th>승</th><th>패</th><th>득실차</th><th>결과</th></tr></thead>
        <tbody>{group.map((row,rank)=><tr key={row.name} className={row.name===korea?'my-player-row':''}><td><span className={`group-rank${row.through?' group-promoted':''}`}>{rank+1}</span></td><td><b>{row.name}</b></td><td>{row.wins}</td><td>{row.losses}</td><td>{row.diff>0?'+':''}{row.diff}</td><td><span className={`group-progress${row.through?' qualifying':''}`}>{row.through?'진출':'탈락'}</span></td></tr>)}</tbody>
      </table></div>)}</div>}
    </section>)}
  </div>;
}
