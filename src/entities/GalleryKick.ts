import * as THREE from 'three';
import type { FPSPlayer } from './FPSPlayer';
import { HAND, RaviRig, RaviVisual, mixShape, type HandShape } from './RaviVisual';

/**
 * GalleryKick — the drop kick that puts the lookout over the rail, start to
 * finish through Ravi's eyes: three strides at his back, off the carpet with
 * both knees up to his chest, both boots fired out into him between the
 * shoulder blades — planted there a breath — and then the legs drive out and
 * he's gone; and Ravi's on his back, looking between his own shoes at the
 * hole in the rail.
 *
 * Unlike DropKickViewmodel, which has to do for anybody anywhere, this one
 * knows where it starts and who it's for. It carries him there itself, and
 * the legs are solved to where the soles have to be, so they're really on
 * the man. It runs on the wall clock: the scene slows the world round it.
 *
 * His body's frame: on the floor at `spot`, −Z at the man, metres.
 */
export type GalleryKickEvent = 'step' | 'launch' | 'fire' | 'impact' | 'drive' | 'land' | 'up' | 'done';

type P3 = [number, number, number];

interface Key {
  t: number;
  /** His eyes: height, how far back; where he's looking (up +), his head over (left +). */
  eye: [number, number];
  pitch: number;
  roll: number;
  /** His hips: height, how far back. */
  hips: [number, number];
  /** An ankle, for his right (x out to the side: mirrored for his left); `on` 1: on the man instead. */
  foot: P3;
  on: number;
  /** His hands from his eyes (x out to the side), and how open they are. */
  hand: P3;
  open: number;
  /** Into this key: eased, thrown (fast, then settling) or dropped (gathering speed). */
  ease?: 'throw' | 'drop';
}

/** Where the run ends and he leaves the floor; the boots; the push; his back; and up. */
const T = { off: 0.66, fire: 1.0, hit: 1.1, drive: 1.24, land: 1.78, up: 2.5, end: 3.35 };
/** How far short of the man's middle his feet would be, were they under him, as the boots land. */
const REACH = 1.02;
/** His hips from his eyes: down his trunk, and how far out in front of it his chin's tucked (he sees down his own front, not his collar). */
const TRUNK = 0.68;
const TUCK = 0.17;
/** Take-off to contact: what's left to cover once he's in the air. */
const LEAP = 1.15;

const c01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => c01(x) * c01(x) * (3 - 2 * c01(x));
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

const SPLAYED: HandShape = { fingers: [[8, 12, 8], [4, 12, 8], [6, 14, 8], [12, 18, 10]], thumb: [-0.1, 0.1, 0.1], spread: 14 };

export class GalleryKick {
  active = false;
  onEvent: ((e: GalleryKickEvent) => void) | null = null;
  private t = 0;
  private fired = new Set<string>();
  private keys: Key[] = [];
  private from = V();
  private spot = V();
  private yaw = 0;
  /** The soles' place on his back, in the body's frame. */
  private mark = V();
  private steps = 0;

  private body = new THREE.Group();
  private rig: RaviRig | null = null;

  constructor(scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    scene.add(this.body);
    this.body.visible = false;
    RaviVisual.whenReady(() => {
      this.rig = RaviVisual.rig('seated');
      this.rig.root.rotation.y = Math.PI;
      // (its knot would be a great blue lump under his chin)
      for (const m of this.rig.meshes) if ((m.material as THREE.Material).name === 'G_Tie') m.visible = false;
      this.body.add(this.rig.root);
    });
  }

  /** At the man at `man` (his feet), from where he's stood. */
  start(player: FPSPlayer, man: THREE.Vector3): boolean {
    if (this.active) return false;
    this.active = true;
    this.t = 0;
    this.steps = 0;
    this.fired.clear();
    this.from.copy(player.position);
    const to = man.clone().sub(player.position).setY(0);
    const d = to.length();
    to.normalize();
    this.spot.copy(man).addScaledVector(to, -Math.min(REACH, d)).setY(player.position.y);
    this.yaw = Math.atan2(-to.x, -to.z);
    this.mark.set(0.085, 1.2, -REACH + 0.2);
    this.keys = this.author(player.eyeHeight, player.pitch);
    return true;
  }

  private author(E: number, look: number): Key[] {
    const k = (t: number, eye: [number, number], pitch: number, roll: number, hips: [number, number], foot: P3, on: number, hand: P3, open: number, ease?: Key['ease']): Key => ({ t, eye, pitch, roll, hips, foot, on, hand, open, ease });
    return [
      k(0, [E, 0], look, 0, [0.95, 0.04], [0.1, 0.09, 0.02], 0, [0.27, -0.4, -0.34], 0),
      k(0.14, [E - 0.07, -0.04], -0.1, 0, [0.9, 0.06], [0.1, 0.09, 0.02], 0, [0.25, -0.3, -0.4], 0),
      k(0.56, [E - 0.06, -0.06], -0.07, 0, [0.9, 0.06], [0.1, 0.09, 0.02], 0, [0.25, -0.28, -0.4], 0),
      // Weight down into the last stride
      k(T.off, [E - 0.24, -0.02], -0.13, 0, [0.74, 0.12], [0.1, 0.09, -0.02], 0, [0.27, -0.3, -0.36], 0.1),
      // Up: knees to his chest, arms thrown wide
      k(0.86, [E - 0.02, 0.26], -0.2, -0.03, [1.1, -0.06], [0.1, 0.96, -0.42], 0, [0.46, -0.14, -0.44], 0.8, 'throw'),
      k(T.fire, [E - 0.07, 0.38], -0.19, -0.05, [1.1, -0.02], [0.09, 1.1, -0.4], 0, [0.5, -0.12, -0.42], 1),
      // Both boots
      k(T.hit, [1.45, 0.5], -0.15, -0.05, [1.05, 0.02], [0.085, 1.2, -0.8], 1, [0.45, -0.17, -0.46], 1, 'throw'),
      // They're planted: his knees take it
      k(1.19, [1.42, 0.42], -0.13, -0.04, [1.06, -0.1], [0.085, 1.2, -0.8], 1, [0.45, -0.15, -0.46], 1, 'throw'),
      // and drive
      k(1.31, [1.38, 0.62], -0.12, -0.02, [1.0, 0.12], [0.09, 1.2, -0.74], 0, [0.46, -0.1, -0.44], 1, 'throw'),
      // Down on his back, legs still up
      k(T.land, [0.42, 0.94], 0.13, 0.09, [0.17, 0.28], [0.17, 0.64, -0.34], 0, [0.44, -0.2, -0.44], 1, 'drop'),
      k(1.9, [0.34, 1.0], 0.24, 0.12, [0.16, 0.28], [0.18, 0.5, -0.36], 0, [0.48, -0.25, -0.34], 1, 'throw'),
      // His head up off the carpet, to see
      k(2.2, [0.5, 0.92], -0.02, 0.05, [0.16, 0.26], [0.2, 0.1, -0.42], 0, [0.42, -0.36, -0.3], 0.8),
      k(T.up, [0.54, 0.9], -0.04, 0.03, [0.16, 0.26], [0.2, 0.09, -0.42], 0, [0.4, -0.36, -0.3], 0.8),
      // Up, over one hand
      k(2.9, [0.98, 0.46], -0.3, 0.15, [0.44, 0.32], [0.15, 0.09, -0.06], 0, [0.3, -0.5, -0.32], 0.7),
      k(T.end, [E, 0], -0.02, 0, [0.95, 0.04], [0.1, 0.09, 0.02], 0, [0.26, -0.62, -0.26], 0.2)
    ];
  }

  /** Dead, or the level's over: nothing of it left on the screen. */
  abort(): void {
    this.active = false;
    this.body.visible = false;
  }

  get engaged(): boolean {
    return this.active;
  }

  get time(): number {
    return this.t;
  }

  /** How far through the push he is (0: the boots are just on him, 1: he's off them); −1 before they get there. */
  get planted(): number {
    return this.t < T.hit ? -1 : c01((this.t - T.hit) / (T.drive - T.hit));
  }

  private event(e: GalleryKickEvent): void {
    if (this.fired.has(e)) return;
    this.fired.add(e);
    this.onEvent?.(e);
  }

  /** `dt` is real seconds. Before player.update(). */
  update(dt: number, player: FPSPlayer): void {
    if (!this.active) return;
    this.t += dt;
    const t = this.t;
    // Three strides, and the leap
    const strides = [0.2, 0.42, T.off];
    while (this.steps < strides.length && t >= strides[this.steps]) {
      this.steps++;
      this.onEvent?.('step');
    }
    if (t >= T.off) this.event('launch');
    if (t >= T.fire) this.event('fire');
    if (t >= T.hit) this.event('impact');
    if (t >= T.drive) this.event('drive');
    if (t >= T.land) this.event('land');
    if (t >= T.up) this.event('up');
    // The ground he covers: gathering speed to the take-off, and at it from there
    const all = Math.hypot(this.spot.x - this.from.x, this.spot.z - this.from.z);
    const leap = Math.min(LEAP, all * 0.55);
    const run = all - leap;
    const went = t < T.off ? run * Math.pow(c01(t / T.off), 1.55) : run + leap * (1 - Math.pow(1 - c01((t - T.off) / (T.hit - T.off)), 1.25));
    player.position.lerpVectors(this.from, this.spot, all > 1e-3 ? went / all : 1);
    player.velocity.set(0, 0, 0);
    if (t >= T.end) {
      this.abort();
      player.yaw = this.yaw;
      player.pitch = -0.02;
      this.event('done');
    }
  }

  private at(t: number): Key {
    const ks = this.keys;
    let i = 1;
    while (i < ks.length - 1 && ks[i].t <= t) i++;
    const a = ks[i - 1];
    const b = ks[i];
    const x = c01((t - a.t) / (b.t - a.t));
    const k = b.ease === 'throw' ? 1 - Math.pow(1 - x, 2.4) : b.ease === 'drop' ? x * x * (0.6 + 0.4 * x) : smooth(x);
    const m = (p: number, q: number): number => p + (q - p) * k;
    return {
      t,
      eye: [m(a.eye[0], b.eye[0]), m(a.eye[1], b.eye[1])],
      pitch: m(a.pitch, b.pitch),
      roll: m(a.roll, b.roll),
      hips: [m(a.hips[0], b.hips[0]), m(a.hips[1], b.hips[1])],
      foot: [m(a.foot[0], b.foot[0]), m(a.foot[1], b.foot[1]), m(a.foot[2], b.foot[2])],
      on: m(a.on, b.on),
      hand: [m(a.hand[0], b.hand[0]), m(a.hand[1], b.hand[1]), m(a.hand[2], b.hand[2])],
      open: m(a.open, b.open)
    };
  }

  /** The camera where his eyes are, and his arms and legs. After player.update(). */
  apply(player: FPSPlayer): void {
    if (!this.active) return;
    const t = this.t;
    const p = this.at(t);
    const cam = this.camera;
    const turn = smooth(t / 0.2);
    const dy = Math.atan2(Math.sin(this.yaw - player.yaw), Math.cos(this.yaw - player.yaw));
    const yaw = player.yaw + dy * turn;
    player.yaw = yaw;
    player.pitch = p.pitch;

    this.body.position.copy(player.position);
    this.body.rotation.set(0, yaw, 0);
    this.body.updateMatrixWorld(true);

    // ---- The eyes: jolting with his strides, and with the boots and his back landing
    const running = smooth(t / 0.12) * (1 - smooth((t - 0.54) / 0.1));
    const beat = t * Math.PI * 2 * 2.27;
    let y = p.eye[0] - 0.045 * Math.abs(Math.sin(beat)) * running;
    let x = 0.028 * Math.sin(beat) * running;
    let roll = p.roll - 0.02 * Math.sin(beat) * running;
    let pitch = p.pitch;
    const hit = t - T.hit;
    const down = t - T.land;
    const s = Math.max(hit >= 0 ? Math.exp(-hit * 9) : 0, down >= 0 ? 0.7 * Math.exp(-down * 11) : 0);
    if (s > 0.01) {
      x += (Math.sin(t * 71) * 0.6 + Math.sin(t * 43.3) * 0.4) * s * 0.03;
      y += (Math.sin(t * 63.7) * 0.6 + Math.sin(t * 39.1) * 0.4) * s * 0.035;
      roll += Math.sin(t * 57) * s * 0.03;
      pitch += Math.sin(t * 49) * s * 0.02;
    }
    cam.position.copy(this.body.localToWorld(V(x, y, p.eye[1])));
    cam.rotation.set(pitch, yaw, roll);
    cam.updateMatrixWorld(true);

    this.body.visible = t > 0.06 && t < T.end - 0.1;
    if (this.body.visible) this.pose(p, x, y, running, beat);
  }

  /**
   * All of him but his head, as one body: his hips a trunk's length from his
   * eyes, whichever way he's lying in the air; each leg reaching for where its
   * foot has to be, each arm for its hand.
   */
  private pose(p: Key, x: number, y: number, running: number, beat: number): void {
    const rig = this.rig;
    if (!rig) return;
    const t = this.t;
    // (his model faces +Z with his left at +X: the other way about from this frame)
    const M = (v: THREE.Vector3): THREE.Vector3 => V(-v.x, v.y, -v.z);
    const eye = V(x, y, p.eye[1]);
    const down = V(0, p.hips[0] - y, p.hips[1] - p.eye[1]).normalize();
    const hips = eye.clone().addScaledVector(down, TRUNK).addScaledVector(V(0, -down.z, down.y), -TUCK);
    const back = THREE.MathUtils.radToDeg(Math.atan2(-down.z, -down.y));

    const legs = {} as Record<'l' | 'r', { ankle: THREE.Vector3; knee: THREE.Vector3 }>;
    for (const sd of ['l', 'r'] as const) {
      const s = sd === 'r' ? 1 : -1;
      // (never quite together: his left's a touch lower and behind until they're on him)
      const loose = sd === 'l' ? 1 - p.on : 0;
      const free = V(p.foot[0] * s, p.foot[1] - 0.05 * loose * smooth((p.foot[1] - 0.2) / 0.3), p.foot[2] + 0.03 * loose);
      // The man gives as they go into him
      const give = this.planted > 0 ? 0.1 * this.planted : 0;
      const ankle = free.lerp(V(this.mark.x * s, this.mark.y, this.mark.z - give), p.on);
      // The knee: up and a little out, whichever way the leg's pointing
      legs[sd] = { ankle: M(ankle), knee: M(V(s * 0.16, 1, -0.55).normalize()) };
    }

    const arms = {} as Record<'l' | 'r', { wrist: THREE.Vector3; along: THREE.Vector3; palm: THREE.Vector3; elbow: THREE.Vector3; shape: HandShape }>;
    const toBody = this.body.matrixWorld.clone().invert().multiply(this.camera.matrixWorld);
    const dir = (v: THREE.Vector3): THREE.Vector3 => M(v.transformDirection(toBody));
    for (const sd of ['l', 'r'] as const) {
      const s = sd === 'r' ? 1 : -1;
      const at = V(p.hand[0] * s, p.hand[1], p.hand[2]);
      // Pumping, one and then the other, in time with his feet
      const pump = Math.sin(beat) * s * running;
      at.y += 0.13 * pump;
      at.z -= 0.1 * pump;
      // Getting up it's his right hand he leans on; the other comes across his knee
      const lean = smooth((t - T.up) / 0.3) * (1 - smooth((t - 3.0) / 0.25));
      if (sd === 'l') at.add(V(0.1 * lean, 0.12 * lean, -0.08 * lean));
      const wide = p.open;
      // Fists knuckles up and thumbs in; open, palms out and forward to catch himself
      const along = V(-s * 0.25, 0.35, -1).lerp(V(s * 0.55, 0.62, -0.75), wide).normalize();
      const palm = V(-s, -0.15, 0.1).lerp(V(s * 0.1, -0.62, -0.8), wide);
      palm.addScaledVector(along, -palm.dot(along)).normalize();
      arms[sd] = {
        wrist: M(at.applyMatrix4(toBody)),
        along: dir(along),
        palm: dir(palm),
        elbow: dir(V(s * 0.7, -1, 0.15)),
        shape: mixShape(HAND.fist, SPLAYED, smooth(wide))
      };
    }
    rig.seat({ hips: M(hips), lean: [-back * 0.8, -back * 0.1, -back * 0.1, 0, 0, 0], legs, arms });
    // Off the floor his feet go with his shins: at full stretch it's the soles that arrive
    for (const sd of ['l', 'r'] as const) {
      const shin = rig.at(`foot_${sd}`).sub(rig.at(`calf_${sd}`));
      const air = smooth((legs[sd].ankle.y - 0.12) / 0.25);
      rig.abs(`foot_${sd}`, new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -Math.atan2(shin.z, -shin.y) * air));
    }
    rig.apply();
  }
}
