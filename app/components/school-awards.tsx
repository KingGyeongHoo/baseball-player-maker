'use client';
import {useState} from 'react';
import {positions} from '../../lib/sim/engine';
import type {GameState,Player} from '../../lib/sim/types';
import {hasPlayerRecords} from '../../lib/record-archive';

export function SchoolPersonalAwards({player}:{player:Player}){
 const rows=player.schoolAwards??[];
 if(!rows.length)return null;
 return <section className="panel"><div className="panel-heading"><h2>고교 수상 이력</h2></div><div className="table-scroll"><table><thead><tr><th>연도</th><th>학년</th><th>수상</th><th>지명 평가 가산점</th></tr></thead><tbody>{rows.map(row=><tr key={`${row.year}:${row.title}:${row.position}`}><td>{row.year}</td><td>{row.grade}학년</td><td>{row.title}{row.title==='고교 베스트나인'?` · ${positions[row.position]}`:''}</td><td>+{row.bonus}</td></tr>)}</tbody></table></div></section>;
}
export default function SchoolAwards({state,onRecords}:{state:GameState;onRecords:(id:string)=>void}){
 const [selected,setSelected]=useState<number>();
 const seasons=state.schoolAwardSeasons??[],season=seasons.find(row=>row.year===selected)??seasons.at(-1);
 return <section className="panel"><div className="panel-heading"><div><span className="eyebrow">HIGH SCHOOL AWARDS</span><h2>고교 시즌 어워드</h2></div>{season&&<select aria-label="고교 시상 연도" value={season.year} onChange={e=>setSelected(Number(e.target.value))}>{[...seasons].reverse().map(row=><option key={row.year} value={row.year}>{row.year}년</option>)}</select>}</div>{!season?<p className="empty-note">드래프트 직전, 시즌 활약을 바탕으로 수상자를 발표합니다.</p>:['고교 MVP','학년별 최우수 선수','고교 베스트나인'].map(title=><section className="school-award-category" key={title}><h3>{title}</h3><div className="table-scroll"><table><thead><tr><th>구분</th><th>선수</th><th>학교</th><th>학년</th></tr></thead><tbody>{season.awards.filter(row=>title==='학년별 최우수 선수'?row.title.includes('학년 최우수'):row.title===title).map(row=><tr key={`${row.title}:${row.position}`} className={row.playerId===state.playerId?'school-award-mine':undefined}><td>{title==='고교 베스트나인'?positions[row.position]:row.title}</td><td>{hasPlayerRecords(state,row.playerId)?<button className="text-button" onClick={()=>onRecords(row.playerId)}>{row.name}</button>:row.name}</td><td>{row.school}</td><td>{row.grade}학년</td></tr>)}</tbody></table></div></section>)}</section>;
}
