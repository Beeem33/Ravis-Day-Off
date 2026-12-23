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
export const SHOT = { flap: 1.15, throw: 3.15, flight: 3.72, catch: 4.65, thumb: 5.88, end: 6.65 };
/** Out of his hand; and into Ravi's. */
const RELEASE = SHOT.throw + 0.42;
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

type P3 = readonly [number, number, number];
/** How it gets from the moment before to this one: eased both ends, gathering speed (a throw), or running down. */
type Ease = 'in' | 'out';
interface Beat {
  t: number;
  ease?: Ease;
}
/** His trunk and his head: where the root of his neck is, and the head turned (+ his left, the room's −x), tipped back, and over on one side. His eyes across and up. */
interface HeadBeat extends Beat {
  neck: P3;
  head: P3;
  eyes?: readonly [number, number];
}
/**
 * One arm, as an arm goes: the elbow first (on the floor, mostly), which way
 * the forearm runs from it, then the hand on the end — its fingers and its
 * palm — and how shut it is.
 */
interface ArmBeat extends Beat {
  elbow: P3;
  fore: P3;
  along: P3;
  palm: P3;
  curl: number;
}

/** The throw, seen along the floor: from the gap to Ravi's hands. */
const TOWARD = V(-0.845, 0, -0.535);
/** In the plane of the throw: straight up, tipped `deg` toward Ravi. */
const tip = (deg: number, off = 0): P3 => {
  const a = THREE.MathUtils.degToRad(deg);
  const v = V(0, Math.cos(a), 0).addScaledVector(TOWARD, Math.sin(a)).addScaledVector(V(-0.535, 0, 0.845), off);
  return [v.x, v.y, v.z];
};
/** Square to that plane, on the side his head is: the way his palm faces as he throws. */
const INWARD: P3 = [-0.535, 0, 0.845];
const T = SHOT.throw;
const U = SHOT.thumb;

const HEADS: HeadBeat[] = [
  // Up to the gap, a look at Ravi
  { t: 0, neck: [0.76, 0.1, 3.46], head: [0, -0.35, 0] },
  { t: 0.2, neck: [0.755, 0.11, 3.36], head: [0.06, -0.3, -0.03] },
  { t: 0.42, neck: [0.75, 0.2, 3.31], head: [0.12, 0.02, -0.06], ease: 'out' },
  { t: 1.25, neck: [0.75, 0.2, 3.31], head: [0.1, 0, -0.08] },
  // (off to the boss, eyes first, and back)
  { t: 1.42, neck: [0.75, 0.202, 3.31], head: [0.2, 0.02, -0.04], eyes: [-0.95, 0.25] },
  { t: 1.56, neck: [0.745, 0.205, 3.305], head: [0.55, 0.06, 0.02], eyes: [-0.6, 0.2] },
  { t: 1.74, neck: [0.745, 0.205, 3.305], head: [0.56, 0.05, 0.02], eyes: [-0.7, 0.2] },
  { t: 1.94, neck: [0.74, 0.198, 3.325], head: [0.06, -0.02, -0.06] },
  // The knife out, his eyes on it; then up at Ravi
  { t: 2.24, neck: [0.74, 0.2, 3.315], head: [-0.16, -0.08, 0.05], eyes: [0.55, -0.3] },
  { t: 2.8, neck: [0.74, 0.2, 3.315], head: [-0.12, -0.06, 0.07], eyes: [0.5, -0.25] },
  { t: 3.0, neck: [0.74, 0.202, 3.31], head: [0.1, 0.02, -0.03] },
  // Drawn back with the arm; into it; and held there, watching it go
  { t: T + 0.05, neck: [0.745, 0.2, 3.29], head: [0.2, 0.02, 0] },
  { t: T + 0.28, neck: [0.765, 0.195, 3.265], head: [0.3, 0.02, 0.09] },
  { t: RELEASE, neck: [0.735, 0.21, 3.235], head: [0.34, 0.06, -0.05], ease: 'in' },
  { t: RELEASE + 0.16, neck: [0.725, 0.21, 3.23], head: [0.36, 0.08, -0.08], ease: 'out' },
  { t: SHOT.catch, neck: [0.73, 0.205, 3.27], head: [0.3, 0.05, -0.05] },
  // A nod with the thumb; and back out of it
  { t: U, neck: [0.74, 0.2, 3.31], head: [0.1, 0.02, 0] },
  { t: U + 0.16, neck: [0.74, 0.196, 3.3], head: [0.1, -0.1, -0.1], ease: 'out' },
  { t: U + 0.32, neck: [0.74, 0.2, 3.305], head: [0.1, 0.05, -0.1] },
  { t: U + 0.46, neck: [0.74, 0.2, 3.31], head: [0.08, 0, -0.06] },
  { t: U + 0.56, neck: [0.75, 0.11, 3.34], head: [0.03, -0.35, -0.02] },
  { t: U + 0.68, neck: [0.76, 0.1, 3.52], head: [0, -0.35, 0], ease: 'in' },
  { t: SHOT.end + 0.3, neck: [0.78, 0.1, 3.8], head: [0, -0.3, 0] }
];

const RIGHT: ArmBeat[] = [
  // Over the sill, and a hand up: here, here
  { t: 0, elbow: [0.99, 0.07, 3.42], fore: [0, 0.2, -1], along: [0, 0.1, -1], palm: [0, -1, 0], curl: 0.35 },
  { t: 0.38, elbow: [0.96, 0.05, 3.08], fore: [0, 0.75, -0.66], along: [0, 0.95, -0.3], palm: [0, -0.3, -0.95], curl: 0.1, ease: 'out' },
  { t: 0.54, elbow: [0.96, 0.05, 3.08], fore: [-0.16, 0.75, -0.66], along: [-0.42, 0.9, -0.2], palm: [0, -0.25, -0.95], curl: 0.05 },
  { t: 0.7, elbow: [0.96, 0.05, 3.08], fore: [0.08, 0.75, -0.66], along: [0.24, 0.95, -0.25], palm: [0, -0.3, -0.95], curl: 0.05 },
  { t: 0.86, elbow: [0.96, 0.05, 3.08], fore: [-0.16, 0.75, -0.66], along: [-0.42, 0.9, -0.2], palm: [0, -0.25, -0.95], curl: 0.05 },
  { t: 1.04, elbow: [0.96, 0.05, 3.08], fore: [0, 0.72, -0.7], along: [0, 0.95, -0.3], palm: [0, -0.3, -0.95], curl: 0.1 },
  // Held still while he looks at the boss
  { t: 1.4, elbow: [0.96, 0.05, 3.08], fore: [0, 0.66, -0.75], along: [-0.05, 0.92, -0.4], palm: [0, -0.4, -0.92], curl: 0.15 },
  { t: 1.62, elbow: [0.96, 0.05, 3.1], fore: [0, 0.5, -0.85], along: [-0.05, 0.7, -0.7], palm: [-0.2, -0.7, -0.7], curl: 0.4 },
  // Down, back for it…
  { t: 1.86, elbow: [0.97, 0.1, 3.6], fore: [-0.2, 0.3, -0.93], along: [-0.1, 0.1, -1], palm: [-1, 0, 0], curl: 0.9, ease: 'in' },
  // …and out through the gap with it in his fist
  { t: 2.16, elbow: [0.95, 0.05, 3.12], fore: [0, 0.6, -0.8], along: [-0.08, 0.3, -0.95], palm: [-1, 0, 0.08], curl: 1.1, ease: 'out' },
  { t: 2.86, elbow: [0.95, 0.05, 3.11], fore: [-0.02, 0.62, -0.78], along: [-0.08, 0.28, -0.95], palm: [-1, 0, 0.08], curl: 1.1 },
  // The elbow down on the floor, and his fist up by his ear
  { t: T, elbow: [0.94, 0.05, 3.02], fore: tip(14), along: tip(6), palm: INWARD, curl: 1.4 },
  { t: T + 0.27, elbow: [0.95, 0.05, 2.97], fore: tip(-24), along: tip(-46), palm: INWARD, curl: 1.4 },
  // The forearm goes over, the wrist after it, and the fingers let go
  { t: T + 0.31, elbow: [0.95, 0.05, 2.97], fore: tip(-23), along: tip(-48), palm: INWARD, curl: 1.4 },
  { t: RELEASE, elbow: [0.93, 0.06, 2.96], fore: tip(40), along: tip(32), palm: INWARD, curl: 0.9, ease: 'in' },
  { t: RELEASE + 0.06, elbow: [0.91, 0.09, 2.95], fore: tip(60), along: tip(74), palm: [-0.42, -0.4, 0.8], curl: 0.1 },
  { t: RELEASE + 0.18, elbow: [0.89, 0.12, 2.94], fore: tip(74), along: tip(92, 0.05), palm: [-0.2, -0.9, 0.35], curl: 0, ease: 'out' },
  { t: SHOT.catch, elbow: [0.91, 0.08, 3.0], fore: tip(66), along: tip(78), palm: [-0.2, -0.9, 0.35], curl: 0.15 },
  // Thumbs up; and out of it
  { t: U, elbow: [0.95, 0.05, 3.12], fore: [-0.02, 0.5, -0.86], along: [-0.5, 0.05, -0.85], palm: [-0.85, 0, 0.5], curl: 1.8 },
  { t: U + 0.16, elbow: [0.95, 0.05, 3.1], fore: [-0.03, 0.72, -0.7], along: [-0.72, 0.05, -0.68], palm: [-0.68, 0, 0.72], curl: 2, ease: 'out' },
  { t: U + 0.44, elbow: [0.95, 0.05, 3.1], fore: [-0.03, 0.7, -0.71], along: [-0.72, 0.05, -0.68], palm: [-0.68, 0, 0.72], curl: 2 },
  { t: U + 0.64, elbow: [0.98, 0.1, 3.6], fore: [0, 0.2, -1], along: [0, 0, -1], palm: [-0.6, -0.8, 0], curl: 0.6, ease: 'in' },
  { t: SHOT.end + 0.3, elbow: [1, 0.1, 4], fore: [0, 0.1, -1], along: [0, 0, -1], palm: [0, -1, 0], curl: 0.5 }
];

/** The other arm he's propped on, its hand flat on the sill in front of his chin. */
const LEFT: ArmBeat[] = [
  { t: 0, elbow: [0.34, 0.05, 3.46], fore: [0.95, 0.06, -0.2], along: [0.9, 0.05, -0.45], palm: [0, -1, 0], curl: 0.3 },
  { t: 0.4, elbow: [0.35, 0.05, 3.32], fore: [0.98, 0.17, -0.13], along: [0.8, -0.02, -0.6], palm: [0, -1, 0], curl: 0.05, ease: 'out' },
  { t: T, elbow: [0.35, 0.05, 3.32], fore: [0.98, 0.17, -0.13], along: [0.8, -0.02, -0.6], palm: [0, -1, 0], curl: 0.05 },
  { t: T + 0.28, elbow: [0.36, 0.05, 3.33], fore: [0.98, 0.17, -0.13], along: [0.8, -0.06, -0.6], palm: [0, -1, 0], curl: 0.3 },
  { t: U + 0.46, elbow: [0.35, 0.05, 3.32], fore: [0.98, 0.17, -0.13], along: [0.8, -0.02, -0.6], palm: [0, -1, 0], curl: 0.05 },
  { t: U + 0.68, elbow: [0.34, 0.05, 3.55], fore: [0.95, 0.06, -0.2], along: [0.9, 0.05, -0.45], palm: [0, -1, 0], curl: 0.4, ease: 'in' },
  { t: SHOT.end + 0.3, elbow: [0.34, 0.05, 3.9], fore: [0.95, 0.06, -0.2], along: [0.9, 0.05, -0.45], palm: [0, -1, 0], curl: 0.3 }
];

/** His arm, shoulder to elbow and elbow to wrist. */
const ARM = { upper: 0.29, fore: 0.275 };
/** The knife round his finger: from when to when, and how many times. */
const SPIN = { from: 2.24, to: 2.9, turns: 3 };

/** The two moments either side of `t`, and how far between them it is. */
function between<B extends Beat>(beats: B[], t: number): [B, B, number] {
  let i = 0;
  while (i < beats.length - 2 && beats[i + 1].t <= t) i++;
  const B = beats[i + 1];
  const u = clamp01((t - beats[i].t) / (B.t - beats[i].t));
  return [beats[i], B, B.ease === 'in' ? u * u : B.ease === 'out' ? 1 - (1 - u) * (1 - u) : smooth(u)];
}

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
    this.once('ring', 2.02, () => a.clink());
    for (const [k, at] of [['spin1', 2.3], ['spin2', 2.54], ['spin3', 2.74]] as const) this.once(k, at, () => a.knifeDraw());
    this.once('snap', SPIN.to, () => a.clink());
    this.once('elbow', SHOT.throw + 0.04, () => a.scuff());
    this.once('throw', RELEASE - 0.05, () => a.punchSwish());
    this.once('over', SHOT.flight + 0.3, () => a.punchSwish());
    this.once('caught', CAUGHT, () => a.clink());
    this.once('saw1', CAUGHT + 0.5, () => a.ropeWork(0.16));
    this.once('saw2', CAUGHT + 0.74, () => a.ropeWork(0.16));
    this.once('shut', SHOT.thumb + 0.66, () => a.scuff());

    // The flap: pushed up and out over his head, and dropped to swing itself still
    const drop = t - (SHOT.thumb + 0.5);
    D.flap.rotation.x = drop < 0 ? -1.5 * seg(t, 0, 0.32) : drop < 0.17 ? -1.5 * (1 - (drop / 0.17) ** 2) : 0.42 * Math.exp(-(drop - 0.17) * 4.5) * Math.sin((drop - 0.17) * 15);
    this.holder.visible = t < SHOT.end;
    if (this.holder.visible) this.poseSanjay(dt);
    this.film();
    this.poseKnife(was);
  }

  // ---------------------------------------------------------------- Sanjay

  /**
   * Prone, his chest up on his elbows and his head through the gap — so his
   * own up is the room's −z and his front the floor. The trunk is set down
   * where the beat wants his neck, then each arm built out from the
   * shoulder that gives: elbow, forearm, hand.
   */
  private poseSanjay(dt: number): void {
    const t = this.t;
    const e = this.sanjay;
    const [A, B, k] = between(HEADS, t);
    const m = (a: P3, b: P3, u: number): THREE.Vector3 => V(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u));
    const [yaw, pitch, roll] = m(A.head, B.head, k).toArray();
    const ez = A.eyes ?? [0, 0];
    const eb = B.eyes ?? [0, 0];
    e.setGaze(lerp(ez[0], eb[0], k), lerp(ez[1], eb[1], k));
    e.pose = { lean: 0.24, head: new THREE.Euler(1.42 + pitch, yaw, roll) };
    e.fingerOut('R', t > 2.17 && t < 2.9 ? 'Index' : t > U - 0.06 ? 'Thumb' : null);
    e.speaking = (t > 0.12 && t < 0.75) || (t > T - 0.45 && t < T - 0.1);
    e.setMood(0, 1, t > U ? 1 : 0.2, 0);
    e.root.position.set(0, 0, 0);
    const neck = m(A.neck, B.neck, k);
    neck.y += 0.003 * Math.sin(t * 4.2);
    // (the arms worked out from where his shoulders are, which move with him: so once to put him there, and once to reach)
    const arms = [
      { sd: 'R' as const, at: between(RIGHT, t) },
      { sd: 'L' as const, at: between(LEFT, t) }
    ];
    for (let pass = this.placed ? 1 : 0; pass < 2; pass++) {
      const was = e.boneWorld('Neck');
      this.holder.position.add(neck).sub(was);
      this.holder.updateMatrixWorld(true);
      for (const { sd, at: [a, b, u] } of arms) {
        const S = e.boneWorld(`UpperArm_${sd}`);
        const E = m(a.elbow, b.elbow, u);
        E.sub(S).setLength(ARM.upper);
        const pole = E.clone();
        E.add(S);
        const fore = m(a.fore, b.fore, u).normalize();
        const along = m(a.along, b.along, u).normalize();
        if (sd === 'R') this.wobble(along);
        const palm = m(a.palm, b.palm, u);
        palm.addScaledVector(along, -palm.dot(along)).normalize();
        e.armGoal[sd] = {
          at: E.addScaledVector(fore, ARM.fore).addScaledVector(along, 0.085).addScaledVector(palm, 0.026),
          thumb: sd === 'R' ? new THREE.Vector3().crossVectors(along, palm) : new THREE.Vector3().crossVectors(palm, along),
          palm,
          pole,
          curl: lerp(a.curl, b.curl, u)
        };
      }
      e.update(pass ? dt : 0);
      e.root.rotation.set(-Math.PI / 2, 0, 0);
      this.holder.updateMatrixWorld(true);
    }
    this.placed = true;
  }
  private placed = false;

  /** His wrist going round with the knife as he spins it. */
  private wobble(along: THREE.Vector3): void {
    const w = 0.13 * seg(this.t, SPIN.from, SPIN.from + 0.15) * (1 - seg(this.t, SPIN.to - 0.12, SPIN.to));
    if (w <= 0) return;
    const a = this.spun();
    along.x += w * Math.sin(a);
    along.y -= w * Math.cos(a);
    along.normalize();
  }

  /** How far round his finger the knife has gone. */
  private spun(): number {
    const u = clamp01((this.t - SPIN.from) / (SPIN.to - SPIN.from));
    // (gathers speed, and is still going when he shuts his hand on it)
    return Math.PI * 2 * SPIN.turns * (0.65 * u + 0.35 * u * u);
  }

  // ----------------------------------------------------------------- Ravi

  /**
   * Tied, his head turned `turn` degrees to his right (round toward the door
   * behind him), his right hand in `r`; `saw` −1..1, working at the rope;
   * `bend` 0..1, that wrist turned to get the hook up under it; `reach` 0..1,
   * both hands held back out for it; and `hit`, the knock of it landing.
   */
  private poseRavi(turn: number, r: HandShape, saw = 0, bend = 0, reach = 0, hit = 0): void {
    if (!this.ravi) return;
    const p = raviTied();
    p.twist = [0, 0.05, 0.1, 0.15, 0.3, 0.4].map((k) => -k * turn);
    p.lean = [-8, 4, 5, 6, 6, 8];
    const R = p.arms.r!;
    const L = p.arms.l!;
    const X = V(1, 0, 0);
    const Z = V(0, 0, 1);
    R.shape = r;
    // Both wrists go together, tied: back and up for it, and knocked on by it
    // (in towards the chair, and swung back)
    const both = V(0, 0.022 * reach + 0.012 * hit, -0.03 * reach + 0.034 * hit);
    R.wrist.add(both);
    L.wrist.add(both);
    for (const a of [R, L]) {
      a.along.applyAxisAngle(X, 0.42 * reach - 0.5 * hit);
      a.palm.applyAxisAngle(X, 0.42 * reach - 0.5 * hit);
    }
    // The hook brought in under the rope off the wrist, and the forearm behind each stroke
    R.wrist.add(V(0.02 * saw, 0.011 * saw - 0.022 * bend, 0));
    R.along.applyAxisAngle(Z, 0.12 * saw + 0.85 * bend);
    R.palm.applyAxisAngle(Z, 0.12 * saw + 0.3 * bend);
    L.wrist.add(V(-0.008 * saw, -0.004 * saw, 0));
    L.along.applyAxisAngle(Z, -0.05 * saw);
    // (the other hand held open out of its way, tight while he pulls against the rope)
    L.shape = mix(mix(TIED_HAND, SPLAYED, 0.35 + 0.5 * reach), GRIPPED, 0.28 * bend + 0.1 * Math.abs(saw));
    this.ravi.seat(p);
    this.ravi.root.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------- the knife

  /** In Ravi's right fist, wherever his hand is: the hook out past his thumb, curling back up at the rope. */
  private inRavisHand(p: THREE.Vector3, q: THREE.Quaternion): void {
    const at = (n: string): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(this.ravi!.bones.get(n)!.matrixWorld);
    const wrist = at('hand_r');
    const along = at('middle_01_r').sub(wrist).normalize();
    const thumb = at('index_01_r').sub(at('pinky_01_r'));
    thumb.addScaledVector(along, -thumb.dot(along)).normalize();
    const palm = new THREE.Vector3().crossVectors(thumb, along);
    p.copy(wrist).addScaledVector(along, 0.088).addScaledVector(palm, 0.027).addScaledVector(thumb, 0.012);
    q.copy(facing(thumb, along.clone().negate()));
  }

  private poseKnife(was: number): void {
    const k = this.knife;
    const t = this.t;
    k.visible = t > 1.84 && !!this.ravi;
    if (!k.visible) return;
    const e = this.sanjay;
    if (t < RELEASE) {
      // In his fist by the grip, his finger through the ring; let swing out on that finger and round it; and shut in his fist again
      const wrist = e.boneWorld('Hand_R');
      const i1 = e.boneWorld('Index1_R');
      const i2 = e.boneWorld('Index2_R');
      const i3 = e.boneWorld('Index3_R');
      const pk = e.boneWorld('Middle1_R');
      const finger = i3.clone().sub(i1).normalize();
      const down = pk.clone().sub(wrist).normalize();
      const thumb = i1.clone().sub(e.boneWorld('Pinky1_R'));
      thumb.addScaledVector(down, -thumb.dot(down)).normalize();
      const loose = seg(t, SPIN.from - 0.09, SPIN.from + 0.05) * (1 - seg(t, SPIN.to - 0.06, SPIN.to + 0.03));
      const palm = new THREE.Vector3().crossVectors(thumb, down);
      const qh = facing(thumb.clone().negate(), down);
      const ph = wrist.addScaledVector(down, 0.085).addScaledVector(palm, 0.026);
      const hang = thumb.clone().negate();
      hang.addScaledVector(finger, -hang.dot(finger)).normalize().applyAxisAngle(finger, -this.spun());
      const qs = facing(hang, new THREE.Vector3().crossVectors(hang, finger));
      const ps = i2.lerp(i3, 0.3).addScaledVector(hang, 0.067);
      k.position.lerpVectors(ph, ps, loose);
      k.quaternion.slerpQuaternions(qh, qs, loose);
      this.from.p.copy(k.position);
      this.from.q.copy(k.quaternion);
      return;
    }
    const rest = new THREE.Vector3();
    const restQ = new THREE.Quaternion();
    this.inRavisHand(rest, restQ);
    if (was < RELEASE && this.from.p.lengthSq() === 0) this.from.p.set(0.74, 0.36, 2.87);
    // Over and over through the air, slowed right down once the camera's with it
    const u = t < SHOT.flight ? (0.2 * (t - RELEASE)) / (SHOT.flight - RELEASE) : t < SHOT.catch ? lerp(0.2, 0.84, (t - SHOT.flight) / (SHOT.catch - SHOT.flight)) : lerp(0.84, 1, (t - SHOT.catch) / (CAUGHT - SHOT.catch));
    if (u < 1) {
      k.position.lerpVectors(this.from.p, rest, u);
      k.position.y += Math.sin(u * Math.PI) * 0.12;
      const way = rest.clone().sub(this.from.p).setY(0).normalize();
      const over = new THREE.Vector3().crossVectors(V(0, 1, 0), way);
      k.quaternion.slerpQuaternions(this.from.q, restQ, smooth(u));
      k.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(over, (1 - u) * -Math.PI * 4));
      return;
    }
    // In his hand, and going where that goes
    k.position.copy(rest);
    k.quaternion.copy(restQ);
  }

  /** −1..1 as he saws at the rope in the close-up, 0 before. */
  private sawing(): number {
    const s = this.t - CAUGHT - 0.44;
    return s < 0 ? 0 : Math.sin(s * 17) * Math.min(1, s * 5);
  }

  /** The knock as it lands in his hand, 0..1 and back through it. */
  private knock(): number {
    const s = this.t - CAUGHT;
    return s < 0 ? 0 : Math.min(1, s / 0.035) * Math.exp(-s * 9) * Math.cos(s * 20);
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
    // Feeling about for it; held right open as it comes; and shut on it
    const feel = 0.22 * (0.5 + 0.5 * Math.sin(t * 6)) * (1 - seg(t, SHOT.catch - 0.3, SHOT.catch));
    const closing = seg(t, CAUGHT - 0.045, CAUGHT + 0.055);
    const reach = seg(t, SHOT.flight, SHOT.catch) * (1 - seg(t, CAUGHT + 0.02, CAUGHT + 0.3));
    const shape = closing >= 1 ? GRIPPED : mix(mix(SPLAYED, TIED_HAND, feel), GRIPPED, closing);
    // Still looking back at him as it leaves his hand; round to the front as it comes
    this.poseRavi(78 * (1 - seg(t, SHOT.flight + 0.25, SHOT.catch)), shape, this.sawing(), this.bent(), reach, this.knock());
  }

  /** 0..1: the hook turned in under the rope, once he has hold of it. */
  private bent(): number {
    return seg(this.t, CAUGHT + 0.2, CAUGHT + 0.44);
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
      const u = smooth(k(SHOT.flap, SHOT.throw));
      cam.position.set(lerp(0.7, 0.74, u), lerp(0.25, 0.26, u), lerp(1.94, 2.02, u));
      at.set(0.83, 0.245, 3.1);
      fov = lerp(28, 26, u);
    } else if (t < SHOT.flight) {
      // Square on to the throw: the elbow down, the fist back, and over
      const u = k(RELEASE - 0.08, SHOT.flight);
      cam.position.set(1.36, 0.27, 2.1);
      at.set(lerp(0.9, 0.8, u), 0.25, lerp(3.05, 2.98, u));
      fov = 32;
    } else if (t < SHOT.catch) {
      // Over his arm and after the knife, the chair and the desk ahead
      const u = k(SHOT.flight, SHOT.catch);
      cam.position.set(lerp(1.08, 0.66, u), lerp(0.47, 0.54, u), lerp(2.93, 2.8, u));
      at.copy(this.knife.position).lerp(V(-0.05, 0.7, 1.9), lerp(0.3, 0.55, u));
      fov = 50;
    } else if (t < SHOT.thumb) {
      // His hands, from behind the chair
      const u = k(SHOT.catch, SHOT.thumb);
      cam.position.set(lerp(-0.2, -0.12, u), lerp(0.52, 0.56, u), lerp(2.98, 2.9, u));
      at.set(-0.01, 0.565, 2.36);
      fov = 32;
      const j = t - CAUGHT;
      if (j > 0 && j < 0.2) cam.position.y += 0.012 * Math.sin(j * 60) * (1 - j / 0.2);
    } else {
      cam.position.set(0.74, 0.26, 1.98);
      at.set(0.83, 0.245, 3.1);
      fov = 26;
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
