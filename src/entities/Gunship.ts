import * as THREE from 'three';
import { gkit, tex } from '../environment/GalleryKit';
import { G, dice } from '../environment/GalleryProps';
import { atriumReflection } from '../environment/GalleryKit';
import { glowTexture } from '../environment/Level18Roof';

/**
 * The Gunship — Calamity Company's attack helicopter, and in Calamity Company's
 * colours: two crew under a long canopy, a gatling gun in a turret under its
 * chin, a pod of rockets on each stub wing, five blades. The scene says where
 * it wants to be (`want`) and what it's got its nose on (`face`), and what
 * the gun's laid on (`aim`); this flies it there with its weight behind it,
 * leaning into the way it's going, and turns the gun and spins it up.
 *
 * Model frame: nose toward −Z, its right +X, the middle of its body at 0.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const HP = Math.PI / 2;

/** One slice through the body: how far along, how wide, its belly and its back, how square it is (2 round). */
type Slice = [number, number, number, number, number];

function loft(S: Slice[], around = 28, from = 0, to = Math.PI * 2, u0 = 0, u1 = 1): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  S.forEach(([z, w, lo, hi, n], i) => {
    for (let j = 0; j <= around; j++) {
      const a = from + ((to - from) * j) / around;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const e = 2 / n;
      pos.push(Math.sign(c) * Math.abs(c) ** e * w, (lo + hi) / 2 + (Math.sign(s) * Math.abs(s) ** e * (hi - lo)) / 2, z);
      uv.push(u0 + ((u1 - u0) * i) / (S.length - 1), a / (Math.PI * 2));
    }
  });
  const R = around + 1;
  for (let i = 0; i < S.length - 1; i++) for (let j = 0; j < around; j++) {
    const a = i * R + j;
    idx.push(a, a + 1, a + R, a + 1, a + R + 1, a + R);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Its paint: the company's camouflage, the joints and rivets of its panels, what's stencilled on it. u runs nose to tail, v round it. */
function skin(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1024;
  const g = c.getContext('2d')!;
  const r = dice(1907);
  g.fillStyle = '#4b5140';
  g.fillRect(0, 0, 2048, 1024);
  const blot = (col: string, n: number, size: number): void => {
    g.fillStyle = col;
    for (let i = 0; i < n; i++) {
      const x = r() * 2048;
      const y = r() * 1024;
      const lobes = 4 + Math.floor(r() * 4);
      for (const oy of [-1024, 0, 1024]) {
        g.beginPath();
        for (let k = 0; k <= 26; k++) {
          const a = (k / 26) * Math.PI * 2;
          const d = size * (0.62 + 0.3 * Math.sin(a * lobes + i) + 0.14 * Math.sin(a * 7 + i * 3));
          g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * d * 1.9, y + oy + Math.sin(a) * d);
        }
        g.fill();
      }
    }
  };
  blot('#2b3126', 26, 92);
  blot('#5d5842', 18, 74);
  blot('#1a1d19', 16, 48);
  // Weather: exhaust and oil drawn back along it
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${r() < 0.6 ? '10,10,9' : '150,146,128'},${0.02 + r() * 0.05})`;
    g.fillRect(r() * 2048, r() * 1024, 60 + r() * 300, 1 + r() * 5);
  }
  g.strokeStyle = 'rgba(8,9,8,0.7)';
  g.lineWidth = 2.5;
  for (let x = 90; x < 2048; x += 128 + r() * 90) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 1024);
    g.stroke();
    g.fillStyle = 'rgba(205,205,185,0.18)';
    for (let y = 8; y < 1024; y += 15) g.fillRect(x + 6, y, 2.5, 2.5);
  }
  for (const y of [96, 250, 420, 610, 770, 930]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(2048, y);
    g.stroke();
  }
  // Hatches
  for (let i = 0; i < 22; i++) g.strokeRect(r() * 1900, r() * 960, 40 + r() * 90, 30 + r() * 60);
  // Lettering, on both sides of it (the right way up on each: v 0 is its right, a half its left)
  const word = (t: string, x: number, y: number, px: number, col: string, left: boolean): void => {
    g.save();
    g.translate(x, y);
    // (looked at from its right the nose is to the right, so it reads tail to nose: turned, not mirrored)
    // (and v runs up its left side, down its right)
    if (left) g.scale(1, -1);
    else g.scale(-1, 1);
    g.font = `900 ${px}px "Arial Black",Impact,sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = col;
    g.fillText(t, 0, 0);
    g.restore();
  };
  // (its right side's either side of where the paint joins up: once off the bottom of it, once at the top; low enough to be clear of the engines)
  for (const [left, v] of [[true, 494], [false, 1042], [false, 18]] as const) {
    word('CALAMITY COMPANY', 1300, v, 50, 'rgba(228,224,204,0.85)', left);
    word('CC-07', 1720, v, 44, 'rgba(228,224,204,0.8)', left);
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** The blades going round, as they look: smears. */
function smear(blades: number, k: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.translate(256, 256);
  for (let i = 0; i < blades; i++) {
    g.save();
    g.rotate((i / blades) * Math.PI * 2);
    for (let a = 0; a < 26; a++) {
      g.save();
      g.rotate(-a * 0.021);
      g.globalAlpha = k * (1 - a / 26) ** 1.5;
      g.fillStyle = '#0b0c0d';
      g.fillRect(26, -9, 226, 13);
      g.fillStyle = '#c8a83a';
      g.fillRect(238, -9, 12, 13);
      g.restore();
    }
    g.restore();
  }
  return tex(c);
}

/** The tips of them once they've been through a building: hot, and dragging it round behind them. */
function tips(blades: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 1024);
  g.translate(512, 512);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < blades; i++) for (let a = 0; a < 60; a++) {
    const from = (i / blades) * Math.PI * 2 - a * 0.0165;
    const k = (1 - a / 60) ** 1.7;
    for (const [r, w, col] of [[486, 40, [255, 74, 14]], [492, 20, [255, 150, 50]], [496, 8, [255, 236, 190]]] as const) {
      g.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${(k * 0.62).toFixed(3)})`;
      g.lineWidth = w * (0.35 + 0.65 * k);
      g.beginPath();
      g.arc(0, 0, r - w * 0.3, from - 0.0175, from);
      g.stroke();
    }
    // (the length of the blade, bright where the light's caught it)
    g.strokeStyle = `rgba(196,176,150,${(k * k * 0.16).toFixed(3)})`;
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(Math.cos(from) * 60, Math.sin(from) * 60);
    g.lineTo(Math.cos(from) * 470, Math.sin(from) * 470);
    g.stroke();
  }
  return tex(c);
}

function flame(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.translate(64, 64);
  const r = dice(3);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.3;
    const l = 34 + r() * 26;
    const gr = g.createLinearGradient(0, 0, Math.cos(a) * l, Math.sin(a) * l);
    gr.addColorStop(0, 'rgba(255,240,190,0.95)');
    gr.addColorStop(0.45, 'rgba(255,170,60,0.6)');
    gr.addColorStop(1, 'rgba(255,90,10,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(Math.cos(a + HP) * 8, Math.sin(a + HP) * 8);
    g.lineTo(Math.cos(a) * l, Math.sin(a) * l);
    g.lineTo(Math.cos(a - HP) * 8, Math.sin(a - HP) * 8);
    g.fill();
  }
  const m = g.createRadialGradient(0, 0, 0, 0, 0, 24);
  m.addColorStop(0, 'rgba(255,255,240,1)');
  m.addColorStop(1, 'rgba(255,190,80,0)');
  g.fillStyle = m;
  g.fillRect(-64, -64, 128, 128);
  return tex(c);
}

interface Model {
  group: THREE.Group;
  rotor: THREE.Group;
  tail: THREE.Group;
  turret: THREE.Group;
  gun: THREE.Group;
  barrels: THREE.Group;
  muzzle: THREE.Object3D;
  flash: THREE.Group;
  pods: THREE.Object3D[];
  beacon: THREE.Sprite[];
  smoke: THREE.Object3D;
  biting: THREE.Mesh[];
}

function build(): Model {
  const group = new THREE.Group();
  const e = atriumReflection();
  const paint = new THREE.MeshStandardMaterial({ map: skin(), roughness: 0.62, metalness: 0.15, envMap: e, envMapIntensity: 0.35, side: THREE.DoubleSide });
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D = group): THREE.Mesh => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = !m.transparent;
    o.receiveShadow = !m.transparent;
    to.add(o);
    return o;
  };
  // ---- The body: nose, crew, engines' shoulders, and tapering into the boom
  mesh(loft([
    [-4.75, 0.02, -0.42, -0.36, 2],
    [-4.7, 0.2, -0.62, -0.16, 2.2],
    [-4.45, 0.42, -0.8, 0.0, 2.4],
    [-3.9, 0.6, -0.95, 0.12, 2.7],
    [-3.1, 0.74, -1.05, 0.2, 3],
    [-2.2, 0.82, -1.12, 0.3, 3.2],
    [-1.2, 0.9, -1.16, 0.62, 3.2],
    [-0.3, 0.98, -1.18, 1.05, 3.2],
    [0.7, 1.0, -1.16, 1.16, 3.2],
    [1.7, 0.92, -1.05, 1.1, 3],
    [2.6, 0.72, -0.78, 0.92, 2.7],
    [3.5, 0.48, -0.42, 0.72, 2.4],
    [4.6, 0.33, -0.12, 0.58, 2.2],
    [6.4, 0.26, 0.06, 0.52, 2.1],
    [8.2, 0.2, 0.18, 0.5, 2],
    [8.7, 0.1, 0.26, 0.46, 2]
  ], 30), paint);
  // ---- The canopy: two steps of it, front seat and back, the glass in its frame
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x86a4b0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.34, envMap: e, envMapIntensity: 1.3, side: THREE.DoubleSide, depthWrite: false });
  const can: Slice[] = [
    [-4.1, 0.3, -0.05, 0.1, 2.4],
    [-3.6, 0.5, -0.1, 0.56, 2.6],
    [-3.0, 0.58, -0.1, 0.84, 2.7],
    [-2.45, 0.6, -0.1, 0.93, 2.7],
    [-2.3, 0.6, -0.1, 1.1, 2.7],
    [-1.6, 0.62, -0.1, 1.26, 2.7],
    [-0.9, 0.6, -0.1, 1.22, 2.7]
  ];
  mesh(loft(can, 20, 0.05, Math.PI - 0.05), glass).renderOrder = 3;
  const k = gkit();
  const olive = 0x343a2e;
  const dark = 0x17191a;
  const ribs = (i: number, r: number): void => {
    const [z, w, lo, hi, n] = can[i];
    const pts: [number, number, number][] = [];
    for (let j = 0; j <= 14; j++) {
      const a = 0.08 + ((Math.PI - 0.16) * j) / 14;
      const ex = 2 / n;
      pts.push([Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** ex * (w + 0.008), (lo + hi) / 2 + (Math.sin(a) ** ex * (hi - lo + 0.016)) / 2, z]);
    }
    k.hose('satin', olive, pts, r, 26, 6);
  };
  for (const i of [1, 2, 3, 4, 5, 6]) ribs(i, i === 3 || i === 4 ? 0.04 : 0.028);
  for (const s of [-1, 1]) {
    k.hose('satin', olive, can.map(([z, w]) => [s * w * 1.0, 0.08, z] as [number, number, number]), 0.036, 24, 6);
    k.hose('satin', olive, can.slice(1).map(([z, , , hi]) => [s * 0.2, hi - 0.025, z] as [number, number, number]), 0.02, 24, 5);
  }
  // The two of them, and what's in front of them
  for (const [z, y] of [[-3.05, 0.12], [-1.75, 0.42]] as const) {
    k.box('matte', 0x2b2f2c, 0.52, 0.8, 0.12, 0, y, z + 0.34, -0.12, 0, 0, 0.03);
    k.ball('matte', 0x3b4236, 0.2, 0, y + 0.02, z + 0.08, 1.15, 1.2, 0.8, 14);
    k.ball('satin', 0x4a5140, 0.145, 0, y + 0.42, z + 0.02, 1, 1.05, 1.1, 18);
    k.ball('satin', 0x0c1013, 0.128, 0, y + 0.41, z - 0.035, 1, 0.72, 1.05, 16);
    k.box('matte', 0x15181a, 0.09, 0.07, 0.08, 0, y + 0.32, z - 0.13, 0, 0, 0, 0.01);
    for (const s of [-1, 1]) k.hose('matte', 0x3b4236, [[s * 0.2, y + 0.14, z + 0.08], [s * 0.28, y - 0.08, z - 0.08], [s * 0.12, y - 0.12, z - 0.32]], 0.055, 10, 7);
    k.box('matte', 0x121416, 0.62, 0.26, 0.1, 0, y - 0.02, z - 0.52, 0.3, 0, 0, 0.02);
    for (const [x, c] of [[-0.18, 0x3aa86a], [0, 0xd88a2a], [0.18, 0x3a7ac0]] as const) k.box('glow', c, 0.12, 0.09, 0.004, x, y + 0.03, z - 0.46, 0.3, 0, 0, 0);
  }
  // ---- The engines, either side of the mast: an intake with its bullet, the exhaust turned out and up
  for (const s of [-1, 1]) {
    const x = s * 1.02;
    k.in(x, 0.72, 0.5, HP, 0, 0, () => {
      k.turn('satin', olive, [[0.28, -1.3], [0.36, -1.24], [0.4, -0.9], [0.42, 0], [0.38, 0.9], [0.3, 1.25]], 0, 0, 0, 22);
      k.cyl('matte', 0x050606, 0.27, 0.27, 0.02, 0, -1.22, 0, 0, 0, 0, 20);
      k.ball('metal', 0x8a9298, 0.12, 0, -1.26, 0, 1, 1.5, 1, 14);
      for (let i = 0; i < 9; i++) k.in(0, -1.2, 0, 0, (i / 9) * Math.PI * 2, 0, () => k.box('metal', 0x5c6368, 0.16, 0.012, 0.03, 0.17, 0, 0, 0.6, 0, 0, 0));
    });
    k.in(x + s * 0.12, 0.8, 1.72, 0.3, s * 0.5, 0, () => {
      k.cyl('metal', 0x6d5a4a, 0.25, 0.28, 0.5, 0, 0, 0.2, HP, 0, 0, 20, true);
      k.cyl('matte', 0x0a0908, 0.24, 0.24, 0.02, 0, 0, 0.36, HP, 0, 0, 18);
    });
    // ---- The stub wing, its pylons
    k.box('satin', olive, 1.75, 0.12, 0.86, s * 1.75, -0.2, 0.35, 0, 0, s * -0.05, 0.03);
    k.box('satin', dark, 1.75, 0.02, 0.18, s * 1.75, -0.13, 0.66, 0, 0, s * -0.05, 0);
    k.box('satin', 0x23281f, 0.12, 0.26, 0.7, s * 1.72, -0.36, 0.3, 0, 0, 0, 0.02);
    k.box('satin', 0x23281f, 0.1, 0.24, 0.6, s * 2.5, -0.38, 0.3, 0, 0, 0, 0.02);
    // Guided ones, outboard, four to a rail
    for (const [dx, dy] of [[-0.1, 0], [0.1, 0], [-0.1, -0.2], [0.1, -0.2]]) {
      k.cyl('satin', 0x565d48, 0.075, 0.075, 1.35, s * 2.5 + dx, -0.6 + dy, 0.2, HP, 0, 0, 14);
      k.ball('satin', 0x1d2430, 0.075, s * 2.5 + dx, -0.6 + dy, -0.48, 1, 1, 1.4, 12);
      for (const a of [0, HP]) k.box('satin', 0x2d3227, 0.24, 0.006, 0.18, s * 2.5 + dx, -0.6 + dy, 0.74, 0, 0, a + Math.PI / 4, 0);
      k.cyl('satin', 0xd8b03a, 0.0765, 0.0765, 0.05, s * 2.5 + dx, -0.6 + dy, -0.2, HP, 0, 0, 14);
    }
    // The rocket pod: nineteen tubes, a warhead looking out of most of them
    k.cyl('satin', 0x3c4335, 0.31, 0.31, 1.75, s * 1.72, -0.78, 0.22, HP, 0, 0, 24, true);
    for (const z of [-0.3, 0.72]) k.cyl('metal', 0x5c6368, 0.322, 0.322, 0.05, s * 1.72, -0.78, z, HP, 0, 0, 24, true);
    for (const z of [-0.6, 1.02]) k.cyl('matte', 0x101211, 0.3, 0.3, 0.02, s * 1.72, -0.78, z, HP, 0, 0, 24);
    const tube = (x0: number, y0: number, i: number): void => {
      k.cyl('metal', 0x6d7378, 0.052, 0.052, 0.1, s * 1.72 + x0, -0.78 + y0, -0.63, HP, 0, 0, 12, true);
      k.cyl('matte', 0x020202, 0.049, 0.049, 0.01, s * 1.72 + x0, -0.78 + y0, -0.615, HP, 0, 0, 12);
      if (i % 5 !== 3) k.ball('satin', i % 2 ? 0x8a8f3a : 0x50562f, 0.038, s * 1.72 + x0, -0.78 + y0, -0.655, 1, 1, 1.7, 9);
    };
    tube(0, 0, 0);
    for (let i = 0; i < 6; i++) tube(Math.cos((i * Math.PI) / 3) * 0.118, Math.sin((i * Math.PI) / 3) * 0.118, i + 1);
    for (let i = 0; i < 12; i++) tube(Math.cos((i * Math.PI) / 6) * 0.236, Math.sin((i * Math.PI) / 6) * 0.236, i + 7);
    // Undercarriage: a leg, its shock, a wheel
    k.rod('satin', olive, [s * 0.8, -0.85, -1.1], [s * 1.12, -1.5, -0.9], 0.055, 10);
    k.rod('metal', G.steel, [s * 0.84, -0.6, -0.8], [s * 1.12, -1.48, -0.9], 0.032, 9);
    k.cyl('matte', 0x101112, 0.24, 0.24, 0.16, s * 1.2, -1.56, -0.9, 0, 0, HP, 20);
    k.cyl('metal', 0x8a9298, 0.1, 0.1, 0.17, s * 1.2, -1.56, -0.9, 0, 0, HP, 14);
    // Door lines, a step, a handle; an aerial blade
    k.box('satin', dark, 0.02, 0.05, 0.3, s * 0.93, -0.72, -2.1, 0, 0, 0, 0);
    k.box('metal', G.gun, 0.03, 0.03, 0.16, s * 0.8, -0.02, -1.7, 0, 0, 0, 0);
    // Tailplane
    k.box('satin', olive, 1.25, 0.06, 0.52, s * 0.8, 0.42, 7.7, 0, 0, 0, 0.02);
    k.box('satin', dark, 0.05, 0.36, 0.5, s * 1.42, 0.45, 7.72, 0, 0, 0, 0.01);
    k.ball('glow', s > 0 ? 0x3aff6a : 0xff3a2a, 0.045, s * 2.66, -0.22, 0.1);
  }
  // ---- Doghouse, mast, the sensor ball on its nose, whip aerials
  k.box('satin', olive, 0.9, 0.42, 2.7, 0, 1.24, 0.6, 0, 0, 0, 0.12);
  k.cyl('metal', 0x6a7078, 0.11, 0.16, 0.75, 0, 1.72, 0.25, 0, 0, 0, 16);
  k.ball('satin', 0x20242a, 0.24, 0, -0.42, -4.72, 1, 1, 1, 18);
  for (const [x, y, r] of [[-0.08, 0.03, 0.085], [0.09, 0.05, 0.055], [0.06, -0.09, 0.045]]) {
    k.cyl('metal', 0x59626a, r + 0.012, r + 0.012, 0.05, x, -0.42 + y, -4.93, HP, 0, 0, 14);
    k.ball('satin', 0x1a3550, r, x, -0.42 + y, -4.945, 1, 1, 0.4, 12);
  }
  k.rod('satin', dark, [0.1, 1.45, 1.6], [0.14, 2.0, 2.0], 0.012, 5);
  k.rod('satin', dark, [0, -1.1, 1.6], [0, -1.42, 1.9], 0.016, 5);
  // ---- The fin, swept up to the tail rotor
  {
    const f = new THREE.Shape([[7.35, 0.4], [8.5, 0.3], [9.35, 2.05], [8.75, 2.1]].map(([x, y]) => new THREE.Vector2(x, y)));
    const fg = new THREE.ExtrudeGeometry(f, { depth: 0.1, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.03, bevelSegments: 2 });
    fg.rotateY(-HP);
    fg.translate(0.05, 0, 0);
    const u = fg.attributes.uv as THREE.BufferAttribute;
    const p = fg.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < u.count; i++) u.setXY(i, 0.55 + p.getZ(i) * 0.05, 0.4 + p.getY(i) * 0.08);
    mesh(fg, paint);
  }
  k.build(group);

  // ---- Main rotor
  const rotor = new THREE.Group();
  rotor.position.set(0, 2.1, 0.25);
  const rk = gkit();
  rk.cyl('metal', 0x545b62, 0.24, 0.28, 0.2, 0, 0, 0, 0, 0, 0, 18);
  rk.ball('satin', olive, 0.24, 0, 0.12, 0, 1, 0.6, 1, 16);
  for (let i = 0; i < 5; i++) rk.in(0, 0.02, 0, 0, (i / 5) * Math.PI * 2, 0, () => {
    rk.box('metal', 0x6a7078, 0.62, 0.09, 0.14, 0.42, 0, 0, 0, 0, 0, 0.02);
    rk.box('satin', 0x14161a, 5.6, 0.035, 0.34, 3.5, 0.03, 0, 0.09, 0, 0.012, 0.012);
    rk.box('satin', 0xc8a83a, 0.26, 0.037, 0.342, 6.2, 0.062, 0, 0.09, 0, 0.012, 0);
    rk.rod('metal', G.gun, [0.3, -0.14, 0.1], [0.62, -0.02, 0.12], 0.014, 6);
  });
  rk.build(rotor);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6.4, 48), new THREE.MeshBasicMaterial({ map: smear(5, 0.055), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  disc.rotation.x = -HP;
  disc.position.y = 0.07;
  disc.renderOrder = 5;
  rotor.add(disc);
  // What there is to see of them when it's a building they're going round in
  const biting = [
    new THREE.MeshBasicMaterial({ map: smear(5, 0.3), transparent: true, depthWrite: false, side: THREE.DoubleSide }),
    new THREE.MeshBasicMaterial({ map: tips(5), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false })
  ].map((m, i) => {
    const b = new THREE.Mesh(new THREE.CircleGeometry(i ? 6.55 : 6.4, 64), m);
    b.rotation.x = -HP;
    b.position.y = 0.075 + i * 0.01;
    b.renderOrder = 6 + i;
    b.visible = false;
    rotor.add(b);
    return b;
  });
  group.add(rotor);
  // ---- Tail rotor
  const tail = new THREE.Group();
  tail.position.set(-0.22, 1.75, 8.95);
  const tk = gkit();
  tk.cyl('metal', 0x545b62, 0.09, 0.09, 0.2, 0, 0, 0, 0, 0, HP, 12);
  for (let i = 0; i < 4; i++) tk.in(-0.06, 0, 0, (i * Math.PI) / 2, 0, 0, () => tk.box('satin', 0x14161a, 0.02, 1.05, 0.15, 0, 0.6, 0, 0, 0.2, 0, 0));
  tk.build(tail);
  const td = new THREE.Mesh(new THREE.CircleGeometry(1.15, 32), new THREE.MeshBasicMaterial({ map: smear(4, 0.05), transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  td.rotation.y = HP;
  td.position.x = -0.08;
  tail.add(td);
  group.add(tail);

  // ---- The gun: a turret under the chin, six barrels in a bundle
  const turret = new THREE.Group();
  turret.position.set(0, -1.08, -3.2);
  const gk = gkit();
  gk.cyl('satin', 0x2a2f28, 0.34, 0.4, 0.2, 0, 0.04, 0, 0, 0, 0, 22);
  gk.ball('satin', 0x31372b, 0.33, 0, -0.1, 0, 1, 0.75, 1, 20);
  gk.build(turret);
  const gun = new THREE.Group();
  gun.position.y = -0.2;
  const gg = gkit();
  gg.box('satin', 0x1c1f20, 0.3, 0.3, 0.7, 0, 0, 0.05, 0, 0, 0, 0.03);
  for (const s of [-1, 1]) gg.box('metal', 0x4b5157, 0.05, 0.34, 0.3, s * 0.2, 0.06, -0.05, 0, 0, 0, 0.01);
  gg.cyl('metal', 0x565d63, 0.16, 0.18, 0.3, 0, 0, -0.42, HP, 0, 0, 18);
  gg.hose('metal', 0x8a7440, [[0.18, 0.02, 0.1], [0.42, 0.06, 0.16], [0.4, 0.26, 0.3], [0.2, 0.34, 0.3]], 0.07, 12, 7);
  gg.build(gun);
  const barrels = new THREE.Group();
  barrels.position.z = -0.55;
  const bk = gkit();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    bk.cyl('metal', 0x3a3f44, 0.03, 0.034, 1.35, Math.cos(a) * 0.092, Math.sin(a) * 0.092, -0.65, HP, 0, 0, 9);
    bk.cyl('matte', 0x050505, 0.018, 0.018, 0.004, Math.cos(a) * 0.092, Math.sin(a) * 0.092, -1.328, HP, 0, 0, 8);
  }
  for (const z of [-0.25, -0.75, -1.2]) bk.cyl('metal', 0x6a7078, 0.142, 0.142, 0.05, 0, 0, z, HP, 0, 0, 18);
  bk.build(barrels);
  gun.add(barrels);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, -2.0);
  gun.add(muzzle);
  const flash = new THREE.Group();
  flash.position.set(0, 0, -2.0);
  const fm = new THREE.MeshBasicMaterial({ map: flame(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  flash.add(new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5), fm));
  for (const a of [0, HP]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.8), fm);
    p.position.z = -0.55;
    p.rotation.set(0, HP, 0);
    const hold = new THREE.Group();
    hold.rotation.z = a;
    hold.add(p);
    flash.add(hold);
  }
  flash.visible = false;
  gun.add(flash);
  turret.add(gun);
  group.add(turret);

  const pods = [-1, 1].map((s) => {
    const o = new THREE.Object3D();
    o.position.set(s * 1.72, -0.78, -0.9);
    group.add(o);
    return o;
  });
  const glow = glowTexture();
  const lamp = (col: number, size: number, x: number, y: number, z: number): THREE.Sprite => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    s.scale.setScalar(size);
    s.position.set(x, y, z);
    group.add(s);
    return s;
  };
  const beacon = [lamp(0xff2a1a, 1.3, 0, 1.62, 2.3), lamp(0xffffff, 1.0, 0, 2.2, 9.2), lamp(0xfff0d0, 2.4, 0, -0.95, -4.3)];
  const smoke = new THREE.Object3D();
  smoke.position.set(1.0, 0.9, 1.6);
  group.add(smoke);
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mm = m.material as THREE.Material;
    if (!mm.transparent && !(mm as THREE.MeshBasicMaterial).isMeshBasicMaterial) m.castShadow = m.receiveShadow = true;
  });
  return { group, rotor, tail, turret, gun, barrels, muzzle, flash, pods, beacon, smoke, biting };
}

const _a = V();
const _b = V();
const _q = new THREE.Quaternion();

export class Gunship {
  readonly group: THREE.Group;
  private readonly m: Model;
  readonly pos = V();
  readonly vel = V();
  /** Where it's going, and how hard it'll go there. */
  readonly want = V();
  hurry = 1;
  /** What its nose is on, and what the gun is. */
  readonly face = V();
  readonly aim = V();
  yaw = 0;
  private yawV = 0;
  private roll = 0;
  private pitch = 0;
  /** The gun: whether it's meant to be firing, and how far up to speed it is. */
  firing = false;
  spin = 0;
  /** Out of control: turning over and over, however hard. */
  wild = 0;
  private t = 0;
  /** How fast its blades go round: slower, labouring, each of them can be seen (31 flat out). */
  revs = 31;
  /** Not flying itself: put where the scene says (hold). */
  held = false;
  /** Its body, for bullets. */
  readonly hits: THREE.Mesh[] = [];

  constructor(scene: THREE.Object3D) {
    this.m = build();
    this.group = this.m.group;
    scene.add(this.group);
    const mat = new THREE.MeshBasicMaterial();
    for (const [w, h, d, x, y, z] of [[1.9, 2.3, 7.4, 0, 0, -0.9], [0.6, 0.8, 5.2, 0, 0.4, 5.4], [5.4, 0.7, 1.8, 0, -0.5, 0.2]]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      b.position.set(x, y, z);
      b.visible = false;
      b.userData.surface = 'metal';
      this.group.add(b);
      this.hits.push(b);
    }
  }

  /** There, at once, and still. */
  put(p: THREE.Vector3, yaw: number): void {
    this.pos.copy(p);
    this.want.copy(p);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.yawV = 0;
    this.roll = this.pitch = 0;
    this.wild = 0;
    this.pose();
  }

  /** Exactly there, turned and tipped so: it's out of the pilot's hands. */
  hold(p: THREE.Vector3, yaw: number, pitch: number, roll: number): void {
    this.held = true;
    this.pos.copy(p);
    this.yaw = yaw;
    this.pitch = pitch;
    this.roll = roll;
    this.pose();
  }

  /** Its blades in among something: how hot they've got (0..1). */
  set bite(k: number) {
    this.m.biting.forEach((b) => {
      b.visible = k > 0.01;
      (b.material as THREE.MeshBasicMaterial).opacity = k;
    });
  }

  /** The middle of its blades, and the way they're facing. */
  hub(at: THREE.Vector3, up: THREE.Vector3): void {
    const r = this.m.rotor;
    r.updateWorldMatrix(true, false);
    at.setFromMatrixPosition(r.matrixWorld);
    up.set(0, 1, 0).transformDirection(r.matrixWorld);
  }

  /** Its own pilot's again, going the way it was going. */
  free(v: THREE.Vector3): void {
    this.held = false;
    this.vel.copy(v);
    this.yawV = 0;
  }

  /** Its blades gone: what they were, one by one, to be thrown. */
  shed(): THREE.Mesh[] {
    this.m.rotor.visible = false;
    const mat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.5 });
    return Array.from({ length: 5 }, (_, i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(2.2 + (i % 3) * 1.2, 0.04, 0.34), mat);
      m.castShadow = true;
      return m;
    });
  }

  muzzle(out = V()): THREE.Vector3 {
    return this.m.muzzle.getWorldPosition(out);
  }
  pod(side: number, out = V()): THREE.Vector3 {
    return this.m.pods[side > 0 ? 1 : 0].getWorldPosition(out);
  }
  /** Where the smoke comes out of it. */
  hurt(out = V()): THREE.Vector3 {
    return this.m.smoke.getWorldPosition(out);
  }

  private pose(): void {
    this.group.position.copy(this.pos);
    this.group.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.group.updateMatrixWorld(true);
  }

  update(dt: number): void {
    this.t += dt;
    const m = this.m;
    if (!this.held) this.fly(dt);
    m.rotor.rotation.y += dt * this.revs;
    m.tail.rotation.x += dt * 47;
    this.lay(dt);
  }

  /** Where it's going: pulled there, its own weight carrying it past a little, never quite still. */
  private fly(dt: number): void {
    const drift = _a.set(Math.sin(this.t * 0.7) * 0.35, Math.sin(this.t * 1.1 + 1) * 0.28, Math.cos(this.t * 0.53) * 0.5);
    const acc = _b.copy(this.want).add(drift).sub(this.pos).multiplyScalar(2.6 * this.hurry).addScaledVector(this.vel, -2.7 * Math.sqrt(this.hurry));
    const most = 22 * this.hurry;
    if (acc.length() > most) acc.setLength(most);
    this.vel.addScaledVector(acc, dt);
    this.pos.addScaledVector(this.vel, dt);
    if (this.wild > 0) {
      this.yawV += (this.wild * 5.5 - this.yawV) * Math.min(1, dt * 1.6);
      this.yaw += this.yawV * dt;
    } else {
      const to = Math.atan2(-(this.face.x - this.pos.x), -(this.face.z - this.pos.z));
      let d = to - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yawV += (d * 7 - this.yawV * 4.2) * dt;
      this.yaw += this.yawV * dt;
    }
    // Leaning the way it's pushing
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const side = acc.x * c - acc.z * s + (this.vel.x * c - this.vel.z * s) * 0.5;
    const ahead = -(acc.x * s + acc.z * c) - (this.vel.x * s + this.vel.z * c) * 0.45;
    const k = Math.min(1, dt * 3.2);
    this.roll += (THREE.MathUtils.clamp(-side * 0.042, -0.5, 0.5) + Math.sin(this.t * 6.1) * 0.5 * this.wild - this.roll) * k;
    this.pitch += (THREE.MathUtils.clamp(-ahead * 0.034, -0.34, 0.3) + Math.cos(this.t * 4.7) * 0.4 * this.wild - this.pitch) * k;
    this.pose();
  }

  /** The gun, laid on what it's aimed at; its lamps. */
  private lay(dt: number): void {
    const m = this.m;
    m.turret.parent!.getWorldQuaternion(_q).invert();
    const local = _a.copy(this.aim).sub(m.turret.getWorldPosition(_b)).applyQuaternion(_q);
    const ty = THREE.MathUtils.clamp(Math.atan2(-local.x, -local.z), -1.9, 1.9);
    m.turret.rotation.y += (ty - m.turret.rotation.y) * Math.min(1, dt * 12);
    m.gun.rotation.x += (THREE.MathUtils.clamp(Math.atan2(local.y, Math.hypot(local.x, local.z)), -1.1, 0.4) - m.gun.rotation.x) * Math.min(1, dt * 12);
    this.spin = THREE.MathUtils.clamp(this.spin + (this.firing ? dt * 1.6 : -dt * 0.9), 0, 1);
    m.barrels.rotation.z += dt * 46 * this.spin;
    const on = this.firing && this.spin > 0.85;
    m.flash.visible = on && Math.random() < 0.8;
    if (m.flash.visible) {
      m.flash.scale.setScalar(0.65 + Math.random() * 0.75);
      m.flash.rotation.z = Math.random() * 6.3;
    }
    m.beacon[0].material.opacity = this.t % 1.1 < 0.12 ? 1 : 0.06;
    m.beacon[1].material.opacity = (this.t + 0.4) % 1.3 < 0.08 ? 1 : 0;
    m.beacon[2].material.opacity = 0.75;
  }

  /** The gun's up to speed and firing. */
  get blazing(): boolean {
    return this.firing && this.spin > 0.85;
  }

  set visible(on: boolean) {
    this.group.visible = on;
  }
  get visible(): boolean {
    return this.group.visible;
  }
}
