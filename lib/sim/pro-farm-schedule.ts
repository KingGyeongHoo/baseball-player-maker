import type {Game,GameState} from './types';
import {threeGameSchedule} from './pro-schedule';
import {allstarBreak,nextSeriesDate,refreshProCalendarBounds} from './pro-allstar-calendar';
export const farmSeasonGames=117;
const add=(date:string,n:number)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
export function nextFarmDate(date:string,year=Number(date.slice(0,4))){while(new Date(date+'T00:00:00Z').getUTCDay()===4||allstarBreak(date,year))date=add(date,1);return date;}
export function farmSchedule(year:number,ids:number[],start='03-22',divisions?:[number[],number[]]):Game[]{
  if(divisions)return divisionFarmSchedule(year,divisions,start);
  const games=threeGameSchedule(year,ids,12,start,'farm-base'),ring=[...ids];let date=nextSeriesDate(`${year}-${start}`);
  for(let block=0;block<36;block++){
    const dates=Array.from({length:3},()=>{date=nextFarmDate(date,year);const current=date;date=add(date,1);return current;});
    for(let pair=0;pair<5;pair++)for(let day=0;day<3;day++){
      const g=games[block*15+pair*3+day];g.date=dates[day];g.id=`${year}-pro-second-117-${block}-${pair}-${day}`;g.competitionId='pro-second';g.rulesetId='pro-farm-117-v1';
    }
  }
  for(let round=0;round<9;round++){
    date=nextFarmDate(date,year);
    for(let pair=0;pair<5;pair++){
      const a=ring[pair],b=ring[9-pair],i=ids.indexOf(a),j=ids.indexOf(b),distance=(j-i+10)%10;
      const home=distance<5||distance===5&&i<j?a:b,away=home===a?b:a;
      games.push({id:`${year}-pro-second-117-single-${round}-${pair}`,date,homeTeamId:home,awayTeamId:away,competitionId:'pro-second',round:37+round,rulesetId:'pro-farm-117-v1',status:'scheduled',score:[0,0],innings:[[],[]],lineup:[],boxScore:{}});
    }
    ring.splice(1,0,ring.pop()!);date=add(date,1);
  }
  return games;
}
// 12팀 지구제(북부·남부 6팀씩): 팀당 117경기 = 같은 지구 5팀 × 15경기 + 다른 지구 6팀 × 7경기.
// 3연전 블록 37개(같은 지구 25 = 6팀 리그 2개를 5바퀴, 다른 지구 12 = 6라운드 교차 × 2)를 섞고,
// 마지막에 다른 지구 단일 경기 6라운드를 둔다. 날짜 규칙(목요일 휴식·올스타 휴식)은 10팀 일정과 같다.
function divisionFarmSchedule(year:number,[north,south]:[number[],number[]],start:string):Game[]{
  const robin=(ids:number[],round:number)=>{const ring=[ids[0],...Array.from({length:ids.length-1},(_,i)=>ids[1+((i+round)%(ids.length-1))])];return Array.from({length:ids.length/2},(_,i)=>[ring[i],ring[ids.length-1-i]] as [number,number]);};
  const cross=(round:number)=>north.map((id,i)=>[id,south[(i+round)%south.length]] as [number,number]);
  const intra=Array.from({length:25},(_,k)=>[...robin(north,k%5),...robin(south,k%5)]),inter=Array.from({length:12},(_,k)=>cross(k%6));
  const blocks:[number,number][][]=[];let a=0,b=0;
  for(let k=0;k<37;k++)blocks.push(Math.floor((k+1)*12/37)>Math.floor(k*12/37)?inter[b++]:intra[a++]);
  const homes=new Map<number,number>(),pairHomes=new Map<string,number>();
  const orient=([x,y]:[number,number],n:number)=>{
    const px=pairHomes.get(`${x}:${y}`)??0,py=pairHomes.get(`${y}:${x}`)??0;
    const home=px!==py?(px<py?x:y):(homes.get(x)??0)!==(homes.get(y)??0)?((homes.get(x)??0)<(homes.get(y)??0)?x:y):Math.min(x,y),away=home===x?y:x;
    homes.set(home,(homes.get(home)??0)+n);pairHomes.set(`${home}:${away}`,(pairHomes.get(`${home}:${away}`)??0)+n);return [home,away] as const;
  };
  const games:Game[]=[],base={competitionId:'pro-second',rulesetId:'pro-farm-117-v1',status:'scheduled' as const,score:[0,0] as [number,number],innings:[[],[]] as [number[],number[]],lineup:[],boxScore:{}};
  let date=nextSeriesDate(`${year}-${start}`);
  blocks.forEach((pairs,block)=>{
    const dates=Array.from({length:3},()=>{date=nextFarmDate(date,year);const current=date;date=add(date,1);return current;});
    pairs.forEach((pair,index)=>{const [home,away]=orient(pair,3);for(let day=0;day<3;day++)games.push({...base,id:`${year}-pro-second-div-${block}-${index}-${day}`,date:dates[day],homeTeamId:home,awayTeamId:away,round:block+1,innings:[[],[]],lineup:[],boxScore:{},score:[0,0]});});
  });
  for(let round=0;round<6;round++){
    date=nextFarmDate(date,year);
    cross(round).forEach((pair,index)=>{const [home,away]=orient(pair,1);games.push({...base,id:`${year}-pro-second-div-single-${round}-${index}`,date,homeTeamId:home,awayTeamId:away,round:38+round,innings:[[],[]],lineup:[],boxScore:{},score:[0,0]});});
    date=add(date,1);
  }
  return games;
}
// Preserve played games and their records. Only the unplayed farm schedule is rebuilt.
export function upgradeFarmSchedule(s:GameState){
  if(s.calendar.proFarmScheduleVersion===1)return false;
  const competition=s.calendar.competitions.find(c=>c.id==='pro-second');if(!competition)return false;
  const ids=competition.participantTeamIds,canonical=farmSchedule(s.calendar.seasonYear,ids),kept=s.calendar.events.filter(g=>g.competitionId==='pro-second'&&g.status!=='scheduled'&&!g.tiebreaker);
  const pairs=new Map<string,{a:number;b:number;n:number;homes:number}>();
  for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){
    const a=ids[i],b=ids[j],done=kept.filter(g=>[g.homeTeamId,g.awayTeamId].includes(a)&&[g.homeTeamId,g.awayTeamId].includes(b));
    const planned=canonical.filter(g=>[g.homeTeamId,g.awayTeamId].includes(a)&&[g.homeTeamId,g.awayTeamId].includes(b)).length;
    pairs.set(`${a}:${b}`,{a,b,n:Math.max(0,planned-done.length),homes:Math.max(0,canonical.filter(g=>g.homeTeamId===a&&g.awayTeamId===b).length-done.filter(g=>g.homeTeamId===a).length)});
  }
  const retained=s.calendar.events.filter(g=>g.competitionId!=='pro-second'||g.status!=='scheduled'||g.tiebreaker),used=new Set(retained.map(g=>g.id));
  let date=[s.date,canonical[0].date].sort().at(-1)!,index=0;
  while([...pairs.values()].some(p=>p.n>0)){
    date=nextFarmDate(date,s.calendar.seasonYear);
    const available=new Set(ids.filter(id=>!kept.some(g=>g.date===date&&[g.homeTeamId,g.awayTeamId].includes(id))));
    while(available.size>=2){
      const degree=(id:number)=>[...pairs.values()].reduce((n,p)=>n+(p.a===id||p.b===id?p.n:0),0);
      const a=[...available].sort((a,b)=>degree(b)-degree(a)||a-b)[0];
      const pair=[...pairs.values()].filter(p=>p.n>0&&(p.a===a?available.has(p.b):p.b===a&&available.has(p.a))).sort((a,b)=>degree(b.a)+degree(b.b)-degree(a.a)-degree(a.b)||b.n-a.n||a.a-b.a||a.b-b.b)[0];
      if(!pair){available.delete(a);continue;}
      const home=pair.homes>0?pair.a:pair.b,away=home===pair.a?pair.b:pair.a;let id:string;do{id=`${s.calendar.seasonYear}-pro-second-117-upgrade-${s.date}-${index++}`;}while(used.has(id));used.add(id);
      retained.push({id,date,homeTeamId:home,awayTeamId:away,competitionId:'pro-second',round:index,rulesetId:'pro-farm-117-v1',status:'scheduled',score:[0,0],innings:[[],[]],lineup:[],boxScore:{}});
      pair.n--;if(home===pair.a)pair.homes--;available.delete(pair.a);available.delete(pair.b);
    }
    date=add(date,1);
  }
  s.calendar.events=retained.sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));s.calendar.proFarmScheduleVersion=1;refreshProCalendarBounds(s.calendar);return true;
}
