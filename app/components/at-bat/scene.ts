// 3D 타석 장면: 구장·선수·공과, 결과 연출(watch)·직접 타격(bat) 두 가지 진행을 담당한다.
// React와 분리된 순수 three.js 모듈이라 데모 페이지와 경기 중 이벤트 창이 함께 쓴다.
import * as THREE from 'three';

export type Outcome = 'strikeout' | 'walk' | 'groundout' | 'flyout' | 'single' | 'double' | 'triple' | 'homerun';
export const outcomes: {id: Outcome; label: string; weight: number}[] = [
  {id: 'strikeout', label: '삼진', weight: 22}, {id: 'walk', label: '볼넷', weight: 8},
  {id: 'groundout', label: '땅볼 아웃', weight: 25}, {id: 'flyout', label: '뜬공 아웃', weight: 20},
  {id: 'single', label: '안타', weight: 15}, {id: 'double', label: '2루타', weight: 5},
  {id: 'triple', label: '3루타', weight: 1}, {id: 'homerun', label: '홈런', weight: 4},
];
export type Hud = {balls: number; strikes: number; speed: number | null; pitchName: string | null; feedback: string | null; result: string | null; playing: boolean};
export const freshHud: Hud = {balls: 0, strikes: 0, speed: null, pitchName: null, feedback: null, result: null, playing: false};
export type BatStats = {pa: number; hits: number; hr: number; k: number; bb: number};
export const freshStats: BatStats = {pa: 0, hits: 0, hr: 0, k: 0, bb: 0};

// ── 직접 타격 규칙 ──
// 구종별 구속(km/h)과 궤적의 휘는 정도(arc, 미터). 느린 공일수록 스윙을 늦게 시작해야 한다.
const pitchTypes = [
  {name: '직구', min: 140, max: 153, arc: .1, weight: 55},
  {name: '체인지업', min: 122, max: 132, arc: .3, weight: 25},
  {name: '커브', min: 106, max: 118, arc: .75, weight: 20},
];
// 스트라이크존(플레이트 위, 미터): 좌우 ±0.25, 높이 0.5~1.1
const ZONE = {half: .25, low: .5, high: 1.1};
const ZONE_RATE = .6;
// 배트가 공에 닿는 시각과 공이 플레이트에 오는 시각의 차이(초)로 판정한다. 존 밖 공을 치면 오차에 CHASE_PENALTY를 더한다.
const TIMING = {perfect: .018, good: .04, weak: .075, foul: .11};
const CHASE_PENALTY = .03;
// 스윙 시작부터 배트가 히팅 포인트에 오는 시간
const SWING_TO_CONTACT = .15;
const contactTable: Record<'perfect' | 'good' | 'weak', [Exclude<Outcome, 'strikeout' | 'walk'>, number][]> = {
  perfect: [['homerun', 50], ['double', 30], ['triple', 5], ['single', 15]],
  good: [['single', 45], ['double', 15], ['homerun', 5], ['flyout', 20], ['groundout', 15]],
  weak: [['groundout', 50], ['flyout', 40], ['single', 10]],
};
export const weighted = <T,>(rows: [T, number][]) => { let roll = Math.random() * rows.reduce((sum, [, w]) => sum + w, 0); return (rows.find(([, w]) => (roll -= w) < 0) ?? rows[0])[0]; };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
// 홈 플레이트 원점, +z 중견수 방향, +x 3루(좌익) 방향. 단위는 미터.
// three.js는 오른손 좌표계라, 홈 뒤에서 중견수를 보면 +x가 왼쪽(3루)에 온다.
const BASES = [V(0, 0, 0), V(-19.4, 0, 19.4), V(0, 0, 38.8), V(19.4, 0, 19.4)];
const MOUND = V(0, 0.25, 18.4);
// 좌우 폴 98m, 중앙 122m
const fenceRadius = (angle: number) => 98 + 24 * Math.cos(2 * angle);
const easeOut = (p: number) => 1 - (1 - p) ** 2;
const easeInOut = (p: number) => p < .5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;

class Timeline {
  private tracks: {start: number; dur: number; fn: (p: number) => void; done: boolean}[] = [];
  end = 0;
  add(start: number, dur: number, fn: (p: number) => void) { this.tracks.push({start, dur, fn, done: false}); this.end = Math.max(this.end, start + dur); return this; }
  at(time: number, fn: () => void) { return this.add(time, 0, fn); }
  // 같은 프레임에서는 나중에 추가한 트랙이 이긴다.
  update(t: number) {
    for (const track of this.tracks) {
      if (track.done || t < track.start) continue;
      const p = track.dur <= 0 ? 1 : Math.min(1, (t - track.start) / track.dur);
      track.fn(p);
      if (p >= 1) track.done = true;
    }
  }
}

type Figure = {group: THREE.Group; body: THREE.Group; legs: THREE.Mesh[]; home: THREE.Vector3; facing: number; prev: THREE.Vector3};
function makeFigure(uniform: number, pants = 0xf2f2f2): Figure {
  const group = new THREE.Group(), body = new THREE.Group();
  const top = new THREE.MeshStandardMaterial({color: uniform, roughness: .7});
  const bottom = new THREE.MeshStandardMaterial({color: pants, roughness: .8});
  const skin = new THREE.MeshStandardMaterial({color: 0xe0ac7e, roughness: .9});
  const legGeometry = new THREE.CapsuleGeometry(.11, .55, 4, 8);
  const legs = [-.13, .13].map(x => { const leg = new THREE.Mesh(legGeometry, bottom); leg.position.set(x, .42, 0); return leg; });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.25, .42, 4, 10), top); torso.position.y = 1.12;
  const head = new THREE.Mesh(new THREE.SphereGeometry(.16, 14, 10), skin); head.position.y = 1.64;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(.17, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), top); cap.position.y = 1.67;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(.12, .12, .02, 12, 1, false, -Math.PI / 2, Math.PI), top); brim.position.set(0, 1.67, .12);
  body.add(...legs, torso, head, cap, brim);
  body.traverse(o => { o.castShadow = true; });
  group.add(body);
  return {group, body, legs, home: V(0, 0, 0), facing: 0, prev: V(0, 0, 0)};
}

function grassTexture(repeat: number) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? '#3f8a3a' : '#468f40'; ctx.fillRect(0, i * 32, 256, 32); }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(repeat, repeat); texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function buildField(scene: THREE.Scene) {
  const flat = (geometry: THREE.BufferGeometry, color: number | THREE.Texture, y: number, x = 0, z = 0, rotation = 0) => {
    const material = typeof color === 'number' ? new THREE.MeshStandardMaterial({color, roughness: 1}) : new THREE.MeshStandardMaterial({map: color, roughness: 1});
    const mesh = new THREE.Mesh(geometry, material); mesh.rotation.x = -Math.PI / 2; mesh.rotation.z = rotation; mesh.position.set(x, y, z); mesh.receiveShadow = true; scene.add(mesh); return mesh;
  };
  flat(new THREE.CircleGeometry(170, 64), 0x2f5d2c, -.02);
  // 페어 지역 잔디(부채꼴)
  const fair = new THREE.Shape(); fair.moveTo(0, 0);
  for (let i = 0; i <= 48; i++) { const a = -Math.PI / 4 + i / 48 * Math.PI / 2, r = fenceRadius(a) + 2; fair.lineTo(Math.sin(a) * r, Math.cos(a) * r); }
  fair.lineTo(0, 0);
  // ShapeGeometry의 UV는 미터 단위 좌표라 40m마다 무늬가 반복된다. +90° 회전으로 shape y → 월드 z.
  const grass = new THREE.Mesh(new THREE.ShapeGeometry(fair), new THREE.MeshStandardMaterial({map: grassTexture(1 / 40), roughness: 1, side: THREE.DoubleSide}));
  grass.rotation.x = Math.PI / 2; grass.position.y = -.01; grass.receiveShadow = true; scene.add(grass);
  flat(new THREE.CircleGeometry(29, 48), 0xb9875a, 0, 0, 18);
  flat(new THREE.PlaneGeometry(24.5, 24.5), grassTexture(5), .005, 0, 19.4, Math.PI / 4);
  flat(new THREE.CircleGeometry(4.2, 32), 0xb9875a, .006);
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.9, .25, 32), new THREE.MeshStandardMaterial({color: 0xb07e52, roughness: 1}));
  mound.position.set(0, .12, 18.4); mound.receiveShadow = true; scene.add(mound);
  const white = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: .6});
  for (const base of BASES.slice(1)) { const bag = new THREE.Mesh(new THREE.BoxGeometry(.4, .08, .4), white); bag.position.set(base.x, .04, base.z); bag.rotation.y = Math.PI / 4; scene.add(bag); }
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(.3, .3, .03, 5), white); plate.rotation.y = Math.PI / 10; plate.position.y = .015; scene.add(plate);
  const rubber = new THREE.Mesh(new THREE.BoxGeometry(.6, .05, .15), white); rubber.position.set(0, .27, 18.44); scene.add(rubber);
  for (const side of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(.1, 98), white); line.rotation.x = -Math.PI / 2; line.rotation.z = side * Math.PI / 4; line.position.set(side * 49 / Math.SQRT2, .012, 49 / Math.SQRT2); scene.add(line);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.15, .15, 16), new THREE.MeshStandardMaterial({color: 0xf5d000})); pole.position.set(side * 98 / Math.SQRT2, 8, 98 / Math.SQRT2); scene.add(pole);
  }
  // 펜스와 관중석
  const wall = new THREE.MeshStandardMaterial({color: 0x1d4f3a, roughness: .9}), stand = new THREE.MeshStandardMaterial({color: 0x4f78a8, roughness: 1});
  const crowd = [0xd94f4f, 0x3f6fd9, 0xf2f2f2, 0xf2c14e, 0x2b2b2b].map(color => new THREE.MeshStandardMaterial({color, roughness: 1}));
  const segments = 60, span = Math.PI / 2 + .12;
  for (let i = 0; i < segments; i++) {
    const a = -span / 2 + (i + .5) / segments * span, r = fenceRadius(Math.max(-Math.PI / 4, Math.min(Math.PI / 4, a)));
    const width = r * span / segments + .3;
    const piece = new THREE.Mesh(new THREE.BoxGeometry(width, 3, .5), wall);
    piece.position.set(Math.sin(a) * r, 1.5, Math.cos(a) * r); piece.rotation.y = a; piece.castShadow = piece.receiveShadow = true; scene.add(piece);
    for (let tier = 0; tier < 4; tier++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(width, 1.6, 3), i % 7 === tier ? crowd[(i + tier) % crowd.length] : stand);
      const d = r + 3 + tier * 3; step.position.set(Math.sin(a) * d, 3 + tier * 1.6, Math.cos(a) * d); step.rotation.y = a; scene.add(step);
    }
  }
  // 홈 뒤 백스톱(그물)과 관중석
  const net = new THREE.Mesh(new THREE.PlaneGeometry(34, 7), new THREE.MeshStandardMaterial({color: 0x9aa6b2, transparent: true, opacity: .12, side: THREE.DoubleSide}));
  net.position.set(0, 3.5, -19); scene.add(net);
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(34, 1.2, .4), new THREE.MeshStandardMaterial({color: 0x3c6e57, roughness: .9})); backWall.position.set(0, .6, -19); scene.add(backWall);
  for (let tier = 0; tier < 6; tier++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(44 + tier * 4, 1.4, 3), stand);
    step.position.set(0, 1.2 + tier * 1.4, -21.5 - tier * 3); scene.add(step);
  }
}

export type ContactGrade = 'perfect' | 'good' | 'weak';
export type InPlayOutcome = Exclude<Outcome, 'strikeout' | 'walk'>;
// fullCount: 3볼 2스트라이크에서 시작하는 승부구 모드. velocity: 투수 구속 능력치(없으면 기본 구속).
// decide: 접촉 등급을 실제 타구 결과로 바꾼다(없으면 contactTable). onEnd: 타석이 끝나면 최종 결과를 받는다.
export type AtBatOptions = {fullCount?: boolean; velocity?: number; decide?: (grade: ContactGrade) => InPlayOutcome; onEnd?: (result: Outcome) => void};
export type AtBatHooks = {hud: (update: Hud | ((h: Hud) => Hud)) => void; stats: (update: (s: BatStats) => BatStats) => void};
export type AtBatScene = ReturnType<typeof createAtBatScene>;

export function createAtBatScene(host: HTMLElement, hooks: AtBatHooks) {
    const renderer = new THREE.WebGLRenderer({antialias: true});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9fc9ef); scene.fog = new THREE.Fog(0x9fc9ef, 150, 320);
    const camera = new THREE.PerspectiveCamera(42, 16 / 9, .1, 600);
    scene.add(new THREE.HemisphereLight(0xdcecff, 0x3a5f2a, 1.1));
    const sun = new THREE.DirectionalLight(0xfff3dd, 2.4); sun.position.set(50, 90, 70); sun.castShadow = true;
    Object.assign(sun.shadow.camera, {left: -130, right: 130, top: 130, bottom: -130, far: 300}); sun.shadow.mapSize.set(2048, 2048);
    scene.add(sun);
    buildField(scene);

    // 선수 배치: 수비(남색), 타자(빨강), 심판(검정)
    const defense = 0x1f2f5c;
    const at = (figure: Figure, position: THREE.Vector3, facing: number) => { figure.home.copy(position); figure.facing = facing; scene.add(figure.group); return figure; };
    const faceHome = (p: THREE.Vector3) => Math.atan2(-p.x, -p.z);
    const fielderSpots: Record<string, THREE.Vector3> = {
      first: V(-17, 0, 24), second: V(-8, 0, 33), short: V(8, 0, 33), third: V(17, 0, 24),
      left: V(30, 0, 66), center: V(0, 0, 80), right: V(-30, 0, 66),
    };
    const fielders = Object.fromEntries(Object.entries(fielderSpots).map(([key, spot]) => [key, at(makeFigure(defense), spot, faceHome(spot))])) as Record<string, Figure>;
    const pitcher = at(makeFigure(defense), MOUND.clone(), Math.PI);
    const catcher = at(makeFigure(defense, 0x333333), V(0, 0, -1.2), 0);
    const umpire = at(makeFigure(0x111111, 0x444444), V(0, 0, -2.3), 0);
    const batter = at(makeFigure(0xb3262e), V(.95, 0, 0), -Math.PI / 2);
    const everyone = [...Object.values(fielders), pitcher, catcher, umpire, batter];
    // 배트: 손 위치를 축으로 회전한다. 우타자는 3루 쪽에 서고 로컬 +z=플레이트, -x=포수, +x=투수 방향.
    const batPivot = new THREE.Group(); batPivot.position.set(0, 1.15, .25);
    const bat = new THREE.Mesh(new THREE.CylinderGeometry(.035, .02, .86, 10), new THREE.MeshStandardMaterial({color: 0xc89b5e, roughness: .5}));
    bat.position.y = .43; bat.castShadow = true; batPivot.add(bat); batter.body.add(batPivot);
    const stance = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, .55));
    const contactPose = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0));
    const finish = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -1.9));
    const swing = (p: number) => {
      if (p < .55) batPivot.quaternion.slerpQuaternions(stance, contactPose, easeInOut(p / .55));
      else batPivot.quaternion.slerpQuaternions(contactPose, finish, easeOut((p - .55) / .45));
    };

    const ball = new THREE.Mesh(new THREE.SphereGeometry(.12, 16, 12), new THREE.MeshStandardMaterial({color: 0xffffff, emissive: 0x333333}));
    ball.castShadow = true; scene.add(ball);
    const ballShadow = new THREE.Mesh(new THREE.CircleGeometry(.18, 16), new THREE.MeshBasicMaterial({color: 0x000000, transparent: true, opacity: .35}));
    ballShadow.rotation.x = -Math.PI / 2; scene.add(ballShadow);
    const trailLength = 36, trailPoints = new Float32Array(trailLength * 3);
    const trailGeometry = new THREE.BufferGeometry(); trailGeometry.setAttribute('position', new THREE.BufferAttribute(trailPoints, 3));
    const trail = new THREE.Line(trailGeometry, new THREE.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: .55}));
    trail.frustumCulled = false; scene.add(trail);
    const resetTrail = () => { for (let i = 0; i < trailLength; i++) trailPoints.set([ball.position.x, ball.position.y, ball.position.z], i * 3); trailGeometry.attributes.position.needsUpdate = true; };

    let last = performance.now(), frame = 0, playbackSpeed = 1;
    let timeline = new Timeline(), clock = 0, camMode: 'pitch' | 'batter' | 'follow' = 'pitch', focus: 'ball' | 'runner' = 'ball', batting = false;
    const hand = (figure: Figure) => figure.group.position.clone().add(V(0, 1.35, 0));
    const zoneFrame = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(ZONE.half * 2, ZONE.high - ZONE.low)), new THREE.LineBasicMaterial({color: 0xffffff, transparent: true, opacity: .55}));
    zoneFrame.position.set(0, (ZONE.high + ZONE.low) / 2, 0); scene.add(zoneFrame);

    const reset = () => {
      for (const figure of everyone) { figure.group.position.copy(figure.home); figure.group.rotation.set(0, figure.facing, 0); figure.body.rotation.set(0, 0, 0); figure.prev.copy(figure.home); figure.legs.forEach(leg => leg.rotation.x = 0); }
      catcher.body.scale.set(1, .62, 1); umpire.body.scale.set(1, .8, 1);
      catcher.group.visible = umpire.group.visible = !batting; zoneFrame.visible = batting;
      bat.visible = true; batPivot.quaternion.copy(stance);
      ball.visible = false; ball.position.copy(hand(pitcher)); resetTrail();
      camMode = batting ? 'batter' : 'pitch'; focus = 'ball'; clock = 0;
    };

    // ── 연출 조각 ──
    const tl = () => timeline;
    const contactPoint = V(0, .95, .2);
    type PitchKind = 'strike' | 'ball' | 'swingMiss' | 'foul' | 'contact';
    let balls = 0, strikes = 0;
    // 투구 하나를 추가하고, 공이 플레이트에 도착하는 시각을 돌려준다.
    const pitch = (start: number, kind: PitchKind) => {
      const speed = 136 + Math.floor(Math.random() * 17), flight = 18.2 / (speed / 3.6);
      const release = start + .7;
      const strikeZone = V((Math.random() - .5) * .35, .75 + Math.random() * .3, -1.05);
      const target = kind === 'ball' ? V(Math.random() < .5 ? -.7 : .75, .5 + Math.random() * .9, -1.05) : strikeZone;
      const from = V(.35, 2.05, 17.4);
      tl().add(start, .7, p => { pitcher.body.rotation.x = p < .6 ? -.25 * Math.sin(p / .6 * Math.PI / 2) : -.25 + .75 * ((p - .6) / .4); });
      tl().add(release, .5, p => { pitcher.body.rotation.x = .5 * (1 - p); });
      tl().at(release, () => { ball.visible = true; ball.position.copy(from); resetTrail(); hooks.hud(h => ({...h, speed})); });
      const arrive = release + flight;
      const plate = kind === 'contact' || kind === 'foul' ? contactPoint : target;
      tl().add(release, arrive - release + (kind === 'contact' || kind === 'foul' ? 0 : .04), p => {
        ball.position.lerpVectors(from, plate, p); ball.position.y += -.35 * p * p + .15 * Math.sin(p * Math.PI);
      });
      if (kind === 'swingMiss' || kind === 'foul' || kind === 'contact') tl().add(arrive - .14, .3, swing).at(arrive + .9, () => batPivot.quaternion.copy(stance));
      if (kind === 'foul') {
        const to = V(8 + Math.random() * 10, 0, -16);
        tl().add(arrive, 1.4, p => { ball.position.lerpVectors(plate, to, p); ball.position.y = plate.y + 10 * 4 * p * (1 - p) * .9 + (1 - p) * .2; });
      }
      if (kind !== 'contact') tl().at(arrive + (kind === 'foul' ? 1.6 : .5), () => {
        ball.visible = false;
        if (kind === 'ball') balls++; else if (kind !== 'foul' || strikes < 2) strikes++;
        const [b, s] = [balls, strikes]; hooks.hud(h => ({...h, balls: b, strikes: s}));
      });
      return arrive;
    };
    const fly = (start: number, dur: number, from: THREE.Vector3, to: THREE.Vector3, peak: number) =>
      tl().add(start, dur, p => { ball.position.lerpVectors(from, to, p); ball.position.y = from.y + (to.y - from.y) * p + 4 * peak * p * (1 - p); });
    const roll = (start: number, dur: number, from: THREE.Vector3, to: THREE.Vector3) =>
      tl().add(start, dur, p => { ball.position.lerpVectors(from, to, easeOut(p)); ball.position.y = .12 + Math.abs(Math.sin(p * Math.PI * 2)) * (1 - p) * .8; });
    const grounder = (start: number, dur: number, from: THREE.Vector3, to: THREE.Vector3) =>
      tl().add(start, dur, p => { ball.position.lerpVectors(from, to, p); ball.position.y = .12 + Math.abs(Math.sin(p * Math.PI * 3)) * (1 - p) * 1.1; });
    const hold = (start: number, dur: number, figure: Figure) => tl().add(start, dur, () => ball.position.copy(hand(figure)));
    const throwTo = (start: number, dur: number, figure: Figure, to: THREE.Vector3) => {
      let from = V(0, 0, 0);
      tl().at(start, () => { from = hand(figure); });
      tl().add(start, dur, p => { ball.position.lerpVectors(from, to, p); ball.position.y += 2.2 * 4 * p * (1 - p); });
    };
    const run = (figure: Figure, from: THREE.Vector3, to: THREE.Vector3, start: number, dur: number, ease = (p: number) => p) =>
      tl().add(start, dur, p => { figure.group.position.lerpVectors(from, to, ease(p)); });
    const runBases = (start: number, count: number, perBase: number) => {
      tl().at(start, () => { bat.visible = false; });
      let time = start;
      for (let i = 0; i < count; i++) { run(batter, i === 0 ? batter.home : BASES[i], BASES[(i + 1) % 4], time, perBase); time += perBase; }
      return time;
    };
    const result = (time: number, text: string) => tl().at(time, () => hooks.hud(h => ({...h, result: text})));
    const follow = (time: number, target: 'ball' | 'runner' = 'ball') => tl().at(time, () => { camMode = 'follow'; focus = target; });

    // 타구 연출: hit = 배트와 공이 만나는 시각
    type InPlay = Exclude<Outcome, 'strikeout' | 'walk'>;
    const inPlay: Record<InPlay, (hit: number) => void> = {
      groundout: (hit: number) => {
        const spot = V(8.6, 0, 30.5);
        follow(hit);
        grounder(hit, 1.1, contactPoint, V(spot.x, .12, spot.z));
        run(fielders.short, fielders.short.home, spot, hit + .1, .9, easeOut);
        run(fielders.first, fielders.first.home, V(-18.7, 0, 19.9), hit + .1, 1);
        hold(hit + 1.1, .45, fielders.short);
        throwTo(hit + 1.55, .55, fielders.short, V(-18.7, 1.4, 19.9));
        hold(hit + 2.1, 2, fielders.first);
        runBases(hit + .3, 1, 4.2);
        result(hit + 2.15, '유격수 땅볼 아웃');
      },
      flyout: (hit: number) => {
        const spot = V(-4, 1.6, 73);
        follow(hit);
        fly(hit, 4.2, contactPoint, spot, 32);
        run(fielders.center, fielders.center.home, V(spot.x, 0, spot.z + .4), hit + .3, 3.2, easeInOut);
        hold(hit + 4.2, 3, fielders.center);
        run(batter, batter.home, V(-12, 0, 12), hit + .3, 4.5);
        tl().at(hit + .3, () => { bat.visible = false; });
        result(hit + 4.25, '중견수 뜬공 아웃');
      },
      single: (hit: number) => {
        const land = V(14, .12, 50), stop = V(19, .12, 59);
        follow(hit);
        fly(hit, 1.3, contactPoint, land, 5);
        roll(hit + 1.3, 1.1, land, stop);
        run(fielders.left, fielders.left.home, V(stop.x + .4, 0, stop.z + .5), hit + .2, 2.2, easeOut);
        run(fielders.short, fielders.short.home, V(.8, 0, 38), hit + .3, 1.5);
        hold(hit + 2.4, .35, fielders.left);
        throwTo(hit + 2.75, .9, fielders.left, V(.8, 1.3, 38));
        hold(hit + 3.65, 3, fielders.short);
        runBases(hit + .3, 1, 4.1);
        run(batter, BASES[1], V(-22, 0, 21.5), hit + 4.4, .8, easeOut);
        result(hit + 1.4, '좌전 안타');
      },
      double: (hit: number) => {
        const land = V(-24, .12, 84), stop = V(-32, .12, 92);
        follow(hit);
        fly(hit, 2.6, contactPoint, land, 14);
        roll(hit + 2.6, 1.6, land, stop);
        run(fielders.right, fielders.right.home, V(stop.x + .5, 0, stop.z - .6), hit + .2, 4.8, easeInOut);
        run(fielders.center, fielders.center.home, V(-20, 0, 84), hit + .2, 4, easeOut);
        run(fielders.second, fielders.second.home, V(-9, 0, 50), hit + .5, 2.5);
        run(fielders.short, fielders.short.home, V(.6, 0, 38.4), hit + .5, 2);
        hold(hit + 5, .6, fielders.right);
        throwTo(hit + 5.6, 1.1, fielders.right, V(-9, 1.4, 50));
        hold(hit + 6.7, .3, fielders.second);
        throwTo(hit + 7, .7, fielders.second, V(.6, 1.3, 38.4));
        hold(hit + 7.7, 3, fielders.short);
        const arrive = runBases(hit + .3, 2, 3.6);
        result(hit + 2.7, '우중간 2루타');
        follow(arrive - 2, 'runner');
      },
      triple: (hit: number) => {
        const land = V(-47, .12, 74), stop = V(-62, .12, 81);
        follow(hit);
        fly(hit, 2.1, contactPoint, land, 8);
        roll(hit + 2.1, 2.4, land, stop);
        run(fielders.right, fielders.right.home, V(stop.x + .6, 0, stop.z - .4), hit + .2, 5.8, easeInOut);
        run(fielders.second, fielders.second.home, V(-26, 0, 54), hit + .6, 3);
        run(fielders.third, fielders.third.home, V(19.9, 0, 19.9), hit + .5, 1.5);
        hold(hit + 6.1, .5, fielders.right);
        throwTo(hit + 6.6, 1.2, fielders.right, V(-26, 1.4, 54));
        hold(hit + 7.8, .5, fielders.second);
        throwTo(hit + 8.3, 1.5, fielders.second, V(19.9, 1.3, 19.9));
        hold(hit + 9.8, 3, fielders.third);
        const arrive = runBases(hit + .3, 3, 3.1);
        follow(hit + 6.2, 'runner');
        result(hit + 2.2, '우익선상 3루타!');
        result(arrive, '3루까지! 3루타');
      },
      homerun: (hit: number) => {
        const land = V(28, 4, 129);
        follow(hit);
        fly(hit, 4.6, contactPoint, land, 36);
        run(fielders.left, fielders.left.home, V(24, 0, 108), hit + .3, 3.6, easeOut);
        run(fielders.center, fielders.center.home, V(12, 0, 100), hit + .3, 3.6, easeOut);
        tl().at(hit + 4.7, () => { ball.visible = false; });
        follow(hit + 5, 'runner');
        runBases(hit + 1, 4, 4.2);
        result(hit + 4.3, '좌월 홈런!!');
      },
    };

    const scripts: Record<Outcome, () => void> = {
      strikeout: () => {
        let t = pitch(0, 'strike') + 1.2;
        t = pitch(t, 'foul') + 2.2;
        t = pitch(t, 'ball') + 1.2;
        const last = pitch(t, 'swingMiss');
        result(last + .6, '헛스윙 삼진!');
      },
      walk: () => {
        let t = 0;
        for (const kind of ['ball', 'strike', 'ball', 'ball', 'ball'] as PitchKind[]) t = pitch(t, kind) + 1.2;
        result(t - .4, '볼넷');
        follow(t, 'runner');
        tl().at(t, () => { bat.visible = false; });
        run(batter, batter.home, BASES[1], t, 6);
      },
      groundout: () => inPlay.groundout(pitch(0, 'contact')),
      flyout: () => inPlay.flyout(pitch(0, 'contact')),
      single: () => inPlay.single(pitch(0, 'contact')),
      double: () => inPlay.double(pitch(0, 'contact')),
      triple: () => inPlay.triple(pitch(0, 'contact')),
      homerun: () => inPlay.homerun(pitch(0, 'contact')),
    };


    // ── 직접 타격 ──
    type Live = {release: number; plate: number; inZone: boolean; swung: boolean; name: string; speed: number};
    let live: Live | null = null, atBat = false, options: AtBatOptions = {};
    const setCount = () => { const [b, s] = [balls, strikes]; hooks.hud(h => ({...h, balls: b, strikes: s})); };
    const reveal = (pitchInfo: Live) => hooks.hud(h => ({...h, speed: pitchInfo.speed, pitchName: pitchInfo.name}));
    const finishAtBat = (time: number, update: (s: BatStats) => BatStats, outcome: Outcome) => tl().at(time, () => {
      live = null; atBat = false; hooks.stats(update); hooks.hud(h => ({...h, playing: false})); options.onEnd?.(outcome);
    });
    // 공 하나를 던진다. 스윙하지 않으면 플레이트 통과 직후 볼·스트라이크를 판정한다.
    const livePitch = (start: number) => {
      const type = weighted(pitchTypes.map(t => [t, t.weight] as [typeof t, number]));
      // 구속 능력치 70을 기준으로 1점당 0.35km/h씩 조정한다.
      const shift = options.velocity === undefined ? 0 : (options.velocity - 70) * .35;
      const speed = Math.round(type.min + Math.random() * (type.max - type.min) + shift), total = 18.45 / (speed / 3.6);
      const release = start + .7, plateFraction = 17.4 / 18.45, plate = release + total * plateFraction;
      const from = V(.35, 2.05, 17.4);
      // 원하는 통과 지점을 먼저 정하고, 휘는 만큼을 빼서 포수 쪽 목표를 역산한다.
      const wantZone = Math.random() < ZONE_RATE, outByX = Math.random() < .5;
      const crossX = wantZone || !outByX ? (Math.random() - .5) * 2 * ZONE.half * .9 : (Math.random() < .5 ? -1 : 1) * (ZONE.half + .1 + Math.random() * .25);
      const crossY = wantZone || outByX ? ZONE.low + .05 + Math.random() * (ZONE.high - ZONE.low - .1) : Math.random() < .5 ? ZONE.low - .12 - Math.random() * .25 : ZONE.high + .1 + Math.random() * .3;
      const bend = type.arc * 4 * plateFraction * (1 - plateFraction);
      const end = V(0, 0, -1.05);
      end.x = from.x + (crossX - from.x) / plateFraction;
      end.y = from.y + (crossY - bend - from.y) / plateFraction;
      const info: Live = {release, plate, inZone: Math.abs(crossX) <= ZONE.half && crossY >= ZONE.low && crossY <= ZONE.high, swung: false, name: type.name, speed};
      tl().add(start, .7, p => { pitcher.body.rotation.x = p < .6 ? -.25 * Math.sin(p / .6 * Math.PI / 2) : -.25 + .75 * ((p - .6) / .4); });
      tl().add(release, .5, p => { pitcher.body.rotation.x = .5 * (1 - p); });
      tl().at(start, () => { live = info; batPivot.quaternion.copy(stance); hooks.hud(h => ({...h, feedback: null, result: null, speed: null, pitchName: null})); });
      tl().at(release, () => { ball.visible = true; ball.position.copy(from); resetTrail(); });
      // 맞힌 뒤에는 타구 연출이 공을 넘겨받는다(live가 바뀌거나 비워짐). 헛스윙이면 포수 쪽으로 계속 날아간다.
      tl().add(release, total, p => { if (live !== info) return; ball.position.lerpVectors(from, end, p); ball.position.y += type.arc * 4 * p * (1 - p); });
      tl().at(plate + .35, () => { if (live === info && !info.swung) settle(info, info.inZone ? 'strike' : 'ball', false); });
    };
    // 투구 하나가 끝났을 때 카운트를 반영하고 다음 공이나 타석 종료를 정한다.
    const settle = (info: Live, call: 'ball' | 'strike' | 'foul', swung: boolean) => {
      ball.visible = false; reveal(info);
      if (call === 'ball') balls++; else if (call === 'strike' || strikes < 2) strikes++;
      setCount();
      if (call !== 'foul') hooks.hud(h => ({...h, feedback: h.feedback ?? (call === 'ball' ? '볼' : '스트라이크')}));
      const now = clock;
      if (balls >= 4) {
        result(now + .3, '볼넷');
        tl().at(now + .6, () => { bat.visible = false; camMode = 'follow'; focus = 'runner'; });
        run(batter, batter.home, BASES[1], now + .6, 5);
        finishAtBat(now + 5.8, s => ({...s, pa: s.pa + 1, bb: s.bb + 1}), 'walk');
      } else if (strikes >= 3) {
        result(now + .2, swung ? '헛스윙 삼진' : '루킹 삼진');
        finishAtBat(now + 1.4, s => ({...s, pa: s.pa + 1, k: s.k + 1}), 'strikeout');
      } else livePitch(now + 1.3);
    };
    // 키를 누른 실제 시각(마지막 프레임 이후 경과분 포함)으로 판정한다.
    const inputClock = () => clock + Math.min(.25, (performance.now() - last) / 1000) * playbackSpeed;
    const swingNow = () => {
      const info = live, now = inputClock();
      // 와인드업 초반 연타와, 공이 이미 포수 미트에 들어간 뒤의 스윙은 무시한다.
      if (!batting || !info || info.swung || now < info.release - .3 || now + SWING_TO_CONTACT > info.plate + .3) return;
      info.swung = true;
      tl().add(now, .3, swing);
      const error = now + SWING_TO_CONTACT - info.plate, miss = Math.abs(error) + (info.inZone ? 0 : CHASE_PENALTY);
      const grade = miss <= TIMING.perfect ? 'perfect' : miss <= TIMING.good ? 'good' : miss <= TIMING.weak ? 'weak' : miss <= TIMING.foul ? 'foul' : 'whiff';
      const timing = miss <= TIMING.perfect ? '완벽한 타이밍!' : `${error < 0 ? '빠름' : '늦음'} ${Math.round(Math.abs(error) * 1000)}ms`;
      hooks.hud(h => ({...h, feedback: grade === 'whiff' ? `헛스윙 · ${timing}` : grade === 'foul' ? `파울 · ${timing}` : timing}));
      if (grade === 'whiff') { tl().at(info.plate + .35, () => settle(info, 'strike', true)); return; }
      const hit = Math.max(info.plate, now + SWING_TO_CONTACT * .5);
      if (grade === 'foul') {
        // 빠르면 3루 쪽(+x), 늦으면 1루 쪽(-x) 뒤로 넘어간다.
        const to = V((error < 0 ? 1 : -1) * (8 + Math.random() * 10), 0, -14);
        tl().add(hit, 1.4, p => { ball.position.lerpVectors(contactPoint, to, p); ball.position.y = contactPoint.y + 9 * 4 * p * (1 - p) + (1 - p) * .2; });
        tl().at(hit + 1.5, () => settle(info, 'foul', true));
        return;
      }
      const outcome = options.decide ? options.decide(grade) : weighted(contactTable[grade]);
      tl().at(hit, () => { reveal(info); live = null; });
      inPlay[outcome](hit);
      const hitKind = outcome === 'groundout' || outcome === 'flyout' ? null : outcome;
      finishAtBat(timeline.end + .8, s => ({...s, pa: s.pa + 1, hits: s.hits + (hitKind ? 1 : 0), hr: s.hr + (hitKind === 'homerun' ? 1 : 0)}), outcome);
    };
    const batApi = {
      start: (startOptions: AtBatOptions = {}) => {
        if (atBat) return;
        options = startOptions;
        batting = true; atBat = true; reset(); live = null; timeline = new Timeline();
        [balls, strikes] = options.fullCount ? [3, 2] : [0, 0];
        hooks.hud({...freshHud, playing: true, balls, strikes}); snapCamera(); livePitch(.8);
      },
      swing: swingNow,
      busy: () => atBat,
      stop: () => { batting = false; atBat = false; live = null; timeline = new Timeline(); reset(); snapCamera(); hooks.hud(freshHud); },
    };

    // ── 카메라 ──
    const camPos = V(0, 0, 0), camLook = V(0, 0, 0), wantPos = V(0, 0, 0), wantLook = V(0, 0, 0);
    // 투구는 중계 화면처럼 중견수 쪽 망원(투수에 타자가 가리지 않게 3루 쪽으로 비킴), 타구는 홈 뒤 높은 곳에서 따라간다.
    // 직접 타격은 포수 뒤 타자 시점(포수·심판은 숨긴다).
    const pitchFov = 13, followFov = 42, batterFov = 38;
    const pitchView = () => { wantPos.set(2.2, 5, 62); wantLook.set(0, 1.1, 0); };
    const batterView = () => { wantPos.set(-.45, 1.85, -4.3); wantLook.set(0, 1.2, 12); };
    const fixedView = () => camMode === 'batter' ? batterView() : pitchView();
    const fovFor = () => camMode === 'pitch' ? pitchFov : camMode === 'batter' ? batterFov : followFov;
    const snapCamera = () => { fixedView(); camPos.copy(wantPos); camLook.copy(wantLook); camera.fov = fovFor(); camera.updateProjectionMatrix(); };

    const playWatch = (outcome: Outcome) => {
      batting = false; atBat = false; reset(); balls = 0; strikes = 0; live = null; timeline = new Timeline();
      hooks.hud({...freshHud, playing: true});
      scripts[outcome]();
      timeline.at(timeline.end + 1, () => hooks.hud(h => ({...h, playing: false})));
      snapCamera();
    };

    snapCamera(); reset();
    // 개발 서버에서만: 자동 점검이 정확한 순간에 스윙할 수 있도록 플레이트 도달까지 남은 실제 시간을 알려준다.
    if (process.env.NODE_ENV !== 'production') (window as unknown as Record<string, unknown>).__atBatDebug = {
      untilPlate: () => live && !live.swung ? (live.plate - inputClock()) / playbackSpeed : null,
    };

    const resize = () => {
      const width = host.clientWidth, height = host.clientHeight;
      renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize); observer.observe(host); resize();

    frame = 0;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      // 느린 기기에서도 실제 시간대로 진행한다(탭 전환 등 큰 공백만 자른다).
      const dt = Math.min(.25, (now - last) / 1000); last = now;
      clock += dt * playbackSpeed;
      timeline.update(clock);
      // 이동 방향을 바라보고 다리를 움직인다.
      for (const figure of everyone) {
        const position = figure.group.position, moved = Math.hypot(position.x - figure.prev.x, position.z - figure.prev.z);
        if (moved > .002) {
          figure.group.rotation.y = Math.atan2(position.x - figure.prev.x, position.z - figure.prev.z);
          const swingLeg = Math.sin(clock * 14) * .7; figure.legs[0].rotation.x = swingLeg; figure.legs[1].rotation.x = -swingLeg;
        } else figure.legs.forEach(leg => leg.rotation.x *= .8);
        figure.prev.copy(position);
      }
      // 공 그림자·궤적
      ballShadow.visible = ball.visible; ballShadow.position.set(ball.position.x, .02, ball.position.z);
      trail.visible = ball.visible;
      trailPoints.copyWithin(3, 0, (trailLength - 1) * 3); trailPoints.set([ball.position.x, ball.position.y, ball.position.z], 0);
      trailGeometry.attributes.position.needsUpdate = true;
      if (camMode !== 'follow') fixedView();
      else {
        const target = focus === 'runner' ? batter.group.position : ball.position, distance = Math.hypot(target.x, target.z);
        wantPos.set(target.x * .35, 12 + distance * .3, -15 - distance * .06);
        wantLook.set(target.x, Math.min(target.y, 12) * .6, target.z);
      }
      const k = 1 - Math.exp(-dt * (camMode === 'follow' ? 2.6 : 6));
      camPos.lerp(wantPos, k); camLook.lerp(wantLook, k);
      const fov = fovFor();
      if (Math.abs(camera.fov - fov) > .01) { camera.fov += (fov - camera.fov) * (1 - Math.exp(-dt * 3)); camera.updateProjectionMatrix(); }
      camera.position.copy(camPos); camera.lookAt(camLook);
      renderer.render(scene, camera);
    };
    frame = requestAnimationFrame(loop);

    return {
      playWatch,
      startAtBat: batApi.start,
      swing: batApi.swing,
      busy: batApi.busy,
      stop: batApi.stop,
      setSpeed: (value: number) => { playbackSpeed = value; },
      dispose: () => {
    cancelAnimationFrame(frame); observer.disconnect();
      scene.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          object.geometry.dispose();
          for (const material of [object.material].flat()) { (material as THREE.MeshStandardMaterial).map?.dispose(); material.dispose(); }
        }
      });
      renderer.dispose(); host.removeChild(renderer.domElement);
      },
    };
}
