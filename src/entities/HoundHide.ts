import * as THREE from 'three';
import { ball, hide, once, spikes, sweep, type Spike } from './CreatureSkin';
import { egg, limb, ramp, smax, smin, type Field } from './sculpt';

/**
 * The hound's body, a piece a joint: a deep ribbed chest and a waist drawn up
 * tight behind it, shoulder and haunch grown into it, a row of vertebrae
 * standing out of its back each with its spine; a thick corded neck with
 * slits down its throat and a few small dull eyes behind the lip; a maw, all
 * gum and hooked teeth and a tongue; a dog's legs — elbow, wrist, hock — on
 * three clawed toes. Each is built the once (CreatureSkin.once) and shared.
 *
 * Frames as the Hound's joints: the body's origin 0.72 off the ground, +Z
 * forward; a leg hangs down −Y from its hip.
 */
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
/** All of them, each melted into the rest over its own width. */
const blend = (parts: [Field, number][]): Field => (x, y, z) => {
  let d = 1e3;
  for (const [f, k] of parts) d = smin(d, f(x, y, z), k);
  return d;
};

const BACK = new THREE.Color(0x33283a);
const FLANK = new THREE.Color(0x8a5f6a);
const BELLY = new THREE.Color(0xc08a88);
const RAW = new THREE.Color(0xa03a48);
const DARK = new THREE.Color(0x17121a);
const BONE = 0xe6dcbc;
const ROOT = 0x5a3a34;

/** Its coat at a point: near black along the back, raw flesh down the flanks, pale under; broken dark bars across it. */
function coat(z: number, up: number, y: number, c: THREE.Color): void {
  c.copy(FLANK);
  const bars = Math.sin(z * 21 + Math.sin(y * 13) * 1.3) * 0.5 + 0.5;
  c.lerp(BACK, THREE.MathUtils.clamp(ramp(-0.15, 0.75, up) * 0.95 + bars * bars * 0.55 * ramp(-0.5, 0.35, up), 0, 1));
  c.lerp(BELLY, ramp(0.25, 0.95, -up) * 0.75);
}

// ---- The body

const RIBS = (x: number, y: number, z: number): number => {
  // (each rib slants back as it comes down round the chest)
  const on = ramp(-0.2, -0.08, z) * (1 - ramp(0.3, 0.4, z)) * ramp(0.05, 0.11, Math.abs(x)) * (1 - ramp(0.08, 0.17, y));
  return on > 0 ? 0.013 * on * Math.pow(Math.max(0, Math.sin((z + y * 0.35) * 66)), 1.5) : 0;
};

export function houndBody(): THREE.BufferGeometry {
  return once('hound-body', () => {
    const parts: [Field, number][] = [
      [egg(M(0, -0.005, 0.2, -0.12), 0.165, 0.235, 0.36), 0.05],
      [limb(V(0, 0.09, -0.52), V(0, 0.07, 0.05), 0.115, 0.13), 0.1],
      [egg(M(0, 0.055, -0.5), 0.13, 0.15, 0.19), 0.06],
      [limb(V(0, 0.1, 0.38), V(0, 0.15, 0.62), 0.165, 0.125), 0.1],
      // The withers, and the ridge along its back
      [limb(V(0, 0.2, -0.5), V(0, 0.215, 0.05), 0.03, 0.035), 0.06],
      [limb(V(0, 0.215, 0.05), V(0, 0.255, 0.42), 0.035, 0.04), 0.07],
      // The breastbone's keel, and the root of the tail
      [limb(V(0, -0.2, 0.12), V(0, -0.1, 0.52), 0.045, 0.05), 0.08],
      [limb(V(0, 0.09, -0.6), V(0, 0.06, -0.76), 0.075, 0.046), 0.05]
    ];
    for (const s of [-1, 1]) {
      // Shoulder blade, shoulder; haunch; the long muscle either side of the spine
      parts.push([limb(V(s * 0.08, 0.2, 0.36), V(s * 0.155, -0.03, 0.42), 0.055, 0.085, 0.012), 0.045]);
      parts.push([egg(M(s * 0.125, 0.01, -0.5, 0.25), 0.085, 0.15, 0.135), 0.05]);
      parts.push([limb(V(s * 0.05, 0.17, -0.45), V(s * 0.065, 0.19, 0.25), 0.04, 0.05), 0.04]);
    }
    const base = blend(parts);
    const f: Field = (x, y, z) => {
      let d = base(x, y, z);
      if (d > 0.06) return d;
      d -= RIBS(x, y, z);
      // Vertebrae; the tendons over them; a hide that isn't smooth anywhere
      if (y > 0.15) d -= 0.012 * Math.pow(Math.max(0, Math.cos(z * 72)), 2) * (1 - ramp(0.02, 0.05, Math.abs(x)));
      return d - 0.0035 * Math.sin(x * 47 + z * 21) * Math.sin(y * 39 - z * 33) - 0.002 * Math.sin(z * 118 + y * 60) * Math.sin(y * 97);
    };
    const skin = hide(f, [[-0.32, -0.34, -0.88], [0.32, 0.38, 0.82]], 0.0395, (x, y, z, n, c, crease) => {
      coat(z, n.y, y, c);
      c.lerp(RAW, RIBS(x, y, z) * 26);
      c.lerp(RAW, (1 - crease) * 0.45);
    });
    const thorns: Spike[] = [];
    for (let k = 0; k < 13; k++) {
      const z = -0.6 + k * 0.0873;
      const u = k / 12;
      const y = 0.222 + 0.045 * ramp(0.05, 0.42, z) - 0.05 * ramp(-0.42, -0.62, z);
      const l = 0.07 + 0.12 * Math.sin(Math.PI * Math.min(1, u * 1.05 + 0.02)) + (k % 2) * 0.015;
      thorns.push({ at: [0, y, z], dir: [0, 1, -0.45], len: l, r: 0.019, root: ROOT, tip: BONE, hook: 0.35, to: [0, -0.2, -1] });
      // Smaller ones either side of it over the shoulders
      if (k > 6 && k < 12) for (const s of [-1, 1]) thorns.push({ at: [s * 0.075, y - 0.03, z + 0.03], dir: [s * 0.6, 1, -0.5], len: 0.05, r: 0.012, root: ROOT, tip: 0xb8a484, hook: 0.3, to: [0, 0, -1] });
    }
    return [skin, spikes(thorns, 5, 2)];
  });
}

// ---- The neck: what's behind the maw

export function houndNeck(): THREE.BufferGeometry {
  return once('hound-neck', () => {
    const parts: [Field, number][] = [
      [limb(V(0, -0.02, -0.12), V(0, 0.045, 0.14), 0.148, 0.118), 0.06],
      // What works the jaws: a swelling right round behind the lip
      [limb(V(0, 0.035, 0.1), V(0, -0.018, 0.29), 0.12, 0.18), 0.06]
    ];
    for (const s of [-1, 1]) {
      parts.push([limb(V(s * 0.1, -0.05, -0.1), V(s * 0.1, 0.03, 0.3), 0.036, 0.034, 0.008), 0.025]);
      parts.push([limb(V(s * 0.045, -0.13, -0.08), V(s * 0.05, -0.1, 0.28), 0.026, 0.026), 0.022]);
      parts.push([limb(V(s * 0.05, 0.1, -0.1), V(s * 0.07, 0.12, 0.27), 0.034, 0.034), 0.03]);
    }
    const base = blend(parts);
    const slit = (x: number, y: number, z: number): number => ramp(0.4, 1, Math.sin((z - Math.abs(y) * 0.5) * 88)) * ramp(0.08, 0.1, Math.abs(x)) * (1 - ramp(0.03, 0.06, Math.abs(y + 0.01))) * ramp(0.0, 0.03, z) * (1 - ramp(0.2, 0.23, z));
    // (hollow at the front: the maw's throat goes back into it)
    const gullet = limb(V(0, -0.02, 0.15), V(0, -0.02, 0.41), 0.064, 0.184);
    const f: Field = (x, y, z) => {
      const d = smax(base(x, y, z), -gullet(x, y, z), 0.02);
      return d > 0.05 ? d : d + 0.014 * slit(x, y, z) - 0.003 * Math.sin(z * 60 + x * 30) * Math.sin(y * 52);
    };
    const skin = hide(f, [[-0.26, -0.26, -0.32], [0.26, 0.27, 0.5]], 0.032, (x, y, z, n, c) => {
      coat(z + 0.6, n.y, y, c);
      c.lerp(RAW, slit(x, y, z) * 0.9);
      c.lerp(RAW, ramp(0.28, 0.4, z) * 0.6);
      // (down its throat: black red)
      if (gullet(x, y, z) < 0.012) c.setHex(0x2a060c);
    });
    const thorns: Spike[] = [];
    for (let k = 0; k < 4; k++) thorns.push({ at: [0, 0.145 - k * 0.002, 0.0 + k * 0.085], dir: [0, 1, -0.5], len: 0.1 - k * 0.012, r: 0.016, root: ROOT, tip: BONE, hook: 0.35, to: [0, -0.2, -1] });
    const eyes = [-1, 1].flatMap((s) =>
      [
        [0.146, 0.088, 0.262, 0.017],
        [0.176, 0.034, 0.272, 0.014],
        [0.098, 0.135, 0.25, 0.012]
      ].flatMap(([x, y, z, r]) => [ball([s * x, y, z], r * 1.35, [1, 1, 1], 0x1a0d12, 8, 6), ball([s * (x + r * 0.55), y + r * 0.4, z + r * 0.25], r, [1, 1, 1], 0xffb03a, 8, 6)])
    );
    return [skin, spikes(thorns, 6, 2), ...eyes];
  });
}

// ---- The maw: a ring of muscle open to the front, the lip rolled back over it

export function houndMaw(): THREE.BufferGeometry {
  return once('hound-maw', () => {
    const R = 0.215;
    const D = 0.29;
    // From down the throat, up the inside, over the lip, back along the outside into the neck
    const line: [number, number][] = [
      [0.3, -1.0], [0.36, -0.86], [0.44, -0.72], [0.5, -0.6], [0.6, -0.48], [0.68, -0.36], [0.8, -0.25], [0.88, -0.15], [0.97, -0.07],
      [1.05, 0.0], [1.13, 0.02], [1.19, -0.03], [1.18, -0.12], [1.1, -0.22], [0.98, -0.34], [0.86, -0.5], [0.72, -0.72]
    ];
    const N = 40;
    const pos: number[] = [];
    const uv: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const c = new THREE.Color();
    const gum = new THREE.Color(0xc4606a);
    const deep = new THREE.Color(0x3a0a12);
    const lip = new THREE.Color(0x4a1a26);
    const shape = (a: number): number => 1 + 0.055 * Math.cos(a * 3 + Math.PI / 2) + 0.022 * Math.sin(a * 5 + 1.1);
    line.forEach(([r, z], i) => {
      const u = i / (line.length - 1);
      const inside = i < 9;
      for (let k = 0; k <= N; k++) {
        const a = (k / N) * Math.PI * 2;
        // Swells of gum between the teeth inside; the lip gathered in folds; cords down the outside
        const w = inside ? 0.02 * Math.cos(a * 22) * Math.sin(u * 40) : 0.018 * Math.sin(a * 22 + Math.sin(a * 5)) * (i < 13 ? 1 : 0.7);
        const q = R * (r + w) * (i < 3 ? 1 : shape(a));
        pos.push(Math.cos(a) * q, Math.sin(a) * q, z * D + (i > 7 && i < 13 ? 0.012 * Math.sin(a * 3 + 0.6) : 0));
        uv.push(a * 0.35, u * 0.9);
        if (inside) c.copy(deep).lerp(gum, ramp(0.05, 0.42, u)).multiplyScalar(0.82 + 0.18 * Math.cos(a * 22));
        else c.copy(lip).lerp(gum, i === 9 ? 0.55 : i === 10 ? 0.2 : 0).lerp(FLANK, ramp(0.75, 1, u) * 0.7).multiplyScalar(0.85 + 0.15 * Math.sin(a * 22 + Math.sin(a * 5)));
        col.push(c.r, c.g, c.b);
        if (i && k < N) {
          const o = i * (N + 1) + k;
          idx.push(o, o - N, o - N - 1, o, o + 1, o - N);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // Three rows of teeth, hooked back down its throat; the front row long and short by turns
    const teeth: Spike[] = [];
    const row = (n: number, r: number, z: number, len: number, thick: number, lean: number, off: number): void => {
      for (let k = 0; k < n; k++) {
        const a = ((k + off) / n) * Math.PI * 2;
        const q = R * r * shape(a);
        const l = len * (k % 2 ? 0.62 : 1) * (0.88 + 0.24 * Math.abs(Math.sin(k * 12.9)));
        teeth.push({ at: [Math.cos(a) * q, Math.sin(a) * q, z * D], dir: [-Math.cos(a), -Math.sin(a), lean], len: l, r: thick, root: 0x9a6a50, tip: 0xf2e8c8, hook: 0.42, to: [-Math.cos(a) * 0.4, -Math.sin(a) * 0.4, -1] });
      }
    };
    row(22, 0.99, -0.06, 0.115, 0.0135, 0.75, 0);
    row(16, 0.72, -0.34, 0.075, 0.011, 0.4, 0.5);
    row(11, 0.5, -0.6, 0.05, 0.009, 0.2, 0);
    // The tongue: up out of the throat and over the bottom lip, pitted down its middle
    const tongue = sweep([[0, -0.03, -D * 0.95], [0.004, -0.062, -D * 0.6], [-0.006, -0.105, -D * 0.25], [0.01, -0.145, 0.035]], 12, 8, (u, a) => 0.036 * (1 - 0.55 * u * u) * (0.75 + 0.35 * Math.abs(Math.cos(a))) * (u > 0.94 ? 0.6 : 1), (u, a, cc) => void cc.setHex(0x7a1c34).lerp(gum, 0.25 + 0.35 * u).multiplyScalar(Math.sin(a) > 0.8 ? 0.7 : 1));
    return [g, spikes(teeth, 4, 2), tongue];
  });
}

// ---- The legs

export const HOUND_LEG = { front: { thigh: 0.33, shin: 0.325 }, hind: { thigh: 0.32, shin: 0.36 } } as const;

const legTint = (dark: number) => (x: number, y: number, _z: number, n: THREE.Vector3, c: THREE.Color): void => {
  c.copy(FLANK).lerp(BACK, THREE.MathUtils.clamp(0.25 + dark + ramp(0, 0.35, -y) * 0.45 + n.z * 0.12, 0, 1));
  c.lerp(BACK, 0.35 * Math.pow(Math.max(0, Math.sin(y * 48 + x * 9)), 3));
  c.lerp(BELLY, 0.18 * Math.max(0, -n.z));
};

export function houndThigh(front: boolean): THREE.BufferGeometry {
  return once(`hound-thigh-${front}`, () => {
    const L = front ? HOUND_LEG.front.thigh : HOUND_LEG.hind.thigh;
    const f = blend(
      front
        ? [
            [limb(V(0, 0.05, 0), V(0, -L, 0), 0.072, 0.036, 0.012), 0.04],
            [limb(V(0, 0.0, -0.045), V(0, -L + 0.04, -0.03), 0.046, 0.022, 0.008), 0.035],
            // The point of its elbow
            [limb(V(0, -L + 0.035, -0.01), V(0, -L + 0.012, -0.06), 0.028, 0.017), 0.03]
          ]
        : [
            [limb(V(0, 0.03, 0.01), V(0, -L, 0), 0.098, 0.04, 0.01), 0.05],
            [limb(V(0, 0.02, -0.06), V(0, -L * 0.8, -0.035), 0.07, 0.03, 0.012), 0.04],
            [egg(M(0, -L + 0.01, 0.018), 0.033, 0.04, 0.034), 0.03]
          ]
    );
    const g: Field = (x, y, z) => f(x, y, z) - 0.003 * Math.sin(y * 34 + z * 60) - 0.0015 * Math.sin(y * 90 + x * 60);
    return [hide(g, [[-0.17, -L - 0.09, -0.19], [0.17, 0.19, 0.17]], 0.03, legTint(0), 0.03)];
  });
}

export function houndShin(front: boolean): THREE.BufferGeometry {
  return once(`hound-shin-${front}`, () => {
    const L = front ? HOUND_LEG.front.shin : HOUND_LEG.hind.shin;
    // The fore leg straight to its wrist; the hind one back to the hock and forward again to the foot
    const f = blend(
      front
        ? [
            [limb(V(0, 0, 0), V(0, -L * 0.72, 0.006), 0.038, 0.024, 0.005), 0.03],
            [egg(M(0, -L * 0.74, 0.006), 0.028, 0.032, 0.03), 0.02],
            [limb(V(0, -L * 0.74, 0.004), V(0, -L, 0), 0.023, 0.026), 0.02],
            [limb(V(0, -0.02, -0.026), V(0, -L * 0.6, -0.012), 0.024, 0.012), 0.025]
          ]
        : [
            [limb(V(0, 0, 0), V(0, -L * 0.52, -0.075), 0.042, 0.024, 0.008), 0.03],
            [limb(V(0, -L * 0.5, -0.07), V(0, -L * 0.54, -0.112), 0.024, 0.018), 0.02],
            [limb(V(0, -L * 0.52, -0.08), V(0, -L, 0), 0.025, 0.026), 0.02],
            [limb(V(0, -0.06, -0.04), V(0, -L * 0.5, -0.108), 0.016, 0.01), 0.02]
          ]
    );
    const g: Field = (x, y, z) => f(x, y, z) - 0.0018 * Math.sin(y * 70 + z * 50 + x * 40);
    return [hide(g, [[-0.08, -L - 0.06, -0.17], [0.08, 0.08, 0.08]], 0.0215, legTint(0.25), 0.02)];
  });
}

export function houndPaw(front: boolean): THREE.BufferGeometry {
  return once(`hound-paw-${front}`, () => {
    const toes = [-1, 0, 1].map((t) => ({ a: V(t * 0.014, 0.004, 0.006), m: V(t * 0.034, 0.012, 0.05 - Math.abs(t) * 0.008), b: V(t * 0.044, -0.018, 0.088 - Math.abs(t) * 0.014) }));
    const f = blend([
      [egg(M(0, -0.004, 0.006), 0.034, 0.025, 0.04), 0.02],
      ...toes.flatMap((t): [Field, number][] => [[limb(t.a, t.m, 0.017, 0.0165), 0.012], [limb(t.m, t.b, 0.0165, 0.012), 0.008]])
    ]);
    const claws: Spike[] = toes.map((t) => ({ at: [t.b.x, t.b.y + 0.004, t.b.z], dir: [t.b.x * 1.5, 0.05, 1], len: 0.058, r: 0.0085, root: 0x2a1c1a, tip: 0xcbbd98, hook: 0.42, to: [0, -1, 0] }));
    // The dew claw
    claws.push({ at: [front ? 0.022 : -0.018, 0.045, -0.004], dir: [front ? 0.8 : -0.8, -0.5, 0.5], len: 0.036, r: 0.007, root: 0x2a1c1a, tip: 0xcbbd98, hook: 0.4, to: [0, -1, 0] });
    return [hide(f, [[-0.075, -0.045, -0.06], [0.075, 0.05, 0.125]], 0.0155, (_x, _y, z, n, c) => void c.copy(DARK).lerp(BACK, 0.6 + 0.4 * n.y).lerp(FLANK, ramp(0.03, 0.08, z) * 0.3), 0.012), spikes(claws, 5, 2)];
  });
}

// ---- The tail: bone under skin, a barb on the end of it

export function houndTail(k: number, n: number): THREE.BufferGeometry {
  return once(`hound-tail-${k}`, () => {
    const r = (u: number): number => 0.046 * Math.pow(1 - (k + u) / (n + 0.35), 0.85) + 0.004;
    const seg = sweep([[0, 0, 0.012], [0, 0, -0.06], [0, 0, -0.135]], 5, 9, (u, a) => r(u * 1.05) * (1 + 0.16 * Math.sin(u * Math.PI)) * (u === 0 || u === 1 ? 0.7 : 1) * (1 + 0.08 * Math.max(0, Math.sin(a))), (u, a, c) => void c.copy(FLANK).lerp(BACK, 0.35 + 0.45 * Math.max(0, Math.sin(a)) + 0.15 * Math.sin(u * Math.PI)));
    const list: Spike[] = [{ at: [0, r(0.4) * 0.8, -0.05], dir: [0, 1, -1.1], len: 0.055 - k * 0.004, r: 0.009, root: ROOT, tip: BONE, hook: 0.3, to: [0, -0.3, -1] }];
    if (k === n - 1) for (const s of [-1, 0, 1]) list.push({ at: [0, 0, -0.12], dir: [s * 0.55, 0.12, -1], len: s ? 0.07 : 0.12, r: 0.012, root: ROOT, tip: BONE, hook: 0.2, to: [-s, 0, -1] });
    return [seg, spikes(list, 5, 1)];
  });
}
