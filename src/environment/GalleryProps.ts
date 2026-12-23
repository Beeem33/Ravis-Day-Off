import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { P3 } from './LabKit';
import type { GK, GPrint } from './GalleryKit';

/**
 * GalleryProps — everything stood, hung or fixed in the gallery and the
 * atrium under it, part by part: each a function that puts itself together
 * in its own space out of a GalleryKit. Something on a wall has the wall at
 * z = 0 and faces +Z; something on a ceiling has the ceiling at y = 0.
 */

const HP = Math.PI / 2;

export const G = {
  trim: 0x4c5056,
  dark: 0x2b2f35,
  black: 0x16181b,
  rubber: 0x101113,
  steel: 0xc6cbd1,
  gun: 0x6a7078,
  brass: 0xc39a48,
  copper: 0xb8693c,
  white: 0xe9e7e0,
  cream: 0xd9d3c4,
  oak: 0xa67d4f,
  walnut: 0x56392a,
  navy: 0x1b2740,
  amber: 0xd8702a,
  red: 0xb02a22,
  green: 0x2f7a4a,
  marble: 0xe4dfd4,
  slate: 0x2a2826,
  paper: 0xf0eee6,
  warm: 0xffe6bc,
  cool: 0xe6f2ff
};

/** A colour, lighter or darker. */
export const shade = (hex: number, k: number): number => {
  const c = new THREE.Color().setHex(hex).multiplyScalar(k);
  c.r = Math.min(1, c.r);
  c.g = Math.min(1, c.g);
  c.b = Math.min(1, c.b);
  return c.getHex();
};
/** The same numbers every time. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Wood = 'oak' | 'walnut';
/** A timber board: its edges in the solid, the grain on its face (`both`: on its back too). */
export function board(k: GK, wood: Wood, w: number, h: number, d: number, x = 0, y = 0, z = 0, o: { across?: boolean; both?: boolean; top?: boolean } = {}): void {
  k.box('satin', wood === 'oak' ? G.oak : G.walnut, w, h, d, x, y, z);
  const name: GPrint = `${wood}${o.across ? 'H' : ''}`;
  if (o.top) k.print(name, w - 0.008, d - 0.008, x, y + h / 2 + 0.0006, z, -HP);
  else k.print(name, w - 0.008, h - 0.008, x, y, z + d / 2 + 0.0006);
  if (o.both) k.print(name, w - 0.008, h - 0.008, x, y, z - d / 2 - 0.0006, 0, Math.PI);
}
/** Rounded soft things: cushions. */
const soft = (w: number, h: number, d: number, r: number, seg = 3): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, seg, r);

// ------------------------------------------------------------------ ceiling

/** A light fitting let into the ceiling, `w` × `d`: a pressed frame, the opal behind it in two halves. */
export function troffer(k: GK, w = 1.2, d = 0.6, live = 1): void {
  for (const s of [-1, 1]) {
    k.box('satin', G.white, w + 0.05, 0.03, 0.035, 0, -0.012, s * (d / 2 + 0.005), 0, 0, 0, 0.006);
    k.box('satin', G.white, 0.035, 0.03, d - 0.03, s * (w / 2 + 0.005), -0.012, 0, 0, 0, 0, 0.006);
  }
  k.box('satin', G.white, w, 0.022, 0.03, 0, -0.012, 0, 0, 0, 0, 0.004);
  for (const s of [-1, 1]) {
    k.box(live ? 'glow' : 'satin', live ? 0xfff6e4 : 0x9a9a94, w - 0.02, 0.006, d / 2 - 0.03, 0, -0.008, s * d * 0.25, 0, 0, 0, 0);
    for (const e of [-1, 1]) k.cyl('metal', G.steel, 0.007, 0.007, 0.006, e * (w / 2 + 0.005), -0.029, s * d * 0.3, 0, 0, 0, 7);
  }
}
/** Air: a square of louvres, four ways, let into a tile. */
export function diffuser(k: GK, s = 0.56): void {
  k.box('satin', G.black, s - 0.04, 0.004, s - 0.04, 0, -0.002, 0, 0, 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const r = (s / 2) * (1 - i * 0.24);
    const y = -0.008 - i * 0.004;
    for (const e of [-1, 1]) {
      k.box('satin', G.white, r * 2, 0.004, 0.034, 0, y, e * (r - 0.014), e * 0.55, 0, 0, 0);
      k.box('satin', G.white, 0.034, 0.004, r * 2, e * (r - 0.014), y, 0, 0, 0, -e * 0.55, 0);
    }
  }
}
export function sprinkler(k: GK): void {
  k.turn('satin', G.white, [[0, -0.012], [0.03, -0.01], [0.042, 0]], 0, 0, 0, 16);
  k.cyl('metal', G.brass, 0.01, 0.014, 0.022, 0, -0.022, 0, 0, 0, 0, 8);
  for (const s of [-1, 1]) k.rod('metal', G.brass, [s * 0.012, -0.03, 0], [s * 0.004, -0.058, 0], 0.0025, 5);
  k.cyl('glow', 0xff3a24, 0.0032, 0.0032, 0.024, 0, -0.044, 0, 0, 0, 0, 6);
  k.cyl('metal', G.brass, 0.021, 0.021, 0.0025, 0, -0.061, 0, 0, 0, 0, 12);
  for (let i = 0; i < 8; i++) k.box('metal', G.brass, 0.012, 0.002, 0.004, Math.cos((i * Math.PI) / 4) * 0.024, -0.0605, Math.sin((i * Math.PI) / 4) * 0.024, 0, (-i * Math.PI) / 4, 0, 0);
}
export function smokeHead(k: GK): void {
  k.turn('satin', G.white, [[0, -0.052], [0.026, -0.052], [0.032, -0.046], [0.034, -0.032], [0.05, -0.028], [0.056, -0.02], [0.056, 0]], 0, 0, 0, 20);
  for (let i = 0; i < 8; i++) k.box('satin', G.black, 0.012, 0.01, 0.003, Math.cos((i * Math.PI) / 4) * 0.034, -0.038, Math.sin((i * Math.PI) / 4) * 0.034, 0, HP - (i * Math.PI) / 4, 0, 0);
  k.add('glow', 0xff2a1a, new THREE.CircleGeometry(0.004, 7), 0.018, -0.0525, 0, HP, 0, 0, 1, 1, 1, 0.31);
}
export function speaker(k: GK): void {
  k.turn('satin', G.white, [[0, -0.004], [0.075, -0.006], [0.085, -0.012], [0.098, -0.008], [0.1, 0]], 0, 0, 0, 22);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 4 + r * 6; i++) {
    const a = (i / (4 + r * 6)) * Math.PI * 2;
    k.add('satin', G.dark, new THREE.CircleGeometry(0.0034, 5), Math.cos(a) * (0.008 + r * 0.019), -0.0066, Math.sin(a) * (0.008 + r * 0.019), HP);
  }
}
/** A camera in a smoked dome. */
export function dome(k: GK): void {
  k.turn('satin', G.white, [[0.055, -0.04], [0.072, -0.034], [0.078, -0.02], [0.078, 0]], 0, 0, 0, 20);
  k.add('satin', 0x14181c, new THREE.SphereGeometry(0.055, 18, 9, 0, Math.PI * 2, HP, HP), 0, -0.036, 0);
  k.cyl('metal', 0x31424e, 0.016, 0.02, 0.02, 0.018, -0.078, 0.02, 0.7, 0, -0.5, 10);
  k.add('glow', 0xff2a1a, new THREE.SphereGeometry(0.003, 6, 4), -0.026, -0.083, 0.012, 0, 0, 0, 1, 1, 1, 0.77);
}
/** The hole a tile's gone from: black above it, the duct, the cables that ran over it hanging out. */
export function openBay(k: GK, w: number, d: number, seed = 4): void {
  const r = dice(seed);
  k.box('matte', 0x0b0c0d, w, 0.01, d, 0, 0.5, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('matte', 0x141618, w, 0.5, 0.01, 0, 0.25, s * d * 0.5, 0, 0, 0, 0);
    k.box('matte', 0x141618, 0.01, 0.5, d, s * w * 0.5, 0.25, 0, 0, 0, 0, 0);
    k.box('satin', G.white, w + 0.03, 0.03, 0.025, 0, 0, s * d * 0.5, 0, 0, 0, 0);
    k.box('satin', G.white, 0.025, 0.03, d + 0.03, s * w * 0.5, 0, 0, 0, 0, 0, 0);
  }
  k.cyl('metal', 0x9aa2a8, 0.1, 0.1, w, 0, 0.34, d * 0.16, 0, 0, HP, 18);
  for (let x = -w / 2 + 0.08; x < w / 2; x += 0.09) k.ring('metal', 0x7f878d, 0.101, 0.004, x, 0.34, d * 0.16, 0, HP, 0, 16, 4);
  k.rod('satin', 0xa8322a, [-w / 2, 0.24, -d * 0.24], [w / 2, 0.24, -d * 0.24], 0.017, 9);
  const cols = [0x2a5ca6, 0xc8a02a, 0x3a3d42, 0xd8d4c8, 0x8a2a24, 0x3f7a4a, 0x2a2c30];
  cols.forEach((c, i) => {
    const x0 = (r() - 0.5) * w * 0.8;
    const z0 = (r() - 0.5) * d * 0.7;
    const len = 0.14 + r() * 0.42;
    const sw = (r() - 0.5) * 0.3;
    k.hose('satin', c, [[x0, 0.42, z0], [x0 + 0.02, 0.05, z0], [x0 + sw * 0.4, -len * 0.7, z0 + 0.03], [x0 + sw, -len, z0 + 0.05]], 0.0042 + (i % 2) * 0.002, 14, 5);
    k.cyl('metal', G.copper, 0.0016, 0.0016, 0.025, x0 + sw * 1.05, -len - 0.011, z0 + 0.052, 0, 0, 0.4, 4);
  });
  // What's left of the tile, broken along one edge
  k.box('matte', 0xcfccc2, w * 0.5, 0.016, d * 0.3, -w * 0.24, -0.012, d * 0.34, 0.08, 0.1, -0.05, 0);
}
/** The gallery's fire-exit sign: a lit blade on two rods, printed both sides. */
export function exitBlade(k: GK, drop = 0.2): void {
  for (const s of [-1, 1]) {
    k.rod('metal', G.steel, [s * 0.16, 0, 0], [s * 0.16, -drop, 0], 0.004, 6);
    k.cyl('satin', G.white, 0.014, 0.018, 0.014, s * 0.16, -0.007, 0, 0, 0, 0, 10);
  }
  k.box('satin', G.white, 0.46, 0.03, 0.05, 0, -drop - 0.012, 0, 0, 0, 0, 0.007);
  k.box('glow', 0x0d8a42, 0.44, 0.17, 0.014, 0, -drop - 0.112, 0, 0, 0, 0, 0);
  k.print('exit', 0.44, 0.165, 0, -drop - 0.112, 0.008, 0, 0, 0, true);
  k.print('exit', 0.44, 0.165, 0, -drop - 0.112, -0.008, 0, Math.PI, 0, true);
  k.box('metal', G.steel, 0.45, 0.006, 0.02, 0, -drop - 0.2, 0, 0, 0, 0, 0);
}

// ---------------------------------------------------------------- balustrade

/** A post of the balustrade, at x = 0: a pair of steel fins off a bolted plate, a saddle for the rail, the clips that hold the glass. */
export function railPost(k: GK, h: number, both = true): void {
  k.box('metal', G.gun, 0.13, 0.014, 0.17, 0, 0.007, 0.01, 0, 0, 0, 0.004);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.cyl('metal', G.steel, 0.0095, 0.0095, 0.009, sx * 0.048, 0.018, 0.01 + sz * 0.068, 0, 0, 0, 6);
    k.cyl('metal', G.steel, 0.0045, 0.005, 0.016, sx * 0.048, 0.024, 0.01 + sz * 0.068, 0, 0, 0, 6);
  }
  for (const s of [-1, 1]) {
    k.box('metal', G.steel, 0.011, h - 0.05, 0.062, s * 0.019, h / 2 - 0.02, 0, 0, 0, 0, 0.003);
    k.box('metal', G.steel, 0.011, 0.07, 0.1, s * 0.019, 0.045, 0.012, 0, 0, 0, 0.003);
  }
  for (const y of [0.24, 0.55, 0.86]) {
    k.cyl('metal', G.gun, 0.013, 0.013, 0.028, 0, y, 0, 0, 0, HP, 9);
    for (const s of [-1, 1]) k.cyl('metal', G.steel, 0.009, 0.009, 0.007, s * 0.027, y, 0, 0, 0, HP, 6);
  }
  // The neck and the saddle under the rail
  k.cyl('metal', G.steel, 0.009, 0.011, 0.05, 0, h - 0.035, 0, 0, 0, 0, 8);
  k.box('metal', G.steel, 0.09, 0.006, 0.036, 0, h - 0.009, 0, 0, 0, 0, 0.002);
  for (const s of both ? [-1, 1] : [1]) for (const y of [0.24, 0.86]) {
    k.box('metal', G.steel, 0.045, 0.05, 0.034, s * 0.048, y, 0, 0, 0, 0, 0.007);
    k.box('matte', G.rubber, 0.012, 0.044, 0.016, s * 0.0725, y, 0, 0, 0, 0, 0);
    k.bolt(s * 0.05, y, 0.0185, 0.0065, 0, 0, true);
    k.bolt(s * 0.05, y, -0.0185, 0.0065, 0, Math.PI, true);
  }
}
/** A length of the top rail along +X from x = 0. */
export function railTube(k: GK, len: number, caps: [boolean, boolean] = [false, false]): void {
  k.cyl('metal', G.steel, 0.028, 0.028, len, len / 2, 0, 0, 0, 0, HP, 16, true);
  for (let x = 2; x < len - 0.4; x += 2) k.cyl('metal', G.gun, 0.0286, 0.0286, 0.006, x, 0, 0, 0, 0, HP, 16, true);
  if (caps[0]) k.ball('metal', G.steel, 0.028, 0, 0, 0, 0.55, 1, 1, 14);
  if (caps[1]) k.ball('metal', G.steel, 0.028, len, 0, 0, 0.55, 1, 1, 14);
}

// ------------------------------------------------------------------- doors

/** A lever handle on its rose, the lock under it. Looking along +Z; `s` which way the lever points. */
function lever(k: GK, x: number, y: number, z: number, s: number): void {
  k.box('metal', G.steel, 0.052, 0.19, 0.008, x, y - 0.045, z + 0.004, 0, 0, 0, 0.003);
  k.cyl('metal', G.steel, 0.02, 0.022, 0.014, x, y, z + 0.013, HP, 0, 0, 14);
  k.hose('metal', G.steel, [[x, y, z + 0.015], [x, y, z + 0.05], [x + s * 0.02, y, z + 0.062], [x + s * 0.07, y, z + 0.062], [x + s * 0.13, y - 0.003, z + 0.058]], 0.0095, 14, 8);
  k.cyl('metal', G.brass, 0.011, 0.011, 0.008, x, y - 0.095, z + 0.01, HP, 0, 0, 12);
  k.box('satin', G.black, 0.0024, 0.011, 0.001, x, y - 0.095, z + 0.0145, 0, 0, 0, 0);
  for (const e of [0.04, -0.13]) k.bolt(x, y + e, z + 0.008, 0.004);
}
function hinge(k: GK, x: number, y: number, z: number): void {
  k.cyl('metal', G.steel, 0.0085, 0.0085, 0.1, x, y, z, 0, 0, 0, 8);
  for (const e of [-0.02, 0.02]) k.cyl('metal', G.gun, 0.009, 0.009, 0.003, x, y + e, z, 0, 0, 0, 8);
  for (const e of [-1, 1]) k.ball('metal', G.steel, 0.009, x, y + e * 0.052, z, 1, 0.7, 1, 7);
}
/** An overhead closer: its case on the leaf, the arm to the frame. */
function closer(k: GK, x: number, y: number, z: number, s = 1): void {
  k.box('metal', G.gun, 0.24, 0.055, 0.04, x, y, z + 0.02, 0, 0, 0, 0.008);
  for (const e of [-1, 1]) k.cyl('metal', G.gun, 0.02, 0.02, 0.012, x + e * 0.12, y, z + 0.02, 0, 0, HP, 10);
  k.cyl('metal', G.steel, 0.012, 0.014, 0.02, x - s * 0.05, y + 0.036, z + 0.022, 0, 0, 0, 10);
  k.rod('metal', G.gun, [x - s * 0.05, y + 0.046, z + 0.022], [x + s * 0.17, y + 0.05, z + 0.09], 0.007, 6);
  k.rod('metal', G.gun, [x + s * 0.17, y + 0.054, z + 0.09], [x + s * 0.3, y + 0.075, z + 0.01], 0.006, 6);
}
/** The leaf of an office door, `w` × `h`, hung on its left edge at x = 0, its face at z = 0: veneer, a slot of glass, all its furniture. */
export function officeLeaf(k: GK, w: number, h: number): void {
  const t = 0.044;
  const vx = w * 0.76;
  board(k, 'oak', w, h, t, w / 2, h / 2, -t / 2, { both: true });
  // The slot of glass, its bead, the dark beyond it
  k.box('satin', 0x20262b, 0.12, 0.86, 0.004, vx, 1.42, 0.001, 0, 0, 0, 0);
  k.box('glass', 0, 0.12, 0.86, 0.004, vx, 1.42, 0.006, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('satin', shade(G.oak, 0.8), 0.018, 0.9, 0.016, vx + s * 0.068, 1.42, 0.004, 0, 0, 0, 0.004);
    k.box('satin', shade(G.oak, 0.8), 0.15, 0.018, 0.016, vx, 1.42 + s * 0.44, 0.004, 0, 0, 0, 0.004);
  }
  k.box('metal', G.steel, w - 0.08, 0.21, 0.003, w / 2, 0.125, 0.0015, 0, 0, 0, 0);
  for (const x of [0.06, w / 2, w - 0.06]) for (const y of [0.04, 0.21]) k.bolt(x, y, 0.003, 0.005);
  lever(k, w - 0.09, 1.04, 0, -1);
  closer(k, 0.22, h - 0.07, 0);
}
/**
 * An office's front let into the wall: the frame, the door, the light beside
 * it with what can be seen through its frosting. The door's middle at x = 0,
 * the sidelight on its left; the frame's front at z = 0, all of it `deep`.
 */
export function officeFront(k: GK, side: GPrint, deep = 0.16, leaf = true): void {
  const c = G.trim;
  const H = 2.2;
  const bar = (w: number, h: number, x: number, y: number): void => {
    k.box('satin', c, w, h, deep, x, y, -deep / 2 + 0.012, 0, 0, 0, 0.007);
    k.box('satin', shade(c, 1.25), Math.max(0.02, w - 0.03), Math.max(0.02, h - 0.03), 0.006, x, y, 0.014, 0, 0, 0, 0.002);
  };
  bar(0.07, H + 0.07, 0.565, (H + 0.07) / 2);
  bar(0.07, H, -0.565, H / 2);
  bar(0.07, H + 0.07, -1.225, (H + 0.07) / 2);
  bar(1.86, 0.07, -0.33, H + 0.035);
  bar(0.59, 0.07, -0.895, 0.035);
  // The stops the door shuts on, its hinges, the saddle under it
  for (const s of [-1, 1]) k.box('satin', shade(c, 0.8), 0.02, H, 0.03, s * 0.522, H / 2, -0.1, 0, 0, 0, 0);
  k.box('metal', G.steel, 1.06, 0.01, 0.12, 0, 0.005, -0.06, 0, 0, 0, 0.003);
  if (leaf) {
    k.in(-0.527, 0.012, -0.048, 0, 0, 0, () => officeLeaf(k, 1.054, H - 0.018));
    for (const y of [0.24, 1.1, 1.96]) hinge(k, -0.533, y, -0.042);
  }
  // The sidelight: film, glass over it, the bar at hand height
  const lit = side !== 'sideDark';
  k.print(side, 0.59, H - 0.09, -0.895, H / 2 + 0.03, -0.07, 0, 0, 0, lit);
  k.box('glass', 0, 0.59, H - 0.09, 0.006, -0.895, H / 2 + 0.03, -0.055, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('matte', G.rubber, 0.008, H - 0.09, 0.01, -0.895 + s * 0.291, H / 2 + 0.03, -0.052, 0, 0, 0, 0);
}
/** A room's sign, off the wall on two studs. */
export function signPlate(k: GK, name: GPrint, w: number, h: number): void {
  for (const s of [-1, 1]) k.cyl('metal', G.steel, 0.007, 0.007, 0.016, s * (w / 2 - 0.02), 0, 0.008, HP, 0, 0, 8);
  k.box('metal', G.steel, w + 0.008, h + 0.008, 0.005, 0, 0, 0.0165, 0, 0, 0, 0.0016);
  k.print(name, w, h, 0, 0, 0.0198);
}
/** The booking screen by a meeting room's door. */
export function tablet(k: GK, name: GPrint): void {
  k.box('satin', G.black, 0.22, 0.145, 0.018, 0, 0, 0.012, 0, 0, 0, 0.005);
  k.print(name, 0.2, 0.125, 0, 0, 0.0216, 0, 0, 0, true);
  k.box('glow', 0xff2418, 0.004, 0.13, 0.012, -0.1125, 0, 0.012, 0, 0, 0, 0);
  k.box('glow', 0xff2418, 0.004, 0.13, 0.012, 0.1125, 0, 0.012, 0, 0, 0, 0);
}
export function cardReader(k: GK): void {
  k.box('satin', 0x24282d, 0.085, 0.13, 0.022, 0, 0, 0.011, 0, 0, 0, 0.006);
  k.print('keypad', 0.062, 0.093, 0, -0.012, 0.0225);
  k.add('glow', 0xff2a1a, new THREE.PlaneGeometry(0.05, 0.006), 0, 0.05, 0.0226, 0, 0, 0, 1, 1, 1, 0.43);
}
export function lightSwitch(k: GK, n = 2): void {
  k.box('satin', G.white, 0.09, 0.09, 0.008, 0, 0, 0.004, 0, 0, 0, 0.003);
  for (let i = 0; i < n; i++) k.box('satin', 0xf6f5f0, 0.022, 0.034, 0.009, (i - (n - 1) / 2) * 0.027, 0, 0.009, i % 2 ? 0.14 : -0.14, 0, 0, 0.002);
  for (const s of [-1, 1]) k.bolt(s * 0.034, 0, 0.0085, 0.0034);
}
export function socket(k: GK): void {
  k.box('satin', G.white, 0.15, 0.088, 0.008, 0, 0, 0.004, 0, 0, 0, 0.003);
  for (const s of [-1, 1]) {
    k.box('satin', G.black, 0.0085, 0.013, 0.001, s * 0.037, 0.012, 0.0085, 0, 0, 0, 0);
    for (const e of [-1, 1]) k.box('satin', G.black, 0.012, 0.0055, 0.001, s * 0.037 + e * 0.011, -0.012, 0.0085, 0, 0, 0, 0);
    k.box('satin', G.red, 0.011, 0.018, 0.006, s * 0.012, 0.028, 0.008, 0.2, 0, 0, 0.001);
  }
}
/** Break the glass, press here: a red box with its light going. */
export function callPoint(k: GK): void {
  k.box('satin', G.red, 0.1, 0.1, 0.045, 0, 0, 0.0225, 0, 0, 0, 0.008);
  k.print('callPoint', 0.068, 0.068, 0, -0.002, 0.0455);
  k.box('glass', 0, 0.072, 0.072, 0.003, 0, -0.002, 0.0475, 0, 0, 0, 0);
  k.add('glow', 0xff3020, new THREE.CircleGeometry(0.004, 8), 0.038, 0.038, 0.0457, 0, 0, 0, 1, 1, 1, 0.62);
  k.box('satin', G.white, 0.12, 0.08, 0.003, 0, 0.12, 0.0015, 0, 0, 0, 0);
  k.box('satin', G.red, 0.11, 0.07, 0.001, 0, 0.12, 0.0035, 0, 0, 0, 0);
}
/** A sounder under a strobe, on the wall by a call point: `k`'s own light goes round it in the scene. */
export function sounder(k: GK): void {
  k.box('satin', G.red, 0.12, 0.12, 0.05, 0, 0, 0.025, 0, 0, 0, 0.012);
  for (let i = 0; i < 5; i++) k.box('satin', shade(G.red, 0.4), 0.08, 0.005, 0.002, 0, -0.03 + i * 0.012, 0.0505, 0, 0, 0, 0);
}
export function aedCabinet(k: GK): void {
  k.box('satin', G.white, 0.38, 0.42, 0.17, 0, 0, 0.085, 0, 0, 0, 0.014);
  k.box('satin', 0x24282d, 0.31, 0.29, 0.004, 0, -0.03, 0.169, 0, 0, 0, 0);
  // The thing itself, on its hook: a green pack, its handle, a heart
  k.box('satin', 0x1b9a50, 0.22, 0.18, 0.05, 0, -0.05, 0.15, 0, 0, 0, 0.02);
  k.hose('satin', G.black, [[-0.05, 0.04, 0.155], [-0.04, 0.075, 0.155], [0.04, 0.075, 0.155], [0.05, 0.04, 0.155]], 0.008, 12, 6);
  k.print('aed', 0.13, 0.13, 0, -0.05, 0.1762);
  k.box('glass', 0, 0.31, 0.29, 0.004, 0, -0.03, 0.182, 0, 0, 0, 0);
  k.box('satin', 0x128a48, 0.36, 0.06, 0.004, 0, 0.165, 0.171, 0, 0, 0, 0);
  k.leds([0x2cff6a], 0.15, 0.13, 0.172, 0.02, 0.01, 0.01, 0.5);
  k.box('metal', G.steel, 0.02, 0.06, 0.014, 0.165, -0.03, 0.178, 0, 0, 0, 0.004);
  k.box('satin', G.white, 0.2, 0.2, 0.004, 0, 0.36, 0.002, 0, 0, 0, 0);
  k.print('aed', 0.19, 0.19, 0, 0.36, 0.0045);
}
/** The hose on its reel: a red drum on a swing arm, turn on turn of rubber, the nozzle hung off it. */
export function hoseReel(k: GK): void {
  k.box('satin', G.red, 0.1, 0.34, 0.03, 0, 0, 0.015, 0, 0, 0, 0.006);
  k.cyl('metal', G.gun, 0.03, 0.03, 0.1, 0, 0, 0.07, HP, 0, 0, 12);
  for (const z of [0.09, 0.25]) {
    k.turn('satin', G.red, [[0.03, -0.004], [0.25, -0.004], [0.268, 0.0], [0.27, 0.006], [0.25, 0.004], [0.03, 0.004], [0.03, -0.004]], 0, 0, z, 30, HP);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + 0.2;
      k.add('satin', shade(G.red, 0.45), new THREE.CircleGeometry(0.034, 12), Math.cos(a) * 0.13, Math.sin(a) * 0.13, z + 0.0062);
    }
    k.cyl('satin', G.black, 0.045, 0.045, 0.014, 0, 0, z + 0.006, HP, 0, 0, 14);
  }
  for (let l = 0; l < 2; l++) for (let i = 0; i < 6; i++) k.ring('satin', l ? 0x1c1e20 : 0x131416, 0.2 + l * 0.026, 0.0135, 0, 0, 0.108 + i * 0.026 + (l ? 0.012 : 0), 0, 0, 0, 30, 6);
  k.hose('satin', 0x1c1e20, [[0.23, -0.06, 0.2], [0.27, -0.2, 0.2], [0.22, -0.36, 0.2], [0.1, -0.33, 0.2], [0.08, -0.24, 0.2]], 0.0135, 20, 7);
  k.rod('metal', G.brass, [0.08, -0.24, 0.2], [0.075, -0.13, 0.2], 0.013, 10, 0.009);
  // The feed and its valve
  k.hose('satin', G.red, [[-0.3, -0.75, 0.04], [-0.3, -0.2, 0.04], [-0.28, -0.02, 0.05], [-0.12, 0, 0.06], [0, 0, 0.06]], 0.016, 20, 8);
  k.cyl('metal', G.brass, 0.026, 0.026, 0.07, -0.3, -0.42, 0.04, 0, 0, 0, 10);
  k.box('satin', G.red, 0.014, 0.018, 0.14, -0.3, -0.42, 0.1, 0, 0, 0, 0.003);
  k.box('satin', G.white, 0.22, 0.22, 0.004, 0, 0.42, 0.002, 0, 0, 0, 0);
  k.print('hose', 0.21, 0.21, 0, 0.42, 0.0045);
}
export function extinguisher(k: GK, signY = 1.3): void {
  k.in(0, 0.04, 0.115, 0, 0, 0, () => {
    k.turn('satin', 0xc0241c, [[0, 0], [0.07, 0], [0.08, 0.014], [0.08, 0.44], [0.064, 0.49], [0.03, 0.52], [0.024, 0.54]], 0, 0, 0, 22);
    k.wrap('extLabel', 0.0808, 0.15, 1.9, 0, 0.27, 0);
    k.cyl('metal', G.brass, 0.022, 0.022, 0.05, 0, 0.555, 0, 0, 0, 0, 10);
    k.box('satin', G.black, 0.024, 0.014, 0.16, 0, 0.585, 0.03, -0.12, 0, 0, 0.004);
    k.box('satin', G.black, 0.024, 0.012, 0.14, 0, 0.622, 0.03, -0.34, 0, 0, 0.004);
    k.print('gauge', 0.032, 0.032, 0, 0.555, 0.0228);
    k.hose('satin', G.rubber, [[-0.02, 0.555, 0.01], [-0.09, 0.53, 0.03], [-0.105, 0.38, 0.035], [-0.094, 0.22, 0.03]], 0.0105, 16, 7);
    k.rod('satin', G.black, [-0.094, 0.22, 0.03], [-0.092, 0.11, 0.028], 0.011, 8, 0.019);
    k.ring('metal', G.steel, 0.083, 0.005, 0, 0.38, 0, HP, 0, 0, 22, 4);
    k.ring('metal', G.steel, 0.013, 0.002, 0.03, 0.6, 0.02, 0, 0.6, 0, 10, 4);
  });
  k.box('metal', G.gun, 0.07, 0.48, 0.014, 0, 0.3, 0.007, 0, 0, 0, 0.003);
  k.box('metal', G.gun, 0.11, 0.012, 0.16, 0, 0.036, 0.09, 0, 0, 0, 0.003);
  k.box('satin', G.white, 0.19, 0.27, 0.005, 0, signY, 0.0025, 0, 0, 0, 0);
  k.print('extinguisher', 0.18, 0.257, 0, signY, 0.0055);
}
/** The staff noticeboard: cork in an oak frame, a glass door over it stood a little open, everything pinned up on it. */
export function noticeBoard(k: GK, w = 1.5, h = 0.9): void {
  k.slab('matte', 0xa9824f, w, h, 0.012, 0, 0, 0.008, 0.3);
  for (const s of [-1, 1]) {
    board(k, 'oak', w + 0.08, 0.045, 0.034, 0, s * (h / 2 + 0.018), 0.017, { across: true });
    board(k, 'oak', 0.045, h, 0.034, s * (w / 2 + 0.018), 0, 0.017);
  }
  const pins = [0xd03a2c, 0x2f7ad0, 0xe8c23a, 0x3aa65a, 0xf0f0ea];
  const up: [GPrint, number, number, number, number, number][] = [
    ['memoA', 0.2, 0.26, -0.6, 0.2, 0.03], ['memoB', 0.2, 0.26, -0.34, 0.24, -0.05], ['rota', 0.36, 0.25, 0.02, 0.24, 0.0], ['memoC', 0.2, 0.26, 0.38, 0.22, 0.07],
    ['lost', 0.2, 0.26, 0.61, 0.17, -0.04], ['memoD', 0.24, 0.17, -0.56, -0.17, -0.08], ['memoE', 0.24, 0.17, -0.25, -0.22, 0.05], ['plan', 0.42, 0.3, 0.14, -0.2, 0.0], ['magA', 0.16, 0.21, 0.52, -0.21, 0.12]
  ];
  up.forEach(([name, pw, ph, x, y, rz], i) => {
    // (paper stands off the cork a little, its bottom edge curling)
    k.print(name, pw, ph, x, y, 0.0165 + (i % 3) * 0.0012, -0.012, 0, rz);
    k.cyl('satin', pins[i % 5], 0.0055, 0.0055, 0.014, x, y + ph / 2 - 0.018, 0.024, HP, 0, 0, 7);
    k.ball('satin', pins[i % 5], 0.0072, x, y + ph / 2 - 0.018, 0.032, 1, 1, 0.6, 8);
  });
}
/** The way about: the building's directory, lit from behind, in a steel frame off the wall. */
export function directoryPanel(k: GK, w = 0.56, h = 1.05): void {
  k.box('glow', 0x6a4a24, w - 0.04, h - 0.04, 0.02, 0, 0, 0.012, 0, 0, 0, 0);
  k.box('metal', G.steel, w, h, 0.02, 0, 0, 0.034, 0, 0, 0, 0.004);
  k.print('directory', w - 0.03, h - 0.03, 0, 0, 0.0446, 0, 0, 0, true);
  k.box('glass', 0, w - 0.02, h - 0.02, 0.003, 0, 0, 0.047, 0, 0, 0, 0);
  for (const s of [-1, 1]) for (const e of [-1, 1]) k.cyl('metal', G.steel, 0.012, 0.012, 0.01, s * (w / 2 - 0.022), e * (h / 2 - 0.022), 0.05, HP, 0, 0, 12);
}
/** A brass picture light over something hung on the wall, its glow down the wall. */
export function pictureLight(k: GK, w = 0.5): void {
  k.cyl('metal', G.brass, 0.025, 0.025, 0.012, 0, 0, 0.006, HP, 0, 0, 14);
  k.hose('metal', G.brass, [[0, 0, 0.01], [0, 0.03, 0.05], [0, 0.05, 0.1], [0, 0.035, 0.135]], 0.006, 12, 7);
  k.cyl('metal', G.brass, 0.02, 0.02, w, 0, 0.03, 0.145, 0, 0, HP, 12);
  k.cyl('glow', G.warm, 0.013, 0.013, w - 0.04, 0, 0.018, 0.142, 0, 0, HP, 8);
}
export function wallClock(k: GK, r = 0.17): void {
  k.turn('satin', 0x1d2025, [[0, 0], [r + 0.012, 0], [r + 0.016, 0.01], [r + 0.014, 0.036], [r + 0.002, 0.042], [r - 0.004, 0.034]], 0, 0, 0, 32, HP);
  k.add('label', 0xffffff, clockFace(k, r), 0, 0, 0.032);
  k.add('glass', 0, new THREE.CircleGeometry(r, 28), 0, 0, 0.037);
}
function clockFace(k: GK, r: number): THREE.BufferGeometry {
  return k.cut(new THREE.CircleGeometry(r, 28), 'clock');
}

// ----------------------------------------------------------------- furniture

/** A slatted bench: oak on cast ends, brass-headed bolts, the plate on its back. */
export function bench(k: GK, len = 1.7): void {
  const n = 6;
  for (let i = 0; i < n; i++) k.in(0, 0.43 - 0.012 * Math.cos((i / (n - 1) - 0.3) * 2), 0.2 - i * 0.078, 0.06, 0, 0, () => board(k, 'oak', len, 0.032, 0.066, 0, 0, 0, { across: true, top: true }));
  for (let i = 0; i < 4; i++) k.in(0, 0.56 + i * 0.092, -0.235 - i * 0.024, -0.26, 0, 0, () => board(k, 'oak', len, 0.075, 0.026, 0, 0, 0, { across: true }));
  for (const s of [-1, 0, 1]) {
    const x = s * (len / 2 - 0.09);
    // The end: a leg sweeping back up into the backrest, a front leg curling into the arm
    k.hose('metal', G.dark, [[x, 0, -0.3], [x, 0.18, -0.24], [x, 0.4, -0.2], [x, 0.6, -0.26], [x, 0.9, -0.34]], 0.019, 16, 7);
    k.hose('metal', G.dark, [[x, 0, 0.25], [x, 0.2, 0.2], [x, 0.4, 0.21], ...(s ? ([[x, 0.6, 0.24], [x, 0.67, 0.2], [x, 0.665, 0.0], [x, 0.655, -0.25]] as P3[]) : [])], 0.017, s ? 24 : 10, 7);
    k.rod('metal', G.dark, [x, 0.405, 0.23], [x, 0.4, -0.2], 0.014, 7);
    if (s) k.hose('metal', G.dark, [[x, 0.42, -0.14], [x, 0.5, -0.05], [x, 0.56, 0.05], [x, 0.5, 0.12], [x, 0.45, 0.07], [x, 0.5, 0.03]], 0.009, 18, 6);
    for (const z of [0.25, -0.3]) k.cyl('metal', G.dark, 0.03, 0.036, 0.012, x, 0.006, z, 0, 0, 0, 10);
    for (let i = 0; i < 4; i++) k.bolt(x, 0.56 + i * 0.092, -0.22 - i * 0.024, 0.008, -0.26, 0, false, G.brass);
  }
  k.box('metal', G.brass, 0.14, 0.04, 0.003, 0, 0.748, -0.268, -0.26, 0, 0, 0);
}
/** Recycling: three slots in a row, lids and stickers, the last one full. */
export function recyclers(k: GK, cols: number[] = [0x2a6fb8, 0x2e8b57, 0x3a3d40]): void {
  cols.forEach((c, i) => {
    const x = (i - (cols.length - 1) / 2) * 0.46;
    k.box('satin', 0x8d9298, 0.44, 0.82, 0.42, x, 0.43, 0, 0, 0, 0, 0.016);
    k.box('satin', c, 0.4, 0.44, 0.006, x, 0.3, 0.212, 0, 0, 0, 0.003);
    k.print('recycle', 0.2, 0.2, x, 0.34, 0.2162);
    k.box('satin', c, 0.445, 0.05, 0.425, x, 0.862, 0, 0, 0, 0, 0.014);
    k.box('satin', G.black, 0.27, 0.1, 0.006, x, 0.72, 0.212, 0, 0, 0, 0.003);
    k.box('metal', G.steel, 0.3, 0.012, 0.03, x, 0.775, 0.222, 0.3, 0, 0, 0.003);
    if (i === cols.length - 1) for (let j = 0; j < 4; j++) k.turn('matte', [0xf2efe6, 0xc88a52, 0xd8d4c8, 0xe8e4d8][j], [[0, 0], [0.026, 0], [0.038, 0.1], [0.036, 0.1], [0.025, 0.004]], x - 0.09 + j * 0.055, 0.7 + (j % 2) * 0.02, 0.2, 10, 0.9 + j * 0.2, j, 0.3);
  });
  k.box('satin', G.black, cols.length * 0.46, 0.03, 0.4, 0, 0.015, 0, 0, 0, 0, 0);
}

// ----------------------------------------------------------------- the stairs

/** A steel fire door's leaf, `w` × `h`, from its hinge at x = 0: wired glass, a panic bar on the +Z side, a pull and a plate on the other. */
export function fireLeaf(k: GK, w: number, h: number, colour: number): void {
  const t = 0.05;
  k.box('satin', colour, w, h, t, w / 2, h / 2, 0, 0, 0, 0, 0.004);
  const vx = w * 0.72;
  for (const s of [1, -1]) {
    const z = s * (t / 2);
    const f = s > 0 ? 0 : Math.PI;
    // Pressed panels, kick plate and its screws
    k.box('satin', shade(colour, 0.82), w - 0.24, 0.46, 0.006, w / 2, 0.6, z, 0, 0, 0, 0.003);
    k.box('satin', shade(colour, 1.1), w - 0.27, 0.43, 0.006, w / 2, 0.6, z + s * 0.002, 0, 0, 0, 0.003);
    k.box('metal', G.steel, w - 0.06, 0.24, 0.004, w / 2, 0.15, z + s * 0.002, 0, 0, 0, 0);
    for (const x of [0.05, w / 2, w - 0.05]) for (const y of [0.05, 0.25]) k.bolt(x, y, z + s * 0.004, 0.0055, 0, f);
    // The wired glass, framed and screwed
    k.print('wired', 0.2, 0.62, vx, 1.45, z + s * 0.0015, 0, f);
    k.box('glass', 0, 0.2, 0.62, 0.003, vx, 1.45, z + s * 0.005, 0, 0, 0, 0);
    for (const e of [-1, 1]) {
      k.box('metal', G.steel, 0.026, 0.67, 0.014, vx + e * 0.112, 1.45, z + s * 0.005, 0, 0, 0, 0.004);
      k.box('metal', G.steel, 0.25, 0.026, 0.014, vx, 1.45 + e * 0.322, z + s * 0.005, 0, 0, 0, 0.004);
      for (const y of [1.2, 1.45, 1.7]) k.bolt(vx + e * 0.112, y, z + s * 0.012, 0.004, 0, f);
    }
    k.print('fireDoor', 0.16, 0.16, w * 0.3, 1.5, z + s * 0.0014, 0, f);
  }
  // His side: the bar, its two cases, the rods to the bolts top and bottom
  const z = t / 2;
  k.box('metal', G.steel, w * 0.68, 0.05, 0.022, w / 2, 1.02, z + 0.06, 0, 0, 0, 0.008);
  k.box('satin', G.green, w * 0.4, 0.028, 0.002, w / 2, 1.02, z + 0.0715, 0, 0, 0, 0);
  for (const e of [0.1, w - 0.1]) {
    k.box('metal', G.gun, 0.075, 0.13, 0.05, e, 1.02, z + 0.025, 0, 0, 0, 0.009);
    k.box('metal', G.gun, 0.03, 0.04, 0.06, e, 1.02, z + 0.05, 0, 0, 0, 0.005);
  }
  k.rod('metal', G.steel, [w - 0.1, 1.08, z + 0.02], [w - 0.1, h - 0.05, z + 0.02], 0.007, 7);
  k.rod('metal', G.steel, [w - 0.1, 0.96, z + 0.02], [w - 0.1, 0.05, z + 0.02], 0.007, 7);
  for (const y of [0.06, h - 0.06]) k.box('metal', G.gun, 0.05, 0.07, 0.036, w - 0.1, y, z + 0.018, 0, 0, 0, 0.005);
  k.print('pushBar', 0.24, 0.072, w * 0.32, 1.19, z + 0.0014);
  closer(k, 0.24, h - 0.09, z);
  // The gallery's side: a D pull on a plate
  k.box('metal', G.steel, 0.08, 0.36, 0.004, w - 0.1, 1.06, -z - 0.002, 0, 0, 0, 0);
  k.hose('metal', G.steel, [[w - 0.1, 0.94, -z], [w - 0.1, 0.945, -z - 0.05], [w - 0.1, 1.0, -z - 0.058], [w - 0.1, 1.12, -z - 0.058], [w - 0.1, 1.175, -z - 0.05], [w - 0.1, 1.18, -z]], 0.01, 18, 8);
  // Edges: the smoke seal, hinges
  k.box('matte', G.rubber, 0.004, h - 0.02, 0.014, w + 0.001, h / 2, 0, 0, 0, 0, 0);
  for (const y of [0.22, h / 2, h - 0.22]) k.cyl('metal', G.steel, 0.011, 0.011, 0.12, 0.002, y, -z - 0.006, 0, 0, 0, 9);
}
/** A wire-caged bulkhead lamp. The wall at z = 0. */
export function bulkhead(k: GK): void {
  k.turn('satin', G.dark, [[0, 0], [0.135, 0], [0.14, 0.01], [0.135, 0.034], [0.12, 0.04]], 0, 0, 0, 22, HP);
  k.add('glow', 0xf4f8ff, new THREE.SphereGeometry(0.115, 18, 8, 0, Math.PI * 2, 0, HP), 0, 0, 0.034, HP, 0, 0, 1, 0.5, 1);
  for (const s of [-1, 0, 1]) {
    k.hose('metal', G.gun, [[s * 0.06, 0.13 - Math.abs(s) * 0.018, 0.035], [s * 0.06, 0.08, 0.09], [s * 0.06, -0.08, 0.09], [s * 0.06, -0.13 + Math.abs(s) * 0.018, 0.035]], 0.0035, 14, 5);
  }
  k.hose('metal', G.gun, [[-0.13, 0, 0.035], [-0.08, 0, 0.092], [0.08, 0, 0.092], [0.13, 0, 0.035]], 0.0035, 14, 5);
}
/** Pipes up a wall, `h` high: a red riser with its valve and gauge, a lagged pair, conduit with its boxes. The wall at z = 0. */
export function riser(k: GK, h: number): void {
  k.cyl('satin', 0xb02a20, 0.055, 0.055, h, 0, h / 2, 0.1, 0, 0, 0, 16, true);
  for (const y of [0.35, 1.7, h - 0.25]) {
    k.cyl('satin', 0x8a2018, 0.068, 0.068, 0.06, 0, y, 0.1, 0, 0, 0, 16);
    for (const s of [-1, 1]) k.cyl('metal', G.gun, 0.008, 0.008, 0.08, s * 0.07, y, 0.1, 0, 0, 0, 6);
    k.box('metal', G.gun, 0.03, 0.03, 0.05, 0, y + 0.08, 0.025);
  }
  // The valve: a wheel, its yoke; the gauge off a tee
  k.cyl('satin', 0x8a2018, 0.05, 0.05, 0.09, 0, 1.12, 0.17, HP, 0, 0, 12);
  k.rod('metal', G.steel, [0, 1.12, 0.2], [0, 1.12, 0.29], 0.01, 8);
  k.ring('satin', 0xc83a2a, 0.085, 0.01, 0, 1.12, 0.285, 0, 0, 0, 22, 6);
  for (let i = 0; i < 3; i++) k.box('satin', 0xc83a2a, 0.16, 0.012, 0.008, 0, 1.12, 0.285, 0, 0, (i * Math.PI) / 3, 0);
  k.hose('metal', G.brass, [[0.05, 1.42, 0.1], [0.1, 1.42, 0.1], [0.12, 1.45, 0.1], [0.12, 1.5, 0.1]], 0.008, 10, 6);
  k.cyl('metal', G.brass, 0.042, 0.042, 0.025, 0.12, 1.54, 0.105, HP, 0, 0, 18);
  k.print('gauge', 0.074, 0.074, 0.12, 1.54, 0.1185);
  // Lagged pipes, banded
  for (const [x, c] of [[0.2, 0xd8d4c8], [0.31, 0xc8cdd0]] as [number, number][]) {
    k.cyl('matte', c, 0.042, 0.042, h, x, h / 2, 0.06, 0, 0, 0, 12, true);
    for (let y = 0.3; y < h; y += 0.55) k.cyl('metal', G.steel, 0.0435, 0.0435, 0.014, x, y, 0.06, 0, 0, 0, 12, true);
  }
  k.box('satin', 0x2a6fb8, 0.004, 0.12, 0.09, 0.2, 1.9, 0.06, 0, 0, 0, 0);
  // Conduit, saddled, to a box
  for (const x of [-0.14, -0.18]) {
    k.cyl('metal', 0x9aa2a8, 0.011, 0.011, h, x, h / 2, 0.016, 0, 0, 0, 8, true);
    for (let y = 0.4; y < h; y += 0.8) k.box('metal', G.steel, 0.04, 0.02, 0.006, x, y, 0.027, 0, 0, 0, 0);
  }
  k.box('metal', 0x9aa2a8, 0.13, 0.13, 0.06, -0.16, 1.45, 0.03, 0, 0, 0, 0.005);
  for (const s of [-1, 1]) for (const e of [-1, 1]) k.bolt(-0.16 + s * 0.05, 1.45 + e * 0.05, 0.06, 0.005);
}

// ------------------------------------------------------------ the atrium itself

/** A round column's cladding `h` high, radius `r`: a stone shoe, joints, a steel collar with its lamps, a flared head. */
export function columnClad(k: GK, h: number, r = 0.32): void {
  k.turn('satin', 0x9a958a, [[r + 0.07, 0], [r + 0.08, 0.02], [r + 0.08, 0.14], [r + 0.03, 0.18], [r, 0.18]], 0, 0, 0, 28);
  k.turn('matte', G.cream, [[r, 0.18], [r, h - 0.42], [r + 0.02, h - 0.36], [r + 0.12, h - 0.1], [r + 0.13, h - 0.02], [r + 0.13, h]], 0, 0, 0, 28);
  for (let y = 1.1; y < h - 0.9; y += 1.15) k.cyl('satin', 0x55524b, r + 0.001, r + 0.001, 0.012, 0, y, 0, 0, 0, 0, 28, true);
  for (let i = 0; i < 4; i++) k.box('satin', 0x6b675e, 0.006, h - 0.65, 0.01, Math.cos((i * Math.PI) / 2 + 0.6) * r, h / 2 - 0.12, Math.sin((i * Math.PI) / 2 + 0.6) * r, 0, -(i * Math.PI) / 2 - 0.6, 0, 0);
  // The collar two thirds of the way up, light washing up out of it to the head
  k.turn('metal', G.gun, [[r + 0.002, h - 1.02], [r + 0.045, h - 1.02], [r + 0.055, h - 1.0], [r + 0.055, h - 0.93], [r + 0.035, h - 0.93]], 0, 0, 0, 28);
  k.ring('glow', G.warm, r + 0.022, 0.009, 0, h - 0.935, 0, HP, 0, 0, 32, 5);
  k.cyl('metal', G.steel, r + 0.004, r + 0.004, 0.05, 0, 0.98, 0, 0, 0, 0, 28, true);
}
/** One of the skylight's trusses, along X, `len` long, its middle at the origin: tubes top and bottom, a zigzag between, a gusset at every node. */
export function truss(k: GK, len: number, depth: number, step = 1.55): void {
  const c = 0x3a4048;
  const top = depth / 2;
  for (const s of [-1, 1]) k.cyl('satin', c, 0.05, 0.05, len, 0, top, s * 0.16, 0, 0, HP, 10, true);
  k.cyl('satin', c, 0.065, 0.065, len, 0, -top, 0, 0, 0, HP, 12, true);
  const n = Math.round(len / step);
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (i * len) / n;
    k.cyl('satin', shade(c, 1.2), 0.085, 0.085, 0.13, x, -top, 0, 0, 0, HP, 12);
    k.rod('satin', c, [x, top, -0.16], [x, top, 0.16], 0.03, 7);
    if (i === n) break;
    const m = x + len / n / 2;
    for (const s of [-1, 1]) {
      k.rod('satin', c, [x, -top, 0], [m, top, s * 0.16], 0.026, 7);
      k.rod('satin', c, [m, top, s * 0.16], [x + len / n, -top, 0], 0.026, 7);
    }
  }
}
/** A light in a ring, `R` across its middle, hung level: a dished steel hoop, opal inside and under it, its driver boxes. The cables' tops are `up` above. */
export function ringLight(k: GK, R: number, up: number, what: 'all' | 'ring' | 'cables' = 'all'): void {
  if (what !== 'ring') {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      k.rod('metal', 0x2a2d31, [Math.cos(a) * R, 0.14, Math.sin(a) * R], [Math.cos(a) * R * 0.1, up - 0.1, Math.sin(a) * R * 0.1], 0.0045, 5);
    }
    k.turn('satin', G.dark, [[0, up - 0.16], [0.09, up - 0.16], [0.13, up - 0.1], [0.14, up - 0.02], [0.14, up]], 0, 0, 0, 20);
    if (what === 'cables') return;
  }
  k.ring('metal', 0x30353c, R, 0.05, 0, 0.03, 0, HP, 0, 0, 56, 9);
  k.cyl('metal', 0x30353c, R + 0.052, R + 0.045, 0.09, 0, 0.0, 0, 0, 0, 0, 56, true);
  k.cyl('glow', 0xfff4dc, R + 0.0545, R + 0.0525, 0.034, 0, -0.006, 0, 0, 0, 0, 56, true);
  k.ring('glow', 0xfff4dc, R, 0.028, 0, -0.03, 0, HP, 0, 0, 56, 7);
  k.ring('glow', 0xfff4dc, R - 0.042, 0.012, 0, 0.012, 0, HP, 0, 0, 48, 5);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const x = Math.cos(a) * R;
    const z = Math.sin(a) * R;
    k.box('satin', G.dark, 0.05, 0.06, 0.24, x, 0.085, z, 0, -a, 0, 0.008);
    k.cyl('metal', G.steel, 0.007, 0.012, 0.05, x, 0.135, z, 0, 0, 0, 8);
  }
}
/** A pendant: a spun shade, enamelled inside, its bulb. The flex goes up `up`. */
export function pendant(k: GK, up: number, colour = 0x1f4a4e): void {
  k.turn('satin', colour, [[0.165, 0], [0.16, 0.02], [0.12, 0.09], [0.05, 0.13], [0.03, 0.15], [0.028, 0.2], [0, 0.2]], 0, 0, 0, 22);
  k.turn('satin', 0xe8dcc0, [[0, 0.125], [0.045, 0.122], [0.112, 0.086], [0.152, 0.02], [0.161, 0.001]], 0, 0, 0, 22);
  k.ring('metal', G.brass, 0.164, 0.004, 0, 0.001, 0, HP, 0, 0, 24, 5);
  k.ball('glow', G.warm, 0.042, 0, 0.05, 0, 1, 1.1, 1, 12);
  k.cyl('metal', G.brass, 0.02, 0.024, 0.04, 0, 0.215, 0, 0, 0, 0, 10);
  k.rod('satin', G.black, [0, 0.23, 0], [0, up, 0], 0.004, 5);
}
/** Glass and posts along the far gallery, `len` long from x = 0. */
export function farRail(k: GK, len: number): void {
  k.box('metal', G.gun, len, 0.09, 0.09, len / 2, 0.045, 0, 0, 0, 0, 0);
  k.cyl('metal', G.steel, 0.028, 0.028, len, len / 2, 1.1, 0, 0, 0, HP, 10, true);
  const n = Math.round(len / 2);
  for (let i = 0; i <= n; i++) {
    const x = (i * len) / n;
    for (const s of [-1, 1]) k.box('metal', G.steel, 0.012, 1.04, 0.06, x + s * 0.018, 0.54, 0, 0, 0, 0, 0);
    if (i < n) k.box('glass', 0, len / n - 0.08, 0.94, 0.012, x + len / n / 2, 0.57, 0, 0, 0, 0, 0);
  }
}

// --------------------------------------------------------------- the lifts

/** Stone round a lift's opening `w` × `h`, its sill, the lantern over it. Wall at z = 0. */
export function liftPortal(k: GK, w: number, h: number, floor: GPrint): void {
  const c = 0x46433e;
  for (const s of [-1, 1]) {
    k.box('satin', c, 0.26, h + 0.3, 0.09, s * (w / 2 + 0.13), (h + 0.3) / 2, 0.045, 0, 0, 0, 0.012);
    k.box('metal', G.steel, 0.02, h, 0.1, s * (w / 2 + 0.005), h / 2, 0.045, 0, 0, 0, 0);
  }
  k.box('satin', c, w, 0.3, 0.09, 0, h + 0.15, 0.045, 0, 0, 0, 0.012);
  k.box('metal', G.steel, w, 0.02, 0.1, 0, h + 0.004, 0.045, 0, 0, 0, 0);
  k.box('metal', G.steel, w, 0.012, 0.16, 0, 0.006, 0.06, 0, 0, 0, 0);
  for (const e of [0, 1]) k.box('satin', G.black, w, 0.002, 0.012, 0, 0.013, 0.03 + e * 0.05, 0, 0, 0, 0);
  k.box('satin', G.black, 0.36, 0.17, 0.03, 0, h + 0.15, 0.1, 0, 0, 0, 0.008);
  k.print(floor, 0.22, 0.135, -0.04, h + 0.15, 0.1156, 0, 0, 0, true);
  for (const s of [-1, 1]) k.add('glow', s < 0 ? 0x3a1410 : 0xff3a20, new THREE.CircleGeometry(0.024, 3), 0.125, h + 0.15 + s * 0.035, 0.1156, 0, 0, s * HP);
  // The call plate: two buttons ringed with light, a key switch, the notice
  k.in(w / 2 + 0.42, 1.12, 0, 0, 0, 0, () => {
    k.box('metal', G.steel, 0.1, 0.3, 0.012, 0, 0, 0.006, 0, 0, 0, 0.004);
    for (const y of [0.06, -0.02]) {
      k.cyl('metal', G.steel, 0.02, 0.02, 0.012, 0, y, 0.016, HP, 0, 0, 16);
      k.ring('glow', y > 0 ? 0xff5a2a : 0x4a5058, 0.023, 0.0025, 0, y, 0.0135, 0, 0, 0, 20, 4);
    }
    k.cyl('metal', G.brass, 0.01, 0.01, 0.008, 0, -0.1, 0.014, HP, 0, 0, 12);
    k.box('satin', G.white, 0.2, 0.25, 0.004, 0, 0.36, 0.002, 0, 0, 0, 0);
    k.print('liftNo', 0.19, 0.24, 0, 0.36, 0.0045);
  });
}
/** One leaf of a lift's doors, `w` × `h`, from its left foot: brushed, ribbed down its edge. `s`: which side its edge is. */
export function liftLeaf(k: GK, w: number, h: number, s: number): void {
  k.box('metal', 0xa9afb5, w, h, 0.03, w / 2, h / 2, 0, 0, 0, 0, 0);
  for (let i = 1; i < 6; i++) k.box('metal', i % 2 ? 0x9aa1a7 : 0xb6bcc2, w / 6 - 0.004, h - 0.02, 0.003, (i * w) / 6 - (i === 1 ? 0 : 0), h / 2, 0.0158, 0, 0, 0, 0);
  k.box('metal', G.gun, 0.02, h, 0.034, s > 0 ? w - 0.01 : 0.01, h / 2, 0, 0, 0, 0, 0);
  k.box('metal', 0x7f868c, w, 0.2, 0.004, w / 2, 0.1, 0.0175, 0, 0, 0, 0);
}
/** "Out of use" strung across a lift, sagging, its tails loose. */
export function tapeRun(k: GK, w: number, rise: number): void {
  const n = 10;
  const at = (i: number): [number, number, number] => {
    const u = i / n - 0.5;
    return [u * w, rise * u - 0.09 * (1 - 4 * u * u), 0.02 + 0.03 * Math.sin(i * 1.7)];
  };
  // (one strip of the print, bent along the sag)
  const g = k.cut(new THREE.PlaneGeometry(1, 0.075, n, 1), 'tape');
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const j = Math.round((p.getX(i) + 0.5) * n);
    const [x, y, z] = at(j);
    p.setXYZ(i, x, y + p.getY(i), z);
  }
  g.computeVertexNormals();
  k.add('label', 0xffffff, g);
  for (const s of [-1, 1]) k.box('matte', 0xd8b020, 0.05, 0.2, 0.001, s * (w / 2 - 0.02), (rise * s) / 2 - 0.11, 0.03, 0.1, 0, s * 0.3, 0);
}
/** A speed gate's cabinet, 1.4 long (along Z): steel ends, dark glass top, an arrow or a cross at the front of it, a wing of glass to its right. */
export function speedGate(k: GK, live: boolean, wing: boolean): void {
  k.box('metal', 0x9aa1a7, 0.2, 0.92, 1.36, 0, 0.46, 0, 0, 0, 0, 0.03);
  k.box('satin', G.black, 0.17, 0.02, 1.3, 0, 0.93, 0, 0, 0, 0, 0.006);
  k.box('satin', G.black, 0.205, 0.5, 0.9, 0, 0.5, 0, 0, 0, 0, 0.004);
  k.box('metal', G.gun, 0.24, 0.03, 1.4, 0, 0.015, 0, 0, 0, 0, 0.004);
  for (const s of [-1, 1]) {
    k.print(live ? 'arrow' : 'cross', 0.13, 0.13, 0, 0.72, s * 0.6815, 0, s > 0 ? 0 : Math.PI, 0, true);
    k.box('glow', live ? 0x30ff80 : 0xff2a18, 0.006, 0.02, 1.2, s * 0.101, 0.9, 0, 0, 0, 0, 0);
    k.add('glow', 0x4aa0ff, new THREE.PlaneGeometry(0.1, 0.05), 0, 0.941, s * 0.5, -HP);
  }
  if (wing) {
    k.box('glass', 0, 0.42, 0.75, 0.014, 0.32, 0.62, 0, 0, 0, 0, 0);
    k.box('metal', G.steel, 0.42, 0.01, 0.02, 0.32, 1.0, 0, 0, 0, 0, 0);
  }
}

// ---------------------------------------------------------------- the café

/** The café's counter, along Z, its front at +X: `len` long, 0.8 deep, 1.05 high, its middle at the origin's foot. */
export function cafeCounter(k: GK, len: number): void {
  const x = 0.4;
  k.slab('satin', G.walnut, 0.76, 1.0, len, -0.02, 0.52, 0, 0.5);
  // The front: round battens standing off a dark board
  k.box('satin', 0x2a1c14, 0.012, 0.9, len, x - 0.028, 0.55, 0, 0, 0, 0, 0);
  const n = Math.round(len / 0.062);
  for (let i = 0; i < n; i++) k.cyl('satin', shade(G.oak, 0.86 + ((i * 37) % 11) * 0.025), 0.022, 0.022, 0.86, x - 0.012, 0.56, -len / 2 + (i + 0.5) * (len / n), 0, 0, 0, 7, true);
  k.box('satin', G.black, 0.7, 0.1, len - 0.04, 0, 0.05, 0, 0, 0, 0, 0);
  // Marble, a slab on it with its edge rounded; a strip of light under the lip; a brass rail for feet
  k.box('satin', G.marble, 0.9, 0.05, len + 0.1, 0.02, 1.075, 0, 0, 0, 0, 0.012);
  k.box('glow', G.warm, 0.012, 0.012, len - 0.1, x + 0.02, 1.042, 0, 0, 0, 0, 0);
  const r = dice(6);
  for (let i = 0; i < 16; i++) k.box('satin', 0xb9b4aa, 0.006 + r() * 0.012, 0.0006, 0.3 + r() * 0.9, -0.3 + r() * 0.64, 1.1004, -len / 2 + 0.3 + r() * (len - 0.9), 0, (r() - 0.5) * 1.1, 0, 0);
  k.rod('metal', G.brass, [x + 0.12, 0.2, -len / 2 + 0.1], [x + 0.12, 0.2, len / 2 - 0.1], 0.019, 12);
  for (let z = -len / 2 + 0.3; z <= len / 2 - 0.2; z += (len - 0.6) / 5) {
    k.hose('metal', G.brass, [[x - 0.01, 0.12, z], [x + 0.06, 0.12, z], [x + 0.11, 0.15, z], [x + 0.12, 0.2, z]], 0.01, 10, 7);
    k.ball('metal', G.brass, 0.027, x + 0.12, 0.2, z, 1, 1, 1, 10);
  }
}
const cup = (k: GK, x: number, y: number, z: number, c = 0xf6f3ea, r = 0.036, coffee = false): void => {
  k.turn('satin', c, [[0, 0], [r * 0.55, 0], [r * 0.8, 0.014], [r, 0.058], [r * 0.9, 0.056], [r * 0.7, 0.016], [0, 0.008]], x, y, z, 12);
  k.ring('satin', c, r * 0.42, 0.0045, x + r * 1.05, y + 0.033, z, 0, 0, 0, 10, 5);
  if (coffee) k.cyl('satin', 0x5a3820, r * 0.86, r * 0.86, 0.002, x, y + 0.046, z, 0, 0, 0, 12);
};
/** A two-group espresso machine, its front at +X, 0.8 long. */
export function espressoMachine(k: GK): void {
  // Chrome end cheeks, the body between, a rail of cups on top
  for (const s of [-1, 1]) {
    k.in(0, 0, s * 0.42, 0, 0, 0, () => {
      k.box('satin', 0x7a1f1a, 0.52, 0.5, 0.034, 0, 0.29, 0, 0, 0, 0, 0.016);
      k.box('metal', G.steel, 0.46, 0.44, 0.008, 0, 0.29, s * 0.018, 0, 0, 0, 0.004);
    });
    for (const x of [-0.2, 0.2]) k.cyl('metal', G.steel, 0.022, 0.028, 0.05, x, 0.025, s * 0.36, 0, 0, 0, 12);
  }
  k.box('metal', G.steel, 0.4, 0.4, 0.8, -0.05, 0.31, 0, 0, 0, 0, 0.012);
  k.box('metal', G.steel, 0.52, 0.11, 0.8, 0.01, 0.47, 0, 0, 0, 0, 0.022);
  k.box('satin', G.black, 0.004, 0.06, 0.66, 0.272, 0.475, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      k.cyl('metal', G.steel, 0.009, 0.009, 0.008, 0.276, 0.475, s * 0.2 + (i - 1.5) * 0.034, 0, 0, HP, 10);
      k.add('glow', 0xfff0c0, new THREE.CircleGeometry(0.0035, 6), 0.2806, 0.475, s * 0.2 + (i - 1.5) * 0.034, 0, HP);
    }
    // The group: a heavy chrome head, the portafilter locked up into it, twin spouts, a cup under
    const z = s * 0.2;
    k.cyl('metal', G.steel, 0.062, 0.056, 0.07, 0.2, 0.385, z, 0, 0, 0, 20);
    k.cyl('metal', G.steel, 0.048, 0.056, 0.03, 0.2, 0.335, z, 0, 0, 0, 20);
    k.cyl('metal', G.gun, 0.05, 0.043, 0.036, 0.2, 0.305, z, 0, 0, 0, 18);
    k.rod('satin', G.black, [0.25, 0.302, z], [0.4, 0.276, z], 0.013, 10, 0.017);
    k.ball('metal', G.steel, 0.018, 0.405, 0.275, z, 1, 1, 1, 9);
    for (const e of [-1, 1]) k.hose('metal', G.steel, [[0.2, 0.29, z], [0.2, 0.272, z + e * 0.012], [0.2, 0.26, z + e * 0.02], [0.2, 0.245, z + e * 0.02]], 0.007, 8, 6);
    cup(k, 0.2, 0.108, z, 0xf6f3ea, 0.034, true);
    // Steam: a ball-jointed wand each end, its knob above
    k.ball('metal', G.steel, 0.016, 0.24, 0.41, s * 0.36, 1, 1, 1, 9);
    k.hose('metal', G.steel, [[0.24, 0.41, s * 0.36], [0.27, 0.33, s * 0.365], [0.285, 0.2, s * 0.35], [0.29, 0.15, s * 0.34]], 0.0055, 12, 6);
    k.cyl('satin', G.black, 0.022, 0.022, 0.03, 0.285, 0.475, s * 0.35, 0, 0, HP, 12);
  }
  // Gauges, the tray and its grille
  for (const s of [-1, 1]) {
    k.cyl('metal', G.steel, 0.034, 0.034, 0.014, 0.156, 0.22, s * 0.045, 0, 0, HP, 18);
    k.print('gauge', 0.056, 0.056, 0.1638, 0.22, s * 0.045, 0, HP);
  }
  k.box('metal', G.steel, 0.34, 0.045, 0.78, 0.13, 0.078, 0, 0, 0, 0, 0.008);
  for (let i = 0; i < 22; i++) k.box('metal', G.gun, 0.26, 0.004, 0.012, 0.15, 0.103, -0.36 + i * 0.0343, 0, 0, 0, 0);
  // Cups warming, in a gallery of brass rail
  for (const s of [-1, 1]) k.rod('metal', G.brass, [s * 0.2, 0.575, -0.39], [s * 0.2, 0.575, 0.39], 0.005, 6);
  for (const s of [-1, 1]) k.rod('metal', G.brass, [-0.2, 0.575, s * 0.39], [0.2, 0.575, s * 0.39], 0.005, 6);
  for (const sx of [-1, 1]) for (const z of [-0.39, 0, 0.39]) k.rod('metal', G.brass, [sx * 0.2, 0.525, z], [sx * 0.2, 0.575, z], 0.004, 5);
  for (let x = 0; x < 4; x++) for (let z = 0; z < 7; z++) if ((x * 5 + z * 3) % 7 !== 1) {
    cup(k, -0.13 + x * 0.088, 0.526, -0.32 + z * 0.104, (x + z) % 5 ? 0xf6f3ea : 0x2f6a6c, 0.034);
    if ((x + z) % 3 === 0) cup(k, -0.13 + x * 0.088, 0.56, -0.32 + z * 0.104, 0xf6f3ea, 0.034);
  }
}
/** A grinder: hopper of beans, the doser, a fork to rest the handle on. Front at +X. */
export function grinder(k: GK, colour = G.black): void {
  k.box('satin', colour, 0.19, 0.04, 0.18, 0.01, 0.02, 0, 0, 0, 0, 0.01);
  k.turn('satin', colour, [[0.075, 0.04], [0.07, 0.06], [0.07, 0.27], [0.055, 0.31], [0.05, 0.33]], -0.02, 0, 0, 18);
  k.turn('metal', G.steel, [[0.052, 0.33], [0.06, 0.335], [0.06, 0.355], [0.05, 0.36]], -0.02, 0, 0, 18);
  k.turn('glass', 0, [[0.05, 0.36], [0.092, 0.45], [0.096, 0.57], [0.092, 0.575]], -0.02, 0, 0, 18);
  k.turn('matte', 0x3a2212, [[0, 0.362], [0.048, 0.362], [0.086, 0.45], [0.088, 0.51], [0.05, 0.525], [0, 0.52]], -0.02, 0, 0, 14);
  k.turn('satin', G.black, [[0, 0.59], [0.06, 0.59], [0.098, 0.58], [0.098, 0.572], [0, 0.572]], -0.02, 0, 0, 18);
  k.box('satin', G.black, 0.05, 0.05, 0.05, 0.06, 0.25, 0, 0, 0, 0, 0.012);
  k.rod('metal', G.steel, [0.08, 0.23, 0], [0.085, 0.19, 0], 0.014, 10, 0.009);
  for (const s of [-1, 1]) k.rod('metal', G.steel, [0.05, 0.15, s * 0.034], [0.13, 0.15, s * 0.026], 0.005, 6);
  k.add('glow', 0x60d0ff, new THREE.PlaneGeometry(0.03, 0.014), 0.0862, 0.265, 0, 0, HP);
  for (let i = 0; i < 9; i++) k.ball('matte', 0x3a2212, 0.005, 0.09 + ((i * 37) % 9) * 0.008, 0.004, -0.06 + ((i * 53) % 13) * 0.01, 1.3, 0.7, 1, 5);
}
/** A pastry case, along Z, 1.4 long, its front (at +X) shot out: two glass shelves of what was for breakfast. */
export function pastryCase(k: GK): void {
  const r = dice(41);
  k.box('satin', G.walnut, 0.66, 0.07, 1.42, 0, 0.035, 0, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) {
    k.box('metal', G.brass, 0.02, 0.46, 0.02, -0.31, 0.3, s * 0.69, 0, 0, 0, 0.003);
    k.box('metal', G.brass, 0.02, 0.46, 0.02, 0.31, 0.3, s * 0.69, 0, 0, 0, 0.003);
    k.box('metal', G.brass, 0.62, 0.02, 0.02, 0, 0.53, s * 0.69, 0, 0, 0, 0.003);
    k.box('metal', G.brass, 0.02, 0.02, 1.38, s * 0.31, 0.53, 0, 0, 0, 0, 0.003);
    k.box('glass', 0, 0.6, 0.44, 0.006, 0, 0.3, s * 0.69, 0, 0, 0, 0);
  }
  k.box('glass', 0, 0.62, 0.006, 1.38, 0, 0.545, 0, 0, 0, 0, 0);
  k.box('glass', 0, 0.42, 0.006, 1.36, -0.08, 0.31, 0, 0, 0, 0, 0);
  k.box('glow', G.warm, 0.02, 0.012, 1.3, 0.28, 0.516, 0, 0, 0, 0, 0);
  // Teeth of glass left round the front of it
  for (let i = 0; i < 15; i++) {
    const g = new THREE.CircleGeometry(0.045 + r() * 0.07, 3);
    k.add('glass', 0, g, 0.312, i % 2 ? 0.505 - r() * 0.03 : 0.1 + r() * 0.03, -0.66 + i * 0.094, 0, HP, r() * 6);
  }
  const croissant = (x: number, y: number, z: number, a: number): void => {
    k.in(x, y, z, 0, a, 0, () => {
      for (let i = -2; i <= 2; i++) k.ball('satin', shade(0xc07a34, 1 - Math.abs(i) * 0.1), 0.026 - Math.abs(i) * 0.005, i * 0.021, 0.022 - Math.abs(i) * 0.003, Math.abs(i) ** 1.6 * 0.009, 0.62, 0.95, 1.15, 9);
    });
  };
  for (let i = 0; i < 6; i++) croissant(-0.12 + (i % 2) * 0.1, 0.082, -0.56 + i * 0.085, 0.5 + r() * 0.5);
  for (let i = 0; i < 5; i++) {
    // Muffins, in their papers
    k.turn('matte', 0xe8ddc4, [[0.021, 0], [0.03, 0.036], [0.029, 0.037]], -0.1, 0.074, 0.08 + i * 0.085, 11);
    k.ball('matte', 0x7a4a24, 0.034, -0.1, 0.114, 0.08 + i * 0.085, 1, 0.62, 1, 10);
  }
  for (let i = 0; i < 7; i++) {
    // Samosas on the top shelf
    k.add('satin', 0xc88a3a, new THREE.TetrahedronGeometry(0.046, 0), -0.14 + (i % 2) * 0.11, 0.334, -0.5 + i * 0.07, 0.6, r() * 6, 0.62);
  }
  k.turn('satin', 0xf2e6c8, [[0, 0], [0.12, 0], [0.13, 0.01], [0, 0.012]], -0.08, 0.316, 0.4, 24);
  k.add('matte', 0x8a4a5a, new THREE.CylinderGeometry(0.1, 0.1, 0.075, 24, 1, false, 0.7, 5.0), -0.08, 0.366, 0.4);
  k.add('matte', 0xf6e8dc, new THREE.CylinderGeometry(0.103, 0.103, 0.014, 24, 1, false, 0.7, 5.0), -0.08, 0.41, 0.4);
  for (let i = 0; i < 5; i++) k.box('satin', 0x1c1d1f, 0.004, 0.034, 0.05, 0.13, 0.095, -0.5 + i * 0.24, 0, 0, 0.2, 0);
}
/** The till: a touch screen on its foot, the drawer, a card machine, the tips. Its screen to −X. */
export function till(k: GK): void {
  k.box('satin', G.black, 0.36, 0.09, 0.36, 0, 0.045, 0, 0, 0, 0, 0.008);
  k.box('metal', G.steel, 0.12, 0.012, 0.16, 0, 0.096, 0, 0, 0, 0, 0.004);
  k.rod('satin', G.black, [0.02, 0.1, 0], [0.0, 0.24, 0], 0.02, 10);
  k.in(0, 0.3, 0, 0, -HP, 0, () => {
    k.in(0, 0, 0, -0.35, 0, 0, () => {
      k.box('satin', G.black, 0.35, 0.25, 0.024, 0, 0, 0, 0, 0, 0, 0.007);
      k.print('till', 0.32, 0.22, 0, 0, 0.0126, 0, 0, 0, true);
      k.box('satin', 0x2c3036, 0.35, 0.25, 0.004, 0, 0, -0.0135, 0, 0, 0, 0);
      k.print('grind', 0.12, 0.12, 0, 0, -0.0158, 0, Math.PI);
    });
  });
  k.box('satin', G.dark, 0.13, 0.035, 0.075, 0.24, 0.02, 0.26, 0, 0.5, 0.1, 0.008);
  k.add('glow', 0x9adfff, new THREE.PlaneGeometry(0.045, 0.05), 0.262, 0.0395, 0.272, -HP, 0, 0.5);
  k.turn('glass', 0, [[0, 0], [0.045, 0], [0.05, 0.01], [0.05, 0.11], [0.044, 0.12]], 0.2, 0, -0.27, 14);
  for (let i = 0; i < 10; i++) k.cyl('metal', i % 3 ? G.brass : G.steel, 0.012, 0.012, 0.003, 0.2 + Math.cos(i * 2.4) * 0.02, 0.008 + i * 0.0042, -0.27 + Math.sin(i * 2.4) * 0.02, 0.2, 0, i, 9);
}
/** The wall behind the counter, along X: tiles, two oak shelves on brass, and all that's kept on them. `w` long, its foot at the counter's top. */
export function backBar(k: GK, w: number): void {
  const n = Math.round(w / 0.9);
  for (let i = 0; i < n; i++) k.print('tiles', w / n, 0.92, -w / 2 + (i + 0.5) * (w / n), 0.46, 0.004);
  board(k, 'oak', w + 0.04, 0.04, 0.03, 0, 0.94, 0.015, { across: true });
  const r = dice(15);
  const syrup = [0xc86a1a, 0x5a2a12, 0xd8b04a, 0x8a1f2a, 0x3a7a3a, 0xe8d8b0];
  for (const [y, row] of [[0.42, 0], [0.8, 1]] as [number, number][]) {
    const len = w - 0.5;
    k.in(0, y, 0.12, 0, 0, 0, () => board(k, 'oak', len, 0.034, 0.22, 0, 0, 0, { across: true }));
    for (let x = -len / 2 + 0.2; x <= len / 2 - 0.1; x += (len - 0.4) / 5) {
      k.hose('metal', G.brass, [[x, y - 0.17, 0.006], [x, y - 0.06, 0.03], [x, y - 0.02, 0.12], [x, y - 0.018, 0.21]], 0.008, 12, 6);
      k.box('metal', G.brass, 0.03, 0.2, 0.006, x, y - 0.1, 0.005, 0, 0, 0, 0);
    }
    let x = -len / 2 + 0.1;
    while (x < len / 2 - 0.12) {
      const top = y + 0.017;
      const kind = r();
      if (kind < 0.34) {
        // Syrups, their pumps up
        for (let i = 0; i < 3; i++) {
          const c = syrup[Math.floor(r() * 6)];
          k.turn('satin', c, [[0, 0], [0.032, 0], [0.034, 0.008], [0.034, 0.15], [0.026, 0.18], [0.013, 0.2], [0.012, 0.23]], x + i * 0.08, top, 0.1, 12);
          k.wrap('memoC', 0.0346, 0.07, 1.8, x + i * 0.08, top + 0.08, 0.1);
          k.cyl('satin', G.black, 0.013, 0.015, 0.03, x + i * 0.08, top + 0.24, 0.1, 0, 0, 0, 9);
          k.hose('satin', G.black, [[x + i * 0.08, top + 0.25, 0.1], [x + i * 0.08, top + 0.275, 0.1], [x + i * 0.08, top + 0.272, 0.14]], 0.005, 6, 5);
        }
        x += 0.28;
      } else if (kind < 0.62) {
        // Cups in stacks
        for (let i = 0; i < 3; i++) for (let j = 0; j < 2 + Math.floor(r() * 3); j++) cup(k, x + i * 0.095, top + j * 0.036, 0.11, row ? 0x2f6a6c : 0xf6f3ea, 0.04);
        x += 0.32;
      } else if (kind < 0.85) {
        // Jars: beans, sugar, tea, under steel lids
        for (let i = 0; i < 2; i++) {
          const c = [0x3a2212, 0xf4eee0, 0x6a5a2a, 0xb87a3a][Math.floor(r() * 4)];
          k.turn('glass', 0, [[0.055, 0], [0.058, 0.008], [0.058, 0.17], [0.05, 0.18]], x + 0.03 + i * 0.14, top, 0.1, 14);
          k.cyl('matte', c, 0.053, 0.053, 0.08 + r() * 0.06, x + 0.03 + i * 0.14, top + 0.065, 0.1, 0, 0, 0, 14);
          k.turn('metal', G.steel, [[0.056, 0], [0.056, 0.018], [0.02, 0.028], [0.012, 0.04], [0, 0.042]], x + 0.03 + i * 0.14, top + 0.18, 0.1, 14);
        }
        x += 0.31;
      } else {
        // Something green in a pot, trailing down off the shelf
        k.turn('satin', 0xb8623a, [[0, 0], [0.045, 0], [0.06, 0.09], [0.066, 0.09], [0.066, 0.11], [0.056, 0.11], [0.05, 0.1]], x + 0.04, top, 0.11, 14);
        for (let i = 0; i < 26; i++) {
          const a = r() * Math.PI * 2;
          const d = 0.03 + r() * 0.1;
          const hang = r() < 0.5 ? r() * 0.3 : -0.02 - r() * 0.09;
          k.add('matte', [0x3f7034, 0x558a44, 0x2f5a28][i % 3], new THREE.CircleGeometry(0.024 + r() * 0.012, 5), x + 0.04 + Math.cos(a) * d, top + 0.1 - hang, 0.13 + Math.max(0, Math.sin(a)) * d, r() * 1.4 - 0.7, r() * 1.4 - 0.7, a, 1, 1.5, 1);
        }
        x += 0.22;
      }
      x += 0.04 + r() * 0.08;
    }
  }
}
/** The name in neon: tubes of light bent to the letters, on a black back. `w` across. */
export function neon(k: GK, word: string, size: number, colour: number, strokes: Record<string, P3[][]> = NEON): number {
  let x = 0;
  for (const ch of word) {
    const ls = strokes[ch];
    if (!ls) {
      x += size * 0.42;
      continue;
    }
    for (const l of ls) {
      const pts = l.map(([a, b, c]) => [x + a * size, b * size, 0.03 + c] as P3);
      k.hose('glow', colour, pts, size * 0.036, Math.max(6, l.length * 4), 6);
      for (const e of [pts[0], pts[pts.length - 1]]) k.cyl('satin', G.black, size * 0.042, size * 0.042, 0.03, e[0], e[1], 0.016, HP, 0, 0, 7);
    }
    x += size * (WIDE[ch] ?? 0.72);
  }
  return x;
}
const WIDE: Record<string, number> = { I: 0.3, i: 0.3 };
const NEON: Record<string, P3[][]> = {
  G: [[[0.52, 0.8, 0], [0.36, 1, 0], [0.12, 0.92, 0], [0.02, 0.5, 0], [0.12, 0.08, 0], [0.38, 0, 0], [0.54, 0.16, 0], [0.55, 0.44, 0], [0.34, 0.45, 0]]],
  R: [[[0.04, 0, 0], [0.04, 0.5, 0], [0.05, 0.96, 0], [0.32, 1, 0], [0.5, 0.78, 0], [0.34, 0.52, 0], [0.12, 0.5, 0]], [[0.26, 0.48, 0], [0.42, 0.22, 0], [0.54, 0, 0]]],
  I: [[[0.08, 0, 0], [0.08, 0.5, 0], [0.08, 1, 0]]],
  N: [[[0.04, 0, 0], [0.04, 0.5, 0], [0.06, 0.98, 0], [0.28, 0.5, 0], [0.5, 0.02, 0], [0.53, 0.5, 0], [0.53, 1, 0]]],
  D: [[[0.04, 0, 0], [0.04, 0.5, 0], [0.05, 0.98, 0], [0.34, 0.94, 0], [0.54, 0.6, 0], [0.5, 0.2, 0], [0.28, 0, 0], [0.04, 0, 0]]]
};
/** A round café table: a stone top edged in brass on a turned column and a dished foot. */
export function bistroTable(k: GK): void {
  k.turn('satin', G.marble, [[0, 0.722], [0.405, 0.722], [0.42, 0.732], [0.42, 0.75], [0.41, 0.758], [0, 0.758]], 0, 0, 0, 36);
  k.ring('metal', G.brass, 0.421, 0.0085, 0, 0.74, 0, HP, 0, 0, 40, 6);
  for (const [a, l, w] of [[0.3, 0.5, 0.008], [1.9, 0.34, 0.012], [2.5, 0.42, 0.005], [4.4, 0.3, 0.009]]) k.box('satin', 0xb2ada2, l, 0.0006, w, Math.cos(a) * 0.14, 0.7583, Math.sin(a) * 0.14, 0, a, 0, 0);
  k.turn('metal', G.dark, [[0.15, 0.722], [0.14, 0.7], [0.05, 0.69], [0.034, 0.66], [0.032, 0.4], [0.045, 0.34], [0.036, 0.28], [0.036, 0.1], [0.07, 0.06], [0.2, 0.03], [0.245, 0.018], [0.25, 0]], 0, 0, 0, 24);
  k.ring('metal', G.brass, 0.041, 0.006, 0, 0.36, 0, HP, 0, 0, 16, 5);
  for (let i = 0; i < 4; i++) k.cyl('satin', G.rubber, 0.018, 0.018, 0.012, Math.cos(i * HP + 0.4) * 0.215, 0.004, Math.sin(i * HP + 0.4) * 0.215, 0, 0, 0, 8);
}
/**
 * A bentwood chair: a caned seat in its hoop, legs steamed and splayed with a
 * ring to tie them, two hoops one inside the other for a back.
 * Seat at 0.45, its back towards −z.
 */
export function bistroChair(k: GK, wood = 0x7a4e2c): void {
  k.ring('satin', wood, 0.2, 0.018, 0, 0.45, 0, HP, 0, 0, 28, 7);
  k.cyl('matte', 0xd2b078, 0.19, 0.19, 0.008, 0, 0.455, 0, 0, 0, 0, 24);
  for (let i = -4; i <= 4; i++) {
    const l = Math.sqrt(Math.max(0.0001, 0.19 ** 2 - (i * 0.038) ** 2)) * 2;
    k.box('matte', 0xb48e54, l, 0.0016, 0.005, 0, 0.4595, i * 0.038, 0, 0, 0, 0);
    k.box('matte', 0xbc965c, 0.005, 0.0016, l, i * 0.038, 0.46, 0, 0, 0, 0, 0);
  }
  for (const s of [-1, 1]) {
    k.hose('satin', wood, [[s * 0.15, 0.44, 0.13], [s * 0.16, 0.25, 0.16], [s * 0.19, 0, 0.2]], 0.0145, 8, 7);
    k.cyl('satin', G.rubber, 0.013, 0.013, 0.008, s * 0.19, 0.004, 0.2, 0, 0, 0, 7);
  }
  // The back legs go up into the outer hoop in one piece
  k.hose('satin', wood, [[-0.2, 0, -0.24], [-0.165, 0.25, -0.18], [-0.165, 0.46, -0.17], [-0.185, 0.68, -0.21], [-0.14, 0.86, -0.245], [0, 0.925, -0.255], [0.14, 0.86, -0.245], [0.185, 0.68, -0.21], [0.165, 0.46, -0.17], [0.165, 0.25, -0.18], [0.2, 0, -0.24]], 0.0155, 44, 7);
  k.hose('satin', wood, [[-0.1, 0.46, -0.165], [-0.115, 0.64, -0.2], [-0.08, 0.79, -0.23], [0, 0.835, -0.238], [0.08, 0.79, -0.23], [0.115, 0.64, -0.2], [0.1, 0.46, -0.165]], 0.0105, 26, 6);
  k.ring('satin', wood, 0.155, 0.009, 0, 0.24, 0, HP, 0, 0, 24, 6);
}
/** What's on a table: the napkins, sugar, a menu stood in its block, and maybe somebody's breakfast. */
export function tableSetting(k: GK, seed: number): void {
  const r = dice(seed);
  k.in(-0.04, 0.759, -0.1, 0, r() * 3, 0, () => {
    k.box('metal', G.steel, 0.13, 0.085, 0.07, 0, 0.0425, 0, 0, 0, 0, 0.008);
    k.box('matte', 0xf6f3ea, 0.11, 0.03, 0.044, 0, 0.088, 0, 0, 0, 0, 0);
    k.turn('glass', 0, [[0.026, 0], [0.03, 0.006], [0.03, 0.075], [0.024, 0.085]], 0.13, 0, 0, 10);
    k.cyl('matte', 0xf4efe2, 0.026, 0.026, 0.05, 0.13, 0.027, 0, 0, 0, 0, 10);
    k.turn('metal', G.steel, [[0.027, 0.085], [0.024, 0.1], [0.008, 0.106], [0.006, 0.12]], 0.13, 0, 0, 10);
    k.box('satin', G.walnut, 0.09, 0.022, 0.035, -0.13, 0.011, 0.02, 0, 0, 0, 0.004);
    k.print('special', 0.08, 0.107, -0.13, 0.072, 0.0215, -0.1);
    k.print('special', 0.08, 0.107, -0.13, 0.072, 0.0195, 0.1, Math.PI);
  });
  if (r() < 0.75) {
    const x = 0.17;
    const z = 0.12;
    k.turn('satin', 0xf6f3ea, [[0, 0], [0.04, 0], [0.072, 0.009], [0.07, 0.011], [0.04, 0.004], [0, 0.004]], x, 0.758, z, 18);
    cup(k, x, 0.763, z, 0xf6f3ea, 0.037, true);
    k.rod('metal', G.steel, [x + 0.03, 0.768, z + 0.05], [x - 0.05, 0.768, z + 0.04], 0.0022, 5);
  }
  if (r() < 0.55) {
    k.turn('satin', 0x3a7a7a, [[0, 0], [0.06, 0], [0.095, 0.012], [0.092, 0.014], [0.06, 0.005], [0, 0.005]], -0.2, 0.758, 0.12, 20);
    k.box('matte', 0xc88a48, 0.09, 0.03, 0.05, -0.2, 0.778, 0.12, 0, 0.5, 0, 0.012);
    k.ball('matte', 0xa86a30, 0.012, -0.15, 0.768, 0.16, 1.2, 0.6, 1, 5);
  }
  if (r() < 0.4) {
    k.box('satin', G.black, 0.075, 0.009, 0.155, 0.0, 0.7625, 0.24, 0, 0.8, 0, 0.003);
    k.add('glow', 0x34506a, new THREE.PlaneGeometry(0.066, 0.138), 0.0, 0.7674, 0.24, -HP, 0, 0.8);
  }
}
/** A bar stool: a buttoned seat on a post, a ring for the feet. */
export function barStool(k: GK): void {
  k.turn('satin', 0x5c2a20, [[0, 0.8], [0.1, 0.805], [0.165, 0.795], [0.185, 0.77], [0.18, 0.745], [0, 0.742]], 0, 0, 0, 24);
  k.ball('satin', 0x40190f, 0.011, 0, 0.803, 0, 1, 0.5, 1, 8);
  k.ring('metal', G.brass, 0.184, 0.006, 0, 0.748, 0, HP, 0, 0, 26, 5);
  k.cyl('metal', G.steel, 0.024, 0.03, 0.7, 0, 0.39, 0, 0, 0, 0, 12);
  k.cyl('metal', G.gun, 0.06, 0.04, 0.03, 0, 0.73, 0, 0, 0, 0, 14);
  k.ring('metal', G.steel, 0.16, 0.0105, 0, 0.3, 0, HP, 0, 0, 26, 6);
  for (let i = 0; i < 3; i++) k.rod('metal', G.steel, [0.025, 0.3, 0].map((v, j) => (j === 0 ? Math.cos(i * 2.1) * 0.02 : j === 2 ? Math.sin(i * 2.1) * 0.02 : v)) as P3, [Math.cos(i * 2.1) * 0.16, 0.3, Math.sin(i * 2.1) * 0.16], 0.006, 6);
  k.turn('metal', G.steel, [[0, 0.03], [0.05, 0.045], [0.18, 0.02], [0.2, 0.008], [0.2, 0]], 0, 0, 0, 24);
}
/** The café's fridge, its glass front at +X: lit, five shelves of cans and bottles all faced up. */
export function drinksFridge(k: GK): void {
  const c = 0x1c2026;
  k.box('satin', c, 0.05, 1.98, 0.86, -0.36, 1.0, 0, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) k.box('satin', c, 0.74, 1.98, 0.045, 0, 1.0, s * 0.41, 0, 0, 0, 0.008);
  k.box('satin', c, 0.74, 0.07, 0.8, 0, 0.055, 0, 0, 0, 0, 0);
  k.box('satin', c, 0.76, 0.24, 0.86, 0.0, 1.98, 0, 0, 0, 0, 0.012);
  k.print('deadbull', 0.8, 0.2, 0.3812, 1.98, 0, 0, HP, 0, true);
  k.box('glow', 0xbfe2ff, 0.004, 1.72, 0.76, -0.33, 0.98, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('glow', 0xeaf6ff, 0.016, 1.66, 0.016, 0.3, 0.98, s * 0.375, 0, 0, 0, 0);
  const faces: GPrint[] = ['canA', 'canA', 'canB', 'canC', 'canE', 'canD'];
  const cols = [0x1d3f8a, 0x1d3f8a, 0xc8281e, 0xf08a1c, 0x2e7a3c, 0xbfe0ea];
  for (let s = 0; s < 5; s++) {
    const y = 0.14 + s * 0.335;
    k.box('metal', G.steel, 0.56, 0.008, 0.76, 0.0, y, 0, 0, 0, 0, 0);
    k.box('satin', G.white, 0.008, 0.035, 0.76, 0.285, y + 0.002, 0, 0, 0, 0, 0);
    for (let i = 0; i < 5; i++) k.box('satin', [0xe8c23a, 0xffffff][i % 2], 0.001, 0.024, 0.05, 0.2895, y + 0.002, -0.3 + i * 0.15, 0, 0, 0, 0);
    const tall = s === 0 || s === 3;
    for (let i = 0; i < 9; i++) {
      const j = (i + s * 2) % 6;
      const z = -0.324 + i * 0.081;
      if ((s * 9 + i) % 17 === 5) continue;
      if (tall) {
        k.turn('satin', cols[j], [[0, 0], [0.028, 0], [0.031, 0.008], [0.031, 0.14], [0.022, 0.185], [0.012, 0.205], [0.012, 0.225]], 0.23, y + 0.005, z, 10);
        k.cyl('satin', 0xe8e8e4, 0.0135, 0.0135, 0.018, 0.23, y + 0.236, z, 0, 0, 0, 8);
      } else {
        k.turn('metal', cols[j], [[0, 0], [0.024, 0], [0.031, 0.01], [0.031, 0.118], [0.025, 0.13], [0, 0.128]], 0.23, y + 0.005, z, 10);
        if (s < 4) k.turn('metal', cols[j], [[0.024, 0], [0.031, 0.01], [0.031, 0.118], [0.025, 0.13], [0, 0.128]], 0.15, y + 0.005, z, 8);
      }
      k.wrap(faces[j], 0.0315, 0.082, 1.7, 0.23, y + 0.075, z, HP);
    }
  }
  k.box('glass', 0, 0.008, 1.74, 0.78, 0.355, 0.98, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) {
    k.box('metal', G.gun, 0.03, 1.78, 0.03, 0.36, 0.98, s * 0.4, 0, 0, 0, 0.004);
    k.box('metal', G.gun, 0.03, 0.03, 0.82, 0.36, 0.98 + s * 0.88, 0, 0, 0, 0, 0.004);
  }
  k.rod('metal', G.steel, [0.41, 0.7, 0.36], [0.41, 1.3, 0.36], 0.011, 9);
  for (const y of [0.7, 1.3]) k.rod('metal', G.steel, [0.37, y, 0.36], [0.41, y, 0.36], 0.009, 7);
  for (let i = 0; i < 4; i++) k.box('satin', G.black, 0.004, 0.006, 0.6, 0.3715, 0.036 + i * 0.013, 0, 0, 0, 0, 0);
}
/** The board out front, a shade askew: two leaves hinged at the top, chalked both sides, a chain between. */
export function aBoard(k: GK): void {
  for (const s of [-1, 1]) k.in(0, 0, s * 0.17, -s * 0.19, 0, 0, () => {
    const f = s > 0 ? 0 : Math.PI;
    for (const e of [-1, 1]) {
      board(k, 'oak', 0.05, 1.0, 0.026, e * 0.29, 0.5, 0, { both: true });
      k.box('satin', G.oak, 0.6, 0.055, 0.026, 0, 0.5 + e * 0.38 + 0.08, 0, 0, 0, 0, 0.004);
    }
    k.box('matte', 0x1b1c1d, 0.54, 0.74, 0.014, 0, 0.58, 0, 0, 0, 0, 0);
    k.print('special', 0.53, 0.72, 0, 0.58, s * 0.0076, 0, f);
  });
  for (const s of [-1, 1]) {
    k.cyl('metal', G.brass, 0.009, 0.009, 0.07, s * 0.24, 0.985, 0, 0, 0, HP, 8);
    k.hose('metal', G.steel, [[s * 0.29, 0.34, 0.11], [s * 0.29, 0.28, 0], [s * 0.29, 0.34, -0.11]], 0.0035, 12, 5);
  }
}

// ------------------------------------------------------------- reception

/** The reception island, along X: `len` × 0.7, 1.1 high, its public side at +Z, everything on and behind it. */
export function receptionDesk(k: GK, len: number): void {
  const z = 0.35;
  k.slab('satin', 0x3a2a20, len, 1.02, 0.56, 0, 0.55, 0.02, 0.6);
  // Fluted front, lit from behind the lip; the mark let into the middle of it
  const n = Math.round(len / 0.09);
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (i + 0.5) * (len / n);
    if (Math.abs(x) < 0.75) continue;
    k.cyl('satin', shade(G.marble, 0.92 + ((i * 7) % 5) * 0.03), 0.042, 0.042, 0.84, x, 0.53, z - 0.03, 0, 0, 0, 8, true);
  }
  k.box('satin', G.navy, 1.5, 0.86, 0.05, 0, 0.53, z - 0.02, 0, 0, 0, 0.01);
  k.print('wordmark', 1.3, 0.244, 0, 0.56, z + 0.0058);
  for (const s of [-1, 1]) k.box('metal', G.brass, 0.012, 0.86, 0.056, s * 0.756, 0.53, z - 0.02, 0, 0, 0, 0);
  k.box('glow', 0xffe2b0, len - 0.06, 0.014, 0.014, 0, 1.015, z + 0.02, 0, 0, 0, 0);
  k.box('metal', G.brass, len, 0.07, 0.012, 0, 0.06, z - 0.02, 0, 0, 0, 0);
  k.box('satin', G.black, len - 0.04, 0.09, 0.5, 0, 0.045, 0, 0, 0, 0, 0);
  // The ends, booked in walnut; the stone on top, its edge eased; the shelf behind at sitting height
  for (const s of [-1, 1]) k.in(s * (len / 2 + 0.012), 0.55, 0, 0, s * HP, 0, () => board(k, 'walnut', 0.68, 1.06, 0.03, 0, 0, 0));
  k.box('satin', G.slate, len + 0.2, 0.05, 0.42, 0, 1.125, 0.19, 0, 0, 0, 0.014);
  board(k, 'walnut', len - 0.1, 0.03, 0.62, 0, 0.76, -0.3, { across: true, top: true });
  for (let i = 0; i < 4; i++) {
    const x = -len / 2 + 0.75 + i * ((len - 1.5) / 3);
    k.box('satin', 0x2a1e17, 0.44, 0.62, 0.5, x + 0.45, 0.4, -0.3, 0, 0, 0, 0.006);
    for (let d = 0; d < 3; d++) {
      k.box('satin', 0x3c2b20, 0.41, 0.18, 0.012, x + 0.45, 0.2 + d * 0.2, -0.556, 0, 0, 0, 0.004);
      k.box('metal', G.steel, 0.12, 0.01, 0.018, x + 0.45, 0.25 + d * 0.2, -0.568, 0, 0, 0, 0.003);
    }
  }
}
/** A receptionist's place: two screens on an arm, keyboard, mouse, phone off its hook, the badge printer. Seen from behind the desk at −Z. */
export function receptionPost(k: GK, a: GPrint, b: GPrint): void {
  k.in(0, 0, 0, 0, Math.PI, 0, () => {
    [a, b].forEach((p, i) => k.in((i - 0.5) * 0.6, 0.3, -0.12, -0.05, (0.5 - i) * 0.4, 0, () => {
      k.box('satin', G.black, 0.56, 0.35, 0.022, 0, 0, 0, 0, 0, 0, 0.006);
      k.print(p, 0.53, 0.32, 0, 0.004, 0.0116, 0, 0, 0, true);
      k.box('satin', 0x24282d, 0.2, 0.14, 0.02, 0, 0, -0.02, 0, 0, 0, 0.006);
    }));
    k.rod('metal', G.steel, [0, 0, -0.17], [0, 0.32, -0.17], 0.018, 12);
    k.rod('metal', G.steel, [-0.3, 0.29, -0.16], [0.3, 0.29, -0.16], 0.013, 9);
    k.cyl('metal', G.steel, 0.08, 0.085, 0.014, 0, 0.007, -0.17, 0, 0, 0, 20);
    k.box('satin', 0x24282d, 0.43, 0.016, 0.14, -0.02, 0.012, 0.13, 0.05, 0, 0, 0.005);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 14; c++) k.box('satin', 0x3c4248, 0.024, 0.007, 0.024, -0.215 + c * 0.03, 0.023 - r * 0.0014, 0.09 + r * 0.03, 0, 0, 0, 0);
    k.ball('satin', 0x24282d, 0.034, 0.27, 0.008, 0.14, 0.85, 0.5, 1.4, 10);
    k.in(-0.45, 0, 0.1, 0, 0.35, 0, () => {
      k.box('satin', 0x1b1e22, 0.2, 0.035, 0.2, 0, 0.026, 0, 0.18, 0, 0, 0.008);
      for (let i = 0; i < 12; i++) k.box('satin', 0xd0d4d8, 0.016, 0.006, 0.014, 0.01 + (i % 3) * 0.024, 0.048 - Math.floor(i / 3) * 0.004, -0.02 + Math.floor(i / 3) * 0.024, 0.18, 0, 0, 0);
      k.add('glow', 0x9adf9a, new THREE.PlaneGeometry(0.07, 0.03), 0.035, 0.0555, -0.055, -HP + 0.18);
      // Off the hook, hanging by its cord over the edge
      k.hose('satin', 0x1b1e22, [[-0.07, 0.03, 0.09], [-0.09, 0.0, 0.17], [-0.05, -0.1, 0.24], [-0.09, -0.2, 0.25], [-0.06, -0.3, 0.25]], 0.004, 26, 5);
      k.hose('satin', 0x1b1e22, [[-0.06, -0.3, 0.27], [-0.07, -0.33, 0.24], [-0.07, -0.42, 0.24], [-0.06, -0.46, 0.27]], 0.017, 14, 8);
    });
  });
}
/** On the stone: the visitors' book, its pen, a bell, badges, flowers. The public side at +Z. */
export function receptionTop(k: GK): void {
  k.in(-1.5, 0, 0.03, 0, 0.15, 0, () => {
    k.box('satin', 0x7a1f1f, 0.46, 0.012, 0.32, 0, 0.006, 0, 0, 0, 0, 0.003);
    for (const s of [-1, 1]) {
      k.box('matte', G.paper, 0.21, 0.014, 0.29, s * 0.108, 0.018, 0, 0, 0, s * 0.05, 0.004);
      k.print('rota', 0.18, 0.25, s * 0.108, 0.0262, 0, -HP, s * 0.05, 0);
    }
    k.rod('metal', G.brass, [0.1, 0.034, 0.02], [0.2, 0.036, -0.08], 0.004, 7);
    k.hose('metal', G.steel, [[0.2, 0.036, -0.08], [0.27, 0.01, -0.1], [0.32, 0.004, -0.04], [0.36, 0.004, -0.1]], 0.002, 16, 4);
  });
  k.turn('metal', G.brass, [[0.052, 0], [0.054, 0.008], [0.05, 0.014], [0.046, 0.03], [0.028, 0.046], [0, 0.05]], -0.35, 0, 0.12, 18);
  k.cyl('metal', G.steel, 0.006, 0.006, 0.02, -0.35, 0.058, 0.12, 0, 0, 0, 8);
  k.in(0.7, 0, 0.02, 0, -0.1, 0, () => {
    k.box('satin', G.black, 0.42, 0.04, 0.24, 0, 0.02, 0, 0, 0, 0, 0.008);
    for (let i = 0; i < 6; i++) {
      const x = -0.165 + i * 0.066;
      k.print('badge', 0.052, 0.072, x, 0.045 + (i % 2) * 0.002, 0.03, -HP + 0.1, 0, (i - 2) * 0.05);
      k.hose('matte', [0xc0392b, 0x2a6fb8, 0x2e8b57][i % 3], [[x, 0.045, 0], [x - 0.02, 0.05, -0.05], [x + 0.02, 0.05, -0.09], [x + 0.03, 0.05, 0]], 0.0035, 12, 4);
    }
  });
  // Lilies in a tall vase, one stem snapped over
  k.in(2.0, 0, -0.02, 0, 0, 0, () => {
    const r = dice(9);
    k.turn('glass', 0, [[0, 0], [0.05, 0], [0.056, 0.01], [0.045, 0.12], [0.06, 0.28], [0.07, 0.3]], 0, 0, 0, 18);
    k.cyl('fluid', 0xa8d0c8, 0.046, 0.048, 0.13, 0, 0.075, 0, 0, 0, 0, 14);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + r();
      const lean = i === 0 ? 0.3 : 0.08 + r() * 0.1;
      const top: P3 = [Math.cos(a) * lean, i === 0 ? 0.3 : 0.5 + r() * 0.14, Math.sin(a) * lean];
      k.hose('matte', 0x4a7a3c, [[-Math.cos(a) * 0.02, 0.02, -Math.sin(a) * 0.02], [Math.cos(a) * 0.045, 0.3, Math.sin(a) * 0.045], top], 0.0035, 10, 5);
      for (let p = 0; p < 6; p++) {
        const b = (p / 6) * Math.PI * 2;
        k.add('matte', p % 2 ? 0xfff6ec : 0xf4c8d4, new THREE.SphereGeometry(0.03, 6, 5), top[0] + Math.cos(b) * 0.03, top[1] + 0.012, top[2] + Math.sin(b) * 0.03, 0, -b, 0.7, 1.3, 0.16, 0.5);
      }
      k.cyl('matte', 0xe8a020, 0.003, 0.003, 0.03, top[0], top[1] + 0.02, top[2], 0, 0, 0, 5);
      if (i % 2) k.add('matte', 0x3f7034, new THREE.CircleGeometry(0.03, 6), Math.cos(a) * 0.07, 0.38, Math.sin(a) * 0.07, 0.5, -a, 1.1, 0.7, 3, 1);
    }
  });
}
/** A stanchion: a weighted, domed foot, a polished post, the ring its ropes hook to. */
export function stanchion(k: GK): void {
  k.turn('metal', G.brass, [[0.17, 0], [0.172, 0.012], [0.15, 0.03], [0.06, 0.05], [0.032, 0.07], [0.028, 0.09], [0.026, 0.86], [0.034, 0.87], [0.034, 0.92], [0.026, 0.93], [0.02, 0.945]], 0, 0, 0, 22);
  k.ball('metal', G.brass, 0.043, 0, 0.975, 0, 1, 1, 1, 16);
  k.ring('metal', G.gun, 0.036, 0.005, 0, 0.895, 0, HP, 0, 0, 16, 5);
}
/** A rope from hook to hook, dropping `sag` between them. */
export function rope(k: GK, a: P3, b: P3, sag: number, colour = 0x7a1f2a): void {
  const pts: P3[] = [];
  for (let i = 0; i <= 8; i++) {
    const u = i / 8;
    pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u]);
  }
  k.hose('matte', colour, pts, 0.019, 26, 8);
  for (const e of [pts[0], pts[8]]) k.ball('metal', G.brass, 0.026, e[0], e[1], e[2], 1, 1, 1, 10);
}
/** The leaflet rack: five tiers of pockets on a bent steel back. */
export function leafletRack(k: GK): void {
  k.box('satin', 0xb8bcc2, 0.54, 1.42, 0.018, 0, 0.75, 0, 0, 0, 0, 0.004);
  k.box('metal', G.gun, 0.56, 0.03, 0.38, 0, 0.015, 0.1, 0, 0, 0, 0.008);
  k.box('satin', G.navy, 0.54, 0.14, 0.02, 0, 1.52, 0, 0, 0, 0, 0.004);
  k.print('wordmark', 0.46, 0.086, 0, 1.52, 0.0106);
  const p: GPrint[] = ['leafletA', 'leafletB', 'leafletC', 'leafletD'];
  for (let t = 0; t < 4; t++) for (let c = 0; c < 3; c++) {
    const x = (c - 1) * 0.172;
    const y = 0.28 + t * 0.32;
    if ((t * 3 + c) % 5 !== 3) for (let i = 0; i < 3; i++) k.print(p[(t + c) % 4], 0.14, 0.2, x + i * 0.002, y + 0.06 + i * 0.003, 0.016 + i * 0.006, -0.1, 0, (i - 1) * 0.015);
    k.box('glass', 0, 0.16, 0.13, 0.005, x, y, 0.05, -0.12, 0, 0, 0);
    k.box('glass', 0, 0.16, 0.005, 0.045, x, y - 0.066, 0.028, 0, 0, 0, 0);
  }
}

// ----------------------------------------------------------------- the lounge

/** A deep two-seater, 1.9 long, its front at +Z: rolled arms, loose cushions with their piping, turned feet, two scatter cushions. */
export function sofa(k: GK, colour: number, burnt = false): void {
  const c = colour;
  const cush = shade(c, 1.18);
  const pipe = shade(c, 0.6);
  k.add('matte', c, soft(1.72, 0.22, 0.84, 0.05), 0, 0.22, 0);
  k.add('matte', c, soft(1.86, 0.6, 0.2, 0.08), 0, 0.58, -0.34, -0.09);
  for (const s of [-1, 1]) {
    for (const z of [-0.33, 0.33]) k.turn('satin', G.walnut, [[0, 0], [0.018, 0], [0.028, 0.04], [0.03, 0.07], [0.034, 0.12]], s * 0.82, 0, z, 10);
    // The arm: a panel, the roll along its top, its pleated end and a button
    k.add('matte', c, soft(0.17, 0.42, 0.86, 0.05), s * 0.92, 0.34, 0.01);
    k.cyl('matte', c, 0.105, 0.105, 0.84, s * 0.95, 0.58, 0.01, HP, 0, 0, 18);
    for (const e of [-1, 1]) {
      k.cyl('matte', pipe, 0.108, 0.108, 0.01, s * 0.95, 0.58, 0.01 + e * 0.415, HP, 0, 0, 18);
      k.cyl('matte', cush, 0.092, 0.092, 0.014, s * 0.95, 0.58, 0.01 + e * 0.42, HP, 0, 0, 18);
    }
    for (let i = 0; i < 8; i++) k.box('matte', pipe, 0.003, 0.07, 0.004, s * 0.95 + Math.sin(i * 0.785) * 0.05, 0.58 + Math.cos(i * 0.785) * 0.05, 0.4375, 0, 0, -i * 0.785, 0);
    k.ball('matte', pipe, 0.014, s * 0.95, 0.58, 0.437, 1, 1, 0.6, 8);
    // Seat and back cushions, their piping
    k.add('matte', cush, soft(0.8, 0.19, 0.74, 0.07, 4), s * 0.405, 0.42, 0.06, 0, s * 0.015, 0);
    k.add('matte', cush, soft(0.8, 0.48, 0.2, 0.09, 4), s * 0.405, 0.7, -0.19, -0.2, 0, s * -0.02);
    for (const y of [0.36, 0.48]) k.hose('matte', pipe, [[s * 0.405 - 0.36, y, 0.424], [s * 0.405, y - 0.004, 0.434], [s * 0.405 + 0.36, y, 0.424]], 0.0055, 10, 5);
    for (const dx of [-0.17, 0.17]) k.ball('matte', pipe, 0.016, s * 0.405 + dx, 0.71, -0.082, 1, 1, 0.45, 8);
  }
  k.add('matte', 0xd8c8a0, soft(0.4, 0.38, 0.13, 0.06, 4), 0.66, 0.67, -0.02, -0.34, -0.5, 0.16);
  k.add('matte', 0xb8623a, soft(0.38, 0.36, 0.13, 0.06, 4), -0.64, 0.66, 0.0, -0.4, 0.5, -0.12);
  if (burnt) {
    // Where it's caught: black through to the springs
    const r = dice(77);
    for (let i = 0; i < 20; i++) k.add('matte', [0x0c0a09, 0x1a1310, 0x241812][i % 3], new THREE.IcosahedronGeometry(0.05 + r() * 0.08, 1), -0.35 + r() * 0.7, 0.5 + r() * 0.12, -0.2 + r() * 0.45, r() * 6, r() * 6, 0, 1.2, 0.4, 1.2);
    for (let i = 0; i < 5; i++) for (let t = 0; t < 4; t++) k.ring('metal', 0x4a3a30, 0.03, 0.0035, -0.25 + i * 0.12, 0.52 + t * 0.02, 0.05 + Math.sin(i) * 0.1, HP + 0.15, 0, 0, 12, 4);
  }
}
/** A low table: an oak frame, smoked glass let into it, a slatted shelf under. */
export function lowTable(k: GK, w = 1.2, d = 0.62): void {
  for (const s of [-1, 1]) {
    board(k, 'walnut', w, 0.05, 0.07, 0, 0.42, s * (d / 2 - 0.035), { across: true, top: true });
    k.in(s * (w / 2 - 0.035), 0.42, 0, 0, HP, 0, () => board(k, 'walnut', d - 0.14, 0.05, 0.07, 0, 0, 0, { across: true, top: true }));
    for (const e of [-1, 1]) k.box('satin', G.walnut, 0.055, 0.4, 0.055, s * (w / 2 - 0.05), 0.2, e * (d / 2 - 0.05), 0, 0, 0, 0.01);
  }
  k.box('satin', 0x2a3236, w - 0.13, 0.006, d - 0.13, 0, 0.424, 0, 0, 0, 0, 0);
  k.box('glass', 0, w - 0.13, 0.008, d - 0.13, 0, 0.434, 0, 0, 0, 0, 0);
  for (let i = 0; i < 6; i++) k.box('satin', shade(G.walnut, 1.15), w - 0.1, 0.014, 0.06, 0, 0.15, -d / 2 + 0.11 + i * ((d - 0.22) / 5), 0, 0, 0, 0.003);
}
/** A standing lamp: a weighted foot, a brass pole, a pleated shade. */
export function floorLamp(k: GK, live = true): void {
  k.turn('metal', G.brass, [[0.16, 0], [0.165, 0.01], [0.15, 0.024], [0.04, 0.036], [0.014, 0.06], [0.011, 0.1], [0.011, 1.42], [0.018, 1.44]], 0, 0, 0, 22);
  k.turn(live ? 'glow' : 'matte', live ? 0xffe2b4 : 0xe6dcc4, [[0.23, 1.36], [0.155, 1.7]], 0, 0, 0, 26);
  k.turn('matte', 0xf4ead4, [[0.152, 1.7], [0.227, 1.36]], 0, 0, 0, 26);
  for (const [r, y] of [[0.231, 1.36], [0.156, 1.7]]) k.ring('metal', G.brass, r, 0.005, 0, y, 0, HP, 0, 0, 26, 5);
  for (let i = 0; i < 3; i++) k.rod('metal', G.brass, [0, 1.62, 0], [Math.cos(i * 2.1) * 0.156, 1.7, Math.sin(i * 2.1) * 0.156], 0.003, 5);
  k.hose('metal', G.brass, [[0.06, 1.4, 0], [0.065, 1.3, 0], [0.062, 1.2, 0]], 0.0015, 6, 4);
  k.ball('metal', G.brass, 0.008, 0.062, 1.19, 0, 1, 1, 1, 7);
}
/** The wayfinder by the arcade: a monolith of brushed steel, a tall screen each side, light down its edges. */
export function totem(k: GK): void {
  k.box('satin', G.black, 0.72, 0.05, 0.44, 0, 0.025, 0, 0, 0, 0, 0.008);
  k.box('metal', 0x8e959b, 0.6, 1.9, 0.22, 0, 1.0, 0, 0, 0, 0, 0.026);
  k.box('satin', G.black, 0.62, 0.05, 0.24, 0, 1.96, 0, 0, 0, 0, 0.012);
  for (const s of [-1, 1]) {
    const f = s > 0 ? 0 : Math.PI;
    k.box('satin', G.black, 0.52, 1.02, 0.014, 0, 1.22, s * 0.112, 0, 0, 0, 0.004);
    k.print('kiosk', 0.47, 0.84, 0, 1.18, s * 0.1196, 0, f, 0, true);
    k.print('wordmark', 0.4, 0.075, 0, 1.79, s * 0.1115, 0, f);
    k.box('glow', 0xff3a24, 0.008, 1.8, 0.012, s * 0.301, 1.0, 0, 0, 0, 0, 0);
    k.box('satin', G.black, 0.3, 0.1, 0.012, 0, 0.4, s * 0.112, 0, 0, 0, 0.004);
    for (let i = 0; i < 6; i++) k.box('metal', G.gun, 0.26, 0.005, 0.006, 0, 0.365 + i * 0.014, s * 0.119, 0, 0, 0, 0);
    k.box('metal', G.steel, 0.12, 0.05, 0.02, 0.17, 0.62, s * 0.115, 0, 0, 0, 0.006);
  }
}

// -------------------------------------------------------------- the escalator

export interface EscalatorShape {
  /** Its rise, and how far along it goes doing it. */
  rise: number;
  run: number;
  /** Flat at either end of the slope. */
  flat: number;
  width: number;
}
/** How long the steps' way is, from the flat at the foot to the flat at the top. */
export const escalatorLength = (e: EscalatorShape): number => e.flat * 2 + Math.hypot(e.run, e.rise);
const ways = new Map<EscalatorShape, [number, number][]>();
/** The way the steps go: at `s` metres along from the foot, how far along and how high (flat, bending up, the slope, bending flat). */
export function escalatorAt(e: EscalatorShape, s: number): [number, number] {
  const total = escalatorLength(e);
  const N = 240;
  let way = ways.get(e);
  if (!way) {
    const ang = Math.atan(e.rise / e.run);
    const b = 0.9; // each bend, eased over this much
    const ease = (u: number): number => {
      const v = Math.max(0, Math.min(1, u));
      return v * v * (3 - 2 * v);
    };
    way = [[0, 0]];
    let x = 0;
    let y = 0;
    for (let i = 0; i < N; i++) {
      const q = ((i + 0.5) * total) / N;
      const a = ang * Math.min(ease((q - e.flat + b / 2) / b), ease((total - e.flat + b / 2 - q) / b));
      x += (Math.cos(a) * total) / N;
      y += (Math.sin(a) * total) / N;
      way.push([x, y]);
    }
    const kx = (e.run + e.flat * 2) / x;
    const ky = e.rise / y;
    for (const p of way) {
      p[0] *= kx;
      p[1] *= ky;
    }
    ways.set(e, way);
  }
  const t = (Math.max(0, Math.min(total, s)) / total) * N;
  const i = Math.min(N - 1, Math.floor(t));
  const f = t - i;
  return [way[i][0] + (way[i + 1][0] - way[i][0]) * f, way[i][1] + (way[i + 1][1] - way[i][1]) * f];
}
/** Everything about an escalator that doesn't move, its foot at the origin, climbing toward −Z: truss sides, glass, the belts, comb plates, the newels. */
export function escalator(k: GK, e: EscalatorShape): void {
  const total = escalatorLength(e);
  const n = 40;
  const path: [number, number][] = [];
  for (let i = 0; i <= n; i++) path.push(escalatorAt(e, (total * i) / n));
  const hw = e.width / 2;
  // A ribbon between two heights over the path, facing ±X
  const side = (x: number, lo: number, hi: number, face: number): THREE.BufferGeometry => {
    const v: number[] = [];
    const q = (a: P3, b: P3, c: P3, d: P3): void => {
      if (face > 0) v.push(...a, ...b, ...c, ...a, ...c, ...d);
      else v.push(...a, ...c, ...b, ...a, ...d, ...c);
    };
    for (let i = 0; i < n; i++) {
      const [z0, y0] = path[i];
      const [z1, y1] = path[i + 1];
      const l0 = Math.max(0, y0 + lo);
      const l1 = Math.max(0, y1 + lo);
      q([x, l0, -z0], [x, l1, -z1], [x, y1 + hi, -z1], [x, y0 + hi, -z0]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return g;
  };
  for (const s of [-1, 1]) {
    const out = s * (hw + 0.2);
    const inn = s * (hw + 0.02);
    // The cladding outside, a light line under it, the skirt by the steps, the deck between
    k.add('metal', 0xa2a9af, side(out, -0.95, 0.16, s));
    k.add('glow', 0x9fd0ff, side(out + s * 0.002, -0.9, -0.87, s));
    k.add('metal', G.gun, side(inn, -0.2, 0.16, -s));
    k.add('glass', 0, side(s * (hw + 0.11), 0.18, 0.92, 1));
    const over: P3[] = path.map(([z, y]) => [s * (hw + 0.11), y + 0.17, -z] as P3);
    k.hose('metal', 0x8d949a, over, 0.05, n, 6);
    // The belt: over the top, round the newels, and back in
    const belt: P3[] = [[s * (hw + 0.11), 0.24, 0.1], [s * (hw + 0.11), 0.3, 0.34], [s * (hw + 0.11), 0.55, 0.5], [s * (hw + 0.11), 0.84, 0.4], [s * (hw + 0.11), 0.95, 0.14]];
    for (let i = 1; i < n; i += 2) belt.push([s * (hw + 0.11), path[i][1] + 0.96, -path[i][0]]);
    const [zt, yt] = path[n];
    belt.push([s * (hw + 0.11), yt + 0.95, -zt - 0.14], [s * (hw + 0.11), yt + 0.84, -zt - 0.4], [s * (hw + 0.11), yt + 0.55, -zt - 0.5], [s * (hw + 0.11), yt + 0.3, -zt - 0.34], [s * (hw + 0.11), yt + 0.24, -zt - 0.1]);
    k.hose('satin', G.rubber, belt, 0.034, 90, 8);
    k.hose('metal', G.steel, belt.map(([x, y, z]) => [x, y - 0.02, z] as P3), 0.022, 60, 6);
    // Glass in the newels; a stop button; the notice
    for (const [z, y] of [[0.1, 0], [-zt - 0.1, yt]]) k.add('glass', 0, new THREE.CircleGeometry(0.36, 18), s * (hw + 0.11), y + 0.58, z + (y ? -0.02 : 0.02), 0, HP);
    k.cyl('satin', 0xd02a20, 0.02, 0.02, 0.012, s * (hw + 0.02), 0.12, 0.16, 0, 0, HP, 12);
  }
  k.print('escal', 0.3, 0.12, hw + 0.2035, 0.6, -1.2, 0, HP);
  // Landing plates, ribbed, with the combs' yellow teeth
  const [zt, yt] = path[n];
  for (const [z, y, d] of [[0.35, 0.006, 1.3], [-zt - 0.35, yt + 0.006, 1.3]]) {
    k.box('metal', 0x9aa1a7, e.width + 0.02, 0.012, d, 0, y, z, 0, 0, 0, 0);
    for (let i = 0; i < 16; i++) k.box('metal', 0x7f868c, 0.012, 0.005, d - 0.06, -hw + 0.04 + i * (e.width / 16), y + 0.008, z, 0, 0, 0, 0);
  }
  for (const [z, y, s] of [[-0.3, 0.014, 1], [-zt + 0.3, yt + 0.014, -1]]) for (let i = 0; i < 22; i++) k.box('satin', 0xe8b820, 0.018, 0.01, 0.08, -hw + 0.03 + i * (e.width / 22), y, z - s * 0.04, s * 0.1, 0, 0, 0);
  // Under it at the top, where it goes into the floor
  k.box('satin', G.dark, e.width + 0.4, 0.05, 0.4, 0, 0.025, 0.55, 0, 0, 0, 0);
}
/** One step, its nose toward +Z, its tread at y = 0: grooves, the yellow down its edges, the riser under. */
export function escalatorStep(k: GK, w: number, d: number): void {
  k.box('satin', 0x5a5f65, w, 0.02, d, 0, -0.016, 0, 0, 0, 0, 0);
  for (let i = 0; i < 20; i++) k.box('satin', 0x8a9096, 0.022, 0.012, d - 0.02, -w / 2 + 0.05 + i * ((w - 0.1) / 19), -0.004, 0, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('satin', 0xf0c020, 0.03, 0.014, d - 0.01, s * (w / 2 - 0.018), -0.004, 0, 0, 0, 0, 0);
  k.box('satin', 0xf0c020, w, 0.014, 0.03, 0, -0.004, d / 2 - 0.018, 0, 0, 0, 0);
  k.box('satin', 0x44494f, w, 0.23, 0.014, 0, -0.13, d / 2 - 0.012, 0, 0, 0, 0);
}

/** A water cooler, stood up: its front faces +Z. The bottle's not on it. */
export function cooler(k: GK): void {
  const c = 0xe9ebe8;
  k.box('satin', c, 0.32, 0.94, 0.33, 0, 0.5, 0, 0, 0, 0, 0.028);
  k.box('satin', shade(c, 0.86), 0.3, 0.05, 0.31, 0, 0.03, 0, 0, 0, 0, 0.01);
  for (const x of [-0.12, 0.12]) for (const z of [-0.12, 0.12]) k.cyl('satin', G.black, 0.018, 0.022, 0.02, x, 0.0, z, 0, 0, 0, 10);
  // Where you'd put your cup: a bay, the grille it stands on, two taps over it
  k.box('satin', 0x30343a, 0.25, 0.25, 0.01, 0, 0.72, 0.163, 0, 0, 0, 0.004);
  k.box('satin', 0x1c1e22, 0.21, 0.2, 0.006, 0, 0.72, 0.169, 0, 0, 0, 0);
  k.box('satin', 0x44494f, 0.23, 0.028, 0.085, 0, 0.6, 0.2, 0, 0, 0, 0.006);
  for (let i = 0; i < 9; i++) k.box('metal', G.steel, 0.012, 0.004, 0.066, -0.09 + i * 0.0225, 0.616, 0.2, 0, 0, 0, 0);
  for (const [x, col] of [[-0.055, 0x2a6fd0], [0.055, 0xc8322a]] as [number, number][]) {
    k.cyl('satin', c, 0.013, 0.013, 0.05, x, 0.79, 0.192, HP, 0, 0, 12);
    k.cyl('satin', c, 0.009, 0.012, 0.035, x, 0.768, 0.212, 0, 0, 0, 12);
    k.box('satin', col, 0.03, 0.013, 0.036, x, 0.808, 0.214, 0.3, 0, 0, 0.003);
    k.cyl('glow', col, 0.004, 0.004, 0.003, x, 0.862, 0.168, HP, 0, 0, 8);
  }
  // The door under it, its seam and its pull; vents down the sides, the works on the back
  k.box('satin', shade(c, 0.94), 0.27, 0.4, 0.008, 0, 0.31, 0.166, 0, 0, 0, 0.006);
  k.box('satin', shade(c, 0.6), 0.1, 0.016, 0.014, 0, 0.485, 0.17, 0, 0, 0, 0.004);
  k.print('mark', 0.075, 0.075, 0, 0.32, 0.1706);
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) k.box('satin', 0x565b60, 0.004, 0.006, 0.18, s * 0.161, 0.14 + i * 0.022, 0, 0, 0, 0, 0);
  for (let i = 0; i < 12; i++) k.rod('metal', 0x24272b, [-0.13, 0.16 + i * 0.055, -0.176], [0.13, 0.16 + i * 0.055, -0.176], 0.004, 5);
  for (const x of [-0.1, 0, 0.1]) k.rod('metal', 0x24272b, [x, 0.14, -0.172], [x, 0.8, -0.172], 0.003, 5);
  k.cyl('satin', 0x1e2024, 0.06, 0.06, 0.15, 0, 0.11, -0.15, 0, 0, HP, 16);
  // The collar the bottle goes down into, and its spike
  k.turn('satin', shade(c, 0.95), [[0.155, 0.95], [0.152, 0.99], [0.13, 1.0], [0.1, 0.965], [0.05, 0.955], [0.0, 0.955]], 0, 0, 0, 28);
  k.cyl('satin', 0x2a6fd0, 0.01, 0.016, 0.05, 0, 0.975, 0, 0, 0, 0, 10);
  // A sleeve of cups down the side
  k.cyl('glass', 0, 0.042, 0.042, 0.34, -0.205, 0.72, 0.03, 0, 0, 0, 16, true);
  k.box('satin', 0x44494f, 0.03, 0.05, 0.05, -0.175, 0.82, 0.03, 0, 0, 0, 0.004);
  for (let i = 0; i < 9; i++) k.cyl('satin', 0xf6f4ee, 0.036, 0.036, 0.006, -0.205, 0.575 + i * 0.02, 0.03, 0, 0, 0, 14);
}

/** Its bottle, on its end: a hand's depth of water still in it. */
export function coolerBottle(k: GK): void {
  const rib: [number, number][] = [[0, 0.0], [0.115, 0.002], [0.134, 0.018]];
  for (let i = 0; i < 5; i++) rib.push([0.135, 0.04 + i * 0.06], [0.129, 0.052 + i * 0.06], [0.129, 0.07 + i * 0.06], [0.135, 0.082 + i * 0.06]);
  rib.push([0.132, 0.35], [0.1, 0.4], [0.045, 0.43], [0.03, 0.44], [0.03, 0.48]);
  k.turn('glass', 0, rib, 0, 0, 0, 26);
  k.turn('fluid', 0x7fb4d6, [[0, 0.004], [0.112, 0.006], [0.124, 0.02], [0.124, 0.13], [0, 0.13]], 0, 0, 0, 22);
  k.cyl('satin', 0x2a6fd0, 0.034, 0.034, 0.03, 0, 0.475, 0, 0, 0, 0, 16);
  k.cyl('satin', 0x7fb0d2, 0.1345, 0.1345, 0.09, 0, 0.215, 0, 0, 0, 0, 26, true);
}
