// 3D 라이브 타석의 물리. 화면(three.js)과 결과 판정이 같은 계산을 쓰도록 순수 함수로만 만든다.
// 좌표(m): 홈플레이트가 원점, +x는 1루 쪽(포수 시점 오른쪽), +y는 위, 센터는 -z.
// 존 좌표: 가로·세로 -1~1이 스트라이크존, y는 아래가 +.
export type Vec3=[number,number,number];
export type Side="R"|"L";
export const MOUND_Z=-18.44,BASE_DISTANCE=27.43,WALL_HEIGHT=3.4,BALL_RADIUS=.037;
export const ZONE={halfWidth:.25,halfHeight:.29,centerY:.8};
const DIAG=BASE_DISTANCE/Math.SQRT2,GRAVITY=9.81;
export const BASES:Vec3[]=[[DIAG,0,-DIAG],[0,0,-DIAG*2],[-DIAG,0,-DIAG],[0,0,0]];
const clamp=(n:number,a:number,b:number)=>Math.min(b,Math.max(a,n));

export const zoneToWorld=(x:number,y:number):Vec3=>[x*ZONE.halfWidth,ZONE.centerY-y*ZONE.halfHeight,0];
export const worldToZone=(x:number,y:number)=>({x:x/ZONE.halfWidth,y:(ZONE.centerY-y)/ZONE.halfHeight});

/** 홈에서 본 방향(라디안, 센터 0·1루 쪽 +)의 담장까지 거리. 파울 지역은 파울라인과 나란한 벽 */
export function wallDistance(angle:number){
  const a=Math.abs(angle);
  if(a<=Math.PI/4)return 99+22*Math.cos(2*a);
  const off=a-Math.PI/4;
  return off<Math.PI/2?Math.min(99,17/Math.sin(Math.max(off,.02))):17+2*Math.sin(off-Math.PI/2);
}

// ---- 투구 ----
/** 구종별 움직임(m). side: 투수 손 쪽으로 흐르는 양(음수는 반대쪽), drop: 떨어지는 양(중력 포함) */
export const pitchShapes:Record<string,{side:number;drop:number;slower:number}>={
  직구:{side:.14,drop:.5,slower:0},슬라이더:{side:-.42,drop:.85,slower:13},커브:{side:-.3,drop:1.5,slower:28},
  체인지업:{side:.36,drop:1.05,slower:17},포크볼:{side:.04,drop:1.3,slower:14},커터:{side:-.2,drop:.62,slower:6},스플리터:{side:.14,drop:1.15,slower:10},
};
/** 실제 비행 시간(ms) */
export const realFlightMs=(kmh:number)=>16.7/(kmh/3.6*.95)*1000;
export type PitchPath={start:Vec3;end:Vec3;side:number;drop:number};
export function pitchPath(name:string,throws:Side,x:number,y:number):PitchPath{
  const shape=pitchShapes[name]??pitchShapes.직구,arm=throws==="R"?-1:1;
  return {start:[arm*.62,1.78,MOUND_Z+1.74],end:zoneToWorld(x,y),side:shape.side*arm,drop:shape.drop};
}
/** 진행도 s(0=릴리스, 1=홈플레이트)의 공 위치. 휘는 양은 가속도로 쌓이므로 끝에서 가장 크게 꺾인다 */
export function pitchPosition(path:PitchPath,s:number):Vec3{
  const bend=s*s-s,l=(a:number,b:number)=>a+(b-a)*s,z=s*1.06-.06*s*s;
  return [l(path.start[0],path.end[0])+path.side*bend,l(path.start[1],path.end[1])-path.drop*bend,path.start[2]+(path.end[2]-path.start[2])*z];
}

// ---- 배트와 공 ----
export type SwingType="normal"|"power";
export type BatSkill={contact:number;power:number};
/** 배트 커서 반지름(m)과 타이밍 여유(ms). 능력이 좋을수록 넓다 */
export function batReach(skill:BatSkill,swing:SwingType){
  const c=clamp(.78+skill.contact*.0062,.75,1.45),p=swing==="power"?.78:1;
  return {rx:.185*c*p,ry:.108*c*p,window:Math.round(105*c*(swing==="power"?.88:1))};
}
/** 최고 타구 속도(km/h) */
export const maxExitVelo=(skill:BatSkill,swing:SwingType)=>clamp(145+skill.power*.23,147,174)*(swing==="power"?1.06:1);
export type SwingContact={
  /** 도착 대비 배트가 지나간 시각(ms, 음수는 빠름) */timing:number;
  /** 공이 배트 중심에서 벗어난 정도(배트 반지름 대비, v는 공이 위면 +) */u:number;v:number;
  /** 0~1 */quality:number;
};
export type BattedBall={ev:number;la:number;spray:number};
/** rand(key)는 0~1 고정 난수 */
export function hitBall(input:{timing:number;batX:number;batY:number;ballX:number;ballY:number;swing:SwingType;skill:BatSkill;bats:Side;kmh:number},rand:(k:string)=>number):{contact:SwingContact;ball?:BattedBall}{
  const {rx,ry,window}=batReach(input.skill,input.swing);
  const u=(input.ballX-input.batX)*ZONE.halfWidth/rx,v=-(input.ballY-input.batY)*ZONE.halfHeight/ry,t=input.timing/window;
  if(u*u+v*v>1||Math.abs(t)>1)return {contact:{timing:input.timing,u,v,quality:0}};
  const away=Math.max(0,Math.max(Math.abs(input.ballX),Math.abs(input.ballY))-1.1);
  const off=Math.max(0,Math.abs(v)-.32)/.68,quality=clamp((1-.6*off*off)*(1-.32*u*u)*(1-.42*t*t)*(1-.35*away),.05,1),contact={timing:input.timing,u,v,quality};
  const pull=input.bats==="R"?-1:1,noise=(k:string,n:number)=>(rand(k)+rand(k+"b")-1)*n;
  // 배트 끝을 스친 공은 뒤로 튄다
  if(Math.abs(v)>.8||Math.abs(t)>.93)return {contact,ball:{ev:60+40*rand("tip"),la:v>0?35+40*rand("tipla"):-30,spray:(rand("tipside")<.5?-1:1)*(75+70*rand("tipspray"))}};
  // 몸쪽 공은 당겨지고 바깥쪽 공은 밀린다
  const inside=input.ballX*pull;
  return {contact,ball:{
    ev:maxExitVelo(input.skill,input.swing)*(.5+.5*quality)*(1-.05*rand("ev"))+(input.kmh-140)*.12,
    la:(input.swing==="power"?17:13)+42*v+noise("la",9),
    spray:pull*(-t*66+inside*7+5)+noise("spray",10),
  }};
}

// ---- 타구 비행 ----
export type FlightPoint={t:number;p:Vec3};
export type BallFlight={points:FlightPoint[];/** 첫 바운드 */landing:{t:number;distance:number;angle:number};apex:number;homeRun:boolean;wall?:number;foul:boolean};
export const FLIGHT_DT=1/60;
/** 공기저항·백스핀·바운드·구르기를 포함한 타구 궤적 */
export function flyBall(ball:BattedBall):BallFlight{
  const a=ball.spray*Math.PI/180,la=ball.la*Math.PI/180,v0=ball.ev/3.6;
  // 스프레이 방향의 수평 거리 r과 높이 y로 계산한다(옆회전은 없다)
  let r=0,y=.85,vr=v0*Math.cos(la),vy=v0*Math.sin(la),t=0,apex=y,homeRun=false,wall:number|undefined,landing:BallFlight["landing"]|undefined;
  const points:FlightPoint[]=[],limit=wallDistance(a),sin=Math.sin(a),cos=Math.cos(a),fair=Math.abs(ball.spray)<=45;
  const spin=clamp(ball.la/28,-.6,1);
  const push=()=>points.push({t,p:[r*sin,y,.35-r*cos]});
  push();
  const steps=4,h=FLIGHT_DT/steps;
  for(let i=0;i<60*12;i++){
    for(let k=0;k<steps;k++){
      const speed=Math.hypot(vr,vy);
      if(landing&&y<=BALL_RADIUS+.001&&Math.abs(vy)<.01){vr-=Math.sign(vr)*Math.min(Math.abs(vr),3.6*h);r+=vr*h;}
      else{
        const drag=.0054*speed,lift=.0030*speed*spin*(landing?0:1);
        const ar=-drag*vr-lift*vy,ay=-GRAVITY-drag*vy+lift*vr;
        const before=r;vr+=ar*h;vy+=ay*h;r+=vr*h;y+=vy*h;
        if(before<limit&&r>=limit&&!homeRun){if(y>WALL_HEIGHT&&!landing&&fair)homeRun=true;else if(y<=WALL_HEIGHT+(fair?0:4)){r=limit-.05;vr=-vr*.32;vy*=.5;wall=t;}}
      }
      if(!homeRun&&r>limit&&wall!==undefined)r=limit-.05;
      if(y<=BALL_RADIUS&&vy<0){
        if(homeRun&&r>limit+4){y=BALL_RADIUS;}
        if(!landing)landing={t:t+k*h,distance:r,angle:ball.spray};
        y=BALL_RADIUS;const bounce=Math.abs(vy)*.42;vr*=bounce>1?.84:.96;vy=bounce>.7?bounce:0;
      }
      apex=Math.max(apex,y);
    }
    t+=FLIGHT_DT;push();
    if(landing&&(Math.abs(vr)<.15&&vy===0||homeRun))break;
    // 관중석에 떨어진 공은 거기서 끝난다
    if(r>limit+2&&y<2+(r-limit)*.52&&vy<0){landing??={t,distance:r,angle:ball.spray};break;}
  }
  return {points,landing:landing??{t,distance:r,angle:ball.spray},apex,homeRun,...(wall!==undefined?{wall}:{}),foul:!fair};
}

// ---- 수비와 주루 ----
export const FIELDERS=["투수","포수","1루수","2루수","3루수","유격수","좌익수","중견수","우익수"] as const;
export type FielderName=typeof FIELDERS[number];
export const fielderHome:Record<FielderName,[number,number]>={투수:[0,-17.2],포수:[0,1.4],"1루수":[21,-28],"2루수":[10.5,-41],"3루수":[-21.5,-28],유격수:[-11,-41.5],좌익수:[-40,-77],중견수:[0,-97],우익수:[40,-77]};
const outfield=new Set<FielderName>(["좌익수","중견수","우익수"]);
/** t초 동안 움직일 수 있는 거리(반응 + 가속 + 글러브 길이) */
function range(name:FielderName,t:number,defense:number){
  const k=clamp(.9+defense*.0022,.9,1.14);
  const [react,speed,reach]=name==="투수"?[.42,3.2,.9]:name==="포수"?[.7,4.6,.8]:outfield.has(name)?[.55,6.7,1]:[.36,4.6,1];
  const run=Math.max(0,t-react),accel=.35;
  return reach+k*speed*(run<accel?run*run/(2*accel):run-accel/2);
}
export type PlayKind="1B"|"2B"|"3B"|"HR"|"out"|"foul";
export type LivePlay={
  kind:PlayKind;flight:BallFlight;
  /** 공을 처리한 수비수와 시각·위치. 뜬공이면 caught */
  fielder?:FielderName;fieldedAt?:number;fieldedPoint?:Vec3;caught?:boolean;
  /** 땅볼 송구 도착 시각과 타자 주자의 도착 시각(그 베이스까지) */
  throwTo?:number;throwAt?:number;
  runner:{first:number;second:number;third:number};
};
/** 타구 하나를 끝까지 풀어 결과를 정한다. 수비수가 실제로 닿는지, 송구와 주자 중 누가 빠른지로 판정한다 */
export function resolveBattedBall(ball:BattedBall,options:{bats:Side;speed:number;defense:number}):LivePlay{
  const flight=flyBall(ball),sprint=clamp(1.05-options.speed*.0013,.9,1.06);
  const first=(options.bats==="L"?4.2:4.35)*sprint,runner={first,second:first+3.75*sprint,third:first+7.5*sprint};
  if(flight.homeRun)return {kind:"HR",flight,runner};
  let fielder:FielderName|undefined,at=0,point:Vec3|undefined,caught=false;
  const landed=flight.landing.t;
  outer:for(const {t,p} of flight.points){
    if(p[1]>2.7||t<.12)continue;
    if(flight.foul&&t>landed)break;
    // 담장을 넘어간 파울은 잡지 못한다
    if(Math.hypot(p[0],p[2])>wallDistance(Math.atan2(p[0],-p[2]))-.4&&flight.foul)break;
    for(const name of FIELDERS){
      const [fx,fz]=fielderHome[name];
      if(Math.hypot(p[0]-fx,p[2]-fz)<=range(name,t,options.defense)){fielder=name;at=t;point=p;caught=t<=landed;break outer;}
    }
  }
  if(flight.foul&&!caught)return {kind:"foul",flight,runner};
  if(!fielder||!point){const last=flight.points[flight.points.length-1];fielder="중견수";at=last.t+1;point=last.p;}
  const base={flight,fielder,fieldedAt:at,fieldedPoint:point,caught,runner};
  if(caught)return {...base,kind:"out"};
  const arm=31+options.defense*.05,time=(b:Vec3,release:number)=>at+release+Math.hypot(b[0]-point![0],b[2]-point![2])/arm;
  if(!outfield.has(fielder)){
    const throwAt=time(BASES[0],.85);
    return throwAt<first?{...base,kind:"out",throwTo:0,throwAt}:{...base,kind:"1B",throwTo:0,throwAt};
  }
  const third=time(BASES[2],2.1),second=time(BASES[1],1.9);
  if(runner.third+.9<third)return {...base,kind:"3B",throwTo:2,throwAt:third};
  if(runner.second+.05<second)return {...base,kind:"2B",throwTo:1,throwAt:second};
  return {...base,kind:"1B",throwTo:1,throwAt:second};
}
/** 타구 방향 이름 */
export function directionName(spray:number){return spray<-32?"왼쪽":spray<-12?"좌중간":spray<=12?"가운데":spray<=32?"우중간":"오른쪽";}
