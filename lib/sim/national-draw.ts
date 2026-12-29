import {hash} from './engine';

export const korea='대한민국';
/** 국제대회 참가국 등급. 한국의 전력은 실제 대표 명단으로 정해지고, 등급은 예선 시작 위치와 조 추첨에만 쓴다. */
export const nationalTiers={
  S:['베네수엘라','미국','도미니카공화국','일본'],
  A:['호주','푸에르토리코','대만',korea,'멕시코'],
  B:['캐나다','이탈리아','네덜란드','파나마','쿠바'],
  C:['콜롬비아','니카라과','체코','이스라엘','영국'],
  D:['중국','프랑스','스페인','독일'],
} as const;
export type NationalTier=keyof typeof nationalTiers;
const tierOrder=Object.keys(nationalTiers) as NationalTier[];
const tierByName=new Map<string,NationalTier>(tierOrder.flatMap(tier=>nationalTiers[tier].map(name=>[name,tier] as const)));
export const nationalTier=(name:string):NationalTier=>tierByName.get(name)??'D';
export const nationalNames=(...tiers:NationalTier[]):string[]=>tiers.flatMap(tier=>[...nationalTiers[tier]]);
// A급은 한국 성인 대표팀의 평균 능력치(약 77)와 비슷하게 두고 등급마다 4씩 차이를 둔다.
const tierTools:Record<NationalTier,number>={S:80,A:76,B:72,C:68,D:64};
// 25세 이하 대회(올림픽·APBC)는 한국처럼 다른 나라도 그만큼 약한 명단으로 나온다.
const ageLimitedDrop=5;
export const nationalCountryTools=(name:string,ageLimited=false)=>tierTools[nationalTier(name)]-(ageLimited?ageLimitedDrop:0);

// 경기 난수를 건드리지 않도록 저장 시드·대회·연도로만 정한다. 불러오기를 해도 결과가 같다.
export const drawRoll=(key:string)=>(hash(key)+.5)/4294967296;
export const drawShuffle=(names:readonly string[],key:string)=>names.map(name=>({name,order:drawRoll(`${name}:${key}`)})).sort((a,b)=>a.order-b.order||a.name.localeCompare(b.name)).map(row=>row.name);

/** 청소년대표는 예선 없이 등급별 비중으로 열두 나라를 뽑는다. 한국은 항상 0번으로 나간다. */
const youthWeight:Record<NationalTier,number>={S:200,A:40,B:8,C:.7,D:.15};
export function youthEntrants(key:string):string[]{
  const others=nationalNames('S','A','B','C','D').filter(name=>name!==korea);
  const seat=new Map(others.map(name=>[name,Math.log(drawRoll(`${name}:${key}:entry`))/youthWeight[nationalTier(name)]]));
  const chosen=new Set([...others].sort((a,b)=>seat.get(b)!-seat.get(a)!||a.localeCompare(b)).slice(0,11));
  return [korea,...others.filter(name=>chosen.has(name))];
}

/** 등급 순으로 조 수만큼 묶어(포트) 조마다 한 팀씩 넣는다. 조가 넷이면 S급끼리는 조별리그에서 만나지 않는다. */
export function drawNationalGroups(names:readonly string[],groupCount:number,key:string):string[][]{
  const pots=tierOrder.flatMap(tier=>drawShuffle(names.filter(name=>nationalTier(name)===tier),`pot:${key}`));
  const groups=Array.from({length:groupCount},()=>[] as string[]);
  for(let i=0;i<pots.length;i+=groupCount)drawShuffle(pots.slice(i,i+groupCount),`group-${i}:${key}`).forEach((name,group)=>groups[group].push(name));
  // 조 안의 순서는 경기 일정에 쓰이므로 다시 섞는다.
  return groups.map((group,i)=>drawShuffle(group,`order-${i}:${key}`));
}
