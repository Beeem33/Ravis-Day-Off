import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import { Enemy } from '../entities/Enemy';
import { RaviVisual, type HandShape, type RaviRig } from '../entities/RaviVisual';
import { TIED_HAND, raviTied, type Level6Data } from '../environment/Level6Builder';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
/** 0 before a, 1 after b, eased between. */
const seg = (t: number, a: number, b: number): number => smooth((t - a) / (b - a));
const lerp = THREE.MathUtils.lerp;

/** When each shot starts: his look round, Sanjay at the flap, the wind-up, the flight, the catch, the thumbs up — and back to Ravi's own eyes. */
export const SHOT = { flap: 1.15, throw: 2.95, flight: 3.5, catch: 4.4, thumb: 5.65, end: 6.45 };
/** Out of his hand; and into Ravi's. */
const RELEASE = SHOT.throw + 0.4;
const CAUGHT = SHOT.catch + 0.13;

const SPLAYED: HandShape = { fingers: [[4, 10, 6], [6, 12, 8], [8, 14, 9], [10, 18, 10]], thumb: [0, 0.05, 0.05], spread: 9 };
const GRIPPED: HandShape = { fingers: [[62, 74, 42], [64, 78, 44], [66, 80, 46], [68, 82, 48]], thumb: [0.45, 0.6, 0.5] };

function mix(a: HandShape, b: HandShape, k: number): HandShape {
  const m = (i: number, j: number): number => lerp(a.fingers[i][j], b.fingers[i][j], k);
  return {
    fingers: [0, 1, 2, 3].map((i) => [m(i, 0), m(i, 1), m(i, 2)]) as HandShape['fingers'],
    thumb: [0, 1, 2].map((j) => lerp(a.thumb[j], b.thumb[j], k)) as HandShape['thumb'],
    spread: lerp(a.spread ?? 0, b.spread ?? 0, k)
  };
}

/** A frame with its z along `z` and its y as near `y` as it can be. */
function facing(z: THREE.Vector3, y: THREE.Vector3): THREE.Quaternion {
  const Z = z.clone().normalize();
  const Y = y.clone().addScaledVector(Z, -y.dot(Z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(Y, Z), Y, Z));
}

/** Sanjay at one moment, everything in the room's own coordinates. */
interface Beat {
  t: number;
  /** His head: across from the middle of the flap, how far back from it, and where it's turned (yaw + = his left, the room's −x) and tipped. */
  head: [x: number, back: number, yaw: number, pitch: number];
  /** His right hand's wrist, and which way its fingers and its palm face. */
  hand: [number, number, number];
  along: [number, number, number];
  palm: [number, number, number];
  curl: number;
}

const F: [number, number, number] = [0.8, 0.195, 3.1975];
const BEATS: Beat[] = [
  // Up to the gap, fingers over the sill of it, a look at Ravi
  { t: 0, head: [0, 0.16, 0, -0.05], hand: [0.91, 0.12, 3.36], along: [0, 0.1, -1], palm: [0, -1, 0], curl: 0.35 },
  { t: 0.5, head: [-0.03, 0.02, 0.12, 0], hand: [0.9, 0.105, 3.27], along: [-0.1, -0.15, -1], palm: [0, -1, 0.1], curl: 0.5 },
  { t: 1.25, head: [-0.035, 0.03, 0.14, 0], hand: [0.9, 0.105, 3.27], along: [-0.1, -0.15, -1], palm: [0, -1, 0.1], curl: 0.55 },
  // (his eyes off to the boss, and back)
  { t: 1.4, head: [-0.04, 0.035, 0.5, 0.06], hand: [0.9, 0.105, 3.27], along: [-0.1, -0.15, -1], palm: [0, -1, 0.1], curl: 0.7 },
  { t: 1.6, head: [-0.04, 0.035, 0.52, 0.05], hand: [0.9, 0.105, 3.28], along: [-0.1, -0.15, -1], palm: [0, -1, 0.1], curl: 0.7 },
  { t: 1.82, head: [-0.045, 0.05, 0.18, 0], hand: [0.93, 0.11, 3.36], along: [0, 0.2, -1], palm: [-1, 0, 0], curl: 1 },
  // The knife out through the gap on one finger, and round it goes
  { t: 2.1, head: [-0.07, 0.07, 0.08, 0], hand: [0.89, 0.15, 3.1], along: [-0.05, 0.12, -1], palm: [-1, 0, 0.05], curl: 1 },
  { t: 2.75, head: [-0.07, 0.07, 0.14, 0.02], hand: [0.885, 0.16, 3.08], along: [-0.05, 0.18, -1], palm: [-1, 0, 0.05], curl: 1 },
  // Back past his ear with it…
  { t: SHOT.throw, head: [-0.07, 0.08, 0.12, 0], hand: [0.9, 0.17, 3.11], along: [0, 0.4, -1], palm: [-1, 0, 0], curl: 1 },
  { t: SHOT.throw + 0.24, head: [-0.07, 0.1, 0.12, 0.02], hand: [0.905, 0.22, 3.2], along: [0, 1, 0.12], palm: [-0.75, 0, -0.65], curl: 1 },
  // …and gone, off the ends of his fingers
  { t: RELEASE, head: [-0.06, 0.04, 0.14, 0.04], hand: [0.85, 0.235, 2.93], along: [-0.35, 0.3, -1], palm: [-0.75, -0.55, 0.1], curl: 0.35 },
  { t: RELEASE + 0.12, head: [-0.06, 0.03, 0.16, 0.03], hand: [0.82, 0.2, 2.86], along: [-0.5, -0.25, -0.85], palm: [-0.4, -0.85, 0], curl: 0 },
  { t: SHOT.catch, head: [-0.05, 0.03, 0.16, 0], hand: [0.86, 0.14, 2.95], along: [-0.2, 0, -1], palm: [-0.4, -0.9, 0], curl: 0.2 },
  // Thumbs up; and out of it
  { t: SHOT.thumb, head: [-0.06, 0.05, 0.12, 0.04], hand: [0.93, 0.12, 3.2], along: [-0.5, 0.1, -0.85], palm: [-0.85, 0, 0.5], curl: 1 },
  { t: SHOT.thumb + 0.16, head: [-0.055, 0.04, 0.12, 0.08], hand: [0.9, 0.15, 3.09], along: [-0.75, 0.08, -0.6], palm: [-0.6, 0, 0.75], curl: 1 },
  { t: SHOT.thumb + 0.42, head: [-0.055, 0.04, 0.12, 0.02], hand: [0.9, 0.155, 3.09], along: [-0.75, 0.08, -0.6], palm: [-0.6, 0, 0.75], curl: 1 },
  { t: SHOT.thumb + 0.62, head: [-0.02, 0.24, 0, -0.1], hand: [0.93, 0.1, 3.42], along: [0, 0, -1], palm: [-0.4, -0.9, 0], curl: 0.6 },
  { t: SHOT.end + 0.3, head: [0, 0.6, 0, -0.1], hand: [0.95, 0.1, 3.7], along: [0, 0, -1], palm: [0, -1, 0], curl: 0.5 }
];

/**
 * KnifeThrow — Sanjay, flat on the corridor floor at the dog flap, getting a
 * karambit to Ravi, as a run of shots. Ravi's look round at the "psst", from
 * his own eyes; then the camera at the gap: a glance at the boss, the knife out and round his finger by its ring, and the flick;
 * alongside the knife as it turns over in the air, with the boss and the man
 * coming round the desk beyond; Ravi's tied hands behind the chair, feeling
 * for it, and closing on it; and a thumbs up as the flap comes down.
 *
 * Posed by hand off a list of beats (the room's own coordinates), so a
 * restart can come in at any of them. Built with the scene, so nothing is
 * compiled in the middle of it.
 */
export class KnifeThrow {
  t = -1;
  private readonly sanjay: Enemy;
  private readonly holder = new THREE.Group();
  private readonly raviAt = new THREE.Group();
  private ravi: RaviRig | null = null;
  private readonly from = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private readonly fired = new Set<string>();
  private readonly look = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    private level: Level6Data,
    private knife: THREE.Object3D,
    private audio: AudioManager
  ) {
    const e = new Enemy(new THREE.Vector3(), 0, 6, { name: 'SANJAY', civilian: true });
    e.restyleCrew({});
    this.sanjay = e;
    this.holder.add(e.root);
    this.holder.visible = false;
    scene.add(this.holder);
    // All of Ravi, for the shots that aren't through his eyes
    this.raviAt.position.copy(level.chairAt);
    this.raviAt.visible = false;
    scene.add(this.raviAt);
    RaviVisual.whenReady(() => {
      this.ravi = RaviVisual.rig('body');
      this.ravi.root.rotation.y = Math.PI;
      this.raviAt.add(this.ravi.root);
      this.poseRavi(0, SPLAYED);
    });
    knife.visible = false;
  }

  /** From the "psst"; or for a restart, from the wind-up. */
  start(again = false): void {
    this.t = again ? SHOT.throw : 0;
    if (again) for (const k of ['flap', 'ring', 'spin1', 'spin2', 'spin3', 'snap']) this.fired.add(k);
  }

  get running(): boolean {
    return this.t >= 0 && this.t < SHOT.end;
  }

  /** The camera is somewhere other than behind Ravi's eyes. */
  get filming(): boolean {
    return this.t >= SHOT.flap && this.t < SHOT.end;
  }

  /** Ravi has it. */
  get caught(): boolean {
    return this.t >= CAUGHT;
  }

  private once(k: string, at: number, f: () => void): void {
    if (this.t < at || this.fired.has(k)) return;
    this.fired.add(k);
    f();
  }

  update(dt: number): void {
    if (this.t < 0) return;
    const was = this.t;
    this.t += dt;
    const t = this.t;
    const D = this.level.exitDoor!;
    const a = this.audio;
    this.once('flap', 0.02, () => a.scuff());
    this.once('ring', 1.9, () => a.clink());
    for (const [k, at] of [['spin1', 2.2], ['spin2', 2.42], ['spin3', 2.6]] as const) this.once(k, at, () => a.knifeDraw());
    this.once('snap', 2.8, () => a.clink());
    this.once('throw', RELEASE - 0.05, () => a.punchSwish());
    this.once('over', SHOT.flight + 0.3, () => a.punchSwish());
    this.once('caught', CAUGHT, () => a.clink());
    this.once('saw1', CAUGHT + 0.5, () => a.ropeWork(0.16));
    this.once('saw2', CAUGHT + 0.74, () => a.ropeWork(0.16));
    this.once('shut', SHOT.thumb + 0.72, () => a.scuff());

    // The flap: pushed up and out over his head, and dropped to swing itself still
    const drop = t - (SHOT.thumb + 0.55);
    D.flap.rotation.x = drop < 0 ? -1.42 * seg(t, 0, 0.4) : drop < 0.17 ? -1.42 * (1 - (drop / 0.17) ** 2) : 0.42 * Math.exp(-(drop - 0.17) * 4.5) * Math.sin((drop - 0.17) * 15);
    this.holder.visible = t < SHOT.end;
    if (this.holder.visible) this.poseSanjay(dt);
    this.poseKnife(was);
    this.film();
  }

  // ---------------------------------------------------------------- Sanjay

  /** Prone: head to the door, face down — so his own up is the room's −z and his front the floor. */
  private poseSanjay(dt: number): void {
    const t = this.t;
    let i = 0;
    while (i < BEATS.length - 2 && BEATS[i + 1].t <= t) i++;
    const A = BEATS[i];
    const B = BEATS[i + 1];
    const k = smooth((t - A.t) / (B.t - A.t));
    const m = (a: readonly number[], b: readonly number[]): THREE.Vector3 => V(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
    const [hx, back, yaw, pitch] = A.head.map((v, j) => lerp(v, B.head[j], k));
    const h = this.holder.position.set(F[0] + hx, 0.05 + 0.006 * Math.sin(t * 5), F[2] + 0.0425 + 1.6 + back);
    // The room's axes in his: x is x, up the room is out of his back, the room's −z is up him
    const at = (w: THREE.Vector3): THREE.Vector3 => V(w.x - h.x, h.z - w.z, w.y - h.y);
    const way = (w: THREE.Vector3): THREE.Vector3 => V(w.x, -w.z, w.y).normalize();
    const along = m(A.along, B.along).normalize();
    const palm = m(A.palm, B.palm);
    palm.addScaledVector(along, -palm.dot(along)).normalize();
    const e = this.sanjay;
    e.fingerOut('R', t > 1.7 && t < 2.78 ? 'Index' : t > SHOT.thumb - 0.1 ? 'Thumb' : null);
    e.poseCurl = lerp(A.curl, B.curl, k);
    e.pose = {
      head: new THREE.Euler(1.68 + pitch, yaw, 0),
      handR: at(m(A.hand, B.hand)),
      thumbR: way(new THREE.Vector3().crossVectors(along, palm)),
      palmR: way(palm),
      // The other flat on the floor by his shoulder, propping him up
      handL: at(V(F[0] - 0.24, 0.07, 3.5)),
      // (back behind him, not out through the door frame)
      elbow: V(0.35, -1, 0.15)
    };
    e.root.position.set(0, 0, 0);
    e.speaking = t > 0.12 && t < 0.75;
    e.update(dt);
    e.root.rotation.set(-Math.PI / 2, 0, 0);
    e.root.updateMatrixWorld(true);
  }

  // ----------------------------------------------------------------- Ravi

  /** Tied, his head turned `turn` degrees to his right (round toward the door behind him), his right hand in `r`; `saw` −1..1, working at the rope, and `bend` 0..1, that wrist turned to get the hook up under it. */
  private poseRavi(turn: number, r: HandShape, saw = 0, bend = 0): void {
    if (!this.ravi) return;
    const p = raviTied();
    p.twist = [0, 0.05, 0.1, 0.15, 0.3, 0.4].map((k) => -k * turn);
    p.lean = [-8, 4, 5, 6, 6, 8];
    const R = p.arms.r!;
    const L = p.arms.l!;
    R.shape = r;
    R.wrist.add(V(0.012 * saw, 0.004 * saw, 0));
    R.along.applyAxisAngle(V(0, 0, 1), 0.16 * saw + 0.42 * bend);
    L.wrist.add(V(-0.004 * saw, 0, 0));
    L.shape = mix(TIED_HAND, SPLAYED, r === GRIPPED ? 0.2 : 0.6);
    this.ravi.seat(p);
  }

  // ------------------------------------------------------------- the knife

  /** In Ravi's right fist: the hook out past his thumb, curling back up at the rope. */
  private inRavisHand(p: THREE.Vector3, q: THREE.Quaternion): void {
    const at = this.level.chairAt;
    const along = V(-0.45, -0.85, 0.2).normalize();
    const palm = V(0, 0.1, 1);
    palm.addScaledVector(along, -palm.dot(along)).normalize();
    const thumb = new THREE.Vector3().crossVectors(along, palm);
    p.set(at.x + 0.02, 0.61, at.z + 0.36).addScaledVector(along, 0.088).addScaledVector(palm, 0.027).addScaledVector(thumb, 0.012);
    q.copy(facing(thumb, along.clone().negate()));
  }

  private poseKnife(was: number): void {
    const k = this.knife;
    const t = this.t;
    k.visible = t > 1.84;
    if (!k.visible) return;
    const e = this.sanjay;
    const rest = new THREE.Vector3();
    const restQ = new THREE.Quaternion();
    this.inRavisHand(rest, restQ);
    if (t < RELEASE) {
      // On his finger by the ring, going round it; then snapped into his fist
      const wrist = e.boneWorld('Hand_R');
      const i1 = e.boneWorld('Index1_R');
      const i2 = e.boneWorld('Index2_R');
      const i3 = e.boneWorld('Index3_R');
      const pk = e.boneWorld('Middle1_R');
      const finger = i3.clone().sub(i1).normalize();
      const down = pk.clone().sub(wrist).normalize();
      const thumb = i1.clone().sub(pk);
      thumb.addScaledVector(down, -thumb.dot(down)).normalize();
      const held = seg(t, 2.72, 2.84);
      // (hangs off the finger, swings, and three times round)
      const a = 0.5 * Math.sin((t - 1.86) * 9) * Math.max(0, 1 - (t - 1.86) / 0.4) + Math.PI * 6 * seg(t, 2.02, 2.8);
      const hang = V(0, -1, 0).applyAxisAngle(finger, -a);
      const qs = facing(hang, new THREE.Vector3().crossVectors(hang, finger));
      const ps = i2.lerp(i3, 0.3).addScaledVector(hang, 0.067);
      const palm = new THREE.Vector3().crossVectors(thumb, down);
      const qh = facing(thumb.clone().negate(), down);
      const ph = wrist.clone().addScaledVector(down, 0.085).addScaledVector(palm, 0.026);
      k.position.lerpVectors(ps, ph, held);
      k.quaternion.slerpQuaternions(qs, qh, held);
      this.from.p.copy(k.position);
      this.from.q.copy(k.quaternion);
      return;
    }
    if (was < RELEASE && this.from.p.lengthSq() === 0) this.from.p.set(0.82, 0.25, 2.85);
    // Over and over through the air, slowed right down once the camera's with it
    const u = t < SHOT.flight ? (0.16 * (t - RELEASE)) / (SHOT.flight - RELEASE) : t < SHOT.catch ? lerp(0.16, 0.86, (t - SHOT.flight) / (SHOT.catch - SHOT.flight)) : lerp(0.86, 1, (t - SHOT.catch) / (CAUGHT - SHOT.catch));
    if (u < 1) {
      k.position.lerpVectors(this.from.p, rest, u);
      k.position.y += Math.sin(u * Math.PI) * 0.13;
      const way = rest.clone().sub(this.from.p).setY(0).normalize();
      const over = new THREE.Vector3().crossVectors(V(0, 1, 0), way);
      k.quaternion.slerpQuaternions(this.from.q, restQ, smooth(u));
      k.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(over, u * Math.PI * 6));
      return;
    }
    // In his hand: a jolt as it lands, then the hook turned in and worked under the rope
    const s = this.sawing();
    const b = this.bent();
    // (about his wrist, with his hand)
    const wrist = V(this.level.chairAt.x + 0.02, 0.61, this.level.chairAt.z + 0.36);
    const turn = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -0.16 * s - 0.42 * b);
    k.position.copy(rest).sub(wrist).applyQuaternion(turn).add(wrist).add(V(-0.012 * s, 0.004 * s, 0.006 * b));
    k.quaternion.copy(restQ).premultiply(turn).premultiply(turn.setFromAxisAngle(V(0, 0, 1), -0.35 * b));
  }

  /** −1..1 as he saws at the rope in the close-up, 0 before. */
  private sawing(): number {
    const s = this.t - CAUGHT - 0.42;
    return s < 0 ? 0 : Math.sin(s * 21) * Math.min(1, s * 5);
  }

  // ------------------------------------------------------------ the camera

  private film(): void {
    const L = this.level;
    const t = this.t;
    const shown = this.filming && !!this.ravi;
    this.raviAt.visible = shown;
    if (!shown) return;
    L.raviSat.visible = false;
    L.tied.visible = false;
    const closing = seg(t, CAUGHT - 0.03, CAUGHT + 0.07);
    const feel = 0.18 * (0.5 + 0.5 * Math.sin(t * 6));
    const shape = closing >= 1 ? GRIPPED : mix(mix(SPLAYED, TIED_HAND, feel), GRIPPED, closing);
    // Still looking back at him as it leaves his hand; round to the front as it comes
    this.poseRavi(78 * (1 - seg(t, SHOT.flight + 0.25, SHOT.catch)), shape, this.sawing(), this.bent());
  }

  /** 0..1: the hook turned in under the rope, once he has hold of it. */
  private bent(): number {
    return seg(this.t, CAUGHT + 0.18, CAUGHT + 0.42);
  }

  /** Put the camera where this shot wants it. Its lens (degrees), or 0 to leave it Ravi's. */
  shoot(cam: THREE.PerspectiveCamera): number {
    if (!this.filming) return 0;
    const t = this.t;
    const at = this.look;
    let fov = 30;
    const k = (a: number, b: number): number => clamp01((t - a) / (b - a));
    if (t < SHOT.throw) {
      // Down on the floor in front of the gap, creeping in
      const u = k(SHOT.flap, SHOT.throw);
      cam.position.set(lerp(0.66, 0.7, u), lerp(0.2, 0.235, u), lerp(2.36, 2.44, u));
      at.set(0.805, lerp(0.19, 0.2, u), 3.15);
      fov = lerp(33, 29, smooth(u));
    } else if (t < SHOT.flight) {
      // Along the door, side on: the arm out of it, back, and through
      cam.position.set(0.05, 0.27, 2.62);
      at.set(lerp(0.84, 0.76, k(RELEASE - 0.1, SHOT.flight)), 0.23, lerp(3.08, 2.95, k(RELEASE - 0.1, SHOT.flight)));
      fov = 36;
    } else if (t < SHOT.catch) {
      // Low and alongside the knife, the chair and the desk coming round behind it
      const u = k(SHOT.flight, SHOT.catch);
      cam.position.set(lerp(1.3, 0.62, u), lerp(0.24, 0.42, u), lerp(3.06, 3.12, u));
      at.copy(this.knife.position).lerp(V(0, 0.72, 2.2), 0.35 * u);
      fov = 44;
    } else if (t < SHOT.thumb) {
      // His hands, from behind the chair
      const u = k(SHOT.catch, SHOT.thumb);
      cam.position.set(lerp(-0.2, -0.12, u), lerp(0.52, 0.56, u), lerp(2.98, 2.9, u));
      at.set(-0.01, 0.565, 2.36);
      fov = 32;
      const j = t - CAUGHT;
      if (j > 0 && j < 0.2) cam.position.y += 0.012 * Math.sin(j * 60) * (1 - j / 0.2);
    } else {
      cam.position.set(0.62, 0.25, 2.42);
      at.set(0.8, 0.2, 3.15);
      fov = 31;
    }
    cam.lookAt(at);
    cam.updateMatrixWorld(true);
    return fov;
  }

  /** All of it put away: the rest of the scene is through Ravi's eyes. */
  finish(): void {
    this.t = Math.max(this.t, SHOT.end);
    this.holder.visible = false;
    this.raviAt.visible = false;
    this.level.exitDoor!.flap.rotation.x = 0;
  }
}
