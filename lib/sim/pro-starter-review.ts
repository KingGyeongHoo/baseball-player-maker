// 선발투수 1·2군 등록 심사: 팀 로테이션이 돌아가는 자리라 성적 기반 교체를 1년에 두 번만 한다.
// 시즌 시작(3월 15일 이후 첫 정기 심사)과 시즌 중간(1군 정규시즌 중간 지점 이후 첫 정기 심사). 부상 대체 등록은 언제든 한다.
import {addDays} from "./engine";
import type {GameState} from "./types";

type Club=NonNullable<GameState["proWorld"]>["clubs"][number];
export type StarterReviewWindow="opening"|"midseason";

/** 1군 정규시즌 중간 지점(전체 720경기 중 361번째 경기일) */
export const proMidseasonDate=(s:GameState)=>s.calendar.events.filter(g=>g.competitionId==="pro-first")[360]?.date;

const doneIn=(club:Club,year:number)=>club.starterReviews?.year===year?club.starterReviews.done:[];

/** 오늘 정기 심사가 선발투수 심사 기간이면 그 기간 */
export function starterReviewWindow(s:GameState,club:Club,year:number):StarterReviewWindow|undefined{
  if(s.date<`${year}-03-15`)return undefined;
  const done=doneIn(club,year);
  if(!done.includes("opening"))return "opening";
  const halfway=proMidseasonDate(s);
  return halfway&&s.date>=halfway&&!done.includes("midseason")?"midseason":undefined;
}
export function markStarterReview(club:Club,year:number,window:StarterReviewWindow){
  club.starterReviews={year,done:[...doneIn(club,year),window]};
}
/** 다음 선발투수 등록 심사일. 이번 시즌 두 번을 다 썼으면 undefined */
export function nextStarterReviewDate(s:GameState,club:Club,year:number){
  const done=doneIn(club,year),review=club.nextReview&&club.nextReview>s.date?club.nextReview:s.date;
  if(!done.includes("opening"))return review<`${year}-03-15`?`${year}-03-15`:review;
  const halfway=proMidseasonDate(s);if(done.includes("midseason")||!halfway)return undefined;
  let date=review;while(date<halfway)date=addDays(date,14);
  return date;
}
