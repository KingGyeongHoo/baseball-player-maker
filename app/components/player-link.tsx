import type {GameState} from "../../lib/sim/types";
import {hasPlayerRecords} from "../../lib/record-archive";

/** 누르면 그 선수의 연도별 기록을 여는 이름. 은퇴·졸업해 보관된 선수도 열리고, 볼 기록이 없는 선수는 글자만 보인다 */
export default function PlayerLink({state,id,name,onRecords}:{state:GameState;id?:string;name:string;onRecords?:(id:string)=>void}){
  return id&&onRecords&&hasPlayerRecords(state,id)?<button className="player-name-button" onClick={()=>onRecords(id)}>{name}</button>:<>{name}</>;
}
