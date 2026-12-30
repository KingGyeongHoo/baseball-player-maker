import {useMemo,useState} from "react";
import {getPlayer,isPitcher,positions} from "../../lib/sim/engine";
import {careerLeagueTable} from "../../lib/sim/pro-calendar";
import {divisionStandings} from "../../lib/sim/league-standings";
import {clubLabel,teamById} from "../../lib/sim/club-names";
import {formatInnings} from "../../lib/player-records";
import {leaderMetrics,leagueLeaders,proRankingMetricIds,type LeaderField,type LeaderMetric} from "../../lib/league-leaders";
import {leagueYears,medalTier,postseasonPlaces,retireeHonorText,seasonRetirees,type MedalTier} from "../../lib/league-season";
import {retirementHonorRules} from "../../lib/sim/retirement-honors";
import {IndividualAwardsTable} from "./individual-awards-table";
import type {GameState} from "../../lib/sim/types";
import {clubTeam,isFirstTeam,teamClub} from "../../lib/sim/team-ids";
import PostseasonView from "./postseason-view";
import PlayerLink from './player-link';

function metricText(value:number,metric:LeaderMetric){
  if(metric.format==="innings")return formatInnings(value);
  if(metric.format==="percent")return `${(value*100).toFixed(1)}%`;
  if(metric.format==="decimal")return value.toFixed(2);
  if(metric.format==="rate")return value.toFixed(3).replace(/^0\./,".");
  return String(value);
}
const MEDAL_LABEL:Record<MedalTier,string>={gold:"우승",silver:"준우승",bronze:"3위"};
// 화면에 그릴 개인 순위 한 줄(진행 중 시즌과 보관된 지난 시즌을 같은 모양으로 맞춘다)
type BoardRow={playerId:string;playerName:string;club:number;value:number};
export default function ProLeague({state,onRecords}:{state:GameState;onRecords:(id:string)=>void}){
  const pro=state.careerMode==="pro",mine=getPlayer(state);
  const regularLevel=mine.seasonByLevel,firstPlayed=!!regularLevel&&(regularLevel.first.batting.PA>0||regularLevel.first.pitching.BF>0);
  const secondPlayed=!!regularLevel&&(regularLevel.second.batting.PA>0||regularLevel.second.pitching.BF>0);
  const [level,setLevel]=useState(pro?(!firstPlayed&&secondPlayed?"pro-second":isFirstTeam(mine.teamId)?"pro-first":"pro-second"):"college");
  const [field,setField]=useState<LeaderField>(isPitcher(mine.primaryRole)?"pitching":"batting");
  const years=leagueYears(state),[year,setYear]=useState(state.calendar.seasonYear);
  const live=year===state.calendar.seasonYear,archived=live?undefined:state.proWorld?.seasons.find(row=>row.year===year);
  const competition=state.calendar.competitions.find(c=>c.id===level)??state.calendar.competitions[0];
  const id=competition?.id??level,second=id==="pro-second";
  const table=useMemo(()=>live?careerLeagueTable(state.calendar,id):(second?archived?.farmStandings:archived?.standings)??[],[live,state.calendar,id,second,archived]);
  // 12팀 2군 리그는 북부·남부 지구별 순위표를 따로 보여준다
  const divisions=useMemo(()=>!second?undefined:live?(competition?.divisions?.length?divisionStandings(state.calendar,id).map(d=>({name:d.name,rows:d.standings})):undefined):archived?.farmDivisions?.map(d=>({name:d.name,rows:d.standings})),[second,live,competition,state.calendar,id,archived]);
  // 메달은 1군(한국시리즈) 기준만 표시한다
  const places=useMemo(()=>pro&&id==="pro-first"?postseasonPlaces(state,year):{},[pro,id,state,year]);
  // 그 해 내 선수의 소속팀(지난 시즌은 연도별 기록의 소속으로 판단)
  const myTeamId=live?mine.teamId:mine.career.find(row=>row.year===year&&row.careerMode==="pro")?.schoolId??-1;
  const myRowTeam=pro&&myTeamId>=0?clubTeam(teamClub(myTeamId),second?1:0):myTeamId;
  const boards=useMemo(()=>{
    if(live){
      const all=leagueLeaders(state,id,field,proRankingMetricIds[field]);
      return proRankingMetricIds[field].flatMap(metricId=>all.filter(board=>board.metric.id===metricId)).map(({metric,rows})=>({metric,rows:rows.map(({player,value}):BoardRow=>({playerId:player.id,playerName:player.name,club:pro?(player.teamId<0?-1:teamClub(player.teamId)):player.teamId,value}))}));
    }
    const saved=archived?.leaders?.filter(board=>board.level===(second?"second":"first")&&board.field===field);
    if(!saved?.length)return undefined;
    return proRankingMetricIds[field].flatMap(metricId=>{
      const metric=leaderMetrics[field].find(row=>row.id===metricId),board=saved.find(row=>row.metric===metricId);
      // 보관된 소속은 구단 번호(0~9)라 1군 팀 번호와 같은 체계로 맞춘다
      return metric&&board?[{metric,rows:board.rows}]:[];
    });
  },[live,state,id,field,archived,second]);
  // 올해 은퇴 선수는 스토브리그를 시작할 때 정해진다. 그 전에는 지난해 명단을 보여 준다
  const retirementOpen=live&&!state.proWorld?.stove&&state.proWorld?.stage!=="retired"&&!!state.proWorld?.seasons.some(row=>row.year===year-1);
  const retireeYear=retirementOpen&&!seasonRetirees(state,year).length?year-1:year;
  const allRetirees=useMemo(()=>pro?seasonRetirees(state,retireeYear):[],[pro,state,retireeYear]);
  // 은퇴식 최소 기준(통산 10시즌) 이상, 은퇴 예우를 받은 선수, 내 선수만 보여준다. 시즌 수를 모르는 예전 뉴스 복원분은 남긴다
  const retirees=allRetirees.filter(row=>row.playerId===mine.id||!!retireeHonorText(state,row.playerId)||(row.proYears??retirementHonorRules.ceremonyTotal)>=retirementHonorRules.ceremonyTotal)
    .toSorted((a,b)=>(b.proYears??0)-(a.proYears??0)||a.name.localeCompare(b.name,"ko"));
  // 프로 순위의 소속은 구단 번호(0~11)다. 학교 리그는 팀 번호
  const teamLabel=(club:number)=>pro?clubLabel(state,club):teamById(state,club)?.shortName??"무소속";
  return <div className="pro-league">
    <div className="section-intro"><div><span className="eyebrow">LEAGUE LEADERS</span><h1>{year} 리그</h1><p>{live?"팀 순위와 개인 기록 TOP 10":`${year} 시즌 최종 정규시즌 순위와 개인 순위`}</p></div>
      {years.length>1&&<label className="league-year-select">시즌 <select value={year} onChange={event=>setYear(Number(event.target.value))}>{years.map(y=><option key={y} value={y}>{y}{y===state.calendar.seasonYear?" (현재)":""}</option>)}</select></label>}
    </div>
    <div className="segmented pro-level-filter league-level-tabs" aria-label="리그 선택">{(pro?[["pro-first","1군"],["pro-second","2군"]]:[["college","대학"]]).map(([key,label])=><button key={key} className={id===key?"selected":""} aria-pressed={id===key} onClick={()=>setLevel(key)}>{label}</button>)}</div>
    {pro&&live&&<PostseasonView state={state} onRecords={onRecords} level={second?"second":"first"}/>}
    <section className="panel"><div className="panel-heading"><h2>{pro?id==="pro-first"?"팀 순위":divisions?"2군 지구별 순위":"2군 팀 순위":"팀 순위"}</h2></div>
      {(divisions??[{name:"",rows:table}]).map(({name,rows:divisionRows})=><div key={name||"all"}>{name&&<h3 className="league-division-heading">{name}</h3>}
      <div className="table-scroll"><table><thead><tr>{["순위","팀","경기","승","패","무","승률","게임차"].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{divisionRows.map(row=>{const medal=medalTier(places,row.teamId);return <tr key={row.teamId} className={[row.teamId===myRowTeam?"my-player-row":"",medal?`league-medal league-medal-${medal}`:""].filter(Boolean).join(" ")}><td>{row.rank}{row.tiePending?"T":""}</td><td>{teamById(state,row.teamId)?.name}{medal&&<span className="league-medal-badge">{MEDAL_LABEL[medal]}</span>}</td><td>{row.played}</td><td>{row.wins}</td><td>{row.losses}</td><td>{row.draws}</td><td>{row.wins+row.losses?row.percentage.toFixed(3):"—"}</td><td>{row.gamesBehind.toFixed(1)}</td></tr>;})}</tbody></table></div></div>)}
      {live?<p className="draft-board-note">{competition?.startDate}~{competition?.endDate}</p>:!table.length&&<p className="empty-note">이 시즌의 순위 기록이 없습니다.</p>}
    </section>
    <section className="league-individual"><div className="league-leaders-heading"><h2>개인 순위</h2><div className="segmented" aria-label="개인 순위 분야">{([["batting","타자"],["pitching","투수"]] as const).map(([key,label])=><button key={key} aria-pressed={field===key} className={field===key?"selected":""} onClick={()=>setField(key)}>{label}</button>)}</div></div>
      {boards?<div className="league-leader-grid">{boards.map(({metric,rows})=><section className="panel league-leader-card" key={metric.id}><div className="panel-heading"><h3>{metric.label} <span>TOP 10</span></h3><small>{metric.ascending?"낮은 순":"높은 순"}</small></div>
        {rows.length?<div className="table-scroll"><table><thead><tr><th>순위</th><th>선수</th><th>소속</th><th>{metric.label}</th></tr></thead><tbody>{rows.map(({playerId,playerName,club,value},i)=><tr key={playerId} className={playerId===mine.id?"my-player-row":""}><td>{i+1}</td><td><PlayerLink state={state} id={playerId} name={playerName} onRecords={onRecords}/></td><td>{teamLabel(club)}</td><td><b>{metricText(value,metric)}</b></td></tr>)}</tbody></table></div>:<p className="empty-note">{metric.qualified?"아직 규정 기록을 채운 선수가 없습니다.":"아직 기록이 없습니다."}</p>}
      </section>)}</div>
      :<><IndividualAwardsTable state={state} season={archived} level={second?"second":"first"} field={field} onRecords={onRecords}/></>}
    </section>
    {pro&&<section className="panel league-retirees"><div className="panel-heading"><h2>{retireeYear} 은퇴 선수</h2><small>{retireeYear!==year&&`${year}년 은퇴 선수는 스토브리그에서 정해집니다 · `}통산 {retirementHonorRules.ceremonyTotal}시즌 이상 {retirees.length}명 · 전체 {allRetirees.length}명</small></div>
      {retirees.length?<div className="table-scroll"><table><thead><tr>{["선수","나이","포지션","최종 소속","프로","예우"].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{retirees.map(row=><tr key={row.playerId??row.name} className={row.playerId===mine.id?"my-player-row":""}>
        <td><PlayerLink state={state} id={row.playerId} name={row.name} onRecords={onRecords}/></td>
        <td>{row.age??"—"}</td><td>{row.position?positions[row.position]:"—"}</td><td>{row.club===undefined?"—":row.club>=0?teamLabel(row.club):"무소속"}</td><td>{row.proYears?`${row.proYears}시즌`:"—"}</td><td className="league-retiree-reason">{retireeHonorText(state,row.playerId)}</td>
      </tr>)}</tbody></table></div>:<p className="empty-note">{state.proWorld?.seasons.some(row=>row.year===retireeYear)?allRetirees.length?`통산 ${retirementHonorRules.ceremonyTotal}시즌 이상 뛴 은퇴 선수가 없습니다.`:"이 시즌에 은퇴한 선수가 없습니다.":"시즌 결산 후 은퇴 선수가 정해집니다."}</p>}
    </section>}
  </div>;
}
