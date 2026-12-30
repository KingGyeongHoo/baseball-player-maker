"use client";
import {militaryCohortTag,militaryTeamName} from "../../lib/military-display";
import { memo, useMemo, useState } from "react";
import {clubLabel,teamById} from "../../lib/sim/club-names";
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
import { MUNGYEONG_CLUB, farmLeagueClubs, isDevelopmentalTeam, isFarmOnlyClub, isGameTeam, isReserveTeam, teamClub } from "../../lib/sim/team-ids";
import {positionRivals} from '../../lib/sim/pro-positions';
import {proRegistrationStatus} from '../../lib/sim/pro-registration-status';
import JerseyChange from "./jersey-change";
import NamesakeBadge from "./namesake-badge";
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
            <th aria-sort={sort === "number" ? "ascending" : undefined}>
              {onSort && (
                <button className="roster-sort roster-number" onClick={() => onSort("number")}>
                  번호{sort === "number" ? " ↑" : ""}
                </button>
              )}
              선수
            </th>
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
                <span className="roster-number" title="등번호">{p.jerseyNumber ?? "—"}</span>
                <button
                  className="player-name-button"
                  onClick={() => onSelect(p.id)}
                >
                  {p.name}
                  <NamesakeBadge player={p}/>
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

const rosterLevels = [
  ["first", "1군"],
  ["second", "2군"],
  ["third", "잔류군(3군)"],
  ["developmental", "육성선수"],
  ["total", "전체·시즌 합계"],
] as const satisfies readonly (readonly [RosterLevel, string])[];
/** 보고 있는 목록. team은 프로 구단 번호 또는 학교 팀 번호이며 scope가 club일 때 쓴다 */
export type RosterViewState = {
  scope: "team" | "club" | "all";
  team?: number;
  field: RosterField;
  level: RosterLevel;
  sort: string;
};

function PlayerRoster({
  state,
  onSelect,
  selectedId,
  view: savedView,
  onView,
  onJerseyChange,
  jerseyDisabled,
}: {
  state: GameState;
  onSelect: (id: string) => void;
  selectedId?: string;
  /** 다른 탭에 다녀와도 보던 팀을 이어서 보여줄 때 쓴다(소속 팀을 보고 있으면 undefined) */
  view?: RosterViewState;
  onView?: (view: RosterViewState | undefined) => void;
  onJerseyChange?: (number: number) => void;
  jerseyDisabled?: boolean;
}) {
  const mine = getPlayer(state),
    pro = state.careerMode === "pro";
  const [view, setView] = useState<RosterViewState>(
      () =>
        savedView ?? {
          scope: "team",
          field: isPitcher(mine.primaryRole) ? "pitching" : "batting",
          level: pro ? (proSquad(mine.teamId) ?? "total") : "total",
          sort: "grade",
        },
    ),
    [query, setQuery] = useState("");
  const { scope, field, sort } = view;
  function change(patch: Partial<RosterViewState>) {
    const next = { ...view, ...patch };
    setView(next);
    onView?.(next.scope === "team" ? undefined : next);
  }
  const setSort = (sort: string) => change({ sort });
  // 상무 복무 중에는 계약이 원소속 구단에 남아 있어도 문경 피닉스 선수단을 보여 준다. 무소속이면 마지막 구단을 쓴다
  const myClub =
    mine.teamId >= 0 ? teamClub(mine.teamId) : state.postSchool?.pro?.club;
  const myTeam = pro ? myClub : mine.teamId;
  const teams = useMemo(() => {
    const active = new Set(
      state.players.map((p) => (pro ? teamClub(p.teamId) : p.teamId)),
    );
    return pro
      ? farmLeagueClubs
          .filter((id) => active.has(id))
          .map((id) => ({ id, name: clubLabel(state, id) }))
      : state.teams
          .filter((team) => active.has(team.id))
          .map(({ id, name }) => ({ id, name }))
          .sort((a, b) => a.name.localeCompare(b.name, "ko"));
  }, [state, pro]);
  const viewTeam =
    scope === "club"
      ? (teams.find((t) => t.id === view.team) ??
          teams.find((t) => t.id !== myTeam))?.id
      : myTeam;
  // 2군 전용 구단 선수단에는 1군이 없고, 문경 피닉스(상무)는 2군만 있다
  const farmOnlyClub =
    pro && scope !== "all" && viewTeam !== undefined && isFarmOnlyClub(viewTeam);
  const levels = rosterLevels.filter(
    ([id]) =>
      !farmOnlyClub ||
      id === "second" ||
      id === "total" ||
      (viewTeam !== MUNGYEONG_CLUB && id !== "first"),
  );
  const level = levels.some(([id]) => id === view.level) ? view.level : "second";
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
              ? p.teamId >= 0 && teamClub(p.teamId) === viewTeam
              : p.teamId === viewTeam)) &&
          (p.name.includes(query) ||
            (teamById(state,p.teamId)?.name ?? "무소속").includes(query)),
      )
      .sort((a, b) =>
        compareRosterPlayers(a, b, field, pro ? level : "total", sort, pro),
      );
  }, [state, viewTeam, field, level, scope, query, sort, pro]);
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
            : scope === "club"
              ? `${teams.find((t) => t.id === viewTeam)?.name ?? ""} 선수`
              : pro
                ? "소속 구단 선수"
                : `${teamById(state,mine.teamId)?.name ?? "우리 학교"} 로스터`}
          <span className="small muted roster-count">{rows.length.toLocaleString()}명</span>
        </h2>
        {onJerseyChange && (
          <JerseyChange state={state} onChange={onJerseyChange} disabled={jerseyDisabled} />
        )}
      </div>
      <div className="roster-controls">
        <div className="segmented" aria-label="선수 범위">
          <button
            className={scope === "team" ? "selected" : ""}
            onClick={() => change({ scope: "team" })}
          >
            {pro ? "소속 팀" : "우리 학교"}
          </button>
          {teams.length > 1 && (
            <button
              className={scope === "club" ? "selected" : ""}
              // 내 군(2군·육성 등)을 이어 쓰면 비어 있는 팀이 많아 다른 팀은 1군부터 보여준다
              onClick={() => scope !== "club" && change({ scope: "club", ...(pro && { level: "first" }) })}
            >
              {pro ? "팀별 선수" : "학교별 선수"}
            </button>
          )}
          <button
            className={scope === "all" ? "selected" : ""}
            onClick={() => change({ scope: "all" })}
          >
            {pro ? "전체" : "전국"}
          </button>
        </div>
        {scope === "club" && (
          <select
            aria-label={pro ? "볼 팀" : "볼 학교"}
            value={viewTeam}
            onChange={(e) => change({ team: Number(e.target.value) })}
          >
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
                {t.id === myTeam ? (pro ? " (소속 팀)" : " (우리 학교)") : ""}
              </option>
            ))}
          </select>
        )}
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
              onClick={() => change({ field: id, sort: "grade" })}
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
            {levels.map(([id, label]) => (
              <button
                key={id}
                className={level === id ? "selected" : ""}
                onClick={() => change({ level: id })}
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
          <option value="number">등번호순</option>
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
        assignments={pro || scope !== "all" ? assignments : undefined}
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
