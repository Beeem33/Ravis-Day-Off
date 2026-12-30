import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { Enemy } from '../entities/Enemy';
import { BodyActor, FACE_DOWN, ON_BACK, coverHead, hauled, hugKnees, laidOut, onFace, posed, working, type Posture } from '../entities/BodyActor';
import type { LimbPose } from '../entities/PoseRagdoll';
import type { ParticleManager } from '../fx/ParticleManager';
import type { AudioManager } from '../core/AudioManager';
import { CEIL, PLAN, SMEARS, type FallTile, type HallsData } from '../environment/Level5Halls';
import { handPhone } from './StaffPoses';
import { SodaMan, VENT, VentMan, type Mouth } from './Level5Shows';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const smooth = (x: number): number => {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
};

export interface LifeHost {
  scene: THREE.Scene;
  halls: HallsData;
  shootables: THREE.Object3D[];
  particles: ParticleManager;
  audio: AudioManager;
  say(who: string, text: string, seconds?: number): void;
  /** Something heavy came down this far off. */
  shake(k: number): void;
}

/** One of the staff sat it out on the floor. */
interface Hider {
  a: BodyActor;
  at: THREE.Vector3;
  yaw: number;
  ph: number;
  /** 0 face hidden, 1 looking up at him; 0..1 arms over the head. */
  up: number;
  cover: number;
  coverT: number;
}

/** Somebody being got out of the corridor, and whoever's doing it. */
interface Haul {
  who: BodyActor;
  dead: BodyActor;
  curve: THREE.CatmullRomCurve3;
  len: number;
  /** How far along the body's hips are, and where they stop. */
  s: number;
  stop: number;
  speed: number;
  started: boolean;
  step: number;
  /** Seconds since they let go. */
  done: number;
  smear: number;
  sway: number;
  /** Which way they stand up to when it's over. */
  rest: 'kneel' | 'sit';
  feet: { L: THREE.Vector3; R: THREE.Vector3; swing: 'L' | 'R'; k: number; from: THREE.Vector3 };
}

interface Falling {
  t: FallTile;
  state: 0 | 1 | 2 | 3;
  wait: number;
  k: number;
  v: number;
  axis: THREE.Vector3;
  spin: number;
  bits: THREE.Mesh | null;
  sprung: number;
}

/**
 * Level5Life — the back corridors' people, and the ceiling. They've the dead
 * to get out of the way and nowhere to take them; the rest have found a wall
 * to sit against. Nobody's in his way and nobody can help him, except to say
 * the lift still works.
 */
export class Level5Life {
  readonly people: Enemy[] = [];
  private hiders: Hider[] = [];
  private hauls: Haul[] = [];
  private falling: Falling[] = [];
  private begun = new Set<string>();
  private t = 0;
  private loud = 0;
  private dangle = { on: false, a: 0, v: 0, spark: 0, sparks: 0 };
  private ductT = -1;
  private readonly vent: VentMan;
  private readonly soda: SodaMan;
  private readonly mouth: Mouth = { at: new THREE.Vector3(), dir: new THREE.Vector3(-1, 0, 0) };
  private peeker: { a: BodyActor; open: number; v: number; shut: boolean } | null = null;
  private mourners: { a: BodyActor; at: THREE.Vector3; face: THREE.Vector3; ph: number }[] = [];
  private liftMan: { a: BodyActor; said: boolean; k: number } | null = null;
  private tubeT = 3;
  private tubeDip = 0;
  private said = new Set<string>();
  private gone = false;
  private static bitsMade: THREE.BufferGeometry[] | null = null;

  constructor(private h: LifeHost) {
    const H = h.halls;
    // ---- Two being dragged
    this.haul(0, 5, 21, 0.82, 'kneel');
    this.haul(1, 12, 27, 0.7, 'sit');
    // ---- Sat against the walls
    this.hide(V(-30.7, 0, 15.26), 0, 3);
    this.hide(V(-23.4, 0, 15.26), 0.15, 8);
    this.hide(V(-12.25, 0, 9.86), Math.PI - 0.1, 14);
    const phone = this.hide(V(-11.35, 0, 9.86), Math.PI + 0.25, 17);
    phone.a.e.holdProp(handPhone(), 0.03, 'R');
    this.hide(V(-0.34, 0, 10.55), Math.PI / 2, 22);
    this.hide(V(-9.14, 0, 6.2), -Math.PI / 2 - 0.35, 25);
    // ---- Over the ones under the sheets
    this.mourn(V(-26.95, 0, 11.0), V(0.12, 0, -1), 31);
    this.mourn(V(-7.1, 0, 16.02), V(0.05, 0, 1), 34);
    // ---- The dead nobody's got to yet
    this.lay(laidOut(1), ON_BACK, V(-1.75, 0, 10.0), 0.5, 40);
    this.lay(onFace(0), FACE_DOWN, V(-14.9, 0, 12.9), 2.3, 43);
    // ---- Behind the door
    {
      const e = this.person(V(8.72, 0, -2.3), Math.PI + 0.25, 47);
      this.peeker = { a: new BodyActor(e), open: 0.42, v: 0, shut: false };
      H.peek.hinge.rotation.y = 0.42;
    }
    // ---- In the vents; and at the machine
    const make = (at: THREE.Vector3, yaw: number, seed: number): Enemy => this.person(at, yaw, seed);
    this.vent = new VentMan(h, make);
    this.soda = new SodaMan(h, H.soda, make);
    // ---- By the lift
    {
      const e = this.person(V(16.7, 0, -1.36), Math.PI, 52);
      const stain = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.26), new THREE.MeshStandardMaterial({ color: 0x6e0a0a }));
      stain.position.set(0.04, -0.14, -0.16);
      e.addChestPatch(stain);
      this.liftMan = { a: new BodyActor(e), said: false, k: 0 };
    }
    for (const t of H.tiles) this.falling.push({ t, state: 0, wait: t.delay, k: 0, v: 0, axis: new THREE.Vector3().crossVectors(UP, t.tip).normalize(), spin: 1.5 + Math.random() * 3, bits: null, sprung: 0 });
    // Broken ones, made now: none to be built on the frame one lands
    for (const f of this.falling) {
      const b = new THREE.Mesh(Level5Life.bits()[Math.floor(Math.random() * 3)], f.t.obj.material as THREE.Material);
      b.visible = false;
      b.rotation.y = Math.random() * 7;
      H.live.add(b);
      f.bits = b;
    }
    this.poseDuct(0);
  }

  // -------------------------------------------------------------------- cast

  private person(at: THREE.Vector3, yaw: number, seed: number): Enemy {
    const e = new Enemy(at.clone(), yaw, seed, { name: 'STAFF', civilian: true });
    e.setScared();
    // (sat, crouched, bent over: he goes from there, not stood up first)
    e.ragdollFromPose = e.ragdollKeepBends = true;
    this.h.scene.add(e.root);
    this.h.shootables.push(...e.parts);
    this.people.push(e);
    return e;
  }

  private corpse(at: THREE.Vector3, seed: number): BodyActor {
    const e = new Enemy(at.clone(), 0, seed, { name: 'STAFF', civilian: true });
    e.setDeadFace();
    const stain = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.34), new THREE.MeshStandardMaterial({ color: 0x5e0808 }));
    stain.position.set(seed % 2 ? 0.05 : -0.06, 0.02, -0.16);
    e.addChestPatch(stain);
    this.h.scene.add(e.root);
    return new BodyActor(e);
  }

  private hide(at: THREE.Vector3, yaw: number, seed: number): Hider {
    const h: Hider = { a: new BodyActor(this.person(at, yaw, seed)), at, yaw, ph: seed * 1.7, up: 0, cover: 0, coverT: 0 };
    this.hiders.push(h);
    return h;
  }

  private mourn(at: THREE.Vector3, face: THREE.Vector3, seed: number): void {
    this.mourners.push({ a: new BodyActor(this.person(at, Math.atan2(-face.x, -face.z), seed)), at, face, ph: seed });
  }

  private lay(p: Posture, lie: THREE.Quaternion, at: THREE.Vector3, yaw: number, seed: number): void {
    const a = this.corpse(at, seed);
    const pose = posed(p, at, yaw, lie);
    for (let i = 0; i < 3; i++) a.set(pose, 1 / 60);
    this.still.push(a.e);
  }
  private still: Enemy[] = [];

  private haul(path: number, seedA: number, seedB: number, speed: number, rest: Haul['rest']): void {
    const curve = new THREE.CatmullRomCurve3(SMEARS[path], false, 'catmullrom', 0.4);
    const len = curve.getLength();
    const p = curve.getPointAt(0);
    const o: Haul = {
      who: new BodyActor(this.person(p, 0, seedA)), dead: this.corpse(p, seedB), curve, len, s: 0, stop: len - 0.25, speed,
      started: false, step: 0, done: -1, smear: path, sway: 0, rest,
      feet: { L: V(0, 0.03, 0), R: V(0, 0.03, 0), swing: 'L', k: 1, from: V(0, 0.03, 0) }
    };
    this.hauls.push(o);
    const { at, dir } = this.along(o, 1.55);
    const r = new THREE.Vector3().crossVectors(dir, UP);
    o.feet.L.copy(at).addScaledVector(r, 0.13).setY(0.03);
    o.feet.R.copy(at).addScaledVector(r, -0.13).addScaledVector(dir, 0.3).setY(0.03);
    this.poseHaul(o, 1 / 60, 0);
  }

  /** The path `ahead` metres past where the body's hips are; straight on past the end of it. */
  private along(o: Haul, ahead: number): { at: THREE.Vector3; dir: THREE.Vector3 } {
    const s = o.s + ahead;
    const u = Math.min(1, s / o.len);
    const at = o.curve.getPointAt(u);
    const dir = o.curve.getTangentAt(u).setY(0).normalize();
    if (s > o.len) at.addScaledVector(dir, s - o.len);
    return { at, dir };
  }

  // ------------------------------------------------------------------ update

  /** `at`: his feet; `eye`: the camera; `torch`: whether it's lit. */
  update(dt: number, at: THREE.Vector3, eye: THREE.Vector3, torch: boolean): void {
    if (this.gone) return;
    if (at.x > 60) {
      // Down in the basement: none of it's there any more
      this.gone = true;
      for (const e of [...this.people, ...this.still, ...this.hauls.map((o) => o.dead.e)]) {
        e.root.visible = false;
        if (e.model) e.model.visible = false;
      }
      this.h.halls.live.visible = false;
      return;
    }
    this.t += dt;
    this.loud = Math.max(0, this.loud - dt);
    this.triggers(at);
    this.updateTube(dt);
    this.updateFalling(dt, eye);
    this.updateDangler(dt, eye);
    if (this.ductT < 0) {
      if (this.vent.before(dt, at.x, eye)) {
        this.begun.add('duct');
        this.ductT = 0;
        this.loud = 2.6;
      }
      // (the tiles he's over)
      for (const f of this.falling) if (f.t.group === 'duct' && f.state === 0) f.t.obj.position.y = CEIL + 0.036 + 0.02 * this.vent.weight(f.t.obj.position.x);
    }
    this.updateDuct(dt, at, eye);
    const shown = (e: Enemy): boolean => {
      const p = e.root.position;
      const on = Math.hypot(p.x - eye.x, p.z - eye.z) < 21 || !e.alive;
      e.root.visible = on;
      return on;
    };
    this.vent.update(dt, this.ductT, this.mouth, eye, shown);
    this.soda.update(dt, at, eye, shown);
    for (const e of this.still) shown(e);
    for (const o of this.hauls) this.updateHaul(o, dt, at, eye, torch, shown);
    for (const h of this.hiders) if (this.living(h.a.e, dt) && shown(h.a.e)) this.updateHider(h, dt, eye);
    for (const m of this.mourners) if (this.living(m.a.e, dt) && shown(m.a.e)) this.updateMourner(m, dt);
    this.updatePeeker(dt, at, eye, shown);
    this.updateLiftMan(dt, eye, shown);
  }

  /** Still with us? If not, only the ragdoll to look after. */
  private living(e: Enemy, dt: number): boolean {
    if (e.alive) return true;
    e.update(dt);
    return false;
  }

  private once(key: string, who: string, text: string, secs = 3): void {
    if (this.said.has(key)) return;
    this.said.add(key);
    this.h.say(who, text, secs);
  }

  private triggers(at: THREE.Vector3): void {
    const go = (k: string, on: boolean): void => {
      if (on && !this.begun.has(k)) {
        this.begun.add(k);
        if (k === 'first') this.dangle.on = true;
        this.loud = 2.6;
      }
    };
    go('first', at.x > -24.4);
    // (coming down as he comes round the corner; all of it by the time he's looking past it at what's at the far end)
    go('row', at.x > -5.1);
    // (seen from the top of that corridor, whichever way he came into it)
    if (at.x > -3.9 && at.z < 12.9 && !this.soda.on) this.soda.ask(at.z);
    go('lift', at.x > 9.0);
    for (const o of this.hauls) if (!o.started && (o.smear === 0 ? this.t > 0.9 : at.x > -16.8)) o.started = true;
  }

  /** The tube: on, mostly; now and then it sags, and comes back. */
  private updateTube(dt: number): void {
    this.tubeT -= dt;
    if (this.tubeT <= 0) {
      this.tubeT = 3.5 + Math.random() * 4.5;
      this.tubeDip = 1;
    }
    this.tubeDip = Math.max(0, this.tubeDip - dt * 1.6);
    const k = 1 - 0.72 * Math.sin(Math.min(1, this.tubeDip) * Math.PI) - 0.03 * Math.sin(this.t * 37);
    const T = this.h.halls.tube;
    T.mat.emissiveIntensity = 2.2 * k;
    T.light.intensity = 7 * k;
  }

  // ------------------------------------------------------------- the ceiling

  /** Three ways a tile breaks, each a tile's worth of pieces lying where they've slid to. */
  private static bits(): THREE.BufferGeometry[] {
    if (this.bitsMade) return this.bitsMade;
    this.bitsMade = [0, 1, 2].map((n) => {
      const pos: number[] = [];
      const uv: number[] = [];
      const S = 0.29;
      // Cracked from a point off the middle out to the edges
      const c = [0.07 * (n - 1), 0.05 * (1 - n)];
      const rim: [number, number][] = [];
      const cuts = 5 + n;
      for (let i = 0; i < cuts; i++) {
        const a = (i / cuts) * Math.PI * 2 + 0.35 * Math.sin(i * 7.3 + n);
        const m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
        rim.push([(Math.cos(a) / m) * S, (Math.sin(a) / m) * S]);
      }
      const corners: [number, number][] = [[S, S], [-S, S], [-S, -S], [S, -S]];
      for (let i = 0; i < cuts; i++) {
        const p = rim[i];
        const q = rim[(i + 1) % cuts];
        const a0 = Math.atan2(p[1], p[0]);
        let a1 = Math.atan2(q[1], q[0]);
        if (a1 <= a0) a1 += Math.PI * 2;
        const poly: [number, number][] = [c as [number, number], p];
        for (let k = 0; k < 8; k++) {
          const w = corners[k % 4];
          const b = Math.PI / 4 + (k * Math.PI) / 2 - Math.PI * 2;
          for (const o of [0, Math.PI * 2]) if (b + o > a0 + 0.02 && b + o < a1 - 0.02 && !poly.includes(w)) poly.push(w);
        }
        poly.push(q);
        const mid = (a0 + a1) / 2;
        const out = 0.03 + 0.11 * Math.abs(Math.sin(i * 3.1 + n * 2));
        const turn = 0.5 * Math.sin(i * 5.7 + n);
        const tilt = 0.05 * Math.sin(i * 2.3 + n);
        const cx = poly.reduce((v, r) => v + r[0], 0) / poly.length;
        const cy = poly.reduce((v, r) => v + r[1], 0) / poly.length;
        const put = (v: [number, number], y: number): number[] => {
          const dx = v[0] - cx;
          const dy = v[1] - cy;
          const x = dx * Math.cos(turn) - dy * Math.sin(turn);
          const z = dx * Math.sin(turn) + dy * Math.cos(turn);
          return [cx + x + Math.cos(mid) * out, y + 0.012 + Math.abs(tilt) * 0.2 + x * tilt, cy + z + Math.sin(mid) * out];
        };
        const tri = (a: number[], b: number[], d: number[], ua: [number, number], ub: [number, number], ud: [number, number]): void => {
          pos.push(...a, ...b, ...d);
          for (const u of [ua, ub, ud]) uv.push(0.5 + u[0] / 0.58, 0.5 + u[1] / 0.58);
        };
        for (let k = 1; k < poly.length - 1; k++) tri(put(poly[0], 0.02), put(poly[k + 1], 0.02), put(poly[k], 0.02), poly[0], poly[k + 1], poly[k]);
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k];
          const b = poly[(k + 1) % poly.length];
          tri(put(a, 0), put(a, 0.02), put(b, 0.02), a, a, b);
          tri(put(a, 0), put(b, 0.02), put(b, 0), a, b, b);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.computeVertexNormals();
      return g;
    });
    return this.bitsMade;
  }

  private updateFalling(dt: number, eye: THREE.Vector3): void {
    for (const f of this.falling) {
      if (f.state === 3) {
        if (f.sprung < 1) {
          f.sprung = Math.min(1, f.sprung + dt / 0.28);
          const s = 0.8 + 0.25 * (1 - (1 - f.sprung) * (1 - f.sprung));
          f.bits!.scale.set(s, 1, s);
        }
        continue;
      }
      if (!this.begun.has(f.t.group)) continue;
      const o = f.t.obj;
      if (f.state === 0) {
        f.wait -= dt;
        if (f.wait > 0) continue;
        f.state = 1;
        this.h.particles.concreteChips(o.position.clone().setY(CEIL - 0.03), V(0, -1, 0), 0xb8b4a6);
      }
      if (f.state === 1) {
        // One edge lets go: it swings down out of the grid on the other
        f.k = Math.min(1, f.k + dt / 0.24);
        const a = f.k * f.k * 1.15;
        o.quaternion.setFromAxisAngle(f.axis, a);
        o.position.y = CEIL + 0.036 - Math.sin(a) * 0.29;
        if (f.k >= 1) {
          f.state = 2;
          f.v = 1.4;
        }
        continue;
      }
      f.v += 9.8 * dt;
      o.position.y -= f.v * dt;
      o.position.addScaledVector(f.t.tip, dt * 0.35);
      o.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(f.axis, f.spin * dt));
      if (o.position.y > 0.16) continue;
      f.state = 3;
      o.visible = false;
      f.bits!.position.set(o.position.x, 0.002, o.position.z);
      f.bits!.visible = true;
      const d = eye.distanceTo(o.position);
      const p = V(o.position.x, 0.05, o.position.z);
      for (let i = 0; i < 2; i++) this.h.particles.dustPuff(p, V(Math.random() - 0.5, 0, Math.random() - 0.5), 0.5, 0.01);
      this.h.particles.concreteChips(p, UP, 0xb8b4a6);
      if (d < 14) this.h.audio.bodyThud(d + 5);
    }
  }

  private updateDangler(dt: number, eye: THREE.Vector3): void {
    const D = this.dangle;
    if (!D.on) return;
    const P = this.h.halls.dangler;
    // It drops, is caught by its cable, and swings about where it comes to hang
    const hang = -0.86;
    const was = D.a;
    D.v += (Math.cos(D.a) * -15 + (D.a < hang ? (hang - D.a) * 190 : 0)) * dt;
    D.v *= Math.exp(-dt * (D.a < hang ? 5 : 0.6));
    D.a += D.v * dt;
    if (was > hang && D.a <= hang) {
      const d = eye.distanceTo(P.pivot.position);
      if (D.sparks === 0) {
        this.h.audio.ventRattle(d);
        this.h.shake(0.25);
      }
      D.sparks = Math.max(D.sparks, 0.01);
    }
    P.pivot.rotation.z = D.a;
    if (D.sparks > 0) {
      D.sparks += dt;
      D.spark -= dt;
      if (D.spark <= 0 && D.sparks < 40) {
        D.spark = (D.sparks < 1.5 ? 0.12 : 1.4) + Math.random() * (D.sparks < 1.5 ? 0.2 : 3.4);
        const p = P.tip.getWorldPosition(new THREE.Vector3());
        this.h.particles.electricSparks(p, 7);
        this.h.particles.sparks(p, V(Math.random() - 0.5, -0.4, Math.random() - 0.5), 8, 0);
        this.h.audio.electricCrackle(eye.distanceTo(p) + 3);
      }
    }
  }

  /** Up where it belongs (0); caught by its strap (1); down (2). */
  private poseDuct(k: number): void {
    const D = this.h.halls.duct;
    const [a, b] = k < 1 ? [D.up, D.hung] : [D.hung, D.down];
    const u = k < 1 ? k : k - 1;
    D.obj.position.lerpVectors(a.pos, b.pos, u);
    D.obj.quaternion.setFromEuler(a.rot).slerp(new THREE.Quaternion().setFromEuler(b.rot), u);
    D.obj.updateMatrixWorld(true);
    D.mouth.getWorldPosition(this.mouth.at);
    this.mouth.dir.set(-1, 0, 0).applyQuaternion(D.obj.quaternion);
  }

  private updateDuct(dt: number, at: THREE.Vector3, eye: THREE.Vector3): void {
    if (this.ductT < 0) return;
    const D = this.h.halls.duct;
    const was = this.ductT;
    this.ductT += dt;
    const LAND = VENT.land;
    const t = this.ductT;
    if (t < LAND + 0.5) {
      let k: number;
      if (t < VENT.hang) k = Math.max(0, (t - VENT.give) / (VENT.hang - VENT.give)) ** 2;
      // Swinging on it, with somebody going down the inside
      else if (t < VENT.snap) k = 1 + 0.09 * Math.exp(-(t - VENT.hang) * 3.2) * Math.sin((t - VENT.hang) * 15);
      else if (t < LAND) k = 1 + ((t - VENT.snap) / (LAND - VENT.snap)) ** 2;
      // It bounces on its end the once
      else k = 2 - (t < LAND + 0.34 ? 0.09 * Math.sin(((t - LAND) / 0.34) * Math.PI) : 0);
      this.poseDuct(k);
    }
    if (was < VENT.hang && t >= VENT.hang) {
      const d = eye.distanceTo(this.mouth.at);
      this.h.audio.ventRattle(d);
      this.h.shake(0.35);
      this.h.particles.dust(V(PLAN.duct.x, CEIL - 0.1, PLAN.duct.z), 0.8, 0.4);
    }
    if (was < LAND && t >= LAND) {
      const p = V(PLAN.duct.x - 0.75, 0.06, PLAN.duct.z);
      this.h.particles.dust(p, 1.4, 0.55);
      this.h.particles.sparks(p, V(-0.6, 0.7, 0.2), 14, 0);
      for (let i = 0; i < 5; i++) this.h.particles.dustPuff(V(p.x + Math.random() * 1.6, CEIL - 0.1, p.z + (Math.random() - 0.5) * 0.8), V(0, -1, 0), 0.7, 0);
      const d = eye.distanceTo(p);
      this.h.audio.ventRattle(d);
      this.h.audio.bodyThud(d);
      this.h.shake(0.7);
      this.loud = 3;
    }
    if (t > LAND && D.block.disabled) {
      // (never on top of him: he's let out of it first)
      const b = D.block.box;
      if (at.x < b.min.x - 0.36 || at.x > b.max.x + 0.36 || at.z < b.min.z - 0.36 || at.z > b.max.z + 0.36) D.block.disabled = false;
    }
  }

  // --------------------------------------------------------------- the people

  private updateHaul(o: Haul, dt: number, at: THREE.Vector3, eye: THREE.Vector3, torch: boolean, shown: (e: Enemy) => boolean): void {
    const e = o.who.e;
    if (!e.alive) {
      e.update(dt);
      if (o.done < 0) {
        o.done = 0;
        this.settleDead(o);
      }
      shown(o.dead.e);
      return;
    }
    const lead = this.along(o, 1.4);
    const near = Math.hypot(lead.at.x - at.x, lead.at.z - at.z);
    const d = Math.hypot(e.root.position.x - eye.x, e.root.position.z - eye.z);
    let v = 0;
    if (o.started && o.done < 0) {
      // In heaves: a pull, and a breath
      const heave = 0.35 + 0.65 * Math.max(0, Math.sin(this.t * 3.1 + o.smear));
      v = near < 0.85 ? 0 : o.speed * heave * (d < 3.2 ? 1.25 : 1) * 1.5;
      o.s = Math.min(o.stop, o.s + v * dt);
      if (o.s >= o.stop - 0.01) {
        o.done = 0;
        o.who.ease(0.9);
        o.dead.ease(0.55);
        this.h.audio.bodyThud(d + 3);
      }
      const S = this.h.halls.smears[o.smear];
      (S.mesh.geometry as THREE.BufferGeometry).setDrawRange(0, Math.floor((o.s / o.len) * S.segments) * 6);
    } else if (o.done >= 0) o.done += dt;
    if (d < 5.2) {
      if (o.smear === 0 && o.done < 0) this.once('haul0', 'STAFF', torch ? 'Get that light off him. Please.' : 'Mind him. Mind his head.', 3);
      if (o.smear === 1 && o.done < 0) this.once('haul1', 'STAFF', 'The ceiling is going! Keep to the walls!', 3);
    }
    const a = shown(e);
    const b = shown(o.dead.e);
    if (a || b) this.poseHaul(o, dt, v, eye);
  }

  /** Whoever had him is gone: he's down where he was. */
  private settleDead(o: Haul): void {
    const at = this.along(o, 0);
    o.dead.ease(0.3);
    const p = posed(laidOut(3), at.at.setY(0), Math.atan2(-at.dir.x, -at.dir.z), ON_BACK);
    for (let i = 0; i < 24; i++) o.dead.set(p, 1 / 60);
  }

  private poseHaul(o: Haul, dt: number, v: number, eye?: THREE.Vector3): void {
    const { at: hips, dir } = this.along(o, 0);
    const ahead = this.along(o, 0.9);
    const pull = ahead.at.clone().sub(hips).setY(0).normalize();
    o.sway += (Math.sin(this.t * 3.1 + o.smear) * (v > 0 ? 1 : 0) - o.sway) * Math.min(1, dt * 4);
    if (o.done >= 0) {
      // Let go of: his arms come down either side of his head
      const lie = posed(laidOut(3), hips.clone().setY(0), Math.atan2(-dir.x, -dir.z), ON_BACK);
      if (o.done < 1.2) o.dead.set(lie, dt);
      const by = this.along(o, 1.25).at;
      const f = dir.clone().negate();
      if (o.rest === 'kneel') {
        const breath = Math.sin(this.t * 3.4) * 0.02;
        o.who.set(this.kneeling(by, f, breath, eye), dt);
      } else {
        const p = hugKnees(0.55, 0.03 * Math.sin(this.t * 1.6), 0.02 * Math.sin(this.t * 19));
        o.who.set(posed(p, by, Math.atan2(-f.x, -f.z)), dt);
      }
      return;
    }
    const grip = ahead.at.clone().addScaledVector(pull, 0.06).setY(0.66 + 0.05 * Math.sin(this.t * 6.2 + o.smear));
    o.dead.set(hauled(grip, pull, 0, o.sway), dt);
    o.dead.e.root.position.copy(hips);
    // Him: backwards, bent to it, one foot after the other
    const body = this.along(o, 1.5);
    const f = body.dir.clone().negate();
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const F = o.feet;
    if (F.k >= 1 && v > 0.05) {
      // Whichever's been left the nearer the body goes back past the other
      const back = (p: THREE.Vector3): number => p.clone().sub(body.at).dot(body.dir);
      if (Math.min(back(F.L), back(F.R)) < 0.02) {
        F.swing = back(F.L) < back(F.R) ? 'L' : 'R';
        F.from.copy(F[F.swing]);
        F.k = 0;
      }
    }
    if (F.k < 1) {
      F.k = Math.min(1, F.k + dt / 0.3);
      const to = body.at.clone().addScaledVector(body.dir, 0.42).addScaledVector(r, F.swing === 'L' ? -0.14 : 0.14);
      const u = smooth(F.k);
      F[F.swing].lerpVectors(F.from, to, u).setY(0.03 + Math.sin(u * Math.PI) * 0.09);
    }
    const heave = Math.sin(this.t * 3.1 + o.smear);
    const mid = F.L.clone().add(F.R).multiplyScalar(0.5);
    const hip = body.at.clone().lerp(mid, 0.45).setY(0.77 - 0.03 * heave).addScaledVector(body.dir, 0.05 * heave);
    const lean = 0.98 - 0.12 * heave;
    const torso = f.clone().multiplyScalar(lean).addScaledVector(UP, 0.8).normalize();
    const look = eye && Math.hypot(eye.x - hip.x, eye.z - hip.z) < 7 ? eye.clone().sub(hip.clone().setY(1.2)).normalize() : f.clone().addScaledVector(UP, -0.5).normalize();
    if (look.dot(f) < 0.1) look.addScaledVector(f, 0.9).normalize();
    o.who.e.root.position.copy(hip).setY(0);
    o.who.set(
      working({
        hips: hip, facing: f, pelvis: f.clone().multiplyScalar(0.5).addScaledVector(UP, 1).normalize(), torso,
        head: torso.clone().addScaledVector(UP, 0.7).normalize(), face: look,
        handL: grip.clone().addScaledVector(r, -0.12), handR: grip.clone().addScaledVector(r, 0.12),
        footL: F.L, footR: F.R, elbow: 0.35
      }),
      dt
    );
  }

  /** Down on both knees over somebody, hands on them; the back going. */
  private kneeling(at: THREE.Vector3, f: THREE.Vector3, breath: number, look?: THREE.Vector3, bow = 0.55): LimbPose {
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const hips = at.clone().setY(0.4);
    const torso = f.clone().multiplyScalar(bow + breath).addScaledVector(UP, 1).normalize();
    const foot = (k: number): THREE.Vector3 => hips.clone().addScaledVector(f, -0.24).addScaledVector(r, k * 0.13).setY(0.05);
    let face: THREE.Vector3 | undefined;
    if (look && look.distanceTo(hips) < 5) {
      face = look.clone().sub(hips.clone().setY(0.95)).normalize();
      if (face.dot(f) < 0.15) face.addScaledVector(f, 0.8).normalize();
    }
    return working({
      hips, facing: f, torso, head: torso.clone().addScaledVector(f, 0.3).normalize(), face,
      handL: hips.clone().addScaledVector(f, 0.52).addScaledVector(r, -0.12).setY(0.3 + breath), handR: hips.clone().addScaledVector(f, 0.56).addScaledVector(r, 0.1).setY(0.31 + breath),
      footL: foot(-1), footR: foot(1), knee: f.clone().addScaledVector(UP, -0.6), elbow: 0.5
    });
  }

  private updateHider(h: Hider, dt: number, eye: THREE.Vector3): void {
    const d = Math.hypot(h.at.x - eye.x, h.at.z - eye.z);
    if (this.loud > 0 && d < 9) h.coverT = 0.8 + (h.ph % 1);
    h.coverT -= dt;
    const cover = h.coverT > 0 ? 1 : 0;
    h.cover += (cover - h.cover) * Math.min(1, dt * 9);
    const up = d < 4.2 && !cover ? 0.95 : 0;
    h.up += (up - h.up) * Math.min(1, dt * 3);
    const shake = (0.012 + 0.018 * h.cover) * (Math.sin(this.t * 21 + h.ph) + 0.6 * Math.sin(this.t * 33 + h.ph * 2));
    const rock = 0.035 * Math.sin(this.t * 1.7 + h.ph);
    const p = hugKnees(h.up, rock, shake);
    const c = coverHead(rock, shake);
    const mix = (a?: [number, number, number], b?: [number, number, number]): [number, number, number] => [0, 1, 2].map((i) => a![i] + (b![i] - a![i]) * h.cover) as [number, number, number];
    const q: Posture = { ...p };
    for (const k of ['torso', 'head', 'armL', 'foreL', 'armR', 'foreR'] as const) q[k] = mix(p[k], c[k]);
    h.a.set(posed(q, h.at, h.yaw), dt);
    h.a.e.setMood(0.12 + 0.25 * h.cover, h.cover > 0.5 ? 0.1 : 1, 0, 0.9);
  }

  private updateMourner(m: { a: BodyActor; at: THREE.Vector3; face: THREE.Vector3; ph: number }, dt: number): void {
    // Crying's in the shoulders: it comes in runs
    const run = Math.max(0, Math.sin(this.t * 0.7 + m.ph));
    const b = 0.03 * Math.sin(this.t * 9 + m.ph) * run + 0.02 * Math.sin(this.t * 1.9);
    m.a.set(this.kneeling(m.at, m.face, b, undefined, 0.75), dt);
    m.a.e.setMood(0.25 + 0.2 * run, 0.15, 0, 1);
  }

  private updatePeeker(dt: number, at: THREE.Vector3, eye: THREE.Vector3, shown: (e: Enemy) => boolean): void {
    const P = this.peeker;
    if (!P) return;
    const H = this.h.halls.peek;
    const e = P.a.e;
    const d = Math.hypot(at.x - PLAN.peekDoor.x, at.z - PLAN.peekDoor.z);
    if (!P.shut && e.alive && d < 3.1) {
      P.shut = true;
      this.once('peek', 'STAFF', 'No! There is no room in here!', 2.4);
    }
    if (P.shut && P.open > 0) {
      P.v += 26 * dt;
      P.open = Math.max(0, P.open - P.v * dt);
      if (P.open === 0) {
        this.h.audio.stairDoorBang();
        this.h.particles.dustPuff(V(PLAN.peekDoor.x, 2.1, -1.55), V(0, 0, 1), 0.3, 0);
      }
      H.hinge.rotation.y = P.open;
    }
    if (!e.alive) {
      e.update(dt);
      return;
    }
    if (P.shut && P.open === 0) {
      e.root.visible = false;
      return;
    }
    if (!shown(e)) return;
    // One eye round the edge of it, a hand on the door
    const f = V(-0.25, 0, 1).normalize();
    const edge = V(PLAN.peekDoor.x - 0.475 + Math.cos(P.open) * 0.93, 1.28, PLAN.peekDoor.z - Math.sin(P.open) * 0.93);
    const lean = 0.1 * Math.sin(this.t * 0.9);
    const hips = V(8.76 + lean * 0.2, 0.86, -2.32);
    P.a.set(
      working({
        hips, facing: f, torso: V(-0.14 + lean * 0.3, 1, 0.2).normalize(), head: V(-0.3 + lean * 0.4, 1, 0.12).normalize(), face: eye.clone().sub(V(8.7, 1.55, -2.2)).normalize(),
        handL: V(8.95, 0.95, -2.05), handR: edge.clone().add(V(0.03, 0, -0.05)), footL: V(8.9, 0.03, -2.28), footR: V(8.62, 0.03, -2.42), elbow: 0.4
      }),
      dt
    );
  }

  private updateLiftMan(dt: number, eye: THREE.Vector3, shown: (e: Enemy) => boolean): void {
    const M = this.liftMan;
    if (!M || !this.living(M.a.e, dt) || !shown(M.a.e)) return;
    const d = Math.hypot(16.7 - eye.x, -1.36 - eye.z);
    if (d < 5.5 && !M.said) {
      M.said = true;
      this.h.say('NADIA — FACILITIES', "The lift's on its own supply. Go on. Take it.", 4);
    }
    // An arm up at the doors, then back to what it was doing
    M.k += ((d < 5.5 && d > 1.4 ? 1 : 0) - M.k) * Math.min(1, dt * 3);
    const br = 0.02 * Math.sin(this.t * 2.6);
    const k = M.k;
    const l = (a: number, b: number): number => a + (b - a) * k;
    const p: Posture = {
      hips: 0.13, pelvis: [0, 1, 0.3], torso: [0.06, 1, 0.22 + br], head: [0.12, 1, 0.1 - 0.15 * k],
      legL: [0.12, 0.03, -1], shinL: [0.08, -0.06, -1], legR: [0.25, 0.62, -0.75], shinR: [0.02, -1, -0.25],
      armR: [0.25, -0.85, -0.35], foreR: [-0.85, -0.05, -0.5],
      armL: [l(-0.4, -0.95), l(-0.9, 0.12), l(0.05, -0.25)], foreL: [l(-0.15, -0.95), l(-0.95, 0.3 + br), l(-0.15, -0.25)]
    };
    const pose = posed(p, V(16.7, 0, -1.3), Math.PI);
    M.a.set(pose, dt);
    M.a.e.setMood(0.3, 0.8, 0, 0.8);
  }

  /** Shot by Ravi: they go down as they are. */
  hit(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, world: CANNON.World, part: string, scale: number): void {
    e.die(point, dir, world, part, scale);
  }
}
