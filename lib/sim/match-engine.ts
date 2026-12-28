import {conditioningMultiplier,equipmentStats} from './offseason-shop';
import {syncTrainingDiary} from './pro-selection';
import {advanceInjuryRecovery,assessInjuryExposure} from './injury-system';
import {injuryRules} from './injury-rules';
import {openNationalMatchChoice} from "./national-tournament";
import {springRoster,springLineup,springPriority,springSelectionScore} from './pro-spring';
import {nationalAway} from './national-teams';
import {currentProPosition} from "./pro-positions";
import {farmGameRoster,farmSelectionTier} from "./pro-farm-roster";
import { accumulation, advanceRunners, available, canBatAsDH, compareDesignatedHitters, clamp, effective, emptyRecord, hash, isPitcher, mergeRecord, params, pitchingRole, probabilities, random, roleFor, gameSelectionScore } from "./engine";
import {fieldingIndex,recordFieldingOuts,recordFieldingPlay} from "./fielding";
import {professionalLineup,proNotice} from "./pro-world";
import {playoffRosterFor} from "./pro-season";
import { applyMatchEffect, openScheduledEvent } from "./event-system";
import {createLiveAtBat} from "./live-at-bat";
import type { Game, GameState, Player, Position } from "./types";
import {recordEvaluationEnvironment} from "./evaluation-lifecycle";
import {openProMatchEvent,openProPreparation,openProStealEvent} from "./pro-event-runtime";
import type {ProAppearance} from "./pro-event-types";
import {packRecentBattingChange,packRecentPitchingChange,recentSample} from "./recent-records";
import {finishGameRecords,pitcherEntered,recordLeadChange} from "./game-records";
import {proBullpenPlan,proMatchParameters,proRecentTeamGames,proReliefPriority,proReliefReady,proRotationSlot} from './pro-balance';
import {estimatedProPitches,proBatterGameFatigue,finishProPitchingInning,proPitchFatigueRate,proPitchingFatigueRules,proPitchStint,proStarterEligible,proPitcherCollapsed,proRotationLeash} from './pro-pitching-fatigue';
import {farmPlayoffRoster,isFarmPostseason} from './pro-farm-postseason';
import {stolenBaseAttempt} from './base-stealing';
import {openFinalGameEvent} from './final-game-event';
import {teamPostseasonCondition,withPostseasonCondition} from './postseason-condition';
import {isFirstTeam,teamClub} from './team-ids';
import {baseOutState,recordHalfInning,runExpectancyRules,runEvents} from './run-expectancy';

// Every cursor and runner is serializable: returning at a choice never replays
// an inning, consumes a match draw early, or commits a partial game twice.
export function simulateGame(s: GameState, game: Game, rosters: Player[][]): boolean {
  const regulation=game.national?.youth?7:params["match.regular_innings"];
  const pro=s.careerMode==='pro',tier=(p:Player)=>game.exhibition==='spring'?springPriority(s,p):farmSelectionTier(p),configuration=pro?proMatchParameters(params):params;
  if(game.status==="completed"||game.status==="forfeit")return true;
  if(game.competitionId==="pro-second")rosters=[game.homeTeamId,game.awayTeamId].map(team=>farmGameRoster(s,team));
  if(isFarmPostseason(game.competitionId))rosters=farmPlayoffRoster(s,game);
  if(game.exhibition==='spring')rosters=[game.homeTeamId,game.awayTeamId].map(team=>springRoster(s,team));
  rosters=rosters.map(roster=>playoffRosterFor(s,game,roster).filter(p=>!nationalAway(s,p,game.date)));
  if(!s.matchProgress)for(const p of rosters.flat())if(p.injury)advanceInjuryRecovery(p,game.date);
  const players = new Map(rosters.flat().map(p => [p.id, p]));
  const player = (id: string) => {const p=players.get(id);if(!p)throw new Error(`경기 명단 누락: ${id} / ${game.id} / 소속 ${s.players.find(p=>p.id===id)?.teamId}`);return p;};
  // 1군 포스트시즌은 팀 컨디션(경기마다 하락, 쉬는 날 회복)을 능력치에 반영한다. rosters는 [홈, 원정] 순서다.
  const conditions=game.competitionId.startsWith('pro-playoffs-')?[game.homeTeamId,game.awayTeamId].map(team=>teamPostseasonCondition(s,team,game.date)):[0,0];
  const sideOf=new Map(rosters.flatMap((roster,index)=>roster.map(p=>[p.id,index] as const)));
  const eff=(p:Player)=>{const side=sideOf.get(p.id);return withPostseasonCondition(effective(p),side===undefined?0:conditions[side]);};
  if (!s.matchProgress) {
    recordEvaluationEnvironment(s,game,rosters);
    const prepared=game.proPreparedLineup;
    const valid=prepared?.every(side=>[...side.field,...side.order,...side.pitchers,side.starter].every(id=>players.has(id)&&available(player(id),game.date))&&(!pro||pitchingRole(player(side.starter))==='선발'&&proStarterEligible(player(side.starter))));
    const sides = prepared&&valid?prepared.map(side=>({field:side.field.map(player),order:side.order.map(player),starter:player(side.starter),pitchers:side.pitchers.map(player)})):rosters.map(roster => game.exhibition==='spring'?springLineup(s,roster,game.date):professionalLineup(s,roster,game.date,game.evaluationPlayers));
    if (sides.some(side => side.field.length < 9 || !side.starter)) {
      game.status = "forfeit";
      game.forfeitTeamId = sides[0].field.length < 9 || !sides[0].starter ? game.homeTeamId : game.awayTeamId;
      return true;
    }
    if(openFinalGameEvent(s,game,rosters)){
      game.proPreparedLineup=sides.map(side=>({field:side.field.map(p=>p.id),order:side.order.map(p=>p.id),starter:side.starter!.id,pitchers:side.pitchers.map(p=>p.id)}));return false;
    }
    if(s.careerMode==="pro"&&!game.proPreparationChecked){game.proPreparationChecked=true;
      if(openProPreparation(s,game,sides.map(side=>({field:side.field.map(p=>p.id),starter:side.starter!.id})))){game.proPreparedLineup=sides.map(side=>({field:side.field.map(p=>p.id),order:side.order.map(p=>p.id),starter:side.starter!.id,pitchers:side.pitchers.map(p=>p.id)}));return false;}
    }
    delete game.proPreparedLineup;
    game.status = "inProgress";
    game.lineup = sides.map(side => [...side.order.map(p => p.id), side.starter!.id]);
    s.matchProgress = {
      ...(pro?{fieldingVersion:1 as const}:{}),
      gameId: game.id, sides: sides.map(side => ({ field: side.field.map(p => p.id), order: side.order.map(p => p.id), starter: side.starter!.id, pitchers: side.pitchers.map(p => p.id) })),
      original: rosters.flat().map(p => ({ id: p.id, fatigue: p.fatigue, lastPitched: p.lastPitched })),
      pitchers: sides.map(side => side.starter!.id), usedPitchers: sides.map(side => [side.starter!.id]), battingIndex: [0, 0], pitchOuts: [0, 0], recentEvents: [],
      defense: sides.map(side => side.field.slice(0, 8).reduce((sum, p) => sum + eff(p).defense, 0) / 8),
      arm: sides.map(side => [side.field[2], side.field[6], side.field[7]].reduce((sum, p) => sum + eff(p).arm / 3, 0)),
      inning: 1, battingSide: 1, outs: 0, pa: 0, runs: 0, bases: [null, null, null], ready: false, eventFatigue: 0,
      scoring:{stints:[]},
    };
    sides.forEach((side,index)=>pitcherEntered(s.matchProgress!,game,side.starter!.id,index,true));
    if(s.careerMode==="pro"){
      const starts:Record<string,ProAppearance>={},positions:Position[]=["C","SS","CF","2B","1B","3B","LF","RF","DH"];
      sides.forEach((side,index)=>{const teamId=index===0?game.homeTeamId:game.awayTeamId,level=game.competitionId.startsWith("pro-playoffs-")?"postseason":game.competitionId==="pro-first"?"first":"second";
        side.field.forEach((p,i)=>starts[p.id]={teamId,level,position:positions[i],startedField:true,startedPitching:false,dhPA:0});const p=side.starter!;starts[p.id]={teamId,level,position:p.twoWay?.pitchingPosition??p.position,startedField:!!starts[p.id]?.startedField,startedPitching:true,dhPA:0};});
      s.matchProgress.proStarts=starts;
    }
  }
  const m = s.matchProgress;
  if (m.gameId !== game.id) throw new Error("다른 경기가 진행 중입니다.");
  const recentTeamGames=pro?[game.homeTeamId,game.awayTeamId].map(team=>proRecentTeamGames(s,team,game.date)):[];
  // Reuse pregame condition on a resumed choice, even after an inning has
  // already updated lastPitched. Main/backup closing duties cannot reroll.
  const pregame=new Map(m.original.map(p=>[p.id,p]));
  const gameTeams=[game.homeTeamId,game.awayTeamId];
  const bullpenPlans=m.sides.map((side,index)=>proBullpenPlan(rosters[index].filter(p=>isPitcher(pitchingRole(p))).map(p=>{
    const original=pregame.get(p.id);return original?{...p,fatigue:original.fatigue,lastPitched:original.lastPitched}:p;
  }),s.seed,game.date,index,recentTeamGames[index],new Set(side.pitchers),new Set(game.evaluationPlayers??[]),
    pro?(isFirstTeam(gameTeams[index])?s.proWorld?.clubs[gameTeams[index]]?.closerId??null:null):undefined));
  // 선발 순번별 교체 기준(에이스는 길게, 5선발은 짧게)
  const starterLeash=m.sides.map(side=>proRotationLeash(pro?proRotationSlot(side.pitchers.map(player),side.starter,game.date):1));
  const line = (p: Player) => game.boxScore[p.id] ??= emptyRecord();
  if(pro)m.proPitchWorkload??={version:1,stints:{}};
  const pitchStint=(p:Player,starter:boolean)=>m.proPitchWorkload!.stints[p.id]??=
    proPitchStint(p.fatigue,proPitchFatigueRate(equipmentStats(p).stamina,conditioningMultiplier(p,s.calendar.seasonYear)),starter);
  if(pro)m.pitchers.forEach((id,side)=>pitchStint(player(id),m.usedPitchers[side].length===1));
  const forfeit = (side: number) => {
    game.status = "forfeit"; game.forfeitTeamId = side === 0 ? game.homeTeamId : game.awayTeamId;
    game.boxScore = {}; game.lineup = []; game.innings = [[], []]; game.score = [0, 0];
    delete game.proAppearances;delete game.proPreparedLineup;
    for (const original of m.original) { const p = player(original.id); p.fatigue = clamp(original.fatigue + (p.id === s.playerId ? m.eventFatigue : 0)); p.lastPitched = original.lastPitched; }
    delete s.matchProgress; delete s.matchEffect; delete s.stealEffect;
    return true;
  };
  let ended = false;
  // RE24 집계: 1·2군 정규시즌 1~8회 타석만
  const runLevel=pro&&!game.exhibition&&(game.competitionId==="pro-first"||game.competitionId==="pro-second")?(game.competitionId==="pro-first"?"first" as const:"second" as const):undefined;
  const finishHalf = () => {
    if(runLevel&&m.runTrail?.length&&m.outs>=3)recordHalfInning(s,runLevel,m.runTrail,m.runs);
    delete m.runTrail;
    if(pro){const side=1-m.battingSide;finishProPitchingInning(pitchStint(player(m.pitchers[side]),m.usedPitchers[side].length===1),m.usedPitchers[side].length===1);}
    game.innings[m.battingSide].push(m.runs);
    if (m.battingSide === 0) {
      if (m.inning >= regulation && game.score[0] !== game.score[1]) ended = true;
      m.inning++; m.battingSide = 1;
    } else m.battingSide = 0;
    m.outs = 0; m.pa = 0; m.runs = 0; m.bases = [null, null, null]; m.ready = false;
  };
  const maxInnings=game.national?Number.POSITIVE_INFINITY:game.exhibition?9:game.competitionId.startsWith("pro-playoffs-")?15:params["match.max_innings"];
  while (m.inning <= maxInnings && !ended) {
    const side = m.battingSide, pitchingSide = 1 - side;
    if (side === 0 && m.inning >= regulation && game.score[0] > game.score[1] && m.pa === 0) break;
    if (m.outs >= 3) { finishHalf(); continue; }
    if (m.ready && !available(player(m.pitchers[pitchingSide]), game.date)) { m.ready = false; m.pa--; }
    if(game.national&&m.inning>regulation&&m.pa===0&&m.outs===0&&!m.bases.some(Boolean)){const order=m.sides[side].order,index=(m.battingIndex[side]+8)%9;m.bases[1]={playerId:order[index],pitcherId:m.pitchers[pitchingSide]};}
    if (!m.ready) {
      if (++m.pa > params["match.max_pa"]) throw new Error(`타석 안전 한도 초과: seed=${s.seed}, game=${game.id}`);
      const current = player(m.pitchers[pitchingSide]);
      const starter=m.usedPitchers[pitchingSide].length===1;
      const lead = game.score[pitchingSide] - game.score[side];
      const {closerId,mainCloserId,longReliefId,setupId,bridgeId,earlyCloser}=bullpenPlans[pitchingSide]??{};
      const currentLine=game.boxScore[current.id]?.pitching;
      const limit=pro?Infinity:game.exhibition?(m.usedPitchers[pitchingSide].length<=3?3:6):starter?params['coach.starter_outs']:pitchingRole(current)==='마무리'?params['coach.closer_outs']:params['coach.relief_outs'];
      const fatigueLimit=pro?(starter?proPitchingFatigueRules.starterLimit*starterLeash[pitchingSide].limitRatio:proPitchingFatigueRules.relieverLimit):params['coach.replace_fatigue'];
      const collapse=pro&&proPitcherCollapsed(starter,currentLine?.R??0,currentLine?.BF??0,starterLeash[pitchingSide].runs);
      // 선발 투구수 한도는 바꿀 투수가 있을 때만 적용한다(불펜이 비면 계속 던진다)
      const pitchCap=pro&&starter&&(currentLine?.pitches??0)>=starterLeash[pitchingSide].pitches;
      const proMustExit=pro&&(collapse||starter&&!proStarterEligible(current)||!starter&&pitchStint(current,false).mustExit);
      const saveEntry=!game.exhibition&&!starter&&!!closerId&&current.id!==closerId&&(m.inning>=9||pro&&earlyCloser&&m.inning===8)&&m.pa===1&&m.outs===0&&game.score[pitchingSide]>game.score[side]&&game.score[pitchingSide]-game.score[side]<=3&&proReliefReady(player(closerId),game.date,undefined,recentTeamGames[pitchingSide],true);
      // A farm evaluation must produce a real outing even without a save chance.
      // Enter at a clean inning from the sixth, preserving availability and rest.
      const evaluationReliever=game.competitionId==='pro-second'&&m.inning>=6&&m.pa===1&&m.outs===0
        ?m.sides[pitchingSide].pitchers.map(player).find(p=>game.evaluationPlayers?.includes(p.id)
          &&!m.usedPitchers[pitchingSide].includes(p.id)&&['중간계투','마무리'].includes(pitchingRole(p))
          &&(!m.sides[pitchingSide].field.includes(p.id)||!!p.twoWay&&m.sides[pitchingSide].field[8]===p.id)
          &&available(p,game.date)&&p.fatigue<proPitchingFatigueRules.relieverLimit
          &&(!p.professional?.managedUntil||game.date>p.professional.managedUntil)
          &&proReliefReady(p,game.date,undefined,recentTeamGames[pitchingSide],p.id===closerId)):undefined;
      if (evaluationReliever || saveEntry || proMustExit || pitchCap || m.pitchOuts[pitchingSide] >= limit || current.fatigue+1e-9 >= fatigueLimit || !available(current, game.date)) {
        const unused=m.sides[pitchingSide].pitchers.map(player).filter(p=>!m.usedPitchers[pitchingSide].includes(p.id)&&(!m.sides[pitchingSide].field.includes(p.id)||!!p.twoWay&&m.sides[pitchingSide].field[8]===p.id)&&available(p,game.date)&&p.fatigue<(pro?proPitchingFatigueRules.relieverLimit:params['coach.replace_fatigue'])&&(!pro||['중간계투','마무리'].includes(pitchingRole(p)))&&(game.exhibition||p.id!==mainCloserId||closerId===mainCloserId));
        // Keep the designated closer out of middle innings even when he is
        // the only rested option. Other relievers cover first; an exhausted
        // bullpen can still use him in a genuine emergency.
        const middle=unused.filter(p=>p.id!==closerId||m.inning>=9&&lead>=1&&lead<=3);
        const pool=game.exhibition||!middle.length?unused:middle;
        const rested=pool.filter(p=>!pro||game.exhibition||proReliefReady(p,game.date,longReliefId,recentTeamGames[pitchingSide],p.id===closerId));
        const priority=(p:Player)=>{
          if(pro&&!game.exhibition)return proReliefPriority(p,game.date,m.inning,lead,closerId,longReliefId,setupId,bridgeId,recentTeamGames[pitchingSide].length);
          const closing=!game.exhibition&&p.id===closerId?(m.inning>=9&&lead>=1&&lead<=3?100:-100):0;
          return closing+(game.exhibition==='spring'?springSelectionScore(p,p.position,game.date):gameSelectionScore(p,pitchingRole(p),game.date));
        };
        // 투구수 한도만으로 바꿀 때는 쉬고 나온 셋업·중계(마무리 제외)가 있을 때만 바꾼다
        const capOnly=pitchCap&&!evaluationReliever&&!saveEntry&&!proMustExit&&current.fatigue+1e-9<fatigueLimit&&available(current,game.date);
        const next = evaluationReliever??(saveEntry?unused.find(p=>p.id===closerId):(capOnly?rested.filter(p=>p.id!==closerId):rested.length?rested:pool)
          .sort((a, b) => Number(game.evaluationPlayers?.includes(b.id)??false)-Number(game.evaluationPlayers?.includes(a.id)??false)||(pro?tier(a)-tier(b):0)||priority(b)-priority(a)||a.id.localeCompare(b.id))[0]);
        if (next) { pitcherEntered(m,game,next.id,pitchingSide);m.pitchers[pitchingSide] = next.id; m.usedPitchers[pitchingSide].push(next.id); m.pitchOuts[pitchingSide] = 0;if(pro)pitchStint(next,false); }
        else if(!saveEntry||proMustExit||current.fatigue+1e-9>=fatigueLimit||!available(current,game.date)){
          const canContinue=available(current,game.date)&&(!pro&&!!game.national||
            pro&&(!starter||capOnly)&&!proMustExit&&current.fatigue+1e-9<fatigueLimit);
          if(!canContinue)return forfeit(pitchingSide);
        }
      }
      m.ready=true;
      m.stealPending=true;
    }
    if(m.stealPending){
      const runner=m.bases[0];
      if(pro&&runner&&!m.bases[1]){
        const current=player(m.pitchers[pitchingSide]),source={rngStates:{...s.rngStates,match:hash(`${s.seed}:${game.id}:${m.inning}:${side}:${m.pa}:${runner.playerId}:steal`)}};
        const batter=player(m.sides[side].order[m.battingIndex[side]%9]);
        if(openProStealEvent(s,{gameId:game.id,inning:m.inning,battingSide:side,outs:m.outs,score:[...game.score],batting:true,running:true,bases:m.bases.map(r=>r?player(r.playerId).name:null),batterName:batter.name,pitcherName:current.name,batterId:batter.id,pitcherId:current.id},runner.playerId))return false;
        const effect=s.stealEffect?.gameId===game.id&&s.stealEffect.runnerId===runner.playerId?s.stealEffect.adjustment:undefined;
        const result=stolenBaseAttempt(eff(player(runner.playerId)),eff(current),eff(player(m.sides[pitchingSide].field[0])),random(source,'match'),random(source,'match'),effect);
        delete s.stealEffect;
        m.stealPending=false;
        if(result!=='none'){
          const runnerLine=line(player(runner.playerId)).batting;
          if(result==='safe'){runnerLine.SB=(runnerLine.SB??0)+1;m.bases[1]=runner;}
          else {
            runnerLine.CS=(runnerLine.CS??0)+1;m.outs++;line(current).pitching.outs++;m.pitchOuts[pitchingSide]++;current.lastPitched=game.date;
            if(m.fieldingVersion===1)recordFieldingOuts(m.sides[pitchingSide].field.map(player),line);
            if(!pro)current.fatigue=clamp(current.fatigue+params['fatigue.pitch_out']*accumulation(equipmentStats(current).stamina)*conditioningMultiplier(current,s.calendar.seasonYear));
          }
          m.bases[0]=null;
          if(m.outs>=3){m.ready=false;continue;}
        }
      }
      m.stealPending=false;
    }
    const orderIndex = m.battingIndex[side] % 9;
    let batter = player(m.sides[side].order[orderIndex]);
    const pitcher = player(m.pitchers[pitchingSide]);
    if(game.exhibition&&m.inning>=4){
      const fieldIndex=m.sides[side].field.indexOf(batter.id),position=(["C","SS","CF","2B","1B","3B","LF","RF","DH"] as Position[])[fieldIndex];
      const substitute=rosters[side].filter(p=>!isPitcher(p.primaryRole)&&available(p,game.date)&&!game.lineup[side].includes(p.id)&&p.eligiblePositions.includes(position))
        .sort((a,b)=>(pro?tier(a)-tier(b):0)||Number(pro&&currentProPosition(b,position))-Number(pro&&currentProPosition(a,position))||gameSelectionScore(b,roleFor(position),game.date,position)-gameSelectionScore(a,roleFor(position),game.date,position)||a.id.localeCompare(b.id))[0];
      if(substitute){m.sides[side].field[fieldIndex]=substitute.id;m.sides[side].order[orderIndex]=substitute.id;game.lineup[side].push(substitute.id);batter=substitute;
        m.defense[side]=m.sides[side].field.slice(0,8).reduce((sum,id)=>sum+eff(player(id)).defense,0)/8;
        m.arm[side]=[2,6,7].reduce((sum,i)=>sum+eff(player(m.sides[side].field[i])).arm/3,0);
      }
    }
    if (!available(batter, game.date)) {
      const fieldIndex = m.sides[side].field.indexOf(batter.id);
      const position = (["C", "SS", "CF", "2B", "1B", "3B", "LF", "RF", "DH"] as Position[])[fieldIndex];
      const substitute = rosters[side].filter(p => available(p, game.date) && !m.sides[side].field.includes(p.id) && (!m.usedPitchers[side].includes(p.id)||!!p.twoWay&&position==='DH') && (position==='DH'?canBatAsDH(p):p.eligiblePositions.includes(position)))
        .sort((a, b) => position==='DH'?compareDesignatedHitters(a,b,game.date):(pro?tier(a)-tier(b):0)||Number(pro&&currentProPosition(b,position))-Number(pro&&currentProPosition(a,position))||gameSelectionScore(b, roleFor(position),game.date,position) - gameSelectionScore(a, roleFor(position),game.date,position) || a.id.localeCompare(b.id))[0];
      if (!substitute) return forfeit(side);
      m.sides[side].field[fieldIndex] = substitute.id; m.sides[side].order[orderIndex] = substitute.id; game.lineup[side].push(substitute.id); batter = substitute;
    }
    const userAtBat=batter.id === s.playerId || pitcher.id === s.playerId;
    const scene ={
      gameId: game.id, inning: m.inning, battingSide: side, outs: m.outs, score: [...game.score], batting: batter.id === s.playerId,
      bases: m.bases.map(runner => runner ? player(runner.playerId).name : null), batterName: batter.name, pitcherName: pitcher.name,batterId:batter.id,pitcherId:pitcher.id,
    };
    // 타격·투구 이벤트(확률 보정 선택지가 있는 장면)는 공 하나씩 직접 플레이하는 타석으로 연다
    const attachLiveAtBat=()=>{
      const event=s.careerEvent;if(!event||event.liveAtBat||!userAtBat||!event.choices.some(choice=>choice.outcomes.some(outcome=>outcome.match)))return;
      const focus=game.finalFocus,finalEffect=focus&&(focus.field==='batting'?focus.playerId===batter.id:focus.playerId===pitcher.id)?focus.effect:undefined;
      const base=probabilities(eff(batter),eff(pitcher),m.defense[pitchingSide],m.arm[pitchingSide],configuration),probs=finalEffect?applyMatchEffect(base,finalEffect):base;
      event.liveAtBat=createLiveAtBat({seed:s.seed,scene,mode:batter.id===s.playerId?'batting':'pitching',gameId:game.id,batterId:batter.id,pitcherId:pitcher.id,batterName:batter.name,pitcherName:pitcher.name,
        batterNumber:batter.jerseyNumber,pitcherNumber:pitcher.jerseyNumber,bats:batter.bats,throws:pitcher.throws,contact:eff(batter).contact,power:eff(batter).power,speed:eff(batter).speed,defense:m.defense[pitchingSide],control:eff(pitcher).control,velocity:eff(pitcher).velocity,movement:eff(pitcher).movement,probs:{bb:probs.bb,hit:probs.hit,hr:probs.hr,double:probs.double,triple:probs.triple,k:probs.k}});
    };
    if(openNationalMatchChoice(s,game,batter,pitcher)){attachLiveAtBat();return false;}
    if (userAtBat&&(openProMatchEvent(s,scene,batter,pitcher)||openScheduledEvent(s, "game",scene))){attachLiveAtBat();return false;}
    m.battingIndex[side]++;
    const bat = line(batter).batting, pit = line(pitcher).pitching, b = eff(batter), p = eff(pitcher);
    const effect = s.matchEffect?.gameId === game.id && s.matchEffect.batterId === batter.id && s.matchEffect.pitcherId === pitcher.id ? s.matchEffect : undefined;
    const fielder=m.fieldingVersion===1?player(m.sides[pitchingSide].field[fieldingIndex(hash(`${s.seed}:${game.id}:${m.inning}:${side}:${m.battingIndex[side]}:field`))]):undefined;
    const focus=game.finalFocus,finalEffect=focus&&(focus.field==='batting'?focus.playerId===batter.id:focus.playerId===pitcher.id)?focus.effect:undefined;
    const base=probabilities(b,p,fielder?eff(fielder).defense:m.defense[pitchingSide],m.arm[pitchingSide],configuration);
    const probs = applyMatchEffect(finalEffect?applyMatchEffect(base,finalEffect):base,effect);
    const referenceBase=fielder?probabilities(b,p,configuration['match.defense_center'],m.arm[pitchingSide],configuration):undefined;
    const reference=referenceBase?applyMatchEffect(finalEffect?applyMatchEffect(referenceBase,finalEffect):referenceBase,effect):undefined;
    const expectedOut=reference?(1-reference.hit)*(1-reference.k)/((1-reference.hit)*(1-reference.k)+reference.hit*(1-reference.hr)):0;
    if (s.matchEffect?.gameId === game.id) delete s.matchEffect;
    const batBefore = { ...bat }, pitBefore = { ...pit };
    bat.PA++; pit.BF++; pitcher.lastPitched = game.date;
    if(pro&&m.proStarts&&m.sides[side].field[8]===batter.id){
      const appearance=m.proStarts[batter.id]??={teamId:gameTeams[side],level:game.competitionId.startsWith('pro-playoffs-')?'postseason':game.competitionId==='pro-first'?'first':'second',position:'DH',startedField:false,startedPitching:false};
      appearance.dhPA=(appearance.dhPA??(bat.PA-1))+1;
    }
    const runStart=runLevel&&m.inning<=runExpectancyRules.lastTrackedInning?baseOutState(m.bases,m.outs):-1,runsBefore=m.runs;
    let walkoff = false;
    const score = (runner: { playerId: string; pitcherId: string }, hr = false) => {
      if (walkoff && !hr) return;
      game.score[side]++; m.runs++; line(player(runner.playerId)).batting.R++;
      recordLeadChange(m,game,side,runner.pitcherId);
      line(player(runner.pitcherId)).pitching.R++; line(player(runner.pitcherId)).pitching.ER++; bat.RBI++;
      if (side === 0 && m.inning >= 9 && game.score[0] > game.score[1]) walkoff = true;
    };
    // 직접 플레이한 타석은 확률 대신 확정 결과를 쓴다(주자 진루 판정은 그대로 난수)
    const live=effect?.live;
    if (live ? live.kind === "BB" : random(s, "match") < probs.bb) {
      bat.BB++; pit.BB++;
      advanceRunners(m.bases, { playerId: batter.id, pitcherId: pitcher.id }, 0, () => false, score);
    } else {
      bat.AB++;
      if (live ? live.kind !== "SO" && live.kind !== "out" : random(s, "match") < probs.hit) {
        bat.H++; pit.H++;
        const kind = live ? 0 : random(s, "match");
        const n = live ? ({HR:4,"2B":2,"3B":3,"1B":1} as Record<string,0|1|2|3|4>)[live.kind] : kind < probs.hr ? 4 : kind < probs.hr + probs.double ? 2 : kind < probs.hr + probs.double + probs.triple ? 3 : 1;
        if (n === 4) { bat.HR++; pit.HR++; } else if (n === 2) bat["2B"]++; else if (n === 3) bat["3B"]++;
        if(fielder&&n!==4)recordFieldingPlay(line(fielder),false,expectedOut);
        const extra = (runner: { playerId: string; pitcherId: string }) => random(s, "match") < clamp(params["running.extra_base"] + params["running.extra_slope"] * (eff(player(runner.playerId)).speed - m.arm[pitchingSide]), params["running.extra_min"], params["running.extra_max"]);
        advanceRunners(m.bases, { playerId: batter.id, pitcherId: pitcher.id }, n, extra, score);
      } else {
        m.outs++; pit.outs++; m.pitchOuts[pitchingSide]++;
        if (live ? live.kind === "SO" : random(s, "match") < probs.k) { bat.SO++; pit.SO++; }
        else {
          // Preserve the RNG stream of in-progress legacy games.
          if(!live)random(s, "match");
          if(fielder)recordFieldingPlay(line(fielder),true,expectedOut);
        }
        if(m.fieldingVersion===1)recordFieldingOuts(m.sides[pitchingSide].field.map(player),line);
        if(!pro)pitcher.fatigue = clamp(pitcher.fatigue + params["fatigue.pitch_out"] * accumulation(equipmentStats(pitcher).stamina)*conditioningMultiplier(pitcher,s.calendar.seasonYear));
      }
    }
    if(runStart>=0){
      const event=bat.BB>batBefore.BB?"BB":bat.HR>batBefore.HR?"HR":bat["3B"]>batBefore["3B"]?"3B":bat["2B"]>batBefore["2B"]?"2B":bat.H>batBefore.H?"1B":"out";
      (m.runTrail??=[]).push([runStart,runsBefore,runEvents.indexOf(event),baseOutState(m.bases,m.outs),m.runs-runsBefore]);
    }
    if(pro){
      const result=pit.BB>pitBefore.BB?'walk':pit.SO>pitBefore.SO?'strikeout':'inPlay';
      const roll=hash(`${s.seed}:${game.id}:${pitcher.id}:${m.battingIndex[side]}:${side}:pitches`)%1_000_000/1_000_000;
      const pitches=live?live.pitches:estimatedProPitches(result,equipmentStats(pitcher).control,roll),stint=pitchStint(pitcher,m.usedPitchers[pitchingSide].length===1);
      pit.pitches=(pit.pitches??0)+pitches;stint.inningPitches+=pitches;
      pitcher.fatigue=clamp(pitcher.fatigue+pitches*stint.rate);
    }else if (pit.outs === pitBefore.outs) pitcher.fatigue = clamp(pitcher.fatigue + params["fatigue.no_out_cost"] * accumulation(equipmentStats(pitcher).stamina)*conditioningMultiplier(pitcher,s.calendar.seasonYear));
    m.recentEvents.push({ playerId: batter.id, record: packRecentBattingChange(bat,batBefore) }, { playerId: pitcher.id, record: packRecentPitchingChange(pit,pitBefore) });
    m.ready = false;
    if (walkoff) { game.innings[side].push(m.runs); ended = true; }
  }
  game.status = "completed";
  for(const side of game.lineup)for(const id of [...side.slice(0,9),...side.slice(10)])line(player(id));
  finishGameRecords(game,m);
  if(s.careerMode==="pro")game.proAppearanceComplete=!!m.proStarts;
  for (let side = 0; side < 2; side++) {
    const outs = m.sides[side].pitchers.reduce((sum, id) => sum + (game.boxScore[id]?.pitching.outs ?? 0), 0);
    // 프로 타자는 수비 위치별 출전 피로(지명타자 포함), 고교는 기존 야수 피로를 쓴다
    const fielders = pro ? m.sides[side].field.slice(0, 9) : m.sides[side].field.slice(0, 8);
    fielders.forEach((id, index) => { if (!id || pro && index === 8 && m.sides[side].pitchers.includes(id)) return; const p = player(id); p.fatigue = clamp(p.fatigue + (pro ? proBatterGameFatigue(index) : params["fatigue.field_game"]) * outs / 27 * accumulation(equipmentStats(p).stamina)*conditioningMultiplier(p,s.calendar.seasonYear)); });
  }
  for (const [id, record] of Object.entries(game.boxScore)) {
    if(s.careerMode==="pro"&&(record.batting.PA||record.pitching.BF||record.pitching.outs)){const p=player(id),side=m.sides.findIndex(row=>row.field.includes(id)||row.pitchers.includes(id));(game.proAppearances??={})[id]=m.proStarts?.[id]??{teamId:side===0?game.homeTeamId:game.awayTeamId,level:game.competitionId.startsWith("pro-playoffs-")?"postseason":game.competitionId==="pro-first"?"first":"second",position:p.position,startedField:false,startedPitching:false};}
    if(game.evaluationEnvironment)(game.evaluationEnvironment.playerTeams??={})[id]=game.proAppearances?.[id]?.teamId??player(id).teamId;
    const p=player(id),farmPostseason=isFarmPostseason(game.competitionId),postseason=game.competitionId.startsWith("pro-playoffs-")||farmPostseason;
    if(game.exhibition==='spring'){p.seasonSpring??=emptyRecord();mergeRecord(p.seasonSpring,record);continue;}
    if(!postseason)mergeRecord(p.seasonStats,record);
    if(s.careerMode==="pro") {
      p.seasonByLevel ??= {first:emptyRecord(),second:emptyRecord()};
      if(farmPostseason){p.seasonFarmPostseason??=emptyRecord();mergeRecord(p.seasonFarmPostseason,record);}else if(postseason){p.seasonPostseason??=emptyRecord();mergeRecord(p.seasonPostseason,record);}else mergeRecord(p.seasonByLevel[game.competitionId==="pro-first"?"first":"second"],record);
      const club=String(teamClub(p.teamId));p.seasonByClub??={};p.seasonByClub[club]??={first:emptyRecord(),second:emptyRecord(),postseason:emptyRecord()};const clubRecords=p.seasonByClub[club];if(farmPostseason)clubRecords.farmPostseason??=emptyRecord();mergeRecord(clubRecords[farmPostseason?'farmPostseason':postseason?"postseason":game.competitionId==="pro-first"?"first":"second"]!,record);
      if(p.professional&&(record.batting.PA||record.pitching.BF||record.pitching.outs)){
        p.professional.lastAppearance=game.date;
        if(game.evaluationPlayers?.includes(p.id)){p.professional.lastEvaluation=game.date;delete p.professional.requestedEvaluationUntil;}
        if(game.competitionId==="pro-first"){
          const first=p.professional.firsts,debuts=!first.debut;
          if(debuts){first.debut=game.date;first.debutClub=teamClub(p.teamId);}
          if(game.lineup.some(side=>side.slice(0,10).includes(id)))first.start??=game.date;
          if(debuts&&id===s.playerId){
            const b=record.batting,pitch=record.pitching,pitching=isPitcher(p.primaryRole);
            const lines=[`${game.date} 1군 경기의 기록입니다`,
              ...(!pitching||p.twoWay?[`(타자) ${b.AB}타수 ${b.H}안타 ${b.HR}홈런 ${b.RBI}타점`]:[]),
              ...(pitching||p.twoWay?[`(투수) ${Math.floor(pitch.outs/3)}.${pitch.outs%3}이닝 ${pitch.SO}삼진 ${pitch.R}실점`]:[]),
              "능력 보너스 없이 이 순간을 커리어에 보관합니다."];
            proNotice(s,"first-team-debut","첫 1군 경기의 기록을 남겼습니다",lines.join("\n\n"));
          }
          if(record.batting.H)first.hit??=game.date;if(record.batting.HR)first.homeRun??=game.date;if(record.pitching.SO)first.strikeout??=game.date;
        }
      }
      if(id===s.playerId && game.competitionId==="pro-first" && (record.batting.PA||record.pitching.BF) && s.postSchool?.pro && !s.postSchool.pro.debutDate)s.postSchool.pro.debutDate=game.date;
    }
  }
  for (const event of m.recentEvents) { const p = player(event.playerId); p.recentAppearances.push(event.record); if (p.recentAppearances.length > 350) p.recentAppearances.shift(); }
  for (const original of m.original) {
    const p = player(original.id);
    let batting = 0, outs = 0, keepFrom = p.recentAppearances.length;
    for (let i = p.recentAppearances.length - 1; i >= 0; i--) {
      batting += recentSample(p.recentAppearances[i], false); outs += recentSample(p.recentAppearances[i], true); keepFrom = i;
      if (isPitcher(p.primaryRole) ? outs >= params["coach.recent_outs"] : batting >= params["coach.recent_pa"]) break;
    }
    p.recentAppearances = p.recentAppearances.slice(keepFrom);
    const record=game.boxScore[p.id],side=m.sides.find(row=>row.field.slice(0,8).includes(p.id));
    if(record&&(record.batting.PA||record.pitching.BF||side))assessInjuryExposure(s,p,{key:`game:${game.id}`,date:game.date,cause:'game',fatigue:Math.max(original.fatigue,p.fatigue),training:0,
      pitching:record.pitching.BF*injuryRules.pitchingLoadPerBatter,batting:record.batting.PA*injuryRules.battingLoadPerPA,
      fielding:side?injuryRules.fieldingGameLoad*side.pitchers.reduce((n,id)=>n+(game.boxScore[id]?.pitching.outs??0),0)/27:0});
    syncTrainingDiary(p);
  }
  delete s.matchProgress; delete s.matchEffect; delete s.stealEffect;
  return true;
}
