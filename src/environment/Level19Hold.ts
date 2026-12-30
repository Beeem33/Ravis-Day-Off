import * as THREE from 'three';
import { LabKit, bakeGlow, type GlowLamp, type P3 } from './LabKit';
import { bust } from './PlaneProps';
import { pkit } from './PlaneKit';

/**
 * The hold under the boss's galley, where Ravi has been the whole flight:
 * the plane's own ribs and quilted insulation round it, a roller floor, his
 * luggage lashed down under nets, crates of Calamity Company's, the golf clubs,
 * and a crated bust of the man himself. A work lamp on its flex, swinging;
 * a ladder up to the galley's hatch.
 */
export const HOLD = { x0: -2.3, x1: 2.3, z0: 22.4, z1: 29.8, y: -2.6, top: -0.32 };
/** The hatch over it, and the ladder up to it (its rungs' line, and the first and last). */
export const LADDER = { x: 1.2, z: 28.55, y0: -2.3, gap: 0.3, n: 9 };
/** Where he's been lying: on the mailbags, his head on a holdall. */
export const NEST = new THREE.Vector3(-0.95, -2.12, 25.2);

export interface HoldData {
  group: THREE.Group;
  /** The lamp on its flex: swung about its top. */
  lamp: THREE.Group;
  light: THREE.PointLight;
  /** The hatch's lid, hinged aft (not part of the hold: it's still there when the hold's put away): 0 shut, 1 stood open. */
  lid: THREE.Group;
  setLid(k: number): void;
  /** What slides and rolls when she's thrown about. */
  slide: THREE.Object3D[];
  clubs: THREE.Object3D;
  /** The daylight down the hatch, as it opens. */
  shaft: THREE.Mesh;
}

const HP = Math.PI / 2;

function rng(s: number): () => number {
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function canvasMat(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, o: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, ...o });
}

/** Stencilled on the side of a crate, sprayed through a card: soft at its edges, bridges in the letters. */
function stencil(lines: string[], tone = 'rgba(16,14,10,0.86)'): THREE.MeshStandardMaterial {
  return canvasMat(512, 256, (g) => {
    g.clearRect(0, 0, 512, 256);
    g.fillStyle = tone;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    lines.forEach((l, i) => {
      g.font = `900 ${i ? 38 : l.length === 16 ? 56 : 62}px "Arial Narrow", Impact, sans-serif`;
      g.fillText(l, 256, 128 + (i - (lines.length - 1) / 2) * 62, 480);
    });
    // the bridges, and where the paint didn't take
    g.globalCompositeOperation = 'destination-out';
    for (let x = 10; x < 512; x += 46) g.fillRect(x, 0, 3, 256);
    for (let i = 0; i < 900; i++) {
      g.globalAlpha = Math.random() * 0.7;
      g.fillRect(Math.random() * 512, Math.random() * 256, 1 + Math.random() * 3, 1 + Math.random() * 3);
    }
  }, { transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
}

/** A hard-shelled case stood on its wheels: ribbed shell, corner guards, a zip, a grab handle and the pull-out one, a tag. Its foot at y 0, `h` tall. */
function hardCase(k: LabKit, c: number, w: number, h: number, d: number): void {
  k.box('satin', c, w, h - 0.05, d, 0, 0.05 + (h - 0.05) / 2, 0, 0, 0, 0, 0.035);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) k.box('satin', c, w * 0.055, h * 0.82, 0.012, -w * 0.36 + (i * w * 0.72) / 5, 0.05 + h / 2 - 0.02, s * (d / 2 + 0.003), 0, 0, 0, 0.004);
  k.box('matte', 0x141416, w + 0.004, h - 0.06, 0.014, 0, 0.05 + (h - 0.05) / 2, 0, 0, 0, 0, 0.004);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.cyl('matte', 0x17181a, 0.026, 0.026, 0.02, sx * (w / 2 - 0.05), 0.026, sz * (d / 2 - 0.045), 0, 0, HP, 12);
    k.box('satin', 0x2a2b2e, 0.03, 0.03, 0.03, sx * (w / 2 - 0.05), 0.052, sz * (d / 2 - 0.045));
  }
  k.hose('satin', 0x202124, [[-0.07, h, 0], [-0.06, h + 0.03, 0], [0.06, h + 0.03, 0], [0.07, h, 0]], 0.009, 12, 6);
  for (const s of [-1, 1]) k.rod('metal', 0xb8bec4, [s * 0.09, h - 0.01, d / 2 - 0.03], [s * 0.09, h + 0.02, d / 2 - 0.03], 0.007);
  k.box('satin', 0xb8bec4, 0.05, 0.018, 0.008, w * 0.28, h * 0.62, d / 2 + 0.012, 0, 0, 0, 0.002);
  k.hose('matte', 0xe8e2d2, [[0.07, h + 0.01, 0], [0.1, h - 0.05, d / 2 + 0.02], [0.1, h - 0.1, d / 2 + 0.024]], 0.003, 8, 4);
  k.box('matte', 0xf0ead8, 0.045, 0.085, 0.004, 0.1, h - 0.14, d / 2 + 0.024, 0, 0, 0.12, 0.001);
}

/** An old leather case, straps and brass corners, stickers on it. Lying flat, foot at y 0. */
function trunkCase(k: LabKit, c: number, w: number, h: number, d: number): void {
  k.box('satin', c, w, h, d, 0, h / 2, 0, 0, 0, 0, 0.018);
  k.box('matte', 0x2a1c10, w + 0.004, 0.012, d + 0.004, 0, h * 0.62, 0, 0, 0, 0, 0);
  for (const sx of [-1, 1]) {
    k.box('satin', 0x3d2817, 0.04, h + 0.012, d + 0.012, sx * w * 0.3, h / 2, 0, 0, 0, 0, 0.004);
    k.box('metal', 0xc79a48, 0.05, 0.04, 0.01, sx * w * 0.3, h * 0.6, d / 2 + 0.01, 0, 0, 0, 0.002);
    for (const sy of [0, 1]) for (const sz of [-1, 1]) k.box('metal', 0xb98c3e, 0.045, 0.045, 0.045, sx * (w / 2 - 0.018), sy * h + (sy ? -0.018 : 0.018), sz * (d / 2 - 0.018), 0, 0, 0, 0.012);
  }
  k.hose('satin', 0x3d2817, [[-0.08, h * 0.5, d / 2], [-0.07, h * 0.5 + 0.01, d / 2 + 0.035], [0.07, h * 0.5 + 0.01, d / 2 + 0.035], [0.08, h * 0.5, d / 2]], 0.01, 12, 6);
  for (const [x, z, col] of [[-0.12, 0.05, 0xb5432c], [0.14, -0.06, 0x2c6f8f], [0.02, 0.1, 0xd9b84a]] as const) k.cyl('matte', col, 0.045, 0.045, 0.002, x, h + 0.001, z, 0, 0, 0, 20);
}

/** A holdall: a soft barrel, sagging, webbing round it, its zip and its two handles. */
function holdall(k: LabKit, c: number, L: number, r: number): void {
  const g = new THREE.CapsuleGeometry(r, L - r * 2, 8, 22);
  g.rotateZ(HP);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    p.setXYZ(i, x, Math.max(-r * 0.72, y * 0.82 - Math.cos((x / L) * 9) * 0.012 * (y > 0 ? 1 : 0)), p.getZ(i) * 1.08 + Math.sin(x * 23) * 0.005);
  }
  g.computeVertexNormals();
  k.add('matte', c, g, 0, r * 0.72, 0);
  for (const s of [-1, 1]) k.add('matte', 0x111214, new THREE.TorusGeometry(r * 1.0, 0.013, 5, 26), s * L * 0.2, r * 0.74, 0, 0, HP, 0, 1.1, 0.84, 1);
  for (const s of [-1, 1]) k.hose('matte', 0x111214, [[-L * 0.2, r * 1.5, s * 0.03], [-L * 0.1, r * 1.85, s * 0.05], [L * 0.1, r * 1.85, s * 0.05], [L * 0.2, r * 1.5, s * 0.03]], 0.011, 14, 5);
  k.box('metal', 0x9aa0a6, L * 0.7, 0.004, 0.012, 0, r * 1.555, 0, 0, 0, 0, 0);
}

/** A planked crate on skids, its boards apart, battens and nail heads, corners in steel. */
function crate(k: LabKit, w: number, h: number, d: number, seed: number): void {
  const r = rng(seed);
  const wood = [0x9a7446, 0x8a6638, 0xa47e50, 0x7e5c33];
  const pick = (): number => wood[Math.floor(r() * wood.length)];
  for (const s of [-1, 1]) k.box('matte', 0x6b4c28, 0.08, 0.07, d, s * (w / 2 - 0.1), 0.035, 0, 0, 0, 0, 0.004);
  const y0 = 0.07;
  const H = h - y0;
  const n = Math.round(H / 0.11);
  for (const s of [-1, 1])
    for (let i = 0; i < n; i++) {
      const bh = H / n;
      k.box('matte', pick(), w, bh - 0.008, 0.018, 0, y0 + bh * (i + 0.5), s * (d / 2), (r() - 0.5) * 0.02, 0, (r() - 0.5) * 0.006, 0.002);
      k.box('matte', pick(), 0.018, bh - 0.008, d, s * (w / 2), y0 + bh * (i + 0.5), 0, 0, 0, (r() - 0.5) * 0.02, 0.002);
    }
  const m = Math.round(w / 0.12);
  for (let i = 0; i < m; i++) k.box('matte', pick(), w / m - 0.008, 0.018, d + 0.02, -w / 2 + (w / m) * (i + 0.5), h, 0, 0, (r() - 0.5) * 0.01, 0, 0.002);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.box('matte', 0x74522c, 0.07, H, 0.02, sx * (w / 2 - 0.035), y0 + H / 2, sz * (d / 2 + 0.018), 0, 0, 0, 0.003);
    k.box('metal', 0x6f767c, 0.05, 0.05, 0.05, sx * (w / 2 - 0.004), h - 0.012, sz * (d / 2 + 0.006), 0, 0, 0, 0.004);
    for (let i = 0; i < 4; i++) k.bolt(sx * (w / 2 - 0.035), y0 + 0.06 + (i * (H - 0.12)) / 3, sz * (d / 2 + 0.03), 0.006, sz < 0 ? Math.PI : 0);
  }
}

export function buildHold(): HoldData {
  const { x0, x1, z0, z1, y, top } = HOLD;
  const group = new THREE.Group();
  group.name = 'hold';
  const W = x1 - x0;
  const D = z1 - z0;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const r = rng(4242);

  // ------------------------------------------------------------ the shell
  const k = new LabKit();
  // The floor: steel, roller tracks let into it, ball mats between, tie-down rings
  k.slab('metal', 0x5c6268, W, 0.04, D, cx, y - 0.02, cz, 0.3);
  for (const x of [-1.5, -0.5, 0.5, 1.5]) {
    k.box('metal', 0x3c4146, 0.14, 0.03, D, x, y + 0.012, cz, 0, 0, 0, 0.004);
    for (let z = z0 + 0.15; z < z1; z += 0.21) k.cyl('metal', 0xaeb5bb, 0.02, 0.02, 0.1, x, y + 0.022, z, 0, 0, HP, 10);
  }
  for (const x of [-1, 0, 1]) for (let z = z0 + 0.5; z < z1; z += 1.1) {
    k.cyl('metal', 0x24272a, 0.05, 0.05, 0.006, x, y + 0.003, z, 0, 0, 0, 16);
    k.ring('metal', 0xc6b14a, 0.028, 0.005, x, y + 0.012, z, HP, 0, 0, 14, 5);
  }
  // Her ribs, every half metre, curving in to the floor and the ceiling; stringers along; quilted foil between
  const side = (s: number): P3[] => [[s * 1.72, y, 0], [s * 2.14, y + 0.42, 0], [s * 2.28, y + 1.1, 0], [s * 2.24, y + 1.75, 0], [s * 2.0, top, 0]];
  const foil = canvasMat(256, 256, (g) => {
    g.fillStyle = '#8f8a72';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const q = g.createRadialGradient(i * 64 + 26, j * 64 + 22, 4, i * 64 + 32, j * 64 + 32, 46);
      q.addColorStop(0, '#d8d3b8');
      q.addColorStop(0.55, '#a19b80');
      q.addColorStop(1, '#5f5b48');
      g.fillStyle = q;
      g.fillRect(i * 64, j * 64, 64, 64);
    }
    g.strokeStyle = 'rgba(40,36,24,0.7)';
    g.setLineDash([4, 3]);
    for (let i = 0; i <= 4; i++) {
      g.beginPath();
      g.moveTo(i * 64, 0);
      g.lineTo(i * 64, 256);
      g.moveTo(0, i * 64);
      g.lineTo(256, i * 64);
      g.stroke();
    }
    for (let i = 0; i < 260; i++) {
      g.globalAlpha = 0.12;
      g.fillStyle = r() < 0.5 ? '#fffbe0' : '#221f14';
      g.fillRect(r() * 256, r() * 256, 1 + r() * 26, 1);
    }
  }, { roughness: 0.42, metalness: 0.55, side: THREE.DoubleSide });
  foil.map!.wrapS = foil.map!.wrapT = THREE.RepeatWrapping;
  for (const s of [-1, 1]) {
    const pts = side(s);
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    // The quilting: a skin along the curve, pillowed
    const NU = 22;
    const NZ = 60;
    const g = new THREE.PlaneGeometry(1, 1, NZ, NU);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i <= NU; i++) {
      const p = curve.getPoint(i / NU);
      for (let j = 0; j <= NZ; j++) {
        const z = z0 + (j / NZ) * D;
        const puff = 0.05 * Math.abs(Math.sin((z - z0) * Math.PI * 2)) * Math.sin((i / NU) * Math.PI);
        pos.setXYZ(i * (NZ + 1) + j, p.x - s * puff + s * 0.05, p.y, z);
        uv.setXY(i * (NZ + 1) + j, z * 0.9, (i / NU) * 2.4);
      }
    }
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, foil));
    for (let z = z0 + 0.02; z <= z1; z += 0.5) {
      k.hose('metal', 0x79826f, pts.map(([x, py]): P3 => [x, py, z]), 0.028, 18, 4);
      for (let i = 1; i < 6; i++) {
        const p = curve.getPoint(i / 6);
        k.bolt(p.x - s * 0.03, p.y, z, 0.007, 0, s > 0 ? -HP : HP);
      }
    }
    for (const u of [0.25, 0.5, 0.75]) {
      const p = curve.getPoint(u);
      k.box('metal', 0x6d7664, 0.035, 0.045, D, p.x - s * 0.005, p.y, cz, 0, 0, 0, 0.004);
    }
    // A run of cable in clips, and a pipe
    for (const [dy, c, rr] of [[1.9, 0x9a3324, 0.014], [1.84, 0x26282b, 0.012], [1.8, 0xc9a227, 0.008]] as const) k.rod('matte', c, [s * 2.12, y + dy, z0], [s * 2.12, y + dy, z1], rr, 7);
  }
  // Ends: bulkheads, their beads pressed in, the forward one with a door in it, shut
  for (const [z, f] of [[z0, 1], [z1, -1]] as const) {
    k.slab('satin', 0x596052, W, top - y, 0.03, cx, (y + top) / 2, z, 0.25);
    for (let x = x0 + 0.35; x < x1; x += 0.42) k.box('satin', 0x656d5d, 0.09, top - y - 0.3, 0.02, x, (y + top) / 2, z + f * 0.022, 0, 0, 0, 0.008);
  }
  k.slab('satin', 0x7a828a, 0.9, 1.75, 0.04, -0.6, y + 0.93, z0 + 0.05, 0.12);
  for (const s of [-1, 1]) {
    k.box('metal', 0x3f454b, 0.05, 1.85, 0.05, -0.6 + s * 0.47, y + 0.93, z0 + 0.05, 0, 0, 0, 0.01);
    k.box('metal', 0x9aa1a7, 0.08, 0.14, 0.05, -0.6 - 0.42, y + 0.93 + s * 0.6, z0 + 0.08, 0, 0, 0, 0.01);
    k.box('satin', 0x8a929a, 0.72, 0.62, 0.012, -0.6, y + 0.93 + s * 0.4, z0 + 0.076, 0, 0, 0, 0.01);
  }
  k.ring('metal', 0xb9bfc4, 0.13, 0.013, -0.6, y + 1.0, z0 + 0.13, 0, 0, 0, 26, 7);
  for (let i = 0; i < 4; i++) k.rod('metal', 0xb9bfc4, [-0.6, y + 1.0, z0 + 0.13], [-0.6 + Math.cos(i * HP + 0.4) * 0.13, y + 1.0 + Math.sin(i * HP + 0.4) * 0.13, z0 + 0.13], 0.008);
  // Overhead: the galley floor's beams, ducts, and the hole for the hatch
  for (let z = z0 + 0.25; z < z1; z += 0.5) {
    const cut = Math.abs(z - 28.2) < 0.44;
    for (const [a, b] of cut ? [[x0 + 0.2, 0.78], [1.62, x1 - 0.2]] : [[x0 + 0.2, x1 - 0.2]]) k.box('metal', 0x6d7664, b - a, 0.12, 0.04, (a + b) / 2, top - 0.06, z, 0, 0, 0, 0.004);
  }
  for (const [a, b, c, d] of [[x0, x1, z0, 27.79], [x0, x1, 28.61, z1], [x0, 0.79, 27.79, 28.61], [1.61, x1, 27.79, 28.61]]) k.slab('satin', 0x4c5247, b - a, 0.02, d - c, (a + b) / 2, top + 0.01, (c + d) / 2, 0.3);
  for (let z = z0; z < z1 - 0.01; z += 0.37) k.rod('satin', 0x9a9f98, [-1.2, top - 0.2, z], [-1.2, top - 0.2, Math.min(z1, z + 0.37)], 0.09, 16);
  for (let z = z0 + 0.4; z < z1; z += 0.9) k.ring('metal', 0x80878c, 0.095, 0.008, -1.2, top - 0.2, z, 0, 0, 0, 18, 5);
  // The hatch's own shaft, up through the floor's thickness, edged yellow and black
  for (const [dx, dz, w, d] of [[0, -0.4, 0.8, 0.012], [0, 0.4, 0.8, 0.012], [-0.4, 0, 0.012, 0.8], [0.4, 0, 0.012, 0.8]]) k.box('satin', 0x868c86, w, 0.33, d, 1.2 + dx, -0.155, 28.2 + dz, 0, 0, 0, 0);
  for (const sx of [-1, 1]) for (let i = 0; i < 8; i++) {
    k.box('satin', i % 2 ? 0x15161a : 0xe2b21c, 0.02, 0.03, 0.1, 1.2 + sx * 0.41, top - 0.012, 27.85 + i * 0.1, 0, 0, 0, 0);
    k.box('satin', i % 2 ? 0x15161a : 0xe2b21c, 0.1, 0.03, 0.02, 0.85 + i * 0.1, top - 0.012, 28.2 + sx * 0.41, 0, 0, 0, 0);
  }

  // ------------------------------------------------------------ the ladder
  const L = LADDER;
  for (const sx of [-1, 1]) {
    // C-section stringers on feet, a grab rail curling over at the top
    k.box('metal', 0xc3c9ce, 0.026, 2.5, 0.06, L.x + sx * 0.25, y + 1.25, L.z, 0, 0, 0, 0.005);
    k.box('metal', 0x9aa1a7, 0.012, 2.5, 0.036, L.x + sx * 0.262, y + 1.25, L.z, 0, 0, 0, 0);
    k.box('matte', 0x1b1c1e, 0.05, 0.03, 0.09, L.x + sx * 0.25, y + 0.015, L.z, 0, 0, 0, 0.004);
    k.hose('metal', 0xe2b21c, [[L.x + sx * 0.29, y + 1.5, L.z - 0.02], [L.x + sx * 0.31, y + 1.62, L.z - 0.05], [L.x + sx * 0.31, y + 2.1, L.z - 0.05], [L.x + sx * 0.29, y + 2.24, L.z - 0.02]], 0.012, 16, 7);
    for (const yy of [0.5, 1.5, 2.15]) k.box('metal', 0x8f969c, 0.03, 0.04, 0.2, L.x + sx * 0.25, y + yy, L.z + 0.12, 0, 0, 0, 0.003);
  }
  for (let i = 0; i < L.n; i++) {
    const ry = L.y0 + i * L.gap;
    if (ry > -0.05) break;
    k.cyl('metal', 0xd3d8dc, 0.017, 0.017, 0.5, L.x, ry, L.z, 0, 0, HP, 14);
    // (the tread worn bright, ribbed rubber either side of it)
    for (const sx of [-1, 1]) {
      for (let j = 0; j < 6; j++) k.cyl('matte', 0x1d1e20, 0.0205, 0.0205, 0.012, L.x + sx * (0.075 + j * 0.022), ry, L.z, 0, 0, HP, 12);
      k.cyl('metal', 0x9aa1a7, 0.024, 0.024, 0.016, L.x + sx * 0.232, ry, L.z, 0, 0, HP, 12);
    }
  }

  // ------------------------------------------------------------ what's in it
  // His luggage, stacked against the port side, under a net
  const cases = [0x7c1b1b, 0x1f3f6f, 0x2f3236, 0xb08d3c, 0x3f5a4b, 0x6b2f55];
  let z = z0 + 0.45;
  for (let i = 0; i < 5; i++) {
    const w = 0.44 + r() * 0.1;
    const h = 0.62 + r() * 0.16;
    k.in(-1.62, y + 0.03, z + 0.14, 0, HP + (r() - 0.5) * 0.16, 0, () => hardCase(k, cases[i], w, h, 0.26));
    if (i % 2 === 0) k.in(-1.64, y + 0.07 + h, z + 0.18, 0, HP + (r() - 0.5) * 0.3, 0, () => trunkCase(k, [0x7a4d28, 0x5b3820, 0x8c6136][i >> 1], 0.52, 0.19, 0.36));
    z += 0.46;
  }
  k.in(-1.35, y + 0.03, 23.15, 0, 0.5, 0, () => holdall(k, 0x23324a, 0.72, 0.17));
  // Where he slept: mailbags, a heap of them, dented where he's been lying
  const sack = (x: number, yy: number, zz: number, rx: number, rz: number, ry: number, c: number, s: number): void => {
    const g = new THREE.SphereGeometry(0.34, 26, 18);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i);
      const py = p.getY(i);
      const pz = p.getZ(i);
      const w = 1 + 0.05 * Math.sin(px * 17 + pz * 9) + 0.04 * Math.sin(pz * 23 + py * 11);
      p.setXYZ(i, px * 1.45 * w, py * 0.52 * w, pz * 1.0 * w);
    }
    g.computeVertexNormals();
    k.add('matte', c, g, x, yy, zz, rx, ry, rz, s, s, s);
  };
  sack(-1.35, y + 0.18, 25.1, 0, 0.05, 0.3, 0xb3a27c, 1.05);
  sack(-0.75, y + 0.17, 25.35, 0.05, 0, -0.4, 0xa89772, 1.0);
  sack(-1.0, y + 0.17, 24.65, 0, 0, 0.9, 0xbcab86, 0.95);
  sack(-1.2, y + 0.17, 25.95, 0.04, 0, 0.2, 0x9c8b66, 0.95);
  sack(-0.5, y + 0.15, 24.95, -0.04, 0, 1.2, 0xb09f79, 0.85);
  k.in(-1.52, y + 0.4, 25.45, 0.1, 1.35, 0.1, () => holdall(k, 0x5b2b26, 0.6, 0.14));
  // Calamity Company's crates down the other side, one on another, and the long flat cases on top
  k.in(1.35, y + 0.03, 23.5, 0, 0.03, 0, () => crate(k, 1.2, 0.85, 1.0, 11));
  k.in(1.42, y + 0.03, 24.75, 0, -0.04, 0, () => crate(k, 1.05, 0.72, 0.95, 23));
  k.in(1.4, y + 0.88, 23.45, 0, 0.09, 0, () => crate(k, 0.85, 0.6, 0.75, 37));
  for (let i = 0; i < 2; i++) k.in(1.42, y + 0.77 + i * 0.13, 24.8, 0, 0.12 - i * 0.2, 0, () => {
    k.box('satin', 0x2e3524, 1.05, 0.12, 0.36, 0, 0.06, 0, 0, 0, 0, 0.015);
    for (const s of [-1, 1]) k.box('metal', 0x9aa1a7, 0.05, 0.035, 0.012, s * 0.3, 0.075, -0.184, 0, 0, 0, 0.003);
    k.hose('satin', 0x15161a, [[-0.07, 0.05, -0.18], [-0.05, 0.05, -0.21], [0.05, 0.05, -0.21], [0.07, 0.05, -0.18]], 0.009, 10, 6);
  });
  // Cases of champagne by the ladder; a tool roll; a spare tyre on the end wall
  k.in(2.0, y + 0.03, 27.0, 0, -0.1, 0, () => crate(k, 0.5, 0.34, 0.36, 51));
  for (let i = 0; i < 6; i++) k.turn('satin', 0x15301d, [[0, 0], [0.036, 0], [0.037, 0.16], [0.014, 0.22], [0.013, 0.27], [0, 0.27]], 1.86 + (i % 3) * 0.13, y + 0.3, 26.93 + Math.floor(i / 3) * 0.13, 14);
  k.add('matte', 0x131416, new THREE.TorusGeometry(0.3, 0.12, 14, 34), -1.1, y + 0.45, z1 - 0.18, 0.12, 0, 0);
  k.cyl('metal', 0x9aa1a7, 0.2, 0.2, 0.1, -1.1, y + 0.45, z1 - 0.19, HP + 0.12, 0, 0, 24);
  for (let i = 0; i < 6; i++) k.bolt(-1.1 + Math.cos(i * 1.047) * 0.12, y + 0.45 + Math.sin(i * 1.047) * 0.12, z1 - 0.25, 0.012, Math.PI, 0, true);
  // The nets over it all, their straps down to the rings, a ratchet on each
  const net = (nx0: number, nx1: number, nz0: number, nz1: number, hAt: (z: number) => number, s: number): void => {
    for (let q = nz0; q <= nz1 + 0.01; q += 0.22) k.hose('matte', 0xc8651d, [[s * 0.82, y + 0.03, q], [s * 0.98, y + hAt(q) * 0.75, q + 0.02], [s * 1.35, y + hAt(q) + 0.05, q], [s * 2.02, y + hAt(q) + 0.16, q]], 0.0085, 16, 5);
    for (const u of [0.25, 0.5, 0.75]) k.hose('matte', 0xc8651d, Array.from({ length: 9 }, (_, i): P3 => {
      const q = nz0 + ((nz1 - nz0) * i) / 8;
      return u < 0.5 ? [s * 0.92, y + hAt(q) * 0.45, q] : u < 0.7 ? [s * 1.12, y + hAt(q) * 0.93, q] : [s * 1.6, y + hAt(q) + 0.09, q];
    }), 0.0085, 26, 5);
    void nx0;
    void nx1;
    for (const q of [nz0 + 0.1, nz1 - 0.1]) {
      k.box('metal', 0x8f969c, 0.05, 0.03, 0.1, s * 0.83, y + 0.1, q, 0, 0, s * 0.3, 0.004);
      k.box('matte', 0xc8651d, 0.05, 0.2, 0.006, s * 0.86, y + 0.12, q, 0, HP, 0, 0);
    }
  };
  net(-2, -1, z0 + 0.35, 24.65, () => 0.86, -1);
  // The strip lights along the port side: one lit, cold; the red one over the door
  const glows: GlowLamp[] = [];
  const lampAt = (p: P3, c: number, kk: number, rr: number): void => {
    glows.push({ p: new THREE.Vector3(...p), c: new THREE.Color(c).multiplyScalar(kk), r: rr } as GlowLamp);
  };
  for (const [zz, on] of [[23.6, true], [26.4, false], [28.9, true]] as const) {
    k.box('satin', 0xc9cec8, 0.1, 0.03, 0.8, -0.35, top - 0.13, zz, 0, 0, 0, 0.006);
    k.box(on ? 'glow' : 'satin', on ? 0xcfe6ff : 0x5b6268, 0.06, 0.014, 0.74, -0.35, top - 0.151, zz, 0, 0, 0, 0);
    if (on) for (const o of [-0.25, 0.25]) lampAt([-0.35, top - 0.2, zz + o], 0x9cc4ff, 0.3, 3.0);
  }
  k.cyl('satin', 0x26282b, 0.05, 0.06, 0.03, -0.6, y + 1.98, z0 + 0.06, HP, 0, 0, 16);
  k.ball('glow', 0xff3a20, 0.036, -0.6, y + 1.98, z0 + 0.09, 1, 1, 0.8, 14);
  lampAt([-0.6, y + 1.95, z0 + 0.25], 0xff2a14, 0.55, 2.4);
  k.build(group);

  // The bust, half out of its packing: straw, two boards off the front of the crate
  const bk = new LabKit();
  const straw = rng(77);
  bk.box('matte', 0x6b4c28, 0.72, 0.05, 0.62, 0, 0.025, 0, 0, 0, 0, 0.004);
  for (const sx of [-1, 1]) for (let i = 0; i < 7; i++) bk.box('matte', [0x9a7446, 0x8a6638, 0xa47e50][i % 3], 0.018, 0.1, 0.6, sx * 0.35, 0.1 + i * 0.112, 0, 0, 0, 0, 0.002);
  for (let i = 0; i < 7; i++) bk.box('matte', [0xa47e50, 0x8a6638][i % 2], 0.7, 0.1, 0.018, 0, 0.1 + i * 0.112, 0.3, 0, 0, 0, 0.002);
  for (let i = 0; i < 2; i++) bk.box('matte', [0xa47e50, 0x9a7446][i], 0.7, 0.1, 0.018, 0, 0.1 + i * 0.112, -0.3, 0, 0, 0, 0.002);
  bk.box('matte', 0x9a7446, 0.7, 0.1, 0.018, 0.05, 0.03, -0.42, HP, 0.3, 0, 0.002);
  for (let i = 0; i < 260; i++) {
    const a = straw() * 6.28;
    const q = Math.sqrt(straw()) * 0.3;
    const p: P3 = [Math.cos(a) * q * 1.05, 0.2 + straw() * 0.1, Math.sin(a) * q * 0.9];
    bk.rod('matte', [0xd9bf72, 0xc4a552, 0xe8d596][i % 3], p, [p[0] + (straw() - 0.5) * 0.2, p[1] + (straw() - 0.3) * 0.08, p[2] + (straw() - 0.5) * 0.2], 0.0022, 3);
  }
  const crated = bk.build();
  crated.position.set(0.25, y + 0.03, 23.35);
  crated.rotation.y = Math.PI - 0.35;
  group.add(crated);
  const gold = pkit();
  gold.in(0, 0.2, 0, 0, 0, 0, () => bust(gold), 1.0);
  const man = gold.build();
  crated.add(man);

  // The golf bag, fallen over, its clubs half out
  const gk = new LabKit();
  gk.turn('satin', 0x14233f, [[0, 0], [0.13, 0], [0.135, 0.05], [0.12, 0.4], [0.135, 0.86], [0.14, 0.9], [0.125, 0.9], [0.115, 0.6], [0, 0.6]], 0, 0, 0, 26);
  for (const yy of [0.06, 0.5, 0.84]) gk.ring('satin', 0xd4af37, 0.136, 0.008, 0, yy, 0, HP, 0, 0, 28, 6);
  gk.box('satin', 0x1b2f55, 0.17, 0.32, 0.09, 0, 0.28, -0.13, 0, 0, 0, 0.03);
  gk.hose('satin', 0x0f1a30, [[0.13, 0.2, 0], [0.24, 0.35, 0], [0.24, 0.6, 0], [0.13, 0.78, 0]], 0.018, 18, 6);
  const bag = gk.build();
  const ck = new LabKit();
  for (let i = 0; i < 8; i++) {
    const a = i * 0.785;
    const q = 0.07;
    const len = 1.08 + (i % 3) * 0.05;
    const px = Math.cos(a) * q;
    const pz = Math.sin(a) * q;
    ck.rod('metal', 0xc6ccd1, [px, 0.45, pz], [px * 1.35, len, pz * 1.35], 0.0055, 8);
    if (i % 3 === 0) {
      ck.ball('satin', [0x8c1d1d, 0x1c1d20, 0x1d3a6b][i / 3], 0.055, px * 1.5, len + 0.02, pz * 1.35, 1.2, 0.75, 0.95, 16);
      ck.ball('matte', 0xf2efe4, 0.018, px * 1.5, len + 0.07, pz * 1.35, 1, 1, 1, 8);
    } else ck.box('metal', 0xaab1b7, 0.075, 0.05, 0.012, px * 1.35 + 0.03, len + 0.01, pz * 1.35, 0, a, 0.5, 0.004);
  }
  const clubs = ck.build();
  const golf = new THREE.Group();
  golf.add(bag, clubs);
  golf.position.set(0.12, y + 0.16, 25.9);
  golf.rotation.set(HP - 0.03, 2.2, 0, 'YXZ');
  group.add(golf);

  // Loose: a hard hat, a can, a thermos rolling about
  const loose = (fn: (q: LabKit) => void, x: number, zz: number, ry: number): THREE.Group => {
    const q = new LabKit();
    fn(q);
    const g = q.build();
    g.position.set(x, y + 0.03, zz);
    g.rotation.y = ry;
    group.add(g);
    return g;
  };
  const slide = [
    loose((q) => {
      q.cyl('metal', 0xa9212c, 0.033, 0.033, 0.12, 0, 0.033, 0, 0, 0, HP, 18);
      for (const s of [-1, 1]) q.cyl('metal', 0xc8cdd2, 0.029, 0.033, 0.008, s * 0.063, 0.033, 0, 0, 0, HP, 18);
    }, 0.3, 26.9, 0.4),
    loose((q) => {
      q.add('satin', 0xe2b21c, new THREE.SphereGeometry(0.13, 24, 12, 0, 6.29, 0, HP), 0, 0.012, 0, 0, 0, 0, 1, 0.95, 1.15);
      q.cyl('satin', 0xcfa117, 0.155, 0.16, 0.012, 0, 0.012, -0.012, 0, 0, 0, 26);
    }, 0.55, 24.9, 1.2)
  ];

  // Stencils, on the crates' sides that face the middle, and the aisle ends
  const mark = (m: THREE.Material, w: number, h: number, x: number, yy: number, zz: number, ry: number): void => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.position.set(x, yy, zz);
    p.rotation.y = ry;
    group.add(p);
  };
  const cc = stencil(['CALAMITY COMPANY', 'THIS WAY UP']);
  const frag = stencil(['PROPERTY OF THE BOSS', 'DO NOT DROP'], 'rgba(110,18,12,0.85)');
  mark(cc, 0.86, 0.43, 0.738, y + 0.52, 23.48, -HP + 0.03);
  mark(cc, 0.76, 0.38, 0.88, y + 0.45, 24.77, -HP - 0.04);
  mark(frag, 0.62, 0.31, 0.962, y + 1.2, 23.41, -HP + 0.09);

  bakeGlow(group, glows);

  // ------------------------------------------------------------ the lamp on its flex
  const lk = new LabKit();
  lk.hose('matte', 0x111214, [[0, 0, 0], [0.006, -0.2, 0], [0, -0.42, 0]], 0.007, 10, 5);
  lk.cyl('satin', 0x1b1c1e, 0.03, 0.036, 0.09, 0, -0.46, 0, 0, 0, 0, 14);
  lk.ball('glow', 0xffe0a0, 0.034, 0, -0.545, 0, 1, 1.25, 1, 14);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047;
    lk.hose('metal', 0xb8902c, [[Math.cos(a) * 0.036, -0.5, Math.sin(a) * 0.036], [Math.cos(a) * 0.058, -0.545, Math.sin(a) * 0.058], [Math.cos(a) * 0.04, -0.61, Math.sin(a) * 0.04], [0, -0.63, 0]], 0.0025, 10, 4);
  }
  lk.ring('metal', 0xb8902c, 0.058, 0.0025, 0, -0.545, 0, HP, 0, 0, 20, 4);
  const lamp = lk.build();
  lamp.position.set(0.35, top - 0.02, 26.3);
  const light = new THREE.PointLight(0xffb765, 4.2, 6.5, 1.5);
  light.position.set(0, -0.56, 0);
  lamp.add(light);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowDot(), color: 0xffb765, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.position.set(0, -0.55, 0);
  halo.scale.setScalar(0.62);
  lamp.add(halo);
  group.add(lamp);

  // ------------------------------------------------------------ the daylight down the hatch
  const beam = new THREE.CylinderGeometry(0.42, 0.82, 2.25, 4, 1, true);
  beam.rotateY(Math.PI / 4);
  const shaft = new THREE.Mesh(
    beam,
    new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 } },
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uK; varying vec2 vU; void main(){ float e = sin(fract(vU.x * 4.0) * 3.1416); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * uK * pow(vU.y, 1.5) * (0.1 + 0.2 * e), 1.0); }',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide
    })
  );
  shaft.position.set(1.2, y + 1.18, 28.2);
  group.add(shaft);

  // ------------------------------------------------------------ the lid
  const pk = pkit();
  pk.box('satin', 0xb9bfc4, 0.8, 0.8, 0.03, 0, 0.4, 0, 0, 0, 0, 0.012);
  pk.box('satin', 0x3f454b, 0.68, 0.68, 0.012, 0, 0.4, -0.018, 0, 0, 0, 0.006);
  for (const s of [-1, 1]) pk.box('satin', 0xb9bfc4, 0.05, 0.66, 0.02, s * 0.17, 0.4, -0.028, 0, 0, 0, 0.005);
  for (let i = 0; i < 10; i++) pk.box('satin', i % 2 ? 0x15171b : 0xe2b21c, 0.078, 0.036, 0.003, -0.351 + i * 0.078, 0.775, -0.0165, 0, 0, 0, 0);
  pk.hose('metal', 0xb9bfc4, [[-0.07, 0.62, -0.03], [-0.07, 0.62, -0.075], [0.07, 0.62, -0.075], [0.07, 0.62, -0.03]], 0.009, 18, 7);
  const lid = pk.build();
  bakeGlow(lid, [{ p: new THREE.Vector3(0, 0.6, -1.2), c: new THREE.Color(0xfff0d8).multiplyScalar(0.6), r: 4 } as GlowLamp]);
  lid.rotation.order = 'YXZ';
  lid.position.set(1.2, 0.012, 28.645);
  const setLid = (q: number): void => {
    // Stood open it leans back a little; shut, it's flat over the hole
    lid.rotation.x = 0.3 - (1 - q) * (HP + 0.3);
    (shaft.material as THREE.ShaderMaterial).uniforms.uK.value = q;
  };
  setLid(1);
  return { group, lid, lamp, light, setLid, slide, clubs, shaft };
}

let dot: THREE.CanvasTexture | null = null;
function glowDot(): THREE.CanvasTexture {
  if (dot) return dot;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  q.addColorStop(0, 'rgba(255,255,255,1)');
  q.addColorStop(0.25, 'rgba(255,255,255,0.35)');
  q.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = q;
  g.fillRect(0, 0, 64, 64);
  return (dot = new THREE.CanvasTexture(c));
}
