// 선수 동작. 우투·우타 기준으로 적은 자세 목록을 시간에 따라 부드럽게 잇고, 왼손잡이는 좌우를 뒤집는다.
import type {Pose,V3} from "./human";

type Key=[time:number,pose:Pose];
const flat=(p:Pose):number[]=>[...p.pelvis,...p.hip,...p.chest,...p.head,...p.footL,...p.footR,...p.toeL,...p.toeR,...p.handL,...p.handR,...p.elbowL,...p.elbowR,...p.kneeL,...p.kneeR,...(p.grip??[0,0,0]),...(p.bat??[0,1,0])];
function unflat(n:number[],bat:boolean):Pose{
  let i=0;const v=():V3=>[n[i++],n[i++],n[i++]],w=():[number,number]=>[n[i++],n[i++]];
  const p:Pose={pelvis:v(),hip:v(),chest:v(),head:w(),footL:v(),footR:v(),toeL:w(),toeR:w(),handL:v(),handR:v(),elbowL:v(),elbowR:v(),kneeL:v(),kneeR:v()};
  if(bat){p.grip=v();p.bat=v();}return p;
}
export function blendPose(a:Pose,b:Pose,t:number):Pose{const x=flat(a),y=flat(b);return unflat(x.map((n,i)=>n+(y[i]-n)*t),!!a.grip&&!!b.grip);}
/** 좌우 반전(왼손 투수·좌타자) */
export function mirrorPose(p:Pose):Pose{
  const m=(v:V3):V3=>[-v[0],v[1],v[2]],r=(v:V3):V3=>[v[0],-v[1],-v[2]],t=(v:[number,number]):[number,number]=>[-v[0],v[1]];
  return {pelvis:m(p.pelvis),hip:r(p.hip),chest:r(p.chest),head:[p.head[0],-p.head[1]],footL:m(p.footR),footR:m(p.footL),toeL:t(p.toeR),toeR:t(p.toeL),handL:m(p.handR),handR:m(p.handL),elbowL:m(p.elbowR),elbowR:m(p.elbowL),kneeL:m(p.kneeR),kneeR:m(p.kneeL),...(p.grip?{grip:m(p.grip),bat:m(p.bat!)}:{})};
}
/** 시간에 맞는 자세. 구간마다 앞뒤 자세를 보고 속도가 이어지게(에르미트) 보간한다 */
export function samplePose(keys:Key[],time:number):Pose{
  const bat=!!keys[0][1].grip;if(time<=keys[0][0])return keys[0][1];const end=keys[keys.length-1];if(time>=end[0])return end[1];
  let i=0;while(keys[i+1][0]<time)i++;
  const [t1,a]=keys[i],[t2,b]=keys[i+1],p0=keys[Math.max(0,i-1)],p3=keys[Math.min(keys.length-1,i+2)],h=t2-t1,s=(time-t1)/h;
  const x0=flat(p0[1]),x1=flat(a),x2=flat(b),x3=flat(p3[1]),s2=s*s,s3=s2*s;
  return unflat(x1.map((v1,k)=>{
    const v2=x2[k],slope=(v2-v1)/h;
    // 단조 구간에서만 기울기를 이어 지나침을 막는다
    const d1=t1>p0[0]?(v1-x0[k])/(t1-p0[0]):0,d2=p3[0]>t2?(x3[k]-v2)/(p3[0]-t2):0;
    const m1=d1*slope>0?Math.sign(slope)*Math.min(Math.abs(d1+slope)/2,2.4*Math.abs(slope),2.4*Math.abs(d1)):0,m2=d2*slope>0?Math.sign(slope)*Math.min(Math.abs(d2+slope)/2,2.4*Math.abs(slope),2.4*Math.abs(d2)):0;
    return (2*s3-3*s2+1)*v1+(s3-2*s2+s)*h*m1+(-2*s3+3*s2)*v2+(s3-s2)*h*m2;
  }),bat);
}

// ---- 투구 동작(릴리스가 0초, 투수판이 원점, +z가 홈) ----
export const RELEASE_LEAD=1.6;
export const pitchKeys:Key[]=[
  [-1.6,{pelvis:[0,.93,.12],hip:[3,-90,0],chest:[8,4,0],head:[6,-14],footL:[0,0,.33],footR:[0,0,-.04],toeL:[-88,0],toeR:[-92,0],handL:[-.3,1.24,.16],handR:[-.31,1.22,.1],elbowL:[0,-1,.5],elbowR:[0,-1,-.5],kneeL:[-1,.1,.1],kneeR:[-1,.1,-.1]}],
  [-1.25,{pelvis:[0,.93,.06],hip:[3,-93,0],chest:[8,2,0],head:[6,-12],footL:[-.03,.05,.3],footR:[0,0,-.02],toeL:[-88,10],toeR:[-92,0],handL:[-.3,1.32,.14],handR:[-.31,1.3,.08],elbowL:[0,-1,.5],elbowR:[0,-1,-.5],kneeL:[-1,.4,.1],kneeR:[-1,.1,-.1]}],
  [-.92,{pelvis:[.02,.95,.06],hip:[-3,-104,2],chest:[10,-4,0],head:[4,-10],footL:[-.33,.55,.16],footR:[0,0,0],toeL:[-96,25],toeR:[-92,0],handL:[-.3,1.38,.14],handR:[-.31,1.36,.07],elbowL:[0,-1,.5],elbowR:[0,-1,-.5],kneeL:[-.75,.8,.35],kneeR:[-1,.1,-.1]}],
  [-.58,{pelvis:[.0,.88,.38],hip:[2,-98,-5],chest:[6,-4,0],head:[4,-6],footL:[-.12,.26,.82],footR:[0,0,0],toeL:[-80,8],toeR:[-90,0],handL:[-.12,1.22,.72],handR:[-.17,.98,-.02],elbowL:[-.3,.2,.2],elbowR:[-.2,.1,-1],kneeL:[-.8,.6,.4],kneeR:[-1,.1,.2]}],
  [-.32,{pelvis:[.02,.8,.86],hip:[2,-80,-6],chest:[-2,-10,0],head:[4,-3],footL:[.04,.12,1.42],footR:[0,.0,.02],toeL:[-32,-6],toeR:[-84,14],handL:[.02,1.36,1.5],handR:[-.12,1.2,.02],elbowL:[-.3,.3,.3],elbowR:[-.2,.25,-1],kneeL:[-.5,.6,.6],kneeR:[-.8,-.1,.6]}],
  [-.17,{pelvis:[.03,.77,1.08],hip:[4,-42,-4],chest:[-8,-30,4],head:[4,0],footL:[.06,0,1.6],footR:[0,.02,.12],toeL:[-6,0],toeR:[-64,34],handL:[.14,1.3,1.62],handR:[-.42,1.62,.6],elbowL:[.4,-.4,-.2],elbowR:[-1,.1,-.4],kneeL:[.05,.5,1],kneeR:[-.4,-.3,1]}],
  [-.06,{pelvis:[.04,.79,1.18],hip:[10,-8,0],chest:[4,-8,6],head:[6,0],footL:[.06,0,1.6],footR:[-.02,.06,.24],toeL:[-4,0],toeR:[-40,52],handL:[.24,1.14,1.5],handR:[-.56,1.66,1.1],elbowL:[.7,-.5,-.6],elbowR:[-1,-.1,.35],kneeL:[.05,.5,1],kneeR:[-.2,-.4,1]}],
  [0,{pelvis:[.05,.82,1.24],hip:[16,6,2],chest:[14,14,10],head:[8,0],footL:[.06,0,1.6],footR:[-.04,.12,.36],toeL:[-4,0],toeR:[-30,62],handL:[.27,1.08,1.42],handR:[-.56,1.5,1.76],elbowL:[.7,-.4,-.8],elbowR:[-1,-.1,.1],kneeL:[.05,.4,1],kneeR:[-.1,-.5,1]}],
  [.12,{pelvis:[.06,.84,1.3],hip:[26,20,2],chest:[28,26,6],head:[14,-6],footL:[.06,0,1.6],footR:[-.1,.3,.5],toeL:[-4,0],toeR:[-20,60],handL:[.3,1.0,1.36],handR:[.02,.86,2.0],elbowL:[.7,-.3,-.8],elbowR:[-.8,.4,.1],kneeL:[.05,.3,1],kneeR:[-.3,-.5,1]}],
  [.34,{pelvis:[.08,.82,1.36],hip:[32,34,0],chest:[26,30,0],head:[2,-22],footL:[.06,0,1.6],footR:[-.34,.34,.98],toeL:[-4,0],toeR:[-6,40],handL:[.32,.98,1.4],handR:[.3,.6,1.72],elbowL:[.7,-.3,-.8],elbowR:[-.7,.2,.5],kneeL:[.05,.4,1],kneeR:[-.5,.1,1]}],
  [.72,{pelvis:[-.06,.8,1.52],hip:[18,6,0],chest:[16,4,0],head:[-4,-4],footL:[.16,0,1.62],footR:[-.36,0,1.6],toeL:[8,0],toeR:[-12,0],handL:[.22,.95,1.95],handR:[-.24,.86,1.9],elbowL:[.7,-.6,-.2],elbowR:[-.7,-.6,-.2],kneeL:[.25,.2,1],kneeR:[-.25,.2,1]}],
];
// ---- 타격 동작(홈플레이트가 원점, 우타자는 -x에 선다. 배트가 공과 만나는 순간이 0초) ----
export const SWING_LEAD=.14;
const box=(pelvis:V3,rest:Omit<Pose,"pelvis"|"handL"|"handR">):Pose=>({pelvis,handL:[0,0,0],handR:[0,0,0],...rest});
export const stancePose:Pose=box([-1,.9,.14],{hip:[14,84,0],chest:[14,-2,0],head:[8,158],footL:[-.96,0,-.24],footR:[-1,0,.5],toeL:[104,0],toeR:[84,0],elbowL:[.2,-1,-.3],elbowR:[-.3,-.7,.8],kneeL:[1,.1,-.15],kneeR:[1,.1,.1],grip:[-.82,1.38,.36],bat:[-.3,.86,.34]});
/** 몸 흔들기용 두 번째 준비 자세 */
export const stanceSway:Pose=box([-1,.89,.17],{hip:[14,82,0],chest:[15,-4,0],head:[8,158],footL:[-.96,0,-.24],footR:[-1,0,.5],toeL:[104,0],toeR:[84,0],elbowL:[.2,-1,-.3],elbowR:[-.3,-.7,.8],kneeL:[1,.1,-.15],kneeR:[1,.1,.1],grip:[-.82,1.36,.39],bat:[-.12,.9,.36]});
export const loadPose:Pose=box([-1,.88,.24],{hip:[14,74,-3],chest:[14,-16,0],head:[8,162],footL:[-.95,.1,-.2],footR:[-1,0,.5],toeL:[96,14],toeR:[84,0],elbowL:[.3,-1,-.2],elbowR:[-.3,-.3,.9],kneeL:[1,.4,-.1],kneeR:[1,.1,.1],grip:[-.86,1.42,.52],bat:[-.36,.82,.2]});
/** 강한 스윙 준비: 더 낮게 앉아 배트를 높이 세운다 */
export const powerStance:Pose=box([-1,.85,.24],{hip:[18,76,-2],chest:[16,-12,0],head:[8,162],footL:[-.94,0,-.34],footR:[-1,0,.56],toeL:[104,0],toeR:[84,0],elbowL:[.3,-.9,-.3],elbowR:[-.4,-.2,.9],kneeL:[1,.1,-.2],kneeR:[1,.1,.1],grip:[-.86,1.44,.5],bat:[-.05,.98,.12]});
/** 강한 스윙 장전: 앞다리를 높이 들고 몸을 뒤로 꼰다 */
export const powerLoad:Pose=box([-1,.88,.36],{hip:[14,62,-5],chest:[13,-28,0],head:[8,170],footL:[-.9,.36,.0],footR:[-1,0,.52],toeL:[92,24],toeR:[84,0],elbowL:[.3,-1,-.1],elbowR:[-.4,-.1,.9],kneeL:[.9,.9,-.1],kneeR:[1,.1,.1],grip:[-.92,1.47,.62],bat:[-.46,.78,.02]});
/** 배트 중심이 target(월드 좌표)을 지나는 스윙. 낮은 공은 무릎을, 바깥쪽 공은 팔을 더 쓴다 */
export function swingKeys(target:V3,power=false):Key[]{
  const [x,y]=target,low=Math.max(0,.85-y),out=Math.max(-.3,Math.min(.35,x)),lean=out*.22,drop=low*.2;
  const contactDir:V3=[.95,-.1-(1.05-y)*.32,-.12-out*.1],len=Math.hypot(...contactDir),d=contactDir.map(n=>n/len) as V3;
  const grip:V3=[x-d[0]*.7,y-d[1]*.7,-.16-d[2]*.7];
  const keys:Key[]=[
    [-.14,box([-.99,.87-drop*.4,.18],{hip:[14,86,-3],chest:[14,-24,0],head:[14,160],footL:[-.94,.02,-.44],footR:[-1,0,.5],toeL:[118,6],toeR:[86,0],elbowL:[.3,-1,-.2],elbowR:[-.3,-.5,.9],kneeL:[1,.3,-.2],kneeR:[1,.1,.1],grip:[-.84,1.36,.48],bat:[-.4,.74,.36]})],
    [-.075,box([-.96+lean*.5,.85-drop*.8,.08],{hip:[14,122,-3],chest:[15,-26,0],head:[20,156],footL:[-.94,0,-.46],footR:[-1,0,.5],toeL:[128,0],toeR:[104,18],elbowL:[.2,-.8,-.5],elbowR:[-.1,-1,.4],kneeL:[.8,.2,-.6],kneeR:[1,.0,-.2],grip:[-.72,1.18-low*.3,.26],bat:[-.62,.36,.72]})],
    [-.03,box([-.94+lean,.85-drop,.03],{hip:[14,138,-2],chest:[16,-14,0],head:[26,150],footL:[-.94,0,-.46],footR:[-.99,0,.5],toeL:[134,0],toeR:[124,34],elbowL:[.2,-.7,-.7],elbowR:[0,-1,.1],kneeL:[.7,.1,-.7],kneeR:[.9,-.1,-.5],grip:[grip[0]*.5-.31,(grip[1]+1.05)/2,.06],bat:[.28,-.02,.95]})],
    [0,box([-.92+lean,.86-drop,.0],{hip:[13,150,0],chest:[16,-2,0],head:[30,146],footL:[-.94,0,-.46],footR:[-.98,0,.48],toeL:[136,0],toeR:[138,46],elbowL:[.2,-.7,-.7],elbowR:[-.1,-1,0],kneeL:[.6,.0,-.8],kneeR:[.8,-.2,-.6],grip,bat:d})],
    [.045,box([-.92+lean,.87-drop,-.02],{hip:[12,160,0],chest:[14,10,0],head:[28,146],footL:[-.94,0,-.46],footR:[-.98,0,.47],toeL:[138,0],toeR:[146,52],elbowL:[.4,-.6,-.7],elbowR:[-.2,-1,-.1],kneeL:[.5,.0,-.9],kneeR:[.7,-.2,-.7],grip:[grip[0]*.4-.35,grip[1]*.6+.44,-.4],bat:[.46,.0,-.88]})],
    [.1,box([-.93,.88-drop*.8,-.02],{hip:[8,170,0],chest:[8,22,0],head:[20,150],footL:[-.94,0,-.46],footR:[-.97,0,.46],toeL:[140,0],toeR:[152,56],elbowL:[-.6,-.6,-.2],elbowR:[.6,-.8,-.2],kneeL:[.5,.0,-.9],kneeR:[.6,-.2,-.8],grip:[-.86,1.26,-.48],bat:[-.62,.36,-.7]})],
    [.19,box([-.95,.89-drop*.5,-.02],{hip:[2,180,2],chest:[0,36,0],head:[10,158],footL:[-.94,0,-.46],footR:[-.96,0,.45],toeL:[142,0],toeR:[158,58],elbowL:[-1,-.3,.1],elbowR:[.4,-.6,-.6],kneeL:[.4,.0,-.9],kneeR:[.5,-.2,-.85],grip:[-1.14,1.45,-.3],bat:[-.72,.3,.62]})],
    [.36,box([-.95,.9-drop*.3,-.02],{hip:[0,182,2],chest:[-4,42,0],head:[4,164],footL:[-.94,0,-.46],footR:[-.96,0,.45],toeL:[142,0],toeR:[160,58],elbowL:[-1,-.3,.1],elbowR:[.3,-.6,-.6],kneeL:[.4,.0,-.9],kneeR:[.5,-.2,-.85],grip:[-1.2,1.5,-.14],bat:[-.1,-.1,1]})],
  ];
  // 강한 스윙은 몸이 더 돌고 뒤로 젖혀지며 배트가 등 뒤까지 넘어간다
  if(power){
    keys[6]=[.19,{...keys[6][1],hip:[-2,190,3],chest:[-8,52,0],head:[4,150],toeR:[166,64],grip:[-1.16,1.58,-.2],bat:[-.62,.1,.78]}];
    keys[7]=[.4,{...keys[7][1],hip:[-4,196,3],chest:[-12,62,0],head:[-2,158],toeR:[170,66],grip:[-1.2,1.62,.0],bat:[.34,-.42,.84]}];
  }
  return keys;
}

// ---- 수비·주루 ----
export const readyPose:Pose={pelvis:[0,.74,-.06],hip:[34,0,0],chest:[14,0,0],head:[2,0],footL:[.34,0,0],footR:[-.34,0,0],toeL:[14,0],toeR:[-14,0],handL:[.2,.68,.42],handR:[-.18,.72,.4],elbowL:[.8,-.3,-.4],elbowR:[-.8,-.3,-.4],kneeL:[.35,.1,1],kneeR:[-.35,.1,1]};
export const standPose:Pose={pelvis:[0,.955,0],hip:[2,0,0],chest:[2,0,0],head:[0,0],footL:[.12,0,0],footR:[-.12,0,0],toeL:[12,0],toeR:[-12,0],handL:[.25,.86,.1],handR:[-.25,.86,.1],elbowL:[.5,0,-1],elbowR:[-.5,0,-1],kneeL:[.1,0,1],kneeR:[-.1,0,1]};
/** 달리기. phase는 걸음 진행도(라디안), effort 0~1은 보폭과 상체 기울기 */
export function runPose(phase:number,effort:number):Pose{
  const s=Math.sin(phase),c=Math.cos(phase),k=.45+.55*effort;
  const foot=(p:number):{pos:[number,number];pitch:number}=>{const a=Math.sin(p),b=Math.cos(p);return {pos:[a*.42*k-.06,Math.max(0,b)*.34*k+(a<0?.05*k:0)],pitch:Math.max(0,-a)*62*k-Math.max(0,a)*14};};
  const l=foot(phase),r=foot(phase+Math.PI);
  return {pelvis:[0,.9+.03*Math.cos(phase*2),0],hip:[10+8*effort,s*9*k,0],chest:[6,-s*20*k,0],head:[-2,0],footL:[.08,l.pos[1],l.pos[0]],footR:[-.08,r.pos[1],r.pos[0]],toeL:[4,l.pitch],toeR:[-4,r.pitch],
    handL:[.22,1.06+.1*-s*k,.2-s*.3*k],handR:[-.22,1.06+.1*s*k,.2+s*.3*k],elbowL:[.4,-.4,-1],elbowR:[-.4,-.4,-1],kneeL:[.05,.35+.2*c,1],kneeR:[-.05,.35-.2*c,1]};
}
/** 글러브(왼손)를 target(캐릭터 좌표)으로 뻗은 포구 자세 */
export function catchPose(target:V3):Pose{
  const high=target[1]>1.35,low=target[1]<.6,pelvisY=low?.62:high?.94:.86;
  return {pelvis:[0,pelvisY,-.05],hip:[low?44:high?-4:12,0,0],chest:[low?22:high?-8:6,high?0:-6,0],head:[high?-26:low?28:0,0],footL:[.24,0,.12],footR:[-.24,0,-.1],toeL:[12,0],toeR:[-18,0],handL:target,handR:[target[0]-.18,target[1]-.02,target[2]-.04],elbowL:[.8,-.5,-.3],elbowR:[-.8,-.5,-.3],kneeL:[.3,.1,1],kneeR:[-.3,.1,1]};
}
/** 송구(0초가 릴리스) */
export const throwKeys:Key[]=[
  [-.55,{...standPose,pelvis:[0,.88,0],handL:[.05,1.18,.3],handR:[-.05,1.16,.3],hip:[4,-30,0]}],
  [-.25,{pelvis:[0,.86,-.05],hip:[0,-72,0],chest:[-4,-10,0],head:[0,0],footL:[.05,.12,.42],footR:[0,0,-.24],toeL:[-30,0],toeR:[-84,0],handL:[.05,1.32,.62],handR:[-.18,1.36,-.52],elbowL:[0,.2,.4],elbowR:[-.4,.1,-1],kneeL:[-.3,.4,1],kneeR:[-1,.1,.2]}],
  [-.08,{pelvis:[0,.84,.12],hip:[4,-20,0],chest:[0,-16,4],head:[0,0],footL:[.05,0,.52],footR:[0,.03,-.2],toeL:[-6,0],toeR:[-60,34],handL:[.2,1.14,.5],handR:[-.42,1.6,-.02],elbowL:[.7,-.4,-.5],elbowR:[-1,.1,-.2],kneeL:[0,.2,1],kneeR:[-.4,-.2,1]}],
  [0,{pelvis:[0,.84,.18],hip:[14,6,0],chest:[12,12,6],head:[4,0],footL:[.05,0,.52],footR:[-.02,.08,-.1],toeL:[-4,0],toeR:[-40,50],handL:[.24,1.06,.4],handR:[-.44,1.56,.6],elbowL:[.7,-.4,-.6],elbowR:[-1,0,.2],kneeL:[0,.2,1],kneeR:[-.3,-.3,1]}],
  [.2,{pelvis:[0,.84,.26],hip:[26,22,0],chest:[20,20,0],head:[2,-12],footL:[.05,0,.52],footR:[-.14,.2,.1],toeL:[-4,0],toeR:[-20,50],handL:[.26,1,.34],handR:[.12,.82,.76],elbowL:[.7,-.3,-.7],elbowR:[-.8,.3,.2],kneeL:[0,.2,1],kneeR:[-.4,0,1]}],
  [.6,standPose],
];
/** 포수: glove는 캐릭터 좌표의 미트 위치 */
export function crouchPose(glove:V3):Pose{
  return {pelvis:[0,.36,-.12],hip:[16,0,0],chest:[16,0,0],head:[-6,0],footL:[.27,0,.06],footR:[-.27,0,.06],toeL:[28,22],toeR:[-28,22],handL:glove,handR:[-.2,.42,.16],elbowL:[.8,-.7,0],elbowR:[-.9,-.3,-.2],kneeL:[.75,.25,1],kneeR:[-.75,.25,1]};
}
export const umpirePose:Pose={pelvis:[0,.74,-.12],hip:[36,0,0],chest:[10,0,0],head:[2,0],footL:[.3,0,.1],footR:[-.3,0,-.05],toeL:[14,0],toeR:[-14,0],handL:[.26,.66,.34],handR:[-.26,.66,.3],elbowL:[.9,0,-.3],elbowR:[-.9,0,-.3],kneeL:[.4,.1,1],kneeR:[-.4,.1,1]};
/** 스트라이크 콜 */
export const strikePose:Pose={...standPose,hip:[6,0,0],handR:[-.36,1.44,.42],handL:[.26,.95,.16],elbowR:[-1,-.2,0]};
