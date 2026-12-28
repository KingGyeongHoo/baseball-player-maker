"use client";
import {useMemo,useState,type ReactNode} from "react";
import {positionLabel,isPitcher} from "../../lib/sim/engine";
import {totalRecords} from "../../lib/player-records";
import {departedPlayers,departureLabels,type DepartedPlayer,type DepartureKind} from "../../lib/record-archive";
import type {GameState,RecordLine} from "../../lib/sim/types";
import {dashboardRecordValues} from "./dashboard-records";

const PAGE=50;
const filters:{id:string;label:string;kinds?:DepartureKind[]}[]=[{id:"all",label:"전체"},{id:"retired",label:"은퇴",kinds:["retired"]},{id:"undrafted",label:"미지명",kinds:["undrafted"]},{id:"other",label:"지명·재학",kinds:["drafted","school","college"]}];
type SortId="recent"|"H"|"HR"|"RBI"|"wins"|"saves"|"SO";
const sorts:Record<"batting"|"pitching",[SortId,string][]>={batting:[["recent","최근 순"],["H","안타 많은 순"],["HR","홈런 많은 순"],["RBI","타점 많은 순"]],pitching:[["recent","최근 순"],["wins","승리 많은 순"],["saves","세이브 많은 순"],["SO","탈삼진 많은 순"]]};
const sortValue=(id:SortId,r:RecordLine)=>id==="H"||id==="HR"||id==="RBI"?r.batting[id]:id==="SO"?r.pitching.SO:id==="wins"||id==="saves"?r.games?.[id]??0:0;

/** 언제, 어디서, 왜 떠났는지 한 줄 설명 */
export const departureText=(d:DepartedPlayer)=>d.kind==="retired"?`${d.year}년 은퇴 · ${d.team}`:d.kind==="undrafted"?`${d.year}년 드래프트 미지명 · ${d.team}`:d.kind==="drafted"?`${d.year}년 ${d.team} 지명`:`${d.year}년까지 ${departureLabels[d.kind]} · ${d.team}`;
/** 프로는 1군 정규시즌 통산, 고교·대학은 전체 통산 */
const careerTotal=(d:DepartedPlayer)=>totalRecords(d.player.careerMode==="pro"?d.seasons.flatMap(s=>s.byLevel?[{records:s.byLevel.first}]:[]):d.seasons);

function DepartedList({state,onSelect}:{state:GameState;onSelect:(id:string)=>void}){
  const [query,setQuery]=useState(""),[kind,setKind]=useState("all"),[field,setField]=useState<"batting"|"pitching">("batting"),[sort,setSort]=useState<SortId>("recent"),[limit,setLimit]=useState(PAGE);
  const {departedRecords}=state;
  const all=useMemo(()=>departedPlayers({departedRecords}).map(row=>({...row,total:careerTotal(row)})),[departedRecords]);
  const rows=useMemo(()=>{
    const text=query.trim(),kinds=filters.find(f=>f.id===kind)?.kinds,pitching=field==="pitching";
    return all.filter(d=>(!kinds||kinds.includes(d.kind))&&(isPitcher(d.player.primaryRole)===pitching||!!d.player.twoWay||(pitching?d.total.pitching.BF:d.total.batting.PA)>0)&&(!text||d.player.name.includes(text)||d.team.includes(text)))
      .sort((a,b)=>(sort==="recent"?b.year-a.year:sortValue(sort,b.total)-sortValue(sort,a.total))||(pitching?b.total.pitching.outs-a.total.pitching.outs:b.total.batting.H-a.total.batting.H)||a.id.localeCompare(b.id));
  },[all,query,kind,field,sort]);
  const reset=<T,>(set:(value:T)=>void)=>(value:T)=>{set(value);setLimit(PAGE);};
  const shown=rows.slice(0,limit),pitching=field==="pitching";
  return <section className="panel departed-records"><div className="panel-heading"><div><span className="eyebrow">PAST PLAYERS</span><h2>은퇴·지난 선수 기록</h2></div><span className="small muted">{all.length.toLocaleString()}명 보관</span></div>
    {!all.length?<p className="empty-note">아직 떠난 선수가 없습니다. 선수가 은퇴하거나 졸업하면 연도별 기록이 여기에 남습니다.</p>:<>
      <div className="departed-toolbar">
        <input type="search" value={query} onChange={e=>reset(setQuery)(e.target.value)} placeholder="선수 이름이나 소속 검색" aria-label="지난 선수 검색"/>
        <div className="segmented" role="group" aria-label="구분">{filters.filter(f=>!f.kinds||all.some(d=>f.kinds!.includes(d.kind))).map(f=><button key={f.id} aria-pressed={kind===f.id} className={kind===f.id?"selected":""} onClick={()=>reset(setKind)(f.id)}>{f.label}</button>)}</div>
        <div className="segmented" role="group" aria-label="기록 분야">{([["batting","타자"],["pitching","투수"]] as const).map(([id,label])=><button key={id} aria-pressed={field===id} className={field===id?"selected":""} onClick={()=>{reset(setField)(id);setSort("recent");}}>{label}</button>)}</div>
        <label>정렬 <select value={sort} onChange={e=>reset(setSort)(e.target.value as SortId)}>{sorts[field].map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      {!rows.length?<p className="empty-note">조건에 맞는 선수가 없습니다.</p>:<div className="table-scroll" tabIndex={0} role="region" aria-label="지난 선수 목록, 가로로 스크롤 가능"><table><thead><tr>{["선수","구분","마지막 소속","포지션","시즌",...dashboardRecordValues(shown[0].total,pitching).map(([label])=>label)].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{shown.map(d=><tr key={d.id}><td><button className="player-name-button" onClick={()=>onSelect(d.id)}>{d.player.name}</button></td><td>{d.year} {departureLabels[d.kind]}</td><td>{d.team}</td><td>{positionLabel(d.player)}</td><td>{d.seasons.length}</td>{dashboardRecordValues(d.total,pitching).map(([label,value])=><td key={label}>{value}</td>)}</tr>)}</tbody></table></div>}
      {rows.length>limit&&<button className="secondary departed-more" onClick={()=>setLimit(limit+PAGE)}>더 보기 ({shown.length}/{rows.length.toLocaleString()})</button>}
      <p className="draft-board-note">통산 기록은 프로 선수는 1군 정규시즌, 고교·대학 선수는 전체 경기 기준입니다. 이름을 누르면 연도별 기록을 볼 수 있습니다.</p></>}
  </section>;
}

/** 개인 기록 탭: 선수 기록 ↔ 은퇴·지난 선수 목록 */
export default function RecordsTab({state,onRecords,children}:{state:GameState;onRecords:(id:string)=>void;children:ReactNode}){
  const [past,setPast]=useState(false),count=Object.keys(state.departedRecords??{}).length;
  return <><div className="segmented records-tab-switch" role="group" aria-label="개인 기록 보기"><button aria-pressed={!past} className={past?"":"selected"} onClick={()=>setPast(false)}>선수 기록</button><button aria-pressed={past} className={past?"selected":""} onClick={()=>setPast(true)}>은퇴·지난 선수{count?` ${count.toLocaleString()}명`:""}</button></div>
    {past?<DepartedList state={state} onSelect={id=>{onRecords(id);setPast(false);}}/>:children}</>;
}
