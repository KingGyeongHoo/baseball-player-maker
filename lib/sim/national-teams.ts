import {syncCareerHonorBonuses} from './pro-career-evaluation';
import {available,getPlayer,isPitcher,ovr,roleFor,roleScore,selectionScore} from './engine';
import {nationalSelectionScore,wildcardDeclineSelectionBonus} from './pro-selection';
import {canPlayPosition} from './position-eligibility';
import {createProWarContext,positionPlayerWar,proWarAssessment,proWarRules} from './pro-war';
import {createProEvent} from './pro-event-catalog';
import {ensureProEvents,proDayFree,proEventsEnabled,recordProChoice} from './pro-event-ledger';
import type {CareerEvent,GameState,Player,Position,RecordLine} from './types';
import type {NationalRosterMember} from './pro-event-types';
import {isFirstTeam,isSecondTeam,isThirdTeam,teamClub} from './team-ids';
import {teamById} from './club-names';
import {korea} from './national-draw';
import {runNationalQualifying,type NationalQualifying} from './national-qualifying';
import {proNews,proNotice} from './pro-world';

export type NationalKind='premier12'|'apbc'|'olympics'|'wbc'|'youth';
export const nationalRules={
  premier12:{name:'프리미어12 국가대표',first:2027,month:'11',bonus:8,weeks:6,advanced:8},
  apbc:{name:'APBC 국가대표',first:2029,month:'11',bonus:3,weeks:1,advanced:3},
  olympics:{name:'올림픽 대표',first:2028,month:'08',bonus:6,weeks:3,advanced:6},
  wbc:{name:'WBC 국가대표',first:2030,month:'03',bonus:10,weeks:8,advanced:12},
  youth:{name:'청소년대표',first:2027,month:'09',bonus:0,weeks:4,advanced:8},
} as const;
export type NationalSelection={kind:NationalKind;year:number;date:string;start:string;end:string;roster:(NationalRosterMember&{name:string;team:string;club?:number;field:'pitching'|'batting'})[];offered?:boolean;settled?:boolean;participated?:boolean;participationField?:'pitching'|'batting';result?:string;qualifying?:NationalQualifying;simulationVersion?:1;tournament?:import('./national-tournament').NationalTournament};
export const nationalInYear=(kind:NationalKind,year:number)=>year>=nationalRules[kind].first&&(kind==='youth'||(year-nationalRules[kind].first)%4===0);
export const nationalWindow=(kind:NationalKind,year:number)=>({start:`${year}-${nationalRules[kind].month}-${kind==='olympics'?'11':'01'}`,end:`${year}-${nationalRules[kind].month}-${kind==='wbc'?'20':kind==='olympics'?'31':'30'}`});
export function nationalRole(p:Player){
  const pitching=p.twoWay?ovr(p,true)>ovr(p,false):isPitcher(p.primaryRole);
  const position=p.twoWay?(pitching?p.twoWay.pitchingPosition:p.twoWay.battingPosition):p.position;
  return {pitching,position,role:roleFor(position)};
}
export function nationalCandidates(s:GameState,records:(p:Player)=>RecordLine|undefined,kind:NationalKind,
  preferred:ReadonlyMap<string,Position>=new Map(),excludedId?:string,includeOverAge=false){
  const youth=kind==='youth';
  const eligible=s.players.filter(p=>p.id!==excludedId&&available(p,s.date)&&p.fatigue<80&&(youth?!p.careerMode:p.careerMode==='pro'&&p.professional?.employment==='active'&&p.teamId>=0&&p.proContract?.status!=='developmental')&&(includeOverAge||!['apbc','olympics'].includes(kind)||(p.age??19)<=25));
  return eligible.map(p=>{
    const position=preferred.get(p.id)??nationalRole(p).position,role=roleFor(position),pitching=isPitcher(role),r=records(p);
    return {p,position,role,pitching,score:youth?p.reputation??selectionScore(p,role):nationalSelectionScore(p,role,r),ability:ovr(p,pitching),qualified:youth||(pitching?(r?.pitching.outs??0)>=90:(r?.batting.PA??0)>=100)};
  }).filter(row=>canPlayPosition(row.p,row.position)).sort((a,b)=>
    Number(preferred.has(b.p.id)&&b.p.id===s.playerId)-Number(preferred.has(a.p.id)&&a.p.id===s.playerId)||
    Number(preferred.has(b.p.id))-Number(preferred.has(a.p.id))||Number(b.qualified)-Number(a.qualified)||b.score-a.score||b.ability-a.ability||a.p.id.localeCompare(b.p.id));
}
export function nationalRoster(s:GameState,records:(p:Player)=>RecordLine|undefined,kind:NationalKind='premier12',
  options?:{preferred:ReadonlyMap<string,Position>;excludedId?:string}):NationalRosterMember[]{
  const limited=kind==='apbc'||kind==='olympics';
  const candidates=nationalCandidates(s,records,kind,options?.preferred,options?.excludedId,limited);
  const pool=options?candidates:candidates.filter(row=>row.qualified);
  const ranked=limited?pool.filter(row=>(row.p.age??19)<=25):pool;
  const selected:typeof ranked=[],used=new Set<string>();
  const take=(positions:Position[],n:number)=>{for(const row of ranked.filter(row=>positions.includes(row.position)&&!used.has(row.p.id)).slice(0,n)){selected.push(row);used.add(row.p.id);}};
  take(['SP'],5);take(['RP'],8);take(['CP'],2);take(['C'],2);
  // A playable national roster needs each defensive position, not seven
  // highly rated first basemen or five centre fielders.
  for(const position of ['1B','2B','3B','SS'] as Position[])take([position],1);
  take(['1B','2B','3B','SS'],3);
  for(const position of ['LF','CF','RF'] as Position[])take([position],1);
  take(['LF','CF','RF'],2);take(['DH'],1);
  // A small candidate pool can lack a positional quota. Preserve 15 per field
  // without duplicating a two-way player or manufacturing candidates.
  for(const pitching of [true,false])for(const row of ranked.filter(row=>row.pitching===pitching&&!used.has(row.p.id))){if(selected.filter(row=>row.pitching===pitching).length>=15)break;selected.push(row);used.add(row.p.id);}
  const wildcards=new Set<string>();
  if(limited){
    const context=createProWarContext(s);
    const senior=pool.filter(row=>(row.p.age??19)>25&&(row.qualified||options?.preferred.has(row.p.id))).map(row=>{
      const line=proWarAssessment(row.p,context).first;
      const merit=row.pitching?line.pitching*(['RP','CP'].includes(row.position)?proWarRules.relieverWinScale:1):positionPlayerWar(line);
      return {...row,merit};
    }).sort((a,b)=>Number(!!options?.preferred.has(b.p.id))-Number(!!options?.preferred.has(a.p.id))||b.merit-a.merit||b.score-a.score||a.p.id.localeCompare(b.p.id));
    for(const pitching of [true,false])for(const row of senior.filter(row=>row.pitching===pitching).slice(0,pitching?1:2)){
      const field=selected.filter(member=>member.pitching===pitching);
      if(field.length>=15){
        // Replace the same position first, otherwise a duplicate position, keeping every defensive slot covered.
        const replacement=field.filter(member=>!wildcards.has(member.p.id)&&(member.position===row.position||field.filter(other=>other.position===member.position).length>1))
          .sort((a,b)=>Number(b.position===row.position)-Number(a.position===row.position)||a.score-b.score||a.p.id.localeCompare(b.p.id))[0];
        if(!replacement)continue;
        selected.splice(selected.indexOf(replacement),1);
      }
      selected.push(row);wildcards.add(row.p.id);
    }
  }
  return selected.map(row=>({id:row.p.id,position:row.position,selectionScore:row.score,roleScore:roleScore(row.p,row.role),...(wildcards.has(row.p.id)?{wildcard:true as const}:{})}));
}
// 예선에서 쓰는 한국의 전력: 뽑힌 선수들의 포지션별 주요 능력치 평균
function rosterTools(s:GameState,roster:NationalRosterMember[]){
  const players=new Map(s.players.map(p=>[p.id,p])),scores=roster.map(row=>{
    const p=players.get(row.id)!,keys=isPitcher(roleFor(row.position))?['velocity','control','movement'] as const:['contact','power','speed','defense'] as const;
    return keys.reduce((sum,key)=>sum+p.stats[key],0)/keys.length;
  });
  return scores.length?scores.reduce((sum,score)=>sum+score,0)/scores.length:undefined;
}
export function rememberNational(s:GameState,kind:NationalKind,selected:NationalRosterMember[],year=s.calendar.seasonYear){
  const rows=s.nationalTeams??=[],old=rows.find(row=>row.kind===kind&&row.year===year);if(old)return old;
  // 예선에서 떨어지면 대표팀을 꾸리지 않고 다른 나라들끼리 본선을 치른다.
  const qualifying=runNationalQualifying(s.seed,kind,year,rosterTools(s,selected)),failed=!!qualifying&&!qualifying.qualified.includes(korea);
  const roster=failed?[]:selected;
  if(qualifying&&!qualifying.direct.includes(korea)){
    const name=nationalRules[kind].name.replace(/ (국가대표|대표)$/,'');
    if(failed&&selected.some(row=>row.id===s.playerId))proNotice(s,`national-qualifying:${kind}`,`${name} 예선 탈락`,`대한민국이 ${year} ${name} 예선에서 떨어져 본선에 나가지 못합니다. 대표팀 후보였던 선수들은 소속팀에 남습니다.`);
    else proNews(s,`대한민국, ${year} ${name} 예선 ${failed?'탈락':'통과'}`,`${year}:${kind}:qualifying`);
  }
  const entry:NationalSelection={kind,year,simulationVersion:1,date:s.date,...nationalWindow(kind,year),...(qualifying?{qualifying}:{}),roster:roster.map(row=>{const p=s.players.find(p=>p.id===row.id)!;return {...row,name:p.name,team:teamById(s,p.teamId)?.name??'무소속',...(p.professional&&p.teamId>=0?{club:teamClub(p.teamId)}:{}),field:isPitcher(roleFor(row.position))?'pitching':'batting'};})};rows.push(entry);
  if(kind!=='youth')for(const row of roster){const p=s.players.find(p=>p.id===row.id);if(p?.professional)p.professional.nationalBonus=Math.max(p.professional.nationalBonus??0,nationalRules[kind].bonus);}
  syncCareerHonorBonuses(s);
  return entry;
}
// Every called-up player is unavailable to their club until the national team returns.
export function nationalAway(s:GameState,p:Player,date=s.date){return s.nationalTeams?.some(row=>date>=row.start&&date<=(row.tournament?.returned??row.tournament?.finished??row.end)&&(row.tournament?row.tournament.countries[0].players.some(member=>member.id===p.id):row.roster.some(member=>member.id===p.id))&&(p.id!==s.playerId||row.participated!==false))??false;}
export function nationalInvitation(s:GameState,entry:NationalSelection):CareerEvent{
  const p=getPlayer(s),member=entry.roster.find(row=>row.id===p.id)!,rule=nationalRules[entry.kind];
  const event=createProEvent(s,'PE27',{version:1,catalogId:'PE27',channel:'major',year:entry.year,playerId:p.id,teamId:p.teamId,level:p.teamId<0||isFirstTeam(p.teamId)?'first':isSecondTeam(p.teamId)?'second':isThirdTeam(p.teamId)?'third':'developmental',field:member.field,openedAt:s.date,nationalYear:entry.year,nationalKind:entry.kind});
  event.title=`${entry.year} ${rule.name} 발탁`;event.description=`출전 평가와 기량을 인정받아 ${rule.name} 명단에 선발됐다. ${entry.kind==='olympics'?'시즌 중 차출을 거부하고 소속팀에 남을 수도 있다.':'국제무대에서 경험을 쌓을 기회다.'}`;
  event.choices[0].label=`${rule.name}로 참가한다`;event.choices[1].label=entry.kind==='olympics'?'올림픽 차출을 거부하고 소속팀에 남는다':`${rule.name} 참가를 사양하고 소속팀에 남는다`;
  for(const branch of event.choices[0].outcomes)if(branch.weeks)for(const key of Object.keys(branch.weeks) as (keyof NonNullable<typeof branch.weeks>)[])branch.weeks[key]=branch.weeks[key]!>=6?rule.advanced:rule.weeks;
  event.choices[0].outcomes=[{weight:100,message:`${rule.name}에 합류한다. 경기 결과에 따라 대회 경험과 수상이 결정된다.`}];
  if(member.wildcard){
    event.title+=' · 와일드카드';event.description=`이번 시즌 활약을 인정받아 ${rule.name} 와일드카드로 선발됐다.`;
    event.choices[1].outcomes=[{weight:100,message:`와일드카드 소집을 사양하고 소속팀에 집중한다. 출전평가 보너스 +${wildcardDeclineSelectionBonus}.`}];
  }
  return nationalParticipationChoices(s,event);
}
export function nationalParticipationChoices(s:GameState,event:CareerEvent):CareerEvent{
  const p=getPlayer(s);if(!p.twoWay)return event;
  const [accept,decline]=event.choices;
  event.description+=' 이번 대회에서 맡을 투수·타자 분야를 직접 선택할 수 있다.';
  event.choices=(['pitching','batting'] as const).map(field=>({
    ...accept,id:`participate-${field}`,label:`${field==='pitching'?'투수':'타자'}로 참가한다`,
    outcomes:accept.outcomes.map(branch=>({...branch,nationalField:field,message:`${field==='pitching'?'투수':'타자'}로 대표팀에 합류한다. 소속팀에서의 투타 겸업은 유지한다.`}))
  }));event.choices.push(decline);return event;
}
export function needsNationalInvitationUpgrade(s:GameState){
  const event=s.careerEvent;
  return !!event&&!!getPlayer(s).twoWay&&(!!event.proEvent?.nationalKind||event.definitionId==='P08')&&!event.choices.some(choice=>choice.outcomes.some(branch=>branch.nationalField));
}
export function upgradeNationalInvitation(s:GameState){
  if(!needsNationalInvitationUpgrade(s))return false;
  nationalParticipationChoices(s,s.careerEvent!);return true;
}
export function chooseNationalField(s:GameState,entry:NationalSelection,field:'pitching'|'batting'){
  const p=getPlayer(s),pair=p.twoWay;if(!pair)return;
  entry.participationField=field;
  const member=entry.roster.find(row=>row.id===p.id);if(!member)return;
  member.position=field==='pitching'?pair.pitchingPosition:pair.battingPosition;member.field=field;
  member.roleScore=roleScore(p,roleFor(member.position));member.selectionScore=entry.kind==='youth'?p.reputation??selectionScore(p,roleFor(member.position)):nationalSelectionScore(p,roleFor(member.position),p.seasonByLevel?.first);
  const ledger=entry.kind==='wbc'?s.proEvents?.wbc?.[entry.year]:s.proEvents?.national[entry.year],legacy=ledger?.roster.find(row=>row.id===p.id);
  if(legacy)Object.assign(legacy,{position:member.position,roleScore:member.roleScore,selectionScore:member.selectionScore});
  const athlete=entry.tournament?.countries[0].players.find(row=>row.id===p.id);if(athlete)athlete.position=member.position;
}
export function tryScheduledNational(s:GameState){
  if(!proEventsEnabled(s)||s.careerNotice||s.careerEvent)return false;
  for(const kind of ['olympics','premier12','apbc'] as const){
    const year=s.calendar.seasonYear,{start,end}=nationalWindow(kind,year);if(!nationalInYear(kind,year)||s.date<start||s.date>end)continue;
    let entry=s.nationalTeams?.find(row=>row.kind===kind&&row.year===year);
    if(!entry)entry=rememberNational(s,kind,nationalRoster(s,p=>p.seasonByLevel?.first,kind));
    if(kind!=='olympics'){
      const ledger=ensureProEvents(s);ledger.national[String(year)]??={evaluatedAt:entry.date,invitationDate:s.date,roster:entry.roster,offered:false,settled:false};
    }
    if(entry.offered||entry.settled)continue;
    if(!entry.roster.some(row=>row.id===s.playerId)){entry.settled=true;continue;}
    if(!proDayFree(s))continue;
    entry.offered=true;s.careerEvent=nationalInvitation(s,entry);if(kind!=='olympics')ensureProEvents(s).national[String(year)].offered=true;recordProChoice(s,s.careerEvent);return true;
  }
  return false;
}
