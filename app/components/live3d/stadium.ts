// 야구장: 그라운드(잔디·흙·라인을 셰이더로 그려 가까이서도 선명하다), 담장, 관중석과 관중, 조명탑, 전광판, 하늘
import * as THREE from "three";
import {BASES,MOUND_Z,WALL_HEIGHT,wallDistance} from "../../../lib/sim/live-physics";

export type StadiumOptions={night:boolean};
export type Board={home:number;away:number;inning:string;balls:number;strikes:number;outs:number;message:string};
export type Stadium={group:THREE.Group;setBoard(b:Board):void;update(time:number,excitement:number,camera:THREE.PerspectiveCamera):void;dispose():void};
export const MOUND_HEIGHT=.25;
/** 마운드 높이 */
export function groundHeight(x:number,z:number){const d=Math.hypot(x,z-MOUND_Z);return d<.75?MOUND_HEIGHT:d<2.75?MOUND_HEIGHT*(1-THREE.MathUtils.smoothstep(d,.75,2.75)):0;}

const groundVertex=`varying vec3 vWorld;`;
const groundFragment=`
varying vec3 vWorld;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=0.,w=.5;for(int i=0;i<4;i++){a+=w*vnoise(p);p=p*2.03+17.;w*=.5;}return a;}
float box(vec2 p,vec2 c,vec2 b){vec2 d=abs(p-c)-b;return length(max(d,0.))+min(max(d.x,d.y),0.);}
float seg(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/dot(ba,ba),0.,1.));}
float fill(float d,float w){return 1.-smoothstep(-w,w,d);}
vec3 fieldColor(vec2 p,out float rough){
  float w=max(fwidth(p.x),fwidth(p.y))*.75+.004;
  float r=length(p),ang=atan(p.x,-p.y),aa=abs(ang);
  float wall=aa<.7854?99.+22.*cos(2.*aa):(aa-.7854<1.5708?min(99.,17./sin(max(aa-.7854,.02))):17.);
  // 잔디: 결 방향이 번갈아 바뀌는 깎기 무늬
  vec2 q=vec2(p.x+p.y,p.x-p.y)*.7071;float far=smoothstep(30.,120.,r);
  float stripe=smoothstep(-.12,.12,sin(q.x*.62))*.5+smoothstep(-.12,.12,sin(q.y*.62))*.5;
  float blades=mix(fbm(p*vec2(26.,17.)),.47,smoothstep(8.,50.,length(vWorld-cameraPosition)));
  vec3 grass=mix(vec3(.040,.150,.030),vec3(.075,.225,.045),stripe)*(.72+.6*blades)*(.9+.2*fbm(p*.35));
  // 흙
  float grain=fbm(p*31.),patchy=fbm(p*1.7);
  vec3 dirt=mix(vec3(.300,.155,.080),vec3(.42,.235,.130),patchy)*(.82+.36*grain);
  vec2 m=vec2(0.,${MOUND_Z.toFixed(2)});float edge=(fbm(p*2.2)-.5)*.16;
  float fan=max(length(p-m)-28.95,max(p.x+p.y,-p.x+p.y)*.7071-1.6);
  // 내야 잔디(다이아몬드 안쪽)
  float inner=max(abs(q.x+19.39*.7071*0.),0.);vec2 c=p-vec2(0.,-19.39);float dia=(abs(c.x)+abs(c.y))*.7071-12.0;
  float bases=1e3;
  bases=min(bases,length(p-vec2(19.39,-19.39))-3.9);bases=min(bases,length(p-vec2(0.,-38.79))-3.9);bases=min(bases,length(p-vec2(-19.39,-19.39))-3.9);
  float d=max(fan,-dia);d=min(d,max(bases,fan));
  d=min(d,length(p)-3.96);d=min(d,length(p-m)-2.75);
  d=min(d,seg(p,vec2(0.),vec2(19.39,-19.39))-.95);d=min(d,seg(p,vec2(0.),vec2(-19.39,-19.39))-.95);
  d=min(d,-(r-(wall-4.6)));
  float dirtMask=fill(d+edge,w+.03);
  vec3 col=mix(grass,dirt,dirtMask);rough=mix(.94,.98,dirtMask);
  // 백묵 라인
  float foulR=max(abs(p.x+p.y)*.7071-.05,max(-p.x,r-wall)),foulL=max(abs(p.x-p.y)*.7071-.05,max(p.x,r-wall));
  float chalk=min(max(foulR,-(p.x-.36)),max(foulL,-(-p.x-.36)));
  for(int i=0;i<2;i++){float sx=i==0?1.:-1.;float b=box(p,vec2(sx*.98,.0),vec2(.61,.915));chalk=min(chalk,abs(b)-.045);}
  float cb=box(p,vec2(0.,1.72),vec2(.56,.92));chalk=min(chalk,max(abs(cb)-.04,.93-p.y));
  float wear=.62+.5*fbm(p*9.);col=mix(col,vec3(.86,.85,.82),fill(chalk,w)*clamp(wear,0.,.95));
  return col;
}`;
function groundMaterial(){
  const m=new THREE.MeshStandardMaterial({roughness:.95,metalness:0});
  m.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace("#include <common>",`#include <common>\n${groundVertex}`).replace("#include <begin_vertex>","#include <begin_vertex>\nvWorld=(modelMatrix*vec4(position,1.)).xyz;");
    shader.fragmentShader=shader.fragmentShader.replace("#include <common>",`#include <common>\n${groundFragment}`)
      .replace("#include <color_fragment>","#include <color_fragment>\nfloat groundRough;diffuseColor.rgb=fieldColor(vWorld.xz,groundRough);")
      .replace("#include <roughnessmap_fragment>","float roughnessFactor=groundRough;");
  };
  return m;
}
const canvasTexture=(w:number,h:number,draw:(g:CanvasRenderingContext2D)=>void)=>{const c=document.createElement("canvas");c.width=w;c.height=h;draw(c.getContext("2d")!);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t;};

export function buildStadium({night}:StadiumOptions):Stadium{
  const group=new THREE.Group(),trash:{dispose():void}[]=[],own=<T extends {dispose():void}>(x:T)=>{trash.push(x);return x;};
  const mesh=(g:THREE.BufferGeometry,m:THREE.Material,shadow=false)=>{own(g);const o=new THREE.Mesh(g,m);o.receiveShadow=true;o.castShadow=shadow;group.add(o);return o;};

  // 그라운드
  const ground=own(groundMaterial()),plane=new THREE.PlaneGeometry(330,330);plane.rotateX(-Math.PI/2);plane.translate(0,0,-45);mesh(plane,ground);
  const mound=new THREE.CircleGeometry(2.9,56),mp=mound.attributes.position;
  const ring=new THREE.RingGeometry(0,2.9,56,14);ring.rotateX(-Math.PI/2);ring.translate(0,0,MOUND_Z);mound.dispose();void mp;
  {const p=ring.attributes.position;for(let i=0;i<p.count;i++)p.setY(i,groundHeight(p.getX(i),p.getZ(i))+.004);ring.computeVertexNormals();}mesh(ring,ground);
  const white=own(new THREE.MeshStandardMaterial({color:"#f3f1ea",roughness:.6}));
  const rubber=new THREE.BoxGeometry(.61,.03,.15);rubber.translate(0,MOUND_HEIGHT+.015,MOUND_Z);mesh(rubber,white,true);
  const plate=new THREE.Shape();plate.moveTo(-.216,-.216);plate.lineTo(.216,-.216);plate.lineTo(.216,0);plate.lineTo(0,.216);plate.lineTo(-.216,0);
  const pg=new THREE.ExtrudeGeometry(plate,{depth:.012,bevelEnabled:false});pg.rotateX(Math.PI/2);pg.translate(0,.016,0);mesh(pg,white);
  for(const [x,,z] of BASES.slice(0,3)){const g=new THREE.BoxGeometry(.38,.09,.38);g.rotateY(Math.PI/4);g.translate(x-Math.sign(x)*.27,.045,z);mesh(g,white,true);}

  // 담장 둘레를 따라가는 점과 바깥쪽 법선
  const N=300,edge:{x:number;z:number;nx:number;nz:number;a:number}[]=[];
  for(let i=0;i<=N;i++){const a=-Math.PI+i/N*Math.PI*2,r=wallDistance(a);edge.push({x:Math.sin(a)*r,z:-Math.cos(a)*r,nx:0,nz:0,a});}
  // 방향이 급히 바뀌는 파울 지역은 점 간격이 넓어지므로 길이 기준으로 다시 나눈다
  const path:typeof edge=[];{let acc=0;const len=[0];for(let i=1;i<edge.length;i++){acc+=Math.hypot(edge[i].x-edge[i-1].x,edge[i].z-edge[i-1].z);len.push(acc);}const M=260;let j=0;for(let i=0;i<=M;i++){const t=acc*i/M;while(j<len.length-2&&len[j+1]<t)j++;const k=(t-len[j])/Math.max(1e-6,len[j+1]-len[j]),p=edge[j],q=edge[j+1];path.push({x:p.x+(q.x-p.x)*k,z:p.z+(q.z-p.z)*k,nx:0,nz:0,a:p.a+(q.a-p.a)*k});}}
  for(let i=0;i<path.length;i++){let nx=0,nz=0;for(let k=-5;k<=5;k++){const n=path.length-1,p=path[(i+k-1+n)%n],q=path[(i+k+1+n)%n];nx+=-(q.z-p.z);nz+=q.x-p.x;}const l=Math.hypot(nx,nz);path[i].nx=nx/l;path[i].nz=nz/l;const o=path[i];if(o.nx*o.x+o.nz*(o.z+20)<0){o.nx*=-1;o.nz*=-1;}}
  const isOut=(a:number)=>Math.abs(a)<Math.PI/4+.03;
  /** 둘레를 따라 단면(바깥 거리, 높이)을 밀어 만든 면 */
  const sweep=(profile:[number,number][],include:(a:number)=>boolean=()=>true,vScale=1)=>{
    const pos:number[]=[],uv:number[]=[],idx:number[]=[];let along=0;const w=profile.length;
    path.forEach((p,i)=>{if(i)along+=Math.hypot(p.x-path[i-1].x,p.z-path[i-1].z);profile.forEach(([d,h],k)=>{pos.push(p.x+p.nx*d,h,p.z+p.nz*d);uv.push(along/24,k/(w-1)*vScale);});if(i&&include(p.a)&&include(path[i-1].a))for(let k=0;k<w-1;k++){const a=(i-1)*w+k,b=i*w+k;idx.push(a,b,a+1,b,b+1,a+1);}});
    const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);const flat=g.toNonIndexed();g.dispose();flat.computeVertexNormals();return flat;
  };
  const both=(color:string,rough=.85)=>own(new THREE.MeshStandardMaterial({color,roughness:rough,side:THREE.DoubleSide}));
  const pads=own(canvasTexture(2048,256,g=>{g.fillStyle="#10294f";g.fillRect(0,0,2048,256);g.fillStyle="#e8b93c";g.fillRect(0,0,2048,16);g.fillStyle="rgba(255,255,255,.06)";for(let x=0;x<2048;x+=170)g.fillRect(x,0,4,256);g.fillStyle="#f2f4f8";g.font="900 108px Arial, sans-serif";g.textBaseline="middle";g.textAlign="center";g.fillText("BASEBALL LIFE",560,146);g.fillStyle="#e8b93c";g.font="900 84px Arial, sans-serif";g.fillText("PLAY YOUR CAREER",1540,146);}));
  pads.wrapS=THREE.RepeatWrapping;pads.wrapT=THREE.ClampToEdgeWrapping;
  const wallMat=own(new THREE.MeshStandardMaterial({map:pads,roughness:.75,side:THREE.DoubleSide}));
  mesh(sweep([[0,0],[0,WALL_HEIGHT]],isOut),wallMat);const low=1.25;mesh(sweep([[0,0],[0,low]],a=>!isOut(a)),both("#12305c"));
  // 폴대
  const pole=own(new THREE.MeshStandardMaterial({color:"#f7c531",emissive:"#a06b00",emissiveIntensity:.35,roughness:.4}));
  for(const s of [-1,1]){const g=new THREE.CylinderGeometry(.09,.09,15,10);g.translate(s*99*Math.SQRT1_2,7.5,-99*Math.SQRT1_2);mesh(g,pole);}

  // 관중석: 아래층은 전체, 위층은 내야와 양쪽 외야 일부
  const tier=(from:number,base:number,rows:number,depth:number,rise:number)=>{const p:[number,number][]=[];for(let i=0;i<rows;i++){p.push([from+i*depth,base+i*rise],[from+(i+1)*depth,base+i*rise]);}return p;};
  const concrete=both(night?"#3a4250":"#8d95a1",.95),seat=both(night?"#1c3a6e":"#2c569c",.8),deck=(a:number)=>Math.abs(a)>.62;
  const lowRows=20,lowBase=(a:number)=>isOut(a)?WALL_HEIGHT+.1:low;
  mesh(sweep([[0,WALL_HEIGHT],...tier(.6,WALL_HEIGHT,lowRows,.86,.46)],isOut),seat);mesh(sweep([[0,low],...tier(.6,low,lowRows,.86,.46)],a=>!isOut(a)),seat);
  const upFrom=15.5,upBase=13.6,upRows=15;
  mesh(sweep([[upFrom,upBase-2.2],[upFrom,upBase+1],...tier(upFrom,upBase,upRows,.84,.62),[upFrom+upRows*.84,upBase+upRows*.62+2.5],[upFrom+upRows*.84+.2,0]],deck),seat);
  const fascia=own(new THREE.MeshStandardMaterial({color:"#0c1c38",emissive:"#1d4fa8",emissiveIntensity:night?.55:.12,roughness:.4,side:THREE.DoubleSide}));mesh(sweep([[upFrom-.06,upBase-1.7],[upFrom-.06,upBase-.5]],deck),fascia);
  mesh(sweep([[upFrom+upRows*.84-9,upBase+upRows*.62+4.2],[upFrom+upRows*.84+1.5,upBase+upRows*.62+5]],a=>Math.abs(a)>1.15),both(night?"#1b2230":"#dfe5ec",.7));
  mesh(sweep([[lowRows*.86+.6,WALL_HEIGHT+lowRows*.46],[lowRows*.86+.7,0]],a=>!deck(a)),concrete);

  // 관중: 한 사람을 두 덩어리(몸통·머리)로 만든 인스턴스. 셰이더로 들썩인다
  const bake=(parts:[THREE.BufferGeometry,number][])=>{const pos:number[]=[],nor:number[]=[],tone:number[]=[];for(const [g,k] of parts){const n=g.index?g.toNonIndexed():g;pos.push(...n.attributes.position.array);nor.push(...n.attributes.normal.array);for(let i=0;i<n.attributes.position.count;i++)tone.push(k);n.dispose();g.dispose();}const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setAttribute("normal",new THREE.Float32BufferAttribute(nor,3));g.setAttribute("tone",new THREE.Float32BufferAttribute(tone,1));return own(g);};
  const person=(()=>{
    // 어깨가 있는 몸통, 무릎에 올린 두 팔, 머리와 머리카락. tone 0 옷, 1 피부, 2 머리카락, 3 바지
    const torso=new THREE.CylinderGeometry(.19,.15,.5,8,2);torso.scale(1,1,.66);torso.translate(0,.42,0);const shoulder=new THREE.SphereGeometry(.19,8,3,0,Math.PI*2,0,Math.PI/2);shoulder.scale(1.02,.5,.66);shoulder.translate(0,.665,0);
    const arm=(x:number)=>{const g=new THREE.CylinderGeometry(.052,.045,.36,5);g.rotateX(-.5);g.translate(x,.48,.07);return g;},lap=new THREE.BoxGeometry(.32,.14,.36);lap.translate(0,.17,.16);
    const head=new THREE.SphereGeometry(.108,8,6);head.scale(.92,1.12,1);head.translate(0,.875,.01);const hair=new THREE.SphereGeometry(.118,8,4,0,Math.PI*2,0,Math.PI*.55);hair.rotateX(-.35);hair.translate(0,.89,-.005);
    return bake([[torso,0],[shoulder,0],[arm(-.215),0],[arm(.215),0],[head,1],[hair,2],[lap,3]]);
  })();
  // 멀리서 보는 관중: 한 사람에 삼각형 30개
  const far=(()=>{const body=new THREE.CylinderGeometry(.2,.19,.62,5,1,true);body.scale(1,1,.7);body.translate(0,.4,0);const face=new THREE.OctahedronGeometry(.125);face.translate(0,.85,.02);const hair=new THREE.ConeGeometry(.13,.12,5,1,true);hair.translate(0,.96,-.02);return bake([[body,0],[face,1],[hair,2]]);})();
  const seats:{x:number;y:number;z:number;r:number;block:number}[]=[];let seed=7;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647;};
  const fillSeats=(from:number,base:(a:number)=>number,rows:number,depth:number,rise:number,include:(a:number)=>boolean,density:number)=>{
    for(let row=0;row<rows;row++){const d=from+(row+.55)*depth;let carry=0;for(let i=1;i<path.length;i++){const p=path[i-1],n=path[i],x0=p.x+p.nx*d,z0=p.z+p.nz*d,x1=n.x+n.nx*d,z1=n.z+n.nz*d,l=Math.hypot(x1-x0,z1-z0);if(!include(n.a)||!include(p.a)){continue;}
      let t=carry;for(;t<l;t+=.68){if(rnd()>density||Math.floor(i/11)!==Math.floor((i+1)/11)&&t>l*.3)continue;const k=t/l;seats.push({x:x0+(x1-x0)*k,y:base(n.a)+row*rise,z:z0+(z1-z0)*k,r:Math.atan2(-(x0+(x1-x0)*k),-(z0+(z1-z0)*k)-20),block:Math.floor(i/11)+(from>5?100:0)});}carry=t-l;}}
  };
  const eye=(a:number)=>Math.abs(a)<.13;// 센터 백스크린은 비운다
  fillSeats(.6,a=>lowBase(a)-(isOut(a)?.1:0),lowRows,.86,.46,a=>!eye(a),.8);fillSeats(upFrom,()=>upBase,upRows,.84,.62,deck,.66);
  const crowdTime={value:0},crowdHype={value:0},crowdMat=own(new THREE.MeshLambertMaterial({}));
  crowdMat.onBeforeCompile=s=>{s.uniforms.uTime=crowdTime;s.uniforms.uHype=crowdHype;s.vertexShader=s.vertexShader.replace("#include <common>","#include <common>\nattribute float tone;uniform float uTime,uHype;varying float vTone;varying float vSkin;")
    .replace("#include <begin_vertex>","#include <begin_vertex>\nvec3 seat=vec3(instanceMatrix[3][0],instanceMatrix[3][1],instanceMatrix[3][2]);float ph=fract(sin(dot(seat.xz,vec2(12.98,78.23)))*43758.5);vTone=tone;vSkin=ph;transformed.y+=(.03+.34*uHype)*max(0.,sin(uTime*(2.2+5.*uHype)*(0.8+.4*ph)+ph*6.28))*step(.35-uHype*.3,ph);");
    s.fragmentShader=s.fragmentShader.replace("#include <common>","#include <common>\nvarying float vTone;varying float vSkin;").replace("#include <color_fragment>","#include <color_fragment>\nif(vTone>2.5)diffuseColor.rgb=mix(vec3(.03,.04,.07),vec3(.16,.17,.2),vSkin);else if(vTone>1.5)diffuseColor.rgb=mix(vec3(.012,.009,.008),vec3(.09,.05,.03),vSkin*vSkin);else if(vTone>.5)diffuseColor.rgb=mix(vec3(.50,.28,.17),vec3(.74,.48,.34),vSkin);");};
  // 구역별로 나눠, 화면 밖은 그리지 않고 가까운 구역만 자세한 모형을 쓴다
  const mat=new THREE.Matrix4(),rot=new THREE.Quaternion(),col=new THREE.Color(),palette=["#14305f","#1f4a92","#f1f1ee","#dfe3ea","#c5a02f","#b23a3a","#3b424e","#7d8794","#e6d9c2","#24364f"],blocks=new Map<number,typeof seats>(),crowds:{near:THREE.InstancedMesh;far:THREE.InstancedMesh;center:THREE.Vector3}[]=[];
  for(const s of seats){const list=blocks.get(s.block);if(list)list.push(s);else blocks.set(s.block,[s]);}
  for(const list of blocks.values()){
    const near=new THREE.InstancedMesh(person,crowdMat,list.length),center=new THREE.Vector3();
    list.forEach((s,i)=>{rot.setFromAxisAngle(new THREE.Vector3(0,1,0),s.r);const k=.92+rnd()*.16;center.add(new THREE.Vector3(s.x,s.y,s.z));mat.compose(new THREE.Vector3(s.x,s.y,s.z),rot,new THREE.Vector3(k,k,k));near.setMatrixAt(i,mat);near.setColorAt(i,col.set(palette[Math.floor(rnd()*palette.length)]).multiplyScalar(.75+rnd()*.35));});
    const distant=new THREE.InstancedMesh(far,crowdMat,list.length);distant.instanceMatrix=near.instanceMatrix;distant.instanceColor=near.instanceColor;
    near.computeBoundingSphere();distant.computeBoundingSphere();near.visible=false;group.add(near,distant);trash.push(near,distant);crowds.push({near,far:distant,center:center.divideScalar(list.length)});
  }

  // 센터 백스크린과 전광판
  const screen=new THREE.BoxGeometry(34,12,1);screen.translate(0,WALL_HEIGHT+6,-131);mesh(screen,both("#0b1f17",.95));
  const boardCanvas=document.createElement("canvas");boardCanvas.width=1024;boardCanvas.height=400;const boardTexture=own(new THREE.CanvasTexture(boardCanvas));boardTexture.colorSpace=THREE.SRGBColorSpace;boardTexture.anisotropy=8;
  const frame=new THREE.BoxGeometry(35,14.6,1.4);frame.translate(0,24.4,-133);mesh(frame,both("#11161f",.6));
  const face=new THREE.PlaneGeometry(33.4,13);face.translate(0,24.4,-132.2);const faceMat=own(new THREE.MeshBasicMaterial({map:boardTexture,toneMapped:false}));mesh(face,faceMat);
  for(const x of [-11,11]){const g=new THREE.BoxGeometry(1.2,20,1.2);g.translate(x,10,-133.4);mesh(g,concrete);}
  const setBoard=(b:Board)=>{
    const g=boardCanvas.getContext("2d")!;g.fillStyle="#05080d";g.fillRect(0,0,1024,400);g.textBaseline="middle";
    g.fillStyle="#f5c53a";g.font="900 58px Arial, sans-serif";g.textAlign="center";g.fillText(b.message||"BASEBALL LIFE",512,54);g.fillStyle="#26303f";g.fillRect(24,98,976,3);
    g.textAlign="left";g.fillStyle="#fff";g.font="800 66px Arial, sans-serif";g.fillText("원정",56,172);g.fillText("홈",56,284);g.textAlign="right";g.font="900 96px Arial, sans-serif";g.fillStyle="#ffd95e";g.fillText(String(b.away),380,176);g.fillText(String(b.home),380,288);
    g.fillStyle="#fff";g.textAlign="center";g.font="900 80px Arial, sans-serif";g.fillText(b.inning,570,228);
    ([["B",b.balls,3,"#46d17a"],["S",b.strikes,2,"#ffcf3d"],["O",b.outs,2,"#ff5a4f"]] as const).forEach(([n,v,max,c],i)=>{const y=150+i*82;g.fillStyle="#fff";g.font="900 58px Arial, sans-serif";g.textAlign="left";g.fillText(n,726,y);for(let k=0;k<max;k++){g.beginPath();g.arc(812+k*62,y,22,0,7);g.fillStyle=k<v?c:"#1d2530";g.fill();}});
    boardTexture.needsUpdate=true;
  };

  // 조명탑과 하늘
  const steel=both("#59636f",.6),lampOn=own(new THREE.MeshBasicMaterial({color:night?new THREE.Color(6,6.2,6.6):new THREE.Color(.9,.92,.95),toneMapped:true})),glow=own(canvasTexture(128,128,g=>{const r=g.createRadialGradient(64,64,2,64,64,64);r.addColorStop(0,"rgba(255,255,255,1)");r.addColorStop(.2,"rgba(225,236,255,.42)");r.addColorStop(1,"rgba(190,210,255,0)");g.fillStyle=r;g.fillRect(0,0,128,128);}));
  for(const [a,d] of [[-2.35,34],[2.35,34],[-1.12,28],[1.12,28],[-.52,30],[.52,30]] as const){
    const r=wallDistance(a)+d,x=Math.sin(a)*r,z=-Math.cos(a)*r,p=new THREE.CylinderGeometry(.45,.75,46,10);p.translate(x,23,z);mesh(p,steel);
    const head=new THREE.Group();head.position.set(x,48,z);head.lookAt(0,10,-30);const back=new THREE.Mesh(own(new THREE.BoxGeometry(11,6.4,.5)),steel);head.add(back);
    const lamp=own(new THREE.CircleGeometry(.5,14));for(let i=0;i<7;i++)for(let k=0;k<4;k++){const l=new THREE.Mesh(lamp,lampOn);l.position.set((i-3)*1.5,(k-1.5)*1.45,.3);head.add(l);}group.add(head);
    if(night){const s=new THREE.Sprite(own(new THREE.SpriteMaterial({map:glow,blending:THREE.AdditiveBlending,depthWrite:false,transparent:true,opacity:.55})));s.position.set(x*.99,48,z*.99);s.scale.setScalar(40);group.add(s);}
  }
  const sky=new THREE.SphereGeometry(460,32,18),skyMat=own(new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{top:{value:new THREE.Color(night?"#050a18":"#2f74c9")},low:{value:new THREE.Color(night?"#22304f":"#bcd9f2")}},vertexShader:"varying vec3 v;void main(){v=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",fragmentShader:"uniform vec3 top,low;varying vec3 v;void main(){float h=clamp(v.y*1.7+.05,0.,1.);gl_FragColor=vec4(mix(low,top,pow(h,.6)),1.);\n#include <colorspace_fragment>\n}"}));
  const dome=new THREE.Mesh(own(sky),skyMat);group.add(dome);

  // 조명
  const sun=new THREE.DirectionalLight(night?"#f1f5ff":"#fff3dc",night?2.5:3.2);sun.position.set(night?-26:-38,46,night?22:14);sun.target.position.set(0,0,-9);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);
  Object.assign(sun.shadow.camera,{left:-26,right:26,top:26,bottom:-26,near:5,far:130});sun.shadow.bias=-.0004;sun.shadow.normalBias=.025;group.add(sun,sun.target);
  const back=new THREE.DirectionalLight(night?"#dfe9ff":"#cfe2ff",night?1.15:.5);back.position.set(40,42,-80);group.add(back);
  group.add(new THREE.HemisphereLight(night?"#aebfe6":"#cfe4ff",night?"#33432f":"#6b7a55",night?.95:1.25));

  return {group,setBoard,update(time,excitement,camera){const zoom=Math.tan(camera.fov*Math.PI/360);for(const c of crowds){const close=camera.position.distanceTo(c.center)*zoom<7.6;c.near.visible=close;c.far.visible=!close;}crowdTime.value=time;crowdHype.value+=(excitement-crowdHype.value)*.06;},dispose(){for(const t of trash)t.dispose();group.removeFromParent();}};
}
