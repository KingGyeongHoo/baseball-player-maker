import {addDays,accumulation,clamp,isPitcher,params,proRecoversAsPitcher,ticketsUsed,trainingEffort,trainingFatigueDay} from './engine';
import {conditioningMultiplier,equipmentStats} from './offseason-shop';
import {emptyInjuryLoad,injuryRiskEstimate,injuryTrainingPolicy,injuryView} from './injury-system';
import {injuryRules as rules} from './injury-rules';
import type {Player,Policy} from './types';
import {fieldPositions} from './fielding';
import {proBatterGameFatigue,proPitchFatigueRate,proPitchingFatigueRules,proPitchStint,proStarterEligible} from './pro-pitching-fatigue';

// Illustrative single-action estimates, with the same post-load fatigue order as live play.
export function injuryActionPreview(p:Player,policy:Policy,date:string){
  const view=injuryView(p,date),allowed=injuryTrainingPolicy(p,policy,date),used=ticketsUsed(allowed);
  const resting=p.forcedRest||policy.mode==='rest'||!!p.injuryRetirement;
  const professional=p.careerMode==='pro'||!!p.professional;
  const fatigue=trainingFatigueDay(p.fatigue,equipmentStats(p).recovery,resting?0:allowed,conditioningMultiplier(p),professional,proRecoversAsPitcher(p));
  const trainingLoad=!resting&&used?(rules.trainingBaseLoad+trainingEffort(allowed).equivalentTickets/rules.trainingTicketReference)*rules.trainingLoadScale*(view.stage==='rehab'?rules.rehabLoad:1):0;
  const trainingFatigue=Math.max(p.fatigue,fatigue.peak,fatigue.end);
  const training=injuryRiskEstimate(p,{...emptyInjuryLoad(),key:'preview',date,cause:'training',fatigue:trainingFatigue,training:trainingLoad,trainingFatigue:fatigue.burden*(view.stage==='rehab'?rules.rehabLoad:1),trainingTickets:allowed.tickets});
  const pitching=isPitcher(p.primaryRole)||!!p.twoWay,batting=!isPitcher(p.primaryRole)||!!p.twoWay;
  const starter=(p.twoWay?.pitchingPosition??p.position)==='SP';
  const innings=starter?6:professional?1:2,outs=pitching?innings*3:0;
  const fielding=batting&&p.position!=='DH'&&!p.twoWay;
  const rate=proPitchFatigueRate(equipmentStats(p).stamina,conditioningMultiplier(p));
  const pitches=Math.min(innings*16,proPitchStint(p.fatigue,rate,starter).budget+4);
  const pitchingFatigue=professional?(pitching?pitches*rate:0):outs*params['fatigue.pitch_out']*accumulation(equipmentStats(p).stamina)*conditioningMultiplier(p);
  const gameFatigue=clamp(p.fatigue+pitchingFatigue+(fielding?(professional?proBatterGameFatigue(fieldPositions.includes(p.position)?fieldPositions.indexOf(p.position):3):params['fatigue.field_game'])*accumulation(equipmentStats(p).stamina)*conditioningMultiplier(p):0));
  const game=injuryRiskEstimate(p,{key:'preview',date,cause:'game',fatigue:gameFatigue,training:0,pitching:outs/3*4*rules.pitchingLoadPerBatter,batting:batting?4*rules.battingLoadPerPA:0,fielding:fielding?rules.fieldingGameLoad:0});
  const pitchingAllowed=!professional||!pitching||(starter?proStarterEligible(p)&&p.fatigue<80:p.fatigue<proPitchingFatigueRules.relieverLimit);
  return {view,allowed,training,trainingFatigue,game,gameFatigue,gameAllowed:!resting&&!view.remaining&&pitchingAllowed,gameAssumption:[pitching?professional?`추정 ${pitches}구`:`${innings}이닝·이닝당 4타자`:'',batting?'4타석':'',fielding?'9이닝 수비':''].filter(Boolean).join(' + ')};
}

export const weeklyTrainingRiskLevel=(probability:number)=>probability>=.10?'매우 높음':probability>=.05?'높음':probability>=.02?'보통':'낮음';

// Probability of at least one training injury over seven days, conditional on
// staying uninjured up to each day. Games are deliberately excluded.
export function injuryTrainingWeekPreview(p:Player,policy:Policy,date:string,trainingDates?:readonly string[]){
  const projected={...p,trainingPolicy:policy,injuryWorkload:(p.injuryWorkload??[]).map(row=>({...row,keys:[...row.keys]}))};
  const stats=equipmentStats(p),professional=p.careerMode==='pro'||!!p.professional;
  let survival=1,peak=p.fatigue;
  const daily:{date:string;fatigue:number;probability:number;training:boolean}[]=[];
  for(let offset=0;offset<7;offset++){
    const day=addDays(date,offset);
    if(projected.forcedRest&&projected.fatigue<params['fatigue.ready_return'])projected.forcedRest=false;
    if(projected.fatigue>=params['fatigue.force_rest'])projected.forcedRest=true;
    const health=injuryView(projected,day),rehab=health.stage==='rehab';
    const allowed=injuryTrainingPolicy(projected,policy,day);
    const training=(!trainingDates||trainingDates.includes(day))&&!projected.forcedRest&&!projected.injuryRetirement&&projected.professional?.employment!=='retired'&&policy.mode!=='rest'&&(!health.remaining||rehab)&&ticketsUsed(allowed)>0;
    const next=trainingFatigueDay(projected.fatigue,stats.recovery,training?allowed:0,conditioningMultiplier(projected),professional,proRecoversAsPitcher(p));
    let probability=0;
    if(training){
      const load=(rules.trainingBaseLoad+trainingEffort(allowed).equivalentTickets/rules.trainingTicketReference)*rules.trainingLoadScale*(rehab?rules.rehabLoad:1);
      const key=`training:${day}`;
      // Live play records this load after assessing risk, and does not roll twice.
      if(!projected.injuryWorkload.some(row=>row.date===day&&row.keys.includes(key))){
        probability=injuryRiskEstimate(projected,{...emptyInjuryLoad(),key,date:day,cause:'training',fatigue:next.peak,training:load,trainingFatigue:next.burden*(rehab?rules.rehabLoad:1),trainingTickets:allowed.tickets}).probability;
        const existing=projected.injuryWorkload.find(row=>row.date===day);
        if(existing){existing.load+=load;existing.keys.push(key);existing.trainingFatigue=(existing.trainingFatigue??0)+next.burden*(rehab?rules.rehabLoad:1);}
        else projected.injuryWorkload.push({date:day,load,keys:[key],trainingFatigue:next.burden*(rehab?rules.rehabLoad:1)});
      }
    }
    survival*=1-probability;
    projected.fatigue=next.end;peak=Math.max(peak,next.peak);
    if(projected.fatigue>=params['fatigue.force_rest'])projected.forcedRest=true;
    else if(projected.forcedRest&&projected.fatigue<params['fatigue.ready_return'])projected.forcedRest=false;
    daily.push({date:day,fatigue:next.end,probability,training});
  }
  const probability=1-survival;
  return {probability,level:weeklyTrainingRiskLevel(probability),end:projected.fatigue,peak,daily};
}
