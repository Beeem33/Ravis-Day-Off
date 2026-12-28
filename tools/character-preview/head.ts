import * as THREE from 'three';
import { egg, limb } from '../../src/entities/sculpt';
import { M, V, bump, noise, ramp, smax, smin, type Field, type Paint, type Part } from './kit';

/** One man's face: what makes it his. Lengths in metres, from the middle of his eyes. */
export interface Face {
  skin: number;
  hair: number;
  jaw: number;
  chin: number;
  nose: number;
  noseLong: number;
  brow: number;
  /** Where his brows sit, and how they slope (up toward the ends = stern). */
  browAt: number;
  browTilt: number;
  lips: number;
  cheek: number;
  stubble: number;
  /** How far his eyes are open (1 = wide). */
  open: number;
  smile: number;
  cut: 'swept' | 'curls';
  iris: number;
}

/** Between his eyes, in the body's frame. */
export const EYES = V(0, 1.662, 0.012);
/** His head's a touch big for him. */
export const BIG = 1.08;
export const EYE = { x: 0.0335, y: -0.001, z: 0.0655, r: 0.0185 };
const WIDE = 0.0168;

const lid = (F: Face, ex: number): [number, number] => {
  // (the inner corner a little lower than the outer; highest just inside the middle, lowest just outside it)
  const u = Math.min(1, Math.abs(ex + 0.0006) / WIDE);
  const c = Math.max(0, 1 - u * u);
  const tilt = ex * 0.05;
  return [0.0098 * F.open * c ** 0.6 + tilt, -0.0062 * c ** 0.75 + tilt];
};

function skull(F: Face): Field {
  const parts: [Field, number][] = [
    [egg(M(0, 0.036, -0.014), 0.0745, 0.0805, 0.0935), 0],
    [egg(M(0, 0.048, 0.03), 0.06, 0.05, 0.053), 0.04],
    [egg(M(0, -0.03, 0.028), 0.0575, 0.078, 0.0585), 0.03]
  ];
  const mirrored: [Field, number][] = [
    [limb(V(0.0455 * F.jaw, -0.035, 0.002), V(0.0435 * F.jaw, -0.07, 0.012), 0.0115, 0.011), 0.022],
    [limb(V(0.0425 * F.jaw, -0.072, 0.015), V(0.0165, -0.103, 0.066), 0.0115, 0.013), 0.022],
    [limb(V(0.05, -0.02, 0.0525), V(0.0625, -0.0125, 0.016), 0.0125 * F.cheek, 0.0085), 0.02],
    [egg(M(0.033, -0.04, 0.057), 0.0255, 0.03, 0.024), 0.03],
    [limb(V(0.0475 * F.jaw, -0.026, 0.024), V(0.0405 * F.jaw, -0.07, 0.034), 0.0135, 0.014), 0.026],
    [limb(V(0.011, 0.0175, 0.0835), V(0.047, 0.0215, 0.0655), 0.0084 * F.brow, 0.0074 * F.brow), 0.022]
  ];
  const chin = egg(M(0, -0.1025, 0.0745), 0.0215 * F.chin, 0.0155, 0.0145);
  const mound = egg(M(0, -0.069, 0.0715), 0.031, 0.024, 0.0215);
  const temple = egg(M(0.0905, 0.014, 0.038), 0.018, 0.028, 0.028);
  const socket = egg(M(0.0335, 0.0065, 0.1025, 0, 0.18), 0.0265, 0.0165, 0.0155);
  const neck = limb(V(0, -0.06, -0.026), V(0, -0.225, -0.034), 0.053 / BIG, 0.0585 / BIG);
  const sterno = limb(V(0.05, -0.052, -0.018), V(0.015, -0.222, 0.018), 0.0115, 0.01);
  const apple = egg(M(0, -0.142, 0.0265), 0.009, 0.014, 0.0035);
  const under = egg(M(0, -0.098, 0.028), 0.036, 0.018, 0.034);
  return (x, y, z) => {
    const a = Math.sqrt(x * x + 4e-7);
    let d = parts[0][0](x, y, z);
    d = smin(d, parts[1][0](x, y, z), parts[1][1]);
    d = smin(d, parts[2][0](x, y, z), parts[2][1]);
    for (const [f, k] of mirrored) d = smin(d, f(a, y, z), k);
    d = smin(d, under(x, y, z), 0.02);
    d = smin(d, chin(x, y, z), 0.024);
    d = smin(d, mound(x, y, z), 0.018);
    d = smax(d, -temple(a, y, z), 0.024);
    d = smax(d, -socket(a, y, z), 0.02);
    let n = neck(x, y, z);
    n = smin(n, sterno(a, y, z), 0.02);
    n = smin(n, apple(x, y, z), 0.012);
    return smin(d, n, 0.022);
  };
}

function ear(): Field {
  const inv = M(0.0735, -0.012, -0.012, 0.12, 0.42, -0.1).invert();
  const e = inv.elements;
  return (x, y, z) => {
    const w = e[0] * x + e[4] * y + e[8] * z + e[12];
    const v = e[1] * x + e[5] * y + e[9] * z + e[13];
    const u = e[2] * x + e[6] * y + e[10] * z + e[14];
    if (Math.hypot(w, v, u) > 0.06) return Math.hypot(w, v, u) - 0.036;
    // Narrower toward the lobe
    const wide = 0.0168 - 0.0055 * ramp(0.004, -0.03, v);
    const nn = Math.hypot(v / 0.0295, u / wide);
    const rim = (nn - 1) * 0.0168;
    let d = smax(rim, Math.abs(w) - 0.0028, 0.003);
    // The rolled edge, the ridge inside it, the bowl, the little flap in front, the lobe
    const open = ramp(-0.03, -0.012, v) * 0.0032 + 0.0004;
    d = smin(d, Math.hypot(rim + 0.0018, w - 0.0038) - open, 0.0022);
    const inner = (Math.hypot((v + 0.001) / 0.019, (u + 0.0015) / 0.0098) - 1) * 0.0098;
    d = smin(d, Math.hypot(inner, w - 0.003) - 0.0021 * ramp(0.012, 0.0, u), 0.003);
    d = smax(d, -(Math.hypot((v + 0.004) / 0.0125, (u - 0.002) / 0.0082, (w - 0.0062) / 0.0072) - 1) * 0.0072, 0.002);
    d = smin(d, Math.hypot((v + 0.005) / 1.6, u - 0.0125, w - 0.0025) - 0.003, 0.003);
    d = smin(d, Math.hypot(v + 0.0265, u - 0.0045, (w - 0.0008) * 1.7) - 0.0066, 0.005);
    return d;
  };
}

export function faceField(F: Face): Field {
  const base = skull(F);
  const N = F.nose, L = F.noseLong;
  const bridge = limb(V(0, 0.014, 0.0845), V(0, -0.024 * L, 0.0975), 0.0062, 0.0078 * (0.6 + 0.4 * N));
  const tip = egg(M(0, -0.0365 * L, 0.1035, 0.25), 0.0112 * N, 0.0098, 0.0108);
  const ala = egg(M(0.0108 * N, -0.0395 * L, 0.0915, 0.2, 0.45), 0.0056 * N, 0.0064, 0.0085);
  const wall = limb(V(0.0065, 0.004, 0.0785), V(0.0125 * N, -0.036 * L, 0.0845), 0.005, 0.0062);
  const hole = egg(M(0.006 * N, -0.0478 * L, 0.0965, 0.35, 0.25), 0.0026 * N, 0.0024, 0.0044);
  const lift = F.smile * 0.004;
  const upper = limb(V(0.0035, -0.0632, 0.0955), V(0.0225, -0.0688 + lift, 0.0835), 0.0046 * F.lips, 0.0018);
  const lower = limb(V(0.0, -0.0738, 0.0932), V(0.0205, -0.0706 + lift, 0.0832), 0.0058 * F.lips, 0.002);
  const lower2 = limb(V(0.007, -0.0742, 0.0925), V(0.0205, -0.0706 + lift, 0.0832), 0.0054 * F.lips, 0.0018);
  const seal = limb(V(0, -0.0684, 0.0905), V(0.0205, -0.0695 + lift, 0.0815), 0.0042, 0.0026);
  const under = limb(V(0, -0.087, 0.0965), V(0.011, -0.086, 0.0925), 0.0046, 0.003);
  const fold = limb(V(0.0205 * (0.7 + 0.3 * N), -0.0385, 0.0845), V(0.0325, -0.066, 0.0755), 0.0016, 0.001);
  const ears = ear();
  return (x, y, z) => {
    let d = base(x, y, z);
    if (d > 0.05) return d;
    const a = Math.sqrt(x * x + 4e-7);
    if (z > 0.03 && y > -0.12 && y < 0.05) {
      d = smin(d, wall(a, y, z), 0.018);
      d = smin(d, bridge(x, y, z), 0.016);
      d = smin(d, tip(x, y, z), 0.014);
      d = smin(d, ala(a, y, z), 0.011);
      d += 0.0013 * ramp(0.0012, -0.002, hole(a, y, z));
      // Groove under the nose, the crease from its wing past the mouth, the dip under the lip
      d += 0.0006 * bump(x, 0.0042) * bump(y + 0.055, 0.0055) * ramp(0.07, 0.085, z);
      d += 0.0011 * Math.max(0, F.smile) * bump(Math.max(0, fold(a, y, z)), 0.006);
      d = smax(d, -under(a, y, z), 0.016);
      d = smin(d, upper(a, y, z), 0.0065);
      d = smin(d, smin(lower(a, y, z), lower2(a, y, z), 0.004), 0.0065);
      d = smin(d, seal(a, y, z), 0.003);
      const part = -0.0687 + lift * ramp(0, 0.0235, a) ** 1.4 + 0.0008 * bump(a, 0.004);
      d += 0.0009 * bump(y - part, 0.003) * (1 - ramp(0.017, 0.026, a)) * ramp(0.074, 0.08, z);
      d += 0.0009 * bump(Math.hypot(a - 0.025, y - part), 0.006);
      // The eye: a lid stretched over the ball, slit open
      const ex = a - EYE.x, ey = y - EYE.y, ez = z - EYE.z;
      const r = Math.hypot(ex, ey, ez);
      if (r < 0.042) {
        const [up, lo] = lid(F, ex);
        d = smin(d, Math.hypot(ex * 0.93, ey, ez) - EYE.r - 0.0021, 0.0085);
        d += 0.0006 * bump(ey - up - 0.006, 0.0032) * ramp(0.0195, 0.012, Math.abs(ex)) * ramp(0, 0.006, ez);
        const slit = Math.max(ey - up, lo - ey, -ez + 0.001, Math.abs(ex + 0.0006) - WIDE + 0.0002);
        d = smax(d, -slit, 0.0009);
      }
    }
    if (a > 0.05) d = smin(d, ears(a, y, z), 0.009);
    return d;
  };
}

/** How thick his hair stands over a place on his head (under zero: none grows there). */
function hairThick(F: Face, x: number, y: number, z: number): number {
  const a = Math.abs(x);
  // The hairline: across the forehead, back at the temples, down past the ear, round the nape
  const front = 0.0665 + 0.004 * bump(a - 0.02, 0.018) - 0.0018 * noise(x * 70, 3, 1);
  const tz = ramp(0.03, 0.055, a) * 0.012;
  let edge = y - front + tz * 0.2;
  const side = -0.012 + (z - 0.012) * 1.55;
  const burn = z > 0.0 && z < 0.026 ? -0.022 : z <= 0 ? -0.052 + 0.45 * ramp(-0.03, 0.0, z) * 0.07 : 0;
  if (a > 0.045) edge = Math.max(edge, Math.min(y - side, y - burn));
  if (z < 0.0) edge = Math.max(edge, y + 0.064 - ramp(-0.075, 0.0, z) * 0.03);
  return edge;
}

/** Round knots packed together, 0 between them to 1 on top. */
function knots(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let m = 9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const p = i + a, q = j + b, r = k + c;
    const jx = p + 0.5 + 0.4 * noise(p * 1.37 + 0.5, q * 1.71 + 0.5, r * 1.13 + 0.5), jy = q + 0.5 + 0.4 * noise(p * 1.19 + 7.5, q * 1.53 + 0.5, r * 1.41 + 0.5), jz = r + 0.5 + 0.4 * noise(p * 1.61 + 0.5, q * 1.27 + 9.5, r * 1.83 + 0.5);
    m = Math.min(m, (x - jx) ** 2 + (y - jy) ** 2 + (z - jz) ** 2);
  }
  return Math.sqrt(Math.max(0.12, 1 - m * 1.15));
}

export function hairField(F: Face): Field {
  const sk = skull(F);
  if (F.cut === 'curls') return (x, y, z) => {
    const d = sk(x, y, z);
    if (d > 0.06 || d < -0.03 || y < -0.09) return Math.abs(d) + 0.004;
    const top = ramp(0.03, 0.085, y);
    const e = hairThick(F, x, y, z);
    const curl = 0.0095 * (0.22 + 0.78 * top) * knots(x * 54, y * 54, z * 54);
    const t = (0.001 + 0.0105 * top) * ramp(-0.004, 0.035, e) + curl * ramp(-0.002, 0.014, e) - (e < 0 ? 0.003 : 0) * 1;
    return Math.max(d - t, -e * 0.75, -d - 0.006);
  };
  return (x, y, z) => {
    const d = sk(x, y, z);
    if (d > 0.07 || d < -0.03 || y < -0.09) return Math.abs(d) + 0.004;
    const e = hairThick(F, x, y, z);
    const part = x + 0.038 + (z - 0.02) * 0.1;
    const top = ramp(0.045, 0.092, y);
    // Swept over from a parting, up off the forehead and back; short at the sides
    const vol = 0.019 * top * ramp(-0.01, 0.026, part) * (0.7 + 0.4 * ramp(-0.05, 0.06, z)) + 0.0065 * top * (1 - ramp(-0.01, 0.026, part)) + 0.0014 + 0.0016 * ramp(-0.03, 0.04, y);
    // Four or five broad locks, each lying over the next
    const flow = (x * 0.86 + z * 0.42 + 0.006 * noise(x * 14, 2, z * 14)) * 34;
    const u = flow - Math.floor(flow);
    const lock = 0.0052 * (u * ramp(1, 0.86, u) - 0.4);
    const t = vol * ramp(-0.004, 0.036, e) + lock * top * ramp(0, 0.03, e);
    return Math.max(d - t + 0.0022 * bump(part, 0.003) * top, -e * 0.75, -d - 0.006);
  };
}

const RED = new THREE.Color(0xb0402c);
const DARK = new THREE.Color(0x1a0d0a);

export function facePaint(F: Face): Paint {
  const base = new THREE.Color(F.skin);
  const lum = 0.3 * base.r + 0.6 * base.g + 0.1 * base.b;
  const pale = lum > 0.2 ? 1 : 0.55;
  const lip = base.clone().lerp(new THREE.Color(0x9a3a34), 0.42 * pale + 0.1);
  const shade = base.clone().multiplyScalar(0.72).lerp(new THREE.Color(0x39414a), 0.32);
  return (p, n, ao, c) => {
    const x = p.x / BIG, y = (p.y - EYES.y) / BIG, z = (p.z - EYES.z) / BIG, a = Math.abs(x);
    c.copy(base);
    const front = ramp(0.03, 0.07, z);
    // Blood near the skin: nose, cheeks, ears, chin
    const warm = 0.2 * bump(Math.hypot(a - 0.044, y + 0.034), 0.02) * front + 0.24 * bump(Math.hypot(x, y + 0.038), 0.014) * front + 0.24 * ramp(0.07, 0.082, a) + 0.1 * bump(Math.hypot(x, y + 0.104), 0.016) * front;
    c.lerp(RED, warm * (pale < 1 ? 0.45 : 1));
    // Round the eyes
    c.multiplyScalar(1 - 0.03 * bump(Math.hypot(a - 0.0335, (y + 0.002) * 1.3), 0.022) * front);
    // Beard coming through
    const beard = ramp(-0.048, -0.066, y) * ramp(-0.118, -0.1, y) * (0.5 + 0.5 * ramp(0, 0.05, z)) + bump(y + 0.057, 0.005) * ramp(0.03, 0.022, a) * front;
    const cheekCut = ramp(0.0, -0.02, y + 0.055 + (0.06 - z) * 0.35);
    c.lerp(shade, F.stubble * Math.min(1, beard) * Math.max(cheekCut, bump(y + 0.057, 0.006)) * 0.9);
    // Lips
    const lift = F.smile * 0.004;
    const my = y + 0.0695 - lift * ramp(0, 0.0235, a) ** 1.4;
    const h = 1 - Math.min(1, a / 0.0245) ** 2;
    const inLip = h > 0 && front > 0.5 ? ramp(1.15, 0.9, my > 0 ? my / (0.0086 * F.lips * h ** 0.6 + 1e-5) : -my / (0.0092 * F.lips * h ** 0.6 + 1e-5)) : 0;
    c.lerp(lip, inLip * 0.7);
    c.lerp(DARK, 0.3 * bump(my, 0.0022) * ramp(0.0265, 0.018, a) * front);
    // Nostrils, the wet corner of the eye, the line the lashes make
    if (n.y < -0.1) c.lerp(DARK, 0.7 * ramp(1.25, 0.75, Math.hypot((a - 0.0062 * F.nose) / 0.0034, (z - 0.0965) / 0.0055)) * ramp(-0.03, -0.036, y) * ramp(-0.058, -0.053, y));
    const ex = a - EYE.x, ey = y - EYE.y;
    if (front > 0.4 && Math.abs(ex) < 0.021 && Math.abs(ey) < 0.018) {
      const [up] = lid(F, ex);
      c.lerp(DARK, 0.85 * bump(ey - up - 0.0002, 0.0011) * ramp(0.0195, 0.0165, Math.abs(ex)));
    }
    // Hair cut close, at the edge of the longer
    const e = hairThick(F, x, y, z);
    if (y > -0.08 && a < 0.0765) c.lerp(new THREE.Color(F.hair), 0.8 * ramp(-0.004, 0.004, e));
    // Never one flat colour
    c.multiplyScalar(1 + 0.03 * noise(x * 40, y * 40, z * 40));
  };
}

export const at = (f: Field): Field => (x, y, z) => f(x / BIG, (y - EYES.y) / BIG, (z - EYES.z) / BIG) * BIG;

/** His brows: solid shapes that lie on him, thick by the nose, thin at the end. */
function browField(F: Face): Field {
  const f = faceField(F);
  return (x, y, z) => {
    if (z < 0.03 || y < 0.01 || y > 0.045) return 0.03;
    const a = Math.abs(x);
    const u = Math.min(1, Math.max(0, (a - 0.0125) / 0.0395));
    const mid = F.browAt + F.browTilt * (u - 0.35) + 0.0052 * Math.sin(Math.min(1, u * 1.12) * Math.PI);
    const half = (0.0039 - 0.0031 * u ** 1.5) * F.brow * (0.8 + 0.2 * ramp(0, 0.18, u));
    const e = Math.hypot(Math.max(0, Math.abs(a - 0.03225) - 0.01975), y - mid) - half;
    return smax(e, Math.abs(f(x, y, z) - 0.0002) - 0.0019, 0.0016);
  };
}
/** The line between his lips. */
function mouthField(F: Face): Field {
  const f = faceField(F);
  const lift = F.smile * 0.004;
  return (x, y, z) => {
    if (z < 0.06 || y < -0.085 || y > -0.055) return 0.02;
    const a = Math.abs(x);
    const part = -0.0687 + lift * ramp(0, 0.0235, a) ** 1.4 + 0.0008 * bump(a, 0.004);
    const half = 0.00125 * ramp(0.0265, 0.012, a) + 0.0003;
    return smax(Math.hypot(Math.max(0, a - 0.0245), y - part) - half, Math.abs(f(x, y, z)) - 0.0008, 0.0006);
  };
}
/** The dark edge of his upper lids. */
function lashField(F: Face): Field {
  return (x, y, z) => {
    const ex = Math.abs(x) - EYE.x, ey = y - EYE.y, ez = z - EYE.z;
    if (ez < 0) return 0.02;
    const [up] = lid(F, ex);
    const t = 0.0011 * ramp(-0.017, -0.006, ex) * ramp(0.0172, 0.0125, ex) + 0.00035;
    return Math.max(Math.hypot(Math.max(0, Math.abs(ex - 0.0004) - WIDE + 0.0008), ey - up - 0.0004, (Math.hypot(ex, ey, ez) - EYE.r - 0.0024) * 0.8) - t, -0.02);
  };
}

/** `below`: the skin that shows under his neck, in the body's frame. */
export function headParts(F: Face, below?: Field): Part[] {
  const head = at(faceField(F));
  const face: Field = below ? (x, y, z) => (y > 1.54 ? head(x, y, z) : smin(head(x, y, z), below(x, y, z), 0.022)) : head;
  const hair = at(hairField(F));
  const hc = new THREE.Color(F.hair);
  return [
    { name: 'face', mat: 'skin', f: face, box: [-0.107, below ? 1.375 : 1.45, -0.13, 0.107, 1.82, 0.15], cell: 0.0016, tris: 11500, paint: facePaint(F), uv: 16 },
    {
      name: 'hair', mat: 'hair', f: hair, box: [-0.122, 1.555, -0.15, 0.122, 1.85, 0.15], cell: 0.002, tris: F.cut === 'curls' ? 6000 : 4400, uv: 9,
      paint: (p, n, ao, c) => void c.copy(hc).multiplyScalar(1 + 0.08 * noise(p.x * 60, p.y * 30, p.z * 40) + 0.3 * ramp(1.73, 1.79, p.y))
    },
    { name: 'brows', mat: 'brow', f: at(browField(F)), box: [-0.065, 1.67, 0.05, 0.065, 1.715, 0.13], cell: 0.0013, tris: 900, paint: (_p, _n, _a, c) => void c.copy(hc).multiplyScalar(0.85) },
    { name: 'mouth', mat: 'brow', f: at(mouthField(F)), box: [-0.032, 1.572, 0.07, 0.032, 1.604, 0.125], cell: 0.0009, tris: 500, paint: (_p, _n, _a, c) => void c.setHex(F.cut === 'curls' ? 0x3a1712 : 0x5a2a22) },
    { name: 'lashes', mat: 'brow', f: at(lashField(F)), box: [-0.062, 1.645, 0.07, 0.062, 1.685, 0.115], cell: 0.0009, tris: 700, paint: (_p, _n, _a, c) => void c.setHex(0x120c0a) }
  ];
}

