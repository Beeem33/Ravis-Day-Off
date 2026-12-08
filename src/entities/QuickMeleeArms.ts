import * as THREE from 'three';
import { FirstPersonArms, grip, HAND } from './RaviVisual';
import { karambit, GRIP_HOLD } from './KnifeTwirlViewmodel';

/**
 * The quick attack in first person (H): a slash with the karambit or a punch,
 * picked at random each time, thrown from out of frame and gone again. The
 * gun is put out of sight for it by QuickMelee.
 *
 * Every move is three camera-space keys — the wind-up, the moment it passes
 * through the middle of the view (the hit), and the follow-through — and the
 * way it throws whoever it catches.
 *
 * Camera space: −Z ahead, +X right, +Y up. A key's frame: for a fist −Z the
 * knuckles and −Y the palm (as FightArms); for the knife +Y up the handle to
 * the blade and −Z the way the claw curves (as KnifeTwirlViewmodel), so the
 * edge leads along the cut.
 */
export type MeleeMove = 'slashLeft' | 'slashRight' | 'slashDown' | 'slashUp' | 'hookLeft' | 'hookRight' | 'uppercut' | 'hammer';

interface Key {
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

export interface MoveDef {
  knife: boolean;
  side: 'l' | 'r';
  keys: [Key, Key, Key];
  /** Which way he throws them (camera space: x right, y up, z back — so −z is away from him). */
  push: THREE.Vector3;
  /** Where it lands on them. */
  part: 'torso' | 'head';
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function basis(y: THREE.Vector3, z: THREE.Vector3): THREE.Quaternion {
  const zz = z.clone().normalize();
  const yy = y.clone().addScaledVector(zz, -y.dot(zz)).normalize();
  const xx = new THREE.Vector3().crossVectors(yy, zz);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xx, yy, zz));
}
/** A fist at `p`, knuckles along `along`, palm facing `palm`. */
const fist = (p: THREE.Vector3, along: THREE.Vector3, palm: THREE.Vector3): Key => ({ p, q: basis(palm.clone().negate(), along.clone().negate()) });
/** The knife's hand at `p`, the blade pointing `up`, its edge leading along `edge`. */
const blade = (p: THREE.Vector3, up: THREE.Vector3, edge: THREE.Vector3): Key => ({ p, q: basis(up, edge.clone().negate()) });

export const MOVES: Record<MeleeMove, MoveDef> = {
  // Forehand, high right to low left
  slashLeft: {
    knife: true,
    side: 'r',
    keys: [
      blade(V(0.34, 0.08, -0.36), V(0.25, 0.55, -0.8), V(-1, -0.3, 0)),
      blade(V(0.0, -0.1, -0.56), V(0.15, 0.75, -0.65), V(-1, -0.35, 0)),
      blade(V(-0.36, -0.3, -0.42), V(-0.45, 0.05, -0.9), V(-0.6, -0.55, 0.35))
    ],
    push: V(-1, 0.25, -0.75),
    part: 'torso'
  },
  // Backhand, left to right across his chest
  slashRight: {
    knife: true,
    side: 'r',
    keys: [
      blade(V(-0.24, -0.02, -0.34), V(-0.25, 0.45, -0.85), V(1, 0.1, 0)),
      blade(V(0.02, -0.08, -0.57), V(-0.1, 0.75, -0.65), V(1, 0.15, 0)),
      blade(V(0.38, 0.05, -0.4), V(0.5, 0.3, -0.8), V(0.6, 0.3, 0.45))
    ],
    push: V(1, 0.25, -0.75),
    part: 'torso'
  },
  // Overhead, straight down through him
  slashDown: {
    knife: true,
    side: 'r',
    keys: [
      blade(V(0.14, 0.24, -0.32), V(0, 0.45, -1), V(0, -1, -0.45)),
      blade(V(0.05, -0.1, -0.58), V(-0.65, 0.1, -0.75), V(0, -1, 0.15)),
      blade(V(0.0, -0.44, -0.4), V(0, -0.6, -0.8), V(0, -0.8, 0.6))
    ],
    push: V(0, -0.35, -1),
    part: 'torso'
  },
  // Rising, from the hip up across his front
  slashUp: {
    knife: true,
    side: 'r',
    keys: [
      blade(V(0.2, -0.44, -0.34), V(0.1, 0.3, -1), V(-0.15, 1, 0.3)),
      blade(V(0.04, -0.04, -0.57), V(-0.7, 0.2, -0.7), V(-0.1, 1, 0.2)),
      blade(V(-0.06, 0.24, -0.42), V(-0.1, 0.65, -0.75), V(-0.1, 0.75, 0.65))
    ],
    push: V(-0.15, 0.85, -0.7),
    part: 'head'
  },
  // The left, round from the side
  hookLeft: {
    knife: false,
    side: 'l',
    keys: [
      fist(V(-0.44, -0.14, -0.28), V(0.45, 0.08, -0.9), V(0, -1, 0)),
      fist(V(-0.04, -0.07, -0.58), V(0.85, 0, -0.5), V(0, -1, 0)),
      fist(V(0.2, -0.1, -0.44), V(1, 0, 0.15), V(0, -1, 0))
    ],
    push: V(1, 0.3, -0.6),
    part: 'head'
  },
  // The right, round from the other side
  hookRight: {
    knife: false,
    side: 'r',
    keys: [
      fist(V(0.44, -0.14, -0.28), V(-0.45, 0.08, -0.9), V(0, -1, 0)),
      fist(V(0.04, -0.07, -0.58), V(-0.85, 0, -0.5), V(0, -1, 0)),
      fist(V(-0.2, -0.1, -0.44), V(-1, 0, 0.15), V(0, -1, 0))
    ],
    push: V(-1, 0.3, -0.6),
    part: 'head'
  },
  // Up under the chin
  uppercut: {
    knife: false,
    side: 'r',
    keys: [
      fist(V(0.18, -0.5, -0.3), V(0, 0.75, -0.65), V(-0.3, 0.2, 1)),
      fist(V(0.05, -0.04, -0.56), V(0, 1, -0.25), V(-0.3, 0, 1)),
      fist(V(0.09, 0.13, -0.53), V(0, 1, -0.1), V(-0.3, -0.1, 1))
    ],
    push: V(0, 1, -0.55),
    part: 'head'
  },
  // The bottom of the left fist, brought straight down
  hammer: {
    knife: false,
    side: 'l',
    keys: [
      fist(V(-0.12, 0.26, -0.36), V(0.2, 0.5, -0.85), V(1, 0, 0)),
      fist(V(-0.03, -0.12, -0.57), V(0.15, 0, -1), V(1, 0, 0)),
      fist(V(-0.05, -0.42, -0.44), V(0.1, -0.5, -0.85), V(1, 0, 0))
    ],
    push: V(0, -0.5, -1),
    part: 'head'
  }
};

export const MOVE_NAMES = Object.keys(MOVES) as MeleeMove[];

/** Seconds: up into the wind-up, through the hit, the follow-through, back out of frame. */
const T_WIND = 0.075;
const T_HIT = 0.07;
const T_FOLLOW = 0.075;
const T_BACK = 0.16;
/** When it's passing through the middle of the view. */
export const IMPACT_T = T_WIND + T_HIT;
export const MELEE_T = T_WIND + T_HIT + T_FOLLOW + T_BACK;

const fistGrip = (sd: 'l' | 'r') => grip([0, 0, 0], [0, 0, -1], [0, -1, 0], [sd === 'r' ? 0.1 : -0.1, 0.12, 1], HAND.fist);

/** Out of frame, low at each side: where a move comes from and goes back to. */
const REST: Record<'l' | 'r', Key> = {
  l: fist(V(-0.3, -0.62, -0.22), V(0.2, 0.3, -0.9), V(1, 0, 0)),
  r: fist(V(0.3, -0.62, -0.22), V(-0.2, 0.3, -0.9), V(-1, 0, 0))
};
const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

export class QuickMeleeArms {
  readonly root = new THREE.Group();
  private hands = { l: new THREE.Group(), r: new THREE.Group() };
  /** The karambit in the right hand: its handle's middle on the hand's origin. */
  private knifeHand = new THREE.Group();
  private arms: FirstPersonArms;
  private move: MoveDef | null = null;
  private t = -1;

  constructor(readonly camera: THREE.Camera) {
    camera.add(this.root);
    this.root.add(this.hands.l, this.hands.r);
    this.hands.r.add(this.knifeHand);
    const pivot = new THREE.Object3D();
    pivot.position.y = -0.064;
    const knife = karambit();
    knife.rotation.y = Math.PI / 2;
    pivot.add(knife);
    this.knifeHand.add(pivot);
    this.root.traverse((o) => (o.frustumCulled = false));
    this.arms = new FirstPersonArms(this.root, camera);
    this.root.visible = false;
  }

  get busy(): boolean {
    return this.t >= 0;
  }

  play(m: MoveDef): void {
    this.move = m;
    this.t = 0;
    this.knifeHand.visible = m.knife;
    this.arms.set('l', m.side === 'l' ? this.hands.l : null, fistGrip('l'));
    this.arms.set('r', m.side === 'r' ? this.hands.r : null, m.knife ? GRIP_HOLD : fistGrip('r'));
    this.root.visible = true;
  }

  stop(): void {
    this.t = -1;
    this.move = null;
    this.root.visible = false;
  }

  update(dt: number): void {
    const m = this.move;
    if (!m || this.t < 0) return;
    this.t += dt;
    const t = this.t;
    const rest = REST[m.side];
    const [w, i, f] = m.keys;
    let a: Key;
    let b: Key;
    let k: number;
    if (t < T_WIND) {
      a = rest;
      b = w;
      k = smooth(t / T_WIND);
    } else if (t < T_WIND + T_HIT) {
      a = w;
      b = i;
      // Speeding up into the hit
      const x = (t - T_WIND) / T_HIT;
      k = x * x;
    } else if (t < T_WIND + T_HIT + T_FOLLOW) {
      a = i;
      b = f;
      // and slowing out of it
      const x = (t - T_WIND - T_HIT) / T_FOLLOW;
      k = 1 - (1 - x) * (1 - x);
    } else {
      a = f;
      b = rest;
      k = smooth((t - T_WIND - T_HIT - T_FOLLOW) / T_BACK);
    }
    const h = this.hands[m.side];
    h.position.copy(a.p).lerp(b.p, k);
    h.quaternion.copy(a.q).slerp(b.q, k);
    if (t >= MELEE_T) {
      this.stop();
      return;
    }
    this.root.updateMatrixWorld(true);
    this.arms.update();
  }

  dispose(): void {
    this.root.removeFromParent();
  }
}
