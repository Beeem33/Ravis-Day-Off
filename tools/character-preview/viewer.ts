import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { materials } from './build';
import { unpack, type Packed } from './pack';

type Who = 'enemy' | 'coworker';
declare const MEN: Record<Who, { now: Packed; better: Packed }>;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('view');
const R = new THREE.WebGLRenderer({ canvas, antialias: true });
R.setPixelRatio(Math.min(devicePixelRatio, 2));
R.toneMapping = THREE.ACESFilmicToneMapping;
R.shadowMap.enabled = true;
R.shadowMap.type = THREE.PCFSoftShadowMap;
R.setScissorTest(true);

const scene = new THREE.Scene();
const pm = new THREE.PMREMGenerator(R);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
const sky = new THREE.HemisphereLight(0xdfe8f5, 0x5a5248, 1);
const key = new THREE.DirectionalLight(0xfff1de, 3);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 1.4, bottom: -1.2, near: 0.5, far: 9 });
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.006;
key.target.position.set(0, 0.9, 0);
const rim = new THREE.DirectionalLight(0x9fc0ff, 2);
rim.position.set(-3, 2.6, -2.4);
scene.add(sky, key, key.target, rim);
const ground = new THREE.Mesh(new THREE.CircleGeometry(1.1, 72).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5d646d, roughness: 0.9 }));
ground.receiveShadow = true;
scene.add(ground);

const LIGHTS = {
  studio: { back: 0x59616b, key: 0xfff1de, k: 2.6, at: [1.7, 3, 3], sky: 0.7, rim: 1.8, env: 0.45, exp: 1 },
  office: { back: 0x8b9298, key: 0xf4f8ff, k: 1.3, at: [0.4, 4.5, 1.4], sky: 1.5, rim: 0.5, env: 0.8, exp: 1 },
  night: { back: 0x14171d, key: 0xffb877, k: 2.2, at: [2.8, 2.2, 1.4], sky: 0.16, rim: 3, env: 0.12, exp: 1.05 }
} as const;
function light(name: keyof typeof LIGHTS): void {
  const L = LIGHTS[name];
  scene.background = new THREE.Color(L.back);
  key.color.setHex(L.key);
  key.intensity = L.k;
  key.position.set(L.at[0], L.at[1], L.at[2]);
  sky.intensity = L.sky;
  rim.intensity = L.rim;
  scene.environmentIntensity = L.env;
  R.toneMappingExposure = L.exp;
}

const M = materials();
function build(p: Packed): THREE.Group {
  const g = new THREE.Group();
  for (const c of p.chunks) {
    const l = c.look;
    const m = l
      ? new THREE.MeshStandardMaterial({ color: l.color, roughness: l.rough, metalness: l.metal, emissive: l.emissive ?? 0, vertexColors: c.col.length > 0, side: l.double ? THREE.DoubleSide : THREE.FrontSide, transparent: (l.opacity ?? 1) < 1, opacity: l.opacity ?? 1 })
      : M[c.mat];
    const o = new THREE.Mesh(unpack(c), m);
    o.castShadow = o.receiveShadow = true;
    g.add(o);
  }
  g.visible = false;
  scene.add(g);
  return g;
}
const men = { enemy: { now: build(MEN.enemy.now), better: build(MEN.enemy.better) }, coworker: { now: build(MEN.coworker.now), better: build(MEN.coworker.better) } };

const cam = new THREE.PerspectiveCamera(30, 1, 0.02, 40);
const orbit = new OrbitControls(cam, canvas);
orbit.enableDamping = true;
orbit.minDistance = 0.3;
orbit.maxDistance = 7;
orbit.maxPolarAngle = 1.75;

const state: { who: Who; both: boolean; shot: string; light: keyof typeof LIGHTS; spin: boolean } = { who: 'enemy', both: true, shot: 'body', light: 'studio', spin: false };
const SHOTS: Record<string, { at: number[]; dir: number[]; w: number; h: number }> = {
  body: { at: [0, 0.89, 0], dir: [0.22, 0.09, 1], w: 0.92, h: 1.95 },
  face: { at: [0, 1.645, 0.02], dir: [0.42, 0.03, 1], w: 0.33, h: 0.42 },
  outfit: { at: [0, 1.2, 0], dir: [0.25, 0.06, 1], w: 0.66, h: 0.8 },
  back: { at: [0, 0.89, 0], dir: [-0.35, 0.09, -1], w: 0.92, h: 1.95 },
  hands: { at: [0.25, 0.83, 0.03], dir: [1, 0.14, 0.72], w: 0.3, h: 0.36 }
};
const want = { on: false, p: new THREE.Vector3(), t: new THREE.Vector3() };
function pane(): { w: number; h: number } { const w = canvas.clientWidth, h = canvas.clientHeight; return { w: state.both ? w / 2 : w, h }; }
function frame(now = false): void {
  const s = SHOTS[state.shot], q = pane(), a = q.w / q.h, t = Math.tan((cam.fov * Math.PI) / 360);
  const d = Math.max(s.h / 2 / t, s.w / 2 / t / a);
  want.t.fromArray(s.at);
  want.p.fromArray(s.dir).normalize().multiplyScalar(d).add(want.t);
  want.on = true;
  if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) { cam.position.copy(want.p); orbit.target.copy(want.t); want.on = false; }
}
canvas.addEventListener('pointerdown', () => (want.on = false));
canvas.addEventListener('wheel', () => (want.on = false), { passive: true });

function show(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-set]')) { const [k, v] = b.dataset.set!.split('='); b.setAttribute('aria-pressed', String(String(state[k as keyof typeof state]) === v)); }
  document.body.classList.toggle('both', state.both);
  $('nowTris').textContent = Math.round(MEN[state.who].now.tris).toLocaleString('en') + ' triangles';
  $('betterTris').textContent = Math.round(MEN[state.who].better.tris).toLocaleString('en') + ' triangles';
  light(state.light);
}
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-set]');
  if (!b) return;
  const [k, v] = b.dataset.set!.split('=');
  Object.assign(state, { [k]: k === 'both' || k === 'spin' ? (k === 'spin' ? !state.spin : v === 'true') : v });
  show();
  if (k === 'shot' || k === 'both') frame();
});

let last = 0, turn = 0;
function tick(t = 0): void {
  const dt = Math.min(0.1, (t - last) / 1000);
  last = t;
  const W = canvas.clientWidth, H = canvas.clientHeight, pr = R.getPixelRatio();
  if (canvas.width !== Math.floor(W * pr) || canvas.height !== Math.floor(H * pr)) { R.setSize(W, H, false); if (!want.on) frame(true); }
  if (want.on) {
    const k = 1 - Math.exp(-dt * 7);
    cam.position.lerp(want.p, k);
    orbit.target.lerp(want.t, k);
    if (cam.position.distanceTo(want.p) < 0.002) want.on = false;
  }
  if (state.spin) turn += dt * 0.6;
  orbit.update();
  const q = pane();
  cam.aspect = q.w / q.h;
  cam.updateProjectionMatrix();
  const m = men[state.who];
  for (const w of Object.values(men)) w.now.visible = w.better.visible = false;
  m.now.rotation.y = m.better.rotation.y = turn;
  const draw = (g: THREE.Group, x: number): void => { g.visible = true; R.setViewport(x, 0, q.w, q.h); R.setScissor(x, 0, q.w, q.h); R.render(scene, cam); g.visible = false; };
  if (state.both) { draw(m.now, 0); draw(m.better, q.w); } else draw(m.better, 0);
}
const loop = (t: number): void => { tick(t); requestAnimationFrame(loop); };
show();
frame(true);
requestAnimationFrame(loop);
Object.assign(window, { preview: { state, show, frame, tick, cam, orbit } });
