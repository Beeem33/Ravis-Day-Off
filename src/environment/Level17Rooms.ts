import * as THREE from 'three';
import { LabKit, cutPrint, flesh, kitFinishes, labSet, packSheet, text as line, triangle, type Draw, type KitSet, type P3 } from './LabKit';
import { C, dice, glassware, jar, LIQUIDS } from './LabProps';

/**
 * Level17Rooms — what's stood about in the B-7 rooms that anybody looks at
 * twice: the specimen lab's consoles, pumps and jars, the canteen with its
 * servery and its tables, and the forklift. All of it made of the
 * laboratory's own parts (see LabKit), so a roomful folds down to a mesh a
 * finish; what's printed on the canteen's things is on a sheet of its own.
 */

const TAU = Math.PI * 2;
const HP = Math.PI / 2;

// ------------------------------------------------------------- what's printed

/** (these all say where the middle of the line goes) */
const text: typeof line = (g, ...a) => {
  g.textBaseline = 'middle';
  line(g, ...a);
};
const poster = (bg: string, fg: string, big: string[], small: string, art: Draw): Draw => (g, w, h) => {
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  art(g, w, h);
  big.forEach((s, i) => text(g, s, w / 2, h * 0.66 + i * w * 0.15, w * 0.135, fg));
  text(g, small, w / 2, h * 0.95, w * 0.052, fg, 'normal');
};
const strip = (s: string, bg: string, fg: string, size = 0.62): Draw => (g, w, h) => {
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  text(g, s, w / 2, h * 0.52, h * size, fg);
};

const PRINTS = {
  hands: [200, 280, poster('#1d5f8a', '#f2f6f4', ['WASH', 'YOUR HANDS'], 'THEN WASH THEM AGAIN', (g, w, h) => {
    g.fillStyle = '#e8b48c';
    for (const s of [-1, 1]) {
      g.save();
      g.translate(w / 2 + s * 30, h * 0.32);
      g.rotate(s * 0.35);
      g.beginPath();
      g.ellipse(0, 10, 22, 30, 0, 0, TAU);
      g.fill();
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.roundRect(-20 + i * 10.5, -44 + Math.abs(i - 1.5) * 5, 8.5, 42, 4);
        g.fill();
      }
      g.restore();
    }
    g.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 22; i++) {
      g.beginPath();
      g.arc(w * (0.2 + 0.6 * ((i * 0.618) % 1)), h * (0.16 + 0.36 * ((i * 0.37) % 1)), 3 + (i % 4) * 2.4, 0, TAU);
      g.fill();
    }
  })],
  shift: [200, 280, poster('#e2b21c', '#1a1712', ['EAT UP', 'SHIFT\u2019S NOT OVER'], 'THE MANAGEMENT IS WATCHING THE CLOCK', (g, w, h) => {
    g.strokeStyle = '#1a1712';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(w / 2, h * 0.32, 52, 0, TAU);
    g.stroke();
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(w / 2, h * 0.32 - 36);
    g.lineTo(w / 2, h * 0.32);
    g.lineTo(w / 2 + 26, h * 0.32 + 14);
    g.stroke();
    g.fillStyle = '#1a1712';
    g.fillRect(22, h * 0.2, 6, 74);
    for (let i = 0; i < 3; i++) g.fillRect(16 + i * 7, h * 0.2 - 22, 4, 28);
    g.beginPath();
    g.ellipse(w - 24, h * 0.2 - 6, 10, 18, 0, 0, TAU);
    g.fill();
    g.fillRect(w - 27, h * 0.2, 6, 74);
  })],
  spill: [200, 280, poster('#c2331f', '#fff4e4', ['A SPILL', 'IS A TRAP'], 'MOP IT. REPORT IT. DENY IT.', (g, w, h) => {
    triangle(g, w / 2, h * 0.32, 74, '#fff4e4', '#1a1712');
    g.strokeStyle = '#1a1712';
    g.lineWidth = 9;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(w / 2 - 6, h * 0.3);
    g.lineTo(w / 2 + 14, h * 0.36);
    g.lineTo(w / 2 - 4, h * 0.42);
    g.moveTo(w / 2 + 14, h * 0.36);
    g.lineTo(w / 2 + 30, h * 0.42);
    g.stroke();
    g.fillStyle = '#1a1712';
    g.beginPath();
    g.arc(w / 2 - 12, h * 0.27, 8, 0, TAU);
    g.fill();
  })],
  greens: [200, 280, poster('#2d6a3c', '#f4f0dc', ['GREENS', 'KEEP YOU LOYAL'], 'FRESH* EVERY TUESDAY   *RECENT', (g, w, h) => {
    for (let i = 0; i < 9; i++) {
      g.fillStyle = ['#7ac04a', '#5aa038', '#9ad85a'][i % 3];
      g.beginPath();
      g.arc(w / 2 + Math.cos(i * 2.4) * 34, h * 0.27 + Math.sin(i * 2.4) * 24, 26, 0, TAU);
      g.fill();
    }
    g.fillStyle = '#c8e08a';
    g.fillRect(w / 2 - 13, h * 0.34, 26, 48);
  })],
  snax: [256, 72, strip('SNAX', '#d3221a', '#ffe45a', 0.86)],
  fizz: [256, 72, strip('FIZZ-O', '#1a4ad0', '#eafcff', 0.8)],
  cold: [256, 72, strip('ICE COLD', '#0e6a9a', '#eafcff', 0.66)],
  till: [128, 56, strip('6.70', '#04120a', '#5dffa0', 0.72)],
  micro: [128, 48, strip('02:47', '#050a0a', '#58e0ff', 0.76)],
  pay: [128, 56, strip('CASH ONLY', '#f2f0e6', '#a01a12', 0.4)],
  tagA: [96, 40, strip('CURRY 3.50', '#f6f2e2', '#1a1a1a', 0.42)],
  tagB: [96, 40, strip('CHIPS 1.20', '#f6f2e2', '#1a1a1a', 0.42)],
  tagC: [96, 40, strip('USUAL 2.80', '#f6f2e2', '#1a1a1a', 0.42)],
  ketchup: [48, 64, strip('RED', '#fff', '#b8140e', 0.32)],
  bins: [160, 56, strip('SCRAPE HERE', '#2d6a3c', '#fff', 0.4)],
  wet: [96, 128, (g, w, h) => {
    g.fillStyle = '#e8c21c';
    g.fillRect(0, 0, w, h);
    triangle(g, w / 2, h * 0.27, 22, '#fff', '#1a1712');
    text(g, 'WET', w / 2, h * 0.72, 26, '#1a1712');
    text(g, 'FLOOR', w / 2, h * 0.9, 22, '#1a1712');
  }],
  clock: [128, 128, (g, w, h) => {
    g.fillStyle = '#f4f2ea';
    g.beginPath();
    g.arc(w / 2, h / 2, w / 2 - 1, 0, TAU);
    g.fill();
    g.strokeStyle = '#1a1a1a';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * TAU;
      g.lineWidth = i % 5 ? 1 : 3.4;
      const r = i % 5 ? 55 : 49;
      g.beginPath();
      g.moveTo(w / 2 + Math.sin(a) * r, h / 2 - Math.cos(a) * r);
      g.lineTo(w / 2 + Math.sin(a) * 59, h / 2 - Math.cos(a) * 59);
      g.stroke();
    }
    g.lineCap = 'round';
    for (const [a, l, t] of [[1.46, 30, 6], [4.92, 46, 4]]) {
      g.lineWidth = t;
      g.beginPath();
      g.moveTo(w / 2, h / 2);
      g.lineTo(w / 2 + Math.sin(a) * l, h / 2 - Math.cos(a) * l);
      g.stroke();
    }
    g.fillStyle = '#c2221a';
    g.beginPath();
    g.arc(w / 2, h / 2, 5, 0, TAU);
    g.fill();
  }],
  // The forklift's
  load: [160, 72, (g, w, h) => {
    g.fillStyle = '#15171a';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#f2c21c';
    g.lineWidth = 3;
    g.strokeRect(3, 3, w - 6, h - 6);
    text(g, 'MAX LOAD', w / 2, 22, 17, '#f2c21c');
    text(g, '2500 kg', w / 2, 50, 27, '#ffffff');
  }],
  truck: [320, 72, (g, w, h) => {
    g.fillStyle = '#17191c';
    g.fillRect(0, 0, w, h);
    text(g, 'CALAMITY', w * 0.4, h * 0.31, 28, '#ffffff');
    text(g, 'LOGISTICS', w * 0.4, h * 0.72, 28, '#ffffff');
    text(g, '07', w * 0.89, h * 0.53, 46, '#f2b21c');
  }],
  stripes: [256, 48, (g, w, h) => {
    g.fillStyle = '#f0b81a';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#17181a';
    for (let x = -48; x < w; x += 43) {
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + 21, h);
      g.lineTo(x + 21 + h, 0);
      g.lineTo(x + h, 0);
      g.fill();
    }
  }],
  dash: [160, 72, (g, w, h) => {
    g.fillStyle = '#05080a';
    g.fillRect(0, 0, w, h);
    text(g, '84%', 42, 28, 26, '#6bff9a');
    text(g, '1204.6 h', 112, 26, 18, '#9adfff', 'normal');
    for (let i = 0; i < 10; i++) {
      g.fillStyle = i < 8 ? '#6bff9a' : '#1c3a28';
      g.fillRect(12 + i * 14, 48, 10, 13);
    }
  }]
} as const satisfies Record<string, readonly [number, number, Draw]>;
type RoomPrint = keyof typeof PRINTS;

let set: KitSet<RoomPrint> | null = null;
/** The laboratory's finishes, with these rooms' own printing. */
function roomSet(): KitSet<RoomPrint> {
  if (set) return set;
  const sheet = packSheet(PRINTS as unknown as Record<string, [number, number, Draw]>, 1024, 1024);
  const lab = labSet().mats;
  const own = kitFinishes((lab.satin as THREE.MeshStandardMaterial).envMap!, sheet.tex);
  set = { mats: { ...lab, label: own.label, lit: own.lit }, print: (g, n) => cutPrint(g, sheet.where.get(n)!) };
  return set;
}
export type RoomKit = LabKit<RoomPrint>;
export const roomKit = (): RoomKit => new LabKit<RoomPrint>(roomSet());

/** The same parts under either sheet of printing: for what's got nothing printed on it. */
type AnyKit = LabKit<any>;

// ------------------------------------------------------------- the lab

/** One tank's control desk, 1.4 wide, its top at 0.76; whoever's at it sits on +Z. `x` 0.02 to 0.68 of its back is instruments, the rest is left for a screen. */
export function tankConsole(k: LabKit, glow: number): void {
  k.box('satin', C.dark, 1.4, 0.036, 0.72, 0, 0.742, 0, 0, 0, 0, 0.01);
  k.box('metal', C.steel, 1.41, 0.012, 0.73, 0, 0.724, 0, 0, 0, 0, 0.003);
  for (const s of [-1, 1]) {
    k.box('satin', C.enamel, 0.34, 0.6, 0.62, s * 0.51, 0.41, -0.03, 0, 0, 0, 0.012);
    k.box('satin', C.black, 0.31, 0.1, 0.56, s * 0.51, 0.05, -0.03, 0, 0, 0, 0);
    if (s > 0) {
      for (let i = 0; i < 3; i++) {
        k.box('satin', C.enamel, 0.31, 0.175, 0.016, 0.51, 0.61 - i * 0.187, 0.287, 0, 0, 0, 0.005);
        k.rod('metal', C.steel, [0.44, 0.64 - i * 0.187, 0.315], [0.58, 0.64 - i * 0.187, 0.315], 0.006, 7);
        for (const e of [0.45, 0.57]) k.rod('metal', C.steel, [e, 0.64 - i * 0.187, 0.29], [e, 0.64 - i * 0.187, 0.315], 0.005, 6);
      }
    } else {
      k.print('vent', 0.27, 0.2, -0.51, 0.52, 0.2815);
      k.leds([0x5dff7a, 0x5dff7a, 0xffb040, 0x5dff7a], -0.56, 0.35, 0.2815, 0.03, 0.014, 0.01);
      k.print('barcode', 0.1, 0.05, -0.51, 0.24, 0.2815);
    }
  }
  k.box('satin', C.enamelDark, 0.7, 0.5, 0.02, 0, 0.47, -0.28, 0, 0, 0, 0.004);
  // The bank of instruments at the back, leaning to whoever's sat there
  k.box('satin', C.enamelDark, 0.68, 0.36, 0.16, 0.35, 0.93, -0.27, 0, 0, 0, 0.012);
  k.in(0.35, 0.94, -0.17, -0.22, 0, 0, () => {
    k.box('satin', 0x4c575a, 0.66, 0.36, 0.03, 0, 0, 0, 0, 0, 0, 0.008);
    k.print('scan', 0.27, 0.158, -0.165, 0.075, 0.0165, 0, 0, 0, true);
    k.box('metal', C.steel, 0.29, 0.008, 0.008, -0.165, 0.158, 0.017, 0, 0, 0, 0);
    k.box('metal', C.steel, 0.29, 0.008, 0.008, -0.165, -0.008, 0.017, 0, 0, 0, 0);
    for (const [n, x] of [['temp', 0.06], ['bar', 0.165], ['psi', 0.27]] as const) {
      k.print(n, 0.088, 0.088, x, 0.1, 0.0165);
      k.ring('metal', C.steel, 0.046, 0.006, x, 0.1, 0.017, 0, 0, 0, 18, 5);
    }
    for (let i = 0; i < 6; i++) {
      k.box('satin', C.black, 0.012, 0.09, 0.004, 0.03 + i * 0.05, -0.02, 0.016, 0, 0, 0, 0);
      k.box('metal', C.steel, 0.026, 0.014, 0.016, 0.03 + i * 0.05, -0.045 + ((i * 7) % 5) * 0.012, 0.022, 0, 0, 0, 0.003);
    }
    k.leds(Array.from({ length: 9 }, (_, i) => (i % 4 === 3 ? 0xffb040 : glow)), -0.29, -0.05, 0.0165, 0.03, 0.018, 0.012);
    for (let i = 0; i < 8; i++) k.box('satin', i === 7 ? C.red : [0x9aa4a8, 0xc8b060][i % 2], 0.026, 0.02, 0.012, -0.285 + i * 0.036, -0.105, 0.02, 0, 0, 0, 0.004);
    for (let i = 0; i < 4; i++) k.cyl('satin', C.black, 0.017, 0.02, 0.022, 0.07 + i * 0.068, -0.12, 0.024, HP, 0, 0, 12);
  });
  // The big red one, under its lid; the keys
  k.box('satin', C.yellow, 0.09, 0.03, 0.09, 0.58, 0.775, 0.1, 0, 0, 0, 0.005);
  k.turn('satin', 0xc01810, [[0, 0.03], [0.022, 0.028], [0.03, 0.016], [0.03, 0]], 0.58, 0.79, 0.1, 16);
  k.box('satin', C.black, 0.46, 0.02, 0.16, -0.16, 0.77, 0.2, 0.04, 0, 0, 0.006);
  for (let j = 0; j < 4; j++) for (let i = 0; i < 13; i++) k.box('satin', (i * 5 + j) % 13 ? 0x59646a : C.orange, 0.028, 0.008, 0.028, -0.36 + i * 0.033 + j * 0.005, 0.783 - j * 0.0014, 0.148 + j * 0.035, 0.04, 0, 0, 0);
  k.in(0.32, 0.76, 0.18, 0, -0.25, 0, () => k.print('noteC', 0.15, 0.21, 0, 0.002, 0, -HP));
}

/** The pump a tank's lines come to, on the wall at z = 0, 0.6 wide: its motor, its filters, its dials. */
export function tankPump(k: LabKit, colour: number): void {
  k.box('satin', C.enamelDark, 0.62, 0.66, 0.05, 0, 0.72, 0.03, 0, 0, 0, 0.008);
  for (const x of [-0.27, 0.27]) for (const y of [0.44, 1.0]) k.bolt(x, y, 0.058, 0.012, 0, 0, true);
  k.turn('satin', C.blue, [[0, -0.17], [0.075, -0.165], [0.09, -0.14], [0.09, 0.12], [0.07, 0.15], [0, 0.155]], -0.05, 0.56, 0.17, 18, 0, 0, HP);
  for (let i = 0; i < 9; i++) k.ring('satin', C.blue, 0.093, 0.0045, -0.17 + i * 0.028, 0.56, 0.17, 0, HP, 0, 18, 4);
  k.turn('metal', C.gun, [[0, 0], [0.1, 0], [0.11, 0.02], [0.11, 0.07], [0.06, 0.1], [0, 0.1]], 0.12, 0.56, 0.17, 18, 0, 0, -HP);
  for (const s of [-1, 1]) {
    // Two filter bowls with what's come out of the tank in them
    k.turn('metal', C.steel, [[0, 0.16], [0.06, 0.16], [0.062, 0.12], [0, 0.12]], s * 0.13 - 0.06, 0.78, 0.13, 16);
    k.turn('fluid', colour, [[0, 0.0], [0.035, 0.004], [0.046, 0.03], [0.046, 0.11], [0, 0.11]], s * 0.13 - 0.06, 0.78, 0.13, 14);
    k.turn('glass', 0, [[0, -0.008], [0.04, -0.004], [0.053, 0.026], [0.053, 0.12]], s * 0.13 - 0.06, 0.78, 0.13, 16);
  }
  k.hose('metal', C.copper, [[-0.19, 0.92, 0.13], [-0.19, 1.0, 0.13], [-0.06, 1.02, 0.13], [0.07, 1.0, 0.13], [0.07, 0.94, 0.13]], 0.014, 18, 8);
  k.print('psi', 0.11, 0.11, 0.21, 0.95, 0.092);
  k.cyl('satin', C.black, 0.06, 0.06, 0.03, 0.21, 0.95, 0.074, HP, 0, 0, 18);
  k.ring('metal', C.steel, 0.057, 0.006, 0.21, 0.95, 0.092, 0, 0, 0, 20, 5);
  k.leds([0x5dff7a, 0xffb040], 0.19, 0.83, 0.0565, 0.04, 0.02, 0.014);
  k.print('volt', 0.13, 0.087, -0.2, 0.45, 0.0565);
}

/** The painted ring on the floor round a tank `r` in, `R` out. */
export function hazardRing(k: AnyKit, r: number, R: number): void {
  const N = 44;
  for (let i = 0; i < N; i++) k.add('matte', i % 2 ? 0xb8901a : 0x17191a, new THREE.RingGeometry(r, R, 2, 1, (i / N) * TAU, TAU / N), 0, 0.006, 0, -HP);
}

/** A cabinet of kept things, `len` long, 2.05 high, its back at z = 0: lit shelves behind glass. */
export function jarCabinet(k: LabKit, len: number): void {
  const d = 0.42;
  k.box('satin', C.enamelDark, len, 2.02, 0.03, 0, 1.03, 0.016, 0, 0, 0, 0);
  k.box('satin', 0x9fb4b0, len - 0.06, 1.7, 0.004, 0, 1.13, 0.034, 0, 0, 0, 0);
  for (const s of [-1, 1]) k.box('satin', C.enamel, 0.035, 2.05, d, s * (len / 2 - 0.017), 1.025, d / 2, 0, 0, 0, 0.006);
  k.box('satin', C.enamel, len, 0.06, d + 0.02, 0, 2.04, d / 2, 0, 0, 0, 0.008);
  k.box('satin', C.enamel, len, 0.26, d, 0, 0.15, d / 2, 0, 0, 0, 0.008);
  k.print('bio', 0.24, 0.16, -len / 2 + 0.3, 0.15, d + 0.002);
  const r = dice(311);
  for (let j = 0; j < 4; j++) {
    const y = 0.32 + j * 0.42;
    k.slab('metal', 0x98a3a8, len - 0.07, 0.016, d - 0.07, 0, y, d / 2 - 0.01, 0.3);
    k.box('glow', 0xd8f4ff, len - 0.12, 0.008, 0.014, 0, y + 0.395, d - 0.05, 0, 0, 0, 0);
    for (let x = -len / 2 + 0.13; x < len / 2 - 0.1; x += 0.145 + r() * 0.02) {
      if (r() < 0.62) k.in(x, 0, 0, 0, 0, 0, () => jar(k, 0, y + 0.008, 0.17 + r() * 0.08, Math.floor(r() * 4), (r() - 0.5) * 2));
      else k.in(x, y + 0.008, 0.2, 0, r(), 0, () => glassware(k, r() < 0.5 ? 'bottle' : 'amber', LIQUIDS[Math.floor(r() * 6)], 'marrow', 0.7, 9));
    }
  }
  const n = Math.max(2, Math.round(len / 0.65));
  for (let i = 0; i < n; i++) {
    const w = (len - 0.06) / n;
    const x = -len / 2 + 0.03 + w * (i + 0.5);
    k.box('glass', 0, w - 0.04, 1.64, 0.006, x, 1.14, d + 0.006, 0, 0, 0, 0);
    for (const s of [-1, 1]) {
      k.box('metal', C.steel, 0.022, 1.7, 0.022, x + s * (w / 2 - 0.012), 1.14, d + 0.006, 0, 0, 0, 0.004);
      k.box('metal', C.steel, w, 0.022, 0.022, x, 1.14 + s * 0.84, d + 0.006, 0, 0, 0, 0.004);
    }
    k.rod('metal', C.steel, [x + (i % 2 ? -1 : 1) * (w / 2 - 0.05), 1.0, d + 0.035], [x + (i % 2 ? -1 : 1) * (w / 2 - 0.05), 1.2, d + 0.035], 0.007, 7);
  }
}

/** Half a hound on its back on the slab, opened: its middle at the origin, along X, lying at y = 0. */
export function openedHound(k: LabKit): void {
  const hide = flesh([
    { a: [-0.42, 0.13, 0], b: [0.3, 0.13, 0], ra: 0.17, rb: 0.14, k: 0.08 },
    { a: [0.3, 0.13, 0], b: [0.56, 0.12, 0.03], ra: 0.1, rb: 0.075, k: 0.06 },
    { a: [0.56, 0.12, 0.03], b: [0.78, 0.09, 0.06], ra: 0.1, rb: 0.05, k: 0.05 },
    ...[-1, 1].flatMap((s) => [
      { a: [0.22, 0.13, s * 0.1] as P3, b: [0.3, 0.3, s * 0.3] as P3, ra: 0.065, rb: 0.045, k: 0.05 },
      { a: [0.3, 0.3, s * 0.3] as P3, b: [0.36, 0.12, s * 0.42] as P3, ra: 0.042, rb: 0.03, k: 0.02 },
      { a: [-0.42, 0.13, s * 0.09] as P3, b: [-0.52, 0.3, s * 0.27] as P3, ra: 0.08, rb: 0.05, k: 0.05 },
      { a: [-0.52, 0.3, s * 0.27] as P3, b: [-0.72, 0.13, s * 0.36] as P3, ra: 0.045, rb: 0.028, k: 0.02 }
    ]),
    { a: [-0.24, 0.31, 0], b: [0.16, 0.3, 0], ra: 0.12, rb: 0.09, cut: true, k: 0.02 }
  ], 0.022, (x, y, z) => 0.006 * Math.sin(x * 38 + z * 9) * Math.sin(z * 34 + y * 17));
  k.add('satin', 0x5a4452, hide);
  // In it: what glows, what doesn't
  k.add('satin', 0x8a2a3a, flesh([{ a: [-0.2, 0.17, 0.02], b: [0.12, 0.17, -0.01], ra: 0.075, rb: 0.055, k: 0.03 }, { a: [-0.06, 0.2, 0.05], ra: 0.05, k: 0.03 }, { a: [0.05, 0.19, -0.04], ra: 0.045, k: 0.02 }], 0.016, (x, y, z) => 0.006 * Math.sin(x * 60) * Math.sin(z * 55 + y * 30)));
  k.ball('glow', 0x3aff9a, 0.036, -0.12, 0.235, -0.03, 1.2, 0.7, 1, 12);
  k.ball('glow', 0x2ad880, 0.02, 0.02, 0.23, 0.03, 1, 0.8, 1, 10);
  for (let i = 0; i < 7; i++)
    for (const s of [-1, 1]) {
      const x = -0.23 + i * 0.062;
      k.hose('satin', 0xd8ccb0, [[x, 0.12, s * 0.13], [x + 0.01, 0.22, s * 0.175], [x + 0.015, 0.31, s * (0.15 + (i % 3) * 0.012)], [x + 0.02, 0.36, s * (0.1 + (i % 2) * 0.02)]], 0.0085, 10, 6);
    }
  for (const s of [-1, 1]) {
    // (the clamps holding it open)
    k.rod('metal', C.steel, [-0.05, 0.28, s * 0.12], [-0.02, 0.33, s * 0.36], 0.006, 6);
    k.ring('metal', C.steel, 0.018, 0.004, -0.02, 0.33, s * 0.375, HP, 0, 0, 12, 4);
  }
  k.add('fluid', 0x0c3f28, new THREE.CircleGeometry(0.34, 26), -0.02, 0.004, 0.02, -HP, 0, 0, 1.7, 0.95, 1);
}

/** A gurney along X with somebody (something) long under a sheet on it, a tag on what shows. Its top at 0.8. */
export function gurney(k: LabKit): void {
  k.box('metal', 0xa6b0b5, 1.9, 0.03, 0.66, 0, 0.76, 0, 0, 0, 0, 0.006);
  k.box('matte', 0x2c3638, 1.84, 0.06, 0.6, 0, 0.8, 0, 0, 0, 0, 0.024);
  for (const s of [-1, 1]) {
    k.rod('metal', C.steel, [-0.92, 0.84, s * 0.36], [0.92, 0.84, s * 0.36], 0.011, 8);
    for (const x of [-0.8, 0, 0.8]) k.rod('metal', C.steel, [x, 0.76, s * 0.33], [x, 0.84, s * 0.36], 0.007, 6);
    // Crossed legs, a shelf low down, castors
    k.rod('metal', C.steel, [-0.8, 0.12, s * 0.28], [0.7, 0.75, s * 0.28], 0.014, 8);
    k.rod('metal', C.steel, [0.8, 0.12, s * 0.28], [-0.7, 0.75, s * 0.28], 0.014, 8);
    k.rod('metal', C.steel, [-0.82, 0.13, s * 0.28], [0.82, 0.13, s * 0.28], 0.014, 8);
    for (const e of [-1, 1]) {
      k.cyl('matte', C.rubber, 0.06, 0.06, 0.03, e * 0.8, 0.06, s * 0.28, HP, 0, 0, 16);
      k.box('metal', C.gun, 0.03, 0.08, 0.05, e * 0.8, 0.1, s * 0.28, 0, 0, 0, 0.005);
    }
  }
  // The sheet, lying over it: what's under it isn't quite a man
  k.add('matte', 0xc3cec9, flesh([
    { a: [-0.85, 0.02, 0], b: [0.75, 0.02, 0], ra: 0.05, k: 0.02 },
    { a: [-0.68, 0.11, 0], b: [-0.6, 0.12, 0.02], ra: 0.13, rb: 0.11, k: 0.1 },
    { a: [-0.36, 0.1, -0.09], b: [-0.32, 0.1, 0.1], ra: 0.17, rb: 0.16, k: 0.12 },
    { a: [-0.3, 0.1, 0], b: [0.05, 0.08, 0], ra: 0.17, rb: 0.14, k: 0.1 },
    { a: [0.05, 0.08, -0.08], b: [0.72, 0.05, -0.12], ra: 0.11, rb: 0.07, k: 0.09 },
    { a: [0.05, 0.08, 0.08], b: [0.44, 0.2, 0.12], ra: 0.11, rb: 0.07, k: 0.09 },
    { a: [0.44, 0.2, 0.12], b: [0.72, 0.05, 0.13], ra: 0.07, rb: 0.07, k: 0.06 }
  ], 0.026, (x, y, z) => 0.008 * Math.sin(x * 24 + z * 31 + Math.sin(z * 19) * 1.4) + 0.004 * Math.sin(z * 60 - x * 22)), 0, 0.82, 0);
  for (const s of [-1, 1])
    for (let i = 0; i < 13; i++) k.box('matte', [0xc3cec9, 0xb8c4bf, 0xcad4cf][i % 3], 0.135, 0.2 + ((i * 7) % 5) * 0.018, 0.012, -0.8 + i * 0.13, 0.73 - ((i * 7) % 5) * 0.009, s * (0.352 + (i % 2) * 0.012), s * -0.05, 0, 0, 0.005);
  // One long grey foot out of the end of it, tagged
  k.add('satin', 0x55606a, flesh([{ a: [0.74, 0.07, -0.12], b: [0.94, 0.06, -0.13], ra: 0.045, rb: 0.03, k: 0.03 }, { a: [0.94, 0.07, -0.13], b: [0.97, 0.16, -0.16], ra: 0.024, rb: 0.012, k: 0.02 }, { a: [0.94, 0.07, -0.13], b: [0.98, 0.17, -0.12], ra: 0.024, rb: 0.012, k: 0.02 }, { a: [0.94, 0.07, -0.13], b: [0.97, 0.15, -0.08], ra: 0.024, rb: 0.012, k: 0.02 }], 0.014), 0, 0.82, 0);
  k.hose('matte', C.paper, [[0.96, 0.95, -0.12], [1.0, 0.9, -0.11], [1.0, 0.82, -0.1]], 0.0025, 6, 4);
  k.box('matte', C.paper, 0.003, 0.09, 0.055, 1.0, 0.78, -0.1, 0, 0.3, 0, 0);
}

/** A drum for what's been touched: yellow, its red lid, 0.68 high. */
export function bioBin(k: LabKit): void {
  k.turn('satin', C.yellow, [[0, 0], [0.19, 0], [0.2, 0.02], [0.22, 0.56], [0.235, 0.58], [0.235, 0.6], [0, 0.6]], 0, 0, 0, 24);
  for (const y of [0.18, 0.42]) k.ring('satin', C.yellow, 0.208 + y * 0.02, 0.008, 0, y, 0, HP, 0, 0, 24, 5);
  k.turn('satin', C.red, [[0.24, 0.585], [0.242, 0.625], [0.21, 0.655], [0.08, 0.67], [0, 0.67]], 0, 0, 0, 24);
  k.box('satin', C.black, 0.12, 0.02, 0.03, 0, 0.685, 0, 0, 0, 0, 0.006);
  k.wrap('bio', 0.215, 0.2, 1.4, 0, 0.3, 0);
}

// ------------------------------------------------------------- the canteen

const RED = 0xb52a1e;
const CREAM = 0xe4dcc6;
const TEAL = 0x3f7a72;

function stoolOf(k: AnyKit): void {
  k.turn('satin', RED, [[0, 0.438], [0.165, 0.438], [0.182, 0.452], [0.186, 0.478], [0.176, 0.5], [0.14, 0.512], [0.05, 0.508], [0, 0.505]], 0, 0, 0, 22);
  k.turn('metal', 0xd4dadd, [[0.17, 0.428], [0.19, 0.43], [0.192, 0.446], [0.186, 0.45]], 0, 0, 0, 22);
  k.cyl('satin', 0x7a1a12, 0.013, 0.013, 0.004, 0, 0.507, 0, 0, 0, 0, 10);
  k.turn('metal', C.steel, [[0.026, 0.05], [0.026, 0.39], [0.05, 0.41], [0.11, 0.43], [0, 0.434]], 0, 0, 0, 14);
  k.turn('metal', 0x9aa4a9, [[0.165, 0], [0.165, 0.012], [0.12, 0.028], [0.045, 0.045], [0.03, 0.075], [0.026, 0.08]], 0, 0, 0, 20);
  k.ring('metal', C.steel, 0.125, 0.009, 0, 0.2, 0, HP, 0, 0, 22, 6);
  for (let i = 0; i < 3; i++) k.rod('metal', C.steel, [0, 0.2, 0], [Math.cos((i * TAU) / 3) * 0.12, 0.2, Math.sin((i * TAU) / 3) * 0.12], 0.006, 6);
}

/** A table and its six stools (`out` off the middle); one of them, `knocked`, on its side. Its top at 0.775. */
export function diningTable(k: RoomKit, out: number, knocked: number, seed: number): void {
  const r = dice(seed);
  k.slab('satin', CREAM, 2.36, 0.026, 0.86, 0, 0.76, 0, 0.12);
  k.box('satin', TEAL, 2.4, 0.034, 0.9, 0, 0.744, 0, 0, 0, 0, 0.012);
  for (const s of [-1, 1]) {
    k.box('metal', 0xd2d8db, 2.36, 0.026, 0.02, 0, 0.756, s * 0.44, 0, 0, 0, 0.004);
    k.box('metal', 0xd2d8db, 0.02, 0.026, 0.9, s * 1.19, 0.756, 0, 0, 0, 0, 0.004);
  }
  // Two pedestals, the beam between, feet on levelling pads
  k.box('metal', C.gun, 1.9, 0.05, 0.08, 0, 0.7, 0, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) {
    k.box('metal', C.gun, 0.09, 0.04, 0.72, s * 0.86, 0.71, 0, 0, 0, 0, 0.006);
    k.box('metal', 0x8b969b, 0.075, 0.66, 0.11, s * 0.86, 0.37, 0, 0, 0, 0, 0.012);
    k.box('metal', C.gun, 0.1, 0.045, 0.7, s * 0.86, 0.035, 0, 0, 0, 0, 0.012);
    for (const e of [-1, 1]) k.cyl('matte', C.rubber, 0.026, 0.03, 0.016, s * 0.86, 0.008, e * 0.3, 0, 0, 0, 10);
  }
  let n = 0;
  for (const dz of [-out, out])
    for (const dx of [-0.8, 0, 0.8]) {
      if (n++ === knocked) k.in(dx + 0.15, 0.186, dz * 1.45, HP, 0, 0.6, () => k.in(0, -0.25, 0, 0, 0, 0, () => stoolOf(k)));
      else k.in(dx, 0, dz, 0, r() * 6, 0, () => stoolOf(k));
    }
  const t = 0.774;
  // The caddy: ketchup, mustard, salt, pepper, napkins, a card with the day's thing on it
  k.in(0.42, t, 0, 0, (r() - 0.5) * 0.5, 0, () => {
    k.box('metal', C.steel, 0.3, 0.006, 0.17, 0, 0.004, 0, 0, 0, 0, 0);
    for (const s of [-1, 1]) k.rod('metal', C.steel, [-0.15, 0.05, s * 0.085], [0.15, 0.05, s * 0.085], 0.003, 5);
    for (const a of [-1, 1]) for (const s of [-1, 1]) k.rod('metal', C.steel, [a * 0.148, 0, s * 0.084], [a * 0.148, 0.052, s * 0.084], 0.003, 5);
    for (const [c, x] of [[0xb8140e, 0.03], [0xe0b01a, 0.1]]) {
      k.turn('satin', c, [[0, 0.006], [0.027, 0.006], [0.03, 0.014], [0.03, 0.12], [0.022, 0.142], [0.014, 0.146]], x, 0, -0.035, 14);
      k.turn('satin', c === 0xb8140e ? 0xf0ece0 : 0xc01a12, [[0.016, 0.142], [0.016, 0.156], [0.006, 0.172], [0.004, 0.2], [0, 0.2]], x, 0, -0.035, 12);
    }
    for (const [c, x] of [[0xe8e8e2, 0.03], [0x2a2a2c, 0.085]]) {
      k.turn('glass', 0, [[0, 0.006], [0.018, 0.006], [0.016, 0.055]], x, 0, 0.045, 10);
      k.cyl('matte', c, 0.0145, 0.0155, 0.036, x, 0.026, 0.045, 0, 0, 0, 10);
      k.turn('metal', C.steel, [[0.017, 0.052], [0.018, 0.062], [0.01, 0.074], [0, 0.076]], x, 0, 0.045, 10);
    }
    k.box('metal', C.steel, 0.095, 0.13, 0.13, -0.085, 0.07, 0, 0, 0, 0, 0.01);
    k.box('satin', C.black, 0.004, 0.09, 0.09, -0.134, 0.07, 0, 0, 0, 0, 0);
    k.box('matte', 0xf6f4ee, 0.02, 0.075, 0.08, -0.138, 0.066, 0.002, 0, 0, 0.18, 0);
  });
  k.in(-0.15 + r() * 0.2, t, 0.02, 0, r() * 0.8 - 0.4, 0, () => {
    for (const s of [-1, 1]) k.box('matte', 0xf2ecd8, 0.1, 0.15, 0.002, 0, 0.07, s * 0.022, -s * 0.3, 0, 0, 0);
    k.print('tagA', 0.09, 0.0375, 0, 0.1, 0.0155, -0.3);
    k.print('tagC', 0.09, 0.0375, 0, 0.055, 0.029, -0.3);
  });
}

/** A meal's tray, its plate's middle at (−0.05, 0): cutlery, a tumbler, a pudding in a bowl. */
export function mealTray(k: AnyKit, drink: number, pudding: boolean): void {
  k.box('satin', 0x6a3a22, 0.44, 0.01, 0.33, 0, 0.006, 0, 0, 0, 0, 0.004);
  for (const s of [-1, 1]) {
    k.box('satin', 0x7a4428, 0.44, 0.018, 0.012, 0, 0.014, s * 0.16, s * 0.3, 0, 0, 0.003);
    k.box('satin', 0x7a4428, 0.012, 0.018, 0.33, s * 0.215, 0.014, 0, 0, 0, -s * 0.3, 0.003);
  }
  k.turn('satin', 0xe8e6dc, [[0, 0.012], [0.06, 0.012], [0.09, 0.018], [0.118, 0.03], [0.116, 0.033], [0.082, 0.023], [0, 0.02]], -0.05, 0, 0, 24);
  k.ring('satin', TEAL, 0.108, 0.0018, -0.05, 0.0305, 0, HP, 0, 0, 24, 4);
  k.turn('glass', 0, [[0, 0.012], [0.028, 0.012], [0.035, 0.11]], 0.14, 0, -0.08, 14);
  k.turn('fluid', drink, [[0, 0.016], [0.026, 0.016], [0.032, 0.085], [0, 0.085]], 0.14, 0, -0.08, 12);
  k.box('matte', 0xf2efe6, 0.075, 0.004, 0.15, 0.15, 0.014, 0.05, 0, 0.1, 0, 0);
  k.in(0.14, 0.019, 0.05, 0, 0.1, 0, () => {
    k.box('metal', C.steel, 0.008, 0.003, 0.09, 0, 0, 0.03);
    for (let i = 0; i < 4; i++) k.box('metal', C.steel, 0.0028, 0.002, 0.042, -0.0066 + i * 0.0044, 0, -0.034, 0, 0, 0, 0);
    k.box('metal', C.steel, 0.02, 0.0024, 0.014, 0, 0, -0.012, 0, 0, 0, 0);
    k.box('metal', 0xd8dee2, 0.014, 0.002, 0.1, 0.03, 0, -0.012, 0, 0, 0, 0);
    k.box('satin', C.black, 0.012, 0.006, 0.07, 0.03, 0, 0.06);
  });
  if (pudding) {
    k.turn('satin', 0xe8e6dc, [[0, 0.012], [0.03, 0.013], [0.05, 0.045], [0.047, 0.045], [0.028, 0.02], [0, 0.018]], -0.16, 0, -0.105, 16);
    k.turn('satin', 0xe2b43c, [[0, 0.052], [0.022, 0.048], [0.043, 0.038]], -0.16, 0, -0.105, 14);
    k.ball('satin', 0xb01620, 0.009, -0.16, 0.055, -0.105, 1, 1, 1, 8);
  }
}

/** A pillar 0.5 square, floor to ceiling: tiled to the shoulder, steel on its corners, a rail of light round its head. */
export function pillar(k: RoomKit, h: number, i: number): void {
  k.slab('satin', CREAM, 0.5, h, 0.5, 0, h / 2, 0, 0.25);
  k.box('satin', C.dark, 0.54, 0.16, 0.54, 0, 0.08, 0, 0, 0, 0, 0.01);
  k.box('metal', C.steel, 0.55, 0.014, 0.55, 0, 0.166, 0, 0, 0, 0, 0.003);
  // Tiles, their joints; a darker course along the top
  for (let j = 0; j < 7; j++)
    for (let f = 0; f < 4; f++)
      k.in(0, 0, 0, 0, f * HP, 0, () => {
        for (let c = 0; c < 3; c++) {
          const off = j % 2 ? 0.083 : 0;
          const x0 = Math.max(-0.247, -0.247 + (c * 0.1647) + off - 0.1647 * (j % 2 ? 1 : 0));
          const x1 = Math.min(0.247, -0.247 + ((c + 1) * 0.1647) + off - 0.1647 * (j % 2 ? 1 : 0));
          k.box('satin', j === 6 ? 0x1f4a46 : [TEAL, 0x47857c, 0x3a716a][(c * 5 + j * 3 + f) % 3], x1 - x0 - 0.005, 0.15, 0.012, (x0 + x1) / 2, 0.255 + j * 0.156, 0.252, 0, 0, 0, 0.004);
          if (j % 2 && c === 2) k.box('satin', TEAL, 0.247 - x1 - 0.004, 0.15, 0.012, (0.247 + x1) / 2, 0.255 + j * 0.156, 0.252, 0, 0, 0, 0.004);
        }
      });
  k.box('metal', C.steel, 0.53, 0.02, 0.53, 0, 1.285, 0, 0, 0, 0, 0.005);
  for (const a of [-1, 1]) for (const b of [-1, 1]) k.box('metal', 0xaab4b9, 0.045, 1.14, 0.045, a * 0.245, 0.73, b * 0.245, 0, 0, 0, 0.012);
  k.box('satin', C.dark, 0.6, 0.07, 0.6, 0, h - 0.2, 0, 0, 0, 0, 0.01);
  for (let f = 0; f < 4; f++) k.in(0, 0, 0, 0, f * HP, 0, () => k.box('glow', 0xd8a45c, 0.56, 0.02, 0.012, 0, h - 0.15, 0.296, 0, 0, 0, 0));
  // Something framed on two of its faces
  for (const f of [0, 2])
    k.in(0, 1.85, 0, 0, f * HP + (i % 2) * HP, 0, () => {
      const n = (['hands', 'shift', 'spill', 'greens'] as const)[(i + f / 2) % 4];
      k.box('satin', C.dark, 0.4, 0.55, 0.02, 0, 0, 0.258, 0, 0, 0, 0.006);
      k.print(n, 0.37, 0.518, 0, 0, 0.2695);
    });
}

/** A lamp hung over a table: an enamel dome on its flex, `up` from its rim to the ceiling. */
export function pendant(k: AnyKit, up: number): void {
  k.cyl('satin', C.black, 0.05, 0.055, 0.03, 0, up - 0.015, 0, 0, 0, 0, 14);
  k.rod('matte', C.black, [0, 0.26, 0], [0, up, 0], 0.005, 5);
  k.turn('satin', TEAL, [[0.245, 0], [0.25, 0.006], [0.225, 0.075], [0.16, 0.14], [0.07, 0.18], [0.045, 0.2], [0.04, 0.255], [0, 0.262]], 0, 0, 0, 26);
  k.turn('satin', 0xf6ead0, [[0.04, 0.19], [0.068, 0.172], [0.155, 0.133], [0.219, 0.072], [0.243, 0.001]], 0, 0, 0, 26);
  k.ring('metal', C.brass, 0.247, 0.005, 0, 0.002, 0, HP, 0, 0, 28, 5);
  k.ball('glow', 0xffd48a, 0.052, 0, 0.075, 0, 1, 1.2, 1, 14);
  k.cyl('metal', C.brass, 0.022, 0.026, 0.05, 0, 0.15, 0, 0, 0, 0, 12);
}

/** A light let into the ceiling, 1.2 × 0.6, its face just under y = 0. */
export function troffer(k: AnyKit, on: boolean): void {
  k.box('satin', C.white, 1.24, 0.03, 0.64, 0, -0.01, 0, 0, 0, 0, 0.004);
  k.box(on ? 'glow' : 'satin', on ? 0xe6dcc4 : 0x8a9492, 1.14, 0.006, 0.54, 0, -0.026, 0, 0, 0, 0, 0);
  for (let i = 0; i < 7; i++) k.box('metal', C.steel, 0.004, 0.03, 0.54, -0.48 + i * 0.16, -0.04, 0, 0, 0, 0, 0);
  for (const z of [-0.18, 0, 0.18]) k.box('metal', C.steel, 1.14, 0.03, 0.004, 0, -0.04, z, 0, 0, 0, 0);
}

/** An air diffuser: four rings of blades, 0.6 square. */
export function diffuser(k: AnyKit): void {
  k.box('satin', C.black, 0.56, 0.01, 0.56, 0, -0.004, 0, 0, 0, 0, 0);
  for (let i = 0; i < 4; i++) {
    const w = 0.6 - i * 0.14;
    for (let f = 0; f < 4; f++) k.in(0, 0, 0, 0, f * HP, 0, () => k.box('satin', C.white, w, 0.006, 0.045, 0, -0.018 - i * 0.004, w / 2 - 0.02, 0.5, 0, 0, 0));
  }
}

/** The sprinklers' pipe, `len` along X, `drop` under the ceiling. */
export function sprinklers(k: AnyKit, len: number, drop: number): void {
  k.cyl('satin', 0xa82a1c, 0.024, 0.024, len, 0, -drop, 0, 0, 0, HP, 10);
  for (let x = -len / 2 + 1.1; x < len / 2; x += 2.6) {
    k.rod('metal', C.gun, [x + 0.7, 0, 0], [x + 0.7, -drop, 0], 0.005, 5);
    k.ring('metal', C.gun, 0.03, 0.005, x + 0.7, -drop, 0, 0, HP, 0, 12, 4);
    k.cyl('satin', 0xa82a1c, 0.033, 0.033, 0.07, x, -drop, 0, 0, 0, HP, 10);
    k.cyl('metal', C.brass, 0.01, 0.012, 0.05, x, -drop - 0.045, 0, 0, 0, 0, 8);
    k.cyl('metal', C.brass, 0.026, 0.026, 0.003, x, -drop - 0.08, 0, 0, 0, 0, 12);
  }
}

/** The servery, 9 m along X, whoever's queuing on +Z: the wells for the food at `wells` (their middles), a screen of glass, the lamps over. */
export function servery(k: RoomKit, wells: number[]): void {
  const L = 9;
  k.box('satin', C.black, L - 0.1, 0.12, 0.7, 0, 0.06, -0.03, 0, 0, 0, 0);
  k.slab('metal', 0x9aa5aa, L, 0.8, 0.8, 0, 0.51, 0, 0.3);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const w = L / n;
    const x = -L / 2 + w * (i + 0.5);
    k.box('satin', i % 2 ? TEAL : 0x35685f, w - 0.05, 0.62, 0.02, x, 0.5, 0.408, 0, 0, 0, 0.006);
    k.box('metal', 0xc4cccf, w - 0.05, 0.02, 0.026, x, 0.83, 0.41, 0, 0, 0, 0.004);
    k.box('metal', 0xc4cccf, w - 0.05, 0.02, 0.026, x, 0.17, 0.41, 0, 0, 0, 0.004);
    for (let j = 0; j < 5; j++) k.box('satin', 0x2c5650, 0.02, 0.56, 0.01, x - w * 0.36 + j * w * 0.18, 0.5, 0.42, 0, 0, 0, 0.003);
  }
  // The top; under its lip a line of warm light on the panels
  k.slab('metal', 0xb8c2c6, L + 0.1, 0.04, 0.95, 0, 0.94, 0, 0.3);
  k.box('glow', 0xffb060, L - 0.1, 0.01, 0.012, 0, 0.905, 0.43, 0, 0, 0, 0);
  // The rail the trays go along
  for (const z of [0.56, 0.65, 0.74]) k.cyl('metal', 0xd0d7da, 0.013, 0.013, L - 0.2, 0, 0.87, z, 0, 0, HP, 8);
  for (let x = -4.2; x <= 4.21; x += 1.2) {
    k.box('metal', C.gun, 0.03, 0.03, 0.36, x, 0.845, 0.6, 0, 0, 0, 0.004);
    k.rod('metal', C.gun, [x, 0.66, 0.42], [x, 0.84, 0.72], 0.009, 6);
  }
  wells.forEach((x, i) => {
    for (const s of [-1, 1]) {
      k.box('metal', 0xd6dcdf, 0.94, 0.03, 0.03, x, 0.975, -0.1 + s * 0.255, 0, 0, 0, 0.006);
      k.box('metal', 0xd6dcdf, 0.03, 0.03, 0.5, x + s * 0.455, 0.975, -0.1, 0, 0, 0, 0.006);
    }
    k.box('satin', 0x23282a, 0.88, 0.01, 0.48, x, 0.965, -0.1, 0, 0, 0, 0);
    // A spoon left in it, its card on the glass
    k.in(x + 0.22, 1.05, -0.02, 0, 0.7 + i, 0, () => {
      k.rod('metal', C.steel, [0, 0.02, 0], [0.02, 0.09, -0.26], 0.005, 6);
      k.ball('metal', C.steel, 0.035, 0, 0.012, 0.02, 1, 0.45, 1.3, 10);
    });
    k.print((['tagA', 'tagB', 'tagC'] as const)[i % 3], 0.17, 0.071, x, 1.06, 0.345, -0.2);
    // Its lamp: a copper bell on a sprung flex, the bulb red-hot in it
    k.rod('matte', C.black, [x, 1.72, -0.1], [x, 1.92, -0.1], 0.006, 5);
    k.in(x, 0, -0.1, 0, 0, 0, () => {
      k.turn('metal', C.copper, [[0.12, 1.54], [0.124, 1.545], [0.095, 1.62], [0.045, 1.67], [0.03, 1.72], [0, 1.725]], 0, 0, 0, 20);
      k.turn('glow', 0xff8a3a, [[0, 1.535], [0.05, 1.545], [0.06, 1.575], [0.03, 1.63]], 0, 0, 0, 14);
    });
  });
  // The shelf over, on its posts, plates stacked on it; the glass sloped down off it to the food
  k.box('metal', 0xb8c2c6, L - 0.1, 0.035, 0.42, 0, 1.94, -0.1, 0, 0, 0, 0.006);
  k.box('metal', C.gun, L - 0.1, 0.05, 0.03, 0, 1.915, 0.11, 0, 0, 0, 0.005);
  for (const x of [-4.4, -2.2, 0, 2.2, 4.4]) {
    k.rod('metal', 0xc8d0d3, [x, 0.96, 0.02], [x, 1.93, 0.02], 0.016, 10);
    k.cyl('metal', C.gun, 0.032, 0.036, 0.02, x, 0.97, 0.02, 0, 0, 0, 12);
  }
  for (let i = 0; i < 4; i++) k.box('glass', 0, 2.16, 0.5, 0.008, -3.3 + i * 2.2, 1.44, 0.29, -0.34, 0, 0, 0);
  k.rod('metal', 0xd0d7da, [-4.4, 1.205, 0.375], [4.4, 1.205, 0.375], 0.008, 7);
  k.rod('metal', 0xd0d7da, [-4.4, 1.68, 0.205], [4.4, 1.68, 0.205], 0.008, 7);
  const r = dice(64);
  for (let x = -4; x < 4.2; x += 0.42) {
    if (r() < 0.35) continue;
    const m = 3 + Math.floor(r() * 7);
    if (r() < 0.6) for (let i = 0; i < m; i++) k.turn('satin', i % 3 ? 0xe8e6dc : 0xd8dcd4, [[0, 0], [0.07, 0.002], [0.118, 0.014], [0.116, 0.018], [0.07, 0.007], [0, 0.006]], x, 1.958 + i * 0.011, -0.1, 16);
    else for (let i = 0; i < Math.min(5, m); i++) k.turn('satin', TEAL, [[0, 0], [0.035, 0], [0.07, 0.05], [0.067, 0.05], [0.033, 0.006], [0, 0.006]], x, 1.958 + i * 0.02, -0.1, 14);
  }
  // The till at the far end
  k.in(-4.1, 0.96, 0.12, 0, 0.1, 0, () => {
    k.box('satin', C.dark, 0.36, 0.11, 0.36, 0, 0.055, 0, 0, 0, 0, 0.012);
    k.box('metal', C.steel, 0.1, 0.014, 0.01, 0, 0.05, 0.185, 0, 0, 0, 0.003);
    k.box('satin', 0x3c464a, 0.32, 0.1, 0.2, 0, 0.15, -0.05, 0.35, 0, 0, 0.012);
    k.in(0, 0.2, 0.0, 0.35, 0, 0, () => { for (let a = 0; a < 5; a++) for (let b = 0; b < 4; b++) k.box('satin', b === 3 ? C.red : 0xd2d4cc, 0.03, 0.012, 0.024, -0.09 + a * 0.038, 0.006, -0.05 + b * 0.032, 0, 0, 0, 0.003); });
    k.box('satin', C.black, 0.2, 0.09, 0.04, 0, 0.3, -0.14, -0.15, 0, 0, 0.008);
    k.print('till', 0.17, 0.074, 0, 0.3, -0.1185, -0.15, 0, 0, true);
    k.print('pay', 0.16, 0.07, 0, 0.235, 0.06, -0.6);
  });
}

/** The kitchen's side of it: against the wall at z = 0, `L` along X — a worktop, what's cooking on it, a hood each end, pans on a rail. */
export function kitchen(k: RoomKit, L: number): void {
  k.box('satin', C.black, L - 0.1, 0.1, 0.3, 0, 0.05, 0.18, 0, 0, 0, 0);
  k.slab('metal', 0x8d979c, L, 0.8, 0.36, 0, 0.5, 0.19, 0.3);
  k.slab('metal', 0xc0c9cd, L, 0.035, 0.42, 0, 0.918, 0.21, 0.3);
  k.slab('metal', 0xa8b2b6, L, 0.5, 0.012, 0, 1.18, 0.008, 0.25);
  const n = Math.round(L / 0.75);
  for (let i = 0; i < n; i++) {
    const x = -L / 2 + (L / n) * (i + 0.5);
    k.box('metal', 0xa4aeb2, L / n - 0.02, 0.7, 0.014, x, 0.5, 0.375, 0, 0, 0, 0.004);
    k.rod('metal', 0xd2d9dc, [x - 0.12, 0.79, 0.405], [x + 0.12, 0.79, 0.405], 0.008, 7);
  }
  for (const s of [-1, 1]) {
    const x = s * (L / 2 - 1.55);
    // The hood, its filters, its lamps, up into the ceiling
    k.box('metal', 0xaeb8bc, 2.6, 0.12, 0.62, x, 2.18, 0.32, 0, 0, 0, 0.008);
    k.box('metal', 0x9aa5aa, 2.4, 0.34, 0.44, x, 2.4, 0.23, 0, 0, 0, 0.008);
    k.box('metal', 0x8d979c, 0.6, 0.7, 0.34, x, 2.85, 0.18, 0, 0, 0, 0.006);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) k.box('metal', C.gun, 0.54, 0.008, 0.05, x - 0.9 + i * 0.6, 2.125, 0.12 + j * 0.08, 0.5, 0, 0, 0);
    for (const e of [-0.6, 0.6]) k.box('glow', 0xfff0d0, 0.42, 0.01, 0.05, x + e, 2.116, 0.57, 0, 0, 0, 0);
    // Under it a range: rings of blue flame, pots on two of them
    k.box('satin', C.black, 1.3, 0.03, 0.36, x, 0.95, 0.2, 0, 0, 0, 0.006);
    for (let i = 0; i < 4; i++) {
      const px = x - 0.48 + i * 0.32;
      k.ring('metal', C.gun, 0.085, 0.006, px, 0.985, 0.2, HP, 0, 0, 16, 5);
      for (let a = 0; a < 4; a++) k.rod('metal', C.gun, [px, 0.985, 0.2], [px + Math.cos(a * HP) * 0.12, 0.985, 0.2 + Math.sin(a * HP) * 0.12], 0.005, 5);
      if (i % 2 === 0) k.ring('glow', 0x4a9aff, 0.05, 0.008, px, 0.976, 0.2, HP, 0, 0, 16, 5);
      if (i === 0) {
        k.turn('metal', 0xa8b2b6, [[0, 0.99], [0.13, 0.99], [0.135, 1.0], [0.135, 1.2], [0.142, 1.206], [0.128, 1.206], [0.128, 1.17], [0, 1.17]], px, 0, 0.2, 22);
        k.cyl('fluid', 0xb8641a, 0.127, 0.127, 0.004, px, 1.172, 0.2, 0, 0, 0, 20);
        k.rod('metal', C.steel, [px + 0.03, 1.1, 0.22], [px + 0.13, 1.42, 0.3], 0.006, 6);
        for (const e of [-1, 1]) k.hose('metal', C.steel, [[px + e * 0.13, 1.13, 0.2], [px + e * 0.18, 1.14, 0.2], [px + e * 0.18, 1.1, 0.2], [px + e * 0.13, 1.09, 0.2]], 0.006, 10, 5);
      } else if (i === 2) {
        k.turn('satin', 0x24282a, [[0, 0.99], [0.1, 0.99], [0.135, 1.03], [0.132, 1.032], [0.096, 0.998], [0, 0.997]], px, 0, 0.2, 22);
        k.rod('satin', C.black, [px + 0.02, 1.03, 0.33], [px + 0.06, 1.06, 0.52], 0.011, 8);
        k.ball('satin', 0xe8e0c0, 0.03, px - 0.02, 1.002, 0.19, 1.6, 0.3, 1.4, 10);
        k.ball('satin', 0xe0921a, 0.018, px - 0.02, 1.008, 0.19, 1, 0.6, 1, 8);
      }
    }
    for (let i = 0; i < 4; i++) k.cyl('satin', C.black, 0.02, 0.022, 0.03, x - 0.48 + i * 0.32, 0.86, 0.395, HP, 0, 0, 12);
  }
  // In the middle: a rail of ladles and pans, the microwave, the urn, a board with something half cut
  k.rod('metal', 0xd2d9dc, [-1.3, 1.92, 0.12], [1.3, 1.92, 0.12], 0.011, 8);
  for (const x of [-1.25, 0, 1.25]) k.rod('metal', C.gun, [x, 1.92, 0.12], [x, 1.98, 0.0], 0.008, 6);
  for (let i = 0; i < 9; i++) {
    const x = -1.12 + i * 0.28;
    k.ring('metal', C.steel, 0.018, 0.003, x, 1.905, 0.12, 0, HP, 0, 10, 4);
    if (i % 3 === 2) {
      k.turn('metal', i === 5 ? C.copper : 0x8d979c, [[0.132, 0], [0.128, 0.008], [0.12, 0.046], [0.112, 0.05], [0, 0.05]], x, 1.6, 0.075, 20, HP);
      k.rod('metal', C.gun, [x, 1.72, 0.1], [x, 1.9, 0.115], 0.009, 6);
    } else {
      k.rod('metal', C.steel, [x, 1.88, 0.12], [x, 1.6, 0.115], 0.0045, 6);
      if (i % 3) k.ball('metal', C.steel, 0.036, x, 1.57, 0.13, 1, 0.8, 0.6, 12);
      else for (let j = 0; j < 4; j++) k.ring('metal', C.steel, 0.03, 0.0018, x, 1.56, 0.115, 0, (j * Math.PI) / 4, 0, 14, 4);
    }
  }
  k.in(-0.85, 0.936, 0.2, 0, 0.05, 0, () => {
    k.box('satin', 0xd6d9d4, 0.52, 0.3, 0.32, 0, 0.16, 0, 0, 0, 0, 0.012);
    k.box('satin', C.black, 0.36, 0.23, 0.01, -0.06, 0.165, 0.162, 0, 0, 0, 0.004);
    k.box('glow', 0x3a2a10, 0.29, 0.16, 0.003, -0.065, 0.165, 0.1675, 0, 0, 0, 0);
    k.rod('metal', C.steel, [0.115, 0.07, 0.185], [0.115, 0.26, 0.185], 0.007, 7);
    k.print('micro', 0.1, 0.0375, 0.195, 0.255, 0.1615, 0, 0, 0, true);
    for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) k.box('satin', 0x9aa4a6, 0.022, 0.018, 0.006, 0.168 + a * 0.028, 0.2 - b * 0.03, 0.162, 0, 0, 0, 0.002);
  });
  k.in(0.0, 0.936, 0.21, 0, 0, 0, () => {
    k.turn('metal', 0xb8c2c6, [[0, 0.02], [0.14, 0.02], [0.145, 0.05], [0.145, 0.42], [0.12, 0.45], [0.05, 0.48], [0.02, 0.5], [0, 0.5]], 0, 0, 0, 24);
    for (const s of [-1, 1]) k.box('satin', C.black, 0.03, 0.05, 0.05, s * 0.155, 0.34, 0, 0, 0, 0, 0.008);
    k.rod('metal', C.steel, [0, 0.1, 0.13], [0, 0.1, 0.21], 0.012, 8);
    k.box('satin', C.black, 0.02, 0.055, 0.016, 0, 0.14, 0.2, 0.3, 0, 0, 0.005);
    k.leds([0xff4030], 0, 0.06, 0.1465, 0.01, 0.014, 0.014, 0);
  });
  k.in(0.8, 0.936, 0.22, 0, -0.12, 0, () => {
    k.box('satin', 0xb88a54, 0.5, 0.025, 0.3, 0, 0.013, 0, 0, 0, 0, 0.006);
    k.turn('satin', 0xc88a3a, [[0, 0], [0.05, 0.006], [0.062, 0.05], [0.06, 0.17], [0.045, 0.21], [0, 0.22]], -0.2, 0.08, -0.03, 16, 0, 0, -HP);
    for (let i = 0; i < 4; i++) k.box('matte', 0xe8d8a8, 0.012, 0.1, 0.11, 0.07 + i * 0.022, 0.07, -0.03, 0, 0, -0.3 - i * 0.25, 0.004);
    k.box('metal', 0xd8dee2, 0.2, 0.002, 0.036, 0.06, 0.028, 0.1, 0, 0.2, 0, 0);
    k.box('satin', C.black, 0.11, 0.016, 0.024, -0.09, 0.032, 0.13, 0, 0.2, 0, 0.006);
  });
}

/** A machine that sells things, 1.0 × 1.9 × 0.8, its front on +Z. */
export function vending(k: RoomKit, colour: number, name: 'snax' | 'fizz', seed: number): void {
  const r = dice(seed);
  const w = 1;
  const h = 1.9;
  const d = 0.8;
  const f = d / 2;
  for (const s of [-1, 1]) k.box('satin', colour, 0.06, h - 0.06, d - 0.02, s * (w / 2 - 0.03), h / 2 + 0.03, 0, 0, 0, 0, 0.014);
  k.box('satin', colour, w, 0.08, d, 0, h - 0.04, 0, 0, 0, 0, 0.014);
  k.box('satin', colour, w - 0.1, h - 0.1, 0.03, 0, h / 2, -f + 0.03, 0, 0, 0, 0);
  k.box('satin', C.black, w - 0.06, 0.08, d - 0.08, 0, 0.04, 0, 0, 0, 0, 0);
  // Its name, lit; the well of the window, lit down both sides
  k.box('satin', C.black, w - 0.1, 0.2, 0.05, 0, h - 0.18, f - 0.035, 0, 0, 0, 0.006);
  k.print(name, 0.86, 0.17, 0, h - 0.18, f - 0.0085, 0, 0, 0, true);
  const x0 = -0.44;
  const x1 = 0.2;
  const y0 = 0.52;
  const y1 = 1.6;
  k.box('satin', 0x1a2024, x1 - x0, y1 - y0, 0.01, (x0 + x1) / 2, (y0 + y1) / 2, -f + 0.2, 0, 0, 0, 0);
  for (const x of [x0 + 0.01, x1 - 0.01]) k.box('glow', 0xe6f4ff, 0.014, y1 - y0 - 0.04, 0.02, x, (y0 + y1) / 2, f - 0.08, 0, 0, 0, 0);
  const wrap = [0xe8c020, 0xd0281c, 0x2a9a44, 0xf0ece0, 0x7a34b0, 0x2478e0, 0xf07a1e, 0x18181a];
  for (let j = 0; j < 5; j++) {
    const y = y0 + 0.03 + j * 0.208;
    k.box('metal', C.steel, x1 - x0 - 0.02, 0.01, 0.44, (x0 + x1) / 2, y, 0.04, 0, 0, 0, 0);
    k.box('satin', 0x20262a, x1 - x0 - 0.02, 0.03, 0.01, (x0 + x1) / 2, y - 0.006, 0.265, 0, 0, 0, 0);
    for (let i = 0; i < 5; i++) {
      const x = x0 + 0.075 + i * 0.122;
      const c = wrap[Math.floor(r() * 8)];
      const c2 = wrap[Math.floor(r() * 8)];
      const left = r() < 0.12 ? 0 : 3;
      for (let q = 0; q < left; q++) {
        const z = 0.21 - q * 0.1;
        if (name === 'fizz') {
          k.turn('metal', c, [[0, 0.006], [0.026, 0.006], [0.032, 0.014], [0.032, 0.112], [0.026, 0.12], [0, 0.119]], x, y, z, 12);
          if (!q) k.cyl('satin', c2, 0.0325, 0.0325, 0.03, x, y + 0.06, z, 0, 0, 0, 12, true);
        } else {
          k.box('satin', c, 0.092, 0.135, 0.034, x, y + 0.075, z, 0.05, 0, (r() - 0.5) * 0.06, 0.014);
          if (!q) k.box('satin', c2, 0.07, 0.045, 0.004, x, y + 0.085, z + 0.019, 0.05, 0, 0, 0);
        }
      }
      for (let q = 0; q < 6; q++) k.ring('metal', 0x8b969b, 0.04, 0.002, x, y + 0.045, 0.23 - q * 0.05, 0.12, 0, 0, 12, 3);
      k.box('matte', 0xf2efe2, 0.034, 0.018, 0.002, x, y - 0.006, 0.271, 0, 0, 0, 0);
    }
  }
  k.box('glass', 0, x1 - x0, y1 - y0, 0.008, (x0 + x1) / 2, (y0 + y1) / 2, f - 0.02, 0, 0, 0, 0);
  for (const y of [y0, y1]) k.box('satin', colour, w - 0.06, 0.03, 0.05, 0, y, f - 0.025, 0, 0, 0, 0.006);
  for (const x of [x0 - 0.012, x1 + 0.012]) k.box('metal', C.steel, 0.024, y1 - y0, 0.03, x, (y0 + y1) / 2, f - 0.02, 0, 0, 0, 0.004);
  // Where the money goes in
  k.box('satin', 0x22282b, 0.25, y1 - y0, 0.05, 0.335, (y0 + y1) / 2, f - 0.03, 0, 0, 0, 0.008);
  k.print('till', 0.16, 0.07, 0.335, 1.48, f - 0.004, 0, 0, 0, true);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) k.box('metal', 0xb8c0c2, 0.034, 0.026, 0.012, 0.29 + a * 0.045, 1.38 - b * 0.04, f - 0.004, 0, 0, 0, 0.004);
  k.box('metal', C.steel, 0.08, 0.05, 0.02, 0.335, 1.16, f - 0.002, 0, 0, 0, 0.005);
  k.box('satin', C.black, 0.004, 0.032, 0.004, 0.335, 1.16, f + 0.0085, 0, 0, 0, 0);
  k.box('satin', C.black, 0.13, 0.02, 0.03, 0.335, 1.05, f - 0.002, 0, 0, 0, 0.005);
  k.leds([0x5dff9a], 0.41, 1.05, f - 0.0035, 0.01, 0.014, 0.014, 0);
  k.box('metal', C.steel, 0.1, 0.06, 0.03, 0.335, 0.72, f - 0.004, 0, 0, 0, 0.008);
  // And where it drops
  k.box('satin', colour, w - 0.12, 0.42, 0.03, 0, 0.3, f - 0.025, 0, 0, 0, 0.008);
  k.box('satin', C.black, 0.56, 0.17, 0.02, -0.12, 0.3, f - 0.006, 0, 0, 0, 0.006);
  k.box('satin', 0x3a4246, 0.52, 0.12, 0.012, -0.12, 0.3, f + 0.006, 0.12, 0, 0, 0.004);
}

/** The drinks fridge, 0.9 × 1.95 × 0.75, its glass door on +Z. */
export function drinksFridge(k: RoomKit): void {
  const w = 0.9;
  const h = 1.95;
  const f = 0.375;
  for (const s of [-1, 1]) k.box('satin', 0x20262a, 0.045, h, 0.7, s * (w / 2 - 0.023), h / 2, -0.02, 0, 0, 0, 0.01);
  k.box('satin', 0x20262a, w, 0.26, 0.72, 0, h - 0.13, -0.01, 0, 0, 0, 0.012);
  k.box('satin', 0x20262a, w, 0.16, 0.7, 0, 0.08, -0.02, 0, 0, 0, 0.01);
  k.box('satin', 0xdde8ea, w - 0.09, 1.6, 0.02, 0, 0.95, -f + 0.05, 0, 0, 0, 0);
  k.print('cold', 0.8, 0.2, 0, h - 0.13, 0.3515, 0, 0, 0, true);
  for (const s of [-1, 1]) k.box('glow', 0xc8ecff, 0.014, 1.5, 0.018, s * 0.385, 0.94, 0.27, 0, 0, 0, 0);
  const r = dice(12);
  const cols = [0x1a6ad8, 0xd0281c, 0x2a9a44, 0xf07a1e, 0xe8e8e8, 0x7a34b0];
  for (let j = 0; j < 5; j++) {
    const y = 0.19 + j * 0.3;
    for (let i = 0; i < 9; i++) k.rod('metal', C.steel, [-0.38 + i * 0.095, y, -0.28], [-0.38 + i * 0.095, y, 0.25], 0.003, 4);
    k.rod('metal', C.steel, [-0.39, y, 0.25], [0.39, y, 0.25], 0.005, 5);
    const c = cols[(j * 2 + 1) % 6];
    const c2 = cols[(j * 2 + 4) % 6];
    for (let i = 0; i < 9; i++)
      for (let q = 0; q < 2; q++) {
        if (r() < 0.1) continue;
        const x = -0.34 + i * 0.085;
        const z = 0.18 - q * 0.1;
        if (j % 2) {
          k.turn('fluid', i < 5 ? c : c2, [[0, 0.004], [0.028, 0.004], [0.031, 0.012], [0.031, 0.12], [0.013, 0.165], [0.012, 0.19]], x, y, z, 10);
          k.cyl('satin', 0xf0f0ea, 0.0315, 0.0315, 0.04, x, y + 0.07, z, 0, 0, 0, 10, true);
          k.cyl('satin', C.red, 0.0145, 0.0145, 0.016, x, y + 0.196, z, 0, 0, 0, 10);
        } else {
          k.turn('metal', i < 5 ? c : c2, [[0, 0.004], [0.026, 0.004], [0.032, 0.012], [0.032, 0.112], [0.026, 0.12], [0, 0.119]], x, y, z, 11);
          k.cyl('metal', 0xd8dee0, 0.027, 0.027, 0.003, x, y + 0.121, z, 0, 0, 0, 10);
        }
      }
  }
  for (const s of [-1, 1]) k.box('metal', 0x9aa4a9, 0.045, 1.55, 0.035, s * 0.42, 0.935, 0.34, 0, 0, 0, 0.006);
  for (const y of [0.18, 1.69]) k.box('metal', 0x9aa4a9, 0.88, 0.045, 0.035, 0, y, 0.34, 0, 0, 0, 0.006);
  k.box('glass', 0, 0.8, 1.48, 0.008, 0, 0.935, 0.342, 0, 0, 0, 0);
  k.rod('satin', C.black, [0.37, 0.75, 0.39], [0.37, 1.2, 0.39], 0.012, 8);
  for (const y of [0.78, 1.17]) k.rod('satin', C.black, [0.37, y, 0.35], [0.37, y, 0.39], 0.009, 6);
}

/** The coffee machine, 0.44 wide, on whatever it's stood on, its front on +Z. */
export function coffeeMachine(k: RoomKit): void {
  k.box('satin', 0x1c2022, 0.44, 0.5, 0.4, 0, 0.25, 0, 0, 0, 0, 0.018);
  k.box('metal', 0xa8b2b6, 0.4, 0.13, 0.03, 0, 0.41, 0.2, 0, 0, 0, 0.01);
  k.box('satin', C.black, 0.3, 0.2, 0.05, 0, 0.2, 0.18, 0, 0, 0, 0.006);
  k.print('micro', 0.11, 0.041, -0.1, 0.42, 0.2155, 0, 0, 0, true);
  for (let i = 0; i < 4; i++) k.cyl('satin', i ? 0x9aa4a6 : C.red, 0.012, 0.012, 0.01, 0.02 + i * 0.04, 0.42, 0.218, HP, 0, 0, 12);
  for (const s of [-1, 1]) {
    k.cyl('metal', C.steel, 0.028, 0.024, 0.04, s * 0.07, 0.29, 0.2, 0, 0, 0, 12);
    k.rod('satin', C.black, [s * 0.07, 0.3, 0.21], [s * 0.09, 0.29, 0.32], 0.011, 8);
  }
  k.box('metal', C.steel, 0.34, 0.012, 0.14, 0, 0.03, 0.24, 0, 0, 0, 0.003);
  k.turn('satin', CREAM, [[0, 0], [0.026, 0], [0.036, 0.07], [0.033, 0.07], [0.024, 0.006], [0, 0.006]], 0.07, 0.037, 0.24, 14);
  k.turn('glass', 0, [[0.05, 0], [0.09, 0.14], [0.088, 0.15]], 0, 0.5, 0, 16);
  k.turn('satin', 0x2c1a10, [[0, 0.09], [0.072, 0.085], [0.05, 0.002], [0, 0.002]], 0, 0.5, 0, 14);
}

/** The hot drinks on their cupboard, 2.2 along X, 0.6 deep, whoever's having one on +Z. Its top at 0.92. */
export function drinksStation(k: RoomKit): void {
  k.box('satin', C.black, 2.1, 0.09, 0.5, 0, 0.045, -0.02, 0, 0, 0, 0);
  k.box('satin', 0x35685f, 2.18, 0.8, 0.56, 0, 0.48, -0.02, 0, 0, 0, 0.01);
  k.slab('satin', 0x2a2420, 2.24, 0.036, 0.64, 0, 0.9, 0, 0.2);
  for (let i = 0; i < 4; i++) {
    const x = -0.81 + i * 0.54;
    k.box('satin', TEAL, 0.51, 0.74, 0.02, x, 0.48, 0.268, 0, 0, 0, 0.006);
    k.rod('metal', C.steel, [x + (i % 2 ? -0.2 : 0.2), 0.58, 0.305], [x + (i % 2 ? -0.2 : 0.2), 0.76, 0.305], 0.007, 7);
  }
  k.in(-0.55, 0.918, -0.04, 0, 0, 0, () => coffeeMachine(k));
  // Cups up in a stack, a toaster, sugar, a jar of spoons
  for (let i = 0; i < 9; i++) k.turn('satin', i % 4 ? 0xf0ece0 : RED, [[0, 0], [0.028, 0], [0.04, 0.09], [0.037, 0.09], [0.026, 0.004], [0, 0.004]], -0.12, 0.918 + i * 0.02, -0.08, 14);
  k.in(0.25, 0.918, -0.02, 0, 0.12, 0, () => {
    k.box('metal', 0xc0c9cd, 0.32, 0.2, 0.2, 0, 0.12, 0, 0, 0, 0, 0.04);
    for (const z of [-0.045, 0.045]) k.box('satin', C.black, 0.24, 0.01, 0.034, 0, 0.217, z, 0, 0, 0, 0);
    k.box('matte', 0xc08a4a, 0.12, 0.1, 0.016, -0.04, 0.22, 0.045, 0, 0, 0.04, 0.006);
    k.box('satin', C.black, 0.02, 0.05, 0.03, 0.17, 0.13, 0, 0, 0, 0, 0.005);
  });
  for (const [x, c] of [[0.62, 0xf2efe4], [0.76, 0x7a4a26]]) {
    k.turn('glass', 0, [[0, 0], [0.05, 0], [0.052, 0.13], [0.045, 0.14]], x, 0.918, -0.06, 14);
    k.cyl('matte', c, 0.046, 0.046, 0.09, x, 0.965, -0.06, 0, 0, 0, 12);
    k.cyl('metal', C.steel, 0.05, 0.05, 0.02, x, 1.066, -0.06, 0, 0, 0, 14);
  }
  k.turn('metal', C.steel, [[0, 0], [0.04, 0], [0.042, 0.1], [0.039, 0.1], [0.038, 0.006]], 0.95, 0.918, -0.05, 14);
  for (let i = 0; i < 6; i++) k.rod('metal', 0xd2d9dc, [0.95 + Math.cos(i) * 0.012, 0.925, -0.05 + Math.sin(i) * 0.012], [0.95 + Math.cos(i) * 0.05, 1.07 + (i % 3) * 0.012, -0.05 + Math.sin(i) * 0.05], 0.003, 5);
}

/** Trays in a stack for whoever's next, the cutlery in its tubs: a steel stand 0.7 wide. */
export function trayStand(k: RoomKit): void {
  for (const y of [0.3, 0.88]) {
    k.box('metal', 0xa6b0b5, 0.7, 0.03, 0.5, 0, y, 0, 0, 0, 0, 0.005);
    for (const s of [-1, 1]) k.box('metal', C.steel, 0.7, 0.03, 0.006, 0, y + 0.02, s * 0.25, 0, 0, 0, 0);
  }
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    k.cyl('metal', C.steel, 0.014, 0.014, 0.86, a * 0.32, 0.47, b * 0.22, 0, 0, 0, 8);
    k.cyl('matte', C.rubber, 0.03, 0.03, 0.022, a * 0.32, 0.03, b * 0.22, 0, 0, HP, 10);
  }
  for (let i = 0; i < 12; i++) k.box('satin', i % 5 ? 0x6a3a22 : 0x7a4428, 0.44, 0.014, 0.33, -0.1 + ((i * 7) % 3) * 0.006, 0.905 + i * 0.02, ((i * 5) % 3) * 0.005, 0, ((i * 3) % 5) * 0.012 - 0.02, 0, 0.005);
  for (let i = 0; i < 6; i++) k.turn('satin', 0xe8e6dc, [[0, 0], [0.07, 0.002], [0.118, 0.014], [0.116, 0.018], [0.07, 0.007], [0, 0.006]], -0.1, 0.32 + i * 0.012, 0, 16);
  for (let j = 0; j < 3; j++) {
    k.turn('metal', C.steel, [[0, 0], [0.045, 0], [0.05, 0.13], [0.046, 0.13], [0.042, 0.006]], 0.25, 0.896, -0.15 + j * 0.15, 14);
    for (let i = 0; i < 9; i++) k.rod('metal', 0xd2d9dc, [0.25 + Math.cos(i * 2.4) * 0.02, 0.905, -0.15 + j * 0.15 + Math.sin(i * 2.4) * 0.02], [0.25 + Math.cos(i * 2.4) * 0.05, 1.07 + (i % 3) * 0.012, -0.15 + j * 0.15 + Math.sin(i * 2.4) * 0.05], 0.0036, 5);
  }
}

/** Where the trays go when they've done: a cupboard with a swing flap, a shelf of dirty ones on top. 0.7 wide, against z = 0. */
export function trayBin(k: RoomKit): void {
  k.box('satin', TEAL, 0.7, 1.08, 0.48, 0, 0.58, 0.25, 0, 0, 0, 0.014);
  k.box('satin', C.black, 0.66, 0.08, 0.42, 0, 0.04, 0.25, 0, 0, 0, 0);
  k.box('satin', C.black, 0.44, 0.24, 0.02, 0, 0.88, 0.486, 0, 0, 0, 0.006);
  k.box('metal', 0xaab4b8, 0.42, 0.21, 0.012, 0, 0.88, 0.5, 0.18, 0, 0, 0.004);
  k.print('bins', 0.34, 0.119, 0, 0.62, 0.4915);
  for (const s of [-1, 1]) {
    k.rod('metal', C.steel, [s * 0.33, 1.12, 0.04], [s * 0.33, 1.34, 0.04], 0.009, 6);
    k.rod('metal', C.steel, [s * 0.33, 1.34, 0.04], [s * 0.33, 1.2, 0.46], 0.009, 6);
  }
  for (let i = 0; i < 6; i++) k.box('satin', 0x6a3a22, 0.44, 0.012, 0.33, (i % 3) * 0.012 - 0.01, 1.13 + i * 0.026, 0.25, 0, (i % 2) * 0.05, 0, 0.004);
  k.turn('satin', 0xe8e6dc, [[0, 0], [0.08, 0.006], [0.118, 0.018], [0, 0.01]], -0.05, 1.275, 0.25, 18);
  k.ball('matte', 0x8a5a2a, 0.03, -0.03, 1.295, 0.25, 1.5, 0.5, 1, 8);
}

/** The bucket, its wringer, the mop stood in it; and the board that says so, a pace off. */
export function mopBucket(k: RoomKit): void {
  k.turn('satin', 0xe0b41c, [[0, 0.07], [0.17, 0.07], [0.2, 0.36], [0.212, 0.37], [0.196, 0.372], [0.168, 0.09], [0, 0.085]], 0, 0, 0, 20);
  k.cyl('fluid', 0x4a463a, 0.186, 0.186, 0.004, 0, 0.26, 0, 0, 0, 0, 18);
  for (let i = 0; i < 4; i++) k.cyl('matte', C.rubber, 0.03, 0.03, 0.02, Math.cos(i * HP + 0.7) * 0.15, 0.03, Math.sin(i * HP + 0.7) * 0.15, 0, i, HP, 10);
  k.box('satin', 0x2a5ca6, 0.24, 0.12, 0.16, 0.1, 0.42, 0, 0, 0, 0, 0.012);
  k.rod('metal', C.steel, [0.2, 0.46, 0.09], [0.36, 0.66, 0.09], 0.01, 7);
  k.rod('satin', 0xb08a58, [-0.05, 0.25, 0.02], [-0.34, 1.52, 0.1], 0.013, 8);
  for (let i = 0; i < 14; i++) k.hose('matte', i % 2 ? 0xd2cab4 : 0xb8ae94, [[-0.06, 0.4, 0.02], [-0.06 + Math.cos(i * 0.45) * 0.07, 0.32, 0.02 + Math.sin(i * 0.45) * 0.07], [-0.05 + Math.cos(i * 0.45) * 0.1, 0.2, 0.02 + Math.sin(i * 0.45) * 0.1]], 0.012, 6, 5);
}
export function wetSign(k: RoomKit): void {
  for (const s of [-1, 1])
    k.in(0, 0.31, s * 0.1, -s * 0.28, s < 0 ? Math.PI : 0, 0, () => {
      k.box('satin', 0xe8c21c, 0.3, 0.62, 0.012, 0, 0, 0, 0, 0, 0, 0.005);
      k.print('wet', 0.27, 0.36, 0, 0.06, 0.0075);
    });
}
/** The clock on the wall at z = 0. */
export function wallClock(k: RoomKit): void {
  k.turn('satin', RED, [[0, 0], [0.2, 0], [0.205, 0.03], [0.19, 0.045], [0.175, 0.03]], 0, 0, 0, 28, HP);
  k.add('label', 0xffffff, k.cut(new THREE.PlaneGeometry(0.35, 0.35), 'clock'), 0, 0, 0.0315);
}
export function framed(k: RoomKit, n: 'hands' | 'shift' | 'spill' | 'greens', w = 0.62): void {
  const h = w * 1.4;
  k.box('satin', C.dark, w + 0.05, h + 0.05, 0.022, 0, 0, 0.012, 0, 0, 0, 0.007);
  k.print(n, w, h, 0, 0, 0.0245);
}

// ------------------------------------------------------------- the forklift

const PAINT = 0xe39a12;
const DARK = 0x24282b;

/** All of it that doesn't move by itself, its forks towards −Z, its wheels' middles 0.3 up at the front. */
export function forkliftBody(k: RoomKit): void {
  // The chassis between the wheels, the sills with a tread on each, the steps up
  k.box('satin', DARK, 0.7, 0.34, 1.75, 0, 0.36, 0.05, 0, 0, 0, 0.02);
  for (const s of [-1, 1]) {
    k.box('satin', PAINT, 0.26, 0.2, 0.52, s * 0.43, 0.5, 0.18, 0, 0, 0, 0.03);
    k.box('satin', DARK, 0.2, 0.03, 0.46, s * 0.47, 0.34, 0.18, 0, 0, 0, 0.006);
    for (let i = 0; i < 6; i++) k.box('metal', 0x8d979c, 0.19, 0.008, 0.014, s * 0.47, 0.359, 0.0 + i * 0.072, 0, 0, 0, 0);
    // Wings over the front wheels
    for (let i = 0; i < 6; i++) {
      const a = -0.25 + i * 0.58;
      k.box('satin', PAINT, 0.25, 0.028, 0.23, s * 0.5, 0.3 + Math.sin(a) * 0.375, -0.45 + Math.cos(a) * 0.375, -(a - HP), 0, 0, 0.008);
    }
    k.box('satin', PAINT, 0.22, 0.12, 0.5, s * 0.44, 0.67, -0.2, 0, 0, 0, 0.03);
  }
  // The floor he sits over: the cowl, the bonnet the seat's on
  k.box('satin', DARK, 0.72, 0.17, 0.62, 0, 0.605, -0.15, 0, 0, 0, 0.01);
  for (let i = 0; i < 9; i++) k.box('matte', 0x15181a, 0.66, 0.008, 0.02, 0, 0.694, -0.4 + i * 0.06, 0, 0, 0, 0);
  k.box('satin', PAINT, 1.02, 0.5, 0.74, 0, 0.83, 0.52, 0, 0, 0, 0.07);
  k.box('satin', DARK, 0.76, 0.025, 0.62, 0, 1.085, 0.46, 0, 0, 0, 0.01);
  for (const s of [-1, 1]) {
    k.print('truck', 0.46, 0.1035, s * 0.5115, 0.9, 0.43, 0, s * HP);
    for (let i = 0; i < 5; i++) k.box('satin', DARK, 0.012, 0.02, 0.32, s * 0.508, 0.68 + i * 0.032, 0.42, 0, 0, 0, 0.003);
  }
  // The counterweight: a cast lump, rounded off, stripes across the back of it, its tow pin, its lights
  const cw = new THREE.Shape();
  cw.moveTo(-0.55, 0);
  cw.lineTo(-0.55, 0.34);
  cw.quadraticCurveTo(-0.53, 0.56, -0.3, 0.6);
  cw.lineTo(0.3, 0.6);
  cw.quadraticCurveTo(0.53, 0.56, 0.55, 0.34);
  cw.lineTo(0.55, 0);
  cw.closePath();
  k.add('satin', PAINT, new THREE.ExtrudeGeometry(cw, { depth: 0.74, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 3, curveSegments: 8 }), 0, 0.3, 0.72, HP);
  k.add('satin', PAINT, new THREE.ExtrudeGeometry(cw, { depth: 0.74, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 3, curveSegments: 8 }), 0, 1.04, 0.72, HP);
  k.print('stripes', 0.72, 0.13, 0, 0.46, 1.3515);
  k.box('satin', DARK, 0.5, 0.2, 0.02, 0, 0.78, 1.345, 0, 0, 0, 0.006);
  for (let i = 0; i < 7; i++) k.box('satin', 0x3c4448, 0.46, 0.012, 0.02, 0, 0.71 + i * 0.024, 1.354, 0.5, 0, 0, 0);
  k.cyl('metal', C.gun, 0.03, 0.03, 0.16, 0, 0.3, 1.36, 0, 0, 0, 12);
  k.ring('metal', C.gun, 0.05, 0.012, 0, 0.33, 1.4, HP, 0, 0, 14, 6);
  for (const s of [-1, 1]) {
    k.box('satin', DARK, 0.13, 0.17, 0.04, s * 0.37, 0.92, 1.33, 0, s * 0.18, 0, 0.012);
    k.box('glow', 0xff2414, 0.09, 0.055, 0.012, s * 0.372, 0.955, 1.352, 0, s * 0.18, 0, 0.004);
    k.box('glow', 0xff9a28, 0.09, 0.035, 0.012, s * 0.372, 0.9, 1.352, 0, s * 0.18, 0, 0.004);
    k.box('satin', 0xe8eef0, 0.09, 0.03, 0.012, s * 0.372, 0.862, 1.352, 0, s * 0.18, 0, 0.004);
  }
  // Its gas bottle, strapped down across the back
  k.box('satin', DARK, 0.62, 0.05, 0.26, 0, 1.115, 1.06, 0, 0, 0, 0.01);
  k.turn('satin', 0xb9c1c4, [[0, -0.33], [0.08, -0.325], [0.135, -0.28], [0.14, -0.24], [0.14, 0.24], [0.135, 0.28], [0.08, 0.325], [0, 0.33]], 0, 1.27, 1.06, 22, 0, 0, HP);
  for (const x of [-0.17, 0.17]) {
    k.ring('satin', DARK, 0.143, 0.008, x, 1.27, 1.06, 0, HP, 0, 22, 5);
    k.box('metal', C.steel, 0.04, 0.05, 0.02, x, 1.3, 0.92, 0, 0, 0, 0.004);
  }
  k.ring('metal', 0x9aa4a8, 0.075, 0.011, 0.35, 1.27, 1.06, 0, HP, 0, 18, 6);
  k.cyl('metal', C.brass, 0.024, 0.024, 0.06, 0.36, 1.27, 1.06, 0, 0, HP, 10);
  k.hose('matte', C.rubber, [[0.38, 1.27, 1.06], [0.45, 1.25, 1.0], [0.44, 1.12, 0.92], [0.4, 1.06, 0.84]], 0.012, 14, 7);
  // The seat: a sprung base, the pan, the back with its ribs, belt, the arms
  k.box('satin', DARK, 0.44, 0.07, 0.42, 0, 1.125, 0.36, 0, 0, 0, 0.012);
  k.box('matte', 0x1b1e20, 0.5, 0.09, 0.48, 0, 1.165, 0.36, 0, 0, 0, 0.035);
  k.in(0, 1.45, 0.62, 0.16, 0, 0, () => {
    k.box('matte', 0x1b1e20, 0.48, 0.52, 0.1, 0, 0, 0, 0, 0, 0, 0.04);
    for (let i = 0; i < 5; i++) k.box('matte', 0x2a2f32, 0.3, 0.07, 0.02, 0, -0.17 + i * 0.085, -0.05, 0, 0, 0, 0.009);
    for (const s of [-1, 1]) k.box('matte', 0x1b1e20, 0.07, 0.4, 0.14, s * 0.22, -0.02, -0.04, 0, 0, 0, 0.03);
  });
  for (const s of [-1, 1]) k.box('matte', 0x1b1e20, 0.06, 0.045, 0.3, s * 0.29, 1.37, 0.38, 0, 0, 0, 0.018);
  k.box('satin', C.orange, 0.035, 0.02, 0.09, 0.27, 1.23, 0.42, 0, 0, 0.3, 0.004);
  // The dash: its hood, the read-out, the column and the wheel with its knob; three levers, two pedals
  k.box('satin', DARK, 0.74, 0.6, 0.16, 0, 0.93, -0.5, -0.1, 0, 0, 0.03);
  k.box('satin', DARK, 0.7, 0.1, 0.24, 0, 1.26, -0.46, 0.25, 0, 0, 0.03);
  k.print('dash', 0.17, 0.077, 0.17, 1.318, -0.44, -HP + 0.25, 0, 0, true);
  k.leds([0x5dff9a, 0xffb040, 0xff4030], -0.22, 1.26, -0.336, 0.03, 0.012, 0.012);
  k.rod('satin', DARK, [0, 1.2, -0.44], [0, 1.48, -0.18], 0.03, 10);
  k.in(0, 1.5, -0.16, -0.82, 0, 0, () => {
    k.ring('matte', C.rubber, 0.165, 0.016, 0, 0, 0, 0, 0, 0, 30, 8);
    for (let i = 0; i < 3; i++) k.rod('metal', C.steel, [0, 0, -0.01], [Math.cos((i * TAU) / 3 + 0.5) * 0.16, Math.sin((i * TAU) / 3 + 0.5) * 0.16, 0], 0.009, 7);
    k.cyl('satin', DARK, 0.04, 0.045, 0.03, 0, 0, 0, HP, 0, 0, 16);
    k.ball('satin', C.black, 0.024, -0.11, 0.12, 0.035, 1, 1, 1, 12);
  });
  for (let i = 0; i < 3; i++) {
    const x = 0.2 + i * 0.065;
    k.rod('metal', C.steel, [x, 1.28, -0.36], [x, 1.45, -0.29], 0.006, 7);
    k.ball('satin', [C.red, C.black, C.black][i], 0.02, x, 1.46, -0.287, 1, 1.15, 1, 12);
  }
  for (const x of [-0.12, 0.13]) k.box('satin', C.black, 0.09, 0.012, 0.13, x, 0.75, -0.34, 0.6, 0, 0, 0.004);
  // The cage over him: four posts, the bars of its roof, a sheet of clear over them
  for (const s of [-1, 1]) {
    k.hose('satin', DARK, [[s * 0.5, 0.7, -0.45], [s * 0.5, 1.3, -0.4], [s * 0.485, 2.1, -0.18], [s * 0.48, 2.28, -0.08]], 0.03, 18, 8);
    k.hose('satin', DARK, [[s * 0.5, 1.0, 0.92], [s * 0.5, 1.5, 0.9], [s * 0.485, 2.15, 0.74], [s * 0.48, 2.28, 0.68]], 0.03, 18, 8);
    k.rod('satin', DARK, [s * 0.48, 2.28, -0.1], [s * 0.48, 2.28, 0.72], 0.03, 8);
    // Grab handle, mirror
    k.hose('metal', 0xc8d0d3, [[s * 0.51, 1.3, -0.41], [s * 0.58, 1.34, -0.38], [s * 0.575, 1.6, -0.3], [s * 0.5, 1.64, -0.31]], 0.011, 12, 7);
    k.rod('satin', DARK, [s * 0.49, 2.1, -0.18], [s * 0.66, 2.02, -0.24], 0.008, 6);
    k.box('satin', DARK, 0.13, 0.19, 0.025, s * 0.68, 1.95, -0.25, 0.05, -s * 0.2, 0, 0.012);
    k.box('metal', 0xdce6ea, 0.11, 0.165, 0.004, s * 0.68, 1.95, -0.2365, 0.05, -s * 0.2, 0, 0);
    // Headlamps up on the posts, lit
    k.box('satin', DARK, 0.13, 0.11, 0.09, s * 0.4, 2.2, -0.2, 0.18, 0, 0, 0.014);
    k.box('glow', 0xfff2d0, 0.105, 0.08, 0.008, s * 0.4, 2.192, -0.248, 0.18, 0, 0, 0.003);
  }
  for (const z of [-0.1, 0.72]) k.rod('satin', DARK, [-0.48, 2.28, z], [0.48, 2.28, z], 0.03, 8);
  for (let i = 0; i < 8; i++) k.box('satin', DARK, 0.03, 0.035, 0.8, -0.38 + i * 0.1086, 2.285, 0.31, 0, 0, 0, 0.006);
  k.box('glass', 0, 0.94, 0.006, 0.8, 0, 2.312, 0.31, 0, 0, 0, 0);
  // The beacon on it, and the horn
  k.cyl('satin', DARK, 0.055, 0.06, 0.03, 0.32, 2.33, 0.6, 0, 0, 0, 16);
  k.turn('glow', 0xff8a14, [[0.045, 0], [0.047, 0.06], [0.036, 0.085], [0, 0.092]], 0.32, 2.345, 0.6, 16);
  k.turn('metal', C.gun, [[0.018, 0], [0.022, 0.05], [0.055, 0.11], [0.058, 0.115]], -0.3, 2.35, 0.1, 14, -HP);
  // The mast: channels, cross-members, the ram either side, chains over their wheels, hoses
  for (const s of [-1, 1]) {
    k.box('metal', 0x3a4246, 0.03, 2.2, 0.15, s * 0.37, 1.2, -0.83, 0, 0, 0, 0.005);
    for (const e of [-1, 1]) k.box('metal', 0x3a4246, 0.075, 2.2, 0.022, s * 0.34, 1.2, -0.83 + e * 0.068, 0, 0, 0, 0.004);
    k.box('metal', 0x6c777c, 0.045, 2.16, 0.075, s * 0.28, 1.22, -0.83, 0, 0, 0, 0.005);
    k.rod('satin', DARK, [s * 0.215, 0.2, -0.79], [s * 0.215, 1.3, -0.79], 0.034, 12);
    k.rod('metal', 0xe2e8ea, [s * 0.215, 1.3, -0.79], [s * 0.215, 2.24, -0.79], 0.02, 12);
    k.cyl('metal', C.gun, 0.05, 0.05, 0.03, s * 0.13, 2.2, -0.84, 0, 0, HP, 18);
    for (let y = 0.45; y < 2.2; y += 0.036) k.box('metal', y % 0.072 < 0.036 ? 0x8a7a5c : 0x5c5444, 0.02, 0.026, 0.008, s * 0.13, y, -0.892, 0, 0, 0, 0);
    // Tilt rams back to the chassis
    k.rod('satin', DARK, [s * 0.3, 0.52, -0.2], [s * 0.32, 0.72, -0.6], 0.034, 10);
    k.rod('metal', 0xe2e8ea, [s * 0.32, 0.72, -0.6], [s * 0.33, 0.8, -0.77], 0.018, 10);
    k.hose('matte', C.rubber, [[s * 0.06, 2.25, -0.78], [s * 0.06, 1.6, -0.75], [s * 0.09, 0.95, -0.74], [s * 0.12, 0.6, -0.6]], 0.012, 18, 6);
  }
  for (const [y, h] of [[2.28, 0.09], [1.5, 0.07], [0.2, 0.12]]) k.box('metal', 0x3a4246, 0.76, h, 0.05, 0, y, -0.77, 0, 0, 0, 0.008);
  k.print('load', 0.2, 0.09, 0.0, 2.28, -0.7965 - 0.0, 0, Math.PI);
}

/** What goes up the mast: the carriage, the guard the load rests against, the two forks. */
export function forkliftForks(k: RoomKit): void {
  for (const y of [0.24, 0.6]) k.box('metal', 0x2c3235, 0.98, 0.09, 0.05, 0, y, -0.945, 0, 0, 0, 0.008);
  for (const s of [-1, 1]) {
    k.box('metal', 0x2c3235, 0.06, 0.5, 0.05, s * 0.28, 0.42, -0.915, 0, 0, 0, 0.006);
    k.box('satin', DARK, 0.035, 0.98, 0.03, s * 0.47, 0.94, -0.95, 0, 0, 0, 0.006);
    // The fork: up its back, round its heel, out to a point
    const f = new THREE.Shape();
    f.moveTo(0, 0.66);
    f.lineTo(0, 0.045);
    f.quadraticCurveTo(0.0, 0, 0.05, 0);
    f.lineTo(1.12, 0.014);
    f.lineTo(1.12, 0.026);
    f.lineTo(0.12, 0.05);
    f.quadraticCurveTo(0.05, 0.055, 0.045, 0.12);
    f.lineTo(0.04, 0.66);
    f.closePath();
    k.add('metal', 0x50595d, new THREE.ExtrudeGeometry(f, { depth: 0.12, bevelEnabled: false, curveSegments: 6 }), s * 0.25 - 0.06, 0.06, -0.975, 0, HP);
    k.box('metal', C.gun, 0.14, 0.05, 0.05, s * 0.25, 0.665, -0.95, 0, 0, 0, 0.008);
    // (where the paint's gone off the ends of them)
    k.box('metal', 0xb2babd, 0.122, 0.003, 0.32, s * 0.25, 0.103, -1.92, -0.024, 0, 0, 0);
  }
  k.box('satin', DARK, 0.97, 0.035, 0.03, 0, 1.42, -0.95, 0, 0, 0, 0.006);
  for (let i = 0; i < 6; i++) k.box('satin', DARK, 0.018, 0.78, 0.016, -0.335 + i * 0.134, 1.03, -0.95, 0, 0, 0, 0.004);
  k.print('stripes', 0.9, 0.06, 0, 0.6, -0.9715, 0, Math.PI);
}

/** One of its wheels, turning on X: the tyre and its blocks, the rim, its nuts. */
export function forkliftWheel(k: RoomKit, r: number, w: number): void {
  k.turn('matte', 0x17191a, [[r * 0.6, -w / 2], [r * 0.93, -w / 2], [r * 0.99, -w * 0.4], [r * 0.99, w * 0.4], [r * 0.93, w / 2], [r * 0.6, w / 2]], 0, 0, 0, 28, 0, 0, HP);
  for (let i = 0; i < 20; i++)
    for (const s of [-1, 1]) k.in(0, 0, 0, (i / 20) * TAU + (s > 0 ? TAU / 40 : 0), 0, 0, () => k.box('matte', 0x202324, w * 0.48, 0.022, r * 0.17, s * w * 0.25, r * 0.985, 0, 0, s * 0.35, 0, 0.004));
  for (const s of [-1, 1]) {
    k.turn('satin', 0xd8d4c6, [[0, 0.0], [r * 0.24, 0.0], [r * 0.28, -0.03], [r * 0.5, -0.04], [r * 0.58, 0.004], [r * 0.62, 0.0]], s * (w / 2 - 0.004), 0, 0, 22, 0, 0, -s * HP);
    k.cyl('metal', C.gun, r * 0.17, r * 0.2, 0.03, s * (w / 2 + 0.012), 0, 0, 0, 0, -s * HP, 14);
    for (let i = 0; i < 6; i++) k.cyl('metal', C.steel, 0.012, 0.012, 0.02, s * (w / 2 - 0.022), Math.cos((i * TAU) / 6) * r * 0.39, Math.sin((i * TAU) / 6) * r * 0.39, 0, 0, HP, 6);
  }
}
