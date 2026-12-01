import {fatigueFor} from '../../lib/sim/activity-fatigue';
import {scoreText} from '../../lib/display';
import type {Player} from '../../lib/sim/types';
export default function FatiguePools({player}:{player:Player}){
  const pitcher=['선발','중간계투','마무리'].includes(player.primaryRole);
  return <dl className="fatigue-pools" aria-label="활동별 피로">
    <div><dt>공통 훈련</dt><dd>{scoreText(player.fatigue)}</dd></div>
    {(pitcher||player.twoWay)&&<div><dt>투구</dt><dd>{scoreText(player.gameFatigue?.pitching??0)}<small>등판 시 {scoreText(fatigueFor(player,'pitching'))}</small></dd></div>}
    {(!pitcher||player.twoWay)&&<div><dt>야수</dt><dd>{scoreText(player.gameFatigue?.fielding??0)}<small>타자 출전 시 {scoreText(fatigueFor(player,'fielding'))}</small></dd></div>}
  </dl>;
}
