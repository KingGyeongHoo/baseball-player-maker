import {mainJersey,reservedJerseyNumbers} from '../permanent-retired-numbers';
import {getPlayer,emptyRecord} from "./engine";
import {retirementEligibility,retirementHonorRules} from './retirement-honors';
import {meetsCareerRegistration} from './pro-career-evaluation';
import {clubName,proNews,proNotice} from "./pro-world";
import type {GameState,Player} from "./types";
import {teamClub} from "./team-ids";

// 리그 화면의 "그해 은퇴 선수" 명단용으로 은퇴 시점의 요약을 그 시즌 보관 기록에 남긴다(소속 해제 전에 호출)
export const recordSeasonRetiree=(s:GameState,p:Player,reason:string)=>{
  const w=s.proWorld,pro=p.professional;if(!w||!pro)return;
  const season=w.seasons.find(row=>row.year===w.year);if(!season)return;
  const retirees=season.retirees??=[];if(retirees.some(row=>row.playerId===p.id))return;
  // 프로 연차는 그 선수의 입단 연도부터 센다(게임 시작 전부터 뛴 베테랑은 나이로 역산된 rookieYear 기준)
  const lastYear=Math.max(w.year-pro.unattachedYears,...pro.service.map(row=>row.to));
  // 방출 후 무소속으로 은퇴했어도 마지막으로 몸담은 구단을 남긴다
  const lastClub=[...pro.service].sort((x,y)=>x.to-y.to||x.from-y.from).at(-1)?.club;
  retirees.push({playerId:p.id,name:p.name,age:p.age??19,position:p.position,club:p.teamId>=0?teamClub(p.teamId):lastClub??-1,proYears:Math.max(1,lastYear-pro.rookieYear+1),reason});
};

// 시즌 결산 연도 뒤로 계약이 남아 있으면 노장 은퇴를 미룬다(본인 은퇴 선택·부상 은퇴는 그대로)
export const retirementDeferredByContract=(p:Player,year:number)=>{
  const contract=p.professional?.contract;
  return p.professional?.employment==='active'&&!!contract&&contract.endYear>year;
};

export function veteranRetirementReason(p:Player,year:number){
  const age=p.age??19,pro=p.professional;
  if(age<36||!pro||pro.employment==='retired')return;
  const rows=pro.assessments??[];
  const latest=rows.find(row=>row.year===year);
  if(!latest)return;
  if(age>=42){
    const rank=latest.seasonRank,first=rank?.level==='first'&&meetsCareerRegistration(latest.honorRegistration);
    // 46세 이상: 1군 보직별 시즌 순위 TOP 10 / 44~45세: S 평가 / 42~43세: S·A 평가 (모두 1군 등록 기준 필수)
    if(age>=46){
      if(!first||rank!.rank>10)return `${age}세 시즌에 1군 등록 기준과 보직별 시즌 순위 TOP 10을 함께 충족하지 못해 은퇴했습니다.`;
      return;
    }
    const grades=age>=44?['S']:['S','A'];
    if(!first||!grades.includes(rank!.grade))return `${age}세 시즌에 1군 등록 기준과 ${grades.join('·')} 시즌 평가를 함께 충족하지 못해 은퇴했습니다.`;
    return;
  }
  const required=age>=40?2:3;
  const lowestPassingGrade=age>=40?'B':'C';
  const poorGrades=age>=40?['C','D','E','F']:['D','E','F'];
  // 처음부터 있던 노장은 리그가 만들어지기 전의 부진한 시즌도 이어서 센다
  const recordedFrom=Math.min(...rows.map(row=>row.year)),prior=pro.priorLowSeasons??0;
  for(let offset=0;offset<required;offset++){
    const row=rows.find(row=>row.year===year-offset);
    if(!row){if(recordedFrom-(year-offset)>0&&recordedFrom-(year-offset)<=prior)continue;return;}
    const low=poorGrades.includes(row.seasonRank?.grade??row.grade);
    if(!low&&meetsCareerRegistration(row.honorRegistration))return;
  }
  return `${age}세 시즌까지 ${required}시즌 연속으로 1군 등록 기준을 충족하지 못했거나 시즌 평가가 ${lowestPassingGrade}에 미치지 못했습니다.`;
}

export function archiveProfessionalSeason(s:GameState,p:Player){
  const year=s.calendar.seasonYear;if(p.career.some(r=>r.year===year))return;
  p.career.push({year,grade:p.grade,careerMode:"pro",age:p.age,records:structuredClone(p.seasonStats),stats:{...p.stats},schoolId:p.teamId,
    schoolName:p.teamId<0?"무소속":clubName(s,teamClub(p.teamId)),byLevel:structuredClone(p.seasonByLevel!),postseason:structuredClone(p.seasonPostseason??emptyRecord()),farmPostseason:structuredClone(p.seasonFarmPostseason??emptyRecord()),spring:structuredClone(p.seasonSpring??emptyRecord()),byClub:structuredClone(p.seasonByClub??{})});
}

export function registerRetiredNumber(s:GameState,p:Player,eligibility=retirementEligibility(s,p)){
  const w=s.proWorld,pro=p.professional;if(!w||!pro)return;
  const existing=w.retiredNumbers?.find(row=>row.playerId===p.id);if(existing)return existing;
  const {club,criteria,score,grade}=eligibility,number=mainJersey(p);
  if(!eligibility.retiredNumber||club===undefined||!criteria||!Number.isInteger(number)||number!<1||number!>99||reservedJerseyNumbers(s,club).has(number!))return;
  const honor={club,number:number!,playerId:p.id,playerName:p.name,date:s.date,score:score??Math.min(100,criteria.clubWar+criteria.awardBonus),...(score===null?{}:{grade}),criteria};
  (w.retiredNumbers??=[]).push(honor);
  proNews(s,`${clubName(s,club)} · ${p.name}의 등번호 ${number}번을 영구결번으로 지정했습니다.`,`retired-number:${p.id}`);
  return honor;
}

export function registerRetirementFarewell(s:GameState,p:Player){
  const w=s.proWorld!,eligibility=retirementEligibility(s,p),tour=eligibility.tour;
  if(eligibility.club!==undefined&&(eligibility.ceremony||tour)){
    const honors=w.retirementHonors??=[];
    if(!honors.some(row=>row.playerId===p.id))honors.push({club:eligibility.club,playerId:p.id,playerName:p.name,date:s.date,score:eligibility.score,grade:eligibility.grade,seasons:eligibility.seasons,consecutive:eligibility.consecutive,...(eligibility.debutSeasons>=retirementHonorRules.debutCeremony?{debutClubSeasons:eligibility.debutSeasons}:{}),ceremony:eligibility.ceremony,tour:!!tour});
    if(eligibility.ceremony)proNews(s,`${clubName(s,eligibility.club)} · ${p.name}의 은퇴식을 열었습니다.`,`retirement-ceremony:${p.id}`);
    if(tour)proNews(s,`${clubName(s,eligibility.club)} · ${p.name}의 은퇴 투어 예우를 확정했습니다.`,`retirement-tour:${p.id}`);
  }
  return eligibility;
}
export function retireProfessional(s:GameState,reason="시즌 결산에서 은퇴를 선택했습니다."){
  const w=s.proWorld!,p=getPlayer(s),pro=p.professional!;if(w.retired)return;
  archiveProfessionalSeason(s,p);const contract=pro.contract,forfeited=contract?Math.max(0,contract.endYear-w.year)*contract.salary:0;
  const eligibility=registerRetirementFarewell(s,p),honor=registerRetiredNumber(s,p,eligibility);
  recordSeasonRetiree(s,p,reason);
  if(p.teamId>=0)pro.movements.push({date:s.date,from:teamClub(p.teamId),to:null,kind:"은퇴",reason});
  pro.employment="retired";pro.contract=null;p.teamId=-1;w.stage="retired";s.phase="ended";
  if(p.injuryRetirement)p.injuryRetirement.handled=true;
  if(w.market){w.market.offers=[];w.market.settled=true;}
  delete w.resumeCampAfterAwards;
  delete w.pendingRetirement;
  delete w.offseasonContinuation;
  const proYears=p.career.filter(row=>row.careerMode==="pro").length,clubs=new Set(pro.service.map(v=>v.club)).size;
  w.retired={date:s.date,reason,forfeited,summary:`${pro.entry==="developmental"?"신고선수":pro.entry==="pohang"?"포항 웨일즈 선수":"지명 선수"}로 시작해 프로 ${proYears}시즌, ${clubs}개 구단의 기록을 남겼습니다.${p.proContract?.convertedDate?` ${p.proContract.convertedDate} 정식 전환을 이뤘습니다.`:""}${pro.firsts.debut?` 첫 1군 출전은 ${pro.firsts.debut}입니다.`:" 1군 정착을 향한 도전도 커리어에 남습니다."}`};
  proNotice(s,`retirement:${w.year}`,`${p.name} 선수 은퇴`,`${reason}\n\n${w.retired.summary}`);
  // Announce only the highest farewell after the retirement notice is confirmed.
  const farewell=honor?{title:`${clubName(s,honor.club)} ${honor.number}번 영구결번`,message:`${clubName(s,honor.club)}에서 남긴 활약을 기려 ${p.name}의 ${honor.number}번을 영구결번으로 지정했습니다.`}
    :eligibility.tour?{title:`${p.name}의 은퇴 투어`,message:`${p.name}의 오랜 활약을 기리며 은퇴 투어 예우를 확정했습니다.`}
    :eligibility.ceremony?{title:`${p.name}의 은퇴식`,message:`${clubName(s,eligibility.club!)}에서 함께한 시간을 기리는 은퇴식을 열었습니다.`}:undefined;
  if(farewell)proNotice(s,`retirement-honor:${w.year}`,farewell.title,`${farewell.message}\n\n통산 기록을 확인한 뒤 커리어를 저장하거나 새 선수를 만들 수 있습니다.`);
}
