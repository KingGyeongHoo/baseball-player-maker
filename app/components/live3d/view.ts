// 3D 타석 진행: 장면·카메라·입력·재생. 판정은 lib/sim/live-at-bat.ts, 타구와 수비는 lib/sim/live-physics.ts가 맡는다.
import * as THREE from "three";
import {RoomEnvironment} from "three/examples/jsm/environments/RoomEnvironment.js";
import {liveCallLabels,liveNextPitch,livePlay,liveRepertoire,liveResultLabels,liveScatter,playLiveMove} from "../../../lib/sim/live-at-bat";
import type {LiveAtBat,LiveMove,LivePitch,LivePlan} from "../../../lib/sim/live-at-bat";
import {BASES,FIELDERS,MOUND_Z,ZONE,batReach,fielderHome,pitchPath,pitchPosition,realFlightMs,worldToZone,zoneToWorld} from "../../../lib/sim/live-physics";
import type {FielderName,LivePlay,PitchPath,SwingType,Vec3} from "../../../lib/sim/live-physics";
import {Human,disposeHumanGeometry} from "./human";
import type {HumanOptions,Pose,Uniform,V3} from "./human";
import {RELEASE_LEAD,SWING_LEAD,blendPose,catchPose,crouchPose,loadPose,mirrorPose,pitchKeys,powerLoad,powerStance,readyPose,runPose,samplePose,stancePose,stanceSway,standPose,strikePose,swingKeys,throwKeys,umpirePose} from "./motion";
import {MOUND_HEIGHT,buildStadium,groundHeight} from "./stadium";
import type {Stadium} from "./stadium";
import {LiveSound} from "./sound";

export type LiveSpeed="easy"|"normal"|"hard";
export type LivePhase="intro"|"ready"|"select"|"windup"|"flight"|"play"|"done";
export type LiveHud={
  phase:LivePhase;ab:LiveAtBat;
  call?:{text:string;tone:"good"|"bad"|"plain"};pitch?:LivePitch;
  /** 타격 뒤 보여 주는 타이밍·위치 설명 */detail?:string;
  /** 강한 스윙을 준비했거나 휘두르는 중 */power?:boolean;
};
/** 실제 비행 시간 대비 배속. 사람이 화면으로 보고 칠 수 있게 늦춘다 */
export const flightScale:Record<LiveSpeed,number>={easy:2.15,normal:1.7,hard:1.3};
/** 투구 모드: 릴리스 게이지가 맞는 순간은 공을 놓기 조금 전이다 */
const METER_LEAD=.3,METER_SPAN=.24,PITCHING_SCALE=1.25;
const TAKE_AFTER=.06;
/** 배트 궤적 띠의 마디 수와 마디 간격(초) */
const SWOOSH=26,SWOOSH_STEP=.0055;
const v3=(p:Vec3|V3)=>new THREE.Vector3(...p),ease=(t:number)=>{const x=THREE.MathUtils.clamp(t,0,1);return x*x*(3-2*x);};
const skins=["#e0ad86","#d49b72","#c98d63","#e6b793","#b97d55"];

type Actor={human:Human;name:FielderName;home:THREE.Vector3;pos:THREE.Vector3;yaw:number;stride:number};
type Play={play:LivePlay;start:number;from:THREE.Vector3;landed:boolean;end:number;wide:number;fielded:boolean};

export class AtBatView{
  ab:LiveAtBat;phase:LivePhase="intro";speed:LiveSpeed="normal";paused=false;readonly sound:LiveSound;
  private renderer:THREE.WebGLRenderer;private scene=new THREE.Scene();private camera=new THREE.PerspectiveCamera(26,16/9,.1,900);private stadium:Stadium;private environment:THREE.Texture;
  private pitcher:Human;private batter:Human;private runner:Human;private catcher?:Human;private umpire?:Human;private fielders:Actor[]=[];private bases:{human:Human;base:number;pos:THREE.Vector3;stride:number}[]=[];
  private ball:THREE.Mesh;private trail:THREE.Mesh;private trailPoints:THREE.Vector3[]=[];
  private zone=new THREE.Group();private cursor=new THREE.Group();private marker:THREE.Mesh;private timing:THREE.Mesh;private aimDot:THREE.Mesh;
  /** 강한 스윙: 준비 여부, 자세 섞기 0~1, 커서 색을 바꿀 재질과 강조 표시 */
  private armed=false;private armMix=0;private cursorInk:THREE.MeshBasicMaterial[]=[];private spikes=new THREE.Group();private swoosh:THREE.Mesh;private spark=new THREE.Group();private sparkInk:THREE.MeshBasicMaterial;
  private frame=0;private last=0;clock=0;private rate=1;private disposed=false;private shake=0;private hype=0;
  /** 커서·조준점(존 좌표) */pointer={x:0,y:0};
  private plan?:LivePlan&{path:PitchPath;ms:number};private release=0;private phaseAt=0;
  private swing?:{at:number;contact:number;type:SwingType;target:Vec3};private pitch?:LivePitch;private judged=false;private batted?:Play;private nextAt=0;
  private aimAt?:{kind:number;x:number;y:number;release?:number};private look=new THREE.Vector3(0,1,-18);private runStride=0;private lastBall=new THREE.Vector3();
  pitchKind=0;
  constructor(private canvas:HTMLCanvasElement,private options:{ab:LiveAtBat;seed:string;eventId:string;night:boolean;speed:LiveSpeed;muted:boolean;onMove(move:LiveMove):void;onHud(h:LiveHud):void}){
    this.ab=options.ab;this.speed=options.speed;this.sound=new LiveSound(options.muted);
    const r=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:"high-performance"});this.renderer=r;
    r.outputColorSpace=THREE.SRGBColorSpace;r.toneMapping=THREE.ACESFilmicToneMapping;r.toneMappingExposure=options.night?1.12:1;r.shadowMap.enabled=true;r.shadowMap.type=THREE.PCFShadowMap;
    const pm=new THREE.PMREMGenerator(r),room=new RoomEnvironment();this.environment=pm.fromScene(room,.04).texture;this.scene.environment=this.environment;this.scene.environmentIntensity=.22;pm.dispose();room.dispose();
    this.scene.fog=new THREE.Fog(options.night?"#16213a":"#bcd9f2",130,430);
    this.stadium=buildStadium({night:options.night});this.scene.add(this.stadium.group);

    // 선수: 홈은 흰 유니폼, 원정은 짙은 유니폼. battingSide 0이 홈 공격
    const ab=this.ab,homeBats=ab.scene.battingSide===0;
    const white:Omit<Uniform,"number"|"name">={jersey:"#f2f1ec",trim:"#14305f",pants:"#eceae4",cap:"#14305f",socks:"#14305f"},gray:Omit<Uniform,"number"|"name">={jersey:"#8f2430",trim:"#f0e9dc",pants:"#c9ccd1",cap:"#6f1823",socks:"#6f1823"};
    const hash=(s:string)=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619);return h>>>0;};
    const make=(id:string,name:string,batting:boolean,o:Omit<HumanOptions,"uniform">,number?:number)=>{const h=hash(id),human=new Human({skin:skins[h%skins.length],scale:.98+(h%9)*.007,...o,uniform:{...(batting===homeBats?white:gray),number:number??1+h%68,name}});this.scene.add(human.root);return human;};
    const flap=ab.bats==="R"?"L" as const:"R" as const;
    this.pitcher=make(ab.pitcherId,ab.pitcherName,false,{head:"cap",glove:ab.throws==="R"?"L":"R"},ab.pitcherNumber);this.pitcher.root.position.set(0,MOUND_HEIGHT+.03,MOUND_Z);
    this.batter=make(ab.batterId,ab.batterName,true,{head:"helmet",bat:true,flap},ab.batterNumber);
    this.runner=make(ab.batterId,ab.batterName,true,{head:"helmet",flap},ab.batterNumber);this.runner.root.visible=false;
    this.catcher=make("catcher"+ab.pitcherId,"",false,{head:"mask",glove:"L",gear:"catcher"});this.catcher.root.position.set(0,0,1.5);this.catcher.root.rotation.y=Math.PI;
    this.umpire=new Human({uniform:{jersey:"#20252e",trim:"#2e3542",pants:"#4b515b",cap:"#17181c",socks:"#17181c",number:7,name:""},head:"mask",gear:"umpire"});this.umpire.root.position.set(ab.bats==="R"?.34:-.34,0,2.45);this.umpire.root.rotation.y=Math.PI;this.scene.add(this.umpire.root);
    for(const name of FIELDERS){if(name==="투수"||name==="포수")continue;const [x,z]=fielderHome[name],home=new THREE.Vector3(x,0,z);this.fielders.push({human:make(name+ab.pitcherId,"",false,{head:"cap",glove:"L"}),name,home,pos:home.clone(),yaw:Math.atan2(-x,-z),stride:0});}
    ab.scene.bases.forEach((name,i)=>{if(!name)return;this.bases.push({human:make(name+i,name,true,{head:"helmet",flap}),base:i,pos:new THREE.Vector3(),stride:0});});
    const catching=ab.mode==="pitching";this.catcher.root.visible=catching;this.umpire.root.visible=catching;

    this.ball=new THREE.Mesh(new THREE.SphereGeometry(.037,18,14),new THREE.MeshStandardMaterial({color:"#ffffff",roughness:.45,emissive:"#8a8f98",emissiveIntensity:.55}));this.ball.castShadow=true;this.scene.add(this.ball);
    // 궤적: 카메라를 향하는 얇은 띠(점 30개 × 양쪽)
    const tg=new THREE.BufferGeometry(),strip:number[]=[];for(let i=0;i<29;i++)strip.push(i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2);tg.setIndex(strip);tg.setAttribute("position",new THREE.BufferAttribute(new Float32Array(180),3));tg.setAttribute("color",new THREE.BufferAttribute(new Float32Array(180),3));this.trail=new THREE.Mesh(tg,new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,side:THREE.DoubleSide,fog:false}));this.trail.frustumCulled=false;this.scene.add(this.trail);

    // 스트라이크존과 커서: 언제나 선수 위에 그린다
    const flat=(color:string,opacity:number)=>new THREE.MeshBasicMaterial({color,transparent:true,opacity,depthTest:false,depthWrite:false,side:THREE.DoubleSide,toneMapped:false,fog:false});
    const edge=ab.mode==="pitching"?.013:.008,line=flat("#ffffff",.85),thin=flat("#ffffff",.2),hw=ZONE.halfWidth,hh=ZONE.halfHeight,bar=(w:number,h:number,x:number,y:number,m:THREE.Material)=>{const o=new THREE.Mesh(new THREE.PlaneGeometry(w,h),m);o.position.set(x,ZONE.centerY+y,0);o.renderOrder=10;this.zone.add(o);};
    for(const s of [-1,1]){bar(edge,hh*2+edge,s*hw,0,line);bar(hw*2+edge,edge,0,s*hh,line);bar(.004,hh*2,s*hw/3,0,thin);bar(hw*2,.004,0,s*hh/3,thin);}this.scene.add(this.zone);
    const ringOf=(inner:number,m:THREE.Material,order:number)=>{const o=new THREE.Mesh(new THREE.RingGeometry(inner,1,56),m);o.renderOrder=order;return o;};
    const ringInk=flat("#ffd34d",.95),discInk=flat("#ffd34d",.13);this.cursorInk=[ringInk,discInk];this.cursor.add(ringOf(.9,ringInk,13));const disc=new THREE.Mesh(new THREE.CircleGeometry(1,48),discInk);disc.renderOrder=12;this.cursor.add(disc);const sweet=new THREE.Mesh(new THREE.CircleGeometry(.12,24),flat("#fff2c4",.95));sweet.renderOrder=13;this.cursor.add(sweet);this.scene.add(this.cursor);
    for(let i=0;i<4;i++){const o=new THREE.Mesh(new THREE.CircleGeometry(.24,3),ringInk),a=i*Math.PI/2;o.position.set(Math.cos(a)*1.24,Math.sin(a)*1.24,0);o.rotation.z=a+Math.PI;o.renderOrder=13;this.spikes.add(o);}this.spikes.visible=false;this.cursor.add(this.spikes);
    // 배트가 지나간 자리(띠)와 맞는 순간의 불꽃
    const sg=new THREE.BufferGeometry(),face:number[]=[];for(let i=0;i<SWOOSH-1;i++)face.push(i*2,i*2+1,i*2+2,i*2+1,i*2+3,i*2+2);sg.setIndex(face);sg.setAttribute("position",new THREE.BufferAttribute(new Float32Array(SWOOSH*6),3));sg.setAttribute("color",new THREE.BufferAttribute(new Float32Array(SWOOSH*8),4));
    const glow={transparent:true,depthWrite:false,side:THREE.DoubleSide,fog:false,toneMapped:false} as const;this.swoosh=new THREE.Mesh(sg,new THREE.MeshBasicMaterial({vertexColors:true,...glow}));this.swoosh.frustumCulled=false;this.swoosh.visible=false;this.scene.add(this.swoosh);
    this.sparkInk=new THREE.MeshBasicMaterial({color:"#ffffff",...glow});for(let i=0;i<10;i++){const o=new THREE.Mesh(new THREE.CircleGeometry(.5,3),this.sparkInk),a=i/10*Math.PI*2+(i%2)*.16,l=i%2?.62:1;o.scale.set(l,.09,1);o.position.set(Math.cos(a)*l*.55,Math.sin(a)*l*.55,0);o.rotation.z=a;this.spark.add(o);}this.spark.add(new THREE.Mesh(new THREE.CircleGeometry(.24,28),this.sparkInk));this.spark.visible=false;this.scene.add(this.spark);
    this.marker=ringOf(.8,flat("#ff6a55",.95),12);this.timing=ringOf(.93,flat("#ffffff",.85),12);this.aimDot=ringOf(.72,flat("#ffd34d",.95),13);this.scene.add(this.marker,this.timing,this.aimDot);
    this.resize();this.resetActors();this.boardText();this.look.copy(this.cameraTarget().look);this.applyCamera(1);
    this.frame=requestAnimationFrame(this.tick);
  }
  // ---- 바깥에서 부르는 조작 ----
  start(){if(this.phase!=="intro")return;this.sound.start();if(this.ab.mode==="batting")this.beginPitch(.5);else this.enter("select");}
  setSpeed(s:LiveSpeed){this.speed=s;}
  setPaused(p:boolean){this.paused=p;}
  /** 저장된 상태와 화면이 어긋나면(잠금 등으로 반영되지 않은 공) 저장된 쪽을 따른다 */
  sync(ab:LiveAtBat){if(this.phase!=="play"&&this.phase!=="windup"&&this.phase!=="flight"&&ab!==this.ab)this.ab=ab;}
  /** 화면 좌표를 존 좌표로 바꿔 커서를 옮긴다 */
  movePointer(clientX:number,clientY:number){
    const b=this.canvas.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((clientX-b.left)/b.width*2-1,1-(clientY-b.top)/b.height*2),this.camera);
    const p=ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0,0,1),0),new THREE.Vector3());if(!p)return;const z=worldToZone(p.x,p.y);
    this.pointer={x:THREE.MathUtils.clamp(z.x,-2.4,2.4),y:THREE.MathUtils.clamp(z.y,-2.4,2.4)};
  }
  nudge(dx:number,dy:number){this.pointer={x:THREE.MathUtils.clamp(this.pointer.x+dx,-2.4,2.4),y:THREE.MathUtils.clamp(this.pointer.y+dy,-2.4,2.4)};}
  /** 강한 스윙 키: 공이 오기 전이면 준비를 켜고 끄고, 오는 중이면 바로 휘두른다 */
  powerKey(){
    if(this.paused||this.ab.mode!=="batting")return;
    if(this.phase==="ready"||this.phase==="windup"){this.armed=!this.armed;this.sound.charge(this.armed);this.hud();}
    else this.press("power");
  }
  /** 누르기: 타격이면 스윙, 투구면 조준 → 릴리스 */
  press(type:SwingType="normal"){
    if(this.paused)return;
    const now=this.clock+Math.min(.05,Math.max(0,(performance.now()-this.last)/1000))*this.rate;
    if(this.ab.mode==="batting"){
      if(this.phase!=="flight"||this.swing||this.judged||!this.plan)return;
      const arrive=this.release+this.plan.ms/1000,contact=now+SWING_LEAD;if(now<this.release+.05||contact>arrive+.2)return;
      const {x,y}=this.pointer,w=zoneToWorld(THREE.MathUtils.clamp(x,-1.8,1.8),THREE.MathUtils.clamp(y,-1.7,1.6));
      if(this.armed)type="power";this.swing={at:now,contact,type,target:w};this.sound.swing(type==="power");if(type==="power"){this.armed=true;this.hud();}
      this.judge({swing:true,type,timing:Math.round((contact-arrive)*1000),x:+x.toFixed(3),y:+y.toFixed(3)});
    }else if(this.phase==="select"){
      this.aimAt={kind:this.pitchKind,x:+this.pointer.x.toFixed(3),y:+this.pointer.y.toFixed(3)};this.release=this.clock+RELEASE_LEAD;this.pitch=undefined;this.judged=false;this.swing=undefined;this.enter("windup");
    }else if(this.phase==="windup"&&this.aimAt&&this.aimAt.release===undefined){
      const off=(now-(this.release-METER_LEAD))/METER_SPAN;if(off<-3.2)return;this.aimAt.release=THREE.MathUtils.clamp(off,-1,1);
    }else if(this.phase==="play"&&this.batted)this.rate=3;
  }
  /** 재생을 빨리 넘긴다 */
  skip(){if(this.phase==="play")this.rate=4;}
  resize(){
    const w=this.canvas.clientWidth||960,h=this.canvas.clientHeight||540;this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.75)*this.quality);this.renderer.setSize(w,h,false);this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
  }
  dispose(){
    this.disposed=true;cancelAnimationFrame(this.frame);this.sound.dispose();this.stadium.dispose();for(const h of this.humans())h.dispose();
    this.scene.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry&&!m.geometry.userData.shared)m.geometry.dispose();const mat=m.material;if(mat)for(const x of Array.isArray(mat)?mat:[mat])x.dispose();});
    disposeHumanGeometry();this.environment.dispose();this.renderer.dispose();
  }
  private humans(){return [this.pitcher,this.batter,this.runner,this.catcher,this.umpire,...this.fielders.map(f=>f.human),...this.bases.map(b=>b.human)].filter((h):h is Human=>!!h);}

  // ---- 진행 ----
  private hud(extra:Partial<LiveHud>={}){this.options.onHud({phase:this.phase,ab:this.ab,power:this.armed,...extra});}
  private enter(phase:LivePhase,extra:Partial<LiveHud>={}){this.phase=phase;this.phaseAt=this.clock;this.hud(extra);}
  private boardText(message=""){const s=this.ab.scene;this.stadium.setBoard({home:s.score[0],away:s.score[1],inning:`${s.inning}회${s.battingSide===1?"초":"말"}`,balls:this.ab.balls,strikes:this.ab.strikes,outs:s.outs,message});}
  private beginPitch(delay:number){this.resetActors();this.armed=false;this.swing=undefined;this.pitch=undefined;this.batted=undefined;this.judged=false;this.rate=1;this.hype=.0;this.plan=undefined;this.nextAt=this.clock+delay;this.enter("ready");}
  private flightPlan(plan:LivePlan,scale:number){return {...plan,path:pitchPath(plan.name,this.ab.throws,plan.x,plan.y),ms:realFlightMs(plan.kmh)*scale};}
  /** 한 공을 판정하고 바로 저장한다(재생 중에 새로고침해도 결과가 바뀌지 않는다) */
  private judge(move:LiveMove){
    this.judged=true;const next=playLiveMove(this.ab,this.options.seed,this.options.eventId,move);this.pitch=next.pitches[next.pitches.length-1];this.options.onMove(move);this.pending=next;
  }
  private pending?:LiveAtBat;
  /** 화면에 판정이 나오는 순간 볼카운트를 갱신한다 */
  private settle(){
    const next=this.pending;if(!next||!this.pitch)return;this.pending=undefined;const p=this.pitch,mine=this.ab.mode==="batting",kind=next.result?.kind;this.ab=next;
    const text=kind?liveResultLabels[kind]:liveCallLabels[p.call],helps=kind?!["SO","out"].includes(kind):p.call==="ball",tone=p.call==="foul"&&!kind?"plain":helps===mine?"good":"bad";
    this.boardText(kind?`${text}!`:text);this.hud({call:{text:p.call==="foul"&&!kind?"파울":text,tone},pitch:p,detail:mine?this.swingDetail(p):undefined});
  }
  private swingDetail(p:LivePitch){
    if(!p.swing)return undefined;const t=p.swing.timing,reach=batReach(this.ab.ability,p.swing.type),v=-(p.y-p.swing.y)*ZONE.halfHeight/reach.ry;
    const time=Math.abs(t)<=18?"타이밍 정확":t<0?`${-t}ms 빠름`:`${t}ms 늦음`,place=Math.abs(v)<=.35?"정중앙":v>0?"배트가 공 아래":"배트가 공 위";
    return `${p.swing.type==="power"?"강한 스윙 · ":""}${time} · ${place}${p.batted&&p.call==="inplay"?` · 타구 ${Math.round(p.batted.ev)}km/h, 발사각 ${Math.round(p.batted.la)}°`:""}`;
  }
  private launch(at:number){
    const p=this.pitch!;const play=livePlay(this.ab,p.batted!),n={HR:4,"3B":3,"2B":2,"1B":1,out:0,foul:0}[play.kind],land=play.flight.landing.t;
    const arrive=n===4?land+3.4:n===3?play.runner.third+.9:n===2?play.runner.second+.9:n===1?Math.max(play.runner.first+.7,(play.fieldedAt??0)+1.2):play.caught?(play.fieldedAt??0)+1.3:(play.throwAt??0)+1;
    this.batted={play,start:at,from:this.ball.position.clone(),landed:false,fielded:false,end:at+(play.kind==="foul"?Math.min(2.4,land+.4):arrive),wide:at+(play.kind==="foul"?.32:.26)};
    const q=THREE.MathUtils.clamp((p.batted!.ev-80)/85,0,1);const strong=this.swing?.type==="power";this.sound.bat(strong?Math.min(1,q+.25):q);this.shake=(.03+.05*q)*(strong?2:1);this.trailPoints=[];
    if(play.kind==="HR"){this.hype=1;this.sound.cheer(1,land+2);}else if(play.kind!=="foul"){this.hype=.35+.4*q;this.sound.cheer(.3+.4*q,1.8);}
    if(play.kind==="foul")this.settle();
    this.enterQuiet("play");
  }
  private enterQuiet(phase:LivePhase){this.phase=phase;this.phaseAt=this.clock;}
  private advance(){
    const t=this.clock,batting=this.ab.mode==="batting";
    if(this.phase==="ready"&&t>=this.nextAt){this.plan=this.flightPlan(liveNextPitch(this.ab,this.options.seed,this.options.eventId),flightScale[this.speed]);this.release=t+RELEASE_LEAD;this.enter("windup");}
    if(this.phase==="windup"&&t>=this.release){
      if(!batting&&this.aimAt){
        this.judge({pitch:this.aimAt.kind,x:this.aimAt.x,y:this.aimAt.y,release:+(this.aimAt.release??1).toFixed(3)});
        const p=this.pitch!;this.plan=this.flightPlan({type:p.type,name:p.name,kmh:p.kmh,x:p.x,y:p.y},PITCHING_SCALE);
        if(p.swing){const contact=this.release+this.plan.ms/1000+p.swing.timing/1000;this.swing={at:contact-SWING_LEAD,contact,type:p.swing.type,target:zoneToWorld(THREE.MathUtils.clamp(p.swing.x,-1.8,1.8),THREE.MathUtils.clamp(p.swing.y,-1.7,1.6))};}
      }
      this.enter("flight");
    }
    if(this.phase==="flight"&&this.plan){
      const arrive=this.release+this.plan.ms/1000;
      if(batting&&!this.judged&&t>arrive+TAKE_AFTER)this.judge({swing:false});
      const hit=this.pitch&&(this.pitch.call==="foul"||this.pitch.call==="inplay");
      if(hit&&this.swing&&t>=this.swing.contact)this.launch(this.swing.contact);
      else if(this.judged&&!hit&&t>=Math.max(arrive+.07,(this.swing?.contact??0)+.03)){this.sound.mitt();if(this.pitch!.call!=="ball")this.sound.cheer(.22,.8);this.settle();this.enterQuiet("play");this.nextAt=t+(this.ab.result?1.7:1.5);}
    }
    if(this.phase==="play"){
      const b=this.batted;
      if(b){
        const s=t-b.start,p=b.play,when=p.kind==="HR"?p.flight.landing.t:p.kind==="out"?p.caught?p.fieldedAt!:p.throwAt!:p.kind==="foul"?0:p.kind==="1B"?p.runner.first:p.kind==="2B"?p.runner.second:p.runner.third;
        if(this.pending&&s>=when)this.settle();
        if(!b.fielded&&p.fieldedAt!==undefined&&s>=p.fieldedAt){b.fielded=true;this.sound.mitt();}
      }
      if(t>=(b?b.end:this.nextAt)){
        this.settle();
        if(this.ab.result){this.rate=1;this.enter("done",{pitch:this.pitch});}
        else if(batting)this.beginPitch(.55);else{this.resetActors();this.batted=undefined;this.swing=undefined;this.plan=undefined;this.aimAt=undefined;this.pitch=undefined;this.rate=1;this.hype=0;this.enter("select");}
      }
    }
  }
  private resetActors(){
    this.trailPoints=[];this.runner.root.visible=false;this.batter.root.visible=true;
    for(const f of this.fielders){f.pos.copy(f.home);f.yaw=Math.atan2(-f.home.x,-f.home.z);f.stride=0;}
    for(const b of this.bases){const p=BASES[b.base],n=BASES[b.base+1];b.pos.set(p[0]+(n[0]-p[0])*.11,0,p[2]+(n[2]-p[2])*.11);b.stride=0;}
  }

  // ---- 매 프레임 ----
  /** 화면 해상도 배율. 프레임이 계속 늦으면 단계적으로 낮춘다 */
  private quality=1;private slow=0;
  private adapt(ms:number){
    if(ms>200||document.hidden)return;this.slow=ms>24?this.slow+1:Math.max(0,this.slow-.5);
    if(this.slow>45&&this.quality>.55){this.quality=Math.max(.55,this.quality*.8);this.slow=0;this.resize();}
  }
  private tick=(now:number)=>{
    if(this.disposed)return;this.frame=requestAnimationFrame(this.tick);
    if(this.last)this.adapt(now-this.last);const dt=this.last?Math.min(.05,(now-this.last)/1000):0;this.last=now;if(this.paused){this.renderer.render(this.scene,this.camera);return;}
    this.step(dt);
  };
  /** 시간을 dt초 진행하고 그린다 */
  step(dt:number){
    // 잘 맞은 순간 아주 짧게 느려진다
    const b=this.batted,stop=b&&this.phase==="play"&&this.rate===1&&b.play.kind!=="foul"&&this.clock-b.start<.05&&(this.pitch?.batted?.ev??0)>130?.22:1;
    this.clock+=dt*this.rate*stop;this.advance();this.animate(dt*this.rate*stop);this.applyCamera(dt);
    this.stadium.update(this.clock,this.hype,this.camera);this.renderer.render(this.scene,this.camera);
  }
  private animate(dt:number){
    const t=this.clock,batting=this.ab.mode==="batting",rel=t-this.release,arrive=this.plan?this.release+this.plan.ms/1000:Infinity,active=this.phase==="windup"||this.phase==="flight"||this.phase==="play";
    const throwing=(p:Pose)=>this.ab.throws==="R"?p:mirrorPose(p),hitting=(p:Pose)=>this.ab.bats==="R"?p:mirrorPose(p);
    // 투수
    const breath=Math.sin(t*2)*.006,set=pitchKeys[0][1];let pose=active?samplePose(pitchKeys,rel):{...set,pelvis:[set.pelvis[0],set.pelvis[1]+breath,set.pelvis[2]] as V3};
    if(!active&&this.release&&t-this.phaseAt<.45&&this.ab.pitches.length)pose=blendPose(pitchKeys[pitchKeys.length-1][1],set,ease((t-this.phaseAt)/.45));
    this.pitcher.setPose(throwing(pose));this.pitcher.root.updateMatrixWorld(true);
    // 타자
    const sway=.5+.5*Math.sin(t*2.6),stance=blendPose(stancePose,stanceSway,sway),target:Vec3=this.swing?this.ab.bats==="R"?this.swing.target:[-this.swing.target[0],this.swing.target[1],0]:[0,.8,0];let bp=stance;
    const strong=this.swing?this.swing.type==="power":this.armed;this.armMix=THREE.MathUtils.clamp(this.armMix+(strong?dt:-dt)*6,0,1);if(this.armMix>0)bp=blendPose(stance,powerStance,ease(this.armMix));const rest=bp,wound=this.armMix>0?blendPose(loadPose,powerLoad,ease(this.armMix)):loadPose;
    if(this.phase==="windup"||this.phase==="flight"||this.phase==="play"){
      const load=this.plan||!batting?ease((rel+.12)/.42):0;bp=blendPose(rest,wound,load);
      if(this.swing&&t>=this.swing.at){const s=t-this.swing.contact,clip=samplePose(swingKeys(target,strong),s);bp=blendPose(bp,clip,ease((t-this.swing.at)/.05));}
      else if(t>arrive+.12)bp=blendPose(wound,rest,ease((t-arrive-.12)/.5));
    }
    this.batter.setPose(hitting(bp));this.effects(t,target,strong,hitting);
    // 포수와 심판
    if(this.catcher?.root.visible){
      const aim=this.aimAt??(batting?undefined:{x:this.pointer.x,y:this.pointer.y}),aimW=aim?zoneToWorld(THREE.MathUtils.clamp(aim.x,-1.6,1.6),THREE.MathUtils.clamp(aim.y,-1.5,1.5)):[0,.6,0] as Vec3,end=this.plan&&this.phase!=="windup"?this.plan.path.end:aimW,k=this.plan&&this.phase!=="windup"?ease((t-this.release)/(this.plan.ms/1000)*1.3-.2):0;
      const gx=aimW[0]+(end[0]-aimW[0])*k,gy=aimW[1]+(end[1]-aimW[1])*k;this.catcher.root.position.x=THREE.MathUtils.clamp(gx*.55,-.5,.5);
      this.catcher.setPose(crouchPose([-(gx-this.catcher.root.position.x),THREE.MathUtils.clamp(gy-.06,.16,1.5),.62]));
      const call=this.phase==="play"&&!this.batted&&this.pitch&&this.pitch.call!=="ball";this.umpire!.setPose(call?blendPose(umpirePose,strikePose,ease((t-this.phaseAt-.15)/.25)):umpirePose);
    }
    this.animateBall(t,rel,arrive);this.animateField(t,dt);this.overlay(t,arrive);
  }
  /** 배트 궤적과 타격 불꽃. 강한 스윙은 굵은 주황색이다 */
  private effects(t:number,target:Vec3,strong:boolean,hitting:(p:Pose)=>Pose){
    const s=this.swing?t-this.swing.contact:-1,last=.16,on=!!this.swing&&s>-.09&&s<last+SWOOSH*SWOOSH_STEP&&this.batter.root.visible;this.swoosh.visible=on;
    if(on){
      const keys=swingKeys(target,strong),pos=this.swoosh.geometry.attributes.position as THREE.BufferAttribute,col=this.swoosh.geometry.attributes.color as THREE.BufferAttribute,p=new THREE.Vector3(),d=new THREE.Vector3(),ink=strong?[1,.2,.03]:[.92,.95,1];
      for(let i=0;i<SWOOSH;i++){
        const at=THREE.MathUtils.clamp(s-i*SWOOSH_STEP,-.09,last),pose=hitting(samplePose(keys,at)),f=s-i*SWOOSH_STEP>last?0:(1-i/(SWOOSH-1))**1.4*(strong?.85:.3);d.set(...pose.bat!).normalize();
        p.set(...pose.grip!).addScaledVector(d,strong?.3:.62);this.batter.root.localToWorld(p);pos.setXYZ(i*2,p.x,p.y,p.z);p.set(...pose.grip!).addScaledVector(d,strong?.9:.86);this.batter.root.localToWorld(p);pos.setXYZ(i*2+1,p.x,p.y,p.z);
        col.setXYZW(i*2,ink[0],ink[1],ink[2],f*.1);col.setXYZW(i*2+1,ink[0],ink[1],ink[2],f);
      }pos.needsUpdate=true;col.needsUpdate=true;
    }
    const b=this.batted,age=b?t-b.start:1,life=strong?.26:.13;this.spark.visible=!!b&&age<life;
    if(b&&age<life){const k=age/life;this.spark.position.copy(b.from);this.spark.quaternion.copy(this.camera.quaternion);this.spark.scale.setScalar((strong?.5:.2)*(.45+.75*Math.sqrt(k)));this.sparkInk.color.set(strong?"#ff9a2e":"#ffffff");this.sparkInk.opacity=(strong?.95:.7)*(1-k);}
  }
  private animateBall(t:number,rel:number,arrive:number){
    const side=this.ab.throws,b=this.ball,play=this.batted;b.visible=true;
    if(play){
      const s=t-play.start,p=play.play,pts=p.flight.points;
      if(p.fieldedAt!==undefined&&p.fielder&&s>=p.fieldedAt){
        const f=this.actor(p.fielder),hand=new THREE.Vector3();
        if(p.throwAt!==undefined&&!p.caught){
          const release=p.fieldedAt+this.throwDelay(p),base=v3(BASES[p.throwTo!]);base.y=1.2;
          if(s<release)f?.human.handWorld(s<p.fieldedAt+.3?"L":"R",hand);
          else{const from=f?f.pos.clone().setY(1.7):v3(p.fieldedPoint!),k=Math.min(1,(s-release)/Math.max(.1,p.throwAt-release));hand.lerpVectors(from,base,k);hand.y+=Math.sin(Math.PI*k)*from.distanceTo(base)*.045;}
        }else if(f)f.human.handWorld("L",hand);else hand.set(...p.fieldedPoint!);
        if(!f&&s<(p.throwAt??0)&&p.throwAt===undefined)hand.set(...p.fieldedPoint!);
        b.position.copy(hand);
      }else{
        const i=Math.min(pts.length-1,s*60),a=pts[Math.floor(i)].p,c=pts[Math.min(pts.length-1,Math.floor(i)+1)].p,k=i-Math.floor(i),blend=Math.max(0,1-s/.18);
        b.position.set(a[0]+(c[0]-a[0])*k,a[1]+(c[1]-a[1])*k,a[2]+(c[2]-a[2])*k);
        const first=pts[0].p;b.position.add(new THREE.Vector3(play.from.x-first[0],play.from.y-first[1],play.from.z-first[2]).multiplyScalar(blend));
      }
    }else if(this.plan&&rel>=0){
      const s=rel/(this.plan.ms/1000),p=pitchPosition(this.plan.path,Math.min(s,1.09));
      // 릴리스 직후에는 손 위치에서 궤적으로 이어 붙인다
      const from=this.pitcher.handWorld(side,new THREE.Vector3()),k=Math.min(1,s/.08);if(s<.08&&!this.handAt)this.handAt=from.clone();b.position.set(...p);if(this.handAt&&k<1)b.position.lerpVectors(this.handAt,b.position,k);
      if(k>=1)this.handAt=undefined;
      if(s>1.085){if(this.catcher?.root.visible)this.catcher.handWorld("L",b.position);else b.visible=t<arrive+.09;}
    }else{this.handAt=undefined;this.pitcher.handWorld(side,b.position);}
    const d=this.camera.position.distanceTo(b.position),min=d*Math.tan(this.camera.fov*Math.PI/360)*(play?.0095:.0056);b.scale.setScalar(Math.max(1,min/.037));b.rotation.x+=.4;
    // 궤적
    const flying=!!play&&!play.fielded||!!this.plan&&rel>.02&&this.phase==="flight";
    if(flying)this.trailPoints.unshift(b.position.clone());else if(this.trailPoints.length)this.trailPoints.pop();
    if(this.trailPoints.length>30)this.trailPoints.length=30;
    const pos=this.trail.geometry.attributes.position as THREE.BufferAttribute,col=this.trail.geometry.attributes.color as THREE.BufferAttribute,n=this.trailPoints.length;
    const view=new THREE.Vector3(),along=new THREE.Vector3(),wide=new THREE.Vector3(),unit=Math.tan(this.camera.fov*Math.PI/360),hot=!!play&&this.swing?.type==="power";
    for(let i=0;i<30;i++){
      const p=this.trailPoints[Math.min(i,n-1)]??b.position,next=this.trailPoints[Math.min(i+1,n-1)]??p,prev=this.trailPoints[Math.max(0,Math.min(i-1,n-1))]??p,f=n>2?Math.max(0,1-i/(n-1)):0;
      view.subVectors(this.camera.position,p);along.subVectors(prev,next);wide.crossVectors(view,along);const w=wide.lengthSq()>1e-9?view.length()*unit*(play?hot?.0125:.0075:.0042)*f:0;wide.normalize().multiplyScalar(w);
      pos.setXYZ(i*2,p.x+wide.x,p.y+wide.y,p.z+wide.z);pos.setXYZ(i*2+1,p.x-wide.x,p.y-wide.y,p.z-wide.z);const c=f*(hot?.9:.5),g=hot?.42:.93,u=hot?.1:.72;col.setXYZ(i*2,c,c*g,c*u);col.setXYZ(i*2+1,c,c*g,c*u);
    }pos.needsUpdate=true;col.needsUpdate=true;
    this.lastBall.copy(b.position);
  }
  private handAt?:THREE.Vector3;
  private actor(name:FielderName){return this.fielders.find(f=>f.name===name);}
  private throwDelay(p:LivePlay){return ["좌익수","중견수","우익수"].includes(p.fielder!)?.95:.72;}
  private animateField(t:number,dt:number){
    const play=this.batted,s=play?t-play.start:0,p=play?.play;
    for(const f of this.fielders){
      let goal=f.home,arrive=0;const main=p&&p.fielder===f.name&&p.fieldedPoint;
      if(p&&p.kind!=="foul"||main){
        const land=v3(p!.fieldedPoint??p!.flight.points[p!.flight.points.length-1].p).setY(0);
        if(main){const toHome=new THREE.Vector3().subVectors(land,f.home).normalize();goal=land.clone().addScaledVector(toHome,-.38);arrive=p!.fieldedAt!;}
        else if(f.name==="1루수"&&p!.kind!=="HR")goal=v3(BASES[0]).add(new THREE.Vector3(-.5,0,-.6));
        else if((f.name==="유격수"||f.name==="2루수")&&p!.kind!=="HR"&&(f.name==="유격수")===(p!.flight.landing.angle>0))goal=v3(BASES[1]).add(new THREE.Vector3(.2,0,-.5));
        else goal=f.home.clone().lerp(land,p!.kind==="HR"?.45:.3);
      }
      const before=f.pos.clone();
      if(play){
        if(arrive&&s<=arrive){const start=.22,k=ease((s-start)/Math.max(.05,arrive-start)*.96+.02*(s>start?1:0));f.pos.lerpVectors(f.home,goal,s<start?0:Math.min(1,k));}
        else if(arrive)f.pos.copy(goal);
        else if(s>.35){const d=goal.clone().sub(f.pos),l=d.length(),max=5.8*dt;if(l>.05)f.pos.addScaledVector(d,Math.min(1,max/l));}
      }
      const moved=f.pos.distanceTo(before),speed=dt>0?moved/dt:0;f.stride+=moved*2.55;
      const toBall=Math.atan2(this.lastBall.x-f.pos.x,this.lastBall.z-f.pos.z);let yaw=speed>.8?Math.atan2(f.pos.x-before.x,f.pos.z-before.z):play?toBall:f.yaw;
      let pose:Pose=speed>.8?runPose(f.stride,Math.min(1,speed/6.5)):this.phase==="windup"||this.phase==="flight"?blendPose(standPose,readyPose,ease((t-this.release+1)/.8)):play?standPose:blendPose(standPose,readyPose,.55);
      if(main&&p){
        const since=s-p.fieldedAt!;
        if(since>-.4){const reach:V3=[.1,THREE.MathUtils.clamp(p.fieldedPoint![1],.14,2.15),.42];yaw=since<0?Math.atan2(goal.x-f.home.x,goal.z-f.home.z):toBall;if(since<.02)f.yaw=yaw;pose=blendPose(pose,catchPose(reach),ease((since+.4)/.36));if(since>=0){yaw=f.yaw;pose=catchPose(p.caught?[.1,THREE.MathUtils.lerp(reach[1],1.25,ease(since/.4)),.4]:[.05,THREE.MathUtils.lerp(reach[1],1.1,ease(since/.3)),.34]);}}
        if(p.throwAt!==undefined&&since>.15){const b=BASES[p.throwTo!],to=Math.atan2(b[0]-f.pos.x,b[2]-f.pos.z);yaw=to;pose=blendPose(pose,samplePose(throwKeys,since-this.throwDelay(p)),ease((since-.15)/.2));}
      }
      let dy=yaw-f.yaw;dy=Math.atan2(Math.sin(dy),Math.cos(dy));f.yaw+=dy*Math.min(1,dt*12);
      f.human.root.position.set(f.pos.x,groundHeight(f.pos.x,f.pos.z),f.pos.z);f.human.root.rotation.y=f.yaw;f.human.setPose(pose);
    }
    // 타자 주자와 누상 주자
    const n=p?({HR:4,"3B":3,"2B":2,"1B":1,out:1,foul:0} as const)[p.kind]:0,running=!!p&&n>0&&s>.45&&!(p.kind==="out"&&p.caught&&s>p.fieldedAt!+.6);
    if(p&&n>0&&s>.45){
      this.batter.root.visible=false;this.runner.root.visible=true;
      const times=[0.45,p.runner.first,p.runner.second,p.runner.third,p.runner.third+(p.runner.third-p.runner.second)],box=new THREE.Vector3(this.ab.bats==="R"?-.7:.7,0,-.1),path=[box,...BASES.map(b=>v3(b))],slow=p.kind==="HR"?1.9:1,time=.45+(s-.45)/slow;
      let i=0;while(i<n-1&&time>times[i+1])i++;const k=THREE.MathUtils.clamp((time-times[i])/(times[i+1]-times[i]),0,p.kind==="out"||n===1&&i===0?1.12:1),pos=path[i].clone().lerp(path[i+1],Math.min(k,1));if(k>1)pos.addScaledVector(path[i+1].clone().sub(path[i]),k-1);
      const before=this.runner.root.position.clone(),d=path[i+1].clone().sub(path[i]);this.runner.root.position.copy(pos);const moved=pos.distanceTo(before);if(moved<3)this.runStride+=moved*2.4;this.runner.root.rotation.y=Math.atan2(d.x,d.z);
      this.runner.setPose(running&&(moved>.001||dt===0)?runPose(this.runStride,p.kind==="HR"?.45:1):standPose);
    }
    for(const b of this.bases){
      const adv=p&&p.kind!=="out"&&p.kind!=="foul"?Math.min(3-b.base,n):0;let moved=0;
      if(adv&&s>.5){const path=BASES.slice(b.base,b.base+adv+1).map(x=>v3(x)),goal=path[path.length-1],leg=path.slice(1).find(q=>q.distanceTo(path[0])>b.pos.distanceTo(path[0])+.6)??goal,d=leg.clone().sub(b.pos),l=d.length();if(l>.15){moved=Math.min(l,7.1*dt);b.pos.addScaledVector(d,moved/l);b.human.root.rotation.y=Math.atan2(d.x,d.z);}}
      else b.human.root.rotation.y=Math.atan2(-b.pos.x,-b.pos.z);
      b.stride+=moved*2.4;b.human.root.position.copy(b.pos);b.human.setPose(moved>.001?runPose(b.stride,1):readyPose);
    }
  }
  private overlay(t:number,arrive:number){
    const batting=this.ab.mode==="batting",live=this.phase!=="play"&&this.phase!=="done"&&this.phase!=="intro",hold=this.phase==="play"&&!this.batted;
    this.zone.visible=live||hold;this.cursor.visible=batting&&(live||hold);
    const {rx,ry}=batReach(this.ab.ability,this.armed?"power":this.swing?.type??"normal"),at=this.swing&&batting&&this.pitch?.swing?this.pitch.swing:this.pointer,c=zoneToWorld(at.x,at.y);this.cursor.position.set(c[0],c[1],.01);this.cursor.scale.set(rx,ry,1);
    const color=this.armed?"#ff4326":"#ffd34d";for(const m of this.cursorInk)m.color.set(color);this.cursorInk[1].opacity=this.armed?.26+.12*Math.sin(t*11):.13;this.spikes.visible=this.armed;
    this.marker.visible=false;this.timing.visible=false;this.aimDot.visible=false;
    if(batting&&this.plan&&this.phase==="flight"&&this.speed!=="hard"){
      // 쉬움은 바로, 보통은 절반쯤 왔을 때 들어올 곳을 보여 준다
      const s=(t-this.release)/(this.plan.ms/1000),from=this.speed==="easy"?.12:.46;
      if(s>from&&s<1.1){const e=this.plan.path.end;this.marker.visible=true;this.marker.position.set(e[0],e[1],.005);this.marker.scale.setScalar(.045);this.timing.visible=true;this.timing.position.copy(this.marker.position);this.timing.scale.setScalar(.045+Math.max(0,1-s)*.42);}
    }
    if(hold&&this.pitch){const e=zoneToWorld(this.pitch.x,this.pitch.y);this.marker.visible=true;this.marker.position.set(e[0],e[1],.005);this.marker.scale.setScalar(.042);}
    if(!batting&&live){
      const a=this.aimAt??this.pointer,w=zoneToWorld(a.x,a.y);this.aimDot.visible=true;this.aimDot.position.set(w[0],w[1],.01);
      this.aimDot.scale.setScalar(.03+liveScatter(this.ab.ability.control)*ZONE.halfWidth*.55);
      if(this.phase==="windup"&&this.aimAt){const off=this.aimAt.release!==undefined?this.aimAt.release*METER_SPAN:t-(this.release-METER_LEAD),base=this.aimDot.scale.x;this.timing.visible=t<this.release;this.timing.position.copy(this.aimDot.position);this.timing.scale.setScalar(Math.max(.004,base*(1-off*(off<0?3.4:2.6))));}
    }
    void arrive;
  }
  // ---- 카메라 ----
  private cameraTarget():{pos:THREE.Vector3;look:THREE.Vector3;fov:number;snap:number;shot?:string}{
    const b=this.batted,batting=this.ab.mode==="batting",narrow=Math.max(1,1.35/this.camera.aspect);
    if(b&&b.play.kind==="HR"&&this.clock>b.start+b.play.flight.landing.t+.7){
      // 홈런: 공이 넘어간 뒤 베이스를 도는 타자를 비춘다
      const p=this.runner.root.position,d=new THREE.Vector3(Math.sin(this.runner.root.rotation.y),0,Math.cos(this.runner.root.rotation.y));
      return {pos:p.clone().addScaledVector(d,6.2).add(new THREE.Vector3(1.6,1.75,1.2)),look:p.clone().setY(1.15),fov:30*narrow,snap:6,shot:"runner"};
    }
    if(b&&this.clock>=b.wide&&this.phase!=="ready"){
      const ball=this.lastBall,d=Math.hypot(ball.x,ball.z),side=THREE.MathUtils.clamp(ball.x*.06,-5,5);
      if(b.play.kind==="foul"&&ball.z>-3)return {pos:new THREE.Vector3(0,3.4,-12),look:ball.clone(),fov:42*narrow,snap:7};
      const pos=new THREE.Vector3(side,8.5+d*.05,15);return {pos,look:ball.clone().setY(Math.max(1,ball.y*.82)),fov:THREE.MathUtils.clamp(2*Math.atan((b.play.flight.apex<5?6.4:9)/(d+15))*180/Math.PI,9,44)*narrow,snap:7};
    }
    if(batting)return {pos:new THREE.Vector3(this.ab.bats==="R"?.12:-.12,1.52,6.1),look:new THREE.Vector3(this.ab.bats==="R"?-.1:.1,1.12,-6),fov:26.5*narrow,snap:8};
    const zoom=this.phase==="select"||this.phase==="intro"?0:this.phase==="windup"?ease((this.clock-this.phaseAt)/.5):this.phase==="flight"&&this.plan?1-ease((this.clock-this.release)/(this.plan.ms/1000)*1.5-.25):0;
    const s=this.ab.throws==="R"?1:-1,pos=new THREE.Vector3(2.7*s,3.5,-38);
    // 조준할 때는 존을 크게, 던질 때는 투수까지 보이게 물러난다
    return {pos,look:new THREE.Vector3(THREE.MathUtils.lerp(0,.42*s,zoom),THREE.MathUtils.lerp(.92,1.05,zoom),THREE.MathUtils.lerp(0,-9,zoom)),fov:THREE.MathUtils.lerp(4.7,8.6,zoom)*narrow,snap:9};
  }
  private lastMode="";
  private applyCamera(dt:number){
    const c=this.cameraTarget(),mode=c.shot??(this.batted&&this.clock>=this.batted.wide?"ball":"play"),cut=mode!==this.lastMode;this.lastMode=mode;
    const k=cut?1:1-Math.exp(-dt*c.snap);this.camera.position.lerp(c.pos,cut?1:k);this.look.lerp(c.look,k);this.camera.fov+=(c.fov-this.camera.fov)*k;
    const j=this.shake;this.shake*=Math.exp(-dt*11);this.camera.lookAt(this.look.x+(Math.random()-.5)*j,this.look.y+(Math.random()-.5)*j,this.look.z);this.camera.updateProjectionMatrix();
  }
  /** 투구 모드에서 고를 수 있는 구종 */
  get repertoire(){return liveRepertoire(this.ab);}
}
