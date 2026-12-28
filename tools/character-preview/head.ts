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
export const EYES = V(0, 1.654, 0.012);
export const EYE = { x: 0.0318, y: -0.001, z: 0.0715, r: 0.0124 };

const lid = (F: Face, ex: number): [number, number] => {
  // (the inner corner a little lower than the outer; highest just inside the middle, lowest just outside it)
  const u = Math.min(1, Math.abs(ex + 0.0008) / 0.0148);
  const c = Math.max(0, 1 - u * u);
  const tilt = ex * 0.07;
  return [0.0062 * F.open * c ** 0.62 + tilt, -0.0042 * c ** 0.8 + tilt];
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
    [egg(M(0.034, -0.042, 0.056), 0.023, 0.029, 0.023), 0.024],
    [limb(V(0.0475 * F.jaw, -0.026, 0.024), V(0.0405 * F.jaw, -0.07, 0.034), 0.0135, 0.014), 0.026],
    [limb(V(0.011, 0.0175, 0.0835), V(0.047, 0.0215, 0.0655), 0.0088 * F.brow, 0.0078 * F.brow), 0.014]
  ];
  const chin = egg(M(0, -0.1025, 0.0745), 0.0195 * F.chin, 0.0145, 0.0135);
  const mound = egg(M(0, -0.069, 0.0715), 0.031, 0.024, 0.0215);
  const temple = egg(M(0.088, 0.014, 0.038), 0.018, 0.026, 0.026);
  const socket = egg(M(0.0325, 0.0015, 0.1, 0, 0.18), 0.0225, 0.0145, 0.0175);
  const neck = limb(V(0, -0.06, -0.026), V(0, -0.225, -0.034), 0.053, 0.0585);
  const sterno = limb(V(0.05, -0.052, -0.018), V(0.015, -0.222, 0.018), 0.0115, 0.01);
  const apple = egg(M(0, -0.142, 0.0265), 0.0105, 0.014, 0.0095);
  const under = egg(M(0, -0.098, 0.028), 0.036, 0.018, 0.034);
  return (x, y, z) => {
    const a = Math.sqrt(x * x + 4e-7);
    let d = parts[0][0](x, y, z);
    d = smin(d, parts[1][0](x, y, z), parts[1][1]);
    d = smin(d, parts[2][0](x, y, z), parts[2][1]);
    for (const [f, k] of mirrored) d = smin(d, f(a, y, z), k);
    d = smin(d, under(x, y, z), 0.02);
    d = smin(d, chin(x, y, z), 0.016);
    d = smin(d, mound(x, y, z), 0.018);
    d = smax(d, -temple(a, y, z), 0.024);
    d = smax(d, -socket(a, y, z), 0.013);
    let n = neck(x, y, z);
    n = smin(n, sterno(a, y, z), 0.014);
    n = smin(n, apple(x, y, z), 0.012);
    return smin(d, n, 0.022);
  };
}

function ear(): Field {
  const inv = M(0.0755, -0.013, -0.014, 0.12, 0.34, -0.1).invert();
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
  const bridge = limb(V(0, 0.014, 0.0845), V(0, -0.024 * L, 0.0985), 0.0068, 0.0076 * (0.6 + 0.4 * N));
  const tip = egg(M(0, -0.0365 * L, 0.1035, 0.25), 0.0098 * N, 0.0088, 0.0098);
  const ala = egg(M(0.0108 * N, -0.0405 * L, 0.0928, 0.2, 0.45), 0.0058 * N, 0.0072, 0.0092);
  const wall = limb(V(0.0065, 0.004, 0.0785), V(0.0135 * N, -0.036 * L, 0.0855), 0.0055, 0.0068);
  const hole = egg(M(0.006 * N, -0.0478 * L, 0.0965, 0.35, 0.25), 0.0031 * N, 0.0032, 0.0052);
  const lift = F.smile * 0.004;
  const upper = limb(V(0.0035, -0.0632, 0.0955), V(0.0225, -0.0688 + lift, 0.0835), 0.0046 * F.lips, 0.0018);
  const lower = limb(V(0.0, -0.0738, 0.0932), V(0.0205, -0.0706 + lift, 0.0832), 0.0058 * F.lips, 0.002);
  const lower2 = limb(V(0.007, -0.0742, 0.0925), V(0.0205, -0.0706 + lift, 0.0832), 0.0054 * F.lips, 0.0018);
  const seal = limb(V(0, -0.0684, 0.0905), V(0.0205, -0.0695 + lift, 0.0815), 0.0042, 0.0026);
  const under = limb(V(0, -0.0855, 0.0935), V(0.013, -0.0845, 0.0885), 0.0042, 0.003);
  const fold = limb(V(0.0205 * (0.7 + 0.3 * N), -0.0385, 0.0845), V(0.0325, -0.066, 0.0755), 0.0016, 0.001);
  const ears = ear();
  return (x, y, z) => {
    let d = base(x, y, z);
    if (d > 0.05) return d;
    const a = Math.sqrt(x * x + 4e-7);
    if (z > 0.03 && y > -0.12 && y < 0.05) {
      d = smin(d, wall(a, y, z), 0.012);
      d = smin(d, bridge(x, y, z), 0.009);
      d = smin(d, tip(x, y, z), 0.011);
      d = smin(d, ala(a, y, z), 0.0085);
      d = smax(d, -hole(a, y, z), 0.0022);
      // Groove under the nose, the crease from its wing past the mouth, the dip under the lip
      d += 0.0013 * bump(x, 0.0032) * bump(y + 0.055, 0.0055) * ramp(0.07, 0.085, z);
      d += (0.0009 + 0.0008 * F.smile) * bump(Math.max(0, fold(a, y, z)), 0.0048);
      d = smax(d, -under(a, y, z), 0.008);
      d = smin(d, upper(a, y, z), 0.0034);
      d = smin(d, smin(lower(a, y, z), lower2(a, y, z), 0.003), 0.0034);
      d = smin(d, seal(a, y, z), 0.0015);
      const part = -0.0687 + lift * ramp(0, 0.0235, a) ** 1.4 + 0.0008 * bump(a, 0.004);
      d += 0.0024 * bump(y - part, 0.001) * (1 - ramp(0.0205, 0.0255, a)) * ramp(0.074, 0.08, z);
      d += 0.0012 * bump(Math.hypot(a - 0.0245, y - part), 0.004);
      // The eye: a lid stretched over the ball, slit open
      const ex = a - EYE.x, ey = y - EYE.y, ez = z - EYE.z;
      const r = Math.hypot(ex, ey, ez);
      if (r < 0.032) {
        const [up, lo] = lid(F, ex);
        d = smin(d, Math.hypot(ex * 0.93, ey, ez) - EYE.r - 0.0021, 0.0042);
        d += 0.0011 * bump(ey - up - 0.0052, 0.0013) * ramp(0.0165, 0.01, Math.abs(ex)) * ramp(0, 0.006, ez);
        d += 0.0007 * bump(ey - lo + 0.0062, 0.002) * ramp(0.016, 0.008, Math.abs(ex)) * ramp(0, 0.006, ez);
        const slit = Math.max(ey - up, lo - ey, -ez + 0.001, Math.abs(ex + 0.0008) - 0.0146);
        d = smax(d, -slit, 0.0009);
      }
    }
    // Brow drawn in, forehead lines
    d += 0.0009 * bump(a - 0.0055, 0.0022) * bump(y - 0.021, 0.008) * F.brow * ramp(0.06, 0.08, z);
    for (const [yy, k] of [[0.047, 1], [0.0565, 0.7]]) d += 0.0004 * k * bump(y - yy - 0.002 * Math.cos(a * 60), 0.0014) * ramp(0.05, 0.03, a) * ramp(0.05, 0.07, z);
    if (a > 0.05) d = smin(d, ears(a, y, z), 0.0055);
    return d;
  };
}

/** How thick his hair stands over a place on his head (under zero: none grows there). */
function hairThick(F: Face, x: number, y: number, z: number): number {
  const a = Math.abs(x);
  // The hairline: across the forehead, back at the temples, down past the ear, round the nape
  const front = 0.0665 + 0.004 * bump(a - 0.02, 0.018) - 0.0015 * noise(x * 260, 3, 1);
  const tz = ramp(0.03, 0.055, a) * 0.012;
  let edge = y - front + tz * 0.2;
  const side = -0.012 + (z - 0.012) * 1.55;
  const burn = z > 0.0 && z < 0.026 ? -0.022 : z <= 0 ? -0.052 + 0.45 * ramp(-0.03, 0.0, z) * 0.07 : 0;
  if (a > 0.045) edge = Math.max(edge, Math.min(y - side, y - burn));
  if (z < 0.0) edge = Math.max(edge, y + 0.064 - ramp(-0.075, 0.0, z) * 0.03);
  return edge;
}

export function hairField(F: Face): Field {
  const sk = skull(F);
  if (F.cut === 'curls') return (x, y, z) => {
    const d = sk(x, y, z);
    if (d > 0.06 || d < -0.03 || y < -0.09) return Math.abs(d) + 0.004;
    const top = ramp(0.03, 0.085, y);
    const e = hairThick(F, x, y, z);
    const curl = 0.0033 * top * noise(x * 115, y * 115, z * 115) + 0.0016 * noise(x * 260 + 9, y * 260, z * 260) * (0.35 + 0.65 * top);
    const t = (0.0012 + 0.0125 * top) * ramp(-0.004, 0.03, e) + curl * ramp(0, 0.008, e) - (e < 0 ? 0.003 : 0) * 1;
    return Math.max(d - t, -e * 0.75, -d - 0.006);
  };
  return (x, y, z) => {
    const d = sk(x, y, z);
    if (d > 0.07 || d < -0.03 || y < -0.09) return Math.abs(d) + 0.004;
    const e = hairThick(F, x, y, z);
    const part = x + 0.038 + (z - 0.02) * 0.1;
    const top = ramp(0.045, 0.092, y);
    // Swept over from a parting, up off the forehead and back; short at the sides
    const vol = 0.0155 * top * ramp(-0.01, 0.026, part) * (0.7 + 0.4 * ramp(-0.05, 0.06, z)) + 0.0065 * top * (1 - ramp(-0.01, 0.026, part)) + 0.0014 + 0.0016 * ramp(-0.03, 0.04, y);
    const flow = x * 0.86 + z * 0.5 + 0.007 * noise(x * 22, y * 22, z * 22);
    const lock = 0.0017 * Math.sin(flow * 560 + 2.2 * noise(x * 40, y * 40, z * 40)) + 0.0024 * Math.sin(flow * 215 + 3 * noise(x * 18, 2, z * 18));
    const t = vol * ramp(-0.006, 0.026, e) + lock * top * ramp(0, 0.02, e);
    return Math.max(d - t + 0.0028 * bump(part, 0.0022) * top, -e * 0.75, -d - 0.006);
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
    const x = p.x, y = p.y - EYES.y, z = p.z - EYES.z, a = Math.abs(x);
    c.copy(base);
    const front = ramp(0.03, 0.07, z);
    // Blood near the skin: nose, cheeks, ears, chin
    const warm = 0.2 * bump(Math.hypot(a - 0.042, y + 0.032), 0.022) * front + 0.24 * bump(Math.hypot(x, y + 0.038), 0.014) * front + 0.24 * ramp(0.07, 0.082, a) + 0.1 * bump(Math.hypot(x, y + 0.104), 0.016) * front;
    c.lerp(RED, warm * (pale < 1 ? 0.45 : 1));
    // Round the eyes
    c.multiplyScalar(1 - 0.2 * bump(Math.hypot(a - 0.031, (y + 0.004) * 1.4), 0.018) * front);
    // Beard coming through
    const beard = ramp(-0.048, -0.066, y) * ramp(-0.118, -0.1, y) * (0.5 + 0.5 * ramp(0, 0.05, z)) + bump(y + 0.057, 0.005) * ramp(0.03, 0.022, a) * front;
    const cheekCut = ramp(0.0, -0.02, y + 0.055 + (0.06 - z) * 0.35);
    c.lerp(shade, F.stubble * Math.min(1, beard) * Math.max(cheekCut, bump(y + 0.057, 0.006)) * (0.8 + 0.35 * noise(x * 900, y * 900, z * 900)));
    // Lips
    const lift = F.smile * 0.004;
    const my = y + 0.0695 - lift * ramp(0, 0.0235, a) ** 1.4;
    const h = 1 - Math.min(1, a / 0.0245) ** 2;
    const inLip = h > 0 && front > 0.5 ? ramp(1.15, 0.9, my > 0 ? my / (0.0086 * F.lips * h ** 0.6 + 1e-5) : -my / (0.0092 * F.lips * h ** 0.6 + 1e-5)) : 0;
    c.lerp(lip, inLip * 0.85);
    c.lerp(DARK, 0.75 * bump(my - 0.0004, 0.0011) * ramp(0.026, 0.021, a) * front);
    // Nostrils, the wet corner of the eye, the line the lashes make
    if (y > -0.056 && y < -0.042 && a < 0.014 && n.y < -0.3 && ao < 0.62) c.lerp(DARK, 0.55);
    const ex = a - EYE.x, ey = y - EYE.y;
    if (front > 0.4 && Math.abs(ex) < 0.018 && Math.abs(ey) < 0.014) {
      const [up, lo] = lid(F, ex);
      c.lerp(DARK, 0.85 * bump(ey - up - 0.0004, 0.0009) * ramp(0.0165, 0.013, Math.abs(ex)));
      c.lerp(RED, 0.3 * bump(ey - lo, 0.001));
    }
    // Brows under the hairs
    const by = y - 0.0225 - 0.0035 * Math.sin(Math.min(1, Math.max(0, (a - 0.012) / 0.036)) * 2.4);
    c.lerp(new THREE.Color(F.hair), 0.62 * bump(by, 0.0034) * ramp(0.009, 0.015, a) * ramp(0.052, 0.045, a) * front);
    // Hair cut close, at the edge of the longer
    const e = hairThick(F, x, y, z);
    if (y > -0.08 && a < 0.0765) c.lerp(new THREE.Color(F.hair), 0.8 * ramp(-0.004, 0.004, e));
    // Never one flat colour
    c.multiplyScalar(1 + 0.05 * noise(x * 70, y * 70, z * 70) + 0.035 * noise(x * 420, y * 420, z * 420));
  };
}

const at = (f: Field): Field => (x, y, z) => f(x, y - EYES.y, z - EYES.z);

/** `below`: the skin that shows under his neck, in the body's frame. */
export function headParts(F: Face, below?: Field): Part[] {
  const head = at(faceField(F));
  const face: Field = below ? (x, y, z) => (y > 1.54 ? head(x, y, z) : smin(head(x, y, z), below(x, y, z), 0.022)) : head;
  const hair = at(hairField(F));
  const hc = new THREE.Color(F.hair);
  return [
    { name: 'face', mat: 'skin', f: face, box: [-0.1, below ? 1.375 : 1.45, -0.12, 0.1, 1.8, 0.14], cell: 0.0017, tris: 10500, paint: facePaint(F), uv: 16 },
    {
      name: 'hair', mat: 'hair', f: hair, box: [-0.115, 1.555, -0.14, 0.115, 1.82, 0.14], cell: 0.002, tris: F.cut === 'curls' ? 6000 : 4400, uv: 9,
      paint: (p, n, ao, c) => void c.copy(hc).multiplyScalar(1 + 0.25 * noise(p.x * 240, p.y * 60, p.z * 90) + 0.25 * ramp(1.715, 1.765, p.y))
    }
  ];
}

/** Brow hairs and lashes: thin blades, [root, tip, how wide]. */
export function strands(F: Face): { pos: number[]; nor: number[]; idx: number[] } {
  const f = at(faceField(F));
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  let s = 7;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  const onto = (x: number, y: number, z0: number): THREE.Vector3 => {
    let z = z0;
    for (let k = 0; k < 40; k++) { const d = f(x, y, z); if (d < 0.0001) break; z -= d * 0.7; }
    return V(x, y, z);
  };
  const blade = (a: THREE.Vector3, b: THREE.Vector3, w: number, n: THREE.Vector3): void => {
    const side = b.clone().sub(a).cross(n).normalize().multiplyScalar(w / 2);
    const m = a.clone().lerp(b, 0.55).addScaledVector(n, w * 0.8);
    const i = pos.length / 3;
    for (const [p, k] of [[a, 1], [m, 0.8]] as const) pos.push(p.x - side.x * k, p.y - side.y * k, p.z - side.z * k, p.x + side.x * k, p.y + side.y * k, p.z + side.z * k);
    pos.push(b.x, b.y, b.z);
    for (let k = 0; k < 5; k++) nor.push(n.x, n.y, n.z);
    idx.push(i, i + 1, i + 3, i, i + 3, i + 2, i + 2, i + 3, i + 4);
  };
  for (const sd of [-1, 1]) {
    for (let k = 0; k < 130; k++) {
      const u = r();
      const a = 0.0115 + u * 0.0365;
      const mid = EYES.y + 0.0218 + 0.0035 * Math.sin(u * 2.4);
      const tall = 0.0042 * F.brow * (1 - 0.65 * u);
      const y = mid + (r() - 0.5) * 2 * tall;
      const up = 1.15 - 1.5 * u - (y - mid) * 90;
      const L = 0.0062 + r() * 0.0035;
      const p = onto(sd * a, y, EYES.z + 0.115);
      const q = onto(sd * (a + Math.cos(up) * L), y + Math.sin(up) * L, EYES.z + 0.115);
      const n = V(sd * a * 6, 0.25, 1).normalize();
      blade(p, q.addScaledVector(n, 0.0011), 0.00095, n);
    }
    for (let k = 0; k < 34; k++) {
      const u = (k + r() * 0.6) / 34;
      const ex = -0.0088 + u * 0.0222;
      const [up] = lid(F, ex);
      const y = EYES.y + EYE.y + up + 0.0003;
      const zz = Math.sqrt(Math.max(0, (EYE.r + 0.0019) ** 2 - ex * ex - up * up));
      const p = V(sd * (EYE.x + ex), y, EYES.z + EYE.z + zz);
      const q = p.clone().add(V(sd * (0.0012 + (u - 0.35) * 0.006), 0.0022 + 0.001 * r(), 0.0052));
      blade(p, q, 0.0006, V(0, 0.8, 0.6));
    }
  }
  return { pos, nor, idx };
}
