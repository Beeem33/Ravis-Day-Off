import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Kit } from './WorkstationProps';

/**
 * Everything about the staff car park that isn't the car park: what's worn
 * and written on its tarmac, what stands round its edges, what the raid did
 * to the building, and the street over the road. Kept off the lane, the
 * cars' ways out and the General's ground; what's solid is only at the edges.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** What the builder lends it. */
export interface Yard {
  group: THREE.Group;
  /** A prop folded into the merged dressing; its meshes stop bullets. */
  put(o: THREE.Object3D, x: number, z: number, yaw?: number, y?: number): THREE.Object3D;
  /** A box to walk into. */
  blk(x: number, z: number, w: number, d: number, h: number, y?: number): unknown;
  shade: (nx: number, ny: number, nz: number) => number;
  mats: { galv: THREE.Material; dark: THREE.Material; kerb: THREE.Material; apron: THREE.Material; asphalt: THREE.Material; yellow: THREE.Material };
  /** Bays: the rows' x and the bays' z. */
  rows: number[];
  bays: number[];
  pairs: [number, number][];
  lampsX: number[];
  sills: { sill: number; head: number; storey: number; floors: number; windows: [number, number][] };
}

function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Quads gathered into one geometry, each with its own part of a picture. */
class Quads {
  private pos: number[] = [];
  private nor: number[] = [];
  private uv: number[] = [];
  private idx: number[] = [];
  /** Corners round it, from the picture's bottom left. */
  add(p: THREE.Vector3[], n: THREE.Vector3, cell: Cell, atlas: number): void {
    const b = this.pos.length / 3;
    const [u, v, w, h] = cell;
    const uv = [[u, v + h], [u + w, v + h], [u + w, v], [u, v]];
    p.forEach((q, i) => {
      this.pos.push(q.x, q.y, q.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push(uv[i][0] / atlas, 1 - uv[i][1] / atlas);
    });
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}
type Cell = readonly [number, number, number, number];

// ---------------------------------------------------------------- on the tarmac

const A = 1024;
const CELL = {
  manhole: [0, 0, 128, 128],
  grate: [128, 0, 128, 64],
  papers: [128, 64, 128, 64],
  speed: [256, 0, 128, 256],
  disabled: [384, 0, 128, 128],
  patchA: [512, 0, 192, 128],
  patchB: [704, 0, 128, 128],
  slow: [832, 0, 192, 128],
  tarA: [0, 128, 256, 128],
  tarB: [512, 128, 256, 128],
  crack: [768, 128, 256, 256],
  leaves: [384, 128, 128, 128],
  skid: [0, 256, 256, 64],
  glassBits: [256, 256, 128, 128],
  numbers: [0, 512, 1024, 512]
} as const satisfies Record<string, Cell>;

function groundAtlas(): HTMLCanvasElement {
  const r = lcg(5150);
  return canvas(A, A, (g) => {
    const at = (c: Cell, f: (w: number, h: number) => void): void => {
      g.save();
      g.beginPath();
      g.rect(c[0] + 1, c[1] + 1, c[2] - 2, c[3] - 2);
      g.clip();
      g.translate(c[0], c[1]);
      f(c[2], c[3]);
      g.restore();
    };
    /** Paint that's been driven over: bits of it gone. */
    const wear = (w: number, h: number, n: number): void => {
      g.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < n; i++) {
        g.globalAlpha = 0.25 + r() * 0.6;
        g.beginPath();
        g.ellipse(r() * w, r() * h, 0.6 + r() * 3.4, 0.5 + r() * 1.6, r() * 3, 0, 7);
        g.fill();
      }
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    };
    at(CELL.manhole, () => {
      g.fillStyle = 'rgba(20,20,20,.55)';
      g.beginPath();
      g.arc(64, 64, 60, 0, 7);
      g.fill();
      g.fillStyle = '#4c4a47';
      g.beginPath();
      g.arc(64, 64, 53, 0, 7);
      g.fill();
      g.strokeStyle = '#2b2a29';
      g.lineWidth = 3;
      for (const q of [47, 30]) {
        g.beginPath();
        g.arc(64, 64, q, 0, 7);
        g.stroke();
      }
      g.fillStyle = '#6b6863';
      for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if (Math.hypot(i - 4, j - 4) * 10 < 28) g.fillRect(64 + (i - 4) * 10 - 3, 64 + (j - 4) * 10 - 3, 6, 6);
      for (let i = 0; i < 16; i++) g.fillRect(64 + Math.cos(i * 0.3927) * 39 - 3, 64 + Math.sin(i * 0.3927) * 39 - 3, 6, 6);
    });
    at(CELL.grate, (w, h) => {
      g.fillStyle = '#5a5855';
      g.fillRect(3, 3, w - 6, h - 6);
      g.fillStyle = '#0c0c0d';
      for (let i = 0; i < 12; i++) g.fillRect(11 + i * 9, 9, 5, h - 18);
    });
    at(CELL.papers, () => {
      for (let i = 0; i < 2; i++) {
        g.fillStyle = i ? '#dfe3ea' : '#f2efe6';
        g.fillRect(6 + i * 64, 4, 44, 56);
        g.fillStyle = 'rgba(40,44,60,.55)';
        for (let k = 0; k < 9; k++) g.fillRect(11 + i * 64, 10 + k * 5.4, 18 + r() * 16, 2);
      }
    });
    at(CELL.speed, (w, h) => {
      // Drawn long, to be read from a car
      g.strokeStyle = '#ddd8cc';
      g.lineWidth = 9;
      g.beginPath();
      g.ellipse(w / 2, h / 2, w / 2 - 8, h / 2 - 10, 0, 0, 7);
      g.stroke();
      g.save();
      g.translate(w / 2, h / 2);
      g.scale(1, 2.3);
      g.fillStyle = '#ddd8cc';
      g.font = 'bold 74px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('5', 0, 4);
      g.restore();
      wear(w, h, 420);
    });
    at(CELL.disabled, (w, h) => {
      g.fillStyle = '#28599c';
      g.fillRect(4, 4, w - 8, h - 8);
      g.strokeStyle = g.fillStyle = '#e9e6dc';
      g.lineWidth = 8;
      g.lineCap = 'round';
      g.beginPath();
      g.arc(58, 26, 8, 0, 7);
      g.fill();
      g.beginPath();
      g.moveTo(58, 42);
      g.lineTo(60, 70);
      g.lineTo(84, 70);
      g.lineTo(94, 96);
      g.moveTo(59, 54);
      g.lineTo(80, 54);
      g.stroke();
      g.beginPath();
      g.arc(58, 80, 25, 0.35, 4.1);
      g.stroke();
      wear(w, h, 260);
    });
    const patch = (w: number, h: number, dark: number): void => {
      // Dug up, filled, and sealed round the edge with tar
      g.fillStyle = `rgba(${dark},${dark},${dark + 3},.36)`;
      g.fillRect(7, 7, w - 14, h - 14);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(120,120,124,.22)' : 'rgba(18,18,20,.26)';
        g.fillRect(8 + r() * (w - 17), 8 + r() * (h - 17), 1.5, 1.5);
      }
      g.strokeStyle = 'rgba(18,18,20,.6)';
      g.lineWidth = 2.4;
      g.beginPath();
      for (let k = 0; k <= 40; k++) {
        const q = k / 10;
        const e = Math.floor(q) % 4;
        const f = q - Math.floor(q);
        const j = (r() - 0.5) * 3;
        const x = e === 0 ? 7 + f * (w - 14) : e === 1 ? w - 7 + j : e === 2 ? w - 7 - f * (w - 14) : 7 + j;
        const y = e === 0 ? 7 + j : e === 1 ? 7 + f * (h - 14) : e === 2 ? h - 7 + j : h - 7 - f * (h - 14);
        if (k) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    };
    at(CELL.patchA, (w, h) => patch(w, h, 44));
    at(CELL.patchB, (w, h) => patch(w, h, 34));
    at(CELL.slow, (w, h) => {
      g.save();
      g.translate(w / 2, h / 2);
      g.scale(1, 1.9);
      g.fillStyle = '#ddd8cc';
      g.font = 'bold 58px Arial, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('SLOW', 0, 3, w - 12);
      g.restore();
      wear(w, h, 420);
    });
    const tar = (w: number, h: number): void => {
      g.lineCap = g.lineJoin = 'round';
      for (let n = 0; n < 2; n++) {
        let x = 8;
        let y = h * (0.3 + 0.4 * n);
        g.strokeStyle = 'rgba(20,20,23,.62)';
        g.lineWidth = 2.4;
        g.beginPath();
        g.moveTo(x, y);
        while (x < w - 12) {
          x += 8 + r() * 12;
          y = Math.min(h - 8, Math.max(8, y + (r() - 0.5) * 22));
          g.lineTo(x, y);
          if (r() < 0.16) {
            g.lineTo(x + 8, y + (r() < 0.5 ? -1 : 1) * (12 + r() * 20));
            g.moveTo(x, y);
          }
        }
        g.stroke();
      }
    };
    at(CELL.tarA, tar);
    at(CELL.tarB, tar);
    at(CELL.crack, () => {
      g.strokeStyle = 'rgba(16,16,18,.8)';
      for (let i = 0; i < 9; i++) {
        let a = (i / 9) * 6.283 + r() * 0.4;
        let x = 128;
        let y = 128;
        g.beginPath();
        g.moveTo(x, y);
        const n = 7 + Math.floor(r() * 7);
        g.lineWidth = 1 + r() * 1.4;
        for (let k = 0; k < n; k++) {
          a += (r() - 0.5) * 0.9;
          x += Math.cos(a) * 10;
          y += Math.sin(a) * 10;
          g.lineTo(x, y);
        }
        g.stroke();
      }
      for (const q of [26, 58]) {
        g.beginPath();
        for (let k = 0; k <= 14; k++) {
          const a = (k / 14) * 6.283;
          const e = q + Math.sin(a * 3.7 + q) * 9;
          g.lineTo(128 + Math.cos(a) * e, 128 + Math.sin(a) * e);
        }
        g.stroke();
      }
    });
    at(CELL.leaves, (w, h) => {
      for (let i = 0; i < 80; i++) {
        g.fillStyle = ['#7d6a2c', '#8f5a24', '#5f6d2e', '#a58a3a'][Math.floor(r() * 4)];
        g.beginPath();
        g.ellipse(8 + r() * (w - 16), 8 + r() * (h - 16), 2.6 + r() * 2.4, 1.3 + r(), r() * 6, 0, 7);
        g.fill();
      }
    });
    at(CELL.skid, (w, h) => {
      for (const y of [14, 48]) {
        const gr = g.createLinearGradient(0, 0, w, 0);
        gr.addColorStop(0, 'rgba(10,10,12,0)');
        gr.addColorStop(0.5, 'rgba(10,10,12,.55)');
        gr.addColorStop(1, 'rgba(10,10,12,.75)');
        g.fillStyle = gr;
        for (let k = 0; k < 4; k++) g.fillRect(0, y - 6 + k * 3.4, w, 2.2);
      }
      void h;
    });
    at(CELL.glassBits, (w, h) => {
      for (let i = 0; i < 150; i++) {
        const q = r() * r() * 58;
        const a = r() * 7;
        g.fillStyle = `rgba(${190 + r() * 60},${215 + r() * 40},${225 + r() * 30},${0.35 + r() * 0.6})`;
        g.save();
        g.translate(w / 2 + Math.cos(a) * q, h / 2 + Math.sin(a) * q);
        g.rotate(r() * 7);
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(1 + r() * 4, 0.5);
        g.lineTo(r() * 2, 1.5 + r() * 2.6);
        g.fill();
        g.restore();
      }
    });
    g.fillStyle = '#ddd8cc';
    g.font = 'bold 26px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // 16 across, 8 down: 1 to 128
    for (let i = 0; i < 128; i++) g.fillText(String(i + 1), (i % 16) * 64 + 32, 512 + Math.floor(i / 16) * 32 + 17);
  });
}

function onTheGround(y: Yard): void {
  const q = new Quads();
  const r = lcg(3391);
  const up = V(0, 1, 0);
  let lift = 0;
  /** Laid flat: `w` along its picture's width, `yaw` turning it. */
  const lay = (cell: Cell, x: number, z: number, w: number, d: number, yaw = 0): void => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const h = 0.013 + (lift++ % 8) * 0.0004;
    const p = (a: number, b: number): THREE.Vector3 => V(x + a * w * c + b * d * s, h, z - a * w * s + b * d * c);
    q.add([p(-0.5, 0.5), p(0.5, 0.5), p(0.5, -0.5), p(-0.5, -0.5)], up, cell, A);
  };
  // The bays' numbers, at their mouths, read from the aisle
  let n = 0;
  for (const z of y.bays) {
    for (const x of y.rows) {
      const west = y.pairs.some(([, w]) => w === x) || x === -80;
      const i = n++ % 128;
      const c: Cell = [(i % 16) * 64, 512 + Math.floor(i / 16) * 32, 64, 32];
      lay(c, x + (west ? -2.05 : 2.05), z, 1.0, 0.5, west ? -Math.PI / 2 : Math.PI / 2);
    }
  }
  for (const [x, z] of [[-12.9, 3.6], [-15.0, 18.0]]) lay(CELL.disabled, x, z, 1.5, 1.5, Math.PI / 2);
  lay(CELL.speed, -92.5, 13.4, 1.5, 3.2, Math.PI / 2);
  lay(CELL.speed, -36, 13.4, 1.5, 3.2, Math.PI / 2);
  lay(CELL.slow, -13.4, 10.6, 2.6, 2.4, Math.PI / 2);
  for (const [x, z] of [[-39.2, 11.9], [-20.6, -9.4], [-58.3, 30.2], [-73.6, -3.2], [-86.4, 21.5], [-108.9, 3.4], [-107.2, 24.3]]) lay(CELL.manhole, x, z, 0.86, 0.86, r() * 3);
  // Gullies along the islands and the footpath's kerb
  for (const x of [-18.2, -35.6, -54.4, -73.4]) for (const z of [8.98, 38.9]) lay(CELL.grate, x, z, 0.62, 0.32);
  for (const z of [-13, -3, 4.4, 20.4, 30.6]) lay(CELL.grate, -4.34, z, 0.62, 0.32, Math.PI / 2);
  // Repairs, sealed cracks and tired corners
  for (const [x, z, w, d, a] of [[-22.4, 11.6, 5.4, 2.6, 0], [-56.6, 13.6, 4.2, 2.8, 0], [-38.2, -9.5, 3, 5.2, 0], [-75.0, 26.6, 2.8, 6.4, 0], [-57.6, 31.4, 3.2, 3.6, 0], [-20.4, 27.2, 2.6, 5, 0], [-87.4, 17.2, 5.2, 3, 0], [-92.8, -11.4, 4.6, 3.4, 0]]) lay(r() < 0.5 ? CELL.patchA : CELL.patchB, x, z, w, d, a);
  for (let i = 0; i < 34; i++) lay(r() < 0.5 ? CELL.tarA : CELL.tarB, -97 + ((i * 0.618034) % 1) * 90, -16 + ((i * 0.754878) % 1) * 56, 4.5 + r() * 4.5, 2 + r() * 2, r() * 6.283);
  for (let i = 0; i < 16; i++) lay(CELL.crack, -96 + ((i * 0.618034 + 0.3) % 1) * 88, -15 + ((i * 0.754878 + 0.6) % 1) * 54, 1.6 + r() * 2, 1.6 + r() * 2, r() * 6.283);
  // Somebody left in a hurry
  for (const [x, z, a, l] of [[-44, 12.6, 0.1, 9], [-66, 11.4, -0.06, 11], [-88.2, 20.4, 1.25, 7], [-20.2, 2.4, 1.5, 6]]) lay(CELL.skid, x, z, l, 1.75, a);
  // Leaves blown up against the kerbs and the fences
  for (let i = 0; i < 44; i++) {
    const edge = i % 4;
    const x = edge < 2 ? -97 + r() * 90 : edge === 2 ? -99.2 + r() * 0.6 : -4.6 - r() * 0.5;
    const z = edge === 0 ? -17.3 + r() * 0.8 : edge === 1 ? 41.2 - r() * 0.8 : edge === 2 ? 20 + r() * 20 : -16 + r() * 56;
    lay(CELL.leaves, x, z, 1.2 + r() * 1.4, 0.8 + r() * 0.8, r() * 6.283);
  }
  // What came down out of the windows in the raid
  for (const [x, z, s] of [[-3.0, 17.6, 2.4], [-5.3, 5.6, 2], [-4.9, 19.8, 2.8], [-6.2, 7.2, 1.6]]) lay(CELL.glassBits, x, z, s, s, r() * 6);
  const P = CELL.papers;
  for (let i = 0; i < 70; i++) {
    const far = Math.pow(r(), 1.7);
    const k = i % 2;
    lay([P[0] + k * 64, P[1], 56, 64], -4.6 - far * 46, 1 + r() * 21 - far * 4, 0.25, 0.31, r() * 6.283);
  }
  const m = new THREE.Mesh(q.build(), new THREE.MeshLambertMaterial({ map: texture(groundAtlas()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  m.userData.flat = true;
  m.frustumCulled = false;
  y.group.add(m);
}

// ---------------------------------------------------------------- the building

/** What the raid left on the front of it: rooms still lit, panes gone, soot up the wall over them, and years of rain. */
function onTheBuilding(y: Yard): void {
  const S = y.sills;
  const r = lcg(977);
  const lit = new Quads();
  const marks = new Quads();
  const L: Record<string, Cell> = { warm: [0, 0, 128, 128], cool: [128, 0, 128, 128], man: [0, 128, 128, 128], hole: [128, 128, 128, 128] };
  const M: Record<string, Cell> = { soot: [0, 0, 256, 256], run: [256, 0, 128, 256], foot: [0, 256, 512, 256] };
  const face = V(-1, 0, 0);
  const on = (q: Quads, cell: Cell, x: number, z0: number, z1: number, y0: number, y1: number, atlas: number): void =>
    q.add([V(x, y0, z0), V(x, y0, z1), V(x, y1, z1), V(x, y1, z0)], face, cell, atlas);
  const blown = new Set(['2-1-2', '2-1-3', '4-0-1', '6-1-0', '6-1-1', '5-0-3']);
  for (let f = 0; f < S.floors; f++) {
    S.windows.forEach(([a, b], w) => {
      const n = Math.round((b - a) / 1.6);
      const p = (b - a) / n;
      for (let i = 0; i < n; i++) {
        const z0 = a + p * i;
        const y0 = f * S.storey + S.sill;
        const y1 = f * S.storey + S.head;
        if (blown.has(`${f}-${w}-${i}`)) {
          on(lit, L.hole, 0.132, z0 + 0.03, z0 + p - 0.03, y0 + 0.02, y1 - 0.02, 256);
          on(marks, M.soot, -0.014, z0 - 0.7, z0 + p + 0.7, y1 - 0.25, y1 + 3.1, 512);
        } else if (r() < 0.17) on(lit, r() < 0.25 ? L.man : r() < 0.6 ? L.warm : L.cool, 0.146, z0, z0 + p, y0, y1, 256);
        if (r() < 0.3) on(marks, M.run, -0.013, z0 + 0.1, z0 + 0.7 + r() * 0.5, y0 - 0.9 - r() * 1.1, y0 - 0.05, 512);
      }
    });
  }
  for (let z = -7.5; z < 33; z += 8.1) on(marks, M.foot, -0.045, z, Math.min(33.5, z + 8.1), 0.02, 2.2 + r(), 512);
  const inside = canvas(256, 256, (g) => {
    const room = (x: number, yy: number, top: string, low: string): void => {
      const gr = g.createLinearGradient(0, yy, 0, yy + 128);
      gr.addColorStop(0, top);
      gr.addColorStop(1, low);
      g.fillStyle = gr;
      g.fillRect(x, yy, 128, 128);
      // Its strip lights, seen from below, and the back wall's clutter
      g.fillStyle = 'rgba(255,250,232,.95)';
      g.fillRect(x + 18, yy + 14, 42, 5);
      g.fillRect(x + 72, yy + 22, 34, 4);
      g.fillStyle = 'rgba(60,46,34,.4)';
      g.fillRect(x + 8, yy + 74, 30, 54);
      g.fillRect(x + 84, yy + 90, 40, 38);
    };
    room(0, 0, '#ffdf9c', '#a06a34');
    room(128, 0, '#dfeaf0', '#7d8c94');
    room(0, 128, '#ffd990', '#94602e');
    g.fillStyle = '#1c1511';
    g.beginPath();
    g.arc(66, 190, 9, 0, 7);
    g.fill();
    g.beginPath();
    g.roundRect(50, 201, 32, 60, 9);
    g.fill();
    // Gone: black behind, teeth of glass left in the frame
    g.fillStyle = '#07080a';
    g.fillRect(128, 128, 128, 128);
    g.fillStyle = '#9db4c6';
    for (const [x, yy, dx, dy] of [[128, 128, 1, 0], [128, 256, 1, 0], [128, 128, 0, 1], [256, 128, 0, 1]]) {
      for (let k = 0; k < 8; k++) {
        const t = k * 16;
        const len = 3 + r() * r() * 24;
        g.beginPath();
        g.moveTo(x + dx * t, yy + dy * t);
        g.lineTo(x + dx * (t + 16), yy + dy * (t + 16));
        g.lineTo(x + dx * (t + 8) + (dy ? (x === 128 ? len : -len) : 0), yy + dy * (t + 8) + (dx ? (yy === 128 ? len : -len) : 0));
        g.fill();
      }
    }
  });
  const dirt = canvas(512, 512, (g) => {
    for (let i = 0; i < 150; i++) {
      const t = i / 150;
      const x = 128 + (r() - 0.5) * (120 + t * 60);
      const yy = 246 - t * 200 + (r() - 0.5) * 30;
      const q = 14 + r() * 30;
      const gr = g.createRadialGradient(x, yy, 0, x, yy, q);
      gr.addColorStop(0, `rgba(8,8,9,${0.2 * (1 - t * 0.75)})`);
      gr.addColorStop(1, 'rgba(8,8,9,0)');
      g.fillStyle = gr;
      g.fillRect(Math.max(0, x - q), Math.max(0, yy - q), Math.min(q * 2, 255 - Math.max(0, x - q)), Math.min(q * 2, 255 - Math.max(0, yy - q)));
    }
    for (let i = 0; i < 26; i++) {
      const x = 262 + r() * 112;
      const len = 60 + r() * 180;
      const gr = g.createLinearGradient(0, 0, 0, len);
      gr.addColorStop(0, `rgba(20,20,20,${0.12 + r() * 0.2})`);
      gr.addColorStop(1, 'rgba(20,20,20,0)');
      g.fillStyle = gr;
      g.fillRect(x, 0, 2 + r() * 6, len);
    }
    for (let i = 0; i < 90; i++) {
      const x = r() * 512;
      const h = 40 + r() * r() * 200;
      const gr = g.createLinearGradient(0, 512 - h, 0, 512);
      gr.addColorStop(0, 'rgba(24,24,20,0)');
      gr.addColorStop(1, `rgba(24,24,20,${0.1 + r() * 0.2})`);
      g.fillStyle = gr;
      g.fillRect(x, 512 - h, 10 + r() * 50, h);
    }
  });
  const rooms = new THREE.Mesh(lit.build(), new THREE.MeshBasicMaterial({ map: texture(inside) }));
  const grime = new THREE.Mesh(marks.build(), new THREE.MeshLambertMaterial({ map: texture(dirt), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  for (const m of [rooms, grime]) {
    m.userData.flat = true;
    y.group.add(m);
  }
}

// ---------------------------------------------------------------- round the edges

function roundTheEdges(y: Yard, crown: (seed: number) => THREE.BufferGeometry, leaf: THREE.Material): void {
  const m = y.mats;
  const L = (c: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color: c });
  const green = L(0x2f5a42);
  const wood = L(0x9a7448);
  const orange = L(0xe0561c);
  const white = L(0xe6e4dc);
  const rubber = L(0x1a1b1d);
  const card = L(0xa58358);
  const cabinet = L(0x5e7360);

  // ---- The bins, against the fence north of the building
  for (const [z, open] of [[-10.3, 0], [-12.7, 1]] as const) {
    const k = new Kit();
    k.box(1.1, 0.95, 1.9, green, 0, 0.67, 0);
    k.box(1.24, 0.07, 2.02, green, 0, 1.12, 0);
    for (let i = -3; i <= 3; i++) k.box(0.04, 0.86, 0.06, green, -0.565, 0.66, i * 0.28);
    for (const s of [-1, 1]) k.box(0.1, 0.12, 0.34, m.galv, 0, 0.8, s * 1.0);
    for (const a of [-1, 1]) for (const b of [-1, 1]) k.cyl(0.1, 0.1, 0.06, rubber, a * 0.42, 0.1, b * 0.78, 0, 0, Math.PI / 2, 14);
    if (open) {
      k.box(1.2, 0.04, 0.98, rubber, 0.52, 1.62, -0.49, 0, 0, 1.25);
      for (const [x, yy, zz, c] of [[-0.1, 1.24, -0.5, rubber], [0.18, 1.2, -0.2, rubber], [-0.22, 1.2, -0.12, card]] as const) k.round(0.5, 0.36, 0.5, 0.14, c, x, yy, zz, 0.2, x * 3, 0.15);
      k.box(1.2, 0.04, 0.98, rubber, 0, 1.18, 0.5, 0, 0, -0.03);
    } else k.box(1.2, 0.04, 1.98, rubber, 0, 1.18, 0, 0, 0, -0.03);
    y.put(k.build(), -0.95, z);
    y.blk(-0.95, z, 1.25, 2.02, 1.2);
  }
  // Pallets and flattened boxes beside them
  {
    const k = new Kit();
    for (let p = 0; p < 4; p++) {
      const h = p * 0.145;
      for (let i = 0; i < 7; i++) k.box(0.1, 0.022, 1.2, wood, -0.51 + i * 0.17, h + 0.132, p * 0.012);
      for (let i = 0; i < 3; i++) k.box(1.14, 0.09, 0.09, wood, 0, h + 0.075, -0.54 + i * 0.54);
      for (let i = 0; i < 4; i++) k.box(0.1, 0.02, 1.2, wood, -0.51 + i * 0.34, h + 0.018, 0);
    }
    for (let i = 0; i < 5; i++) k.box(0.9, 0.03, 0.7, card, 0.02 * i, 0.6 + i * 0.03, 0.02 * (i % 2), 0, i * 0.16, 0);
    y.put(k.build(), -0.95, -15.2);
    y.blk(-0.95, -15.2, 1.2, 1.3, 0.75);
  }
  // ---- The substation, south of it
  {
    const k = new Kit();
    k.box(1.3, 0.12, 2.5, m.kerb, 0, 0.06, 0);
    k.box(1.1, 1.65, 2.3, cabinet, 0, 0.94, 0);
    k.box(1.22, 0.07, 2.42, cabinet, 0, 1.8, 0);
    for (const s of [-1, 1]) {
      k.box(0.02, 1.45, 1.06, cabinet, -0.56, 0.94, s * 0.56);
      k.box(0.03, 0.14, 0.03, m.dark, -0.575, 0.98, s * 0.1);
      for (let i = 0; i < 6; i++) k.box(0.012, 0.02, 0.6, m.dark, -0.572, 1.32 + i * 0.045, s * 0.56);
      k.add(new THREE.CylinderGeometry(0.17, 0.17, 0.008, 3), m.yellow, -0.575, 0.72, s * 0.56, 0, Math.PI, Math.PI / 2);
    }
    y.put(k.build(), -0.85, 37.6);
    y.blk(-0.85, 37.6, 1.3, 2.5, 1.82);
  }
  // ---- Planters under the ground-floor windows
  const leafy: THREE.Matrix4[] = [];
  for (const z of [4.4, 18.6, 21.4]) {
    const k = new Kit();
    k.box(0.72, 0.5, 1.7, m.kerb, 0, 0.25, 0);
    k.box(0.8, 0.07, 1.78, m.kerb, 0, 0.5, 0);
    k.box(0.6, 0.02, 1.58, m.dark, 0, 0.535, 0);
    y.put(k.build(), -0.62, z);
    y.blk(-0.62, z, 0.8, 1.78, 0.54);
    for (const o of [-0.5, 0.02, 0.52]) leafy.push(new THREE.Matrix4().makeScale(0.95, 1.15, 0.95).setPosition(-0.62, 0.5, z + o));
  }
  // ---- Roadworks nobody's coming back to: a hole in the north aisle's end, coned off
  {
    const k = new Kit();
    const cone = (x: number, z: number, fallen = 0): void => {
      const tip = fallen ? Math.PI / 2 - 0.12 : 0;
      const h = fallen ? 0.15 : 0;
      k.box(0.36, 0.035, 0.36, rubber, x, h + 0.018, z, tip);
      k.cyl(0.028, 0.135, 0.68, orange, x, h ? 0.16 : 0.37, h ? z + 0.36 : z, tip, 0, 0, 16);
      k.cyl(0.062, 0.09, 0.15, white, x, h ? 0.166 : 0.43, h ? z + 0.42 : z, tip, 0, 0, 16);
    };
    for (const [x, z, f] of [[-40.2, -15.6, 0], [-38.6, -14.9, 0], [-36.9, -14.9, 0], [-35.4, -15.8, 1], [-9.8, 24.6, 0], [-6.4, 22.2, 1], [-6.0, 3.2, 0]]) cone(x, z, f);
    // Its heap of spoil, and the barrier before it
    k.add(new THREE.SphereGeometry(0.9, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), L(0x5a4a38), -36.6, 0, -16.9, 0, 0.6, 0, 1.3, 0.62, 0.8);
    k.box(1.7, 0.03, 1.1, rubber, -39.0, 0.016, -16.6);
    for (const x of [-39.9, -38.1]) {
      k.box(0.06, 1.0, 0.06, m.galv, x, 0.5, -15.95);
      k.box(0.07, 0.05, 0.6, m.galv, x, 0.03, -15.95);
    }
    for (let i = 0; i < 6; i++) k.box(0.333, 0.24, 0.03, i % 2 ? white : orange, -39.83 + i * 0.333, 0.86, -15.95);
    k.cyl(0.055, 0.055, 0.12, orange, -39.9, 1.06, -15.95);
    y.put(k.build(), 0, 0);
    y.blk(-39.0, -15.95, 2.0, 0.3, 1.0);
    y.blk(-36.6, -16.9, 2.0, 1.2, 0.5);
  }
  // ---- Wheel stops where the double rows meet, and at the single rows' heads
  {
    const k = new Kit();
    for (const z of y.bays) {
      for (const [e, w] of y.pairs) for (const s of [-1, 1]) k.round(0.15, 0.1, 1.75, 0.03, m.kerb, (e + w) / 2 + s * 0.24, 0.05, z);
    }
    y.put(k.build(), 0, 0);
  }
  // ---- Trolleys left where they were let go of
  for (const [x, z, a] of [[-6.6, 33.4, 0.5], [-7.3, 34.1, 0.9], [-76.2, -16.6, 2.1]]) {
    const k = new Kit();
    const wire = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, t = 0.006): void => {
      const d = V(bx - ax, by - ay, bz - az);
      const len = d.length();
      const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
      k.cyl(t, t, len, m.galv, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, e.x, e.y, e.z, 5);
    };
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const yy = 0.5 + t * 0.44;
      const w = 0.2 + t * 0.06;
      const f = 0.36 + t * 0.1;
      wire(-w, yy, -f, w, yy, -f);
      wire(-w, yy, 0.38, w, yy, 0.38);
      for (const s of [-1, 1]) wire(s * w, yy, -f, s * w, yy, 0.38, i === 6 ? 0.012 : 0.006);
    }
    for (let i = 0; i <= 8; i++) for (const s of [-1, 1]) wire(s * 0.2, 0.5, -0.36 + i * 0.092, s * 0.26, 0.94, -0.46 + i * 0.105);
    for (let i = 0; i <= 4; i++) wire(-0.2 + i * 0.1, 0.5, -0.36, -0.26 + i * 0.13, 0.94, -0.46);
    for (let i = 0; i <= 4; i++) wire(-0.2 + i * 0.1, 0.5, -0.36, -0.2 + i * 0.1, 0.5, 0.38);
    for (const s of [-1, 1]) {
      wire(s * 0.22, 0.14, -0.42, s * 0.22, 0.2, 0.42, 0.012);
      wire(s * 0.22, 0.2, 0.42, s * 0.24, 1.02, 0.5, 0.012);
      for (const e of [-0.42, 0.42]) k.cyl(0.06, 0.06, 0.03, rubber, s * 0.22, 0.06, e, 0, 0, Math.PI / 2, 12);
    }
    k.cyl(0.016, 0.016, 0.52, orange, 0, 1.03, 0.51, 0, 0, Math.PI / 2, 8);
    y.put(k.build(), x, z, a);
    y.blk(x, z, 0.8, 0.8, 0.95);
  }
  // ---- Barbed wire on arms leaning out along the fences, and cameras on two of the lamps
  {
    const k = new Kit();
    const run = (x0: number, z0: number, x1: number, z1: number, ox: number, oz: number): void => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.ceil(len / 3));
      const alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        k.box(0.03, 0.46, 0.03, m.galv, x0 + (x1 - x0) * t + ox * 0.15, 2.42, z0 + (z1 - z0) * t + oz * 0.15, oz * 0.72, 0, -ox * 0.72);
      }
      for (let s = 0; s < 3; s++) {
        const o = 0.08 + s * 0.11;
        const h = 2.36 + s * 0.115;
        k.box(alongX ? len : 0.012, 0.012, alongX ? 0.012 : len, m.galv, (x0 + x1) / 2 + ox * o, h, (z0 + z1) / 2 + oz * o);
      }
    };
    run(-100, -18, 0, -18, 0, -1);
    run(-100, 42, 0, 42, 0, 1);
    run(-100, -18, -100, 5.6, -1, 0);
    run(-100, 18.4, -100, 42, -1, 0);
    for (const x of [y.lampsX[0], y.lampsX[y.lampsX.length - 1]]) {
      k.box(0.08, 0.2, 0.08, m.galv, x + 0.12, 5.2, 7.7);
      k.round(0.36, 0.12, 0.13, 0.02, white, x + 0.34, 5.16, 7.7, 0, 0, -0.35);
      k.cyl(0.045, 0.045, 0.02, m.dark, x + 0.515, 5.095, 7.7, 0, 0, Math.PI / 2 - 0.35, 12);
    }
    y.put(k.build(), 0, 0);
  }
  // ---- The company's flags on the lane's lamp posts
  {
    const flag = canvas(128, 320, (g) => {
      g.fillStyle = '#1b2740';
      g.fillRect(0, 0, 128, 320);
      g.fillStyle = '#e8792b';
      g.fillRect(0, 262, 128, 58);
      g.beginPath();
      g.arc(64, 56, 34, 0, 7);
      g.fill();
      g.strokeStyle = '#1b2740';
      g.lineWidth = 7;
      g.beginPath();
      g.arc(64, 60, 18, Math.PI, 0);
      g.stroke();
      g.fillStyle = '#f2f0ea';
      g.textAlign = 'center';
      g.font = 'bold 40px Arial, sans-serif';
      g.fillText('DIAL', 64, 146);
      g.font = 'bold 25px Arial, sans-serif';
      g.fillText('CENTRAL', 64, 180);
      g.font = 'bold 15px Arial, sans-serif';
      g.fillText('WE’LL CALL YOU', 64, 297, 116);
    });
    const mat = new THREE.MeshLambertMaterial({ map: texture(flag) });
    const k = new Kit();
    for (const x of y.lampsX) {
      for (const h of [5.02, 3.42]) k.cyl(0.014, 0.014, 0.74, m.galv, x, h, 7.7 + 0.42, Math.PI / 2, 0, 0, 6);
      // One each side, so it's never read backwards
      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.54), mat);
        p.rotation.y = (s * Math.PI) / 2;
        p.position.set(x + s * 0.004, 4.22, 7.7 + 0.45);
        y.group.add(p);
      }
    }
    y.put(k.build(), 0, 0);
  }
  // ---- The gatekeeper's hut, on the verge by the north post (his chair's empty)
  {
    const k = new Kit();
    const glass = L(0x2c3a44);
    k.box(1.5, 0.12, 1.9, m.kerb, 0, 0.06, 0);
    k.box(1.3, 0.95, 1.7, white, 0, 0.6, 0);
    k.box(1.2, 1.0, 1.6, glass, 0, 1.57, 0);
    for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(0.09, 1.05, 0.09, white, a * 0.61, 1.58, b * 0.81);
    k.box(1.34, 0.05, 1.74, white, 0, 1.09, 0);
    k.box(1.85, 0.14, 2.3, m.dark, 0, 2.17, 0);
    k.box(1.32, 0.18, 1.72, orange, 0, 0.72, 0, 0, 0, 0);
    y.put(k.build(), -100.98, 4.15);
  }
  // ---- Weeds: at the foot of the fences, along the kerbs, wherever a wheel never goes
  {
    const r = lcg(6421);
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    for (let i = 0; i < 11; i++) {
      const a = r() * 6.283;
      const d = r() * 0.09;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const h = 0.16 + r() * 0.24;
      const lx = Math.cos(a) * (0.05 + r() * 0.14);
      const lz = Math.sin(a) * (0.05 + r() * 0.14);
      const wx = -Math.sin(a) * 0.012;
      const wz = Math.cos(a) * 0.012;
      pos.push(x - wx, 0, z - wz, x + wx, 0, z + wz, x + lx, h, z + lz);
      for (let v = 0; v < 3; v++) {
        nor.push(0, 1, 0);
        const b = v === 2 ? 1.25 : 0.55;
        col.push(b, b, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const spots: [number, number, number][] = [];
    for (let i = 0; i < 420; i++) spots.push([-99.6 + r() * 95, i % 2 ? -17.86 + r() * 0.2 : 41.86 - r() * 0.2, 0]);
    for (let i = 0; i < 190; i++) {
      const z = -17 + r() * 58;
      if (z > 5 && z < 19) continue;
      spots.push([-99.85 + r() * 0.2, z, 0]);
    }
    for (let i = 0; i < 260; i++) {
      const z = i % 2 ? -200 + r() * 204 : 19.5 + r() * 180;
      spots.push([-101.9 + r() * 1.7, z, 0]);
    }
    for (let i = 0; i < 90; i++) spots.push([-4.12, -17 + r() * 25, 0]);
    for (let i = 0; i < 90; i++) spots.push([-4.12, 15.8 + r() * 26, 0]);
    for (let i = 0; i < 60; i++) spots.push([-0.06, -7 + r() * 16, 0]);
    const im = new THREE.InstancedMesh(g, leaf, spots.length);
    const mtx = new THREE.Matrix4();
    const c = new THREE.Color();
    const qn = new THREE.Quaternion();
    const up = V(0, 1, 0);
    spots.forEach(([x, z], i) => {
      const s = 0.55 + r() * 1.05;
      im.setMatrixAt(i, mtx.compose(V(x, 0, z), qn.setFromAxisAngle(up, r() * 6.283), V(s, s, s)));
      im.setColorAt(i, c.setHSL(0.19 + r() * 0.1, 0.36 + r() * 0.2, 0.17 + r() * 0.12));
    });
    im.userData.flat = true;
    im.frustumCulled = false;
    y.group.add(im);
    const sh = new THREE.InstancedMesh(crown(91), leaf, leafy.length);
    leafy.forEach((mm, i) => {
      sh.setMatrixAt(i, mm);
      sh.setColorAt(i, c.setHSL(0.27 + r() * 0.05, 0.38, 0.14 + r() * 0.05));
    });
    sh.frustumCulled = false;
    y.group.add(sh);
  }
}

// ---------------------------------------------------------------- over the road

/** The parade across the road, the road's furniture, and the town centre standing up out of the haze behind it. */
function overTheRoad(y: Yard): void {
  const r = lcg(1234);
  const T = 2048;
  const strips = 8;
  const H = T / strips;
  // Each building's front is a strip of the picture; its sides and roof take the plain wall at the strip's end
  interface Front { w: number; h: number; d: number; wall: string; draw: (g: CanvasRenderingContext2D, w: number, h: number) => void }
  const brick = (g: CanvasRenderingContext2D, w: number, h: number, mortar: string): void => {
    g.strokeStyle = mortar;
    g.lineWidth = 1;
    for (let yy = 0; yy < h; yy += 5) {
      g.beginPath();
      g.moveTo(0, yy);
      g.lineTo(w, yy);
      g.stroke();
      for (let x = (yy / 5) % 2 ? 0 : 6; x < w; x += 12) g.fillRect(x, yy, 1, 5);
    }
  };
  const sash = (g: CanvasRenderingContext2D, x: number, yy: number, w: number, h: number): void => {
    g.fillStyle = '#e4ded0';
    g.fillRect(x - 3, yy - 3, w + 6, h + 6);
    g.fillStyle = r() < 0.16 ? '#e9b765' : r() < 0.4 ? '#51606c' : '#2f3a44';
    g.fillRect(x, yy, w, h);
    g.fillStyle = 'rgba(210,225,238,.28)';
    g.beginPath();
    g.moveTo(x, yy);
    g.lineTo(x + w * 0.7, yy);
    g.lineTo(x, yy + h * 0.6);
    g.fill();
    g.fillStyle = '#e4ded0';
    g.fillRect(x, yy + h / 2 - 1.5, w, 3);
    g.fillStyle = '#b8b0a0';
    g.fillRect(x - 5, yy + h + 3, w + 10, 5);
  };
  const shop = (g: CanvasRenderingContext2D, x: number, w: number, h: number, sign: string, bg: string, fg: string, shut: boolean): void => {
    const top = h - 92;
    g.fillStyle = bg;
    g.fillRect(x + 4, top, w - 8, 24);
    g.fillStyle = fg;
    g.font = 'bold 18px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(sign, x + w / 2, top + 13, w - 20);
    if (shut) {
      g.fillStyle = '#8b8f92';
      g.fillRect(x + 6, top + 26, w - 12, 66);
      g.fillStyle = 'rgba(30,32,34,.5)';
      for (let k = 0; k < 11; k++) g.fillRect(x + 6, top + 28 + k * 6, w - 12, 2);
      g.strokeStyle = ['#c23b7a', '#2f8f9c', '#d99a1e'][Math.floor(r() * 3)];
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(x + 18, top + 72);
      for (let k = 1; k < 7; k++) g.quadraticCurveTo(x + 14 + k * 13, top + 40 + r() * 14, x + 18 + k * 13, top + 62 + r() * 14);
      g.stroke();
      return;
    }
    g.fillStyle = '#26303a';
    g.fillRect(x + 8, top + 28, w - 44, 54);
    g.fillStyle = 'rgba(255,214,140,.5)';
    g.fillRect(x + 8, top + 28, w - 44, 12);
    for (let k = 0; k < 7; k++) {
      g.fillStyle = ['#c9583a', '#d9b04a', '#6c8f5a', '#7a86a8'][Math.floor(r() * 4)];
      g.fillRect(x + 14 + k * ((w - 60) / 7), top + 58 + r() * 10, 9, 22);
    }
    g.fillStyle = '#1c2228';
    g.fillRect(x + w - 32, top + 28, 24, 64);
    // An awning over it
    for (let k = 0; k * 10 < w - 8; k++) {
      g.fillStyle = k % 2 ? '#efe9da' : bg;
      g.fillRect(x + 4 + k * 10, top + 24, 10, 9);
    }
  };
  const terrace = (wall: string, names: [string, string, string, boolean][], rowsN: number) => (g: CanvasRenderingContext2D, w: number, h: number): void => {
    g.fillStyle = 'rgba(40,20,14,.18)';
    brick(g, w, h, 'rgba(235,215,195,.14)');
    const each = w / names.length;
    const up = h - 100;
    for (let q = 0; q < rowsN; q++) for (let x = each / 4; x < w; x += each / 2) sash(g, x - 15, 16 + (up / rowsN) * q, 30, Math.min(46, up / rowsN - 26));
    names.forEach(([a, b, c, d], i) => shop(g, i * each, each, h, a, b, c, d));
    void wall;
  };
  const shed = (sign: string, bg: string, fg: string, doors: number) => (g: CanvasRenderingContext2D, w: number, h: number): void => {
    g.fillStyle = 'rgba(0,0,0,.09)';
    for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 3, h);
    g.fillStyle = bg;
    g.fillRect(w * 0.06, 22, w * 0.88, 52);
    g.fillStyle = fg;
    g.font = 'bold 40px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(sign, w / 2, 50, w * 0.8);
    for (let i = 0; i < doors; i++) {
      const dw = (w * 0.86) / doors - 18;
      const x = w * 0.07 + i * (dw + 18) + 9;
      const open = r() < 0.4;
      g.fillStyle = open ? '#16181a' : '#c9ccc8';
      g.fillRect(x, h - 122, dw, 122);
      g.fillStyle = 'rgba(20,20,22,.3)';
      for (let k = 0; k < (open ? 3 : 14); k++) g.fillRect(x, h - 120 + k * 9, dw, 2);
      g.fillStyle = '#d6ad2e';
      g.fillRect(x - 5, h - 34, 5, 34);
      g.fillRect(x + dw, h - 34, 5, 34);
    }
  };
  const offices = (g: CanvasRenderingContext2D, w: number, h: number): void => {
    for (let q = 0; q < 4; q++) {
      const yy = 12 + q * (h / 4.1);
      for (let x = 8; x < w - 20; x += 27) {
        g.fillStyle = r() < 0.12 ? '#e6bd72' : ['#3b4b59', '#4b6072', '#32414d'][Math.floor(r() * 3)];
        g.fillRect(x, yy, 23, 38);
        g.fillStyle = 'rgba(220,232,242,.22)';
        g.fillRect(x, yy, 23, 12);
      }
    }
  };
  const fronts: Front[] = [
    { w: 27, h: 10.5, d: 13, wall: '#8d4d3a', draw: terrace('', [['CURRY CORNER', '#7a1c1c', '#f6d678', false], ['PHONE REPAIR', '#1f4f8a', '#ffffff', true], ['LUCKY DRY CLEAN', '#2c6b4a', '#f2f2e6', false], ['BETS', '#1b1b1f', '#e8c33a', false]], 2) },
    { w: 38, h: 8, d: 24, wall: '#b9b3a2', draw: shed('SAFE-ISH SELF STORAGE', '#d8611e', '#fff6e8', 5) },
    { w: 24, h: 13.5, d: 15, wall: '#a99c88', draw: offices },
    { w: 21, h: 10, d: 12, wall: '#9c6a48', draw: terrace('', [['KEBAB PALACE', '#b3201c', '#ffe38a', false], ['VAPE & GO', '#4a2f7a', '#bff25a', true], ['NAILS BY DEE', '#c2578c', '#fff0f6', false]], 2) },
    { w: 30, h: 7, d: 17, wall: '#6d7f8a', draw: shed('TYRES · EXHAUSTS · PRAYERS', '#f2c21c', '#1a1a1a', 4) },
    { w: 22, h: 17, d: 14, wall: '#7c5a4c', draw: terrace('', [['MINI MART 24HR', '#1d7a46', '#ffffff', false], ['LAUNDERETTE', '#2a6a8c', '#eaf6ff', false], ['TO LET', '#e4e0d4', '#9c1f1f', true]], 4) }
  ];
  const plain = 64;
  const c = canvas(T, T, (g) => {
    fronts.forEach((f, i) => {
      g.save();
      g.translate(0, i * H);
      g.beginPath();
      g.rect(0, 0, T, H);
      g.clip();
      g.fillStyle = f.wall;
      g.fillRect(0, 0, T, H);
      const w = Math.min(T - plain, Math.round((f.w / f.h) * H));
      f.draw(g, w, H);
      g.fillStyle = f.wall;
      g.fillRect(T - plain, 0, plain, H);
      g.fillStyle = 'rgba(255,255,255,.1)';
      g.fillRect(0, 0, w, 5);
      g.restore();
    });
    // The last two strips: the hoarding, and the shelter's poster
    g.save();
    g.translate(0, 6 * H);
    g.fillStyle = '#0f1c33';
    g.fillRect(0, 0, 640, H);
    const gr = g.createLinearGradient(0, 0, 640, 0);
    gr.addColorStop(0, '#f2a03a');
    gr.addColorStop(1, '#d8442a');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(400, 0);
    g.lineTo(640, 0);
    g.lineTo(640, H);
    g.lineTo(300, H);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = 'bold 62px Arial, sans-serif';
    g.textBaseline = 'middle';
    g.fillText('ON HOLD?', 28, 84);
    g.font = 'bold 34px Arial, sans-serif';
    g.fillStyle = '#ffd27a';
    g.fillText('So are we.', 30, 146);
    g.fillStyle = '#ffffff';
    g.font = '24px Arial, sans-serif';
    g.fillText('Dial Central', 30, 208);
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(505, 128, 74, 0, 7);
    g.fill();
    g.strokeStyle = '#0f1c33';
    g.lineWidth = 15;
    g.beginPath();
    g.arc(505, 136, 40, Math.PI, 0);
    g.stroke();
    g.fillStyle = '#0f1c33';
    g.fillRect(455, 132, 22, 38);
    g.fillRect(533, 132, 22, 38);
    g.fillStyle = '#efe6d2';
    g.fillRect(704, 0, 150, H);
    g.fillStyle = '#b3201c';
    g.fillRect(704, 0, 150, 62);
    g.fillStyle = '#fff';
    g.font = 'bold 27px Arial, sans-serif';
    g.textAlign = 'center';
    g.fillText('MISSING', 779, 33);
    g.fillStyle = '#2b2b2b';
    g.beginPath();
    g.arc(779, 118, 26, 0, 7);
    g.fill();
    g.fillRect(746, 142, 66, 40);
    g.font = 'bold 17px Arial, sans-serif';
    g.fillText('LUNCH BREAK', 779, 208);
    g.font = '13px Arial, sans-serif';
    g.fillText('last seen 2019', 779, 232);
    g.fillStyle = '#6a6f74';
    g.fillRect(900, 0, 60, H);
    g.restore();
  });
  const geos: THREE.BufferGeometry[] = [];
  /** Paint a box's faces: `uvOf` says which bit of the picture each corner takes, light baked in. */
  const bake = (g: THREE.BufferGeometry, uvOf: (i: number, n: THREE.Vector3, p: THREE.Vector3) => [number, number]): void => {
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const col = new Float32Array(p.count * 3);
    const nn = new THREE.Vector3();
    const pp = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      nn.fromBufferAttribute(n, i);
      pp.fromBufferAttribute(p, i);
      const [u, v] = uvOf(i, nn, pp);
      g.attributes.uv.setXY(i, u / T, 1 - v / T);
      const s = y.shade(nn.x, nn.y, nn.z);
      // The sun's side warm, the shade cool
      const w = Math.min(1, Math.max(0, (s - 0.55) / 0.45));
      col.set([s * (0.94 + 0.12 * w), s * (0.97 + 0.02 * w), s * (1.06 - 0.14 * w)], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geos.push(g);
  };
  const box = (w: number, h: number, d: number, x: number, yy: number, z: number, strip: number): void => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, yy + h / 2, z);
    bake(g, () => [T - plain / 2, strip * H + H / 2]);
  };
  const FACE = -127;
  const order: [number, number][] = [[4, -132], [2, -98], [0, -66], [5, -36], [3, -8], [1, 32], [0, 72], [2, 104], [4, 136], [5, 170], [1, -176], [3, 200]];
  for (const [i, z] of order) {
    const f = fronts[i];
    const back = r() * 3;
    const g = new THREE.BoxGeometry(f.d, f.h, f.w);
    g.translate(FACE - back - f.d / 2, f.h / 2, z);
    const pw = Math.min(T - plain, Math.round((f.w / f.h) * H));
    bake(g, (_, n, p) => {
      if (n.x < 0.5) return [T - plain / 2, i * H + H / 2];
      // Read left to right by somebody looking west at it
      return [((z + f.w / 2 - p.z) / f.w) * (pw - 2) + 1, i * H + (1 - p.y / f.h) * (H - 2) + 1];
    });
    // Parapet, and whatever's on the roof
    box(0.3, 0.6, f.w + 0.2, FACE - back - 0.1, f.h, z, i);
    box(f.d, 0.45, 0.3, FACE - back - f.d / 2, f.h, z - f.w / 2 + 0.1, i);
    box(f.d, 0.45, 0.3, FACE - back - f.d / 2, f.h, z + f.w / 2 - 0.1, i);
    for (let k = 0; k < 3; k++) box(1 + r() * 2, 0.7 + r() * 1.3, 1 + r() * 2.4, FACE - back - 3 - r() * (f.d - 5), f.h, z + (r() - 0.5) * (f.w - 5), i);
    if (i === 0 || i === 3 || i === 5) for (const s of [-0.3, 0.32]) box(0.9, 2, 1.5, FACE - back - f.d * 0.6, f.h, z + s * f.w, i);
  }
  // The hoarding on its legs, over the storage sheds' yard
  {
    const g = new THREE.BoxGeometry(0.3, 5, 12.5);
    g.translate(-124, 9.4, 52);
    bake(g, (_, n, p) => (n.x < 0.5 ? [930, 6 * H + 128] : [((58.25 - p.z) / 12.5) * 638 + 1, 6 * H + ((11.9 - p.y) / 5) * (H - 2) + 1]));
    for (const z of [47.5, 56.5]) {
      const l = new THREE.BoxGeometry(0.4, 7, 0.4);
      l.translate(-124.3, 3.5, z);
      bake(l, () => [930, 6 * H + 128]);
    }
  }
  const town = new THREE.Mesh(mergeGeometries(geos, false), new THREE.MeshBasicMaterial({ map: texture(c), vertexColors: true }));
  town.userData.flat = true;
  town.frustumCulled = false;
  y.group.add(town);

  // ---- The pavement, the poles down it with their lamps and wires, the shelter
  const k = new Kit();
  const m = y.mats;
  {
    // (its flags laid in metres: a box's own mapping would draw one of them out over the whole street)
    const p = new THREE.BoxGeometry(2.6, 0.13, 420);
    const uv = p.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.attributes.position.getX(i) / 2.4, p.attributes.position.getZ(i) / 2.4);
    k.add(p, m.apron, -115.5, 0.065, 10);
  }
  const wires: number[] = [];
  const zs: number[] = [];
  for (let z = -195; z <= 230; z += 32) zs.push(z);
  const wood = new THREE.MeshLambertMaterial({ color: 0x5b4a3a });
  for (const z of zs) {
    k.cyl(0.11, 0.17, 9.4, wood, -117.2, 4.7, z, 0, 0, 0, 10);
    k.box(0.1, 0.12, 2.1, wood, -117.2, 8.7, z);
    k.box(0.1, 0.1, 1.5, wood, -117.2, 7.9, z);
    for (const o of [-0.95, 0, 0.95]) k.cyl(0.035, 0.05, 0.16, m.galv, -117.2, 8.84, z + o, 0, 0, 0, 8);
    k.cyl(0.24, 0.24, 0.62, m.galv, -116.92, 7.3, z + 0.1, 0, 0, 0, 12);
    // An arm out over the road
    k.cyl(0.035, 0.035, 2.4, m.galv, -116.0, 7.1, z, 0, 0, Math.PI / 2 - 0.14, 8);
    k.round(0.7, 0.13, 0.28, 0.04, m.dark, -114.75, 7.24, z);
  }
  for (let i = 0; i + 1 < zs.length; i++) {
    for (const [o, h] of [[-0.95, 8.92], [0, 8.92], [0.95, 8.92], [-0.7, 7.95], [0.7, 7.95]]) {
      const n = 12;
      for (let s = 0; s < n; s++) {
        for (const t of [s / n, (s + 1) / n]) wires.push(-117.2 + (h > 8 ? 0 : 0.02) + o * 0.02, h - 4 * 0.75 * t * (1 - t), zs[i] + o + 32 * t);
      }
    }
  }
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(wires, 3));
  const wire = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x23262a, transparent: true, opacity: 0.75 }));
  wire.frustumCulled = false;
  y.group.add(wire);
  {
    // The bus stop, south of the gate: glass back and end, a bench, its poster facing the road
    const z = 41;
    const x = -115.7;
    const glass = new THREE.MeshLambertMaterial({ color: 0x9db4c0, transparent: true, opacity: 0.35, depthWrite: false });
    for (const s of [-1.9, 0, 1.9]) k.box(0.07, 2.4, 0.07, m.dark, x - 0.6, 1.33, z + s);
    k.box(1.6, 0.09, 4.2, m.dark, x, 2.55, z, 0, 0, 0.05);
    k.box(0.02, 1.7, 3.7, glass, x - 0.6, 1.35, z);
    k.box(0.4, 0.05, 2.4, m.galv, x - 0.3, 0.6, z - 0.5);
    k.box(1.2, 2.0, 0.12, m.dark, x, 1.25, z + 1.95);
    k.cyl(0.03, 0.03, 2.9, m.galv, x + 0.7, 1.5, z - 2.9, 0, 0, 0, 8);
    k.box(0.05, 0.5, 0.5, m.yellow, x + 0.7, 2.75, z - 2.9);
    const ad = new THREE.BoxGeometry(1.05, 1.8, 0.02);
    ad.translate(x, 1.25, z + 1.87);
    const uv = ad.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (704 + uv.getX(i) * 150) / T, 1 - (6 * H + (1 - uv.getY(i)) * (H - 2) + 1) / T);
    const poster = new THREE.Mesh(ad, new THREE.MeshBasicMaterial({ map: (town.material as THREE.MeshBasicMaterial).map, color: 0xb8b8b8 }));
    poster.userData.flat = true;
    y.group.add(poster);
  }
  // Signs on the verge by the gate
  for (const [z, h] of [[-9, 2.6], [23, 2.6]]) {
    k.cyl(0.035, 0.035, h, m.galv, -113.9, h / 2, z, 0, 0, 0, 8);
    k.cyl(0.32, 0.32, 0.03, new THREE.MeshLambertMaterial({ color: 0xc2281f }), -113.9, h, z, Math.PI / 2, 0, 0, 20);
    k.cyl(0.25, 0.25, 0.036, new THREE.MeshLambertMaterial({ color: 0xf0eee6 }), -113.9, h, z, Math.PI / 2, 0, 0, 20);
  }
  const street = k.build();
  street.traverse((o) => {
    o.userData.flat = true;
    o.frustumCulled = false;
  });
  y.group.add(street);
}

/** The town centre: towers standing up out of the haze to the west and north, a crane over one. */
export function townCentre(shade: (nx: number, ny: number, nz: number) => number, add: (x: number, z: number, w: number, d: number, h: number, y?: number) => void): THREE.BufferGeometry {
  const r = lcg(404);
  for (const [cx, cz, n, tall] of [[-430, -90, 11, 92], [-400, 130, 8, 70], [-250, -360, 9, 84], [120, -370, 6, 60], [-60, 420, 7, 66]]) {
    for (let i = 0; i < n; i++) {
      const w = 15 + r() * 15;
      const d = 15 + r() * 15;
      const h = tall * (0.45 + r() * 0.6);
      const x = cx + (r() - 0.5) * 120;
      const z = cz + (r() - 0.5) * 130;
      add(x, z, w, d, h);
      // Stepped in toward the top
      if (r() < 0.6) add(x, z, w * 0.66, d * 0.66, h * 0.18, h);
      add(x + w * 0.1, z - d * 0.1, w * 0.25, d * 0.25, h * 0.22 + 3, h);
    }
  }
  const crane: THREE.BufferGeometry[] = [];
  const bar = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
    crane.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  };
  const X = -352;
  const Z = -36;
  bar(2, 86, 2, X, 43, Z);
  bar(1.6, 2, 62, X, 87, Z + 16);
  bar(3, 4, 5, X, 85, Z - 12);
  bar(1.4, 9, 1.4, X, 92, Z);
  bar(0.4, 28, 0.4, X, 73, Z + 34);
  const g = mergeGeometries(crane, false)!;
  const n = g.attributes.normal;
  const col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const s = shade(n.getX(i), n.getY(i), n.getZ(i));
    col.set([0.62 * s, 0.36 * s, 0.08 * s], i * 3);
    g.attributes.uv.setXY(i, 0.02, 0.02);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export function dressLevel8(y: Yard, crown: (seed: number) => THREE.BufferGeometry, leaf: THREE.Material): void {
  onTheGround(y);
  onTheBuilding(y);
  roundTheEdges(y, crown, leaf);
  overTheRoad(y);
}
