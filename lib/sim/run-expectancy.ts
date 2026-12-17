// RE24(주자·아웃 24개 상황별 기대 득점)와 타격 이벤트 득점 가치.
// FanGraphs wOBA 가중치처럼 매 시즌 실제 경기에서 집계한다. 끝내기로 끊기는 9회 이후는 빼고 1~8회만 센다.
import type {GameState,ProLevel} from "./types";

export const runEvents=["BB","1B","2B","3B","HR","out"] as const;
export type RunEvent=typeof runEvents[number];
export type HitEvent=Exclude<RunEvent,"out">;
export type RunEventTally={n:number;runs:number;start:number[];end:number[]};
export type RunTally={states:number[];runs:number[];events:Record<RunEvent,RunEventTally>};
export type RunExpectancyBook={version:1;year:number;levels:Partial<Record<ProLevel,RunTally>>};
/** 반이닝 안 타석 기록: [시작 상황, 그때까지 득점, 이벤트 번호, 끝 상황(24=이닝 종료), 그 타석 득점] */
export type RunTrailEntry=[number,number,number,number,number];

export const INNING_OVER=24;
export const runExpectancyRules={
  lastTrackedInning:8,
  // 표본이 적은 시즌 초에는 MLB 평균 표와 기본 가중치 쪽으로 당긴다
  statePrior:20,
  eventPrior:200,
  /** MLB 2010–2015 RE24. 인덱스 = 아웃×8 + 1루(1)+2루(2)+3루(4) */
  defaultRunExpectancy:[
    .481,.859,1.100,1.437,1.350,1.784,1.964,2.292,
    .254,.509,.664,.884,.950,1.130,1.376,1.541,
    .098,.224,.319,.429,.353,.478,.580,.752,
  ],
  /** 아웃 대비 득점 가치(wOBA 척도 적용 전) */
  defaultHitWeights:{BB:.58,"1B":.74,"2B":1.04,"3B":1.32,HR:1.70} as Record<HitEvent,number>,
} as const;

export const baseOutState=(bases:readonly unknown[],outs:number)=>outs>=3?INNING_OVER:outs*8+(bases[0]?1:0)+(bases[1]?2:0)+(bases[2]?4:0);

const emptyTally=():RunTally=>({states:Array(24).fill(0),runs:Array(24).fill(0),
  events:Object.fromEntries(runEvents.map(e=>[e,{n:0,runs:0,start:Array(24).fill(0),end:Array(25).fill(0)}])) as Record<RunEvent,RunEventTally>});

/** 3아웃으로 끝난 반이닝을 시즌 집계에 더한다 */
export function recordHalfInning(s:GameState,level:ProLevel,trail:RunTrailEntry[],inningRuns:number){
  const world=s.proWorld;if(!world||!trail.length)return;
  const year=s.calendar.seasonYear;
  if(world.runExpectancy?.year!==year)world.runExpectancy={version:1,year,levels:{}};
  const tally=world.runExpectancy.levels[level]??=emptyTally();
  for(const [start,before,event,end,runs] of trail){
    tally.states[start]++;tally.runs[start]+=inningRuns-before;
    const row=tally.events[runEvents[event]];
    row.n++;row.runs+=runs;row.start[start]++;row.end[end]++;
  }
}

export function validRunExpectancyBook(value:unknown):value is RunExpectancyBook{
  if(!value||typeof value!=="object")return false;
  const book=value as RunExpectancyBook,counts=(row:unknown,length:number)=>Array.isArray(row)&&row.length===length&&row.every(n=>Number.isFinite(n)&&n>=0);
  return book.version===1&&Number.isInteger(book.year)&&!!book.levels&&typeof book.levels==="object"
    &&Object.entries(book.levels).every(([level,tally])=>["first","second"].includes(level)&&!!tally&&counts(tally.states,24)&&counts(tally.runs,24)
      &&runEvents.every(e=>{const row=tally.events?.[e];return !!row&&Number.isFinite(row.n)&&row.n>=0&&Number.isFinite(row.runs)&&counts(row.start,24)&&counts(row.end,25);}));
}

/** 이 시즌 이 레벨의 아웃 대비 이벤트 득점 가치. 집계가 없으면 기본값 */
export function hitWeights(s:GameState,level:ProLevel,year=s.calendar.seasonYear):Record<HitEvent,number>{
  const rules=runExpectancyRules,defaults=rules.defaultHitWeights;
  const tally=s.proWorld?.runExpectancy?.year===year?s.proWorld.runExpectancy.levels[level]:undefined;
  const out=tally?.events.out;
  if(!tally||!out?.n)return {...defaults};
  const re=[...tally.states.map((n,i)=>(tally.runs[i]+rules.statePrior*rules.defaultRunExpectancy[i])/(n+rules.statePrior)),0];
  const value=(row:RunEventTally)=>(row.end.reduce((sum,n,i)=>sum+n*re[i],0)-row.start.reduce((sum,n,i)=>sum+n*re[i],0)+row.runs)/row.n;
  const outValue=value(out);
  return Object.fromEntries((Object.keys(defaults) as HitEvent[]).map(e=>{
    const row=tally.events[e],observed=row.n?value(row)-outValue:0;
    return [e,(row.n*observed+rules.eventPrior*defaults[e])/(row.n+rules.eventPrior)];
  })) as Record<HitEvent,number>;
}
