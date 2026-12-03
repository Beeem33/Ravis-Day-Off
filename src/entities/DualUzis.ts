import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FirstPersonArms, grip, type Grip } from './RaviVisual';
import { BarrelHeat } from '../fx/BarrelHeat';

/**
 * Two Uzis, one in each hand: Level 17's guns. Left mouse fires the left
 * one, right mouse the right, both together both; each a stream of 9mm at
 * twenty rounds a second from its own thirty-two round magazine, and R (or
 * both running dry) reloads the pair.
 *
 * The model is built round the hand that holds it: a stamped-steel receiver
 * with its pressed side channels, the ribbed top cover with the cocking knob
 * in its slot, front and rear sights in their guards, the knurled barrel nut
 * and the short barrel; under it the trigger housing, the big trigger guard
 * and the trigger blade hung from the housing where the index finger hooks
 * it, the deep pistol grip the fingers close round with the magazine up
 * through it, the grip safety, selector and magazine catch, and the folded
 * stock along its belly.
 *
 * Gun frame: muzzle down −Z, up +Y; the hand's wrist sits behind the grip at
 * about (±0.03, −0.085, 0.094).
 */

type Bucket = THREE.BufferGeometry[];
type MatName = 'steel' | 'dark' | 'grip' | 'bright' | 'black' | 'mag';

let mats: Record<MatName, THREE.MeshStandardMaterial> | null = null;

function noiseTex(base: string, n: number, light: number, size = 128): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) {
    const v = Math.floor(Math.random() * light);
    g.fillStyle = `rgba(${v},${v},${v + 4},${0.08 + Math.random() * 0.12})`;
    g.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function materials(): Record<MatName, THREE.MeshStandardMaterial> {
  if (mats) return mats;
  // The grip panels' moulded checkering
  const gc = document.createElement('canvas');
  gc.width = gc.height = 64;
  const gg = gc.getContext('2d')!;
  gg.fillStyle = '#2a2623';
  gg.fillRect(0, 0, 64, 64);
  gg.strokeStyle = 'rgba(96,90,84,0.75)';
  gg.lineWidth = 1;
  for (let i = -64; i < 64; i += 6) {
    gg.beginPath();
    gg.moveTo(i, 0);
    gg.lineTo(i + 64, 64);
    gg.moveTo(i + 64, 0);
    gg.lineTo(i, 64);
    gg.stroke();
  }
  const gt = new THREE.CanvasTexture(gc);
  gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
  gt.repeat.set(3, 6);
  gt.colorSpace = THREE.SRGBColorSpace;
  // Parkerized steel: grey, a little worn, enough diffuse to read in a dark corridor
  mats = {
    steel: new THREE.MeshStandardMaterial({ color: 0xffffff, map: noiseTex('#5a5f66', 600, 160), roughness: 0.55, metalness: 0.38 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x2c2e32, roughness: 0.6, metalness: 0.4 }),
    grip: new THREE.MeshStandardMaterial({ color: 0xffffff, map: gt, roughness: 0.82, metalness: 0.02 }),
    bright: new THREE.MeshStandardMaterial({ color: 0xb4b8be, roughness: 0.32, metalness: 0.8 }),
    black: new THREE.MeshStandardMaterial({ color: 0x060607, roughness: 0.8, metalness: 0.1 }),
    mag: new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.45, metalness: 0.55 })
  };
  return mats;
}

export interface UziModel {
  group: THREE.Group;
  /** The cocking knob on the top cover: its z is KNOB_REST forward, KNOB_REST + KNOB_TRAVEL racked. */
  knob: THREE.Object3D;
  /** The trigger blade, on its pivot (rotation.x < 0 pulls it). */
  trigger: THREE.Object3D;
  /** The magazine (out and back at a reload). */
  mag: THREE.Object3D;
  muzzle: THREE.Object3D;
  flash: THREE.Sprite;
}

/** The knob forward in its slot, and how far back it racks. */
export const KNOB_REST = -0.022;
export const KNOB_TRAVEL = 0.074;
/** The knob's front face, mid-height, at rest (what hooks on the other gun's rear sight), and the back edge of those sight ears. */
const KNOB_HOOK = new THREE.Vector3(0, 0.077, KNOB_REST - 0.008);
const SIGHT_CATCH = new THREE.Vector3(0, 0.083, 0.065);

let flashTex: THREE.CanvasTexture | null = null;
function flashTexture(): THREE.CanvasTexture {
  if (flashTex) return flashTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 60);
  r.addColorStop(0, 'rgba(255,255,235,1)');
  r.addColorStop(0.2, 'rgba(255,220,140,0.9)');
  r.addColorStop(0.5, 'rgba(255,140,40,0.35)');
  r.addColorStop(1, 'rgba(255,90,10,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  // Star points
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(255,230,170,0.8)';
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(64, 64);
    g.lineTo(64 + Math.cos(a) * 62, 64 + Math.sin(a) * 62);
    g.stroke();
  }
  flashTex = new THREE.CanvasTexture(c);
  return flashTex;
}

/** A side profile (gun z, gun y) pressed out `w` thick across x, centred on x = 0. */
function profile(pts: [number, number][], w: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  // (shape x is −z: turned a quarter about y below, it comes out as +z)
  s.moveTo(-pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(-pts[i][0], pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.rotateY(Math.PI / 2);
  g.translate(-w / 2, 0, 0);
  return g;
}

export function uziModel(): UziModel {
  const M = materials();
  const group = new THREE.Group();
  const B: Record<MatName, Bucket> = { steel: [], dark: [], grip: [], bright: [], black: [], mag: [] };
  const put = (b: Bucket, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
    b.push(g.index ? g.toNonIndexed() : g);
  };
  const box = (b: Bucket, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => put(b, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  const rbox = (b: Bucket, w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx = 0): void => put(b, new RoundedBoxGeometry(w, h, d, 3, r), x, y, z, rx);
  const tubeZ = (b: Bucket, r: number, len: number, x: number, y: number, z: number, seg = 16): void => put(b, new THREE.CylinderGeometry(r, r, len, seg), x, y, z, Math.PI / 2);
  const tubeX = (b: Bucket, r: number, len: number, x: number, y: number, z: number, seg = 10): void => put(b, new THREE.CylinderGeometry(r, r, len, seg), x, y, z, 0, 0, Math.PI / 2);
  const bar = (b: Bucket, pts: [number, number][], r: number, x = 0): void => {
    const curve = new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(x, y, z)));
    put(b, new THREE.TubeGeometry(curve, 28, r, 7, false), 0, 0, 0);
  };

  // ---- Receiver: the stamped body (y 0.002–0.054, z −0.185–0.085), its top cover proud of it
  rbox(B.steel, 0.048, 0.052, 0.27, 0.005, 0, 0.028, -0.05);
  rbox(B.steel, 0.05, 0.014, 0.25, 0.004, 0, 0.06, -0.06);
  // The top cover's ribs ahead of the knob's slot, and the slot itself
  for (let z = -0.172; z <= -0.05; z += 0.012) box(B.dark, 0.046, 0.0024, 0.0045, 0, 0.0672, z);
  box(B.black, 0.009, 0.0022, 0.104, 0, 0.0672, 0.012);
  for (const s of [-1, 1]) box(B.dark, 0.01, 0.0022, 0.104, s * 0.0115, 0.0671, 0.012);
  // The pressed channels down each side, the ejection port on the right with the bolt in it, rivets
  for (const s of [-1, 1]) {
    box(B.dark, 0.002, 0.006, 0.23, s * 0.0242, 0.014, -0.055);
    box(B.dark, 0.002, 0.006, 0.23, s * 0.0242, 0.043, -0.055);
    for (const z of [-0.165, -0.12, 0.03, 0.07]) put(B.bright, new THREE.CylinderGeometry(0.0022, 0.0022, 0.003, 8), s * 0.0252, 0.029, z, 0, 0, Math.PI / 2);
  }
  box(B.black, 0.003, 0.02, 0.054, 0.0236, 0.029, -0.078);
  box(B.bright, 0.002, 0.014, 0.046, 0.0244, 0.029, -0.078);
  box(B.dark, 0.0025, 0.0035, 0.06, 0.0246, 0.0405, -0.078);
  box(B.dark, 0.0025, 0.0035, 0.06, 0.0246, 0.0175, -0.078);
  // The end plate at the back, and the stock's hinge under it
  box(B.steel, 0.05, 0.05, 0.006, 0, 0.03, 0.086);
  tubeX(B.dark, 0.006, 0.054, 0, 0.004, 0.084);
  // ---- Sights: the rear in its two ears at the back, the front post in its guard
  box(B.steel, 0.03, 0.006, 0.016, 0, 0.069, 0.058);
  for (const s of [-1, 1]) box(B.steel, 0.006, 0.018, 0.012, s * 0.012, 0.078, 0.058);
  box(B.dark, 0.014, 0.012, 0.003, 0, 0.077, 0.058);
  box(B.steel, 0.03, 0.006, 0.018, 0, 0.069, -0.166);
  for (const s of [-1, 1]) box(B.steel, 0.006, 0.022, 0.014, s * 0.012, 0.081, -0.166);
  box(B.bright, 0.0035, 0.017, 0.004, 0, 0.08, -0.166);
  // ---- The barrel nut, knurled, and the barrel out of it, its crown and bore
  tubeZ(B.steel, 0.019, 0.028, 0, 0.03, -0.199, 22);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    box(B.dark, 0.0035, 0.003, 0.026, Math.cos(a) * 0.019, 0.03 + Math.sin(a) * 0.019, -0.199, 0, 0, a);
  }
  tubeZ(B.steel, 0.0085, 0.052, 0, 0.03, -0.238, 14);
  // The suppressor, threaded on over the muzzle: a long matt can, its collar, rings round it, the end cap and its bore
  tubeZ(B.dark, 0.0118, 0.014, 0, 0.03, -0.26, 16);
  tubeZ(B.mag, 0.0165, 0.168, 0, 0.03, -0.349, 22);
  for (const z of [-0.29, -0.40]) tubeZ(B.dark, 0.0172, 0.004, 0, 0.03, z, 22);
  tubeZ(B.dark, 0.0158, 0.008, 0, 0.03, -0.437, 22);
  tubeZ(B.black, 0.0052, 0.002, 0, 0.03, -0.4415, 10);
  // A sling loop on the nut, and one at the back on the left
  put(B.steel, new THREE.TorusGeometry(0.007, 0.0016, 5, 12), -0.02, 0.012, -0.199, 0, Math.PI / 2, 0);
  put(B.steel, new THREE.TorusGeometry(0.008, 0.0016, 5, 12), -0.027, 0.02, 0.072, 0, Math.PI / 2, 0);

  // ---- The trigger housing under the receiver: the grip, the guard and the trigger hang off it
  rbox(B.dark, 0.036, 0.01, 0.16, 0.003, 0, -0.003, 0.005);
  // The grip: deep front to back (the magazine's up through it), the fingers closing round its front
  rbox(B.steel, 0.033, 0.132, 0.066, 0.006, 0, -0.072, 0.031);
  for (const s of [-1, 1]) box(B.grip, 0.003, 0.108, 0.054, s * 0.0168, -0.072, 0.031);
  // Its foot round the magazine well, the grip safety down its back, the magazine catch low on the left
  box(B.steel, 0.036, 0.008, 0.07, 0, -0.139, 0.031);
  box(B.dark, 0.02, 0.078, 0.008, 0, -0.05, 0.067, -0.08);
  box(B.dark, 0.005, 0.012, 0.014, -0.0185, -0.124, 0.046);
  // The selector on the left, over the thumb, and its pivot
  put(B.dark, new THREE.CylinderGeometry(0.0045, 0.0045, 0.003, 10), -0.0185, -0.01, 0.022, 0, 0, Math.PI / 2);
  box(B.dark, 0.003, 0.0055, 0.022, -0.0195, -0.012, 0.012, 0.35);
  // The trigger guard: a big steel loop out of the housing's front, down, and back into the grip under the finger
  bar(B.steel, [[-0.064, -0.004], [-0.068, -0.026], [-0.061, -0.047], [-0.044, -0.057], [-0.022, -0.058], [-0.006, -0.055], [0.0, -0.05]], 0.0032);
  box(B.steel, 0.008, 0.006, 0.012, 0, -0.008, -0.063);

  // ---- The folded stock along its belly: an arm each side, the butt plate turned up under the barrel nut
  for (const s of [-1, 1]) box(B.steel, 0.004, 0.008, 0.25, s * 0.0215, -0.004, -0.055);
  rbox(B.steel, 0.05, 0.03, 0.006, 0.003, 0, -0.014, -0.181);
  box(B.black, 0.044, 0.024, 0.004, 0, -0.014, -0.177);

  const add = (b: Bucket, m: THREE.Material, parent: THREE.Object3D = group): void => {
    if (!b.length) return;
    const g = mergeGeometries(b, false);
    if (!g) return;
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    parent.add(mesh);
  };
  (Object.keys(B) as MatName[]).forEach((k) => add(B[k], M[k]));

  // The knob (it racks): a ridged block on a plate that runs in the slot, a mushroom cap on top
  const knob = new THREE.Group();
  {
    const kb: Bucket = [];
    const kd: Bucket = [];
    box(kb, 0.016, 0.003, 0.022, 0, 0.0695, 0);
    box(kd, 0.011, 0.012, 0.015, 0, 0.0765, 0);
    for (const z of [-0.005, 0, 0.005]) box(kb, 0.0125, 0.0018, 0.0022, 0, 0.0805, z);
    put(kb, new THREE.CylinderGeometry(0.0075, 0.007, 0.0035, 12), 0, 0.0835, 0);
    const a = new THREE.Mesh(mergeGeometries(kb, false)!, M.bright);
    const b = new THREE.Mesh(mergeGeometries(kd, false)!, M.dark);
    for (const m of [a, b]) {
      m.frustumCulled = false;
      knob.add(m);
    }
  }
  knob.position.z = KNOB_REST;
  group.add(knob);

  // The trigger blade, hung on its pin in the housing: the front of it curved for the finger
  const trigger = new THREE.Group();
  trigger.position.set(0, -0.006, -0.018);
  {
    const blade = profile(
      [
        [-0.004, 0.002],
        [-0.003, -0.012],
        [-0.006, -0.026],
        [-0.0105, -0.04],
        [-0.0075, -0.046],
        [-0.001, -0.036],
        [0.003, -0.018],
        [0.004, 0.002]
      ],
      0.0065
    );
    const tm = new THREE.Mesh(blade, M.steel);
    tm.frustumCulled = false;
    trigger.add(tm);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.0022, 0.0022, 0.038, 8), M.dark);
    pin.rotation.z = Math.PI / 2;
    pin.position.y = -0.0005;
    pin.frustumCulled = false;
    trigger.add(pin);
  }
  group.add(trigger);

  // The magazine (it comes out): up through the grip, a hand's width of it below, its base plate
  const mag = new THREE.Group();
  {
    const mg: Bucket = [];
    // (the extended one: fifty rounds, a long hand's length of it out under the grip)
    box(mg, 0.024, 0.29, 0.031, 0, -0.14, 0.031);
    box(mg, 0.03, 0.01, 0.038, 0, -0.288, 0.031);
    for (const s of [-1, 1]) {
      box(mg, 0.002, 0.11, 0.004, s * 0.0125, -0.215, 0.031);
      for (const y of [-0.17, -0.2, -0.23, -0.26]) box(mg, 0.0015, 0.003, 0.02, s * 0.0124, y, 0.031);
    }
    const magMesh = new THREE.Mesh(mergeGeometries(mg, false)!, M.mag);
    magMesh.frustumCulled = false;
    mag.add(magMesh);
    // The top round, brass, showing as the magazine's out
    const round = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.02, 8), new THREE.MeshStandardMaterial({ color: 0xc8a050, roughness: 0.3, metalness: 0.9 }));
    round.rotation.x = Math.PI / 2;
    round.position.set(0, 0.006, 0.031);
    round.frustumCulled = false;
    mag.add(round);
  }
  group.add(mag);
  // A stamp on its left side
  {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 48;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(210,214,220,0.85)';
    g.font = 'bold 26px monospace';
    g.fillText('UZI  SMG  9mm', 10, 32);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.017), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, metalness: 0.4, depthWrite: false }));
    decal.position.set(-0.0262, 0.029, -0.12);
    decal.rotation.y = -Math.PI / 2;
    decal.frustumCulled = false;
    group.add(decal);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.03, -0.443);
  group.add(muzzle);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), color: 0xffe0a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  flash.scale.setScalar(0.06);
  flash.position.copy(muzzle.position).add(new THREE.Vector3(0, 0, -0.012));
  group.add(flash);
  return { group, knob, trigger, mag, muzzle, flash };
}

/**
 * His hands on them, in each gun's own frame: the right wrapped round its
 * grip as on a pistol (the back of the hand running forward along it, the
 * palm against its right side, the trigger finger hooked on the trigger);
 * the left the mirror of it.
 */
export const UZI_GRIP_R: Grip = grip([0.03, -0.085, 0.094], [0.04, 0.2, -0.98], [-1, 0, -0.1], [0.25, -0.5, 0.83], {
  fingers: [[22, 52, 40], [78, 62, 40], [80, 62, 40], [78, 62, 40]],
  thumb: [0.2, -0.05, 0.1],
  spread: 3
});
export const UZI_GRIP_L: Grip = grip([-0.03, -0.085, 0.094], [-0.04, 0.2, -0.98], [1, 0, -0.1], [-0.25, -0.5, 0.83], {
  fingers: [[22, 52, 40], [78, 62, 40], [80, 62, 40], [78, 62, 40]],
  thumb: [0.2, -0.05, 0.1],
  spread: 3
});

export type UziSide = 'l' | 'r';

/** A gun's place in the viewmodel: where it is and how it's turned, in the camera's frame. */
interface Pose {
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

const ease = (x: number): number => x * x * (3 - 2 * x);
const c01 = (x: number): number => Math.min(1, Math.max(0, x));
/** 0 before a, 1 after b, eased between. */
const ramp = (k: number, a: number, b: number): number => ease(c01((k - a) / (b - a)));
const qe = (x: number, y: number, z: number, order: THREE.EulerOrder = 'XYZ'): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, order));

/**
 * Both guns held out in front of him, parented to the camera: idle sway,
 * the walk's bob, each gun's own recoil (a hard little kick up and back, the
 * trigger pulled), its flash, and the pair's reload — the empties kicked out,
 * the guns slammed down onto fresh magazines, then each cocked on the other:
 * one gun rolled over the other's front sight, its knob hooked behind it and
 * the gun shoved forward so the sight drags the knob back, and let go.
 */
export class DualUziViewmodel {
  readonly root = new THREE.Group();
  readonly guns: Record<UziSide, UziModel>;
  private holders: Record<UziSide, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private kick: Record<UziSide, number> = { l: 0, r: 0 };
  private pull: Record<UziSide, number> = { l: 0, r: 0 };
  /** Each trigger held (the scene says), for the blade going back. */
  readonly triggers: Record<UziSide, boolean> = { l: false, r: false };
  /** The empties, kicked out of the grips at the start of a reload and falling away out of frame. */
  private empties: Record<UziSide, { mesh: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; on: boolean }>;
  private flashT: Record<UziSide, number> = { l: 0, r: 0 };
  /** Each knob's rack, 0 forward … 1 all the way back, and how fast it's springing home. */
  private knobK: Record<UziSide, number> = { l: 0, r: 0 };
  private knobV: Record<UziSide, number> = { l: 0, r: 0 };
  private arms: FirstPersonArms;
  /** The cans after a long burst: the air round them wavering, smoke off the muzzles (its `smoke` goes in the scene). */
  readonly heat = new BarrelHeat();
  private mz = [new THREE.Vector3(), new THREE.Vector3()];
  /** 0 out of sight … 1 in his hands. */
  raise = 0;
  shown = false;
  /** Reloading: seconds into it, or −1. */
  reloadT = -1;
  static readonly RELOAD = 1.75;
  /**
   * The reload's beats, as fractions of it (the scene times its sounds off
   * these): the empties out, the fresh ones slammed home, each gun's knob
   * hooked and dragged back, and let go.
   */
  static readonly BEAT = { drop: 0.05, slam: 0.32, hookR: 0.46, rackR: 0.56, hookL: 0.68, rackL: 0.78 };
  /**
   * Picked up out of the crate: seconds into it, or −1. The hands come up
   * out of it with a gun each, still on its side as it lay, rolling upright
   * as they lift, and rack them.
   */
  pickT = -1;
  static readonly PICK = 1.05;
  /** Up out of the crate, as he takes them. */
  pickup(): void {
    this.pickT = 0;
    this.raise = 1;
  }
  private t = 0;
  private swayX = 0;
  private swayY = 0;
  private static tq = new THREE.Quaternion();
  private static tv = new THREE.Vector3();

  constructor(camera: THREE.Camera) {
    camera.add(this.root);
    this.guns = { l: uziModel(), r: uziModel() };
    for (const s of ['l', 'r'] as UziSide[]) {
      this.holders[s].add(this.guns[s].group);
      this.root.add(this.holders[s]);
    }
    this.arms = new FirstPersonArms(this.root, camera).set('r', this.guns.r.group, UZI_GRIP_R).set('l', this.guns.l.group, UZI_GRIP_L);
    this.root.visible = false;
    const mk = (s: UziSide) => {
      const m = this.guns[s].mag.clone(true);
      m.visible = false;
      m.traverse((o) => (o.frustumCulled = false));
      this.root.add(m);
      return { mesh: m, v: new THREE.Vector3(), spin: new THREE.Vector3(), on: false };
    };
    this.empties = { l: mk('l'), r: mk('r') };
    // A sleeve of heat round each suppressor (the can runs z −0.265 … −0.433, 0.0165 round, at y 0.03), on past its mouth
    for (const s of ['l', 'r'] as UziSide[]) this.heat.attach(this.guns[s].group, 0, 0.032, -0.25, -0.475, 0.026);
  }

  /** Where the reload is, 0..1 (or -1): each beat of it keyed off this. */
  get reloadK(): number {
    return this.reloadT < 0 ? -1 : Math.min(1, this.reloadT / DualUziViewmodel.RELOAD);
  }

  muzzleWorld(s: UziSide, out = new THREE.Vector3()): THREE.Vector3 {
    this.root.updateWorldMatrix(true, true);
    return this.guns[s].muzzle.getWorldPosition(out);
  }

  fire(s: UziSide): void {
    this.kick[s] = 1;
    this.heat.shot(s === 'l' ? 0 : 1);
    this.flashT[s] = 0.05;
    const f = this.guns[s].flash;
    f.material.rotation = Math.random() * Math.PI * 2;
    // (through the can: a small, quick flare at its mouth)
    f.scale.setScalar(0.035 + Math.random() * 0.03);
  }

  /** A pull on an empty gun: the trigger snaps back on nothing, a twitch of the wrist. */
  dry(s: UziSide): void {
    this.kick[s] = Math.max(this.kick[s], 0.25);
    this.pull[s] = 1;
  }

  startReload(): void {
    if (this.reloadT < 0) this.reloadT = 0;
  }

  /** The ready hold: out in front, a little apart, canted in. */
  private ready(s: UziSide, out: Pose, bob: number, walk: number, low: number): Pose {
    const sg = s === 'r' ? 1 : -1;
    const k = this.kick[s];
    const bx = Math.sin(bob + (s === 'r' ? 0 : Math.PI)) * 0.008 * walk;
    const by = Math.abs(Math.cos(bob)) * 0.01 * walk;
    out.p.set(sg * 0.17 + this.swayX + bx, -0.19 - low - by + this.swayY + Math.sin(this.t * 1.3 + sg) * 0.002, -0.42 + k * 0.035);
    out.q.copy(qe(k * 0.16, -sg * 0.06 + this.swayX * 2, sg * 0.03));
    return out;
  }

  /** Down at the vest for the fresh mags: muzzles up, grips in towards each other, canted out. */
  private down(s: UziSide, out: Pose): Pose {
    const sg = s === 'r' ? 1 : -1;
    out.p.set(sg * 0.1, -0.3, -0.36);
    out.q.copy(qe(-0.85, sg * 0.25, sg * 0.5));
    return out;
  }

  /** The anchor of a cocking: held in front, its muzzle turned across, rolled a little so its rear sight's offered up to the other. */
  private anchorPose(s: UziSide, out: Pose): Pose {
    const sg = s === 'r' ? 1 : -1;
    out.p.set(sg * 0.07, -0.19, -0.37);
    out.q.copy(qe(0.25, sg * 0.45, sg * 0.6, 'YXZ'));
    return out;
  }

  /**
   * The racking gun, rolled over onto its side above the anchor with its
   * knob's face hooked behind the anchor's front sight; `travel` how far
   * it's been shoved forward past that (the knob dragged back by as much).
   */
  private rackPose(s: UziSide, anchor: Pose, travel: number, out: Pose): Pose {
    const sg = s === 'r' ? 1 : -1;
    // Rolled so its top (and the knob) faces down and across onto the other, its muzzle angled across the other way
    out.q.copy(qe(0.1, sg * 0.35, sg * 1.6, 'YXZ'));
    const catchAt = DualUziViewmodel.tv.copy(SIGHT_CATCH).applyQuaternion(anchor.q).add(anchor.p);
    const hook = KNOB_HOOK.clone();
    hook.z += travel * KNOB_TRAVEL;
    // A hair proud of the sight so the two don't sink into each other
    hook.y += 0.003;
    out.p.copy(catchAt).sub(hook.applyQuaternion(out.q));
    return out;
  }

  /** Mouse movement this frame (for the sway), the player's stride and speed. */
  update(dt: number, look: { dx: number; dy: number }, bob: number, speed: number): void {
    this.t += dt;
    const want = this.shown ? 1 : 0;
    this.raise += (want - this.raise) * Math.min(1, dt * 7);
    if (this.pickT >= 0) {
      this.pickT += dt;
      if (this.pickT >= DualUziViewmodel.PICK) this.pickT = -1;
    }
    // (out of sight until his hands are down in the crate)
    this.root.visible = this.raise > 0.02 && !(this.pickT >= 0 && this.pickT < 0.2);
    const out = this.root.visible && this.raise > 0.5;
    this.heat.update(dt, out ? [this.muzzleWorld('l', this.mz[0]), this.muzzleWorld('r', this.mz[1])] : [], out);
    if (!this.root.visible) return;
    this.swayX += (-look.dx * 0.0006 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (look.dy * 0.0006 - this.swayY) * Math.min(1, dt * 8);
    const low = (1 - this.raise) * 0.35;
    const walk = Math.min(1, speed / 5);
    const B = DualUziViewmodel.BEAT;

    // The reload, k 0..1 over RELOAD:
    //   0–.10    a flick, muzzles up and in: the empties kicked out of the grips
    //   .08–.30  down to the vest, grips in; the fresh mags up into them, slammed home (.32)
    //   .36–.46  up and crossed: the right rolled over the left, its knob hooked behind the left's rear sight
    //   .46–.56  the right shoved forward: its knob dragged back; let go, it snaps home
    //   .58–.68  over the other way: the left onto the right's sight
    //   .68–.78  the left shoved forward, its knob back; let go
    //   .80–1    back out in front, a turn of the wrists
    let k = -1;
    let magIn = 1;
    if (this.reloadT >= 0) {
      const prev = this.reloadT / DualUziViewmodel.RELOAD;
      this.reloadT += dt;
      k = Math.min(1, this.reloadT / DualUziViewmodel.RELOAD);
      if (prev < B.drop && k >= B.drop) this.dropEmpties();
      magIn = k < B.drop ? 1 : k < 0.2 ? 0 : ramp(k, 0.2, B.slam - 0.01);
      if (this.reloadT >= DualUziViewmodel.RELOAD) this.reloadT = -1;
    }
    this.updateEmpties(dt);

    // The pickup: 0 down in the crate (on their sides) … 1 in front of him; the rack near the end
    const pk = this.pickT >= 0 ? ease(c01((this.pickT - 0.2) / (DualUziViewmodel.PICK - 0.35))) : 1;
    const pkRack = this.pickT >= 0 ? Math.sin(c01((this.pickT - 0.72) / 0.22) * Math.PI) : 0;

    const P: Record<UziSide, Pose> = { l: { p: new THREE.Vector3(), q: new THREE.Quaternion() }, r: { p: new THREE.Vector3(), q: new THREE.Quaternion() } };
    const tmp = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    const tmp2 = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    const blend = (out: Pose, a: Pose, b: Pose, w: number): void => {
      out.p.copy(a.p).lerp(b.p, w);
      out.q.copy(a.q).slerp(b.q, w);
    };
    // Each knob's rack this frame: held back by the hook while it's on, springing home once it's off
    const knobHeld: Record<UziSide, number | null> = { l: null, r: null };

    for (const s of ['l', 'r'] as UziSide[]) {
      this.kick[s] = Math.max(0, this.kick[s] - dt * 16);
      this.ready(s, P[s], bob, walk, low);
    }
    if (k >= 0) {
      const flick = Math.sin(c01(k / 0.1) * Math.PI) * (k < 0.1 ? 1 : 0);
      // The pair's own crossing poses, worked out once a frame
      const anchorL = this.anchorPose('l', { p: new THREE.Vector3(), q: new THREE.Quaternion() });
      const anchorR = this.anchorPose('r', { p: new THREE.Vector3(), q: new THREE.Quaternion() });
      // How far each racking gun's gone forward: on the hook, shoved, then off it
      const shoveR = ramp(k, B.hookR, B.rackR);
      const shoveL = ramp(k, B.hookL, B.rackL);
      for (const s of ['l', 'r'] as UziSide[]) {
        const sg = s === 'r' ? 1 : -1;
        const out = P[s];
        // Flick and down
        if (k < 0.36) {
          const rdy = { p: out.p.clone(), q: out.q.clone() };
          rdy.q.multiply(qe(flick * 0.55, -sg * flick * 0.2, 0));
          rdy.p.y += flick * 0.03;
          const dn = this.down(s, tmp);
          // The slam: a jolt up as the mags go home
          const slam = Math.max(0, Math.sin(c01((k - (B.slam - 0.02)) / 0.06) * Math.PI));
          dn.p.y += slam * 0.018;
          blend(out, rdy, dn, ramp(k, 0.08, 0.28));
          continue;
        }
        // Up and crossed, the right racking on the left
        const crossR = s === 'r' ? this.rackPose('r', anchorL, shoveR, tmp) : { p: anchorL.p.clone(), q: anchorL.q.clone() };
        // (after its rack the right lifts off the sight, back and up, before it rolls over to be the anchor)
        if (s === 'r' && k > B.rackR) {
          const off = ramp(k, B.rackR, B.rackR + 0.04);
          crossR.p.add(DualUziViewmodel.tv.set(0.03, 0.03, 0.03).multiplyScalar(off));
        }
        if (k < 0.58) {
          const dn = this.down(s, tmp2);
          blend(out, dn, crossR, ramp(k, 0.36, B.hookR - 0.01));
          if (s === 'r' && k >= B.hookR - 0.02) knobHeld.r = k <= B.rackR ? shoveR : null;
          continue;
        }
        // Over the other way, the left racking on the right
        const crossL = s === 'l' ? this.rackPose('l', anchorR, shoveL, tmp2) : { p: anchorR.p.clone(), q: anchorR.q.clone() };
        if (s === 'l' && k > B.rackL) {
          const off = ramp(k, B.rackL, B.rackL + 0.04);
          crossL.p.add(DualUziViewmodel.tv.set(-0.03, 0.03, 0.03).multiplyScalar(off));
        }
        if (k < 0.8) {
          blend(out, crossR, crossL, ramp(k, 0.58, B.hookL - 0.01));
          if (s === 'l' && k >= B.hookL - 0.02) knobHeld.l = k <= B.rackL ? shoveL : null;
          continue;
        }
        // Back out in front, a turn of the wrist on the way (a full spin's last quarter, unwinding)
        const w = ramp(k, 0.8, 1);
        const rdy = { p: out.p.clone(), q: out.q.clone() };
        rdy.q.multiply(qe(0, 0, -sg * (1 - w) * 0.9));
        blend(out, crossL, rdy, w);
      }
    }

    for (const s of ['l', 'r'] as UziSide[]) {
      const sg = s === 'r' ? 1 : -1;
      const h = this.holders[s];
      h.position.copy(P[s].p);
      h.quaternion.copy(P[s].q);
      if (pk < 1) {
        // Low and forward, in the crate; up and in towards him, turning upright
        const u = 1 - pk;
        h.position.x += -sg * 0.05 * u;
        h.position.y += -0.3 * u + Math.sin(pk * Math.PI) * 0.03;
        h.position.z += -0.1 * u;
        h.quaternion.multiply(qe(-0.55 * u, sg * 0.35 * u, sg * 1.45 * u));
      }
      if (pkRack > 0) h.quaternion.multiply(DualUziViewmodel.tq.setFromEuler(new THREE.Euler(pkRack * 0.12, 0, 0)));
      // The knob: held back on the hook (or by his hand at the pickup), and once it's off a spring forward with a bump
      const held = knobHeld[s] ?? (pkRack > 0 ? pkRack : null);
      if (held !== null) {
        this.knobK[s] = held;
        this.knobV[s] = 0;
      } else if (this.knobK[s] > 0 || this.knobV[s] !== 0) {
        this.knobV[s] -= dt * 260 * this.knobK[s] + dt * 18 * this.knobV[s];
        this.knobK[s] += this.knobV[s] * dt;
        if (this.knobK[s] < 0) {
          this.knobK[s] = -this.knobK[s] * 0.2;
          this.knobV[s] = Math.abs(this.knobV[s]) * 0.2;
          if (this.knobK[s] < 0.01) this.knobK[s] = this.knobV[s] = 0;
        }
      }
      this.guns[s].knob.position.z = KNOB_REST + Math.min(1, this.knobK[s]) * KNOB_TRAVEL;
      // The trigger: back while it's held (and back and forward on a dry pull)
      this.pull[s] = Math.max(0, this.pull[s] - dt * 10);
      const pulled = Math.max(this.triggers[s] && this.reloadT < 0 ? 1 : 0, this.pull[s]);
      const tr = this.guns[s].trigger;
      tr.rotation.x += (-0.32 * pulled - tr.rotation.x) * Math.min(1, dt * 40);
      // The fresh magazine up into the grip
      this.guns[s].mag.position.y = -(1 - magIn) * 0.3;
      this.guns[s].mag.visible = magIn > 0.02;
      // The flash
      this.flashT[s] = Math.max(0, this.flashT[s] - dt);
      this.guns[s].flash.material.opacity = this.flashT[s] > 0 ? 1 : 0;
    }
    this.arms.update();
  }

  /** The empties out of the grips: off down under the camera, tumbling. */
  private dropEmpties(): void {
    for (const s of ['l', 'r'] as UziSide[]) {
      const e = this.empties[s];
      const mag = this.guns[s].mag;
      mag.updateWorldMatrix(true, false);
      this.root.updateWorldMatrix(true, false);
      const m = new THREE.Matrix4().copy(this.root.matrixWorld).invert().multiply(mag.matrixWorld);
      m.decompose(e.mesh.position, e.mesh.quaternion, e.mesh.scale);
      e.mesh.visible = true;
      e.on = true;
      e.v.set((s === 'r' ? 1 : -1) * (0.25 + Math.random() * 0.2), -0.6, 0.15 + Math.random() * 0.1);
      e.spin.set((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 6, (s === 'r' ? -1 : 1) * (4 + Math.random() * 4));
    }
  }

  private updateEmpties(dt: number): void {
    for (const s of ['l', 'r'] as UziSide[]) {
      const e = this.empties[s];
      if (!e.on) continue;
      e.v.y -= 9 * dt;
      e.mesh.position.addScaledVector(e.v, dt);
      e.mesh.rotation.x += e.spin.x * dt;
      e.mesh.rotation.y += e.spin.y * dt;
      e.mesh.rotation.z += e.spin.z * dt;
      if (e.mesh.position.y < -1.2) {
        e.on = false;
        e.mesh.visible = false;
      }
    }
  }
}
