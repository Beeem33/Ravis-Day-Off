import * as THREE from 'three';
import { withGlock } from './GunModels';
import { HitmanVisual } from './HitmanVisual';
import type { Enemy, EnemyRig } from './Enemy';

/**
 * GunmanAnim — a man with a pistol in both hands, moving the way B does in
 * the reference clip he filmed for it (IMG_8217, Dec 2026). The clip was
 * motion-tracked and the numbers below are read off it:
 *
 *  - idle: left foot forward, right foot back and turned out; hips 20° and
 *    shoulders 26° round to his right; the pistol at chin height, right elbow
 *    out, left arm across under it, head tipped down to the sights
 *  - walking: the same guard kept, knees bent and hips back, short quick steps
 *    (2.2 a second) with the left foot always the leading one. The feet are
 *    planted and pushed along the ground whichever way he goes, so back is
 *    the walk reversed and sideways is the same step taken across
 *  - firing: the muzzle thrown right up and the hands with it, back down on
 *    the sights in about 0.4 s
 *  - reloading, 4 s: gun canted in and the slide locked back; muzzle up by
 *    his right cheek and the empty mag stripped and flung out to his left;
 *    the hand behind his hip for a fresh one, up and in; over the top to let
 *    the slide go; and back on the sights
 *
 * It takes over a man's whole pose while `active`: nothing of it runs for an
 * enemy that has not been given one (Enemy.animator), and only the testing
 * range gives them out.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const c01 = (x: number): number => Math.min(1, Math.max(0, x));
const ease = (x: number): number => {
  const k = c01(x);
  return k * k * (3 - 2 * k);
};
const DEG = Math.PI / 180;

/** Steps: one foot's whole cycle (s), and how much of it that foot is on the ground. */
const CYCLE = 0.91;
const GROUNDED = 0.6;
const LIFT = 0.075;
/** The guard: where each ankle stands from under him, and how far its toes are turned (+ to his left). */
const FOOT_L = { x: -0.13, z: -0.15, yaw: -0.05 };
const FOOT_R = { x: 0.15, z: 0.15, yaw: -0.62 };
/** The gun's hold from between his shoulders, body frame (−Z ahead, +X his right). */
const AIM = V(0.07, 0.035, -0.43);
/** One shot, thrown up and back down. */
const KICK = 0.42;

/** The Glock's own frame: barrel down −Z, +Y up, +X his right. */
const GRIP = V(0, -0.03, 0.07);
const MUZZLE = V(0, 0.045, -0.16);
/** Its magazine, where a hand takes it by the base. */
const MAG_HOLD = V(0, -0.095, 0.08);
const RAKE = V(0, 1, -0.3).normalize();

interface GunKey {
  t: number;
  /** From between the shoulders, body frame. */
  p: THREE.Vector3;
  q: THREE.Quaternion;
}
interface HandKey {
  t: number;
  /** In the gun's frame, or the body's (from between the shoulders). */
  on: 'gun' | 'body';
  at: THREE.Vector3;
  thumb: THREE.Vector3;
  palm: THREE.Vector3;
  curl: number;
  pole: THREE.Vector3;
}
/** The rest of him through the reload: chest turn and side lean, head turn and dip (radians, on top of the guard; `yaw` is the whole turn). */
interface BodyKey {
  t: number;
  yaw: number;
  side: number;
  look: number;
  dip: number;
}

const aimQ = (f: THREE.Vector3, up: THREE.Vector3): THREE.Quaternion => {
  const z = f.clone().normalize().negate();
  const y = up.clone().addScaledVector(z, -up.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
};
const gk = (t: number, p: THREE.Vector3, f: THREE.Vector3, up: THREE.Vector3): GunKey => ({ t, p, q: aimQ(f, up) });

const LEVEL = [V(0, 0, -1), V(0, 1, 0)] as const;
const CANT = [V(-0.5, 0.42, -0.76), V(0.25, 0.9, 0.3)] as const;
const UPRIGHT = [V(0.3, 0.88, -0.36), V(0.8, -0.38, -0.25)] as const;
const RELOAD_GUN: GunKey[] = [
  gk(0, AIM, ...LEVEL),
  gk(0.32, V(0.06, 0.02, -0.34), ...CANT),
  gk(1.12, V(0.05, 0.0, -0.33), ...CANT),
  gk(1.4, V(0.15, -0.03, -0.32), ...UPRIGHT),
  gk(1.8, V(0.17, -0.04, -0.31), ...UPRIGHT),
  gk(2.2, V(0.1, -0.1, -0.31), V(0.12, 0.9, -0.42), V(0.75, -0.3, -0.45)),
  gk(2.62, V(0.07, -0.1, -0.31), V(0.05, 0.9, -0.42), V(0.75, -0.25, -0.45)),
  gk(2.95, V(0.05, -0.08, -0.32), V(-0.1, 0.75, -0.6), V(0.7, 0.2, 0.1)),
  gk(3.2, V(0.05, 0.0, -0.33), ...CANT),
  gk(3.5, V(0.05, 0.01, -0.34), ...CANT),
  gk(3.92, AIM, ...LEVEL)
];

const DOWN = V(-0.4, -1, 0.05);
const OUT = V(-1, -0.35, 0.1);
const ON_GRIP = { on: 'gun' as const, at: V(-0.022, -0.04, 0.045), thumb: RAKE, palm: V(1, 0, 0.35), curl: 0.95, pole: DOWN };
/** Palm down over the back of the slide, thumb to him. */
const slide = (t: number, z: number, y = 0.05, curl = 0.9): HandKey => ({ t, on: 'gun', at: V(-0.004, y, z), thumb: V(0, 0, 1), palm: V(0, -1, 0), curl, pole: OUT });
const mag = (t: number, dy: number, curl = 1): HandKey => ({ t, on: 'gun', at: V(0, MAG_HOLD.y - dy, MAG_HOLD.z + dy * 0.3), thumb: RAKE, palm: V(1, 0, 0), curl, pole: OUT });
const free = (t: number, at: THREE.Vector3, thumb: THREE.Vector3, palm: THREE.Vector3, curl: number, pole = OUT): HandKey => ({ t, on: 'body', at, thumb, palm, curl, pole });
const RELOAD_HAND: HandKey[] = [
  { t: 0, ...ON_GRIP },
  { t: 0.2, ...ON_GRIP },
  slide(0.42, 0.0, 0.13, 0.15),
  slide(0.58, 0.05),
  slide(0.72, 0.05),
  slide(0.92, 0.09),
  slide(1.05, 0.09, 0.07, 0.4),
  mag(1.38, 0),
  mag(1.48, 0),
  mag(1.62, 0.15),
  // Flung out, arm straight, the hand open
  free(1.76, V(-0.8, 0.0, -0.12), V(0, 0.6, -0.8), V(-0.2, -0.8, -0.55), 0.05, V(0, -1, 0.3)),
  free(1.9, V(-0.55, -0.27, -0.02), V(0, 0.4, -0.9), V(0.2, -0.5, -0.4), 0.1, V(-0.4, -0.3, 0.9)),
  // Behind the hip for the next one
  free(2.12, V(-0.19, -0.46, 0.2), V(0.1, -0.9, -0.3), V(0.6, 0, -0.8), 0.6, V(-1, 0, 0.5)),
  free(2.5, V(-0.18, -0.45, 0.2), V(0.1, -0.9, -0.3), V(0.6, 0, -0.8), 1, V(-1, 0, 0.5)),
  free(2.65, V(-0.42, -0.36, -0.03), V(0.1, 0.5, -0.8), V(0.9, 0, -0.1), 1, V(-1, 0, 0.5)),
  free(2.78, V(-0.32, -0.16, -0.24), V(0.5, 0.75, -0.3), V(0.7, -0.4, -0.3), 1),
  mag(2.92, 0.14),
  mag(3.02, 0),
  mag(3.08, -0.004),
  slide(3.24, 0.06, 0.12, 0.15),
  slide(3.32, 0.09),
  slide(3.42, 0.095),
  slide(3.54, 0.15, 0.1, 0.2),
  { t: 3.78, ...ON_GRIP, curl: 0.4 },
  { t: 3.92, ...ON_GRIP }
];
const YAW = -26 * DEG;
const RELOAD_BODY: BodyKey[] = [
  { t: 0, yaw: YAW, side: 0, look: 0, dip: 0 },
  { t: 0.45, yaw: -5 * DEG, side: 1 * DEG, look: 0.12, dip: -0.12 },
  { t: 1.1, yaw: 0, side: 2 * DEG, look: 0.12, dip: -0.12 },
  { t: 1.6, yaw: 2 * DEG, side: 9 * DEG, look: 0, dip: -0.05 },
  { t: 1.78, yaw: 12 * DEG, side: 11 * DEG, look: 0.15, dip: -0.08 },
  { t: 2.2, yaw: 10 * DEG, side: 10 * DEG, look: 0.45, dip: -0.28 },
  { t: 2.6, yaw: 11 * DEG, side: 10 * DEG, look: 0.4, dip: -0.28 },
  { t: 2.95, yaw: 9 * DEG, side: 11 * DEG, look: 0.12, dip: -0.25 },
  { t: 3.3, yaw: -2 * DEG, side: 5 * DEG, look: 0.05, dip: -0.12 },
  { t: 3.6, yaw: -15 * DEG, side: 0, look: 0, dip: -0.05 },
  { t: 3.95, yaw: YAW, side: 0, look: 0, dip: 0 }
];

export type GunmanEvent = 'slideBack' | 'magOut' | 'magIn' | 'slideHome';
const RELOAD_EVENTS: [number, GunmanEvent][] = [
  [0.8, 'slideBack'],
  [1.5, 'magOut'],
  [3.02, 'magIn'],
  [3.42, 'slideHome']
];

/** The two keys either side of `t`, and how far between. */
function span<K extends { t: number }>(keys: K[], t: number): [K, K, number] {
  let i = 0;
  while (i < keys.length - 2 && t >= keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  return [a, b, ease((t - a.t) / (b.t - a.t))];
}

export class GunmanAnim {
  static readonly RELOAD_TIME = 3.95;
  /** Off, he is left to whatever else poses him (a death, a grab, a throw). */
  active = true;
  /** Which way he steps, body frame, m/s: x to his right, z behind him. */
  readonly move = new THREE.Vector2();
  /** Reload events, for the sound of it. */
  onEvent: ((e: GunmanEvent) => void) | null = null;
  /** The empty mag leaves his hand: where, how it's turned, and which way it's flung (world). */
  onMagFlung: ((pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; direction: THREE.Vector3 }) => void) | null = null;

  /** `move`, eased: what the feet push against the ground at — so what he should be moved by. */
  readonly vel = new THREE.Vector2();
  private was = false;
  private t = Math.random() * 20;
  private phase = Math.random();
  private stride = 0;
  private shotT = 9;
  private shotAmp = 0;
  private shotTwist = 0;
  private reloadT = -1;
  private fired = 0;
  private flung = false;

  private readonly gun = new THREE.Group();
  private readonly slideG = new THREE.Group();
  private readonly magG = new THREE.Group();
  private readonly goal = {
    R: { at: V(), thumb: V(), palm: V(), pole: V(), curl: 1 },
    L: { at: V(), thumb: V(), palm: V(), pole: V(), curl: 1 }
  };
  /** The model's legs: hip joints from the pelvis' middle, and the bones' lengths. */
  private readonly legs: { hip: THREE.Vector3; a: number; b: number; ankle: number }[];

  constructor(private readonly e: Enemy) {
    const body = new THREE.Group();
    body.rotation.y = Math.PI / 2;
    this.gun.add(body, this.slideG, this.magG);
    withGlock((glb) => {
      body.add(glb);
      const inv = new THREE.Matrix4().copy(body.matrix.compose(body.position, body.quaternion, body.scale));
      for (const [name, to] of [['Slide', this.slideG], ['Magazine', this.magG]] as const) {
        const part = glb.getObjectByName(name);
        if (!part) continue;
        // Into the gun's own frame, wherever the gun is by the time this arrives
        part.updateMatrix();
        const m = inv.clone().multiply(part.matrix);
        to.add(part);
        m.decompose(part.position, part.quaternion, part.scale);
      }
    });
    e.equipWeapon(this.gun, GRIP, ON_GRIP.at, MUZZLE);
    e.gunHalf.set(0.02, 0.09, 0.12);
    this.legs = (['L', 'R'] as const).map((sd) => {
      if (!HitmanVisual.ready) return { hip: V(sd === 'L' ? -0.115 : 0.115, -0.14, 0), a: 0.41, b: 0.41, ankle: 0 };
      const p = (n: string): THREE.Vector3 => HitmanVisual.restOf(`${n}_${sd}`).modelP;
      return {
        hip: p('UpperLeg').clone().sub(V(0, 0.96, 0)),
        a: p('UpperLeg').distanceTo(p('LowerLeg')),
        b: p('LowerLeg').distanceTo(p('Foot')),
        ankle: p('Foot').y
      };
    });
    e.animator = this;
  }

  get reloading(): boolean {
    return this.reloadT >= 0;
  }
  /** Back on the sights and ready for another. */
  get steady(): boolean {
    return !this.reloading && this.shotT > KICK * 0.9;
  }

  /** One shot's worth of recoil. The scene makes the flash and the noise. */
  fire(): void {
    this.shotT = 0;
    this.shotAmp = (42 + Math.random() * 28) * DEG;
    this.shotTwist = (Math.random() - 0.35) * 0.16;
  }

  reload(): void {
    if (this.reloading) return;
    this.reloadT = 0;
    this.fired = 0;
    this.flung = false;
  }

  /** Let go of him, everything this turned that the ordinary animation doesn't square up put back. */
  private release(rig: EnemyRig): void {
    this.was = false;
    this.reloadT = -1;
    this.shotT = 9;
    this.stride = 0;
    this.vel.set(0, 0);
    this.magG.visible = true;
    this.magG.position.set(0, 0, 0);
    this.magG.quaternion.identity();
    this.slideG.position.set(0, 0, 0);
    for (const sd of ['L', 'R'] as const) if (this.e.armGoal[sd] === this.goal[sd]) delete this.e.armGoal[sd];
    // (the rest it squares up itself: see Enemy.twisted and legsPlanted)
    rig.pelvis.rotation.x = rig.pelvis.rotation.y = 0;
    rig.head.rotation.z = 0;
  }

  private static _q = new THREE.Quaternion();
  private static _q2 = new THREE.Quaternion();
  private static _e = new THREE.Euler();
  private static _m = new THREE.Matrix4();

  /** Pose him. Called by Enemy once its own animation has run; true if this has him. */
  apply(dt: number, rig: EnemyRig): boolean {
    if (!this.active || !rig.able) {
      if (this.was) this.release(rig);
      return false;
    }
    this.was = true;
    const A = GunmanAnim;
    this.t += dt;
    this.shotT += dt;

    // ---- Which way, and how much of a walk it is
    this.vel.lerp(this.move, 1 - Math.exp(-dt * 7));
    const speed = this.vel.length();
    this.stride += (c01(speed / 0.35) - this.stride) * (1 - Math.exp(-dt * 10));
    const w = this.stride;
    if (w > 0.02) this.phase = (this.phase + dt / CYCLE) % 1;

    // ---- The reload's clock
    let rt = this.reloadT;
    if (rt >= 0) {
      rt = this.reloadT += dt;
      while (this.fired < RELOAD_EVENTS.length && rt >= RELOAD_EVENTS[this.fired][0]) this.onEvent?.(RELOAD_EVENTS[this.fired++][1]);
      if (rt >= A.RELOAD_TIME) rt = this.reloadT = -1;
    }

    // ---- A shot: up in a snap, held an instant, and settled back down
    const s = this.shotT;
    const kick = s < 0.06 ? ease(s / 0.06) : s < 0.12 ? 1 : 1 - ease((s - 0.12) / (KICK - 0.12));

    // ---- Hips: low and back, sinking on each step, his weight drifting while he stands
    const breathe = Math.sin(this.t * 1.7);
    const drift = Math.sin(this.t * 0.62) * 0.012 * (1 - w);
    const step = Math.cos(this.phase * Math.PI * 4 - 0.6); // twice a cycle: lowest as each foot lands
    const pelvis = rig.pelvis;
    pelvis.position.set(drift + Math.sin(this.phase * Math.PI * 2) * 0.016 * w, 0.96 - 0.045 - 0.03 * w - 0.016 * step * w, 0.02 + 0.025 * w);
    pelvis.quaternion.setFromEuler(A._e.set(-0.05 - 0.05 * w, -20 * DEG, Math.sin(this.phase * Math.PI * 2) * 0.025 * w, 'YXZ'));

    // ---- Legs
    for (let i = 0; i < 2; i++) this.leg(i, rig, w);

    // ---- Chest and head
    const [ba, bb, bk] = rt >= 0 ? span(RELOAD_BODY, rt) : [RELOAD_BODY[0], RELOAD_BODY[0], 0];
    const mix = (k: 'yaw' | 'side' | 'look' | 'dip'): number => THREE.MathUtils.lerp(ba[k], bb[k], bk);
    const yaw = mix('yaw');
    const lean = 10 * DEG + 7 * DEG * w + breathe * 0.006 - 5 * DEG * kick;
    rig.torso.quaternion.setFromEuler(A._e.set(-lean, yaw, -mix('side'), 'YXZ'));
    rig.torso.position.set(0, 0.31, 0).applyQuaternion(rig.torso.quaternion).add(pelvis.position);
    const chest = V(0, 0.45, 0).applyQuaternion(rig.torso.quaternion).add(pelvis.position);
    chest.y += breathe * 0.003;
    // Chin down to the sights, head tipped over them; eyes on whoever he's facing
    const nod = rt >= 0 ? 0.35 : 1;
    rig.head.quaternion.setFromEuler(A._e.set(-0.1 + mix('dip') + 0.07 * kick, mix('look') - 0.04, -0.21 * nod, 'YXZ'));
    rig.head.position.set(0, 0.185, -0.015).applyQuaternion(rig.torso.quaternion).add(chest);

    // ---- The gun, in the body's frame
    const at = V();
    const gq = A._q;
    if (rt >= 0) {
      const [a, b, k] = span(RELOAD_GUN, rt);
      at.lerpVectors(a.p, b.p, k);
      gq.slerpQuaternions(a.q, b.q, k);
    } else {
      at.copy(AIM);
      gq.identity();
      at.y += breathe * 0.004 + 0.006 * step * w;
      at.x += Math.sin(this.t * 0.9) * 0.004;
      gq.setFromEuler(A._e.set(Math.sin(this.t * 1.3) * 0.008, Math.sin(this.t * 0.8) * 0.008, 0));
    }
    if (kick > 0.001) {
      at.y += 0.075 * kick;
      at.z += 0.07 * kick;
      gq.premultiply(A._q2.setFromEuler(A._e.set(this.shotAmp * kick, this.shotTwist * kick, 0, 'YXZ')));
    }
    at.add(chest); // the grip in his fist
    const gunAt = at.clone().sub(GRIP.clone().applyQuaternion(gq)); // the gun's own origin
    const onGun = (p: THREE.Vector3): THREE.Vector3 => p.clone().applyQuaternion(gq).add(gunAt);

    // The slide: thrown by a shot, hauled and locked by hand, home when it's let go
    let back = s < 0.09 ? Math.sin((s / 0.09) * Math.PI) * 0.038 : 0;
    if (rt >= 0.72 && rt < 3.42) back = 0.038 * ease((rt - 0.72) / 0.18);
    else if (rt >= 3.42) back = 0.038 * (1 - c01((rt - 3.42) / 0.04));
    this.slideG.position.z = back;

    // ---- Hands
    const { R, L } = this.goal;
    R.at.copy(at);
    R.thumb.copy(RAKE).applyQuaternion(gq);
    R.palm.set(-1, 0, 0).applyQuaternion(gq);
    // Elbow out to the side on the sights, tucked down with the gun up by his face
    const tuck = rt >= 0 ? ease((rt - 1.1) / 0.3) * (1 - ease((rt - 3.0) / 0.4)) : 0;
    R.pole.set(0.95 - 0.55 * tuck, -0.62 - 0.4 * tuck, 0.05);
    if (rt >= 0) {
      const [a, b, k] = span(RELOAD_HAND, rt);
      const put = (key: HandKey): [THREE.Vector3, THREE.Vector3, THREE.Vector3] =>
        key.on === 'gun'
          ? [onGun(key.at), key.thumb.clone().applyQuaternion(gq), key.palm.clone().applyQuaternion(gq)]
          : [key.at.clone().add(chest), key.thumb.clone(), key.palm.clone()];
      const [p0, t0, m0] = put(a);
      const [p1, t1, m1] = put(b);
      L.at.lerpVectors(p0, p1, k);
      L.thumb.lerpVectors(t0.normalize(), t1.normalize(), k).normalize();
      L.palm.lerpVectors(m0.normalize(), m1.normalize(), k).normalize();
      L.pole.lerpVectors(a.pole, b.pole, k);
      L.curl = THREE.MathUtils.lerp(a.curl, b.curl, k);
    } else {
      L.at.copy(onGun(ON_GRIP.at));
      L.thumb.copy(RAKE).applyQuaternion(gq);
      L.palm.copy(ON_GRIP.palm).applyQuaternion(gq);
      L.pole.copy(ON_GRIP.pole);
      L.curl = ON_GRIP.curl;
    }

    // ---- The rig's own arms follow (the ragdoll, and anything that asks where they are, reads them)
    for (const [arm, fore, side, g] of [[rig.armL, rig.foreL, -1, L], [rig.armR, rig.foreR, 1, R]] as const) {
      arm.position.set(side * 0.29, 0, 0).applyQuaternion(rig.torso.quaternion).add(chest);
      rig.reach(arm, fore, g.at, side, V(g.pole.x * side, g.pole.y, g.pole.z));
    }

    // ---- The gun hung off the forearm it's a child of, put where it's wanted (equipWeapon lines the grip up on GRIP_AT)
    const holder = rig.weapon;
    const chainQ = A._q2.copy(rig.armR.quaternion).multiply(rig.foreR.quaternion).invert();
    holder.position
      .copy(gunAt)
      .sub(this.gun.position.clone().applyQuaternion(gq))
      .sub(rig.armR.position)
      .applyQuaternion(rig.armR.quaternion.clone().invert())
      .sub(rig.foreR.position)
      .applyQuaternion(rig.foreR.quaternion.clone().invert());
    holder.quaternion.copy(chainQ).multiply(gq);

    // ---- The magazine: in the gun, or in his hand
    const root = this.e.root;
    root.updateWorldMatrix(true, false);
    const carried = rt >= 0 && ((rt >= 1.48 && rt < 1.7) || (rt >= 2.3 && rt < 3.02));
    this.magG.visible = rt < 0 || rt < 1.7 || rt >= 2.3;
    if (carried) {
      const y = L.thumb.clone();
      const x = L.palm.clone().addScaledVector(y, -L.palm.dot(y)).normalize();
      const handQ = new THREE.Quaternion().setFromRotationMatrix(A._m.makeBasis(x, y, x.clone().cross(y)));
      // (the hand lies along the mag's rake: turned back to the mag's own upright)
      handQ.multiply(new THREE.Quaternion().setFromUnitVectors(RAKE, V(0, 1, 0)));
      const pos = L.at.clone().sub(MAG_HOLD.clone().applyQuaternion(handQ));
      const inv = gq.clone().invert();
      this.magG.position.copy(pos).sub(gunAt).applyQuaternion(inv);
      this.magG.quaternion.copy(inv).multiply(handQ);
    } else {
      this.magG.position.set(0, 0, 0);
      this.magG.quaternion.identity();
    }
    if (rt >= 1.7 && !this.flung) {
      this.flung = true;
      const rq = root.getWorldQuaternion(new THREE.Quaternion());
      this.onMagFlung?.({
        position: root.localToWorld(L.at.clone()),
        quaternion: rq.clone(),
        direction: V(-1, 0.25, -0.25).normalize().applyQuaternion(rq)
      });
    }

    // Out into the world, for the model's arms to be solved onto
    const rootQ = root.getWorldQuaternion(A._q2);
    for (const sd of ['L', 'R'] as const) {
      const g = this.goal[sd];
      root.localToWorld(g.at);
      g.thumb.applyQuaternion(rootQ);
      g.palm.applyQuaternion(rootQ);
      g.pole.applyQuaternion(rootQ);
      this.e.armGoal[sd] = g;
    }
    return true;
  }

  /**
   * One leg: the ankle where the step has it, the hip where the pelvis does,
   * and the knee bent out over the toes between them. On the ground the foot
   * goes back exactly as fast as he goes forward, so it stays where it was put.
   */
  private leg(i: number, rig: EnemyRig, w: number): void {
    const L = this.legs[i];
    const stand = i === 0 ? FOOT_L : FOOT_R;
    const ph = (this.phase + (i === 0 ? 0 : 0.5)) % 1;
    const reach = CYCLE * GROUNDED;
    let k: number;
    let up = 0;
    if (ph < GROUNDED) k = 0.5 - ph / GROUNDED;
    else {
      const f = (ph - GROUNDED) / (1 - GROUNDED);
      k = -0.5 + ease(f);
      up = Math.sin(f * Math.PI) * LIFT * w;
    }
    const foot = V(stand.x + this.vel.x * reach * k, L.ankle + up, stand.z + this.vel.y * reach * k);
    const [leg, shin] = i === 0 ? [rig.legL, rig.shinL] : [rig.legR, rig.shinR];
    const hip = L.hip.clone().applyQuaternion(rig.pelvis.quaternion).add(rig.pelvis.position);
    leg.position.copy(hip);
    const d = foot.sub(hip);
    const dist = THREE.MathUtils.clamp(d.length(), Math.abs(L.a - L.b) + 0.01, (L.a + L.b) * 0.998);
    d.normalize();
    const ahead = V(-Math.sin(stand.yaw), 0, -Math.cos(stand.yaw));
    ahead.addScaledVector(d, -ahead.dot(d)).normalize();
    const cosA = THREE.MathUtils.clamp((L.a * L.a + dist * dist - L.b * L.b) / (2 * L.a * dist), -1, 1);
    const thigh = d.clone().multiplyScalar(cosA).addScaledVector(ahead, Math.sqrt(1 - cosA * cosA));
    const cosK = THREE.MathUtils.clamp((L.a * L.a + L.b * L.b - dist * dist) / (2 * L.a * L.b), -1, 1);
    // The thigh hangs down its −Y with the knee's front to its −Z; the shin folds back about X
    const y = thigh.clone().negate();
    const x = ahead.clone().cross(d).normalize().negate();
    leg.quaternion.setFromRotationMatrix(GunmanAnim._m.makeBasis(x, y, x.clone().cross(y)));
    shin.rotation.set(-(Math.PI - Math.acos(cosK)), 0, 0);
  }
}
