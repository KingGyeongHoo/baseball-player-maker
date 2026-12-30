import NamesakeBadge from "./namesake-badge";
import {SchoolPersonalAwards} from "./school-awards";
import { useState } from "react";
import {positionLabel} from "../../lib/sim/engine";
import {handednessLabel} from "../../lib/player-handedness";
import { formatInnings, playerSeasons, recordRates, totalRecords, type PlayerSeason } from "../../lib/player-records";
import type { GameState,Player, RecordLine } from "../../lib/sim/types";
import {playerSeasonWar} from '../../lib/player-season-war';
import {createProWarContext} from '../../lib/sim/pro-war';
import {emptyRecord} from "../../lib/sim/engine";
import {proClubNames} from "../../lib/sim/club-names";
import {dashboardRecordValues} from "./dashboard-records";
import {seasonRecordHonors,type SeasonRecordHonors} from "../../lib/career-summary";
import {militarySeasonClub} from "../../lib/military-display";
import {departureText,type DepartedPlayer} from "../../lib/record-archive";
const seasonLabel=(s:PlayerSeason)=>s.careerMode==="pro"?"프로":s.careerMode==="college"?"대학":`고${s.grade}`;

const rate = (value: number | null, digits = 3) => {
  if (value === null) return "—";
  const text = value.toFixed(digits);
  return digits === 3 ? text.replace(/^0\./, ".") : text;
};

// 시즌 행 라벨: 은퇴 시즌이면 "은퇴 시즌" 배지를, 현재 시즌이면 진행 상태를 표시. 한국시리즈 우승 시즌 연도는 금색
const SeasonLabel = ({ label, season, ended, retiredYear, champion }: { label: string; season?: PlayerSeason; ended: boolean; retiredYear?: number | null; champion?: boolean }) => {
  const retiring = season !== undefined && season.year === retiredYear;
  return <th scope="row">{champion ? <span className="champion-year" title={`${label}년 한국시리즈 우승`}>{label}</span> : label}{retiring ? <small className="retired-season">은퇴 시즌</small> : season?.current && <small>{ended ? "최종" : "진행 중"}</small>}{season?.schoolName && <span className="table-school">{season.schoolName}</span>}</th>;
};

// 수상 열 배지: MVP(M) · 골든글러브(G) · 구단 최우수 선수(1B=1군, 2B=2군)
const AwardBadges = ({ honors }: { honors?: SeasonRecordHonors }) => <td className="season-awards-cell">{honors && <span className="season-award-badges">
  {honors.mvp && <span className="season-award-badge mvp" title="시즌 MVP">M</span>}
  {honors.gold && <span className="season-award-badge gold" title="골든글러브">G</span>}
  {honors.club && <span className="season-award-badge club" title={`구단 ${honors.club === 'first' ? 1 : 2}군 최우수 선수`}>{honors.club === 'first' ? '1B' : '2B'}</span>}
</span>}</td>;
type RowProps = { records: RecordLine; label: string; season?: PlayerSeason; ended: boolean; war: number | null; retiredYear?: number | null; honors?: SeasonRecordHonors; titles?: Set<string> };
// 행 배경: 1군 MVP(금색) > 2군 MVP(은색) > 신인왕(옅은 파란색) 중 하나만
const seasonTone = (honors?: SeasonRecordHonors) => honors?.mvp ? "mvp-season" : honors?.farmMvp ? "farm-mvp-season" : honors?.rookie ? "rookie-season" : "";
const rowClass = (season?: PlayerSeason, honors?: SeasonRecordHonors) => [season?.current ? "current-season" : "", seasonTone(honors)].filter(Boolean).join(" ") || undefined;

function BattingRow({ records, label, season, ended, war, retiredYear, honors, titles }: RowProps) {
  const b = records.batting, rates = recordRates(records);
  // 그 시즌 리그 1위(개인 타이틀) 기록은 빨간색
  const lead = (metric: string) => titles?.has(metric) ? "season-leader" : undefined;
  return <tr className={rowClass(season, honors)}>
    <SeasonLabel label={label} season={season} ended={ended} retiredYear={retiredYear} champion={honors?.champion}/>
    <td>{b.AB}</td><td className={lead("avg")}><b>{rate(rates.average)}</b></td>
    <td className={lead("H")}>{b.H}</td><td>{b["2B"]}</td><td>{b["3B"]}</td><td className={lead("HR")}>{b.HR}</td><td className={lead("RBI")}>{b.RBI}</td><td className={lead("SB")}>{b.SB??0}</td><td className={lead("R")}>{b.R}</td>
    <td className={lead("obp")}>{rate(rates.obp)}</td><td className={lead("slg")}>{rate(rates.slugging)}</td><td><b>{rate(rates.ops)}</b></td><td>{war===null?'—':war.toFixed(2)}</td>
    <AwardBadges honors={honors}/>
  </tr>;
}

function PitchingRow({ records, label, season, ended, war, retiredYear, honors, titles }: RowProps) {
  const p = records.pitching, rates = recordRates(records);
  const lead = (metric: string) => titles?.has(metric) ? "season-leader" : undefined;
  return <tr className={rowClass(season, honors)}>
    <SeasonLabel label={label} season={season} ended={ended} retiredYear={retiredYear} champion={honors?.champion}/>
    <td>{p.BF}</td><td><b>{formatInnings(p.outs)}</b></td><td className={lead("era")}><b>{rate(rates.era, 2)}</b></td>
    <td className={lead("wins")}>{records.games?.wins??'—'}</td><td>{records.games?.losses??'—'}</td><td className={lead("holds")}>{records.games?.holds??'—'}</td><td className={lead("saves")}>{records.games?.saves??'—'}</td>
    <td className={lead("SO")}>{p.SO}</td><td>{p.ER}</td><td>{war===null?'—':war.toFixed(2)}</td>
    <AwardBadges honors={honors}/>
  </tr>;
}

export default function SeasonRecords({ player, year, school, ended, mine, onMyRecords,state,departed }: {
  state?:GameState;
  /** 은퇴·졸업으로 선수단에서 빠져 보관된 기록으로 보여 주는 선수 */
  departed?:DepartedPlayer;
  player: Player;
  year: number;
  school: string;
  ended: boolean;
  mine: boolean;
  onMyRecords: () => void;
}) {
  const [selectedYear, setSelectedYear] = useState("all");
  const [level,setLevel]=useState(player.careerMode==="pro"?"first":"all");
  const [club,setClub]=useState("all");
  // 현역 복무가 걸친 시즌의 소속은 "군 입대"로 적는다(경기 기록이 없어도 행을 남긴다)
  const seasons = (departed?.seasons ?? playerSeasons(player, year)).map(season => ({ ...season, schoolName: season.careerMode === "pro" ? militarySeasonClub(player, season.year, season.schoolName ?? school, season.records) : season.schoolName ?? school }));
  // 은퇴한 선수는 기록상 마지막 시즌이 은퇴 시즌
  const honors = state ? seasonRecordHonors(state, player.id) : new Map<number, SeasonRecordHonors>();
  const retiredYear = (departed ? departed.kind === "retired" : player.professional?.employment === "retired") && seasons.length ? Math.max(...seasons.map(s => s.year)) : null;
  const byYear = selectedYear === "all" ? seasons : seasons.filter(s => s.year === Number(selectedYear));
  const scoped=club==="all"?byYear:byYear.filter(s=>s.byClub?.[club]).map(s=>({...s,records:totalRecords([{records:s.byClub![club].first},{records:s.byClub![club].second}]),byLevel:{first:s.byClub![club].first,second:s.byClub![club].second},postseason:s.byClub![club].postseason,farmPostseason:s.byClub![club].farmPostseason,spring:emptyRecord()}));
  const visible = level==="all"?scoped:level==="highSchool"?scoped.filter(s=>!s.careerMode):scoped.filter(s=>s.byLevel).map(s=>({...s,records:level==="spring"?s.spring??emptyRecord():level==="farmPostseason"?s.farmPostseason??emptyRecord():level==="postseason"?s.postseason??emptyRecord():s.byLevel![level as "first"|"second"]}));
  const total = totalRecords(visible);
  // 1위 표시는 1군·2군 정규시즌을 팀 구분 없이 볼 때만(다른 범위의 숫자에는 타이틀이 맞지 않는다)
  const titlesFor = (year: number) => club === "all" && (level === "first" || level === "second") ? honors.get(year)?.titles[level] : undefined;
  const context=state?createProWarContext(state):undefined;
  const contributions=visible.map(season=>playerSeasonWar(player,season,level,club,context));
  const sumWar=(field:'batting'|'pitching')=>contributions.some(w=>w!==null)?contributions.reduce((sum,w)=>sum+(w?.[field]??0),0):null;
  const rates = recordRates(total);
  const showBatting=total.batting.PA>0,showPitching=total.pitching.outs>0||total.pitching.BF>0||(total.games?.pitching??0)>0;
  const summary = [
    ...(showBatting?[["타율", rate(rates.average)], ["안타", total.batting.H], ["홈런", total.batting.HR]]:[]),
    ...(showPitching?dashboardRecordValues(total,true).slice(1):[]),
  ];
  return <div className="season-records"><SchoolPersonalAwards player={player}/>
    <div className="section-intro">
      <div><span className="eyebrow">PLAYER CAREER RECORDS</span><h1>{player.name}의 연도별 기록<NamesakeBadge player={player}/></h1>
        <p>{departed ? departureText(departed) : school}{player.jerseyNumber!==undefined&&` · ${player.jerseyNumber}번`} · {positionLabel(player)} · {player.age??16+player.grade}세 · {handednessLabel(player)}</p></div>
      {!mine && <button className="secondary" onClick={onMyRecords}>내 기록 보기</button>}
    </div>
    <div className="records-toolbar">
      <div><b>{selectedYear === "all" ? "커리어 통산" : `${selectedYear} 시즌`} 요약</b><span>{visible.length}개 시즌 · {ended ? "최종 기록" : "이번 주까지의 누적 기록"}</span></div>
      <div className="records-selectors"><label>시즌 선택 <select value={selectedYear} onChange={event => setSelectedYear(event.target.value)}>
        <option value="all">모든 시즌</option>{seasons.map(s => <option value={s.year} key={s.year}>{s.year} · {seasonLabel(s)}</option>)}
      </select></label>{player.careerMode==="pro"&&!departed&&<label>팀별 선택 <select value={club} onChange={e=>setClub(e.target.value)}><option value="all">모든 팀</option>{[...new Set(seasons.flatMap(s=>Object.keys(s.byClub??{})))].map(id=><option key={id} value={id}>{proClubNames[Number(id)]}</option>)}</select></label>}</div>
    </div>
    {player.careerMode === "pro" && <div className="segmented pro-level-filter">{[["first","프로"],["second","프로 2군"],["spring","시범경기"],["postseason","포스트시즌"],["farmPostseason","2군 포스트시즌"],["highSchool","고교"],["all","전체 정규 기록"]].filter(([id])=>!departed||id!=="spring").map(([id,label])=><button className={level===id?"selected":""} key={id} onClick={()=>setLevel(id)}>{label}</button>)}</div>}<div className="career-record-summary">{summary.map(([label, value]) => <div key={label}><span>{label}</span><b>{value}</b></div>)}</div>
    {showPitching&&<section className="panel">
      <div className="panel-heading"><div><span className="eyebrow">PITCHING RECORDS</span><h2>연도별 투수 기록</h2></div><span className="small muted">{total.pitching.BF} 상대 타자</span></div>
      <div className="table-scroll season-table" tabIndex={0} role="region" aria-label="연도별 투수 기록, 가로로 스크롤 가능">
        <table className="pitching-seasons"><thead><tr>{["시즌", "상대 타자", "이닝", "평균자책점", "승", "패", "홀드", "세이브", "탈삼진", "자책점", "WAR", "수상"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{visible.map((s,i) => <PitchingRow key={s.year} label={String(s.year)} records={s.records} season={s} ended={ended} retiredYear={retiredYear} honors={honors.get(s.year)} titles={titlesFor(s.year)} war={contributions[i]?.pitching??null}/>)}</tbody>
          <tfoot><PitchingRow label="합계" records={total} ended={ended} war={sumWar('pitching')}/></tfoot>
        </table>
      </div>
    </section>}
    {showBatting&&<section className="panel">
      <div className="panel-heading"><div><span className="eyebrow">BATTING RECORDS</span><h2>연도별 타자 기록</h2></div><span className="small muted">{total.batting.AB} 타수</span></div>
      <div className="table-scroll season-table" tabIndex={0} role="region" aria-label="연도별 타자 기록, 가로로 스크롤 가능">
        <table className="batting-seasons"><thead><tr>{["시즌", "타수", "타율", "안타", "2루타", "3루타", "홈런", "타점", "도루", "득점", "출루율", "장타율", "OPS", "WAR", "수상"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{visible.map((s,i) => <BattingRow key={s.year} label={String(s.year)} records={s.records} season={s} ended={ended} retiredYear={retiredYear} honors={honors.get(s.year)} titles={titlesFor(s.year)} war={contributions[i]?.batting??null}/>)}</tbody>
          <tfoot><BattingRow label="합계" records={total} ended={ended} war={sumWar('batting')}/></tfoot>
        </table>
      </div>
    </section>}
  </div>;
}
