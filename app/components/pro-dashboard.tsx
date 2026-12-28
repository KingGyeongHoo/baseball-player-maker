import {proGameTeam} from '../../lib/sim/pro-farm-roster';
import {nationalAway,nationalRules} from '../../lib/sim/national-teams';
import type {ReactNode} from "react";
import {addDays,getPlayer} from "../../lib/sim/engine";
import type {GameState} from "../../lib/sim/types";
import {isLowerTeam,teamClub} from "../../lib/sim/team-ids";
import CareerDashboard from "./career-dashboard";
import PlayerAbilities from "./player-abilities";
import {salaryText} from "./pro-career-panels";
import PostseasonView from "./postseason-view";
import {farmPostseasonActive} from '../../lib/sim/pro-farm-postseason';
import {squadLabel} from "../../lib/sim/pro-squads";
import {allstarDates} from "../../lib/sim/pro-allstar-calendar";
import {teamById} from "../../lib/sim/club-names";
import {militaryProfileStatus,militaryTeamName} from "../../lib/military-display";

function ProWeekSchedule({state}:{state:GameState}) {
  const player=getPlayer(state);
  return <div className="week-schedule">{Array.from({length:7},(_,i)=>{
    const date=addDays(state.date,i),game=state.calendar.events.find(g=>g.date===date&&[g.homeTeamId,g.awayTeamId].includes(g.exhibition==='spring'?teamClub(player.teamId):proGameTeam(player))&&!nationalAway(state,player,date));
    const opponent=game?teamById(state,game.homeTeamId===(game.exhibition==='spring'?teamClub(player.teamId):proGameTeam(player))?game.awayTeamId:game.homeTeamId):undefined;
    const allstar=state.careerMode==="pro"?allstarDates(state.calendar.seasonYear):undefined;
    const selected=player.professional?.allstarHistory?.find(row=>row.year===state.calendar.seasonYear&&!row.withdrawn);
    const allstarLabel=allstar&&(date===allstar.second||date===allstar.first)?`${date===allstar.first?"":"2군 "}올스타${selected&&allstar[selected.level]===date?" · 출전":""}`:allstar&&date>=allstar.restStart&&date<=allstar.restEnd?"올스타 휴식기":null;
    const stove=state.proWorld?.stove;
    const national=state.nationalTeams?.find(row=>nationalAway(state,player,date)&&date>=row.start&&date<=row.end&&row.roster.some(p=>p.id===player.id));
    const international=national?.tournament?.games.find(g=>g.date===date&&[g.homeTeamId,g.awayTeamId].includes(0));
    const nationalLabel=national?nationalRules[national.kind].name+(international?' · '+national.tournament!.countries[international.homeTeamId===0?international.awayTeamId:international.homeTeamId].name:' · 훈련·휴식'):'';
    const label=national?nationalLabel:stove?(stove.closed?"계약 마무리·휴식":date===stove.nextUpdate?"시장 갱신":"스토브리그"):allstarLabel??(game?`${game.competitionId.startsWith('pro-farm-playoffs-')?'2군 PS · ':game.competitionId.startsWith('pro-playoffs-')?'PS · ':game.exhibition==='spring'?'시범 · ':''}${game.homeTeamId===(game.exhibition==='spring'?teamClub(player.teamId):proGameTeam(player))?"홈":"원정"} · ${opponent?.shortName??opponent?.name??"대진 미정"}`:state.calendar.trainingDays.includes(date)?"훈련":"휴식");
    const dow=new Date(date+"T00:00:00Z").getUTCDay();
    return <div key={date} className={`schedule-day ${i===0?"today":""} ${game?"game-day":""}`} title={`${date} · ${label}`}><span>{["SUN","MON","TUE","WED","THU","FRI","SAT"][dow]}</span><b>{Number(date.slice(-2))}</b><small>{label}</small><i/></div>;
  })}</div>;
}

export default function ProDashboard({state,onTab,onRecords,onTraining,trainingDisabled,records,notice}:{
  state:GameState;onTab:(tab:"roster"|"records"|"league"|"career")=>void;onRecords?:(id:string)=>void;onTraining:()=>void;trainingDisabled:boolean;records:ReactNode;notice?:ReactNode;
}) {
  const p=getPlayer(state),world=state.proWorld,pro=p.professional,contract=pro?.contract;
  const level=squadLabel(p.teamId);
  const year=pro?Math.max(1,(world?.year??state.calendar.seasonYear)-pro.rookieYear+1):null;
  const registration=state.careerMode==="pro"?level:"대학",military=militaryProfileStatus(state,p);
  const stages={camp:"스프링캠프",regular:"정규 시즌",postseason:"포스트시즌",summary:"시즌 결산",offseason:world?.stove?.closed?"1월 계약 마무리":"스토브리그",retired:"은퇴"};
  return <div className="pro-career-dashboard"><CareerDashboard state={state}
    onTab={tab=>onTab(tab==="games"?"league":tab)} onTraining={onTraining} trainingDisabled={trainingDisabled}
    profileMeta={<>{militaryTeamName(state,p,teamById(state,p.teamId)?.name??"무소속")} · {p.age??19}세{year?` · 프로 ${year}년차`:""}</>}
    profileExtra={military&&<div className="overview-military"><span>병역</span><b>{military.status}</b>{military.detail&&<small>{military.detail}</small>}</div>}
    profileBadge={<span className={`pro-registration-badge ${registration==="1군"?"first":""}`}>{registration}{p.proContract?.status==="developmental"?" · 신고":""}</span>}
    teamActionLabel="선수·로스터 ↗" scheduleActionLabel="리그 순위 ↗" records={records} schedule={<ProWeekSchedule state={state}/>} abilities={<PlayerAbilities player={p} detailsOnly/>}
    summary={<><PostseasonView state={state} onRecords={onRecords} initialLevel={isLowerTeam(p.teamId)?"second":"first"}/> {world&&<div className="pro-dashboard-summary" aria-label="프로 목표와 계약 요약">
      <button type="button" onClick={()=>onTab("career")}><span>현재 목표 <small>목표 설정 ↗</small></span><b>{world.customGoal??world.goal}</b><em>{isLowerTeam(p.teamId)&&farmPostseasonActive(state)?'2군 포스트시즌':stages[world.stage]}</em></button>
      <button type="button" onClick={()=>onTab("career")}><span>계약 <small>계약 보기 ↗</small></span><b>{contract?salaryText(contract.salary):"무소속 · 새 기회 준비"}</b><em>{contract?`${contract.endYear}년까지 · 연봉`:"입단 제안 확인"}</em></button>
    </div>}{notice}</>}/></div>;
}
