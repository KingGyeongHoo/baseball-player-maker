// 3D 선수 모델. 외부 모델 파일 없이 코드로 만든 몸통(스킨 메시)·팔다리·장비를 역운동학(IK)으로 움직인다.
// 캐릭터 좌표: +z가 정면, +y가 위, 오른손이 -x 쪽.
import * as THREE from "three";

export type V3=[number,number,number];
/** 한 순간의 자세. 손·발은 목표 위치만 정하고 팔꿈치·무릎은 IK로 푼다 */
export type Pose={
  pelvis:V3;/** 골반 회전(도): 앞으로 숙임, 좌우 돌림, 옆 기울임 */hip:V3;/** 골반 기준 가슴 회전(도) */chest:V3;
  /** 머리가 보는 방향(도, 캐릭터 기준): 숙임, 돌림 */head:[number,number];
  footL:V3;footR:V3;/** 발끝 방향(도)과 뒤꿈치 들기(도) */toeL:[number,number];toeR:[number,number];
  handL:V3;handR:V3;elbowL:V3;elbowR:V3;kneeL:V3;kneeR:V3;
  /** 배트 손잡이 끝 위치와 방향(있을 때 손은 배트를 잡는다) */
  grip?:V3;bat?:V3;
};
export type Uniform={jersey:string;trim:string;pants:string;cap:string;socks:string;number:number;name:string};
export type HumanOptions={uniform:Uniform;skin?:string;hair?:string;head:"cap"|"helmet"|"mask";glove?:"L"|"R";bat?:boolean;gear?:"catcher"|"umpire";scale?:number;/** 귀덮개 방향 */flap?:"L"|"R"};

const rad=Math.PI/180;
const THIGH=.45,SHIN=.44,UPPER=.29,FORE=.27;

// ---- 도형 ----
const cache=new Map<string,THREE.BufferGeometry>();
const once=(key:string,make:()=>THREE.BufferGeometry)=>{let g=cache.get(key);if(!g){g=make();g.userData.shared=true;cache.set(key,g);}return g;};
/** 길이 방향(+y) 단면 반지름 목록으로 만든 팔다리. 양 끝은 둥글게 닫는다 */
function limb(length:number,radii:[number,number][],segments=14){
  const pts:THREE.Vector2[]=[],first=radii[0][1],last=radii[radii.length-1][1];
  for(let i=0;i<=4;i++){const a=-Math.PI/2+i/4*Math.PI/2;pts.push(new THREE.Vector2(Math.max(.0001,Math.cos(a)*first),Math.sin(a)*first));}
  const curve=new THREE.SplineCurve(radii.map(([t,r])=>new THREE.Vector2(r,t*length)));
  for(let i=1;i<12;i++)pts.push(curve.getPoint(i/12));
  for(let i=0;i<=4;i++){const a=i/4*Math.PI/2;pts.push(new THREE.Vector2(Math.max(.0001,Math.cos(a)*last),length+Math.sin(a)*last));}
  return new THREE.LatheGeometry(pts,segments);
}
type Ring={y:number;rx:number;rz:number;z?:number;power?:number};
/** 타원 단면을 쌓아 만든 몸통. 단면이 약간 네모지면 어깨·등판이 사람답다 */
function loft(rings:Ring[],segments=28,smooth=4){
  const all:Ring[]=[];
  for(let i=0;i<rings.length-1;i++)for(let k=0;k<smooth;k++){
    const p0=rings[Math.max(0,i-1)],p1=rings[i],p2=rings[i+1],p3=rings[Math.min(rings.length-1,i+2)],t=k/smooth;
    const c=(a:number,b:number,c2:number,d:number)=>.5*(2*b+(c2-a)*t+(2*a-5*b+4*c2-d)*t*t+(3*b-a-3*c2+d)*t*t*t);
    all.push({y:c(p0.y,p1.y,p2.y,p3.y),rx:Math.max(.001,c(p0.rx,p1.rx,p2.rx,p3.rx)),rz:Math.max(.001,c(p0.rz,p1.rz,p2.rz,p3.rz)),z:c(p0.z??0,p1.z??0,p2.z??0,p3.z??0),power:p1.power});
  }
  all.push(rings[rings.length-1]);
  const pos:number[]=[],uv:number[]=[],index:number[]=[],h0=all[0].y,h1=all[all.length-1].y;
  for(const ring of all)for(let j=0;j<=segments;j++){
    // u=0.5가 정면(+z), 0/1이 등
    const a=j/segments*Math.PI*2-Math.PI,e=2/(ring.power??2.35),s=Math.sin(a),c=Math.cos(a);
    pos.push(Math.sign(s)*Math.pow(Math.abs(s),e)*ring.rx,ring.y,Math.sign(c)*Math.pow(Math.abs(c),e)*ring.rz+(ring.z??0));uv.push(j/segments,(ring.y-h0)/(h1-h0));
  }
  for(let i=0;i<all.length-1;i++)for(let j=0;j<segments;j++){const a=i*(segments+1)+j,b=a+segments+1;index.push(a,a+1,b,b,a+1,b+1);}
  const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(pos,3));g.setAttribute("uv",new THREE.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();
  // 이음매(등 가운데) 법선을 맞춘다
  const n=g.attributes.normal;for(let i=0;i<all.length;i++){const a=i*(segments+1),b=a+segments;const v=new THREE.Vector3(n.getX(a)+n.getX(b),n.getY(a)+n.getY(b),n.getZ(a)+n.getZ(b)).normalize();n.setXYZ(a,v.x,v.y,v.z);n.setXYZ(b,v.x,v.y,v.z);}
  return g;
}
const sphere=()=>once("sphere",()=>new THREE.SphereGeometry(1,22,16));

/** 등번호·이름·앞단추가 그려진 유니폼 무늬 */
function jerseyTexture(u:Uniform){
  const c=document.createElement("canvas");c.width=1024;c.height=512;const g=c.getContext("2d")!;
  g.fillStyle=u.jersey;g.fillRect(0,0,1024,512);
  // 원단 결
  g.globalAlpha=.05;for(let i=0;i<1400;i++){g.fillStyle=i%2?"#000":"#fff";g.fillRect(Math.random()*1024,Math.random()*512,2,7);}g.globalAlpha=1;
  // 앞섶 파이핑과 단추(정면 u=.5)
  g.fillStyle=u.trim;g.fillRect(500,0,4,512);g.fillRect(520,0,4,512);
  g.fillStyle="#d8d8d8";for(let y=110;y<500;y+=68){g.beginPath();g.arc(512,y,5,0,7);g.fill();}
  // 옆선
  g.globalAlpha=.9;g.fillStyle=u.trim;g.fillRect(250,190,10,330);g.fillRect(764,190,10,330);g.globalAlpha=1;
  g.textAlign="center";g.textBaseline="middle";g.fillStyle=u.trim;
  g.font="italic 900 58px Arial, sans-serif";g.fillText("LIFE",585,208);g.font="italic 900 58px Arial, sans-serif";g.fillText("BB",440,208);
  // 등(u=0과 1 양쪽 끝)에 번호와 이름을 걸쳐 그린다
  for(const x of [0,1024]){g.font="900 178px Arial, sans-serif";g.fillText(String(u.number),x,305);g.font="800 42px Arial, sans-serif";g.fillText(u.name.slice(0,8),x,172);}
  const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;t.wrapS=THREE.RepeatWrapping;return t;
}
const cloth=(color:string,rough=.86)=>new THREE.MeshStandardMaterial({color,roughness:rough,metalness:0});

type Limb={root:THREE.Vector3;mid:THREE.Vector3;end:THREE.Vector3;a:THREE.Object3D;b:THREE.Object3D};
const UP=new THREE.Vector3(0,1,0),tmp=new THREE.Vector3(),tmp2=new THREE.Vector3(),tmp3=new THREE.Vector3(),q=new THREE.Quaternion();
/** +y로 뻗은 도형을 from에서 to 방향으로 놓는다. twist 기준(앞쪽)을 함께 맞춘다 */
function aim(o:THREE.Object3D,from:THREE.Vector3,to:THREE.Vector3,front?:THREE.Vector3){
  o.position.copy(from);const y=tmp.subVectors(to,from).normalize();
  if(!front){o.quaternion.setFromUnitVectors(UP,y);return;}
  const x=tmp2.crossVectors(y,front);if(x.lengthSq()<1e-6){o.quaternion.setFromUnitVectors(UP,y);return;}
  x.normalize();const z=tmp3.crossVectors(x,y);o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x,y,z));
}
/** 두 마디 IK: root에서 target까지, 관절은 pole 방향으로 굽힌다 */
function solve(l:Limb,target:THREE.Vector3,pole:THREE.Vector3,la:number,lb:number){
  const dir=new THREE.Vector3().subVectors(target,l.root),d=Math.min(dir.length(),la+lb-.004);dir.normalize();
  const along=(la*la-lb*lb+d*d)/(2*d),h=Math.sqrt(Math.max(0,la*la-along*along));
  const side=pole.clone().addScaledVector(dir,-pole.dot(dir));if(side.lengthSq()<1e-6)side.set(0,0,1).addScaledVector(dir,-dir.z);side.normalize();
  l.mid.copy(l.root).addScaledVector(dir,along).addScaledVector(side,h);l.end.copy(l.root).addScaledVector(dir,d);
}

export class Human{
  readonly root=new THREE.Group();
  readonly batTip=new THREE.Vector3();
  private pelvis=new THREE.Bone();private spine=new THREE.Bone();private chest=new THREE.Bone();
  private neck=new THREE.Group();private bat?:THREE.Group;private hands:Record<"L"|"R",THREE.Group>;private feet:Record<"L"|"R",THREE.Group>;
  private arms:Record<"L"|"R",Limb>;private legs:Record<"L"|"R",Limb>;
  private owned:(THREE.Material|THREE.Texture|THREE.BufferGeometry)[]=[];
  constructor(readonly options:HumanOptions){
    const u=options.uniform,skinColor=options.skin??"#d9a27c",own=<T extends THREE.Material|THREE.Texture|THREE.BufferGeometry>(m:T)=>{this.owned.push(m);return m;};
    const skin=own(new THREE.MeshStandardMaterial({color:skinColor,roughness:.62})),pants=own(cloth(u.pants)),socks=own(cloth(u.socks,.9)),jersey=own(cloth(u.jersey)),trim=own(cloth(u.trim)),leather=own(new THREE.MeshStandardMaterial({color:"#7a4420",roughness:.55}));
    const dark=own(new THREE.MeshStandardMaterial({color:"#17181c",roughness:.5})),shell=own(new THREE.MeshPhysicalMaterial({color:u.cap,roughness:.28,clearcoat:.8,clearcoatRoughness:.2})),cap=own(cloth(u.cap,.8));
    const add=(parent:THREE.Object3D,g:THREE.BufferGeometry,m:THREE.Material,p:V3=[0,0,0],s:V3=[1,1,1],r:V3=[0,0,0])=>{const mesh=new THREE.Mesh(g,m);mesh.position.set(...p);mesh.scale.set(...s);mesh.rotation.set(...r);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;};

    // 몸통: 골반-허리-가슴 뼈 세 개로 비틀리는 스킨 메시
    const torso=once("torso",()=>{
      const g=loft([{y:0,rx:.152,rz:.108},{y:.1,rx:.15,rz:.106},{y:.2,rx:.165,rz:.112,z:.004},{y:.31,rx:.187,rz:.122,z:.008},{y:.4,rx:.196,rz:.12,z:.004},{y:.47,rx:.168,rz:.1,z:-.006},{y:.515,rx:.098,rz:.078,z:-.006},{y:.545,rx:.062,rz:.06,z:0,power:2}]);
      const p=g.attributes.position,si:number[]=[],sw:number[]=[];
      for(let i=0;i<p.count;i++){const y=p.getY(i);if(y<.16){const w=y/.16;si.push(0,1,0,0);sw.push(1-w,w,0,0);}else{const w=Math.min(1,(y-.16)/.16);si.push(1,2,0,0);sw.push(1-w,w,0,0);}}
      g.setAttribute("skinIndex",new THREE.Uint16BufferAttribute(si,4));g.setAttribute("skinWeight",new THREE.Float32BufferAttribute(sw,4));return g;
    });
    const shirt=new THREE.SkinnedMesh(torso,own(new THREE.MeshStandardMaterial({map:own(jerseyTexture(u)),roughness:.86})));
    shirt.castShadow=true;shirt.receiveShadow=true;shirt.frustumCulled=false;
    this.pelvis.add(this.spine);this.spine.position.y=.12;this.spine.add(this.chest);this.chest.position.y=.12;this.root.add(this.pelvis,shirt);
    this.pelvis.updateMatrixWorld(true);shirt.bind(new THREE.Skeleton([this.pelvis,this.spine,this.chest]));
    // 엉덩이와 벨트
    add(this.pelvis,once("hips",()=>loft([{y:-.17,rx:.07,rz:.07},{y:-.12,rx:.142,rz:.112,z:-.008},{y:-.03,rx:.166,rz:.126,z:-.012},{y:.05,rx:.156,rz:.112}])),pants);
    add(this.pelvis,once("belt",()=>loft([{y:.018,rx:.161,rz:.117},{y:.05,rx:.16,rz:.116}],28,1)),dark);
    add(this.pelvis,once("buckle",()=>new THREE.BoxGeometry(.045,.032,.012)),own(new THREE.MeshStandardMaterial({color:"#c9ccd2",metalness:.8,roughness:.35})),[0,.034,.117]);

    // 목과 머리
    this.chest.add(this.neck);this.neck.position.set(0,.285,.004);
    add(this.neck,once("neck",()=>new THREE.CylinderGeometry(.05,.058,.12,16)),skin,[0,.03,0]);
    const head=new THREE.Group();head.position.set(0,.165,.018);this.neck.add(head);
    add(head,once("skull",()=>{const g=new THREE.SphereGeometry(1,28,22),p=g.attributes.position;for(let i=0;i<p.count;i++){const y=p.getY(i),z=p.getZ(i);if(y<-.15){const k=1-.34*Math.min(1,(-.15-y)/.85);p.setX(i,p.getX(i)*k);if(z>0)p.setZ(i,z*(1-.1*(-y)));}}g.computeVertexNormals();return g;}),skin,[0,0,0],[.081,.118,.098]);
    for(const x of [-1,1]){add(head,sphere(),skin,[x*.082,-.008,-.004],[.012,.026,.017]);add(head,sphere(),own(new THREE.MeshStandardMaterial({color:"#f5f3ee",roughness:.3})),[x*.031,.008,.083],[.0145,.0085,.009]);add(head,sphere(),dark,[x*.031,.008,.0905],[.0068,.0072,.004]);add(head,sphere(),own(cloth(options.hair??"#1b1512")),[x*.031,.028,.087],[.02,.0042,.007]);}
    add(head,once("nose",()=>new THREE.ConeGeometry(.0135,.045,10)),skin,[0,-.012,.098],[1,1,.9],[-.25,0,0]);
    add(head,sphere(),own(new THREE.MeshStandardMaterial({color:"#a8604f",roughness:.6})),[0,-.05,.083],[.023,.0055,.008]);
    add(head,once("hair",()=>new THREE.SphereGeometry(1,22,14,0,Math.PI*2,0,Math.PI*.62)),own(cloth(options.hair??"#1b1512")),[0,.006,-.012],[.086,.116,.098],[-.32,0,0]);
    const dome=once("dome",()=>new THREE.SphereGeometry(1,28,14,0,Math.PI*2,0,Math.PI*.5)),brim=once("brim",()=>{const s=new THREE.Shape();s.moveTo(-.082,0);s.bezierCurveTo(-.085,.095,-.05,.118,0,.12);s.bezierCurveTo(.05,.118,.085,.095,.082,0);s.lineTo(-.082,0);const g=new THREE.ExtrudeGeometry(s,{depth:.006,bevelEnabled:false,curveSegments:14});g.rotateX(Math.PI/2);const p=g.attributes.position;for(let i=0;i<p.count;i++)p.setY(i,p.getY(i)-Math.pow(p.getX(i)/.082,2)*.018);g.computeVertexNormals();return g;});
    if(options.head==="helmet"){
      add(head,dome,shell,[0,.012,-.004],[.108,.13,.124]);add(head,once("rimback",()=>new THREE.CylinderGeometry(1,.94,1,28,1,true,Math.PI*.42,Math.PI*1.16)),shell,[0,-.028,-.004],[.108,.082,.124]);add(head,brim,shell,[0,.012,.09],[1.05,1,.8]);
      const f=(options.flap??"L")==="L"?1:-1;add(head,sphere(),shell,[f*.088,-.035,.002],[.022,.058,.062]);
    }else{
      const m=options.gear==="umpire"?dark:cap;add(head,dome,m,[0,.028,-.004],[.0915,.104,.108]);add(head,once("rim",()=>new THREE.CylinderGeometry(1,1,1,28,1,true)),m,[0,.022,-.004],[.0915,.014,.108]);
      if(options.head==="cap"){add(head,brim,trim,[0,.022,.078]);add(head,sphere(),trim,[0,.133,-.004],[.009,.006,.009]);}
    }
    if(options.head==="mask"){
      const bar=own(new THREE.MeshStandardMaterial({color:"#23262c",roughness:.4,metalness:.5})),t=once("bar",()=>new THREE.TorusGeometry(.098,.0052,8,28,Math.PI*1.05));
      for(const y of [.045,.008,-.034,-.076])add(head,t,bar,[0,y,.02],[1,1,1],[Math.PI/2,0,Math.PI+.08]);
      for(const x of [-.045,.045])add(head,once("barv",()=>new THREE.CylinderGeometry(.005,.005,.15,8)),bar,[x,-.018,.106]);
      add(head,sphere(),bar,[0,-.095,.07],[.06,.022,.045]);
    }

    // 팔다리
    const make=(side:"L"|"R")=>{
      const a=new THREE.Group(),b=new THREE.Group();this.root.add(a,b);
      add(a,once("upper",()=>limb(UPPER,[[0,.054],[.35,.05],[.7,.043],[1,.038]])),skin);add(a,once("sleeve",()=>limb(.2,[[0,.071],[.4,.068],[1,.066]])),jersey);add(a,once("cuff",()=>new THREE.CylinderGeometry(.0675,.068,.016,18,1,true)),trim,[0,.196,0]);
      add(b,once("fore",()=>limb(FORE,[[0,.039],[.25,.043],[.7,.032],[1,.026]])),skin);
      if(options.bat||options.gear!=="umpire"&&side==="L")add(b,once("wrist",()=>new THREE.CylinderGeometry(.031,.034,.055,16)),trim,[0,FORE*.83,0]);
      return {root:new THREE.Vector3(),mid:new THREE.Vector3(),end:new THREE.Vector3(),a,b};
    };
    const leg=():Limb=>{
      const a=new THREE.Group(),b=new THREE.Group();this.root.add(a,b);
      add(a,once("thigh",()=>limb(THIGH,[[0,.094],[.3,.092],[.7,.073],[1,.061]],16)),pants);
      add(b,once("shinpants",()=>limb(SHIN*.5,[[0,.062],[.5,.068],[1,.056]],16)),pants);add(b,once("sock",()=>limb(SHIN,[[0,.05],[.3,.056],[.75,.041],[1,.037]],16)),socks);
      if(options.gear==="catcher"){add(b,once("guard",()=>new THREE.CylinderGeometry(.078,.06,.36,18,1,true,-1.25,2.5)),shell,[0,SHIN*.5,0],[1,-1,1]);add(b,sphere(),shell,[0,.02,.035],[.074,.075,.055]);}
      return {root:new THREE.Vector3(),mid:new THREE.Vector3(),end:new THREE.Vector3(),a,b};
    };
    this.arms={L:make("L"),R:make("R")};this.legs={L:leg(),R:leg()};
    const hand=(side:"L"|"R")=>{
      const g=new THREE.Group();this.root.add(g);
      if(options.glove===side){
        const big=options.gear==="catcher"?1.15:1;
        add(g,sphere(),leather,[0,.08,0],[.092*big,.115*big,.036]);add(g,sphere(),leather,[side==="L"?-.082:.082,.045,.02],[.03,.062,.03],[0,0,side==="L"?.5:-.5]);
        for(let i=0;i<4;i++)add(g,once("finger",()=>new THREE.CapsuleGeometry(.021,.07,6,10)),leather,[(i-1.5)*.04*big,.155*big-Math.abs(i-1.5)*.01,.008],[1,1,.9],[.15,0,-(i-1.5)*.1]);
      }else{
        const m=options.bat?trim:skin;add(g,sphere(),m,[0,.042,0],[.036,.05,.026]);
        for(let i=0;i<4;i++)add(g,once("fing",()=>new THREE.CapsuleGeometry(.0088,.04,4,8)),m,[(i-1.5)*.0165,.092,.012],[1,1,1],[.55,0,0]);
        add(g,once("thumb",()=>new THREE.CapsuleGeometry(.0098,.034,4,8)),m,[side==="L"?-.036:.036,.045,.016],[1,1,1],[.4,0,side==="L"?.7:-.7]);
      }
      return g;
    };
    this.hands={L:hand("L"),R:hand("R")};
    const foot=()=>{const g=new THREE.Group();this.root.add(g);add(g,sphere(),dark,[0,-.012,.055],[.047,.043,.135]);add(g,sphere(),dark,[0,.012,-.03],[.043,.052,.055]);add(g,once("sole",()=>{const s=new THREE.CapsuleGeometry(.045,.17,6,14);s.rotateX(Math.PI/2);return s;}),own(new THREE.MeshStandardMaterial({color:"#e9e9ea",roughness:.6})),[0,-.052,.045],[1,.32,1]);return g;};
    this.feet={L:foot(),R:foot()};
    if(options.gear==="catcher"){add(this.chest,once("protector",()=>loft([{y:-.2,rx:.12,rz:.125},{y:-.08,rx:.185,rz:.15,z:.01},{y:.08,rx:.205,rz:.152,z:.012},{y:.2,rx:.19,rz:.135,z:.004},{y:.25,rx:.1,rz:.1}])),shell);}

    if(options.bat){
      const bat=new THREE.Group(),wood=own(new THREE.MeshPhysicalMaterial({color:"#c58a4b",roughness:.35,clearcoat:.5})),black=own(new THREE.MeshStandardMaterial({color:"#1e1f23",roughness:.7}));
      add(bat,once("bat",()=>new THREE.LatheGeometry([[0,0],[.024,.002],[.025,.014],[.0145,.026],[.0125,.1],[.0128,.26],[.017,.4],[.026,.54],[.0325,.68],[.033,.8],[.029,.845],[.014,.858],[0,.86]].map(([x,y])=>new THREE.Vector2(x,y)),20)),wood);
      add(bat,once("tape",()=>new THREE.CylinderGeometry(.0142,.0142,.25,14)),black,[0,.15,0]);this.root.add(bat);this.bat=bat;
    }
    if(options.scale)this.root.scale.setScalar(options.scale);
  }
  setPose(p:Pose){
    this.pelvis.position.set(...p.pelvis);this.pelvis.rotation.set(p.hip[0]*rad,p.hip[1]*rad,p.hip[2]*rad,"YXZ");
    this.spine.rotation.set(p.chest[0]*rad*.5,p.chest[1]*rad*.45,p.chest[2]*rad*.5,"YXZ");this.chest.rotation.set(p.chest[0]*rad*.5,p.chest[1]*rad*.55,p.chest[2]*rad*.5,"YXZ");
    this.root.updateMatrix();this.pelvis.updateMatrixWorld(true);
    // 캐릭터 좌표에서 계산하기 위해 root 행렬을 되돌린다
    const inv=new THREE.Matrix4().copy(this.root.matrixWorld).invert(),local=(o:THREE.Object3D,v:V3)=>new THREE.Vector3(...v).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
    const want=new THREE.Quaternion().setFromEuler(new THREE.Euler(p.head[0]*rad,p.head[1]*rad,0,"YXZ")),chestQ=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().multiplyMatrices(inv,this.chest.matrixWorld));
    this.neck.quaternion.copy(chestQ.invert().multiply(want));
    let handL=new THREE.Vector3(...p.handL),handR=new THREE.Vector3(...p.handR);
    if(p.grip&&p.bat&&this.bat){
      const d=new THREE.Vector3(...p.bat).normalize(),g=new THREE.Vector3(...p.grip);
      this.bat.position.copy(g);this.bat.quaternion.setFromUnitVectors(UP,d);
      const low=this.options.flap==="R"?"R":"L",a=g.clone().addScaledVector(d,.055),b=g.clone().addScaledVector(d,.15);
      if(low==="L"){handL=a;handR=b;}else{handR=a;handL=b;}
      this.batTip.copy(g).addScaledVector(d,.72);
    }
    for(const side of ["L","R"] as const){
      const sx=side==="L"?1:-1,arm=this.arms[side],leg=this.legs[side],target=side==="L"?handL:handR;
      arm.root.copy(local(this.chest,[sx*.178,.17,0]));
      const gripping=!!(p.grip&&this.bat),dir=new THREE.Vector3().subVectors(target,arm.root).normalize();
      // 손목 위치는 손바닥 길이만큼 앞에서 멈춘다
      const wrist=target.clone().addScaledVector(dir,gripping?-.045:-.05);
      solve(arm,wrist,new THREE.Vector3(...(side==="L"?p.elbowL:p.elbowR)),UPPER,FORE);
      aim(arm.a,arm.root,arm.mid);aim(arm.b,arm.mid,arm.end);
      const h=this.hands[side];h.position.copy(arm.end);
      if(gripping){const f=new THREE.Vector3().subVectors(target,arm.end);aim(h,arm.end,arm.end.clone().add(f),new THREE.Vector3(...p.bat!));}
      else{h.quaternion.copy(arm.b.quaternion);}
      leg.root.copy(local(this.pelvis,[sx*.088,-.05,0]));
      const f=side==="L"?p.footL:p.footR,toe=side==="L"?p.toeL:p.toeR,lift=toe[1]*rad;
      // 뒤꿈치를 들면 발목이 올라간다
      const yaw=toe[0]*rad,ankle=new THREE.Vector3(f[0]-Math.sin(yaw)*.05*Math.sin(lift),f[1]+.085+.13*Math.sin(Math.max(0,lift)),f[2]-Math.cos(yaw)*.05*Math.sin(lift));
      solve(leg,ankle,new THREE.Vector3(...(side==="L"?p.kneeL:p.kneeR)),THIGH,SHIN);
      const front=new THREE.Vector3().subVectors(leg.mid,leg.root.clone().add(leg.end).multiplyScalar(.5));if(front.lengthSq()<1e-5)front.set(Math.sin(yaw),0,Math.cos(yaw));
      aim(leg.a,leg.root,leg.mid,front);aim(leg.b,leg.mid,leg.end,front);
      const foot=this.feet[side];foot.position.copy(leg.end).add(new THREE.Vector3(0,-.02,0));foot.quaternion.copy(q.setFromEuler(new THREE.Euler(lift,yaw,0,"YXZ")));
    }
  }
  /** 손의 월드 위치(공을 쥔 손) */
  handWorld(side:"L"|"R",out:THREE.Vector3){return out.set(0,.09,.03).applyMatrix4(this.hands[side].matrixWorld);}
  dispose(){for(const m of this.owned)m.dispose();this.root.removeFromParent();}
}
/** 공유 도형까지 정리한다(화면을 닫을 때) */
export function disposeHumanGeometry(){for(const g of cache.values())g.dispose();cache.clear();}
