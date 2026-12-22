import {proGameTeam,farmGameRoster} from "./pro-farm-roster";
import {isFirstTeam,isLowerTeam,sameClub} from "./team-ids";
import {proSquad} from "./pro-squads";
import {addDays,available,getPlayer,isPitcher,ovr,params,random,roleFor,roleScore,ticketsUsed} from "./engine";
import {professionalLineup} from "./pro-world";
import {createProEvent,proMainField,proEventCatalog} from "./pro-event-catalog";
import type {EventCategory} from "./event-stories";
import {eligibleStory} from "./event-stories";
import {eventCategoryPool,eventFieldsFor,eventFocusPool,resolveEventFocus} from './event-selection';
import {cancelProReservation,ensureProEvents,equivalentProId,proChannelFree,proDayFree,proEventsEnabled,proIdFree,recordProChoice} from "./pro-event-ledger";
import {proFieldTarget,recentProEvidence} from "./pro-event-evidence";
import {proPitchingRoleTarget} from "./pro-role-evaluation";
import type {ProEventContext} from "./pro-event-types";
import type {EventScene,Game,GameState,Player,Position} from "./types";

/** 구단이 먼저 꺼내는 보직·포지션 변경 제안(지명타자 준비 제안 포함). 투타 겸업 제안은 reviewProTwoWay에서 막는다 */
const roleOfferIds=new Set(["PE09","PE10","PE11","PE29"]);
const onceIds=new Set(["PE08","PE09","PE10","PE11","PE28","PE29","PE30","PE84"]);
// Event factories and the engine share a module graph; defer catalog reads
// until simulation starts so ESM prerendering cannot observe an uninitialized export.
let categoryCache:Map<string,EventCategory>|undefined,focusCache:Map<string,(typeof proEventCatalog)[number]>|undefined;
const proCategories=()=>categoryCache??=new Map(proEventCatalog.map(e=>[e.id,e.category??'baseball']));
const proFocuses=()=>focusCache??=new Map(proEventCatalog.map(e=>[e.id,e]));
function context(s:GameState,id:string,date:string,extra:Partial<ProEventContext>={}):ProEventContext {const p=getPlayer(s);return {version:1,catalogId:id,channel:"general",year:s.calendar.seasonYear,playerId:p.id,teamId:p.teamId,level:proSquad(p.teamId)??"third",field:proMainField(s),openedAt:date,...extra};}
const active=(p:Player)=>p.professional?.employment==="active"&&p.teamId>=0;
function once(s:GameState,id:string){return !ensureProEvents(s).history.some(row=>row.season===s.calendar.seasonYear&&equivalentProId(row,id));}
export function proGeneralCandidates(s:GameState,date=s.date){
  const p=getPlayer(s),pool:{id:string;context:ProEventContext}[]=[];if(!active(p)||s.phase==="ended")return pool;
  const pro=p.professional!,ledger=ensureProEvents(s),healthy=available(p,date),injured=!!p.injury&&date<p.injury.unavailableUntil;
  const training=healthy&&s.calendar.trainingDays.includes(date)&&ticketsUsed(p.trainingPolicy)>0;
  const pitching=isPitcher(p.primaryRole),batting=(!pitching||!!p.twoWay)&&["contact","power","speed","defense"].some(key=>p.trainingPolicy.tickets[key as "contact"]>0),throwing=(pitching||!!p.twoWay)&&["velocity","control","movement"].some(key=>p.trainingPolicy.tickets[key as "velocity"]>0);
  const evidence=recentProEvidence(s,p,date),stats=evidence.records,ownGames=s.calendar.events.filter(g=>g.date===date&&[g.homeTeamId,g.awayTeamId].includes(proGameTeam(p)));
  const teammate=s.players.filter(q=>q.id!==p.id&&active(q)&&sameClub(q.teamId,p.teamId)).sort((a,b)=>a.id.localeCompare(b.id))[0];
  const recent=ledger.history.filter(row=>row.channel==="general").slice(-3);
  const add=(id:string,extra:Partial<ProEventContext>={})=>{if(pro.refuseRoleOffers&&roleOfferIds.has(id)||recent.some(row=>equivalentProId(row,id))||!proIdFree(s,id,"general",date)||onceIds.has(id)&&!once(s,id))return;const definition=proFocuses().get(id),focus=definition?.pitchingFocus||definition?.battingFocus?undefined:definition?.focus;for(const field of eventFieldsFor(p,focus,extra.field??definition?.rule?.field))pool.push({id,context:context(s,id,date,{...extra,field})});};
  if(injured){const injuryKey=`${p.id}:${p.injury!.startDate}`;if(p.injury!.unavailableUntil<=addDays(date,7)&&!ledger.history.some(row=>row.injuryKey===injuryKey))add("PE18",{injuryKey});return pool;}
  if(!p.forcedRest&&!ownGames.length&&(!s.calendar.trainingDays.includes(date)||!ticketsUsed(p.trainingPolicy))&&teammate)add("PE19",{partnerId:teammate.id});
  if(p.forcedRest)return pool;
  for(const definition of proEventCatalog){
    if(!definition.rule)continue;
    if(definition.rule.activity==='free'&&ownGames.length)continue;
    const story=eligibleStory(s,definition.id,definition.rule,date);
    if(story)add(definition.id,{story,...(definition.rule.field?{field:definition.rule.field}:{})});
  }
  if(training){
    if(batting)add("PE01",{field:"batting"});if(throwing)add("PE02",{field:"pitching"});
    const season=p.seasonByLevel?.[isFirstTeam(p.teamId)?"first":"second"];
    for(const field of eventFieldsFor(p))if(field==='pitching'?(season?.pitching.BF??0)>=30:(season?.batting.PA??0)>=20)add("PE03",{field});
    if(batting&&p.fatigue<50)add("PE04",{field:"batting"});if(throwing)add("PE05",{field:"pitching"});
    if(p.trainingPolicy.tickets.defense>0&&p.eligiblePositions.some(pos=>!["SP","RP","CP","DH"].includes(pos)))add("PE06",{field:"batting"});
    if(batting&&p.fatigue<60)add("PE07",{field:"batting"});if(s.proWorld?.stage==="camp"&&p.fatigue<50)add("PE08");
    if(p.twoWay&&p.fatigue<60)add("PE14");
    if(s.proWorld?.stage==="regular"&&p.fatigue>=20&&s.calendar.events.filter(g=>g.status==="scheduled"&&g.awayTeamId===proGameTeam(p)&&g.date>=date&&g.date<=addDays(date,6)).length>=2)add("PE15");
    for(const field of eventFieldsFor(p)){
      const sample=field==='pitching'?stats.pitching.BF>=30:stats.batting.PA>=20;
      if(sample&&p.recentZ>=.3&&p.fatigue>=40&&p.fatigue<80)add("PE16",{field});
      if(s.proWorld?.stage==="regular"&&sample&&p.recentZ<=-.3){add("PE17",{field});const index=pool.findIndex(c=>c.id==="PE03"&&c.context.field===field);if(index>=0)pool.splice(index,1);}
    }
    if((p.age??19)>=33){if(p.fatigue<60)add("PE28");const rookie=s.players.filter(q=>q.id!==p.id&&active(q)&&sameClub(q.teamId,p.teamId)&&s.calendar.seasonYear-q.professional!.rookieYear<=1&&isPitcher(q.primaryRole)===pitching).sort((a,b)=>a.id.localeCompare(b.id))[0];if(rookie)add("PE30",{partnerId:rookie.id});}
  }
  const requestFree=(!pro.requestAfter||date>=pro.requestAfter)&&!pro.roleTrial&&!p.roleOffer&&(!pro.twoWayReview?.nextProposalDate||!p.twoWay);
  if(healthy&&requestFree&&!p.twoWay){
    const regular=p.proContract?.status!=="developmental",stage=s.proWorld?.stage;
    const pitchingTarget=["camp","regular"].includes(stage??"")?proPitchingRoleTarget(p):undefined;
    if(pitchingTarget)add("PE10",{target:pitchingTarget,field:"pitching"});
    let veteranRole=false;
    if(!pitchingTarget&&(p.age??19)>=33&&regular&&["camp","regular"].includes(stage??"")){
      const target:Position|undefined=p.position==="SP"?"RP":undefined;
      const sparse=stage==="regular"?evidence.tracked&&evidence.teamGames>=5&&(pitching?stats.pitching.BF<=10:stats.batting.PA<=8):s.players.some(q=>q.id!==p.id&&active(q)&&sameClub(q.teamId,p.teamId)&&q.primaryRole===p.primaryRole&&roleScore(q)>roleScore(p));
      if(target&&sparse&&ovr(p,pitching)>=45&&roleScore(p,roleFor(target),target)>=45){veteranRole=true;add("PE29",{target});}
    }
    if(!veteranRole){
      if(stage==="camp"&&!pitching&&ovr(p,false)>=45){const target=proFieldTarget(s,p);if(target)add("PE09",{target});}
      if(regular&&isFirstTeam(p.teamId)&&!pitching&&evidence.tracked&&stats.batting.PA<=8&&evidence.teamGames>=5&&ovr(p,false)>=45)add("PE11",{field:"batting"});
    }
  }
  if(s.proWorld?.stage==='regular'&&ownGames.some(g=>g.competitionId==='pro-second'&&g.status==='scheduled')&&healthy&&isLowerTeam(p.teamId)&&(!pro.requestAfter||date>=pro.requestAfter)&&(!pro.requestedEvaluationUntil||date>pro.requestedEvaluationUntil)&&evidence.tracked&&!stats.batting.PA&&!stats.pitching.BF&&ledger.history.filter(row=>row.season===s.calendar.seasonYear&&equivalentProId(row,"PE12")).length<2)add("PE12");
  return pool;
}
export function planProEventWeek(s:GameState){
  if(!proEventsEnabled(s)||!active(getPlayer(s)))return;const ledger=ensureProEvents(s);if(ledger.plannedWeek===s.week)return;ledger.plannedWeek=s.week;delete ledger.reservation;
  if(params["pro_events.general_chance"]<=0)return;
  const pool=Array.from({length:7},(_,day)=>{const date=addDays(s.date,day);return proChannelFree(s,"general",date)?proGeneralCandidates(s,date).map(c=>({...c,date})):[];}).flat();
  if(!pool.length||random(s,"events")>=params["pro_events.general_chance"])return;
  const category=eventCategoryPool(pool,c=>proCategories().get(c.id)??'baseball',random(s,'events'));
  const p=getPlayer(s),pitching=isPitcher(p.primaryRole);
  const options=proCategories().get(category[0].id)==='daily'?category:eventFocusPool(category,c=>{const d=proFocuses().get(c.id),fieldPitching=c.context.field==='pitching';return resolveEventFocus((fieldPitching?d?.pitchingFocus:d?.battingFocus)??d?.focus,fieldPitching,p.stats);},pitching,random(s,'events'),!!p.twoWay);
  if(!options.length)return;
  let ids=[...new Set(options.map(c=>c.id))];const stages=ids.filter(id=>onceIds.has(id)||id==="PE18");if(stages.length)ids=stages;
  const id=ids[Math.floor(random(s,"events")*ids.length)],dates=options.filter(c=>c.id===id),chosen=dates[Math.floor(random(s,"events")*dates.length)];ledger.reservation={week:s.week,date:chosen.date,id,context:chosen.context};
}
export function openProGeneralEvent(s:GameState){
  if(!proEventsEnabled(s)||s.careerEvent||s.careerNotice)return false;const reservation=ensureProEvents(s).reservation;if(!reservation||reservation.date!==s.date)return false;
  const candidate=proGeneralCandidates(s).find(c=>c.id===reservation.id&&c.context.field===reservation.context.field&&c.context.target===reservation.context.target&&c.context.partnerId===reservation.context.partnerId&&c.context.injuryKey===reservation.context.injuryKey);
  if(!candidate||candidate.context.story?.sourceId!==reservation.context.story?.sourceId||getPlayer(s).teamId!==reservation.context.teamId||!proChannelFree(s,"general")){cancelProReservation(s,"발생 시점의 소속·몸 상태·자격 또는 선택 간격이 바뀌었습니다.");return false;}
  const event=createProEvent(s,reservation.id,{...reservation.context,openedAt:s.date});delete s.proEvents!.reservation;s.careerEvent=event;recordProChoice(s,event);return true;
}
function debuted(s:GameState){const p=getPlayer(s);return !!p.professional?.firsts.debut||!!p.seasonByLevel?.first.batting.PA||!!p.seasonByLevel?.first.pitching.BF||!!p.seasonPostseason?.batting.PA||!!p.seasonPostseason?.pitching.BF||p.career.some(row=>row.careerMode==="pro"&&((row.byLevel?.first.batting.PA??0)+(row.byLevel?.first.pitching.BF??0)+(row.postseason?.batting.PA??0)+(row.postseason?.pitching.BF??0)>0));}
function majorSeen(s:GameState,id:string,seriesId?:string){const ledger=ensureProEvents(s);return ledger.history.some(row=>equivalentProId(row,id)&&(id==="PE13"||row.seriesId===seriesId||row.catalogId==="PRO11"&&row.season===s.calendar.seasonYear))||ledger.cancellations.some(row=>row.id===`${id}:${seriesId??"career"}`);}
function preparationOptions(s:GameState,game:Game,sides:{field:string[];starter:string}[]){
  const p=getPlayer(s),options:{id:string;context:ProEventContext}[]=[];if(!active(p)||!available(p,s.date)||![game.homeTeamId,game.awayTeamId].includes(proGameTeam(p)))return options;
  const side=game.homeTeamId===proGameTeam(p)?0:1,playing=sides[side].field.includes(p.id)||sides[side].starter===p.id;
  if(isFirstTeam(p.teamId)&&p.proContract?.status!=="developmental"&&playing&&!debuted(s)&&!majorSeen(s,"PE13"))options.push({id:"PE13",context:context(s,"PE13",s.date,{channel:"major",gameId:game.id,field:sides[side].starter===p.id?"pitching":"batting"})});
  const series=s.proWorld?.postseason?.series.find(row=>game.competitionId===`pro-playoffs-${row.id}`);
  if(series&&series.rosters[String(p.teamId)]?.includes(p.id)){
    const slot=series.clubs.indexOf(p.teamId),extra={channel:"major" as const,seriesId:series.id,gameId:game.id};
    if(slot>=0&&series.wins[1-slot]===series.target-1&&!majorSeen(s,"PE26",series.id))options.push({id:"PE26",context:context(s,"PE26",s.date,extra)});
    if(game.round===1&&!majorSeen(s,"PE25",series.id))options.push({id:"PE25",context:context(s,"PE25",s.date,extra)});
  }return options;
}
export function proMajorDueToday(s:GameState){
  if(!proEventsEnabled(s)||!proDayFree(s))return false;
  const mine=getPlayer(s);return s.calendar.events.filter(g=>g.date===s.date&&g.status==="scheduled"&&[g.homeTeamId,g.awayTeamId].includes(proGameTeam(mine))).some(game=>{const series=s.proWorld?.postseason?.series.find(row=>game.competitionId===`pro-playoffs-${row.id}`);const sides=[game.homeTeamId,game.awayTeamId].map(team=>professionalLineup(s,game.competitionId==="pro-second"?farmGameRoster(s,team):s.players.filter(p=>p.teamId===team&&(!series||series.rosters[String(team)]?.includes(p.id))),s.date,game.evaluationPlayers));return sides.every(side=>side.field.length===9&&side.starter)&&preparationOptions(s,game,sides.map(side=>({field:side.field.map(p=>p.id),starter:side.starter!.id}))).length>0;});
}
export function openProPreparation(s:GameState,game:Game,sides:{field:string[];starter:string}[]){
  if(!proEventsEnabled(s)||!s.weekProgress||s.careerEvent||s.careerNotice||!proDayFree(s))return false;
  const options=preparationOptions(s,game,sides),chosen=options[0];if(!chosen)return false;
  for(const other of options.slice(1))ensureProEvents(s).cancellations.push({id:`${other.id}:${other.context.seriesId??"career"}`,date:s.date,reason:"당일 우선하는 주요 일정 선택을 먼저 처리했습니다."});
  s.careerEvent=createProEvent(s,chosen.id,chosen.context);recordProChoice(s,s.careerEvent);return true;
}
export function openProMatchEvent(s:GameState,scene:EventScene,batter:Player,pitcher:Player){
  if(!proEventsEnabled(s)||!s.weekProgress||s.careerEvent||s.careerNotice)return false;const p=getPlayer(s),ledger=ensureProEvents(s);
  const cursor=s.matchProgress;if(!cursor||!cursor.ready||cursor.gameId!==scene.gameId||cursor.inning!==scene.inning||cursor.battingSide!==scene.battingSide||cursor.pitchers[1-scene.battingSide]!==pitcher.id||cursor.sides[scene.battingSide].order[cursor.battingIndex[scene.battingSide]%9]!==batter.id)return false;
  if(!active(p)||!available(p,s.date))return false;
  if(scene.batting?batter.id!==p.id:pitcher.id!==p.id)return false;
  if(isFirstTeam(p.teamId)&&p.proContract?.status!=="developmental"&&!debuted(s)&&!majorSeen(s,"PE13")&&proDayFree(s)){
    s.careerEvent=createProEvent(s,"PE13",context(s,"PE13",s.date,{channel:"major",gameId:scene.gameId,field:scene.batting?"batting":"pitching"}));s.careerEvent.scene=scene;recordProChoice(s,s.careerEvent);return true;
  }
  if(ledger.attemptedGames.includes(scene.gameId)||!proChannelFree(s,"game"))return false;
  const loaded=scene.bases.every(Boolean),lead=scene.score[scene.batting?scene.battingSide:1-scene.battingSide]-scene.score[scene.batting?1-scene.battingSide:scene.battingSide];
  const ids=scene.batting?[...(scene.inning>=7&&lead<=-1&&lead>=-3&&scene.bases.some(Boolean)?["PE21"]:[]),...(pitcher.stats.velocity>=batter.stats.contact+5?["PE20"]:[])]:[...(loaded&&[1,2].includes(scene.outs)?["PE22"]:[]),...(scene.inning>=6&&p.fatigue>=60&&p.fatigue<80?["PE24"]:[]),...(scene.inning>=7&&lead===1&&!loaded?["PE23"]:[])];
  if(scene.batting&&pitcher.stats.velocity>=batter.stats.contact+5)ids.push('PE79');
  if(!scene.batting&&loaded)ids.push('PE80');
  const eligible=ids.filter(id=>proIdFree(s,id,"game"));if(!eligible.length)return false;ledger.attemptedGames.push(scene.gameId);
  if(random(s,"events")>=params["pro_events.game_chance"])return false;
  const first=eligible[0],variants=first==='PE20'?eligible.filter(id=>['PE20','PE79'].includes(id)):first==='PE22'?eligible.filter(id=>['PE22','PE80'].includes(id)):[first];
  const id=variants[Math.floor(random(s,'events')*variants.length)];
  s.careerEvent=createProEvent(s,id,context(s,id,s.date,{channel:"game",gameId:scene.gameId,field:scene.batting?"batting":"pitching"}));s.careerEvent.scene=scene;recordProChoice(s,s.careerEvent);return true;
}

export function openProStealEvent(s:GameState,scene:EventScene,runnerId:string){
  if(!proEventsEnabled(s)||!s.weekProgress||s.careerEvent||s.careerNotice||runnerId!==s.playerId)return false;
  const p=getPlayer(s),m=s.matchProgress,ledger=ensureProEvents(s);
  if(!m?.ready||m.gameId!==scene.gameId||m.bases[0]?.playerId!==p.id||m.bases[1]||!active(p)||!available(p,s.date))return false;
  if(Math.abs(scene.score[0]-scene.score[1])!==1||ledger.attemptedGames.includes(scene.gameId)||!proChannelFree(s,'game')||!proIdFree(s,'PE81','game'))return false;
  ledger.attemptedGames.push(scene.gameId);
  if(random(s,'events')>=params['pro_events.game_chance'])return false;
  s.careerEvent=createProEvent(s,'PE81',context(s,'PE81',s.date,{channel:'game',gameId:scene.gameId,field:'batting'}));
  s.careerEvent.scene={...scene,batting:true,running:true};recordProChoice(s,s.careerEvent);return true;
}
