import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { egg, limb, skinOf, smax, smin, type Field } from '../entities/sculpt';
import { tooth } from './BrokenMouth';

/**
 * What's under the skin, sculpted to fit inside the men's own heads (the
 * model's rest frame, metres, face to −Z): a skull; a jawbone, already cut
 * along the lines it breaks on; the teeth in both, roots and all; the neck;
 * and the bones of a shut fist. Used by the x-ray (JawXray) and by whoever
 * has the face burnt off him (AcidMelt). Everything's made once, when it's
 * first asked for.
 *
 * Every bone carries `aCrack`: how far each point is from four cracks that
 * could run across it (metres), so a shader can draw them as fine lines.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** Where the blow comes in: under the point of his chin. */
export const IMPACT = V(0, 1.509, -0.058);
/** The hinge of his jaw. */
export const HINGE = V(0, 1.594, 0.002);

const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));
const tri = (x: number): number => Math.abs(((x % 1) + 1) % 1 - 0.5) * 4 - 1;
/** A broken edge: sharp steps and splinters, not a wave. */
const jag = (a: number, b: number): number => 0.0021 * tri(a * 92 + 0.3) + 0.0012 * tri(a * 231 + b * 60) + 0.0007 * tri(b * 410 + 0.7);
const grit = (x: number, y: number, z: number): number => 0.00028 * Math.sin(x * 420 + 1.3 * Math.sin(z * 260)) * Math.sin(y * 380 + 1.1 * Math.sin(x * 300)) * Math.sin(z * 400);

type Cracks = (x: number, y: number, z: number) => [number, number, number, number];

function meshOf(f: Field, box: THREE.Box3, cell: number, cracks?: Cracks): THREE.BufferGeometry {
  const s = skinOf(f, box, cell);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(s.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(s.nor, 3));
  g.setIndex(s.idx);
  const n = s.pos.length / 3;
  const c = new Float32Array(n * 4).fill(1);
  if (cracks) for (let i = 0; i < n; i++) c.set(cracks(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]), i * 4);
  g.setAttribute('aCrack', new THREE.BufferAttribute(c, 4));
  return g;
}

const made = new Map<string, THREE.BufferGeometry | THREE.BufferGeometry[]>();
function once<T extends THREE.BufferGeometry | THREE.BufferGeometry[]>(k: string, make: () => T): T {
  let g = made.get(k) as T | undefined;
  if (!g) made.set(k, (g = make()));
  return g;
}

// ------------------------------------------------------------------ the skull

/** The skull, without the jaw. */
export function skullGeometry(): THREE.BufferGeometry {
  return once('skull', () => {
    // (one side of it, and the other its mirror)
    const vault = egg(at(0, 1.657, 0.002), 0.0625, 0.07, 0.0752);
    const back = egg(at(0, 1.632, 0.041), 0.05, 0.043, 0.038);
    const side = egg(at(0.02, 1.64, 0.016), 0.0475, 0.045, 0.05);
    const base = egg(at(0, 1.592, -0.004), 0.037, 0.024, 0.046);
    const brow = limb(V(0.011, 1.6425, -0.0712), V(0.0425, 1.6465, -0.0565), 0.007, 0.006);
    const glab = egg(at(0, 1.642, -0.0702), 0.0135, 0.0085, 0.0065);
    const nasal = limb(V(0, 1.634, -0.0735), V(0, 1.606, -0.0895), 0.0052, 0.0044);
    const nasalSide = limb(V(0.006, 1.628, -0.074), V(0.0135, 1.592, -0.074), 0.0048, 0.006);
    const outer = limb(V(0.047, 1.643, -0.0535), V(0.048, 1.61, -0.0505), 0.0052, 0.0062);
    const under = limb(V(0.045, 1.6055, -0.0585), V(0.0165, 1.6055, -0.0705), 0.0068, 0.0052);
    const cheek = egg(at(0.0425, 1.5985, -0.0575, 0.2, -0.5, 0.35), 0.0125, 0.0095, 0.0085);
    const strut = limb(V(0.038, 1.594, -0.0575), V(0.026, 1.578, -0.054), 0.0082, 0.0072);
    const arch1 = limb(V(0.05, 1.6015, -0.047), V(0.0625, 1.6045, -0.016), 0.0046, 0.0036);
    const arch2 = limb(V(0.0625, 1.6045, -0.016), V(0.058, 1.607, 0.008), 0.0036, 0.0056);
    const maxilla = egg(at(0, 1.577, -0.0485), 0.0275, 0.0205, 0.0205);
    const gum: Field[] = arcPoints(0.0232, 0.0285, -0.037, 1.5605, 7).map(([a, b]) => limb(a, b, 0.0058, 0.0058));
    const mast = limb(V(0.0535, 1.604, 0.018), V(0.051, 1.578, 0.013), 0.0115, 0.0062);
    const ptery = limb(V(0.015, 1.588, -0.016), V(0.0175, 1.566, -0.014), 0.0052, 0.0036);
    const spine = limb(V(0, 1.571, -0.074), V(0, 1.5695, -0.0785), 0.003, 0.0014);
    const orbit = egg(at(0.0312, 1.6245, -0.0715, -0.05, -0.2, 0.1), 0.0178, 0.0155, 0.026);
    const deep = egg(at(0.024, 1.624, -0.048), 0.0085, 0.008, 0.02);
    const nose1 = limb(V(0.0035, 1.603, -0.088), V(0.0035, 1.599, -0.06), 0.0034, 0.0036);
    const nose2 = limb(V(0.006, 1.583, -0.086), V(0.006, 1.583, -0.055), 0.0062, 0.0066);
    const fossa = egg(at(0.0735, 1.63, -0.043, 0, 0.35, 0), 0.0135, 0.028, 0.025);
    const under2 = egg(at(0.0385, 1.57, -0.034), 0.0105, 0.018, 0.016);
    const ear = limb(V(0.07, 1.6, 0.0085), V(0.044, 1.6, 0.0075), 0.0035, 0.0028);
    const foramen = egg(at(0, 1.564, 0.027), 0.015, 0.014, 0.017);
    const f: Field = (x0, y, z) => {
      const x = Math.abs(x0);
      let d = smin(vault(x, y, z), back(x, y, z), 0.022);
      d = smin(d, side(x, y, z), 0.018);
      d = smin(d, base(x, y, z), 0.022);
      d = smax(d, -fossa(x, y, z), 0.014);
      d = smin(d, smin(brow(x, y, z), glab(x, y, z), 0.008), 0.009);
      let face = smin(maxilla(x, y, z), strut(x, y, z), 0.01);
      for (const g of gum) face = smin(face, g(x0, y, z), 0.006);
      face = smin(face, smin(cheek(x, y, z), under(x, y, z), 0.008), 0.008);
      face = smin(face, smin(nasal(x, y, z), nasalSide(x, y, z), 0.006), 0.006);
      face = smin(face, spine(x, y, z), 0.004);
      d = smin(d, face, 0.01);
      d = smin(d, outer(x, y, z), 0.007);
      d = smax(d, -orbit(x, y, z), 0.005);
      d = smax(d, -deep(x, y, z), 0.006);
      d = smax(d, -smin(nose1(x, y, z), nose2(x, y, z), 0.007), 0.0028);
      d = smax(d, -under2(x, y, z), 0.01);
      // (the cheekbone's bridge stands clear of the hollow behind it)
      d = Math.min(d, Math.min(arch1(x, y, z), arch2(x, y, z)));
      d = smin(d, mast(x, y, z), 0.007);
      d = smin(d, ptery(x, y, z), 0.005);
      d = smax(d, -ear(x, y, z), 0.002);
      d = smax(d, -foramen(x, y, z), 0.005);
      return d + grit(x0, y, z);
    };
    const cracks: Cracks = (x, y, z) => [
      // Up from the front teeth past the nose into the socket; across the cheek; back over the temple; and round over the crown (the seam it was born with)
      Math.max(Math.abs(x + 0.0105 + 0.32 * (y - 1.555) + jag(y, z) * 1.3), z + 0.045, y - 1.616),
      Math.max(Math.abs(y - 1.586 - 0.35 * (x - 0.02) + jag(x, z) * 1.3), 0.012 - x, z + 0.03),
      Math.max(Math.abs(y - 1.612 - 0.75 * (z + 0.0) + jag(z, x) * 1.6), 0.03 - Math.abs(x), y - 1.672),
      Math.abs(z + 0.018 + 0.14 * (y - 1.7) + 0.0011 * tri(x * 260) + 0.0007 * tri(x * 610 + 0.4)) + (y < 1.655 ? (1.655 - y) * 0.3 : 0)
    ];
    return meshOf(f, new THREE.Box3(V(-0.075, 1.552, -0.1), V(0.075, 1.735, 0.09)), 0.0021, cracks);
  });
}

/** Points round the front of a row of teeth: pairs, one after another. */
function arcPoints(rx: number, rz: number, z0: number, y: number, n: number): [THREE.Vector3, THREE.Vector3][] {
  const p: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -1.62 + (3.24 * i) / n;
    p.push(V(Math.sin(a) * rx * (1 + 0.1 * Math.abs(Math.sin(a))), y, z0 - Math.cos(a) * rz + 0.004 * Math.max(0, Math.abs(a) - 1)));
  }
  return p.slice(1).map((q, i) => [p[i], q]);
}

// ------------------------------------------------------------------ the jaw

/** The lines his jaw goes on: either side of the chin, and the two angles of it. Each is below zero toward the chin's side… */
const cutA = (x: number, y: number, z: number): number => -x - 0.0125 + 0.25 * (y - 1.52) + jag(y, z);
const cutB = (x: number, y: number, z: number): number => x - 0.0105 - 0.35 * (y - 1.52) + jag(y + 0.013, z);
const cutC = (x: number, y: number, z: number): number => 0.88 * (z + 0.0215) + 0.48 * (y - 1.532) + jag(y * 0.7 + x, y) * 1.2;
const cutD = (x: number, y: number, z: number): number => 0.94 * (z + 0.016) + 0.34 * (y - 1.532) + jag(y * 0.8 - x, y + 0.02) * 1.2;

export type JawPiece = 'chin' | 'left' | 'right' | 'hingeL' | 'hingeR';
export const JAW_PIECES: JawPiece[] = ['chin', 'left', 'right', 'hingeL', 'hingeR'];

function jawField(): Field {
  const low = [V(0, 1.519, -0.0625), V(0.0165, 1.519, -0.0585), V(0.031, 1.521, -0.0445), V(0.0435, 1.5285, -0.0165)];
  const high = [V(0, 1.531, -0.0595), V(0.0155, 1.531, -0.0555), V(0.0265, 1.533, -0.0405), V(0.038, 1.5385, -0.0165)];
  const parts: Field[] = [];
  for (let i = 0; i < 3; i++) {
    parts.push(limb(low[i], low[i + 1], 0.0062, 0.006), limb(high[i], high[i + 1], 0.0056, 0.0054));
  }
  const boss = egg(at(0, 1.5175, -0.0645), 0.0125, 0.0075, 0.0065);
  const tub = egg(at(0.0105, 1.5135, -0.0625), 0.006, 0.0045, 0.0055);
  const gonion = egg(at(0.0455, 1.533, -0.0095, 0, 0.12, 0), 0.0045, 0.013, 0.0125);
  const plate = egg(at(0.0475, 1.5555, -0.0115, 0.12, 0.12, 0.06), 0.0042, 0.026, 0.0155);
  const neck = limb(V(0.0485, 1.573, -0.0045), V(0.0505, 1.589, 0.001), 0.0052, 0.0044);
  const condyle = egg(at(0.0505, 1.5925, 0.0015, 0, 0.25, 0), 0.0092, 0.0046, 0.0048);
  const coron = limb(V(0.0475, 1.568, -0.019), V(0.0475, 1.5925, -0.0235), 0.0052, 0.0022);
  const notch = egg(at(0.049, 1.594, -0.0115), 0.012, 0.0125, 0.0068);
  return (x0, y, z) => {
    const x = Math.abs(x0);
    let d = parts[0](x, y, z);
    for (let i = 1; i < parts.length; i++) d = smin(d, parts[i](x, y, z), 0.0085);
    d = smin(d, smin(boss(x, y, z), tub(x, y, z), 0.005), 0.007);
    let r = smin(gonion(x, y, z), plate(x, y, z), 0.012);
    r = smin(r, coron(x, y, z), 0.008);
    r = smin(r, neck(x, y, z), 0.008);
    r = smax(r, -notch(x, y, z), 0.004);
    d = smin(d, r, 0.011);
    d = smin(d, condyle(x, y, z), 0.004);
    return d + grit(x0, y, z);
  };
}

/** Which side of every cut each piece is. */
function within(p: JawPiece, x: number, y: number, z: number): number {
  switch (p) {
    case 'chin':
      return Math.max(cutA(x, y, z), cutB(x, y, z));
    case 'left':
      return Math.max(-cutA(x, y, z), cutC(x, y, z));
    case 'right':
      return Math.max(-cutB(x, y, z), cutD(x, y, z));
    case 'hingeL':
      return Math.max(-cutC(x, y, z), x);
    default:
      return Math.max(-cutD(x, y, z), -x);
  }
}

const jawCracks: Cracks = (x, y, z) => [
  Math.min(Math.abs(cutA(x, y, z)), Math.abs(cutB(x, y, z))),
  x < 0 ? Math.abs(cutC(x, y, z)) : Math.abs(cutD(x, y, z)),
  // Splinters off the first pair: up through the front of the chin, and along it
  Math.max(Math.abs(x - 0.001 + 0.55 * (y - 1.522) + jag(y, z) * 0.8), y - 1.533, Math.abs(x) - 0.012),
  Math.max(Math.abs(y - 1.524 - 0.22 * Math.abs(x) + jag(x, z) * 0.9), 0.008 - Math.abs(x), Math.abs(x) - 0.041)
];

/** The jawbone in the five pieces it breaks into (in place, they make it whole). */
export function jawGeometry(p: JawPiece): THREE.BufferGeometry {
  return once(`jaw:${p}`, () => {
    const whole = jawField();
    const box = {
      chin: new THREE.Box3(V(-0.021, 1.502, -0.077), V(0.021, 1.545, -0.045)),
      left: new THREE.Box3(V(-0.054, 1.505, -0.073), V(-0.004, 1.556, 0.0)),
      right: new THREE.Box3(V(0.004, 1.505, -0.073), V(0.054, 1.556, 0.004)),
      hingeL: new THREE.Box3(V(-0.066, 1.512, -0.034), V(-0.026, 1.604, 0.014)),
      hingeR: new THREE.Box3(V(0.026, 1.512, -0.034), V(0.066, 1.604, 0.014))
    }[p];
    return meshOf((x, y, z) => Math.max(whole(x, y, z), within(p, x, y, z)), box, 0.0014, jawCracks);
  });
}

// ------------------------------------------------------------------ the teeth

export interface ToothAt {
  geo: THREE.BufferGeometry;
  /** Its biting edge, and how it stands. */
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: THREE.Vector3;
  upper: boolean;
  /** 0 at the middle, to 6 at the back. */
  n: number;
  /** Whose jaw piece it's set in (the lower ones). */
  piece: JawPiece;
}

/** All twenty-eight of them, in their places. */
export function teethAt(): ToothAt[] {
  const kinds = {
    up: [[0.0079, 0.0095], [0.0064, 0.0088], [0.0074, 0.0098], [0.0066, 0.0078], [0.0064, 0.0074], [0.0094, 0.0068], [0.009, 0.0064]],
    lo: [[0.0052, 0.0084], [0.0057, 0.0086], [0.0067, 0.0098], [0.0068, 0.0078], [0.0069, 0.0074], [0.0102, 0.0068], [0.0098, 0.0064]]
  };
  const list: ToothAt[] = [];
  for (const upper of [true, false]) {
    const rx = upper ? 0.0234 : 0.0216;
    const rz = upper ? 0.0292 : 0.0268;
    const z0 = upper ? -0.0365 : -0.0355;
    const pt = (a: number): THREE.Vector3 => V(Math.sin(a) * rx * (1 + 0.1 * Math.sin(a)), 0, z0 - Math.cos(a) * rz + 0.004 * Math.max(0, a - 1));
    for (const side of [-1, 1]) {
      let a = 0;
      (upper ? kinds.up : kinds.lo).forEach(([w0, h], n) => {
        const w = w0 * 0.86;
        const step = (d: number): void => {
          let left = d;
          while (left > 0) {
            const e = pt(a).distanceTo(pt(a + 0.01));
            left -= e;
            a += 0.01;
          }
        };
        step(w / 2);
        const p = pt(a);
        const t = pt(a + 0.02).sub(p).normalize();
        step(w / 2);
        p.x *= side;
        t.x *= side;
        // (+Y up the root, its face outward)
        const up = V(p.x * (upper ? 1.2 : -2.2), upper ? 1 : -1, (upper ? 0.16 : 0.12) * Math.max(0, 1 - n * 0.3)).normalize();
        const x = t.multiplyScalar(side).addScaledVector(up, -t.dot(up)).normalize();
        const z = x.clone().cross(up);
        const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z));
        p.y = upper ? 1.5458 + 0.0006 * n : 1.5446 + 0.0006 * n;
        const molar = n > 2;
        const geo = once(`tooth:${molar ? 'm' : 'i'}`, () => tooth(molar ? 1.75 : 2.15, molar ? 1.05 : 0.85, molar, molar ? 3 : 5));
        const y = p.y - 0.012;
        const at0 = pt(a).x * side;
        const piece: JawPiece = at0 < 0 ? (cutA(p.x, y, p.z) < 0 ? 'chin' : cutC(p.x, y, p.z) < 0 ? 'left' : 'hingeL') : cutB(p.x, y, p.z) < 0 ? 'chin' : cutD(p.x, y, p.z) < 0 ? 'right' : 'hingeR';
        list.push({ geo, p, q, s: V(w, h * 0.82, w), upper, n, piece });
      });
    }
  }
  return list;
}

/** The lot in one, for something that isn't going to be taken apart: the skull with its top teeth, or the jaw with its bottom ones. */
export function wholeGeometry(which: 'skull' | 'jaw'): THREE.BufferGeometry {
  return once(`whole:${which}`, () => {
    const strip = (g: THREE.BufferGeometry, white: number): THREE.BufferGeometry => {
      const o = g.clone();
      const n = o.attributes.position.count;
      const c = new Float32Array(n * 3);
      const P = o.attributes.position;
      for (let i = 0; i < n; i++) {
        const x = P.getX(i);
        const y = P.getY(i);
        const z = P.getZ(i);
        // Old ivory, and what's left of him in the hollows and the corners of it
        const w = 0.5 + 0.5 * Math.sin(x * 160 + 2 * Math.sin(z * 90)) * Math.sin(y * 130 + 2 * Math.sin(x * 110 + 1)) * Math.sin(z * 120 + 0.6);
        const r = white ? 0.12 : THREE.MathUtils.smoothstep(w, 0.4, 0.75) * 0.75 + 0.2;
        c.set([0.78 - 0.42 * r, 0.7 - 0.62 * r, 0.52 - 0.47 * r], i * 3);
      }
      for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal') o.deleteAttribute(k);
      o.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return o;
    };
    const list = which === 'skull' ? [strip(skullGeometry(), 0)] : JAW_PIECES.map((p) => strip(jawGeometry(p), 0));
    const m = new THREE.Matrix4();
    for (const t of teethAt()) {
      if (t.upper !== (which === 'skull')) continue;
      const g = t.geo.clone();
      g.applyMatrix4(m.compose(t.p, t.q, t.s));
      list.push(strip(g, 1));
    }
    return mergeGeometries(list)!;
  });
}

// ------------------------------------------------------------------ his neck

/** The bones of his neck, the top one first: each its own, in place. */
export function neckGeometry(i: number): THREE.BufferGeometry {
  return once(`neck:${i}`, () => {
    const y = neckAt(i).y;
    const z = neckAt(i).z;
    const body = egg(at(0, y, z), i === 0 ? 0.013 : 0.0135, 0.0078, 0.0105);
    const wing = limb(V(0.01, y, z + 0.006), V(i === 0 ? 0.033 : 0.024, y - 0.002, z + 0.009), 0.0052, 0.0042);
    const facet = egg(at(0.0165, y, z + 0.014), 0.0065, 0.0082, 0.0065);
    const lam = limb(V(0.0155, y, z + 0.017), V(0.002, y - 0.002, z + 0.027), 0.0042, 0.0042);
    const spike = limb(V(0, y - 0.002, z + 0.026), V(0.0015, y - 0.008, z + 0.04 + i * 0.0015), 0.0042, 0.003);
    const hole = limb(V(0, y - 0.02, z + 0.0155), V(0, y + 0.02, z + 0.0155), 0.0076, 0.0076);
    return meshOf(
      (x0, yy, zz) => {
        const x = Math.abs(x0);
        let d = smin(body(x, yy, zz), wing(x, yy, zz), 0.005);
        d = smin(d, facet(x, yy, zz), 0.005);
        d = smin(d, lam(x, yy, zz), 0.004);
        if (i > 0) d = smin(d, spike(x, yy, zz), 0.004);
        d = smax(d, -hole(x, yy, zz), 0.003);
        return Math.max(d, Math.abs(yy - y) - 0.0095) + grit(x0, yy, zz);
      },
      new THREE.Box3(V(-0.042, y - 0.016, z - 0.015), V(0.042, y + 0.014, z + 0.05)),
      0.0019
    );
  });
}
export const NECK_BONES = 7;
export const neckAt = (i: number): THREE.Vector3 => V(0, 1.561 - i * 0.0185, 0.0125 + 0.0055 * Math.sin((i / 6) * Math.PI) * -1 + i * 0.0016);

// ------------------------------------------------------------------ a fist

/**
 * A shut left fist: the tops of its knuckles at the origin, the forearm away
 * down −Y, the palm to −Z, the thumb to +X. 'bones', or the 'flesh' round them.
 */
export function fistGeometry(which: 'bones' | 'flesh' | 'arm' | 'armFlesh'): THREE.BufferGeometry {
  return once(`fist:${which}`, () => {
    if (which === 'arm') {
      const rad = [limb(V(0.0135, -0.104, 0.001), V(0.0145, -0.118, 0.002), 0.0125, 0.0075), limb(V(0.0145, -0.118, 0.002), V(0.012, -0.36, 0.004), 0.0066, 0.0076, 0.0012)];
      const uln = [limb(V(-0.0155, -0.104, 0.003), V(-0.0155, -0.114, 0.004), 0.0078, 0.0056), limb(V(-0.0155, -0.114, 0.004), V(-0.012, -0.36, 0.006), 0.0052, 0.0085, 0.0008)];
      return meshOf((x, y, z) => Math.min(smin(rad[0](x, y, z), rad[1](x, y, z), 0.008), smin(uln[0](x, y, z), uln[1](x, y, z), 0.006)), new THREE.Box3(V(-0.032, -0.35, -0.02), V(0.034, -0.088, 0.024)), 0.0024);
    }
    if (which === 'armFlesh') {
      const f = limb(V(0, -0.07, 0.002), V(0, -0.38, 0.006), 0.028, 0.048);
      return meshOf(f, new THREE.Box3(V(-0.06, -0.35, -0.06), V(0.06, -0.075, 0.06)), 0.006);
    }
    const fx = [-0.0285, -0.0098, 0.0096, 0.0288];
    const long = [0.86, 0.97, 1, 0.95];
    const bones: Field[] = [];
    const soft: Field[] = [];
    // Each bone: a shaft, a knob on either end
    const bone = (a: THREE.Vector3, b: THREE.Vector3, r: number, ka: number, kb: number, flesh = 0.0085): void => {
      const s = limb(a, b, r, r, -r * 0.05);
      const h0 = limb(a, a.clone().lerp(b, 0.1), ka, r);
      const h1 = limb(b.clone().lerp(a, 0.1), b, r, kb);
      bones.push((x, y, z) => smin(smin(s(x, y, z), h0(x, y, z), 0.005), h1(x, y, z), 0.005));
      soft.push(limb(a, b, r + flesh, r + flesh * 0.92));
    };
    fx.forEach((x, i) => {
      const L = long[i];
      const base = V(x * 0.62, -0.079, 0.002);
      const mcp = V(x, -0.0125 - (1 - L) * 0.05, 0.0035);
      const pip = V(x * 0.98, -0.0068 - (1 - L) * 0.08, -0.0415 * L);
      const dip = V(x * 0.94, -0.0335, -0.049 * L);
      const tip = V(x * 0.92, -0.0395, -0.0265);
      bone(base, mcp.clone().add(V(0, -0.0052, 0)), 0.0036, 0.0062, 0.0066);
      bone(mcp.clone().add(V(0, 0.0034, -0.0062)), pip.clone().add(V(0, 0, 0.0052)), 0.0034, 0.0062, 0.0052);
      bone(pip.clone().add(V(0, -0.0038, -0.0036)), dip.clone().add(V(0, 0.0042, 0)), 0.003, 0.0052, 0.0044);
      bone(dip.clone().add(V(0, -0.0036, 0.0032)), tip, 0.0024, 0.0044, 0.0032, 0.007);
    });
    bone(V(0.0245, -0.078, -0.012), V(0.0375, -0.05, -0.0315), 0.0044, 0.007, 0.0068, 0.0105);
    bone(V(0.0365, -0.0445, -0.0385), V(0.0175, -0.0345, -0.0595), 0.0038, 0.0062, 0.0056);
    bone(V(0.0125, -0.033, -0.0625), V(-0.0085, -0.034, -0.0625), 0.003, 0.0052, 0.0036, 0.007);
    if (which === 'flesh') {
      const palm = egg(at(0, -0.05, -0.002), 0.041, 0.044, 0.0165);
      const wrist = limb(V(0, -0.08, 0.002), V(0, -0.12, 0.002), 0.027, 0.028);
      return meshOf(
        (x, y, z) => {
          let d = smin(palm(x, y, z), wrist(x, y, z), 0.02);
          for (const f of soft) d = smin(d, f(x, y, z), 0.005);
          return d;
        },
        new THREE.Box3(V(-0.056, -0.118, -0.08), V(0.06, 0.012, 0.03)),
        0.0028
      );
    }
    // The wrist: eight little stones, fitted together
    for (const [x, y, z, r] of [[-0.0175, -0.0885, 0.002, 0.0068], [-0.0055, -0.088, 0.003, 0.0078], [0.0075, -0.087, 0.002, 0.0066], [0.02, -0.0865, -0.005, 0.0076], [-0.019, -0.0985, 0.0, 0.0062], [-0.0075, -0.0995, 0.002, 0.0072], [0.009, -0.0985, 0.0, 0.0078], [-0.02, -0.093, -0.0085, 0.0046]]) bones.push(egg(at(x, y, z, x * 20, y * 9, z * 40), r, r * 0.82, r * 0.95));
    return meshOf(
      (x, y, z) => {
        let d = Infinity;
        for (const f of bones) {
          const v = f(x, y, z);
          if (v < d) d = v;
        }
        return d;
      },
      new THREE.Box3(V(-0.042, -0.11, -0.072), V(0.05, 0.006, 0.018)),
      0.00135
    );
  });
}

// ------------------------------------------------------------------ his ribs

/** A cage of ribs with its breastbone and the spine behind it, to stand inside the model's chest (rest frame). */
export function ribsGeometry(): THREE.BufferGeometry {
  return once('ribs', () => {
    const list: THREE.BufferGeometry[] = [];
    const tube = (pts: THREE.Vector3[], r: number, flat: number): void => {
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, r, 7);
      void flat;
      g.deleteAttribute('uv');
      list.push(g);
    };
    for (let i = 0; i < 9; i++) {
      const y = 1.392 - i * 0.0285;
      const w = 0.078 + 0.034 * Math.sin(Math.min(1, (i + 1.2) / 6) * Math.PI * 0.5);
      const d = 0.058 + 0.014 * Math.sin(Math.min(1, (i + 1) / 5) * Math.PI * 0.5);
      for (const s of [-1, 1]) {
        const end = i > 6 ? 0.6 : 0.14;
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k <= 9; k++) {
          const a = (k / 9) * Math.PI * (1 - end * 0.35);
          pts.push(V(s * (0.012 + Math.sin(a) * w), y - 0.052 * Math.sin((k / 9) * Math.PI * 0.62), 0.028 + Math.cos(a) * d - 0.018 * (k / 9)));
        }
        tube(pts, 0.0058, 1);
      }
    }
    tube([V(0, 1.38, -0.062), V(0, 1.3, -0.074), V(0, 1.22, -0.074)], 0.0125, 1);
    for (let i = 0; i < 9; i++) {
      const g = new THREE.SphereGeometry(0.017, 9, 7);
      g.scale(1, 0.78, 0.9);
      g.translate(0, 1.4 - i * 0.031, 0.078);
      g.deleteAttribute('uv');
      list.push(g);
    }
    const g = mergeGeometries(list)!;
    const P = g.attributes.position;
    const c = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const w = 0.5 + 0.5 * Math.sin(P.getX(i) * 130 + 2 * Math.sin(P.getY(i) * 90)) * Math.sin(P.getY(i) * 140 + P.getZ(i) * 90);
      const r = 0.25 + 0.7 * THREE.MathUtils.smoothstep(w, 0.35, 0.8);
      c.set([0.74 - 0.4 * r, 0.64 - 0.58 * r, 0.46 - 0.42 * r], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  });
}
