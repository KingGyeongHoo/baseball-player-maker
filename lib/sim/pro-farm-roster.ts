import type {GameState,Player} from "./types";
import {inClub,isDevelopmentalTeam,isLowerTeam,isReserveTeam,isThirdTeam,secondTeamOf,teamClub} from "./team-ids";

// Registration and the competition played are separate. Third-team and
// developmental players can play farm games without second-team registration.
export const proGameTeam=(p:Player)=>isReserveTeam(p.teamId)?secondTeamOf(teamClub(p.teamId)):p.teamId;
export const farmSelectionTier=(p:Player)=>isThirdTeam(p.teamId)?1:isDevelopmentalTeam(p.teamId)?2:0;
export const farmAssignmentPosition=(p:Player)=>p.position;
export function farmGameRoster(s:GameState,team:number){
  const club=teamClub(team);
  return s.players.filter(p=>p.professional?.employment!=="retired"&&p.professional?.employment!=="freeAgent"
    &&isLowerTeam(p.teamId)&&inClub(p.teamId,club));
}
