import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
const require=createRequire(import.meta.url),e=require('../.test-build/lib/sim/engine.js'),pc=require('../.test-build/lib/sim/pro-career.js');
const {lifetimeRecords,careerContractSummary,careerHonors,seasonRecordHonors}=require('../.test-build/lib/career-summary.js');
const SeasonRecords=require('../.test-build/app/components/season-records.js').default,{clubAwardNames}=require('../.test-build/lib/sim/pro-career-evaluation.js');
const {recordRates}=require('../.test-build/lib/player-records.js'),{dashboardRecordValues}=require('../.test-build/app/components/dashboard-records.js');
const {CareerLifetimeRecords,CareerHonors}=require('../.test-build/app/components/pro-career-summary.js'),Assessments=require('../.test-build/app/components/pro-assessments.js').default;
const assessment=require('../.test-build/lib/sim/pro-assessment.js'),save=require('../.test-build/lib/career-save.js');
const {retirementSummary}=require('../.test-build/lib/retirement-summary.js');
const Retirement=require('../.test-build/app/components/pro-retirement-dashboard.js').default;
const template=pc.acknowledgeCareer(pc.createProfessionalDemo('career-summary','통산선수','SS'));
const fixture=()=>structuredClone(template);
const row=(year,score,squad='first')=>({year,date:`${year}-10-31`,score,grade:score===null?'—':score>=79?'A':'C',cumulative:score,cumulativeGrade:'C',ability:76,role:'센터라인',squad,developmental:false,reserveSeason:false,firstTeam:squad==='first',secondOnly:squad==='second',firstGames:30,source:'season-end'});
function record(ab,h,outs=0){const r=e.emptyRecord();Object.assign(r.batting,{PA:ab+3,AB:ab,H:h,BB:3});Object.assign(r.pitching,{outs,BF:outs+5,H:2,BB:3,ER:1});r.games={batting:2,pitching:outs?1:0,wins:0,losses:0,holds:0,saves:0};return r;}

test('lifetime totals merge school, college, both pro levels and postseason once across clubs and current-year archives',()=>{
 const s=fixture(),p=e.getPlayer(s),first=record(30,12,17),second=record(40,4,4),post=record(5,1,2);s.calendar.seasonYear=2029;
 p.career=[{year:2026,grade:3,records:record(10,4,1),stats:p.stats},{year:2027,grade:4,careerMode:'college',records:record(20,4,2),stats:p.stats},{year:2028,grade:0,careerMode:'pro',records:record(999,999),stats:p.stats,byLevel:{first,second},postseason:post,byClub:{0:{first,second,postseason:post},1:{first,second,postseason:post}}},{year:2029,grade:0,careerMode:'pro',records:record(9999,9999),stats:p.stats}];
 p.seasonByLevel={first:record(100,30,3),second:record(50,20,4)};p.seasonPostseason=record(10,3,5);p.seasonStats=record(150,50);const before=structuredClone(p);
 const total=lifetimeRecords(p,2029);assert.equal(total.batting.AB,265);assert.equal(total.batting.H,78);assert.equal(total.pitching.outs,38);assert.equal(recordRates(total).average,78/265);assert.deepEqual(p,before);
 const html=renderToStaticMarkup(createElement(CareerLifetimeRecords,{state:s}));assert.equal((html.match(/<tfoot><tr>/g)||[]).length,1);assert.ok(!html.includes('<tbody>'));assert.ok(html.includes('통산'));assert.ok(!html.includes('2028</'));
 delete p.career[0].records.games;assert.equal(dashboardRecordValues(lifetimeRecords(p,2029),false)[0][1],'—');
});

test('honors group only this player, deduplicate legacy and new titles, distinguish selection from participation and hide unannounced trophies',()=>{
 const s=fixture(),p=e.getPlayer(s),id=p.id;s.proEvents={version:1,introducedAt:s.date,history:[],attemptedGames:[],cancellations:[],national:{},wbc:{2030:{sourceYear:2029,evaluatedAt:'2030-03-01',roster:[{id,position:'SS',reputation:90,roleScore:90}],offered:true,settled:true,participated:true,result:'WBC01:mvp'},2034:{sourceYear:2033,evaluatedAt:'2034-03-01',roster:[{id,position:'SS',reputation:90,roleScore:90}],offered:true,settled:true,participated:false}}};
 s.careerEventHistory=[{definitionId:'P08',date:'2027-08-01',choiceId:'choice-1',message:'청소년 국가대표 MVP',choice:'국가대표 소집에 응한다'},{definitionId:'WBC01',date:'2030-03-01',choiceId:'participate',proEvent:{branchId:'WBC01:mvp'}}];
 p.professional.allstarHistory=[{year:2030,level:'first',side:'blue',slot:'SS',method:'vote',participated:true,mvp:true}];
 const award=(kind,category,playerId=id)=>({year:2030,kind,category,playerId,playerName:p.name,club:0,value:1});
 const team=()=>({roster:[],withdrawn:[],ballots:{}}),allstar={version:1,year:2030,levels:{first:{blue:team(),white:team()},second:{blue:team(),white:team()}}};allstar.levels.first.blue.roster.push({playerId:id});allstar.levels.first.mvp={playerId:id};
 s.proWorld.seasons=[{year:2030,allstar,awardsCeremony:{version:1,scheduledAt:'2030-12-06',presentedAt:'2030-12-06'},awards:[award('골든글러브 · 유격수','goldGlove'),award('시즌 MVP','mvp'),award('안타'),award('홈런'),award('탈삼진'),award('타율',undefined,'other')],individualAwards:[{level:'first',field:'batting',label:'안타',metric:'H',value:170,winners:[{playerId:id},{playerId:'tied'}]},{level:'first',field:'batting',label:'홈런',metric:'HR',value:40,winners:[{playerId:id}]}]},{year:2031,awardsCeremony:{version:1,scheduledAt:'2031-12-06'},awards:[award('골든글러브 · 유격수','goldGlove'),award('시즌 MVP','mvp')]}];
 const before=structuredClone(s),honors=careerHonors(s);assert.equal(honors.national.filter(row=>row.year===2030).length,1);assert.equal(honors.national.find(row=>row.year===2034).detail,'선발 · 불참');assert.ok(honors.individual.some(row=>row.title==='청소년 대표 MVP'));assert.ok(!honors.national.some(row=>row.title.endsWith('MVP')));assert.equal(honors.allstar.length,1);assert.equal(honors.individual.filter(row=>row.title.endsWith('미스터 올스타')).length,1);assert.equal(honors.gold.length,1);assert.equal(honors.individual.filter(row=>row.title==='안타왕').length,1);assert.equal(honors.individual.find(row=>row.title==='안타왕').detail,'공동 1위');assert.ok(honors.individual.some(row=>row.title==='홈런왕'));assert.ok(!honors.individual.some(row=>/타격왕/.test(row.title)));assert.ok(honors.individual.some(row=>row.title==='탈삼진왕'));assert.deepEqual(s,before);
 const html=renderToStaticMarkup(createElement(CareerHonors,{state:s}));for(const title of ['올스타','골든글러브','MVP · 신인왕','한국시리즈 우승','국가대표','개인 타이틀'])assert.ok(html.includes(title));
 // 개인 타이틀 트로피 위에는 부문 약어, 아래에는 연도를 적는다
 assert.match(html,/<b class="honor-mark">안타<\/b>.*?<span class="honor-caption">2030<\/span>/);
 // 개인 타이틀 카드는 아이콘마다 연도·타이틀을 붙인다
 assert.match(html,/aria-label="2030년 안타왕 · 공동 1위"/);
});

test('compact contract estimates include the current season once, ignore unrated/future seasons and count remaining contract years correctly',()=>{
 const s=fixture(),p=e.getPlayer(s);s.calendar.seasonYear=2031;p.professional.assessments=[row(2028,70),row(2029,80),row(2030,null),row(2040,100)];p.professional.employment='active';p.teamId=0;p.proContract.status='regular';p.fatigue=0;p.recentZ=0;for(const key of Object.keys(p.stats))p.stats[key]=76;p.professional.contract={...p.professional.contract,startYear:2031,endYear:2033,salary:100_000_000};
 const summary=careerContractSummary(s);assert.equal(summary.cumulative,null);assert.equal(summary.projected,null);assert.equal(summary.seasons,3);assert.equal(summary.salary,100_000_000);
 p.professional.assessments.push({...row(2031,82,'second'),salary:100_000_000});s.proWorld.seasonClosed=true;const frozen=careerContractSummary(s);assert.equal(frozen.cumulative,null);assert.equal(frozen.projected,frozen.cumulative);assert.equal(frozen.seasons,2);
 const html=renderToStaticMarkup(createElement(Assessments,{state:s}));assert.equal((html.match(/<thead><tr>/g)||[]).length,1);assert.match(html,/<th>시즌<\/th><th>팀명<\/th><th>시즌평가<\/th><th>점수<\/th><th>가용성 보정<\/th><th>연봉<\/th><th>최종 등록<\/th>/);assert.ok(html.includes('2군'));assert.ok(!html.includes('1군 출전경기'));assert.ok(!html.includes('기준 연봉'));
 p.professional.employment='freeAgent';assert.equal(careerContractSummary(s).seasons,0);assert.equal(careerContractSummary(s).salary,null);
});

test('youth national MVP is one individual award, separate from selection and season MVP even in duplicate legacy history',()=>{
 const s=fixture(),p=e.getPlayer(s);s.date='2031-11-01';s.calendar.seasonYear=2031;
 s.careerEventHistory=[{definitionId:'P08',date:'2027-09-01',choiceId:'choice-1',choice:'소집에 응한다',message:'청소년 국가대표 MVP'}];
 s.nationalTeams=[{kind:'youth',year:2027,date:'2027-09-01',roster:[{id:p.id}],participated:true,tournament:{countries:[{players:[]}],awards:[{id:p.id,title:'MVP'}]}}];
 const honors=careerHonors(s),summary=retirementSummary(s);
 assert.equal(honors.individual.filter(row=>row.title==='청소년 대표 MVP').length,1);
 assert.deepEqual(honors.national.map(row=>row.title),['청소년 국가대표']);
 assert.equal(summary.counts.individual,1);assert.equal(summary.counts.mvp,0);assert.equal(summary.counts.national,0);
 const html=renderToStaticMarkup(createElement(CareerHonors,{state:s}));
 const card=kind=>html.match(new RegExp(`<article class="panel retirement-honor-card honor-${kind}">(.*?)</article>`))[1];
 // 청소년 대표 MVP는 성인 국가대표 카드의 왕관으로 세지 않는다
 assert.ok(!card('national').includes('청소년 대표 MVP'));assert.ok(!card('national').includes('honor-glow'));
});
test('actual Olympic and APBC selections replace the generic training label and count once per tournament',()=>{
 const s=retiredFixture(),p=e.getPlayer(s);s.careerEventHistory=[{definitionId:'PE27',date:'2032-07-01',choiceId:'choice-1',title:'올림픽 대표 발탁'},{definitionId:'PE27',date:'2033-11-01',choiceId:'choice-2'}];delete s.proEvents;s.proWorld.seasons=[];p.professional.allstarHistory=[];
 s.nationalTeams=[{kind:'olympics',year:2032,date:'2032-07-01',roster:[{id:p.id}],participated:true,tournament:{countries:[{players:[{id:p.id,records:record(10,4)}]}]}},{kind:'apbc',year:2033,date:'2033-11-01',roster:[{id:p.id}],participated:false}];
 const rows=careerHonors(s).national;assert.equal(rows.length,2);assert.deepEqual(rows.find(row=>row.year===2032),{year:2032,title:'올림픽 국가대표',detail:'출전'});assert.deepEqual(rows.find(row=>row.year===2033),{year:2033,title:'APBC 국가대표',detail:'선발 · 불참'});assert.ok(!JSON.stringify(rows).includes('합동훈련'));
 const summary=retirementSummary(s);assert.equal(summary.counts.national,2);assert.equal(summary.milestones.find(row=>row.id==='first-national').date,'2032-07-01');assert.equal(summary.milestones.find(row=>row.id==='first-national').detail,'올림픽 국가대표');
 delete s.nationalTeams;assert.equal(careerHonors(s).national.find(row=>row.year===2032).title,'올림픽 국가대표','old event titles identify the tournament when the selection table is unavailable');
});

test('new season assessments freeze the annual salary and final registration while old rows can use their saved payroll',()=>{
 const s=fixture(),p=e.getPlayer(s);p.professional.assessments=[];p.professional.contract.salary=90_000_000;p.teamId=10;const assessed=assessment.recordSeasonAssessment(s,p);assert.equal(assessed.salary,90_000_000);assert.equal(assessed.squad,'second');p.professional.contract.salary=180_000_000;assert.equal(assessment.recordSeasonAssessment(s,p).salary,90_000_000);
 const restored=save.decodeCareerSave(JSON.stringify(save.encodeCareerSave(s))).state;assert.equal(e.getPlayer(restored).professional.assessments[0].salary,90_000_000);
 delete p.professional.assessments[0].salary;p.professional.salaries=[{year:s.calendar.seasonYear,club:0,amount:10_000_000,salary:60_000_000}];const html=renderToStaticMarkup(createElement(Assessments,{state:s}));assert.ok(html.includes('6,000만 원'));
});

function retiredFixture(){
 const s=fixture(),p=e.getPlayer(s);s.calendar.seasonYear=2035;s.date='2035-11-01';s.proWorld.year=2035;s.proWorld.stage='retired';s.proWorld.retired={date:s.date,reason:'은퇴 선택',summary:'선수 생활을 마쳤습니다.',forfeited:0};
 p.professional.employment='retired';p.professional.contract=null;p.teamId=-1;p.age=37;p.professional.entry='draft';p.professional.rookieYear=2028;p.professional.firstClub=0;
 p.career=[{year:2027,grade:3,schoolName:'서울고',records:record(10,4),stats:p.stats},{year:2028,grade:0,careerMode:'pro',records:record(20,6),stats:p.stats,byLevel:{first:record(20,6),second:e.emptyRecord()}}];
 s.postSchool.graduationYear=2027;s.postSchool.graduationSchool='서울고';s.draft=[{playerId:p.id,club:'서울 베어스',round:1,overall:3}];
 p.professional.firsts={debut:'2028-04-02',start:'2028-04-03',hit:'2028-04-04',homeRun:'2028-05-01'};
 p.professional.movements=[{date:'2028-02-01',kind:'입단',from:null,to:0,reason:'입단'},{date:'2032-11-10',kind:'FA 잔류',from:0,to:0,reason:'잔류'},{date:'2033-11-20',kind:'FA 이적',from:0,to:1,reason:'FA 계약'},{date:'2034-06-01',kind:'트레이드',from:1,to:2,reason:'트레이드'}];
 p.professional.allstarHistory=[{year:2030,level:'first',side:'blue',method:'vote',mvp:true},{year:2030,level:'first',side:'blue',method:'vote',mvp:true},{year:2031,level:'second',side:'blue',method:'replacement',withdrawn:true}];
 s.careerEventHistory=[{definitionId:'P08',date:'2027-08-01',choiceId:'choice-1',choice:'소집에 응한다',message:'출전'},{definitionId:'WBC01',date:'2030-03-01',choiceId:'participate',proEvent:{branchId:'WBC01:mvp'}},{definitionId:'PE27',date:'2031-10-15',choiceId:'choice-1'}];
 s.proEvents={version:1,history:[],national:{},wbc:{2030:{evaluatedAt:'2030-03-01',sourceYear:2029,roster:[{id:p.id}],participated:true,result:'WBC01:mvp',settled:true}}};
 const award=(kind,category)=>({year:2030,kind,category,playerId:p.id,playerName:p.name,club:0,value:1});
 s.proWorld.seasons=[{year:2030,endDate:'2030-10-08',awardsCeremony:{presentedAt:'2030-12-06'},awards:[award('골든글러브 · 유격수','goldGlove'),award('시즌 MVP','mvp'),award('안타')],individualAwards:[{level:'first',label:'안타',winners:[{playerId:p.id}]}]},{year:2031,awardsCeremony:{scheduledAt:'2031-12-06'},awards:[award('시즌 MVP','mvp')]}];
 p.seasonByLevel={first:record(100,30,38),second:record(50,20)};p.seasonPostseason=e.emptyRecord();return s;
}

test('retirement milestones follow actual dates through school, draft, firsts, honors, FA and retirement without mutating history',()=>{
 const s=retiredFixture(),before=structuredClone(s),summary=retirementSummary(s),rows=summary.milestones;
 assert.deepEqual(summary.counts,{allstar:2,individual:4,mvp:1,national:2});
 assert.deepEqual(rows.map(row=>row.date),rows.map(row=>row.date).sort());assert.equal(rows[0].title,'고교 입학');assert.equal(rows[0].dateLabel,'2025년');assert.equal(rows.at(-1).title,'은퇴');
 for(const title of ['프로 지명','첫 1군 출전','첫 안타','첫 홈런','첫 올스타 선정','첫 수상','첫 국가대표 발탁','1차 FA','2차 FA','트레이드'])assert(rows.some(row=>row.title===title),title);assert.equal(rows.find(row=>row.title==='1차 FA').detail,'서울 베어스 잔류');assert.equal(rows.find(row=>row.title==='2차 FA').detail,'서울 베어스 → 서울 트윈스 이적');
 assert.equal(rows.find(row=>row.title==='프로 지명').detail,'서울 베어스 · 1라운드 · 전체 3순위');assert.equal(rows.find(row=>row.title==='첫 수상').detail,'WBC MVP');
 assert.equal(rows.find(row=>row.title==='첫 청소년대표 발탁').date,'2027-08-01');assert.equal(rows.find(row=>row.title==='첫 국가대표 발탁').date,'2030-03-01');assert.equal(rows.filter(row=>row.title==='첫 올스타 선정').length,1);assert(!rows.some(row=>row.title==='첫 탈삼진'));
 assert.equal(summary.records.batting.AB,180);assert.equal(summary.records.pitching.outs,38);assert.deepEqual(s,before);
});

test('retirement dashboard puts lifetime records first, then the timeline and six collections of honor icons',()=>{
 const s=retiredFixture(),html=renderToStaticMarkup(createElement(Retirement,{state:s,onRecords(){},onNew(){}}));
 assert(html.indexOf('야구인생 통산 기록')<html.indexOf('선수생활의 발자취'));assert(html.indexOf('선수생활의 발자취')<html.indexOf('올스타</h2>'));
 for(const title of ['올스타','골든글러브','MVP · 신인왕','한국시리즈 우승','국가대표','개인 타이틀'])assert(html.includes(`${title}</h2>`),title);
 for(const title of ['12.2','연도별·리그별 기록 보기'])assert(html.includes(title),title);
 for(const [kind,count]of [['allstar',2],['gold',1],['mvp',1],['rookie',0],['championship',0],['national',2]])assert.equal((html.match(new RegExp(`class="retirement-honor-icon honor-icon-${kind}"`,'g'))||[]).length,count);
 assert.equal((html.match(/<ol class="career-timeline">/g)||[]).length,1);assert.equal((html.match(/<dd>/g)||[]).length,16);
 assert.ok(html.includes('<dt>탈삼진</dt>'));
 for(const title of ['출발과 전환점','성장의 기록','우승과 수상'])assert(!html.includes(title));
});

test('championship rings follow the title-date club, exclude farm titles and future seasons, and count each year once',()=>{
 const s=retiredFixture(),p=e.getPlayer(s);
 const season=(year,champion,endDate=`${year}-10-30`)=>({year,champion,endDate,awards:[]});
 s.proWorld.seasons=[season(2030,0),season(2030,0),season(2033,0),season(2034,1),season(2035,2,'2035-11-10'),season(2036,2),{...season(2032,null),farmChampion:0}];
 const before=structuredClone(s);
 assert.deepEqual(retirementSummary(s).honorCollections.championship.map(row=>row.year),[2030,2033]);
 assert.deepEqual(s,before);
 p.professional.movements.push({date:'2033-08-01',kind:'방출',from:0,to:null,reason:'방출'});
 assert.deepEqual(retirementSummary(s).honorCollections.championship.map(row=>row.year),[2030]);
 p.professional.movements=[];p.professional.service=[{club:0,from:2030,to:2033},{club:1,from:2033,to:2034}];
 assert.deepEqual(retirementSummary(s).honorCollections.championship.map(row=>row.year),[2030,2034]);
 p.career.push({year:2033,careerMode:'pro',schoolId:10,records:e.emptyRecord(),stats:p.stats});
 assert.deepEqual(retirementSummary(s).honorCollections.championship.map(row=>row.year),[2030,2033,2034]);
});

test('season record years turn gold for championship seasons, not club MVP seasons',()=>{
 const s=retiredFixture(),p=e.getPlayer(s),club=p.professional.contract?.club??0;
 const season=(year,champion,awards=[])=>({year,champion,endDate:`${year}-10-30`,awards});
 p.professional.movements=[];p.professional.service=[{club,from:2030,to:2031}];
 s.proWorld.seasons=[season(2030,club),season(2031,club===0?1:0,[{year:2031,playerId:p.id,playerName:p.name,club,kind:clubAwardNames.first,value:1}])];
 const honors=seasonRecordHonors(s,p.id);
 assert.equal(honors.get(2030)?.champion,true);assert.equal(honors.get(2031)?.champion,false);assert.equal(honors.get(2031)?.club,'first');
 p.career.push(...[2030,2031].map(year=>({year,grade:0,careerMode:'pro',records:record(30,9),stats:p.stats,byLevel:{first:record(30,9),second:e.emptyRecord()}})));
 const html=renderToStaticMarkup(createElement(SeasonRecords,{state:s,player:p,year:2035,school:'검증',ended:true,mine:true,onMyRecords(){}}));
 assert.match(html,/<span class="champion-year" title="2030년 한국시리즈 우승">2030<\/span>/);
 assert.doesNotMatch(html,/champion-year[^>]*>2031/);assert.doesNotMatch(html,/club-mvp-year/);
});

test('rookie trophies and gold gloves keep published award counts distinct from MVP and other titles',()=>{
 const s=retiredFixture(),p=e.getPlayer(s),season=s.proWorld.seasons[0];
 season.awards.push({year:season.year,kind:'신인왕',category:'rookie',playerId:p.id,club:0});
 season.awards.push({...season.awards.at(-1)});
 const honors=retirementSummary(s).honorCollections;
 assert.equal(honors.rookie.length,1);assert.equal(honors.gold.length,1);assert.equal(honors.mvp.length,1);
 const html=renderToStaticMarkup(createElement(Retirement,{state:s,onRecords(){},onNew(){}}));
 assert.equal((html.match(/class="retirement-honor-icon honor-icon-rookie"/g)||[]).length,1);
 // 신인왕은 MVP와 같은 모양(월계수·남색 받침)의 은색 트로피에 별 대신 R을 넣어 개인 타이틀 컵과 구분한다
 const icon=kind=>html.match(new RegExp(`honor-icon-${kind}".*?</svg>`))?.[0]??'',rookie=icon('rookie'),laurel='M17 46C6 39 5 24 12 17',star='m32 20 2.4 4.8';
 assert(rookie.includes(laurel)&&rookie.includes('honor-rookie-mark')&&rookie.includes('#263d61')&&!rookie.includes(star));assert(!/#e3b34c|#bd8a32|#a77b32/.test(rookie));assert.equal((html.match(/honor-rookie-mark/g)||[]).length,1);
 assert(html.includes('2030년 신인왕'));
});

test('direct-entry and uneventful retirements display only genuine milestones and zero counters',()=>{
 const s=retiredFixture(),p=e.getPlayer(s);p.professional.entry='direct';p.career=[];p.professional.firsts={};p.professional.allstarHistory=[];p.professional.movements=p.professional.movements.slice(0,1);s.careerEventHistory=[];delete s.proEvents;s.proWorld.seasons=[];
 const summary=retirementSummary(s);assert.deepEqual(summary.milestones.map(row=>row.title),['프로 입단','은퇴']);assert.deepEqual(summary.counts,{allstar:0,individual:0,mvp:0,national:0});
 const html=renderToStaticMarkup(createElement(Retirement,{state:s,onRecords(){},onNew(){}}));assert(!html.includes('고교 입학'));assert(!html.includes('프로 지명'));assert(html.includes('프로 직접 시작'));
});
