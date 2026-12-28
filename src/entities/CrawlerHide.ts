import * as THREE from 'three';
import { ball, hide, once, spikes, sweep, type P3, type Spike } from './CreatureSkin';
import { egg, limb, ramp, smax, smin, type Field } from './sculpt';

/**
 * The cave crawler's body, a piece a joint: a grooved shell of a thorax with
 * a socket for every leg, a stalk of a waist, and a swollen abdomen marked
 * like a skull's shadow, all bristles, its spinnerets twitching behind; a
 * wedge of a head, brows over the eyes, a red mouth; serrated jaws; long
 * banded legs, thick at the thigh, haired and spined down to two hooks; the
 * two thin arms, bone and tendon. Each built the once and shared.
 */
export const CRAWLER = { femur: 0.6, tibia: 1.4, upper: 0.4, fore: 0.44, hips: [0.26, 0.12, -0.02, -0.16], splay: [0.98, 0.36, -0.28, -0.92] } as const;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z);
const blend = (parts: [Field, number][]): Field => (x, y, z) => {
  let d = 1e3;
  for (const [f, k] of parts) d = smin(d, f(x, y, z), k);
  return d;
};
const SHELL = new THREE.Color(0x4a3a32);
const SHELL_DARK = new THREE.Color(0x1c1412);
const SHELL_PALE = new THREE.Color(0x9a7c62);
const HORN = 0xd8c9a2;
const HAIR = 0x2a1d18;

/** Shell, close to: pores, fine short hairs lying one way, scuffs. (Its bump is the same picture.) */
export function chitinTexture(): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d4ccc6';
  g.fillRect(0, 0, S, S);
  const R = Math.random;
  for (let k = 0; k < 90; k++) {
    g.fillStyle = `rgba(${R() < 0.5 ? '120,100,90' : '245,238,230'},${0.06 + R() * 0.1})`;
    g.beginPath();
    g.ellipse(R() * S, R() * S, 8 + R() * 26, 5 + R() * 14, R() * 3, 0, 7);
    g.fill();
  }
  for (let k = 0; k < 420; k++) {
    g.fillStyle = `rgba(60,44,38,${0.25 + R() * 0.35})`;
    g.beginPath();
    g.arc(R() * S, R() * S, 0.6 + R() * 1.3, 0, 7);
    g.fill();
  }
  for (let k = 0; k < 900; k++) {
    const [x, y, l] = [R() * S, R() * S, 4 + R() * 9];
    g.strokeStyle = R() < 0.6 ? `rgba(70,52,44,${0.2 + R() * 0.3})` : `rgba(255,246,232,${0.15 + R() * 0.25})`;
    g.lineWidth = 0.6 + R() * 0.6;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + l, y + (R() - 0.5) * 4);
    g.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bump = new THREE.CanvasTexture(c);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  return { map, bump };
}

const shellTint = (_x: number, y: number, z: number, n: THREE.Vector3, c: THREE.Color, crease: number): void => {
  c.copy(SHELL).lerp(SHELL_DARK, 0.55 * Math.max(0, n.y) + 0.35 * (1 - crease));
  c.lerp(SHELL_PALE, 0.5 * ramp(0.2, 0.9, -n.y) + 0.12 * Math.max(0, Math.sin(z * 70 + y * 20)));
};

export function crawlerThorax(): THREE.BufferGeometry {
  return once('crawler-thorax', () => {
    const parts: [Field, number][] = [
      [egg(M(0, 0.02, 0.08, 0.06), 0.165, 0.105, 0.27), 0.04],
      [egg(M(0, 0.075, 0.2), 0.1, 0.075, 0.15), 0.05],
      [limb(V(0, 0.03, 0.24), V(0, 0.06, 0.38), 0.085, 0.07), 0.05],
      // The stalk its abdomen hangs from
      [limb(V(0, 0.015, -0.14), V(0, 0.05, -0.27), 0.062, 0.05), 0.04],
      [limb(V(0, -0.075, -0.1), V(0, -0.07, 0.26), 0.05, 0.05), 0.04]
    ];
    for (const s of [-1, 1]) {
      CRAWLER.hips.forEach((z, i) => parts.push([limb(V(s * 0.08, -0.01, z * 0.9), V(s * (0.135 + (i === 1 || i === 2 ? 0.012 : 0)), 0.002, z), 0.05, 0.05), 0.025]));
      parts.push([limb(V(s * 0.05, -0.05, 0.24), V(s * 0.09, -0.08, 0.3), 0.04, 0.036), 0.03]);
    }
    const base = blend(parts);
    const f: Field = (x, y, z) => {
      const d = base(x, y, z);
      if (d > 0.05) return d;
      // Grooves out from the middle of its back to between the legs; the plate's edge
      const a = Math.atan2(x, z - 0.02);
      const top = ramp(0.03, 0.08, y);
      return d + 0.008 * top * Math.pow(Math.max(0, Math.cos(a * 8)), 10) * ramp(0.02, 0.06, Math.hypot(x, z - 0.02)) + 0.005 * (1 - ramp(0.004, 0.014, Math.abs(y - 0.055 + z * 0.02))) - 0.0025 * Math.sin(x * 70) * Math.sin(z * 62);
    };
    const thorns: Spike[] = [];
    for (let k = 0; k < 6; k++) thorns.push({ at: [0, 0.112 + 0.028 * Math.sin((k / 5) * Math.PI), -0.08 + k * 0.075], dir: [0, 1, -0.7], len: 0.07 + (k % 2) * 0.03, r: 0.012, root: 0x3a2a22, tip: HORN, hook: 0.4, to: [0, 0, -1] });
    for (let k = 0; k < 26; k++) {
      const a = k * 2.4;
      const z = 0.06 + 0.2 * Math.sin(k * 1.7);
      thorns.push({ at: [Math.sin(a) * 0.1, 0.095, z], dir: [Math.sin(a) * 0.9, 1, -0.4], len: 0.05, r: 0.003, root: HAIR, tip: 0x6a5444 });
    }
    return [hide(f, [[-0.24, -0.19, -0.36], [0.24, 0.22, 0.5]], 0.029, shellTint, 0.035), spikes(thorns.slice(0, 6), 5, 2), spikes(thorns.slice(6), 3)];
  });
}

export function crawlerAbdomen(): THREE.BufferGeometry {
  return once('crawler-abdomen', () => {
    const parts: [Field, number][] = [
      [limb(V(0, -0.005, 0.02), V(0, 0.06, -0.18), 0.05, 0.12), 0.08],
      [egg(M(0, 0.105, -0.42, 0.12), 0.245, 0.225, 0.33), 0.06],
      [egg(M(0, 0.15, -0.34), 0.17, 0.19, 0.2), 0.08]
    ];
    for (const s of [-1, 1]) {
      parts.push([limb(V(s * 0.035, 0.02, -0.7), V(s * 0.05, -0.01, -0.8), 0.028, 0.014), 0.02]);
      parts.push([limb(V(s * 0.018, 0.05, -0.72), V(s * 0.022, 0.05, -0.8), 0.022, 0.01), 0.015]);
    }
    const base = blend(parts);
    const f: Field = (x, y, z) => {
      const d = base(x, y, z);
      if (d > 0.06) return d;
      // Rolls across its back; dimples in two rows; the skin tight and lumpy over what's in it
      const roll = 0.009 * Math.pow(Math.max(0, Math.sin(z * 34)), 6) * ramp(0.05, 0.2, y);
      const dip = 0.006 * Math.pow(Math.max(0, Math.sin(z * 34 + 1.4)), 8) * (1 - ramp(0.012, 0.035, Math.abs(Math.abs(x) - 0.07))) * ramp(0.15, 0.25, y);
      return d + roll + dip - 0.006 * Math.sin(x * 26 + z * 9) * Math.sin(y * 24 + z * 13);
    };
    const pale = new THREE.Color(0xc4b29c);
    const mark = new THREE.Color(0x2a1618);
    const red = new THREE.Color(0x8a2c26);
    const skin = hide(f, [[-0.33, -0.2, -0.87], [0.33, 0.42, 0.12]], 0.0375, (x, y, z, n, c, crease) => {
      c.copy(pale).lerp(red, 0.45 * ramp(-0.3, 0.6, -n.y) + 0.35 * Math.max(0, Math.sin(x * 40 + y * 17) * Math.sin(z * 33)));
      // The mark down its back: a dark leaf, notched at every roll
      const w = 0.03 + 0.125 * Math.sin(Math.PI * ramp(-0.85, -0.05, z)) * (0.5 + 0.5 * Math.abs(Math.sin(z * 17)));
      c.lerp(mark, (1 - ramp(w * 0.8, w + 0.02, Math.abs(x))) * ramp(-0.1, 0.25, n.y) * 0.92);
      // ...and bars down its sides from it
      c.lerp(mark, Math.pow(Math.max(0, Math.sin(z * 34 - Math.abs(x) * 12)), 4) * 0.65 * ramp(-0.2, 0.3, n.y) * ramp(0.1, 0.16, Math.abs(x)));
      c.lerp(red, (1 - crease) * 0.5);
    });
    // Bristles, laid back, longest along the top
    const hair: Spike[] = [];
    for (let k = 0; k < 74; k++) {
      const a = k * 2.399;
      const t = (k + 0.5) / 74;
      const ny = 1 - 1.25 * t;
      const q = Math.sqrt(1 - Math.min(1, ny * ny));
      const [nx, nz] = [Math.cos(a) * q, Math.sin(a) * q];
      hair.push({ at: [nx * 0.238, 0.105 + ny * 0.22, -0.42 + nz * 0.32], dir: [nx, ny + 0.15, nz - 0.75], len: 0.07 + 0.05 * Math.max(0, ny) + (k % 3) * 0.012, r: 0.0032, root: 0x2a1a16, tip: 0x8a6a52 });
    }
    return [skin, spikes(hair, 3)];
  });
}

/** Where its eyes sit: x (either side), y, z, how big. */
const EYES: [number, number, number, number][] = [
  [0.04, 0.062, 0.168, 0.027],
  [0.081, 0.047, 0.122, 0.019],
  [0.021, 0.08, 0.113, 0.013],
  [0.071, 0.026, 0.176, 0.012]
];

export function crawlerHead(): THREE.BufferGeometry {
  return once('crawler-head', () => {
    const parts: [Field, number][] = [
      [egg(M(0, 0.005, 0.06), 0.105, 0.075, 0.12), 0.04],
      [limb(V(0, 0.005, 0.1), V(0, -0.018, 0.255), 0.072, 0.038), 0.05],
      [limb(V(0, 0.06, 0.02), V(0, 0.045, 0.2), 0.024, 0.016), 0.03]
    ];
    for (const s of [-1, 1]) {
      // Brow, cheek (what drives the jaw), the jaw's socket
      parts.push([limb(V(s * 0.095, 0.052, 0.07), V(s * 0.03, 0.088, 0.17), 0.018, 0.014), 0.018]);
      parts.push([limb(V(s * 0.075, -0.02, 0.09), V(s * 0.06, -0.035, 0.235), 0.045, 0.03), 0.025]);
      for (const [x, y, z, r] of EYES) parts.push([egg(M(s * x, y - 0.004, z - 0.006), r * 1.22, r * 1.12, r * 1.05), 0.01]);
    }
    const base = blend(parts);
    const maw = egg(M(0, -0.042, 0.285), 0.036, 0.026, 0.05);
    const f: Field = (x, y, z) => smax(base(x, y, z), -maw(x, y, z), 0.012) - 0.0015 * Math.sin(x * 120) * Math.sin(z * 95 + y * 60);
    const wet = new THREE.Color(0xa01c22);
    const skin = hide(f, [[-0.17, -0.12, -0.1], [0.17, 0.15, 0.34]], 0.0195, (x, y, z, n, c, crease) => {
      shellTint(x, y, z, n, c, crease);
      c.lerp(wet, 1 - ramp(0.0, 0.016, maw(x, y, z)));
      // A pale blaze up its face
      c.lerp(SHELL_PALE, (1 - ramp(0.006, 0.02, Math.abs(x))) * ramp(0.3, 0.8, n.y) * ramp(0.18, 0.24, z) * 0.8);
    }, 0.022);
    const list: Spike[] = [];
    for (const s of [-1, 1]) {
      list.push({ at: [s * 0.055, 0.055, 0.02], dir: [s * 0.35, 0.55, -1], len: 0.15, r: 0.02, root: 0x2a1e1a, tip: HORN, hook: 0.25, to: [0, 1, 0] });
      list.push({ at: [s * 0.09, 0.03, 0.03], dir: [s * 0.8, 0.25, -1], len: 0.1, r: 0.015, root: 0x2a1e1a, tip: HORN, hook: 0.25, to: [0, 1, 0] });
      // Little teeth round the hole
      for (let k = 0; k < 4; k++) list.push({ at: [s * (0.01 + k * 0.008), -0.02 - k * 0.007, 0.279 - k * 0.004], dir: [-s * 0.2, -0.7, 0.5], len: 0.018, r: 0.0035, root: 0x7a3a30, tip: HORN });
    }
    return [skin, spikes(list, 5, 2)];
  });
}

export const crawlerEyes = (): THREE.BufferGeometry => once('crawler-eyes', () => [-1, 1].flatMap((s) => EYES.map(([x, y, z, r]) => ball([s * (x + r * 0.2), y + r * 0.3, z + r * 0.35], r, [1, 0.94, 1], 0xffffff, 12, 9))));

export function crawlerJaw(s: number): THREE.BufferGeometry {
  return once(`crawler-jaw-${s}`, () => {
    const pts: P3[] = [[0, 0, -0.015], [s * 0.045, -0.004, 0.06], [s * 0.026, -0.012, 0.14], [-s * 0.046, -0.02, 0.2]];
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    const jaw = sweep(pts, 14, 8, (u, a) => (0.029 * Math.pow(1 - u, 0.7) + 0.003) * (1 + 0.14 * Math.sin(u * 44) * (1 - u)) * (0.8 + 0.25 * Math.abs(Math.cos(a))), (u, a, c) => void c.copy(SHELL).lerp(SHELL_DARK, ramp(0.35, 1, u)).lerp(new THREE.Color(0x7a2a20), (1 - ramp(0, 0.35, u)) * 0.6).multiplyScalar(0.85 + 0.15 * Math.sin(a)));
    const teeth: Spike[] = [];
    for (let k = 0; k < 7; k++) {
      const u = 0.2 + k * 0.105;
      const p = curve.getPoint(u);
      teeth.push({ at: [p.x - s * 0.013 * (1 - u), p.y, p.z], dir: [-s, -0.15, 0.25], len: 0.034 - k * 0.0025, r: 0.0065, root: 0x5a3a2a, tip: HORN, hook: 0.3, to: [0, 0, -1] });
    }
    return [jaw, spikes(teeth, 4)];
  });
}

export const crawlerPalp = (): THREE.BufferGeometry =>
  once('crawler-palp', () => [sweep([[0, 0, 0], [0, -0.045, 0.028], [0, -0.055, 0.06], [0, -0.092, 0.07]], 9, 6, (u) => 0.0095 * (1 - u * 0.45) * (1 + 0.35 * Math.pow(Math.abs(Math.cos(u * Math.PI * 1.5)), 8)), (u, _a, c) => void c.copy(SHELL_PALE).lerp(SHELL_DARK, u * 0.8)), spikes([{ at: [0, -0.09, 0.07], dir: [0, -1, 0.3], len: 0.025, r: 0.005, root: HAIR, tip: HORN }], 4)]);

/** Legs' bands: pale at the joints, dark between. */
const band = (y: number, dark: number, c: THREE.Color): void => void c.copy(SHELL).lerp(SHELL_DARK, dark).lerp(SHELL_PALE, 0.75 * y);

export function crawlerFemur(s: number): THREE.BufferGeometry {
  return once(`crawler-femur-${s}`, () => {
    const L = CRAWLER.femur;
    const leg = sweep([[0, 0.03, 0], [0, -L * 0.45, 0.012], [0, -L - 0.004, 0]], 13, 8, (u, a) => {
      const hip = 0.02 * (1 - ramp(0.02, 0.16, u));
      const neck = 0.014 * Math.exp(-Math.pow((u - 0.17) / 0.04, 2));
      return (0.03 + hip - neck + 0.014 * Math.sin(Math.PI * ramp(0.15, 0.95, u)) - 0.006 * ramp(0.7, 1, u)) * (1 + 0.05 * Math.sin(a * 4));
    }, (u, a, c) => {
      band(Math.exp(-Math.pow((u - 0.17) / 0.05, 2)) + ramp(0.88, 1, u), 0.35 + 0.4 * Math.sin(Math.PI * u), c);
      c.multiplyScalar(0.9 + 0.12 * Math.cos(a * 4));
    });
    const list: Spike[] = [];
    // Hairs all along it; a few real spines on top (away from its body)
    for (let k = 0; k < 12; k++) {
      const a = k * 2.4;
      list.push({ at: [Math.cos(a) * 0.036, -0.12 - k * 0.037, Math.sin(a) * 0.036], dir: [Math.cos(a), -0.7, Math.sin(a)], len: 0.055 + (k % 3) * 0.012, r: 0.0028, root: HAIR, tip: 0x7a6250 });
    }
    for (let k = 0; k < 3; k++) list.push({ at: [-s * 0.036, -0.24 - k * 0.11, 0], dir: [-s, -0.6, (k - 1) * 0.3], len: 0.055, r: 0.007, root: 0x2a1e1a, tip: HORN, hook: 0.2, to: [0, -1, 0] });
    return [leg, spikes(list, 3)];
  });
}

export function crawlerTibia(s: number): THREE.BufferGeometry {
  return once(`crawler-tibia-${s}`, () => {
    const L = CRAWLER.tibia;
    const leg = sweep([[0, 0.012, 0], [0, -L * 0.3, 0.014], [0, -L * 0.62, 0.008], [0, -L, 0]], 17, 7, (u, a) => {
      const knee = 0.012 * Math.exp(-Math.pow(u / 0.03, 2));
      const joint = 0.006 * Math.exp(-Math.pow((u - 0.56) / 0.02, 2)) + 0.004 * Math.exp(-Math.pow((u - 0.84) / 0.02, 2));
      return ((0.028 + 0.004 * Math.sin(ramp(0.04, 0.4, u) * Math.PI)) * Math.pow(1 - u * 0.93, 0.62) + 0.002 + knee + joint) * (1 + 0.05 * Math.sin(a * 3));
    }, (u, _a, c) => {
      band(1 - ramp(0.03, 0.1, u) + Math.exp(-Math.pow((u - 0.56) / 0.04, 2)) + 0.7 * Math.exp(-Math.pow((u - 0.84) / 0.03, 2)), 0.3 + 0.5 * u, c);
    });
    const list: Spike[] = [];
    for (let k = 0; k < 20; k++) {
      const a = k * 2.4 + 1;
      const u = 0.08 + k * 0.045;
      const r = 0.026 * Math.pow(1 - u * 0.93, 0.62);
      list.push({ at: [Math.cos(a) * r, -L * u, Math.sin(a) * r + 0.012 * Math.sin(u * Math.PI)], dir: [Math.cos(a), -0.8, Math.sin(a)], len: 0.06 - u * 0.025, r: 0.0026, root: HAIR, tip: 0x7a6250 });
    }
    for (let k = 0; k < 4; k++) list.push({ at: [-s * 0.02, -L * (0.14 + k * 0.12), 0.01], dir: [-s, -0.8, 0], len: 0.07 - k * 0.006, r: 0.0065, root: 0x2a1e1a, tip: HORN, hook: 0.2, to: [0, -1, 0] });
    // Two hooks at the tip of it
    for (const z of [-1, 1]) list.push({ at: [0, -L + 0.008, 0], dir: [0, -1, z * 0.35], len: 0.055, r: 0.0065, root: 0x3a2a20, tip: HORN, hook: 0.35, to: [s, 0, 0] });
    return [leg, spikes(list, 3)];
  });
}

// ---- Its arms

const armTint = (u: number, a: number, c: THREE.Color): void => {
  c.setHex(0xa89484).lerp(new THREE.Color(0x3a2424), 0.45 * Math.max(0, Math.sin(a)) + 0.2 * Math.pow(Math.max(0, Math.sin(a * 3 + u * 5)), 3));
  c.lerp(new THREE.Color(0x8a3a34), 0.35 * (Math.pow(Math.abs(2 * u - 1), 6)));
};
export const crawlerUpperArm = (): THREE.BufferGeometry =>
  once('crawler-upper', () => [sweep([[0, 0, -0.02], [0, 0.006, CRAWLER.upper * 0.5], [0, 0, CRAWLER.upper]], 12, 9, (u, a) => (0.018 + 0.013 * Math.pow(Math.abs(2 * u - 1), 5) + 0.008 * Math.sin(u * Math.PI) * Math.max(0, -Math.sin(a))) * (1 + 0.12 * Math.cos(a * 3)), armTint)]);
export const crawlerForearm = (): THREE.BufferGeometry =>
  once('crawler-fore', () => [
    ball([0, 0, 0], 0.029, [1, 1, 1], 0x8a5a4c, 10, 8),
    // Two bones side by side, a gap of dried skin between
    ...[-1, 1].map((s) => sweep([[s * 0.008, 0, 0], [s * 0.015, 0.002, CRAWLER.fore * 0.5], [s * 0.007, 0, CRAWLER.fore]], 9, 6, (u) => 0.0105 + 0.006 * Math.pow(Math.abs(2 * u - 1), 4), armTint)),
    spikes([0, 1, 2].map((k) => ({ at: [0, 0.008, 0.08 + k * 0.1] as P3, dir: [0, 1, -0.6] as P3, len: 0.045, r: 0.006, root: 0x4a3028, tip: HORN })), 4)
  ]);
export const crawlerHand = (): THREE.BufferGeometry =>
  once('crawler-hand', () => [
    hide(blend([[egg(M(0, 0, 0.012), 0.034, 0.02, 0.036), 0.015], ...[-1, 0, 1].map((k): [Field, number] => [limb(V(0, 0, 0), V(k * 0.02, 0.006, 0.042), 0.018, 0.013), 0.01])]), [[-0.05, -0.035, -0.04], [0.05, 0.04, 0.07]], 0.0145, (_x, _y, _z, n, c) => void c.setHex(0x9a8274).lerp(new THREE.Color(0x3a2424), 0.5 * Math.max(0, n.y)), 0.012)
  ]);
export const crawlerClaw = (): THREE.BufferGeometry =>
  once('crawler-claw', () => [sweep([[0, 0, 0.01], [0, 0.026, 0.085], [0, 0.0, 0.165], [0, -0.06, 0.215]], 11, 6, (u) => 0.0125 * Math.pow(1 - u, 0.8) + 0.004 * Math.exp(-Math.pow((u - 0.38) / 0.06, 2)) + 0.0006, (u, _a, c) => void c.setHex(0x6a4a3c).lerp(new THREE.Color(0x120c0a), ramp(0.3, 0.55, u)).lerp(new THREE.Color(HORN), ramp(0.75, 1, u) * 0.7))]);
