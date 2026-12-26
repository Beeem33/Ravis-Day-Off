import * as THREE from 'three';
import type { Enemy } from './Enemy';

export type HeldPose = NonNullable<Enemy['pose']>;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** Where the hands hang when nothing's asked of them. */
const REST_R = V(0.24, 0.86, -0.06);
const REST_L = V(-0.24, 0.86, -0.06);

/**
 * PoseBlend — carries somebody from whatever held pose they're in to the next
 * one asked for, instead of snapping: the hands travel, the back bends, the
 * knees go. A hand nothing has hold of sets off from wherever the animation
 * has it. Ask for null and it's all let go of, once it's back about where the
 * animation wants it.
 */
export class PoseBlend {
  private cur: HeldPose | null = null;

  constructor(private e: Enemy) {}

  /** `rate`: how quickly, per second (6 is unhurried, 16 a jolt). */
  step(dt: number, want: HeldPose | null, rate = 8): HeldPose | null {
    if (!want && !this.cur) return null;
    const k = 1 - Math.exp(-dt * rate);
    const c: HeldPose = this.cur ?? {};
    const n = (a: number | undefined, b: number | undefined, rest = 0): number => {
      const from = a ?? rest;
      return from + ((b ?? rest) - from) * k;
    };
    const w: HeldPose = want ?? {};
    const out: HeldPose = {
      crouch: n(c.crouch, w.crouch),
      stance: n(c.stance, w.stance),
      twist: n(c.twist, w.twist),
      liftL: n(c.liftL, w.liftL),
      liftR: n(c.liftR, w.liftR),
      shift: (c.shift ?? V(0, 0, 0)).clone().lerp(w.shift ?? V(0, 0, 0), k),
      curl: n(c.curl, w.curl, 0.3)
    };
    if (c.curlR !== undefined || w.curlR !== undefined) out.curlR = n(c.curlR ?? c.curl, w.curlR ?? w.curl, 0.3);
    if (c.curlL !== undefined || w.curlL !== undefined) out.curlL = n(c.curlL ?? c.curl, w.curlL ?? w.curl, 0.3);
    // Each elbow swings from where it was sent to where it's sent now; one that's let go of has the hand to say where it goes
    const er = w.elbowR ?? w.elbow;
    const el = w.elbowL ?? w.elbow;
    if (er && w.handR) out.elbowR = (c.elbowR ?? er).clone().lerp(er, k);
    if (el && w.handL) out.elbowL = (c.elbowL ?? el).clone().lerp(el, k);
    if (w.lean !== undefined || c.lean !== undefined) {
      out.lean = n(c.lean, w.lean, -0.04);
      if (w.lean === undefined && Math.abs(out.lean + 0.04) < 0.03) delete out.lean;
    }
    if (w.head || c.head) {
      const a = c.head ?? new THREE.Euler();
      const b = w.head ?? new THREE.Euler();
      out.head = new THREE.Euler(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
      if (!w.head && Math.abs(out.head.x) + Math.abs(out.head.y) + Math.abs(out.head.z) < 0.06) delete out.head;
    }
    this.hand('R', out, c, w, k);
    this.hand('L', out, c, w, k);
    const still = (out.crouch ?? 0) + (out.stance ?? 0) + Math.abs(out.twist ?? 0) + (out.liftL ?? 0) + (out.liftR ?? 0) + (out.shift?.length() ?? 0);
    if (!want && still < 0.04 && !out.handR && !out.handL && !out.head && out.lean === undefined) {
      this.cur = null;
      return null;
    }
    // (a planted stance takes the legs off the walk: none at all, once it's nearly gone)
    if ((out.crouch ?? 0) < 0.012) out.crouch = 0;
    if ((out.stance ?? 0) < 0.012) out.stance = 0;
    this.cur = out;
    return out;
  }

  private hand(side: 'R' | 'L', out: HeldPose, c: HeldPose, w: HeldPose, k: number): void {
    const H = side === 'R' ? 'handR' : 'handL';
    const P = side === 'R' ? 'palmR' : 'palmL';
    const T = side === 'R' ? 'thumbR' : 'thumbL';
    const to = w[H];
    const from = c[H];
    if (!to && !from) return;
    const rest = side === 'R' ? REST_R : REST_L;
    if (to) {
      const start = from ?? this.now(side);
      out[H] = start.clone().lerp(to, k);
      if (w[P] && w[T]) {
        out[P] = (c[P] ?? w[P]!).clone().lerp(w[P]!, k).normalize();
        out[T] = (c[T] ?? w[T]!).clone().lerp(w[T]!, k).normalize();
      }
      return;
    }
    // Let go of: down to his side, then the animation has it back
    const p = from!.clone().lerp(rest, k);
    if (p.distanceTo(rest) < 0.07) return;
    out[H] = p;
    if (c[P] && c[T] && p.distanceTo(from!) > 0.02) {
      out[P] = c[P];
      out[T] = c[T];
    }
  }

  /** Where that hand is this moment, in his own frame. */
  private now(side: 'R' | 'L'): THREE.Vector3 {
    const w = side === 'R' ? this.e.rightHandWorld() : this.e.leftHandWorld();
    this.e.root.updateWorldMatrix(true, false);
    return this.e.root.worldToLocal(w);
  }

  /** Forget all of it: somebody else has him now. */
  drop(): void {
    this.cur = null;
  }
}
