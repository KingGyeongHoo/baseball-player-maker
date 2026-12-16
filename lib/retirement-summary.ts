import {careerHonors,lifetimeRecords,isNationalSelection,nationalHonorTitles,type CareerHonor} from "./career-summary";
import {POHANG_CLUB,teamClub} from "./sim/team-ids";
import {getPlayer} from "./sim/engine";
import {clubName} from "./sim/pro-world";
import {allstarDates} from "./sim/pro-allstar-calendar";
import type {GameState} from "./sim/types";
import {individualTitleFromKind} from "./sim/pro-individual-awards";
import {militaryChampionshipExcluded} from './sim/military-rules';

export type CareerMilestone={id:string;date:string;dateLabel:string;title:string;detail:string;kind:"school"|"entry"|"record"|"allstar"|"award"|"national"|"transfer"|"retirement"};
const first=(rows:CareerHonor[])=>[...rows].sort((a,b)=>a.year-b.year||a.title.localeCompare(b.title,"ko"))[0];

// 선발·수상 내역 아이콘 카드용 묶음. 은퇴 화면은 은퇴일, 커리어 화면은 오늘까지 집계한다
export function careerHonorCollections(state:GameState,untilDate=state.date){
  const player=getPlayer(state),pro=player.professional,world=state.proWorld;
  const year=Number(untilDate.slice(0,4)),honors=careerHonors(state);
  const visible=(rows:CareerHonor[])=>rows.filter(row=>row.year<=year);
  const allstars=visible(honors.allstar).filter(row=>row.title==='올스타'||row.title==='2군 올스타');
  const youthNationals=visible(honors.national).filter(row=>row.title==="청소년 국가대표");
  const nationals=visible(honors.national).filter(row=>isNationalSelection(row)&&row.title!=="청소년 국가대표");
  const mvps=visible(honors.individual).filter(row=>row.title.endsWith("시즌 MVP"));
  const gold=visible(honors.gold),rookies=visible(honors.individual).filter(row=>/^(?:2군 )?신인(?:왕|상)$/.test(row.title));
  // 1·2군 개인 타이틀(타격왕 등)
  const titles=visible(honors.individual).filter(row=>!!individualTitleFromKind(row.title.replace(/^2군 /,'')));
  const championships:CareerHonor[]=[];
  const movements=[...(pro?.movements??[])].sort((a,b)=>a.date.localeCompare(b.date));
  for(const season of world?.seasons??[]){
    if(!pro||season.year>year||season.champion==null||season.endDate&&season.endDate>untilDate||championships.some(row=>row.year===season.year))continue;
    // Resolve membership at the title, before offseason FA moves. Legacy saves
    // without exact dates count only an unambiguous season-long club stint.
    const movement=season.endDate?movements.findLast(row=>row.date<=season.endDate!):undefined;
    const archived=player.career.find(row=>row.careerMode==='pro'&&row.year===season.year);
    const clubs=new Set(pro.service.filter(row=>row.from<=season.year&&row.to>=season.year).map(row=>row.club));
    const club=movement?movement.to:archived?.schoolId!==undefined?(archived.schoolId<0?null:teamClub(archived.schoolId)):clubs.size===1?[...clubs][0]:undefined;
    // 현역 복무가 걸친 시즌에 1군 기록이 없으면 우승 기록을 받지 않는다
    if(club===season.champion&&!militaryChampionshipExcluded(player,season.year,archived?.byLevel?.first))championships.push({year:season.year,title:'한국시리즈 우승',detail:clubName(state,club)});
  }
  return {honors,visible,allstars,youthNationals,nationals,mvps,
    collections:{allstar:allstars,gold,mvp:mvps,rookie:rookies,championship:championships,national:nationals,title:titles}};
}

// 선발·수상 내역 카드의 아이콘 한 개. caption은 아이콘 아래 연도, sub는 연도 아래 설명, chip은 맨 아래 남색 칩(미스터 올스타·MVP), mark는 트로피에 겹쳐 쓰는 약어, crown은 MVP 테두리 표시
export type HonorBadgeIcon='star'|'glove'|'mvp'|'rookie'|'ring'|'flag'|'title';
// absent: 선발됐지만 불참한 대회(회색·반투명으로 표시)
export type HonorBadge={key:string;year:number;icon:HonorBadgeIcon;silver?:boolean;crown?:boolean;absent?:boolean;mark?:string;caption:string;chip?:string;sub?:string;label:string};
export type HonorBadgeCard='allstar'|'gold'|'mvp'|'championship'|'national'|'title';
// 개인 타이틀 트로피 위에 적는 부문 약어
const TITLE_MARKS:Record<string,string>={타격왕:'타율',안타왕:'안타',홈런왕:'홈런',타점왕:'타점',득점왕:'득점',도루왕:'도루',출루율왕:'출루',장타율왕:'장타',다승왕:'다승',평균자책점왕:'ERA',탈삼진왕:'삼진',승률왕:'승률',홀드왕:'홀드',세이브왕:'세이브'};

// 카드별 아이콘 목록(오래된 것부터). 구단 최우수·와일드카드~플레이오프 MVP·영구결번은 이 섹션에 넣지 않는다
export function careerHonorBadges(state:GameState,untilDate=state.date):Record<HonorBadgeCard,HonorBadge[]>{
  const {collections,visible,honors}=careerHonorCollections(state,untilDate);
  const individual=visible(honors.individual),has=(year:number,title:string)=>individual.some(row=>row.year===year&&row.title===title);
  const detail=(row:CareerHonor)=>row.detail?` · ${row.detail}`:'';
  const allstar=collections.allstar.map((row):HonorBadge=>{
    const farm=row.title.startsWith('2군'),crown=has(row.year,`${farm?'2군 ':''}미스터 올스타`);
    return {key:`allstar:${row.year}:${row.title}`,year:row.year,icon:'star',silver:farm,crown,caption:String(row.year),...(crown?{chip:'미스터'}:{}),label:`${row.year}년 ${row.title}${detail(row)}${crown?' · 미스터 올스타':''}`};
  });
  const gold=collections.gold.map((row):HonorBadge=>({key:`gold:${row.year}:${row.title}`,year:row.year,icon:'glove',caption:String(row.year),sub:row.title,label:`${row.year}년 골든글러브 · ${row.title}`}));
  const mvp=[...collections.rookie.map(row=>({row,icon:'rookie' as const,name:'신인왕'})),...collections.mvp.map(row=>({row,icon:'mvp' as const,name:'MVP'}))].map(({row,icon,name}):HonorBadge=>{
    const farm=row.title.startsWith('2군');
    // 시즌 MVP는 연도만, 신인왕은 아래에 '신인왕'을 적는다
    return {key:`mvp:${row.year}:${row.title}`,year:row.year,icon,silver:farm,caption:String(row.year),...(icon==='rookie'?{sub:name}:{}),label:`${row.year}년 ${row.title}`};
  });
  const championship=collections.championship.map((row):HonorBadge=>{
    const crown=has(row.year,'한국시리즈 MVP');
    return {key:`championship:${row.year}`,year:row.year,icon:'ring',crown,caption:String(row.year),...(crown?{chip:'MVP'}:{}),label:`${row.year}년 한국시리즈 우승${detail(row)}${crown?' · 한국시리즈 MVP':''}`};
  });
  const national=collections.national.map((row):HonorBadge=>{
    // 연도 → 대회 이름 → (대회 MVP면) MVP 칩. 팀 성적은 적지 않는다
    const name=row.title.replace(' 국가대표','');
    const crown=has(row.year,`${name} MVP`);
    const absent=!!row.detail?.includes('불참');
    return {key:`national:${row.year}:${row.title}`,year:row.year,icon:'flag',crown,...(absent?{absent}:{}),caption:String(row.year),...(crown?{chip:'MVP'}:{}),sub:name,label:`${row.year}년 ${row.title}${detail(row)}${crown?' · 대회 MVP':''}`};
  });
  const title=collections.title.map((row):HonorBadge=>{
    const farm=row.title.startsWith('2군'),name=row.title.replace(/^2군 /,'');
    return {key:`title:${row.year}:${row.title}`,year:row.year,icon:'title',silver:farm,mark:TITLE_MARKS[name]??name.replace(/왕$/,''),caption:String(row.year),label:`${row.year}년 ${row.title}${detail(row)}`};
  });
  // 같은 해에는 1군 → 2군, 신인왕 → MVP 순서(목록 순서 유지)로 놓는다
  const chronological=(rows:HonorBadge[])=>rows.map((row,index)=>({row,index})).sort((a,b)=>a.row.year-b.row.year||Number(!!a.row.silver)-Number(!!b.row.silver)||a.index-b.index).map(({row})=>row);
  return {allstar:chronological(allstar),gold:chronological(gold),mvp:chronological(mvp),championship:chronological(championship),national:chronological(national),title:chronological(title)};
}

export function retirementSummary(state:GameState){
  const player=getPlayer(state),pro=player.professional!,world=state.proWorld!,retired=world.retired;
  const retiredDate=retired?.date??state.date;
  const {honors,visible,allstars,youthNationals,nationals,mvps,collections}=careerHonorCollections(state,retiredDate);
  const awards=[...visible(honors.gold),...visible(honors.individual).filter(row=>!mvps.includes(row)&&row.title!=="영구결번"),
    ...visible(honors.allstar).filter(row=>row.title.endsWith("미스터 올스타"))];
  const milestones:CareerMilestone[]=[];
  const add=(id:string,date:string,title:string,detail:string,kind:CareerMilestone["kind"],dateLabel=date.replaceAll("-","."))=>{
    if(date<=retiredDate)milestones.push({id,date,dateLabel,title,detail,kind});
  };
  const school=player.career.filter(row=>!row.careerMode).sort((a,b)=>a.year-b.year)[0];
  const honor=world.retirementHonors?.find(row=>row.playerId===player.id);
  if(honor?.ceremony)add('retirement-ceremony',honor.date,'은퇴식',`${clubName(state,honor.club)} · 구단 공헌 ${honor.seasons}시즌`,'retirement');
  if(honor?.tour)add('retirement-tour',honor.date,'은퇴 투어',`${clubName(state,honor.club)}에서 은퇴 투어 예우를 확정했습니다.`,'retirement');
  if(pro.entry!=="direct"){
    const entered=school?school.year-school.grade+1:state.postSchool?state.postSchool.graduationYear-2:undefined;
    if(entered!==undefined)add("school",`${entered}-03-01`,"고교 입학",school?.schoolName??state.postSchool?.graduationSchool??"고교 야구부","school",`${entered}년`);
  }
  const college=player.career.filter(row=>row.careerMode==="college").sort((a,b)=>a.year-b.year)[0];
  if(college)add("college",`${college.year}-03-01`,"대학 진학",college.schoolName??"대학 야구부","school",`${college.year}년`);
  const pick=[...state.draft,...state.postSchool?.collegeDraft??[]].find(row=>row.playerId===player.id);
  if(pick&&pro.entry!=="direct"){
    const draftYear=pro.rookieYear-1;
    add("entry",`${draftYear}-09-01`,"프로 지명",`${pick.club} · ${pick.round}라운드 · 전체 ${pick.overall}순위`,"entry",`${draftYear}년`);
  }else{
    const joined=pro.movements.find(row=>row.kind==="입단")?.date??player.proContract?.joinedDate??`${pro.rookieYear}-02-01`;
    add("entry",joined,"프로 입단",`${clubName(state,pro.firstClub)} · ${pro.entry==="direct"?"프로 직접 시작":pro.entry==="pohang"?"고교 미지명 · 포항 웨일즈 입단":pro.entry==="developmental"?"신고선수 입단":pro.entry==="tryout"?"입단 테스트 합격":"프로 선수 생활 시작"}`,"entry");
  }
  const labels={debut:"첫 1군 출전",start:"첫 선발 출전",hit:"첫 안타",homeRun:"첫 홈런",strikeout:"첫 탈삼진"};
  for(const key of Object.keys(labels) as (keyof typeof labels)[]){const date=pro.firsts[key];if(date)add(`first-${key}`,date,labels[key],"1군 무대에 남긴 첫 기록","record");}
  const allstar=first(allstars);
  if(allstar){const season=[...world.seasons.flatMap(row=>row.allstar?[row.allstar]:[]),...(world.allstar?[world.allstar]:[])].find(row=>row.year===allstar.year);
    add("first-allstar",season?.finalizedAt??`${allstar.year}-06-30`,"첫 올스타 선정",`${allstar.title}${allstar.detail?` · ${allstar.detail}`:""}`,"allstar",`${allstar.year}년`);
  }
  const awardTime=(row:CareerHonor)=>{
    const season=world.seasons.find(season=>season.year===row.year);
    if(row.title.endsWith("미스터 올스타")){const level=row.title.startsWith("2군")?"second":"first";return season?.allstar?.levels[level].game?.date??allstarDates(row.year)[level];}
    if(row.title.endsWith("MVP")&&!mvps.includes(row))return state.careerEventHistory?.find(event=>["P08","WBC01"].includes(event.definitionId)&&Number(event.date.slice(0,4))===row.year)?.date;
    return honors.gold.includes(row)||mvps.includes(row)?season?.awardsCeremony?.presentedAt??season?.endDate:season?.endDate;
  };
  const award=[...awards,...mvps].sort((a,b)=>(awardTime(a)??`${a.year}-09-01`).localeCompare(awardTime(b)??`${b.year}-09-01`)||a.title.localeCompare(b.title,"ko"))[0];
  if(award){const date=awardTime(award);add("first-award",date??`${award.year}-09-01`,"첫 수상",`${honors.gold.includes(award)?"골든글러브 · ":""}${award.title}`,"award",date?date.replaceAll("-","."):`${award.year}년`);}
  const addNational=(national:CareerHonor|undefined,milestoneId:string,title:string)=>{if(national){
    const selection=state.nationalTeams?.find(entry=>entry.year===national.year&&nationalHonorTitles[entry.kind]===national.title&&entry.roster.some(row=>row.id===player.id));
    const id=national.title==="청소년 국가대표"?"P08":national.title==="WBC 국가대표"?"WBC01":"PE27";
    const event=state.careerEventHistory?.find(row=>row.definitionId===id&&Number(row.date.slice(0,4))===national.year);
    const date=selection?.date??event?.date??(id==="WBC01"?state.proEvents?.wbc?.[national.year]?.evaluatedAt:state.proEvents?.national[national.year]?.invitationDate)??`${national.year}-09-01`;
    add(milestoneId,date,title,national.title,"national",event?date.replaceAll("-","."):`${national.year}년`);
  }};
  addNational(first(youthNationals),"first-youth-national","첫 청소년대표 발탁");
  addNational(first(nationals),"first-national","첫 국가대표 발탁");
  let faCount=0;
  for(const [index,move]of pro.movements.entries()){
    if(!["FA 잔류","FA 이적","트레이드","계약","방출"].includes(move.kind))continue;
    const route=move.from===move.to?clubName(state,move.to):move.from===null?clubName(state,move.to):`${clubName(state,move.from)} → ${clubName(state,move.to)}`;
    // FA는 몇 번째 FA인지로 적고 잔류·이적은 설명에 붙인다(예: 2차 FA · 서울 베어스 → 부산 자이언츠 이적)
    // 포항 웨일즈에서 프로 구단으로 간 FA 영입은 FA 자격을 쓴 것이 아니라 N차 FA로 세지 않는다
    const fa=move.kind==="FA 잔류"||move.kind==="FA 이적",pohangFa=move.kind==="FA 이적"&&move.from===POHANG_CLUB;
    add(`move-${index}`,move.date,pohangFa?"FA 이적":fa?`${++faCount}차 FA`:move.kind,pohangFa?`${route} · 포항 웨일즈에서 프로 구단 입단`:fa?`${route} ${move.kind==="FA 잔류"?"잔류":"이적"}`:route,"transfer");
  }
  // 병역: 입대·전역(상무는 문경 피닉스, 현역은 원소속 구단 잔류군)
  const military=player.military,terms=[...(military?.history??[]),...(military?.status==="serving"&&military.enlist&&military.discharge?[{cohort:military.cohort??0,kind:military.kind??"sangmu",enlist:military.enlist,discharge:military.discharge,club:military.club??-1,serving:true}]:[])];
  for(const [index,term] of terms.entries()){
    const sangmu=term.kind==="sangmu";
    add(`military-enlist-${index}`,term.enlist,sangmu?"문경 피닉스 입대":"현역 입대",`${term.cohort}기 · ${clubName(state,term.club)}${sangmu?" → 문경 피닉스(상무)":" 잔류군 · 경기 출전 불가"}`,"transfer");
    if(!("serving" in term))add(`military-discharge-${index}`,term.discharge,"전역",`${sangmu?"문경 피닉스(상무)":"현역"} 전역 · ${clubName(state,term.club)} 복귀`,"transfer");
  }
  if(retired)add("retirement",retired.date,"은퇴",military?.scandal?"병역 비리에 연루되어 선수 생활이 끝났습니다. 은퇴 예우는 모두 박탈됐습니다.":`${player.age??"—"}세 · 프로 ${new Set(player.career.filter(row=>row.careerMode==="pro").map(row=>row.year)).size}시즌의 선수 생활을 마무리했습니다.`,"retirement");
  const order={school:0,entry:1,record:2,allstar:3,award:4,national:5,transfer:6,retirement:7};
  milestones.sort((a,b)=>a.date.localeCompare(b.date)||order[a.kind]-order[b.kind]||a.id.localeCompare(b.id));
  return {records:lifetimeRecords(player,state.calendar.seasonYear),milestones,counts:{allstar:allstars.length,individual:awards.length,mvp:mvps.length,national:nationals.length},
    honorCollections:collections,honorBadges:careerHonorBadges(state,retiredDate)};
}
