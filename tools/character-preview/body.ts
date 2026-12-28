import * as THREE from 'three';
import { egg, limb } from '../../src/entities/sculpt';
import { BIG, EYES, at as onHead, type Face } from './head';
import { M, V, bump, fold, loft, noise, poly, ramp, smax, smin, type Field, type P2, type Paint, type Part } from './kit';

const flat = (hex: number, vary = 0.04): Paint => { const b = new THREE.Color(hex); return (p, _n, _ao, c) => void c.copy(b).multiplyScalar(1 + vary * noise(p.x * 14, p.y * 14, p.z * 14)); };

// ------------------------------------------------------------ the shape of him

const SHOULDER = V(0.184, 1.402, -0.016);
const ELBOW = V(0.247, 1.135, -0.034);
const WRIST = V(0.258, 0.892, 0.03);

const chest = (o: number): Field => {
  const L = loft([[0.76, 0.186 + o, 0.118 + o, 0.128 + o], [0.86, 0.187 + o, 0.118 + o, 0.13 + o], [0.96, 0.175 + o, 0.114 + o, 0.114 + o], [1.08, 0.158 + o, 0.112 + o, 0.098 + o], [1.2, 0.17 + o, 0.12 + o, 0.106 + o], [1.31, 0.186 + o, 0.125 + o, 0.116 + o], [1.4, 0.182 + o, 0.108 + o, 0.11 + o], [1.46, 0.12 + o, 0.08 + o, 0.09 + o], [1.52, 0.075 + o, 0.05 + o, 0.06 + o]], 2.35);
  const yoke = limb(V(0.05, 1.462, -0.026), V(0.176, 1.41, -0.018), 0.05 + o, 0.05 + o);
  return (x, y, z) => smin(L(x, y, z), yoke(Math.abs(x), y, z), 0.045);
};
/** Along his arm, 0 at the shoulder, 1 at the elbow, 2 at the wrist. */
const along = (y: number): number => (y > ELBOW.y ? (SHOULDER.y - y) / (SHOULDER.y - ELBOW.y) : 1 + (ELBOW.y - y) / (ELBOW.y - WRIST.y));
const sleeve = (o: number, end: number): Field => {
  const a = limb(SHOULDER, ELBOW, 0.0565 + o, 0.0475 + o), b = limb(ELBOW, V(WRIST.x, end, WRIST.z - (end - WRIST.y) * 0.26), 0.0475 + o, 0.036 + o);
  return (x, y, z) => smin(a(x, y, z), b(x, y, z), 0.01);
};
/** Folds in a sleeve: bunched inside the elbow, strained outside it, crumpled down at the cuff. */
const sleeveFolds = (x: number, y: number, z: number, k: number): number => {
  const s = along(y);
  const inn = ramp(-0.05, 0.02, z - ELBOW.z);
  const w = z * 0.7 + (x - 0.2) * 0.4;
  return k * (0.0034 * bump(s - 1, 0.17) * Math.sin((y + w * 0.9) * 150 + 5 * noise(x * 13, y * 13, z * 13)) * (0.25 + 0.75 * inn)
    + 0.0034 * bump(s - 0.35, 0.35) * fold(x * 9 + 3, y * 7 - z * 9, z * 12) + 0.0022 * ramp(1.45, 1.95, s) * Math.sin((y - w * 0.5) * 170 + 6 * noise(x * 16, y * 12, z * 16)) * 0.6 + 0.0026 * fold(x * 16, y * 10, z * 16 + 5));
};

const legs = (o: number, brk: number): Field => {
  const hip = V(0.088, 0.9, -0.012), knee = V(0.096, 0.505, 0.004), foot = V(0.1, 0.095, -0.022);
  const a = limb(hip, knee, 0.0855 + o, 0.0635 + o), b = limb(knee, foot, 0.0635 + o, 0.0565 + o);
  const seat = loft([[0.79, 0.05, 0.03, 0.03], [0.86, 0.125 + o, 0.07 + o, 0.076 + o], [0.93, 0.155 + o, 0.096 + o, 0.098 + o], [1.03, 0.152 + o, 0.1 + o, 0.094 + o], [1.07, 0.149 + o, 0.098 + o, 0.092 + o]], 2.4);
  const cheek = egg(M(0.073, 0.892, -0.044, 0.16), 0.076 + o, 0.118 + o, 0.061 + o);
  const gusset = limb(V(0, 0.866, -0.05), V(0, 0.872, 0.012), 0.038, 0.034);
  return (x, y, z) => {
    const ax = Math.sqrt(x * x + 1e-6);
    let d = smin(a(ax, y, z), b(ax, y, z), 0.005);
    d = smin(d, seat(x, y, z), 0.05);
    d = smin(d, cheek(ax, y, z), 0.04);
    d = smin(d, gusset(x, y, z), 0.035);
    if (Math.abs(d) > 0.05) return d;
    // The pressed crease, front and back; the folds behind the knee, at the crotch, breaking over the shoe
    const cx = 0.094 + (0.5 - y) * 0.012;
    d -= 0.0055 * bump(ax - cx, 0.011) * ramp(0.86, 0.72, y) * (z > 0 ? 1 : 0.7);
    d += 0.0016 * bump(y - 0.5, 0.07) * Math.sin(y * 130 + ax * 70 + 5 * noise(x * 10, y * 10, z * 10)) * (z < 0 ? 1 : 0.4);
    d += 0.0009 * bump(y - 0.82, 0.05) * Math.sin((y - Math.abs(ax - 0.02) * 0.75) * 110 + 3 * noise(x * 12, y * 12, 2)) * (z > 0 ? 1 : 0.5) * bump(ax - 0.05, 0.06);
    d += 0.0036 * brk * bump(y - 0.125, 0.045) * Math.sin(y * 125 + ax * 50 + z * 30 + 6 * noise(x * 9, y * 7, z * 9)) * (z > -0.02 ? 1 : 0.6);
    d += 0.003 * fold(x * 8, y * 5, z * 9 + 2);
    // The seam up the back, and the cloth drawn into it; a soft crease where the seat meets the leg
    if (z < 0) d += (0.0045 * bump(x, 0.02) + 0.0012 * bump(x, 0.0022)) * ramp(0.82, 0.87, y) * ramp(1.0, 0.93, y) + 0.0009 * bump(y - 0.812 + (ax - 0.09) * 0.25, 0.01) * bump(ax - 0.075, 0.05);
    return Math.max(d, 0.066 - 0.014 * ramp(0.02, -0.06, z) - y);
  };
};

// ------------------------------------------------------------ shoes

function shoe(): { upper: Field; sole: Field } {
  const at = (z: number): number => { // half his foot's width, heel to toe
    const u = (z + 0.105) / 0.295;
    const w = 0.031 + 0.0165 * ramp(0.15, 0.62, u) - 0.006 * ramp(0.68, 0.95, u);
    return w * Math.sqrt(Math.max(0, 1 - Math.max(0, (u - 0.72) / 0.283) ** 2.2)) * Math.sqrt(Math.max(0, 1 - 0.98 * Math.max(0, (0.13 - u) / 0.135) ** 2));
  };
  const cx = (z: number): number => 0.104 + 0.012 * ramp(-0.02, 0.17, z);
  const out = (x: number, z: number): number => { const a = Math.abs(x - cx(z)) - at(z), s = (at(z + 0.002) - at(z - 0.002)) / 0.004; return Math.max(a / Math.sqrt(1 + s * s), z - 0.1905, -0.106 - z); };
  const top = (z: number): number => 0.034 + 0.058 * ramp(0.125, -0.005, z);
  const lace: Field[] = [0, 1, 2, 3].map((k) => limb(V(0.091, 0.083 - k * 0.0095, 0.022 + k * 0.0165), V(0.121, 0.083 - k * 0.0095, 0.022 + k * 0.0165), 0.0021, 0.0021));
  return {
    sole: (x, y, z) => smax(out(x, z) - 0.0045, Math.max(y - 0.017, -y + 0.0 + (z > -0.03 && z < -0.022 ? 0 : z > -0.022 ? 0.004 * ramp(0.05, -0.02, z) : 0)), 0.004),
    upper: (x, y, z) => {
      const t = top(z);
      let d = smax(out(x, z) + 0.024 * Math.max(0, (y - 0.02) / t) ** 2.2, y - t, 0.026);
      d = Math.max(d, 0.014 - y);
      const a = Math.abs(x - cx(z));
      // Toe cap's stitching, the facing with its laces, the creases where it bends
      d += 0.0011 * bump(z - 0.118 - 0.09 * a * a * 10, 0.0016) + 0.0009 * bump(a - 0.019 - 0.1 * Math.max(0, z), 0.0013) * ramp(0.082, 0.075, z) * ramp(-0.02, 0, z);
      d += 0.0012 * bump(z - 0.09, 0.014) * Math.sin(z * 900 + a * 60);
      for (const l of lace) d = smin(d, l(x, y, z), 0.002);
      return d;
    }
  };
}

// ------------------------------------------------------------ hands

/** His right hand, hanging easy: fingers a little curled, thumb forward. */
function hand(): { f: Field; nails: { at: THREE.Vector3; out: THREE.Vector3 }[]; knuckles: THREE.Vector3[] } {
  const W = V(0.2585, 0.888, 0.031);
  const down = V(0.0, -1, 0.14).normalize(), fwd = V(0.1, 0.14, 1).normalize(), palm = V(-1, 0, 0.1).normalize();
  const P = (d: number, f: number, p: number): THREE.Vector3 => W.clone().addScaledVector(down, d).addScaledVector(fwd, f).addScaledVector(palm, p);
  const bits: [Field, number][] = [];
  const nails: { at: THREE.Vector3; out: THREE.Vector3 }[] = [];
  const knuckles: THREE.Vector3[] = [];
  bits.push([limb(P(-0.05, -0.002, 0), P(0.012, 0, 0), 0.0265, 0.0235), 0]);
  for (const [f0, f1, r] of [[0.017, 0.028, 0.0135], [0.007, 0.0095, 0.0142], [-0.004, -0.0095, 0.0138], [-0.013, -0.027, 0.0125]]) bits.push([limb(P(0.018, f0, 0.001), P(0.083, f1, 0.0), r, r * 0.83), 0.014]);
  bits.push([limb(P(0.024, 0.016, 0.008), P(0.052, 0.03, 0.011), 0.0145, 0.0125), 0.016]);
  bits.push([limb(P(0.03, -0.02, 0.007), P(0.062, -0.026, 0.006), 0.0115, 0.0105), 0.014]);
  const finger = (root: THREE.Vector3, lens: number[], curl: number[], r: number, spread: number): void => {
    let a = 0;
    let p = root;
    let rr = r;
    lens.forEach((L, i) => {
      a += curl[i];
      const dir = down.clone().multiplyScalar(Math.cos(a)).addScaledVector(palm, Math.sin(a)).addScaledVector(fwd, spread).normalize();
      const q = p.clone().addScaledVector(dir, L);
      bits.push([limb(p, q, rr, rr * 0.9, 0.0004), i ? 0.0032 : 0.0055]);
      const back = palm.clone().multiplyScalar(-Math.cos(a)).addScaledVector(down, Math.sin(a));
      if (i === 0) knuckles.push(p.clone().addScaledVector(back, rr * 0.7));
      bits.push([egg(new THREE.Matrix4().setPosition(p.clone().addScaledVector(back, rr * 0.35)), rr * 0.92, rr * 0.92, rr * 0.92), 0.004]);
      if (i === lens.length - 1) nails.push({ at: q.clone().addScaledVector(back, rr * 0.55).addScaledVector(dir, -0.002), out: back });
      p = q;
      rr *= 0.9;
    });
  };
  finger(P(0.087, 0.029, 0), [0.042, 0.026, 0.017], [0.16, 0.3, 0.2], 0.0092, 0.05);
  finger(P(0.091, 0.0095, 0), [0.046, 0.03, 0.018], [0.22, 0.34, 0.22], 0.0095, 0.0);
  finger(P(0.087, -0.01, 0), [0.042, 0.028, 0.018], [0.27, 0.38, 0.24], 0.009, -0.03);
  finger(P(0.079, -0.028, 0), [0.033, 0.02, 0.016], [0.32, 0.38, 0.24], 0.0079, -0.07);
  // The thumb comes off the side of it and lies along the front
  const T = [P(0.024, 0.03, 0.008), P(0.056, 0.05, 0.016), P(0.085, 0.0555, 0.021), P(0.107, 0.0545, 0.026)];
  [0.0125, 0.0105, 0.0094].forEach((r, i) => bits.push([limb(T[i], T[i + 1], r, [0.0105, 0.0094, 0.0082][i]), i ? 0.004 : 0.012]));
  nails.push({ at: T[3].clone().addScaledVector(fwd, 0.0052).addScaledVector(palm, -0.002), out: fwd.clone().addScaledVector(palm, -0.4).normalize() });
  const f: Field = (x, y, z) => {
    let d = 1;
    for (const [b, k] of bits) { const v = b(x, y, z); d = k ? smin(d, v, k) : Math.min(d, v); }
    if (d > 0.02) return d;
    return d + 0.0003 * noise(x * 300, y * 300, z * 300);
  };
  return { f, nails, knuckles };
}

// ------------------------------------------------------------ the enemy's suit

const SUIT = 0x26272c;
const BUTTON = 1.062;

function suit(): { coat: Field; lapel: Field; shirt: Field; collar: Field; tie: Field; trim: Field; square: Field; buttons: Field } {
  const body = chest(0.006);
  const under = chest(-0.007);
  const arm = sleeve(0.004, 0.905);
  const neckHole = (x: number, z: number): number => Math.hypot(x, (z + 0.022) * 0.98);
  const vee = (y: number): number => { const t = Math.max(0, (y - BUTTON) / (1.5 - BUTTON)); return 0.066 * t ** 0.86; };
  const drape = (x: number, y: number, z: number): number => {
    const a = Math.abs(x);
    const r = Math.hypot(a, y - BUTTON), th = Math.atan2(y - BUTTON, a);
    // Strain off the button, a break across the back, long soft folds down the side
    return 0.0034 * (z > 0 ? 1 : 0) * bump(r - 0.075, 0.055) * Math.cos(th * 9 + 1.5 * noise(x * 9, y * 9, 1)) + 0.0028 * fold(x * 7, y * 4.5, z * 8) + 0.0024 * bump(a - 0.15, 0.04) * Math.sin(y * 70 + a * 50) * bump(y - 1.27, 0.1);
  };
  const core: Field = (x, y, z) => {
    const a = Math.abs(x);
    let d = body(x, y, z);
    if (d < 0.06) d += drape(x, y, z);
    let s = arm(a, y, z);
    if (s < 0.06) s += sleeveFolds(a, y, z, 1);
    d = smin(d, s, 0.016);
    // The seam the sleeve's set into, the padded end of the shoulder
    const seam = a - 0.186 + (y - 1.4) * 0.16 + 0.5 * z * z;
    d += 0.0021 * bump(seam, 0.0028) * ramp(1.27, 1.33, y);
    return d;
  };
  const coat: Field = (x, y, z) => {
    let d = core(x, y, z);
    if (d > 0.05) return d;
    const a = Math.abs(x);
    // Open down the front to the button, cut away below it; left over right
    const w = y > BUTTON ? vee(y) : 0.046 * (Math.max(0, 0.985 - y) / 0.2) ** 1.7;
    const gap = y > BUTTON || y < 0.985 ? Math.max(a - w, -z) : 1;
    d = Math.max(d, -gap);
    d = Math.max(d, 0.07 - neckHole(x, z) - ramp(1.5, 1.44, y) * 0.07);
    if (z > 0 && y < BUTTON + 0.01) d += 0.0032 * bump(x - 0.013 - w, 0.0028) - 0.0016 * ramp(-0.004, 0.0, 0.012 - x) * bump(x, 0.03);
    // Hem, vent, darts, the seams down the back
    const hem = 0.782 + 0.012 * (z > 0 ? ramp(0.09, 0.0, a) : 0);
    d = smax(d, hem - y, 0.004);
    if (z < 0) { d += 0.0016 * bump(x, 0.0018); if (y < 0.95) d += 0.006 * bump(x - 0.002, 0.0022); }
    d += 0.001 * bump(a - 0.082, 0.0016) * (z > 0 ? 1 : 0) * ramp(0.98, 1.0, y) * ramp(1.24, 1.2, y);
    return d;
  };
  // Lapels and collar: cut out flat, laid on him
  const lap = poly([[0.001, BUTTON + 0.005], [0.03, 1.13], [0.066, 1.23], [0.099, 1.352], [0.0665, 1.372], [0.0745, 1.41], [0.072, 1.5], [0.03, 1.5]]);
  const col = poly([[0.0675, 1.385], [0.098, 1.398], [0.094, 1.445], [0.08, 1.5], [0.05, 1.5], [0.064, 1.44]]);
  const lapel: Field = (x, y, z) => {
    if (y < 1.03 || y > 1.56) return Math.max(1.03 - y, y - 1.56) + 0.01;
    const d = core(x, y, z);
    if (d > 0.03) return d;
    const a = Math.abs(x);
    let e = 1;
    if (z > -0.03) {
      const flap = Math.max(lap(a, y), vee(y) - a, -z - 0.02);
      const roll = 0.0068 + 0.0028 * bump(a - vee(y), 0.012);
      e = smax(Math.abs(d - roll * 0.5) - roll * 0.5, flap, 0.0022);
      e = Math.min(e, smax(Math.abs(d - 0.0052) - 0.0052, Math.max(col(a, y), vee(y) + 0.004 - a), 0.0026));
    }
    // Round the back of his neck
    const rr = neckHole(x, z);
    const yc = 1.497 - 0.32 * Math.max(0, z + 0.02);
    const band = smax(Math.abs(rr - 0.0745 - 0.1 * Math.max(0, yc - y)) - 0.0042, Math.abs(y - yc) - 0.022, 0.004);
    return Math.min(e, Math.max(band, z - 0.028));
  };
  const shirtCore: Field = (x, y, z) => smin(under(x, y, z), Math.hypot(x, z + 0.024) - 0.062 - 0.25 * Math.max(0, 1.47 - y) + 2 * Math.max(0, 1.415 - y) + (y > 1.52 ? 1 : 0) * (y - 1.52), 0.02);
  const shirt: Field = (x, y, z) => {
    let d = shirtCore(x, y, z);
    d += 0.0016 * fold(x * 14, y * 7, z * 9) * ramp(1.46, 1.38, y);
    d = Math.max(d, -z - 0.09, 1.0 - y, y - 1.505, Math.abs(x) - 0.1);
    return Math.max(d, 0.0585 - Math.hypot(x, z + 0.024) - ramp(1.47, 1.44, y) * 0.06);
  };
  const wing = poly([[0.004, 1.497], [0.05, 1.512], [0.071, 1.476], [0.05, 1.421]]);
  const collar: Field = (x, y, z) => {
    const a = Math.abs(x);
    const rr = Math.hypot(x, z + 0.024);
    const yc = 1.507 - 0.3 * Math.max(0, z + 0.02);
    const stand = smax(Math.abs(rr - 0.0625 - 0.12 * Math.max(0, yc - y)) - 0.0024, Math.abs(y - yc) - 0.019, 0.003);
    const s = shirtCore(x, y, z);
    const leaf = z > 0 ? smax(Math.abs(s - 0.0068 + 0.05 * Math.max(0, y - 1.47)) - 0.0021, wing(a, y), 0.0016) : 1;
    return Math.min(smax(stand, -(0.012 - a) - (z > 0 ? 0 : 1), 0.003), leaf);
  };
  const blade = poly([[-0.0135, 1.455], [0.0135, 1.455], [0.032, 1.115], [0.032, 1.09], [0, 1.045], [-0.032, 1.09], [-0.032, 1.115]]);
  const knot = poly([[-0.0205, 1.492], [0.0205, 1.492], [0.0125, 1.453], [-0.0125, 1.453]]);
  const tie: Field = (x, y, z) => {
    if (z < 0 || y < 1.02 || y > 1.52) return 0.05;
    const s = shirtCore(x, y, z);
    const dimple = 0.0035 * bump(x, 0.0045) * bump(y - 1.435, 0.028);
    const b = smax(s - 0.0082 - 0.0042 * (1 - Math.min(1, Math.abs(x) / 0.033) ** 2) + dimple, blade(x, y), 0.0035);
    const k = smax(s - 0.0175 + (Math.abs(x) / 0.02) ** 2 * 0.0055, knot(x, y), 0.0065);
    // (tucked behind the buttoned front)
    return Math.max(smin(b, k, 0.0016), y < 1.2 ? Math.abs(x) - vee(y) - 0.003 : -1, 1.07 - y);
  };
  const flap = poly([[0.083, 0.968], [0.146, 0.962], [0.147, 0.924], [0.085, 0.93]]);
  const jet = poly([[0.081, 0.974], [0.148, 0.968], [0.148, 0.961], [0.081, 0.967]]);
  const welt = poly([[0.082, 1.293], [0.127, 1.3], [0.127, 1.313], [0.082, 1.306]]);
  const trim: Field = (x, y, z) => {
    if (z < 0) return 0.05;
    const d = core(x, y, z);
    if (d > 0.03) return d;
    const a = Math.abs(x);
    let e = smax(Math.abs(d - 0.0016) - 0.0024, flap(a, y), 0.0015);
    e = Math.min(e, smax(Math.abs(d - 0.0012) - 0.002, jet(a, y), 0.001));
    return Math.min(e, smax(Math.abs(d - 0.0012) - 0.0022, welt(x, y), 0.001));
  };
  const hanky = poly([[0.087, 1.303], [0.09, 1.328], [0.098, 1.319], [0.106, 1.335], [0.114, 1.32], [0.123, 1.325], [0.123, 1.306]]);
  const square: Field = (x, y, z) => { if (z < 0) return 0.05; const d = core(x, y, z); return smax(Math.abs(d - 0.001) - 0.0022, hanky(x, y), 0.001); };
  const spots: [number, number][] = [[0.0, BUTTON], [0.0, 0.982]];
  const cuffs = [0, 1, 2, 3].map((k) => V(0.263, 0.93 + k * 0.0145, -0.026 - k * 0.0));
  const buttons: Field = (x, y, z) => {
    let e = 1;
    if (z > 0) {
      const d = core(x, y, z);
      for (const [bx, by] of spots) {
        const r = Math.hypot(x - bx, y - by);
        const holes = Math.min(...[[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => Math.hypot(x - bx - i * 0.0021, y - by - j * 0.0021)));
        e = Math.min(e, Math.max(smax(Math.abs(d - 0.0045) - 0.0019 - 0.0008 * bump(r - 0.0082, 0.0014), r - 0.0098, 0.0015), 0.0009 - holes));
      }
    }
    const a = Math.abs(x);
    const s = arm(a, y, z);
    for (const c of cuffs) e = Math.min(e, smax(Math.abs(s - 0.003) - 0.0024, Math.hypot((a - c.x) * 0.9, y - c.y) - 0.0058, 0.0012) + (z > -0.02 ? 0.02 : 0));
    return e;
  };
  return { coat, lapel, shirt, collar, tie, trim, square, buttons };
}

function shades(): { frame: Field; lens: Field; metal: Field } {
  // In the head's frame: flat-topped, wrapped a little, arms back to his ears
  const shape = (x: number, y: number): number => {
    const v = (y + 0.0015 - (x - 0.0355) * 0.05) / 0.0188, u = (x - 0.0355 + 0.001 * v) / (0.0262 * (1 + 0.1 * Math.max(-1, Math.min(1, v))));
    const n = (Math.abs(u) ** 3 + Math.abs(v) ** 3) ** (1 / 3);
    return (n - 1) * 0.0195;
  };
  const surf = (x: number): number => 0.1045 - 5.2 * x * x;
  const frame: Field = (x, y, z) => {
    const a = Math.sqrt(x * x + 1e-7), s = shape(a, y), w = (z - surf(a) - y * 0.12) * 0.84;
    let d = Math.max(Math.abs(s - 0.0006) - 0.0024, Math.abs(w) - 0.0024);
    d = smax(Math.abs(s - 0.0004) - 0.0026, Math.abs(w) - 0.0025, 0.0016);
    d = smin(d, Math.max(Math.hypot(y - 0.0085 + a * a * 30, w * 1.1) - 0.0026, a - 0.0115), 0.002);
    const arm = Math.hypot(a - 0.0655 - 0.13 * (0.082 - z) + 1.1 * Math.max(0, 0.04 - z) ** 2 * 1.3, (y - 0.0095 + 6 * Math.max(0, -0.002 - z) ** 1.2 * 0.6) * 0.62) - 0.0019;
    d = smin(d, Math.max(arm, z - 0.0862, -0.03 - z), 0.003);
    return d;
  };
  const lens: Field = (x, y, z) => { const a = Math.sqrt(x * x + 1e-7); return smax(shape(a, y) - 0.0004, Math.abs((z - surf(a) - y * 0.12) * 0.84) - 0.0011, 0.0008); };
  const metal: Field = (x, y, z) => { const a = Math.abs(x); return Math.hypot(a - 0.0672, (y - 0.0098) * 0.5, z - 0.0828) - 0.0015; };
  return { frame, lens, metal };
}

function enemyParts(): Part[] {
  const s = suit();
  const g = shades();
  const hd = onHead;
  const h = hand();
  const k = shoe();
  const wool = flat(SUIT);
  const glove: Paint = (p, _n, _a, c) => void c.setHex(0x17171a).multiplyScalar(1 + 0.12 * noise(p.x * 90, p.y * 90, p.z * 90));
  const gauntlet = egg(M(0.2585, 0.9, 0.028), 0.032, 0.02, 0.034);
  const leather: Field = (x, y, z) => {
    let d = smin(h.f(x, y, z) - 0.0011, Math.max(gauntlet(x, y, z), 0.884 - y), 0.006);
    // Three lines of stitching up the back of it, a gather at the wrist
    for (const n of h.knuckles.slice(0, 3)) d += 0.0007 * bump(z - n.z + (y - n.y) * 0.12, 0.0012) * ramp(n.y, n.y + 0.012, y) * ramp(0.875, 0.862, y) * (x > 0.258 ? 1 : 0);
    return Math.max(d, y - 0.89);
  };
  const cuff: Field = (x, y, z) => { const r = Math.hypot((x - 0.2585), z - 0.0265 - (0.9 - y) * 0.1); return smax(Math.abs(r - 0.0345) - 0.0018, Math.abs(y - 0.9) - 0.013, 0.002); };
  const wire: Field = (x, y, z) => {
    // The coil behind his ear, down into the collar
    const t = Math.min(1, Math.max(0, (1.625 - y) / 0.125));
    const cx = -0.0795 + 0.0205 * ramp(0, 0.5, t), cz = -0.034 - 0.008 * t, a = y * 620;
    return Math.max((Math.hypot(x - cx - 0.0021 * Math.cos(a), z - cz - 0.0021 * Math.sin(a)) - 0.0012) * 0.6, Math.abs(y - 1.562) - 0.066);
  };
  return [
    { name: 'coat', mat: 'suit', f: s.coat, box: [-0.36, 0.75, -0.2, 0.36, 1.56, 0.19], cell: 0.0048, tris: 9500, paint: wool, uv: 28 },
    { name: 'lapels', mat: 'suit', f: s.lapel, box: [-0.13, 1.02, -0.13, 0.13, 1.57, 0.17], cell: 0.0024, tris: 2800, paint: flat(0x2b2c32), uv: 28 },
    { name: 'pockets', mat: 'suit', f: s.trim, box: [-0.17, 0.9, 0.02, 0.17, 1.33, 0.18], cell: 0.0022, tris: 900, paint: wool, uv: 28 },
    { name: 'buttons', mat: 'shine', f: s.buttons, box: [-0.32, 0.91, -0.1, 0.32, 1.09, 0.16], cell: 0.0014, tris: 600, paint: flat(0x101012) },
    { name: 'square', mat: 'cotton', f: s.square, box: [0.07, 1.28, 0.05, 0.14, 1.35, 0.17], cell: 0.0018, tris: 250, paint: flat(0xe9e6df), uv: 60 },
    { name: 'shirt', mat: 'cotton', f: s.shirt, box: [-0.11, 0.99, -0.11, 0.11, 1.52, 0.15], cell: 0.0045, tris: 700, paint: flat(0xe4e2dc), uv: 60 },
    { name: 'collar', mat: 'cotton', f: s.collar, box: [-0.09, 1.4, -0.11, 0.09, 1.55, 0.13], cell: 0.0022, tris: 1300, paint: flat(0xeeece6), uv: 60 },
    { name: 'tie', mat: 'silk', f: s.tie, box: [-0.045, 1.03, 0, 0.045, 1.51, 0.18], cell: 0.0026, tris: 1300, paint: flat(0xffffff, 0), uv: 22 },
    { name: 'trousers', mat: 'suit', f: legs(0.002, 1), box: [-0.21, 0.06, -0.17, 0.21, 1.0, 0.14], cell: 0.0055, tris: 3600, paint: wool, uv: 28 },
    { name: 'shoes', mat: 'shoe', f: k.upper, box: [0.03, 0, -0.13, 0.18, 0.13, 0.21], cell: 0.0024, tris: 1600, paint: flat(0x121113), uv: 14, mirror: true },
    { name: 'soles', mat: 'leather', f: k.sole, box: [0.03, -0.01, -0.13, 0.18, 0.03, 0.21], cell: 0.0028, tris: 350, paint: flat(0x1c1815), uv: 14, mirror: true },
    { name: 'gloves', mat: 'leather', f: leather, box: [0.2, 0.66, -0.03, 0.31, 0.925, 0.12], cell: 0.002, tris: 2300, paint: glove, uv: 20, mirror: true },
    { name: 'cuffs', mat: 'cotton', f: cuff, box: [0.21, 0.88, -0.02, 0.305, 0.92, 0.075], cell: 0.0022, tris: 400, paint: flat(0xeeece6), uv: 60, mirror: true },
    { name: 'frames', mat: 'shine', f: hd(g.frame), box: [-0.098, 1.62, -0.035, 0.098, 1.7, 0.145], cell: 0.0013, tris: 3000, paint: flat(0x0b0b0c) },
    { name: 'lenses', mat: 'lens', f: hd(g.lens), box: [-0.085, 1.62, 0.06, 0.085, 1.7, 0.145], cell: 0.0013, tris: 700, paint: (p, _n, _a, c) => void c.setHex(0x0c0d10).lerp(new THREE.Color(0x3a332c), ramp(EYES.y + 0.004, EYES.y - 0.02 * BIG, p.y) * 0.7) },
    { name: 'hinges', mat: 'metal', f: hd(g.metal), box: [-0.08, 1.664, 0.09, 0.08, 1.682, 0.11], cell: 0.0009, tris: 160, paint: flat(0xc8c8cc) },
    { name: 'wire', mat: 'shine', f: wire, box: [-0.094, 1.49, -0.055, -0.045, 1.64, -0.02], cell: 0.001, tris: 1500, paint: flat(0xb8b2a4) }
  ];
}

// ------------------------------------------------------------ the coworker's shirt and trousers

function coworkerParts(F: Face): Part[] {
  const body = chest(-0.003);
  const arm = sleeve(0.002, 1.05);
  const h = hand();
  const k = shoe();
  const SHIRT = 0x3a5270, CHINO = 0x8f7c60;
  const core: Field = (x, y, z) => {
    const a = Math.abs(x);
    let d = body(x, y, z);
    if (d < 0.06) {
      // Loose above the belt where it's tucked in, soft pulls from the arms
      const w = y - 1.05;
      d -= 0.011 * bump(w - 0.05, 0.045);
      d += 0.0048 * bump(w - 0.03, 0.05) * Math.sin(Math.atan2(x, z) * 13 + w * 60 + 2 * noise(x * 9, y * 5, z * 9));
      d += 0.0036 * fold(x * 9, y * 6, z * 9 + 1) + 0.003 * bump(a - 0.14, 0.05) * bump(y - 1.32, 0.08) * Math.sin((a - y) * 130);
    }
    let s = arm(a, y, z);
    if (s < 0.06) s += sleeveFolds(a, y, z, 1.1);
    d = smin(d, s, 0.018);
    d += 0.0015 * bump(a - 0.183 + (y - 1.4) * 0.12, 0.0022) * ramp(1.29, 1.34, y);
    return d;
  };
  const open = (y: number): number => 0.036 * ramp(1.405, 1.5, y);
  const shirt: Field = (x, y, z) => {
    let d = core(x, y, z);
    if (d > 0.05) return d;
    const a = Math.abs(x);
    // The placket down the front, open at the neck; a yoke seam behind; rolled off above the wrist
    if (z > 0) {
      const p = Math.abs(x - 0.0) - 0.0165;
      d -= 0.0017 * ramp(0.0012, -0.0012, p) * ramp(1.44, 1.4, y);
      d += 0.0007 * bump(Math.abs(p + 0.003), 0.0009) * ramp(1.44, 1.4, y);
      d = Math.max(d, -Math.max(a - open(y), 1.405 - y));
    } else d += 0.0012 * bump(y - 1.375, 0.0016);
    d = Math.max(d, 0.064 - Math.hypot(x, z + 0.024) - ramp(1.5, 1.44, y) * 0.07);
    if (a < 0.2) d += 0.016 * ramp(1.052, 1.034, y);
    return Math.max(d, 1.03 - y - (a > 0.2 ? 1 : 0), a > 0.2 ? 1.07 - y : -1);
  };
  const elbowCuff: Field = (x, y, z) => {
    // Sleeve rolled three times over, just under the elbow
    const s = arm(Math.abs(x), y, z) + 0.0009 * Math.sin(y * 60 + z * 90);
    const yy = y - 1.071 - (z + 0.03) * 0.16;
    return smax(Math.abs(s - 0.0035) - 0.0052 + 0.0016 * bump(yy - 0.006, 0.0018) + 0.0014 * bump(yy + 0.008, 0.0016), Math.abs(yy) - 0.021, 0.006);
  };
  const wing = poly([[0.034, 1.487], [0.053, 1.516], [0.079, 1.487], [0.077, 1.408], [0.05, 1.435]]);
  const collar: Field = (x, y, z) => {
    const a = Math.abs(x), rr = Math.hypot(x, z + 0.024);
    const yc = 1.503 - 0.22 * Math.max(0, z + 0.02);
    const stand = Math.max(smax(Math.abs(rr - 0.066 - 0.2 * Math.max(0, yc + 0.012 - y)) - 0.0026, Math.abs(y - yc) - 0.021, 0.003), z - 0.022 - 0.0 * a);
    const s = core(x, y, z);
    const leaf = z > -0.01 ? smax(Math.abs(s - 0.0065 - 0.05 * Math.max(0, y - 1.46)) - 0.0024, wing(a, y), 0.0018) : 1;
    return Math.min(stand, leaf);
  };
  const pocket = poly([[0.066, 1.335], [0.13, 1.338], [0.128, 1.262], [0.098, 1.248], [0.068, 1.26]]);
  const patch: Field = (x, y, z) => { if (z < 0) return 0.05; const d = core(x, y, z), e = pocket(x, y); return smax(Math.abs(d - 0.0008) - 0.0016 + 0.0007 * bump(e + 0.004, 0.0009) + 0.0006 * bump(y - 1.32, 0.0009), e, 0.001); };
  const pips = [1.36, 1.285, 1.21, 1.135];
  const buttons: Field = (x, y, z) => { if (z < 0) return 0.05; const d = core(x, y, z); let e = 1; for (const by of pips) { const r = Math.hypot(x, y - by); e = Math.min(e, smax(Math.abs(d - 0.0028) - 0.0014 - 0.0006 * bump(r - 0.0045, 0.001), r - 0.0056, 0.001)); } return e; };
  const waist = legs(0.0, 0.55);
  const trousers: Field = (x, y, z) => {
    let d = waist(x, y, z);
    if (d > 0.04) return d;
    const a = Math.abs(x);
    d -= 0.0022 * ramp(1.006, 1.01, y);
    if (z > 0) d += 0.0014 * bump(x - 0.012 - 0.35 * Math.max(0, 0.93 - y) ** 1.5, 0.0016) * ramp(0.87, 0.89, y) + 0.0024 * bump(a - 0.118 - (0.99 - y) * 0.35, 0.002) * ramp(0.86, 0.88, y) * ramp(1.004, 0.998, y);
    d += 0.0011 * bump(z + 0.012, 0.0015) * ramp(0.9, 0.85, y);
    return Math.max(d, y - 1.045);
  };
  const beltLine = (y: number): number => Math.abs(y - 1.026) - 0.0158;
  const belt: Field = (x, y, z) => smax(Math.abs(waist(x, 1.026, z) - 0.0052) - 0.0024 + 0.0006 * bump(Math.abs(y - 1.026) - 0.0125, 0.0008), beltLine(y), 0.0015);
  const buckle: Field = (x, y, z) => { if (z < 0) return 0.05; const q = Math.max(Math.abs(x) - 0.0205, Math.abs(y - 1.026) - 0.0185); const w = waist(x, 1.026, z) - 0.0085; return Math.min(smax(Math.abs(q + 0.0022) - 0.0022, Math.abs(w) - 0.0019, 0.001), Math.max(Math.hypot(y - 1.026, w - 0.001) - 0.0016, Math.abs(x + 0.004) - 0.0165)); };
  // Lanyard: a flat ribbon round his neck, the pass on the end of it
  const ribbon: Field = (x, y, z) => {
    const a = Math.abs(x), rr = Math.hypot(x, z + 0.024);
    const s = core(x, y, z);
    const t = (1.47 - y) / 0.27;
    const cx = 0.062 * (1 - Math.min(1, Math.max(0, t))) ** 0.9 + 0.003;
    let e = z > 0 ? smax(Math.abs(s - 0.0034 - 0.0055 * ramp(1.425, 1.385, y)) - 0.0013, Math.max(Math.abs(a - cx) - 0.0062, y - 1.44, 1.2 - y), 0.0006) : 1;
    void rr;
    return e;
  };
  const passZ = (y: number): number => 0.129 + (1.13 - y) * 0.03;
  const box = (x: number, y: number, z: number, cy: number, hw: number, hh: number, hz: number, dz: number): number => { const qx = Math.abs(x) - hw, qy = Math.abs(y - cy) - hh, qz = Math.abs(z - passZ(y) - dz) - hz; return Math.max(Math.hypot(Math.max(qx + 0.003, 0), Math.max(qy + 0.003, 0)) - 0.003, qz); };
  const pass: Field = (x, y, z) => box(x, y, z, 1.135, 0.0285, 0.043, 0.0014, 0);
  const clip: Field = (x, y, z) => Math.min(box(x, y, z, 1.188, 0.0052, 0.012, 0.0024, 0.001), Math.hypot(Math.hypot(x, y - 1.203) - 0.0055, z - passZ(1.2)) - 0.0014);
  const fore = limb(V(ELBOW.x, ELBOW.y + 0.02, ELBOW.z), V(WRIST.x - 0.0005, WRIST.y + 0.01, WRIST.z - 0.002), 0.042, 0.0235, 0.0035);
  const bone = egg(M(0.2795, 0.902, 0.02), 0.007, 0.009, 0.0085);
  const skin = new THREE.Color(F.skin);
  const bare: Field = (x, y, z) => {
    let d = smin(fore(x, y, z), h.f(x, y, z), 0.016);
    d = smin(d, bone(x, y, z), 0.01);
    if (d > 0.02) return d;
    for (const n of h.knuckles) d -= 0.0009 * bump((z - n.z) * 1.0 - (y - n.y) * 0.1, 0.0028) * ramp(n.y - 0.004, n.y + 0.012, y) * ramp(0.88, 0.86, y) * (x > 0.258 ? 1 : 0);
    // The nails: a groove round each
    for (const n of h.nails) { const r = Math.hypot(x - n.at.x, y - n.at.y, z - n.at.z); if (r < 0.012) d += 0.0005 * bump(r - 0.0058, 0.0009); }
    return Math.max(d, y - 1.082);
  };
  const barePaint: Paint = (p, n, ao, c) => {
    c.copy(skin);
    const inside = ramp(0.0, 0.7, -n.x) * ramp(0.87, 0.85, p.y);
    c.lerp(new THREE.Color(0xc08a6c), inside * 0.55);
    for (const q of h.knuckles) c.multiplyScalar(1 - 0.22 * bump(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), 0.008));
    for (const q of h.nails) { const v = V(p.x - q.at.x, p.y - q.at.y, p.z - q.at.z); if (n.dot(q.out) > 0.35) c.lerp(new THREE.Color(0xd8ab94), 0.8 * ramp(0.0062, 0.0045, v.length())); }
    c.multiplyScalar(1 + 0.05 * noise(p.x * 80, p.y * 80, p.z * 80));
    void ao;
  };
  const wrist: Field = (x, y, z) => Math.hypot((x - 0.2575) * 1.02, (z - 0.0235) * 0.98);
  const strap: Field = (x, y, z) => smax(Math.abs(wrist(x, y, z) - 0.0305) - 0.0015, Math.abs(y - 0.915 + (z - 0.024) * 0.05) - 0.0092, 0.001);
  const dial = (x: number, y: number, z: number): [number, number] => [Math.hypot(y - 0.915, z - 0.024), x - 0.2895];
  const watch: Field = (x, y, z) => { const [r, w] = dial(x, y, z); return Math.min(smax(r - 0.0185, Math.abs(w) - 0.0042, 0.0014), Math.hypot(y - 0.915, z - 0.0445, (w) * 1.2) - 0.0022); };
  const face: Field = (x, y, z) => { const [r, w] = dial(x, y, z); return Math.max(r - 0.0155, Math.abs(w - 0.0042) - 0.0006); };
  const left = (f: Field): Field => (x, y, z) => f(-x, y, z);
  const cotton = flat(SHIRT);
  return [
    { name: 'shirt', mat: 'cotton', f: shirt, box: [-0.33, 1.02, -0.17, 0.33, 1.55, 0.18], cell: 0.0046, tris: 9000, paint: (p, n, ao, c) => { cotton(p, n, ao, c); }, uv: 60 },
    { name: 'cuffs', mat: 'cotton', f: elbowCuff, box: [0.18, 1.03, -0.11, 0.33, 1.11, 0.05], cell: 0.003, tris: 800, paint: flat(0x40597a), uv: 60, mirror: true },
    { name: 'collar', mat: 'cotton', f: collar, box: [-0.1, 1.39, -0.11, 0.1, 1.55, 0.13], cell: 0.0024, tris: 1500, paint: flat(0x40597a), uv: 60 },
    { name: 'pocket', mat: 'cotton', f: patch, box: [0.05, 1.23, 0.03, 0.15, 1.35, 0.17], cell: 0.002, tris: 500, paint: cotton, uv: 60 },
    { name: 'buttons', mat: 'shine', f: buttons, box: [-0.01, 1.12, 0.04, 0.01, 1.37, 0.17], cell: 0.0011, tris: 500, paint: flat(0xdfe3e6) },
    { name: 'trousers', mat: 'suit', f: trousers, box: [-0.21, 0.06, -0.17, 0.21, 1.06, 0.14], cell: 0.0055, tris: 5000, paint: flat(CHINO, 0.06), uv: 34 },
    { name: 'belt', mat: 'leather', f: belt, box: [-0.2, 1.0, -0.15, 0.2, 1.05, 0.14], cell: 0.0028, tris: 1000, paint: flat(0x3a2416), uv: 16 },
    { name: 'buckle', mat: 'metal', f: buckle, box: [-0.03, 1.0, 0.05, 0.03, 1.05, 0.14], cell: 0.0014, tris: 500, paint: flat(0xb9b4a8) },
    { name: 'shoes', mat: 'shoe', f: k.upper, box: [0.03, 0, -0.13, 0.18, 0.13, 0.21], cell: 0.0024, tris: 1600, paint: flat(0x4a2c1a, 0.12), uv: 14, mirror: true },
    { name: 'soles', mat: 'leather', f: k.sole, box: [0.03, -0.01, -0.13, 0.18, 0.03, 0.21], cell: 0.0028, tris: 350, paint: flat(0x1c1512), uv: 14, mirror: true },
    { name: 'arms', mat: 'skin', f: bare, box: [0.19, 0.66, -0.09, 0.31, 1.13, 0.12], cell: 0.0021, tris: 3300, paint: barePaint, uv: 18, mirror: true },
    { name: 'lanyard', mat: 'cotton', f: ribbon, box: [-0.1, 1.19, -0.11, 0.1, 1.53, 0.17], cell: 0.0017, tris: 1300, paint: flat(0xb3261c), uv: 80 },
    { name: 'clip', mat: 'metal', f: clip, box: [-0.012, 1.17, 0.11, 0.012, 1.215, 0.14], cell: 0.0011, tris: 350, paint: flat(0xc8c8cc) },
    {
      name: 'pass', mat: 'shine', f: pass, box: [-0.035, 1.085, 0.115, 0.035, 1.185, 0.14], cell: 0.0016, tris: 300,
      paint: flat(0xe8e8e4)
    },
    { name: 'strap', mat: 'leather', f: left(strap), box: [-0.295, 0.9, -0.015, -0.22, 0.93, 0.062], cell: 0.0017, tris: 500, paint: flat(0x2a1a12), uv: 20 },
    { name: 'watch', mat: 'metal', f: left(watch), box: [-0.299, 0.89, 0.0, -0.279, 0.94, 0.05], cell: 0.0013, tris: 500, paint: flat(0xb9b9be) },
    { name: 'dial', mat: 'shine', f: left(face), box: [-0.297, 0.89, 0.0, -0.289, 0.94, 0.05], cell: 0.0009, tris: 900, paint: (p, _n, _a, c) => { const y = p.y - 0.915, z = p.z - 0.024, r = Math.hypot(y, z), a = Math.atan2(y, z); c.setHex(0xe6e4dc); if (r > 0.0118 && Math.cos(a * 12) > 0.86) c.setHex(0x1a1a1c); if (Math.abs(z) < 0.0008 && y > 0 && y < 0.011) c.setHex(0x1a1a1c); if (Math.abs(y) < 0.001 && z > 0 && z < 0.008) c.setHex(0x1a1a1c); } }
  ];
}

/** The open neck of him under his shirt. */
export function openNeck(): Field {
  const t = chest(-0.012);
  return (x, y, z) => Math.max(smin(t(x, y, z), Math.hypot(x, z + 0.024) - 0.056 - 0.3 * Math.max(0, 1.47 - y), 0.03) + 0.002 * bump(x, 0.006) * ramp(1.46, 1.42, y) + 0.06 * ramp(1.45, 1.53, y), y - 1.54, 1.37 - y, -z - 0.01);
}

export function bodyParts(who: 'enemy' | 'coworker', F: Face): Part[] {
  return who === 'enemy' ? enemyParts() : coworkerParts(F);
}
