import {ticketKeys,type Player,type Policy,type Stat,type Ticket} from './types';

export type ProMaintenanceDay={date:string;credits:number[]|null};
export type ProMaintenanceHistory={days:ProMaintenanceDay[]};
const windowDays=28,requiredPerDay=.5,maxDailyLoss=.1;
const pitchingRoles=new Set(['선발','중간계투','마무리']);
const battingTickets:Ticket[]=['contact','power','speed','defense'];
const pitchingTickets:Ticket[]=['velocity','control','movement'];
// Every player re-reads the same 28 dates each day. Keep parsed values bounded.
const dayNumbers=new Map<string,number>();
function dayNumber(date:string){
  let value=dayNumbers.get(date);
  if(value===undefined){
    value=Date.parse(date+'T00:00:00Z')/86400000;
    if(dayNumbers.size>=1024)dayNumbers.clear();
    dayNumbers.set(date,value);
  }
  return value;
}

// Only activity actually completed counts; null days are protected rest.
export function applyProMaintenance(p:Player,date:string,activity:{policy:Policy;participation:number;batting:boolean;pitching:boolean;exempt:boolean}){
  const losses:Partial<Record<Stat,number>>={};
  if(p.careerMode!=='pro'&&!p.professional||p.professional?.employment==='retired'||p.injuryRetirement)return losses;
  const history=p.proMaintenance??={days:[]};
  // Resuming a paused day or reloading must never apply the same loss twice.
  if(history.days.some(day=>day.date>=date))return losses;
  const today=dayNumber(date);
  history.days=history.days.filter(day=>today-dayNumber(day.date)<windowDays);
  const credits=ticketKeys.map(key=>activity.policy.mode==='rest'?0:activity.policy.tickets[key]*activity.participation);
  for(const key of battingTickets)if(activity.batting)credits[ticketKeys.indexOf(key)]+=4;
  for(const key of pitchingTickets)if(activity.pitching)credits[ticketKeys.indexOf(key)]+=4;
  if(activity.batting||activity.pitching)credits[ticketKeys.indexOf('physical')]+=4;
  history.days.push({date,credits:activity.exempt?null:credits});
  // Existing saves and new professionals get a full observation window.
  if(activity.exempt||history.days.length<windowDays)return losses;
  const eligible=history.days.filter(day=>day.credits!==null),required=eligible.length*requiredPerDay;
  if(eligible.length<14)return losses;
  const relevant:Ticket[]=[...(p.twoWay||!pitchingRoles.has(p.primaryRole)?battingTickets:[]),...(p.twoWay||pitchingRoles.has(p.primaryRole)?pitchingTickets:[]),'physical'];
  for(const key of relevant){
    if(key==='defense'&&(p.twoWay?.battingPosition??p.position)==='DH')continue;
    const index=ticketKeys.indexOf(key),sum=eligible.reduce((total,day)=>total+(day.credits?.[index]??0),0);
    const deficit=Math.max(0,1-sum/required);
    if(!deficit)continue;
    const stats:Stat[]=key==='physical'?['stamina','recovery','arm']:[key];
    for(const stat of stats){
      const before=p.stats[stat];p.stats[stat]=Math.max(1,before-maxDailyLoss*deficit);
      losses[stat]=before-p.stats[stat];
    }
  }
  return losses;
}

export function validProMaintenance(value:unknown):boolean {
  if(value===undefined)return true;
  if(!value||typeof value!=='object')return false;
  const history=value as ProMaintenanceHistory;
  return Array.isArray(history.days)&&history.days.length<=windowDays&&history.days.every((day,index)=>
    !!day&&typeof day.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day.date)&&Number.isFinite(dayNumber(day.date))&&(!index||history.days[index-1].date<day.date)&&
    (day.credits===null||Array.isArray(day.credits)&&day.credits.length===ticketKeys.length&&day.credits.every(n=>Number.isFinite(n)&&n>=0&&n<=9)));
}
