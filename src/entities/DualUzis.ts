import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FirstPersonArms, grip, type Grip } from './RaviVisual';

/**
 * Two Uzis, one in each hand: Level 17's guns. Left mouse fires the left
 * one, right mouse the right, both together both; each a stream of 9mm at
 * twenty rounds a second, thirty-two to a magazine, R reloads the pair.
 *
 * The model is built here: a stamped-steel receiver with its ribbed top
 * cover and cocking knob, front and rear sights in their guards, the knurled
 * barrel nut and short barrel, the pistol grip with the magazine up through
 * it and its base plate under, the trigger and its guard, grip safety,
 * selector, ejection port, rivets, the folded wire stock under it.
 *
 * Gun frame: muzzle down −Z, up +Y, the grip's top at about (0, 0, 0.06),
 * where a Glock's is in its own frame, so the same hold fits the hand.
 */

type Bucket = THREE.BufferGeometry[];

let mats: { steel: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial; grip: THREE.MeshStandardMaterial; bright: THREE.MeshStandardMaterial } | null = null;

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

function materials(): NonNullable<typeof mats> {
  if (mats) return mats;
  // The grip's moulded checkering
  const gc = document.createElement('canvas');
  gc.width = gc.height = 64;
  const gg = gc.getContext('2d')!;
  gg.fillStyle = '#1d1d1f';
  gg.fillRect(0, 0, 64, 64);
  gg.strokeStyle = 'rgba(80,80,84,0.7)';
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
  mats = {
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, map: noiseTex('#3a3d42', 500, 120), roughness: 0.42, metalness: 0.75 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.5, metalness: 0.6 }),
    grip: new THREE.MeshStandardMaterial({ color: 0xffffff, map: gt, roughness: 0.8, metalness: 0.05 }),
    bright: new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.25, metalness: 0.9 })
  };
  return mats;
}

export interface UziModel {
  group: THREE.Group;
  /** The cocking knob on the top cover (it runs back with each round). */
  knob: THREE.Object3D;
  /** The magazine (out and back at a reload). */
  mag: THREE.Object3D;
  muzzle: THREE.Object3D;
  flash: THREE.Sprite;
}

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

export function uziModel(): UziModel {
  const M = materials();
  const group = new THREE.Group();
  const B: Record<'steel' | 'dark' | 'grip' | 'bright', Bucket> = { steel: [], dark: [], grip: [], bright: [] };
  const put = (b: Bucket, g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    b.push(g.index ? g.toNonIndexed() : g);
  };
  const box = (b: Bucket, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => put(b, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  const rbox = (b: Bucket, w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx = 0): void => put(b, new RoundedBoxGeometry(w, h, d, 3, r), x, y, z, rx);
  const tubeZ = (b: Bucket, r: number, len: number, x: number, y: number, z: number, seg = 16): void => put(b, new THREE.CylinderGeometry(r, r, len, seg), x, y, z, Math.PI / 2);

  // ---- Receiver: the stamped body, its top cover proud of it, ribbed
  rbox(B.steel, 0.048, 0.056, 0.27, 0.006, 0, 0.03, -0.05);
  rbox(B.steel, 0.052, 0.016, 0.255, 0.005, 0, 0.064, -0.055);
  for (let z = -0.17; z <= 0.06; z += 0.018) box(B.dark, 0.044, 0.003, 0.006, 0, 0.0735, z);
  // The slot the knob runs in
  box(B.dark, 0.008, 0.004, 0.1, 0, 0.073, -0.04);
  // Pressed lines along the sides, the ejection port on the right, rivets
  for (const s of [-1, 1]) {
    box(B.dark, 0.002, 0.004, 0.24, s * 0.0245, 0.012, -0.05);
    box(B.dark, 0.002, 0.004, 0.24, s * 0.0245, 0.048, -0.05);
    for (const z of [-0.16, -0.11, 0.02, 0.06]) put(B.bright, new THREE.CylinderGeometry(0.0022, 0.0022, 0.003, 8), s * 0.0255, 0.03, z, 0, 0, Math.PI / 2);
  }
  box(B.dark, 0.003, 0.022, 0.05, 0.0245, 0.035, -0.07);
  box(B.bright, 0.002, 0.016, 0.042, 0.0255, 0.035, -0.07);
  // ---- Sights: the rear in its two ears at the back, the front post in its guard
  for (const s of [-1, 1]) box(B.steel, 0.006, 0.02, 0.016, s * 0.014, 0.08, 0.055);
  box(B.dark, 0.02, 0.008, 0.012, 0, 0.076, 0.055);
  for (const s of [-1, 1]) box(B.steel, 0.006, 0.024, 0.014, s * 0.013, 0.082, -0.17);
  box(B.bright, 0.0035, 0.018, 0.004, 0, 0.082, -0.17);
  // ---- The barrel nut, knurled, and the barrel out of it
  tubeZ(B.steel, 0.019, 0.028, 0, 0.032, -0.195, 20);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    box(B.dark, 0.004, 0.003, 0.026, Math.cos(a) * 0.019, 0.032 + Math.sin(a) * 0.019, -0.195, 0, 0, a);
  }
  tubeZ(B.steel, 0.0085, 0.06, 0, 0.032, -0.235, 14);
  tubeZ(B.dark, 0.0095, 0.008, 0, 0.032, -0.262, 14);
  // ---- The grip: straight down, the magazine up through it; panels, grip safety, its base
  rbox(B.steel, 0.034, 0.13, 0.046, 0.005, 0, -0.065, 0.045);
  for (const s of [-1, 1]) box(B.grip, 0.003, 0.11, 0.038, s * 0.0175, -0.065, 0.045);
  box(B.dark, 0.022, 0.07, 0.01, 0, -0.04, 0.071, -0.12);
  box(B.steel, 0.036, 0.008, 0.05, 0, -0.131, 0.045);
  // Selector on the left, top of the grip
  box(B.dark, 0.004, 0.008, 0.02, -0.0185, -0.008, 0.035, 0.3);
  // ---- Trigger and guard
  put(B.steel, new THREE.TorusGeometry(0.024, 0.0035, 6, 16, Math.PI), 0, -0.012, -0.005, 0, Math.PI / 2, Math.PI);
  box(B.steel, 0.007, 0.004, 0.05, 0, -0.036, -0.003);
  box(B.dark, 0.005, 0.022, 0.006, 0, -0.018, 0.01, 0.3);
  // ---- The folded stock under the receiver: two struts, the butt plate folded up under the nut
  for (const s of [-1, 1]) box(B.steel, 0.004, 0.006, 0.22, s * 0.021, -0.002, -0.06);
  box(B.steel, 0.046, 0.028, 0.005, 0, -0.008, -0.172);
  box(B.dark, 0.044, 0.024, 0.003, 0, -0.008, -0.169);
  // A sling loop at the back
  put(B.steel, new THREE.TorusGeometry(0.008, 0.0016, 5, 12), 0.026, 0.02, 0.08, 0, Math.PI / 2, 0);

  const add = (b: Bucket, m: THREE.Material, parent: THREE.Object3D = group): void => {
    if (!b.length) return;
    const g = mergeGeometries(b, false);
    if (!g) return;
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    parent.add(mesh);
  };
  add(B.steel, M.steel);
  add(B.dark, M.dark);
  add(B.grip, M.grip);
  add(B.bright, M.bright);
  // The knob (it moves)
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.016, 10), M.bright);
  knob.position.set(0, 0.082, -0.01);
  knob.frustumCulled = false;
  group.add(knob);
  // The magazine (it comes out): its body down through the grip, its base plate under
  const mag = new THREE.Group();
  const mg: Bucket = [];
  box(mg, 0.026, 0.12, 0.034, 0, -0.1, 0.043);
  box(mg, 0.03, 0.01, 0.04, 0, -0.165, 0.043);
  const magMesh = new THREE.Mesh(mergeGeometries(mg, false)!, M.dark);
  magMesh.frustumCulled = false;
  mag.add(magMesh);
  group.add(mag);
  // A stamp on its side
  {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 48;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0)';
    g.fillRect(0, 0, 256, 48);
    g.fillStyle = 'rgba(210,214,220,0.85)';
    g.font = 'bold 26px monospace';
    g.fillText('UZI  SMG  9mm', 10, 32);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.017), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, metalness: 0.4, depthWrite: false }));
    decal.position.set(-0.0262, 0.03, -0.11);
    decal.rotation.y = -Math.PI / 2;
    decal.frustumCulled = false;
    group.add(decal);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.032, -0.268);
  group.add(muzzle);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTexture(), color: 0xffe0a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  flash.scale.setScalar(0.12);
  flash.position.copy(muzzle.position).add(new THREE.Vector3(0, 0, -0.03));
  group.add(flash);
  return { group, knob, mag, muzzle, flash };
}

/**
 * His hands on them, in each gun's own frame: the right wrapped round its
 * grip as on a pistol (the back of the hand running forward along it, the
 * palm against its right side, the trigger finger in the guard); the left
 * the mirror of it.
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

/**
 * Both guns held out in front of him, parented to the camera: idle sway,
 * the walk's bob, each gun's own recoil (a hard little kick up and back, the
 * knob slamming back), its flash, and the pair's reload.
 */
export class DualUziViewmodel {
  readonly root = new THREE.Group();
  readonly guns: Record<UziSide, UziModel>;
  private holders: Record<UziSide, THREE.Group> = { l: new THREE.Group(), r: new THREE.Group() };
  private kick: Record<UziSide, number> = { l: 0, r: 0 };
  /** The empties, kicked out of the grips at the start of a reload and falling away out of frame. */
  private empties: Record<UziSide, { mesh: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; on: boolean }>;
  private flashT: Record<UziSide, number> = { l: 0, r: 0 };
  private arms: FirstPersonArms;
  /** 0 out of sight … 1 in his hands. */
  raise = 0;
  shown = false;
  /** Reloading: seconds into it, or −1. */
  reloadT = -1;
  static readonly RELOAD = 1.25;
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
    this.flashT[s] = 0.05;
    const f = this.guns[s].flash;
    f.material.rotation = Math.random() * Math.PI * 2;
    f.scale.setScalar(0.09 + Math.random() * 0.07);
  }

  startReload(): void {
    if (this.reloadT < 0) this.reloadT = 0;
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
    if (!this.root.visible) return;
    this.swayX += (-look.dx * 0.0006 - this.swayX) * Math.min(1, dt * 8);
    this.swayY += (look.dy * 0.0006 - this.swayY) * Math.min(1, dt * 8);
    const low = (1 - this.raise) * 0.35;
    // The reload, in beats (k 0..1 over RELOAD):
    //   0–.14  a flick: both muzzles up and in, the empties kicked out of the grips
    //   .14–.5  down to the vest, canted out, grips towards each other; the fresh mags come up into them
    //   .5–.6   slammed home (a jolt)
    //   .62–.82 up again, each knob racked back and let go
    //   .82–1   settled back out in front
    let dip = 0;
    let flick = 0;
    let cant = 0;
    let magIn = 1;
    let rack = 0;
    const ease = (x: number): number => x * x * (3 - 2 * x);
    const c01 = (x: number): number => Math.min(1, Math.max(0, x));
    if (this.reloadT >= 0) {
      const prev = this.reloadT / DualUziViewmodel.RELOAD;
      this.reloadT += dt;
      const k = this.reloadT / DualUziViewmodel.RELOAD;
      flick = Math.sin(c01(k / 0.2) * Math.PI) * (k < 0.2 ? 1 : 0);
      dip = ease(c01((k - 0.1) / 0.3)) * (1 - ease(c01((k - 0.6) / 0.25)));
      cant = dip;
      // The empties out
      if (prev < 0.07 && k >= 0.07) {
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
      // Out of the grip from the flick until the fresh one comes up into it
      magIn = k < 0.07 ? 1 : k < 0.36 ? 0 : ease(c01((k - 0.36) / 0.16));
      rack = k > 0.66 && k < 0.84 ? Math.sin(((k - 0.66) / 0.18) * Math.PI) : 0;
      if (k >= 1) this.reloadT = -1;
    }
    // The empties: falling away under the camera, tumbling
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
    const slam = this.reloadT >= 0 ? Math.max(0, Math.sin(c01((this.reloadT / DualUziViewmodel.RELOAD - 0.5) / 0.08) * Math.PI)) : 0;
    const walk = Math.min(1, speed / 5);
    // The pickup: 0 down in the crate (on their sides) … 1 in front of him; the rack near the end
    const pk = this.pickT >= 0 ? ease(c01((this.pickT - 0.2) / (DualUziViewmodel.PICK - 0.35))) : 1;
    const pkRack = this.pickT >= 0 ? Math.sin(c01((this.pickT - 0.72) / 0.22) * Math.PI) : 0;
    for (const s of ['l', 'r'] as UziSide[]) {
      const sg = s === 'r' ? 1 : -1;
      const h = this.holders[s];
      this.kick[s] = Math.max(0, this.kick[s] - dt * 16);
      const k = this.kick[s];
      // Out in front, a little apart, canted in; bobbing out of step with each other
      const bx = Math.sin(bob + (s === 'r' ? 0 : Math.PI)) * 0.008 * walk;
      const by = Math.abs(Math.cos(bob)) * 0.01 * walk;
      h.position.set(
        sg * (0.17 - dip * 0.05) + this.swayX + bx,
        -0.19 - low - by + this.swayY - dip * 0.035 + flick * 0.03 - slam * 0.012 + Math.sin(this.t * 1.3 + sg) * 0.002,
        -0.42 + k * 0.035 + dip * 0.06
      );
      h.rotation.set(k * 0.16 + flick * 0.55 - dip * 0.8 + rack * 0.1, -sg * 0.06 + this.swayX * 2 + sg * dip * 0.3 - sg * rack * 0.12, sg * (0.03 + cant * 0.4));
      if (pk < 1) {
        // Low and forward, in the crate; up and in towards him, turning upright
        const u = 1 - pk;
        h.position.x += -sg * 0.05 * u;
        h.position.y += -0.3 * u + Math.sin(pk * Math.PI) * 0.03;
        h.position.z += -0.1 * u;
        h.rotation.x += -0.55 * u;
        h.rotation.y += sg * 0.35 * u;
        h.rotation.z += sg * 1.45 * u;
      }
      if (pkRack > 0) {
        h.rotation.x += pkRack * 0.12;
        this.guns[s].knob.position.z = -0.01 + pkRack * 0.075;
      }
      // The knob back with the shot, and all the way back at the rack
      this.guns[s].knob.position.z = -0.01 + Math.max(k * 0.045, rack * 0.075);
      // The fresh magazine up into the grip
      this.guns[s].mag.position.y = -(1 - magIn) * 0.14;
      this.guns[s].mag.visible = magIn > 0.02;
      // The flash
      this.flashT[s] = Math.max(0, this.flashT[s] - dt);
      this.guns[s].flash.material.opacity = this.flashT[s] > 0 ? 1 : 0;
    }
    this.arms.update();
  }
}
