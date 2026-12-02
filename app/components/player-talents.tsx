import {talentLabel} from '../../lib/sim/engine';
import {talentBand} from '../../lib/sim/talent';
import type {Player} from '../../lib/sim/types';

export default function PlayerTalents({player}:{player:Player}){
  return <section className="player-talents" aria-label="선수 재능"><div className="talent-grid">
    {(['batting','pitching'] as const).map(field=>{
      const label=talentLabel(player,field),tone=talentBand(player.talent[field]).tone;
      return <div className="talent-item" key={field}><span className="talent-caption">{field==='batting'?'타자':'투수'} 재능</span><strong className={`talent-value talent-${tone}`}>{label}</strong></div>;
    })}
  </div></section>;
}
