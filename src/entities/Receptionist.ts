import * as THREE from 'three';
import { Enemy } from './Enemy';
import { HitmanVisual } from './HitmanVisual';
import { egg, limb, ramp, skinOf, smax, smin, type Field } from './sculpt';
import { mixPose, typingPose, type Pose } from '../scenes/StaffPoses';

/**
 * Receptionist — one of the two women on the call centre's front desk: sat at
 * the screens in a bikini and a calling headset, on the phones all morning.
 *
 * She's an Enemy like everyone else on the floor, so she sits, reaches for the
 * keys, looks up and talks as they do; but none of the man's meshes would do
 * for her body. That's sculpted (sculpt.ts) round the same skeleton as it is
 * when she's sat typing, and skinned to it from that pose, so what she's
 * nearly always doing is the shape as it was made and nothing is folded up at
 * the hips. The face is the model's, reshaped; the hair is laid lock by lock.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export interface ReceptionistLook {
  skin: number;
  hair: number;
  hairLight: number;
  /** Long and loose, or tied up high at the back. */
  style: 'waves' | 'ponytail';
  bikini: number;
  trim: number;
  iris: number;
  lips: number;
  headset: number;
  nails: number;
}

export const RECEPTION_LOOKS: ReceptionistLook[] = [
  { skin: 0xe2ab86, hair: 0xc98a40, hairLight: 0xffdf9c, style: 'waves', bikini: 0xc8102e, trim: 0xffe9ea, iris: 0x3f7fa8, lips: 0xc2565f, headset: 0xf2f2f4, nails: 0xc8102e },
  { skin: 0xb97a52, hair: 0x1c100b, hairLight: 0x5a3422, style: 'ponytail', bikini: 0x0aa5a0, trim: 0xf6e27a, iris: 0x5a3a1c, lips: 0x9c4a48, headset: 0x1b1c1f, nails: 0xf4f0ee }
];

/** Her elbows at the desk: a little out from her sides. */
const ELBOW = (): THREE.Vector3 => V(0.75, -1, 0.3);
/** Typing with nothing moving: the pose she's sculpted in. */
const STILL = (): Pose => ({
  handR: V(0.13, 0.825, -0.4), handL: V(-0.13, 0.825, -0.4), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0),
  curl: 0.3, shift: V(0, 0, -0.03), head: new THREE.Euler(0, 0, 0), elbow: ELBOW()
});
/** And stood up: what her body on its feet is sculpted in (one skin can't do both: it'd fold up at the hips). */
const ON_FEET = (): Pose => ({ ...STILL(), handR: V(0.29, 0.93, -0.17), handL: V(-0.29, 0.93, -0.17), shift: V(0, 0, 0), elbow: V(1, -0.6, 0.3) });
/** Her collarbones, against the model's: narrower, and sloping down to the shoulder. */
const SHOULDERS = -0.024;
const DROP = 0.026;
/** The chair's seat, under her. */
const SEAT = 0.485;

const SPINE = ['Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head'];
const SPINE_Y = [0.896, 1.022, 1.158, 1.299, 1.435, 1.518];
const FINGERS = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];

/** Her torso, stood up: [height, half width, half depth, how far back its middle is]. */
const LOFT: [number, number, number, number][] = [
  [0.80, 0.150, 0.090, 0.014], [0.86, 0.168, 0.104, 0.014], [0.91, 0.170, 0.103, 0.014], [0.96, 0.157, 0.094, 0.010], [1.01, 0.136, 0.083, 0.005],
  [1.06, 0.118, 0.075, 0.002], [1.10, 0.112, 0.073, 0.000], [1.15, 0.117, 0.077, -0.002], [1.20, 0.126, 0.083, -0.002], [1.26, 0.133, 0.086, 0.002],
  [1.32, 0.136, 0.081, 0.007], [1.37, 0.128, 0.069, 0.012], [1.405, 0.100, 0.056, 0.014], [1.43, 0.062, 0.047, 0.013], [1.455, 0.0455, 0.0455, 0.011],
  [1.49, 0.0435, 0.0445, 0.011], [1.56, 0.043, 0.044, 0.013]
];

function loft(x: number, y: number, z: number): number {
  let i = 0;
  while (i < LOFT.length - 2 && y > LOFT[i + 1][0]) i++;
  const p = LOFT[Math.max(0, i - 1)], q = LOFT[i], r = LOFT[i + 1], s = LOFT[Math.min(LOFT.length - 1, i + 2)];
  const u = Math.min(1.2, Math.max(-0.2, (y - q[0]) / (r[0] - q[0])));
  const c = (k: number): number => {
    // (a smooth curve through the heights)
    const a = q[k], b = r[k], m0 = (b - p[k]) * 0.5, m1 = (s[k] - a) * 0.5;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b + (u3 - u2) * m1;
  };
  const a = c(1), b = c(2), zz = z - c(3);
  const k0 = Math.sqrt((x / a) ** 2 + (zz / b) ** 2);
  const k1 = Math.sqrt((x / (a * a)) ** 2 + (zz / (b * b)) ** 2);
  return (k1 < 1e-6 ? -b : (k0 * (k0 - 1)) / k1) * 0.93;
}

interface Made {
  body: THREE.BufferGeometry;
  ties: THREE.BufferGeometry;
  inverses: THREE.Matrix4[];
}
let made: Made | null = null;
let madeUp: Made | null = null;

/** Sculpt her round `h`'s skeleton as it is now, on the chair or on her feet. `bones`: in skin index order. */
function sculptBody(h: HitmanVisual, bones: THREE.Bone[], upright = false): Made {
  h.model.updateMatrixWorld(true);
  const root = h.model.matrixWorld.clone().invert();
  const now = new Map<string, THREE.Matrix4>();
  bones.forEach((b) => now.set(b.name, root.clone().multiply(b.matrixWorld)));
  const inverses = bones.map((b) => now.get(b.name)!.clone().invert());
  const index = new Map(bones.map((b, i) => [b.name, i]));
  /** From the model as it stands at rest to where bone `n` has it. */
  const M = (n: string): THREE.Matrix4 => {
    const r = HitmanVisual.restOf(n);
    return now.get(n)!.clone().multiply(new THREE.Matrix4().compose(r.modelP, r.modelQ, V(1, 1, 1)).invert());
  };
  const J = (n: string): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(now.get(n)!);
  const turn = (n: string, v: THREE.Vector3): THREE.Vector3 => v.clone().applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(M(n)));

  // ---- The spine: between how she's sat and how she'd stand
  const fwd = SPINE.map(M);
  const inv = fwd.map((m) => m.clone().invert());
  const share = new Float32Array(SPINE.length);
  const shares = (y: number): Float32Array => {
    let above = 1;
    for (let i = 0; i < SPINE.length; i++) {
      const next = i + 1 < SPINE.length ? ramp(SPINE_Y[i + 1] - 0.04, SPINE_Y[i + 1] + 0.04, y) : 0;
      share[i] = above - next;
      above = next;
    }
    return share;
  };
  const Q = [0, 0, 0];
  /** Stood up: where point (x, y, z) of her is. */
  const stood = (x: number, y: number, z: number): number[] => {
    const e = inv[1].elements;
    const w = shares(e[1] * x + e[5] * y + e[9] * z + e[13]);
    Q[0] = Q[1] = Q[2] = 0;
    for (let i = 0; i < w.length; i++) {
      if (w[i] < 1e-4) continue;
      const m = inv[i].elements;
      Q[0] += w[i] * (m[0] * x + m[4] * y + m[8] * z + m[12]);
      Q[1] += w[i] * (m[1] * x + m[5] * y + m[9] * z + m[13]);
      Q[2] += w[i] * (m[2] * x + m[6] * y + m[10] * z + m[14]);
    }
    return Q;
  };
  const sat = (p: THREE.Vector3): THREE.Vector3 => {
    const w = shares(p.y);
    const out = V(0, 0, 0);
    for (let i = 0; i < w.length; i++) if (w[i] > 1e-4) out.addScaledVector(p.clone().applyMatrix4(fwd[i]), w[i]);
    return out;
  };

  // ---- What she's made of
  const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 =>
    new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
  // (stood up, in the model's rest frame; x is mirrored)
  const bust = egg(at(0.064, 1.262, -0.074, -0.12, -0.24), 0.057, 0.060, 0.056);
  const bustTop = limb(V(0.07, 1.35, -0.045), V(0.066, 1.275, -0.082), 0.026, 0.042);
  const trap = limb(V(0.022, 1.446, 0.02), V(0.13, 1.383, 0.008), 0.021, 0.036);
  const collar = limb(V(0.016, 1.404, -0.037), V(0.122, 1.404, -0.016), 0.006, 0.0065);
  const blade = egg(at(0.075, 1.3, 0.066, 0, 0.3), 0.045, 0.07, 0.02);
  const groove = limb(V(0, 1.02, 0.098), V(0, 1.36, 0.108), 0.018, 0.016);
  const midline = limb(V(0, 1.1, -0.086), V(0, 1.2, -0.1), 0.009, 0.009);
  const navel = egg(at(0, 1.045, -0.083), 0.006, 0.0095, 0.012);
  const seat = egg(at(0.08, 0.868, 0.052), 0.088, 0.092, 0.09);
  const standing: Field = (px, y, z) => {
    const x = Math.abs(px);
    let d = loft(x, y, z);
    d = smin(d, trap(x, y, z), 0.05 - 0.044 * ramp(1.43, 1.465, y));
    d = smin(d, seat(x, y, z), 0.05);
    if (y > 1.05) {
      d = smin(d, blade(x, y, z), 0.05);
      d = smin(d, collar(x, y, z), 0.014);
      if (z < 0.02) d = smin(d, smin(bust(x, y, z), bustTop(x, y, z), 0.05), 0.022);
    }
    d = smax(d, -groove(x, y, z), 0.035);
    d = smax(d, -midline(x, y, z), 0.03);
    return smax(d, -navel(x, y, z), 0.008);
  };

  const arms = (['L', 'R'] as const).map((sd) => {
    const s = J(`UpperArm_${sd}`);
    const e = J(`LowerArm_${sd}`);
    const w = J(`Hand_${sd}`);
    const rest = HitmanVisual.handAxes(sd);
    const palm = turn(`Hand_${sd}`, rest.palm).normalize();
    const thumb = turn(`Hand_${sd}`, rest.thumb).normalize();
    const mid = J(`Middle1_${sd}`);
    const along = mid.clone().sub(w).normalize();
    const pull = (p: THREE.Vector3, k: number): THREE.Vector3 => p.clone().lerp(w, k);
    const upper = limb(s, e, 0.0375, 0.0305, 0.0015);
    // (the shoulder's muscle: long, and drawn down into the arm, not a ball on the end of it)
    const down = e.clone().sub(s).normalize();
    const cap = limb(s.clone().addScaledVector(down, 0.004), s.clone().addScaledVector(down, 0.075), 0.04, 0.0355);
    const mus = e.clone().lerp(w, 0.24);
    const fore = limb(e, w, 0.0315, 0.0205);
    const belly = limb(e.clone().lerp(w, 0.06), mus.clone().lerp(w, 0.25), 0.033, 0.029);
    // The palm: flat, wider at the knuckles
    const pm = new THREE.Matrix4().makeBasis(thumb, along, thumb.clone().cross(along)).setPosition(w.clone().lerp(mid, 0.55));
    const flat = egg(pm, 0.034, 0.054, 0.0135);
    const digits = FINGERS.map((f, k) => {
      const p = [1, 2, 3].map((i) => pull(J(`${f}${i}_${sd}`), 0.05));
      const tip = p[2].clone().add(p[2].clone().sub(p[1]).setLength(k === 0 ? 0.024 : k === 4 ? 0.019 : 0.023));
      const r = [0.0098, 0.0082, 0.0084, 0.008, 0.0071][k];
      const parts = [limb(p[0], p[1], r * 1.04, r * 0.96), limb(p[1], p[2], r * 0.96, r * 0.88), limb(p[2], tip, r * 0.88, r * 0.66)];
      // (from the wrist out to it, under the skin of the back of the hand)
      const root = limb(w.clone().lerp(p[0], k === 0 ? 0.35 : 0.5), p[0], k === 0 ? 0.0115 : 0.0085, r * 1.04);
      return { p, tip, r, parts, root, name: `${f}` };
    });
    const armLine = (x: number, y: number, z: number): number => {
      const dx = w.x - e.x, dy = w.y - e.y, dz = w.z - e.z;
      return ((x - e.x) * dx + (y - e.y) * dy + (z - e.z) * dz) / (dx * dx + dy * dy + dz * dz);
    };
    const shaft: Field = (x, y, z) => smin(smin(upper(x, y, z), cap(x, y, z), 0.03), smin(fore(x, y, z), belly(x, y, z), 0.02), 0.02);
    const handF: Field = (x, y, z) => {
      let d = smin(smin(fore(x, y, z), belly(x, y, z), 0.02), flat(x, y, z), 0.028);
      let fingers = 1;
      for (const g of digits) {
        d = smin(d, g.root(x, y, z), 0.012);
        let one = 1;
        for (const q of g.parts) one = Math.min(one, q(x, y, z));
        fingers = Math.min(fingers, one);
      }
      return smin(d, fingers, 0.007);
    };
    return { sd, s, e, w, palm, thumb, along, upper, shaft, handF, digits, armLine };
  });

  const legs = (['L', 'R'] as const).map((sd) => {
    const hip = J(`UpperLeg_${sd}`);
    const knee = J(`LowerLeg_${sd}`);
    const ankle = J(`Foot_${sd}`);
    const out = Math.sign(hip.x);
    const thigh = limb(hip.clone().add(V(out * 0.002, -0.004, 0.02)), knee.clone().add(V(0, 0.004, 0.03)), 0.084, 0.052, 0.004);
    const cap = egg(new THREE.Matrix4().setPosition(knee.clone().add(V(0, 0.006, 0.0))), 0.048, 0.05, 0.05);
    const shin = limb(knee.clone().add(V(0, -0.02, 0.012)), ankle.clone().add(V(0, 0.01, 0.004)), 0.045, 0.0285);
    const calf = limb(knee.clone().lerp(ankle, 0.14).add(V(0, 0, 0.026)), knee.clone().lerp(ankle, 0.48).add(V(0, 0, 0.018)), 0.042, 0.034);
    const heel = egg(new THREE.Matrix4().setPosition(ankle.clone().add(V(0, -0.048, 0.026))), 0.027, 0.03, 0.032);
    const arch = limb(ankle.clone().add(V(0, -0.016, -0.012)), ankle.clone().add(V(0, -0.062, -0.115)), 0.028, 0.017);
    const ball = egg(new THREE.Matrix4().setPosition(ankle.clone().add(V(0, -0.062, -0.112))), 0.041, 0.015, 0.038);
    const toes = [0, 1, 2, 3, 4].map((i) => {
      const x = -out * (0.028 - i * 0.0142);
      const l = [0.182, 0.18, 0.172, 0.161, 0.148][i];
      return limb(ankle.clone().add(V(x, -0.064, -0.125)), ankle.clone().add(V(x, -0.067, -l)), 0.0105 - i * 0.0008, (i === 0 ? 0.0105 : 0.0078) - i * 0.0003);
    });
    const field: Field = (x, y, z) => {
      let d = smin(thigh(x, y, z), cap(x, y, z), 0.035);
      d = smin(d, smin(shin(x, y, z), calf(x, y, z), 0.03), 0.045);
      if (y < ankle.y + 0.1) {
        d = smin(d, heel(x, y, z), 0.03);
        d = smin(d, smin(arch(x, y, z), ball(x, y, z), 0.025), 0.03);
        let t = 1;
        for (const g of toes) t = Math.min(t, g(x, y, z));
        d = smin(d, t, 0.008);
      }
      return d;
    };
    return { sd, hip, knee, ankle, field };
  });

  const trunk: Field = (x, y, z) => {
    const q = stood(x, y, z);
    return standing(q[0], q[1], q[2]);
  };
  const legsF: Field = (x, y, z) => smin(legs[0].field(x, y, z), legs[1].field(x, y, z), 0.012);
  /** All of her but the arms: sat, and what she's sat on pressing up into her. */
  const core: Field = (x, y, z) => {
    const l = legsF(x, y, z);
    const t = y > 0.36 ? trunk(x, y, z) : 1;
    let d = smin(t, l, 0.05);
    if (!upright) d = smax(d, SEAT - 0.7 * ramp(-0.17, -0.36, z) - y, 0.035);
    return d;
  };
  const armAt = (x: number, y: number, z: number, d: number): number => {
    for (const a of arms) {
      const da = a.shaft(x, y, z);
      if (da > 0.12) continue;
      // Melted into the shoulder, not into her side
      const off = Math.hypot(x - a.s.x, y - a.s.y, z - a.s.z);
      // (over the top of it, more than under the arm)
      const over = ramp(a.s.y - 0.05, a.s.y + 0.02, y);
      d = smin(d, da, 0.03 + 0.045 * over - (0.024 + 0.045 * over) * ramp(0.05, 0.14, off));
    }
    return d;
  };
  const all: Field = (x, y, z) => armAt(x, y, z, core(x, y, z));

  // ---- Its mesh, and which bones carry each point of it
  const pos: number[] = [];
  const nor: number[] = [];
  const std: number[] = [];
  const nail: number[] = [];
  const SI: number[] = [];
  const SW: number[] = [];
  const idx: number[] = [];
  const w = new Map<string, number>();
  const put = (n: string, k: number): void => {
    if (k > 1e-3) w.set(n, (w.get(n) ?? 0) + k);
  };
  const flush = (): void => {
    const top = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = top.reduce((s, e) => s + e[1], 0) || 1;
    for (let k = 0; k < 4; k++) {
      SI.push(top[k] ? index.get(top[k][0])! : 0);
      SW.push(top[k] ? top[k][1] / sum : 0);
    }
    w.clear();
  };
  const weigh = (x: number, y: number, z: number): void => {
    let left = 1;
    const c = core(x, y, z);
    for (const a of arms) {
      // (over the top of the shoulder the two share it; under the arm her side stays where it is)
      const over = ramp(a.s.y - 0.045, a.s.y + 0.025, y);
      const k = ramp(0.008 + 0.024 * over, -0.016 - 0.02 * over, a.shaft(x, y, z) - c) * left;
      if (k <= 0) continue;
      left -= k;
      const t = a.armLine(x, y, z);
      const fore = ramp(-0.13, 0.13, t);
      const hand = ramp(0.93, 1.05, t);
      put(`UpperArm_${a.sd}`, k * (1 - fore));
      put(`LowerArm_${a.sd}`, k * fore * (1 - hand));
      put(`Hand_${a.sd}`, k * hand);
    }
    if (left <= 1e-3) return;
    const t = y > 0.36 ? trunk(x, y, z) : 1;
    const l = legs[x < 0 === legs[0].hip.x < 0 ? 0 : 1];
    const k = ramp(0.03, -0.03, legsF(x, y, z) - t) * left;
    if (k > 0) {
      const shin = ramp(l.knee.y + 0.035, l.knee.y - 0.045, y);
      const foot = ramp(l.ankle.y + 0.025, l.ankle.y - 0.02, y);
      put(`UpperLeg_${l.sd}`, k * (1 - shin));
      put(`LowerLeg_${l.sd}`, k * shin * (1 - foot));
      put(`Foot_${l.sd}`, k * shin * foot);
    }
    const e = inv[1].elements;
    const s = shares(e[1] * x + e[5] * y + e[9] * z + e[13]);
    SPINE.forEach((n, i) => put(n, s[i] * (left - k)));
  };
  const add = (sk: ReturnType<typeof skinOf>, keep: (x: number, y: number, z: number) => boolean, hand: (typeof arms)[number] | null): void => {
    const n = sk.pos.length / 3;
    const to = new Int32Array(n).fill(-1);
    const ok = new Uint8Array(n);
    for (let i = 0; i < n; i++) ok[i] = keep(sk.pos[i * 3], sk.pos[i * 3 + 1], sk.pos[i * 3 + 2]) ? 1 : 0;
    const vert = (i: number): number => {
      if (to[i] >= 0) return to[i];
      const x = sk.pos[i * 3], y = sk.pos[i * 3 + 1], z = sk.pos[i * 3 + 2];
      const nx = sk.nor[i * 3], ny = sk.nor[i * 3 + 1], nz = sk.nor[i * 3 + 2];
      to[i] = pos.length / 3;
      pos.push(x, y, z);
      nor.push(nx, ny, nz);
      let paint = 0;
      if (hand) {
        // By the finger it's nearest, and how far along that
        let best = 1;
        let who = -1;
        let part = 0;
        hand.digits.forEach((g, gi) => g.parts.forEach((q, pi) => {
          const d = q(x, y, z);
          if (d < best) {
            best = d;
            who = gi;
            part = pi;
          }
        }));
        const g = hand.digits[Math.max(0, who)];
        const onFinger = ramp(0.007, 0.0005, best);
        const joints = [...g.p, g.tip];
        const T = (i0: number): number => {
          const d = joints[i0 + 1].clone().sub(joints[i0]);
          return V(x, y, z).sub(joints[i0]).dot(d) / d.lengthSq();
        };
        const t = T(part);
        const lo = part === 0 ? 1 : 0.5 + 0.5 * ramp(-0.25, 0.25, t);
        const nm = (i0: number): string => `${g.name}${i0 + 1}_${hand.sd}`;
        put(nm(part), onFinger * lo);
        if (part > 0) put(nm(part - 1), onFinger * (1 - lo));
        const h2 = ramp(0.93, 1.05, hand.armLine(x, y, z));
        put(`Hand_${hand.sd}`, (1 - onFinger) * h2);
        put(`LowerArm_${hand.sd}`, (1 - onFinger) * (1 - h2));
        // The nail: on the back of the last joint
        const ax = joints[3].clone().sub(joints[2]).normalize();
        const back = hand.palm.clone().negate();
        if (who === 0) back.lerp(hand.thumb, 0.75);
        back.addScaledVector(ax, -back.dot(ax)).normalize();
        const facing = back.x * nx + back.y * ny + back.z * nz;
        if (part === 2 && best < 0.003) paint = ramp(0.35, 0.6, facing) * ramp(0.12, 0.35, t);
      } else weigh(x, y, z);
      flush();
      const q = stood(x, y, z);
      // (her arms are nowhere near the cloth, wherever they'd come out stood up)
      const c = core(x, y, z);
      const arm = Math.max(...arms.map((a) => ramp(0.012, -0.012, a.shaft(x, y, z) - c)), hand ? 1 : 0);
      std.push(q[0] + Math.sign(x) * 3 * arm, q[1], q[2]);
      nail.push(paint);
      return to[i];
    };
    for (let i = 0; i < sk.idx.length; i += 3) {
      const [a, b, c] = [sk.idx[i], sk.idx[i + 1], sk.idx[i + 2]];
      if (ok[a] && ok[b] && ok[c]) idx.push(vert(a), vert(b), vert(c));
    }
  };
  const neckTop = sat(V(0, 1.545, 0.01)).y;
  const wristPast = (x: number, y: number, z: number): number => Math.max(...arms.map((a) => (a.shaft(x, y, z) < 0.03 && Math.hypot(x - a.w.x, y - a.w.y, z - a.w.z) < 0.16 ? a.armLine(x, y, z) : 0)));
  const far = arms.reduce((m, a) => Math.min(m, a.w.z), 0);
  const wide = arms.reduce((m, a) => Math.max(m, Math.abs(a.e.x), Math.abs(a.w.x)), 0.24) + 0.06;
  add(
    skinOf(all, new THREE.Box3(V(-wide, 0.01, Math.min(far - 0.05, legs[0].ankle.z - 0.22)), V(wide, neckTop, 0.2)), 0.0098),
    (x, y, z) => wristPast(x, y, z) < 0.9,
    null
  );
  for (const a of arms) {
    const b = new THREE.Box3().setFromPoints([a.w, ...a.digits.flatMap((g) => [...g.p, g.tip]), a.w.clone().lerp(a.e, 0.24)]).expandByScalar(0.03);
    add(skinOf(a.handF, b, 0.0034), (x, y, z) => a.armLine(x, y, z) > 0.84, a);
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  body.setAttribute('aStood', new THREE.Float32BufferAttribute(std, 3));
  body.setAttribute('aNail', new THREE.Float32BufferAttribute(nail, 1));
  body.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  body.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  body.setIndex(idx);

  // ---- The strings: laid on her skin, so they lie where it goes
  const tp: number[] = [];
  const tn: number[] = [];
  const ti: number[] = [];
  SI.length = SW.length = 0;
  const string = (pts: THREE.Vector3[], r: number, closed = false): void => {
    const curve = new THREE.CatmullRomCurve3(pts, closed);
    const n = Math.max(8, pts.length * 4);
    const g = new THREE.TubeGeometry(curve, n, r, 6, closed);
    const base = tp.length / 3;
    const gp = g.attributes.position;
    const gn = g.attributes.normal;
    for (let i = 0; i < gp.count; i++) {
      const c = curve.getPointAt(Math.min(1, Math.floor(i / 7) / n));
      tp.push(gp.getX(i), gp.getY(i), gp.getZ(i));
      tn.push(gn.getX(i), gn.getY(i), gn.getZ(i));
      weigh(c.x, c.y, c.z);
      flush();
    }
    for (const i of g.index!.array) ti.push(base + i);
  };
  /** Out from `from` toward `to` (stood up), to her skin and `lift` over it. */
  const onSkin = (from: THREE.Vector3, to: THREE.Vector3, lift: number): THREE.Vector3 => {
    const a = sat(from);
    const d = sat(to).sub(a).normalize();
    let far2 = 0.24;
    // (in from outside, so a dip doesn't stop it short)
    for (let k = 0; k < 60; k++) {
      const p = a.clone().addScaledVector(d, far2);
      const v = core(p.x, p.y, p.z);
      if (v < lift) break;
      far2 -= Math.max(0.001, (v - lift) * 0.7);
    }
    return a.addScaledVector(d, far2);
  };
  const ring = (y: number, from: number, to: number, n: number, dip = 0): THREE.Vector3[] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = from + ((to - from) * i) / n;
      const yy = y + dip * Math.cos(a);
      return onSkin(V(0, yy, 0.005), V(Math.sin(a), yy, 0.005 + Math.cos(a)), 0.0012);
    });
  // Round the ribs (a: 0 is her back, ±PI her front)
  string(ring(1.216, -2.62, 2.62, 34, 0.004), 0.0026);
  for (const s of [-1, 1]) {
    // From the top of each cup up over the shoulder to the back of the neck
    const strap = [V(0.063, 1.345, -1), V(0.058, 1.375, -1), V(0.052, 1.4, -1)].map((p) => onSkin(V(s * p.x, p.y, 0.01), V(s * p.x, p.y, -1), 0.0012));
    for (const [x, y, z] of [[0.05, 1.45, -0.012], [0.047, 1.466, 0.02], [0.028, 1.472, 0.05], [0.002, 1.472, 0.06]]) strap.push(onSkin(V(0, y - 0.03, 0.012), V(s * x * 4, y - 0.03 + (y - 1.41) * 2.4, 0.012 + (z - 0.012) * 4), 0.0012));
    string(strap, 0.0024);
    // Each hip's tie: two strings round from the front and the back, a bow, its ends hanging
    const knot = onSkin(V(0, 0.935, 0.005), V(s, 0.935, 0.005), 0.003);
    const outw = V(s, 0, 0);
    for (const k of [-1, 1]) {
      const loop = [knot.clone(), knot.clone().add(V(0, 0.016, k * 0.02)).addScaledVector(outw, 0.006), knot.clone().add(V(0, 0.004, k * 0.036)).addScaledVector(outw, 0.008), knot.clone().add(V(0, -0.008, k * 0.02)).addScaledVector(outw, 0.006), knot.clone()];
      string(loop, 0.002);
      string([knot.clone(), knot.clone().add(V(0, -0.022, k * 0.012)).addScaledVector(outw, 0.005), knot.clone().add(V(0, -0.052, k * 0.02)).addScaledVector(outw, 0.004)], 0.002);
    }
  }
  string(ring(0.937, 0, Math.PI * 2, 44).slice(0, 44), 0.0028, true);
  const ties = new THREE.BufferGeometry();
  ties.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
  ties.setAttribute('normal', new THREE.Float32BufferAttribute(tn, 3));
  ties.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  ties.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  ties.setIndex(ti);
  return { body, ties, inverses };
}

/** Skin, with the swimwear painted on where it lies (and stood off the skin by its own thickness). */
function bodyMat(L: ReceptionistLook): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ name: 'RC_Skin', color: L.skin, roughness: 0.5 });
  const U = { uSuit: { value: new THREE.Color(L.bikini) }, uTrim: { value: new THREE.Color(L.trim) }, uNail: { value: new THREE.Color(L.nails) } };
  const suit = /* glsl */ `
float segD(vec2 p, vec2 a, vec2 b) { vec2 q = p - a; vec2 s = b - a; return length(q - s * clamp(dot(q, s) / dot(s, s), 0.0, 1.0)); }
float triD(vec2 p, vec2 a, vec2 b, vec2 c) {
  float d = min(segD(p, a, b), min(segD(p, b, c), segD(p, c, a)));
  vec2 e0 = b - a, e1 = c - b, e2 = a - c;
  float s0 = e0.x * (p.y - a.y) - e0.y * (p.x - a.x);
  float s1 = e1.x * (p.y - b.y) - e1.y * (p.x - b.x);
  float s2 = e2.x * (p.y - c.y) - e2.y * (p.x - c.x);
  return (s0 > 0.0 && s1 > 0.0 && s2 > 0.0) || (s0 < 0.0 && s1 < 0.0 && s2 < 0.0) ? -d : d;
}
// How far off the edge of the cloth (below zero: under it). q: her stood up, facing -z.
float suitD(vec3 q) {
  float x = abs(q.x);
  float top = q.z < -0.01 ? triD(vec2(x + max(0.0, -0.045 - q.z) * -0.12, q.y), vec2(0.062, 1.338), vec2(0.014, 1.224), vec2(0.122, 1.222)) - 0.012 : 1.0;
  float up = q.y - (0.937 - 0.012 * smoothstep(0.0, -0.1, q.z));
  float low = q.z < 0.0
    ? x * 0.72 - q.z - 0.128 - (q.y - 0.9) * 0.25
    : (0.937 - q.y) - (0.205 - x) * 1.05;
  return min(top, max(up, low * 0.8));
}`;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec3 aStood;\nattribute float aNail;\nvarying vec3 vStood;\nvarying float vNail;${suit}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStood = aStood;\nvNail = aNail;\ntransformed += objectNormal * 0.0022 * smoothstep(0.004, -0.006, suitD(aStood));');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vStood;\nvarying float vNail;\nuniform vec3 uSuit;\nuniform vec3 uTrim;\nuniform vec3 uNail;\nfloat clothK = 0.0;\nfloat nailK = 0.0;${suit}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float d = suitD(vStood);
  float aa = max(fwidth(d), 0.0004);
  clothK = 1.0 - smoothstep(-aa, aa, d);
  // Warmer where skin folds and at the knees and knuckles; its shadow just off the edge of the cloth
  float mottle = sin(vStood.x * 61.0) * sin(vStood.y * 47.0) * sin(vStood.z * 53.0);
  vec3 skinC = diffuseColor.rgb * (1.0 + 0.025 * mottle);
  skinC *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.007, d));
  float hem = smoothstep(-0.0062 - aa, -0.0062 + aa, d);
  float weave = 0.95 + 0.05 * sin(vStood.x * 2600.0) * sin(vStood.y * 2600.0);
  vec3 cloth = mix(uSuit * weave, uTrim, hem);
  cloth *= 1.0 - 0.35 * smoothstep(0.0012, 0.0, abs(d + 0.0068));
  nailK = smoothstep(0.35, 0.6, vNail);
  skinC = mix(skinC, uNail, nailK);
  diffuseColor.rgb = mix(skinC, cloth, clothK);
}`
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.18, nailK), 0.62, clothK);')
      .replace(
        '#include <opaque_fragment>',
        `{
  // Light through the skin at its edges
  float rim = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
  outgoingLight += diffuseColor.rgb * vec3(1.0, 0.45, 0.3) * rim * 0.16 * (1.0 - clothK);
}
#include <opaque_fragment>`
      );
  };
  m.customProgramCacheKey = () => 'reception-skin';
  return m;
}

// ------------------------------------------------------------------ the face

/** Where a point of the model's face goes to be hers. */
function shapeFace(p: THREE.Vector3): THREE.Vector3 {
  const g = (d: number, s: number): number => Math.exp(-((d / s) ** 2));
  const front = ramp(-0.01, -0.06, p.z);
  const ax = Math.abs(p.x);
  const sx = Math.sign(p.x);
  // The mouth: a little smaller across and a good deal fuller
  const cy = 1.534;
  const m = g(p.y - cy, 0.026) * g(p.x, 0.045) * front;
  p.y += (p.y - cy) * 0.22 * m;
  p.x *= 1 - 0.07 * m;
  p.z -= 0.0035 * m * g(p.y - cy, 0.014);
  p.y += 0.004 * g(p.y - cy, 0.03) * front;
  // The jaw drawn in to a small chin, the brow bone and the nose taken down
  const jaw = ramp(1.605, 1.505, p.y) * ramp(1.44, 1.49, p.y);
  p.x *= 1 - (0.13 + 0.1 * front) * jaw;
  p.z += 0.004 * jaw * front;
  p.z += 0.0045 * g(p.y - 1.655, 0.014) * front * ramp(0.06, 0.03, ax);
  // (shorter, turned up a touch, the bridge of it lower and its sides eased out into the cheeks)
  const nose = g(p.y - 1.592, 0.03) * g(ax, 0.026) * ramp(-0.05, -0.085, p.z);
  p.z += 0.0085 * nose;
  p.y += 0.0105 * nose * ramp(1.63, 1.585, p.y);
  p.x *= 1 + 0.16 * nose * ramp(1.6, 1.63, p.y);
  p.z += 0.003 * g(p.y - 1.628, 0.013) * g(ax, 0.012) * front;
  p.z -= 0.0105 * g(ax - 0.0185, 0.0095) * g(p.y - 1.594, 0.026) * front;
  // Cheekbones
  const cheek = Math.exp(-(((ax - 0.05) / 0.018) ** 2 + ((p.y - 1.598) / 0.018) ** 2)) * front;
  p.x += sx * 0.003 * cheek;
  p.z -= 0.0035 * cheek;
  // The whole of it a little narrower; the neck slim
  p.x *= 0.955;
  const line = 1.482 + THREE.MathUtils.clamp((p.z + 0.05) / 0.13, 0, 1) * 0.07;
  const neck = ramp(line + 0.004, line - 0.03, p.y);
  const r = Math.hypot(p.x, p.z - 0.01);
  if (neck > 0 && r > 0.001) {
    const want = Math.min(r, 0.036);
    const k = 1 + (want / r - 1) * neck;
    p.x *= k;
    p.z = 0.01 + (p.z - 0.01) * k;
  }
  return p;
}

const faceGeos = new Map<string, THREE.BufferGeometry>();
function faceOf(src: THREE.BufferGeometry, name: string): THREE.BufferGeometry {
  let g = faceGeos.get(name);
  if (g) return g;
  g = src.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const brow = name.endsWith('_5');
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    if (brow) {
      // Thin, and arched
      const ax = Math.abs(p.x);
      const mid = 1.6605 - 0.004 * ramp(0.045, 0.065, ax);
      p.y = mid + (p.y - mid) * 0.34 + 0.0055 * Math.exp(-(((ax - 0.045) / 0.014) ** 2)) + 0.002;
    }
    shapeFace(p);
    if (brow) p.z -= 0.0012;
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  // Its normals over again, shared across the seams
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number): string => `${Math.round(pos.getX(i) * 2e4)},${Math.round(pos.getY(i) * 2e4)},${Math.round(pos.getZ(i) * 2e4)}`;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ix = g.index!.array;
  for (let i = 0; i < ix.length; i += 3) {
    a.fromBufferAttribute(pos, ix[i]);
    b.fromBufferAttribute(pos, ix[i + 1]).sub(a);
    c.fromBufferAttribute(pos, ix[i + 2]).sub(a);
    b.cross(c);
    for (let k = 0; k < 3; k++) {
      const s = key(ix[i + k]);
      const v = sum.get(s);
      if (v) v.add(b);
      else sum.set(s, b.clone());
    }
  }
  const nor = (g.attributes.normal as THREE.BufferAttribute).clone();
  for (let i = 0; i < pos.count; i++) {
    const v = sum.get(key(i));
    if (v && v.lengthSq() > 0) nor.setXYZ(i, ...(v.clone().normalize().toArray() as [number, number, number]));
  }
  g.setAttribute('normal', nor);
  if (name.endsWith('_1')) {
    // Her neck's the body's, up inside the jaw: the model's own goes
    const keep: number[] = [];
    for (let i = 0; i < ix.length; i += 3) if (Math.max(pos.getY(ix[i]), pos.getY(ix[i + 1]), pos.getY(ix[i + 2])) > 1.468) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    g.setIndex(keep);
  }
  faceGeos.set(name, g);
  return g;
}

/** One of her eyes: the ball with its iris painted, the lids it opens and shuts, lashes and a line round it. */
function eye(side: number, L: ReceptionistLook): { root: THREE.Group; lid: THREE.Group; ball: THREE.Group } {
  const root = new THREE.Group();
  root.position.set(side * 0.0312, 1.632, -0.0718);
  root.rotation.set(0, -side * 0.2, side * 0.06);
  root.scale.setScalar(1.08);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3efeb';
  g.fillRect(0, 0, 256, 256);
  const ir = new THREE.Color(L.iris);
  const css = (k: number): string => `#${ir.clone().multiplyScalar(k).getHexString()}`;
  const rg = g.createRadialGradient(128, 128, 8, 128, 128, 52);
  rg.addColorStop(0, css(1.5));
  rg.addColorStop(0.65, css(1));
  rg.addColorStop(1, css(0.25));
  g.fillStyle = rg;
  g.beginPath();
  g.arc(128, 128, 52, 0, 7);
  g.fill();
  for (let i = 0; i < 70; i++) {
    const a = (i / 70) * 6.283;
    g.strokeStyle = i % 2 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.18)';
    g.beginPath();
    g.moveTo(128 + Math.cos(a) * 22, 128 + Math.sin(a) * 22);
    g.lineTo(128 + Math.cos(a) * 46, 128 + Math.sin(a) * 46);
    g.stroke();
  }
  g.fillStyle = '#060404';
  g.beginPath();
  g.arc(128, 128, 21, 0, 7);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath();
  g.arc(112, 110, 8, 0, 7);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const ball = new THREE.Group();
  const geo = new THREE.SphereGeometry(0.0125, 28, 18);
  // (looked at straight on: the picture laid over the front of it)
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const gp = geo.attributes.position;
  for (let i = 0; i < gp.count; i++) uv.setXY(i, 0.5 - gp.getX(i) / 0.0265, 0.5 + gp.getY(i) / 0.0265);
  const b = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, roughness: 0.15 }));
  ball.add(b);
  ball.scale.set(1.12, 1, 0.72);
  root.add(ball);
  // The upper lid: a shell over the top of it that turns down to blink; shadow on it
  const lidC = new THREE.Color(L.skin).lerp(new THREE.Color(0x6a3a34), 0.38);
  const lidM = new THREE.MeshStandardMaterial({ color: lidC, roughness: 0.5, side: THREE.DoubleSide });
  const lid = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.0134, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), lidM);
  lid.add(shell);
  const black = new THREE.MeshStandardMaterial({ color: 0x120b0a, roughness: 0.6, side: THREE.DoubleSide });
  // Along its edge: the line, and the lashes off it, longer to the outside
  const rim: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = -1.42 + (2.84 * i) / 14;
    rim.push(V(Math.sin(a) * 0.0137, 0, -Math.cos(a) * 0.0137));
  }
  lid.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim), 24, 0.00065, 5), black));
  const lp: number[] = [];
  for (let i = 0; i < 26; i++) {
    const a = -1.3 + (2.6 * i) / 25;
    const o = Math.sin(a) * side;
    const len = 0.0034 + 0.003 * ramp(-0.4, 1, o);
    const root2 = V(Math.sin(a) * 0.0138, 0, -Math.cos(a) * 0.0138);
    const dir = V(Math.sin(a) * 0.75 + side * 0.35, 0.55, -Math.cos(a) * 0.8).normalize();
    const w = V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(0.00038);
    const tip = root2.clone().addScaledVector(dir, len).add(V(0, len * 0.35, 0));
    lp.push(...root2.clone().add(w).toArray(), ...root2.clone().sub(w).toArray(), ...tip.toArray());
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
  lg.computeVertexNormals();
  lid.add(new THREE.Mesh(lg, black));
  // (turned within the eye's own flattened shape, so it slides over the ball)
  const socket = new THREE.Group();
  socket.scale.set(1.12, 1, 0.74);
  socket.add(lid);
  root.add(socket);
  // The lower lid, still
  const low = new THREE.Mesh(new THREE.SphereGeometry(0.0132, 24, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new THREE.MeshStandardMaterial({ color: new THREE.Color(L.skin).multiplyScalar(0.92), roughness: 0.5 }));
  low.rotation.x = -0.42;
  socket.add(low);
  return { root, lid, ball };
}

// ------------------------------------------------------------------- the hair

const SKULL = V(0, 1.648, 0.012);
const SKULL_R = V(0.083, 0.104, 0.1);

function hairMat(L: ReceptionistLook, sway: { value: THREE.Vector3 }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ name: 'RC_Hair', color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide });
  const U = { uDark: { value: new THREE.Color(L.hair) }, uLight: { value: new THREE.Color(L.hairLight) }, uSway: sway };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += uSway * pow(smoothstep(1.62, 1.18, position.y), 1.4) * (0.8 + 0.4 * fract(aLock.z * 7.3));')
      .replace('#include <common>', '#include <common>\nuniform vec3 uSway;\nattribute vec3 aLock;\nattribute vec3 aAlong;\nvarying vec3 vLock;\nvarying vec3 vAlong;')
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\nvLock = aLock;\nvec3 alongH = aAlong;\n#ifdef USE_SKINNING\nalongH = (skinMatrix * vec4(aAlong, 0.0)).xyz;\n#endif\nvAlong = normalMatrix * alongH;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLock;\nvarying vec3 vAlong;\nuniform vec3 uDark;\nuniform vec3 uLight;\nfloat hH(float n) { return fract(sin(n * 12.9898) * 43758.5453); }\nfloat hN(float x) { float i = floor(x); float f = fract(x); return mix(hH(i), hH(i + 1.0), f * f * (3.0 - 2.0 * f)); }\nfloat strandH = 0.0;')
      .replace(
        '#include <color_fragment>',
        `// vLock: across the lock, along it, which lock
float a = vLock.x * 34.0 + vLock.z * 91.0 + sin(vLock.y * 5.0 + vLock.z * 40.0) * 0.8;
strandH = hN(a) * 0.6 + hN(a * 2.7 + 11.0) * 0.4;
float tone = 0.18 + 0.42 * hH(vLock.z * 77.0) + 0.45 * (strandH - 0.5) + 0.3 * smoothstep(0.35, 1.0, vLock.y);
diffuseColor.rgb = mix(uDark, uLight, clamp(tone, 0.0, 1.0)) * (0.78 + 0.22 * smoothstep(0.0, 0.18, vLock.y));
diffuseColor.rgb *= 0.72 + 0.4 * strandH;`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  // Hair shines in bands across it, whichever way the light's a little over her
  vec3 T = normalize(vAlong + normal * (strandH - 0.5) * 0.35);
  vec3 H = normalize(normalize(vViewPosition) + normalize((viewMatrix * vec4(0.25, 1.0, 0.45, 0.0)).xyz));
  float th = dot(T, H);
  float s = pow(max(0.0, 1.0 - th * th), 40.0);
  float s2 = pow(max(0.0, 1.0 - (th + 0.18) * (th + 0.18)), 14.0);
  outgoingLight += uLight * (s * 0.2 + s2 * 0.09) * (0.5 + strandH);
}
#include <opaque_fragment>`
      );
  };
  m.customProgramCacheKey = () => 'reception-hair';
  return m;
}

/** Her hair, in the head's rest space, skinned to the head and (the ends of it) her chest. */
function hairGeometry(L: ReceptionistLook, bones: THREE.Bone[]): THREE.BufferGeometry {
  let seed = L.style === 'waves' ? 11 : 29;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pos: number[] = [], nor: number[] = [], lock: number[] = [], along: number[] = [], SI: number[] = [], SW: number[] = [], idx: number[] = [];
  const head = bones.findIndex((b) => b.name === 'Head');
  const chest = bones.findIndex((b) => b.name === 'UpperChest');
  const long = L.style === 'waves';
  const weight = (y: number): void => {
    const k = long ? 0.75 * ramp(1.5, 1.34, y) : 0;
    SI.push(head, chest, 0, 0);
    SW.push(1 - k, k, 0, 0);
  };
  /** On the skull, `out` over it: `up` from the crown (0) down (PI/2 at its widest), `az` round it (0 her right side, PI/2 the back, -PI/2 the face). */
  const skull = (up: number, az: number, out: number, s: number): THREE.Vector3 =>
    V(s * Math.cos(az) * Math.sin(up) * (SKULL_R.x + out), Math.cos(up) * (SKULL_R.y + out), Math.sin(az) * Math.sin(up) * (SKULL_R.z + out)).add(SKULL);
  /** How far down from the crown her hair starts, `az` round her head. */
  const hairline = (az: number): number => {
    let lo = 0.3;
    let hi = 2.5;
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      const p = skull(mid, az, 0, 1);
      const line = 1.702 - 0.022 * ramp(0.025, 0.066, Math.abs(p.x)) - 0.165 * ramp(-0.052, 0.04, p.z);
      if (p.y > line) lo = mid;
      else hi = mid;
    }
    return lo;
  };
  let n = 0;
  const lay = (pts: THREE.Vector3[], wide: number, thick: number, taper = 0.25): void => {
    const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const N = 26;
    const R = 8;
    const base = pos.length / 3;
    const id = ++n + rnd() * 0.5;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const p = c.getPointAt(u);
      const t = c.getTangentAt(u);
      // Flat to the head: across is square to both the way it runs and the way out
      const o = p.clone().sub(V(SKULL.x, Math.min(p.y, SKULL.y), SKULL.z)).normalize();
      const across = new THREE.Vector3().crossVectors(t, o).normalize();
      o.crossVectors(across, t).normalize();
      const w = wide * (0.55 + 0.45 * ramp(0, 0.18, u)) * (1 - (1 - taper) * ramp(0.62, 1, u) ** 1.5);
      const h = thick * (0.4 + 0.6 * ramp(0, 0.15, u)) * (1 - 0.7 * ramp(0.6, 1, u));
      for (let k = 0; k <= R; k++) {
        const a = (k / R) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const q = p.clone().addScaledVector(across, ca * w).addScaledVector(o, sa * h);
        const m = across.clone().multiplyScalar(ca / w).addScaledVector(o, sa / h).normalize();
        pos.push(q.x, q.y, q.z);
        nor.push(m.x, m.y, m.z);
        lock.push((k <= R / 2 ? k : R - k) / (R / 2), u, id);
        along.push(t.x, t.y, t.z);
        weight(q.y);
        if (i < N && k < R) {
          const v = base + i * (R + 1) + k;
          idx.push(v, v + 1, v + R + 1, v + 1, v + R + 2, v + R + 1);
        }
      }
    }
  };
  // The scalp under it, down to the hairline
  {
    const base = pos.length / 3;
    const A = 72;
    const D = 14;
    for (let i = 0; i <= A; i++) {
      const az = (i / A) * Math.PI * 2;
      const end = hairline(az);
      for (let k = 0; k <= D; k++) {
        const p = skull((end * k) / D, az, 0.0035 * (1 - (k / D) ** 6), 1);
        const m = p.clone().sub(SKULL).divide(SKULL_R).divide(SKULL_R).normalize();
        pos.push(p.x, p.y, p.z);
        nor.push(m.x, m.y, m.z);
        lock.push(long ? k * 0.1 : az * 2.2, 0.3, 0.3);
        along.push(0, -m.z, m.y);
        weight(1.6);
        if (i < A && k < D) {
          const v = base + i * (D + 1) + k;
          idx.push(v, v + D + 1, v + 1, v + 1, v + D + 1, v + D + 2);
        }
      }
    }
  }
  if (long) {
    // Parted a little off the middle; down past the shoulders, in front of them and behind
    const part = 0.014;
    for (let layer = 0; layer < 3; layer++)
      for (const s of [-1, 1]) {
        const M = 15;
        for (let i = 0; i < M; i++) {
          const f = (i + rnd() * 0.5) / (M - 0.5);
          const az0 = -1.35 + 2.95 * f;
          const az1 = -0.42 + 2.0 * f;
          const out = 0.004 + (2 - layer) * 0.0055 + rnd() * 0.003;
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 5; k++) {
            const u = k / 5;
            const up = 0.12 + 1.42 * u;
            const p = skull(up, az0 + (az1 - az0) * ramp(0, 1, u), out + 0.012 * u, s);
            p.x += part * (1 - u);
            pts.push(p);
          }
          // Falling: the front ones over her chest, the rest down her back
          const front = f < 0.36;
          const from = pts[5];
          const end = front ? 1.23 + rnd() * 0.07 + layer * 0.03 : 1.2 + rnd() * 0.06 + layer * 0.035;
          const ph = rnd() * 0.9 + i * 0.35;
          const S = 9;
          for (let k = 1; k <= S; k++) {
            const u = k / S;
            const y = from.y + (end - from.y) * u;
            const wave = Math.sin(u * 11 + ph) * 0.009 * ramp(0.05, 0.4, u);
            let x: number, z: number;
            if (front) {
              x = THREE.MathUtils.lerp(from.x, s * (0.072 + 0.05 * (f / 0.36)), ramp(0, 0.8, u)) + s * wave;
              z = THREE.MathUtils.lerp(from.z, -0.088 - 0.012 * (2 - layer) * 0.5 + 0.02 * (f / 0.36), ramp(0.1, 0.75, u)) - Math.abs(wave) * 0.4;
              // (out over the bust)
              z -= 0.036 * ramp(1.36, 1.29, y);
            } else {
              const g2 = (f - 0.36) / 0.64;
              x = THREE.MathUtils.lerp(from.x, s * (0.135 - 0.125 * g2), ramp(0, 0.8, u)) + s * wave;
              z = THREE.MathUtils.lerp(from.z, 0.098 + 0.006 * (2 - layer), ramp(0, 0.45, u)) + wave * 0.5;
            }
            pts.push(V(x, y, z));
          }
          lay(pts, 0.0165 + rnd() * 0.006, 0.0062);
        }
      }
  } else {
    // Drawn back off the face all round to a tie high at the back, and down from it
    const tie = V(0, 1.722, 0.112);
    for (let layer = 0; layer < 2; layer++)
      for (const s of [-1, 1]) {
        const M = 15;
        for (let i = 0; i < M; i++) {
          const f = (i + 0.3 + rnd() * 0.4) / M;
          // Along the hairline: from the middle of the forehead round over the ear to the nape
          const az = -Math.PI / 2 + f * Math.PI;
          const h = skull(hairline(az) - 0.02 + layer * 0.0, az, 0.0005, s);
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 7; k++) {
            const u = k / 7;
            const p = h.clone().lerp(tie, u);
            // Out onto the skull
            const d = p.clone().sub(SKULL);
            const r = Math.sqrt((d.x / SKULL_R.x) ** 2 + (d.y / SKULL_R.y) ** 2 + (d.z / SKULL_R.z) ** 2);
            const lift = 1 + ramp(0, 0.25, u) * (0.028 + 0.03 * (1 - layer)) + 0.04 * Math.sin(u * Math.PI);
            p.copy(SKULL).addScaledVector(d, THREE.MathUtils.lerp(lift / r, 1, ramp(0.88, 1, u)));
            pts.push(p);
          }
          lay(pts, 0.0125 + rnd() * 0.004, 0.0042, 0.5);
        }
      }
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 * 3.2;
      const r = Math.sqrt((i + 0.5) / 26);
      const cx = Math.cos(a) * r;
      const cz = Math.sin(a) * r;
      const end = 1.3 + rnd() * 0.09;
      const ph = i * 0.12;
      const pts = [tie.clone().add(V(cx * 0.008, cz * 0.008, -0.004)), tie.clone().add(V(cx * 0.018, 0.016 + cz * 0.012, 0.03)), tie.clone().add(V(cx * 0.03, 0.0, 0.056 + cz * 0.012))];
      for (let k = 1; k <= 8; k++) {
        const u = k / 8;
        const wave = Math.sin(u * 7 + ph) * 0.013 * u;
        const full = 1 - 0.45 * ramp(0.55, 1, u);
        pts.push(V(cx * 0.034 * full + wave, 1.7 + (end - 1.7) * u, 0.172 - 0.028 * u + cz * 0.026 * full));
      }
      lay(pts, 0.013 + rnd() * 0.004, 0.0065, 0.2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aLock', new THREE.Float32BufferAttribute(lock, 3));
  g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
  g.setIndex(idx);
  return g;
}

/** A call-centre headset over it all: band, padded cups, the boom round to her mouth. */
function headsetFor(L: ReceptionistLook): THREE.Group {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: L.headset, roughness: 0.35 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.8 });
  const w = L.style === 'waves' ? 0.118 : 0.102;
  const arc: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = (Math.PI * i) / 16;
    arc.push(V(Math.cos(a) * w, 1.63 + Math.sin(a) * (L.style === 'waves' ? 0.144 : 0.136), 0.004));
  }
  const band = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), 40, 0.0055, 8), shell);
  band.scale.z = 2.1;
  band.position.z = -0.0044;
  g.add(band);
  for (const s of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.033, 0.014, 24), shell);
    cup.rotation.z = (-s * Math.PI) / 2;
    cup.position.set(s * (w + 0.001), 1.612, 0.004);
    const cushion = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.0095, 10, 24), pad);
    cushion.rotation.y = Math.PI / 2;
    cushion.position.set(s * (w - 0.011), 1.612, 0.004);
    g.add(cup, cushion);
  }
  const boom = new THREE.CatmullRomCurve3([V(-w, 1.6, -0.012), V(-w - 0.002, 1.575, -0.05), V(-0.082, 1.545, -0.088), V(-0.04, 1.527, -0.106)]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(boom, 24, 0.0023, 6), shell));
  const mic = new THREE.Mesh(new THREE.CapsuleGeometry(0.0062, 0.01, 4, 10), pad);
  mic.position.set(-0.036, 1.526, -0.107);
  mic.rotation.z = Math.PI / 2;
  g.add(mic);
  return g;
}

// ------------------------------------------------------------------------ her

/** What she's doing on her feet. */
export type StandAct = 'listen' | 'hip' | 'hair' | 'wave' | 'laugh' | 'lean' | 'push';

/** A pose with everything in it, so any one can turn into any other. */
type Held = Required<Pick<Pose, 'handR' | 'handL' | 'palmR' | 'thumbR' | 'palmL' | 'thumbL' | 'elbowR' | 'elbowL' | 'shift' | 'curl' | 'lean' | 'twist'>>;
const held = (o: Partial<Held>): Held => ({
  // (by default one hand on the desk, the other on her hip)
  handR: V(0.27, 0.87, -0.3), handL: V(-0.13, 1.0, -0.03), palmR: V(0, -1, 0), thumbR: V(-1, 0, -0.4), palmL: V(1, 0, 0.1), thumbL: V(0, 0.5, 0.86),
  elbowR: V(1.2, -0.6, 0.6), elbowL: V(1, -0.2, 0.5), shift: V(0, 0, 0), curl: 0.35, lean: 0, twist: 0, ...o
});

export class Receptionist {
  readonly e: Enemy;
  private h: HitmanVisual | null;
  private eyes: { root: THREE.Group; lid: THREE.Group; ball: THREE.Group }[] = [];
  private blink = 1 + Math.random() * 3;
  private smile = 0.4;
  /** On a call: seconds left of her talking (above 0) or listening (below). */
  private talk: number;
  private talking = false;
  /** Her body sat, and stood: one or the other's shown. */
  private low: THREE.Object3D[] = [];
  private high: THREE.Object3D[] = [];
  /** 0 on the chair … 1 on her feet. */
  private rise = 0;
  private held: Held | null = null;
  /** Seconds left of her hands going back to the keys. */
  private settling = 0;
  private seatAt = V(0, 0, 0);
  /** Her hair, swinging after her. */
  private sway = { value: V(0, 0, 0) };
  private lag = V(0, 0, 0);
  private lagV = V(0, 0, 0);

  constructor(private at: THREE.Vector3, private yaw: number, L: ReceptionistLook, private phase: number, private chair?: THREE.Object3D) {
    this.talk = 1 + phase;
    const e = (this.e = new Enemy(new THREE.Vector3(), 0, 900 + Math.floor(phase), { name: 'RECEPTION', civilian: true }));
    e.hideWeapon();
    e.setCalm();
    e.setSitting(true, true);
    e.restyleCrew({ cap: false });
    e.setHair(null);
    const h = (this.h = e.visual);
    if (h) {
      h.broadenShoulders(SHOULDERS, DROP);
      // Sat typing, dead still: what she's sculpted round
      e.pose = STILL();
      for (let i = 0; i < 3; i++) e.update(0.001);
      this.dress(h, L);
      if (this.chair) this.seatAt.copy(this.chair.position);
    }
    e.position.copy(at);
    e.yaw = yaw;
    e.root.rotation.y = yaw;
  }

  private dress(h: HitmanVisual, L: ReceptionistLook): void {
    const src = h.model.getObjectByName('HitmanBody_1') as THREE.SkinnedMesh;
    const bones = src.skeleton.bones;
    made ??= sculptBody(h, bones);
    const skinned = (geo: THREE.BufferGeometry, mat: THREE.Material, skeleton: THREE.Skeleton, name: string): THREE.SkinnedMesh => {
      const m = new THREE.SkinnedMesh(geo, mat);
      m.name = name;
      h.model.add(m);
      m.bind(skeleton, new THREE.Matrix4());
      m.boundingSphere = src.boundingSphere;
      return m;
    };
    const own = new THREE.Skeleton(bones, made.inverses);
    const skinM = bodyMat(L);
    const tieM = new THREE.MeshStandardMaterial({ color: L.trim, roughness: 0.6 });
    this.low = [skinned(made.body, skinM, own, 'ReceptionBody'), skinned(made.ties, tieM, own, 'ReceptionTies')];
    if (!madeUp) {
      // (on her feet a moment, to be sculpted so)
      const e = this.e;
      e.setSitAmount(0);
      e.pose = ON_FEET();
      for (let i = 0; i < 3; i++) e.update(0.001);
      madeUp = sculptBody(h, bones, true);
      e.setSitAmount(1);
      e.pose = STILL();
      for (let i = 0; i < 3; i++) e.update(0.001);
    }
    const up = new THREE.Skeleton(bones, madeUp.inverses);
    this.high = [skinned(madeUp.body, skinM, up, 'ReceptionBodyUp'), skinned(madeUp.ties, tieM, up, 'ReceptionTiesUp')];
    for (const m of this.high) m.visible = false;
    // Out of the man's clothes, and his face made hers
    const lip = new THREE.MeshStandardMaterial({ color: L.lips, roughness: 0.42 });
    lip.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lipInner;\nvarying float vInner;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvInner = lipInner;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vInner;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - 0.8 * vInner;');
    };
    lip.customProgramCacheKey = () => 'reception-lip';
    const skin = new THREE.MeshStandardMaterial({ color: L.skin, roughness: 0.5, side: THREE.DoubleSide });
    skin.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRestF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRestF = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRestF;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  // Made up: blusher on the cheeks, shadow over the eyes
  vec2 c = vec2(abs(vRestF.x), vRestF.y);
  float f = smoothstep(-0.02, -0.05, vRestF.z);
  float blush = exp(-dot((c - vec2(0.05, 1.594)) / vec2(0.02, 0.013), (c - vec2(0.05, 1.594)) / vec2(0.02, 0.013))) * f;
  float shade = exp(-dot((c - vec2(0.033, 1.642)) / vec2(0.02, 0.0085), (c - vec2(0.033, 1.642)) / vec2(0.02, 0.0085))) * f;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.05, 0.68, 0.64), blush * 0.34);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.4, 0.4), shade * 0.6);
}`
        )
        .replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * vec3(1.0, 0.45, 0.3) * pow(1.0 - clamp(abs(dot(normalize(vViewPosition), normal)), 0.0, 1.0), 3.0) * 0.16;\n#include <opaque_fragment>');
    };
    skin.customProgramCacheKey = () => 'reception-face';
    const brow = new THREE.MeshStandardMaterial({ color: new THREE.Color(L.hair).multiplyScalar(L.style === 'waves' ? 0.55 : 1.3).lerp(new THREE.Color(L.skin), 0.28), roughness: 0.75 });
    h.model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh || m.name.startsWith('Reception')) return;
      if (m.name.startsWith('HitmanBody') || m.name === 'HitmanButtons') m.visible = false;
      else if (m.name.startsWith('HitmanFace')) {
        m.geometry = faceOf(m.geometry, m.name);
        if (m.name.endsWith('_1')) m.material = skin;
        else if (m.name.endsWith('_3')) m.material = lip;
        else if (m.name.endsWith('_5')) m.material = brow;
      }
    });
    h.hideEyes();
    for (const s of [-1, 1]) {
      const y = eye(s, L);
      h.wear(y.root);
      this.eyes.push(y);
    }
    // Her hair hangs from the bones as the model has them at rest
    skinned(hairGeometry(L, bones), hairMat(L, this.sway), src.skeleton, 'ReceptionHair');
    if (L.style === 'ponytail') {
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.0135, 0.006, 10, 24), new THREE.MeshStandardMaterial({ color: L.bikini, roughness: 0.7 }));
      tie.position.set(0, 1.727, 0.122);
      tie.rotation.x = -0.45;
      h.wear(tie);
    }
    // Hoops
    for (const s of [-1, 1]) {
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0011, 8, 28), new THREE.MeshStandardMaterial({ color: 0xe8c25a, roughness: 0.25, metalness: 0.6 }));
      hoop.position.set(s * 0.082, 1.567, 0.004);
      hoop.rotation.y = 1.2;
      h.wear(hoop);
    }
    h.wear(headsetFor(L));
  }

  /** Up off the chair, more or less. */
  get onFeet(): boolean {
    return this.rise > 0.95;
  }
  /** Back in it, and working. */
  get seated(): boolean {
    return this.rise <= 0;
  }

  /** On her feet for Ravi (or on her way up, or back down). */
  private stand(dt: number, t: number, eyeAt: THREE.Vector3, act: StandAct, speaking: boolean, up: boolean): void {
    const e = this.e;
    const ph = this.phase;
    this.rise = Math.min(1, Math.max(0, this.rise + (up ? dt / 1.15 : -dt / 1.3)));
    const k = this.rise;
    const s = ramp(0.12, 1, k);
    e.setSitAmount(1 - s);
    const on = s > 0.42;
    for (const m of this.low) m.visible = !on;
    for (const m of this.high) m.visible = on;
    // Forward over her feet as she comes up; the chair rolls off behind her
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    e.position.set(this.at.x + fx * 0.1 * s, this.at.y, this.at.z + fz * 0.1 * s);
    if (this.chair) {
      const back = 0.42 * ramp(0.05, 0.8, k);
      this.chair.position.set(this.seatAt.x - fx * back, this.seatAt.y, this.seatAt.z - fz * back);
      this.chair.rotation.y = this.yaw + 0.5 * ramp(0.1, 1, k) * (ph > 1 ? -1 : 1);
    }
    // (turned to him as she comes up)
    const to = Math.atan2(e.position.x - eyeAt.x, e.position.z - eyeAt.z) - this.yaw;
    const face = this.yaw + Math.atan2(Math.sin(to), Math.cos(to)) * 0.9 * s;
    e.yaw += (face - e.yaw) * Math.min(1, dt * 5);
    e.root.rotation.y = e.yaw;
    const beat = Math.sin(t * 2.1 + ph);
    const g = this.actPose(k < 0.75 ? 'push' : act, t, speaking);
    g.lean -= 0.42 * Math.sin(Math.PI * ramp(0, 1, k)) ;
    g.shift.y += 0.004 * Math.sin(t * 1.7 + ph);
    // (weight from one foot to the other)
    g.twist += 0.05 * Math.sin(t * 0.7 + ph) * s;
    if (speaking) g.lean -= 0.02 + 0.015 * beat;
    const h = (this.held ??= held({ handR: V(0.12, 0.825, -0.4), handL: V(-0.12, 0.825, -0.4), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0) }));
    const r = Math.min(1, dt * 5.5);
    for (const n of ['handR', 'handL', 'palmR', 'thumbR', 'palmL', 'thumbL', 'elbowR', 'elbowL', 'shift'] as const) h[n].lerp(g[n], r);
    for (const n of ['curl', 'lean', 'twist'] as const) h[n] += (g[n] - h[n]) * r;
    e.pose = h;
    e.setHeadLook(eyeAt);
    e.update(dt);
    this.face(dt, t, speaking ? Math.max(0, Math.sin(t * 13 + ph) * 0.5 + Math.sin(t * 8.3 + ph * 2) * 0.5) : act === 'laugh' && up ? 0.35 + 0.3 * Math.max(0, Math.sin(t * 11)) : 0, true);
  }

  private actPose(act: StandAct, t: number, speaking: boolean): Held {
    const s = Math.sin(t * 2.4 + this.phase);
    switch (act) {
      case 'push':
        return held({ elbowL: V(1.2, -0.6, 0.6), handR: V(0.24, 0.84, -0.38), handL: V(-0.24, 0.84, -0.38), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.1 });
      case 'lean':
        return held({ elbowL: V(1.2, -0.6, 0.6), handR: V(0.3, 0.86, -0.38), handL: V(-0.3, 0.86, -0.38), palmR: V(0, -1, 0), thumbR: V(-1, 0, -0.4), palmL: V(0, -1, 0), thumbL: V(1, 0, -0.4), curl: 0.08, lean: -0.13 });
      case 'hip':
        return held({ handR: V(0.13, 1.0, -0.03), palmR: V(-1, 0, 0.1), thumbR: V(0, 0.5, 0.86), elbowR: V(1, -0.2, 0.5), elbowL: V(1.2, -0.6, 0.6), handL: V(-0.27, 0.87, -0.3), palmL: V(0, -1, 0), thumbL: V(1, 0, -0.4), curl: 0.25, twist: 0.1 });
      case 'hair':
        return held({ handR: V(0.13, 1.47 + 0.025 * s, -0.1), palmR: V(-0.8, 0, 0.6), thumbR: V(0, 1, 0), elbowR: V(1, -0.45, -0.25), curl: 0.45, twist: -0.06 });
      case 'laugh':
        return held({ handR: V(0.035, 1.47, -0.2), palmR: V(-0.25, 0.1, 1), thumbR: V(-0.8, 0.6, 0), elbowR: V(1, -0.75, 0), curl: 0.3, lean: -0.07 + 0.02 * Math.sin(t * 11), shift: V(0, 0.006 * Math.sin(t * 11), 0) });
      case 'wave':
        return held({ handR: V(0.2 + 0.05 * Math.sin(t * 9), 1.48, -0.2), palmR: V(0, 0.05, -1), thumbR: V(-1, 0.1, 0), elbowR: V(0.6, -1, 0), curl: 0.05 });
      default:
        // Talking with one hand, when it's her talking
        return speaking ? held({ handR: V(0.2 + 0.03 * s, 1.12 + 0.04 * Math.sin(t * 3.1), -0.3), palmR: V(-0.55, 0.7, 0.1), thumbR: V(0.3, 0.5, -0.8), elbowR: V(1, -0.8, 0.3), curl: 0.25 }) : held({});
    }
  }

  /** Her hair follows on after her head, and settles. */
  private swing(dt: number): void {
    const p = this.e.headWorld();
    if (this.lag.distanceToSquared(p) > 1) {
      this.lag.copy(p);
      this.lagV.set(0, 0, 0);
    }
    const n = Math.max(1, Math.ceil(dt / 0.01));
    for (let i = 0; i < n; i++) {
      const h = dt / n;
      this.lagV.addScaledVector(p.clone().sub(this.lag), 95 * h).multiplyScalar(Math.exp(-7 * h));
      this.lag.addScaledVector(this.lagV, h);
    }
    const d = this.lag.clone().sub(p).clampLength(0, 0.07);
    const y = this.e.yaw;
    this.sway.value.set(d.x * Math.cos(y) - d.z * Math.sin(y), Math.min(0, d.y * 0.4), d.x * Math.sin(y) + d.z * Math.cos(y));
  }

  /** One frame: on the phone, typing up what they say; `look` at Ravi when he comes over. With `act`, on her feet for him. */
  update(dt: number, t: number, eyeAt: THREE.Vector3, look: boolean, act?: StandAct, speaking = false): void {
    if (this.h) this.swing(dt);
    if (act || this.rise > 0) {
      this.stand(dt, t, eyeAt, act ?? 'push', speaking, !!act);
      this.settling = 0.7;
      return;
    }
    const e = this.e;
    const ph = this.phase;
    this.talk -= dt;
    if (this.talk <= 0) {
      this.talking = !this.talking;
      this.talk = this.talking ? 2 + Math.random() * 3.5 : 1.5 + Math.random() * 2.5;
    }
    // Typing; and as she talks, one hand off the keys and going with it
    const type = typingPose(t, ph, 'reception');
    // (their shoulders are narrower than the rig's: a hand on the mouse lands out past where it's put)
    if (type.handR) type.handR.x = Math.min(type.handR.x, 0.16);
    type.shift = V(0, 0, -0.03 + 0.004 * Math.sin(t * 1.5 + ph));
    const g = this.talking ? ramp(-0.1, 0.5, Math.sin(t * 0.8 + ph)) : 0;
    const hand: Pose = {
      ...type,
      handR: V(0.09 + 0.025 * Math.sin(t * 2.1 + ph), 0.93 + 0.03 * Math.sin(t * 2.9 + ph), -0.49),
      palmR: V(-0.72, -0.66, -0.2), thumbR: V(-0.6, 0.5, -0.62),
      curl: 0.25,
      elbow: ELBOW()
    };
    type.elbow = hand.elbow;
    const pose = mixPose(type, hand, g);
    const nod = this.talking ? 0.035 * Math.sin(t * 4.1 + ph) : 0.05 * ramp(0.75, 1, Math.sin(t * 1.9 + ph));
    pose.head = look ? undefined : new THREE.Euler(-0.05 + nod, 0.14 * Math.sin(t * 0.55 + ph), 0.05 * Math.sin(t * 0.8 + ph));
    if (this.settling > 0 && this.held) {
      // (straight on from sitting down: her hands go back to the keys)
      this.settling -= dt;
      pose.head = undefined;
      const h = this.held;
      const r = Math.min(1, dt * 8);
      for (const n of ['handR', 'handL', 'palmR', 'thumbR', 'palmL', 'thumbL', 'shift'] as const) if (pose[n]) h[n].lerp(pose[n]!, r);
      for (const n of ['curl', 'lean', 'twist'] as const) h[n] += ((pose[n] ?? 0) - h[n]) * r;
      e.pose = h;
      if (this.settling <= 0) this.held = null;
    } else e.pose = pose;
    const sw = 0.09 * Math.sin(t * 0.37 + ph);
    e.yaw += (this.yaw + sw - e.yaw) * Math.min(1, dt * 6);
    e.root.rotation.y = e.yaw;
    if (this.chair) this.chair.rotation.y = e.yaw;
    e.setHeadLook(look ? eyeAt : null);
    e.update(dt);
    // Her mouth: the words, and a smile for whoever's in front of her
    const word = this.talking ? Math.max(0, Math.sin(t * 13 + ph) * 0.5 + Math.sin(t * 8.3 + ph * 2) * 0.5) * ramp(-0.3, 0.2, Math.sin(t * 2.7 + ph)) : 0;
    this.face(dt, t, word, look);
  }

  private face(dt: number, t: number, word: number, look: boolean): void {
    if (!this.h) return;
    const ph = this.phase;
    this.smile += ((look ? 0.95 : 0.5) - this.smile) * Math.min(1, dt * 3);
    this.h.setScream(word * 0.2);
    this.h.setMouth(this.smile * (1 - word * 0.4), 0);
    this.blink -= dt;
    if (this.blink < 0) this.blink = 2 + Math.random() * 3.5;
    const shut = this.blink < 0.16 ? Math.sin((this.blink / 0.16) * Math.PI) : 0;
    for (const y of this.eyes) {
      y.lid.rotation.x = 0.27 - 0.72 * shut;
      y.ball.rotation.y = look ? 0 : 0.12 * Math.sin(t * 0.9 + ph);
      y.ball.rotation.x = look ? 0 : -0.1;
    }
  }
}
