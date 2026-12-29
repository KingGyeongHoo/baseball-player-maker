"use client";
import {useEffect,useRef,useState} from "react";
import {jerseyChangeBlock,jerseyOptions} from "../../lib/jersey-numbers";
import {getPlayer} from "../../lib/sim/engine";
import type {GameState} from "../../lib/sim/types";

/** 내 선수의 등번호와 변경 버튼 */
export default function JerseyChange({state,onChange,disabled}:{state:GameState;onChange:(number:number)=>void;disabled?:boolean}){
  const [open,setOpen]=useState(false),blocked=jerseyChangeBlock(state);
  return <span className="jersey-change"><span>내 등번호 <b>{getPlayer(state).jerseyNumber??"—"}</b></span>
    <button type="button" className="secondary" disabled={disabled||!!blocked} title={blocked??(disabled?"진행을 멈춘 뒤 바꿀 수 있습니다.":undefined)} onClick={()=>setOpen(true)}>등번호 변경</button>
    {open&&<JerseyDialog state={state} onClose={()=>setOpen(false)} onChange={number=>{setOpen(false);onChange(number);}}/>}</span>;
}
export function JerseyDialog({state,onChange,onClose}:{state:GameState;onChange:(number:number)=>void;onClose:()=>void}){
  const ref=useRef<HTMLDialogElement>(null),[picked,setPicked]=useState<number>();
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  const options=jerseyOptions(state),{jerseyNumber:mine,mainJerseyNumber:main}=getPlayer(state),choice=options.find(o=>o.number===picked);
  return <dialog className="modal jersey-modal" ref={ref} onCancel={onClose} aria-label="등번호 변경"><div className="modal-header"><h2>등번호 변경</h2><button type="button" className="secondary" onClick={onClose}>닫기</button></div>
    <div className="guide-content"><p>이름이 있는 번호는 팀 동료가 쓰고 있습니다. 고르면 서로 번호를 맞바꿉니다.{options[0].number>=100&&` 잔류군·육성선수는 100번대를 답니다.${main===undefined?"":` 1·2군에 올라가면 ${main}번을 답니다.`}`}</p>
      <div className="jersey-grid">{options.map(o=><button type="button" key={o.number} aria-pressed={o.number===picked} disabled={!!o.retired||o.current} title={o.retired?`${o.retired} 영구결번`:undefined}
        className={[o.current?"mine":o.retired?"retired":o.holder?"":"free",o.number===picked?"selected":""].filter(Boolean).join(" ")} onClick={()=>setPicked(o.number)}><b>{o.number}</b><small>{o.current?"내 번호":o.retired?"영구결번":o.holder?.name??"비어 있음"}</small></button>)}</div>
      <div className="jersey-confirm"><span role="status">{!choice?"바꿀 번호를 골라 주세요.":choice.holder?`${choice.holder.name} 선수가 ${mine}번을 달고, 나는 ${choice.number}번을 답니다.`:`${mine}번에서 ${choice.number}번으로 바꿉니다.`}</span>
        <button type="button" className="primary" disabled={!choice} onClick={()=>choice&&onChange(choice.number)}>{choice?`${choice.number}번으로 변경`:"변경"}</button></div>
    </div></dialog>;
}
