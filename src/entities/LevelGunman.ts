import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import type { Enemy, EnemyAnimator, EnemyRig } from './Enemy';
import type { PoseSnapshot } from './HitmanVisual';
import { GunmanAnim } from './GunmanAnim';

/**
 * The testing range's gunmen (GunmanAnim), in every level: any armed man of
 * Calamity Company's stands, steps, runs, shoots, reloads, kneels in cover,
 * throws himself aside and fights on one-armed the way the range's do.
 *
 * The range runs its dummies itself (RangeGunmen). Here the level's own AI
 * does, and this only reads what it asks of him — which way he's moved,
 * whether he's aiming — and has the moves follow. Not aiming, the gun's held
 * low: he hasn't seen anything yet, and looks it. Whenever something else
 * poses him (a cutscene, a grab, a rifle slung on his back) he's let go of,
 * and eased back in after.
 */
export interface GunmenHost {
  scene: THREE.Object3D;
  audio: AudioManager;
  player: () => THREE.Vector3;
  eye: () => THREE.Vector3;
  dropMag: (pose: { position: THREE.Vector3; quaternion: THREE.Quaternion; direction: THREE.Vector3; mesh?: THREE.Object3D; half?: THREE.Vector3 }) => void;
  /** Nothing in the way from one to the other, and a floor at the end of it. */
  clear: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  /** Another round of a burst: seen and heard, and wide of Ravi. */
  wide: (e: Enemy) => void;
}

/** (more than a magazine holds: at thirty they were changing them a quarter of the time) */
const MAG = 48;
/** A burst's rounds, one after the next (s). */
const BETWEEN = 0.105;
/** Faster than this and he's running. */
const RUN = 2.25;
/** A round passing this close, and he may throw himself out of the way of it: the closer, the likelier. */
const CLOSE = 1.5;
/** Into the moves from something else, or out of them (s). */
const EASE = 0.28;

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

export class LevelGunman implements EnemyAnimator {
  private static host: GunmenHost | null = null;
  private static men = new Set<LevelGunman>();

  /** A level's up: its men from here on. */
  static begin(host: GunmenHost): void {
    LevelGunman.host = host;
    LevelGunman.men.clear();
  }

  /** The moves for this man, if he's one of Calamity Company's with a rifle. `full`: the whole gun, for one seen close to. */
  static give(e: Enemy, full = false): LevelGunman | null {
    if (e.gunman) return e.gunman;
    if (e.civilian || e.boss || e.general || e.gunKind !== 'rifle' || e.animator) return null;
    return (e.gunman = new LevelGunman(e, full));
  }

  /** Ravi's fired: `from` to where it ended. Whoever it only just missed gets out of the way of it, or tries. */
  static shotAt(from: THREE.Vector3, end: THREE.Vector3): void {
    const seg = new THREE.Line3(from, end);
    const near = V();
    for (const m of [...LevelGunman.men]) {
      if (!m.e.alive) {
        LevelGunman.men.delete(m);
        continue;
      }
      if (!m.fighter || !m.on || !m.e.aiming) continue;
      const mid = V(m.e.position.x, m.e.position.y + (m.down ? 0.7 : 1.2), m.e.position.z);
      seg.closestPointToPoint(mid, true, near);
      const miss = near.distanceTo(mid);
      if (miss < CLOSE) m.flinch(near.clone().sub(mid), miss);
    }
  }

  readonly anim: GunmanAnim;
  /** Posing him this frame. */
  on = false;
  /** His own man, on a floor he can move about on: the AI has him. */
  mobile = false;
  /** Somewhere he's kneeling, or on his way to: nobody else's. */
  claim: THREE.Vector3 | null = null;
  /** He's been hit in the arm. */
  onHurt: (() => void) | null = null;
  private fights = false;
  private rounds = 6 + Math.floor(Math.random() * (MAG - 5));
  private burst = 0;
  private gap = 0;
  private t = 0;
  private spry = 0;
  private readonly was = V();
  private placed = false;
  private pitch = 0;
  private from: PoseSnapshot | null = null;
  private readonly gunFrom = { p: V(), q: new THREE.Quaternion() };
  private k = 1;
  private weapon: THREE.Object3D | null = null;

  private constructor(private readonly e: Enemy, full: boolean) {
    this.anim = new GunmanAnim(e, 'rifle', !full);
    this.anim.quick = 18;
    this.anim.ready = false;
    this.anim.onEvent = (ev) => {
      const h = this.host;
      // (only near enough to hear it: these have no distance of their own)
      if (!h || h.player().distanceTo(e.position) > 9) return;
      if (ev === 'magOut') h.audio.magOut();
      else if (ev === 'magIn') h.audio.magIn();
      else if (ev === 'slideBack') h.audio.boltBack();
      else h.audio.boltForward();
    };
    this.anim.onMagFlung = (pose) => this.host?.dropMag({ ...pose, mesh: this.anim.magazine, half: V(0.012, 0.08, 0.035) });
    e.animator = this;
  }

  /** The level he's in, if it's the one that's up. */
  private get host(): GunmenHost | null {
    const h = LevelGunman.host;
    return h && this.e.root.parent === h.scene ? h : null;
  }
  private get fighter(): boolean {
    return this.mobile || this.fights;
  }
  /** On his knee, or nearly. */
  get down(): boolean {
    return this.on && this.anim.down;
  }
  get limp(): boolean {
    return this.anim.limp;
  }
  /** Taking one in the arm, or out of the way of one: no use for anything else. */
  get busy(): boolean {
    return this.on && ((this.anim.reeling && !this.anim.cover) || this.anim.dodging);
  }
  get reloading(): boolean {
    return this.on && this.anim.reloading;
  }
  get dry(): boolean {
    return this.rounds <= 8;
  }
  /** Back on his sights, and not halfway through a burst or a reload. */
  get canShoot(): boolean {
    return !this.on || (this.anim.steady && this.burst <= 0);
  }

  /** Down behind something with its edge on his left (1) or his right (−1); null, up. */
  kneel(side: 1 | -1 | null): void {
    this.anim.cover = side;
    if (!side) this.anim.leaning = false;
  }

  /** A fresh magazine. */
  reload(): void {
    if (!this.on || this.anim.limp || this.anim.reloading) return;
    this.burst = 0;
    this.anim.reload();
    this.rounds = MAG;
  }

  /** The muzzle's flashed: the gun kicks. */
  fired(): void {
    if (this.on) this.anim.fire();
    this.rounds--;
  }

  /** He's just shot at Ravi: the rest of the burst after it (the first of it's the one that might have hit). */
  follow(): void {
    this.fights = true;
    if (!this.on || !this.host) return;
    this.burst = this.anim.limp ? Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 3);
    this.gap = BETWEEN + (this.anim.limp ? 0.09 : 0);
  }

  /** A round in the arm that isn't holding the gun. True if that's all it does to him: it hangs, and he fights on without it. */
  wing(dir: THREE.Vector3): boolean {
    if (!this.on || !this.fighter) return false;
    if (this.anim.limp) return this.anim.reeling;
    this.anim.wing(dir);
    this.rounds = Infinity;
    this.burst = 0;
    this.onHurt?.();
    return true;
  }

  private flinch(off: THREE.Vector3, miss: number): void {
    const a = this.anim;
    const e = this.e;
    if (this.t < this.spry || !a.canDodge) return;
    // (whether he does or he doesn't, that's him made up his mind for a moment)
    this.spry = this.t + 0.35 + Math.random() * 0.5;
    if (Math.random() > 0.8 - 0.45 * (miss / CLOSE)) return;
    // Away from it, mostly; if it came down the middle, either
    const right = off.x * Math.cos(e.yaw) - off.z * Math.sin(e.yaw);
    let to: 1 | -1 = Math.abs(right) < 0.08 || Math.random() < 0.12 ? (Math.random() < 0.5 ? 1 : -1) : right > 0 ? 1 : -1;
    const clear = (s: 1 | -1): boolean => this.mobile && !!this.host?.clear(e.position, this.world(-s * (GunmanAnim.dodgeRoom(s) + 0.4), 0).add(e.position));
    let room = clear(to);
    if (!room && clear(to === 1 ? -1 : 1)) {
      to = to === 1 ? -1 : 1;
      room = true;
    }
    this.burst = 0;
    a.move.set(0, 0);
    a.dodge(to, room);
    this.spry = this.t + GunmanAnim.DODGE_TIME + 0.6 + Math.random() * 1.6;
  }

  /** Body frame (x his right, z behind) to the world. */
  private world(x: number, z: number): THREE.Vector3 {
    const c = Math.cos(this.e.yaw);
    const s = Math.sin(this.e.yaw);
    return V(x * c + z * s, 0, -x * s + z * c);
  }

  /** Called by Enemy, once its own animation has run. */
  apply(dt: number, rig: EnemyRig): boolean {
    const e = this.e;
    const a = this.anim;
    LevelGunman.men.add(this);
    this.weapon = rig.weapon;
    this.t += dt;
    const on = rig.able && e.rifleInHand;
    if (on !== this.on) {
      // Out of however he was, into this, or the other way about
      if (this.placed && !e.beingExecuted && !e.hold && !e.staggering) this.easeFrom();
      this.on = on;
      this.burst = 0;
      if (!on) this.claim = null;
    }
    // ---- Which way he's being taken, and how fast
    const p = e.position;
    const vx = this.placed && dt > 1e-5 ? (p.x - this.was.x) / dt : 0;
    const vz = this.placed && dt > 1e-5 ? (p.z - this.was.z) / dt : 0;
    this.was.copy(p);
    this.placed = true;
    a.active = on;
    if (!on) {
      a.apply(dt, rig);
      return false;
    }
    const speed = Math.hypot(vx, vz);
    // (stood still as far as the level's concerned, he's only being carried along by something; and nobody goes at 7 m/s)
    if (e.walking < 0.02 || a.dodging || speed > 7) a.move.set(0, 0);
    else {
      const c = Math.cos(e.yaw);
      const s = Math.sin(e.yaw);
      a.move.set(vx * c - vz * s, vx * s + vz * c);
    }
    // (kept up through a slower step or two, so he doesn't flicker between them)
    const ahead = -a.move.y;
    a.running = !a.cover && ahead > (a.running ? RUN * 0.8 : RUN) && ahead > Math.abs(a.move.x);

    // ---- What he's looking down the sights at
    a.ready = e.aiming;
    const host = this.host;
    let want = e.aimTilt;
    if (host && want === 0 && e.aiming) {
      const to = host.eye().sub(p);
      const d = Math.hypot(to.x, to.z);
      if (-(to.x * Math.sin(e.yaw) + to.z * Math.cos(e.yaw)) > d * 0.8) want = THREE.MathUtils.clamp(Math.atan2(to.y - (this.down ? 0.95 : 1.42), Math.max(1.5, d)), -0.7, 0.7);
    }
    this.pitch += (want - this.pitch) * (1 - Math.exp(-dt * 9));
    a.pitch = this.pitch;
    [a.lookYaw, a.lookTilt] = e.neck;

    if (this.fights && this.rounds <= 0 && host && a.steady && !a.running && !a.leaning) this.reload();
    const has = a.apply(dt, rig);

    // ---- Out of the way of something: carried along just as far as his feet take him
    if (has && a.slip) p.add(this.world(a.slip, 0));
    // ---- The rest of a burst
    if (this.burst > 0) {
      if (!e.aiming || this.rounds <= 0 || a.reloading || a.reeling || a.dodging || !host) this.burst = 0;
      else if ((this.gap -= dt) <= 0) {
        this.burst--;
        this.gap = BETWEEN + (a.limp ? 0.09 : 0);
        host.wide(e);
      }
    }
    return has;
  }

  private easeFrom(): void {
    this.from = this.e.snapshotPose();
    this.k = 0;
    const w = this.weapon;
    if (!this.from || !w) return;
    const root = this.e.root;
    root.updateWorldMatrix(true, false);
    w.updateWorldMatrix(true, false);
    const m = root.matrixWorld.clone().invert().multiply(w.matrixWorld);
    m.decompose(this.gunFrom.p, this.gunFrom.q, V());
  }

  /** Called by Enemy with the model posed for the frame: only part of the way there, while he's still coming out of something. */
  settle(dt: number): void {
    if (!this.from) return;
    this.k += dt / EASE;
    if (this.k >= 1) {
      this.from = null;
      return;
    }
    const k = this.k * this.k * (3 - 2 * this.k);
    this.e.blendPose(this.from, k);
    const w = this.weapon;
    const par = w?.parent;
    if (!w || !par) return;
    // The gun with his hands
    const root = this.e.root;
    root.updateWorldMatrix(true, false);
    w.updateWorldMatrix(true, false);
    const p = V();
    const q = new THREE.Quaternion();
    const s = V();
    root.matrixWorld.clone().invert().multiply(w.matrixWorld).decompose(p, q, s);
    p.lerpVectors(this.gunFrom.p, p, k);
    q.slerpQuaternions(this.gunFrom.q, q, k);
    par.matrixWorld.clone().invert().multiply(root.matrixWorld).multiply(new THREE.Matrix4().compose(p, q, s)).decompose(w.position, w.quaternion, s);
  }

  /** Whether anybody else has that spot, or is stood on it. */
  static taken(at: THREE.Vector3, by: Enemy): boolean {
    for (const m of LevelGunman.men) {
      if (m.e === by || !m.e.alive) continue;
      if ((m.claim && m.claim.distanceTo(at) < 0.95) || m.e.position.distanceTo(at) < 0.7) return true;
    }
    return false;
  }

  /** Whether he could step from one to the other (see GunmenHost.clear). */
  canStep(a: THREE.Vector3, b: THREE.Vector3): boolean {
    return !!this.host?.clear(a, b);
  }
}
