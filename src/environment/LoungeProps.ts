import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit, M, std } from './WorkstationProps';
import { dartboardCanvas } from './PlanePrints';

/**
 * LoungeProps — what's in the management's lounge on the top floor: the pool
 * table, the bar and what's behind it, the card table, the cabinet that takes
 * coins, the cues, the darts, the prizes they gave themselves.
 *
 * Each is stood at its own origin on the floor. Small coloured things (balls,
 * bottles, chips, cards) are one mesh with their colours in the corners, so a
 * hundred of them is a single draw.
 */

const oak = (): THREE.Material => std(0x4b2a18, 0.42);
const oakDark = (): THREE.Material => std(0x351c10, 0.45);
const oakLit = (): THREE.Material => std(0x6a3f24, 0.4);
const brass = (): THREE.Material => std(0xb8924a, 0.28, 0.85);
const felt = (): THREE.Material => std(0x1d6a47, 0.97);
const feltDark = (): THREE.Material => std(0x17573a, 0.97);
const marble = (): THREE.Material => std(0x1b1a1c, 0.14, 0.05);

function texture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** A run of numbers, the same every time. */
function dice(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

let tintMats: { matte: THREE.MeshStandardMaterial; gloss: THREE.MeshStandardMaterial } | null = null;

/** Little things of all colours, folded into the one mesh. */
class Tinted {
  private list: THREE.BufferGeometry[] = [];
  private o = new THREE.Object3D();
  private c = new THREE.Color();

  add(geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
    this.o.position.set(x, y, z);
    this.o.rotation.set(rx, ry, rz);
    this.o.updateMatrix();
    g.applyMatrix4(this.o.matrix);
    this.c.setHex(color);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([this.c.r, this.c.g, this.c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.list.push(g);
    return this;
  }

  build(gloss = true, surface = 'glass'): THREE.Mesh {
    tintMats ??= {
      matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }),
      gloss: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.05 })
    };
    const m = new THREE.Mesh(mergeGeometries(this.list, false)!, gloss ? tintMats.gloss : tintMats.matte);
    m.userData.surface = surface;
    return m;
  }
}

// -------------------------------------------------------------- pool table

export const POOL = { w: 2.24, d: 1.24, h: 0.8 } as const;

/** A bar-size pool table, its long side along X. Stood up; the level puts it on its side. */
export function poolTable(): THREE.Group {
  const k = new Kit();
  const { w, d, h } = POOL;
  const rail = 0.13;
  const inX = w - rail * 2;
  const inZ = d - rail * 2;
  k.box(inX, 0.03, inZ, felt(), 0, h - 0.035, 0);
  // The lines on the cloth: the head string, the spot
  k.box(0.004, 0.0012, inZ, std(0xcfe6d6, 0.9), -inX / 4, h - 0.0195, 0);
  k.cyl(0.012, 0.012, 0.0015, std(0xf0f0ea, 0.9), inX / 4, h - 0.019, 0, 0, 0, 0, 12);
  // Rails, their caps, the sights let into them
  for (const s of [-1, 1]) {
    k.round(w, 0.075, rail, 0.018, oakLit(), 0, h - 0.012, s * (d / 2 - rail / 2));
    k.round(rail, 0.0752, d - 0.02, 0.018, oakLit(), s * (w / 2 - rail / 2), h - 0.012, 0);
    for (const x of [-3, -2, -1, 1, 2, 3]) k.box(0.014, 0.002, 0.014, std(0xe9e2cc, 0.4), (x * inX) / 8, h + 0.0262, s * (d / 2 - rail / 2), 0, Math.PI / 4);
    // Cushions: two a side with the middle pocket between them, one at each end
    for (const e of [-1, 1]) k.round(inX / 2 - 0.12, 0.034, 0.045, 0.014, feltDark(), e * (inX / 4), h - 0.004, s * (inZ / 2 - 0.02));
    k.round(0.045, 0.034, inZ - 0.14, 0.014, feltDark(), s * (inX / 2 - 0.02), h - 0.004, 0);
  }
  // Pockets, brass round the corners
  for (const x of [-1, 0, 1]) {
    for (const z of [-1, 1]) {
      const px = x * (inX / 2 - 0.004);
      const pz = z * (inZ / 2 + (x ? -0.004 : 0.02));
      k.cyl(0.056, 0.05, 0.07, M.black(), px, h - 0.01, pz, 0, 0, 0, 16);
      k.add(new THREE.TorusGeometry(0.058, 0.009, 6, 18), brass(), px, h + 0.026, pz, Math.PI / 2);
      if (x) k.round(0.1, 0.09, 0.1, 0.02, brass(), x * (w / 2 - 0.048), h - 0.014, z * (d / 2 - 0.048));
    }
  }
  // The frame under it, moulded, and the return down one end
  k.box(w - 0.12, 0.2, d - 0.12, oak(), 0, h - 0.15, 0);
  k.round(w - 0.08, 0.035, d - 0.08, 0.012, oakDark(), 0, h - 0.255, 0);
  k.box(w - 0.3, 0.06, 0.012, oakLit(), 0, h - 0.15, d / 2 - 0.056);
  k.box(w - 0.3, 0.06, 0.012, oakLit(), 0, h - 0.15, -d / 2 + 0.056);
  k.box(w - 0.3, 0.02, d - 0.3, oakDark(), 0, h - 0.262, 0);
  // Legs: a block, a turned drum, a foot
  for (const x of [-1, 1]) {
    for (const z of [-1, 1]) {
      const lx = x * (w / 2 - 0.24);
      const lz = z * (d / 2 - 0.2);
      k.box(0.17, 0.1, 0.17, oak(), lx, h - 0.31, lz);
      k.cyl(0.075, 0.05, 0.09, oakLit(), lx, h - 0.4, lz, 0, 0, 0, 18);
      k.cyl(0.05, 0.082, 0.12, oak(), lx, h - 0.5, lz, 0, 0, 0, 18);
      k.cyl(0.082, 0.05, 0.13, oak(), lx, h - 0.622, lz, 0, 0, 0, 18);
      k.cyl(0.066, 0.075, 0.1, oakDark(), lx, 0.06, lz, 0, 0, 0, 18);
    }
  }
  return k.build();
}

const BALLS = [0xf4f1e6, 0xe8b81c, 0x1c3f9e, 0xb92420, 0x4a2a72, 0xd96a1a, 0x1b6b3a, 0x7a1f26, 0x141414, 0xe8b81c, 0x1c3f9e, 0xb92420, 0x1b6b3a];

/** The balls, gone everywhere: each at a spot on the floor. */
export function poolBalls(at: [number, number][]): THREE.Mesh {
  const t = new Tinted();
  const geo = new THREE.SphereGeometry(0.0286, 14, 10);
  at.forEach(([x, z], i) => t.add(geo, BALLS[i % BALLS.length], x, 0.0286, z));
  return t.build(true, 'wood');
}

/** A cue, lying along X. */
export function cue(): THREE.Group {
  const k = new Kit();
  k.cyl(0.0065, 0.0095, 0.76, std(0xcaa268, 0.35), 0.36, 0.013, 0, 0, 0, -Math.PI / 2, 8);
  k.cyl(0.0095, 0.0145, 0.68, std(0x3a1510, 0.3), -0.36, 0.014, 0, 0, 0, -Math.PI / 2, 8);
  k.cyl(0.0098, 0.0098, 0.02, brass(), -0.02, 0.014, 0, 0, 0, Math.PI / 2, 8);
  k.cyl(0.0062, 0.0062, 0.012, std(0x2a5d8f, 0.8), 0.746, 0.013, 0, 0, 0, Math.PI / 2, 8);
  k.cyl(0.0146, 0.0146, 0.02, M.black(), -0.7, 0.0146, 0, 0, 0, Math.PI / 2, 8);
  return k.build();
}

/** The cue rack: back against the wall at z = 0, facing +Z. Three cues left in it, the triangle on its hook. */
export function cueRack(): THREE.Group {
  const k = new Kit();
  k.round(0.9, 0.13, 0.03, 0.01, oak(), 0, 1.72, 0.015);
  k.round(0.9, 0.1, 0.09, 0.012, oak(), 0, 0.42, 0.045);
  k.box(0.9, 1.22, 0.012, oakDark(), 0, 1.06, 0.006);
  for (let i = 0; i < 6; i++) {
    const x = -0.375 + i * 0.15;
    k.cyl(0.011, 0.011, 0.05, brass(), x - 0.022, 1.72, 0.05, Math.PI / 2, 0, 0, 8);
    k.cyl(0.011, 0.011, 0.05, brass(), x + 0.022, 1.72, 0.05, Math.PI / 2, 0, 0, 8);
    if (i === 1 || i === 2 || i === 5) {
      k.cyl(0.0065, 0.0095, 0.74, std(0xcaa268, 0.35), x, 1.52, 0.052, 0, 0, 0, 8);
      k.cyl(0.0095, 0.0145, 0.68, std([0x3a1510, 0x14202e, 0x1f3a26][i % 3], 0.3), x, 0.81, 0.052, 0, 0, 0, 8);
    }
  }
  // The triangle
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 2;
    k.round(0.31, 0.022, 0.05, 0.008, oakLit(), -0.03 + Math.cos(a + Math.PI) * 0.088, 1.08 + Math.sin(a + Math.PI) * 0.088, 0.045, 0, 0, a + Math.PI / 2);
  }
  return k.build();
}

/** The lamp over the table: three glass shades on a brass bar, hung off two chains from the ceiling at `up`. */
export function billiardLamp(up: number): THREE.Group {
  const k = new Kit();
  const shade = std(0x1c5b3c, 0.3, 0.1, { side: THREE.DoubleSide });
  const bulb = std(0xfff0c8, 0.6, 0, { emissive: 0xffdf9c, emissiveIntensity: 2.4 });
  k.cyl(0.014, 0.014, 1.5, brass(), 0, 0.3, 0, 0, 0, Math.PI / 2, 10);
  for (const x of [-0.56, 0, 0.56]) {
    k.cyl(0.012, 0.012, 0.08, brass(), x, 0.26, 0, 0, 0, 0, 8);
    k.add(new THREE.CylinderGeometry(0.045, 0.2, 0.17, 24, 1, true), shade, x, 0.145, 0);
    k.add(new THREE.TorusGeometry(0.2, 0.006, 6, 24), brass(), x, 0.06, 0, Math.PI / 2);
    k.cyl(0.05, 0.05, 0.03, brass(), x, 0.235, 0, 0, 0, 0, 14);
    k.add(new THREE.SphereGeometry(0.05, 12, 8), bulb, x, 0.1, 0);
  }
  for (const x of [-0.62, 0.62]) {
    k.cyl(0.004, 0.004, up - 0.3, brass(), x, 0.3 + (up - 0.3) / 2, 0, 0, 0, 0, 5);
    k.cyl(0.035, 0.04, 0.02, brass(), x, up - 0.01, 0, 0, 0, 0, 14);
  }
  return k.build();
}

// --------------------------------------------------------------------- bar

export const BAR = { h: 1.06, d: 0.5, step: 0.28 } as const;

/** The counter, `len` along X, its front to −Z: panels, a brass rail for the feet, a stone top out over them. */
export function barCounter(len: number): THREE.Group {
  const k = new Kit();
  const { h, d } = BAR;
  k.box(len, h - 0.06, d - 0.1, oak(), 0, (h - 0.06) / 2, 0.05);
  k.round(len + 0.08, 0.05, d + 0.16, 0.018, marble(), 0, h - 0.025, -0.02);
  k.box(len, 0.12, 0.02, oakDark(), 0, 0.06, -d / 2 + 0.09);
  const n = Math.round(len / 0.72);
  const w = len / n;
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + w * (i + 0.5);
    k.round(w - 0.1, 0.62, 0.025, 0.01, oakLit(), x, 0.52, -d / 2 + 0.09);
    k.round(w - 0.22, 0.5, 0.02, 0.008, oak(), x, 0.52, -d / 2 + 0.076);
    k.round(0.05, 0.86, 0.045, 0.01, oakDark(), x - w / 2, 0.54, -d / 2 + 0.085);
  }
  k.round(len, 0.05, 0.05, 0.012, oakDark(), 0, 0.93, -d / 2 + 0.075);
  // The foot rail on its brackets
  k.cyl(0.02, 0.02, len - 0.1, brass(), 0, 0.2, -d / 2 - 0.09, 0, 0, Math.PI / 2, 12);
  for (let i = 0; i <= n; i += 2) {
    const x = -len / 2 + 0.08 + ((len - 0.16) * i) / n;
    k.box(0.02, 0.02, 0.17, brass(), x, 0.2, -d / 2);
    k.add(new THREE.SphereGeometry(0.03, 10, 8), brass(), x, 0.2, -d / 2 - 0.09);
  }
  // Behind it: a shelf, a sink cut into the back edge, the towel over it
  k.box(len - 0.1, 0.03, 0.2, oakDark(), 0, 0.68, d / 2 - 0.02);
  return k.build();
}

/** Beer taps: a brass column across the counter, three pulls. */
export function beerTaps(): THREE.Group {
  const k = new Kit();
  for (const x of [-0.16, 0.16]) k.cyl(0.028, 0.034, 0.3, brass(), x, 0.15, 0, 0, 0, 0, 14);
  k.cyl(0.036, 0.036, 0.5, brass(), 0, 0.32, 0, 0, 0, Math.PI / 2, 16);
  for (const s of [-1, 1]) k.add(new THREE.SphereGeometry(0.037, 12, 8), brass(), s * 0.25, 0.32, 0);
  [0x8a1a1a, 0x1c4a2c, 0x1b2f55].forEach((c, i) => {
    const x = (i - 1) * 0.15;
    k.cyl(0.009, 0.012, 0.07, brass(), x, 0.29, 0.055, 0.5, 0, 0, 8);
    k.cyl(0.018, 0.01, 0.17, std(c, 0.35), x, 0.43, 0.02, 0.12, 0, 0, 12);
    k.cyl(0.026, 0.026, 0.012, std(0xefe6cf, 0.4), x, 0.32, -0.036, Math.PI / 2, 0, 0, 16);
  });
  k.box(0.5, 0.012, 0.16, M.steel(), 0, 0.006, 0.05);
  return k.build();
}

const GLASS = [0x2c4a1c, 0x6b3a12, 0xd8dcd8, 0x8a5a1c, 0x1f3f5c, 0x4a1414, 0xb98a3a, 0x274c33, 0xe2dccb, 0x5a2a0e];

/** One bottle: a body, its shoulders, the neck, a cap and a label. */
function bottle(t: Tinted, r: () => number, x: number, y: number, z: number, lie = 0): void {
  const c = GLASS[Math.floor(r() * GLASS.length)];
  const fat = 0.03 + r() * 0.012;
  const h = 0.15 + r() * 0.05;
  const lab = [0xefe7d2, 0xc9a24a, 0x222222, 0xb8322a, 0xf4f4ee][Math.floor(r() * 5)];
  const yaw = r() * 6;
  if (lie) {
    t.add(new THREE.CylinderGeometry(fat, fat, h, 10), c, x, y + fat, z, 0, yaw, Math.PI / 2);
    const dx = Math.cos(yaw) * (h / 2 + 0.045);
    const dz = -Math.sin(yaw) * (h / 2 + 0.045);
    t.add(new THREE.CylinderGeometry(0.012, fat * 0.9, 0.09, 8), c, x - dx, y + fat, z - dz, 0, yaw, Math.PI / 2);
    return;
  }
  t.add(new THREE.CylinderGeometry(fat, fat, h, 10), c, x, y + h / 2, z);
  t.add(new THREE.CylinderGeometry(0.012, fat, 0.045, 10), c, x, y + h + 0.0225, z);
  t.add(new THREE.CylinderGeometry(0.011, 0.012, 0.06, 8), c, x, y + h + 0.075, z);
  t.add(new THREE.CylinderGeometry(0.0135, 0.0135, 0.02, 8), lab === 0x222222 ? 0xc9a24a : 0x1c1c1c, x, y + h + 0.112, z);
  t.add(new THREE.CylinderGeometry(fat + 0.0008, fat + 0.0008, h * 0.45, 10, 1, true), lab, x, y + h * 0.45, z);
}

/**
 * Behind the bar, `len` along X, its back to the wall at z = 0 and facing
 * −Z: cupboards, a counter, a smoked mirror and three lit shelves of bottles,
 * the gaps where some have been shot off them, the lounge's name over the lot.
 */
export function backBar(len: number, up: number): THREE.Group {
  const k = new Kit();
  const r = dice(77);
  const top = BAR.step + 0.92;
  k.box(len, top - 0.04, 0.38, oak(), 0, (top - 0.04) / 2, -0.19);
  k.round(len + 0.04, 0.04, 0.42, 0.014, marble(), 0, top - 0.02, -0.2);
  const n = Math.round(len / 0.6);
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (len / n) * (i + 0.5);
    k.round(len / n - 0.03, top - 0.42, 0.02, 0.008, oakLit(), x, BAR.step + 0.44, -0.385);
    k.cyl(0.008, 0.008, 0.1, brass(), x + (i % 2 ? -1 : 1) * (len / n / 2 - 0.06), BAR.step + 0.56, -0.405, 0, 0, 0, 8);
  }
  // The mirror, in its frame
  const mid = (top + up) / 2;
  k.box(len - 0.1, up - top, 0.02, std(0x2b3236, 0.08, 0.75), 0, mid, -0.012);
  for (const s of [-1, 1]) {
    k.round(0.12, up - top, 0.26, 0.02, oakDark(), s * (len / 2 - 0.06), mid, -0.13);
    k.round(0.16, 0.05, 0.3, 0.012, oakLit(), s * (len / 2 - 0.06), top + 0.03, -0.15);
  }
  k.round(len + 0.06, 0.3, 0.3, 0.02, oakDark(), 0, up - 0.15, -0.15);
  k.round(len + 0.14, 0.05, 0.36, 0.016, oakLit(), 0, up - 0.02, -0.18);
  k.round(len + 0.1, 0.03, 0.33, 0.01, oakLit(), 0, up - 0.3, -0.165);
  const strip = std(0xfff2d6, 0.6, 0, { emissive: 0xffd896, emissiveIntensity: 1.7 });
  const plate = std(0xb9cfd0, 0.12, 0.1, { transparent: true, opacity: 0.4 });
  const t = new Tinted();
  const shelves = [top, top + 0.36, top + 0.7];
  shelves.forEach((y, row) => {
    if (row) {
      k.box(len - 0.26, 0.016, 0.2, plate, 0, y - 0.008, -0.12);
      k.box(len - 0.28, 0.01, 0.012, strip, 0, y - 0.022, -0.05);
      for (let x = -len / 2 + 0.6; x < len / 2 - 0.3; x += 1.15) k.box(0.014, 0.05, 0.16, brass(), x, y - 0.04, -0.1);
    }
    for (let x = -len / 2 + 0.24; x < len / 2 - 0.2; x += 0.085 + r() * 0.03) {
      // (and some of them are gone)
      const hole = Math.sin(x * 2.3 + row * 1.7) > 0.72;
      if (hole || r() < 0.12) continue;
      bottle(t, r, x, y, -0.13 + (r() - 0.5) * 0.06 - (row ? 0 : 0.04), 0);
    }
  });
  const g = k.build();
  const m = t.build();
  g.add(m);
  // The name over it
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 0.25),
    new THREE.MeshStandardMaterial({
      map: texture(1024, 96, (c) => {
        c.clearRect(0, 0, 1024, 96);
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = 'bold 62px Georgia, "Times New Roman", serif';
        c.fillStyle = '#2a1509';
        c.fillText("THE CLOSERS' LOUNGE", 515, 52, 980);
        c.fillStyle = '#e2bd6e';
        c.fillText("THE CLOSERS' LOUNGE", 512, 48, 980);
      }),
      transparent: true,
      roughness: 0.35,
      metalness: 0.5
    })
  );
  sign.position.set(0, up - 0.16, -0.303);
  sign.rotation.y = Math.PI;
  g.add(sign);
  return g;
}

/** What's left on the counter and what's gone over: bottles and tumblers stood, knocked down and broken. */
export function barLeavings(len: number, seed: number): THREE.Group {
  const g = new THREE.Group();
  const t = new Tinted();
  const r = dice(seed);
  for (let i = 0; i < 9; i++) {
    const x = -len / 2 + 0.3 + r() * (len - 0.6);
    bottle(t, r, x, 0, (r() - 0.5) * 0.28, r() < 0.45 ? 1 : 0);
  }
  for (let i = 0; i < 12; i++) {
    const x = -len / 2 + 0.3 + r() * (len - 0.6);
    const z = (r() - 0.5) * 0.3;
    const down = r() < 0.4;
    t.add(new THREE.CylinderGeometry(0.036, 0.03, 0.09, 12, 1, true), 0xc6d6d8, x, down ? 0.034 : 0.045, z, 0, r() * 6, down ? Math.PI / 2 : 0);
    t.add(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 12), 0xb9c9cc, x, down ? 0.034 : 0.004, z, 0, 0, down ? Math.PI / 2 : 0);
  }
  g.add(t.build());
  return g;
}

/** Broken glass on the floor, and bottles that rolled. */
export function brokenGlass(n: number, spread: number, seed: number): THREE.Group {
  const g = new THREE.Group();
  const t = new Tinted();
  const r = dice(seed);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * spread;
    const s = 0.012 + r() * 0.03;
    t.add(new THREE.TetrahedronGeometry(s, 0), GLASS[Math.floor(r() * GLASS.length)], Math.cos(a) * d, s * 0.3, Math.sin(a) * d, r() * 3, r() * 6, r() * 3);
  }
  for (let i = 0; i < Math.ceil(n / 14); i++) {
    const a = r() * Math.PI * 2;
    bottle(t, r, Math.cos(a) * spread * 0.8, 0, Math.sin(a) * spread * 0.8, 1);
  }
  g.add(t.build());
  return g;
}

/** A bar stool: a button seat on a brass column. */
export function loungeStool(): THREE.Group {
  const k = new Kit();
  const hide = std(0x5c1d1a, 0.5);
  k.cyl(0.185, 0.18, 0.07, hide, 0, 0.75, 0, 0, 0, 0, 24);
  k.add(new THREE.SphereGeometry(0.185, 24, 6, 0, Math.PI * 2, 0, Math.PI / 2), hide, 0, 0.783, 0, 0, 0, 0, 1, 0.16, 1);
  k.add(new THREE.TorusGeometry(0.184, 0.01, 8, 28), brass(), 0, 0.722, 0, Math.PI / 2);
  k.cyl(0.009, 0.009, 0.01, brass(), 0, 0.812, 0, 0, 0, 0, 10);
  k.cyl(0.026, 0.026, 0.66, brass(), 0, 0.38, 0, 0, 0, 0, 14);
  k.add(new THREE.TorusGeometry(0.15, 0.01, 8, 24), brass(), 0, 0.3, 0, Math.PI / 2);
  for (const a of [0, Math.PI / 2]) k.box(0.3, 0.012, 0.012, brass(), 0, 0.3, 0, 0, a);
  k.cyl(0.05, 0.2, 0.05, brass(), 0, 0.03, 0, 0, 0, 0, 26);
  return k.build();
}

// --------------------------------------------------------------- the rest

/** The card table: a round of felt in a padded rim, on a turned leg. `r` out to the rim's edge. */
export const CARDS_R = 0.64;
export function cardTable(): THREE.Group {
  const k = new Kit();
  const R = CARDS_R;
  k.cyl(R - 0.06, R - 0.06, 0.03, felt(), 0, 0.735, 0, 0, 0, 0, 36);
  k.cyl(R - 0.04, R - 0.06, 0.05, oak(), 0, 0.7, 0, 0, 0, 0, 36);
  k.add(new THREE.TorusGeometry(R - 0.05, 0.045, 10, 40), std(0x2b1611, 0.5), 0, 0.745, 0, Math.PI / 2);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    k.cyl(0.036, 0.036, 0.012, brass(), Math.cos(a) * (R - 0.15), 0.752, Math.sin(a) * (R - 0.15), 0, 0, 0, 16);
    k.cyl(0.029, 0.029, 0.0125, M.black(), Math.cos(a) * (R - 0.15), 0.7525, Math.sin(a) * (R - 0.15), 0, 0, 0, 16);
  }
  k.cyl(0.06, 0.045, 0.2, oakLit(), 0, 0.58, 0, 0, 0, 0, 18);
  k.cyl(0.045, 0.085, 0.16, oak(), 0, 0.4, 0, 0, 0, 0, 18);
  k.cyl(0.085, 0.06, 0.2, oak(), 0, 0.22, 0, 0, 0, 0, 18);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    k.round(0.34, 0.06, 0.07, 0.02, oakDark(), Math.cos(a) * 0.17, 0.09, Math.sin(a) * 0.17, 0, -a, -0.22);
  }
  return k.build();
}

/** The hand that was being played: cards and chips over the carpet. */
export function cardsAndChips(spread: number, seed: number): THREE.Group {
  const g = new THREE.Group();
  const t = new Tinted();
  const r = dice(seed);
  const card = new THREE.BoxGeometry(0.063, 0.0008, 0.089);
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * spread;
    t.add(card, r() < 0.5 ? 0xf3f0e6 : [0x8a1c22, 0x1d3a78][seed % 2], Math.cos(a) * d, 0.002 + i * 0.0003, Math.sin(a) * d, (r() - 0.5) * 0.12, r() * 6, (r() - 0.5) * 0.12);
  }
  const chip = new THREE.CylinderGeometry(0.0195, 0.0195, 0.0034, 12);
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * spread * 0.8;
    t.add(chip, [0xb8242a, 0x1c4fa0, 0x1f7a42, 0x161616, 0xe9e4d6][Math.floor(r() * 5)], Math.cos(a) * d, 0.002, Math.sin(a) * d, 0, 0, 0);
  }
  g.add(t.build(false, 'wood'));
  return g;
}

/** What's on the cabinet's screen: phones coming down in rows, a headset at the bottom shooting them. */
function coldCallerScreen(): THREE.CanvasTexture {
  return texture(256, 320, (g) => {
    g.fillStyle = '#05060f';
    g.fillRect(0, 0, 256, 320);
    const r = dice(5);
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.5})`;
      g.fillRect(Math.floor(r() * 256), Math.floor(r() * 320), 1, 1);
    }
    const PX = ['.######.', '########', '##....##', '##.##.##', '..####..', '.######.', '.#.##.#.', '.######.'];
    const cols = ['#ff5a4a', '#ffc13a', '#4be08a', '#53b7ff'];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 6; col++) {
        if ((row * 7 + col * 3) % 11 === 4) continue;
        g.fillStyle = cols[row];
        PX.forEach((l, y) => [...l].forEach((ch, x) => ch === '#' && g.fillRect(26 + col * 35 + x * 3, 62 + row * 34 + y * 3, 3, 3)));
      }
    }
    g.fillStyle = '#e9f2ff';
    g.fillRect(118, 280, 20, 6);
    g.fillRect(122, 272, 12, 8);
    g.fillRect(126, 264, 4, 8);
    g.fillRect(127, 214, 2, 14);
    g.fillRect(127, 236, 2, 14);
    g.font = 'bold 15px "Courier New", monospace';
    g.textAlign = 'left';
    g.fillStyle = '#ff5a4a';
    g.fillText('CALLS 04180', 12, 24);
    g.textAlign = 'right';
    g.fillStyle = '#ffc13a';
    g.fillText('BEST 99990', 246, 24);
    g.textAlign = 'center';
    g.fillStyle = '#9fb0c8';
    g.fillText('INSERT COMMISSION', 128, 308);
  });
}

/** COLD CALLER: the coin-op. Its back to the wall at z = 0, facing +Z. */
export function arcadeCabinet(): THREE.Group {
  const k = new Kit();
  const side = std(0x16181f, 0.5);
  const trim = std(0xb8322a, 0.45);
  // The side panels' outline, cut and given a thickness
  const s = new THREE.Shape();
  ([[0, 0], [0.74, 0], [0.74, 0.86], [0.86, 0.94], [0.86, 1.02], [0.56, 1.08], [0.44, 1.56], [0.62, 1.66], [0.62, 1.9], [0, 1.9]] as const).forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const panel = new THREE.ExtrudeGeometry(s, { depth: 0.024, bevelEnabled: false });
  for (const x of [-1, 1]) k.add(panel, side, x * 0.32 + 0.012, 0, 0, 0, -Math.PI / 2, 0);
  k.box(0.62, 0.86, 0.68, std(0x0f1015, 0.6), 0, 0.43, 0.36);
  k.box(0.62, 0.05, 0.34, std(0x22252e, 0.5), 0, 0.985, 0.7, 0.2);
  k.box(0.62, 0.3, 0.54, std(0x0f1015, 0.6), 0, 1.76, 0.3);
  k.box(0.62, 1.8, 0.03, side, 0, 0.95, 0.02);
  k.box(0.64, 0.02, 0.012, trim, 0, 0.86, 0.72);
  // Coin door
  k.round(0.26, 0.34, 0.012, 0.006, M.frame(), 0, 0.44, 0.706);
  for (const x of [-0.05, 0.05]) {
    k.box(0.03, 0.05, 0.012, std(0x7a1410, 0.4, 0, { emissive: 0xff3a1c, emissiveIntensity: 1.1 }), x, 0.52, 0.712);
    k.box(0.004, 0.026, 0.014, M.black(), x, 0.52, 0.714);
  }
  // The stick and the buttons
  k.cyl(0.006, 0.006, 0.07, M.steel(), -0.16, 1.05, 0.7, 0.2, 0, 0, 8);
  k.add(new THREE.SphereGeometry(0.02, 12, 8), trim, -0.16, 1.09, 0.707);
  [0xffc13a, 0x4be08a, 0x53b7ff].forEach((c, i) => k.cyl(0.017, 0.017, 0.014, std(c, 0.35), 0.06 + i * 0.075, 1.017, 0.69 + (i % 2) * 0.03, 0.2, 0, 0, 14));
  const g = k.build();
  const lit = (t: THREE.Texture, w: number, h: number): THREE.Mesh => new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t }));
  const scr = lit(coldCallerScreen(), 0.5, 0.46);
  scr.position.set(0, 1.32, 0.492);
  scr.rotation.x = -0.245;
  scr.userData.surface = 'glass';
  g.add(scr);
  const head = lit(
    texture(320, 110, (c) => {
      const gr = c.createLinearGradient(0, 0, 0, 110);
      gr.addColorStop(0, '#2b0f3c');
      gr.addColorStop(1, '#b8322a');
      c.fillStyle = gr;
      c.fillRect(0, 0, 320, 110);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = 'italic bold 52px Arial Black, Arial, sans-serif';
      c.fillStyle = '#1a0712';
      c.fillText('COLD CALLER', 164, 60, 290);
      c.fillStyle = '#ffd34a';
      c.fillText('COLD CALLER', 160, 56, 290);
    }),
    0.6,
    0.22
  );
  head.position.set(0, 1.78, 0.622);
  g.add(head);
  return g;
}

/** A dartboard in its cabinet, the doors open, three darts in it: back to the wall at z = 0, facing +Z. */
export function dartCabinet(): THREE.Group {
  const k = new Kit();
  k.round(0.58, 0.62, 0.05, 0.012, oak(), 0, 0, 0.025);
  for (const s of [-1, 1]) {
    k.round(0.29, 0.62, 0.03, 0.01, oakLit(), s * 0.43, 0, 0.055, 0, s * -0.12, 0);
    k.box(0.19, 0.44, 0.004, std(0x1b1f1d, 0.95), s * 0.43, 0, 0.073, 0, s * -0.12, 0);
    k.cyl(0.01, 0.01, 0.03, brass(), s * 0.32, 0, 0.08, Math.PI / 2, 0, 0, 10);
  }
  k.cyl(0.235, 0.235, 0.04, M.black(), 0, 0, 0.068, Math.PI / 2, 0, 0, 40);
  for (const [x, y] of [[0.03, 0.05], [-0.07, -0.02], [0.02, -0.14]] as const) {
    k.cyl(0.0035, 0.005, 0.07, brass(), x, y + 0.004, 0.125, Math.PI / 2 - 0.12, 0, 0, 6);
    k.box(0.001, 0.03, 0.035, std(0xc02a2a, 0.6), x, y + 0.009, 0.176);
    k.box(0.03, 0.001, 0.035, std(0xc02a2a, 0.6), x, y + 0.009, 0.176);
  }
  const g = k.build();
  const face = new THREE.Mesh(
    new THREE.CircleGeometry(0.232, 36),
    new THREE.MeshStandardMaterial({ map: texture(256, 256, (c) => c.drawImage(dartboardCanvas(), 0, 0)), roughness: 0.9 })
  );
  face.position.z = 0.0885;
  face.userData.surface = 'wood';
  g.add(face);
  return g;
}

/** The prize cabinet: glass-fronted, back to the wall at z = 0 and facing +Z. Every cup in it is for selling. */
export function trophyCase(): THREE.Group {
  const k = new Kit();
  const W = 1.5;
  const Hh = 2.0;
  k.box(W, 0.5, 0.4, oak(), 0, 0.25, 0.2);
  k.round(W + 0.04, 0.04, 0.44, 0.012, oakLit(), 0, 0.52, 0.21);
  for (const s of [-1, 1]) k.round(W / 2 - 0.06, 0.38, 0.02, 0.008, oakLit(), s * (W / 4), 0.26, 0.405);
  k.box(W, Hh - 0.54, 0.02, std(0x3b1512, 0.9), 0, (Hh + 0.54) / 2, 0.01);
  for (const s of [-1, 1]) for (const z of [0.02, 0.37]) k.box(0.05, Hh - 0.54, 0.05, oak(), s * (W / 2 - 0.025), (Hh + 0.54) / 2, z);
  k.round(W + 0.06, 0.09, 0.46, 0.014, oakDark(), 0, Hh, 0.21);
  k.box(W - 0.1, 0.012, 0.02, std(0xfff2d6, 0.6, 0, { emissive: 0xffd896, emissiveIntensity: 1.7 }), 0, Hh - 0.05, 0.34);
  const pane = std(0xb9cfd0, 0.08, 0.1, { transparent: true, opacity: 0.16, depthWrite: false });
  k.box(W - 0.1, Hh - 0.6, 0.006, pane, 0, (Hh + 0.54) / 2, 0.385);
  const gold = std(0xd2a63c, 0.22, 0.9);
  const shelfY = [0.54, 1.0, 1.44];
  shelfY.forEach((y, row) => {
    if (row) k.box(W - 0.1, 0.012, 0.3, std(0xb9cfd0, 0.12, 0.1, { transparent: true, opacity: 0.4 }), 0, y - 0.006, 0.2);
    for (let i = 0; i < 5; i++) {
      const x = -0.56 + i * 0.28;
      const s = 0.8 + ((i * 7 + row * 5) % 5) * 0.09;
      k.box(0.1 * s, 0.05, 0.1 * s, M.black(), x, y + 0.025, 0.2);
      if ((i + row) % 3 === 2) {
        // The other kind: a gold telephone receiver, stood on end
        k.round(0.03, 0.2 * s, 0.03, 0.012, gold, x, y + 0.05 + 0.1 * s, 0.2);
        for (const e of [0, 1]) k.cyl(0.026, 0.026, 0.05, gold, x + 0.025, y + 0.065 + e * 0.17 * s, 0.2, 0, 0, Math.PI / 2, 12);
        continue;
      }
      k.cyl(0.012, 0.03, 0.06, gold, x, y + 0.08, 0.2, 0, 0, 0, 12);
      k.add(new THREE.LatheGeometry([[0.012, 0], [0.04, 0.03], [0.056, 0.09], [0.062, 0.14]].map(([a, b]) => new THREE.Vector2(a * s, b * s)), 16), gold, x, y + 0.1, 0.2);
      for (const e of [-1, 1]) k.add(new THREE.TorusGeometry(0.03 * s, 0.005, 5, 12, Math.PI), gold, x + e * 0.056 * s, y + 0.1 + 0.085 * s, 0.2, 0, 0, -e * Math.PI / 2);
    }
  });
  const g = k.build();
  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.075),
    new THREE.MeshStandardMaterial({
      map: texture(512, 44, (c) => {
        c.fillStyle = '#1c0f08';
        c.fillRect(0, 0, 512, 44);
        c.fillStyle = '#e2bd6e';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = 'bold 26px Georgia, serif';
        c.fillText('AWARDED TO MANAGEMENT, BY MANAGEMENT', 256, 23, 490);
      }),
      roughness: 0.5
    })
  );
  plate.position.set(0, Hh, 0.4405);
  g.add(plate);
  return g;
}

/** The big television, shot: a web of cracks over a dead screen. Back to the wall at z = 0, facing +Z. */
export function shotTelly(): THREE.Group {
  const k = new Kit();
  k.round(1.96, 1.14, 0.06, 0.012, M.black(), 0, 0, 0.05);
  k.box(0.5, 0.34, 0.03, M.frame(), 0, 0, 0.012);
  const g = k.build();
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 1.07),
    new THREE.MeshStandardMaterial({
      map: texture(760, 428, (c) => {
        const gr = c.createLinearGradient(0, 0, 760, 428);
        gr.addColorStop(0, '#16191d');
        gr.addColorStop(1, '#08090b');
        c.fillStyle = gr;
        c.fillRect(0, 0, 760, 428);
        const r = dice(31);
        for (const [hx, hy, n] of [[250, 170, 17], [530, 270, 13]] as const) {
          for (let i = 0; i < n; i++) {
            let a = (i / n) * Math.PI * 2 + r() * 0.3;
            let x: number = hx;
            let y: number = hy;
            c.strokeStyle = `rgba(214,228,236,${0.35 + r() * 0.45})`;
            c.lineWidth = 0.6 + r() * 1.5;
            c.beginPath();
            c.moveTo(x, y);
            for (let s = 0; s < 4 + r() * 5; s++) {
              a += (r() - 0.5) * 0.5;
              x += Math.cos(a) * (16 + r() * 34);
              y += Math.sin(a) * (16 + r() * 34);
              c.lineTo(x, y);
            }
            c.stroke();
          }
          for (let q = 1; q < 4; q++) {
            c.strokeStyle = `rgba(214,228,236,${0.5 - q * 0.11})`;
            c.lineWidth = 0.8;
            c.beginPath();
            for (let i = 0; i <= n; i++) {
              const a = (i / n) * Math.PI * 2;
              const rr = q * 15 * (0.8 + r() * 0.4);
              c.lineTo(hx + Math.cos(a) * rr, hy + Math.sin(a) * rr);
            }
            c.stroke();
          }
          c.fillStyle = '#000';
          c.beginPath();
          c.arc(hx, hy, 6, 0, 7);
          c.fill();
        }
        // Bands of dead colour down it
        for (const [x, col] of [[610, '#3fd0ff'], [614, '#ff4fd0'], [92, '#e8ff5a']] as const) {
          c.fillStyle = col;
          c.globalAlpha = 0.5;
          c.fillRect(x, 0, 2, 428);
          c.globalAlpha = 1;
        }
      }),
      emissive: 0xffffff,
      emissiveIntensity: 0.06,
      roughness: 0.16
    })
  );
  face.position.z = 0.0815;
  face.userData.surface = 'glass';
  g.add(face);
  return g;
}

/** A planter to divide a room: a panelled trough `len` along X, spiky leaves up out of it. */
export function planterWall(len: number): THREE.Group {
  const k = new Kit();
  k.box(len, 0.72, 0.4, oak(), 0, 0.36, 0);
  k.round(len + 0.06, 0.05, 0.46, 0.014, oakLit(), 0, 0.74, 0);
  k.box(len + 0.02, 0.09, 0.42, oakDark(), 0, 0.045, 0);
  const n = Math.round(len / 0.6);
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (len / n) * (i + 0.5);
    for (const s of [-1, 1]) k.round(len / n - 0.1, 0.48, 0.016, 0.006, oakLit(), x, 0.41, s * 0.203);
  }
  k.box(len - 0.06, 0.01, 0.34, std(0x2a1c12, 0.95), 0, 0.768, 0);
  const r = dice(19);
  const leaf = new THREE.ConeGeometry(0.036, 1, 5, 1);
  const tones = [std(0x2f5a34, 0.7), std(0x3e6f3c, 0.7), std(0x5c7f43, 0.7)];
  for (let i = 0; i < len * 24; i++) {
    const h = 0.34 + r() * 0.34;
    k.add(leaf, tones[i % 3], (r() - 0.5) * (len - 0.2), 0.76 + h / 2, (r() - 0.5) * 0.24, (r() - 0.5) * 0.34, r() * 3, (r() - 0.5) * 0.34, 1, h, 0.35);
  }
  return k.build();
}

/** A picture frame round something `w` × `h`, its plaque under it: back to the wall at z = 0, facing +Z. */
export function portraitFrame(w: number, h: number, words: string): THREE.Group {
  const k = new Kit();
  const b = 0.055;
  for (const s of [-1, 1]) {
    k.round(w + b * 2, b, 0.035, 0.012, brass(), 0, s * (h / 2 + b / 2), 0.02);
    k.round(b, h + 0.01, 0.035, 0.012, brass(), s * (w / 2 + b / 2), 0, 0.02);
  }
  const g = k.build();
  const p = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 0.05),
    new THREE.MeshStandardMaterial({
      map: texture(256, 42, (c) => {
        c.fillStyle = '#c29a4e';
        c.fillRect(0, 0, 256, 42);
        c.fillStyle = '#2a1a0a';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = 'bold 22px Georgia, serif';
        c.fillText(words, 128, 22, 240);
      }),
      roughness: 0.35,
      metalness: 0.4
    })
  );
  p.position.set(0, -h / 2 - b - 0.05, 0.008);
  g.add(p);
  return g;
}

// ------------------------------------------------------- walls and carpet

/** Two metres of the lounge's wall, floor to ceiling: bottle-green paper over oak panels. */
export function loungeWall(): THREE.CanvasTexture {
  return texture(512, 768, (g) => {
    const Y = (m: number): number => 768 - (m / 3) * 768;
    // The paper: a stripe you only half see, a small gilt figure
    g.fillStyle = '#1f3a30';
    g.fillRect(0, 0, 512, 768);
    for (let x = 0; x < 512; x += 64) {
      g.fillStyle = 'rgba(255,255,255,0.028)';
      g.fillRect(x, 0, 32, 768);
    }
    for (let y = 0; y < Y(1.1); y += 42) {
      for (let x = 0; x < 512; x += 64) {
        const cx = x + 16 + ((y / 42) % 2) * 32;
        g.fillStyle = 'rgba(190,156,84,0.32)';
        g.beginPath();
        g.moveTo(cx, y + 8);
        g.lineTo(cx + 5, y + 17);
        g.lineTo(cx, y + 26);
        g.lineTo(cx - 5, y + 17);
        g.fill();
      }
    }
    // The panels: rails, stiles and a raised field in each
    const wood = (x: number, y: number, w: number, h: number, c: [number, number, number], seed: number, up: boolean): void => {
      g.fillStyle = `rgb(${c.join(',')})`;
      g.fillRect(x, y, w, h);
      const r = dice(seed);
      for (let i = 0; i < (up ? w : h) * 0.7; i++) {
        g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${0.03 + r() * 0.1})` : `rgba(255,205,150,${0.02 + r() * 0.05})`;
        if (up) g.fillRect(x + r() * w, y, 0.6 + r() * 1.6, h);
        else g.fillRect(x, y + r() * h, w, 0.6 + r() * 1.6);
      }
    };
    const top = Y(1.08);
    wood(0, top, 512, 768 - top, [72, 41, 24], 3, false);
    for (let i = 0; i < 4; i++) {
      const x = i * 128;
      wood(x + 16, top + 34, 96, 768 - top - 74, [84, 49, 29], 11 + i, true);
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.fillRect(x + 14, top + 32, 100, 3);
      g.fillRect(x + 14, top + 32, 3, 768 - top - 70);
      g.fillStyle = 'rgba(255,214,160,0.22)';
      g.fillRect(x + 14, 768 - 41, 100, 3);
      g.fillRect(x + 111, top + 32, 3, 768 - top - 70);
      wood(x + 30, top + 50, 68, 768 - top - 106, [96, 57, 34], 23 + i, true);
      g.fillStyle = 'rgba(255,214,160,0.25)';
      g.fillRect(x + 30, top + 50, 68, 2);
      g.fillRect(x + 30, top + 50, 2, 768 - top - 106);
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillRect(x + 30, 768 - 58, 68, 2);
      g.fillRect(x + 96, top + 50, 2, 768 - top - 106);
    }
    // The rail along the top of them
    wood(0, top - 9, 512, 18, [104, 63, 38], 41, false);
    g.fillStyle = 'rgba(255,220,170,0.35)';
    g.fillRect(0, top - 9, 512, 2);
    g.fillStyle = 'rgba(0,0,0,0.5)';
    g.fillRect(0, top + 9, 512, 4);
  }, true);
}

/** Two metres square of its carpet: oxblood, a gilt lattice with a figure in every other opening. */
export function loungeCarpet(): THREE.CanvasTexture {
  return texture(512, 512, (g) => {
    g.fillStyle = '#4a1b1e';
    g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(176,136,72,0.55)';
    g.lineWidth = 5;
    for (let i = -512; i <= 1024; i += 128) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + 512, 512);
      g.moveTo(i, 0);
      g.lineTo(i - 512, 512);
      g.stroke();
    }
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const cx = x * 128;
        const cy = y * 128 + 64;
        g.fillStyle = (x + y) % 2 ? 'rgba(28,62,50,0.9)' : 'rgba(150,52,44,0.85)';
        g.beginPath();
        g.ellipse(cx, cy, 17, 27, 0, 0, 7);
        g.fill();
        g.fillStyle = 'rgba(196,156,88,0.75)';
        g.beginPath();
        g.ellipse(cx, cy, 6, 11, 0, 0, 7);
        g.fill();
      }
    }
    const r = dice(9);
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.13)' : 'rgba(255,230,200,0.06)';
      g.fillRect(r() * 512, r() * 512, 2, 2);
    }
  }, true);
}
