import type {GameState,Player} from './types';
import {BASE_SALARY,contractFor} from './pro-world';
import {MIN_PRO_SALARY} from './pro-contract-rules';
import {POHANG_CLUB,isLowerTeam,inClub,isDevelopmentalTeam,isReserveTeam,developmentalTeamOf,teamClub,isSecondTeam,thirdTeamOf} from './team-ids';

export const conversionYear=(p:Player)=>p.proContract?.status==='regular'&&p.proContract.convertedDate?Number(p.proContract.convertedDate.slice(0,4)):undefined;
function prematurePlayerConversion(s:GameState,p:Player){
  const pro=p.professional,contract=pro?.contract,date=p.proContract?.convertedDate;
  if(p.id!==s.playerId||!s.proWorld||s.proWorld.seasonClosed||!['camp','regular','postseason'].includes(s.proWorld.stage)||s.careerEvent||s.pendingEventOutcome
    ||p.proContract?.status!=='regular'||pro?.employment!=='active'||!isLowerTeam(p.teamId)||!date||Number(date.slice(0,4))!==s.calendar.seasonYear||!contract||pro.salaries.some(row=>row.year===s.calendar.seasonYear))return;
  const last=contract.segments.at(-1),previous=contract.segments.at(-2);
  if(last?.from!==date||last.salary!==BASE_SALARY||!previous||![30_000_000,MIN_PRO_SALARY].includes(previous.salary)||contract.salary!==BASE_SALARY)return;
  return {contract,date,salary:previous.salary};
}
function falseConversionRelease(s:GameState,p:Player){
  const pro=p.professional,year=conversionYear(p),denied=pro?.nonRenewal;
  if(!pro||pro.employment!=='freeAgent'||pro.contract||year!==s.calendar.seasonYear||!s.proWorld?.seasonClosed||!['summary','offseason'].includes(s.proWorld.stage)||denied?.year!==year||denied.kind!=='reserve')return;
  const row=pro.assessments?.find(r=>r.year===year),last=pro.movements.at(-1);
  if(!row?.salary||!last||last.kind!=='방출'||last.from!==denied.club||last.reason!==denied.reason||!last.reason.includes('잔류군·신고선수'))return;
  if(pro.guarantees?.some(r=>r.club===denied.club&&r.year>year!))return;
  const members=s.players.filter(q=>inClub(q.teamId,denied.club)&&q.professional?.employment==='active');
  if(members.length>=75||members.filter(q=>isLowerTeam(q.teamId)).length>=45)return;
  return {year:year!,club:denied.club,salary:row.salary,last};
}
export function needsConversionRepair(s:GameState){
  return s.careerMode==='pro'&&!!s.proWorld&&!s.matchProgress&&!s.weekProgress&&s.players.some(p=>p.proContract?.status==='regular'&&p.professional?.employment==='active'&&isDevelopmentalTeam(p.teamId)||!!falseConversionRelease(s,p)||!!prematurePlayerConversion(s,p));
}
export function repairConversionRegistrations(s:GameState){
  if(s.matchProgress||s.weekProgress)return false;
  let changed=false;
  for(const p of s.players){
    const early=prematurePlayerConversion(s,p);
    if(early){
      p.proContract!.status='developmental';delete p.proContract!.convertedDate;early.contract.segments.pop();early.contract.salary=early.salary;
      if(isReserveTeam(p.teamId)){p.teamId=developmentalTeamOf(teamClub(p.teamId));p.professional!.lastRegistration=p.proContract!.joinedDate;}
      if(s.postSchool?.pro)s.postSchool.pro.level=isSecondTeam(p.teamId)?'second':'developmental';
      if(s.proWorld!.goal==='1군 승격')s.proWorld!.goal='정식 선수 전환';
      const prematureNotice=(notice:NonNullable<GameState['careerNotice']>|null|undefined)=>notice?.kind==='registered'&&notice.date===early.date;
      s.noticeQueue=(s.noticeQueue??[]).filter(notice=>!prematureNotice(notice));
      if(prematureNotice(s.careerNotice))s.careerNotice=s.noticeQueue.shift();
      s.proWorld!.news=s.proWorld!.news.filter(row=>row.id!==`${s.calendar.seasonYear}:registered:${p.id}`);
      changed=true;continue;
    }
    const repair=falseConversionRelease(s,p);
    if(repair){const pro=p.professional!;pro.employment='active';pro.contract=contractFor(repair.club,repair.year,repair.salary);p.teamId=thirdTeamOf(repair.club);pro.lastSquad='third';delete pro.nonRenewal;repair.last.kind='방출 취소';repair.last.reason+=' · 정식 전환 등록 오류 복구';pro.movements.push({date:s.date,from:repair.club,to:repair.club,kind:'복구',reason:'정식 전환한 해의 잘못된 잔류 누적 방출을 취소했습니다.'});if(p.id===s.playerId&&s.postSchool?.pro){s.postSchool.pro.club=repair.club;s.postSchool.pro.level='third';}changed=true;}
    if(p.proContract?.status!=='regular'||p.professional?.employment!=='active'||!isDevelopmentalTeam(p.teamId))continue;
    p.teamId=thirdTeamOf(teamClub(p.teamId));changed=true;
    if(p.professional.lastSquad==='developmental')p.professional.lastSquad='third';
    if(p.id===s.playerId&&s.postSchool?.pro)s.postSchool.pro.level='third';
  }
  const mine=s.players.find(p=>p.id===s.playerId);
  if(changed&&s.proWorld?.goal==='정식 선수 전환'&&mine?.proContract?.status==='regular')s.proWorld.goal=inClub(mine.teamId,POHANG_CLUB)?'프로 구단 영입 제안':'1군 승격';
  return changed;
}
