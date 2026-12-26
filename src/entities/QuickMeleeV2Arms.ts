import * as THREE from 'three';
import { FirstPersonArms } from './RaviVisual';
import { karambit, GRIP_HOLD } from './KnifeTwirlViewmodel';

/**
 * The range's second quick melee (H, with MELEE V2 on): the karambit only,
 * and only the cuts a man actually throws with one — a forehand down across
 * the chest, a backhand across it, a flat cut at the throat, a low hook
 * across the belly, and a rising backhand at the face. No hammer fists, no
 * uppercuts from the hip, no overhead chop with the wrist wrung round.
 *
 * And none of it shows where his arm ends: the first-person arms are only
 * arms, open at the shoulder, so the shoulder is held well behind and below
 * the camera and every key is kept near enough the middle that the upper arm
 * runs back out of frame rather than across it. (V1's left hook and hammer
 * fist bring the open end of the sleeve into view.)
 *
 * Each cut says how the man it catches reacts (see RangeMeleeReact). Camera
 * space throughout: −Z ahead, +X right, +Y up; a key's hand frame is the
 * karambit's (+Y up the handle to the blade, −Z the way the claw curves), so
 * the edge leads along the cut.
 */
export type CutReact = 'chestL' | 'chestR' | 'throat' | 'gut' | 'face';

interface Key {
  p: THREE.Vector3;
  q: THREE.Quaternion;
}

export interface CutDef {
  name: string;
  keys: [Key, Key, Key];
  /** Which way it carries him (camera space; −z away from Ravi). */
  push: THREE.Vector3;
  part: 'torso' | 'head';
  react: CutReact;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function basis(y: THREE.Vector3, z: THREE.Vector3): THREE.Quaternion {
  const zz = z.clone().normalize();
  const yy = y.clone().addScaledVector(zz, -y.dot(zz)).normalize();
  const xx = new THREE.Vector3().crossVectors(yy, zz);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xx, yy, zz));
}
/** The knife hand at `p`, the blade pointing `up`, its edge leading along `edge`. */
const blade = (p: THREE.Vector3, up: THREE.Vector3, edge: THREE.Vector3): Key => ({ p, q: basis(up, edge.clone().negate()) });

export const CUTS: CutDef[] = [
  {
    // Forehand: down from his right shoulder across the man's chest
    name: 'forehand',
    keys: [
      blade(V(0.27, 0.04, -0.36), V(0.3, 0.6, -0.75), V(-1, -0.35, 0)),
      blade(V(0.03, -0.11, -0.52), V(0.1, 0.75, -0.65), V(-1, -0.4, 0)),
      blade(V(-0.17, -0.29, -0.44), V(-0.3, 0.3, -0.9), V(-0.75, -0.55, 0.2))
    ],
    push: V(-1, 0.15, -0.8),
    part: 'torso',
    react: 'chestL'
  },
  {
    // Backhand: from across his own chest, out to the right
    name: 'backhand',
    keys: [
      blade(V(-0.15, -0.06, -0.36), V(-0.25, 0.5, -0.85), V(1, 0.1, 0)),
      blade(V(0.03, -0.09, -0.53), V(-0.05, 0.75, -0.65), V(1, 0.12, 0)),
      blade(V(0.26, -0.02, -0.42), V(0.45, 0.35, -0.8), V(0.65, 0.25, 0.4))
    ],
    push: V(1, 0.15, -0.8),
    part: 'torso',
    react: 'chestR'
  },
  {
    // Flat and high, right to left, through the throat
    name: 'throat',
    keys: [
      blade(V(0.26, 0.04, -0.34), V(0.35, 0.55, -0.75), V(-1, 0, 0)),
      blade(V(0.02, 0.0, -0.53), V(0.05, 0.8, -0.6), V(-1, 0, 0)),
      blade(V(-0.19, -0.05, -0.45), V(-0.4, 0.35, -0.85), V(-0.8, -0.1, 0.35))
    ],
    push: V(-0.35, 0.1, -1),
    part: 'head',
    react: 'throat'
  },
  {
    // Low and flat, a hook across his belly
    name: 'gut',
    keys: [
      blade(V(0.27, -0.3, -0.34), V(0.3, 0.6, -0.75), V(-1, 0.1, 0)),
      blade(V(0.03, -0.25, -0.52), V(0.05, 0.75, -0.65), V(-1, 0.1, 0)),
      blade(V(-0.17, -0.3, -0.44), V(-0.35, 0.4, -0.85), V(-0.8, 0, 0.35))
    ],
    push: V(0, 0.05, -1),
    part: 'torso',
    react: 'gut'
  },
  {
    // A rising backhand, low left to high right, across the face
    name: 'face',
    keys: [
      blade(V(-0.13, -0.3, -0.36), V(-0.3, 0.5, -0.8), V(0.6, 0.8, 0)),
      blade(V(0.03, -0.06, -0.53), V(0, 0.8, -0.6), V(0.6, 0.8, 0)),
      blade(V(0.22, 0.1, -0.44), V(0.4, 0.6, -0.7), V(0.45, 0.6, 0.45))
    ],
    push: V(0.45, 0.45, -0.85),
    part: 'head',
    react: 'face'
  }
];

/** Seconds: into the wind-up, through the cut, the follow-through, back down out of frame. */
const T_WIND = 0.09;
const T_HIT = 0.06;
const T_FOLLOW = 0.09;
const T_BACK = 0.17;
export const CUT_IMPACT_T = T_WIND + T_HIT;
export const CUT_T = T_WIND + T_HIT + T_FOLLOW + T_BACK;

/** Out of frame, low and right: where every cut comes from and goes back to. */
const REST: Key = blade(V(0.3, -0.64, -0.2), V(0.1, 0.4, -0.9), V(-0.3, 0.2, -1));
/**
 * His right shoulder, camera space: further back and lower than his own, so
 * the open end of the arm is always behind the camera or under the frame.
 */
const SHOULDER = V(0.21, -0.42, 0.26);

const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

export class QuickMeleeV2Arms {
  readonly root = new THREE.Group();
  private hand = new THREE.Group();
  private arms: FirstPersonArms;
  private cut: CutDef | null = null;
  private t = -1;

  constructor(readonly camera: THREE.Camera) {
    camera.add(this.root);
    this.root.add(this.hand);
    const pivot = new THREE.Object3D();
    pivot.position.y = -0.064;
    const knife = karambit();
    knife.rotation.y = Math.PI / 2;
    pivot.add(knife);
    this.hand.add(pivot);
    this.root.traverse((o) => (o.frustumCulled = false));
    this.arms = new FirstPersonArms(this.root, camera);
    this.arms.set('l', null).set('r', this.hand, GRIP_HOLD).shoulder('r', SHOULDER);
    this.root.visible = false;
  }

  get busy(): boolean {
    return this.t >= 0;
  }

  play(c: CutDef): void {
    this.cut = c;
    this.t = 0;
    this.root.visible = true;
  }

  stop(): void {
    this.t = -1;
    this.cut = null;
    this.root.visible = false;
  }

  /**
   * How much room there is in front of the camera (m): up against a wall the arm's drawn that much nearer and
   * smaller — the very same picture, but in front of the wall instead of in it.
   */
  room = Infinity;

  update(dt: number): void {
    const c = this.cut;
    if (!c || this.t < 0) return;
    this.t += dt;
    const t = this.t;
    const [w, i, f] = c.keys;
    let a: Key;
    let b: Key;
    let k: number;
    if (t < T_WIND) {
      a = REST;
      b = w;
      k = smooth(t / T_WIND);
    } else if (t < T_WIND + T_HIT) {
      a = w;
      b = i;
      const x = (t - T_WIND) / T_HIT;
      k = x * x;
    } else if (t < T_WIND + T_HIT + T_FOLLOW) {
      a = i;
      b = f;
      const x = (t - T_WIND - T_HIT) / T_FOLLOW;
      k = 1 - (1 - x) * (1 - x);
    } else {
      a = f;
      b = REST;
      k = smooth((t - T_WIND - T_HIT - T_FOLLOW) / T_BACK);
    }
    this.hand.position.copy(a.p).lerp(b.p, k);
    this.hand.quaternion.copy(a.q).slerp(b.q, k);
    if (t >= CUT_T) {
      this.stop();
      return;
    }
    this.root.scale.setScalar(1);
    this.root.updateMatrixWorld(true);
    this.arms.update();
    this.root.scale.setScalar(THREE.MathUtils.clamp((this.room - 0.04) / 0.78, 0.35, 1));
    this.root.updateMatrixWorld(true);
  }

  /** Test hook: where the shoulder joint of the drawn arm is (world), or null before the model is in. */
  shoulderWorld(): THREE.Vector3 | null {
    let found: THREE.Object3D | null = null;
    this.root.traverse((o) => {
      if (o.name === 'upperarm_r') found = o;
    });
    return found ? (found as THREE.Object3D).getWorldPosition(new THREE.Vector3()) : null;
  }
}
