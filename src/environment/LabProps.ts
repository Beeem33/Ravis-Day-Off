import * as THREE from 'three';
import { LabKit, flesh, type Lump, type P3, type Print } from './LabKit';

/**
 * LabProps — everything that stands in the laboratory, a function a model.
 * Each puts its parts into the kit it's given, standing on y = 0 at the
 * origin (or on the bench there), its front on +Z.
 */

const TAU = Math.PI * 2;
const HP = Math.PI / 2;

/** The lab's paint. */
export const C = {
  enamel: 0x93a59c,
  enamelDark: 0x5e6d67,
  white: 0xd2d8d3,
  bone: 0xc4c2b4,
  dark: 0x30373b,
  black: 0x15181a,
  epoxy: 0x191d1f,
  rubber: 0x121416,
  steel: 0xbcc5cb,
  gun: 0x5b656b,
  brass: 0xc0963e,
  copper: 0xb0623a,
  red: 0xa8261c,
  yellow: 0xcca326,
  blue: 0x2a5ca6,
  green: 0x2f7a4a,
  orange: 0xc8641e,
  paper: 0xe6e2d6,
  cloth: 0xb9c8c2,
  wood: 0x6a4e34
};
/** What's in the glass. */
export const LIQUIDS = [0x4cff70, 0x38c0ff, 0xffa830, 0xb84cff, 0xff3a58, 0x90ff38];

const lit = (hex: number, k: number): number => {
  const c = new THREE.Color().setHex(hex);
  const g = (v: number): number => Math.max(0, Math.min(255, Math.round(new THREE.Color(v, v, v).convertLinearToSRGB().r * 255)));
  return (g(c.r * k) << 16) | (g(c.g * k) << 8) | g(c.b * k);
};
/** The same numbers every time: the lab's always laid out the same. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The same surface, seen from its other side. */
function insideOut(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const f = g.toNonIndexed();
  for (const a of Object.values(f.attributes) as THREE.BufferAttribute[])
    for (let i = 0; i < a.count; i += 3)
      for (let c = 0; c < a.itemSize; c++) {
        const v = a.getComponent(i, c);
        a.setComponent(i, c, a.getComponent(i + 1, c));
        a.setComponent(i + 1, c, v);
      }
  const n = f.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return f;
}

// -------------------------------------------------------------- glassware

export type Glass = 'conical' | 'round' | 'beaker' | 'cylinder' | 'bottle' | 'amber' | 'volumetric' | 'wash' | 'petri';

export function glassware(k: LabKit, kind: Glass, colour: number, name: Print = 'buffer', fill = 0.6, N = 12): void {
  const f = Math.max(0.12, Math.min(1, fill));
  const n = Math.max(6, N - 3);
  if (kind === 'conical') {
    k.turn('glass', 0, [[0, 0], [0.058, 0], [0.066, 0.006], [0.066, 0.018], [0.021, 0.125], [0.0185, 0.14], [0.0185, 0.18], [0.024, 0.186], [0.0205, 0.19]], 0, 0, 0, N);
    const h = 0.012 + 0.075 * f;
    if (fill > 0) k.turn('fluid', colour, [[0, 0.004], [0.056, 0.004], [0.062, 0.016], [0.066 - 0.42 * (h - 0.018) - 0.003, h], [0, h]], 0, 0, 0, N);
    if (N > 9) k.print('ticks', 0.03, 0.07, 0, 0.068, 0.0475, -0.42);
  } else if (kind === 'round') {
    k.ring('matte', 0x9a7044, 0.036, 0.013, 0, 0.012, 0, HP, 0, 0, N, 5);
    k.turn('glass', 0, [[0, 0.012], [0.03, 0.018], [0.053, 0.042], [0.06, 0.07], [0.053, 0.1], [0.032, 0.122], [0.0165, 0.134], [0.0155, 0.185], [0.02, 0.19]], 0, 0, 0, N);
    const h = 0.03 + 0.055 * f;
    const r = Math.sqrt(Math.max(0, 0.057 ** 2 - (h - 0.07) ** 2));
    k.turn('fluid', colour, [[0, 0.015], [0.03, 0.021], [0.05, 0.043], [Math.max(r, 0.05), Math.min(h, 0.066)], [r, h], [0, h]], 0, 0, 0, N);
    k.turn('matte', 0x2b2622, [[0, 0.18], [0.0145, 0.18], [0.018, 0.21], [0, 0.21]], 0, 0, 0, n);
    k.hose('glass', 0, [[0, 0.2, 0], [0, 0.25, 0], [0.02, 0.275, 0], [0.06, 0.265, 0.01]], 0.0035, 10, 5);
  } else if (kind === 'beaker') {
    k.turn('glass', 0, [[0, 0], [0.04, 0], [0.045, 0.006], [0.045, 0.108], [0.05, 0.115], [0.047, 0.115], [0.0425, 0.105], [0.0425, 0.008], [0, 0.005]], 0, 0, 0, N);
    k.box('glass', 0, 0.02, 0.008, 0.02, 0.05, 0.112, 0, 0, 0, 0.35);
    k.cyl('fluid', colour, 0.0415, 0.0415, 0.075 * f, 0, 0.007 + 0.0375 * f, 0, 0, 0, 0, N);
    k.wrap('ticks', 0.0455, 0.08, 0.7, 0, 0.06, 0);
    k.rod('glass', 0, [-0.03, 0.01, 0.01], [0.055, 0.175, -0.01], 0.003, 5);
  } else if (kind === 'cylinder') {
    k.cyl('glass', 0, 0.034, 0.038, 0.01, 0, 0.005, 0, 0, 0, 0, 6);
    k.turn('glass', 0, [[0.016, 0.01], [0.0165, 0.24], [0.02, 0.247], [0.0175, 0.25]], 0, 0, 0, n);
    k.cyl('fluid', colour, 0.0145, 0.0145, 0.21 * f, 0, 0.012 + 0.105 * f, 0, 0, 0, 0, n);
    k.wrap('ticks', 0.0172, 0.19, 1.2, 0, 0.135, 0);
  } else if (kind === 'bottle' || kind === 'amber') {
    const amber = kind === 'amber';
    k.turn(amber ? 'fluid' : 'glass', 0x5c2c0a, [[0, 0], [0.036, 0], [0.041, 0.006], [0.041, 0.105], [0.034, 0.125], [0.019, 0.136], [0.018, 0.15]], 0, 0, 0, N);
    if (!amber) k.cyl('fluid', colour, 0.0385, 0.0385, 0.095 * f, 0, 0.005 + 0.0475 * f, 0, 0, 0, 0, N);
    k.cyl('satin', amber ? 0x1c1f22 : C.blue, 0.021, 0.0225, 0.026, 0, 0.158, 0, 0, 0, 0, N);
    k.ring('satin', amber ? 0x2c3034 : 0x3f78c8, 0.022, 0.0025, 0, 0.147, 0, HP, 0, 0, N, 4);
    k.wrap(name, 0.0417, 0.058, 1.9, 0, 0.058, 0);
  } else if (kind === 'volumetric') {
    k.turn('glass', 0, [[0, 0], [0.03, 0], [0.045, 0.02], [0.05, 0.045], [0.04, 0.075], [0.016, 0.1], [0.0095, 0.115], [0.0095, 0.245], [0.013, 0.25]], 0, 0, 0, N);
    k.turn('fluid', colour, [[0, 0.003], [0.028, 0.003], [0.043, 0.021], [0.047, 0.045], [0.038, 0.072], [0.014, 0.098], [0.0075, 0.115], [0.0075, 0.12 + 0.07 * f], [0, 0.12 + 0.07 * f]], 0, 0, 0, N);
    k.turn('satin', C.white, [[0, 0.24], [0.008, 0.24], [0.009, 0.258], [0.017, 0.264], [0.017, 0.274], [0, 0.276]], 0, 0, 0, n);
  } else if (kind === 'wash') {
    k.turn('satin', 0xc8d4d0, [[0, 0], [0.035, 0], [0.038, 0.006], [0.037, 0.12], [0.028, 0.142], [0.018, 0.148]], 0, 0, 0, N);
    k.cyl('satin', C.red, 0.02, 0.021, 0.022, 0, 0.158, 0, 0, 0, 0, N);
    k.hose('satin', 0xd8dedb, [[0, 0.165, 0], [0, 0.2, 0], [0.025, 0.222, 0], [0.075, 0.195, 0]], 0.004, 10, 5);
    k.wrap(name, 0.0385, 0.055, 1.8, 0, 0.066, 0);
  } else {
    for (let i = 0; i < 4; i++) {
      const o = [0, 0.004, -0.003, 0.002][i];
      k.cyl('glass', 0, 0.045, 0.045, 0.014, o, 0.008 + i * 0.016, -o, 0, 0, 0, N);
      k.cyl('fluid', i % 2 ? 0x9a3a2a : colour, 0.0425, 0.0425, 0.005, o, 0.005 + i * 0.016, -o, 0, 0, 0, N);
      k.ring('satin', 0xcfe0dc, 0.0452, 0.0011, o, 0.0152 + i * 0.016, -o, HP, 0, 0, N, 4);
    }
  }
}

/** A rack of capped sample tubes, `n` long, two deep. */
export function tubeRack(k: LabKit, n = 6, seed = 1): void {
  const r = dice(seed);
  const w = n * 0.034 + 0.03;
  const wire = 0xc9d2d6;
  for (const y of [0.012, 0.05, 0.088]) {
    k.box('satin', y < 0.02 ? C.blue : wire, w, 0.004, 0.084, 0, y, 0, 0, 0, 0, 0);
  }
  for (const s of [-1, 1]) k.box('satin', C.blue, 0.006, 0.1, 0.088, s * (w / 2), 0.05, 0);
  for (let i = 0; i < n; i++)
    for (const z of [-0.02, 0.02]) {
      if (r() < 0.14) continue;
      const x = (i - (n - 1) / 2) * 0.034;
      const c = LIQUIDS[Math.floor(r() * LIQUIDS.length)];
      const up = r() < 0.1 ? 0.02 : 0;
      k.turn('glass', 0, [[0, 0.014], [0.007, 0.017], [0.0095, 0.026], [0.0095, 0.13]], x, up, z, 8);
      k.cyl('fluid', c, 0.0082, 0.0065, 0.03 + r() * 0.05, x, 0.04 + up, z, 0, 0, 0, 8);
      if (r() < 0.8) k.cyl('satin', [C.red, 0x6a3a9a, C.blue, C.yellow][Math.floor(r() * 4)], 0.0112, 0.0105, 0.018, x, 0.134 + up, z, 0, 0, 0, 8);
    }
}

// ------------------------------------------------------------ instruments

/** A compound microscope: its foot, the curved arm, the stage with a slide on it, three objectives, two eyepieces. */
export function microscope(k: LabKit): void {
  const body = 0xb4bdb6;
  k.box('satin', body, 0.15, 0.035, 0.2, 0, 0.018, 0.01, 0, 0, 0, 0.012);
  k.box('satin', C.black, 0.152, 0.008, 0.202, 0, 0.005, 0.01, 0, 0, 0, 0);
  k.box('satin', body, 0.075, 0.03, 0.06, 0, 0.045, -0.065, 0, 0, 0, 0.01);
  // The lamp in the foot, and its brightness wheel
  k.cyl('satin', C.black, 0.024, 0.028, 0.018, 0, 0.044, 0.045, 0, 0, 0, 14);
  k.cyl('glow', 0xfff2d0, 0.017, 0.017, 0.002, 0, 0.0545, 0.045, 0, 0, 0, 12);
  k.cyl('satin', C.black, 0.012, 0.012, 0.01, 0.078, 0.022, 0.04, 0, 0, HP, 10);
  // The arm, bent back and over
  for (const [y, z, t, h] of [[0.095, -0.075, 0.05, 0.085], [0.165, -0.082, -0.1, 0.075], [0.225, -0.068, -0.32, 0.07]]) k.box('satin', body, 0.042, h, 0.048, 0, y, z, -t, 0, 0, 0.01);
  k.box('satin', body, 0.056, 0.036, 0.125, 0, 0.262, -0.008, 0, 0, 0, 0.012);
  // Coarse and fine focus, both sides
  for (const s of [-1, 1]) {
    k.cyl('satin', C.black, 0.024, 0.024, 0.02, s * 0.034, 0.085, -0.075, 0, 0, HP, 14);
    k.cyl('metal', C.steel, 0.012, 0.012, 0.014, s * 0.05, 0.085, -0.075, 0, 0, HP, 12);
  }
  // Stage, its clips, a slide with something on it, the condenser under
  k.box('satin', C.black, 0.13, 0.012, 0.115, 0, 0.128, 0.03);
  k.box('glass', 0, 0.075, 0.002, 0.026, 0, 0.1355, 0.045, 0, 0, 0, 0);
  k.box('fluid', 0xd04060, 0.016, 0.001, 0.014, 0, 0.1372, 0.045, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('metal', C.steel, 0.006, 0.0025, 0.05, s * 0.026, 0.138, 0.022, 0, s * 0.35, 0, 0);
  k.cyl('metal', C.steel, 0.018, 0.012, 0.03, 0, 0.107, 0.045, 0, 0, 0, 12);
  k.rod('metal', C.steel, [0.045, 0.122, 0.02], [0.045, 0.08, 0.02], 0.008);
  // Nosepiece and objectives
  k.cyl('metal', C.steel, 0.03, 0.027, 0.014, 0, 0.237, 0.036, 0.28, 0, 0, 16);
  const ob = (a: number, h: number, c: number): void => {
    k.in(0, 0.232, 0.036, 0.28, a, 0, () =>
      k.in(0, 0, 0.014, -0.28, 0, 0, () => {
        k.cyl('metal', C.steel, 0.009, 0.0085, h, 0, -h / 2, 0, 0, 0, 0, 10);
        k.cyl('satin', c, 0.0095, 0.0095, 0.004, 0, -h * 0.55, 0, 0, 0, 0, 10);
        k.cyl('metal', C.gun, 0.0085, 0.004, 0.01, 0, -h - 0.005, 0, 0, 0, 0, 10);
      }));
  };
  ob(0.3, 0.05, C.yellow);
  ob(2.4, 0.04, C.red);
  ob(4.5, 0.045, C.blue);
  // The head: a block, the two tubes off it toward whoever's looking
  k.in(0, 0.29, 0.0, 0, 0, 0, () => {
    k.cyl('satin', body, 0.027, 0.03, 0.026, 0, 0, 0.02, 0, 0, 0, 16);
    k.box('satin', body, 0.075, 0.045, 0.06, 0, 0.03, 0.02, 0.5, 0, 0, 0.012);
    for (const s of [-1, 1]) {
      k.rod('satin', C.black, [s * 0.027, 0.045, 0.035], [s * 0.031, 0.1, 0.085], 0.0125, 12);
      k.rod('satin', 0x24282a, [s * 0.031, 0.097, 0.082], [s * 0.0325, 0.117, 0.1], 0.016, 12);
      k.rod('glass', 0, [s * 0.0325, 0.1165, 0.0995], [s * 0.0327, 0.1185, 0.1013], 0.011, 10);
    }
  });
  k.hose('matte', C.rubber, [[0, 0.02, -0.09], [0.02, 0.006, -0.14], [0.09, 0.005, -0.17], [0.13, 0.005, -0.14]], 0.004, 12, 5);
}

/** A bench-top centrifuge: rounded housing, glass-ported lid, keys and a lit readout. */
export function centrifuge(k: LabKit): void {
  k.turn('satin', C.white, [[0, 0.014], [0.2, 0.014], [0.225, 0.03], [0.232, 0.15], [0.212, 0.2], [0.19, 0.212], [0, 0.212]], 0, 0, 0, 26);
  k.ring('satin', C.blue, 0.2295, 0.006, 0, 0.06, 0, HP, 0, 0, 26, 5);
  for (let i = 0; i < 4; i++) k.cyl('matte', C.rubber, 0.018, 0.022, 0.016, Math.cos(i * HP + 0.8) * 0.17, 0.008, Math.sin(i * HP + 0.8) * 0.17, 0, 0, 0, 8);
  // Lid: a rim, the smoked port, its catch and hinge
  k.turn('satin', 0x3f484c, [[0.198, 0.213], [0.198, 0.232], [0.18, 0.246], [0.07, 0.256], [0.07, 0.25], [0.06, 0.25]], 0, 0, 0, 26);
  k.cyl('satin', 0x0c1416, 0.068, 0.068, 0.005, 0, 0.251, 0, 0, 0, 0, 20);
  k.ring('metal', C.steel, 0.07, 0.005, 0, 0.256, 0, HP, 0, 0, 20, 5);
  k.box('satin', C.black, 0.07, 0.018, 0.04, 0, 0.227, 0.195, 0, 0, 0, 0.005);
  for (const s of [-1, 1]) k.cyl('metal', C.gun, 0.013, 0.013, 0.05, s * 0.07, 0.224, -0.195, 0, 0, HP, 10);
  // Panel
  k.box('satin', 0x23292c, 0.2, 0.082, 0.05, 0, 0.105, 0.207, -0.12, 0, 0, 0.01);
  k.in(0, 0.105, 0.2335, -0.12, 0, 0, () => {
    k.print('spin', 0.085, 0.038, -0.042, 0.012, 0, 0, 0, 0, true);
    for (let i = 0; i < 6; i++) k.box('satin', [0x8a9498, 0x8a9498, C.green, 0x8a9498, 0x8a9498, C.red][i], 0.018, 0.013, 0.006, 0.03 + (i % 3) * 0.024, 0.018 - Math.floor(i / 3) * 0.02, 0.001, 0, 0, 0, 0.003);
    k.leds([0x5dff7a, 0xffb040, 0x5dff7a], -0.07, -0.024, 0.0025, 0.016, 0.006, 0.006);
  });
}

/** An analytical balance: its glass draught shield, a pan with a boat of powder on it. */
export function balance(k: LabKit): void {
  k.box('satin', C.white, 0.21, 0.06, 0.29, 0, 0.038, 0, 0, 0, 0, 0.012);
  for (const x of [-0.08, 0.08]) for (const z of [-0.12, 0.12]) k.cyl('metal', C.steel, 0.012, 0.014, 0.012, x, 0.006, z, 0, 0, 0, 8);
  k.print('mass', 0.1, 0.034, -0.02, 0.05, 0.1452, 0, 0, 0, true);
  for (const s of [0.055, 0.082]) k.box('satin', C.blue, 0.02, 0.014, 0.005, s, 0.05, 0.146, 0, 0, 0, 0.002);
  k.box('satin', C.white, 0.2, 0.25, 0.02, 0, 0.19, -0.13, 0, 0, 0, 0.005);
  for (const s of [-1, 1]) {
    k.box('glass', 0, 0.003, 0.235, 0.2, s * 0.098, 0.187, -0.02, 0, 0, 0, 0);
    k.box('metal', C.steel, 0.007, 0.24, 0.007, s * 0.098, 0.188, 0.083);
    k.cyl('satin', C.black, 0.008, 0.008, 0.014, s * 0.104, 0.18, 0.05, 0, 0, HP, 8);
  }
  k.box('glass', 0, 0.195, 0.235, 0.003, 0, 0.187, 0.083, 0, 0, 0, 0);
  k.box('metal', C.steel, 0.204, 0.008, 0.215, 0, 0.307, -0.02);
  k.cyl('metal', C.steel, 0.045, 0.045, 0.004, 0, 0.086, -0.02, 0, 0, 0, 18);
  k.cyl('metal', C.steel, 0.008, 0.008, 0.02, 0, 0.076, -0.02);
  k.box('satin', C.paper, 0.045, 0.006, 0.032, 0, 0.0915, -0.02);
  k.turn('matte', 0xb48cff, [[0.013, 0.0945], [0.007, 0.101], [0, 0.104]], 0, 0, -0.02, 10);
}

/** A hotplate stirrer with a beaker going round on it. */
export function hotplate(k: LabKit, colour: number): void {
  k.box('satin', 0x8d9a98, 0.17, 0.075, 0.25, 0, 0.045, 0.01, 0, 0, 0, 0.012);
  k.box('satin', C.white, 0.165, 0.012, 0.165, 0, 0.093, -0.025, 0, 0, 0, 0.004);
  for (const s of [-1, 1]) {
    k.cyl('satin', C.black, 0.019, 0.022, 0.018, s * 0.045, 0.045, 0.142, HP, 0, 0, 14);
    k.box('satin', C.white, 0.003, 0.014, 0.003, s * 0.045, 0.053, 0.1515, 0, 0, 0, 0);
  }
  k.leds([0xff5030, 0x5dff7a], -0.008, 0.066, 0.1358, 0.016, 0.007, 0.007, 0);
  k.in(0, 0.099, -0.025, 0, 0.6, 0, () => {
    glassware(k, 'beaker', colour, 'buffer', 0.9);
    // The dip the stirrer pulls in it
    k.turn('fluid', lit(colour, 0.6), [[0.03, 0.0785], [0.014, 0.074], [0.006, 0.055]], 0, 0, 0, 12);
  }, 1.25);
  k.rod('metal', C.steel, [0.07, 0.09, -0.1], [0.07, 0.42, -0.1], 0.005);
  k.rod('metal', C.steel, [0.08, 0.36, -0.1], [-0.01, 0.36, -0.03], 0.004);
  k.rod('metal', C.steel, [-0.005, 0.37, -0.033], [-0.005, 0.16, -0.03], 0.003);
  k.box('satin', C.black, 0.022, 0.026, 0.022, 0.07, 0.36, -0.1);
}

/** A carousel of pipettes. */
export function pipettes(k: LabKit): void {
  k.turn('satin', C.white, [[0, 0], [0.085, 0], [0.088, 0.008], [0.03, 0.02], [0.012, 0.03], [0.012, 0.26], [0, 0.262]], 0, 0, 0, 16);
  k.cyl('satin', 0x3c4448, 0.06, 0.06, 0.012, 0, 0.225, 0, 0, 0, 0, 16);
  [C.yellow, C.blue, C.red, 0x6a3a9a, C.green].forEach((c, i) => {
    k.in(0, 0, 0, 0, (i / 5) * TAU, 0, () => {
      k.in(0, 0.235, 0.066, 0.05, 0, 0, () => {
        k.turn('satin', C.white, [[0.004, -0.11], [0.007, -0.05], [0.012, -0.03], [0.013, 0.05], [0.011, 0.066], [0, 0.068]], 0, 0, 0, 8);
        k.turn('satin', 0xd8dcd8, [[0.0015, -0.17], [0.0045, -0.11]], 0, 0, 0, 7);
        k.cyl('satin', c, 0.0085, 0.0085, 0.024, 0, 0.082, 0, 0, 0, 0, 8);
        k.box('satin', C.white, 0.012, 0.014, 0.032, 0, 0.055, 0.014, 0.3, 0, 0, 0.004);
        k.box('satin', c, 0.0135, 0.016, 0.004, 0, 0.0, 0.0125, 0, 0, 0, 0);
      });
    });
  });
}

/** A retort stand with a burette clamped to it, dripping into a flask. */
export function burette(k: LabKit, colour: number): void {
  k.box('satin', C.dark, 0.17, 0.018, 0.23, 0, 0.009, 0, 0, 0, 0, 0.005);
  k.rod('metal', C.steel, [0, 0.015, -0.08], [0, 0.7, -0.08], 0.0055, 8);
  for (const y of [0.42, 0.58]) {
    k.box('metal', C.gun, 0.022, 0.026, 0.024, 0, y, -0.08);
    k.rod('metal', C.steel, [0.012, y, -0.08], [0.034, y, -0.08], 0.004);
    k.rod('metal', C.steel, [0, y, -0.07], [0, y, 0.0], 0.0045);
    for (const s of [-1, 1]) k.rod('satin', C.red, [s * 0.004, y, 0.0], [s * 0.012, y, 0.045], 0.0035, 6);
  }
  k.turn('glass', 0, [[0.0075, 0.27], [0.0075, 0.72], [0.01, 0.726]], 0, 0, 0.03, 8);
  k.cyl('fluid', colour, 0.0062, 0.0062, 0.33, 0, 0.45, 0.03, 0, 0, 0, 8);
  k.wrap('ticks', 0.0079, 0.36, 1.6, 0, 0.5, 0.03);
  k.box('satin', C.white, 0.05, 0.007, 0.007, 0.012, 0.262, 0.03, 0, 0, 0.3, 0.002);
  k.turn('glass', 0, [[0.0014, 0.2], [0.0035, 0.225], [0.006, 0.265]], 0, 0, 0.03, 7);
  k.in(0, 0.018, 0.03, 0, 0.4, 0, () => glassware(k, 'conical', lit(colour, 0.7), 'buffer', 0.5));
}

/** A little incubator-shaker: smoked window, a lit readout, what's in there glowing. */
export function incubator(k: LabKit): void {
  k.box('satin', C.white, 0.4, 0.34, 0.34, 0, 0.185, 0, 0, 0, 0, 0.014);
  for (const x of [-0.16, 0.16]) for (const z of [-0.13, 0.13]) k.cyl('matte', C.rubber, 0.015, 0.018, 0.016, x, 0.008, z, 0, 0, 0, 8);
  k.box('satin', 0x4a565a, 0.27, 0.27, 0.02, -0.05, 0.185, 0.172, 0, 0, 0, 0.006);
  k.box('satin', 0x0a0f10, 0.225, 0.225, 0.004, -0.05, 0.185, 0.182, 0, 0, 0, 0);
  for (let i = 0; i < 3; i++) k.add('glow', lit([0xffa040, 0x90ff50, 0xffa040][i], 0.35), new THREE.PlaneGeometry(0.05, 0.03), -0.12 + i * 0.068, 0.145, 0.1845);
  k.box('glow', 0x5a2c08, 0.2, 0.006, 0.001, -0.05, 0.285, 0.1845, 0, 0, 0, 0);
  k.rod('metal', C.steel, [0.065, 0.11, 0.2], [0.065, 0.26, 0.2], 0.006);
  for (const y of [0.12, 0.25]) k.rod('metal', C.steel, [0.065, y, 0.18], [0.065, y, 0.2], 0.005);
  k.print('warm', 0.078, 0.034, 0.148, 0.3, 0.1712, 0, 0, 0, true);
  k.print('touch', 0.075, 0.05, 0.148, 0.24, 0.1712, 0, 0, 0, true);
  k.cyl('satin', C.black, 0.018, 0.02, 0.018, 0.148, 0.16, 0.178, HP, 0, 0, 14);
  k.print('barcode', 0.05, 0.025, 0.148, 0.09, 0.1712);
  for (let i = 0; i < 7; i++) k.box('satin', 0x8d9793, 0.004, 0.16, 0.18, 0.201, 0.19, -0.09 + i * 0.03, 0, 0, 0, 0);
}

/** A box of gloves, one half out of it. */
export function gloveBox(k: LabKit, box = 0x3c72c4, glove = 0x5a86d8): void {
  k.box('matte', box, 0.24, 0.09, 0.125, 0, 0.045, 0, 0, 0, 0, 0.002);
  k.box('matte', C.white, 0.2, 0.04, 0.0015, 0, 0.045, 0.0628, 0, 0, 0, 0);
  k.box('matte', 0x16181c, 0.11, 0.002, 0.045, 0, 0.0905, 0, 0, 0, 0, 0);
  const g = flesh([
    { a: [0, 0.07, 0], b: [0.01, 0.13, 0.005], ra: 0.024, rb: 0.03 },
    { a: [0.01, 0.13, 0.005], b: [0.05, 0.155, 0.01], ra: 0.016, rb: 0.008 },
    { a: [0.005, 0.135, 0], b: [0.03, 0.185, 0.02], ra: 0.013, rb: 0.007 },
    { a: [0, 0.135, 0], b: [0, 0.19, 0.03], ra: 0.013, rb: 0.007 },
    { a: [-0.01, 0.13, 0], b: [-0.03, 0.17, 0.035], ra: 0.012, rb: 0.006 }
  ], 0.0085);
  k.add('satin', glove, g);
}

export function sharpsBin(k: LabKit): void {
  k.box('satin', C.yellow, 0.16, 0.2, 0.13, 0, 0.1, 0, 0, 0, 0, 0.012);
  k.box('satin', 0x9a2218, 0.17, 0.03, 0.14, 0, 0.212, 0, 0, 0, 0, 0.008);
  k.cyl('satin', 0x16181a, 0.035, 0.035, 0.006, 0, 0.228, 0.01, 0, 0, 0, 14);
  k.print('sharps', 0.11, 0.11, 0, 0.1, 0.0665);
  k.rod('metal', C.steel, [0.015, 0.2, 0.015], [-0.03, 0.29, 0.03], 0.002, 5);
  k.rod('satin', C.white, [-0.03, 0.29, 0.03], [-0.042, 0.315, 0.034], 0.006, 7);
}

export function clipboard(k: LabKit, p: Print): void {
  k.box('matte', 0x74512e, 0.23, 0.005, 0.32, 0, 0.0025, 0, 0, 0, 0, 0);
  k.box('matte', C.paper, 0.205, 0.004, 0.285, 0, 0.007, 0.008, 0, 0.02, 0, 0);
  k.print(p, 0.205, 0.285, 0, 0.0095, 0.008, -HP, 0, 0.02);
  k.box('metal', C.steel, 0.1, 0.008, 0.03, 0, 0.013, -0.142, 0, 0, 0, 0.002);
  k.cyl('metal', C.steel, 0.006, 0.006, 0.09, 0, 0.018, -0.152, 0, 0, HP, 8);
}

/** A bound notebook lying open, a pen across it. */
export function notebook(k: LabKit): void {
  k.box('matte', 0x23303f, 0.31, 0.006, 0.215, 0, 0.003, 0);
  for (const s of [-1, 1]) {
    k.box('matte', C.paper, 0.146, 0.012, 0.2, s * 0.075, 0.011, 0, 0, 0, s * -0.05, 0.002);
    k.print(s < 0 ? 'noteA' : 'noteC', 0.14, 0.196, s * 0.075, 0.0178, 0, -HP, s * 0.05);
  }
  k.rod('satin', 0x1c3f9a, [0.02, 0.027, 0.04], [0.13, 0.025, -0.02], 0.004, 7);
  k.rod('metal', C.steel, [0.13, 0.025, -0.02], [0.142, 0.025, -0.0265], 0.003, 6, 0.001);
}

export function mugOf(k: LabKit, colour: number): void {
  k.turn('satin', colour, [[0, 0], [0.034, 0], [0.039, 0.005], [0.041, 0.094], [0.037, 0.094], [0.035, 0.012], [0, 0.012]], 0, 0, 0, 16);
  k.ring('satin', colour, 0.024, 0.0055, 0.04, 0.05, 0, 0, 0, -HP, 12, 6, Math.PI);
  k.cyl('satin', 0x2a170c, 0.036, 0.036, 0.002, 0, 0.076, 0, 0, 0, 0, 14);
}

/** An ice bucket of samples. */
export function iceBucket(k: LabKit): void {
  k.turn('satin', C.blue, [[0, 0], [0.09, 0], [0.12, 0.15], [0.128, 0.155], [0.128, 0.165], [0.114, 0.165], [0.1, 0.09]], 0, 0, 0, 18);
  const r = dice(9);
  for (let i = 0; i < 34; i++) {
    const a = r() * TAU;
    const d = Math.sqrt(r()) * 0.095;
    k.add('satin', 0xcfe8f2, new THREE.OctahedronGeometry(0.018 + r() * 0.012, 0), Math.cos(a) * d, 0.135 + r() * 0.018, Math.sin(a) * d, r() * 3, r() * 3, 0);
  }
  for (let i = 0; i < 5; i++) {
    const a = i * 1.3;
    k.in(Math.cos(a) * 0.055, 0.1, Math.sin(a) * 0.055, Math.sin(a) * 0.3, 0, Math.cos(a) * -0.3, () => {
      k.cyl('fluid', LIQUIDS[i], 0.009, 0.009, 0.05, 0, 0.055, 0, 0, 0, 0, 8);
      k.cyl('satin', [C.red, C.yellow, C.white, C.green, 0x6a3a9a][i], 0.0115, 0.0115, 0.016, 0, 0.087, 0, 0, 0, 0, 8);
    });
  }
}

/** A Bunsen burner, lit: the blue cone and the paler one round it. */
export function bunsen(k: LabKit): void {
  k.turn('metal', C.gun, [[0, 0], [0.045, 0], [0.045, 0.01], [0.016, 0.02], [0.012, 0.03]], 0, 0, 0, 14);
  k.cyl('metal', C.brass, 0.0095, 0.0095, 0.11, 0, 0.08, 0, 0, 0, 0, 10);
  k.cyl('metal', C.steel, 0.013, 0.013, 0.022, 0, 0.045, 0, 0, 0, 0, 10);
  k.hose('matte', 0xa84a20, [[0.03, 0.02, 0], [0.09, 0.014, 0.01], [0.16, 0.008, -0.05], [0.2, 0.008, -0.16]], 0.007, 14, 6);
  k.turn('glow', 0x2a70ff, [[0.008, 0.136], [0.0075, 0.15], [0, 0.178]], 0, 0, 0, 8);
  k.turn('fluid', 0x5a9aff, [[0.0095, 0.136], [0.013, 0.16], [0.008, 0.2], [0, 0.235]], 0, 0, 0, 8);
}

/** Things to stand on a bench, for wherever there's room: how wide each is, and how to make it. */
export const BENCHTOP: Record<string, { w: number; make: (k: LabKit, c: number, seed: number) => void }> = {
  microscope: { w: 0.26, make: (k) => microscope(k) },
  rack: { w: 0.3, make: (k, _c, s) => tubeRack(k, 6, s) },
  conical: { w: 0.18, make: (k, c) => glassware(k, 'conical', c, 'buffer', 0.7) },
  round: { w: 0.16, make: (k, c) => glassware(k, 'round', c, 'buffer', 0.6) },
  beaker: { w: 0.16, make: (k, c) => glassware(k, 'beaker', c, 'buffer', 0.7) },
  cylinder: { w: 0.12, make: (k, c) => glassware(k, 'cylinder', c, 'buffer', 0.7) },
  petri: { w: 0.14, make: (k) => glassware(k, 'petri', 0xd8b878) },
  centrifuge: { w: 0.52, make: (k) => centrifuge(k) },
  balance: { w: 0.28, make: (k) => balance(k) },
  hotplate: { w: 0.26, make: (k, c) => hotplate(k, c) },
  pipettes: { w: 0.24, make: (k) => pipettes(k) },
  burette: { w: 0.24, make: (k, c) => burette(k, c) },
  incubator: { w: 0.46, make: (k) => incubator(k) },
  gloves: { w: 0.28, make: (k) => gloveBox(k) },
  sharps: { w: 0.2, make: (k) => sharpsBin(k) },
  notebook: { w: 0.36, make: (k) => notebook(k) },
  ice: { w: 0.28, make: (k) => iceBucket(k) },
  bunsen: { w: 0.2, make: (k) => bunsen(k) },
  bottles: {
    w: 0.32,
    make: (k, c, s) => {
      const n: Print[] = ['k6', 'naoh', 'acetone', 'saline', 'buffer', 'marrow'];
      k.in(-0.09, 0, -0.02, 0, 0.2, 0, () => glassware(k, 'bottle', c, n[s % 6], 0.8));
      k.in(0.01, 0, 0.03, 0, -0.3, 0, () => glassware(k, 'amber', c, n[(s + 2) % 6]));
      k.in(0.1, 0, -0.03, 0, 0.1, 0, () => glassware(k, 'wash', c, 'ethanol'));
    }
  }
};

// ------------------------------------------------------------------- bench

/** A row of cupboard and drawer fronts on the carcass of a bench or the island: 0.6 m to a unit. */
function fronts(k: LabKit, len: number, z: number, top: number, seed: number, paint = C.enamel): void {
  const r = dice(seed);
  const n = Math.max(1, Math.round(len / 0.6));
  const w = len / n;
  const bot = 0.12;
  const H = top - 0.03 - bot;
  const pull = (x: number, y: number, zz: number, long: number, up = false): void => {
    const a: P3 = up ? [x, y - long / 2, zz + 0.032] : [x - long / 2, y, zz + 0.032];
    const b: P3 = up ? [x, y + long / 2, zz + 0.032] : [x + long / 2, y, zz + 0.032];
    k.rod('metal', C.steel, a, b, 0.006, 7);
    for (const e of [a, b]) k.rod('metal', C.steel, [e[0] + (up ? 0 : e === a ? 0.012 : -0.012), e[1] + (up ? (e === a ? 0.012 : -0.012) : 0), zz], [e[0] + (up ? 0 : e === a ? 0.012 : -0.012), e[1] + (up ? (e === a ? 0.012 : -0.012) : 0), zz + 0.032], 0.005, 6);
  };
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + w * (i + 0.5);
    const kind = r();
    if (kind < 0.5) {
      // Drawers: a shallow one, two deep; now and then one not pushed home
      let y = bot + H;
      for (const h of [0.17, 0.25, H - 0.42]) {
        const out = r() < 0.12 ? 0.05 + r() * 0.07 : 0;
        k.box('satin', paint, w - 0.014, h - 0.012, 0.02, x, y - h / 2, z + 0.01 + out, 0, 0, 0, 0.004);
        if (out) for (const s of [-1, 1]) k.box('satin', C.enamelDark, 0.012, h - 0.05, out, x + s * (w / 2 - 0.03), y - h / 2, z + out / 2, 0, 0, 0, 0);
        pull(x, y - h / 2 + 0.02, z + 0.02 + out, 0.16);
        if (h < 0.26 && r() < 0.8) {
          k.box('metal', C.gun, 0.074, 0.03, 0.003, x, y - h / 2 - 0.028, z + 0.021 + out, 0, 0, 0, 0);
          k.print(r() < 0.5 ? 'barcode' : 'saline', 0.064, 0.022, x, y - h / 2 - 0.028, z + 0.0232 + out);
        }
        y -= h;
      }
    } else {
      // A pair of doors, or one, hinges showing
      const two = r() < 0.6;
      for (const s of two ? [-1, 1] : [0]) {
        const dw = two ? w / 2 - 0.009 : w - 0.014;
        const dx = x + (s * w) / 4;
        k.box('satin', paint, dw, H - 0.012, 0.02, dx, bot + H / 2, z + 0.01, 0, 0, 0, 0.004);
        k.box('satin', lit(paint, 0.82), dw - 0.09, H - 0.14, 0.004, dx, bot + H / 2, z + 0.021, 0, 0, 0, 0.0018);
        const hx = dx + (two ? -s : 1) * (dw / 2 - 0.03);
        pull(hx, bot + H * 0.72, z + 0.02, 0.15, true);
        for (const y of [0.18, 0.82]) k.cyl('metal', C.gun, 0.006, 0.006, 0.05, dx + (two ? s : -1) * (dw / 2 + 0.002), bot + H * y, z + 0.018, 0, 0, 0, 6);
      }
      if (r() < 0.35) k.print(r() < 0.5 ? 'food' : 'sharps', two ? 0.1 : 0.12, 0.08, x - (two ? w / 4 : 0.08), bot + H * 0.62, z + 0.0235);
    }
  }
}

/** A swan-necked lab tap with its two levers, over an inset steel basin `w` × `d` in a top at y. */
export function sink(k: LabKit, y: number, w: number, d: number): void {
  // (a shadowed well: four sloping walls and a floor, below the rim)
  const deep = 0.16;
  for (const s of [-1, 1]) {
    k.box('metal', 0x8b9499, 0.012, 0.012, d + 0.024, s * (w / 2 + 0.006), y + 0.006, 0, 0, 0, 0, 0.003);
    k.box('metal', 0x8b9499, w + 0.024, 0.012, 0.012, 0, y + 0.006, s * (d / 2 + 0.006), 0, 0, 0, 0.003);
  }
  const q = (a: P3, b: P3, c: P3, e: P3, col: number): void => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...e], 3));
    g.computeVertexNormals();
    k.add('metal', col, g);
  };
  void deep;
  // Drawn as a tray standing just proud of the top: the steps of it painted darker as they go in
  q([-w / 2, y + 0.004, d / 2], [w / 2, y + 0.004, d / 2], [w / 2, y + 0.004, -d / 2], [-w / 2, y + 0.004, -d / 2], 0x4c5357);
  q([-w / 2 + 0.035, y + 0.0055, d / 2 - 0.035], [w / 2 - 0.035, y + 0.0055, d / 2 - 0.035], [w / 2 - 0.035, y + 0.0055, -d / 2 + 0.035], [-w / 2 + 0.035, y + 0.0055, -d / 2 + 0.035], 0x23282b);
  k.print('drain', 0.075, 0.075, 0.03, y + 0.0075, 0.02, -HP);
  k.cyl('metal', C.steel, 0.03, 0.034, 0.02, 0, y + 0.02, -d / 2 - 0.05, 0, 0, 0, 14);
  k.hose('metal', C.steel, [[0, y + 0.02, -d / 2 - 0.05], [0, y + 0.3, -d / 2 - 0.05], [0, y + 0.42, -d / 2 + 0.01], [0, y + 0.4, -d / 2 + 0.1], [0, y + 0.31, -d / 2 + 0.12]], 0.012, 22, 8);
  k.cyl('metal', C.gun, 0.014, 0.012, 0.03, 0, y + 0.3, -d / 2 + 0.12, 0, 0, 0, 10);
  for (const s of [-1, 1]) {
    k.cyl('metal', C.steel, 0.012, 0.014, 0.05, s * 0.09, y + 0.025, -d / 2 - 0.05, 0, 0, 0, 10);
    k.box('satin', s < 0 ? C.red : C.blue, 0.014, 0.012, 0.075, s * 0.09, y + 0.056, -d / 2 - 0.02, -0.12, s * 0.3, 0, 0.004);
  }
  k.turn('glow', 0x9adcff, [[0, y + 0.19], [0.003, y + 0.2], [0, y + 0.212]], 0, 0, -d / 2 + 0.12, 6);
}

/** Brass gas and air taps, in a pair. */
function gasTap(k: LabKit): void {
  k.turn('metal', C.brass, [[0, 0], [0.024, 0], [0.024, 0.008], [0.012, 0.016], [0.012, 0.08], [0.016, 0.086], [0.016, 0.1], [0, 0.104]], 0, 0, 0, 12);
  for (const s of [-1, 1]) {
    k.rod('metal', C.brass, [0, 0.07, 0], [s * 0.055, 0.075, 0.02], 0.007, 8);
    k.rod('metal', C.brass, [s * 0.055, 0.075, 0.02], [s * 0.085, 0.07, 0.032], 0.0055, 8, 0.0035);
    k.box('satin', s < 0 ? C.yellow : C.blue, 0.012, 0.03, 0.01, s * 0.045, 0.1, 0.016, 0, 0, s * 0.3, 0.003);
  }
}

/**
 * A wall bench, `len` long, 0.8 deep, its top at 0.945: cupboards and
 * drawers, taps and sockets along the back, a shelf over it with a strip of
 * light under its edge, and on both whatever's listed.
 */
export function bench(k: LabKit, len: number, seed: number, items: string[], o: { sink?: number; ajar?: boolean } = {}): void {
  const r = dice(seed);
  k.box('satin', C.black, len - 0.08, 0.1, 0.66, 0, 0.05, -0.02, 0, 0, 0, 0);
  k.box('satin', C.enamelDark, len - 0.02, 0.8, 0.74, 0, 0.5, -0.02, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('satin', C.enamel, 0.025, 0.88, 0.78, s * (len / 2 - 0.012), 0.46, -0.005, 0, 0, 0, 0.004);
  k.in(0, 0, 0, 0, 0, 0, () => fronts(k, len - 0.05, 0.35, 0.905, seed));
  // The top, its rolled front edge, the splash behind
  k.slab('satin', C.epoxy, len, 0.036, 0.8, 0, 0.927, 0, 0.12);
  k.add('satin', C.epoxy, new THREE.CylinderGeometry(0.018, 0.018, len, 8, Math.round(len / 0.2)), 0, 0.927, 0.4, 0, 0, HP);
  k.slab('satin', 0x262c2e, len, 0.14, 0.02, 0, 1.01, -0.385, 0.15);
  // Trunking: sockets, taps
  k.slab('satin', C.white, len, 0.1, 0.05, 0, 1.24, -0.385, 0.2);
  for (let x = -len / 2 + 0.35; x < len / 2 - 0.2; x += 0.8) {
    k.box('satin', 0xe2e6e2, 0.15, 0.084, 0.008, x, 1.24, -0.357, 0, 0, 0, 0.003);
    for (const s of [-1, 1]) {
      k.box('matte', C.black, 0.006, 0.014, 0.002, x + s * 0.036 - 0.01, 1.243, -0.3525, 0, 0, 0, 0);
      k.box('matte', C.black, 0.006, 0.014, 0.002, x + s * 0.036 + 0.01, 1.243, -0.3525, 0, 0, 0, 0);
      k.box('satin', s > 0 && r() < 0.5 ? C.red : 0xc2c8c4, 0.014, 0.012, 0.004, x + s * 0.036, 1.266, -0.352, 0, 0, 0, 0);
    }
    if (r() < 0.45) {
      k.box('satin', C.black, 0.034, 0.034, 0.03, x + 0.036, 1.238, -0.34, 0, 0, 0, 0.006);
      k.hose('matte', C.rubber, [[x + 0.036, 1.225, -0.33], [x + 0.05, 1.1, -0.31], [x + 0.12, 0.965, -0.3], [x + 0.2, 0.952, -0.24]], 0.0045, 12, 5);
    }
  }
  for (let x = -len / 2 + 0.75; x < len / 2 - 0.4; x += 1.6) k.in(x, 0.945, -0.31, 0, 0, 0, () => gasTap(k));
  // Shelf: brackets off the wall, a rail along its front so nothing walks off it
  k.slab('metal', 0xa0a9ae, len, 0.022, 0.28, 0, 1.74, -0.27, 0.2);
  k.slab('satin', C.enamel, len, 0.05, 0.014, 0, 1.745, -0.127, 0.25);
  for (let i = 0; i <= Math.round(len / 1.1); i++) {
    const x = -len / 2 + 0.08 + (i * (len - 0.16)) / Math.round(len / 1.1);
    k.box('satin', C.enamelDark, 0.02, 0.26, 0.02, x, 1.61, -0.4, 0, 0, 0, 0);
    k.rod('satin', C.enamelDark, [x, 1.5, -0.395], [x, 1.722, -0.16], 0.009, 5);
    k.rod('metal', C.steel, [x, 1.75, -0.14], [x, 1.83, -0.14], 0.004, 6);
  }
  k.rod('metal', C.steel, [-len / 2 + 0.05, 1.82, -0.14], [len / 2 - 0.05, 1.82, -0.14], 0.004, 6);
  // The strip under it
  k.box('satin', C.white, len * 0.86, 0.026, 0.05, 0, 1.716, -0.19, 0, 0, 0, 0.005);
  k.box('glow', 0xe6f6ff, len * 0.84, 0.007, 0.03, 0, 1.7, -0.19, 0, 0, 0, 0);
  // On the shelf
  const names: Print[] = ['acetone', 'ethanol', 'k6', 'naoh', 'saline', 'buffer', 'marrow', 'growth'];
  const kinds: Glass[] = ['bottle', 'amber', 'conical', 'bottle', 'round', 'amber', 'cylinder', 'volumetric', 'bottle', 'beaker', 'wash'];
  for (let x = -len / 2 + 0.12; x < len / 2 - 0.1; ) {
    const q = r();
    if (q < 0.1) {
      // Files, one leaning
      const n = 3 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) k.box('matte', [C.red, C.green, 0x2b3f66, 0x6a5a34, 0x3c4246][Math.floor(r() * 5)], 0.036, 0.25 - r() * 0.02, 0.2, x + i * 0.04, 1.752 + 0.125, -0.28, 0, 0, i === n - 1 ? -0.16 : 0, 0.003);
      x += n * 0.04 + 0.1;
      continue;
    }
    if (q < 0.2) {
      jar(k, x + 0.05, 1.752, -0.27, Math.floor(r() * 4), r() * 6);
      x += 0.19;
      continue;
    }
    if (q < 0.86) {
      const kind = kinds[Math.floor(r() * kinds.length)];
      k.in(x, 1.752, -0.28 + (r() - 0.5) * 0.06, 0, (r() - 0.5) * 0.7, 0, () => glassware(k, kind, LIQUIDS[Math.floor(r() * 6)], names[Math.floor(r() * 8)], 0.35 + r() * 0.6, 8));
    }
    x += 0.115 + r() * 0.05;
  }
  // On the top
  let x = -len / 2 + 0.2;
  items.forEach((name, i) => {
    const it = BENCHTOP[name];
    if (!it) return;
    x += it.w / 2 + 0.02;
    if (o.sink !== undefined && Math.abs(x - o.sink) < 0.36 + it.w / 2) x = o.sink + 0.38 + it.w / 2;
    if (x + it.w / 2 > len / 2) return;
    k.in(x, 0.945, 0.02 + (r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.5, 0, () => it.make(k, LIQUIDS[(i * 5 + seed) % 6], seed + i));
    x += it.w / 2 + 0.03 + r() * 0.05;
  });
  if (o.sink !== undefined) k.in(o.sink, 0, 0.04, 0, 0, 0, () => sink(k, 0.945, 0.46, 0.4));
}

/** A jar with something kept in it: an eye, a hand, a coil, a heart. */
export function jar(k: LabKit, x: number, y: number, z: number, what: number, ry = 0): void {
  k.in(x, y, z, 0, ry, 0, () => {
    k.turn('glass', 0, [[0, 0], [0.055, 0], [0.06, 0.006], [0.06, 0.15], [0.05, 0.165], [0.05, 0.172]], 0, 0, 0, 14);
    k.cyl('satin', 0x3a4044, 0.055, 0.055, 0.018, 0, 0.18, 0, 0, 0, 0, 14);
    k.add('satin', [0xd8b8a0, 0xb48a76, 0xa0b088, 0xa84a44][what % 4], specimenInJar(what % 4), 0, 0.012, 0);
    k.wrap('marrow', 0.0606, 0.04, 0.95, 0, 0.032, 0);
  });
}
const jarGeo: THREE.BufferGeometry[] = [];
function specimenInJar(i: number): THREE.BufferGeometry {
  if (jarGeo[i]) return jarGeo[i];
  let L: Lump[];
  if (i === 0) {
    // Eyes, their nerves still on
    L = [];
    for (const [x, y, z] of [[-0.018, 0.024, 0.012], [0.02, 0.03, -0.01], [0.002, 0.068, 0.006]] as P3[]) L.push({ a: [x, y, z], ra: 0.021, k: 0.004 }, { a: [x, y + 0.012, z - 0.012], b: [x * 0.4, y + 0.052, z - 0.02], ra: 0.006, rb: 0.003, k: 0.01 });
  } else if (i === 1) {
    // A hand, six fingers
    L = [{ a: [0, 0.03, 0], b: [0, 0.058, 0.004], ra: 0.021, rb: 0.024, k: 0.012 }];
    for (let f = 0; f < 6; f++) {
      const u = (f - 2.5) / 2.5;
      L.push({ a: [u * 0.021, 0.066, 0.002], b: [u * 0.03, 0.098 - u * u * 0.012, 0.016], ra: 0.0072, rb: 0.0058, k: 0.008 }, { a: [u * 0.03, 0.098 - u * u * 0.012, 0.016], b: [u * 0.03, 0.122 - u * u * 0.02, 0.006], ra: 0.0062, rb: 0.0045, k: 0.004 });
    }
  } else if (i === 2) {
    // A coil of something with a head
    L = [];
    let was: P3 = [0.03, 0.02, 0];
    for (let s = 1; s <= 18; s++) {
      const a = s * 0.75;
      const to: P3 = [Math.cos(a) * 0.031, 0.02 + s * 0.0052, Math.sin(a) * 0.031];
      L.push({ a: was, b: to, ra: 0.0085 + 0.004 * Math.sin((s / 18) * Math.PI), rb: 0.0085, k: 0.004 });
      was = to;
    }
    L.push({ a: was, b: [was[0] * 0.2, was[1] + 0.012, was[2] * 0.2], ra: 0.014, rb: 0.008, k: 0.01 });
  } else {
    L = [{ a: [-0.012, 0.055, 0], b: [0.004, 0.03, 0.006], ra: 0.026, rb: 0.014 }, { a: [0.016, 0.06, 0.004], b: [0.006, 0.03, 0.006], ra: 0.022, rb: 0.012 }, { a: [0, 0.075, 0], b: [0.008, 0.112, -0.004], ra: 0.011, rb: 0.009, k: 0.012 }, { a: [-0.012, 0.078, 0.004], b: [-0.03, 0.105, 0], ra: 0.008, rb: 0.007, k: 0.01 }];
  }
  return (jarGeo[i] = flesh(L, i === 1 ? 0.0062 : 0.0074));
}

// -------------------------------------------------------- the desk, seats

/** A steel tanker desk, its sitter on +Z, top at 0.905. */
export function steelDesk(k: LabKit): void {
  const paint = 0x5f6d68;
  k.box('satin', C.epoxy, 1.8, 0.032, 0.85, 0, 0.889, 0, 0, 0, 0, 0.008);
  k.box('metal', C.steel, 1.812, 0.014, 0.862, 0, 0.879, 0, 0, 0, 0, 0.004);
  k.box('satin', paint, 1.74, 0.07, 0.79, 0, 0.838, 0, 0, 0, 0, 0.004);
  // Modesty panel, pressed; the far side of it
  k.box('satin', paint, 1.66, 0.46, 0.02, 0, 0.58, -0.37, 0, 0, 0, 0.004);
  for (const s of [-1, 0, 1]) k.box('satin', lit(paint, 0.8), 0.46, 0.34, 0.008, s * 0.54, 0.58, -0.382, 0, 0, 0, 0.003);
  // The pedestal of drawers, on the right of whoever sits
  k.box('satin', lit(paint, 0.7), 0.46, 0.66, 0.74, 0.62, 0.47, 0, 0, 0, 0, 0.004);
  let y = 0.79;
  for (const h of [0.15, 0.2, 0.29]) {
    k.box('satin', paint, 0.44, h - 0.012, 0.02, 0.62, y - h / 2, 0.378, 0, 0, 0, 0.005);
    k.box('metal', C.steel, 0.13, 0.022, 0.012, 0.62, y - h / 2 + 0.02, 0.394, 0, 0, 0, 0.004);
    k.box('satin', C.black, 0.11, 0.01, 0.006, 0.62, y - h / 2 + 0.012, 0.396, 0, 0, 0, 0);
    k.box('satin', C.paper, 0.06, 0.02, 0.003, 0.62, y - h / 2 - 0.022, 0.389, 0, 0, 0, 0);
    y -= h;
  }
  k.cyl('metal', C.steel, 0.009, 0.009, 0.008, 0.8, 0.762, 0.39, HP, 0, 0, 10);
  // Centre drawer, a crack open
  k.box('satin', paint, 0.9, 0.075, 0.02, -0.1, 0.8, 0.395, 0, 0, 0, 0.004);
  k.box('metal', C.steel, 0.14, 0.014, 0.012, -0.1, 0.8, 0.41, 0, 0, 0, 0.004);
  // Legs: square tube, on adjusters
  for (const x of [-0.82, 0.82]) for (const z of [-0.36, 0.36]) {
    k.box('metal', 0x98a2a8, 0.045, 0.82, 0.045, x, 0.44, z, 0, 0, 0, 0.006);
    k.cyl('matte', C.rubber, 0.02, 0.026, 0.03, x, 0.015, z, 0, 0, 0, 10);
  }
  for (const x of [-0.82]) k.box('metal', 0x98a2a8, 0.03, 0.03, 0.68, x, 0.2, 0, 0, 0, 0, 0.005);
}

/** What's lying about on it (at the top's height). */
export function deskClutter(k: LabKit): void {
  // A blotter, worn
  k.box('matte', 0x1d2a24, 0.62, 0.003, 0.4, -0.05, 0.0015, 0.16, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('matte', 0x3a2a1e, 0.05, 0.005, 0.4, -0.05 + s * 0.29, 0.0025, 0.16, 0, 0, 0, 0);
  // The lamp: weighted foot, two sprung arms, a turned shade with the bulb in it
  k.in(0.65, 0, -0.27, 0, 0, 0, () => {
    k.turn('satin', 0x26302c, [[0, 0], [0.095, 0], [0.095, 0.012], [0.03, 0.028], [0.012, 0.036], [0, 0.036]], 0, 0, 0, 20);
    k.cyl('metal', C.brass, 0.014, 0.014, 0.014, 0, 0.04, 0, 0, 0, 0, 10);
    for (const s of [-1, 1]) {
      k.rod('metal', C.steel, [s * 0.01, 0.045, 0], [-0.06 + s * 0.01, 0.3, 0.02], 0.004, 6);
      k.rod('metal', C.steel, [-0.06 + s * 0.01, 0.3, 0.02], [-0.13 + s * 0.006, 0.47, 0.2], 0.004, 6);
    }
    k.cyl('metal', C.brass, 0.011, 0.011, 0.036, -0.06, 0.3, 0.02, 0, 0, HP, 10);
    k.rod('metal', C.gun, [0, 0.1, 0.0], [-0.05, 0.24, 0.015], 0.0065, 7);
    k.cyl('metal', C.brass, 0.011, 0.011, 0.03, -0.13, 0.47, 0.2, 0, 0, HP, 10);
    k.in(-0.13, 0.455, 0.215, -0.72, 0, 0, () => {
      k.turn('satin', 0x2f5a48, [[0.1, -0.078], [0.104, -0.076], [0.05, 0.0], [0.036, 0.04], [0.024, 0.05], [0, 0.052]], 0, 0, 0, 20);
      k.turn('satin', C.white, [[0.02, 0.03], [0.048, -0.002], [0.1, -0.0765]], 0, 0, 0, 20);
      k.ball('glow', 0xffe2ae, 0.03, 0, -0.03, 0, 1, 1.15, 1, 12);
      k.cyl('metal', C.brass, 0.013, 0.016, 0.03, 0, 0.012, 0, 0, 0, 0, 10);
    });
    k.hose('matte', C.rubber, [[0, 0.01, -0.09], [0.03, 0.004, -0.13], [0.12, 0.004, -0.14], [0.16, -0.02, -0.155], [0.17, -0.3, -0.17]], 0.004, 16, 5);
  });
  // Case files, papers coming out of them
  const r = dice(31);
  for (let i = 0; i < 5; i++)
    k.in(0.13 + (r() - 0.5) * 0.04, 0.003 + i * 0.021, -0.22, 0, (r() - 0.5) * 0.34, 0, () => {
      k.box('matte', [0xc4a25c, 0x9a7b46, 0xb8b09a, 0xc4a25c, 0x8a3a30][i], 0.32, 0.004, 0.235, 0, 0.002, 0, 0, 0, 0, 0);
      k.box('matte', C.paper, 0.305, 0.011, 0.22, 0.008, 0.01, 0.004, 0, 0.02, 0, 0);
      k.box('matte', [0xc4a25c, 0x9a7b46, 0xb8b09a, 0xc4a25c, 0x8a3a30][i], 0.32, 0.003, 0.235, 0, 0.0175, 0, 0, 0, -0.012, 0);
      k.box('matte', 0xe2dcc4, 0.07, 0.003, 0.018, -0.1 + i * 0.045, 0.0175, 0.124, 0, 0, 0, 0);
      if (i === 4) k.print('barcode', 0.075, 0.036, 0.09, 0.0195, 0.06, -HP);
    });
  // A pen pot, a stapler, a telephone, a photo frame, pills
  k.in(-0.82, 0, 0.02, 0, 0, 0, () => {
    k.turn('metal', C.gun, [[0, 0], [0.036, 0], [0.038, 0.1], [0.034, 0.1], [0.033, 0.006]], 0, 0, 0, 14);
    for (const [a, c, t] of [[0.3, C.blue, 0.16], [2.2, C.red, 0.2], [4.1, 0xd8b030, 0.14], [5.2, C.black, 0.22]]) k.rod('satin', c, [Math.cos(a) * 0.012, 0.01, Math.sin(a) * 0.012], [Math.cos(a) * (0.03 + t * 0.06), 0.17, Math.sin(a) * (0.03 + t * 0.06)], 0.0038, 6);
  });
  k.in(0.3, 0, 0.3, 0, -0.5, 0, () => {
    k.box('satin', C.black, 0.032, 0.012, 0.13, 0, 0.006, 0, 0, 0, 0, 0.004);
    k.box('satin', C.red, 0.03, 0.022, 0.125, 0, 0.038, 0.002, 0.1, 0, 0, 0.008);
    k.box('metal', C.steel, 0.024, 0.01, 0.11, 0, 0.023, 0.003, 0.08, 0, 0, 0);
  });
  k.in(-0.72, 0, 0.26, 0, 0.35, 0, () => {
    k.box('satin', 0x1c2022, 0.2, 0.04, 0.2, 0, 0.026, 0, 0.12, 0, 0, 0.012);
    k.print('keypad', 0.075, 0.1, 0.035, 0.0495, 0.012, -HP + 0.12);
    for (const z of [-0.075, 0.075]) k.box('satin', 0x24292b, 0.055, 0.034, 0.062, -0.055, 0.066, z, 0.12 * 0, 0, 0, 0.014);
    k.box('satin', 0x24292b, 0.036, 0.022, 0.15, -0.055, 0.078, 0, 0, 0, 0, 0.009);
    k.leds([0xff4030], 0.08, 0.055, -0.07, 0.01, 0.008, 0.008);
  });
  k.in(0.55, 0, 0.2, 0, 0.6, 0, () => mugOf(k, 0xd8dcd4));
  k.in(0.45, 0, 0.06, 0, 0, 0, () => {
    k.turn('fluid', 0xc8641e, [[0, 0], [0.019, 0], [0.019, 0.05], [0.014, 0.056]], 0, 0, 0, 12);
    k.cyl('satin', C.white, 0.018, 0.018, 0.018, 0, 0.066, 0, 0, 0, 0, 12);
    k.wrap('saline', 0.0195, 0.03, 2.2, 0, 0.026, 0);
    for (let i = 0; i < 4; i++) k.ball('satin', 0xe8e4d8, 0.006, 0.045 + i * 0.013, 0.004, 0.02 - (i % 2) * 0.02, 1, 0.6, 1.3, 7);
  });
  for (const [x, z, a] of [[-0.42, 0.34, 0.1], [-0.34, 0.33, -0.15]]) k.print('sticky', 0.07, 0.07, x, 0.0045, z, -HP, 0, a);
  k.in(-0.28, 0, -0.31, 0, 0.25, 0, () => {
    k.box('satin', 0x3a2a1c, 0.15, 0.19, 0.012, 0, 0.096, 0, -0.18, 0, 0, 0.003);
    k.print('cork', 0.12, 0.15, 0, 0.0965, 0.0068, -0.18);
    k.box('satin', 0x3a2a1c, 0.03, 0.14, 0.005, 0, 0.07, -0.042, 0.3, 0, 0, 0);
  });
}

/** A swivel chair, its back on +Z. */
export function swivelChair(k: LabKit): void {
  k.box('matte', 0x2a2422, 0.47, 0.08, 0.46, 0, 0.475, 0, 0, 0, 0, 0.03);
  k.box('satin', C.black, 0.4, 0.025, 0.38, 0, 0.425, 0);
  k.box('matte', 0x2a2422, 0.43, 0.42, 0.07, 0, 0.83, 0.27, -0.12, 0, 0, 0.03);
  k.box('satin', C.black, 0.4, 0.36, 0.02, 0, 0.83, 0.312, -0.12, 0, 0, 0.008);
  for (const y of [0.72, 0.83, 0.94]) k.cyl('satin', 0x14100f, 0.008, 0.008, 0.004, 0, y, 0.236 - (0.83 - y) * -0.12, HP, 0, 0, 8);
  k.hose('metal', C.steel, [[0, 0.42, 0.1], [0, 0.42, 0.26], [0, 0.5, 0.33], [0, 0.72, 0.325]], 0.014, 14, 7);
  for (const s of [-1, 1]) {
    k.hose('metal', C.steel, [[s * 0.2, 0.43, 0.12], [s * 0.27, 0.46, 0.12], [s * 0.275, 0.62, 0.1], [s * 0.27, 0.665, 0.02], [s * 0.27, 0.665, -0.12]], 0.01, 14, 6);
    k.box('satin', C.black, 0.05, 0.026, 0.23, s * 0.27, 0.68, -0.02, 0, 0, 0, 0.01);
  }
  k.cyl('metal', C.steel, 0.02, 0.02, 0.17, 0, 0.33, 0, 0, 0, 0, 10);
  k.cyl('satin', C.black, 0.03, 0.036, 0.16, 0, 0.19, 0, 0, 0, 0, 12);
  castors(k, 0.27, 5);
}
/** A star of legs on castors. */
function castors(k: LabKit, R: number, n: number, y = 0.1): void {
  k.cyl('metal', C.gun, 0.045, 0.05, 0.05, 0, y, 0, 0, 0, 0, 14);
  for (let i = 0; i < n; i++)
    k.in(0, 0, 0, 0, (i / n) * TAU + 0.3, 0, () => {
      k.rod('metal', C.steel, [0, y, 0.03], [0, y - 0.03, R], 0.015, 7, 0.011);
      k.cyl('metal', C.gun, 0.008, 0.008, 0.03, 0, y - 0.045, R, 0, 0, 0, 6);
      for (const s of [-1, 1]) k.cyl('matte', C.rubber, 0.026, 0.026, 0.013, s * 0.011, 0.026, R + 0.006, 0, 0, HP, 12);
    });
}

/** A lab stool: a padded round seat, a foot ring. */
export function stool(k: LabKit): void {
  k.turn('matte', 0x2f3a3c, [[0, 0.62], [0.17, 0.62], [0.18, 0.64], [0.175, 0.675], [0.15, 0.69], [0, 0.692]], 0, 0, 0, 20);
  k.ring('metal', C.steel, 0.178, 0.007, 0, 0.632, 0, HP, 0, 0, 24, 5);
  k.cyl('metal', C.steel, 0.02, 0.02, 0.34, 0, 0.46, 0, 0, 0, 0, 10);
  k.cyl('satin', C.black, 0.028, 0.034, 0.2, 0, 0.22, 0, 0, 0, 0, 12);
  k.ring('metal', C.steel, 0.17, 0.009, 0, 0.26, 0, HP, 0, 0, 22, 6);
  for (let i = 0; i < 3; i++) k.rod('metal', C.steel, [0, 0.26, 0], [Math.cos((i * TAU) / 3) * 0.17, 0.26, Math.sin((i * TAU) / 3) * 0.17], 0.007, 6);
  castors(k, 0.24, 5);
}

// ------------------------------------------------------- the operating bay

/** An operating table, its head at −Z: padded sections on a sprung column, rails, straps. Top at 0.96. */
export function operatingTable(k: LabKit, straps = true): void {
  // Base: a T, on castors with brakes
  k.box('satin', C.white, 0.56, 0.11, 1.02, 0, 0.115, 0, 0, 0, 0, 0.03);
  k.box('metal', C.steel, 0.58, 0.02, 1.04, 0, 0.065, 0, 0, 0, 0, 0.006);
  for (const x of [-0.24, 0.24]) for (const z of [-0.44, 0.44]) {
    k.cyl('matte', C.rubber, 0.045, 0.045, 0.03, x, 0.045, z, 0, 0, HP, 14);
    k.box('satin', C.red, 0.03, 0.012, 0.06, x + Math.sign(x) * 0.05, 0.06, z, 0.2, 0, 0, 0.003);
  }
  for (const s of [-1, 1]) k.box('satin', C.black, 0.1, 0.02, 0.08, s * 0.33, 0.055, 0, -0.1, 0, 0, 0.006);
  // The column, in its bellows
  for (let i = 0; i < 9; i++) k.box('matte', i % 2 ? 0x22282a : 0x2c3436, 0.3 - (i % 2) * 0.03, 0.062, 0.36 - (i % 2) * 0.03, 0, 0.2 + i * 0.061, 0, 0, 0, 0, 0.012);
  k.box('metal', C.steel, 0.36, 0.05, 0.62, 0, 0.785, 0);
  // The frame under the top, side rails with their clamps
  k.box('metal', 0x8e989d, 0.62, 0.045, 1.98, 0, 0.838, 0, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) {
    for (const [z, l] of [[-0.6, 0.62], [0.16, 0.74], [0.78, 0.4]]) {
      k.box('metal', C.steel, 0.012, 0.03, l, s * 0.375, 0.87, z, 0, 0, 0, 0.003);
      for (const e of [-1, 1]) k.box('metal', C.gun, 0.05, 0.016, 0.02, s * 0.35, 0.87, z + e * l * 0.4, 0, 0, 0, 0);
    }
    k.box('satin', C.black, 0.045, 0.06, 0.05, s * 0.4, 0.875, 0.32, 0, 0, 0, 0.008);
    k.cyl('metal', C.steel, 0.007, 0.007, 0.05, s * 0.44, 0.875, 0.32, 0, 0, HP, 6);
  }
  // Four pads, their seams; the head one tipped
  for (const [z, l, t] of [[-0.86, 0.3, 0.12], [-0.36, 0.64, 0], [0.24, 0.5, 0], [0.76, 0.48, 0]]) {
    k.box('metal', 0xa8b1b6, 0.7, 0.02, l + 0.006, 0, 0.868 + (t ? 0.018 : 0), z, t, 0, 0, 0.003);
    k.box('satin', 0x1d2628, 0.7, 0.072, l - 0.014, 0, 0.919 + (t ? 0.018 : 0), z, t, 0, 0, 0.022);
  }
  if (straps)
    for (const z of [-0.5, 0.1, 0.62]) {
      k.box('matte', 0x5a4028, 0.72, 0.006, 0.055, 0, 0.9585, z, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('matte', 0x5a4028, 0.006, 0.09, 0.055, s * 0.356, 0.915, z, 0, 0, 0, 0);
      k.ring('metal', C.steel, 0.028, 0.004, 0.1, 0.966, z, HP, 0, 0, 4, 5);
      k.box('metal', C.steel, 0.004, 0.004, 0.05, 0.1, 0.967, z, 0, HP * 0.9, 0, 0);
      for (let i = 0; i < 4; i++) k.cyl('matte', 0x1a1410, 0.003, 0.003, 0.001, 0.15 + i * 0.022, 0.962, z, 0, 0, 0, 6);
    }
  // The handset on its coiled lead
  k.box('satin', C.black, 0.05, 0.13, 0.024, 0.405, 0.76, -0.16, 0, 0.2, 0, 0.008);
  k.leds([0x5dff7a, 0x5dff7a, 0xffb040], 0.393, 0.8, -0.1455, 0.012, 0.007, 0.007, 0);
}

/**
 * A sheet over something: it lies on `top(x, z)` over the table, `hw` half
 * wide and `hl` half long, and hangs in folds off its edges.
 */
export function drape(k: LabKit, colour: number, hw: number, hl: number, y0: number, top: (x: number, z: number) => number, hang = 0.3): void {
  const NX = 44;
  const NZ = 72;
  const W = hw + hang;
  const L = hl + hang * 0.6;
  const H = new Float32Array((NX + 1) * (NZ + 1));
  const X = (i: number): number => (i / NX - 0.5) * 2 * W;
  const Z = (j: number): number => (j / NZ - 0.5) * 2 * L;
  const over = (v: number, h: number): number => Math.max(0, Math.abs(v) - h);
  for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) H[i + j * (NX + 1)] = top(Math.max(-hw, Math.min(hw, X(i))), Math.max(-hl, Math.min(hl, Z(j))));
  // Pulled tight between the high places
  for (let n = 0; n < 5; n++) {
    const was = H.slice();
    for (let j = 1; j < NZ; j++)
      for (let i = 1; i < NX; i++) {
        const o = i + j * (NX + 1);
        H[o] = Math.max(was[o], (was[o - 1] + was[o + 1] + was[o - NX - 1] + was[o + NX + 1]) / 4);
      }
  }
  const g = new THREE.PlaneGeometry(1, 1, NX, NZ);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let j = 0; j <= NZ; j++)
    for (let i = 0; i <= NX; i++) {
      const x = X(i);
      const z = Z(j);
      const ox = over(x, hw);
      const oz = over(z, hl);
      const d = Math.max(ox, oz);
      // Off the edge it goes down, bellying out in folds
      const run = Math.abs(x) > hw ? z : x;
      const fold = (0.5 + 0.5 * Math.sin(run * 26 + Math.sin(run * 7) * 2)) * 0.045 * Math.min(1, d / 0.12);
      const drop = d <= 0 ? 0 : d < 0.03 ? d * 0.5 : d - 0.015 + 0.03 * Math.sin(run * 5.5);
      const nx = d > 0 && ox > 0 ? Math.sign(x) * (hw + 0.012 + fold + Math.min(d, 0.02)) : x;
      const nz = d > 0 && oz > 0 ? Math.sign(z) * (hl + 0.012 + fold + Math.min(d, 0.02)) : z;
      const crease = d > 0 ? 0 : 0.006 * Math.sin(x * 31 + z * 13) * Math.sin(z * 22 - x * 9);
      p.setXYZ(i + j * (NX + 1), nx, y0 + H[i + j * (NX + 1)] + crease - drop, nz);
    }
  g.computeVertexNormals();
  // (three's plane runs its rows down: this one's rows run along +Z, so its faces look up)
  const idx = g.index!;
  const n = g.attributes.normal as THREE.BufferAttribute;
  let up = 0;
  for (let i = 0; i < n.count; i++) up += n.getY(i);
  if (up < 0) {
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i);
      idx.setX(i, idx.getX(i + 2));
      idx.setX(i + 2, a);
    }
    g.computeVertexNormals();
  }
  k.add('matte', colour, g);
}

/** What's under the sheet, and the arm that's come out of it: grey, too long, its nails gone black. */
export function deadArm(k: LabKit): void {
  const g = flesh([
    { a: [0, 0, 0], b: [0.04, -0.12, 0.03], ra: 0.042, rb: 0.036 },
    { a: [0.04, -0.12, 0.03], b: [0.045, -0.42, 0.05], ra: 0.037, rb: 0.022, k: 0.02 },
    { a: [0.045, -0.43, 0.05], b: [0.045, -0.51, 0.055], ra: 0.026, rb: 0.03, k: 0.02 },
    ...[-1.5, -0.5, 0.5, 1.5].flatMap((u): Lump[] => [
      { a: [0.043, -0.53, 0.055 + u * 0.014], b: [0.034, -0.6, 0.055 + u * 0.018], ra: 0.0105, rb: 0.0095, k: 0.01 },
      { a: [0.034, -0.6, 0.055 + u * 0.018], b: [0.018, -0.665 + Math.abs(u) * 0.01, 0.055 + u * 0.017], ra: 0.0098, rb: 0.0055, k: 0.004 }
    ]),
    { a: [0.045, -0.47, 0.075], b: [0.03, -0.55, 0.1], ra: 0.012, rb: 0.007, k: 0.012 }
  ], 0.0105, (x, y, z) => 0.0014 * Math.sin(y * 60 + x * 40) * Math.sin(z * 70), (_x, y, _z, c) => {
    if (y < -0.635) c.multiplyScalar(0.18);
    else if (y < -0.5) c.multiply(new THREE.Color(0.8, 0.72, 0.86));
  });
  k.add('satin', 0x8a958c, g);
  k.box('satin', C.paper, 0.003, 0.05, 0.03, 0.078, -0.44, 0.05, 0.2, 0, 0.1, 0);
  k.ring('matte', C.paper, 0.028, 0.002, 0.045, -0.405, 0.05, HP + 0.1, 0, 0, 12, 4);
}

/** The lamp over an operating table: `up` from its heads to the ceiling. Two heads, each a rose of lenses. */
export function surgicalLamp(k: LabKit, up: number): void {
  k.cyl('satin', C.white, 0.16, 0.18, 0.06, 0, up - 0.03, 0, 0, 0, 0, 22);
  for (let i = 0; i < 6; i++) k.bolt(Math.cos((i * TAU) / 6) * 0.14, up - 0.062, Math.sin((i * TAU) / 6) * 0.14, 0.01, HP, 0, true);
  k.cyl('satin', C.white, 0.035, 0.035, up - 0.5, 0, 0.25 + (up - 0.06) / 2, 0, 0, 0, 0, 14);
  k.cyl('satin', C.enamel, 0.055, 0.055, 0.2, 0, 0.6, 0, 0, 0, 0, 16);
  for (const s of [-1, 1]) {
    const y = 0.6 + s * 0.05;
    const hx = s * 0.38;
    const hz = s * 0.26;
    const out: P3 = [s * 0.5, y + 0.02, -s * 0.12];
    k.rod('satin', C.white, [0, y, 0], out, 0.022, 10);
    k.cyl('satin', C.enamel, 0.032, 0.032, 0.09, out[0], out[1], out[2], 0, 0, 0, 14);
    // The sprung arm down, and the yoke round the head
    k.rod('satin', C.white, [out[0], out[1] - 0.02, out[2]], [hx + s * 0.05, 0.22, hz + s * 0.02], 0.018, 10);
    k.cyl('satin', C.enamel, 0.024, 0.024, 0.05, hx + s * 0.05, 0.22, hz + s * 0.02, 0, 0, HP, 12);
    k.in(hx, 0, hz, s * 0.13, 0, -s * 0.16, () => {
      k.ring('metal', C.steel, 0.17, 0.009, 0, 0.055, 0, 0, s > 0 ? 0.5 : 2.6, 0, 18, 6, Math.PI);
      k.turn('satin', C.white, [[0.262, -0.02], [0.285, 0.0], [0.28, 0.03], [0.2, 0.075], [0.07, 0.1], [0, 0.102]], 0, 0, 0, 26);
      k.turn('satin', 0x39434a, [[0, -0.036], [0.06, -0.035], [0.262, -0.02]], 0, 0, 0, 26);
      // Seven lenses, each in its bezel; one or two of them gone
      for (let i = 0; i < 7; i++) {
        const a = (i / 6) * TAU;
        const R = i === 6 ? 0 : 0.165;
        const on = !(s > 0 && i === 2) && !(s < 0 && i === 4);
        const yy = -0.027 - (0.262 - R) * 0.03;
        if (i === 6) continue;
        k.cyl('metal', C.steel, 0.066, 0.066, 0.012, Math.cos(a) * R, yy, Math.sin(a) * R, 0, 0, 0, 16);
        k.cyl(on ? 'glow' : 'satin', on ? 0xf4fbff : 0x2a3032, 0.057, 0.05, 0.012, Math.cos(a) * R, yy - 0.004, Math.sin(a) * R, 0, 0, 0, 14);
      }
      // The handle in the middle he turns it by
      k.turn('satin', C.enamel, [[0, -0.19], [0.016, -0.185], [0.02, -0.12], [0.03, -0.045], [0.03, -0.03]], 0, 0, 0, 12);
    });
  }
}

/** A tray on one leg, swung in over the table: a cloth, and what they use. Its tray at y = 1.02. */
export function mayoStand(k: LabKit, blood = true): void {
  k.hose('metal', C.steel, [[-0.2, 0.05, 0.3], [-0.2, 0.05, 0], [-0.2, 0.05, -0.28]], 0.013, 8, 7);
  k.hose('metal', C.steel, [[-0.2, 0.05, -0.05], [0, 0.05, 0], [0.18, 0.05, 0.02]], 0.013, 8, 7);
  for (const [x, z] of [[-0.2, 0.3], [-0.2, -0.28], [0.18, 0.02]]) k.cyl('matte', C.rubber, 0.024, 0.024, 0.02, x, 0.024, z, 0, 0, HP, 10);
  k.rod('metal', C.steel, [-0.2, 0.05, 0], [-0.2, 0.62, 0], 0.016, 9);
  k.rod('metal', C.steel, [-0.2, 0.55, 0], [-0.2, 0.99, 0], 0.011, 8);
  k.cyl('satin', C.black, 0.024, 0.024, 0.04, -0.2, 0.62, 0, 0, 0, 0, 12);
  k.rod('metal', C.steel, [-0.2, 0.985, 0], [0.18, 0.985, 0], 0.01, 7);
  instrumentTray(k, 0.52, 0.34, 1.0, blood);
}

/** A steel tray with a lip: scalpels, forceps, scissors, a saw, a kidney dish, swabs. */
export function instrumentTray(k: LabKit, w: number, d: number, y: number, blood = true): void {
  k.box('metal', 0xa9b3b8, w, 0.006, d, 0, y, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('metal', C.steel, w + 0.008, 0.022, 0.006, 0, y + 0.01, s * (d / 2), 0, 0, 0, 0.002);
    k.box('metal', C.steel, 0.006, 0.022, d, s * (w / 2), y + 0.01, 0, 0, 0, 0, 0.002);
  }
  k.box('matte', 0x5c8a80, w - 0.05, 0.003, d - 0.05, 0, y + 0.0045, 0, 0, 0.03, 0, 0);
  const t = y + 0.009;
  const x0 = -w / 2 + 0.06;
  // Scalpels
  for (let i = 0; i < 2; i++)
    k.in(x0 + i * 0.03, t, 0.0, 0, 0.05 - i * 0.12, 0, () => {
      k.box('metal', C.steel, 0.008, 0.004, 0.11, 0, 0, 0.02);
      k.box('metal', 0xe6eef2, 0.0085, 0.0014, 0.036, 0.001, 0, -0.052, 0, 0.1, 0, 0);
    });
  // Forceps, scissors
  k.in(x0 + 0.085, t, 0, 0, -0.08, 0, () => {
    for (const s of [-1, 1]) k.rod('metal', C.steel, [s * 0.0065, 0, -0.07], [0, 0.001, 0.07], 0.0024, 5);
  });
  for (const [x, a] of [[x0 + 0.13, 0.12], [x0 + 0.19, -0.2]])
    k.in(x, t, 0, 0, a, 0, () => {
      for (const s of [-1, 1]) {
        k.rod('metal', C.steel, [s * -0.004, 0.001, -0.075], [s * 0.013, 0.001, 0.045], 0.0028, 5);
        k.ring('metal', C.steel, 0.0125, 0.0024, s * 0.017, 0.001, 0.058, HP, 0, 0, 12, 4);
      }
      k.cyl('metal', C.gun, 0.004, 0.004, 0.006, 0, 0.002, -0.012, 0, 0, 0, 7);
    });
  // The bone saw
  k.in(x0 + 0.25, t + 0.002, 0.0, 0, 0.1, 0, () => {
    k.box('metal', 0xd4dce0, 0.034, 0.0018, 0.17, 0, 0, -0.035, 0, 0, 0, 0);
    for (let i = 0; i < 14; i++) k.add('metal', 0xd4dce0, new THREE.ConeGeometry(0.0045, 0.006, 3), 0.019, 0, -0.113 + i * 0.0118, 0, 0, -HP);
    k.box('satin', C.black, 0.03, 0.014, 0.075, 0, 0.003, 0.085, 0, 0, 0, 0.005);
  });
  // Kidney dish, with something in it, and used swabs
  k.in(w / 2 - 0.1, t, -d * 0.16, 0, 0.5, 0, () => {
    const s = new THREE.Shape();
    s.absarc(0, 0, 0.075, 0.25, Math.PI - 0.25, false);
    s.quadraticCurveTo(0, 0.012, 0.0727, 0.0186);
    k.add('metal', C.steel, new THREE.ExtrudeGeometry(s, { depth: 0.024, bevelEnabled: false, curveSegments: 14 }), 0, 0.024, 0.03, HP);
    if (blood) k.add('fluid', 0x5a0a0a, new THREE.ShapeGeometry(s, 12), 0, 0.0246, 0.03, -HP, 0, 0, 0.9, -0.9, 0.9);
  });
  for (let i = 0; i < 3; i++) k.box('matte', blood ? [0xa83a34, 0xd8c8c0, 0x7a1c18][i] : 0xe6e6e0, 0.045, 0.012, 0.04, w / 2 - 0.05 - i * 0.045, t + 0.004, d * 0.3 - (i % 2) * 0.02, 0, i, 0.1, 0.005);
}

/** An IV stand: two bags, their chambers and lines, a pump clamped on it. */
export function ivStand(k: LabKit, to: P3 | null, colour = 0xa04cff): void {
  castors(k, 0.26, 5, 0.09);
  k.rod('metal', C.steel, [0, 0.09, 0], [0, 1.1, 0], 0.014, 9);
  k.rod('metal', C.steel, [0, 1.05, 0], [0, 1.98, 0], 0.009, 8);
  k.cyl('satin', C.black, 0.022, 0.022, 0.04, 0, 1.1, 0, 0, 0, 0, 12);
  for (const s of [-1, 1]) k.hose('metal', C.steel, [[0, 1.98, 0], [s * 0.05, 2.0, 0], [s * 0.1, 1.97, 0], [s * 0.115, 1.95, 0], [s * 0.125, 1.965, 0]], 0.004, 12, 5);
  [[-0.1, colour], [0.1, 0xb02020]].forEach(([x, c], i) => {
    // The bag: a pillow of it, its label, the drip chamber
    k.box('fluid', c, 0.1, 0.135 - i * 0.03, 0.036, x, 1.785 - i * 0.015, 0, 0, 0.2, 0, 0.017);
    k.box('glass', 0, 0.118, 0.225, 0.044, x, 1.825, 0, 0, 0.2, 0, 0.02);
    k.print(i ? 'marrow' : 'k6', 0.075, 0.056, x + 0.0045, 1.81, 0.0225, 0, 0.2);
    k.rod('metal', C.steel, [x, 1.94, 0], [x + Math.sign(x) * 0.01, 1.965, 0], 0.002, 4);
    k.cyl('glass', 0, 0.009, 0.007, 0.05, x, 1.685, 0, 0, 0, 0, 8);
    k.cyl('fluid', c, 0.007, 0.006, 0.02, x, 1.668, 0, 0, 0, 0, 8);
    const end: P3 = to && i === 0 ? to : [x * 0.3, 1.24, 0.07];
    k.hose('fluid', lit(c, 0.7), [[x, 1.66, 0], [x * 1.1, 1.45, 0.03], [x * 0.5 + (end[0] - x) * 0.3, 1.2, 0.08 + end[2] * 0.4], [end[0] * 0.8, end[1] + 0.02, end[2] * 0.85], end], 0.0032, 22, 5);
  });
  // The pump
  k.box('satin', C.white, 0.15, 0.2, 0.1, 0, 1.28, 0.05, 0, 0, 0, 0.014);
  k.print('dose', 0.11, 0.07, 0, 1.32, 0.1012, 0, 0, 0, true);
  for (let i = 0; i < 6; i++) k.box('satin', i === 5 ? C.red : 0x9aa4a8, 0.024, 0.016, 0.006, -0.03 + (i % 3) * 0.03, 1.258 - Math.floor(i / 3) * 0.024, 0.101, 0, 0, 0, 0.003);
  k.box('metal', C.gun, 0.06, 0.05, 0.03, 0, 1.28, -0.012);
}

/** A monitor on a trolley with leads off it: vitals, a drawer unit, a gas block under. */
export function vitalsCart(k: LabKit): void {
  for (const x of [-0.22, 0.22]) for (const z of [-0.18, 0.18]) {
    k.cyl('matte', C.rubber, 0.04, 0.04, 0.024, x, 0.04, z, 0, 0, HP, 12);
    k.box('metal', C.gun, 0.02, 0.05, 0.03, x, 0.085, z);
  }
  k.box('satin', C.white, 0.52, 0.62, 0.42, 0, 0.41, 0, 0, 0, 0, 0.02);
  for (let i = 0; i < 3; i++) {
    k.box('satin', [C.blue, C.enamel, C.enamel][i], 0.46, 0.17, 0.016, 0, 0.6 - i * 0.185, 0.213, 0, 0, 0, 0.006);
    k.rod('metal', C.steel, [-0.1, 0.63 - i * 0.185, 0.24], [0.1, 0.63 - i * 0.185, 0.24], 0.006, 7);
    for (const s of [-1, 1]) k.rod('metal', C.steel, [s * 0.09, 0.63 - i * 0.185, 0.22], [s * 0.09, 0.63 - i * 0.185, 0.24], 0.005, 6);
  }
  k.box('metal', C.steel, 0.56, 0.02, 0.46, 0, 0.735, 0, 0, 0, 0, 0.005);
  k.hose('metal', C.steel, [[-0.26, 0.74, -0.19], [-0.33, 0.86, -0.19], [-0.33, 0.86, 0.19], [-0.26, 0.74, 0.19]], 0.011, 18, 7);
  // The monitor, tipped back on its post
  k.rod('metal', C.steel, [0, 0.74, -0.08], [0, 1.08, -0.08], 0.022, 10);
  k.in(0, 1.2, -0.04, -0.14, 0, 0, () => {
    k.box('satin', C.white, 0.42, 0.33, 0.1, 0, 0, 0, 0, 0, 0, 0.02);
    k.box('satin', C.black, 0.37, 0.24, 0.006, 0, 0.025, 0.05, 0, 0, 0, 0.002);
    k.print('vitals', 0.345, 0.22, 0, 0.025, 0.0545, 0, 0, 0, true);
    for (let i = 0; i < 6; i++) k.box('satin', i ? 0x7c868a : C.red, 0.032, 0.014, 0.006, -0.14 + i * 0.046, -0.128, 0.051, 0, 0, 0, 0.003);
    k.box('glow', 0xff5030, 0.36, 0.012, 0.012, 0, 0.172, 0.02, 0, 0, 0, 0);
    k.hose('satin', C.black, [[-0.1, 0.16, 0], [-0.08, 0.21, 0], [0.08, 0.21, 0], [0.1, 0.16, 0]], 0.009, 12, 6);
  });
  for (let i = 0; i < 4; i++) k.hose('matte', [C.red, C.yellow, C.green, C.white][i], [[0.19, 1.13 - i * 0.02, 0.02], [0.27, 1.0 - i * 0.03, 0.08], [0.25 + i * 0.012, 0.83, 0.16], [0.2, 0.752, 0.08 + i * 0.035], [0.06 + i * 0.02, 0.75, 0.14]], 0.0035, 18, 5);
  // Paddles
  for (const s of [-1, 1]) {
    k.box('satin', C.black, 0.09, 0.02, 0.09, -0.14, 0.757, s * 0.09, 0, 0, 0, 0.008);
    k.box('satin', C.orange, 0.05, 0.05, 0.07, -0.14, 0.785, s * 0.09, 0, 0, 0, 0.012);
  }
}

/** A light box on the wall, films clipped up on it. Its back at z = 0. */
export function lightBox(k: LabKit): void {
  k.box('satin', C.white, 0.98, 0.64, 0.09, 0, 0, 0.045, 0, 0, 0, 0.012);
  k.box('glow', 0xbfe6f8, 0.92, 0.58, 0.004, 0, 0, 0.091, 0, 0, 0, 0);
  k.print('xray', 0.38, 0.532, -0.235, -0.012, 0.0945, 0, 0, 0.012, true);
  k.print('brain', 0.4, 0.28, 0.215, 0.1, 0.0945, 0, 0, -0.02, true);
  for (const x of [-0.235, 0.215]) k.box('metal', C.steel, 0.3, 0.016, 0.02, x, 0.278, 0.1, 0, 0, 0, 0.004);
  k.cyl('satin', C.black, 0.01, 0.01, 0.012, 0.42, -0.33, 0.05, 0, 0, 0, 8);
}

// ------------------------------------------------------------- the tanks

/**
 * A tank's plinth and cap round glass of radius `r`: `cap` the cap's
 * underside. The rods from one to the other stand clear of the way in from
 * `open` (a man goes through one of these).
 */
export function tankFrame(k: LabKit, r: number, base: number, cap: number, top: number, glow: number, open: number, gauge: Print): void {
  const R = r + 0.13;
  // Plinth: a skirt, the drum, a clamped steel collar the glass stands in
  k.turn('satin', C.dark, [[0, 0], [R, 0], [R + 0.01, 0.02], [R + 0.01, 0.07], [R - 0.03, 0.085], [R - 0.03, base - 0.09], [R - 0.012, base - 0.075], [R - 0.012, base - 0.045]], 0, 0, 0, 26);
  k.turn('metal', 0x8d979c, [[R - 0.012, base - 0.045], [R - 0.012, base - 0.012], [R - 0.03, base], [r + 0.012, base], [r + 0.012, base + 0.045], [r - 0.012, base + 0.045], [r - 0.012, base + 0.03]], 0, 0, 0, 26);
  // The light in the foot of it, behind a slotted ring
  k.cyl('glow', lit(glow, 0.75), R - 0.026, R - 0.026, 0.035, 0, 0.115, 0, 0, 0, 0, 26, true);
  for (let i = 0; i < 16; i++) k.box('satin', C.dark, 0.05, 0.045, 0.016, Math.sin((i / 16) * TAU) * (R - 0.02), 0.115, Math.cos((i / 16) * TAU) * (R - 0.02), 0, (i / 16) * TAU, 0, 0);
  for (let i = 0; i < 12; i++) k.cyl('metal', C.steel, 0.012, 0.012, 0.014, Math.sin((i / 12) * TAU + 0.13) * (R - 0.055), base + 0.007, Math.cos((i / 12) * TAU + 0.13) * (R - 0.055), 0, 0, 0, 6);
  // Cap: the clamp round the glass, the drum with its louvres, a domed lid
  k.turn('metal', 0x8d979c, [[r - 0.012, cap - 0.015], [r - 0.012, cap - 0.05], [r + 0.012, cap - 0.05], [r + 0.012, cap - 0.005], [R - 0.03, cap], [R - 0.012, cap + 0.012], [R - 0.012, cap + 0.045]], 0, 0, 0, 26);
  k.turn('satin', C.dark, [[R - 0.012, cap + 0.045], [R - 0.03, cap + 0.06], [R - 0.03, top - 0.09], [R - 0.005, top - 0.08], [R - 0.005, top - 0.05], [R * 0.7, top], [0, top + 0.01]], 0, 0, 0, 26);
  k.turn('satin', 0x20262a, [[0, cap + 0.002], [r, cap + 0.002]], 0, 0, 0, 24, 0, 0, 0);
  k.cyl('satin', 0x161b1d, r, r, 0.004, 0, cap - 0.002, 0, 0, 0, 0, 24);
  k.ring('glow', lit(glow, 0.8), r * 0.72, 0.012, 0, cap - 0.012, 0, HP, 0, 0, 26, 5);
  for (let i = 0; i < 20; i++) k.box('satin', 0x12171a, 0.012, Math.max(0.03, top - cap - 0.2), 0.012, Math.sin((i / 20) * TAU) * (R - 0.028), (cap + top) / 2 - 0.01, Math.cos((i / 20) * TAU) * (R - 0.028), 0, (i / 20) * TAU, 0, 0);
  // Rods, their nuts top and bottom
  for (const a of [open + 0.75, open - 0.75, open + 2.2, open - 2.2]) {
    const x = Math.sin(a) * (r + 0.05);
    const z = Math.cos(a) * (r + 0.05);
    k.rod('metal', C.steel, [x, base - 0.01, z], [x, cap + 0.03, z], 0.011, 8);
    for (const y of [base + 0.018, cap - 0.012]) k.cyl('metal', C.gun, 0.022, 0.022, 0.024, x, y, z, 0, 0, 0, 6);
  }
  // Its panel on the plinth, facing the room, and the pipe round the back
  k.in(0, 0, 0, 0, open, 0, () => {
    k.in(0, base * 0.62, R - 0.02, -0.12, 0, 0, () => {
      k.box('satin', 0x434d51, 0.34, base * 0.42, 0.05, 0, 0, 0, 0, 0, 0, 0.01);
      k.print(gauge, 0.085, 0.085, -0.105, 0, 0.0265);
      k.ring('metal', C.steel, 0.045, 0.006, -0.105, 0, 0.026, 0, 0, 0, 18, 5);
      k.leds([0x5dff7a, 0x5dff7a, 0xffb040, 0xff4030], -0.035, 0.03, 0.0265, 0.022, 0.011, 0.011);
      for (let i = 0; i < 3; i++) k.cyl('satin', [C.red, 0x8a9498, 0x8a9498][i], 0.011, 0.013, 0.014, -0.03 + i * 0.034, -0.018, 0.03, HP, 0, 0, 10);
      k.print('barcode', 0.064, 0.032, 0.115, 0.0, 0.0265);
    });
    k.hose('matte', C.rubber, [[0.2, 0.09, -R + 0.03], [0.24, 0.04, -R - 0.1], [0.1, 0.03, -R - 0.2]], 0.022, 14, 8);
    k.hose('metal', C.copper, [[-0.2, 0.14, -R + 0.04], [-0.24, 0.16, -R - 0.03], [-0.24, 0.6, -R - 0.03], [-0.24, cap + 0.02, -R - 0.03], [-0.2, cap + 0.12, -R + 0.05]], 0.013, 24, 7);
  });
}

/** The things in the green tanks: one of five. Its middle at the origin, inside 0.3 of it. */
export function specimen(i: number): THREE.BufferGeometry {
  const sin = Math.sin;
  const cos = Math.cos;
  if (i === 0) {
    // The hollow heart: five chambers, the big vessels cut short, veins over it
    const L: Lump[] = [
      { a: [-0.05, 0.05, 0.02], b: [0.0, -0.13, 0.03], ra: 0.125, rb: 0.06, k: 0.03 },
      { a: [0.075, 0.03, 0.0], b: [0.02, -0.11, 0.02], ra: 0.11, rb: 0.05, k: 0.025 },
      { a: [0.0, 0.02, 0.085], b: [0.0, -0.07, 0.06], ra: 0.075, rb: 0.04, k: 0.02 },
      { a: [-0.1, 0.12, -0.02], ra: 0.06, k: 0.03 },
      { a: [0.115, 0.115, -0.02], ra: 0.055, k: 0.03 },
      { a: [0.0, 0.12, 0.0], b: [0.02, 0.24, -0.01], ra: 0.042, rb: 0.036, k: 0.03 },
      { a: [0.02, 0.24, -0.01], b: [-0.07, 0.29, -0.03], ra: 0.036, rb: 0.03, k: 0.01 },
      { a: [-0.07, 0.29, -0.03], b: [-0.13, 0.22, -0.05], ra: 0.03, rb: 0.026, k: 0.01 },
      { a: [0.07, 0.13, 0.02], b: [0.11, 0.24, 0.02], ra: 0.03, rb: 0.024, k: 0.03 },
      { a: [-0.05, 0.14, 0.05], b: [-0.05, 0.25, 0.07], ra: 0.025, rb: 0.02, k: 0.03 },
      { a: [0.11, 0.24, 0.02], b: [0.11, 0.27, 0.02], ra: 0.014, cut: true, k: 0.006 },
      { a: [-0.05, 0.24, 0.068], b: [-0.05, 0.28, 0.075], ra: 0.012, cut: true, k: 0.006 }
    ];
    return flesh(L, 0.0145, (x, y, z) => {
      const vein = Math.pow(Math.max(0, 1 - Math.abs(sin(x * 24 + sin(y * 22) * 1.3 + z * 9)) * 5), 1.5);
      return 0.007 * vein * (y < 0.12 ? 1 : 0) + 0.002 * sin(x * 55) * sin(y * 47) * sin(z * 51);
    }, (x, y, _z, c) => {
      if (y > 0.17) c.multiply(new THREE.Color(0.95, 0.72, 0.8));
      if (sin(x * 24 + sin(y * 22) * 1.3) ** 2 < 0.03) c.multiply(new THREE.Color(0.6, 0.45, 0.8));
    });
  }
  if (i === 1) {
    // A spine that kept growing: a skull with no eyes, ribs like a basket, the tail of it curled under
    const L: Lump[] = [
      { a: [0, 0.32, 0.02], ra: 1, s: [0.062, 0.075, 0.08], k: 0.03 },
      { a: [0, 0.28, 0.06], b: [0, 0.255, 0.1], ra: 0.036, rb: 0.024, k: 0.03 },
      { a: [-0.028, 0.32, 0.092], ra: 0.017, cut: true, k: 0.012 },
      { a: [0.028, 0.32, 0.092], ra: 0.017, cut: true, k: 0.012 }
    ];
    const S: P3[] = [];
    for (let s = 0; s <= 17; s++) S.push([sin(s * 0.5) * 0.014, 0.25 - s * 0.034 + (s > 12 ? (s - 12) ** 2 * 0.006 : 0), -0.02 - 0.04 * sin(s * 0.22) + (s > 10 ? (s - 10) * 0.022 : 0)]);
    S.forEach((p, s) => {
      if (s) L.push({ a: S[s - 1], b: p, ra: 0.02 - s * 0.0005, rb: 0.02 - s * 0.0005, k: 0.012 });
      L.push({ a: [p[0], p[1], p[2] - 0.012], b: [p[0], p[1] - 0.008, p[2] - 0.045], ra: 0.011, rb: 0.005, k: 0.012 });
      if (s > 1 && s < 11) {
        const w = 0.105 * sin(((s - 0.5) / 11) * Math.PI) + 0.045;
        for (const e of [-1, 1]) {
          const q: P3 = [p[0] + e * w, p[1] - 0.014, p[2] + 0.045];
          L.push({ a: p, b: q, ra: 0.0095, rb: 0.0095, k: 0.012 }, { a: q, b: [p[0] + e * w * 0.72, p[1] - 0.034, p[2] + 0.125], ra: 0.0095, rb: 0.0065, k: 0.006 });
        }
      }
    });
    for (const e of [-1, 1]) L.push({ a: [0, 0.2, -0.02], b: [e * 0.13, 0.12, 0.03], ra: 0.018, rb: 0.012, k: 0.02 }, { a: [e * 0.13, 0.12, 0.03], b: [e * 0.1, -0.06, 0.12], ra: 0.012, rb: 0.009, k: 0.01 }, { a: [e * 0.1, -0.06, 0.12], b: [e * 0.04, -0.12, 0.17], ra: 0.011, rb: 0.004, k: 0.01 });
    return flesh(L, 0.0122);
  }
  if (i === 2) {
    // Not born yet: a great head on a curled body, one hand up by its mouth, a tail
    const L: Lump[] = [
      { a: [0, 0.12, 0.03], ra: 1, s: [0.112, 0.118, 0.13], k: 0.05 },
      { a: [0, 0.055, 0.115], b: [0, 0.03, 0.135], ra: 0.05, rb: 0.03, k: 0.05 },
      { a: [0, 0.02, -0.07], b: [0, -0.1, -0.1], ra: 0.075, rb: 0.088, k: 0.06 },
      { a: [0, -0.1, -0.1], b: [0, -0.2, -0.02], ra: 0.088, rb: 0.07, k: 0.05 },
      { a: [0, -0.2, -0.02], b: [0.03, -0.235, 0.09], ra: 0.05, rb: 0.03, k: 0.04 },
      { a: [0.03, -0.235, 0.09], b: [0.06, -0.17, 0.16], ra: 0.03, rb: 0.018, k: 0.02 },
      { a: [0.06, -0.17, 0.16], b: [0.03, -0.09, 0.17], ra: 0.018, rb: 0.007, k: 0.02 }
    ];
    for (const e of [-1, 1]) {
      L.push({ a: [e * 0.062, 0.125, 0.125], ra: 0.03, k: 0.012 }, { a: [e * 0.105, 0.09, 0.0], b: [e * 0.115, 0.105, -0.01], ra: 0.016, rb: 0.01, k: 0.015 });
      const el: P3 = [e * 0.11, -0.09, 0.03];
      const wr: P3 = [e * 0.045, e > 0 ? 0.0 : -0.05, 0.125];
      L.push({ a: [e * 0.07, 0.0, -0.05], b: el, ra: 0.027, rb: 0.02, k: 0.02 }, { a: el, b: wr, ra: 0.02, rb: 0.014, k: 0.008 });
      for (let f = 0; f < 4; f++) L.push({ a: wr, b: [wr[0] - e * 0.012 + (f - 1.5) * 0.013, wr[1] + 0.036, wr[2] + 0.022], ra: 0.0095, rb: 0.007, k: 0.006 });
      const kn: P3 = [e * 0.09, -0.12, 0.09];
      L.push({ a: [e * 0.05, -0.2, -0.02], b: kn, ra: 0.036, rb: 0.026, k: 0.02 }, { a: kn, b: [e * 0.04, -0.2, 0.08], ra: 0.024, rb: 0.017, k: 0.008 }, { a: [e * 0.04, -0.2, 0.08], b: [e * 0.04, -0.205, 0.14], ra: 0.018, rb: 0.012, k: 0.01 });
    }
    return flesh(L, 0.0134, (x, y, z) => (z < -0.08 ? 0.006 * Math.max(0, sin(y * 95)) * Math.exp(-(x * 40) * (x * 40)) : 0), (x, y, z, c) => {
      if (Math.hypot(Math.abs(x) - 0.062, y - 0.125, z - 0.146) < 0.02) c.setRGB(0.05, 0.05, 0.09);
    });
  }
  if (i === 3) {
    // A brain and what hangs off it, the eyes still on their stalks
    const L: Lump[] = [
      { a: [-0.055, 0.1, 0.02], b: [-0.05, 0.09, -0.07], ra: 0.115, rb: 0.1, k: 0.012 },
      { a: [0.055, 0.1, 0.02], b: [0.05, 0.09, -0.07], ra: 0.115, rb: 0.1, k: 0.012 },
      { a: [0, 0.0, -0.1], ra: 0.065, k: 0.02 },
      { a: [0, 0.02, -0.04], b: [0, -0.1, -0.05], ra: 0.036, rb: 0.024, k: 0.02 },
      { a: [0, -0.1, -0.05], b: [0.02, -0.22, -0.02], ra: 0.02, rb: 0.014, k: 0.01 },
      { a: [0.02, -0.22, -0.02], b: [-0.01, -0.32, 0.02], ra: 0.014, rb: 0.007, k: 0.01 }
    ];
    for (const e of [-1, 1]) L.push({ a: [e * 0.03, 0.02, 0.06], b: [e * 0.055, -0.04, 0.12], ra: 0.011, rb: 0.009, k: 0.02 }, { a: [e * 0.055, -0.04, 0.12], b: [e * 0.06, -0.09, 0.13], ra: 0.009, rb: 0.009, k: 0.008 }, { a: [e * 0.06, -0.115, 0.135], ra: 0.034, k: 0.008 });
    for (let t = 0; t < 7; t++) {
      const a = t * 0.9;
      const y = -0.12 - t * 0.028;
      L.push({ a: [0.01, y, -0.03], b: [0.01 + cos(a) * 0.07, y - 0.05, -0.03 + sin(a) * 0.07], ra: 0.006, rb: 0.0035, k: 0.012 });
    }
    return flesh(L, 0.0115, (x, y, z) => {
      if (y < 0.0) return 0;
      const w = sin(x * 58 + 3.2 * sin(y * 27 + z * 9) + 2.2 * sin(z * 33)) + 0.6 * sin(z * 61 + 2.6 * sin(x * 29 + y * 21));
      return 0.0085 * Math.tanh(w * 2.1) - 0.004;
    }, (x, y, z, c) => {
      const d = Math.hypot(Math.abs(x) - 0.06, y + 0.115, z - 0.135);
      if (d < 0.04) c.setRGB(0.95, 0.95, 0.9);
      if (Math.hypot(Math.abs(x) - 0.066, y + 0.122, z - 0.168) < 0.017) c.setRGB(0.12, 0.3, 0.12);
      if (Math.hypot(Math.abs(x) - 0.067, y + 0.123, z - 0.171) < 0.008) c.setRGB(0.01, 0.01, 0.01);
    });
  }
  // A quill sac: a root, all spines, a mouth in it
  const L: Lump[] = [{ a: [0, 0.03, 0], b: [0, -0.09, 0], ra: 0.12, rb: 0.09, k: 0.03 }, { a: [0, -0.16, 0], b: [0.05, -0.27, 0.03], ra: 0.034, rb: 0.009, k: 0.05 }, { a: [-0.02, -0.16, 0], b: [-0.07, -0.25, -0.03], ra: 0.026, rb: 0.007, k: 0.04 }];
  L.push({ a: [0.0, 0.0, 0.125], ra: 1, s: [0.05, 0.022, 0.05], cut: true, k: 0.02 });
  const n = 46;
  for (let s = 0; s < n; s++) {
    const y = 1 - ((s + 0.5) / n) * 1.55;
    const q = Math.sqrt(Math.max(0, 1 - y * y));
    const a = s * 2.39996;
    const d: P3 = [cos(a) * q, y, sin(a) * q];
    if (d[2] > 0.72 && Math.abs(d[1]) < 0.45) continue;
    const len = 0.21 + 0.05 * sin(s * 4.1);
    L.push({ a: [d[0] * 0.1, d[1] * 0.1 + 0.01, d[2] * 0.1], b: [d[0] * len, d[1] * len + 0.03 - 0.02 * q, d[2] * len], ra: 0.012, rb: 0.0045, k: 0.018 });
  }
  return flesh(L, 0.0122, undefined, (x, y, z, c) => {
    const d = Math.hypot(x, y - 0.02, z);
    if (d > 0.15 && y > -0.12) c.lerp(new THREE.Color(0.16, 0.12, 0.14), Math.min(1, (d - 0.15) * 12));
    if (z > 0.09 && Math.abs(y) < 0.03 && Math.abs(x) < 0.05) c.multiply(new THREE.Color(0.7, 0.15, 0.15));
  });
}

let sleeper: THREE.BufferGeometry | null = null;
/**
 * Whoever's in the blue pods: a man's shape, all of one grey-blue stuff, his
 * knees drawn up and his arms round them. Middle of his chest at the origin.
 */
export function podFigure(): THREE.BufferGeometry {
  if (sleeper) return sleeper;
  const L: Lump[] = [
    // Trunk: pelvis, belly, the cage of the chest, the bent back
    { a: [0, -0.33, -0.05], ra: 1, s: [0.145, 0.1, 0.115], k: 0.06 },
    { a: [0, -0.3, -0.06], b: [0, -0.1, -0.09], ra: 0.1, rb: 0.105, k: 0.06 },
    { a: [0, 0.03, -0.06], ra: 1, s: [0.158, 0.165, 0.115], k: 0.06 },
    { a: [-0.07, 0.07, 0.03], b: [0.07, 0.07, 0.03], ra: 0.052, k: 0.05 },
    { a: [-0.135, 0.15, -0.04], b: [0.135, 0.15, -0.04], ra: 0.052, k: 0.05 },
    // Neck and head, chin on his chest
    { a: [0, 0.17, -0.03], b: [0, 0.29, 0.045], ra: 0.055, rb: 0.05, k: 0.04 },
    { a: [0, 0.385, 0.075], ra: 1, s: [0.078, 0.1, 0.098], k: 0.02 },
    { a: [0, 0.33, 0.125], b: [0, 0.31, 0.148], ra: 0.05, rb: 0.036, k: 0.03 },
    { a: [-0.035, 0.392, 0.155], b: [0.035, 0.392, 0.155], ra: 0.015, k: 0.02 },
    { a: [0, 0.382, 0.165], b: [0, 0.348, 0.186], ra: 0.01, rb: 0.015, k: 0.014 }
  ];
  for (const e of [-1, 1]) {
    L.push(
      { a: [e * 0.03, 0.375, 0.168], ra: 0.012, cut: true, k: 0.012 },
      { a: [e * 0.077, 0.372, 0.062], b: [e * 0.082, 0.395, 0.052], ra: 0.013, rb: 0.015, k: 0.008 },
      { a: [e * 0.035, 0.26, 0.05], b: [e * 0.16, 0.17, -0.03], ra: 0.03, rb: 0.04, k: 0.04 }
    );
    // Arms, round his knees
    const sh: P3 = [e * 0.185, 0.13, -0.02];
    const el: P3 = [e * 0.25, -0.13, 0.11];
    const wr: P3 = [e * 0.075, e > 0 ? -0.19 : -0.235, 0.335];
    L.push({ a: sh, ra: 0.062, k: 0.04 }, { a: sh, b: el, ra: 0.048, rb: 0.037, k: 0.03 }, { a: [e * 0.2, 0.06, 0.02], b: [e * 0.225, -0.04, 0.07], ra: 0.046, rb: 0.042, k: 0.03 }, { a: el, b: wr, ra: 0.041, rb: 0.025, k: 0.012 });
    const palm: P3 = [e * 0.02, wr[1] - 0.012, 0.365];
    L.push({ a: wr, b: palm, ra: 0.026, rb: 0.03, k: 0.02 });
    for (let f = 0; f < 4; f++) L.push({ a: [palm[0], palm[1] + 0.021 - f * 0.0145, palm[2] + 0.006], b: [palm[0] - e * 0.07, palm[1] + 0.017 - f * 0.0155, palm[2] - 0.004], ra: 0.0105, rb: 0.0085, k: 0.006 });
    // Legs: thighs up against him, shins down, feet crossed at the ankle
    const hip: P3 = [e * 0.085, -0.35, -0.02];
    const kn: P3 = [e * 0.115, -0.1, 0.31];
    const an: P3 = [e * 0.05, -0.53, 0.25 + (e > 0 ? 0.05 : 0)];
    L.push({ a: hip, b: kn, ra: 0.088, rb: 0.056, k: 0.03 }, { a: kn, ra: 0.056, k: 0.02 }, { a: kn, b: an, ra: 0.048, rb: 0.03, k: 0.01 }, { a: [e * 0.1, -0.2, 0.27], b: [e * 0.08, -0.36, 0.255], ra: 0.05, rb: 0.038, k: 0.02 });
    L.push({ a: [an[0], an[1] - 0.02, an[2] - 0.03], b: [e * -0.01, an[1] - 0.075, an[2] + 0.12], ra: 0.033, rb: 0.023, k: 0.02 });
  }
  return (sleeper = flesh(L, 0.0165, (x, y, z) => {
    // Ribs and the knuckles of his spine, showing through
    let v = 0;
    if (y > -0.12 && y < 0.1 && Math.abs(x) > 0.05 && Math.abs(x) < 0.17 && z < 0.06) v += 0.0035 * sin2(y * 105 + Math.abs(x) * 16);
    if (z < -0.12 && Math.abs(x) < 0.035) v += 0.0085 * Math.max(0, Math.sin(y * 78)) * (1 - Math.abs(x) / 0.035);
    return v;
  }));
}
const sin2 = (v: number): number => Math.sin(v);

/** What's strapped to him: the mask and its ribbed hose, straps, electrodes on their leads. */
export function podRig(k: LabKit): void {
  k.in(0, 0.335, 0.172, 0.35, 0, 0, () => {
    k.turn('satin', C.black, [[0.058, -0.035], [0.056, 0.0], [0.036, 0.032], [0.02, 0.04], [0, 0.041]], 0, 0, 0, 14, HP);
    k.cyl('metal', C.steel, 0.018, 0.018, 0.03, 0, -0.012, 0.048, HP, 0, 0, 10);
    for (const s of [-1, 1]) k.cyl('satin', 0x3c4448, 0.02, 0.02, 0.024, s * 0.042, -0.012, 0.02, HP, 0, s * 0.6, 10);
  });
  k.ring('matte', C.rubber, 0.095, 0.007, 0, 0.36, 0.075, HP + 0.22, 0, 0, 22, 5);
  for (let i = 0; i < 9; i++) {
    const u = i / 8;
    k.ring('satin', C.black, 0.017, 0.005, 0.05 * Math.sin(u * 2.4), 0.33 + u * 0.32, 0.225 - u * 0.14, HP - 0.35, 0, 0, 10, 5);
  }
  k.hose('satin', 0x23292c, [[0, 0.325, 0.22], [0.035, 0.42, 0.21], [0.05, 0.54, 0.14], [0.04, 0.68, 0.09]], 0.0135, 18, 7);
  // Straps round his chest and shins
  k.add('matte', 0x2a2f31, new THREE.TorusGeometry(1, 0.09, 5, 30), 0, -0.04, -0.075, HP, 0, 0, 0.165, 0.13, 0.16);
  const pads: P3[] = [[0.045, 0.475, 0.09], [-0.05, 0.47, 0.06], [0.075, 0.09, 0.075], [-0.08, 0.05, 0.07], [0.0, -0.02, -0.19], [0.0, 0.1, -0.175]];
  pads.forEach((p, i) => {
    k.ball('satin', C.white, 0.015, p[0], p[1], p[2], 1, 0.7, 1, 8);
    k.ball('metal', C.steel, 0.006, p[0], p[1] + (i < 2 ? 0.011 : 0), p[2] + (i > 3 ? -0.012 : i < 2 ? 0 : 0.012), 1, 1, 1, 6);
  });
}

// ----------------------------------------------------- the big machines

/** The ring scanner: its gantry across Z… its bore along X, the bed running in from −X. */
export function ringScanner(k: LabKit): void {
  const shell = 0xb9c4c0;
  // The gantry: a turned shell round the bore, squared off at the foot
  const prof: [number, number][] = [[0.72, -0.36], [0.8, -0.43], [1.1, -0.46], [1.42, -0.42], [1.58, -0.3], [1.62, -0.1], [1.62, 0.1], [1.58, 0.3], [1.42, 0.42], [1.1, 0.46], [0.8, 0.43], [0.72, 0.36]];
  k.turn('satin', shell, prof, 0, 1.66, 0, 56, 0, 0, HP);
  k.turn('satin', 0x23292c, [[0.72, 0.36], [0.7, 0.2], [0.7, -0.2], [0.72, -0.36]], 0, 1.66, 0, 48, 0, 0, HP);
  k.box('satin', shell, 0.8, 0.7, 2.5, 0, 0.35, 0, 0, 0, 0, 0.05);
  k.box('satin', C.dark, 0.86, 0.09, 2.6, 0, 0.045, 0, 0, 0, 0, 0.01);
  for (const s of [-1, 1]) {
    // The rings of light, a dark band between, seams of the panels
    k.ring('glow', 0xff6a30, 1.24, 0.022, s * 0.452, 1.66, 0, 0, HP, 0, 64, 6);
    k.ring('satin', C.dark, 1.34, 0.03, s * 0.432, 1.66, 0, 0, HP, 0, 56, 6);
    k.ring('metal', C.steel, 0.765, 0.02, s * 0.405, 1.66, 0, 0, HP, 0, 44, 6);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      k.add('glow', i % 8 === 0 ? 0xff4030 : lit(0x8fd8ff, 0.7), new THREE.BoxGeometry(0.006, 0.012, 0.05), s * 0.452, 1.66 + Math.sin(a) * 1.02, Math.cos(a) * 1.02, -a + HP, 0, 0, 1, 1, 1, i % 3 ? 0 : 0.1 + i * 0.031);
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      k.box('satin', 0x6d7975, 0.004, 0.007, 0.32, s * 0.4545, 1.66 + Math.sin(a) * 1.12, Math.cos(a) * 1.12, -a, 0, 0, 0);
    }
  }
  // Inside the bore: detector blocks, the red line
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * TAU;
    k.box('satin', i % 2 ? 0x39434a : 0x2c3438, 0.3, 0.02, 0.12, 0, 1.66 + Math.sin(a) * 0.69, Math.cos(a) * 0.69, -a + HP, 0, 0, 0.004);
  }
  k.ring('glow', 0xff2a1a, 0.676, 0.004, 0, 1.66, 0, 0, HP, 0, 40, 4);
  // Control panels either side of the bore, on the bed's side
  for (const s of [-1, 1])
    k.in(-0.45, 1.5, s * 1.02 * 0.98, 0, -HP, 0, () => {
      k.box('satin', C.black, 0.17, 0.24, 0.03, 0, 0, 0.012, 0, 0, 0, 0.008);
      k.print(s > 0 ? 'scan' : 'touch', 0.145, 0.088, 0, 0.055, 0.0285, 0, 0, 0, true);
      for (let i = 0; i < 6; i++) k.box('satin', i === 2 ? C.red : 0x8a9498, 0.034, 0.024, 0.006, -0.045 + (i % 3) * 0.045, -0.03 - Math.floor(i / 3) * 0.036, 0.029, 0, 0, 0, 0.004);
    });
  k.print('rad', 0.3, 0.2, -0.4065, 0.42, 0.8, 0, -HP);
  k.box('satin', C.white, 0.014, 0.21, 0.31, -0.402, 0.42, 0.8, 0, 0, 0, 0.003);
  // The bed: a lift column in its skirt, the rails, the cradle, a mattress with straps
  k.box('satin', shell, 1.7, 0.12, 0.62, -1.42, 0.06, 0, 0, 0, 0, 0.02);
  for (let i = 0; i < 8; i++) k.box('matte', i % 2 ? 0x2a3235 : 0x364044, 1.3 - (i % 2) * 0.05, 0.085, 0.46 - (i % 2) * 0.05, -1.42, 0.16 + i * 0.083, 0, 0, 0, 0, 0.014);
  k.box('satin', shell, 2.0, 0.14, 0.6, -1.3, 0.87, 0, 0, 0, 0, 0.03);
  for (const s of [-1, 1]) {
    k.box('metal', C.steel, 2.6, 0.022, 0.03, -0.9, 0.955, s * 0.25, 0, 0, 0, 0.004);
    k.leds([0x8fd8ff, 0x8fd8ff, 0x8fd8ff, 0xffb040], -2.1, 0.87, 0.3012, 0.05, 0.02, 0.008, 0);
  }
  const cradle = new THREE.CylinderGeometry(0.42, 0.42, 2.9, 12, 1, true, Math.PI * 1.29, Math.PI * 0.42);
  k.add('satin', 0xd6dcd8, cradle, -0.75, 1.385, 0, 0, 0, HP);
  k.add('satin', 0xd6dcd8, insideOut(new THREE.CylinderGeometry(0.4, 0.4, 2.9, 12, 1, true, Math.PI * 1.29, Math.PI * 0.42)), -0.75, 1.385, 0, 0, 0, HP);
  for (const s of [-1, 1]) k.rod('satin', 0xd6dcd8, [-2.2, 1.063, s * 0.252], [0.7, 1.063, s * 0.252], 0.012, 6);
  k.box('satin', 0x27343a, 2.5, 0.055, 0.44, -0.8, 1.01, 0, 0, 0, 0, 0.022);
  for (const x of [-1.6, -0.9, -0.3]) {
    k.box('matte', C.black, 0.07, 0.008, 0.46, x, 1.041, 0, 0, 0, 0, 0);
    k.box('satin', C.orange, 0.05, 0.016, 0.07, x, 1.05, 0.05, 0, 0, 0, 0.005);
  }
  // The head rest
  k.box('satin', 0x27343a, 0.24, 0.06, 0.2, 0.36, 1.05, 0, 0, 0, 0, 0.02);
  for (const s of [-1, 1]) k.box('satin', 0x27343a, 0.2, 0.12, 0.05, 0.36, 1.09, s * 0.1, 0, 0, 0, 0.02);
  // Cables, off the back into the wall
  for (let i = 0; i < 4; i++) k.hose('matte', i === 1 ? 0x7a2a1a : C.rubber, [[0.42, 0.3 + i * 0.05, -0.3 + i * 0.22], [0.9, 0.12, -0.35 + i * 0.24], [1.5, 0.06 + i * 0.01, -0.2 + i * 0.16], [2.1, 0.2, -0.2 + i * 0.13], [2.24, 0.7, -0.2 + i * 0.12]], 0.028, 20, 7);
}

/** The reactor: a banded pressure vessel on a skirt, its window burning green toward −X, valves and gauges on it. */
export function reactor(k: LabKit, h: number): void {
  k.turn('satin', 0x39444a, [[0, 0], [1.24, 0], [1.24, 0.16], [1.16, 0.18], [1.16, 0.3], [1.2, 0.34], [1.2, 2.72], [1.14, 2.9], [0.98, 3.05], [0.7, 3.16], [0.3, 3.2], [0, 3.2]], 0, 0, 0, 44);
  // Flanges, bolted; ribs between
  for (const y of [0.62, 1.12, 2.12, 2.62]) {
    k.turn('metal', 0x7d878c, [[1.19, y - 0.05], [1.26, y - 0.04], [1.26, y + 0.04], [1.19, y + 0.05]], 0, 0, 0, 44);
    for (let i = 0; i < 28; i++) k.cyl('metal', C.steel, 0.02, 0.02, 0.11, Math.cos((i / 28) * TAU) * 1.232, y, Math.sin((i / 28) * TAU) * 1.232, 0, 0, 0, 6);
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU + 0.11;
    if (Math.cos(a) < -0.86) continue;
    k.box('satin', 0x2c3539, 0.05, 0.86, 0.05, Math.cos(a) * 1.205, 1.62, Math.sin(a) * 1.205, 0, -a, 0, 0.008);
  }
  k.ring('satin', C.yellow, 1.205, 0.018, 0, 0.42, 0, HP, 0, 0, 44, 5);
  // The window: thick, bolted, a grille over the light
  k.in(-1.2, 1.62, 0, 0, -HP, 0, () => {
    k.turn('metal', 0x8b959a, [[0.4, -0.1], [0.4, 0.06], [0.38, 0.085], [0.29, 0.085], [0.275, 0.07], [0.275, 0.0]], 0, 0, 0, 30, HP);
    k.cyl('glow', 0x7dff4a, 0.275, 0.275, 0.01, 0, 0, 0.012, HP, 0, 0, 26);
    k.cyl('glow', 0xe8ffc0, 0.13, 0.13, 0.01, 0, 0, 0.018, HP, 0, 0, 20);
    k.cyl('glass', 0, 0.28, 0.28, 0.02, 0, 0, 0.06, HP, 0, 0, 26);
    for (let i = 0; i < 14; i++) k.bolt(Math.cos((i / 14) * TAU) * 0.337, Math.sin((i / 14) * TAU) * 0.337, 0.09, 0.02, 0, 0, true);
    for (const s of [-0.13, 0, 0.13]) k.rod('metal', C.gun, [s, -Math.sqrt(0.075 - s * s), 0.05], [s, Math.sqrt(0.075 - s * s), 0.05], 0.011, 7);
  });
  // Panel under it
  k.in(-1.215, 0.88, 0.0, 0, -HP, 0, () => {
    k.box('satin', 0x4d585c, 0.62, 0.3, 0.09, 0, 0, 0.02, 0, 0, 0, 0.012);
    (['psi', 'temp', 'bar'] as Print[]).forEach((g, i) => {
      k.print(g, 0.13, 0.13, -0.2 + i * 0.16, 0.04, 0.0665);
      k.ring('metal', C.steel, 0.069, 0.009, -0.2 + i * 0.16, 0.04, 0.066, 0, 0, 0, 22, 5);
    });
    k.leds([0xff4030, 0xffb040, 0x5dff7a, 0x5dff7a, 0x5dff7a, 0xff4030, 0xffb040, 0x5dff7a], -0.25, -0.09, 0.066, 0.045, 0.02, 0.016);
    k.cyl('satin', C.red, 0.032, 0.036, 0.03, 0.245, -0.07, 0.07, HP, 0, 0, 16);
  });
  k.in(-0.86, 2.36, 0.86, 0, -HP / 2 * 1, 0, () => {
    k.box('satin', C.white, 0.44, 0.3, 0.012, 0, 0, 0.02, 0, 0, 0, 0.003);
    k.print('volt', 0.42, 0.28, 0, 0, 0.0272);
  });
  // Pipes up into the ceiling, each with a flange and, on two, a wheel valve
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.5;
    const x = Math.cos(a) * 0.68;
    const z = Math.sin(a) * 0.68;
    k.rod('metal', i % 2 ? C.copper : 0x98a3a8, [x, 3.1, z], [x, h, z], 0.105, 14);
    k.cyl('metal', 0x7d878c, 0.16, 0.16, 0.05, x, 3.36, z, 0, 0, 0, 18);
    k.cyl('metal', 0x7d878c, 0.16, 0.16, 0.05, x, 3.42, z, 0, 0, 0, 18);
    for (let b = 0; b < 6; b++) k.cyl('metal', C.steel, 0.014, 0.014, 0.14, x + Math.cos((b / 6) * TAU) * 0.133, 3.39, z + Math.sin((b / 6) * TAU) * 0.133, 0, 0, 0, 6);
  }
  // A manifold down its side, with hand wheels
  for (const [a, y, c] of [[2.45, 1.95, C.red], [-2.45, 1.4, C.blue]] as const)
    k.in(Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2, 0, -a + HP, 0, () => {
      k.hose('metal', C.copper, [[-0.16, 0.24, 0.0], [-0.16, 0.26, 0.13], [-0.16, 0.6, 0.14], [-0.16, 2.3, 0.14], [-0.16, 2.6, 0.13], [-0.16, 2.66, -0.02]], 0.03, 28, 8);
      k.cyl('metal', C.brass, 0.05, 0.05, 0.12, -0.16, y, 0.14, 0, 0, 0, 12);
      k.rod('metal', C.steel, [-0.16, y, 0.14], [-0.16, y, 0.28], 0.012, 8);
      k.ring('satin', c, 0.085, 0.011, -0.16, y, 0.28, 0, 0, 0, 20, 6);
      for (let i = 0; i < 4; i++) k.rod('satin', c, [-0.16, y, 0.28], [-0.16 + Math.cos(i * HP + 0.4) * 0.085, y + Math.sin(i * HP + 0.4) * 0.085, 0.28], 0.007, 6);
      for (const yy of [0.55, 2.35]) k.box('metal', C.gun, 0.09, 0.03, 0.14, -0.16, yy, 0.07);
    });
  // Ladder up the front quarter
  k.in(-0.62, 0, 1.06, 0, -0.53, 0, () => {
    for (const s of [-1, 1]) {
      k.rod('metal', C.yellow, [s * 0.18, 0.1, 0.14], [s * 0.18, 3.25, 0.14], 0.014, 7);
      for (const y of [0.5, 1.6, 2.6]) k.rod('metal', C.gun, [s * 0.18, y, 0.14], [s * 0.18, y, 0.0], 0.01, 6);
    }
    for (let y = 0.35; y < 3.2; y += 0.3) k.rod('metal', C.yellow, [-0.18, y, 0.14], [0.18, y, 0.14], 0.01, 6);
  });
}

/** An instrument rack, 1.0 wide, 0.7 deep, 2.3 high, its front on +Z: `n` says which modules are in it. The screen's place is given back. */
export function instrumentRack(k: LabKit, n: number): { x: number; y: number; z: number; w: number; h: number } {
  const F = 0.35;
  k.box('satin', C.enamelDark, 1.0, 2.24, 0.66, 0, 1.14, -0.02, 0, 0, 0, 0.012);
  k.box('satin', C.black, 0.98, 0.06, 0.62, 0, 0.03, 0, 0, 0, 0, 0);
  k.box('satin', 0x1d2326, 0.86, 2.08, 0.01, 0, 1.17, F - 0.034, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('satin', C.enamel, 0.07, 2.22, 0.05, s * 0.463, 1.15, F - 0.022, 0, 0, 0, 0.008);
    k.box('metal', C.steel, 0.022, 2.06, 0.012, s * 0.41, 1.17, F - 0.022, 0, 0, 0, 0);
    for (let y = 0.2; y < 2.15; y += 0.13) k.bolt(s * 0.41, y, F - 0.014, 0.006);
  }
  k.box('satin', C.enamel, 0.99, 0.08, 0.05, 0, 2.23, F - 0.022, 0, 0, 0, 0.008);
  k.print('vent', 0.5, 0.05, 0, 2.23, F + 0.0045);
  const panel = (y: number, h: number, c = 0x5d696c): void => {
    k.box('satin', c, 0.79, h - 0.012, 0.022, 0, y, F - 0.012, 0, 0, 0, 0.004);
    for (const s of [-1, 1]) {
      k.bolt(s * 0.375, y + h / 2 - 0.022, F, 0.006);
      k.bolt(s * 0.375, y - h / 2 + 0.022, F, 0.006);
    }
  };
  const Z = F + 0.0005;
  const r = dice(n * 37 + 5);
  // Screen module (the scene draws on it)
  panel(1.62, 0.5, 0x4c575a);
  k.box('satin', C.black, 0.56, 0.38, 0.03, -0.07, 1.62, F, 0, 0, 0, 0.01);
  for (let i = 0; i < 4; i++) {
    k.cyl('satin', C.black, 0.021, 0.024, 0.022, 0.29, 1.77 - i * 0.1, F + 0.01, HP, 0, 0, 14);
    k.box('satin', C.white, 0.0035, 0.014, 0.003, 0.29 + Math.sin(i * 1.7) * 0.01, 1.77 - i * 0.1 + Math.cos(i * 1.7) * 0.01, F + 0.022, 0, 0, -i * 1.7, 0);
  }
  // A strip of lights
  panel(1.945, 0.14);
  for (let row = 0; row < 2; row++) k.leds(Array.from({ length: 16 }, () => (r() < 0.2 ? 0xff4030 : r() < 0.35 ? 0xffb040 : 0x5dff9a)), -0.33, 1.965 - row * 0.034, Z, 0.036, 0.018, 0.014);
  k.print('clock', 0.11, 0.05, 0.31, 1.948, Z, 0, 0, 0, true);
  if (n % 2 === 0) {
    // Switches, dials
    panel(1.2, 0.3);
    k.print('switches', 0.36, 0.24, -0.17, 1.2, Z);
    (['bar', 'temp', 'psi'] as Print[]).forEach((g, i) => {
      if (i > 1) return;
      k.print(g, 0.13, 0.13, 0.1 + i * 0.17, 1.22, Z);
      k.ring('metal', C.steel, 0.069, 0.008, 0.1 + i * 0.17, 1.22, Z, 0, 0, 0, 20, 5);
    });
    k.leds([0x5dff7a, 0x5dff7a, 0xff4030], 0.12, 1.105, Z, 0.05, 0.016, 0.012);
    // Patch panel, its leads hanging in loops
    panel(0.94, 0.18, 0x3a4346);
    k.print('ports', 0.6, 0.12, 0, 0.955, Z);
    for (let i = 0; i < 7; i++) {
      const x0 = -0.27 + i * 0.075;
      const x1 = x0 + 0.1 + r() * 0.2;
      k.hose('matte', [C.yellow, C.blue, C.red, C.white, C.orange][i % 5], [[x0, 0.975, F], [x0 + 0.01, 0.95, F + 0.05], [(x0 + x1) / 2, 0.84 - r() * 0.07, F + 0.07], [x1 - 0.01, 0.9, F + 0.05], [x1, 0.925, F]], 0.005, 14, 5);
    }
  } else {
    // A tape-reel recorder: it's always been there
    panel(1.16, 0.38, 0x3a4346);
    for (const s of [-1, 1]) {
      k.cyl('satin', 0x1b1e20, 0.13, 0.13, 0.012, s * 0.17, 1.2, F + 0.012, HP, 0, 0, 24);
      k.ring('metal', C.steel, 0.132, 0.004, s * 0.17, 1.2, F + 0.018, 0, 0, 0, 26, 4);
      for (let i = 0; i < 3; i++) k.box('metal', C.steel, 0.028, 0.11, 0.004, s * 0.17 + Math.sin((i * TAU) / 3 + s) * 0.06, 1.2 + Math.cos((i * TAU) / 3 + s) * 0.06, F + 0.02, 0, 0, -(i * TAU) / 3 - s, 0);
      k.cyl('metal', C.steel, 0.022, 0.022, 0.02, s * 0.17, 1.2, F + 0.024, HP, 0, 0, 12);
    }
    k.box('satin', C.black, 0.16, 0.05, 0.03, 0, 1.03, F + 0.01, 0, 0, 0, 0.006);
    for (let i = 0; i < 5; i++) k.box('satin', i === 4 ? C.red : 0x9aa4a8, 0.026, 0.018, 0.012, -0.29 + i * 0.034, 1.03, F + 0.004, 0, 0, 0, 0.004);
    panel(0.9, 0.12);
    k.leds(Array.from({ length: 10 }, (_, i) => (i > 7 ? 0xff4030 : i > 5 ? 0xffb040 : 0x5dff9a)), -0.3, 0.9, Z, 0.03, 0.02, 0.05, 0.5);
  }
  // Below: a drawer of a keyboard, blank panels, a vent
  k.box('satin', C.black, 0.8, 0.03, 0.2, 0, 0.78, F + 0.06, 0.06, 0, 0, 0.006);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 14; i++) k.box('satin', (i * 3 + j) % 11 ? 0x6d777a : C.red, 0.034, 0.008, 0.026, -0.3 + i * 0.044 + j * 0.006, 0.799 - j * 0.0022, F + 0.01 + j * 0.036, 0.06, 0, 0, 0);
  panel(0.58, 0.24);
  k.print('vent', 0.62, 0.17, 0, 0.58, Z);
  panel(0.3, 0.28, n % 2 ? 0x5d696c : 0x4c575a);
  k.print(n % 2 ? 'volt' : 'barcode', n % 2 ? 0.24 : 0.16, n % 2 ? 0.16 : 0.08, -0.2, 0.3, Z);
  k.rod('metal', C.steel, [0.14, 0.33, F + 0.035], [0.34, 0.33, F + 0.035], 0.008, 7);
  for (const x of [0.15, 0.33]) k.rod('metal', C.steel, [x, 0.33, F], [x, 0.33, F + 0.035], 0.007, 6);
  return { x: -0.07, y: 1.62, z: F + 0.0165, w: 0.5, h: 0.32 };
}

/** A gas cylinder with its regulator (or its cap on). */
export function gasCylinder(k: LabKit, shoulder: number, name: Print, reg: boolean, h = 1.46): void {
  k.turn('satin', 0x4a5558, [[0, 0], [0.118, 0], [0.13, 0.012], [0.13, h * 0.8]], 0, 0, 0, 20);
  k.turn('satin', shoulder, [[0.13, h * 0.8], [0.13, h * 0.84], [0.115, h * 0.905], [0.075, h * 0.955], [0.042, h * 0.975], [0.042, h]], 0, 0, 0, 20);
  k.wrap(name, 0.1312, 0.1, 1.7, 0, h * 0.66, 0);
  k.ring('metal', C.steel, 0.131, 0.004, 0, 0.1, 0, HP, 0, 0, 20, 4);
  if (!reg) {
    k.turn('metal', C.gun, [[0.046, h - 0.01], [0.046, h + 0.12], [0.03, h + 0.155], [0, h + 0.16]], 0, 0, 0, 14);
    for (const s of [-1, 1]) k.cyl('satin', C.black, 0.013, 0.013, 0.094, 0, h + 0.07, 0, s * HP, 0, 0, 8);
    return;
  }
  k.cyl('metal', C.brass, 0.022, 0.026, 0.09, 0, h + 0.04, 0, 0, 0, 0, 12);
  k.cyl('satin', C.black, 0.036, 0.036, 0.02, 0, h + 0.1, 0, 0, 0, 0, 8);
  k.rod('metal', C.brass, [0, h + 0.04, 0], [0, h + 0.04, 0.12], 0.016, 10);
  k.turn('metal', C.brass, [[0, 0], [0.036, 0], [0.036, 0.03], [0.02, 0.045], [0, 0.046]], 0, h + 0.04, 0.12, 14, HP);
  k.rod('satin', C.black, [0, h + 0.04, 0.16], [0, h + 0.04, 0.2], 0.014, 8);
  for (const [s, g] of [[-1, 'bar'], [1, 'psi']] as const) {
    k.rod('metal', C.brass, [0, h + 0.05, 0.12], [s * 0.05, h + 0.1, 0.12], 0.007, 7);
    k.in(s * 0.055, h + 0.125, 0.12, 0, 0, 0, () => {
      k.cyl('metal', C.brass, 0.036, 0.036, 0.026, 0, 0, 0, HP, 0, 0, 18);
      k.print(g, 0.062, 0.062, 0, 0, 0.0142);
      k.ring('metal', C.brass, 0.034, 0.004, 0, 0, 0.014, 0, 0, 0, 18, 5);
    });
  }
  k.hose('matte', shoulder, [[0.03, h + 0.03, 0.13], [0.1, h - 0.03, 0.16], [0.12, h - 0.4, 0.15], [0.1, 0.5, 0.17], [0.16, 0.05, 0.2], [0.3, 0.015, 0.14]], 0.0095, 26, 6);
}

/** A chain across, hung in a curve from a to b. */
export function chain(k: LabKit, a: P3, b: P3, sag: number, n = 26): void {
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const x = a[0] + (b[0] - a[0]) * u;
    const y = a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u);
    const z = a[2] + (b[2] - a[2]) * u;
    k.add('metal', C.steel, new THREE.TorusGeometry(0.0125, 0.0032, 3, 7), x, y, z, i % 2 ? HP : 0, Math.atan2(a[2] - b[2], b[0] - a[0]), 0, 1.7, 1, 1);
  }
}

// -------------------------------------------------------------- the island

/**
 * The island: 3.7 × 1.32, its top at 0.91, cupboards both sides, a sink at
 * its west end, a centrifuge at the east, sample racks where the arm goes
 * for them. Its middle at the origin.
 */
export function island(k: LabKit): void {
  k.box('satin', C.black, 3.46, 0.1, 1.06, 0, 0.05, 0, 0, 0, 0, 0);
  k.box('satin', C.enamelDark, 3.56, 0.78, 1.14, 0, 0.48, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('satin', C.enamel, 0.026, 0.86, 1.2, s * 1.79, 0.44, 0, 0, 0, 0, 0.004);
    k.in(0, 0, 0, 0, s < 0 ? Math.PI : 0, 0, () => fronts(k, 3.54, 0.575, 0.872, s < 0 ? 77 : 41));
    // On its ends: a socket box, towels, a hook with a coat brush
    k.box('satin', C.white, 0.02, 0.09, 0.16, s * 1.806, 0.7, -0.3, 0, 0, 0, 0.004);
    for (const z of [-0.34, -0.26]) k.box('matte', C.black, 0.003, 0.02, 0.006, s * 1.8175, 0.7, z, 0, 0, 0, 0);
  }
  k.slab('satin', C.epoxy, 3.7, 0.038, 1.32, 0, 0.891, 0, 0.13);
  for (const s of [-1, 1]) {
    k.add('satin', C.epoxy, new THREE.CylinderGeometry(0.019, 0.019, 3.7, 8, 18), 0, 0.891, s * 0.66, 0, 0, HP);
    k.add('satin', C.epoxy, new THREE.CylinderGeometry(0.019, 0.019, 1.32, 8, 7), s * 1.85, 0.891, 0, HP);
  }
  k.in(-1.15, 0, 0.0, 0, 0, 0, () => sink(k, 0.91, 0.56, 0.4));
  // A drying rack of glass behind it
  k.in(-1.55, 0.91, -0.42, 0, 0, 0, () => {
    k.box('satin', C.white, 0.34, 0.3, 0.02, 0, 0.17, -0.05, -0.12, 0, 0, 0.004);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) {
      const x = -0.12 + i * 0.08;
      const y = 0.08 + j * 0.09;
      k.rod('satin', C.white, [x, y, -0.04], [x, y + 0.035, 0.04], 0.004, 5);
      if ((i + j * 2) % 3 === 0) k.in(x, y + 0.075, 0.075, 2.0, 0, 0, () => glassware(k, 'conical', 0, 'buffer', 0), 0.62);
    }
  });
  k.in(1.15, 0.91, 0.05, 0, 0, 0, () => {
    centrifuge(k);
  });
  // The racks: tubes lit from under, two and two (the arm's got them by heart)
  for (const [x, z, s] of [[0.15, 0.25, 1], [0.5, -0.3, 3]]) {
    k.box('satin', C.dark, 0.52, 0.034, 0.17, x, 0.928, z, 0, 0, 0, 0.006);
    k.box('metal', 0x8e989d, 0.5, 0.005, 0.15, x, 0.9475, z, 0, 0, 0, 0);
    for (const e of [-1, 1]) k.box('metal', 0x8e989d, 0.006, 0.07, 0.15, x + e * 0.252, 0.98, z, 0, 0, 0, 0);
    k.box('metal', 0x8e989d, 0.504, 0.005, 0.045, x, 1.008, z, 0, 0, 0, 0);
    for (let i = 0; i < 8; i++) {
      const c = [0x5dff7a, 0x41c8ff, 0xc060ff, 0xffb040][(i + s) % 4];
      const tx = x - 0.21 + i * 0.06;
      k.ring('glow', c, 0.014, 0.0022, tx, 0.951, z, HP, 0, 0, 12, 4);
      k.cyl('fluid', c, 0.0098, 0.0085, 0.075, tx, 0.992, z, 0, 0, 0, 8);
      k.turn('glass', 0, [[0.006, 0.951], [0.012, 0.957], [0.012, 1.062], [0.0135, 1.066]], tx, 0, z, 9);
    }
    k.print('barcode', 0.07, 0.022, x - 0.18, 0.928, z + 0.0862);
  }
  k.in(-0.52, 0.91, 0.36, 0, 0.2, 0, () => clipboard(k, 'noteB'));
  k.in(-0.2, 0.91, 0.38, 0, -0.32, 0, () => notebook(k));
  k.in(-0.18, 0.91, -0.38, 0, 0, 0, () => pipettes(k));
  k.in(1.56, 0.91, -0.38, 0, 2.2, 0, () => mugOf(k, 0xa8261c));
  k.in(1.55, 0.91, 0.36, 0, -0.3, 0, () => microscope(k));
  k.in(0.86, 0.91, 0.44, 0, 0.1, 0, () => glassware(k, 'petri', 0xd8b878));
  k.in(0.72, 0.91, 0.42, 0, 0.5, 0, () => glassware(k, 'beaker', 0x38c0ff));
  k.in(-0.62, 0.91, -0.42, 0, 0, 0, () => glassware(k, 'wash', 0, 'ethanol'));
  k.in(-0.74, 0.91, -0.36, 0, 0.6, 0, () => glassware(k, 'amber', 0, 'acetone'));
  k.in(1.0, 0.91, -0.48, 0, 0.15, 0, () => gloveBox(k, 0x4f8a5c, 0x7ab88a));
}

/** The arm a screen's on, off the island's back edge: the screen's middle comes at y = 1.62, z = 0, facing +Z tipped down. */
export function screenArm(k: LabKit): void {
  k.box('satin', C.black, 0.09, 0.024, 0.09, 0, 0.922, -0.02, 0, 0, 0, 0.005);
  k.rod('metal', C.steel, [0, 0.92, -0.02], [0, 1.44, -0.02], 0.017, 10);
  k.cyl('satin', C.black, 0.028, 0.028, 0.05, 0, 1.44, -0.02, 0, 0, 0, 14);
  k.rod('satin', C.white, [0, 1.44, -0.02], [0, 1.6, -0.085], 0.015, 9);
  k.box('satin', C.black, 0.1, 0.1, 0.03, 0, 1.61, -0.055, -0.12);
  k.in(0, 1.62, 0, -0.12, 0, 0, () => {
    k.box('satin', 0x23282b, 0.62, 0.4, 0.034, 0, 0, -0.018, 0, 0, 0, 0.009);
    k.box('satin', 0x1a1e20, 0.42, 0.26, 0.03, 0, 0, -0.043, 0, 0, 0, 0.012);
    for (let i = 0; i < 5; i++) k.box('satin', 0x4a5357, 0.012, 0.005, 0.004, 0.18 + i * 0.022, -0.187, 0.0, 0, 0, 0, 0);
    k.leds([0x5dff9a], -0.29, -0.187, 0.0003, 0.02, 0.007, 0.005, 0);
    k.print('sticky', 0.05, 0.05, 0.275, 0.14, 0.004, 0, 0, 0.1);
  });
  k.hose('matte', C.rubber, [[0.02, 1.56, -0.08], [0.05, 1.36, -0.07], [0.03, 1.15, -0.045], [0.02, 0.98, -0.035], [0.08, 0.917, -0.03]], 0.006, 18, 5);
}

/** The canopy over the island and its way up to the ceiling: `up` from its rim to there. */
export function canopy(k: LabKit, up: number): void {
  const W = 3.1;
  const D = 1.25;
  // A shallow tapered hood, seamed; four sides from the rim to the throat
  const y1 = 0.42;
  const tw = 0.62;
  const td = 0.56;
  const side = (a: P3, b: P3, c: P3, d: P3, col: number): void => {
    const g = new THREE.PlaneGeometry(1, 1, 10, 3);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5;
      const v = p.getY(i) + 0.5;
      const q = [0, 1, 2].map((n) => (a[n] * (1 - u) + b[n] * u) * (1 - v) + (d[n] * (1 - u) + c[n] * u) * v);
      p.setXYZ(i, q[0], q[1], q[2]);
    }
    g.computeVertexNormals();
    k.add('metal', col, g);
  };
  const x = W / 2;
  const z = D / 2;
  side([-x, 0, z], [x, 0, z], [tw / 2, y1, td / 2], [-tw / 2, y1, td / 2], 0x9aa4a9);
  side([x, 0, -z], [-x, 0, -z], [-tw / 2, y1, -td / 2], [tw / 2, y1, -td / 2], 0x9aa4a9);
  side([x, 0, z], [x, 0, -z], [tw / 2, y1, -td / 2], [tw / 2, y1, td / 2], 0x89939a);
  side([-x, 0, -z], [-x, 0, z], [-tw / 2, y1, td / 2], [-tw / 2, y1, -td / 2], 0x89939a);
  for (const s of [-1, 1]) {
    k.slab('metal', C.steel, W + 0.02, 0.17, 0.02, 0, -0.085, s * z, 0.3);
    k.slab('metal', C.steel, 0.02, 0.17, D, s * x, -0.085, 0, 0.3);
    k.box('metal', C.gun, W + 0.05, 0.02, 0.035, 0, -0.172, s * z, 0, 0, 0, 0.005);
    k.box('metal', C.gun, 0.035, 0.02, D + 0.03, s * x, -0.172, 0, 0, 0, 0, 0.005);
    for (let i = 0; i < 13; i++) k.bolt(-1.5 + i * 0.25, -0.03, s * (z + 0.0105), 0.009, 0, s < 0 ? Math.PI : 0);
  }
  k.print('food', 0.36, 0.24 * 0.5, 0.9, -0.09, z + 0.0125);
  k.print('bio', 0.2, 0.13, -1.2, -0.09, z + 0.0125);
  // Up inside: filters on a slope, and the strips of light
  k.slab('metal', 0x6d777c, W - 0.05, 0.01, D - 0.05, 0, -0.03, 0, 0.3);
  for (let i = 0; i < 6; i++)
    for (const s of [-1, 1]) {
      k.box('metal', C.steel, 0.44, 0.014, 0.4, -1.25 + i * 0.5, -0.045, s * 0.3, s * 0.1, 0, 0, 0.004);
      for (let j = 0; j < 7; j++) k.box('satin', 0x2a3134, 0.4, 0.004, 0.018, -1.25 + i * 0.5, -0.0535 - s * (j - 3) * 0.005, s * 0.3 + (j - 3) * 0.05, s * 0.1, 0, 0, 0);
    }
  k.box('satin', C.white, 2.72, 0.04, 0.16, 0, -0.06, 0, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) k.cyl('glow', 0xeef8ff, 0.016, 0.016, 2.6, 0, -0.088, s * 0.04, 0, 0, HP, 8);
  for (const s of [-1, 1]) for (const e of [-1, 1]) k.box('satin', C.white, 0.03, 0.05, 0.05, s * 1.31, -0.085, e * 0.04, 0, 0, 0, 0.004);
  // The round duct up, its clamps
  k.box('metal', C.gun, tw + 0.06, 0.04, td + 0.06, 0, y1 + 0.02, 0, 0, 0, 0, 0.006);
  k.cyl('metal', 0x98a2a8, 0.26, 0.26, up - y1, 0, y1 + (up - y1) / 2, 0, 0, 0, 0, 26);
  for (const y of [y1 + 0.12, y1 + 0.5, y1 + 0.88]) if (y < up - 0.05) {
    k.cyl('metal', C.gun, 0.272, 0.272, 0.05, 0, y, 0, 0, 0, 0, 26);
    k.box('metal', C.steel, 0.04, 0.06, 0.05, 0, y, 0.285);
  }
  // Hung on rods with turnbuckles
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    k.rod('metal', C.steel, [s * 1.45, 0, e * 0.55], [s * 1.45, up, e * 0.55], 0.007, 6);
    k.cyl('metal', C.gun, 0.018, 0.018, 0.1, s * 1.45, 0.3, e * 0.55, 0, 0, 0, 6);
    k.cyl('metal', C.gun, 0.03, 0.03, 0.02, s * 1.45, up - 0.01, e * 0.55, 0, 0, 0, 10);
  }
}

/** A run of square duct `len` along X, its middle at the origin: flanges, stiffened panels, hangers, grilles under it. */
export function ductRun(k: LabKit, len: number, up: number): void {
  const w = 0.62;
  const h = 0.42;
  k.slab('metal', 0x8a949a, len, h, w, 0, 0, 0, 0.4);
  const n = Math.round(len / 1.45);
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + 0.03 + (i / n) * (len - 0.06);
    for (const s of [-1, 1]) {
      k.box('metal', C.gun, 0.05, h + 0.1, 0.03, x, 0, s * (w / 2 + 0.015), 0, 0, 0, 0.004);
      k.box('metal', C.gun, 0.05, 0.03, w + 0.08, x, s * (h / 2 + 0.015), 0, 0, 0, 0, 0.004);
      k.bolt(x, h / 2 - 0.04, s * (w / 2 + 0.032), 0.012, 0, s < 0 ? Math.PI : 0, true);
      k.bolt(x, -h / 2 + 0.04, s * (w / 2 + 0.032), 0.012, 0, s < 0 ? Math.PI : 0, true);
    }
    if (i < n) {
      const m = x + (len - 0.06) / n / 2;
      const l = (len - 0.06) / n - 0.16;
      // The cross-break that stops it drumming
      for (const s of [-1, 1]) {
        const a = Math.atan2(h - 0.08, l);
        for (const e of [-1, 1]) k.box('metal', 0x97a1a7, Math.hypot(l, h - 0.08), 0.007, 0.004, m, 0, s * (w / 2 + 0.001), 0, 0, e * a, 0);
      }
      if (i % 3 === 1) {
        k.box('metal', C.gun, 0.54, 0.02, 0.34, m, -h / 2 - 0.008, 0, 0, 0, 0, 0.004);
        for (let j = 0; j < 8; j++) k.box('metal', C.steel, 0.5, 0.012, 0.012, m, -h / 2 - 0.022, -0.13 + j * 0.037, 0.6, 0, 0, 0);
      }
      if (i % 2 === 0) for (const s of [-1, 1]) k.rod('metal', C.steel, [m, -h / 2 - 0.03, s * (w / 2 + 0.05)], [m, up, s * (w / 2 + 0.05)], 0.007, 6);
      if (i % 2 === 0) k.box('metal', C.gun, 0.04, 0.03, w + 0.14, m, -h / 2 - 0.035, 0, 0, 0, 0, 0.004);
    }
  }
}

/** The trolley by the machines: two shelves with lips, its top at 0.865. */
export function trolley(k: LabKit): void {
  for (const y of [0.35, 0.85]) {
    k.box('metal', 0xa6b0b5, 0.9, 0.03, 0.5, 0, y, 0, 0, 0, 0, 0.004);
    for (const s of [-1, 1]) k.box('metal', C.steel, 0.9, 0.03, 0.006, 0, y + 0.022, s * 0.25, 0, 0, 0, 0);
    for (const s of [-1, 1]) k.box('metal', C.steel, 0.006, 0.03, 0.5, s * 0.45, y + 0.022, 0, 0, 0, 0, 0);
  }
  for (const s of [-1, 1]) for (const e of [-1, 1]) {
    k.rod('metal', C.steel, [s * 0.43, 0.09, e * 0.23], [s * 0.43, 0.95, e * 0.23], 0.012, 8);
    k.box('metal', C.gun, 0.03, 0.045, 0.03, s * 0.43, 0.085, e * 0.23, 0, 0, 0, 0.004);
    k.cyl('matte', C.rubber, 0.037, 0.037, 0.022, s * 0.43, 0.037, e * 0.23, 0, 0, HP, 14);
    k.cyl('metal', C.steel, 0.014, 0.014, 0.03, s * 0.43, 0.037, e * 0.23, 0, 0, HP, 8);
  }
  for (const s of [-1, 1]) k.hose('metal', C.steel, [[s * 0.43, 0.94, 0.23], [s * 0.5, 0.965, 0.22], [s * 0.51, 0.965, 0], [s * 0.5, 0.965, -0.22], [s * 0.43, 0.94, -0.23]], 0.012, 18, 7);
  k.in(-0.2, 0, 0, 0, 0, 0, () => instrumentTray(k, 0.42, 0.3, 0.871, true));
  k.in(0.25, 0.865, -0.13, 0, 0.12, 0, () => gloveBox(k));
  // Below: a coiled hose, a box of dressings, a bottle
  k.in(-0.2, 0.37, 0.02, 0, 0, 0, () => {
    for (let i = 0; i < 4; i++) k.ring('matte', 0xa06a3a, 0.13 - i * 0.006, 0.01, 0, 0.012 + i * 0.017, 0, HP, 0, 0, 22, 6);
  });
  k.box('matte', C.white, 0.22, 0.12, 0.16, 0.15, 0.425, 0.06, 0, 0.2, 0, 0.004);
  k.print('aid', 0.1, 0.075, 0.166, 0.43, 0.1415, 0, 0.2);
  k.in(0.33, 0.366, -0.08, 0, 0.3, 0, () => glassware(k, 'amber', 0, 'acetone'), 1.2);
}

// ---------------------------------------------------------- round the walls

/** An upright cabinet with a glass door, lit inside, full of samples. 0.74 wide, 2.0 high, 0.66 deep, its back at −0.33. */
export function sampleFridge(k: LabKit): void {
  k.box('satin', C.white, 0.74, 0.03, 0.66, 0, 1.985, 0, 0, 0, 0, 0.008);
  k.box('satin', C.white, 0.74, 0.3, 0.66, 0, 0.17, 0, 0, 0, 0, 0.012);
  for (const s of [-1, 1]) k.box('satin', C.white, 0.04, 1.67, 0.66, s * 0.35, 1.145, 0, 0, 0, 0, 0.008);
  k.box('satin', 0xc4d4d4, 0.68, 1.66, 0.03, 0, 1.145, -0.31, 0, 0, 0, 0);
  k.box('satin', C.white, 0.74, 0.18, 0.05, 0, 1.89, 0.305, 0, 0, 0, 0.01);
  k.print('cold', 0.17, 0.075, -0.2, 1.89, 0.3315, 0, 0, 0, true);
  k.print('bio', 0.2, 0.134, 0.2, 1.888, 0.3315);
  k.print('vent', 0.56, 0.16, 0, 0.16, 0.3315);
  for (const s of [-1, 1]) k.box('glow', 0xbfeaff, 0.012, 1.4, 0.014, s * 0.318, 1.1, 0.24, 0, 0, 0, 0);
  const r = dice(88);
  for (let j = 0; j < 5; j++) {
    const y = 0.38 + j * 0.29;
    for (let i = 0; i < 9; i++) k.rod('metal', C.steel, [-0.32 + i * 0.08, y, -0.28], [-0.32 + i * 0.08, y, 0.22], 0.003, 4);
    k.rod('metal', C.steel, [-0.33, y, 0.22], [0.33, y, 0.22], 0.005, 5);
    for (let i = 0; i < 6; i++) {
      const x = -0.26 + i * 0.104;
      const what = r();
      if (what < 0.45) {
        const c = [0xa01c1c, 0x7a1414, 0xb84cff, 0x4cff70][Math.floor(r() * 4)];
        k.box('fluid', c, 0.078, 0.14, 0.03, x, y + 0.085, 0.1, -0.08, 0, 0, 0.013);
        k.box('satin', C.white, 0.05, 0.016, 0.012, x, y + 0.162, 0.094, -0.08);
        k.print('marrow', 0.056, 0.042, x, y + 0.095, 0.1165, -0.08);
      } else if (what < 0.85) k.in(x, y + 0.004, 0.08, 0, (r() - 0.5) * 0.4, 0, () => glassware(k, r() < 0.5 ? 'bottle' : 'amber', LIQUIDS[Math.floor(r() * 6)], (['k6', 'growth', 'saline', 'marrow'] as Print[])[Math.floor(r() * 4)], 0.8, 9));
    }
  }
  // The door: frame, glass, handle; mist at the foot of it
  for (const s of [-1, 1]) k.box('satin', 0x55626a, 0.05, 1.46, 0.035, s * 0.335, 1.075, 0.32, 0, 0, 0, 0.006);
  for (const y of [0.345, 1.785]) k.box('satin', 0x55626a, 0.72, 0.05, 0.035, 0, y, 0.32, 0, 0, 0, 0.006);
  k.box('glass', 0, 0.62, 1.4, 0.008, 0, 1.065, 0.322, 0, 0, 0, 0);
  k.rod('metal', C.steel, [0.3, 0.85, 0.375], [0.3, 1.3, 0.375], 0.01, 8);
  for (const y of [0.87, 1.28]) k.rod('metal', C.steel, [0.3, y, 0.33], [0.3, y, 0.375], 0.008, 6);
}

/** A chest freezer, 1.1 × 0.95 × 0.66, its lid's edge furred with ice. */
export function cryoChest(k: LabKit): void {
  k.box('satin', 0xb6c2c4, 1.1, 0.72, 0.64, 0, 0.43, 0, 0, 0, 0, 0.02);
  k.box('satin', C.black, 1.04, 0.07, 0.58, 0, 0.035, 0, 0, 0, 0, 0);
  k.box('matte', C.rubber, 1.09, 0.016, 0.63, 0, 0.798, 0, 0, 0, 0, 0);
  k.box('satin', C.white, 1.12, 0.12, 0.67, 0, 0.868, 0, 0, 0, 0, 0.03);
  k.rod('metal', C.steel, [-0.16, 0.86, 0.375], [0.16, 0.86, 0.375], 0.012, 8);
  for (const x of [-0.14, 0.14]) k.rod('metal', C.steel, [x, 0.86, 0.33], [x, 0.86, 0.375], 0.01, 7);
  k.print('cold', 0.15, 0.066, 0.36, 0.66, 0.3215, 0, 0, 0, true);
  k.print('bio', 0.24, 0.16, -0.3, 0.55, 0.3215);
  k.print('vent', 0.3, 0.14, 0.32, 0.24, 0.3215);
  k.box('metal', C.steel, 0.06, 0.08, 0.02, -0.46, 0.8, 0.33, 0, 0, 0, 0.005);
  const r = dice(5);
  for (let i = 0; i < 40; i++) k.add('matte', 0xe4f2f6, new THREE.DodecahedronGeometry(0.012 + r() * 0.014, 0), -0.53 + r() * 1.06, 0.795 + (r() - 0.6) * 0.02, 0.322 + r() * 0.012, r() * 3, r() * 3, 0, 1.3, 0.8, 0.7);
  k.in(0.3, 0.928, -0.05, 0, 0.3, 0, () => iceBucket(k));
  k.in(-0.25, 0.928, 0.02, 0, -0.25, 0, () => clipboard(k, 'noteC'));
}

/** A dewar of something cold, breathing: 0.95 high. */
export function dewar(k: LabKit): void {
  k.turn('metal', 0xa8b4ba, [[0, 0.09], [0.16, 0.09], [0.21, 0.12], [0.22, 0.18], [0.22, 0.6], [0.19, 0.7], [0.1, 0.76], [0.075, 0.8], [0.075, 0.86]], 0, 0, 0, 24);
  k.turn('satin', 0x3a6ea8, [[0.09, 0.85], [0.095, 0.88], [0.085, 0.92], [0.03, 0.93], [0, 0.931]], 0, 0, 0, 16);
  for (const y of [0.24, 0.52]) k.ring('metal', C.steel, 0.221, 0.008, 0, y, 0, HP, 0, 0, 26, 5);
  for (const s of [-1, 1]) k.hose('metal', C.steel, [[s * 0.17, 0.68, 0], [s * 0.24, 0.74, 0], [s * 0.21, 0.82, 0], [s * 0.13, 0.79, 0]], 0.011, 14, 6);
  k.wrap('nitrogen', 0.2225, 0.12, 1.4, 0, 0.38, 0);
  k.wrap('bio', 0.2225, 0.15, 0.95, 0, 0.38, 0, 2.2);
  castors(k, 0.22, 4, 0.075);
}

/** An emergency shower over an eyewash bowl, on its pipe: back against the wall at z = −0.3. */
export function emergencyShower(k: LabKit): void {
  k.rod('satin', C.green, [0, 0, -0.2], [0, 2.3, -0.2], 0.026, 12);
  k.cyl('satin', C.green, 0.11, 0.12, 0.02, 0, 0.01, -0.2, 0, 0, 0, 18);
  k.hose('satin', C.green, [[0, 2.28, -0.2], [0, 2.38, -0.17], [0, 2.4, 0.0], [0, 2.4, 0.12]], 0.024, 14, 9);
  k.turn('satin', C.yellow, [[0.13, 2.27], [0.125, 2.3], [0.05, 2.36], [0.026, 2.42]], 0, 0, 0.13, 22);
  k.cyl('satin', 0x3a4438, 0.125, 0.125, 0.006, 0, 2.275, 0.13, 0, 0, 0, 22);
  // The pull: a rod with a triangle on the end of it
  k.rod('metal', C.steel, [0.14, 2.34, -0.08], [0.14, 1.72, -0.08], 0.005, 6);
  k.rod('metal', C.steel, [0, 2.34, -0.08], [0.15, 2.34, -0.08], 0.008, 6);
  for (const [a, b] of [[[0.14, 1.73, -0.08], [0.06, 1.6, -0.08]], [[0.14, 1.73, -0.08], [0.22, 1.6, -0.08]], [[0.06, 1.6, -0.08], [0.22, 1.6, -0.08]]] as [P3, P3][]) k.rod('satin', C.yellow, a, b, 0.008, 6);
  // The bowl, its two jets under dust caps, the paddle
  k.turn('metal', C.steel, [[0.03, 0.93], [0.1, 0.94], [0.155, 1.0], [0.165, 1.03], [0.158, 1.03], [0.095, 0.955], [0, 0.95]], 0, 0, 0.0, 22);
  k.rod('satin', C.green, [0, 0.92, -0.2], [0, 0.92, 0], 0.02, 9);
  for (const s of [-1, 1]) {
    k.hose('metal', C.steel, [[0, 0.95, 0], [s * 0.05, 0.98, 0.0], [s * 0.055, 1.05, 0.0]], 0.008, 8, 6);
    k.cyl('satin', C.yellow, 0.026, 0.024, 0.02, s * 0.055, 1.06, 0, 0, 0, 0, 12);
  }
  k.box('satin', C.yellow, 0.14, 0.19, 0.006, 0.24, 1.02, 0.02, 0, -0.3, 0, 0.002);
  k.box('satin', C.white, 0.27, 0.27, 0.008, 0, 1.4, -0.166, 0, 0, 0, 0.002);
  k.print('wash', 0.25, 0.25, 0, 1.4, -0.1605);
}

/** A white board on the wall, `w` wide, its tray and pens. Its back at z = 0. */
export function whiteboard(k: LabKit): void {
  k.box('satin', 0xe2e7e4, 1.7, 0.99, 0.02, 0, 0, 0.012, 0, 0, 0, 0);
  k.print('board', 1.66, 0.95, 0, 0, 0.0235);
  for (const s of [-1, 1]) {
    k.box('metal', C.steel, 1.76, 0.03, 0.03, 0, s * 0.5, 0.016, 0, 0, 0, 0.006);
    k.box('metal', C.steel, 0.03, 1.0, 0.03, s * 0.865, 0, 0.016, 0, 0, 0, 0.006);
  }
  k.box('metal', C.steel, 0.7, 0.012, 0.075, 0, -0.52, 0.055, 0, 0, 0, 0.003);
  [C.blue, C.red, C.black, C.green].forEach((c, i) => k.rod('satin', c, [-0.25 + i * 0.13, -0.506, 0.05], [-0.15 + i * 0.13, -0.506, 0.06 - (i % 2) * 0.02], 0.0075, 8));
  k.box('matte', 0x2b3a5a, 0.12, 0.035, 0.05, 0.27, -0.497, 0.05, 0, 0.1, 0, 0.006);
}

export function corkboard(k: LabKit): void {
  k.box('matte', 0x5a4024, 1.0, 0.66, 0.025, 0, 0, 0.013, 0, 0, 0, 0.004);
  k.print('cork', 0.93, 0.58, 0, 0, 0.0262);
}

/** A framed sheet: the frame for a poster `w` × `h`, its face left open at z = 0.012. */
export function posterFrame(k: LabKit, w: number, h: number): void {
  k.box('matte', 0x202526, w, h, 0.008, 0, 0, 0.004, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('satin', 0x2c3234, w + 0.05, 0.026, 0.026, 0, s * (h / 2 + 0.012), 0.013, 0, 0, 0, 0.005);
    k.box('satin', 0x2c3234, 0.026, h + 0.05, 0.026, s * (w / 2 + 0.012), 0, 0.013, 0, 0, 0, 0.005);
  }
}

/** A fire extinguisher on its wall bracket, its sign over it. The wall at z = 0. */
export function extinguisher(k: LabKit): void {
  k.in(0, 0, 0.11, 0, 0, 0, () => {
    k.turn('satin', 0xb82018, [[0, 0], [0.07, 0], [0.078, 0.012], [0.078, 0.42], [0.062, 0.47], [0.028, 0.5], [0.024, 0.52]], 0, 0, 0, 20);
    k.wrap('food', 0.0785, 0.13, 2.0, 0, 0.25, 0);
    k.cyl('metal', C.brass, 0.022, 0.022, 0.05, 0, 0.535, 0, 0, 0, 0, 10);
    k.box('satin', C.black, 0.024, 0.014, 0.15, 0, 0.565, 0.03, -0.12, 0, 0, 0.004);
    k.box('satin', C.black, 0.024, 0.012, 0.13, 0, 0.6, 0.03, -0.34, 0, 0, 0.004);
    k.print('bar', 0.03, 0.03, 0.0225, 0.535, 0, 0, HP);
    k.hose('matte', C.rubber, [[-0.02, 0.535, 0.01], [-0.085, 0.51, 0.03], [-0.1, 0.36, 0.035], [-0.09, 0.2, 0.03]], 0.0105, 16, 7);
    k.rod('satin', C.black, [-0.09, 0.2, 0.03], [-0.088, 0.1, 0.028], 0.011, 8, 0.018);
    k.ring('metal', C.steel, 0.081, 0.005, 0, 0.36, 0, HP, 0, 0, 20, 4);
  });
  k.box('metal', C.gun, 0.07, 0.46, 0.014, 0, 0.27, 0.007, 0, 0, 0, 0.003);
  k.box('metal', C.gun, 0.05, 0.012, 0.08, 0, 0.36, 0.03);
  k.box('satin', 0xe2e4e0, 0.19, 0.25, 0.006, 0, 0.92, 0.004, 0, 0, 0, 0);
  k.print('extinguisher', 0.18, 0.24, 0, 0.92, 0.0085);
}

export function firstAid(k: LabKit): void {
  k.box('satin', C.white, 0.42, 0.36, 0.15, 0, 0, 0.075, 0, 0, 0, 0.012);
  k.box('satin', 0xbcc4c0, 0.39, 0.33, 0.01, 0, 0, 0.152, 0, 0, 0, 0.004);
  k.print('aid', 0.22, 0.165, 0, 0.01, 0.1585);
  k.cyl('metal', C.steel, 0.01, 0.01, 0.014, 0.165, 0, 0.16, HP, 0, 0, 10);
}

/** A warning plate on four screws, `name`'s, `w` wide. */
export function plate(k: LabKit, name: Print, w: number, h: number): void {
  k.box('satin', C.white, w + 0.012, h + 0.012, 0.006, 0, 0, 0.003, 0, 0, 0, 0.002);
  k.print(name, w, h, 0, 0, 0.0075);
  for (const s of [-1, 1]) for (const e of [-1, 1]) k.bolt(s * (w / 2 - 0.014), e * (h / 2 - 0.014), 0.008, 0.006);
}

/** Two sealed suits hung on a rail, their hoods and gauntlets, boots under. The wall at z = 0. */
export function hazardSuits(k: LabKit): void {
  k.rod('metal', C.steel, [-0.72, 1.98, 0.3], [0.72, 1.98, 0.3], 0.014, 9);
  for (const s of [-1, 0, 1]) {
    k.rod('metal', C.gun, [s * 0.68, 1.98, 0.3], [s * 0.68, 2.08, 0.01], 0.01, 7);
    k.box('metal', C.gun, 0.07, 0.11, 0.012, s * 0.68, 2.07, 0.006);
  }
  const suit = (x: number, ry: number, c: number): void => {
    k.in(x, 0, 0.3, 0, ry, 0, () => {
      const g = flesh([
        { a: [0, 1.62, 0.0], ra: 1, s: [0.115, 0.15, 0.13], k: 0.05 },
        { a: [-0.17, 1.44, 0], b: [0.17, 1.44, 0], ra: 0.075, k: 0.08 },
        { a: [0, 1.4, 0], b: [0, 0.98, 0.0], ra: 0.165, rb: 0.17, k: 0.09 },
        ...[-1, 1].flatMap((e): Lump[] => [
          { a: [e * 0.21, 1.42, 0], b: [e * 0.27, 1.12, 0.025], ra: 0.075, rb: 0.062, k: 0.05 },
          { a: [e * 0.27, 1.12, 0.025], b: [e * 0.27, 0.86, 0.05], ra: 0.062, rb: 0.05, k: 0.02 },
          { a: [e * 0.09, 0.96, 0], b: [e * 0.1, 0.55, 0.01], ra: 0.105, rb: 0.085, k: 0.04 },
          { a: [e * 0.1, 0.55, 0.01], b: [e * 0.095, 0.2, 0], ra: 0.085, rb: 0.075, k: 0.03 }
        ])
      ], 0.042, (px, y, z) => 0.011 * Math.sin(y * 42 + Math.abs(px) * 26 + Math.sin(z * 14 + px * 9) * 1.1) * (0.45 + 0.55 * Math.sin(px * 11 + y * 5.3) ** 2));
      // (rubberised cloth, not a mirror)
      k.add('matte', c, g);
      // Visor, its frame; a filter; the zip; gauntlets and cuffs; a hose tail
      k.in(0, 1.63, 0.105, -0.1, 0, 0, () => {
        k.box('satin', C.black, 0.17, 0.15, 0.04, 0, 0, 0, 0, 0, 0, 0.018);
        k.box('metal', 0x2c4a50, 0.145, 0.122, 0.012, 0, 0, 0.018, 0, 0, 0, 0.005);
        k.cyl('satin', 0x3c4448, 0.036, 0.04, 0.05, 0.05, -0.1, 0.02, HP, 0, 0, 14);
      });
      k.box('satin', C.black, 0.014, 0.5, 0.01, 0.03, 1.2, 0.172, -0.02, 0, 0.02, 0);
      k.print('bio', 0.15, 0.1, -0.07, 1.36, 0.166, -0.15);
      for (const e of [-1, 1]) {
        k.cyl('satin', C.black, 0.054, 0.056, 0.05, e * 0.27, 0.86, 0.05, 0, 0, 0, 14);
        k.add('satin', 0x1c2022, flesh([{ a: [0, 0, 0], b: [0, -0.12, 0.01], ra: 0.045, rb: 0.04, k: 0.02 }, { a: [0, -0.12, 0.01], b: [0, -0.21, 0.03], ra: 0.038, rb: 0.02, k: 0.03 }, { a: [-e * 0.03, -0.08, 0.02], b: [-e * 0.05, -0.15, 0.05], ra: 0.018, rb: 0.012, k: 0.02 }], 0.019), e * 0.27, 0.84, 0.05);
        k.add('satin', 0x1c2022, flesh([{ a: [0, 0.33, -0.02], b: [0, 0.07, -0.02], ra: 0.096, rb: 0.066, k: 0.03 }, { a: [0, 0.055, -0.03], b: [0, 0.05, 0.13], ra: 0.056, rb: 0.05, k: 0.05 }], 0.027), e * 0.1, 0, 0.02);
        k.box('satin', C.black, 0.1, 0.022, 0.27, e * 0.1, 0.012, 0.06, 0, 0, 0, 0.006);
      }
      k.rod('metal', C.steel, [0, 1.76, 0], [0, 1.97, 0], 0.004, 5);
    });
  };
  suit(-0.36, 0.12, 0xf0c22c);
  suit(0.36, -0.16, 0xe6e8dc);
  k.box('satin', C.enamelDark, 1.5, 0.04, 0.55, 0, 0.0, 0.3, 0, 0, 0, 0);
}

/** A camera on a bracket, looking down along +Z. The wall at z = 0. */
export function camera(k: LabKit): void {
  k.cyl('satin', C.white, 0.05, 0.05, 0.02, 0, 0, 0.01, HP, 0, 0, 14);
  k.hose('satin', C.white, [[0, 0, 0.02], [0, 0, 0.09], [0, -0.03, 0.13]], 0.014, 8, 7);
  k.in(0, -0.06, 0.18, 0.42, 0, 0, () => {
    k.box('satin', C.white, 0.09, 0.085, 0.2, 0, 0, 0, 0, 0, 0, 0.012);
    k.box('satin', C.white, 0.1, 0.008, 0.25, 0, 0.05, 0.02, 0, 0, 0, 0.002);
    k.cyl('satin', C.black, 0.034, 0.034, 0.02, 0, 0, 0.106, HP, 0, 0, 16);
    k.ball('metal', 0x203848, 0.026, 0, 0, 0.108, 1, 1, 0.5, 12);
    k.leds([0xff2a1a], 0.03, 0.028, 0.1005, 0.01, 0.008, 0.008);
  });
}

/** A pressed-steel ceiling fitting, 1.3 long, hung with its back at y = 0: two tubes behind a louvre. */
export function ceilingLight(k: LabKit, on: 'on' | 'dead' | 'half'): void {
  k.box('satin', C.white, 1.3, 0.05, 0.3, 0, -0.025, 0, 0, 0, 0, 0.008);
  for (const s of [-1, 1]) {
    k.box('satin', C.white, 1.3, 0.055, 0.014, 0, -0.065, s * 0.144, s * 0.3, 0, 0, 0);
    k.box('satin', C.white, 0.014, 0.055, 0.28, s * 0.642, -0.065, 0, 0, 0, 0, 0);
    const live = on === 'on' || (on === 'half' && s > 0);
    k.cyl(live ? 'glow' : 'satin', live ? 0xe8f4ff : 0x6c7678, 0.015, 0.015, 1.18, 0, -0.068, s * 0.062, 0, 0, HP, 8);
    for (const e of [-1, 1]) {
      k.cyl('metal', C.steel, 0.016, 0.016, 0.03, e * 0.59, -0.068, s * 0.062, 0, 0, HP, 8);
      k.box('satin', C.white, 0.018, 0.04, 0.03, e * 0.61, -0.064, s * 0.062, 0, 0, 0, 0);
    }
  }
  for (let i = 0; i < 13; i++) k.box('metal', C.steel, 0.003, 0.026, 0.27, -0.54 + i * 0.09, -0.088, 0, 0, 0, 0, 0);
  for (const s of [-1, 0, 1]) k.box('metal', C.steel, 1.26, 0.026, 0.003, 0, -0.088, s * 0.128, 0, 0, 0, 0);
}

/** A tray of cables along Z, `len` long, hung from `up` above it. */
export function cableTray(k: LabKit, len: number, up: number): void {
  for (const s of [-1, 1]) k.slab('metal', 0x7d878c, 0.012, 0.07, len, s * 0.24, 0.02, 0, 0.6);
  for (let z = -len / 2 + 0.15; z < len / 2; z += 0.3) k.box('metal', 0x7d878c, 0.48, 0.01, 0.03, 0, -0.01, z, 0, 0, 0, 0);
  const r = dice(17);
  for (let i = 0; i < 7; i++) {
    const x = -0.17 + i * 0.056;
    const pts: P3[] = [];
    for (let j = 0; j <= 9; j++) pts.push([x + (r() - 0.5) * 0.045, 0.02 + r() * 0.02, -len / 2 + (j / 9) * len]);
    k.hose('matte', [C.rubber, 0x20262a, 0x6a2418, C.rubber, 0x243a5c, 0x6a5a1c, C.rubber][i], pts, 0.012 + r() * 0.012, 36, 5);
  }
  for (let z = -len / 2 + 1; z < len / 2; z += 2.4) {
    for (const s of [-1, 1]) k.rod('metal', C.steel, [s * 0.26, -0.03, z], [s * 0.26, up, z], 0.006, 5);
    k.box('metal', C.gun, 0.58, 0.025, 0.035, 0, -0.03, z, 0, 0, 0, 0);
  }
}

/** A pipe `len` along X with brackets, couplings, and a marked band or two. */
export function pipeRun(k: LabKit, len: number, r: number, colour: number, band: number, back: number): void {
  k.add('metal', colour, new THREE.CylinderGeometry(r, r, len, 12, Math.round(len / 0.6)), 0, 0, 0, 0, 0, HP);
  const n = Math.max(2, Math.round(len / 3.2));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (len * (i + 0.5)) / n;
    k.turn('metal', C.gun, [[r, -0.045], [r * 1.34, -0.045], [r * 1.34, -0.025], [r * 1.2, -0.02], [r * 1.2, 0.02], [r * 1.34, 0.025], [r * 1.34, 0.045], [r, 0.045]], x + 0.5, 0, 0, 10, 0, 0, HP);
    k.cyl('metal', C.gun, r * 1.12, r * 1.12, 0.03, x, 0, 0, 0, 0, HP, 10);
    k.rod('metal', C.gun, [x, 0, Math.sign(back) * r], [x, 0, back], 0.012, 6);
    k.cyl('satin', band, r * 1.04, r * 1.04, 0.12, x - 0.45, 0, 0, 0, 0, HP, 10);
  }
}

/** A door leaf `w` × `h`, hung on x = 0 and running to +X, 0.07 thick: pressed panels both sides, a wired window, kick plate, bar. */
export function labDoor(k: LabKit, w: number, h: number, colour: number, window: boolean): void {
  k.box('satin', colour, w, h, 0.056, w / 2, h / 2, 0, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) {
    const z = s * 0.028;
    const t = (v: number): number => z + s * v;
    // Kick plate, on its screws; a pressed lower panel
    k.box('metal', 0xa2acb1, w - 0.08, 0.26, 0.006, w / 2, 0.16, t(0.003), 0, 0, 0, 0.002);
    for (const x of [0.07, w / 2, w - 0.07]) for (const y of [0.05, 0.27]) k.bolt(x, y, t(0.007), 0.007, 0, s < 0 ? Math.PI : 0);
    k.box('satin', lit(colour, 0.84), w - 0.3, 0.5, 0.008, w / 2, 0.64, t(0.003), 0, 0, 0, 0.004);
    // The bar, on its ends
    k.rod('metal', C.steel, [w * 0.14, 1.05, t(0.075)], [w * 0.86, 1.05, t(0.075)], 0.017, 10);
    for (const x of [0.14, 0.86]) {
      k.box('metal', C.gun, 0.05, 0.09, 0.035, w * x, 1.05, t(0.018), 0, 0, 0, 0.006);
      k.rod('metal', C.steel, [w * x, 1.05, t(0.02)], [w * x, 1.05, t(0.078)], 0.014, 8);
    }
    if (window) {
      const cx = w / 2;
      const cy = h * 0.7;
      const ww = w * 0.4;
      k.box('satin', 0x0c1214, ww, 0.5, 0.004, cx, cy, t(0.002), 0, 0, 0, 0);
      k.box('glass', 0, ww, 0.5, 0.003, cx, cy, t(0.005), 0, 0, 0, 0);
      for (const e of [-1, 1]) {
        k.box('metal', C.steel, ww + 0.07, 0.035, 0.018, cx, cy + e * 0.267, t(0.006), 0, 0, 0, 0.005);
        k.box('metal', C.steel, 0.035, 0.5, 0.018, cx + e * (ww / 2 + 0.017), cy, t(0.006), 0, 0, 0, 0.005);
      }
      for (let i = 1; i < 7; i++) k.box('metal', 0x6c767a, 0.002, 0.5, 0.001, cx - ww / 2 + (i * ww) / 7, cy, t(0.0045), 0, 0, 0, 0);
      for (let i = 1; i < 7; i++) k.box('metal', 0x6c767a, ww, 0.002, 0.001, cx, cy - 0.25 + i * 0.0715, t(0.0045), 0, 0, 0, 0);
      k.print('bio', 0.3, 0.2, cx, 1.3, t(0.0015), 0, s < 0 ? Math.PI : 0);
    }
    // Closer at the top
    k.box('satin', C.gun, 0.22, 0.05, 0.045, 0.2, h - 0.07, t(0.022), 0, 0, 0, 0.006);
  }
  for (const y of [0.25, h / 2, h - 0.25]) k.cyl('metal', C.gun, 0.014, 0.014, 0.12, 0.004, y, 0.03, 0, 0, 0, 8);
  k.box('matte', C.rubber, 0.01, h - 0.02, 0.06, w - 0.002, h / 2, 0, 0, 0, 0, 0);
}

/** The frame round a doorway `w` × `h` (its middle at the origin, the wall 0.3 thick). */
export function doorFrame(k: LabKit, w: number, h: number): void {
  for (const s of [-1, 1]) {
    k.box('satin', C.dark, 0.1, h + 0.1, 0.36, s * (w / 2 + 0.05), h / 2 + 0.05, 0, 0, 0, 0, 0.008);
    for (const e of [-1, 1]) k.box('satin', C.dark, 0.06, h + 0.16, 0.02, s * (w / 2 + 0.11), h / 2 + 0.08, e * 0.16, 0, 0, 0, 0.005);
  }
  k.box('satin', C.dark, w + 0.2, 0.12, 0.36, 0, h + 0.06, 0, 0, 0, 0, 0.008);
  for (const e of [-1, 1]) k.box('satin', C.dark, w + 0.28, 0.06, 0.02, 0, h + 0.14, e * 0.16, 0, 0, 0, 0.005);
  k.box('metal', 0x7d878c, w, 0.012, 0.3, 0, 0.006, 0, 0, 0, 0, 0.003);
}

/** A card reader and keypad by a door. The wall at z = 0. */
export function doorPanel(k: LabKit): void {
  k.box('satin', 0x3a4346, 0.12, 0.24, 0.035, 0, 0, 0.018, 0, 0, 0, 0.01);
  k.print('keypad', 0.075, 0.112, 0, -0.045, 0.0362);
  k.box('satin', C.black, 0.09, 0.04, 0.02, 0, 0.055, 0.032, 0, 0, 0, 0.005);
  k.leds([0xff3020, 0x203020], -0.012, 0.095, 0.0362, 0.024, 0.014, 0.01, 0);
}

/** A lump of broken wall `s` across: block, mortar, now and then tile still on it. */
export function rubble(k: LabKit, s: number, seed: number, x: number, y: number, z: number): void {
  const r = dice(seed);
  const g = new THREE.IcosahedronGeometry(s, 1);
  const p = g.attributes.position as THREE.BufferAttribute;
  // (the same jog wherever a corner's shared, or it comes apart)
  for (let i = 0; i < p.count; i++) {
    const a = p.getX(i) / s;
    const b = p.getY(i) / s;
    const c = p.getZ(i) / s;
    // (pushed out toward a block's corners, then knocked about)
    const q = 1 / Math.max(Math.abs(a), Math.abs(b), Math.abs(c), 0.001);
    const n = (0.55 + 0.42 * q) * (0.8 + 0.13 * Math.sin(a * 5.1 + seed * 1.7) + 0.11 * Math.sin(b * 6.3 + c * 3 + seed * 2.3));
    p.setXYZ(i, a * s * n, b * s * n * 0.62, c * s * n * 0.8);
  }
  g.computeVertexNormals();
  k.in(x, y, z, r() * 0.8 - 0.4, r() * 6, r() * 0.8 - 0.4, () => {
    k.add('matte', [0x7b7f79, 0x6a6e69, 0x8a8a80][Math.floor(r() * 3)], g);
    if (r() < 0.4) {
      k.box('satin', 0x9aa69f, s * 1.02, s * 0.05, s * 0.8, 0, s * 0.6, 0, 0, 0, 0, 0);
      k.box('matte', 0x4c5653, s * 0.02, s * 0.054, s * 0.8, 0, s * 0.603, 0, 0, 0, 0, 0);
    }
  });
}

/** Reinforcing rod, bent where it tore. */
export function rebar(k: LabKit, a: P3, d: P3, len: number, bend: number): void {
  const e: P3 = [a[0] + d[0] * len * 0.55, a[1] + d[1] * len * 0.55, a[2] + d[2] * len * 0.55];
  k.hose('metal', 0x7a4a30, [a, e, [e[0] + d[0] * len * 0.25, e[1] + d[1] * len * 0.25 - bend * 0.3, e[2] + d[2] * len * 0.25], [e[0] + d[0] * len * 0.38, e[1] + d[1] * len * 0.38 - bend, e[2] + d[2] * len * 0.38]], 0.009, 12, 5);
}

/**
 * The edge of a hole blown in a wall, at the kit's origin: the wall's across
 * x, the hole `2 * half` along z and `top` high. The courses have broken off
 * each at its own length; rod stands out between them.
 */
export function brokenHole(k: LabKit, seed: number, half: number, top: number): void {
  const r = dice(seed);
  const edge = (at: (u: number, out: number) => [number, number], L: number, up: boolean): void => {
    for (let u = 0; u < L; ) {
      const w = Math.min(L - u, 0.15 + r() * 0.2);
      const out = 0.03 + r() * r() * 0.22;
      const [y, z] = at(u + w / 2, out / 2 - 0.06);
      const long = out + 0.12;
      const c = [0x6c716c, 0x5b605c, 0x787a72][Math.floor(r() * 3)];
      k.box('matte', c, 0.27 + r() * 0.05, up ? w * 0.98 : long, up ? long : w * 0.98, r() * 0.03, y, z, (r() - 0.5) * 0.14, (r() - 0.5) * 0.08, 0, 0.012 + r() * 0.02);
      if (r() < 0.7) {
        const [y2, z2] = at(u + w * r(), out + 0.02);
        rubble(k, 0.05 + r() * 0.08, Math.floor(r() * 900), -0.08 + r() * 0.2, y2, z2);
      }
      u += w;
    }
  };
  edge((u, o) => [u, -half + o], top, true);
  edge((u, o) => [u, half - o], top, true);
  edge((u, o) => [top - o, -half + u], half * 2, false);
  for (let i = 0; i < 11; i++) {
    const s = i % 2 ? 1 : -1;
    rebar(k, [(r() - 0.5) * 0.14, 0.4 + r() * (top - 0.7), s * (half + 0.02)], [(r() - 0.4) * 0.8, 0.05, -s * (0.35 + r() * 0.5)], 0.3 + r() * 0.35, 0.05 + r() * 0.14);
  }
  for (let i = 0; i < 5; i++) rebar(k, [(r() - 0.5) * 0.14, top - 0.02, -half + 0.3 + (i * (half * 2 - 0.6)) / 4], [(r() - 0.4) * 0.8, -0.7, (r() - 0.5) * 0.4], 0.35 + r() * 0.25, 0.08);
}

/** A bay of the lab's ceiling come away in one piece, `w` by `d`, its tiles down: the joist it hung on, rod out of its edges, a dead fitting by its cable. */
export function ceilingBay(k: LabKit, w: number, d: number): void {
  const r = dice(77);
  k.box('matte', 0x5c625f, w - 0.16, 0.22, d - 0.16, 0, 0.05, 0, 0, 0, 0, 0.02);
  k.box('matte', 0x6e746f, w - 0.3, 0.1, d - 0.26, 0.03, 0.18, -0.02, 0.01, 0.02, 0.01, 0.02);
  // Its edge, broken block by block
  for (const [L, along] of [[w, true], [d, false]] as const)
    for (const s of [-1, 1])
      for (let u = -L / 2; u < L / 2 - 0.05; ) {
        const n = Math.min(L / 2 - u, 0.16 + r() * 0.24);
        const out = r() * 0.17;
        const at = s * ((along ? d : w) / 2 - 0.1 + out / 2);
        k.box('matte', [0x6c716c, 0x5b605c, 0x787a72][Math.floor(r() * 3)], along ? n : 0.2 + out, 0.2 + r() * 0.1, along ? 0.2 + out : n, along ? u + n / 2 : at, 0.03 + r() * 0.06, along ? at : u + n / 2, (r() - 0.5) * 0.2, (r() - 0.5) * 0.12, (r() - 0.5) * 0.2, 0.025);
        if (r() < 0.45) {
          const p: P3 = along ? [u + n / 2, 0.06, at + s * 0.08] : [at + s * 0.08, 0.06, u + n / 2];
          rebar(k, p, along ? [(r() - 0.5) * 0.5, 0.1, s] : [s, 0.1, (r() - 0.5) * 0.5], 0.3 + r() * 0.35, r() * 0.25 - 0.05);
        }
        u += n;
      }
  // Tiles still up in their grid, a few gone
  for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.6)
    for (let z = -d / 2 + 0.35; z < d / 2 - 0.2; z += 0.6) if (r() < 0.75) k.box('matte', 0x767f80, 0.57, 0.02, 0.57, x, -0.075 - r() * 0.02, z, (r() - 0.5) * 0.07, 0, (r() - 0.5) * 0.07, 0.004);
  // The joist
  k.in(0, -0.16, d * 0.27, 0, 0.04, 0, () => {
    k.box('metal', 0x3f474c, w + 0.2, 0.2, 0.022, 0, 0, 0, 0, 0, 0, 0);
    for (const y of [-0.1, 0.1]) k.box('metal', 0x4a5358, w + 0.2, 0.022, 0.15, 0, y, 0, 0, 0, 0, 0.004);
    for (let i = 0; i < 6; i++) k.box('metal', 0x3f474c, 0.016, 0.18, 0.13, -w / 2 + 0.25 + (i * (w - 0.5)) / 5, 0, 0, 0, 0, 0, 0);
  });
  k.in(0.3, -0.12, -d * 0.2, 0.2, 0.1, 0.14, () => ceilingLight(k, 'dead'));
  k.hose('matte', C.rubber, [[0.7, 0, -d * 0.2], [0.95, 0.1, -d * 0.3], [1.0, 0.32, -d * 0.3], [0.8, 0.3, -d * 0.1]], 0.012, 14, 6);
  for (let i = 0; i < 9; i++) rubble(k, 0.06 + r() * 0.13, i + 5, (r() - 0.5) * w * 0.8, 0.27, (r() - 0.5) * d * 0.8);
}

const lumps: THREE.BufferGeometry[] = [];
const lumpMat: THREE.MeshStandardMaterial[] = [];
/** A lump of masonry on its own, `s` across the middle: for throwing about. */
export function lump(s: number): THREE.Mesh {
  if (!lumps.length) {
    for (let i = 0; i < 6; i++) {
      const k = new LabKit();
      rubble(k, 1, 300 + i * 7, 0, 0, 0);
      let g: THREE.BufferGeometry | null = null;
      k.build().traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && !g) g = m.geometry;
      });
      lumps.push(g!);
    }
    for (const c of [0xffffff, 0xd8dcd6, 0xb9beb8]) lumpMat.push(new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, vertexColors: true }));
  }
  const m = new THREE.Mesh(lumps[Math.floor(Math.random() * lumps.length)], lumpMat[Math.floor(Math.random() * 3)]);
  m.scale.setScalar(s);
  return m;
}
