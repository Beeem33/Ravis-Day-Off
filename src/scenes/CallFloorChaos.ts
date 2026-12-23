import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AudioManager } from '../core/AudioManager';
import type { Enemy } from '../entities/Enemy';
import { foldRig } from '../environment/mergeStatic';
import { mixPose, typingPose, type Pose } from './StaffPoses';

/**
 * The call floor at its worst (the prologue): what's going on out there
 * besides people typing.
 *
 *  - PaperDesk: a stood fan turning slowly from side to side beside a desk
 *    with two feet of call lists on it. Every time it comes round to the pile
 *    it takes the top four sheets off; the man at the desk sees them land,
 *    gets up, picks them up one by one, puts them back on top and gets on
 *    with his calls — until it comes round again.
 *  - Flurry: paper planes and balled-up lists going over the screens.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const ramp = THREE.MathUtils.smoothstep;
const TAU = Math.PI * 2;

// ------------------------------------------------------------------ the call lists

const AREA = [201, 212, 214, 216, 224, 248, 269, 281, 303, 305, 312, 314, 323, 402, 404, 407, 412, 415, 419, 469, 480, 503, 512, 516, 602, 612, 615, 617, 702, 704, 713, 718, 720, 773, 801, 804, 813, 816, 832, 901, 913, 916, 919, 940, 954, 972];
const W = 0.216;
const H = 0.279;

/** One page of a call list: four columns of numbers, two hundred and twenty of them, the first few dealt with. */
export function listTexture(page: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 1322;
  const g = c.getContext('2d')!;
  let s = 7919 * (page + 3);
  const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  g.fillStyle = page % 3 === 2 ? '#f6f0d8' : '#f8f8f4';
  g.fillRect(0, 0, 1024, 1322);
  g.fillStyle = '#14233c';
  g.fillRect(44, 36, 936, 58);
  g.fillStyle = '#ffffff';
  g.font = 'bold 34px Arial';
  g.fillText('CALL LIST — CALL EVERY NUMBER TODAY', 60, 77);
  g.fillStyle = '#333';
  g.font = '18px Arial';
  g.fillText(`Page ${112 + page * 37} of 1,480`, 46, 122);
  g.fillText('Agent: ______________', 760, 122);
  const rows = 55;
  g.textBaseline = 'middle';
  for (let i = 0; i < rows; i++) {
    const y = 148 + i * 20.6;
    if (i % 2) {
      g.fillStyle = 'rgba(40,70,120,0.07)';
      g.fillRect(44, y - 10, 936, 20.6);
    }
    for (let k = 0; k < 4; k++) {
      const x = 50 + k * 235;
      // (555 numbers, the ones nobody has)
      const num = `(${AREA[Math.floor(r() * AREA.length)]}) 555-${String(Math.floor(r() * 10000)).padStart(4, '0')}`;
      g.strokeStyle = '#8a8f98';
      g.lineWidth = 1;
      g.strokeRect(x, y - 6, 11, 11);
      g.fillStyle = '#16181c';
      g.font = '17.5px "Courier New", monospace';
      g.fillText(num, x + 19, y + 1);
      const done = i + k * rows < 14 + page * 5;
      if (done || r() < 0.03) {
        // Dealt with: crossed through, or a word about how it went
        g.strokeStyle = r() < 0.7 ? '#b3202a' : '#1d3f9e';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(x + 14, y + (r() - 0.5) * 5);
        g.lineTo(x + 172, y + (r() - 0.5) * 7);
        g.stroke();
      }
    }
  }
  g.strokeStyle = '#b3202a';
  g.fillStyle = '#b3202a';
  g.lineWidth = 4;
  if (page === 0) {
    g.beginPath();
    g.ellipse(395, 420, 108, 20, -0.03, 0, TAU);
    g.stroke();
    g.font = 'bold 30px "Comic Sans MS", cursive';
    g.save();
    g.translate(500, 1298);
    g.rotate(-0.02);
    g.fillText('ALL OF THESE BY 5PM!!', 0, 0);
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The edges of a lot of sheets. */
function edgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 512;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 512; y++) {
    const v = 205 + Math.floor(Math.random() * 45) - (Math.random() < 0.08 ? 60 : 0);
    g.fillStyle = `rgb(${v},${v - 2},${v - 10})`;
    g.fillRect(0, y, 64, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const NX = 6;
const NY = 9;

/** One sheet of paper: bends as it's blown about. */
class Sheet {
  readonly mesh: THREE.Mesh;
  private flat: Float32Array;

  constructor(tex: THREE.Texture) {
    const g = new THREE.PlaneGeometry(W, H, NX, NY);
    g.rotateX(-Math.PI / 2);
    this.flat = (g.attributes.position.array as Float32Array).slice();
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }

  /** `curl`: rolled up along its length (its corners up), `flap`: rippling, at time t. */
  bend(curl: number, flap: number, t: number): void {
    const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = this.flat[i * 3];
      const z = this.flat[i * 3 + 2];
      const u = x / (W / 2);
      const v = z / (H / 2);
      p.setY(i, curl * (0.045 * u * u + 0.03 * v * v) + flap * 0.016 * Math.sin(v * 3.4 + u * 1.6 - t * 17) * (0.4 + Math.abs(v)));
    }
    p.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

// ------------------------------------------------------------------ the fan

class StandFan {
  readonly root = new THREE.Group();
  readonly head = new THREE.Group();
  private blades = new THREE.Group();
  private ribbons: THREE.Mesh[] = [];
  private ribbonFlat: Float32Array;

  constructor(height: number) {
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e7e0, roughness: 0.45 });
    const grey = new THREE.MeshStandardMaterial({ color: 0x53585e, roughness: 0.5, metalness: 0.3 });
    const wire = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.3, metalness: 0.7 });
    const add = (into: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      into.add(o);
      return o;
    };
    // The foot, the pole and its collar
    add(this.root, new THREE.CylinderGeometry(0.2, 0.215, 0.03, 36), white, 0, 0.015);
    add(this.root, new THREE.CylinderGeometry(0.05, 0.12, 0.05, 24), white, 0, 0.055);
    add(this.root, new THREE.CylinderGeometry(0.016, 0.016, height - 0.12, 14), wire, 0, height / 2);
    add(this.root, new THREE.CylinderGeometry(0.025, 0.025, 0.09, 14), white, 0, height * 0.55);
    const knob = add(this.root, new THREE.CylinderGeometry(0.016, 0.016, 0.03, 10), grey, 0.035, height * 0.55);
    knob.rotation.z = Math.PI / 2;
    this.head.position.y = height;
    this.root.add(this.head);
    // The motor behind, the neck it turns on, the knob you pull for it to turn
    const motor = add(this.head, new THREE.CylinderGeometry(0.066, 0.05, 0.15, 24), white, 0, 0, 0.115);
    motor.rotation.x = Math.PI / 2;
    add(this.head, new THREE.CylinderGeometry(0.03, 0.03, 0.11, 14), white, 0, -0.055, 0.08);
    add(this.head, new THREE.CylinderGeometry(0.009, 0.009, 0.035, 8), grey, 0, 0.075, 0.12);
    // The cage: rings and spokes, front and back
    const R = 0.215;
    for (const s of [-1, 1]) {
      const z = s * 0.045;
      for (const k of [0.36, 0.6, 0.82]) {
        const ring = add(this.head, new THREE.TorusGeometry(R * k, 0.0016, 5, 44), wire, 0, 0, z * (1.12 - 0.25 * k * k));
        ring.name = 'ring';
      }
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * TAU;
        const pts = [0.2, 0.55, 0.85, 1].map((k) => V(Math.cos(a) * R * k, Math.sin(a) * R * k, k === 1 ? 0 : z * (1.12 - 0.25 * k * k)));
        add(this.head, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 7, 0.0012, 4), wire);
      }
      const cap = add(this.head, new THREE.CylinderGeometry(0.045, 0.045, 0.008, 24), s < 0 ? grey : white, 0, 0, z * 1.13);
      cap.rotation.x = Math.PI / 2;
    }
    add(this.head, new THREE.TorusGeometry(R, 0.0055, 8, 48), white);
    // The blades
    for (let i = 0; i < 4; i++) {
      const sh = new THREE.Shape();
      sh.moveTo(0.02, -0.02);
      sh.bezierCurveTo(0.08, -0.075, 0.17, -0.075, 0.19, -0.02);
      sh.bezierCurveTo(0.195, 0.03, 0.12, 0.05, 0.02, 0.02);
      const b = new THREE.Mesh(new THREE.ShapeGeometry(sh, 8), new THREE.MeshStandardMaterial({ color: 0x7fa7bd, roughness: 0.35, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false }));
      b.rotation.order = 'ZXY';
      b.rotation.set(0.42, 0, (i / 4) * TAU);
      this.blades.add(b);
    }
    // (turning too fast to see: the smear of them)
    this.blades.add(new THREE.Mesh(new THREE.RingGeometry(0.03, 0.192, 48), new THREE.MeshStandardMaterial({ color: 0x9fc0d2, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false })));
    foldRig([this.root, this.head]);
    this.head.add(this.blades);
    // Two strips of ribbon tied on the front of it, streaming
    const rg = new THREE.PlaneGeometry(0.012, 0.3, 1, 14);
    rg.rotateX(-Math.PI / 2);
    rg.translate(0, 0, -0.15);
    this.ribbonFlat = (rg.attributes.position.array as Float32Array).slice();
    for (const [i, x] of [-0.07, 0.08].entries()) {
      const m = new THREE.Mesh(rg.clone(), new THREE.MeshStandardMaterial({ color: i ? 0xe0463c : 0xf2c230, roughness: 0.7, side: THREE.DoubleSide }));
      m.position.set(x, 0.03 - i * 0.06, -0.052);
      this.head.add(m);
      this.ribbons.push(m);
    }
  }

  update(dt: number, t: number): void {
    this.blades.rotation.z -= dt * 31;
    this.ribbons.forEach((m, i) => {
      const p = m.geometry.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const z = this.ribbonFlat[k * 3 + 2];
        const u = -z / 0.3;
        p.setXYZ(k, this.ribbonFlat[k * 3] + 0.02 * u * Math.sin(u * 7 - t * 13 + i * 2), 0.035 * u * Math.sin(u * 9 - t * 19 + i) - 0.05 * u * u, z * (1 - 0.06 * u));
      }
      p.needsUpdate = true;
    });
  }
}

// ------------------------------------------------------------------ the pile, and the man whose it is

export interface PaperDeskAt {
  /** The pile's middle, on the desk's top. */
  pile: THREE.Vector3;
  /** Where the fan stands. */
  fan: THREE.Vector3;
  seat: { pos: THREE.Vector3; yaw: number; chair?: THREE.Object3D };
}

/** Seconds for the fan to go all the way over and back. */
const ROUND = 30;
/** Two feet of it. */
const PILE = 0.61;
/** When (on the fan's clock) each sheet goes; the fan's at the pile at 4. */
const FAN_ON = 4;
const GOES = [2.9, 3.4, 3.95, 4.6];
const FALL = [2.3, 2.5, 2.2, 2.6];
/** Out of his chair, at the first of them, and how long each takes to pick up. */
const UP = 7.4;
const FIRST = 8.7;
const EACH = 1.55;
const BACK = FIRST + EACH * 4;
const SET_DOWN = BACK + 1.25;
const SIT = SET_DOWN + 1.2;

export class PaperDesk {
  readonly group = new THREE.Group();
  readonly fanAt: THREE.Vector3;
  private fan: StandFan;
  private sheets: Sheet[] = [];
  private top: number;
  private home: { at: THREE.Vector3; q: THREE.Quaternion }[] = [];
  private lands: { at: THREE.Vector3; q: THREE.Quaternion; spin: THREE.Vector3; sway: number }[] = [];
  private clock = ROUND - 7;
  private t = 0;
  private toward: number;
  private stood: THREE.Vector3;
  private picks: THREE.Vector3[];
  private byPile: THREE.Vector3;
  private chairAt: THREE.Vector3 | null = null;
  private hum: { set(k: number): void; stop(): void } | null = null;
  private static p = new THREE.Vector3();
  private static q = new THREE.Quaternion();
  private static q2 = new THREE.Quaternion();
  private static e = new THREE.Euler();

  constructor(private who: Enemy, private at: PaperDeskAt, private audio: AudioManager, private phase: number) {
    const P = at.pile;
    this.top = P.y + PILE;
    // ---- The pile: reams of it, none of them quite square to the next
    const edge = edgeTexture();
    const side = new THREE.MeshStandardMaterial({ map: edge, roughness: 0.95 });
    const pages = [0, 1, 2, 3].map(listTexture);
    const face = new THREE.MeshStandardMaterial({ map: pages[3], roughness: 0.95 });
    let y = 0;
    let s = 4711;
    const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    const sides: THREE.BufferGeometry[] = [];
    const tops: THREE.BufferGeometry[] = [];
    let lx = 0;
    let lz = 0;
    while (y < PILE - 0.001) {
      const h = Math.min(PILE - y, 0.008 + r() * 0.02);
      const g = new THREE.BoxGeometry(W, h, H);
      const uv = g.attributes.uv as THREE.BufferAttribute;
      // (a slice of the edges for each side; the top is a page, seen where the one above has slipped)
      for (let i = 0; i < uv.count; i++) if (i < 8 || i >= 16) uv.setY(i, y / PILE + (uv.getY(i) * h) / PILE);
      lx = lx * 0.86 + (r() - 0.5) * 0.009;
      lz = lz * 0.86 + (r() - 0.5) * 0.011;
      const skew = (r() - 0.5) * 0.11;
      const top = new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2).translate(0, h / 2 + 0.0002, 0);
      for (const q of [g, top]) q.rotateY(skew).translate(P.x + lx, P.y + y + h / 2, P.z + lz);
      sides.push(g);
      tops.push(top);
      y += h;
    }
    this.group.add(new THREE.Mesh(mergeGeometries(sides), side), new THREE.Mesh(mergeGeometries(tops), face));
    // ---- The four that go
    for (let i = 0; i < 4; i++) {
      const sh = new Sheet(pages[i]);
      this.sheets.push(sh);
      this.group.add(sh.mesh);
      this.home.push({
        at: V(P.x + (r() - 0.5) * 0.012, this.top + 0.0014 + (3 - i) * 0.0012, P.z + (r() - 0.5) * 0.012),
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (r() - 0.5) * 0.14, 0))
      });
    }
    // Out on the carpet behind him, where he can't miss them
    const out = at.seat.yaw === 0 ? 1 : -1;
    const spots: [number, number, number][] = [[0.28, 1.5, 0.7], [-0.32, 1.95, -0.5], [0.72, 2.0, 2.3], [0.2, 2.42, -1.2]];
    this.lands = spots.map(([x, z, a], i) => ({
      at: V(P.x + x, 0.006 + i * 0.001, P.z + out * z),
      q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, a, 0)),
      spin: V((i % 2 ? -1 : 1) * TAU, 0, (i % 3 === 0 ? 1 : 0) * TAU),
      sway: (i % 2 ? 1 : -1) * 0.22
    }));
    // ---- The fan, turned so the pile's at one end of its sweep
    this.fan = new StandFan(1.27);
    this.fan.root.position.copy(at.fan);
    this.group.add(this.fan.root);
    this.fanAt = at.fan;
    this.toward = Math.atan2(-(P.x - at.fan.x), -(P.z - at.fan.z));
    // Where he stands for it all
    this.stood = at.seat.pos.clone().add(V(0.52, 0, out * 0.42));
    let from = this.stood;
    this.picks = this.lands.map((l) => {
      const d = from.clone().sub(l.at).setY(0).normalize();
      from = l.at.clone().setY(0).addScaledVector(d, 0.44);
      return from;
    });
    this.byPile = V(P.x + 0.04, 0, P.z + out * 0.6);
    this.chairAt = at.seat.chair?.position.clone() ?? null;
  }

  /** The angle the fan's at: slow at each end of its half circle, the pile at the first. */
  private sweep(c: number): number {
    return this.toward + (Math.PI / 2) * (1 - Math.cos(((c - FAN_ON) / ROUND) * TAU));
  }

  update(dt: number, ear: THREE.Vector3): void {
    const was = this.clock;
    this.clock = (this.clock + dt) % ROUND;
    this.t += dt;
    const c = this.clock;
    this.fan.head.rotation.y = this.sweep(c);
    this.fan.update(dt, this.t);
    const d = Math.hypot(ear.x - this.fanAt.x, ear.z - this.fanAt.z);
    if (!this.hum) this.hum = this.audio.fanHum();
    // (louder with it blowing at him)
    const to = Math.atan2(-(ear.x - this.fanAt.x), -(ear.z - this.fanAt.z));
    this.hum.set((1 / (1 + (d * d) / 7)) * (0.7 + 0.3 * Math.cos(to - this.fan.head.rotation.y)));
    for (const g of GOES) if (was < g && c >= g) this.audio.paperFlick(Math.hypot(ear.x - this.at.pile.x, ear.z - this.at.pile.z));
    this.pose(dt, c);
    this.sheets.forEach((s, i) => this.place(s, i, c));
  }

  /** How long into the round he has hold of sheet `i`. */
  private grab(i: number): number {
    return FIRST + EACH * i + 0.72;
  }

  private place(s: Sheet, i: number, c: number): void {
    const m = s.mesh;
    const h = this.home[i];
    const l = this.lands[i];
    const P = PaperDesk;
    if (c < GOES[i] || c >= SET_DOWN) {
      // On the pile: lying there, its edge lifting as the fan comes on to it
      const k = c < GOES[i] ? ramp(c, FAN_ON - 3, GOES[i]) : 0;
      m.position.copy(h.at);
      m.quaternion.copy(h.q);
      m.position.y += 0.02 * k * k;
      s.bend(0.35 * k, 0.9 * k, this.t);
      return;
    }
    const u = (c - GOES[i]) / FALL[i];
    if (u < 1) {
      // Off the pile on the wind, up a little and over; then down as a sheet of paper comes down: sliding one way and the other, tipped into each slide
      const go = 1 - (1 - u) ** 2.1;
      const swing = Math.sin(u * TAU * 1.6 + i) * l.sway * Math.sin(u * Math.PI);
      const dx = l.at.x - h.at.x;
      const dz = l.at.z - h.at.z;
      const len = Math.hypot(dx, dz) || 1;
      m.position.set(h.at.x + dx * go - (dz / len) * swing, 0, h.at.z + dz * go + (dx / len) * swing);
      const lift = 0.26 * Math.sin(Math.min(1, u / 0.42) * Math.PI * 0.5) * (1 - ramp(u, 0.3, 0.75));
      m.position.y = THREE.MathUtils.lerp(h.at.y, l.at.y, u < 0.18 ? 0 : ((u - 0.18) / 0.82) ** 1.35) + lift + 0.045 * Math.abs(Math.sin(u * 9 + i)) * (1 - u);
      const tumble = ramp(u, 0.04, 0.62);
      P.q.slerpQuaternions(h.q, l.q, ramp(u, 0.2, 1));
      P.e.set(l.spin.x * tumble + 0.55 * Math.cos(u * TAU * 1.6 + i) * Math.sin(u * Math.PI), 0, l.spin.z * tumble + 0.3 * Math.sin(u * 11) * (1 - u));
      m.quaternion.copy(P.q).multiply(P.q2.setFromEuler(P.e));
      s.bend(0.9 * Math.sin(Math.min(1, u * 1.2) * Math.PI), 0.9 * (1 - u), this.t);
      return;
    }
    const g = this.grab(i);
    if (c < g) {
      // On the carpet; the last of the draught stirring a corner of it
      m.position.copy(l.at);
      m.quaternion.copy(l.q);
      s.bend(0.1, 0.12 * (1 - ramp(c, 6.5, 9)), this.t);
      return;
    }
    // In his hands: up off the floor, then with the others in his left; and down on the pile
    this.who.leftHandWorld(P.p);
    const yaw = this.who.yaw;
    const hold = P.p.clone().add(V(-Math.sin(yaw) * 0.09 + Math.cos(yaw) * 0.05, 0.028 + i * 0.0016, -Math.cos(yaw) * 0.09 - Math.sin(yaw) * 0.05));
    const held = P.q.setFromEuler(new THREE.Euler(0.35, yaw + 0.25 + i * 0.05, 0.12, 'YXZ'));
    if (c < g + 0.62) {
      this.who.rightHandWorld(P.p);
      const k = ramp(c, g + 0.25, g + 0.62);
      const inR = P.p.clone().add(V(0, -0.03, 0));
      const start = 1 - ramp(c, g, g + 0.18);
      m.position.copy(inR).lerp(l.at, start).lerp(hold, k);
      m.quaternion.slerpQuaternions(l.q, held, ramp(c, g, g + 0.5));
      s.bend(0.5 * Math.sin(Math.min(1, (c - g) / 0.62) * Math.PI) + 0.1, 0.25 * (1 - k), this.t);
      return;
    }
    const k = ramp(c, SET_DOWN - 0.55, SET_DOWN - 0.08);
    m.position.copy(hold).lerp(P.p.copy(h.at).setY(h.at.y + 0.05 * (1 - k)), k);
    m.quaternion.slerpQuaternions(held, h.q, k);
    s.bend(0.14 * (1 - k), 0, this.t);
  }

  /** The way he is, `c` into the round. */
  private pose(dt: number, c: number): void {
    const e = this.who;
    const seat = this.at.seat;
    const t = this.t;
    const work = typingPose(t, this.phase, 'desk');
    work.head = new THREE.Euler(0.02 * Math.sin(t * 2.3), 0.12 * Math.sin(t * 0.6), 0);
    e.setWalk(0);
    if (c < 5.0 || c >= SIT + 1.0) {
      // At his calls (one of them goes past his shoulder and he's not seen it yet)
      e.setSitting(true);
      e.position.copy(seat.pos);
      e.yaw = seat.yaw;
      e.root.rotation.y = e.yaw;
      this.chair(0);
      e.setHeadLook(null);
      e.setCalm();
      e.speaking = Math.sin(t * 0.7 + this.phase) > -0.2;
      e.pose = work;
      return;
    }
    e.speaking = false;
    if (c < UP) {
      // Something white on the floor. Round to look; and the hands go up
      e.setHeadLook(c > 5.25 ? this.lands[c < 6.2 ? 0 : 3].at : null);
      const k = ramp(c, 5.0, 5.5);
      const up = ramp(c, 6.0, 6.3) * (1 - ramp(c, 6.9, 7.2));
      if (c > 6) e.setSerious();
      const turned = mixPose(work, { handR: V(0.27, 0.72, -0.22), handL: V(-0.16, 0.78, -0.32), curl: 0.35, twist: -0.4 }, k);
      e.pose = mixPose(turned, { handR: V(0.36, 1.1, -0.22), handL: V(-0.3, 1.08, -0.24), palmR: V(-0.2, 0.9, -0.3), thumbR: V(0.9, 0.2, 0), palmL: V(0.2, 0.9, -0.3), thumbL: V(-0.9, 0.2, 0), curl: 0.1, twist: -0.4 }, up);
      e.pose.head = undefined;
      return;
    }
    if (c < FIRST + EACH * 4 - 0.1) {
      e.setSitting(false);
      const i = Math.max(0, Math.min(3, Math.floor((c - FIRST) / EACH)));
      const l = this.lands[i];
      if (c < FIRST) {
        // Up out of the chair, it rolling back out of his way
        const k = ramp(c, UP, UP + 0.75);
        this.chair(k);
        e.position.copy(seat.pos).lerp(this.stood, k);
        const w = ramp(c, UP + 0.75, FIRST);
        if (w > 0) {
          e.position.lerp(this.picks[0], w);
          e.setWalk(0.7 * Math.sin(w * Math.PI));
        }
        e.setHeadLook(l.at);
        e.faceToward(k < 1 ? this.stood.clone().lerp(l.at, k) : l.at, dt, 7);
        e.pose = c < UP + 0.6 ? { handR: V(0.24, 0.85, -0.25), handL: V(-0.24, 0.85, -0.25), curl: 0.4, lean: -0.35 * Math.sin(ramp(c, UP, UP + 0.6) * Math.PI) } : null;
        return;
      }
      // One after another: a step to it, down, got it, up
      const u = c - FIRST - EACH * i;
      const step = i === 0 ? 1 : ramp(u, 0, 0.42);
      e.position.copy(i ? this.picks[i - 1] : this.picks[0]).lerp(this.picks[i], step);
      if (i && u < 0.42) e.setWalk(0.7);
      e.faceToward(l.at, dt, 10);
      e.setHeadLook(l.at);
      const k = ramp(u, 0.12, 0.7) * (1 - ramp(u, 0.86, 1.42));
      const far = Math.hypot(l.at.x - e.position.x, l.at.z - e.position.z);
      const hold = V(-0.16, 0.98 - 0.44 * k, -0.27 - 0.2 * k);
      e.pose = {
        crouch: 0.95 * k,
        lean: -1.12 * k,
        // (the shoulders brought down with the chest, or the hand can't get to the floor)
        shift: V(0, -0.42 * k, -0.36 * k),
        handR: V(0.16, 1.0, -0.26).lerp(V(0.04, 0.06, -far), k),
        handL: hold,
        palmL: V(0.25, 0.95, -0.1),
        thumbL: V(-0.9, 0.25, 0),
        palmR: V(0, -1, 0).lerp(V(-0.8, 0.2, 0), 1 - k).normalize(),
        thumbR: V(-1, 0, 0).lerp(V(0, 0.3, -1), 1 - k).normalize(),
        curl: 0.35,
        elbow: V(0.4, -1, 0.2)
      };
      return;
    }
    if (c < SIT) {
      // Back to the desk with them, and squared up on top
      const w = ramp(c, BACK - 0.1, BACK + 0.75);
      e.position.copy(this.picks[3]).lerp(this.byPile, w);
      if (w < 1) e.setWalk(0.8 * Math.sin(w * Math.PI));
      const pile = this.home[0].at;
      e.faceToward(w < 0.95 ? this.byPile.clone().lerp(pile, w) : pile, dt, 8);
      e.setHeadLook(pile);
      const reach = Math.hypot(pile.x - e.position.x, pile.z - e.position.z);
      const k = ramp(c, SET_DOWN - 0.6, SET_DOWN - 0.1) * (1 - ramp(c, SIT - 0.45, SIT - 0.05));
      // (a pat, and another: stay there)
      const pat = c > SET_DOWN ? 0.055 * Math.abs(Math.sin((c - SET_DOWN) * 9)) * (1 - ramp(c, SET_DOWN + 0.6, SET_DOWN + 0.8)) : 0;
      e.pose = {
        handL: V(-0.12, 0.98, -0.27).lerp(V(-0.1, this.top + 0.02, -reach + 0.05), k),
        handR: V(0.14, 1.0, -0.26).lerp(V(0.09, this.top + 0.045 + pat, -reach + 0.03), k),
        palmL: V(0.25, 0.95, -0.1).lerp(V(0.9, 0.3, 0), k).normalize(),
        thumbL: V(-0.9, 0.25, 0).lerp(V(0, 0.9, -0.4), k).normalize(),
        palmR: V(-0.8, 0.2, 0).lerp(V(0, -1, 0), k).normalize(),
        thumbR: V(0, 0.3, -1).lerp(V(-1, 0, 0), k).normalize(),
        curl: 0.2,
        lean: -0.12 * k
      };
      return;
    }
    // And down again
    const k = ramp(c, SIT, SIT + 0.9);
    e.setSitting(c > SIT + 0.35);
    e.position.copy(this.byPile).lerp(seat.pos, k);
    this.chair(1 - k);
    e.setHeadLook(null);
    e.faceToward(e.position.clone().add(V(-Math.sin(seat.yaw), 0, -Math.cos(seat.yaw))), dt, 8);
    e.pose = k > 0.5 ? mixPose({ handR: V(0.2, 0.85, -0.25), handL: V(-0.2, 0.85, -0.25), curl: 0.3 }, work, (k - 0.5) * 2) : null;
  }

  /** His chair: 0 under the desk's edge where he sits, 1 rolled back and swung round. */
  private chair(k: number): void {
    const o = this.at.seat.chair;
    if (!o || !this.chairAt) return;
    const out = this.at.seat.yaw === 0 ? 1 : -1;
    o.position.copy(this.chairAt).add(V(-0.34 * k, 0, out * 0.3 * k));
    o.rotation.y = this.at.seat.yaw - 0.9 * k;
  }

  dispose(): void {
    this.hum?.stop();
    this.hum = null;
  }
}

// ------------------------------------------------------------------ over the screens

interface Thrown {
  o: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  len: number;
  plane: boolean;
  spin: number;
}

/** Paper planes and balled-up call lists, from whoever's thrown them to wherever they come down. */
export class Flurry {
  readonly group = new THREE.Group();
  private air: Thrown[] = [];
  private n = 0;

  constructor() {
    const white = new THREE.MeshStandardMaterial({ color: 0xf6f5ef, roughness: 0.95, side: THREE.DoubleSide, flatShading: true });
    const dart = new THREE.BufferGeometry();
    // A folded dart: two wings and the keel between them, its nose at -z
    dart.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 0, -0.15, -0.075, 0.022, 0.12, -0.008, 0.012, 0.12, 0, 0, -0.15, 0.008, 0.012, 0.12, 0.075, 0.022, 0.12, 0, 0, -0.15, -0.008, 0.012, 0.12, 0, -0.045, 0.12, 0, 0, -0.15, 0, -0.045, 0.12, 0.008, 0.012, 0.12], 3
      )
    );
    dart.computeVertexNormals();
    const ball = new THREE.IcosahedronGeometry(0.034, 2);
    const p = ball.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.32 * Math.sin(p.getX(i) * 210 + 1) * Math.sin(p.getY(i) * 170) * Math.cos(p.getZ(i) * 190);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    ball.computeVertexNormals();
    for (let i = 0; i < 16; i++) {
      const plane = i % 2 === 0;
      const o = new THREE.Mesh(plane ? dart : ball, white);
      o.visible = false;
      this.group.add(o);
      this.air.push({ o, from: V(0, 0, 0), to: V(0, 0, 0), t: 1, len: 1, plane, spin: 0 });
    }
  }

  toss(from: THREE.Vector3, to: THREE.Vector3, plane: boolean): void {
    // (the one of its kind that's been down longest)
    let k = 0;
    for (let i = 0; i < this.air.length; i++) {
      const q = this.air[(this.n + i) % this.air.length];
      if (q.plane === plane && q.t >= 1) {
        k = (this.n + i) % this.air.length;
        break;
      }
    }
    this.n = k + 1;
    const a = this.air[k];
    if (a.plane !== plane) return;
    a.from.copy(from);
    a.to.copy(to);
    a.t = 0;
    a.len = plane ? 1.1 + from.distanceTo(to) / 4.6 : 0.35 + from.distanceTo(to) / 8;
    a.spin = Math.random() * 6;
    a.o.visible = true;
  }

  update(dt: number): void {
    for (const a of this.air) {
      if (a.t >= 1) continue;
      a.t = Math.min(1, a.t + dt / a.len);
      const u = a.t;
      const o = a.o;
      const was = o.position.clone();
      o.position.lerpVectors(a.from, a.to, u);
      if (a.plane) {
        const side = V(a.to.z - a.from.z, 0, a.from.x - a.to.x).normalize();
        o.position.addScaledVector(side, 0.5 * Math.sin(u * 5 + a.spin) * Math.sin(u * Math.PI));
        o.position.y = THREE.MathUtils.lerp(a.from.y, a.to.y, u ** 2.2) + 0.55 * Math.sin(u * Math.PI) + 0.1 * Math.sin(u * 13) * (1 - u);
      } else o.position.y += (0.4 + a.from.distanceTo(a.to) * 0.13) * 4 * u * (1 - u);
      if (u >= 1) {
        // Down, and lying there
        o.position.copy(a.to);
        if (a.plane) o.rotation.set(0, o.rotation.y, 0.5);
        continue;
      }
      if (a.plane) {
        if (was.distanceToSquared(o.position) > 1e-8 && u > dt / a.len) {
          o.up.set(0, 1, 0);
          const fwd = o.position.clone().sub(was);
          o.rotation.order = 'YXZ';
          o.rotation.set(Math.atan2(fwd.y, Math.hypot(fwd.x, fwd.z)), Math.atan2(-fwd.x, -fwd.z), 0.4 * Math.cos(u * 5 + a.spin));
        }
      } else o.rotation.set(u * 14 + a.spin, u * 9, 0);
    }
  }
}

// ------------------------------------------------------------------ carrying on

/** On his feet at his desk, shouting down the line, `u` his own clock: jabbing at it, hand on his head, both arms flung out. */
export function shoutPose(t: number, ph: number): Pose {
  const beat = (t * 0.32 + ph) % 3;
  const press: Pose = { handL: V(-0.13, 1.57, 0.0), palmL: V(1, 0, 0), thumbL: V(0, 0.2, -1), curl: 0.3 };
  const jab = Math.max(0, Math.sin(t * 6.2 + ph));
  const a: Pose = { ...press, handR: V(0.16, 1.12 + 0.13 * jab, -0.42 - 0.08 * jab), palmR: V(-1, 0, 0), thumbR: V(0, 1, 0), curl: 0.6, lean: -0.1 - 0.08 * jab, head: new THREE.Euler(0.06 * jab, 0.1 * Math.sin(t), 0) };
  const w = Math.sin(t * 5 + ph);
  const b: Pose = { handL: V(-0.42, 1.32 + 0.06 * w, -0.24), palmL: V(0.2, 0.9, -0.3), thumbL: V(-0.9, 0.3, 0), handR: V(0.42, 1.34 + 0.07 * w, -0.24), palmR: V(-0.2, 0.9, -0.3), thumbR: V(0.9, 0.3, 0), curl: 0.1, lean: 0.06, head: new THREE.Euler(0.16, 0.2 * Math.sin(t * 1.7), 0) };
  const c: Pose = { ...press, handR: V(0.07, 1.7, 0.0), palmR: V(-0.3, -1, 0), thumbR: V(-0.4, 0, -1), curl: 0.35, lean: -0.04, head: new THREE.Euler(-0.16, 0.12 * Math.sin(t * 2.4), 0) };
  const seq = [a, b, c, a];
  const i = Math.floor(beat);
  return mixPose(seq[i], seq[i + 1], ramp(beat - i, 0.72, 1));
}

/** Stood over somebody with a list, giving it to them: the finger, the list shaken, a hand flung at the door. */
export function rowPose(t: number, ph: number): Pose {
  const beat = (t * 0.4 + ph) % 3;
  const s = Math.sin(t * 8 + ph);
  const jab = Math.max(0, Math.sin(t * 5.4 + ph));
  const list: Pose = { handL: V(-0.2, 1.12 + 0.03 * s, -0.34), palmL: V(0.6, 0.5, 0.5), thumbL: V(0, 0.8, -0.5) };
  const a: Pose = { ...list, handR: V(0.12, 1.24 + 0.05 * jab, -0.4 - 0.12 * jab), palmR: V(-1, 0, 0), thumbR: V(0, 1, 0), curl: 0.6, lean: -0.08 - 0.06 * jab, head: new THREE.Euler(0.05 * jab, 0, 0) };
  const b: Pose = { handL: V(-0.28, 1.42 + 0.06 * s, -0.36), palmL: V(1, 0, 0), thumbL: V(0, 0, -1), handR: V(0.32, 1.02, -0.3), palmR: V(-0.2, 0.9, -0.3), thumbR: V(0.9, 0.3, 0), curl: 0.2, lean: -0.05, head: new THREE.Euler(0.1, 0.1 * s, 0) };
  const c: Pose = { ...list, handR: V(0.5, 1.4 + 0.03 * s, -0.12), palmR: V(0, 0.3, -1), thumbR: V(0, 1, 0), curl: 0.1, twist: -0.25, head: new THREE.Euler(0.05, 0.2, 0) };
  const seq = [a, b, c, a];
  const i = Math.floor(beat);
  return mixPose(seq[i], seq[i + 1], ramp(beat - i, 0.7, 1));
}

/** Had enough: slid down in the chair with both hands on his head. */
export function doneInPose(t: number, ph: number): Pose {
  return { handR: V(0.09, 1.36, 0.02), handL: V(-0.09, 1.36, 0.02), elbow: V(1, 0.3, -0.2), curl: 0.4, shift: V(0, -0.01, 0.06), head: new THREE.Euler(0.3 + 0.04 * Math.sin(t * 1.3 + ph), 0, 0) };
}

/** Sat, a thing in his hand: back over his shoulder and away, `u` 0..1. */
export function throwPose(u: number, base: Pose): Pose {
  const back: Pose = { ...base, handR: V(0.3, 1.38, 0.08), palmR: V(0, 0, -1), thumbR: V(-1, 0, 0), curl: 0.75, twist: -0.25, head: new THREE.Euler(0.12, 0, 0) };
  const on: Pose = { ...base, handR: V(0.08, 1.22, -0.56), palmR: V(0, -0.7, -0.7), thumbR: V(-1, 0, 0), curl: 0.05, twist: 0.25, head: new THREE.Euler(0.05, 0, 0) };
  if (u < 0.45) return mixPose(base, back, ramp(u, 0, 0.4));
  if (u < 0.62) return mixPose(back, on, ramp(u, 0.45, 0.58));
  return mixPose(on, base, ramp(u, 0.7, 1));
}
