import { scoreText } from "../../lib/display";
import { useEffect, useId, useRef } from "react";
import { roleScore,roleLabel } from "../../lib/sim/engine";
import type { Player } from "../../lib/sim/types";

export default function RoleOffer({ player, disabled, onAnswer }: { player: Player; disabled: boolean; onAnswer: (accept: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    heading.current?.focus();
    return () => el?.close();
  }, []);
  return <dialog className="modal role-offer-modal" ref={dialog} aria-labelledby={titleId} onCancel={event => event.preventDefault()}>
    <div className="modal-header"><h2 id={titleId} tabIndex={-1} ref={heading}>감독의 새로운 제안</h2><span className="position-tag">ROLE OFFER</span></div>
    <div className="guide-content"><p>{player.name} 선수, <b>{roleLabel(player.roleOffer!,player.careerMode)}</b> 역할에서 새로운 가능성을 발견했습니다.</p>
      <div className="offer-comparison"><div><span>현재 역할</span><b>{roleLabel(player.primaryRole,player.careerMode)}</b><strong>{scoreText(roleScore(player))}</strong></div><span aria-hidden="true">→</span><div><span>제안받은 역할</span><b>{roleLabel(player.roleOffer!,player.careerMode)}</b><strong>{scoreText(roleScore(player, player.roleOffer!))}</strong></div></div>
      <div className="modal-actions"><button className="secondary" disabled={disabled} onClick={() => onAnswer(false)}>현재 역할 유지</button><button className="primary" disabled={disabled} onClick={() => onAnswer(true)}>새 역할 수락</button></div>
    </div>
  </dialog>;
}
