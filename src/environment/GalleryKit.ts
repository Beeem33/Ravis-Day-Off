import * as THREE from 'three';
import { LabKit, cutPrint, kitFinishes, lines, packSheet, text, triangle, type Draw, type KitSet, type PrintSheet } from './LabKit';
import { ceilingTileCanvas } from './OfficeLevelBuilder';

/**
 * GalleryKit — what the gallery and the atrium under it are finished in.
 *
 * The same parts as the laboratory's (LabKit), in a daylit room of its own:
 * the skylight in the steel, and one sheet with everything on it that's
 * printed, painted, lit up or seen through a window. The whole level's worth
 * of signs, screens, timber and menus is one texture, so it draws as one.
 */

type C2 = CanvasRenderingContext2D;

export const NAVY = '#1b2740';
export const AMBER = '#e8792b';
export const CREAM = '#f2f0ea';

function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function cv(w: number, h: number, draw: (g: C2) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}
export function tex(c: HTMLCanvasElement, rx = 1, ry = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------ reflections

let env: THREE.CanvasTexture | null = null;
/** What's in the steel and the glass: the skylight and its bars overhead, pale walls with windows in them, a pale floor. */
export function atriumReflection(): THREE.CanvasTexture {
  if (env) return env;
  const c = cv(512, 256, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 256);
    sky.addColorStop(0, '#eef5fb');
    sky.addColorStop(0.26, '#c9d6df');
    sky.addColorStop(0.3, '#8d9092');
    sky.addColorStop(0.5, '#8a8883');
    sky.addColorStop(0.55, '#4d4d4e');
    sky.addColorStop(0.62, '#77766f');
    sky.addColorStop(1, '#9d9a92');
    g.fillStyle = sky;
    g.fillRect(0, 0, 512, 256);
    // The skylight's bars, coming together overhead
    g.fillStyle = 'rgba(28,32,38,0.85)';
    for (let x = 0; x < 512; x += 32) g.fillRect(x, 8, 5, 62);
    for (const y of [22, 40, 58]) g.fillRect(0, y, 512, 4);
    // Windows along both sides, a lit gallery, the dark under it
    for (let x = 6; x < 512; x += 42) {
      g.fillStyle = x % 84 < 42 ? '#f6e8c4' : '#dfe9ef';
      g.fillRect(x, 92, 30, 13);
      g.fillStyle = '#fff6e2';
      g.fillRect(x + 4, 112, 20, 3);
    }
    g.fillStyle = '#2b2d31';
    for (let x = 0; x < 512; x += 64) g.fillRect(x + 20, 134, 26, 16);
    // The red screen, a fire
    g.fillStyle = '#c0141c';
    g.fillRect(330, 74, 48, 15);
    g.fillStyle = '#ff9a3c';
    g.fillRect(140, 138, 10, 9);
  });
  env = new THREE.CanvasTexture(c);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.SRGBColorSpace;
  return env;
}

// ----------------------------------------------------------------- prints

const fill = (g: C2, w: number, h: number, c: string): void => {
  g.fillStyle = c;
  g.fillRect(0, 0, w, h);
};
const round = (g: C2, x: number, y: number, w: number, h: number, r: number, c: string): void => {
  g.fillStyle = c;
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};

/** The company's mark: a handset in a ring, three rings of sound off it. */
export function mark(g: C2, x: number, y: number, r: number, ring: string, fg: string): void {
  g.save();
  g.translate(x, y);
  g.fillStyle = ring;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill();
  g.rotate(-0.72);
  g.strokeStyle = fg;
  g.fillStyle = fg;
  g.lineCap = 'round';
  g.lineWidth = r * 0.24;
  g.beginPath();
  g.arc(0, -r * 0.18, r * 0.52, Math.PI * 0.18, Math.PI * 0.82);
  g.stroke();
  for (const s of [-1, 1]) {
    g.save();
    g.translate(s * r * 0.44, r * 0.02);
    g.rotate(s * -0.35);
    g.beginPath();
    g.roundRect(-r * 0.2, -r * 0.2, r * 0.4, r * 0.34, r * 0.09);
    g.fill();
    g.restore();
  }
  g.lineWidth = r * 0.07;
  for (const k of [0.2, 0.36, 0.52]) {
    g.beginPath();
    g.arc(0, -r * 0.12, r * k, Math.PI * 1.25, Math.PI * 1.75);
    g.stroke();
  }
  g.restore();
}

/** Timber: long grain up the tile, a cathedral or two, pores. */
const timber = (base: [number, number, number], seed: number, horizontal = false): Draw => (g, w, h) => {
  const r = rng(seed);
  g.save();
  if (horizontal) {
    g.translate(w, 0);
    g.rotate(Math.PI / 2);
    [w, h] = [h, w];
  }
  const [R, G, B] = base;
  fill(g, w, h, `rgb(${R},${G},${B})`);
  for (let x = 0; x < w; x += 2) {
    const v = (Math.sin(x * 0.11 + seed) + Math.sin(x * 0.037 + seed * 2) * 1.4) * 7 + (r() - 0.5) * 16;
    g.fillStyle = v > 0 ? `rgba(255,232,200,${(v / 130).toFixed(3)})` : `rgba(30,14,4,${(-v / 90).toFixed(3)})`;
    g.fillRect(x, 0, 2, h);
  }
  g.lineWidth = 1.2;
  for (let i = 0; i < 3; i++) {
    const cx = w * (0.2 + 0.3 * i + 0.1 * r());
    const cy = h * r();
    for (let k = 1; k < 9; k++) {
      g.strokeStyle = `rgba(40,20,6,${0.2 - k * 0.015})`;
      g.beginPath();
      g.ellipse(cx, cy, k * 4 + r() * 2, k * 34 + r() * 16, 0, 0, Math.PI * 2);
      g.stroke();
    }
  }
  for (let i = 0; i < w * h * 0.004; i++) {
    g.fillStyle = `rgba(32,16,6,${0.12 + r() * 0.2})`;
    g.fillRect(r() * w, r() * h, 1, 4 + r() * 12);
  }
  g.restore();
};

/** A door sign: navy, the room's name, what it's for. */
const sign = (label: string, sub = '', num = ''): Draw => (g, w, h) => {
  round(g, 0, 0, w, h, 8, NAVY);
  g.fillStyle = AMBER;
  g.fillRect(0, h - 7, w, 7);
  g.textBaseline = 'middle';
  text(g, label, 16, sub ? h * 0.36 : h * 0.47, label.length > 9 ? 27 : 33, CREAM, 'bold', 'left');
  if (sub) text(g, sub, 16, h * 0.68, 17, '#b9c3d3', '', 'left');
  if (num) text(g, num, w - 14, 22, 18, AMBER, 'bold', 'right');
};

/** A room's booking screen, all of them gone to the same thing. */
const tablet = (room: string, who: string): Draw => (g, w, h) => {
  fill(g, w, h, '#7c0c12');
  g.fillStyle = '#b3121b';
  g.fillRect(0, 0, w, 34);
  g.textBaseline = 'middle';
  text(g, room, 10, 18, 19, '#fff', 'bold', 'left');
  text(g, '09:07', w - 10, 18, 17, '#ffd7d7', '', 'right');
  text(g, 'LOCKDOWN', w / 2, 58, 25, '#fff');
  text(g, 'Lock the door. Stay quiet.', w / 2, 80, 13, '#ffdada', '');
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(8, 94, w - 16, 20);
  text(g, who, w / 2, 105, 12, '#f4c8c8', '');
};

/** An office seen through its window from across the atrium. */
const office = (lit: boolean, seed: number): Draw => (g, w, h) => {
  const r = rng(seed);
  const wall = lit ? '#d6cfbe' : '#24272c';
  fill(g, w, h, wall);
  const ceil = g.createLinearGradient(0, 0, 0, h * 0.24);
  ceil.addColorStop(0, lit ? '#f6f2e6' : '#1a1c20');
  ceil.addColorStop(1, lit ? '#d9d3c4' : '#22252a');
  g.fillStyle = ceil;
  g.fillRect(0, 0, w, h * 0.22);
  for (let x = 10; x < w; x += 58) {
    g.fillStyle = lit ? '#ffffff' : '#363a40';
    g.beginPath();
    g.moveTo(x, h * 0.06);
    g.lineTo(x + 36, h * 0.06);
    g.lineTo(x + 32, h * 0.15);
    g.lineTo(x + 4, h * 0.15);
    g.fill();
  }
  // A whiteboard, a door, a plant on the far wall
  g.fillStyle = lit ? '#f8f8f4' : '#3a3e44';
  g.fillRect(30 + r() * 60, h * 0.3, 52, 24);
  g.fillStyle = lit ? '#7a5a3a' : '#17120e';
  g.fillRect(170 + r() * 50, h * 0.28, 19, h * 0.44);
  g.fillStyle = lit ? '#4f7a44' : '#141c14';
  for (let i = 0; i < 12; i++) {
    g.beginPath();
    g.ellipse(142 + (r() - 0.5) * 20, h * 0.55 + (r() - 0.5) * 22, 3, 9, r() * 6, 0, 7);
    g.fill();
  }
  g.fillStyle = lit ? '#8f938f' : '#15171a';
  g.fillRect(0, h * 0.72, w, h * 0.28);
  // Desks, partitions, screens left on, chairs pushed back
  for (let x = 4; x < w; x += 50 + r() * 12) {
    g.fillStyle = lit ? '#66758a' : '#1e2228';
    g.fillRect(x, h * 0.52, 42, 26);
    g.fillStyle = lit ? '#54627a' : '#191c22';
    g.fillRect(x, h * 0.52, 42, 3);
    g.fillStyle = lit ? '#e9e2d2' : '#2c3036';
    g.fillRect(x - 3, h * 0.71, 48, 5);
    g.fillStyle = '#101419';
    g.fillRect(x + 9, h * 0.57, 18, 13);
    g.fillStyle = r() < 0.7 ? (r() < 0.5 ? '#8fc4f2' : '#c23a3a') : '#1a2430';
    g.fillRect(x + 10, h * 0.575, 16, 10);
    g.fillStyle = lit ? '#2a2e34' : '#0c0d10';
    g.fillRect(x + 28, h * 0.66, 11, 18);
  }
  // Whoever's still in there, down behind a desk
  if (r() < 0.65) {
    const x = 60 + r() * 130;
    g.fillStyle = lit ? '#3a2c26' : '#0b0b0d';
    g.beginPath();
    g.arc(x, h * 0.66, 6, 0, 7);
    g.fill();
    g.fillStyle = lit ? '#8a3a34' : '#101216';
    g.beginPath();
    g.ellipse(x, h * 0.8, 11, 12, 0, 0, 7);
    g.fill();
  }
  const down = (lit ? 0.12 + r() * 0.4 : 0.55 + r() * 0.35) * h;
  g.fillStyle = lit ? '#cfc9b8' : '#33363b';
  g.fillRect(0, 0, w, down);
  for (let y = 0; y < down; y += 4) {
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.fillRect(0, y + 3, w, 1);
    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.fillRect(0, y, w, 1);
  }
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (const x of [w * 0.2, w * 0.8]) g.fillRect(x, 0, 1, down);
  g.fillStyle = lit ? '#a39d8c' : '#26292e';
  g.fillRect(0, down - 2, w, 3);
  const sheen = g.createLinearGradient(0, 0, w, h);
  sheen.addColorStop(0.2, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.42, 'rgba(255,255,255,0.2)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.04)');
  sheen.addColorStop(0.58, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(0.64, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, w, h);
};

/** Frosted glass beside a door: what's behind it is only a shape. */
const frosted = (behind: 'lit' | 'dark' | 'someone' | 'hands', seed: number): Draw => (g, w, h) => {
  const r = rng(seed);
  const bg = g.createLinearGradient(0, 0, 0, h);
  if (behind === 'dark') {
    bg.addColorStop(0, '#59636b');
    bg.addColorStop(1, '#343b42');
  } else {
    bg.addColorStop(0, '#eef1ea');
    bg.addColorStop(0.6, '#cdd5d3');
    bg.addColorStop(1, '#8f9a9d');
  }
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  const blob = (x: number, y: number, rx: number, ry: number, c: string): void => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const q = g.createRadialGradient(0, 0, 0.2, 0, 0, 1);
    q.addColorStop(0, c);
    q.addColorStop(0.6, c);
    q.addColorStop(1, 'rgba(60,70,78,0)');
    g.fillStyle = q;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  blob(w * 0.75, h * 0.8, w * 0.7, h * 0.16, 'rgba(70,74,72,0.55)');
  blob(w * 0.2, h * 0.72, w * 0.3, h * 0.2, 'rgba(64,104,62,0.4)');
  if (behind === 'someone') {
    blob(w * 0.55, h * 0.74, w * 0.34, h * 0.2, 'rgba(38,44,66,0.85)');
    blob(w * 0.5, h * 0.55, w * 0.17, h * 0.05, 'rgba(60,40,34,0.9)');
  }
  if (behind === 'hands') {
    blob(w * 0.5, h * 0.52, w * 0.4, h * 0.3, 'rgba(96,34,40,0.8)');
    blob(w * 0.5, h * 0.24, w * 0.19, h * 0.05, 'rgba(58,38,32,0.9)');
    // Pressed up against it: two hands, sharp where they touch
    for (const s of [-1, 1]) {
      g.save();
      g.translate(w * (0.5 + s * 0.27), h * 0.36);
      g.rotate(s * 0.16);
      g.fillStyle = 'rgba(158,110,86,0.95)';
      g.beginPath();
      g.ellipse(0, 0, 10, 12, 0, 0, 7);
      g.fill();
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.ellipse(-8 + i * 5.4, -18 - (i === 1 || i === 2 ? 4 : 0), 2.5, 9, (i - 1.5) * 0.12, 0, 7);
        g.fill();
      }
      g.beginPath();
      g.ellipse(s * 13, 1, 2.6, 8, s * 0.9, 0, 7);
      g.fill();
      g.restore();
    }
  }
  for (let i = 0; i < 1400; i++) {
    g.fillStyle = `rgba(255,255,255,${r() * 0.08})`;
    g.fillRect(r() * w, r() * h, 2, 2);
  }
  // The clear stripes cut in the film
  for (let i = 0; i < 4; i++) {
    g.fillStyle = behind === 'dark' ? 'rgba(20,24,28,0.55)' : 'rgba(255,255,255,0.5)';
    g.fillRect(0, h * 0.44 + i * 13, w, 4);
  }
};

const banner = (bg: string, fg: string, top: string, a: string[], small: string): Draw => (g, w, h) => {
  const r = rng(w + a[0].length * 31);
  fill(g, w, h, bg);
  // A big faint mark behind it all
  g.save();
  g.globalAlpha = 0.1;
  mark(g, w * 0.62, h * 0.7, w * 0.62, fg, bg);
  g.restore();
  mark(g, w / 2, h * 0.13, w * 0.25, fg, bg);
  text(g, top, w / 2, h * 0.275, 30, fg);
  a.forEach((s, i) => text(g, s, w / 2, h * 0.42 + i * 62, s.length > 6 ? 47 : 62, fg));
  g.fillStyle = fg;
  g.fillRect(w * 0.3, h * 0.42 + a.length * 62 - 30, w * 0.4, 5);
  text(g, small, w / 2, h * 0.94, 17, fg, '');
  // Weave, and the light in the folds
  for (let y = 0; y < h; y += 3) {
    g.fillStyle = `rgba(0,0,0,${0.02 + r() * 0.03})`;
    g.fillRect(0, y, w, 1);
  }
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(0, 0, w, 10);
  g.fillRect(0, h - 10, w, 10);
};

const memo = (seed: number, head: string, c: string, paper = '#f7f4ea'): Draw => (g, w, h) => {
  fill(g, w, h, paper);
  g.fillStyle = c;
  g.fillRect(0, 0, w, 17);
  g.textBaseline = 'middle';
  text(g, head, w / 2, 9, 11, '#fff');
  lines(g, 8, 26, w - 16, Math.floor((h - 34) / 9), 9);
  if (seed % 2) {
    g.fillStyle = c;
    g.globalAlpha = 0.5;
    g.fillRect(w * 0.55, h * 0.5, w * 0.35, h * 0.3);
    g.globalAlpha = 1;
  }
};

const canLabel = (bg: string, fg: string, word: string, band = ''): Draw => (g, w, h) => {
  fill(g, w, h, bg);
  if (band) {
    g.fillStyle = band;
    g.beginPath();
    g.moveTo(0, h * 0.7);
    g.lineTo(w, h * 0.35);
    g.lineTo(w, h * 0.6);
    g.lineTo(0, h * 0.95);
    g.fill();
  }
  g.save();
  g.translate(w / 2, h / 2);
  g.rotate(-0.3);
  text(g, word, 0, 5, 15, fg, 'bold italic');
  g.restore();
};

const led = (s: string, c = '#ff5a2a'): Draw => (g, w, h) => {
  fill(g, w, h, '#0a0b0c');
  g.textBaseline = 'middle';
  text(g, s, w / 2, h / 2 + 2, h * 0.8, c, 'bold', 'center', 'monospace');
};

const PRINTS = {
  // --------------------------------------------------------------- timber
  oak: [192, 384, timber([176, 134, 86], 12)],
  oakH: [384, 96, timber([176, 134, 86], 31, true)],
  walnut: [192, 384, timber([92, 62, 42], 7)],
  walnutH: [384, 96, timber([92, 62, 42], 19, true)],
  // -------------------------------------------------------------- banners
  bannerA: [224, 672, banner(NAVY, CREAM, 'RAVI-CALL', ['KEEP', 'THEM', 'TALKING'], 'Your voice is our product')],
  bannerB: [224, 672, banner('#d86620', '#fff6e8', 'RAVI-CALL', ['ONE', 'MORE', 'CALL'], 'Quarter three · 1.2 million calls')],
  bannerC: [224, 672, banner('#e9e4d6', NAVY, 'RAVI-CALL', ['SMILE', 'THEY', 'HEAR IT'], 'People Team')],
  wordmark: [512, 96, (g, w, h) => {
    mark(g, 48, 48, 42, AMBER, CREAM);
    g.textBaseline = 'middle';
    text(g, 'RAVI-CALL', 108, h / 2 + 3, 68, CREAM, 'bold', 'left');
    void w;
  }],
  mark: [160, 160, (g, w) => mark(g, w / 2, w / 2, w / 2 - 2, AMBER, CREAM)],
  // ---------------------------------------------------------------- doors
  sMeet3: [240, 92, sign('MEETING 3', 'Seats 8', '1.03')],
  sFinance: [240, 92, sign('FINANCE', 'Accounts · Payroll', '1.05')],
  sPrint: [240, 92, sign('PRINT ROOM', 'Staff only', '1.07')],
  sHr: [240, 92, sign('HR', 'People Team', '1.09')],
  sMeet4: [240, 92, sign('MEETING 4', 'Seats 12', '1.11')],
  sStairs1: [320, 112, sign('STAIRS B', 'Gallery · Level 1')],
  sStairsF: [320, 112, sign('STAIRS B', 'Fire exit · Keep clear')],
  sStairsG: [240, 92, sign('STAIRS B', 'Ground floor')],
  sStairs2: [320, 112, sign('STAIRS', 'Call Floor 2  →', '2')],
  tabA: [192, 120, tablet('Meeting 3', '09:00  Q3 forecast — S. Mehta')],
  tabB: [192, 120, tablet('Finance', '09:30  Payroll run (do not disturb)')],
  tabC: [192, 120, tablet('HR 1.09', '09:00  Exit interview — R.')],
  tabD: [192, 120, tablet('Meeting 4', 'Free all day')],
  sideLit: [96, 384, frosted('lit', 3)],
  sideDark: [96, 384, frosted('dark', 5)],
  sideSomeone: [96, 384, frosted('someone', 8)],
  sideHands: [96, 384, frosted('hands', 13)],
  fireDoor: [112, 112, (g, w) => {
    g.fillStyle = '#1e5bb8';
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 1, 0, 7);
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 6, 0, 7);
    g.stroke();
    text(g, 'FIRE DOOR', w / 2, 46, 15, '#fff');
    text(g, 'KEEP', w / 2, 66, 17, '#fff');
    text(g, 'SHUT', w / 2, 86, 17, '#fff');
  }],
  pushBar: [160, 48, (g, w, h) => {
    round(g, 0, 0, w, h, 5, '#12894a');
    g.textBaseline = 'middle';
    text(g, 'PUSH BAR TO OPEN', w / 2, h / 2 + 1, 15, '#fff');
  }],
  wired: [96, 192, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, w, h);
    s.addColorStop(0, '#b9c8ca');
    s.addColorStop(0.5, '#e2ecec');
    s.addColorStop(1, '#a4b4b8');
    g.fillStyle = s;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(54,64,70,0.75)';
    g.lineWidth = 1.2;
    for (let i = -h; i < w + h; i += 13) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + h * 0.6, h);
      g.moveTo(i + h * 0.6, 0);
      g.lineTo(i, h);
      g.stroke();
    }
  }],
  // ------------------------------------------------------ safety, services
  exit: [256, 96, (g, w, h) => {
    fill(g, w, h, '#0f9a4c');
    g.fillStyle = '#eafff2';
    // The man, the door he's going through, the arrow
    g.fillRect(22, 14, 44, 70);
    g.fillStyle = '#0f9a4c';
    g.beginPath();
    g.arc(50, 27, 7, 0, 7);
    g.fill();
    g.strokeStyle = '#0f9a4c';
    g.lineCap = 'round';
    g.lineWidth = 8;
    const ln = (...p: number[]): void => {
      g.beginPath();
      g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      g.stroke();
    };
    ln(47, 40, 41, 56);
    g.lineWidth = 5.5;
    ln(41, 57, 52, 65, 47, 78);
    ln(41, 57, 34, 68, 24, 70);
    ln(47, 42, 58, 48, 63, 43);
    ln(45, 42, 34, 45, 31, 54);
    g.fillStyle = '#eafff2';
    text(g, 'EXIT', 142, 67, 54, '#eafff2');
    g.beginPath();
    g.moveTo(244, 48);
    g.lineTo(222, 30);
    g.lineTo(222, 66);
    g.fill();
  }],
  one: [192, 224, (g, w, h) => {
    g.textBaseline = 'middle';
    text(g, '1', w / 2, h / 2 + 10, 230, '#2f5d3a');
    // Stencilled: the bridges, and a bit of a roller's miss
    g.globalCompositeOperation = 'destination-out';
    g.fillRect(0, h * 0.34, w, 5);
    const r = rng(4);
    for (let i = 0; i < 160; i++) g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 2);
    g.globalCompositeOperation = 'source-over';
  }],
  extinguisher: [112, 160, (g, w, h) => {
    fill(g, w, h, '#c3201c');
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#fff';
    g.beginPath();
    g.roundRect(42, 38, 26, 58, 8);
    g.fill();
    g.fillRect(50, 28, 10, 12);
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(52, 30);
    g.quadraticCurveTo(26, 34, 28, 62);
    g.stroke();
    text(g, 'FIRE', w / 2, 120, 19, '#fff');
    text(g, 'EXTINGUISHER', w / 2, 138, 11.5, '#fff');
  }],
  extLabel: [160, 96, (g, w, h) => {
    fill(g, w, h, '#efe9dc');
    g.fillStyle = '#c3201c';
    g.fillRect(0, 0, w, 24);
    g.textBaseline = 'middle';
    text(g, 'FOAM  6 LITRE', w / 2, 13, 15, '#fff');
    text(g, 'A  B', 26, 40, 18, '#222');
    lines(g, 54, 34, 96, 6, 9);
  }],
  hose: [112, 112, (g, w, h) => {
    fill(g, w, h, '#c3201c');
    g.strokeStyle = '#fff';
    g.lineWidth = 5;
    for (const r of [32, 22, 12]) {
      g.beginPath();
      g.arc(w / 2, 46, r, 0, 7);
      g.stroke();
    }
    text(g, 'FIRE HOSE REEL', w / 2, 98, 11.5, '#fff');
  }],
  callPoint: [64, 64, (g, w, h) => {
    fill(g, w, h, '#f4f2ec');
    g.strokeStyle = '#1a1a1a';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(32, 32, 11, 0, 7);
    g.moveTo(32, 6);
    g.lineTo(32, 16);
    g.moveTo(27, 12);
    g.lineTo(32, 17);
    g.lineTo(37, 12);
    g.moveTo(32, 58);
    g.lineTo(32, 48);
    g.moveTo(27, 52);
    g.lineTo(32, 47);
    g.lineTo(37, 52);
    g.stroke();
  }],
  aed: [128, 128, (g, w, h) => {
    fill(g, w, h, '#128a48');
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(64, 92);
    g.bezierCurveTo(8, 56, 26, 18, 64, 42);
    g.bezierCurveTo(102, 18, 120, 56, 64, 92);
    g.fill();
    g.fillStyle = '#128a48';
    g.beginPath();
    g.moveTo(70, 36);
    g.lineTo(50, 62);
    g.lineTo(63, 62);
    g.lineTo(56, 82);
    g.lineTo(80, 54);
    g.lineTo(66, 54);
    g.fill();
    text(g, 'DEFIBRILLATOR', w / 2, 114, 14, '#fff');
  }],
  plan: [224, 160, (g, w, h) => {
    fill(g, w, h, '#f6f6f0');
    g.textBaseline = 'middle';
    g.fillStyle = '#128a48';
    g.fillRect(0, 0, w, 18);
    text(g, 'FIRE EVACUATION PLAN — LEVEL 1', w / 2, 10, 11, '#fff');
    g.strokeStyle = '#33383e';
    g.lineWidth = 2.5;
    g.strokeRect(14, 30, w - 28, 86);
    g.lineWidth = 1.5;
    for (const x of [46, 84, 120, 158]) g.strokeRect(x, 30, 36, 24);
    g.strokeRect(14, 76, w - 28, 40);
    g.fillStyle = 'rgba(80,140,200,0.18)';
    g.fillRect(16, 78, w - 32, 36);
    g.strokeStyle = '#128a48';
    g.setLineDash([6, 4]);
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(60, 65);
    g.lineTo(204, 65);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#d02a20';
    g.beginPath();
    g.arc(60, 65, 5, 0, 7);
    g.fill();
    text(g, 'You are here', 60, 98, 10, '#d02a20');
    lines(g, 16, 128, w - 32, 3, 9);
  }],
  keypad: [64, 96, (g, w, h) => {
    fill(g, w, h, '#20262c');
    for (let i = 0; i < 12; i++) {
      const x = 8 + (i % 3) * 17;
      const y = 24 + Math.floor(i / 3) * 17;
      round(g, x, y, 14, 14, 3, '#c9d0d6');
      g.textBaseline = 'middle';
      text(g, '123456789*0#'[i], x + 7, y + 8, 10, '#20262c');
    }
    g.fillStyle = '#5a1512';
    g.fillRect(8, 7, 48, 11);
    text(g, 'LOCKED', 32, 13, 9, '#ff6a50');
  }],
  danger: [96, 80, (g, w, h) => {
    fill(g, w, h, '#f4c81c');
    triangle(g, w / 2, 34, 26, '#f4c81c', '#1a1a1a');
    g.fillStyle = '#1a1a1a';
    g.beginPath();
    g.moveTo(52, 16);
    g.lineTo(40, 37);
    g.lineTo(48, 37);
    g.lineTo(44, 54);
    g.lineTo(58, 32);
    g.lineTo(49, 32);
    g.fill();
    text(g, '415 V', w / 2, 74, 13, '#1a1a1a');
  }],
  gauge: [72, 72, (g, w) => {
    g.fillStyle = '#f6f4ec';
    g.beginPath();
    g.arc(36, 36, 35, 0, 7);
    g.fill();
    g.strokeStyle = '#1c1c1c';
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (0.75 + i * 0.15);
      g.lineWidth = i % 5 ? 1.4 : 3;
      g.beginPath();
      g.moveTo(36 + Math.cos(a) * 24, 36 + Math.sin(a) * 24);
      g.lineTo(36 + Math.cos(a) * 31, 36 + Math.sin(a) * 31);
      g.stroke();
    }
    g.strokeStyle = '#c0221c';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(36, 36);
    g.lineTo(52, 20);
    g.stroke();
    void w;
  }],
  // -------------------------------------------------------- the noticeboard
  memoA: [96, 124, memo(1, 'FIRE DRILL — THUR', '#c0392b')],
  memoB: [96, 124, memo(2, 'NEW SCRIPT v14', '#2a6fb8')],
  memoC: [96, 124, memo(3, 'TARGETS WK 48', '#d8781f')],
  memoD: [120, 84, memo(4, 'FRIDGE: LABEL IT', '#2e8b57', '#fff7b8')],
  memoE: [120, 84, memo(6, 'CAR SHARE', '#6a4a8a', '#dff0ff')],
  lost: [96, 124, (g, w, h) => {
    fill(g, w, h, '#fbfaf4');
    text(g, 'LOST', w / 2, 28, 28, '#c0221c');
    g.fillStyle = '#c9b49a';
    g.fillRect(16, 38, 64, 46);
    g.fillStyle = '#4a3222';
    g.beginPath();
    g.arc(48, 62, 13, 0, 7);
    g.moveTo(37, 54);
    g.lineTo(36, 42);
    g.lineTo(46, 50);
    g.moveTo(59, 54);
    g.lineTo(60, 42);
    g.lineTo(50, 50);
    g.fill();
    text(g, 'my stapler', w / 2, 100, 12, '#333', '');
    text(g, '(the cat took it)', w / 2, 114, 9, '#666', '');
  }],
  rota: [160, 112, (g, w, h) => {
    fill(g, w, h, '#fcfbf6');
    g.fillStyle = NAVY;
    g.fillRect(0, 0, w, 16);
    g.textBaseline = 'middle';
    text(g, 'SHIFT ROTA', w / 2, 9, 11, '#fff');
    const cs = ['#8fc0e8', '#f2b56a', '#a4d49a', '#e89a9a'];
    for (let y = 0; y < 6; y++) for (let x = 0; x < 7; x++) {
      g.fillStyle = cs[(x * 3 + y * 5) % 4];
      if ((x * 7 + y * 3) % 5) g.fillRect(26 + x * 18, 22 + y * 14, 16, 12);
    }
    g.fillStyle = '#555';
    for (let y = 0; y < 6; y++) g.fillRect(4, 27 + y * 14, 18, 2);
  }],
  directory: [256, 480, (g, w, h) => {
    fill(g, w, h, '#161d2a');
    mark(g, 36, 40, 22, AMBER, CREAM);
    g.textBaseline = 'middle';
    text(g, 'DIRECTORY', 70, 42, 27, CREAM, 'bold', 'left');
    const rows: [string, string][] = [['4', 'Executive'], ['3', 'Operations'], ['2', 'Call Floor B'], ['1', 'Call Floor A'], ['1', 'Gallery'], ['G', 'Atrium · Café'], ['G', 'Reception'], ['B', 'Parking']];
    rows.forEach(([n, t], i) => {
      const y = 100 + i * 44;
      if (i === 4) {
        g.fillStyle = AMBER;
        g.fillRect(10, y - 19, w - 20, 38);
      }
      round(g, 18, y - 14, 28, 28, 4, i === 4 ? '#161d2a' : '#2b3850');
      text(g, n, 32, y + 1, 18, CREAM);
      text(g, t, 60, y + 1, 20, i === 4 ? '#161d2a' : '#d8dde3', i === 4 ? 'bold' : '', 'left');
      if (i === 4) text(g, 'HERE', w - 20, y + 1, 13, '#161d2a', 'bold', 'right');
    });
    lines(g, 20, 456, w - 40, 2, 8, 'rgba(255,255,255,0.35)');
  }],
  // ------------------------------------------------------------- the café
  menu: [560, 288, (g, w, h) => {
    fill(g, w, h, '#17191a');
    const r = rng(77);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(230,230,220,${r() * 0.03})`;
      g.beginPath();
      g.ellipse(r() * w, r() * h, 30 + r() * 70, 8 + r() * 20, r() * 3, 0, 7);
      g.fill();
    }
    text(g, 'THE DAILY GRIND', w / 2, 46, 38, '#f1e6cc', 'bold', 'center', 'Georgia');
    g.strokeStyle = '#c98a4a';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(60, 62);
    g.bezierCurveTo(200, 74, 360, 50, 500, 62);
    g.stroke();
    const col = (x: number, head: string, rows: [string, string][]): void => {
      text(g, head, x, 94, 21, '#e8a35c', 'italic', 'left', 'Georgia');
      rows.forEach(([a, b], i) => {
        text(g, a, x, 126 + i * 31, 20, '#efe9dc', '', 'left', 'Georgia');
        text(g, b, x + 214, 126 + i * 31, 20, '#efe9dc', '', 'right', 'Georgia');
      });
    };
    col(38, 'Hot', [['Flat white', '2.80'], ['Americano', '2.40'], ['Masala chai', '2.60'], ['Chai latte', '3.10'], ['Mocha', '3.20']]);
    col(306, 'Eat', [['Samosa (2)', '2.20'], ['Toastie', '4.50'], ['Pain au choc', '2.10'], ['Flapjack', '1.90'], ["Yesterday's", '0.80']]);
  }],
  special: [192, 256, (g, w, h) => {
    fill(g, w, h, '#1b1c1d');
    text(g, 'TODAY', w / 2, 44, 30, '#f1e6cc', 'bold', 'center', 'Georgia');
    text(g, 'is a good day', w / 2, 74, 17, '#c9c1ae', 'italic', 'center', 'Georgia');
    text(g, 'for a', w / 2, 98, 17, '#c9c1ae', 'italic', 'center', 'Georgia');
    text(g, 'SAMOSA', w / 2, 142, 38, '#e8a35c', 'bold', 'center', 'Georgia');
    g.strokeStyle = '#efe9dc';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(96, 162);
    g.lineTo(130, 214);
    g.lineTo(62, 214);
    g.closePath();
    g.stroke();
    text(g, 'open 7 till late', w / 2, 242, 16, '#efe9dc', '', 'center', 'Georgia');
  }],
  grind: [192, 192, (g, w) => {
    g.fillStyle = '#20150e';
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 1, 0, 7);
    g.fill();
    g.strokeStyle = '#e8c790';
    g.lineWidth = 4;
    g.beginPath();
    g.arc(w / 2, w / 2, w / 2 - 9, 0, 7);
    g.stroke();
    text(g, 'THE DAILY', w / 2, 62, 23, '#e8c790', 'bold', 'center', 'Georgia');
    text(g, 'GRIND', w / 2, 154, 32, '#e8c790', 'bold', 'center', 'Georgia');
    g.fillStyle = '#e8c790';
    g.beginPath();
    g.roundRect(66, 80, 50, 36, [2, 2, 18, 18]);
    g.fill();
    g.lineWidth = 6;
    g.beginPath();
    g.arc(118, 94, 10, -1.4, 1.6);
    g.stroke();
  }],
  tiles: [192, 192, (g, w, h) => {
    const r = rng(21);
    fill(g, w, h, '#8d9490');
    // Brick-laid glazed tiles
    for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) {
      const v = 34 + r() * 16;
      const X = x * 48 + (y % 2 ? 24 : 0) + 1;
      g.fillStyle = `rgb(${v},${v + 46},${v + 48})`;
      g.fillRect(X, y * 24 + 1, 46, 22);
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fillRect(X, y * 24 + 1, 46, 4);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(X, y * 24 + 19, 46, 4);
    }
  }],
  till: [160, 112, (g, w, h) => {
    fill(g, w, h, '#0f1b26');
    const cs = ['#e8792b', '#2f86c8', '#3aa66a', '#c8473a', '#8a5ac0', '#c8a02f'];
    for (let i = 0; i < 12; i++) round(g, 6 + (i % 4) * 27, 8 + Math.floor(i / 4) * 33, 24, 29, 3, cs[(i * 5) % 6]);
    round(g, 116, 8, 38, 66, 3, '#f2f0ea');
    lines(g, 119, 14, 32, 6, 9);
    round(g, 116, 80, 38, 25, 3, '#2fae5c');
  }],
  news: [320, 180, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h);
    s.addColorStop(0, '#6f8ca4');
    s.addColorStop(1, '#c9b49a');
    g.fillStyle = s;
    g.fillRect(0, 0, w, h);
    // The building from the air, vans round it, blue lights
    g.fillStyle = '#8f8a80';
    g.fillRect(0, 96, w, 84);
    g.fillStyle = '#d6d0c2';
    g.fillRect(96, 38, 124, 78);
    g.fillStyle = '#9db8c8';
    for (let y = 0; y < 5; y++) for (let x = 0; x < 9; x++) g.fillRect(102 + x * 13, 44 + y * 13, 9, 8);
    for (const [x, y] of [[40, 122], [84, 130], [232, 118], [262, 134]]) {
      g.fillStyle = '#16181c';
      g.fillRect(x, y, 30, 13);
      g.fillStyle = '#5aa0ff';
      g.fillRect(x + 11, y - 3, 8, 3);
    }
    g.fillStyle = '#b3121b';
    g.fillRect(0, 142, w, 24);
    g.fillStyle = '#10131a';
    g.fillRect(0, 166, w, 14);
    g.textBaseline = 'middle';
    text(g, 'BREAKING', 8, 155, 14, '#ffe08a', 'bold', 'left');
    text(g, 'Agents enter a Tempe office', 92, 155, 14, '#fff', 'bold', 'left');
    text(g, 'LIVE', w - 26, 14, 13, '#fff');
    g.fillStyle = '#ff2a2a';
    g.beginPath();
    g.arc(w - 50, 13, 4, 0, 7);
    g.fill();
    lines(g, 8, 172, w - 16, 1, 6, 'rgba(255,255,255,0.7)', 3);
  }],
  // ------------------------------------------------------------ the fridge
  deadbull: [256, 64, (g, w, h) => {
    fill(g, w, h, '#1d3f8a');
    g.fillStyle = '#c9ced7';
    g.beginPath();
    g.moveTo(0, h);
    g.lineTo(90, 0);
    g.lineTo(166, 0);
    g.lineTo(76, h);
    g.fill();
    text(g, 'DEADBULL', w / 2, 46, 40, '#e8343a', 'bold', 'center', 'Arial Black, Arial');
  }],
  canA: [64, 64, canLabel('#1d3f8a', '#e8343a', 'BULL', '#c9ced7')],
  canB: [64, 64, canLabel('#c8281e', '#ffffff', 'KOLA')],
  canC: [64, 64, canLabel('#f08a1c', '#fff2c0', 'FIZZO', '#2e8b3a')],
  canD: [64, 64, canLabel('#e8f2f0', '#2a86a8', 'STILL', '#9ed4e4')],
  canE: [64, 64, canLabel('#2e7a3c', '#eaf6a0', 'LIME')],
  // --------------------------------------------------------- the reception
  reception: [576, 112, (g, w, h) => {
    fill(g, w, h, '#101825');
    mark(g, 58, h / 2, 38, AMBER, CREAM);
    g.textBaseline = 'middle';
    text(g, 'RECEPTION', 116, 46, 50, CREAM, 'bold', 'left');
    text(g, 'All visitors please sign in', 118, 86, 22, '#aeb9cb', '', 'left');
    for (let x = 0; x < w; x += 4) {
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(x, 0, 1, h);
    }
  }],
  queue: [224, 140, (g, w, h) => {
    fill(g, w, h, '#eef2f5');
    g.fillStyle = NAVY;
    g.fillRect(0, 0, w, 20);
    g.textBaseline = 'middle';
    text(g, 'VISITORS TODAY', 8, 11, 12, '#fff', 'bold', 'left');
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#dfe6ec' : '#f6f8fa';
      g.fillRect(4, 25 + i * 14, w - 8, 13);
      g.fillStyle = '#5a6672';
      g.fillRect(10, 30 + i * 14, 40 + ((i * 37) % 44), 3);
      g.fillRect(112, 30 + i * 14, 30, 3);
      g.fillStyle = i < 5 ? '#2fae5c' : '#c8281e';
      g.fillRect(180, 28 + i * 14, 32, 7);
    }
  }],
  cctv: [224, 140, (g, w, h) => {
    fill(g, w, h, '#0a0c0d');
    const r = rng(3);
    for (let i = 0; i < 4; i++) {
      const x = 3 + (i % 2) * 111;
      const y = 3 + Math.floor(i / 2) * 68;
      const s = g.createLinearGradient(x, y, x, y + 64);
      s.addColorStop(0, '#39443f');
      s.addColorStop(1, '#78857c');
      g.fillStyle = s;
      g.fillRect(x, y, 107, 64);
      g.fillStyle = '#28302c';
      for (let k = 0; k < 4; k++) g.fillRect(x + 8 + k * 25, y + 14 + r() * 12, 13, 24);
      g.fillStyle = '#0d0f0e';
      for (let k = 0; k < 3; k++) {
        const px = x + 14 + r() * 78;
        g.fillRect(px, y + 32, 6, 18);
        g.fillRect(px + 5, y + 36, 9, 2.4);
        g.beginPath();
        g.arc(px + 3, y + 29, 3.4, 0, 7);
        g.fill();
      }
      text(g, `CAM ${i + 1}`, x + 4, y + 61, 9, '#d8ffe0', '', 'left', 'monospace');
    }
  }],
  badge: [64, 88, (g, w, h) => {
    round(g, 0, 0, w, h, 6, '#fbfaf6');
    g.fillStyle = AMBER;
    g.fillRect(0, 0, w, 18);
    g.fillStyle = '#b9c3cc';
    g.fillRect(20, 24, 24, 28);
    text(g, 'VISITOR', w / 2, 14, 11, '#fff');
    lines(g, 10, 60, 44, 3, 8);
  }],
  // ----------------------------------------------------- lifts and escalator
  fG: [72, 44, led('G')],
  f3: [72, 44, led('3')],
  fErr: [72, 44, led('E4', '#ffb02a')],
  liftNo: [120, 150, (g, w, h) => {
    fill(g, w, h, '#f4f2ea');
    g.strokeStyle = '#c0221c';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(w / 2, 56, 38, 0, 7);
    g.moveTo(w / 2 - 27, 29);
    g.lineTo(w / 2 + 27, 83);
    g.stroke();
    g.fillStyle = '#1a1a1a';
    g.fillRect(44, 38, 32, 38);
    text(g, 'IN CASE OF FIRE', w / 2, 118, 12, '#c0221c');
    text(g, 'DO NOT USE LIFTS', w / 2, 134, 11, '#1a1a1a');
  }],
  tape: [512, 40, (g, w, h) => {
    fill(g, w, h, '#f2c81c');
    g.fillStyle = '#15161a';
    for (let x = -40; x < w; x += 256) for (let k = 0; k < 2; k++) {
      g.beginPath();
      g.moveTo(x + k * 26, h);
      g.lineTo(x + k * 26 + 18, 0);
      g.lineTo(x + k * 26 + 32, 0);
      g.lineTo(x + k * 26 + 14, h);
      g.fill();
    }
    g.textBaseline = 'middle';
    text(g, 'OUT OF USE', 140, h / 2 + 2, 26, '#15161a');
    text(g, 'OUT OF USE', 396, h / 2 + 2, 26, '#15161a');
  }],
  escal: [160, 64, (g, w, h) => {
    fill(g, w, h, '#1e5bb8');
    g.textBaseline = 'middle';
    text(g, 'HOLD THE HANDRAIL', w / 2, 20, 14, '#fff');
    text(g, 'STAND ON THE RIGHT', w / 2, 42, 13, '#d8e6ff', '');
  }],
  arrow: [64, 64, (g, w, h) => {
    fill(g, w, h, '#052a14');
    g.fillStyle = '#3cff8a';
    g.beginPath();
    g.moveTo(32, 52);
    g.lineTo(12, 30);
    g.lineTo(25, 30);
    g.lineTo(25, 10);
    g.lineTo(39, 10);
    g.lineTo(39, 30);
    g.lineTo(52, 30);
    g.fill();
  }],
  cross: [64, 64, (g, w, h) => {
    fill(g, w, h, '#2c0605');
    g.strokeStyle = '#ff3a28';
    g.lineWidth = 10;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(16, 16);
    g.lineTo(48, 48);
    g.moveTo(48, 16);
    g.lineTo(16, 48);
    g.stroke();
  }],
  // ------------------------------------------------------------- shading
  // Where a wall meets a floor or a ceiling, and under a thing that's stood
  // on something: soft dark, with nothing round it
  ao: [16, 96, (g, w, h) => {
    const s = g.createLinearGradient(0, 0, 0, h);
    s.addColorStop(0, 'rgba(10,10,14,0)');
    s.addColorStop(0.55, 'rgba(10,10,14,0.13)');
    s.addColorStop(0.85, 'rgba(10,10,14,0.36)');
    s.addColorStop(1, 'rgba(10,10,14,0.55)');
    g.fillStyle = s;
    g.fillRect(0, 0, w, h);
  }],
  blob: [96, 96, (g, w) => {
    const s = g.createRadialGradient(w / 2, w / 2, w * 0.1, w / 2, w / 2, w / 2);
    s.addColorStop(0, 'rgba(8,8,12,0.62)');
    s.addColorStop(0.5, 'rgba(8,8,12,0.4)');
    s.addColorStop(1, 'rgba(8,8,12,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, w, w);
  }],
  scorch: [160, 160, (g, w) => {
    const r = rng(5);
    const s = g.createRadialGradient(w / 2, w / 2, 4, w / 2, w / 2, w / 2);
    s.addColorStop(0, 'rgba(8,6,5,0.95)');
    s.addColorStop(0.45, 'rgba(18,14,12,0.75)');
    s.addColorStop(1, 'rgba(30,26,22,0)');
    g.fillStyle = s;
    g.fillRect(0, 0, w, w);
    for (let i = 0; i < 34; i++) {
      g.strokeStyle = `rgba(10,8,6,${0.2 + r() * 0.35})`;
      g.lineWidth = 1 + r() * 2.5;
      const a = r() * Math.PI * 2;
      g.beginPath();
      g.moveTo(w / 2 + Math.cos(a) * 18, w / 2 + Math.sin(a) * 18);
      g.lineTo(w / 2 + Math.cos(a) * (44 + r() * 32), w / 2 + Math.sin(a) * (44 + r() * 32));
      g.stroke();
    }
  }],
  // ------------------------------------------------------------ the floor
  kiosk: [224, 392, (g, w, h) => {
    fill(g, w, h, '#8e0d14');
    g.fillStyle = '#c0161f';
    g.fillRect(0, 0, w, 76);
    triangle(g, 40, 40, 20, '#fff', '#fff');
    text(g, '!', 40, 53, 28, '#c0161f');
    text(g, 'LOCKDOWN', 144, 47, 25, '#fff');
    text(g, 'Shelter in place', w / 2, 108, 21, '#fff');
    text(g, 'Do not use the lifts', w / 2, 134, 16, '#ffd0d0', '');
    // The floor's plan, a mark on it
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 2.5;
    g.strokeRect(22, 158, w - 44, 150);
    g.beginPath();
    g.moveTo(22, 206);
    g.lineTo(90, 206);
    g.moveTo(140, 158);
    g.lineTo(140, 214);
    g.lineTo(202, 214);
    g.stroke();
    g.beginPath();
    g.arc(150, 262, 20, 0, 7);
    g.stroke();
    g.fillStyle = '#ffd23a';
    g.beginPath();
    g.arc(96, 276, 8, 0, 7);
    g.fill();
    text(g, 'You are here', 78, 298, 13, '#ffd23a', 'bold');
    lines(g, 24, 330, w - 48, 4, 13, 'rgba(255,255,255,0.7)', 3);
  }],
  leafletA: [64, 92, memo(11, 'BENEFITS', '#2a6fb8')],
  leafletB: [64, 92, memo(13, 'PARKING', '#e0a030')],
  leafletC: [64, 92, memo(15, 'JOIN US', '#2e8b57')],
  leafletD: [64, 92, memo(17, 'PENSION?', '#c0392b')],
  magA: [92, 124, (g, w, h) => {
    fill(g, w, h, '#c8352c');
    text(g, 'HOLD', w / 2, 30, 30, '#fff');
    g.fillStyle = '#f0c8a0';
    g.beginPath();
    g.arc(46, 72, 20, 0, 7);
    g.fill();
    g.fillStyle = '#20242c';
    g.fillRect(24, 90, 44, 34);
    text(g, 'THE MUSIC ISSUE', w / 2, 118, 9, '#ffe9a0');
  }],
  magB: [92, 124, (g, w, h) => {
    fill(g, w, h, '#2c5f9a');
    text(g, 'CLOSER', w / 2, 26, 21, '#fff');
    g.fillStyle = '#e8d24a';
    g.fillRect(14, 40, 64, 50);
    lines(g, 14, 98, 64, 3, 8, 'rgba(255,255,255,0.8)');
  }],
  wet: [128, 256, (g, w, h) => {
    fill(g, w, h, '#f2c414');
    triangle(g, 64, 64, 36, '#f2c414', '#1a1a1a');
    text(g, '!', 64, 88, 46, '#1a1a1a');
    text(g, 'CAUTION', 64, 138, 23, '#1a1a1a');
    text(g, 'WET FLOOR', 64, 164, 17, '#1a1a1a');
    lines(g, 26, 188, 76, 3, 12);
  }],
  recycle: [64, 64, (g) => {
    g.strokeStyle = '#ffffff';
    g.fillStyle = '#ffffff';
    g.lineWidth = 7;
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(32, 34);
      g.rotate((i * Math.PI * 2) / 3);
      g.beginPath();
      g.moveTo(-10, -18);
      g.lineTo(6, -18);
      g.stroke();
      g.beginPath();
      g.moveTo(4, -28);
      g.lineTo(18, -18);
      g.lineTo(4, -8);
      g.fill();
      g.restore();
    }
  }],
  rug: [384, 272, (g, w, h) => {
    const r = rng(8);
    fill(g, w, h, '#6f3626');
    const b = (i: number, c: string, t: number): void => {
      g.strokeStyle = c;
      g.lineWidth = t;
      g.strokeRect(i, i, w - i * 2, h - i * 2);
    };
    b(10, '#d9b98a', 7);
    b(26, '#2c4258', 14);
    b(42, '#d9b98a', 3);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) {
      const cx = 80 + x * 56;
      const cy = 80 + y * 56;
      for (const [k, c] of [[25, '#d9b98a'], [19, '#2c4258'], [12, '#c86a3a'], [5, '#f0dcb8']] as [number, string][]) {
        g.fillStyle = c;
        g.beginPath();
        g.moveTo(cx, cy - k);
        g.lineTo(cx + k, cy);
        g.lineTo(cx, cy + k);
        g.lineTo(cx - k, cy);
        g.fill();
      }
    }
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,240,210,0.08)';
      g.fillRect(r() * w, r() * h, 2, 1);
    }
  }],
  clock: [192, 192, (g) => {
    g.fillStyle = '#fbfaf5';
    g.beginPath();
    g.arc(96, 96, 95, 0, 7);
    g.fill();
    g.strokeStyle = '#1b1d20';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const L = i % 5 ? 5 : 14;
      g.lineWidth = i % 5 ? 2 : 6;
      g.beginPath();
      g.moveTo(96 + Math.cos(a) * 86, 96 + Math.sin(a) * 86);
      g.lineTo(96 + Math.cos(a) * (86 - L), 96 + Math.sin(a) * (86 - L));
      g.stroke();
    }
    // Seven minutes past nine
    g.lineCap = 'round';
    const hand = (a: number, l: number, t: number, c: string): void => {
      g.strokeStyle = c;
      g.lineWidth = t;
      g.beginPath();
      g.moveTo(96 - Math.sin(a) * 12, 96 + Math.cos(a) * 12);
      g.lineTo(96 + Math.sin(a) * l, 96 - Math.cos(a) * l);
      g.stroke();
    };
    hand(((9 + 7 / 60) / 12) * Math.PI * 2, 46, 8, '#1b1d20');
    hand((7 / 60) * Math.PI * 2, 70, 6, '#1b1d20');
    hand(2.4, 74, 2.5, '#c8281e');
  }],
  printPost: [448, 56, (g, w, h) => {
    fill(g, w, h, '#262a2f');
    g.textBaseline = 'middle';
    text(g, 'PRINT & POST', w / 2, h / 2 + 2, 30, '#f0e6cf');
  }],
  grindStore: [448, 56, (g, w, h) => {
    fill(g, w, h, '#20150e');
    g.textBaseline = 'middle';
    text(g, 'THE DAILY GRIND · STORE', w / 2, h / 2 + 2, 28, '#e8c790', 'bold', 'center', 'Georgia');
  }],
  offA: [248, 112, office(true, 301)],
  offB: [248, 112, office(true, 77)],
  offC: [248, 112, office(true, 905)],
  offD: [248, 112, office(false, 41)],
  offE: [248, 112, office(false, 640)]
} satisfies Record<string, [number, number, Draw]>;

export type GPrint = keyof typeof PRINTS;
export type GK = LabKit<GPrint>;

let sheet: PrintSheet | null = null;
let set: KitSet<GPrint> | null = null;
/** The gallery's eight finishes and its sheet of prints. */
export function gallerySet(): KitSet<GPrint> {
  if (set) return set;
  sheet = packSheet(PRINTS as Record<string, [number, number, Draw]>, 2048, 2048);
  const mats = kitFinishes(atriumReflection(), sheet.tex, true);
  const where = sheet.where;
  (mats.metal as THREE.MeshStandardMaterial).envMapIntensity = 0.95;
  (mats.satin as THREE.MeshStandardMaterial).envMapIntensity = 0.42;
  (mats.glass as THREE.MeshStandardMaterial).envMapIntensity = 0.9;
  return (set = { mats, print: (g, name) => cutPrint(g, where.get(name)!) });
}

/** A kit to build one of the gallery's things out of. */
export const gkit = (): GK => new LabKit<GPrint>(gallerySet());

/** The steel and glass of things the kit doesn't make (a pane he can shoot out) with the atrium in them. */
export function shiny<T extends THREE.MeshStandardMaterial>(m: T, k: number): T {
  m.envMap = atriumReflection();
  m.envMapIntensity = k;
  return m;
}

// --------------------------------------------------- the big surfaces

/** Honed limestone, 80 cm slabs: each with its own veins and shade, fine grout, the odd scuff. */
export function stoneCanvas(): HTMLCanvasElement {
  const r = rng(91);
  return cv(1024, 1024, (g) => {
    const n = 4;
    const s = 1024 / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const v = 188 + r() * 20;
        g.save();
        g.beginPath();
        g.rect(i * s, j * s, s, s);
        g.clip();
        g.fillStyle = `rgb(${v},${v - 4},${v - 11})`;
        g.fillRect(i * s, j * s, s, s);
        for (let k = 0; k < 70; k++) {
          const c = 120 + r() * 80;
          g.fillStyle = `rgba(${c},${c - 6},${c - 14},${0.03 + r() * 0.05})`;
          g.beginPath();
          g.ellipse((i + r()) * s, (j + r()) * s, 4 + r() * 34, 2 + r() * 10, r() * 3, 0, 7);
          g.fill();
        }
        // Veins: a couple, wandering
        for (let k = 0; k < 3; k++) {
          let x = (i + r()) * s;
          let y = j * s;
          let a = Math.PI / 2 + (r() - 0.5) * 1.6;
          g.strokeStyle = `rgba(${130 + r() * 40},${118 + r() * 40},${100 + r() * 40},${0.1 + r() * 0.16})`;
          g.lineWidth = 0.6 + r() * 1.8;
          g.beginPath();
          g.moveTo(x, y);
          for (let q = 0; q < 22; q++) {
            a += (r() - 0.5) * 0.7;
            x += Math.cos(a) * 18;
            y += Math.sin(a) * 18;
            g.lineTo(x, y);
          }
          g.stroke();
        }
        g.restore();
      }
    for (let i = 0; i <= n; i++) {
      g.fillStyle = 'rgba(86,82,76,0.75)';
      g.fillRect(i * s - 1.5, 0, 3, 1024);
      g.fillRect(0, i * s - 1.5, 1024, 3);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(i * s + 1.5, 0, 1.5, 1024);
      g.fillRect(0, i * s + 1.5, 1024, 1.5);
    }
  });
}

/** Carpet tiles, half a metre square, quarter-turned: charcoal loop, a thread of blue, now and then of amber. */
export function carpetCanvas(): HTMLCanvasElement {
  const r = rng(17);
  return cv(512, 512, (g) => {
    fill(g, 512, 512, 'rgb(52,56,66)');
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const x = i * 128;
        const y = j * 128;
        const v = (r() - 0.5) * 10;
        g.fillStyle = `rgb(${52 + v},${56 + v},${67 + v})`;
        g.fillRect(x, y, 128, 128);
        const turned = (i + j) % 2 === 1;
        for (let k = 0; k < 42; k++) {
          const c = 34 + r() * 52;
          const col = r() < 0.07 ? 'rgba(196,112,52,0.4)' : r() < 0.2 ? 'rgba(84,112,156,0.42)' : `rgba(${c},${c + 3},${c + 12},0.5)`;
          g.fillStyle = col;
          const at = r() * 128;
          const from = r() * 100;
          const len = 20 + r() * 108;
          if (turned) g.fillRect(x + from, y + at, Math.min(len, 128 - from), 1.6);
          else g.fillRect(x + at, y + from, 1.6, Math.min(len, 128 - from));
        }
        g.strokeStyle = 'rgba(20,22,28,0.5)';
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, y + 0.5, 127, 127);
      }
    // The loops themselves
    for (let i = 0; i < 26000; i++) {
      const c = r() < 0.5 ? 20 : 110;
      g.fillStyle = `rgba(${c},${c + 3},${c + 10},0.2)`;
      g.fillRect(r() * 512, r() * 512, 1.5, 2.2);
    }
  });
}

/** Painted plaster: hardly anything, but not nothing. Roller stipple, a patch or two of filler. */
export function plasterCanvas(): HTMLCanvasElement {
  const r = rng(55);
  return cv(512, 512, (g) => {
    fill(g, 512, 512, '#ffffff');
    for (let i = 0; i < 40; i++) {
      const c = 200 + r() * 40;
      g.fillStyle = `rgba(${c},${c},${c},0.1)`;
      g.beginPath();
      g.ellipse(r() * 512, r() * 512, 40 + r() * 90, 20 + r() * 60, r() * 3, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 22000; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.045)' : 'rgba(255,255,255,0.2)';
      g.fillRect(r() * 512, r() * 512, 2, 2);
    }
  });
}

/** Block wall, painted over: the coursing under the paint. One tile: 0.9 m × 0.4 m, two courses. */
export function blockCanvas(): HTMLCanvasElement {
  const r = rng(29);
  return cv(576, 256, (g) => {
    fill(g, 576, 256, '#f2efe6');
    for (let y = 0; y < 2; y++)
      for (let x = -1; x < 3; x++) {
        const X = x * 288 + (y ? 144 : 0);
        const v = 232 + r() * 14;
        g.fillStyle = `rgb(${v},${v - 2},${v - 9})`;
        g.fillRect(X + 4, y * 128 + 4, 280, 120);
        g.fillStyle = 'rgba(255,255,255,0.6)';
        g.fillRect(X + 4, y * 128 + 4, 280, 3);
        g.fillStyle = 'rgba(70,64,52,0.4)';
        g.fillRect(X + 4, y * 128 + 121, 280, 5);
        g.fillRect(X + 282, y * 128 + 4, 4, 120);
      }
    for (let i = 0; i < 5000; i++) {
      g.fillStyle = `rgba(${60 + r() * 60},${58 + r() * 60},${50 + r() * 50},${r() * 0.16})`;
      g.fillRect(r() * 576, r() * 256, 1 + r() * 2.5, 1 + r() * 2);
    }
  });
}

/** Concrete, trowelled: for a landing and its steps. */
export function concreteCanvas(): HTMLCanvasElement {
  const r = rng(61);
  return cv(512, 512, (g) => {
    fill(g, 512, 512, '#a7a59e');
    for (let i = 0; i < 260; i++) {
      const c = 120 + r() * 80;
      g.fillStyle = `rgba(${c},${c - 2},${c - 8},0.09)`;
      g.beginPath();
      g.ellipse(r() * 512, r() * 512, 10 + r() * 80, 6 + r() * 34, r() * 3, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 9000; i++) {
      const c = 60 + r() * 150;
      g.fillStyle = `rgba(${c},${c},${c - 5},0.2)`;
      g.fillRect(r() * 512, r() * 512, 1 + r() * 1.5, 1 + r() * 1.5);
    }
    // Scuffs off a thousand shoes, gum
    for (let i = 0; i < 30; i++) {
      g.strokeStyle = `rgba(40,38,36,${0.08 + r() * 0.12})`;
      g.lineWidth = 1 + r() * 3;
      const x = r() * 512;
      const y = r() * 512;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + r() * 40, y + r() * 20 - 10, x + 30 + r() * 50, y + r() * 30 - 15);
      g.stroke();
    }
    for (let i = 0; i < 9; i++) {
      g.fillStyle = 'rgba(50,48,46,0.45)';
      g.beginPath();
      g.ellipse(r() * 512, r() * 512, 4 + r() * 3, 3 + r() * 3, r(), 0, 7);
      g.fill();
    }
  });
}

/** Big pale wall panels, their joints and fixings. One tile: 2.4 m × 1.2 m of it. */
export function panelCanvas(): HTMLCanvasElement {
  const r = rng(83);
  return cv(1024, 512, (g) => {
    fill(g, 1024, 512, '#e9e5da');
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < 2; x++) {
        const v = 226 + r() * 12;
        g.fillStyle = `rgb(${v},${v - 3},${v - 12})`;
        g.fillRect(x * 512, y * 256, 512, 256);
        const sh = g.createLinearGradient(0, y * 256, 0, y * 256 + 256);
        sh.addColorStop(0, 'rgba(255,255,255,0.05)');
        sh.addColorStop(1, 'rgba(60,54,44,0.04)');
        g.fillStyle = sh;
        g.fillRect(x * 512, y * 256, 512, 256);
        for (let i = 0; i < 700; i++) {
          g.fillStyle = `rgba(${90 + r() * 90},${86 + r() * 86},${74 + r() * 80},0.1)`;
          g.fillRect(x * 512 + r() * 512, y * 256 + r() * 256, 1 + r() * 9, 1);
        }
        g.fillStyle = 'rgba(70,64,54,0.62)';
        g.fillRect(x * 512, y * 256, 512, 3);
        g.fillRect(x * 512, y * 256, 3, 256);
        g.fillStyle = 'rgba(255,255,255,0.5)';
        g.fillRect(x * 512 + 3, y * 256 + 3, 509, 2);
        g.fillRect(x * 512 + 3, y * 256 + 3, 2, 253);
        for (const [a, b] of [[26, 24], [486, 24], [26, 232], [486, 232]]) {
          g.fillStyle = 'rgba(80,76,66,0.5)';
          g.beginPath();
          g.arc(x * 512 + a, y * 256 + b, 3.6, 0, 7);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,0.5)';
          g.beginPath();
          g.arc(x * 512 + a - 1, y * 256 + b - 1.4, 1.8, 0, 7);
          g.fill();
        }
      }
  });
}

/** The gallery's ceiling: the office's tiles, with the grid they sit in standing proud of them. */
export function galleryCeilingCanvas(): HTMLCanvasElement {
  const src = ceilingTileCanvas();
  return cv(src.width, src.height, (g) => {
    g.drawImage(src, 0, 0);
    const w = src.width;
    const h = src.height;
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillRect(0, 0, w, Math.max(2, h * 0.02));
    g.fillRect(0, 0, Math.max(2, w * 0.02), h);
    g.fillStyle = 'rgba(40,40,36,0.45)';
    g.fillRect(0, Math.max(2, h * 0.02), w, Math.max(1, h * 0.008));
    g.fillRect(Math.max(2, w * 0.02), 0, Math.max(1, w * 0.008), h);
  });
}

/** Morning cloud over a skylight, going by. */
export function skyCanvas(): HTMLCanvasElement {
  const r = rng(404);
  return cv(1024, 512, (g) => {
    const s = g.createLinearGradient(0, 0, 0, 512);
    s.addColorStop(0, '#b7cbdb');
    s.addColorStop(1, '#b7cbdb');
    g.fillStyle = s;
    g.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 260; i++) {
      const x = r() * 1024;
      const y = r() * 512;
      const R = 24 + r() * 90;
      const v = 214 + r() * 40;
      // (drawn again a tile over: it goes round)
      for (const dx of [-1024, 0, 1024])
        for (const dy of [-512, 0, 512]) {
          if (x + dx + R < 0 || x + dx - R > 1024 || y + dy + R < 0 || y + dy - R > 512) continue;
          const q = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, R);
          q.addColorStop(0, `rgba(${v},${v + 2},${v + 5},0.32)`);
          q.addColorStop(1, `rgba(${v},${v + 2},${v + 5},0)`);
          g.fillStyle = q;
          g.fillRect(x + dx - R, y + dy - R, R * 2, R * 2);
        }
    }
  });
}
