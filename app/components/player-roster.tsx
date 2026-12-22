"use client";
import {militaryCohortTag,militaryTeamName} from "../../lib/military-display";
import { memo, useMemo, useState } from "react";
import {teamById} from "../../lib/sim/club-names";
import {
  draftProjection,
  getPlayer,
  isPitcher,
  ovr,
  selectionScore,
} from "../../lib/sim/engine";
import { scoreText } from "../../lib/display";
import { rosterPositionLabel,rosterUsageLabels,type RosterUsage } from "../../lib/roster-status";
import {
  compareRosterPlayers,
  rosterFieldMember,
  rosterGradeScore,
  rosterLevelMember,
  rosterMetrics,
  rosterRecords,
  type RosterField,
  type RosterLevel,
} from "../../lib/roster-records";
import type { DraftPick, GameState, Player } from "../../lib/sim/types";
import { dashboardRecordValues } from "./dashboard-records";
import DraftRoundBadge from "./draft-round-badge";
import { proSquad } from "../../lib/sim/pro-squads";
import { MUNGYEONG_CLUB, isDevelopmentalTeam, isFarmOnlyClub, isGameTeam, isReserveTeam, teamClub } from "../../lib/sim/team-ids";
import {positionRivals} from '../../lib/sim/pro-positions';
import {proRegistrationStatus} from '../../lib/sim/pro-registration-status';
import Tooltip from "./tooltip";
import GradeBadge from "./grade-badge";

const rosterScoreText = (score: number | null | undefined) => score != null && Number.isFinite(score) ? score.toFixed(1) : "—";

export function PlayerGrade({
  player,
  pro = player.careerMode === "pro",
}: {
  player: Player;
  pro?: boolean;
  state?:GameState;
}) {
  const score = rosterGradeScore(player, pro),
    source = pro ? "출전평가" : "평판";
  return (
    <Tooltip
      content={
        <>
          <strong>
            {source} 점수 {score == null ? "—" : score.toFixed(1)}/100
          </strong>
        </>
      }
    >
      <GradeBadge score={score} pro={pro} label={source}/>
    </Tooltip>
  );
}

export function RosterTable({
  state,
  players,
  field,
  level = "total",
  onSelect,
  selectedId,
  assignments,
  projections,
  sort,
  onSort,
  hideAffiliation = false,
}: {
  state: GameState;
  players: Player[];
  field: RosterField;
  level?: RosterLevel;
  onSelect: (id: string) => void;
  selectedId?: string;
  assignments?: Map<string, RosterUsage>;
  projections?: Map<string, DraftPick>;
  sort?: string;
  onSort?: (sort: string) => void;
  hideAffiliation?: boolean;
}) {
  const pro = state.careerMode === "pro",
    metrics = rosterMetrics[field];
  // Position-only tables (including position competition) need the same full
  // team assignment as the table with usage badges, not a filtered rival list.
  const usage=useMemo(()=>assignments??rosterUsageLabels(state,state.players.filter(p=>p.teamId>=0&&(!pro||isGameTeam(p.teamId))&&p.professional?.employment!=='retired')),[assignments,state,pro]);
  function usageBadge(p:Player){
    if(!assignments)return null;
    const status=p.teamId<0?'무소속':pro&&isDevelopmentalTeam(p.teamId)?'육성':pro&&isReserveTeam(p.teamId)?'잔류':undefined;
    const label=status??assignments.get(p.id)?.[field];
    if(!label||status==='육성'&&hideAffiliation&&p.proContract?.status==='developmental')return null;
    return <small className={`roster-badge ${status?'reserve':'starter'}`}>{label}</small>;
  }
  return (
    <div className="table-scroll roster-table roster-records-table">
      <table>
        <thead>
          <tr>
            <th>선수</th>
            <th aria-sort={sort === "ovr" ? "descending" : undefined}>
              {onSort ? (
                <button className="roster-sort" onClick={() => onSort("ovr")}>
                  OVR{sort === "ovr" ? " ↓" : ""}
                </button>
              ) : (
                "OVR"
              )}
            </th>
            <th aria-sort={sort === "grade" ? "descending" : undefined}>
              {onSort ? (
                <button className="roster-sort" onClick={() => onSort("grade")}>
                  등급{sort === "grade" ? " ↓" : ""}
                </button>
              ) : (
                "등급"
              )}
            </th>
            {!hideAffiliation&&<th>{pro ? "소속" : "학교"}</th>}
            <th>{pro ? "나이" : "학년"}</th>
            <th>포지션</th>
            {metrics.map((m) => (
              <th
                key={m.id}
                aria-sort={
                  sort === m.id
                    ? m.ascending
                      ? "ascending"
                      : "descending"
                    : undefined
                }
              >
                {onSort ? (
                  <button className="roster-sort" onClick={() => onSort(m.id)}>
                    {m.label}
                    {sort === m.id ? (m.ascending ? " ↑" : " ↓") : ""}
                  </button>
                ) : (
                  m.label
                )}
              </th>
            ))}
            <th>{pro ? "출전평가" : "평판"}</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr
              key={p.id}
              className={[
                p.id === state.playerId ? "my-player-row" : "",
                p.id === selectedId ? "selected-row" : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <td>
                <button
                  className="player-name-button"
                  onClick={() => onSelect(p.id)}
                >
                  {p.name}
                  {p.jerseyNumber !== undefined && (
                    <small className="roster-number">#{p.jerseyNumber}</small>
                  )}
                  {hideAffiliation&&pro&&p.proContract?.status==='developmental'&&<small className="roster-badge reserve">육성</small>}
                  {pro&&militaryCohortTag(p)&&<small className="roster-badge reserve military-cohort" title={`${p.military?.kind==="active"?"현역":"문경 피닉스(상무)"} ${militaryCohortTag(p)} · ${p.military?.discharge} 전역 예정`}>{militaryCohortTag(p)}</small>}
                  {projections?.has(p.id) ? (
                    <DraftRoundBadge
                      round={projections.get(p.id)!.round}
                      forecast={state.phase !== "ended"}
                    />
                  ) : (
                    usageBadge(p)
                  )}
                </button>
              </td>
              <td title={field === "pitching" ? "투수 오버롤" : "타자 오버롤"}>
                <b>{scoreText(ovr(p, field === "pitching"))}</b>
              </td>
              <td>
                <PlayerGrade player={p} pro={pro}/>
              </td>
              {!hideAffiliation&&<td>{militaryTeamName(state,p,teamById(state,p.teamId)?.name ?? "무소속")}</td>}
              <td>{pro ? (p.age ?? "—") : `${p.grade}학년`}</td>
              <td>{rosterPositionLabel(p,usage.get(p.id))}</td>
              {dashboardRecordValues(
                rosterRecords(p, level),
                field === "pitching",
              ).map(([label, value]) => (
                <td key={label}>{value}</td>
              ))}
              <td>
                <b title={pro ? "출전평가" : "평판"}>
                  {rosterScoreText(rosterGradeScore(p, pro))}
                </b>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!players.length && (
        <p className="empty-note">검색 조건에 맞는 선수가 없습니다.</p>
      )}
    </div>
  );
}

export function PositionCompetition({state,player,onSelect}:{
  state:GameState;player:Player;onSelect:(id:string)=>void;
}){
  const rivals=positionRivals(state.players,player).sort((a,b)=>selectionScore(b)-selectionScore(a)||a.id.localeCompare(b.id));
  if(!rivals.length)return null;
  const field=isPitcher(player.primaryRole)?'pitching':'batting';
  const groups=[
    {label:'1군',players:rivals.filter(p=>proSquad(p.teamId)==='first')},
    {label:'2군',players:rivals.filter(p=>proSquad(p.teamId)==='second')},
    {label:'잔류군',players:rivals.filter(p=>isReserveTeam(p.teamId))},
  ];
  return <section className="panel position-competition">
    <div className="panel-heading"><h2>나의 포지션 경쟁</h2></div>
    {state.careerMode==='pro'?groups.map(group=><section key={group.label} aria-label={group.label}>
      <h3>{group.label}</h3>
      <RosterTable state={state} players={group.players} field={field} onSelect={onSelect} hideAffiliation/>
    </section>):<RosterTable state={state} players={rivals.slice(0,6)} field={field} onSelect={onSelect}/>}
    <p className="draft-board-note">{proRegistrationStatus(state,player)}</p>
  </section>;
}

function PlayerRoster({
  state,
  onSelect,
  selectedId,
}: {
  state: GameState;
  onSelect: (id: string) => void;
  selectedId?: string;
}) {
  const mine = getPlayer(state),
    pro = state.careerMode === "pro";
  const [scope, setScope] = useState("team"),
    [field, setField] = useState<RosterField>(
      isPitcher(mine.primaryRole) ? "pitching" : "batting",
    );
  const [query, setQuery] = useState(""),
    [sort, setSort] = useState("grade"),
    [level, setLevel] = useState<RosterLevel>(
      pro ? (proSquad(mine.teamId) ?? "total") : "total",
    );
  // 상무 복무 중에는 계약이 원소속 구단에 남아 있어도 문경 피닉스 선수단을 보여 준다. 무소속이면 마지막 구단을 쓴다
  const myClub =
    mine.teamId >= 0 ? teamClub(mine.teamId) : state.postSchool?.pro?.club;
  const farmOnlyClub = pro && myClub !== undefined && isFarmOnlyClub(myClub);
  const assignments = useMemo(
    () =>
      rosterUsageLabels(state,
        state.players.filter((p) => p.teamId >= 0 && (!pro || isGameTeam(p.teamId))),
      ),
    [state, pro],
  );
  const rows = useMemo(() => {
    return state.players
      .filter(
        (p) =>
          p.professional?.employment !== "retired" &&
          rosterFieldMember(p, field) &&
          (!pro || rosterLevelMember(p, level)) &&
          (scope === "all" ||
            (pro
              ? p.teamId >= 0 && teamClub(p.teamId) === myClub
              : p.teamId === mine.teamId)) &&
          (p.name.includes(query) ||
            (teamById(state,p.teamId)?.name ?? "무소속").includes(query)),
      )
      .sort((a, b) =>
        compareRosterPlayers(a, b, field, pro ? level : "total", sort, pro),
      );
  }, [state, mine.teamId, myClub, field, level, scope, query, sort, pro]);
  const projections = useMemo(
    () =>
      new Map<string, DraftPick>(
        (!pro && scope === "all"
          ? state.phase === "ended"
            ? state.draftOutcome?.revealed
              ? state.draft
              : []
            : // 예상 배지는 10라운드까지만 표시한다
              draftProjection(state).filter((pick) => pick.round <= 10)
          : []
        ).map((pick) => [pick.playerId, pick]),
      ),
    [state, pro, scope],
  );
  const limit = pro ? 120 : 100;
  return (
    <section className="panel player-roster">
      <div className="panel-heading">
        <h2>
          {scope === "all"
            ? pro
              ? "리그 선수"
              : "전국 고교 선수"
            : pro
              ? "소속 구단 선수"
              : `${teamById(state,mine.teamId)?.name ?? "우리 학교"} 로스터`}
        </h2>
        <span className="small muted">{rows.length.toLocaleString()}명</span>
      </div>
      <div className="roster-controls">
        <div className="segmented" aria-label="선수 범위">
          <button
            className={scope === "team" ? "selected" : ""}
            onClick={() => setScope("team")}
          >
            {pro ? "소속 팀" : "우리 학교"}
          </button>
          <button
            className={scope === "all" ? "selected" : ""}
            onClick={() => setScope("all")}
          >
            {pro ? "전체" : "전국"}
          </button>
        </div>
        <div className="segmented" aria-label="투타 구분">
          {(
            [
              ["pitching", "투수"],
              ["batting", "타자"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className={field === id ? "selected" : ""}
              onClick={() => {
                setField(id);
                setSort("grade");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {pro && (
          <div
            className="segmented roster-squad-filter"
            aria-label="선수단과 기록"
          >
            {(
              [
                ["first", "1군"],
                ["second", "2군"],
                ["third", "잔류군(3군)"],
                ["developmental", "육성선수"],
                ["total", "전체·시즌 합계"],
              ] as const
            )
              // 2군 전용 구단 선수단에는 1군이 없고, 문경 피닉스(상무)는 2군만 있다
              .filter(([id]) => scope === "all" || !farmOnlyClub || id === "second" || id === "total" || (myClub !== MUNGYEONG_CLUB && id !== "first"))
              .map(([id, label]) => (
              <button
                key={id}
                className={level === id ? "selected" : ""}
                onClick={() => setLevel(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <input
          aria-label="선수 검색"
          placeholder={pro ? "선수·팀 검색" : "선수·학교 검색"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="로스터 정렬"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="grade">등급순 ({pro ? "출전평가" : "평판"})</option>
          <option value="ovr">OVR 높은순</option>
          {rosterMetrics[field].map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
              {m.ascending ? " 낮은순" : " 높은순"}
            </option>
          ))}
        </select>
      </div>
      <RosterTable
        state={state}
        players={rows.slice(0, limit)}
        field={field}
        level={pro ? level : "total"}
        selectedId={selectedId}
        onSelect={onSelect}
        assignments={pro || scope === "team" ? assignments : undefined}
        projections={!pro && scope === "all" ? projections : undefined}
        sort={sort}
        onSort={setSort}
      />
      <p className="micro muted training-note">
        {rows.length > limit
          ? `${rows.length.toLocaleString()}명 중 상위 ${limit}명 표시 · `
          : ""}
        {pro
          ? "선수를 누르면 연도별 기록을 볼 수 있습니다."
          : "선수를 누르면 상세 능력과 기록을 볼 수 있습니다."}{" "}
        겸업 선수는 두 목록에 표시됩니다.
      </p>
    </section>
  );
}
export default memo(PlayerRoster);
