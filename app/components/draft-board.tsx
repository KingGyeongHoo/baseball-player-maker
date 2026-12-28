import { scoreText } from "../../lib/display";
import { useMemo, type ReactNode } from "react";
import { draftClubs, draftForecast, positionLabel,isPitcher } from "../../lib/sim/engine";
import type { DraftPick, GameState,Player } from "../../lib/sim/types";
import PlayerLink from "./player-link";

function draftPositionGroup(pick:DraftPick,players:Player[]){
  if(isPitcher(pick.role))return '투수';if(pick.role==='포수')return '포수';
  const position=pick.position??pick.scoutingReport?.evaluation?.position??players.find(player=>player.id===pick.playerId)?.position;
  return position==='C'?'포수':position&&['SP','RP','CP'].includes(position)?'투수':position&&['1B','2B','3B','SS'].includes(position)?'내야수':position&&['LF','CF','RF'].includes(position)?'외야수':position==='DH'?'지명타자':'야수';
}

export function DraftForecast({ state, onRecords }: { state: GameState; onRecords?: (id: string) => void }) {
  const forecast = useMemo(() => draftForecast(state), [state]);
  const players = new Map(state.players.map(p => [p.id, p]));
  return <div className="draft-forecast">
    <div className="table-scroll"><table aria-label={`${state.calendar.seasonYear}년 예상 드래프트 TOP10`}>
      <thead><tr><th scope="col">예상 순위</th><th scope="col">선수</th><th scope="col">예상 구단</th><th scope="col">평판</th><th scope="col">평가</th></tr></thead>
      <tbody>{forecast.map(pick => <tr className={pick.playerId === state.playerId ? "my-player-row" : ""} key={pick.playerId}>
        <th scope="row">{pick.overall}</th><td><b><PlayerLink state={state} id={pick.playerId} name={pick.playerName} onRecords={onRecords}/></b><span className="table-school">{pick.teamName} · {positionLabel(players.get(pick.playerId)!)}</span></td>
        <td>{pick.club}</td><td>{scoreText(pick.reputation)}</td><td><b>{scoreText(pick.score)}</b></td>
      </tr>)}</tbody>
    </table></div>
    {!forecast.length && <p className="empty-note">올해 지명 대상인 고3 선수가 없습니다.</p>}
  </div>;
}

export function DraftRoundTable({ picks, playerId, year, onSelect,players=[],renderPlayerName }: { picks: DraftPick[]; playerId: string; year: number; onSelect: (pick: DraftPick) => void;players?:Player[];renderPlayerName?:(id:string,name:string)=>ReactNode }) {
  // Older in-memory results lacked round/slot. Their full ten-pick rounds can
  // still be displayed after a development update without regenerating them.
  const entries = picks.map(pick => ({ ...pick, round: pick.round ?? Math.floor((pick.overall - 1) / 10) + 1, slot: pick.slot ?? (pick.overall - 1) % 10 + 1 }));
  // Read the draw from the saved picks, including archived pre-shuffle results.
  const assigned:(string|undefined)[]=Array(10).fill(undefined);
  for(const pick of entries)if(!assigned[pick.slot-1]&&!assigned.includes(pick.club))assigned[pick.slot-1]=pick.club;
  const unused=draftClubs.filter(club=>!assigned.includes(club));
  const clubs=assigned.map(club=>club??unused.shift()!);
  const cells = new Map(entries.map(pick => [`${pick.round}:${pick.slot}`, pick]));
  const counts = clubs.map((_, i) => entries.filter(pick => pick.slot === i + 1).length);
  const rounds = Math.max(10, ...entries.map(pick => pick.round));
  return <>
    <p className="draft-board-note">총 <b>{picks.length}명 지명</b> · {draftClubs.length}개 구단{renderPlayerName&&" · 이름을 누르면 선수 기록, 칸을 누르면 지명 평가"}</p>
    <div className="table-scroll draft-round-scroll" role="region" aria-label={`${year}년 라운드별 드래프트 결과`} tabIndex={0}>
      <table className="draft-round-table">
        <thead><tr><th scope="col" className="draft-axis"><span>순번 →</span><b>라운드 ↓</b></th>{clubs.map((club, index) => <th key={club} scope="col"><strong>{index + 1}</strong><span>{club}</span><small>{counts[index]}명 지명</small></th>)}</tr></thead>
        <tbody>{Array.from({ length: rounds }, (_, index) => index + 1).map(round => <tr key={round}>
          <th scope="row">{round}라운드</th>{clubs.map((club, index) => {
            const pick = cells.get(`${round}:${index + 1}`);
            return <td key={club} className={pick ? pick.playerId === playerId ? "draft-cell-my" : "" : "draft-cell-ended"}>
              {pick ? <div className="draft-cell">
                <button className="draft-cell-review" onClick={() => onSelect(pick)} aria-label={`${club} ${round}라운드 ${index + 1}순번, 전체 ${pick.overall}순위 ${pick.playerName} 지명 평가 보기`}/>
                <small>전체 {pick.overall}순위</small><b>{renderPlayerName?.(pick.playerId,pick.playerName)??pick.playerName}</b><span>{pick.teamName}</span><em>{draftPositionGroup(pick,players)}</em>
              </div> : <span>지명 종료</span>}
            </td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
