// 프로 팀 번호 규칙. 팀 번호를 직접 계산하지 말고 이 함수들을 쓴다.
//
// 구단 번호(club)와 군(level)으로 팀 번호(teamId)를 만든다.
// - 일반 구단(0~9):       1군 club, 2군 club+10, 잔류군 club+20, 육성 club+30
// - 2군 전용 구단(10~99): 2군 club+100, 잔류군 club+200, 육성 club+300 (1군은 없다)
// - 무소속·은퇴:          -1
//
// 단계 0에서는 2군 전용 구단이 아직 없으므로 기존 0~39 번호와 결과가 같다.

export const regularClubCount=10;
/** 0=1군, 1=2군, 2=잔류군, 3=육성 */
export type TeamLevelIndex=0|1|2|3;

const extra=(id:number)=>id>=100;
/** 팀 번호의 구단 번호. 무소속(-1)은 -1 */
export const teamClub=(id:number)=>id<0?-1:extra(id)?id%100:id%10;
/** 팀 번호의 군. 무소속(-1)은 -1 */
export const teamLevel=(id:number):TeamLevelIndex|-1=>id<0?-1:(extra(id)?Math.floor(id/100):Math.floor(id/10)) as TeamLevelIndex;
/** 구단의 해당 군 팀 번호 */
export const clubTeam=(club:number,level:TeamLevelIndex)=>club<regularClubCount?club+level*10:club+level*100;
/** 1군이 있는 일반 구단인가 */
export const hasFirstTeam=(club:number)=>club>=0&&club<regularClubCount;

/** 구단 소속(무소속 아님) */
export const isProTeam=(id:number)=>id>=0&&teamLevel(id)>=0&&teamLevel(id)<=3;
export const isFirstTeam=(id:number)=>id>=0&&teamLevel(id)===0;
export const isSecondTeam=(id:number)=>id>=0&&teamLevel(id)===1;
/** 2군 이하(2군·잔류군·육성) */
export const isLowerTeam=(id:number)=>id>=0&&teamLevel(id)>=1;
/** 잔류군·육성 */
export const isReserveTeam=(id:number)=>id>=0&&teamLevel(id)>=2;
export const isThirdTeam=(id:number)=>id>=0&&teamLevel(id)===2;
export const isDevelopmentalTeam=(id:number)=>id>=0&&teamLevel(id)===3;
/** 1군 또는 2군(공식 경기 팀) */
export const isGameTeam=(id:number)=>id>=0&&teamLevel(id)<=1;

export const firstTeamOf=(club:number)=>clubTeam(club,0);
export const secondTeamOf=(club:number)=>clubTeam(club,1);
export const thirdTeamOf=(club:number)=>clubTeam(club,2);
export const developmentalTeamOf=(club:number)=>clubTeam(club,3);
/** 두 팀 번호가 같은 구단인가(둘 다 소속일 때만) */
export const sameClub=(a:number,b:number)=>a>=0&&b>=0&&teamClub(a)===teamClub(b);
/** 선수 팀 번호가 해당 구단 소속인가 */
export const inClub=(id:number,club:number)=>id>=0&&teamClub(id)===club;
