import {assignRole,isPitcher,roleFor,roleScore} from './engine';
import type {GameState,Player,Position} from './types';

// 학교 투수진(3개 학년 약 15명) 기준 보직 정원. 나머지는 모두 중계(RP).
export const schoolPitchingRoleRules={annualMinimumAdvantage:2,starters:5,closers:2};
const pitchingPositions=['SP','RP','CP'] as const;
type PitchingPosition=typeof pitchingPositions[number];
type SchoolPitchingReview={previous:Position;position:Position;changed:boolean};

const currentPitchingPosition=(p:Player)=>p.twoWay?.pitchingPosition??p.position;
const isSchoolPitcher=(p:Player)=>!p.careerMode&&!p.professional&&p.grade<=3&&pitchingPositions.some(position=>position===currentPitchingPosition(p));

const applyPitchingPosition=(p:Player,position:Position):SchoolPitchingReview=>{
  const previous=currentPitchingPosition(p);
  if(position!==previous){
    if(p.twoWay&&!isPitcher(p.primaryRole)){
      p.twoWay.pitchingPosition=position;
      p.eligiblePositions=[...new Set([...p.eligiblePositions,position])];
    }else assignRole(p,roleFor(position));
  }
  if(p.roleOffer&&isPitcher(p.roleOffer)){p.roleOffer=null;p.offerCandidate=null;p.offerWeeks=0;}
  return {previous,position,changed:position!==previous};
};

// 단일 선수 미리보기용: 세 보직 점수 중 가장 높은 보직. 실제 학교 배치는 팀 단위 정원 배정이 덮어쓴다.
export function assignSchoolPitchingRole(p:Player,entry=false){
  if(p.careerMode||p.professional)return;
  const previous=currentPitchingPosition(p);
  if(!pitchingPositions.some(position=>position===previous))return;
  const scores=pitchingPositions.map(position=>({position,score:roleScore(p,roleFor(position),position)}));
  const current=scores.find(row=>row.position===previous)!;
  const best=scores.reduce((best,row)=>row.score>best.score?row:best,current);
  return applyPitchingPosition(p,entry||best.score>=current.score+schoolPitchingRoleRules.annualMinimumAdvantage?best.position:previous);
}

// 학교별 투수진을 한 번에 보고 선발 점수 상위 → 선발, 남은 투수 중 마무리 점수 상위 → 마무리, 나머지 → 중계.
// 중계 점수와의 차이가 아닌 점수 자체로 비교해 전체 기량이 좋은 투수가 선발을 맡는다.
// 재학생(entry=false, 2학년 이상)은 현재 보직 점수에 annualMinimumAdvantage를 더해 잦은 보직 변경을 막는다. 난수는 쓰지 않는다.
export function assignSchoolTeamPitchingRoles(s:Pick<GameState,'players'>,entry=false){
  const rules=schoolPitchingRoleRules,reviews=new Map<string,SchoolPitchingReview>();
  const teams=new Map<number,Player[]>();
  for(const p of s.players)if(isSchoolPitcher(p))teams.set(p.teamId,[...(teams.get(p.teamId)??[]),p]);
  for(const staff of teams.values()){
    const rows=staff.map(p=>{
      const current=currentPitchingPosition(p),bonus=!entry&&p.grade>=2?rules.annualMinimumAdvantage:0;
      const score=(position:PitchingPosition)=>roleScore(p,roleFor(position),position)+(position===current?bonus:0);
      return {p,starter:score('SP'),closer:score('CP')};
    });
    // 동점이면 id 순으로 고정
    const order=(key:'starter'|'closer')=>(a:typeof rows[number],b:typeof rows[number])=>b[key]-a[key]||(a.p.id<b.p.id?-1:a.p.id>b.p.id?1:0);
    const starters=[...rows].sort(order('starter')).slice(0,rules.starters);
    const closers=rows.filter(row=>!starters.includes(row)).sort(order('closer')).slice(0,rules.closers);
    for(const row of rows){
      const position:Position=starters.includes(row)?'SP':closers.includes(row)?'CP':'RP';
      reviews.set(row.p.id,applyPitchingPosition(row.p,position));
    }
  }
  return reviews;
}
