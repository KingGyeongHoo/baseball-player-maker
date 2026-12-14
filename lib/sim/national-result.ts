// 국제대회 결산 화면용: 1~3위, MVP·부문 수상, 포지션별 베스트팀
import type {NationalSelection} from './national-teams';
import type {Position} from './types';

export const nationalBestTeamSlots:Position[]=['C','1B','2B','3B','SS','LF','CF','RF','DH','SP','RP','CP'];
export type NationalAward=NonNullable<NonNullable<NationalSelection['tournament']>['awards']>[number];

const loser=(g:{homeTeamId:number;awayTeamId:number;advancingTeamId?:number})=>g.advancingTeamId===g.homeTeamId?g.awayTeamId:g.homeTeamId;

export function nationalPodium(entry:NationalSelection){
  const t=entry.tournament;if(!t?.finished)return undefined;
  const done=t.games.filter(g=>g.status==='completed'&&g.advancingTeamId!==undefined);
  const final=done.find(g=>g.national?.stage==='final'||g.national?.stage==='medals'&&g.national.group===0);
  const gold=t.champion??final?.advancingTeamId;
  const silver=final?loser(final):undefined;
  // 3위 결정전이 없는 대회(WBC)는 준결승 패자 두 팀이 공동 3위다
  const bronze=t.bronze!==undefined?[t.bronze]:done.filter(g=>g.national?.stage==='semi').map(loser).filter(id=>id!==silver&&id!==gold);
  const name=(id:number|undefined)=>id===undefined?undefined:t.countries[id]?.name;
  return {gold:gold===undefined?undefined:{id:gold,name:name(gold)!},silver:silver===undefined?undefined:{id:silver,name:name(silver)!},bronze:bronze.map(id=>({id,name:name(id)!})),shared:t.bronze===undefined&&bronze.length>1};
}

export function nationalResultAwards(entry:NationalSelection){
  const awards=entry.tournament?.awards??[];
  const find=(title:string)=>awards.find(a=>a.title===title);
  return {mvp:find('MVP'),pitcher:find('최우수 투수'),batter:find('최우수 타자'),bestTeam:nationalBestTeamSlots.map(slot=>({slot,award:find(`베스트팀 ${slot}`)}))};
}

export function nationalResultEntry(entries:NationalSelection[]|undefined,eventId:string|undefined){
  const match=eventId?.match(/^nt-result:(\d+):(\w+)$/);if(!match)return undefined;
  return entries?.find(e=>e.year===Number(match[1])&&e.kind===match[2]);
}
