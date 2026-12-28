import * as THREE from 'three';
import { bake, noise, type Baked, type Part } from './kit';
import { EYE, EYES, headParts, strands, type Face } from './head';
import { bodyParts, openNeck } from './body';

export const FACES: Record<'enemy' | 'coworker', Face> = {
  enemy: { skin: 0xb98562, hair: 0x2a1c14, jaw: 1.06, chin: 1.12, nose: 1, noseLong: 1.04, brow: 1.18, lips: 0.85, cheek: 1, stubble: 0.75, open: 0.82, smile: -0.25, cut: 'swept', iris: 0x5a4630 },
  coworker: { skin: 0x6e4a36, hair: 0x15100e, jaw: 0.97, chin: 0.95, nose: 1.18, noseLong: 0.98, brow: 0.9, lips: 1.25, cheek: 1.06, stubble: 0.3, open: 0.9, smile: 0.6, cut: 'curls', iris: 0x3a2214 }
};

function tile(size: number, draw: (x: number, y: number) => number): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const v = Math.max(0, Math.min(255, draw(x, y) * 255)); d.set([v, v, v, 255], (y * size + x) * 4); }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function painted(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const stripes = (): THREE.Texture => painted(128, 128, (g) => {
  g.fillStyle = '#4b1d58';
  g.fillRect(0, 0, 128, 128);
  g.lineWidth = 13;
  g.strokeStyle = '#b49ab0';
  for (let k = -2; k < 4; k++) { g.beginPath(); g.moveTo(k * 128 - 20, -20); g.lineTo(k * 128 + 148, 148); g.stroke(); }
  g.lineWidth = 3;
  g.strokeStyle = '#d8b25a';
  for (let k = -2; k < 4; k++) { g.beginPath(); g.moveTo(k * 128 + 6, -20); g.lineTo(k * 128 + 174, 148); g.stroke(); }
});
const passPicture = (): THREE.Texture => painted(256, 384, (g) => {
  g.fillStyle = '#f1f1ed'; g.fillRect(0, 0, 256, 384);
  g.fillStyle = '#b3261c'; g.fillRect(0, 0, 256, 74);
  g.fillStyle = '#fff'; g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.fillText('STAFF', 128, 50);
  g.fillStyle = '#a9bccb'; g.fillRect(62, 92, 132, 150);
  g.save(); g.beginPath(); g.rect(62, 92, 132, 150); g.clip();
  g.fillStyle = '#3a5270'; g.beginPath(); g.ellipse(128, 252, 62, 48, 0, 0, 7); g.fill();
  g.fillStyle = '#6e4a36'; g.fillRect(114, 186, 28, 26); g.beginPath(); g.ellipse(128, 162, 28, 36, 0, 0, 7); g.fill();
  g.fillStyle = '#15100e'; g.beginPath(); g.ellipse(128, 137, 32, 21, 0, 0, 7); g.fill(); g.restore();
  g.fillStyle = '#222'; g.font = 'bold 26px Arial'; g.fillText('COWORKER', 128, 276);
  g.fillStyle = '#666'; g.font = '18px Arial'; g.fillText('CUSTOMER CARE', 128, 302);
  g.fillStyle = '#1b1b1d'; for (let x = 40; x < 216; x += 7) g.fillRect(x, 324, 2 + ((x * 13) % 4), 38);
});

let mats: Record<string, THREE.Material> | null = null;
export function materials(): Record<string, THREE.Material> {
  if (mats) return mats;
  let s = 5;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  // Pores: a lattice of little pits, none quite where the last one says
  const N = 256;
  const pit = new Float32Array(N * N).fill(1);
  for (let k = 0; k < 2600; k++) {
    const cx = r() * N, cy = r() * N, w = 0.9 + r() * 1.3, g = 0.35 + r() * 0.5;
    for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const at = ((Math.round(cy + j) + N) % N) * N + ((Math.round(cx + i) + N) % N); pit[at] -= g * Math.exp(-(i * i + j * j) / (w * w)); }
  }
  const pores = tile(N, (x, y) => 0.5 + 0.4 * Math.max(-1, pit[y * N + x]) * 0.9);
  const twill = tile(64, (x, y) => 0.5 + 0.28 * Math.sin(((x + y) / 64) * Math.PI * 16) + 0.12 * Math.sin((x / 64) * Math.PI * 32) + 0.08 * (r() - 0.5));
  const weave = tile(64, (x, y) => 0.5 + 0.25 * Math.sin((x / 64) * Math.PI * 24) * (Math.floor(y / 5.33) % 2 ? 1 : -1) + 0.2 * Math.sin((y / 64) * Math.PI * 24) + 0.06 * (r() - 0.5));
  const grain = tile(N, (x, y) => 0.55 + 0.3 * noise(x / 7, y / 7, 0) + 0.25 * noise(x / 3, y / 3, 4));
  const streak = new Float32Array(N).map(() => r());
  const locks = tile(N, (x) => 0.5 + 0.2 * streak[x] + 0.3 * streak[(x >> 2) % 64]);
  const std = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  mats = {
    skin: std({ roughness: 0.52, bumpMap: pores, bumpScale: 0.55 }),
    hair: std({ roughness: 0.5, bumpMap: locks, bumpScale: 0.7 }),
    suit: std({ roughness: 0.82, bumpMap: twill, bumpScale: 0.3 }),
    cotton: std({ roughness: 0.86, bumpMap: weave, bumpScale: 0.22 }),
    silk: std({ roughness: 0.42, map: stripes(), bumpMap: twill, bumpScale: 0.2 }),
    pass: new THREE.MeshStandardMaterial({ map: passPicture(), roughness: 0.25 }),
    leather: std({ roughness: 0.4, bumpMap: grain, bumpScale: 0.6 }),
    shoe: std({ roughness: 0.3, bumpMap: grain, bumpScale: 0.12 }),
    shine: std({ roughness: 0.16 }),
    metal: std({ roughness: 0.28, metalness: 0.9 }),
    lens: std({ roughness: 0.06, metalness: 0.35 }),
    strand: new THREE.MeshStandardMaterial({ color: 0x0d0908, roughness: 1, side: THREE.DoubleSide })
  };
  return mats;
}

const EMPTY = new Map<string, Baked>();
export function geometry(b: Baked): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(b.nor, 3));
  if (b.col.length) g.setAttribute('color', new THREE.BufferAttribute(b.col, 3));
  if (b.uv.length) g.setAttribute('uv', new THREE.BufferAttribute(b.uv, 2));
  g.setIndex(new THREE.BufferAttribute(b.idx, 1));
  return g;
}

/** The balls of his eyes: white with a little red to it, the iris under its clear bulge. */
export function eyes(F: Face): Baked {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], idx: number[] = [];
  const iris = new THREE.Color(F.iris), white = new THREE.Color(0xd9d2c8), c = new THREE.Color();
  for (const sd of [-1, 1]) {
    const at = pos.length / 3;
    const R = 18, S = 26;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) {
      const th = (i / R) ** 1.25 * 1.75, ph = (j / S) * Math.PI * 2;
      const n = new THREE.Vector3(Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th));
      const rr = EYE.r + 0.0007 * Math.exp(-((th / 0.42) ** 4));
      pos.push(sd * EYE.x + n.x * rr, EYES.y + EYE.y + n.y * rr, EYES.z + EYE.z + n.z * rr);
      nor.push(n.x, n.y, n.z);
      if (th < 0.175) c.setHex(0x050404);
      else if (th < 0.46) c.copy(iris).multiplyScalar((0.7 + 0.6 * Math.abs(Math.sin(ph * 11 + Math.sin(ph * 5)))) * (th > 0.4 ? 0.4 : 1) * (0.75 + 0.7 * Math.max(0, -Math.sin(ph))));
      else c.copy(white).lerp(new THREE.Color(0xb0604c), Math.min(0.5, Math.max(0, (th - 0.75) * 0.9)));
      // (the upper lid's shadow on it)
      c.multiplyScalar(1 - 0.62 * Math.max(0, Math.min(1, (n.y * rr - 0.0008) / 0.0058)));
      col.push(c.r, c.g, c.b);
      if (i < R && j < S) { const a = at + i * (S + 1) + j; idx.push(a, a + S + 1, a + 1, a + 1, a + S + 1, a + S + 2); }
    }
  }
  return { name: 'eyes', mat: 'shine', pos: Float32Array.from(pos), nor: Float32Array.from(nor), col: Float32Array.from(col), uv: new Float32Array(0), idx: Uint32Array.from(idx) };
}

/** Every part of him, sculpted. `only`: just these. */
export function sculptPerson(who: 'enemy' | 'coworker', only?: string[]): Baked[] {
  const F = FACES[who];
  const parts: Part[] = [...headParts(F, who === 'coworker' ? openNeck() : undefined), ...bodyParts(who, F)];
  const want = parts.filter((p) => !only || only.includes(p.name));
  const inBox = (p: Part, x: number, y: number, z: number): boolean => { const q = p.mirror ? Math.abs(x) : x, b = p.box, k = 0.07; return q > b[0] - k && q < b[3] + k && y > b[1] - k && y < b[4] + k && z > b[2] - k && z < b[5] + k; };
  const all = (x: number, y: number, z: number): number => { let d = 1; for (const p of parts) if (inBox(p, x, y, z)) d = Math.min(d, p.f(p.mirror ? Math.abs(x) : x, y, z)); return d; };
  const out = want.map((p) => bake(p, all));
  if (!only || only.includes('eyes')) out.push(eyes(F));
  if (who === 'coworker' && !only) {
    // The picture on his pass
    const z = (y: number): number => 0.129 + (1.13 - y) * 0.03 + 0.0017, w = 0.0275, a = 1.0935, b = 1.1765;
    out.push({ name: 'print', mat: 'pass', pos: Float32Array.from([-w, a, z(a), w, a, z(a), w, b, z(b), -w, b, z(b)]), nor: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), col: new Float32Array(0), uv: Float32Array.from([0, 0, 1, 0, 1, 1, 0, 1]), idx: Uint32Array.from([0, 1, 2, 0, 2, 3]) });
  }
  if (!only || only.includes('strands')) { const h = strands(F); out.push({ name: 'strands', mat: 'strand', pos: Float32Array.from(h.pos), nor: Float32Array.from(h.nor), col: new Float32Array(0), uv: new Float32Array(0), idx: Uint32Array.from(h.idx) }); }
  return out;
}

export function person(who: 'enemy' | 'coworker', only?: string[]): THREE.Group {
  const g = new THREE.Group();
  const m = materials();
  for (const b of sculptPerson(who, only)) { const o = new THREE.Mesh(geometry(b), m[b.mat]); o.name = b.name; g.add(o); }
  void EMPTY;
  return g;
}
