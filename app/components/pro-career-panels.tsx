import {faServiceText} from '../../lib/sim/fa-service';
import {pendingSeasonAwards,seasonEndActionLabel} from '../../lib/sim/pro-awards-ceremony';
import ProAssessments from "./pro-assessments";
import {getPlayer,positions} from "../../lib/sim/engine";
import {clubName} from "../../lib/sim/pro-world";
import {canEnterNextProCamp,type ProAction} from "../../lib/sim/pro-season";
import type {GameState} from "../../lib/sim/types";
import {POHANG_CLUB,teamClub} from "../../lib/sim/team-ids";
import type {FaPackage} from "../../lib/sim/pro-types";
import {OPTION_REGISTRATION_RATIO,faPackageTotals,moneyText} from "../../lib/sim/pro-fa-package";
import {nationalOffseasonActionLabel,nationalOffseasonProgress,pendingNationalOffseason} from '../../lib/sim/national-tournament';
export {default as ProRetirement} from "./pro-retirement-dashboard";

export const salaryText=(n:number)=>`${Math.trunc(n/10_000).toLocaleString()}만 원`;
function FaPackageTerms({salary,years,pack}:{salary:number;years:number;pack:FaPackage}){
  const t=faPackageTotals(salary,years,pack);
  return <div className="fa-package"><strong>총액 {moneyText(t.total)}</strong>
    <p>연봉 {moneyText(salary)} × {years}년{t.bonus?` + 계약금 ${moneyText(t.bonus)}`:''}{t.options?` + 옵션 ${moneyText(t.options)}`:''}</p>
    <p><small>보장액 {moneyText(t.guaranteed)}{t.bonus?' · 계약금은 서명할 때 지급':''}{pack.optionPerSeason?` · 옵션은 시즌마다 최대 ${moneyText(pack.optionPerSeason)}: 1군 등록 ${Math.round(OPTION_REGISTRATION_RATIO*100)}% 이상이면 절반, 시즌 평가 B 이상이면 나머지 절반`:''}</small></p></div>;
}
export function ProAllstarHonors({state}:{state:GameState}){
  const history=getPlayer(state).professional?.allstarHistory;if(!history?.length)return null;
  return <section className="panel"><div className="panel-heading"><h2>올스타 기록</h2></div><div className="table-scroll"><table><thead><tr><th>시즌</th><th>리그</th><th>진영</th><th>선발</th><th>결과</th></tr></thead><tbody>{history.map(row=><tr key={row.year}><td>{row.year}</td><td>{row.level==="first"?"1군":"2군"}</td><td>{row.side==="blue"?"BLUE":"WHITE"}</td><td>{row.method==="vote"?"투표":row.method==="manager"?"감독 추천":"대체 선발"}</td><td>{row.mvp?"미스터 올스타":row.withdrawn?"부상·출전 불가":row.participated?"출전":"선발"}</td></tr>)}</tbody></table></div></section>;
}
function Panel({title,children}:{title:string;children:React.ReactNode}){return <section className="panel"><div className="panel-heading"><h2>{title}</h2></div><div className="career-panel-body">{children}</div></section>;}
export function ProGoals({state,onAction,disabled}:{state:GameState;onAction:(a:ProAction)=>void;disabled:boolean}){
  const p=getPlayer(state),w=state.proWorld,pro=p.professional;if(!w||!pro)return null;
  return <section className="pro-goals"><div><span className="eyebrow">NEXT STEP</span><h3>{w.customGoal??w.goal}</h3></div><div><b>프로 {Math.max(1,w.year-pro.rookieYear+1)}년차</b><p>{faServiceText(pro)}</p></div>
    <label className="pro-goal-select">관심 목표<select disabled={disabled} value={w.customGoal??""} onChange={e=>onAction({type:"goal",goal:e.target.value})}><option value="">현재 단계의 기본 목표</option>{["정식 선수 전환","1군 승격","꾸준한 1군 출전","타이틀과 우승","FA와 좋은 계약","몸 관리와 통산 기록"].map(goal=><option key={goal}>{goal}</option>)}</select></label>
  </section>;
}
export function ProContractPanel({state,onAction,onRetire,disabled,tradeDisabled=disabled,tradeDisabledReason}:{state:GameState;onAction:(a:ProAction)=>void;onRetire:()=>void;disabled:boolean;tradeDisabled?:boolean;tradeDisabledReason?:string}){
  const p=getPlayer(state),w=state.proWorld,pro=p.professional;if(!w||!pro)return null;
  const market=w.market,closed=w.seasonClosed,stove=w.stove,campReady=!!stove&&canEnterNextProCamp(state),national=pendingNationalOffseason(state),nationalAction=nationalOffseasonActionLabel(state),nationalProgress=nationalOffseasonProgress(state);
  const winterTrade=closed&&stove&&!stove.closed;
  const regularTrade=!closed&&w.stage==='regular';
  const tradeDeadline=state.calendar.events.filter(game=>game.competitionId==='pro-first')[360]?.date;
  const tradeClosed=regularTrade&&!!tradeDeadline&&state.date>tradeDeadline;
  const tradeRequestAfter=winterTrade?pro.tradeRequestAfter:[pro.requestAfter,pro.tradeRequestAfter].filter((date):date is string=>!!date).sort().at(-1);
  const tradeWaiting=!!tradeRequestAfter&&state.date<tradeRequestAfter;
  if(w.pendingRetirement)return <Panel title="시즌 마무리"><p>이번 시즌의 수상과 시상을 모두 확인한 뒤 은퇴를 마무리합니다.</p><button className="primary" disabled={disabled} onClick={()=>onAction({type:pendingSeasonAwards(state)?"awards":"market"})}>{pendingSeasonAwards(state)?seasonEndActionLabel(state):'은퇴 마무리'}</button></Panel>;
  const myClub=p.teamId>=0?clubName(state,teamClub(p.teamId)):undefined;
  const pohangMember=pro.employment==='active'&&(pro.contract?.club??(p.teamId>=0?teamClub(p.teamId):-1))===POHANG_CLUB;
  const stoveNews=stove?w.news.filter(row=>{
    if(row.date<stove.openedAt||/^\d+:stove(?::\d+|-open)$/.test(row.id))return false;
    // Older saves include league-wide exchange headlines without club IDs.
    const clubs=/^(.+) ↔ (.+) · .+ 1대1 교환$/.exec(row.text);
    return !clubs||clubs[1]===myClub||clubs[2]===myClub;
  }).slice(-12).reverse():[];
  return <Panel title="계약과 시즌 평가">
    <ProAssessments state={state}/>
    {closed&&nationalAction&&<div className="info-box"><b>11월 국제대회 · {nationalAction.name}</b><p>국제대회를 마친 뒤 스토브리그를 시작합니다. 대한민국 경기를 한 경기씩 진행합니다.</p>
      {nationalProgress&&(nationalProgress.last||nationalProgress.next)&&<p>{nationalProgress.last&&<>대한민국 {nationalProgress.wins}승 {nationalProgress.losses}패 · 최근 {nationalProgress.last.stage} vs {nationalProgress.last.opponent} <b>{nationalProgress.last.won?'승':'패'} {nationalProgress.last.score[0]}:{nationalProgress.last.score[1]}</b></>}
        {nationalProgress.last&&nationalProgress.next&&<br/>}{nationalProgress.next&&<>다음 경기 {Number(nationalProgress.next.date.slice(5,7))}월 {Number(nationalProgress.next.date.slice(8))}일 · {nationalProgress.next.stage} vs {nationalProgress.next.opponent}</>}</p>}</div>}
    {stove&&!national&&<div className="info-box"><b>{stove.closed?"스토브리그 마감 · 1월 계약 마무리":"스토브리그 진행 중"}</b><p>{state.date} · {stove.openedAt}~{stove.closesAt}</p><p>{stove.closed?"최종 제안을 결정한 뒤 2월 1일 스프링캠프로 이동합니다. 정규리그는 3월 말 개막합니다.":`다음 시장 갱신 ${stove.nextUpdate} · 매주 FA·트레이드·방출 소식과 계약 제안을 확인하세요.`}</p>{campReady&&<p>내 계약은 확정됐습니다. 남은 스토브리그를 자동으로 진행하고 다음 캠프로 바로 이동할 수 있습니다.</p>}</div>}
    {market&&!market.settled&&!national&&<><h3>{pohangMember&&market.kind==="renewal"?"포항 웨일즈 재계약 · 프로 구단 제안":market.kind==="renewal"?"원소속 구단 연봉 협상":market.kind==="fa"?"FA 계약 시장":"새 구단 제안"}</h3>
      {market.kind==="fa"&&<p className="micro muted">{market.retentionOnly?"타 구단의 FA 제안이 없습니다. 원소속팀의 1년 최저 연봉 계약을 수락하거나 은퇴를 선택해 주세요.":"원소속 구단에 잔류하거나 다른 구단으로 이적하는 FA 계약을 선택할 수 있습니다."}</p>}
      <div className="contract-offers">{market.offers.map(offer=>{const staying=offer.kind==="fa"&&(offer.faRetention??(pro.employment==="active"&&offer.club===pro.contract?.club));return <article key={offer.id}>{offer.pohang&&<span className="eyebrow">{offer.pohang==="scout"?"프로 구단 영입 제안":offer.pohang==="renewal"?"포항 웨일즈 1년 재계약":"포항 웨일즈 입단 제안 · 2군 리그"}</span>}{offer.kind==="fa"&&<span className="eyebrow">{offer.lastChance?"원소속팀의 마지막 제안":staying?"원소속팀 FA 잔류 제안":"타 구단 FA 이적 제안"}</span>}<h3>{clubName(state,offer.club)}</h3>{offer.faPackage?<FaPackageTerms salary={offer.salary} years={offer.years} pack={offer.faPackage}/>:<strong>{salaryText(offer.salary)} <small>/ 연</small></strong>}<p>{offer.year}년부터 {offer.years}시즌{offer.lastChance?" · 최저 연봉 · 재협상 불가":""}</p>{offer.faTerms&&<div className="info-box"><b>{offer.faTerms.title}</b><p>{offer.faTerms.description}</p><p>{positions[offer.faTerms.position]} · {({first:"1군",second:"2군",third:"잔류군",developmental:"육성선수"})[offer.faTerms.startingLevel]}에서 시작{offer.faTerms.starterGuaranteed?" · 정상 출전 시 주전 보장":" · 주전 경쟁"}</p>{offer.faTerms.recentRecord&&<p>최근 {offer.faTerms.recentRecord.seasons}시즌 평균 {offer.faTerms.recentRecord.rank.toFixed(1)}위 · 승률 {(offer.faTerms.recentRecord.winPercentage*100).toFixed(1)}%</p>}</div>}{!offer.faTerms&&offer.startingLevel&&<p>{({first:"1군",second:"2군",third:"잔류군",developmental:"육성선수"})[offer.startingLevel]}에서 시작</p>}<div className="modal-actions"><button className="primary" disabled={disabled} onClick={()=>onAction({type:"accept",id:offer.id})}>{staying?"원소속팀 잔류":offer.kind==="fa"?"이적 계약 수락":"조건 수락"}</button>{!offer.lastChance&&<button className="secondary" disabled={disabled||offer.negotiated} onClick={()=>onAction({type:"negotiate",id:offer.id})}>{offer.negotiated?"최종안":"재협상 1회"}</button>}{offer.lastChance&&<button className="secondary" disabled={disabled} onClick={onRetire}>은퇴 선택</button>}</div></article>;})}</div>
      {!market.offers.length&&<p>현재 조건에 맞는 제안이 없습니다. 기다려도 다음 제안이 보장되지는 않습니다.</p>}
      <div className="modal-actions">{market.kind!=="renewal"&&!market.retentionOnly&&stove?.closed&&<button className="secondary" disabled={disabled} onClick={()=>onAction({type:"unattached"})}>무소속으로 다음 시즌 준비</button>}
        {market.kind==="renewal"&&!pohangMember&&<button className="secondary" disabled={disabled} onClick={()=>onAction({type:"request",kind:"release"})}>구단에 계약 해제 요청</button>}
      </div><p className="micro muted">{pohangMember?"포항 웨일즈 계약은 1년씩입니다. 프로 구단 제안을 수락하면 해당 구단으로 이적하고, 재계약하면 포항에서 한 시즌 더 뜁니다.":"FA 전에는 계약 만료만으로 자유계약 시장에 나가지 않습니다. 요청에는 구단 동의가 필요합니다."}</p></>}
    {!national&&!pohangMember&&pro.employment==='active'&&w.stage!=='retired'&&(regularTrade||winterTrade||market?.kind==='renewal'&&!market.settled)&&<div className="modal-actions"><button className="secondary" disabled={tradeDisabled||tradeWaiting||tradeClosed} title={tradeClosed?'트레이드 마감':tradeWaiting?`${tradeRequestAfter}부터 다시 요청 가능`:tradeDisabledReason} onClick={()=>onAction({type:'request',kind:'trade'})}>트레이드 요청</button></div>}
    {closed&&w.stage!=="retired"&&<div className="modal-actions">{nationalAction?<button className="primary" disabled={disabled} onClick={()=>onAction({type:'national'})}>{nationalAction.label}</button>:<>{campReady&&<button className="primary" disabled={disabled} onClick={()=>onAction({type:"nextSeason"})}>다음 캠프로 바로 가기 →</button>}{!stove?<button className={campReady?"secondary":"primary"} disabled={disabled} onClick={()=>onAction({type:pendingSeasonAwards(state)?"awards":"market"})}>{seasonEndActionLabel(state)} →</button>:!stove.closed&&(!market?.retentionOnly||market.settled)&&<button className={campReady?"secondary":"primary"} disabled={disabled} onClick={()=>onAction({type:"wait"})}>다음 주 스토브리그 →</button>}</>}{(!market?.retentionOnly||market.settled)&&<button className="secondary" disabled={disabled} onClick={onRetire}>은퇴 검토</button>}</div>}
    {stove&&<details className="career-pay-history"><summary>스토브리그 소식</summary><div className="pro-transactions">{stoveNews.map(row=><div key={row.id}><time>{row.date}</time><p>{row.text}</p></div>)}</div></details>}
  </Panel>;
}
