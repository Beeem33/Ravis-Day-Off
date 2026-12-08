import * as THREE from 'three';

/**
 * The two drinks the vending machines sell: Frenzy Cola and Amped.
 *
 * Each has a printed wrap (a canvas, authored on a 256×128 sheet and drawn at
 * any multiple of it), a can to hold or stand on a shelf, the crushed empty,
 * and a flat picture of the can for the menus.
 *
 * The wrap's left half is the front (the logo, centred at x 64) and its right
 * half the back (the panel, the code, the small print), so a can that turns
 * in the hand shows both.
 */
export type DrinkKind = 'frenzy' | 'amped';

export const DRINK_NAMES: Record<DrinkKind, string> = { frenzy: 'FRENZY COLA', amped: 'AMPED' };
/** The colour each one is known by (its glow on the menus). */
export const DRINK_TINT: Record<DrinkKind, string> = { frenzy: '#ff3a3f', amped: '#3fe6ff' };

const wraps = new Map<string, THREE.CanvasTexture>();
const sheets = new Map<string, HTMLCanvasElement>();

/** The barcode and the panel of small print on the back. */
function backPanel(g: CanvasRenderingContext2D, x: number, ink: string, paper: string): void {
  g.save();
  g.fillStyle = paper;
  g.fillRect(x - 26, 50, 52, 40);
  g.fillStyle = ink;
  // Lines of small print: bars of varying length (text at this size is noise anyway)
  for (let i = 0; i < 7; i++) {
    const w = 18 + ((i * 37) % 26);
    g.fillRect(x - 23, 54 + i * 4.6, w, 1.6);
    g.fillRect(x - 23 + w + 3, 54 + i * 4.6, 44 - w - 3 - ((i * 11) % 9), 1.6);
  }
  g.fillRect(x - 24, 52.2, 48, 0.6);
  g.fillRect(x - 24, 87.4, 48, 0.6);
  // The code
  g.fillStyle = '#fff';
  g.fillRect(x - 20, 96, 40, 20);
  g.fillStyle = '#000';
  let bx = x - 18;
  let k = 7;
  while (bx < x + 18) {
    k = (k * 1103515245 + 12345) & 0x7fffffff;
    const w = 0.5 + (k % 3) * 0.55;
    g.fillRect(bx, 97.5, w, 14);
    bx += w + 0.6 + ((k >> 4) % 3) * 0.45;
  }
  g.font = '4px monospace';
  g.textAlign = 'center';
  g.fillText('5 012345 678900', x, 115.5);
  g.restore();
}

function frenzySheet(scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256 * scale;
  c.height = 128 * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  // Deep candy red, darker toward the ends
  const bg = g.createLinearGradient(0, 0, 0, 128);
  bg.addColorStop(0, '#7d0a10');
  bg.addColorStop(0.18, '#c8141d');
  bg.addColorStop(0.55, '#e3232b');
  bg.addColorStop(0.86, '#b10f18');
  bg.addColorStop(1, '#6d070c');
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 128);
  // The ribbon: a white wave right round the can with a silver line along it
  const wave = (y: number, amp: number, w: number, col: string, phase: number): void => {
    g.fillStyle = col;
    g.beginPath();
    for (let x = 0; x <= 256; x += 2) {
      const yy = y + Math.sin((x / 256) * Math.PI * 2 + phase) * amp;
      if (x === 0) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    for (let x = 256; x >= 0; x -= 2) {
      const yy = y + w * (0.65 + 0.35 * Math.cos((x / 256) * Math.PI * 4 + phase)) + Math.sin((x / 256) * Math.PI * 2 + phase + 0.25) * amp;
      g.lineTo(x, yy);
    }
    g.closePath();
    g.fill();
  };
  wave(80, 9, 12, '#f7f3ef', 0.6);
  wave(77, 9, 2.2, '#c9cdd3', 0.55);
  wave(95, 7, 1.6, '#ffd7d7', 0.75);
  // Fizz: rising beads, thick near the ribbon and thinning out above
  let s = 91;
  const rnd = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 140; i++) {
    const x = rnd() * 256;
    const y = 18 + Math.pow(rnd(), 0.6) * 58;
    const r = 0.4 + rnd() * rnd() * 2.2;
    g.strokeStyle = `rgba(255,236,236,${0.25 + rnd() * 0.45})`;
    g.lineWidth = 0.5;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.stroke();
    if (r > 1.2) {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.beginPath();
      g.arc(x - r * 0.35, y - r * 0.35, r * 0.28, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Bands top and bottom: black with a fine gold line
  g.fillStyle = '#140405';
  g.fillRect(0, 0, 256, 9);
  g.fillRect(0, 118, 256, 10);
  g.fillStyle = '#d9b25a';
  g.fillRect(0, 9, 256, 0.9);
  g.fillRect(0, 117.1, 256, 0.9);
  // The logo, front
  g.save();
  g.translate(64, 52);
  g.transform(1, 0, -0.18, 1, 0, 0);
  g.textAlign = 'center';
  g.font = 'bold 34px "Bebas Neue", Impact, sans-serif';
  g.lineJoin = 'round';
  g.strokeStyle = '#5a0408';
  g.lineWidth = 5;
  g.strokeText('FRENZY', 0, 0);
  g.fillStyle = '#ffffff';
  g.fillText('FRENZY', 0, 0);
  g.fillStyle = 'rgba(255,255,255,0.0)';
  // A swash under it
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2.2;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-40, 6);
  g.quadraticCurveTo(0, 14, 44, 2);
  g.stroke();
  g.font = 'italic bold 15px Georgia, "Times New Roman", serif';
  g.fillStyle = '#ffe9a8';
  g.fillText('Cola', 22, 22);
  g.restore();
  g.fillStyle = 'rgba(255,255,255,0.8)';
  g.font = 'bold 5px sans-serif';
  g.textAlign = 'center';
  g.fillText('330 ml', 64, 124.5);
  // The back
  backPanel(g, 192, '#5a0408', '#f4ece6');
  g.fillStyle = '#ffffff';
  g.font = 'bold 13px "Bebas Neue", Impact, sans-serif';
  g.fillText('FRENZY', 192, 30);
  g.font = 'italic 8px Georgia, serif';
  g.fillStyle = '#ffe9a8';
  g.fillText('Cola', 192, 40);
  return c;
}

function ampedSheet(scale: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 256 * scale;
  c.height = 128 * scale;
  const g = c.getContext('2d')!;
  g.scale(scale, scale);
  // Graphite, with a fine woven texture
  g.fillStyle = '#121519';
  g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y += 2) {
    for (let x = (y / 2) % 2 ? 0 : 2; x < 256; x += 4) {
      g.fillStyle = 'rgba(255,255,255,0.035)';
      g.fillRect(x, y, 2, 2);
    }
  }
  const sheen = g.createLinearGradient(0, 0, 0, 128);
  sheen.addColorStop(0, 'rgba(0,0,0,0.55)');
  sheen.addColorStop(0.3, 'rgba(0,0,0,0)');
  sheen.addColorStop(0.75, 'rgba(0,0,0,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.6)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, 256, 128);
  // The bolt: jagged, right round the can, glowing
  const bolt = (ox: number, w: number, col: string, blur: number): void => {
    g.save();
    g.strokeStyle = col;
    g.lineWidth = w;
    g.lineJoin = 'miter';
    g.shadowColor = '#27e3ff';
    g.shadowBlur = blur;
    g.beginPath();
    const pts = [
      [0, 92], [30, 84], [24, 96], [62, 80], [55, 93], [96, 74], [90, 88], [128, 70],
      [160, 92], [154, 80], [192, 98], [186, 84], [222, 100], [216, 88], [256, 92]
    ];
    pts.forEach(([x, y], i) => (i ? g.lineTo(x + ox, y) : g.moveTo(x + ox, y)));
    g.stroke();
    g.restore();
  };
  bolt(0, 5, 'rgba(39,227,255,0.35)', 8);
  bolt(0, 1.8, '#9ff6ff', 4);
  bolt(0, 0.6, '#ffffff', 0);
  // Neon lines top and bottom
  g.fillStyle = '#27e3ff';
  g.fillRect(0, 10, 256, 0.9);
  g.fillRect(0, 117, 256, 0.9);
  g.fillStyle = '#ffe44d';
  g.fillRect(0, 12, 256, 0.5);
  g.fillRect(0, 115.5, 256, 0.5);
  // The logo: a slab with a slash of yellow through the A
  g.save();
  g.translate(64, 56);
  g.textAlign = 'center';
  g.font = 'bold 38px "Bebas Neue", Impact, sans-serif';
  g.shadowColor = '#27e3ff';
  g.shadowBlur = 7;
  g.fillStyle = '#e9fbff';
  g.fillText('AMPED', 0, 0);
  g.shadowBlur = 0;
  g.strokeStyle = '#0b0d10';
  g.lineWidth = 0.8;
  g.strokeText('AMPED', 0, 0);
  g.fillStyle = '#ffe44d';
  g.beginPath();
  g.moveTo(-29, -4);
  g.lineTo(-17, -24);
  g.lineTo(-14, -24);
  g.lineTo(-26, -4);
  g.closePath();
  g.fill();
  g.restore();
  g.fillStyle = '#27e3ff';
  g.font = 'bold 6px sans-serif';
  g.textAlign = 'center';
  g.fillText('ENERGY', 64, 66);
  g.fillStyle = 'rgba(233,251,255,0.75)';
  g.font = 'bold 5px sans-serif';
  g.fillText('500 ml', 64, 124);
  // The back
  backPanel(g, 192, '#0b0d10', '#d7eef2');
  g.fillStyle = '#e9fbff';
  g.font = 'bold 14px "Bebas Neue", Impact, sans-serif';
  g.fillText('AMPED', 192, 32);
  g.fillStyle = '#27e3ff';
  g.font = 'bold 5px sans-serif';
  g.fillText('ENERGY', 192, 40);
  return c;
}

function sheet(kind: DrinkKind, scale: number): HTMLCanvasElement {
  const key = `${kind}:${scale}`;
  let c = sheets.get(key);
  if (!c) {
    c = kind === 'frenzy' ? frenzySheet(scale) : ampedSheet(scale);
    sheets.set(key, c);
  }
  return c;
}

/** The printed wrap, as a texture (cached per kind and resolution). */
export function drinkWrap(kind: DrinkKind, scale = 1): THREE.CanvasTexture {
  const key = `${kind}:${scale}`;
  let t = wraps.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(sheet(kind, scale));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    wraps.set(key, t);
  }
  return t;
}

const mats = new Map<string, THREE.Material>();
function mat(key: string, make: () => THREE.Material): THREE.Material {
  let m = mats.get(key);
  if (!m) {
    m = make();
    mats.set(key, m);
  }
  return m;
}
const alu = (): THREE.Material => mat('alu', () => new THREE.MeshStandardMaterial({ color: 0xc9ced7, roughness: 0.26, metalness: 0.9 }));
const label = (kind: DrinkKind): THREE.Material =>
  mat(`label:${kind}`, () => new THREE.MeshStandardMaterial({ map: drinkWrap(kind, 2), roughness: kind === 'amped' ? 0.62 : 0.32, metalness: kind === 'amped' ? 0.25 : 0.45 }));

/**
 * The can's shoulder, neck and rolled rim, and its domed base, as profiles
 * turned round its axis. y = 0 at the base; the printed wall from 0.012 up to
 * 0.105 of a 0.122-tall can; radius 0.033 (a 330).
 */
const R = 0.033;
const WALL0 = 0.011;
const WALL1 = 0.106;
let topGeo: THREE.LatheGeometry | null = null;
let baseGeo: THREE.LatheGeometry | null = null;
let wallGeo: THREE.CylinderGeometry | null = null;
let tabGeo: THREE.BufferGeometry | null = null;
function geos(): { top: THREE.LatheGeometry; base: THREE.LatheGeometry; wall: THREE.CylinderGeometry; tab: THREE.BufferGeometry } {
  if (!topGeo) {
    const P = (x: number, y: number): THREE.Vector2 => new THREE.Vector2(x, y);
    topGeo = new THREE.LatheGeometry(
      [P(R, WALL1), P(R * 0.985, WALL1 + 0.004), P(R * 0.9, WALL1 + 0.0095), P(R * 0.82, 0.118), P(R * 0.81, 0.1195), P(R * 0.84, 0.1205), P(R * 0.83, 0.1222), P(R * 0.77, 0.1218), P(R * 0.75, 0.1195), P(R * 0.72, 0.1188), P(0, 0.1188)],
      24
    );
    baseGeo = new THREE.LatheGeometry(
      [P(0, 0.006), P(R * 0.55, 0.004), P(R * 0.7, 0.0005), P(R * 0.8, 0), P(R * 0.9, 0.002), P(R * 0.99, 0.007), P(R, WALL0)],
      24
    );
    wallGeo = new THREE.CylinderGeometry(R, R, WALL1 - WALL0, 28, 1, true);
    wallGeo.translate(0, (WALL0 + WALL1) / 2, 0);
    // The ring-pull: a flat loop with the rivet
    const sh = new THREE.Shape();
    sh.absarc(0, 0, 0.0075, Math.PI * 0.15, Math.PI * 1.85, false);
    sh.lineTo(0.016, -0.004);
    sh.lineTo(0.016, 0.004);
    sh.closePath();
    const hole = new THREE.Path();
    hole.absellipse(-0.0005, 0, 0.0042, 0.0034, 0, Math.PI * 2, true, 0);
    sh.holes.push(hole);
    tabGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.0008, bevelEnabled: false, curveSegments: 10 });
    tabGeo.rotateX(-Math.PI / 2);
    tabGeo.translate(-0.006, 0.1192, 0);
  }
  return { top: topGeo!, base: baseGeo!, wall: wallGeo!, tab: tabGeo! };
}

/** The can's parts (for instancing a shelf of them): each geometry, its material, and its turn about Y. */
export function canPieces(kind: DrinkKind): { geometry: THREE.BufferGeometry; material: THREE.Material; rotY: number }[] {
  const { top, base, wall, tab } = geos();
  return [
    { geometry: wall, material: label(kind), rotY: -Math.PI / 2 },
    { geometry: top, material: alu(), rotY: 0 },
    { geometry: base, material: alu(), rotY: 0 },
    { geometry: tab, material: alu(), rotY: 0 }
  ];
}

/** A can standing on its base, its front (the logo) toward +Z. */
export function drinkCan(kind: DrinkKind): THREE.Group {
  const g = new THREE.Group();
  const { top, base, wall, tab } = geos();
  const w = new THREE.Mesh(wall, label(kind));
  // The wrap's centre-left (the logo) round to face +Z
  w.rotation.y = -Math.PI / 2;
  g.add(w, new THREE.Mesh(top, alu()), new THREE.Mesh(base, alu()), new THREE.Mesh(tab, alu()));
  return g;
}

/** The empty after he's crushed it: squat, kinked, the lid knocked over. */
export function crushedDrink(kind: DrinkKind): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R * 1.35, R * 1.25, 0.045, 14, 1), [label(kind), alu(), alu()]);
  g.add(body);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.85, R, 0.01, 14), alu());
  lid.position.set(0.006, 0.026, 0.004);
  lid.rotation.set(0.3, 0, 0.22);
  g.add(lid);
  return g;
}

const icons = new Map<DrinkKind, string>();
/** A picture of the can, upright, lit from the left: for the machine's menu, the wheel, the HUD. */
export function canIcon(kind: DrinkKind): string {
  const hit = icons.get(kind);
  if (hit) return hit;
  const W = 180;
  const H = 330;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const src = sheet(kind, 4);
  const x0 = 20;
  const x1 = W - 20;
  const yTop = 52;
  const yBot = H - 34;
  const ry = 13;
  // The printed wall: the front half of the wrap, drawn as strips squeezed toward the edges like a cylinder's
  const strips = 80;
  for (let i = 0; i < strips; i++) {
    const a0 = -Math.PI / 2 + (i / strips) * Math.PI;
    const a1 = -Math.PI / 2 + ((i + 1) / strips) * Math.PI;
    const sx0 = x0 + ((Math.sin(a0) + 1) / 2) * (x1 - x0);
    const sx1 = x0 + ((Math.sin(a1) + 1) / 2) * (x1 - x0);
    const u0 = (i / strips) * (src.width / 2);
    const uw = src.width / 2 / strips;
    g.drawImage(src, u0, src.height * 0.07, uw, src.height * 0.88, sx0, yTop + 2, Math.max(0.6, sx1 - sx0 + 0.4), yBot - yTop - 2);
  }
  // Round shading: a highlight down the left third, falling off to the right
  const sh = g.createLinearGradient(x0, 0, x1, 0);
  sh.addColorStop(0, 'rgba(0,0,0,0.55)');
  sh.addColorStop(0.12, 'rgba(255,255,255,0.08)');
  sh.addColorStop(0.27, 'rgba(255,255,255,0.42)');
  sh.addColorStop(0.36, 'rgba(255,255,255,0.06)');
  sh.addColorStop(0.7, 'rgba(0,0,0,0.12)');
  sh.addColorStop(0.92, 'rgba(0,0,0,0.5)');
  sh.addColorStop(1, 'rgba(0,0,0,0.7)');
  g.fillStyle = sh;
  g.fillRect(x0, yTop, x1 - x0, yBot - yTop);
  // The base: the wall's bottom edge curving away, bare metal
  const metal = (y0: number, y1: number): CanvasGradient => {
    const m = g.createLinearGradient(x0, 0, x1, 0);
    m.addColorStop(0, '#5b6068');
    m.addColorStop(0.25, '#f4f6f9');
    m.addColorStop(0.45, '#a9b0b9');
    m.addColorStop(0.8, '#6b717a');
    m.addColorStop(1, '#3d4147');
    void y0;
    void y1;
    return m;
  };
  g.fillStyle = metal(yBot, H);
  g.beginPath();
  g.moveTo(x0, yBot - 4);
  g.lineTo(x0 + 6, yBot + ry - 4);
  g.ellipse(W / 2, yBot + 2, (x1 - x0) / 2 - 6, ry * 0.9, 0, Math.PI, 0, true);
  g.lineTo(x1, yBot - 4);
  g.ellipse(W / 2, yBot - 4, (x1 - x0) / 2, ry * 0.7, 0, 0, Math.PI, false);
  g.closePath();
  g.fill();
  // The shoulder and the neck
  g.fillStyle = metal(0, yTop);
  g.beginPath();
  g.moveTo(x0, yTop + 4);
  g.lineTo(x0 + 14, yTop - 14);
  g.lineTo(x1 - 14, yTop - 14);
  g.lineTo(x1, yTop + 4);
  g.ellipse(W / 2, yTop + 4, (x1 - x0) / 2, ry * 0.75, 0, 0, Math.PI, false);
  g.closePath();
  g.fill();
  // The lid seen from just above: the rolled rim, the recess, the tab
  const lid = g.createLinearGradient(x0 + 14, 0, x1 - 14, 0);
  lid.addColorStop(0, '#8d939b');
  lid.addColorStop(0.3, '#eef1f4');
  lid.addColorStop(1, '#7b8089');
  g.fillStyle = lid;
  g.beginPath();
  g.ellipse(W / 2, yTop - 16, (x1 - x0) / 2 - 12, ry * 0.95, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#b8bec6';
  g.beginPath();
  g.ellipse(W / 2, yTop - 15, (x1 - x0) / 2 - 19, ry * 0.68, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#6f757d';
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(W / 2 + 6, yTop - 15, 16, 6, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#5a6068';
  g.beginPath();
  g.ellipse(W / 2 - 8, yTop - 14, 9, 4, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#d7dce2';
  g.beginPath();
  g.arc(W / 2 + 6, yTop - 15, 2.5, 0, Math.PI * 2);
  g.fill();
  const url = c.toDataURL('image/png');
  icons.set(kind, url);
  return url;
}
