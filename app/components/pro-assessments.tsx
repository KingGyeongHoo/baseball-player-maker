import {getPlayer} from "../../lib/sim/engine";
import {careerContractSummary} from "../../lib/career-summary";
import type {GameState} from "../../lib/sim/types";
import {teamClub} from "../../lib/sim/team-ids";
import GradeBadge from "./grade-badge";
import SeasonGradeBadge from './season-grade-badge';
import type {evaluateCareer} from '../../lib/sim/pro-career-evaluation';
import {seasonPercentile} from '../../lib/sim/pro-career-evaluation';
import {proClubNames} from '../../lib/sim/club-names';
import {faPackageTotals,moneyText} from '../../lib/sim/pro-fa-package';

const salaryText=(value:number|null)=>value===null?"—":`${Math.trunc(value/10_000).toLocaleString()}만 원`;
const squads={first:"1군",second:"2군",third:"3군",developmental:"육성선수"};
function CareerMetric({evaluation,label}:{evaluation:ReturnType<typeof evaluateCareer>;label:string}){
  return <div><span>{label}</span><div className="contract-assessment-value">
    <b>{evaluation.cumulativeWar===null?'미평가':evaluation.cumulativeWar.toFixed(2)}</b>
    <GradeBadge score={evaluation.cumulativeWar} grade={evaluation.grade} pro label={label}/>
  </div></div>;
}
export default function ProAssessments({state}:{state:GameState}){
  const p=getPlayer(state),pro=p.professional,summary=careerContractSummary(state),rows=(pro?.assessments??[]).slice().sort((a,b)=>b.year-a.year);
  const proSeasons=p.career.filter(row=>row.careerMode==='pro');
  const contract=pro?.employment==='active'?pro.contract:null;
  const optionsPaid=(pro?.bonuses??[]).filter(row=>row.kind==='option'&&row.contractId===contract?.id).reduce((sum,row)=>sum+row.amount,0);
  // 신인 입단 계약금(FA 계약금과 별도로 입단 계약에만 붙는다)
  const rookieBonus=contract&&!contract.faPackage?(pro?.bonuses??[]).find(row=>row.kind==='signing'&&row.contractId===contract.id)?.amount:undefined;
  return <div className="compact-contract" aria-label="계약 요약과 시즌별 평가"><div className="compact-contract-metrics">
    <div><span>시즌 평가</span><div className="contract-assessment-value"><b>{summary.seasonScore===null?'미평가':summary.seasonScore.toFixed(1)}</b><SeasonGradeBadge score={summary.seasonScore} grade={summary.seasonGrade} rank={summary.seasonRank} war={summary.war?.equivalentWins} noAppearances={summary.noAppearances}/></div></div>
    <CareerMetric label="누적 평가" evaluation={summary.career.first}/>
    <div><span>남은 계약 기간</span><b>{summary.seasons?`${summary.seasons}시즌`:pro?.contract?"계약 만료":"미계약"}</b></div>
    <div><span>연봉</span><b>{salaryText(summary.salary)}</b></div>
    {rookieBonus!==undefined&&<div><span>입단 계약금</span><b>{moneyText(rookieBonus)}</b></div>}
    {contract?.faPackage&&<div><span>FA 계약 총액</span><b>{moneyText(faPackageTotals(contract.salary,contract.endYear-contract.startYear+1,contract.faPackage).total)}</b><small>계약금 {moneyText(contract.faPackage.signingBonus)} · 옵션 수령 {moneyText(optionsPaid)}</small></div>}
  </div>{rows.length>0&&<details className="contract-season-evaluations"><summary>시즌별 평가 · {rows.length}시즌</summary><div className="table-scroll"><table><thead><tr>{['시즌','팀명','시즌평가','점수','가용성 보정','연봉','최종 등록'].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{rows.map(row=>{
    const salary=row.salary!==undefined?row.salary:pro?.salaries.filter(item=>item.year===row.year).at(-1)?.salary??null;
    const score=row.noAppearances?0:seasonPercentile(row.seasonRank);
    const archived=proSeasons.find(season=>season.year===row.year);
    const stint=pro?.service.findLast(item=>item.from<=row.year&&row.year<=item.to);
    const teamId=archived?.schoolId??stint?.club;
    const teamName=teamId!==undefined&&teamId>=0?proClubNames[teamClub(teamId)]:archived?.schoolName;
    return <tr key={row.year}><th scope="row">{row.year}</th><td>{row.squad?teamName??'—':'무소속'}</td><td><SeasonGradeBadge score={score} grade={row.grade} rank={row.seasonRank} war={row.war?.equivalentWins} noAppearances={row.noAppearances}/>{row.clubGamesShortage&&<small> · 구단 경기 부족 · 재계약 심사 보류</small>}</td><td>{score===null?'—':score.toFixed(1)}</td><td title={row.seasonEvaluation?.injury?.reason}>{row.seasonEvaluation?.injury?`−${row.seasonEvaluation.injury.penalty.toFixed(2)} (WAR 환산점수)`:'—'}</td><td>{salaryText(salary)}{(()=>{const extra=(pro?.bonuses??[]).filter(item=>item.year===row.year&&item.amount>0);return extra.map((item,i)=><small key={i}> · {item.kind==='signing'?'계약금':'옵션'} {moneyText(item.amount)}</small>);})()}</td><td>{row.squad?squads[row.squad]:'무소속'}</td></tr>;
  })}</tbody></table></div></details>}
  </div>;
}
