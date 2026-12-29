import type {GameState,Player} from './sim/types';

export const permanentRetiredNumbers = [
  {club:0, number:54, playerName:'김영선'},
  {club:0, number:21, playerName:'박철수'},
  {club:6, number:18, playerName:'선동일'},
  {club:6, number:7, playerName:'이정범'},
  {club:1, number:41, playerName:'김용우'},
  {club:1, number:9, playerName:'이영규'},
  {club:1, number:33, playerName:'박윤택'},
  {club:7, number:22, playerName:'이민수'},
  {club:7, number:10, playerName:'양종혁'},
  {club:7, number:36, playerName:'이상엽'},
  {club:7, number:21, playerName:'오승헌'},
  {club:5, number:35, playerName:'장종헌'},
  {club:5, number:23, playerName:'정명철'},
  {club:5, number:21, playerName:'송재우'},
  {club:5, number:52, playerName:'김대균'},
  {club:9, number:11, playerName:'최동우'},
  {club:9, number:10, playerName:'이대한'},
  {club:3, number:26, playerName:'박강완'},
] as const;

/** 1군·2군에서 다는 번호. 잔류군·육성선수가 100번대를 달고 있으면 그 전에 쓰던 번호(없으면 undefined) */
export const mainJersey=(p:Pick<Player,'jerseyNumber'|'mainJerseyNumber'>)=>p.jerseyNumber!==undefined&&p.jerseyNumber>=100?p.mainJerseyNumber:p.jerseyNumber;
export function reservedJerseys(state:GameState, club:number){
  return [...permanentRetiredNumbers,...(state.proWorld?.retiredNumbers??[]),...(state.savedRetiredNumbers??[])].filter(row=>row.club===club);
}
export const reservedJerseyNumbers=(state:GameState, club:number)=>new Set(reservedJerseys(state,club).map(row=>row.number));
