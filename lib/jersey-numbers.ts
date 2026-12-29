import {mainJersey,reservedJerseyNumbers,reservedJerseys} from './permanent-retired-numbers';
import {isReserveTeam,sameClub,teamClub} from "./sim/team-ids";
import {hash} from "./sim/engine";
import {startingAssignments} from "./roster-status";
import {cloneGameState} from "./sim/state-clone";
import type {GameState,Player,Position} from "./sim/types";

/** 프로 1군·2군은 1~69번, 잔류군·육성선수는 100번대를 단다. 예전에 확정된 70번 이상의 영구결번·은퇴 기록은 그대로 둔다 */
export const proJerseyMax=69;
const mainJerseys:[number,number]=[1,proJerseyMax],reserveJerseys:[number,number]=[100,199];
const numbersBetween=([min,max]:[number,number])=>Array.from({length:max-min+1},(_,i)=>min+i);
const within=(n:number|undefined,[min,max]:[number,number])=>Number.isInteger(n)&&n!>=min&&n!<=max;
/** 이 선수가 달 수 있는 번호 범위 */
function jerseyRange(state:GameState,p:Player):[number,number]{
  if(state.careerMode==="pro")return isReserveTeam(p.teamId)?reserveJerseys:mainJerseys;
  return state.careerMode?[1,99]:[11,p.id===state.playerId?23:99];
}
/** 소속(1·2군 / 잔류군·육성)에 맞지 않는 번호를 단 선수가 있는가(번호 규칙이 바뀌기 전 저장) */
export const needsJerseyUpgrade=(state:GameState)=>state.players.some(p=>p.jerseyNumber===undefined||state.careerMode==="pro"&&p.teamId>=0&&!within(p.jerseyNumber,jerseyRange(state,p)));

export const schoolStarterNumbers:Partial<Record<Position,number>>={SP:1,C:2,"1B":3,"2B":4,"3B":5,SS:6,LF:7,CF:8,RF:9,CP:10};
export function randomJerseyNumber(mode:"school"|"pro",previous?:number|null,random= Math.random) {
  const min=mode==="school"?11:1,max=mode==="school"?23:proJerseyMax;
  const pool=numbersBetween([min,max]).filter(n=>n!==previous);
  return pool[Math.min(pool.length-1,Math.max(0,Math.floor(random()*pool.length)))];
}
export function syncJerseyNumbers(state:GameState,releaseFreshmen=false) {
  const mode=state.careerMode?"pro":"school",groups=new Map<string,typeof state.players>();
  for(const p of state.players){
    if(releaseFreshmen||mode==="pro")delete p.freshmanReserve;
    const key=p.teamId<0?p.id:String(mode==="pro"&&state.careerMode==="pro"?teamClub(p.teamId):p.teamId);
    const group=groups.get(key)??[];group.push(p);groups.set(key,group);
  }
  for(const roster of groups.values()){
    const slots=mode==="school"?startingAssignments(roster):new Map<string,Position>();
    const club=state.careerMode==="pro"&&roster[0].teamId>=0?teamClub(roster[0].teamId):-1;
    const used=reservedJerseyNumbers(state,club);
    for(const p of roster){
      if(p.jerseyKind!==mode)delete p.jerseyNumber;
      p.jerseyKind=mode;
      const slot=slots.get(p.id),fixed=slot?schoolStarterNumbers[slot]:undefined;
      if(fixed!==undefined){p.jerseyNumber=fixed;used.add(fixed);}
    }
    const reserves=roster.filter(p=>!schoolStarterNumbers[slots.get(p.id)!]).sort((a,b)=>a.id.localeCompare(b.id));
    if(state.careerMode==="pro")for(const p of reserves){
      if(club<0){
        // 팀을 떠나면 1·2군에서 달던 번호로 돌아가고, 새 구단에 들어갈 때까지 바꾸지 않는다
        if(p.jerseyNumber!==undefined&&p.mainJerseyNumber!==undefined)p.jerseyNumber=mainJersey(p);
        delete p.mainJerseyNumber;
      }else if(isReserveTeam(p.teamId)&&within(p.jerseyNumber,mainJerseys))p.mainJerseyNumber=p.jerseyNumber;
    }
    const keeps=(p:Player)=>club<0&&mode==="pro"?p.jerseyNumber!==undefined:within(p.jerseyNumber,jerseyRange(state,p));
    // 내 선수부터, 쓰던 번호 → 잔류군에 가기 전 번호 → 빈 번호 순으로 정한다
    for(const mine of [true,false]){
      const waiting=reserves.filter(p=>{
        if((p.id===state.playerId)!==mine)return false;
        if(!keeps(p)||used.has(p.jerseyNumber!))return true;
        used.add(p.jerseyNumber!);return false;
      }).filter(p=>{
        const n=p.mainJerseyNumber;
        if(club<0||isReserveTeam(p.teamId)||!within(n,mainJerseys)||used.has(n!))return true;
        p.jerseyNumber=n;used.add(n!);return false;
      });
      for(const p of waiting){
        const all=numbersBetween(jerseyRange(state,p)),free=all.filter(n=>!used.has(n));
        // 동료가 쓰거나 1·2군에 돌아오면 다시 달 번호는 되도록 비워 둔다
        const kept=new Set(roster.flatMap(q=>q.id===p.id?[]:[q.jerseyNumber,q.mainJerseyNumber])),open=free.filter(n=>!kept.has(n));
        const pool=open.length?open:free.length?free:all;
        p.jerseyNumber=pool[hash(`${state.seed}:${p.id}:${mode}:jersey`)%pool.length];
        used.add(p.jerseyNumber);
      }
    }
    for(const p of roster)if(!isReserveTeam(p.teamId))delete p.mainJerseyNumber;
  }
  return state;
}
export type JerseyOption={number:number;current?:true;/** 이 번호를 쓰는 팀 동료 */holder?:{id:string;name:string};/** 영구결번의 주인공 */retired?:string};
/** 커리어 진행 중 등번호를 바꿀 수 없는 이유 */
export function jerseyChangeBlock(state:GameState):string|undefined{
  if(state.proWorld?.stage==="retired")return "은퇴한 선수의 등번호는 바꿀 수 없습니다.";
  if(state.careerMode)return;
  const p=state.players.find(p=>p.id===state.playerId)!,slot=startingAssignments(state.players.filter(q=>q.teamId===p.teamId)).get(p.id);
  if(slot&&schoolStarterNumbers[slot]!==undefined)return "고교 주전은 포지션 번호를 답니다.";
}
/** 내 선수가 고를 수 있는 번호와 지금 쓰는 사람. 고교 후보는 11~23번, 프로 1·2군은 1~69번, 잔류군·육성선수는 100번대다 */
export function jerseyOptions(state:GameState):JerseyOption[]{
  const p=state.players.find(p=>p.id===state.playerId)!,pro=state.careerMode==="pro";
  const holders=new Map(state.players.filter(q=>q.id!==p.id&&q.teamId>=0&&(pro?sameClub(q.teamId,p.teamId):q.teamId===p.teamId)).map(q=>[q.jerseyNumber,q]));
  const retired=new Map((pro&&p.teamId>=0?reservedJerseys(state,teamClub(p.teamId)):[]).map(row=>[row.number,row.playerName]));
  return numbersBetween(jerseyRange(state,p)).map(number=>{
    const holder=holders.get(number);
    return {number,...(p.jerseyNumber===number&&{current:true as const}),...(holder&&{holder:{id:holder.id,name:holder.name}}),...(retired.has(number)&&{retired:retired.get(number)!})};
  });
}
/** 등번호를 바꾼 새 상태. 팀 동료가 쓰는 번호면 서로 맞바꾼다 */
export function changePlayerJersey(state:GameState,number:number):GameState{
  const blocked=jerseyChangeBlock(state);if(blocked)throw new Error(blocked);
  const option=jerseyOptions(state).find(o=>o.number===number);
  if(!option)throw new Error("등번호 범위를 확인해 주세요.");
  if(option.retired)throw new Error("해당 구단의 영구결번은 사용할 수 없습니다.");
  if(option.current)return state;
  const next=cloneGameState(state),p=next.players.find(p=>p.id===next.playerId)!,holder=option.holder&&next.players.find(q=>q.id===option.holder!.id);
  if(holder)holder.jerseyNumber=p.jerseyNumber;
  p.jerseyNumber=number;
  return syncJerseyNumbers(next);
}
export function choosePlayerJersey(state:GameState,number?:number) {
  const p=state.players.find(p=>p.id===state.playerId)!;
  if(number!==undefined){
    const school=!state.careerMode,reserve=state.careerMode==="pro"&&isReserveTeam(p.teamId),[min,max]=reserve?mainJerseys:jerseyRange(state,p);
    if(!Number.isInteger(number)||number<min||number>max)throw new Error("등번호 범위를 확인해 주세요.");
    if(state.careerMode==="pro"&&p.teamId>=0&&reservedJerseyNumbers(state,teamClub(p.teamId)).has(number))throw new Error("해당 구단의 영구결번은 사용할 수 없습니다.");
    p.jerseyKind=school?"school":"pro";
    // 잔류군·육성선수로 시작하면 고른 번호는 1·2군에 올라갈 때 단다
    if(reserve){p.mainJerseyNumber=number;delete p.jerseyNumber;return syncJerseyNumbers(state);}
    p.jerseyNumber=number;
    for(const other of state.players)if(other.id!==p.id&&other.jerseyNumber===number&&(school?other.teamId===p.teamId:sameClub(other.teamId,p.teamId)))delete other.jerseyNumber;
  }
  return syncJerseyNumbers(state);
}
