import {drawNationalGroups,drawRoll,drawShuffle,korea,nationalCountryTools,nationalNames} from './national-draw';
import type {NationalKind} from './national-teams';

export type QualifyingRow={name:string;wins:number;losses:number;diff:number;through:boolean};
export type QualifyingSeries={upper:string;lower:string;wins:[number,number]};
export type QualifyingRound={name:string;note:string;groups?:QualifyingRow[][];series?:QualifyingSeries[];byes?:string[]};
/** 본선 진출국을 가리는 예선. direct는 예선 없이 본선에 오른 나라다. */
export type NationalQualifying={version:1;direct:string[];rounds:QualifyingRound[];qualified:string[]};
export const hasNationalQualifying=(kind:NationalKind)=>kind==='wbc'||kind==='premier12'||kind==='olympics';

// 실제 경기 엔진에서 잰 능력치 차이별 승률에 맞춘 값: 4 차이 64%, 8 차이 76%, 14 차이 88%.
const toolsPerLogit=7;

/**
 * 예선은 경기마다 승패와 점수 차만 정하고 선수 기록은 남기지 않는다.
 * koreaTools는 한국 대표 명단의 평균 능력치다. 다른 나라는 등급 능력치를 쓴다.
 */
export function runNationalQualifying(seed:string|number,kind:NationalKind,year:number,koreaTools?:number):NationalQualifying|undefined{
  if(!hasNationalQualifying(kind))return;
  const key=`${year}:${kind}:${seed}:qualifying`,ageLimited=kind==='olympics';
  const tools=(name:string)=>name===korea&&koreaTools!==undefined?koreaTools:nationalCountryTools(name,ageLimited);
  let draw=0;const next=()=>drawRoll(`${draw++}:${key}`);
  const upperWins=(a:string,b:string)=>next()<1/(1+Math.exp((tools(b)-tools(a))/toolsPerLogit));
  const league=(names:readonly string[],advance:number):QualifyingRow[]=>{
    const rows=names.map(name=>({name,wins:0,losses:0,diff:0,through:false}));
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
      const [winner,loser]=upperWins(rows[i].name,rows[j].name)?[rows[i],rows[j]]:[rows[j],rows[i]],margin=1+Math.floor(next()**2*8);
      winner.wins++;loser.losses++;winner.diff+=margin;loser.diff-=margin;
    }
    return rows.sort((a,b)=>b.wins-a.wins||b.diff-a.diff||names.indexOf(a.name)-names.indexOf(b.name)).map((row,i)=>({...row,through:i<advance}));
  };
  // 3전 2선승. 상위 등급이 upper 자리에서 기다린다.
  const series=(uppers:readonly string[],lowers:readonly string[]):QualifyingSeries[]=>uppers.map((upper,i)=>{
    const wins:[number,number]=[0,0];while(Math.max(...wins)<2)wins[upperWins(upper,lowers[i])?0:1]++;
    return {upper,lower:lowers[i],wins};
  });
  const winners=(rows:QualifyingSeries[])=>rows.map(row=>row.wins[0]>row.wins[1]?row.upper:row.lower);
  const losers=(rows:QualifyingSeries[])=>rows.map(row=>row.wins[0]>row.wins[1]?row.lower:row.upper);
  const through=(groups:QualifyingRow[][])=>groups.flatMap(group=>group.filter(row=>row.through).map(row=>row.name));
  const finish=(direct:string[],rounds:QualifyingRound[],passed:string[]):NationalQualifying=>{
    const chosen=new Set([...direct,...passed]);
    return {version:1,direct,rounds,qualified:nationalNames('S','A','B','C','D').filter(name=>chosen.has(name)).sort((a,b)=>Number(b===korea)-Number(a===korea))};
  };
  if(kind==='wbc'){
    const groups=drawNationalGroups(nationalNames('C','D'),3,key).map(group=>league(group,2));
    return finish(nationalNames('S','A','B'),[{name:'플레이오프',note:'C·D급 9개국 · 각 조 상위 2팀 진출',groups}],through(groups));
  }
  if(kind==='olympics'){
    const groups=drawNationalGroups(nationalNames('S','A','B','C','D'),4,key).map(group=>league(group,4));
    return finish([],[{name:'예선 조별리그',note:'23개국 모두 참가 · 각 조 상위 4팀 진출',groups}],through(groups));
  }
  // 프리미어12: 포스트시즌처럼 낮은 등급이 아래에서 올라가고 높은 등급은 위에서 기다린다.
  const [bye,...c]=drawShuffle(nationalNames('C'),key);
  const first=series(c,drawShuffle(nationalNames('D'),key));
  const second=series(drawShuffle(nationalNames('B'),key),drawShuffle([bye,...winners(first)],`second:${key}`));
  const final=series(drawShuffle(nationalNames('A'),key),drawShuffle(winners(second),`final:${key}`));
  const last=league(losers(final),3);
  return finish(nationalNames('S'),[
    {name:'1라운드',note:'C급 대 D급 · 3전 2선승',series:first,byes:[bye]},
    {name:'2라운드',note:'B급 대 1라운드 통과팀 · 3전 2선승',series:second},
    {name:'최종 라운드',note:'A급 대 2라운드 승자 · 3전 2선승 · 승자 5팀 진출',series:final},
    {name:'패자부활전',note:'최종 라운드에서 진 5팀 풀리그 · 상위 3팀 진출',groups:[last]},
  ],[...winners(final),...through([last])]);
}

export function validNationalQualifying(q:NationalQualifying){
  const names=(rows:unknown)=>Array.isArray(rows)&&rows.length<=23&&rows.every(name=>typeof name==='string');
  return q?.version===1&&names(q.direct)&&names(q.qualified)&&new Set(q.qualified).size===q.qualified.length&&q.qualified.length>=12&&Array.isArray(q.rounds)&&q.rounds.length<=4&&q.rounds.every(round=>
    !!round&&typeof round.name==='string'&&typeof round.note==='string'&&(round.byes===undefined||names(round.byes))&&
    (round.groups===undefined||Array.isArray(round.groups)&&round.groups.every(group=>Array.isArray(group)&&group.every(row=>typeof row?.name==='string'&&[row.wins,row.losses,row.diff].every(Number.isFinite))))&&
    (round.series===undefined||Array.isArray(round.series)&&round.series.every(row=>typeof row?.upper==='string'&&typeof row.lower==='string'&&Array.isArray(row.wins)&&row.wins.length===2&&row.wins.every(Number.isFinite))));
}
