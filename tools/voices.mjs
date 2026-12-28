// Draws the men's voices (public/audio/fx/yell-*.wav and so on): nobody recorded, a throat worked out by hand.
// A glottis (pulses, never two alike, roughened when he strains), breath, five resonances that move the way
// the mouth does for the sounds of the word, then the push of a shout: driven a little, and a short room.
//   node tools/voices.mjs [out folder]
import fs from 'node:fs';
import path from 'node:path';
const SR = 22050;
const OUT = process.argv[2] ?? 'public/audio/fx';
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => rnd() + rnd() + rnd() + rnd() - 2;

/** The mouth: [F1, F2, F3], open to shut. */
const M = {
  a: [810, 1240, 2560], ae: [740, 1650, 2500], e: [560, 1880, 2600], i: [360, 2150, 2800], o: [560, 880, 2450],
  u: [390, 960, 2300], uh: [640, 1190, 2450], r: [430, 1180, 1620], m: [270, 1080, 2250], n: [290, 1600, 2600], er: [500, 1380, 1750], gg: [300, 2050, 2450]
};

/**
 * keys: [t, mouth, pitch Hz, voicing 0..1, breath 0..1, rough 0..1], run between smoothly.
 * hits: [t, length, Hz, Q, gain] - the noise of a consonant.
 */
function say({ len, keys, hits = [], size = 1, drive = 2.2, room = 0.16, s = 7, tense = 0.75 }) {
  seed = s * 7919 + 13;
  const n = Math.round((len + 0.22) * SR);
  const out = new Float32Array(n);
  const at = (t) => {
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
    const a = keys[i], b = keys[i + 1];
    const k = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
    const q = k * k * (3 - 2 * k);
    const mix = (x, y) => x + (y - x) * q;
    const A = M[a[1]], B = M[b[1]];
    return { F: [0, 1, 2].map((j) => mix(A[j], B[j]) * size), f0: mix(a[2], b[2]), v: mix(a[3], b[3]), h: mix(a[4], b[4]), r: mix(a[5], b[5]) };
  };
  // resonators, one after another
  keys = [...keys.slice(0, -1), keys.at(-1).map((v, i) => (i === 4 ? 0 : v))];
  const st = Array.from({ length: 5 }, () => ({ a: 0, b: 0, c: 0, y1: 0, y2: 0 }));
  const BW = [120, 115, 150, 230, 330];
  const tune = (F, open) => [...F, 3500 * size, 4500 * size].forEach((f, j) => {
    const bw = BW[j] * (1 + 0.35 * open);
    const r = Math.exp((-Math.PI * bw) / SR);
    const o = st[j];
    o.c = -r * r;
    o.b = 2 * r * Math.cos((2 * Math.PI * f) / SR);
    o.a = 1 - o.b - o.c;
  });
  // the glottal pulse: opens slowly, snaps shut
  const tp = 0.46 - 0.08 * tense, te = tp * 1.28, ta = 0.05 - 0.035 * tense;
  const grow = 2.4;
  const Ee = -Math.exp(grow * te) * Math.sin((Math.PI * te) / tp);
  const pulse = (p) => (p < te ? (Math.exp(grow * p) * Math.sin((Math.PI * p) / tp)) / Ee : -Math.exp(-(p - te) / ta) * (1 - (p - te) / (1 - te)));
  let ph = 0, cyc = 0, jit = 1, amp = 1, drift = 0, hp = 0, last = 0, c = at(0);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    if (i % 24 === 0) { c = at(t); tune(c.F, c.v); drift = drift * 0.985 + gauss() * 0.0028; }
    ph += (c.f0 * jit * (1 + drift + 0.012 * Math.sin(6.2832 * 5.6 * t))) / SR;
    if (ph >= 1) {
      ph -= 1;
      cyc++;
      jit = 1 + gauss() * (0.008 + 0.045 * c.r);
      // roughness: every other fold beats weak, and now and then one hardly at all
      amp = (1 + gauss() * (0.05 + 0.18 * c.r)) * (cyc % 2 ? 1 : 1 - 0.55 * c.r) * (rnd() < 0.12 * c.r ? 0.35 : 1);
    }
    const g = c.v > 0.003 ? pulse(ph) * amp * c.v : 0;
    const nz = gauss() * 0.5;
    const air = nz * c.h * (c.v > 0.05 ? 0.35 + 0.65 * (ph < te ? 1 : 0.3) : 1);
    let x = -g * 0.9 + air * 0.55;
    for (const o of st) { const y = o.a * x + o.b * o.y1 + o.c * o.y2; o.y2 = o.y1; o.y1 = y; x = y; }
    // (nothing under the chest; a lift where a shout carries)
    hp += (x - hp) * 0.028;
    const y = x - hp;
    out[i] = y * 0.45 + 1.5 * (y - last);
    last = y;
  }
  for (const [t0, d, f, q, g] of hits) {
    let l = 0, b = 0;
    const w = 2 * Math.sin((Math.PI * Math.min(f, SR / 6.5)) / SR);
    for (let i = Math.round(t0 * SR); i < Math.min(n, (t0 + d) * SR); i++) {
      const k = (i / SR - t0) / d;
      const hh = gauss() - l - b / q;
      b += w * hh; l += w * b;
      out[i] += b * g * Math.min(1, k * 12) * (1 - k) ** 1.5 * 6;
    }
  }
  let rms = 0, cnt = 0;
  for (const v of out) if (Math.abs(v) > 1e-4) { rms += v * v; cnt++; }
  rms = Math.sqrt(rms / Math.max(1, cnt));
  for (let i = 0; i < n; i++) out[i] = Math.tanh((out[i] / rms) * 0.32 * drive) / Math.tanh(drive);
  // the room round him
  const dry = out.slice();
  for (const [ms, k] of [[13, 0.6], [23, -0.5], [37, 0.42], [58, -0.32], [83, 0.22], [117, 0.15]]) {
    const d = Math.round((ms / 1000) * SR);
    let lp = 0;
    for (let i = d; i < n; i++) { lp += (dry[i - d] - lp) * 0.4; out[i] += lp * k * room; }
  }
  let pk = 0;
  for (const v of out) pk = Math.max(pk, Math.abs(v));
  const fade = Math.round(0.05 * SR);
  for (let i = 0; i < n; i++) out[i] *= (0.89 / pk) * Math.min(1, i / 60) * Math.min(1, (n - 1 - i) / fade);
  return out;
}
function wav(name, d) {
  const b = Buffer.alloc(44 + d.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + d.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(d.length * 2, 40);
  d.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  fs.writeFileSync(path.join(OUT, `${name}.wav`), b);
  console.log(name, (d.length / SR).toFixed(2) + ' s', (b.length / 1024).toFixed(0) + ' kB');
}

const hey = (p, long = 1) => [[0, 'e', p * 0.9, 0, 0.0, 0], [0.03, 'e', p, 0, 0.9, 0], [0.1, 'e', p * 1.12, 0.35, 0.7, 0.1], [0.14, 'e', p * 1.42, 1, 0.12, 0.2], [0.14 + 0.13 * long, 'e', p * 1.4, 1, 0.12, 0.3], [0.14 + 0.24 * long, 'i', p * 1.28, 0.95, 0.12, 0.35], [0.14 + 0.36 * long, 'i', p * 1.02, 0.7, 0.12, 0.4], [0.14 + 0.44 * long, 'i', p * 0.8, 0, 0.1, 0.5]];
const L = {
  // "Hey!" - three men
  'yell-1': { len: 0.58, keys: hey(150), size: 0.97, s: 3 },
  'yell-2': { len: 0.68, keys: hey(178, 1.15), size: 1.04, s: 11, tense: 0.85 },
  // "Oi!"
  'yell-3': { len: 0.56, size: 0.98, s: 5, keys: [[0, 'o', 150, 0, 0.1, 0], [0.035, 'o', 185, 0.9, 0.1, 0.2], [0.2, 'o', 236, 1, 0.1, 0.3], [0.33, 'i', 222, 1, 0.12, 0.3], [0.46, 'i', 178, 0.8, 0.14, 0.4], [0.55, 'i', 125, 0, 0.1, 0.5]] },
  // "There!"
  'yell-4': { len: 0.52, size: 1, s: 17, keys: [[0, 'n', 140, 0, 0.1, 0], [0.03, 'n', 150, 0.35, 0.2, 0], [0.075, 'n', 170, 0.45, 0.2, 0.1], [0.13, 'e', 225, 1, 0.1, 0.25], [0.3, 'ae', 215, 1, 0.12, 0.4], [0.42, 'er', 160, 0.65, 0.12, 0.45], [0.51, 'er', 110, 0, 0.1, 0.5]], hits: [[0, 0.07, 3200, 1, 0.06]] },
  // The same, off a bigger man, dragged out
  'yell-5': { len: 0.66, size: 0.95, s: 23, tense: 0.85, keys: [[0, 'n', 120, 0, 0.1, 0], [0.03, 'n', 130, 0.35, 0.2, 0], [0.08, 'n', 145, 0.45, 0.2, 0.1], [0.14, 'e', 192, 1, 0.1, 0.35], [0.36, 'ae', 198, 1, 0.12, 0.5], [0.53, 'er', 150, 0.7, 0.12, 0.55], [0.65, 'er', 98, 0, 0, 0.6]], hits: [[0, 0.075, 3000, 1, 0.06]] },
  // No word in it: a roar as he comes
  'yell-6': { len: 0.72, size: 0.94, s: 29, tense: 0.95, drive: 2.9, keys: [[0, 'r', 130, 0, 0.2, 0.3], [0.05, 'r', 150, 0.7, 0.2, 0.6], [0.17, 'a', 205, 1, 0.2, 0.75], [0.42, 'a', 222, 1, 0.22, 0.9], [0.6, 'uh', 165, 0.7, 0.25, 0.9], [0.71, 'uh', 100, 0, 0.2, 1]] },
  // Hurt: an open "aagh" that cracks
  'pain-1': { len: 0.86, size: 1, s: 31, tense: 0.95, drive: 2.7, keys: [[0, 'uh', 170, 0, 0.2, 0.2], [0.05, 'ae', 230, 0.9, 0.15, 0.3], [0.17, 'a', 365, 1, 0.12, 0.35], [0.4, 'a', 345, 1, 0.16, 0.6], [0.47, 'a', 255, 0.85, 0.25, 0.9], [0.62, 'a', 225, 0.75, 0.25, 0.8], [0.85, 'uh', 120, 0, 0.18, 1]] },
  'pain-2': { len: 0.6, size: 0.95, s: 37, tense: 0.9, drive: 2.5, keys: [[0, 'n', 150, 0, 0, 0.3], [0.03, 'n', 170, 0.4, 0.04, 0.4], [0.1, 'ae', 270, 1, 0.12, 0.4], [0.27, 'a', 285, 1, 0.16, 0.65], [0.42, 'uh', 190, 0.65, 0.25, 0.9], [0.59, 'uh', 105, 0, 0.2, 1]] },
  'pain-3': { len: 1.02, size: 1.05, s: 41, tense: 0.95, drive: 2.7, keys: [[0, 'a', 200, 0, 0.3, 0.1], [0.07, 'a', 300, 0.9, 0.15, 0.2], [0.2, 'a', 430, 1, 0.12, 0.3], [0.55, 'a', 402, 1, 0.16, 0.45], [0.75, 'ae', 300, 0.85, 0.22, 0.7], [1.01, 'uh', 150, 0, 0.2, 1]] },
  // The wind knocked out of him
  'oof-1': { len: 0.26, size: 0.97, s: 43, tense: 0.4, drive: 1.6, keys: [[0, 'uh', 150, 0, 0.3, 0.2], [0.02, 'uh', 172, 1, 0.35, 0.35], [0.1, 'o', 135, 0.7, 0.5, 0.6], [0.17, 'u', 98, 0.15, 0.55, 0.8], [0.25, 'u', 80, 0, 0, 1]] },
  'oof-2': { len: 0.3, size: 1.03, s: 47, tense: 0.5, drive: 1.7, keys: [[0, 'uh', 170, 0, 0.5, 0.2], [0.025, 'uh', 195, 1, 0.4, 0.4], [0.12, 'uh', 150, 0.75, 0.45, 0.7], [0.2, 'uh', 105, 0.1, 0.5, 0.8], [0.29, 'uh', 85, 0, 0, 1]] },
  'oof-3': { len: 0.22, size: 0.93, s: 53, tense: 0.45, drive: 1.7, keys: [[0, 'er', 130, 0, 0.1, 0.4], [0.018, 'uh', 150, 1, 0.25, 0.6], [0.1, 'uh', 118, 0.6, 0.35, 0.8], [0.21, 'u', 78, 0, 0, 1]] },
  // Teeth together, everything he's got into it
  'strain-1': { len: 0.62, size: 0.97, s: 59, tense: 0.9, drive: 2, keys: [[0, 'er', 118, 0, 0.1, 0.5], [0.06, 'er', 132, 0.7, 0.12, 0.7], [0.3, 'uh', 156, 0.9, 0.14, 0.9], [0.46, 'er', 145, 0.6, 0.2, 0.9], [0.61, 'er', 105, 0, 0.3, 1]] },
  'strain-2': { len: 0.5, size: 1.02, s: 61, tense: 0.9, drive: 2, keys: [[0, 'n', 125, 0, 0, 0.5], [0.05, 'n', 140, 0.45, 0.04, 0.7], [0.2, 'uh', 172, 0.95, 0.12, 0.85], [0.35, 'uh', 160, 0.65, 0.3, 0.9], [0.49, 'uh', 110, 0, 0.35, 1]] },
  // Down and dazed
  'groan-1': { len: 0.95, size: 0.98, s: 67, tense: 0.3, drive: 1.4, keys: [[0, 'uh', 105, 0, 0.12, 0.3], [0.13, 'uh', 122, 0.6, 0.12, 0.35], [0.4, 'o', 116, 0.7, 0.12, 0.5], [0.7, 'u', 96, 0.4, 0.14, 0.8], [0.94, 'u', 78, 0, 0.12, 1]] },
  // All the way down the stairwell: it cracks, he snatches a breath, and goes again
  'fall-1': { len: 3.9, size: 1.02, s: 71, tense: 0.95, drive: 2.6, room: 0.3, keys: [[0, 'a', 200, 0, 0.2, 0.1], [0.06, 'a', 300, 0.9, 0.12, 0.2], [0.24, 'a', 440, 1, 0.1, 0.2], [1.25, 'a', 405, 1, 0.14, 0.4], [1.5, 'ae', 290, 0.7, 0.2, 0.8], [1.58, 'uh', 220, 0, 0.1, 0.5], [1.66, 'uh', 220, 0, 0.55, 0], [1.8, 'uh', 230, 0, 0.2, 0], [1.86, 'a', 320, 0.9, 0.12, 0.2], [2.05, 'a', 452, 1, 0.1, 0.25], [3.2, 'a', 385, 1, 0.16, 0.5], [3.88, 'uh', 230, 0, 0.2, 0.9]] }
};
for (const [n, o] of Object.entries(L)) wav(n, say(o));
