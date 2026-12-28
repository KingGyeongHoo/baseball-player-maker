"use client";
// 커리어 진행과 상관없이 3D 타석을 바로 해 보는 연습장. 기록과 저장에는 영향을 주지 않는다.
import {useState} from "react";
import type {LiveAtBat} from "../../lib/sim/live-at-bat";
import {createLiveAtBat,playLiveMove} from "../../lib/sim/live-at-bat";
import LiveAtBatPanel from "./live-at-bat";

const levels={school:{label:"고교",me:58,rival:50,probs:{bb:.08,hit:.26,hr:.05,double:.18,triple:.02,k:.25}},pro:{label:"프로",me:72,rival:70,probs:{bb:.08,hit:.27,hr:.1,double:.2,triple:.02,k:.22}},star:{label:"국가대표",me:88,rival:84,probs:{bb:.09,hit:.29,hr:.14,double:.22,triple:.02,k:.2}}} as const;
type Level=keyof typeof levels;
type Setup={mode:"batting"|"pitching";level:Level;night:boolean;left:boolean};
function open(setup:Setup,seed:string):LiveAtBat{
  const l=levels[setup.level],mine=setup.mode==="batting",bat=mine?l.me:l.rival,pitch=mine?l.rival:l.me;
  return createLiveAtBat({seed,mode:setup.mode,gameId:"practice",batterId:mine?"me":seed+"b",pitcherId:mine?seed+"p":"me",batterName:mine?"나":"상대 타자",pitcherName:mine?"상대 투수":"나",
    bats:mine&&setup.left?"L":"R",throws:!mine&&setup.left?"L":"R",contact:bat,power:bat,speed:60,defense:55,control:pitch,velocity:pitch,movement:pitch,probs:l.probs,
    scene:{gameId:"practice",inning:9,battingSide:mine?0:1,outs:2,bases:["주자",null,"주자"],score:mine?[3,4]:[4,3],batting:mine,batterName:"",pitcherName:""}});
}
export default function AtBatPractice(){
  const [setup,setSetup]=useState<Setup>({mode:"batting",level:"pro",night:true,left:false}),[game,setGame]=useState<{seed:string;ab:LiveAtBat}|null>(null);
  const play=(next=setup)=>{const seed=`practice-${Date.now().toString(36)}`;setGame({seed,ab:open(next,seed)});};
  const toggle=<K extends keyof Setup>(key:K,options:[Setup[K],string][])=><div className="practice-row">{options.map(([value,label])=><button type="button" key={label} aria-pressed={setup[key]===value} className={setup[key]===value?"active":""} onClick={()=>setSetup({...setup,[key]:value})}>{label}</button>)}</div>;
  return <main className="practice">{game?<><div className="practice-bar"><b>3D 타석 연습</b><button type="button" onClick={()=>play()}>새 타석</button><button type="button" onClick={()=>setGame(null)}>설정으로</button></div>
    <LiveAtBatPanel key={game.seed} ab={game.ab} seed={game.seed} eventId="practice" night={setup.night} disabled={false} description={setup.mode==="batting"?"9회말 2아웃 1·3루, 한 점 뒤진 상황.":"9회초 2아웃 1·3루, 한 점 앞선 상황."} onInput={move=>setGame(g=>g&&{...g,ab:playLiveMove(g.ab,g.seed,"practice",move)})} onFinish={()=>play()}/></>
    :<div className="practice-setup"><h1>3D 타석 연습</h1><p>기록에 남지 않는 연습입니다. 커리어에서는 경기 중 승부처 이벤트에서 같은 화면이 열립니다.</p>
      {toggle("mode",[["batting","타격"],["pitching","투구"]])}{toggle("level",[["school","고교"],["pro","프로"],["star","국가대표"]])}{toggle("left",[[false,"오른손"],[true,"왼손"]])}{toggle("night",[[true,"야간"],[false,"주간"]])}
      <button type="button" className="primary" onClick={()=>play()}>시작</button></div>}</main>;
}
