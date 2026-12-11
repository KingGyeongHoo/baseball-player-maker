import {ovr,positions,roleFor} from "../../lib/sim/engine";
import {scoreText} from "../../lib/display";
import {positionRivals} from "../../lib/sim/pro-positions";
import {proSelectionScore} from "../../lib/sim/pro-selection";
import {proSquad,squadLabel} from "../../lib/sim/pro-squads";
import type {GameState,Player,Position} from "../../lib/sim/types";
import GradeBadge from "./grade-badge";

// 포지션별로 보여줄 경쟁자 수(내 선수 제외)
const RIVAL_LIMIT=5;

type CompetitionRow={player:Player;score:number;mine:boolean;rank:number};
type Competition={rows:CompetitionRow[];myRank:number;total:number};

// 해당 포지션 기준 출전평가 점수로 경쟁자를 정렬하고, 내 선수도 같은 기준으로 끼워 넣는다
const competition=(state:GameState,mine:Player,position:Position):Competition=>{
  const score=(p:Player)=>proSelectionScore(p,roleFor(position),position);
  const myScore=score(mine);
  const rivals=positionRivals(state.players,mine,position).filter(p=>p.id!==mine.id)
    .map(p=>({player:p,score:score(p),mine:false}))
    .sort((a,b)=>b.score-a.score||a.player.id.localeCompare(b.player.id));
  // 동점이면 내 선수를 앞에 둔다(내 순위 = 나보다 점수가 높은 경쟁자 수 + 1)
  const myRank=rivals.filter(row=>row.score>myScore).length+1;
  const ranked=rivals.map((row,index)=>({...row,rank:index+1+(index+1>=myRank?1:0)}));
  const rows=[...ranked.slice(0,RIVAL_LIMIT),{player:mine,score:myScore,mine:true,rank:myRank}].sort((a,b)=>a.rank-b.rank);
  return {rows,myRank,total:rivals.length+1};
};

const SquadBadge=({teamId}:{teamId:number})=>
  <span className={`position-offer-squad squad-${proSquad(teamId)??"none"}`}>{squadLabel(teamId).replace(/\(.*\)$/,"")}</span>;

const CompetitionCard=({state,mine,position,offer}:{state:GameState;mine:Player;position:Position;offer:boolean})=>{
  const {rows,myRank,total}=competition(state,mine,position);
  return <section className="position-offer-card" aria-label={`${offer?"제안":"현재"} 포지션 ${positions[position]} 경쟁`}>
    <header className="position-offer-head">
      <h3><span className={`position-offer-tag${offer?" offer":""}`}>{offer?"제안":"현재"}</span>{positions[position]}</h3>
      <span className="position-offer-rank">내 순위 <b>{myRank}</b> / {total}명</span>
    </header>
    {total>1?<div className="table-scroll"><table>
      <thead><tr><th>순위</th><th className="name">선수</th><th>나이</th><th>소속</th><th>OVR</th><th>출전 등급</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.player.id} className={row.mine?"my-player-row":undefined}>
        <td>{row.rank}</td>
        <td className="name">{row.player.name}{row.mine&&<span className="position-offer-me">나</span>}</td>
        <td className="age">{row.player.age}</td>
        <td><SquadBadge teamId={row.player.teamId}/></td>
        <td className="ovr">{scoreText(ovr(row.player,false))}</td>
        <td><GradeBadge score={row.score} pro label="출전평가"/></td>
      </tr>)}</tbody>
    </table></div>:<p className="position-offer-empty">같은 구단에 이 포지션 경쟁자가 없습니다.</p>}
  </section>;
};

// 새 수비 위치 제안 때 현재 포지션과 제안 포지션의 구단 내 경쟁 상황을 비교해서 보여준다
const PositionOfferCompetition=({state,player,target}:{state:GameState;player:Player;target:Position})=>
  <div className="position-offer-competition">
    <CompetitionCard state={state} mine={player} position={player.position} offer={false}/>
    <CompetitionCard state={state} mine={player} position={target} offer/>
    <p className="position-offer-note">구단 1·2·3군 전체 기준이며, 출전 등급은 각 포지션 기준 출전평가 점수입니다. 상위 {RIVAL_LIMIT}명과 내 순위를 표시합니다.</p>
  </div>;

export default PositionOfferCompetition;
