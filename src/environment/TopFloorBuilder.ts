import * as THREE from 'three';
import type { Collider } from './OfficeLevelBuilder';
import type { BreakableGlass } from './BreakableGlass';
import { BreakKit, DUE, GONE, STILL, insideLight, kitLight, sagAt, unscorch, type Part } from './BreakKit';
import { gkit, carpetCanvas, stoneCanvas, tex, type GK, type GPrint } from './GalleryKit';
import {
  G, bench, board, cooler, dice, exitBlade, extinguisher, floorLamp, lowTable, noticeBoard, officeLeaf, pictureLight, sofa, speaker, sprinkler, troffer, wallClock
} from './GalleryProps';
import { flatMonitor, mfp, sideboard, taskChair, workDesk } from './WorkstationProps';
import { atriumReflection } from './GalleryKit';
import { drawPicture, type PictureName } from '../core/Pictures';
import { DawnClouds, SUN, city, glowTexture, skyDome } from './Level18Roof';
import { rackAK } from '../entities/AkModel';

/**
 * The top floor of Calamity Company's tower: the one under the roof. A corridor
 * down the whole of its long side, glass from the floor to over his head all
 * the way along it, the sun coming up over the city through it; and behind
 * the corridor's wall, the offices. In places the wall stops and there are
 * two ways on: along the glass, or through the desks.
 *
 * He comes to it the back way: out of the lifts' control room by a steel door,
 * along a service passage, into a panelled hall with daylight at the end of
 * it, along the south side's glass, and round the corner (`halls`).
 *
 * World: he runs along −z. The glass is at x 0 (the drop beyond it, −x), the
 * corridor's wall at x 4, the back wall of the offices at x 10; the floor at
 * y 0, its ceiling at 3.1, the roof's slab over that at 3.9. All of it (but
 * the roof, and the frame that holds it up) is loose parts: see BreakKit.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const HP = Math.PI / 2;

/** One bay of it, along z. */
export const BAY = 3;
export const WALL_X = 4;
export const DEEP = 10;
export const CEIL = 3.1;
export const ROOF_UNDER = 3.9;
export const ROOF_TOP = 4.5;
/** Where the roof'll come apart, across: over what there is of the building all along, and over the middle of it. */
const ROOF_AT = [-1, 3.3, 7.4, 11.6, 16.4];
const ROOF_IN = [15.8, 20, 24.2, 28.2];
/** The sun, up over the city ahead and to the left. */
export const SUN2 = V(-0.5, 0.155, -0.86).normalize();

export type Lane = 'glass' | 'desks';
export type ForkKind = 'rocket' | 'fire' | 'plant' | 'beams' | 'rotor';
export interface Section {
  type: 'lobby' | 'hall' | 'fork' | 'open' | 'guns' | 'inner' | 'end';
  /** Its first bay, and how many. */
  at: number;
  n: number;
  ev?: ForkKind;
}

const LAYOUT: [Section['type'], number, ForkKind?][] = [
  ['lobby', 6],
  ['hall', 15],
  ['fork', 9, 'rocket'],
  ['hall', 7],
  ['fork', 9, 'fire'],
  ['open', 8],
  // (the corridor under the gun, and the room beside it)
  ['guns', 10],
  ['hall', 4],
  ['fork', 9, 'plant'],
  // (into the middle of the building: rooms, and passages that run across it)
  ['inner', 10],
  ['hall', 4],
  ['open', 8],
  ['fork', 9, 'beams'],
  ['hall', 7],
  ['fork', 9, 'rotor'],
  ['end', 11]
];
/** Where the desks are stacked right across the way through them: in which of the forks, which bay of it. */
export const STACKS: { ev: ForkKind; bay: number }[] = [{ ev: 'rocket', bay: 2 }];
export const SECTIONS: Section[] = [];
{
  let at = 0;
  for (const [type, n, ev] of LAYOUT) {
    SECTIONS.push({ type, at, n, ev });
    at += n;
  }
}
export const BAYS = SECTIONS[SECTIONS.length - 1].at + SECTIONS[SECTIONS.length - 1].n;
/** The one stretch of it that goes on past the back wall of the offices: where, and how far across. */
export const INNER = SECTIONS.find((s) => s.type === 'inner')!;
export const WIDE = 22;
export const innerAt = (b: number): boolean => b >= INNER.at && b < INNER.at + INNER.n;
/** The back wall, that far along. */
export const backAt = (z: number): number => (innerAt(Math.floor(-z / BAY)) ? WIDE : DEEP);
/** Where the floor ends and the stairs' wall is. */
export const END_Z = -BAYS * BAY;
/** The stairs up: from the door in that wall, between these; how far to their foot, how long they are, how high. */
export const STAIR = { x0: 0.7, x1: 3.0, foot: END_Z - 1.9, run: 7.28, rise: ROOF_TOP, steps: 26, land: 1.9 };
/** The door out on to the roof. */
export const TOP_DOOR_Z = STAIR.foot - STAIR.run - STAIR.land;
/** The way in: the steel door's at `far`, the passage from it runs back to the hall between x0 and x1, and that comes out along the south glass (z1). */
export const HALL = { x0: 12, x1: 15, far: 25, z0: -15, z1: 3, mid: -13.5 };
/** Whether there's floor there, in one of those. */
const inHalls = (x: number, z: number): boolean =>
  z > 0 ? x > 0 && x < HALL.x1 && z < HALL.z1 : z > HALL.z0 && ((x > HALL.x0 && x < HALL.x1) || (x >= HALL.x1 && x < HALL.far + 2.4 && Math.abs(z - HALL.mid) < 1.3));
export const bayZ = (i: number): number => -(i + 0.5) * BAY;
export const sectionAt = (z: number): Section => {
  const b = Math.max(0, Math.min(BAYS - 1, Math.floor(-z / BAY)));
  return SECTIONS.find((s) => b >= s.at && b < s.at + s.n)!;
};

/** A door in the corridor's wall that something comes out of. */
export interface HallDoor {
  z: number;
  leaf: Part;
  open: number;
  want: number;
}

/** A pair of doors, and the frame they're in: which way they open (1 away from its face, −1 toward it). */
export interface Gate {
  x: number;
  z: number;
  ry: number;
  leaves: [Part, Part];
  open: number;
  want: number;
  way: number;
  shut: Collider;
}

export interface Halls {
  /** All of it: none of this goes when the floor does. */
  parts: Set<Part>;
  /** What there is to see from the first of it, behind the gate: these, and whatever's right the other side of the wall. */
  first(): Set<Part>;
  /** The door he comes in by, hung on its hinge; and what's in the way once it's shut behind him. */
  door: Part;
  shut: Collider;
  /** What there is of the tower back there once the walls are down: not till then, it'd be stood in the halls. */
  tower: THREE.Group;
  /** The floor's going: what can't be seen of it from the corridor's taken away, and the tower behind it's there. */
  close(): void;
}
export interface TopFloorData {
  group: THREE.Group;
  kit: BreakKit;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  glassPanes: BreakableGlass[];
  doors: HallDoor[];
  /** The double doors: into the room by the gun and out of it, then the five there are to find through the middle of the building. */
  gates: Gate[];
  /** What else each part's in the way of, besides its own box. */
  more: Map<Part, Collider[]>;
  /** The shelves that go over, one into the next. */
  shelves: Part[];
  /** The panes along the front, by which half-bay; and what's left in the frame of each once it's gone. */
  panes: Part[];
  jags: Part[];
  /** The bits of floor a point's over, whether they're there or not. */
  floorPart(x: number, z: number): Part | null;
  /** How high the floor (or the stairs, or the roof) is there: −1000 where there's none. */
  ground(x: number, z: number): number;
  wires: Part[];
  /** Things that come down in his way, kept till they're wanted. */
  spare: { girder: Part[]; chunk: Part[]; plant: Part[]; heap: Part[]; slabA: Part[]; slabB: Part[]; stackA: Part[]; stackT: Part[]; rain: Part[] };
  /** Holes through into the floor above: put where they're wanted. */
  skyHoles: THREE.Group[];
  /** The line of the glass: he can't walk out through it (whatever's thrown at it can go, once it's broken). */
  front: Collider;
  /** The lumps of floor in each bay. */
  floors: Part[][];
  /** The red lamps' own glow. */
  beacon: THREE.MeshBasicMaterial;
  /** The colliders along each bay, off once it's gone. */
  byBay: Collider[][];
  walls: Map<Part, Collider>;
  halls: Halls;
  stairDoor: THREE.Group;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: THREE.Group;
  exitGlow: THREE.Mesh;
}

// ------------------------------------------------------------ the floor's cracks

interface Shard {
  /** Its outline, about its middle. */
  ring: THREE.Vector2[];
  at: THREE.Vector2;
}

/** A bay's floor as it'll break: a jumble of cells that fits the next bay's the same way. x0..x1 by one bay. */
function cracks(x0: number, x1: number, nx: number, nz: number, seed: number): Shard[] {
  const r = dice(seed);
  const P: THREE.Vector2[] = [];
  const w = (x1 - x0) / nx;
  const d = BAY / nz;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) P.push(new THREE.Vector2(x0 + (i + 0.5 + (r() - 0.5) * 0.7) * w, (j + 0.5 + (i % 2 ? 0.25 : -0.25) + (r() - 0.5) * 0.6) * d));
  const all: THREE.Vector2[] = [];
  for (const k of [-1, 0, 1]) for (const p of P) all.push(new THREE.Vector2(p.x, p.y + k * BAY));
  const out: Shard[] = [];
  P.forEach((p, i) => {
    let poly = [new THREE.Vector2(x0, p.y - 4), new THREE.Vector2(x1, p.y - 4), new THREE.Vector2(x1, p.y + 4), new THREE.Vector2(x0, p.y + 4)];
    all.forEach((q, j) => {
      if (j === P.length + i) return;
      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      const nxv = q.x - p.x;
      const nyv = q.y - p.y;
      const side = (v: THREE.Vector2): number => (v.x - mx) * nxv + (v.y - my) * nyv;
      const next: THREE.Vector2[] = [];
      for (let k = 0; k < poly.length; k++) {
        const a = poly[k];
        const b = poly[(k + 1) % poly.length];
        const sa = side(a);
        const sb = side(b);
        if (sa <= 0) next.push(a);
        if (sa < 0 !== sb < 0 && sa !== sb) next.push(a.clone().lerp(b, sa / (sa - sb)));
      }
      poly = next;
    });
    out.push({ ring: poly.map((v) => v.clone().sub(p)), at: p.clone() });
  });
  return out;
}

/** One of those cells as a lump of floor: what's walked on, and the broken concrete under it with its steel sticking out. */
function shardModel(s: Shard, top: THREE.Material, x0: number, x1: number, seed: number, bars = 3): THREE.Group {
  const r = dice(seed);
  const g = new THREE.Group();
  const n = s.ring.length;
  const pos: number[] = [];
  const uv: number[] = [];
  const at = (v: THREE.Vector2): [number, number] => [(v.x + s.at.x - x0) / (x1 - x0), -(v.y + s.at.y) / BAY];
  for (let i = 1; i < n - 1; i++) for (const v of [s.ring[0], s.ring[i + 1], s.ring[i]]) {
    pos.push(v.x, 0, v.y);
    uv.push(...at(v));
  }
  const t = new THREE.BufferGeometry();
  t.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  t.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  t.computeVertexNormals();
  g.add(new THREE.Mesh(t, top));
  // The lump: straight sides at the top (it fits its neighbours), rough below
  const c: number[] = [];
  const col: number[] = [];
  const H = 0.3;
  const mid = s.ring.map((v) => ({ x: v.x * (0.9 + r() * 0.1), y: -0.1 - r() * 0.07, z: v.y * (0.9 + r() * 0.1) }));
  const low = s.ring.map((v) => ({ x: v.x * (0.62 + r() * 0.3), y: -H + r() * 0.09, z: v.y * (0.62 + r() * 0.3) }));
  const tri = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, k: number): void => {
    c.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
    for (let i = 0; i < 3; i++) col.push(0.5 * k, 0.485 * k, 0.46 * k);
  };
  const ringTop = s.ring.map((v) => ({ x: v.x, y: -0.004, z: v.y }));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const k = 0.75 + r() * 0.35;
    tri(ringTop[i], ringTop[j], mid[i], k);
    tri(ringTop[j], mid[j], mid[i], k);
    tri(mid[i], mid[j], low[i], k * 0.85);
    tri(mid[j], low[j], low[i], k * 0.9);
  }
  const base = { x: 0, y: -H - 0.05, z: 0 };
  for (let i = 0; i < n; i++) tri(low[i], low[(i + 1) % n], base, 0.62 + r() * 0.2);
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(c, 3));
  cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  cg.computeVertexNormals();
  g.add(new THREE.Mesh(cg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })));
  // Bars out of the broken edges (inside the next lump along, till they come apart)
  if (!bars) return g;
  const k = gkit();
  for (let i = 0; i < bars; i++) {
    const a = s.ring[Math.floor(r() * n)];
    const l = 0.16 + r() * 0.3;
    const d = new THREE.Vector2(a.x, a.y).normalize();
    k.hose('matte', 0x5a3524, [[a.x * 0.8, -0.13, a.y * 0.8], [a.x + d.x * l * 0.4, -0.14, a.y + d.y * l * 0.4], [a.x + d.x * l, -0.17 - r() * 0.14, a.y + d.y * l + (r() - 0.5) * 0.1]], 0.009, 5, 4);
  }
  g.add(k.build());
  return g;
}

/** A piece of the roof, broken off all round: `a` by `b` metres either side of its middle. */
function slabRing(r: () => number, a: number, b: number, n: number): Shard {
  const ring = Array.from({ length: n }, (_, i) => {
    const t = ((i + (r() - 0.5) * 0.55) / n) * Math.PI * 2;
    const d = 0.76 + r() * 0.3;
    // (squarer than round: it broke along its bars)
    const c = Math.cos(t);
    const s = Math.sin(t);
    return new THREE.Vector2(Math.sign(c) * Math.abs(c) ** 0.7 * a * d, Math.sign(s) * Math.abs(s) ** 0.7 * b * d);
  });
  return { ring, at: new THREE.Vector2() };
}

// -------------------------------------------------------------- what's printed

const cv = (w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): HTMLCanvasElement => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!, w, h);
  return c;
};

/** The corridor's floor, 4 m by a bay: a runner of deep green between two of black stone, a line of brass either side of it. */
function galleryFloor(): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const W = 1024;
  const H = 768;
  const px = W / 4;
  const carpet = carpetCanvas();
  const stone = stoneCanvas();
  const c = cv(W, H, (g) => {
    g.drawImage(stone, 0, 0, W, H);
    g.fillStyle = 'rgba(16,15,17,0.86)';
    g.fillRect(0, 0, W, H);
    // The stone's own veins, a little of them left
    g.globalAlpha = 0.12;
    g.globalCompositeOperation = 'lighter';
    g.drawImage(stone, 0, 0, W, H);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    for (const y of [0, H / 2]) g.fillRect(0, y - 1, W, 2.5);
    const a = 0.62 * px;
    const b = 3.42 * px;
    g.save();
    g.beginPath();
    g.rect(a, 0, b - a, H);
    g.clip();
    g.drawImage(carpet, a, 0, b - a, H);
    g.fillStyle = 'rgba(13,44,36,0.8)';
    g.fillRect(a, 0, b - a, H);
    // Its border, and a lattice of gold down the middle that carries on from bay to bay
    g.strokeStyle = 'rgba(196,158,84,0.75)';
    g.lineWidth = 5;
    for (const x of [a + 26, b - 26]) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    g.lineWidth = 2;
    for (const x of [a + 40, b - 40]) {
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, H);
      g.stroke();
    }
    const n = 6;
    const s = H / n;
    g.lineWidth = 2.4;
    g.strokeStyle = 'rgba(196,158,84,0.42)';
    const cols = Math.round((b - a - 110) / s);
    const x0 = (a + b) / 2 - (cols * s) / 2;
    for (let i = 0; i < cols; i++) for (let j = 0; j < n; j++) {
      const cx = x0 + (i + 0.5) * s;
      const cy = (j + 0.5) * s;
      g.beginPath();
      g.moveTo(cx, cy - s / 2);
      g.lineTo(cx + s / 2, cy);
      g.lineTo(cx, cy + s / 2);
      g.lineTo(cx - s / 2, cy);
      g.closePath();
      g.stroke();
      g.fillStyle = (i + j) % 2 ? 'rgba(168,58,40,0.55)' : 'rgba(196,158,84,0.4)';
      g.beginPath();
      g.moveTo(cx, cy - 13);
      g.lineTo(cx + 13, cy);
      g.lineTo(cx, cy + 13);
      g.lineTo(cx - 13, cy);
      g.fill();
    }
    g.restore();
    g.fillStyle = '#b08a42';
    g.fillRect(a - 5, 0, 5, H);
    g.fillRect(b, 0, 5, H);
  });
  const ro = cv(256, 192, (g, w, h) => {
    g.fillStyle = 'rgb(0,46,0)';
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgb(0,236,0)';
    g.fillRect((0.62 / 4) * w, 0, (2.8 / 4) * w, h);
  });
  const rough = new THREE.CanvasTexture(ro);
  const map = tex(c);
  for (const t of [map, rough]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return { map, rough };
}

/** The offices': carpet tile, laid quarter-turned. */
function officeFloor(): THREE.CanvasTexture {
  const t = tex(
    cv(1024, 512, (g, W, H) => {
      const r = dice(91);
      const s = H / 6;
      for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++) {
        const v = r() * 9;
        g.fillStyle = `rgb(${58 + v},${64 + v},${74 + v})`;
        g.fillRect(i * s, j * s, s + 1, s + 1);
        g.save();
        g.beginPath();
        g.rect(i * s, j * s, s, s);
        g.clip();
        for (let k = 0; k < 90; k++) {
          const u = r() * s;
          const a = r() * s;
          const l = 6 + r() * 30;
          g.fillStyle = r() < 0.5 ? 'rgba(20,24,32,0.35)' : r() < 0.86 ? 'rgba(128,138,152,0.28)' : 'rgba(206,128,58,0.35)';
          if ((i + j) % 2) g.fillRect(i * s + u, j * s + a, 2, l);
          else g.fillRect(i * s + a, j * s + u, l, 2);
        }
        g.restore();
        g.strokeStyle = 'rgba(10,12,16,0.35)';
        g.lineWidth = 1;
        g.strokeRect(i * s, j * s, s, s);
      }
    })
  );
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** What hangs down the corridor: the pictures on one sheet, how each is cut from it. */
const ART: { name: PictureName; w: number; h: number; cy?: number }[] = [
  { name: 'peaks', w: 1.7, h: 1.05 },
  { name: 'chair_jet' as PictureName, w: 0.95, h: 1.2 },
  { name: 'coast', w: 1.7, h: 1.05 },
  { name: 'chair_desk', w: 0.95, h: 1.2 },
  { name: 'dunes', w: 1.7, h: 1.05 },
  { name: 'chair_golf', w: 0.95, h: 1.2 }
];
ART[1].name = 'chair_sky';

function artSheet(): { t: THREE.CanvasTexture; cut: [number, number, number, number][] } {
  const cut: [number, number, number, number][] = [];
  const W = 1536;
  const H = 1024;
  const c = cv(W, H, (g) => {
    let x = 0;
    let y = 0;
    for (const a of ART) {
      const w = a.w > 1 ? 512 : 256;
      const h = Math.round((w * a.h) / a.w);
      if (x + w > W) {
        x = 0;
        y += 330;
      }
      drawPicture(g, a.name, x, y, w, h);
      cut.push([x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H]);
      x += w + 4;
    }
  });
  return { t: tex(c), cut };
}

function signSheet(): THREE.CanvasTexture {
  return tex(
    cv(1024, 256, (g, w, h) => {
      g.fillStyle = '#14181d';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#c39a48';
      g.fillRect(0, h - 14, w, 6);
      g.fillStyle = '#f1ead8';
      g.font = '700 92px "Segoe UI",Arial,sans-serif';
      g.textBaseline = 'middle';
      g.fillText('ROOF ACCESS', 60, 100, 640);
      g.font = '400 40px "Segoe UI",Arial,sans-serif';
      g.fillStyle = '#b9b2a2';
      g.fillText('FLOOR 23  ·  STAIR AT END OF CORRIDOR', 62, 186, 760);
      // (it's on the wall to his right, and the way on is to the reader's left)
      g.strokeStyle = '#c39a48';
      g.lineWidth = 16;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(960, 105);
      g.lineTo(780, 105);
      g.moveTo(840, 50);
      g.lineTo(780, 105);
      g.lineTo(840, 160);
      g.stroke();
    })
  );
}

// ---------------------------------------------------------------- the builder

const model = (fn: (k: GK) => void): THREE.Group => {
  const k = gkit();
  fn(k);
  return k.build();
};

export class TopFloorBuilder {
  private readonly kit = new BreakKit();
  private readonly colliders: Collider[] = [];
  private readonly byBay: Collider[][] = Array.from({ length: BAYS }, () => []);
  private readonly shootables: THREE.Object3D[] = [];
  private readonly walls = new Map<Part, Collider>();
  private readonly doors: HallDoor[] = [];
  private readonly gates: Gate[] = [];
  private readonly more = new Map<Part, Collider[]>();
  private readonly shelves: Part[] = [];
  private readonly panes: Part[] = [];
  private readonly jags: Part[] = [];
  private readonly wires: Part[] = [];
  private readonly shards: Part[][] = Array.from({ length: BAYS }, () => []);
  private readonly beacon = new THREE.MeshBasicMaterial({ color: 0x200402, toneMapped: false });
  private readonly rnd = dice(2317);
  private readonly group = new THREE.Group();
  private readonly proxyMat = new THREE.MeshBasicMaterial();

  build(): TopFloorData {
    this.kinds();
    const floor = this.floors();
    for (const s of SECTIONS) for (let i = 0; i < s.n; i++) this.bay(s, i);
    this.frame();
    this.lobby();
    const halls = this.halls();
    const spare = { girder: this.spare('girder', 10), chunk: this.spare('chunk', 46), plant: this.spare('plant', 1), heap: this.spare('heap', 7), slabA: this.spare('slabA', 9), slabB: this.spare('slabB', 12), stackA: this.spare('stackA', 1), stackT: this.spare('stackT', 1), rain: this.spare('slabB', 9) };
    const skyHoles = [83, 41, 19].map((n) => this.holeAbove(n));
    this.group.add(this.kit.finish());
    const end = this.stairs();
    const sky = this.outside();
    const { sun, hemi } = this.light();
    // The ends of it, and the glass line's rail: nobody walks out of the front of the building
    const front = this.wall(-0.6, 0.16, 0, 3.9, END_Z - 0.2, HALL.z1, false);
    const in0 = -INNER.at * BAY;
    const in1 = -(INNER.at + INNER.n) * BAY;
    this.wall(DEEP, DEEP + 0.4, 0, 3.9, in0, 0.1, false);
    this.wall(DEEP, DEEP + 0.4, 0, 3.9, END_Z - 0.2, in1, false);
    this.wall(WIDE, WIDE + 0.4, 0, 3.9, in1, in0, false);
    for (const z of [in0, in1]) this.wall(DEEP, WIDE + 0.4, 0, 3.9, z - 0.1, z + 0.1, false);
    this.depths();
    this.tower();
    const ground = (x: number, z: number): number => {
      if ((z > 0 || x > DEEP + 0.4) && inHalls(x, z) && (this.hallsOpen || x < DEEP)) return 0;
      if (z > 0) return -1000;
      if (z >= END_Z) {
        const p = floor(x, z);
        if (!p) return -1000;
        if (p.state === STILL) return -sagAt(z);
        if (p.state === DUE) return -sagAt(z) - (p.t < 0.5 ? p.sag * (1 - p.t / 0.5) ** 2 : 0);
        return -1000;
      }
      // The stairs, and the roof at the top of them
      if (z < TOP_DOOR_Z + 0.1) return STAIR.rise;
      if (x < STAIR.x0 - 0.2 || x > STAIR.x1 + 0.2) return -1000;
      const up = STAIR.foot - z;
      if (up <= 0) return 0;
      if (up >= STAIR.run) return STAIR.rise;
      return Math.min(STAIR.rise, (up / STAIR.run) * STAIR.rise + 0.09);
    };
    this.kit.floorAt = (x, z) => (x < -0.1 ? -1000 : ground(x, z));
    this.kit.backAt = (z) => backAt(z) - 0.2;
    return {
      group: this.group,
      kit: this.kit,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      doors: this.doors,
      gates: this.gates,
      more: this.more,
      shelves: this.shelves,
      panes: this.panes,
      jags: this.jags,
      floorPart: floor,
      wires: this.wires,
      spare,
      skyHoles,
      front,
      floors: this.shards,
      beacon: this.beacon,
      ground,
      byBay: this.byBay,
      walls: this.walls,
      halls,
      ...end,
      sun,
      hemi,
      sky
    };
  }

  private spare(name: string, n: number): Part[] {
    return Array.from({ length: n }, () => {
      const p = this.kit.put(name, 0, -300, 0);
      p.state = GONE;
      return p;
    });
  }

  /** A hole through the slab, seen from under it: the dark of the floor over this one, what's stood by the edge of it, the broken edge round it, its bars bent down. */
  private holeAbove(seed: number): THREE.Group {
    const r = dice(seed);
    const n = 15;
    const ring = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      const d = 0.86 + r() * 0.26;
      return new THREE.Vector2(Math.cos(a) * 1.9 * d, Math.sin(a) * 1.5 * d);
    });
    const g = new THREE.Group();
    // The room up there: only ever seen through the hole, so it's drawn over the slab it's behind, and only inside the ring
    const c = cv(256, 256, (x, w, h) => {
      x.fillStyle = '#0d0b0a';
      x.fillRect(0, 0, w, h);
      const gl = x.createRadialGradient(w * 0.62, h * 0.4, 6, w * 0.62, h * 0.4, w * 0.62);
      gl.addColorStop(0, 'rgba(120,84,48,0.75)');
      gl.addColorStop(0.35, 'rgba(66,46,30,0.6)');
      gl.addColorStop(1, 'rgba(10,8,7,0)');
      x.fillStyle = gl;
      x.fillRect(0, 0, w, h);
      // Its ceiling: tiles, half of them down; pipes; a lamp swung over on one flex
      x.strokeStyle = 'rgba(150,130,104,0.28)';
      x.lineWidth = 2;
      for (let i = 0; i < 9; i++) {
        x.strokeRect(i * 32 - 8, -4, 32, h + 8);
        x.strokeRect(-4, i * 32 - 4, w + 8, 32);
      }
      for (let i = 0; i < 22; i++) {
        x.fillStyle = r() < 0.6 ? 'rgba(4,3,3,0.8)' : 'rgba(128,112,92,0.2)';
        x.fillRect(Math.floor(r() * 8) * 32 - 7, Math.floor(r() * 8) * 32 - 3, 30, 30);
      }
      x.strokeStyle = 'rgba(96,34,24,0.7)';
      x.lineWidth = 7;
      x.beginPath();
      x.moveTo(-4, h * 0.72);
      x.lineTo(w + 4, h * 0.66);
      x.stroke();
      x.save();
      x.translate(w * 0.62, h * 0.4);
      x.rotate(0.5);
      x.fillStyle = 'rgba(255,214,150,0.95)';
      x.fillRect(-26, -5, 52, 10);
      x.restore();
    });
    const up = new THREE.ShapeGeometry(new THREE.Shape(ring));
    const u = up.attributes.uv as THREE.BufferAttribute;
    const at = up.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < u.count; i++) u.setXY(i, 0.5 + at.getX(i) / 4.6, 0.5 + at.getY(i) / 4.6);
    const over = new THREE.Mesh(up, new THREE.MeshBasicMaterial({ map: tex(c), side: THREE.DoubleSide, fog: false }));
    over.rotation.x = HP;
    g.add(over);
    g.add(model((k) => {
      for (let i = 0; i < n; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % n];
        const m = a.clone().add(b).multiplyScalar(0.5);
        k.box('matte', [0x7d7972, 0x9a968d, 0x6b6862][i % 3], a.distanceTo(b) + 0.12, 0.2 + r() * 0.12, 0.2 + r() * 0.2, m.x * 1.03, -0.07, m.y * 1.03, (r() - 0.5) * 0.5, -Math.atan2(b.y - a.y, b.x - a.x), (r() - 0.5) * 0.3, 0.02);
        if (i % 2) k.hose('matte', 0x5a3524, [[m.x, -0.06, m.y], [m.x * 0.8, -0.14, m.y * 0.8], [m.x * (0.7 - r() * 0.1), -0.4 - r() * 0.4, m.y * 0.7]], 0.011, 7, 4);
      }
      // What had been stood up there, half over the edge of it; a cable down out of it
      k.box('satin', 0x4a3022, 1.2, 0.05, 0.6, 1.25, -0.02, -0.5, 0.1, 0.5, 0.34, 0.01);
      k.box('satin', 0x2b3138, 0.05, 0.7, 0.05, 1.0, -0.22, -0.62, 0.1, 0.5, 0.34, 0);
      k.hose('satin', 0x24272b, [[-0.9, 0, 0.3], [-0.84, -0.5, 0.34], [-0.95, -1.1, 0.26], [-0.8, -1.5, 0.3]], 0.012, 12, 5);
    }));
    g.position.y = ROOF_UNDER - 0.06;
    g.visible = false;
    this.group.add(g);
    return g;
  }

  // -------------------------------------------------------------- the parts

  private kinds(): void {
    const K = this.kit;
    const e = atriumReflection();
    // ---- The front: fins, rails, the glass
    K.kind('fin', model((k) => {
      k.box('metal', 0x5b5249, 0.05, 2.86, 0.2, 0, 1.43, 0, 0, 0, 0, 0.008);
      k.box('metal', 0x8b7350, 0.022, 2.86, 0.05, 0, 1.43, 0.12, 0, 0, 0, 0);
      for (const y of [0.3, 1.43, 2.56]) k.box('metal', G.gun, 0.07, 0.07, 0.03, 0, y, 0.09, 0, 0, 0, 0.004);
    }), { fall: 'wall' });
    K.kind('rails', model((k) => {
      // (its length along X; the room is on +Z)
      k.box('metal', 0x5b5249, 3, 0.12, 0.16, 0, 0.06, 0, 0, 0, 0, 0.01);
      k.box('metal', 0x5b5249, 3, 0.12, 0.16, 0, 2.86, 0, 0, 0, 0, 0.01);
      k.box('matte', 0xcfc8ba, 3, 0.2, 0.22, 0, 3.0, 0.03, 0, 0, 0, 0.01);
      k.cyl('metal', 0xb08d4c, 0.024, 0.024, 3, 0, 1.02, 0.15, 0, 0, HP, 12, true);
      for (const x of [-0.75, 0.75]) {
        k.rod('metal', G.gun, [x, 1.02, 0.15], [x, 0.96, 0.03], 0.012, 6);
        k.cyl('metal', G.gun, 0.03, 0.03, 0.012, x, 0.96, 0.03, HP, 0, 0, 10);
      }
      // A grille along the foot of the glass, warm air up out of it
      k.box('metal', 0x3c3a37, 3, 0.012, 0.13, 0, 0.012, 0.17, 0, 0, 0, 0);
      for (let x = -1.46; x < 1.5; x += 0.06) k.box('matte', 0x0c0c0d, 0.03, 0.002, 0.1, x, 0.0195, 0.17, 0, 0, 0, 0);
    }), { fall: 'wall' });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xdfeaf0, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.1, depthWrite: false, envMap: e, envMapIntensity: 0.55, specularIntensity: 1 });
    glass.userData.pane = true;
    const pane = new THREE.Group();
    pane.add(new THREE.Mesh(new THREE.BoxGeometry(1.44, 2.68, 0.014).translate(0, 1.46, 0), new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.1 })));
    K.kind('pane', pane, { fall: 'glass', shadow: false, order: 4 });
    K.kinds.get('pane')!.surfaces[0].mat = glass;
    // What's left standing in the frame when a pane's gone: teeth of it, round the edge
    {
      const pos: number[] = [];
      const r = dice(77);
      const tooth = (x: number, y: number, dx: number, dy: number, w: number, l: number): void => {
        const px = -dy * w * 0.5;
        const py = dx * w * 0.5;
        const lean = (r() - 0.5) * w * 1.2;
        for (const z of [0.005, -0.005]) pos.push(x + px, y + py, z, x - px, y - py, z, x + dx * l - dy * lean, y + dy * l + dx * lean, z);
      };
      for (let x = -0.68; x < 0.7; x += 0.09 + r() * 0.1) {
        tooth(x, 0.12, 0, 1, 0.1 + r() * 0.14, 0.06 + r() * r() * 0.55);
        if (r() < 0.8) tooth(x, 2.8, 0, -1, 0.1 + r() * 0.12, 0.05 + r() * r() * 0.5);
      }
      for (let y = 0.2; y < 2.75; y += 0.1 + r() * 0.14) {
        tooth(-0.72, y, 1, 0, 0.1 + r() * 0.12, 0.04 + r() * r() * 0.32);
        tooth(0.72, y, -1, 0, 0.1 + r() * 0.12, 0.04 + r() * r() * 0.32);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const jag = new THREE.Group();
      jag.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.1 })));
      K.kind('jag', jag, { fall: 'wall', shadow: false, order: 4 });
      K.kinds.get('jag')!.surfaces[0].mat = new THREE.MeshStandardMaterial({ color: 0xd8ecf2, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.42, side: THREE.DoubleSide, envMap: e, envMapIntensity: 1.1 });
    }
    // ---- The corridor's wall (1.5 m of it; its face to +Z): walnut one way, slatted the other, the offices' plaster behind
    const back = (k: GK, w = 1.5): void => {
      k.box('matte', 0xbfc0ba, w, CEIL, 0.1, 0, CEIL / 2, -0.06, 0, 0, 0, 0);
      k.box('satin', 0x3a3d42, w, 0.1, 0.014, 0, 0.05, -0.117, 0, 0, 0, 0);
    };
    const foot = (k: GK, w = 1.5): void => {
      k.box('satin', 0x1b1613, w, 0.12, 0.03, 0, 0.06, 0.012, 0, 0, 0, 0);
      k.box('metal', 0xb08d4c, w, 0.008, 0.034, 0, 0.125, 0.012, 0, 0, 0, 0);
    };
    K.kind('walnut', model((k) => {
      back(k);
      foot(k);
      for (const s of [-1, 1]) board(k, 'walnut', 0.735, 2.0, 0.026, s * 0.375, 1.16, 0.004);
      board(k, 'walnut', 1.485, 0.8, 0.026, 0, 2.6, 0.004, { across: true });
      k.box('metal', 0xb08d4c, 1.5, 0.012, 0.012, 0, 2.18, 0.008, 0, 0, 0, 0);
      k.box('metal', 0xb08d4c, 0.01, 2.06, 0.012, 0, 1.15, 0.008, 0, 0, 0, 0);
      k.box('satin', 0x2a1d15, 1.5, 0.08, 0.05, 0, 3.05, 0.02, 0, 0, 0, 0.01);
    }), { fall: 'wall' });
    K.kind('slats', model((k) => {
      back(k);
      foot(k);
      k.box('matte', 0x191512, 1.5, 2.96, 0.012, 0, 1.62, -0.004, 0, 0, 0, 0);
      for (let i = 0; i < 15; i++) k.box('satin', [0x6f4a30, 0x7a5236, 0x664329][i % 3], 0.056, 2.9, 0.034, -0.7 + i * 0.1, 1.6, 0.018, 0, 0, 0, 0);
      k.box('satin', 0x2a1d15, 1.5, 0.08, 0.05, 0, 3.05, 0.03, 0, 0, 0, 0.01);
    }), { fall: 'wall' });
    const doorway = (k: GK): void => {
      for (const s of [-1, 1]) {
        k.box('matte', 0xbfc0ba, 0.22, CEIL, 0.1, s * 0.64, CEIL / 2, -0.06, 0, 0, 0, 0);
        board(k, 'walnut', 0.2, 2.96, 0.026, s * 0.645, 1.6, 0.004);
        k.box('satin', 0x241a14, 0.06, 2.26, 0.17, s * 0.53, 1.13, -0.03, 0, 0, 0, 0.008);
      }
      k.box('matte', 0xbfc0ba, 1.5, 0.84, 0.1, 0, 2.68, -0.06, 0, 0, 0, 0);
      board(k, 'walnut', 1.485, 0.8, 0.026, 0, 2.7, 0.004, { across: true });
      k.box('satin', 0x241a14, 1.12, 0.06, 0.17, 0, 2.25, -0.03, 0, 0, 0, 0.008);
      k.box('metal', 0xb08d4c, 1.02, 0.01, 0.12, 0, 0.005, -0.03, 0, 0, 0, 0);
    };
    K.kind('doorway', model(doorway), { fall: 'wall' });
    K.kind('leaf', model((k) => officeLeaf(k, 0.99, 2.2)), { fall: 'wall', light: 1.1 });
    // Two of them side by side: three metres of wall with a way through it you could get a trolley down
    K.kind('gate', model((k) => {
      for (const s of [-1, 1]) {
        k.box('matte', 0xbfc0ba, 0.65, CEIL, 0.1, s * 1.175, CEIL / 2, -0.06, 0, 0, 0, 0);
        board(k, 'walnut', 0.6, 2.96, 0.026, s * 1.2, 1.6, 0.004);
        k.box('satin', 0x3a3d42, 0.6, 0.1, 0.014, s * 1.2, 0.05, -0.117, 0, 0, 0, 0);
        k.box('satin', 0x241a14, 0.07, 2.28, 0.19, s * 0.885, 1.14, -0.05, 0, 0, 0, 0.008);
      }
      k.box('matte', 0xbfc0ba, 1.7, 0.82, 0.1, 0, 2.69, -0.06, 0, 0, 0, 0);
      board(k, 'walnut', 1.7, 0.78, 0.026, 0, 2.7, 0.004, { across: true });
      k.box('satin', 0x241a14, 1.84, 0.07, 0.19, 0, 2.285, -0.05, 0, 0, 0, 0.008);
      k.box('metal', 0xb08d4c, 1.7, 0.01, 0.14, 0, 0.005, -0.05, 0, 0, 0, 0);
    }), { fall: 'wall' });
    // The offices' own walls: plaster, both sides
    K.kind('plaster', model((k) => {
      k.box('matte', 0xc6c5bd, 1.5, CEIL, 0.12, 0, CEIL / 2, 0, 0, 0, 0, 0);
      for (const s of [-1, 1]) {
        k.box('satin', 0x3a3d42, 1.5, 0.1, 0.014, 0, 0.05, s * 0.067, 0, 0, 0, 0);
        k.box('matte', 0x8b9284, 1.5, 0.96, 0.004, 0, 0.58, s * 0.061, 0, 0, 0, 0);
        k.box('satin', 0x55603f, 1.5, 0.07, 0.006, 0, 1.1, s * 0.062, 0, 0, 0, 0);
        k.box('matte', 0x9d9c95, 0.008, CEIL - 1.2, 0.003, 0.746, 2.1, s * 0.0615, 0, 0, 0, 0);
      }
    }), { fall: 'wall' });
    K.kind('glazed', model((k) => {
      for (const y of [0.05, 1.0, 2.35, 3.05]) k.box('satin', 0x23272c, 1.5, y === 1 ? 0.04 : 0.1, 0.09, 0, y, 0, 0, 0, 0, 0.004);
      for (const s of [-1, 1]) k.box('satin', 0x23272c, 0.05, CEIL, 0.09, s * 0.725, CEIL / 2, 0, 0, 0, 0, 0.004);
      k.box('matte', 0xc6c5bd, 1.4, 0.62, 0.05, 0, 2.7, 0, 0, 0, 0, 0);
      k.box('matte', 0x6d7479, 1.4, 0.88, 0.05, 0, 0.54, 0, 0, 0, 0, 0);
    }), { fall: 'wall' });
    K.kind('light', model((k) => {
      k.box('glass', 0, 1.4, 1.3, 0.01, 0, 1.68, 0, 0, 0, 0, 0);
    }), { fall: 'glass', shadow: false });
    // ---- Overhead: timber over the corridor, tile over the desks, what's above either
    K.kind('timber', model((k) => {
      k.box('matte', 0x14110f, 1.48, 0.03, 1.72, 0, 0.03, 0, 0, 0, 0, 0);
      for (let i = 0; i < 12; i++) k.box('satin', [0x8a6540, 0x7c5937, 0x93704a][i % 3], 1.48, 0.05, 0.07, 0, 0, -0.79 + i * 0.1436, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('metal', G.gun, 0.03, 0.02, 1.7, s * 0.5, 0.055, 0, 0, 0, 0, 0);
    }), { fall: 'ceiling', shadow: false, light: 1.1 });
    K.kind('strip', model((k) => {
      k.box('satin', 0x26221e, 2.96, 0.09, 0.3, 0, 0.045, 0, 0, 0, 0, 0.006);
      k.box('glow', 0xffe2b4, 2.9, 0.012, 0.2, 0, -0.002, 0, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('metal', 0xb08d4c, 2.96, 0.03, 0.02, 0, -0.004, s * 0.13, 0, 0, 0, 0);
      for (const x of [-1.2, 1.2]) k.rod('metal', G.gun, [x, 0.09, 0], [x, 0.75, 0], 0.008, 5);
    }), { fall: 'ceiling', shadow: false });
    K.kind('tile', model((k) => {
      k.box('matte', 0xcfcdc4, 1.47, 0.025, 1.43, 0, 0.012, 0, 0, 0, 0, 0);
      k.box('satin', 0xe6e4dc, 0.03, 0.03, 1.45, -0.735, -0.002, 0, 0, 0, 0, 0);
      k.box('satin', 0xe6e4dc, 1.47, 0.03, 0.03, 0, -0.002, -0.71, 0, 0, 0, 0);
    }), { fall: 'ceiling', shadow: false, light: 1.35 });
    K.kind('lamp', model((k) => {
      k.box('matte', 0xcfcdc4, 1.47, 0.02, 1.43, 0, 0.022, 0, 0, 0, 0, 0);
      troffer(k, 1.2, 0.6);
      k.in(0.5, 0, 0.52, 0, 0, 0, () => sprinkler(k));
    }), { fall: 'ceiling', shadow: false });
    K.kind('duct', model((k) => {
      k.box('metal', 0x8d9498, 0.62, 0.36, 2.94, 0, 0, 0, 0, 0, 0, 0.01);
      for (const z of [-1.47, -0.5, 0.5, 1.47]) k.box('metal', 0x747b80, 0.68, 0.42, 0.03, 0, 0, z, 0, 0, 0, 0);
      for (const z of [-1, 1]) for (const s of [-1, 1]) k.rod('metal', G.gun, [s * 0.35, -0.2, z], [s * 0.35, 0.42, z], 0.006, 5);
      k.box('metal', 0x7d8488, 0.3, 0.2, 0.3, 0.42, 0, 0.2, 0, 0, 0, 0.006);
    }), { fall: 'ceiling', shadow: false });
    K.kind('pipes', model((k) => {
      k.cyl('satin', 0x8f2a20, 0.04, 0.04, 3, 0, 0, 0, HP, 0, 0, 9, true);
      k.cyl('metal', 0x9aa2a8, 0.022, 0.022, 3, 0.16, 0.05, 0, HP, 0, 0, 7, true);
      k.cyl('metal', 0x9aa2a8, 0.022, 0.022, 3, 0.24, 0.05, 0, HP, 0, 0, 7, true);
      k.cyl('satin', 0x8f2a20, 0.055, 0.055, 0.1, 0, 0, 0.9, HP, 0, 0, 10);
      k.box('metal', G.gun, 0.46, 0.03, 0.04, 0.1, 0.1, -0.7, 0, 0, 0, 0);
      for (const s of [-0.1, 0.3]) k.rod('metal', G.gun, [s, 0.1, -0.7], [s, 0.45, -0.7], 0.005, 4);
    }), { fall: 'ceiling', shadow: false });
    // Cables, tucked up over the ceiling till there isn't one
    K.kind('wires', model((k) => {
      const r = dice(9);
      for (let i = 0; i < 9; i++) {
        const x = (r() - 0.5) * 0.9;
        const z = (r() - 0.5) * 0.9;
        const l = 0.5 + r() * 1.5;
        k.hose('satin', [0x2a5ca6, 0xc8a02a, 0x24272b, 0xd8d4c8, 0x8a2a24, 0x24272b][i % 6], [[x, 0, z], [x + 0.05, -l * 0.35, z + 0.04], [x - 0.04, -l * 0.75, z], [x + (r() - 0.5) * 0.3, -l, z + (r() - 0.5) * 0.3]], 0.006, 10, 4);
      }
    }), { fall: 'frame', shadow: false, far: 70 });
    // ---- The frame: it stands when everything else is on its way down. Then the floor goes from under that, and it goes too
    // (the roof's in four across, broken where they'll part; each fits the next)
    const roof = (name: string, xs: number[], y: number, seed: number): void => {
      const r = dice(seed);
      const N = 5;
      const cut = xs.map((_, i) => Array.from({ length: N }, () => (i && i < xs.length - 1 ? (r() - 0.5) * 0.7 : 0)));
      for (let i = 0; i < xs.length - 1; i++) {
        const mid = (xs[i] + xs[i + 1]) / 2;
        K.kind(`${name}${i}`, model((k) => {
          for (let j = 0; j < N; j++) {
            const a = xs[i] + cut[i][j] - mid;
            const b = xs[i + 1] + cut[i + 1][j] - mid;
            const z = (j + 0.5 - N / 2) * (BAY / N);
            k.box('matte', 0x6f6c66, b - a, 0.3, BAY / N, (a + b) / 2, y, z, 0, 0, 0, 0);
            // (bars out of the end of it, into the next one)
            if (i < xs.length - 2 && j % 2 === 0) k.hose('matte', 0x5a3524, [[b - 0.05, y, z], [b + 0.2, y + 0.02, z + 0.02], [b + 0.42, y - 0.05, z + 0.05]], 0.012, 4, 4);
          }
          for (let x = 0.4; x < 29; x += 1.2) if (x > xs[i] + 0.3 && x < xs[i + 1] - 0.2) k.box('matte', 0x5f5d58, 0.5, 0.05, BAY, x - mid, ROOF_UNDER - 0.02, 0, 0, 0, 0, 0);
          if (xs[i] < 0) k.box('matte', 0x8b8881, 0.5, 0.5, BAY, -0.95 - mid, ROOF_UNDER + 0.2, 0, 0, 0, 0, 0);
        }), { fall: 'frame', shadow: xs[i] < 9 });
      }
    };
    roof('slab', ROOF_AT, ROOF_UNDER + 0.15, 71);
    // (and further in, where it goes on)
    roof('slabIn', ROOF_IN, ROOF_UNDER + 0.16, 73);
    {
      // What's in the thickness of it: seen where something's gone through it
      const m = new THREE.Mesh(new THREE.PlaneGeometry(17, BAY), new THREE.MeshBasicMaterial({ color: 0x1b1613 }));
      m.material.userData.kit = 'lit';
      m.rotation.x = HP;
      m.position.set(7.6, ROOF_UNDER + 0.14, 0);
      const g = new THREE.Group();
      g.add(m);
      K.kind('screed', g, { fall: 'frame', shadow: false });
    }
    K.kind('beam', model((k) => {
      for (const y of [0, 0.46]) k.box('satin', 0x4e3a30, DEEP + 0.4, 0.03, 0.26, DEEP / 2, ROOF_UNDER - 0.5 + y, 0, 0, 0, 0, 0);
      k.box('satin', 0x4e3a30, DEEP + 0.4, 0.46, 0.022, DEEP / 2, ROOF_UNDER - 0.27, 0, 0, 0, 0, 0);
      for (let x = 1; x < DEEP; x += 1.8) k.box('satin', 0x4e3a30, 0.02, 0.44, 0.24, x, ROOF_UNDER - 0.27, 0, 0, 0, 0, 0);
    }), { fall: 'frame', shadow: false });
    // A column, in the two halves it'll be in: snapped across a bit below the middle, its concrete rough and its steel drawn out of it
    for (const up of [0, 1]) K.kind(`column${up}`, this.half(up === 1), { fall: 'frame' });
    // (where the blades take one out, this is all that's left of it)
    K.kind('stump', model((k) => {
      k.cyl('satin', 0x34302c, 0.2, 0.2, 0.9, 0, ROOF_UNDER - 0.45, 0, 0, 0, 0, 16);
    }), { fall: 'frame', shadow: false });
    K.kind('post', model((k) => {
      k.cyl('satin', 0x2b2724, 0.235, 0.235, CEIL, 0, CEIL / 2, 0, 0, 0, 0, 24, true);
      k.cyl('matte', 0x8d8981, 0.2, 0.2, CEIL - 0.02, 0, CEIL / 2, 0, 0, 0, 0, 16);
      for (const y of [0.05, 1.05, 3.02]) k.cyl('metal', 0xb08d4c, 0.245, 0.245, 0.035, 0, y, 0, 0, 0, 0, 24, true);
    }), { fall: 'wall', light: 0.6 });
    // And on this one: the rooms the other side of the offices' back wall, still stood there when it isn't
    for (let v = 0; v < 3; v++) K.kind(`beyond${v}`, model((k) => {
      const r = dice(131 + v * 23);
      k.box('matte', 0x43474c, 5, 0.06, BAY, 2.5, -0.035, 0, 0, 0, 0, 0);
      k.box('matte', 0x9b978e, 5, 0.05, BAY, 2.5, CEIL + 0.02, 0, 0, 0, 0, 0);
      k.box('matte', [0x8d9184, 0x8f8a7e, 0x868d90][v], 0.06, CEIL, BAY, 4.92, CEIL / 2, 0, 0, 0, 0, 0);
      k.box('satin', 0x55603f, 0.02, 0.07, BAY, 4.88, 1.1, 0, 0, 0, 0, 0);
      if (v !== 1) {
        k.box('matte', 0xa9a79e, 4.9, CEIL, 0.1, 2.5, CEIL / 2, 1.44, 0, 0, 0, 0);
        k.box('satin', 0x4a3022, 0.95, 2.1, 0.03, 1.4 + v * 0.9, 1.05, 1.375, 0, 0, 0, 0);
      }
      k.box('matte', 0x6d5a42, 0.8, 0.05, 1.6, 2.4, 0.74, -0.1, 0, r() * 0.3, 0, 0);
      for (const z of [-0.7, 0.5]) k.box('matte', 0x2b3138, 0.7, 0.7, 0.05, 2.4, 0.36, z, 0, 0, 0, 0);
      k.box('satin', 0x14171b, 0.05, 0.36, 0.6, 2.5, 1.02, -0.1, 0, 0.2, 0, 0);
      k.box('satin', 0x2b3138, 0.5, 0.09, 0.5, 1.5, 0.48, 0.1, 0, 0.6, 0, 0.02);
      k.box('satin', 0x2b3138, 0.08, 0.55, 0.46, 1.28, 0.8, 0.2, 0, 0.6, 0, 0.02);
      if (v === 1) for (let i = 0; i < 3; i++) k.box('satin', [0x5b656d, 0x4e575e, 0x66717a][i], 0.55, 1.35, 0.5, 4.6, 0.68, -0.9 + i * 0.54, 0, 0, 0, 0.01);
      if (v === 2) {
        k.box('satin', 0x4a3022, 0.36, 2.0, 1.2, 4.7, 1.0, 0.2, 0, 0, 0, 0);
        for (let i = 0; i < 16; i++) k.box('matte', [0x7a2a22, 0x24405c, 0x2f5540, 0xb09a5a][i % 4], 0.2, 0.26, 0.09 + r() * 0.05, 4.55, 0.36 + Math.floor(i / 4) * 0.44, -0.24 + (i % 4) * 0.26, 0, 0, 0, 0);
      }
      // (a lamp on the battery over its door)
      k.box('glow', 0xffc58a, 0.5, 0.02, 1.0, 2.4, CEIL - 0.02, -0.2, 0, 0, 0, 0);
    }), { fall: 'stays', shadow: false, far: 62 });
    // ---- Pictures, and their lights
    const sheet = artSheet();
    const artMat = new THREE.MeshStandardMaterial({ map: sheet.t, roughness: 0.55 });
    ART.forEach((a, i) => {
      const g = model((k) => {
        const f = i % 2 ? 0x9c7a3c : 0x17120f;
        for (const s of [-1, 1]) {
          k.box(i % 2 ? 'metal' : 'satin', f, a.w + 0.14, 0.07, 0.05, 0, s * (a.h / 2 + 0.035), 0.03, 0, 0, 0, 0.012);
          k.box(i % 2 ? 'metal' : 'satin', f, 0.07, a.h + 0.02, 0.05, s * (a.w / 2 + 0.035), 0, 0.03, 0, 0, 0, 0.012);
        }
        k.box('matte', 0x0f0d0c, a.w + 0.1, a.h + 0.1, 0.012, 0, 0, 0.008, 0, 0, 0, 0);
        k.in(0, a.h / 2 + 0.12, 0.02, 0, 0, 0, () => pictureLight(k, a.w * 0.42));
      });
      const c = sheet.cut[i];
      const q = new THREE.PlaneGeometry(a.w, a.h);
      const u = q.attributes.uv as THREE.BufferAttribute;
      for (let v = 0; v < 4; v++) u.setXY(v, c[0] + (c[2] - c[0]) * u.getX(v), c[1] + (c[3] - c[1]) * u.getY(v));
      const m = new THREE.Mesh(q, artMat);
      m.position.z = 0.022;
      g.add(m);
      K.kind(`art${i}`, g, { fall: 'thing', light: 1.3 });
    });
    {
      const g = model((k) => {
        k.box('metal', 0xb08d4c, 1.74, 0.46, 0.012, 0, 0, 0.012, 0, 0, 0, 0.004);
      });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.425), new THREE.MeshStandardMaterial({ map: signSheet(), roughness: 0.5 }));
      m.position.z = 0.02;
      g.add(m);
      K.kind('roofsign', g, { fall: 'thing' });
    }
    // ---- What's stood about in it
    const thing = (name: string, m: THREE.Object3D, light = 1): void => void K.kind(name, m, { fall: 'thing', light });
    thing('bench', model((k) => bench(k)));
    thing('lampstand', model((k) => floorLamp(k)), 1.2);
    thing('lowtable', model((k) => lowTable(k)));
    thing('sofa', model((k) => sofa(k, 0x5c2b22)), 0.8);
    thing('cooler', model((k) => cooler(k)));
    thing('exting', model((k) => extinguisher(k)));
    thing('notice', model((k) => noticeBoard(k)), 1.2);
    thing('clock', model((k) => wallClock(k)), 1.2);
    thing('exit', model((k) => exitBlade(k)), 1.2);
    thing('speaker', model((k) => speaker(k)));
    thing('plinth', model((k) => {
      // Somebody's bust, on its plinth
      k.box('satin', 0x26211d, 0.44, 0.08, 0.44, 0, 0.04, 0, 0, 0, 0, 0.01);
      k.box('satin', 0x322b26, 0.36, 0.92, 0.36, 0, 0.54, 0, 0, 0, 0, 0.01);
      k.box('metal', 0xb08d4c, 0.18, 0.07, 0.006, 0, 0.72, 0.183, 0, 0, 0, 0);
      k.box('satin', 0x26211d, 0.42, 0.05, 0.42, 0, 1.02, 0, 0, 0, 0, 0.01);
      const b = 0xa38a62;
      k.cyl('metal', b, 0.07, 0.1, 0.09, 0, 1.09, 0, 0, 0, 0, 18);
      k.ball('metal', b, 0.19, 0, 1.2, 0, 1.15, 0.55, 0.62, 18);
      k.cyl('metal', b, 0.055, 0.07, 0.14, 0, 1.33, 0.01, 0.12, 0, 0, 16);
      k.ball('metal', b, 0.105, 0, 1.47, 0.015, 0.88, 1.18, 1, 20);
      k.ball('metal', b, 0.03, 0, 1.455, 0.115, 0.7, 1.1, 1, 10);
      for (const s of [-1, 1]) {
        k.ball('metal', b, 0.02, s * 0.095, 1.47, 0.01, 0.5, 1.4, 1, 8);
        k.ball('metal', b, 0.028, s * 0.036, 1.495, 0.092, 1.2, 0.5, 0.6, 8);
      }
      k.ball('metal', b, 0.1, 0, 1.52, -0.01, 0.94, 0.9, 1.02, 16);
    }), 0.8);
    thing('planter', this.planter());
    thing('desk', this.deskSet(1), 0.9);
    thing('deskB', this.deskSet(-1), 0.9);
    thing('chair', taskChair(0x2b3138), 1.1);
    thing('screen', flatMonitor(new THREE.MeshStandardMaterial({ color: 0x0b1016, emissive: 0x4c7ea8, emissiveIntensity: 0.5, roughness: 0.3 })), 1.2);
    thing('copier', mfp(), 0.8);
    thing('sideboard', sideboard(1.4, 0.8, 0.42, 0x4a3022, 3));
    thing('shelf', this.bookcase());
    thing('board2', this.whiteboard(), 1.2);
    thing('rug', model((k) => {
      k.box('matte', 0x6a1f1c, 3.4, 0.016, 4.4, 0, 0.012, 0, 0, 0, 0, 0);
      k.box('matte', 0xb08a48, 3.1, 0.004, 4.1, 0, 0.021, 0, 0, 0, 0, 0);
      k.box('matte', 0x74241f, 2.98, 0.004, 3.98, 0, 0.0235, 0, 0, 0, 0, 0);
      for (let i = 0; i < 3; i++) for (const [w, c, y] of [[1.1, 0xb08a48, 0.026], [0.96, 0x1c3a34, 0.028], [0.34, 0xb08a48, 0.03]] as const) k.box('matte', c, w * 0.72, 0.004, w * 0.72, 0, y, (i - 1) * 1.28, 0, Math.PI / 4, 0, 0);
    }));
    // ---- What the new tenants have carried up here
    thing('crate', model((k) => {
      k.box('satin', 0x4c5338, 0.92, 0.42, 0.56, 0, 0.23, 0, 0, 0, 0, 0.012);
      k.box('satin', 0x3f452e, 0.95, 0.06, 0.59, 0, 0.45, 0, 0, 0, 0, 0.012);
      for (const s of [-1, 1]) {
        k.box('satin', 0x353a27, 0.05, 0.44, 0.6, s * 0.3, 0.23, 0, 0, 0, 0, 0.004);
        k.box('metal', G.steel, 0.07, 0.08, 0.02, s * 0.3, 0.38, 0.305, 0, 0, 0, 0.004);
        k.hose('matte', 0x8a7a54, [[s * 0.47, 0.32, -0.09], [s * 0.52, 0.27, 0], [s * 0.47, 0.32, 0.09]], 0.012, 8, 5);
        k.box('matte', 0x2a2520, 0.8, 0.03, 0.06, 0, 0.015, s * 0.2, 0, 0, 0, 0);
      }
      for (let i = 0; i < 3; i++) k.box('matte', 0xd8cda4, 0.2 - i * 0.05, 0.022, 0.002, -0.02, 0.3 - i * 0.045, 0.2815, 0, 0, 0, 0);
    }));
    thing('mess', model((k) => {
      k.box('satin', 0x8b7c66, 1.8, 0.04, 0.8, 0, 0.74, 0, 0, 0, 0, 0.012);
      k.box('metal', 0x8d9498, 1.82, 0.02, 0.82, 0, 0.72, 0, 0, 0, 0, 0);
      for (const s of [-1, 1]) {
        for (const q of [-1, 1]) k.rod('metal', 0x5b636b, [s * 0.8, 0.72, q * 0.3], [s * 0.72, 0, q * 0.34], 0.018, 7);
        k.rod('metal', 0x5b636b, [s * 0.76, 0.3, -0.32], [s * 0.76, 0.3, 0.32], 0.012, 6);
      }
      // Somebody's breakfast; a map with a mug on the corner of it; a magazine out of a rifle
      k.box('matte', 0xe6dfc8, 0.62, 0.003, 0.44, -0.2, 0.763, 0.05, 0, 0.12, 0, 0);
      for (const [x, z, a, l] of [[-0.3, 0.02, 0.4, 0.4], [-0.12, 0.1, -0.5, 0.3], [-0.2, 0.0, 1.3, 0.28]] as const) k.box('matte', 0x8a3a2c, l, 0.002, 0.012, x, 0.766, z, 0, a, 0, 0);
      k.cyl('satin', 0xe4e2da, 0.04, 0.035, 0.09, -0.45, 0.805, -0.1, 0, 0, 0, 14);
      k.cyl('satin', 0x2a5a8a, 0.04, 0.035, 0.09, 0.42, 0.805, 0.2, 0, 0, 0, 14);
      k.box('satin', 0x23272c, 0.05, 0.028, 0.2, 0.2, 0.775, -0.16, 0, 0.7, 0, 0.006);
      k.box('matte', 0xc9a25c, 0.14, 0.05, 0.1, 0.6, 0.785, -0.12, 0, 0.3, 0, 0.012);
    }), 1.1);
    thing('locker', model((k) => {
      for (const s of [-1, 0, 1]) {
        k.box('satin', s ? 0x5b6b64 : 0x52615b, 0.38, 1.86, 0.46, s * 0.385, 0.99, 0, 0, 0, 0, 0.006);
        for (let i = 0; i < 4; i++) k.box('matte', 0x1f2724, 0.2, 0.012, 0.004, s * 0.385, 1.66 + i * 0.035, 0.232, 0, 0, 0, 0);
        k.box('metal', G.steel, 0.02, 0.12, 0.03, s * 0.385 + 0.14, 1.05, 0.24, 0, 0, 0, 0.004);
        k.box('matte', 0xe0dac4, 0.12, 0.05, 0.003, s * 0.385 - 0.06, 1.52, 0.232, 0, 0, 0, 0);
      }
      k.box('satin', 0x33403b, 1.18, 0.06, 0.5, 0, 0.03, 0, 0, 0, 0, 0);
      // A vest hung off the end one's handle, a helmet up on top
      k.box('matte', 0x5a5138, 0.3, 0.42, 0.1, 0.4, 1.0, 0.31, 0.06, 0, 0.04, 0.05);
      k.ball('matte', 0x4a4a34, 0.14, -0.3, 1.98, 0, 1, 0.75, 1.1, 18);
    }));
    thing('rack', this.gunRack());
    thing('banner', this.banner(), 1.3);
    {
      const c = cv(256, 96, (g, w, h) => {
        g.fillStyle = '#0c3b22';
        g.fillRect(0, 0, w, h);
        g.fillStyle = '#d9ffe6';
        g.font = '800 66px "Segoe UI",Arial,sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('EXIT', w / 2, h / 2 + 3, 220);
      });
      const g = model((k) => k.box('satin', 0x1d2124, 0.62, 0.26, 0.06, 0, 0, 0, 0, 0, 0, 0.01));
      const lit = new THREE.MeshBasicMaterial({ map: tex(c), color: 0xbfffd6, toneMapped: false });
      lit.userData.kit = 'lit';
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.21), lit);
      m.position.z = 0.032;
      g.add(m);
      K.kind('exitlit', g, { fall: 'thing', shadow: false });
    }
    // ---- What gets in the way, put where it lands
    K.kind('girder', model((k) => {
      for (const y of [-0.15, 0.15]) k.box('satin', 0x5a4034, 4.6, 0.03, 0.24, 0, y, 0, 0, 0, 0, 0);
      k.box('satin', 0x513a2f, 4.6, 0.3, 0.02, 0, 0, 0, 0, 0, 0, 0);
      for (const x of [-1.8, -0.6, 0.6, 1.8]) k.box('satin', 0x513a2f, 0.02, 0.28, 0.22, x, 0, 0, 0, 0, 0, 0);
      for (const s of [-1, 1]) for (const y of [-0.08, 0.08]) k.bolt(s * 2.2, y, 0.012, 0.02, 0, 0, true);
      k.box('matte', 0x8d8981, 0.7, 0.26, 0.4, 2.1, 0.2, 0, 0.2, 0.3, 0.1, 0.05);
    }), { fall: 'thing', light: 0.5 });
    K.kind('chunk', model((k) => {
      const r = dice(63);
      for (let i = 0; i < 5; i++) k.box('matte', [0x8a867e, 0x77736c, 0x9a968d][i % 3], 0.3 + r() * 0.5, 0.18 + r() * 0.3, 0.3 + r() * 0.4, (r() - 0.5) * 0.5, 0.1 + r() * 0.3, (r() - 0.5) * 0.5, r(), r() * 3, r(), 0.05);
      k.hose('matte', 0x5a3524, [[0.1, 0.3, 0], [0.3, 0.6, 0.1], [0.5, 0.75, -0.05]], 0.012, 6, 4);
      k.hose('matte', 0x5a3524, [[-0.1, 0.3, 0.1], [-0.35, 0.5, 0.2], [-0.4, 0.72, 0.4]], 0.012, 6, 4);
    }), { fall: 'thing', light: 0.7 });
    K.kind('plant', this.plantUnit(), { fall: 'thing', light: 0.3 });
    {
      const under = new THREE.MeshStandardMaterial({ color: 0x9a958b, roughness: 0.95 });
      const r = dice(907);
      K.kind('slabA', shardModel(slabRing(r, 1.5, 1.2, 9), under, -1.5, 1.5, 401, 9), { fall: 'thing', light: 0.35 });
      K.kind('slabB', shardModel(slabRing(r, 0.95, 0.8, 7), under, -1, 1, 433, 6), { fall: 'thing', light: 0.45 });
      K.kind('heap', this.heap(under), { fall: 'thing', light: 0.3 });
    }
    K.kind('stackA', this.stackSide(0), { fall: 'thing', light: 0.5 });
    K.kind('stackB', this.stackSide(1), { fall: 'thing', light: 0.5 });
    K.kind('stackT', this.stackOver(), { fall: 'thing', light: 0.5 });
    {
      const g = model((k) => {
        k.cyl('satin', 0x24272b, 0.1, 0.11, 0.05, 0, 0, 0.025, HP, 0, 0, 18);
        for (let i = 0; i < 4; i++) k.in(0, 0, 0.09, 0, 0, (i * Math.PI) / 4, () => k.box('metal', G.gun, 0.23, 0.008, 0.008, 0, 0, 0.06, 0, 0, 0, 0));
      });
      const c = cv(8, 8, (x) => {
        x.fillStyle = '#fff';
        x.fillRect(0, 0, 8, 8);
      });
      this.beacon.map = tex(c);
      this.beacon.userData.kit = 'lit';
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 10), this.beacon);
      m.position.z = 0.09;
      g.add(m);
      K.kind('beacon', g, { fall: 'thing', shadow: false });
    }
  }

  /** What's come down through the ceiling, as a mound of it: the roof's concrete, the timber and the duct that were under it. */
  private heap(top: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const r = dice(311);
    for (let i = 0; i < 34; i++) {
      const x = (r() - 0.5) * 3.5;
      const z = (r() - 0.5) * 2.9;
      const h = 1.85 * (1 - (z / 1.9) ** 2) * (0.8 + 0.2 * Math.cos(x * 1.3 + 0.6));
      const a = 0.26 + r() * 0.5;
      const s = shardModel(slabRing(r, a, a * (0.55 + r() * 0.4), 5 + Math.floor(r() * 3)), top, -1, 1, 700 + i, i % 5 === 0 ? 3 : 0);
      s.position.set(x, 0.14 + h * (i < 12 ? r() * 0.5 : 0.55 + r() * 0.45), z);
      s.rotation.set((r() - 0.5) * 1.7, r() * 6, (r() - 0.5) * 1.7);
      g.add(s);
    }
    g.add(model((k) => {
      k.box('matte', 0x5a564f, 3.5, 1.1, 1.7, 0, 0.5, 0, 0, 0, 0, 0.1);
      k.box('matte', 0x5a564f, 2.8, 0.6, 1.0, 0.1, 1.2, 0, 0, 0, 0.05, 0.1);
      // The ceiling that was under it: slats, a length of duct, a light still on its flex
      for (let i = 0; i < 13; i++) k.box('satin', [0x8a6540, 0x7c5937, 0x93704a][i % 3], 1.1 + r() * 0.9, 0.05, 0.07, (r() - 0.5) * 2.6, 0.7 + r() * 1.3, (r() < 0.5 ? -1 : 1) * (0.4 + r() * 0.9), r(), r() * 3, (r() - 0.5) * 1.3, 0);
      k.box('metal', 0x8d9498, 0.6, 0.3, 1.9, -0.9, 1.5, 0.75, 0.5, 0.7, 0.25, 0.03);
      k.box('metal', 0x747b80, 0.66, 0.36, 0.03, -0.75, 1.62, 0.95, 0.5, 0.7, 0.25, 0);
      for (let i = 0; i < 7; i++) k.box('matte', 0xcfcdc4, 0.5 + r() * 0.5, 0.02, 0.4 + r() * 0.5, (r() - 0.5) * 3.2, 0.3 + r() * 1.4, (r() < 0.5 ? -1 : 1) * (0.7 + r() * 0.7), r() - 0.5, r() * 3, r() - 0.5, 0);
      for (let i = 0; i < 8; i++) {
        const x = (r() - 0.5) * 3;
        const z = (r() - 0.5) * 1.6;
        k.hose(i % 2 ? 'matte' : 'satin', [0x5a3524, 0x2a5ca6, 0x5a3524, 0xc8a02a][i % 4], [[x, 1.2, z], [x + (r() - 0.5) * 0.5, 1.8 + r() * 0.3, z + 0.1], [x + (r() - 0.5) * 1.1, 2.0 + r() * 0.5, z + (r() - 0.5) * 0.8]], 0.012, 7, 4);
      }
    }));
    return g;
  }

  /** Their rifles, stood up along it. */
  private gunRack(): THREE.Group {
    const g = model((k) => {
      for (const s of [-1, 1]) k.box('satin', 0x3a2c20, 0.06, 1.16, 0.3, s * 0.72, 0.58, 0, 0, 0, 0, 0.008);
      k.box('satin', 0x4a3828, 1.5, 0.1, 0.32, 0, 0.05, 0, 0, 0, 0, 0.008);
      k.box('satin', 0x4a3828, 1.44, 0.07, 0.06, 0, 0.86, -0.08, 0, 0, 0, 0.008);
      k.box('matte', 0x2a211a, 1.44, 0.9, 0.02, 0, 0.5, -0.14, 0, 0, 0, 0);
    });
    for (let i = 0; i < 5; i++) {
      const a = rackAK();
      // (muzzle up, leant back on the bar)
      const h = new THREE.Group();
      h.rotation.set(HP - 0.1, 0, 0);
      h.position.set(-0.54 + i * 0.27, 0.46, 0.02);
      h.add(a);
      g.add(h);
    }
    return g;
  }

  /** Whose floor it is now: paint, through a stencil, on somebody's dust sheet. */
  private banner(): THREE.Group {
    const W = 3.4;
    const H = 1.15;
    const c = cv(1360, 460, (g, w, h) => {
      const r = dice(311);
      g.fillStyle = '#6b6a4c';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(30,28,18,0.10)' : 'rgba(214,206,166,0.08)';
        g.fillRect(r() * w, r() * h, 1 + r() * 50, 1);
        g.fillRect(r() * w, r() * h, 1, 1 + r() * 40);
      }
      // Folds in it
      for (let i = 0; i < 9; i++) {
        const x = (i + 0.3 + r() * 0.5) * (w / 9);
        const gr = g.createLinearGradient(x - 30, 0, x + 30, 0);
        gr.addColorStop(0, 'rgba(0,0,0,0)');
        gr.addColorStop(0.45, 'rgba(0,0,0,0.26)');
        gr.addColorStop(0.55, 'rgba(255,250,214,0.16)');
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr;
        g.fillRect(x - 30, 0, 60, h);
      }
      g.textAlign = 'center';
      g.fillStyle = 'rgba(236,230,206,0.94)';
      g.font = '900 168px "Arial Black",Arial,sans-serif';
      g.fillText('DIAL CENTRAL', w / 2, 208, w - 130);
      g.font = '800 74px Arial,sans-serif';
      g.fillText('THIS FLOOR IS UNDER NEW MANAGEMENT', w / 2, 348, w - 190);
      // (the paint's thin, and the stencil had bridges in it)
      g.globalCompositeOperation = 'source-atop';
      for (let i = 0; i < 1500; i++) {
        g.fillStyle = `rgba(100,99,70,${r() * 0.55})`;
        g.fillRect(r() * w, r() * h, 1 + r() * 7, 1 + r() * 2.4);
      }
      g.fillStyle = 'rgba(104,103,74,0.95)';
      for (let i = 0; i < 26; i++) g.fillRect(60 + i * 49, 92, 4, 130);
    });
    const g = model((k) => {
      k.cyl('satin', 0x4a3828, 0.018, 0.018, W + 0.16, 0, H / 2 + 0.01, 0.02, 0, 0, HP, 9);
      for (const s of [-1, 1]) k.hose('matte', 0x8a7a54, [[s * (W / 2 + 0.05), H / 2 + 0.01, 0.02], [s * (W / 2 - 0.1), H / 2 + 0.16, 0.01], [s * (W / 2 - 0.24), H / 2 + 0.26, 0.005]], 0.007, 8, 4);
    });
    const p = new THREE.PlaneGeometry(W, H, 24, 4);
    const at = p.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) at.setZ(i, 0.03 + 0.022 * Math.sin(at.getX(i) * 6.2) * (0.5 - at.getY(i) / H));
    p.computeVertexNormals();
    g.add(new THREE.Mesh(p, new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.95 })));
    return g;
  }

  /** Something set down in a stack: there, turned so. */
  private set(g: THREE.Group, o: THREE.Object3D, x: number, y: number, z: number, ry = 0, over = false): void {
    const h = new THREE.Group();
    o.rotation.y = ry;
    h.add(o);
    // (upside down, on its own top)
    if (over) h.rotation.x = Math.PI;
    h.position.set(x, y, z);
    g.add(h);
  }

  /** Boxes of somebody's files, packed for the move. */
  private boxes(k: GK, x: number, y: number, z: number, n: number, r: () => number): void {
    let h = y;
    for (let i = 0; i < n; i++) {
      const t = (r() - 0.5) * 0.3;
      const d = 0.27;
      const px = x + (r() - 0.5) * 0.06;
      k.box('matte', [0xa98a5e, 0x9c7d52, 0xb39468][i % 3], 0.4, d, 0.33, px, h + d / 2, z, 0, t, 0, 0.006);
      k.box('matte', 0xe6e0cf, 0.18, 0.09, 0.332, px, h + d * 0.5, z, 0, t, 0, 0);
      k.box('matte', 0x8c6f47, 0.412, 0.05, 0.342, px, h + d - 0.02, z, 0, t, 0, 0.004);
      h += d;
    }
  }

  /** Desks stacked to the ceiling, out of the way of the new carpet: one turned end on (0), or two abreast (1). */
  private stackSide(wide: number): THREE.Group {
    const g = new THREE.Group();
    const r = dice(wide ? 551 : 523);
    const j = (k = 0.05): number => (r() - 0.5) * 2 * k;
    if (!wide) {
      this.set(g, workDesk(1.7, 0.8), 0, 0, 0, HP + j(0.03));
      this.set(g, workDesk(1.7, 0.8, 0.72, 0x7a6448), j(), 1.45, 0, HP + j(), true);
      this.set(g, workDesk(1.7, 0.8), j(), 1.46, 0.04, HP + j(0.09));
      this.set(g, taskChair(0x2b3138), 0.05, 2.2, 0.35, r() * 6);
      g.add(model((k) => {
        this.boxes(k, -0.1, 2.19, -0.45, 3, r);
        this.boxes(k, 0.25, 2.19, -0.05, 2, r);
      }));
    } else {
      for (const s of [-1, 1]) {
        this.set(g, workDesk(1.7, 0.8), -0.12 + j(), 0, s * 0.44, j(0.04) + (s > 0 ? 0 : Math.PI));
        this.set(g, workDesk(1.7, 0.8, 0.72, 0x7a6448), -0.08 + j(), 1.45, s * 0.44, j(0.06), true);
        this.set(g, workDesk(1.7, 0.8), -0.1 + j(0.09), 1.46, s * 0.43, j(0.08) + (s > 0 ? 0 : Math.PI));
      }
      this.set(g, taskChair(0x2b3138), -0.5, 2.2, 0.4, 1.1);
      this.set(g, taskChair(0x3a2f2a), 0.35, 2.95, -0.3, 0.4, true);
      g.add(model((k) => {
        this.boxes(k, 0.3, 2.19, 0.5, 3, r);
        this.boxes(k, -0.65, 2.19, -0.5, 3, r);
        this.boxes(k, -0.2, 2.19, -0.4, 2, r);
        // The old carpet, rolled up, stood on its end
        for (const [x, z, a] of [[0.9, 0.5, 0.03], [0.88, 0.16, -0.02], [0.92, -0.2, 0.04], [0.88, -0.55, -0.03]]) {
          k.cyl('matte', 0x3f474f, 0.15, 0.15, 2.7, x, 1.36, z, a, 0, a * 0.6, 14);
          k.cyl('matte', 0x23272c, 0.09, 0.09, 0.01, x, 2.72, z, a, 0, a * 0.6, 12);
        }
      }));
    }
    return g;
  }

  /** The ones laid across from cabinet to cabinet between them: a metre and a bit under them, and dark. */
  private stackOver(): THREE.Group {
    const g = new THREE.Group();
    const r = dice(577);
    const j = (k = 0.05): number => (r() - 0.5) * 2 * k;
    g.add(model((k) => {
      for (const s of [-1, 1]) for (const z of [-0.45, 0.45]) {
        const x = s * 1.15;
        k.box('satin', z > 0 ? 0x5b656d : 0x4e575e, 0.45, 1.13, 0.84, x, 0.566, z, 0, 0, 0, 0.01);
        for (let i = 0; i < 3; i++) {
          k.box('satin', z > 0 ? 0x66717a : 0x59636b, 0.41, 0.34, 0.012, x, 0.21 + i * 0.36, z + Math.sign(z) * 0.422, 0, 0, 0, 0.006);
          k.box('metal', G.steel, 0.14, 0.02, 0.03, x, 0.27 + i * 0.36, z + Math.sign(z) * 0.44, 0, 0, 0, 0.004);
          k.box('matte', 0xe6e0cf, 0.09, 0.05, 0.004, x, 0.33 + i * 0.36, z + Math.sign(z) * 0.43, 0, 0, 0, 0);
        }
      }
    }));
    for (const s of [-1, 1]) {
      this.set(g, workDesk(2.5, 0.82, 0.72, s > 0 ? 0x8f7a5e : 0x7a6448), j(0.04), 1.86, s * 0.45, j(0.03), true);
      this.set(g, workDesk(1.7, 0.8), s * 0.3 + j(), 1.86, s * 0.42, j(0.12) + (s > 0 ? 0 : Math.PI));
    }
    this.set(g, taskChair(0x2b3138), -0.75, 1.22, 0.42, 2.0);
    this.set(g, taskChair(0x2b3138), 0.2, 2.6, 0.3, 0.7);
    g.add(model((k) => {
      this.boxes(k, 0.75, 1.2, 0.42, 2, r);
      this.boxes(k, 0.9, 1.86, 0.4, 4, r);
      this.boxes(k, -0.95, 1.86, -0.35, 4, r);
      this.boxes(k, -0.3, 2.58, -0.4, 1, r);
      this.boxes(k, -0.95, 1.86, 0.4, 3, r);
      this.boxes(k, 1.0, 1.86, -0.35, 3, r);
    }));
    return g;
  }

  /** The way through the desks stopped up with stacks of them, but for a hole he can get down and through. */
  private stacks(z: number): void {
    const K = this.kit;
    const mid = 6.55;
    const gap = 0.925;
    const lo = z - 0.95;
    const hi = z + 0.95;
    this.walls.set(K.put('stackA', 4.62, 0, z), this.wall(WALL_X, mid - gap, 0, CEIL, lo, hi));
    this.walls.set(K.put('stackT', mid, 0, z), this.wall(mid - gap, mid + gap, 1.13, CEIL, lo, hi));
    this.walls.set(K.put('stackB', 8.95, 0, z), this.wall(mid + gap, DEEP, 0, CEIL, lo, hi));
    this.proxy(mid - gap - WALL_X, CEIL, 1.7, (WALL_X + mid - gap) / 2, CEIL / 2, z, 'wood');
    this.proxy(DEEP - mid - gap, CEIL, 1.7, (DEEP + mid + gap) / 2, CEIL / 2, z, 'wood');
    this.proxy(gap * 2, CEIL - 1.13, 1.7, mid, (CEIL + 1.13) / 2, z, 'wood');
  }

  private planter(): THREE.Group {
    const g = model((k) => {
      k.box('satin', 0x2a2521, 0.56, 0.62, 0.56, 0, 0.31, 0, 0, 0, 0, 0.02);
      k.box('metal', 0xb08d4c, 0.575, 0.02, 0.575, 0, 0.56, 0, 0, 0, 0, 0);
      k.box('matte', 0x2a1e16, 0.5, 0.03, 0.5, 0, 0.61, 0, 0, 0, 0, 0);
      const r = dice(17);
      // Long leaves, arching over
      for (let i = 0; i < 22; i++) {
        const a = i * 2.399;
        const up = 0.55 + r() * 0.75;
        const out = 0.16 + r() * 0.42;
        const pts: number[] = [];
        const w = 0.035 + r() * 0.02;
        const at = (u: number): THREE.Vector3 => V(Math.cos(a) * out * u * (0.5 + u * 0.7), 0.62 + up * Math.sin(u * 1.9) * 0.98, Math.sin(a) * out * u * (0.5 + u * 0.7));
        const side = V(-Math.sin(a), 0, Math.cos(a));
        for (let j = 0; j < 5; j++) {
          const u0 = j / 5;
          const u1 = (j + 1) / 5;
          const wd = (u: number): number => w * Math.sin(Math.min(1, u * 1.25 + 0.14) * Math.PI * 0.93) + 0.002;
          const A = at(u0);
          const B = at(u1);
          const a0 = A.clone().addScaledVector(side, wd(u0));
          const a1 = A.clone().addScaledVector(side, -wd(u0));
          const b0 = B.clone().addScaledVector(side, wd(u1));
          const b1 = B.clone().addScaledVector(side, -wd(u1));
          for (const q of [a0, a1, b0, a1, b1, b0, a0, b0, a1, a1, b0, b1]) pts.push(q.x, q.y, q.z);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        geo.computeVertexNormals();
        k.add('satin', [0x2f5a2c, 0x3b6a34, 0x274c28, 0x4a7a3a][i % 4], geo);
      }
    });
    return g;
  }

  private deskSet(side: number): THREE.Group {
    const g = new THREE.Group();
    g.add(workDesk(1.7, 0.8));
    const scr = flatMonitor(new THREE.MeshStandardMaterial({ color: 0x0b1016, emissive: 0x54809f, emissiveIntensity: 0.6, roughness: 0.3 }));
    scr.position.set(side * 0.2, 0.72, -0.18);
    scr.rotation.y = side * 0.12;
    g.add(scr);
    g.add(
      model((k) => {
        k.box('satin', 0x1c1f23, 0.42, 0.02, 0.14, side * 0.2, 0.74, 0.14, 0, 0, 0, 0.004);
        for (let i = 0; i < 4; i++) k.box('satin', 0x34383e, 0.38, 0.006, 0.022, side * 0.2, 0.752, 0.1 + i * 0.027, 0, 0, 0, 0);
        k.box('matte', 0xe9e6da, 0.21, 0.03, 0.29, side * -0.42, 0.745, 0.05, 0, 0.2, 0, 0);
        k.box('matte', 0xf2efe4, 0.21, 0.004, 0.29, side * -0.4, 0.763, 0.06, 0, -0.1, 0, 0);
        k.cyl('satin', side > 0 ? 0xa8362a : 0x2a5a8a, 0.04, 0.036, 0.09, side * -0.68, 0.775, -0.12, 0, 0, 0, 14);
        k.box('satin', 0x17191c, 0.2, 0.05, 0.18, side * -0.62, 0.755, -0.25, 0.1, side * 0.3, 0, 0.01);
        // The screen between this one and the next
        k.box('matte', 0x5d6a74, 1.7, 0.5, 0.03, 0, 0.98, -0.42, 0, 0, 0, 0.004);
        k.box('metal', G.gun, 1.72, 0.02, 0.04, 0, 1.24, -0.42, 0, 0, 0, 0);
        for (const [x, y, c] of [[-0.55, 1.05, 0xf2e27a], [-0.42, 0.96, 0xf0a8b8], [0.62, 1.04, 0xe9e6da]] as const) k.box('matte', c, 0.09, 0.09, 0.002, x, y, -0.403, 0, 0, 0.06, 0);
      })
    );
    return g;
  }

  private bookcase(): THREE.Group {
    return model((k) => {
      const r = dice(29);
      const w = 1.3;
      const h = 2.1;
      const d = 0.34;
      const c = 0x4a3022;
      for (const s of [-1, 1]) k.box('satin', c, 0.03, h, d, s * (w / 2), h / 2, 0, 0, 0, 0, 0);
      k.box('matte', 0x2e1f17, w, h, 0.012, 0, h / 2, -d / 2 + 0.006, 0, 0, 0, 0);
      for (let i = 0; i <= 5; i++) k.box('satin', c, w, 0.03, d, 0, 0.05 + i * 0.405, 0, 0, 0, 0, 0);
      for (let i = 0; i < 5; i++) {
        let x = -w / 2 + 0.03;
        while (x < w / 2 - 0.1) {
          const t = 0.025 + r() * 0.045;
          const bh = 0.24 + r() * 0.1;
          if (r() < 0.9) k.box('matte', [0x7a2a22, 0x24405c, 0x2f5540, 0xb09a5a, 0x3b3f46, 0xcfc6b0, 0x5a3a66][Math.floor(r() * 7)], t - 0.003, bh, 0.22, x + t / 2, 0.066 + i * 0.405 + bh / 2, -0.03, 0, 0, r() < 0.12 ? 0.16 : 0, 0);
          else x += 0.12;
          x += t;
        }
      }
    });
  }

  private whiteboard(): THREE.Group {
    const g = model((k) => {
      for (const s of [-1, 1]) {
        k.box('metal', G.steel, 1.86, 0.03, 0.03, 0, s * 0.56, 0.015, 0, 0, 0, 0.004);
        k.box('metal', G.steel, 0.03, 1.1, 0.03, s * 0.915, 0, 0.015, 0, 0, 0, 0.004);
      }
      k.box('metal', G.steel, 0.9, 0.012, 0.07, 0, -0.575, 0.05, 0, 0, 0, 0);
      for (const [x, c] of [[-0.2, 0xb02a22], [-0.05, 0x1d3f8a], [0.12, 0x2f7a4a]] as const) k.cyl('satin', c, 0.009, 0.009, 0.12, x, -0.56, 0.055, 0, 0, HP, 8);
    });
    const c = cv(512, 312, (x, w, h) => {
      x.fillStyle = '#eef0ee';
      x.fillRect(0, 0, w, h);
      x.font = '700 30px "Segoe Print","Comic Sans MS",cursive';
      x.fillStyle = '#b3271e';
      x.fillText('DAYS SINCE LAST INCIDENT', 24, 46, 464);
      x.font = '700 118px "Segoe Print","Comic Sans MS",cursive';
      x.fillStyle = '#1b2f63';
      x.fillText('0', 60, 190);
      x.font = '700 24px "Segoe Print","Comic Sans MS",cursive';
      x.fillStyle = '#23262b';
      ['1. new carpet (AGAIN)', '2. windows — "bulletproof"??', '3. who is Ravi'].forEach((t, i) => x.fillText(t, 176, 120 + i * 42, 320));
      x.strokeStyle = '#b3271e';
      x.lineWidth = 4;
      x.beginPath();
      x.ellipse(300, 196, 130, 26, -0.03, 0, 7);
      x.stroke();
      x.strokeStyle = '#2f7a4a';
      x.beginPath();
      x.moveTo(40, 286);
      for (let i = 0; i < 9; i++) x.lineTo(40 + i * 54, 286 - (i % 2 ? 16 : 0) - (i < 5 ? i * 9 : (9 - i) * 9));
      x.stroke();
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.1), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.4 }));
    m.position.z = 0.012;
    g.add(m);
    return g;
  }

  /** What comes through from the roof: an air-handling unit, the size of a van, its fans and its grilles. */
  private plantUnit(): THREE.Group {
    return model((k) => {
      k.box('satin', 0x8a9298, 3.4, 1.7, 2.0, 0, 0.95, 0, 0, 0, 0, 0.03);
      for (const s of [-1, 1]) {
        k.box('metal', 0x4a5056, 3.5, 0.16, 0.14, 0, 0.08, s * 0.9, 0, 0, 0, 0.01);
        for (const x of [-1.1, 0, 1.1]) {
          k.box('satin', 0x767e84, 1.0, 1.4, 0.03, x, 0.95, s * 1.01, 0, 0, 0, 0.01);
          for (let i = 0; i < 9; i++) k.box('satin', 0x59616a, 0.86, 0.06, 0.05, x, 0.42 + i * 0.13, s * 1.03, s * 0.5, 0, 0, 0);
        }
        k.box('satin', 0xd8a02a, 3.42, 0.1, 0.02, 0, 1.72, s * 1.005, 0, 0, 0, 0);
      }
      for (const x of [-0.85, 0.85]) {
        k.cyl('satin', 0x5b636b, 0.72, 0.78, 0.22, x, 1.9, 0, 0, 0, 0, 26, true);
        k.cyl('matte', 0x0d0f11, 0.7, 0.7, 0.02, x, 1.84, 0, 0, 0, 0, 24);
        for (let i = 0; i < 6; i++) k.in(x, 1.9, 0, 0, (i * Math.PI) / 3, 0, () => k.box('metal', 0x3a4046, 0.62, 0.02, 0.2, 0.34, 0, 0, 0.4, 0, 0, 0));
        for (const rr of [0.25, 0.48, 0.7]) k.ring('metal', 0x9aa2a8, rr, 0.01, x, 2.01, 0, HP, 0, 0, 24, 4);
      }
      k.cyl('metal', 0x9aa2a8, 0.2, 0.2, 1.1, 1.9, 1.2, 0.4, 0, 0, HP, 16, true);
      k.hose('satin', 0x24272b, [[-1.7, 0.6, 0.3], [-2.2, 0.5, 0.4], [-2.5, 0.9, 0.2], [-2.6, 1.6, 0.3]], 0.05, 14, 7);
      k.box('matte', 0x8d8981, 1.4, 0.3, 1.0, -1.3, -0.02, 0.8, 0.1, 0.4, 0.2, 0.06);
      k.box('matte', 0x7a766e, 1.0, 0.3, 1.3, 1.2, 0.0, -0.9, -0.1, 0.2, -0.15, 0.06);
      k.print('danger', 0.4, 0.32, 0, 1.2, 1.062);
    });
  }

  // -------------------------------------------------------------- the floor

  /** The corridor's floor, for the halls. */
  private runner!: THREE.Material;
  private hallsOpen = true;

  private floors(): (x: number, z: number) => Part | null {
    const K = this.kit;
    const gf = galleryFloor();
    const e = atriumReflection();
    const mats = [
      insideLight(new THREE.MeshStandardMaterial({ map: gf.map, roughnessMap: gf.rough, roughness: 1, envMap: e, envMapIntensity: 0.25 })),
      insideLight(new THREE.MeshStandardMaterial({ map: officeFloor(), roughness: 0.95 }))
    ];
    this.runner = mats[0];
    const more = officeFloor();
    more.repeat.set(2, 1);
    mats.push(insideLight(new THREE.MeshStandardMaterial({ map: more, roughness: 0.95 })));
    const zones = [
      { x0: -0.1, x1: WALL_X, set: cracks(-0.1, WALL_X, 3, 2, 5) },
      { x0: WALL_X, x1: DEEP + 0.1, set: cracks(WALL_X, DEEP + 0.1, 4, 2, 11) },
      { x0: DEEP + 0.1, x1: WIDE + 0.1, set: cracks(DEEP + 0.1, WIDE + 0.1, 8, 2, 29) }
    ];
    const CELL = 0.125;
    const nz = Math.round(BAY / CELL);
    const grids = zones.map((zn, zi) => {
      zn.set.forEach((s, i) => K.kind(`floor${zi}_${i}`, shardModel(s, mats[zi], zn.x0, zn.x1, 100 + zi * 50 + i), { fall: 'floor', light: 0.8 }));
      // Which bit of it's at each spot of a bay (nearest middle: that's what the cells are), and whether it's the next bay's
      const nx = Math.ceil((zn.x1 - zn.x0) / CELL);
      const grid = new Int16Array(nx * nz);
      for (let ix = 0; ix < nx; ix++) for (let iz = 0; iz < nz; iz++) {
        const x = zn.x0 + (ix + 0.5) * CELL;
        const z = (iz + 0.5) * CELL;
        let best = 1e9;
        let is = 0;
        zn.set.forEach((s, i) => {
          for (const k of [-1, 0, 1]) {
            const d = (s.at.x - x) ** 2 + (s.at.y + k * BAY - z) ** 2;
            if (d < best) {
              best = d;
              is = i * 3 + (k + 1);
            }
          }
        });
        grid[ix * nz + iz] = is;
      }
      return { nx, grid };
    });
    // (and the first of the bay before it, so that edge is whole: those stay where they are)
    for (const zi of [0, 1]) zones[zi].set.forEach((s, i) => {
      if (s.at.y < BAY / 2) this.edge.add(K.put(`floor${zi}_${i}`, s.at.x, 0, s.at.y));
    });
    const at: Part[][][] = zones.map(() => []);
    for (let b = 0; b < BAYS; b++) {
      const z = -(b + 1) * BAY;
      zones.forEach((zn, zi) => {
        if (zi === 2 && !innerAt(b)) return;
        at[zi][b] = zn.set.map((s, i) => K.put(`floor${zi}_${i}`, s.at.x, 0, z + s.at.y));
        this.shards[b].push(...at[zi][b]);
      });
    }
    return (x, z) => {
      const zi = x < WALL_X ? 0 : x < DEEP + 0.1 ? 1 : 2;
      const zn = zones[zi];
      if (x < zn.x0 || x > zn.x1 || z > 0 || z < END_Z) return null;
      const b = Math.min(BAYS - 1, Math.floor(-z / BAY));
      if (zi === 2 && !innerAt(b)) return null;
      const lz = z + (b + 1) * BAY;
      const g = grids[zi];
      const ix = Math.min(g.nx - 1, Math.floor((x - zn.x0) / CELL));
      const iz = Math.min(nz - 1, Math.max(0, Math.floor(lz / CELL)));
      const c = g.grid[ix * nz + iz];
      const bb = b - ((c % 3) - 1);
      return at[zi][zi === 2 ? Math.max(INNER.at, Math.min(INNER.at + INNER.n - 1, bb)) : Math.max(0, Math.min(BAYS - 1, bb))][Math.floor(c / 3)];
    };
  }

  private readonly edge = new Set<Part>();

  // ------------------------------------------------------------ a bay of it

  /** Something he can't walk through. */
  private wall(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, inBay = true): Collider {
    const c: Collider = { box: new THREE.Box3(V(x0, y0, Math.min(z0, z1)), V(x1, y1, Math.max(z0, z1))) };
    this.colliders.push(c);
    if (inBay) this.byBay[Math.max(0, Math.min(BAYS - 1, Math.floor(-(z0 + z1) / 2 / BAY)))].push(c);
    return c;
  }

  /** For bullets: a box, seen by nothing else. */
  private proxy(w: number, h: number, d: number, x: number, y: number, z: number, surface = 'wall'): void {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.proxyMat);
    m.position.set(x, y, z);
    m.visible = false;
    m.userData.surface = surface;
    m.userData.bay = Math.floor(-z / BAY);
    m.updateMatrixWorld();
    this.group.add(m);
    this.shootables.push(m);
  }

  /** 1.5 m of a wall with its middle at (x, z), its face turned `ry`; walked into, and shot. */
  private panel(kind: string, x: number, z: number, ry: number, thick = 0.22): Part {
    const p = this.kit.put(kind, x, 0, z, ry);
    const along = Math.abs(Math.sin(ry)) > 0.5;
    const hx = along ? thick / 2 : 0.75;
    const hz = along ? 0.75 : thick / 2;
    this.walls.set(p, this.wall(x - hx, x + hx, 0, CEIL, z - hz, z + hz));
    return p;
  }

  private bay(s: Section, i: number): void {
    const K = this.kit;
    const r = this.rnd;
    const b = s.at + i;
    const z0 = -b * BAY;
    const zc = z0 - BAY / 2;
    const zs = [z0 - 0.75, z0 - 2.25];
    const last = i === s.n - 1;
    const forkOpen = s.type === 'fork' && (i === 0 || i === 4 || last);
    const inner = s.type === 'inner';
    const back = inner ? WIDE : DEEP;
    const midWall = s.type === 'hall' || s.type === 'end' || s.type === 'guns' || inner || (s.type === 'fork' && !forkOpen);
    // ---- The front
    for (const z of [z0, z0 - 1.5]) K.put('fin', 0, 0, z, HP);
    K.put('rails', 0, 0, zc, HP);
    for (const z of zs) {
      this.panes.push(K.put('pane', 0, 0, z, HP));
      this.jags.push(K.put('jag', 0, 0, z, HP, { s: 1e-4 }));
    }
    if (b % 4 === 2) {
      const c = this.wall(0.27, 0.73, 0, CEIL, z0 - 0.23, z0 + 0.23);
      if (s.ev === 'rotor') {
        K.put('stump', 0.5, 0, z0);
        this.walls.set(K.put('post', 0.5, 0, z0), c);
      } else this.column(0.5, z0);
      this.proxy(0.44, CEIL, 0.44, 0.5, CEIL / 2, z0, 'stone');
    }
    // ---- The back wall of the offices
    for (const z of zs) this.panel('plaster', back, z, -HP);
    // ---- Overhead
    for (const z of zs) for (const x of [0.98, 2.94]) K.put('timber', x, CEIL, z, HP * 2, { s: [1, 1, 1] });
    K.put('strip', 1.96, CEIL - 0.03, zc, HP);
    if (s.type === 'hall' || s.type === 'end' ? r() < 0.6 : true) {
      for (const z of zs) for (let k = 0; k < (inner ? 12 : 4); k++) K.put((k % 4 === 1 || k % 4 === 2) && z === zs[b % 2] ? 'lamp' : 'tile', 4.8 + k * 1.47, CEIL, z, 0, { s: [1, 1, 1.04] });
    }
    K.put('duct', b % 2 ? 1.1 : 1.12, 3.5, zc);
    K.put('pipes', 3.0, 3.5, zc);
    K.put('pipes', 7.2, 3.55, zc);
    // (rolled up out of sight till what's under them goes)
    this.wires.push(K.put('wires', 1.2 + r() * 2.2, 3.86, z0 - r() * 3, r() * 6, { s: [1, 0.12, 1] }));
    if (r() < 0.6) this.wires.push(K.put('wires', 5 + r() * 4, 3.86, z0 - r() * 3, r() * 6, { s: [1, 0.12, 1] }));
    for (let k = 0; k < ROOF_AT.length - 1; k++) K.put(`slab${k}`, (ROOF_AT[k] + ROOF_AT[k + 1]) / 2, 0, zc);
    if (s.ev === 'rotor') K.put('screed', 0, 0, zc);
    if (b % 2 === 0) K.put('beam', 0, 0, z0);
    if (inner) {
      for (let k = 0; k < ROOF_IN.length - 1; k++) K.put(`slabIn${k}`, (ROOF_IN[k] + ROOF_IN[k + 1]) / 2, 0, zc);
      K.put('beam', DEEP + 0.4, 0, z0);
      for (const x of [12.6, 18.6]) K.put('pipes', x, 3.55, zc);
      K.put('duct', 15.4, 3.5, zc);
      if (r() < 0.7) this.wires.push(K.put('wires', 12 + r() * 9, 3.86, z0 - r() * 3, r() * 6, { s: [1, 0.12, 1] }));
    }
    K.put(`beyond${(b * 2 + (b >> 2)) % 3}`, back + 0.12, 0, zc);
    // ---- For bullets
    this.proxy(back + 0.4, 0.2, BAY, back / 2, -0.1, zc, 'carpet');
    this.proxy(back + 0.4, 0.2, BAY, back / 2, CEIL + 0.12, zc, 'wall');
    this.proxy(0.2, CEIL, BAY, back + 0.02, CEIL / 2, zc);
    if (inner) this.inside(i, z0);
    // ---- The corridor's wall
    const gate = (s.type === 'guns' && (i === 1 || i === s.n - 2)) || (inner && (i === 1 || last));
    if (midWall && gate) this.gate(WALL_X - 0.02, zc, -HP, i === 1 ? 1 : -1);
    else if (midWall) {
      this.proxy(0.16, CEIL, BAY, WALL_X, CEIL / 2, zc, 'wood');
      const doorBay = (s.type === 'hall' || s.type === 'end') && i % 3 === 1 && !(s.type === 'end' && i > 8);
      zs.forEach((z, h) => {
        if (doorBay && h === 0) {
          K.put('doorway', WALL_X - 0.02, 0, z, -HP);
          // (hinged on its left as he comes to it; pushed out into the corridor)
          const leaf = K.put('leaf', WALL_X - 0.05, 0.01, z - 0.495, -HP);
          this.doors.push({ z, leaf, open: 0, want: 0 });
          this.walls.set(leaf, this.wall(WALL_X - 0.12, WALL_X + 0.12, 0, CEIL, z - 0.75, z + 0.75));
        } else this.panel(s.type === 'fork' ? (h ? 'slats' : 'walnut') : Math.floor(b / 2) % 2 ? 'slats' : 'walnut', WALL_X - 0.02, z, -HP);
      });
      // What's on it, and stood along it (nothing where the blades come in: he's told to keep to this side, and it's clear for him)
      const rotor = SECTIONS.find((q) => q.ev === 'rotor')!.at;
      const clear = (b >= rotor - 4 && b < rotor + 7) || s.type === 'guns' || inner;
      if (!doorBay) {
        const wide = b % 2 === 0;
        const a = (Math.floor(b / 1.5) * 2 + (wide ? 0 : 1)) % 6;
        if (i % 3 === 0 || s.type === 'fork') {
          K.put(`art${a}`, WALL_X - 0.045, 1.72, zc, -HP);
          if (r() < 0.5 && !clear) this.stand('sideboard', 3.66, zc, -HP, 0.44, 1.4, 0.84);
        } else if (clear) {
          if (b % 5 === 3) r();
        } else if (b % 5 === 1) this.stand('plinth', 3.62, zs[0], -HP, 0.46, 0.46, 1.6);
        else if (b % 5 === 3) this.stand('planter', 3.58, zs[1], r() * 6, 0.56, 0.56, 1.0);
        else if (b % 5 === 4) this.stand('bench', 3.6, zc, -HP, 0.7, 1.7, 0.7);
      } else if (r() < 0.6) K.put('exting', WALL_X - 0.03, 0, zs[1], -HP);
    }
    if (i === 0 && s.type !== 'lobby') K.put('exit', 2, CEIL, z0 - 0.3);
    if (b % 7 === 3) K.put('speaker', 3.3, CEIL, zc);
    if (midWall && b % 3 === 2) K.put('beacon', WALL_X - 0.03, 2.62, zs[1] - 0.72, -HP);
    if ((s.type === 'open' || s.type === 'fork') && b % 3 === 0) K.put('beacon', DEEP - 0.07, 2.62, zs[0], -HP);
    // ---- Behind it
    if (s.type === 'hall' || s.type === 'end') this.office(b, i, s, zc);
    else if (s.type === 'fork' || s.type === 'open') this.desks(b, i, s, zc);
    else if (s.type === 'guns') this.lounge(i, z0);
    // ---- The walls across, where rooms give on to open floor
    const cross = (z: number): void => {
      for (let k = 0; k < 4; k++) this.panel(k % 2 ? 'plaster' : 'glazed', WALL_X + 0.75 + k * 1.5, z, 0);
      this.proxy(DEEP - WALL_X, CEIL, 0.14, (DEEP + WALL_X) / 2, CEIL / 2, z);
    };
    if ((s.type === 'hall' || s.type === 'end' || s.type === 'guns') && i === 0) cross(z0);
    if (s.type === 'hall' && last) cross(z0 - BAY);
  }

  /** Double doors, there: in a wall that faces `ry`. They open away from its face (1), or toward it (−1). */
  private gate(x: number, z: number, ry: number, way: number): Gate {
    const K = this.kit;
    const p = K.put('gate', x, 0, z, ry);
    const a = V(Math.cos(ry), 0, -Math.sin(ry));
    const leaf = (s: number): Part => K.put('leaf', x + a.x * s * 0.85 + (a.z ? 0.05 : 0), 0.01, z + a.z * s * 0.85 - (a.x ? 0.05 : 0), s < 0 ? ry : ry + Math.PI, { s: [0.86, 1, 1] });
    const box = (from: number, to: number, y0: number, y1: number): Collider => {
      const q = [V(x, 0, z).addScaledVector(a, from), V(x, 0, z).addScaledVector(a, to)];
      const tx = Math.abs(a.z) > 0.5 ? 0.11 : 0;
      const tz = tx ? 0 : 0.11;
      return this.wall(Math.min(q[0].x, q[1].x) - tx, Math.max(q[0].x, q[1].x) + tx, y0, y1, Math.min(q[0].z, q[1].z) - tz, Math.max(q[0].z, q[1].z) + tz);
    };
    this.walls.set(p, box(-1.5, -0.86, 0, CEIL));
    const shut = box(-0.86, 0.86, 0, 2.25);
    this.more.set(p, [box(0.86, 1.5, 0, CEIL), box(-0.86, 0.86, 2.25, CEIL), shut]);
    for (const s of [-1, 1]) {
      const at = V(x, 0, z).addScaledVector(a, s * 1.18);
      this.proxy(a.x ? 0.64 : 0.16, CEIL, a.x ? 0.16 : 0.64, at.x, CEIL / 2, at.z, 'wood');
    }
    const g: Gate = { x, z, ry, leaves: [leaf(-1), leaf(1)], open: 0, want: 0, way, shut };
    this.gates.push(g);
    return g;
  }

  /** Through the middle of the building: a room, a passage across it, another room, another passage back; three metres of it. */
  private inside(i: number, z0: number): void {
    const K = this.kit;
    const zs = [z0 - 0.75, z0 - 2.25];
    /** A wall across, from x0 to x1. */
    const across = (z: number, x0: number, x1: number): void => {
      for (let x = x0 + 0.75; x < x1; x += 1.5) this.panel(Math.round(x * 2) % 4 === 1 ? 'glazed' : 'plaster', x, z, 0);
      this.proxy(x1 - x0, CEIL, 0.14, (x0 + x1) / 2, CEIL / 2, z);
    };
    /** And one along it. */
    const along = (x: number): void => {
      for (const z of zs) this.panel('plaster', x, z, -HP);
      this.proxy(0.14, CEIL, BAY, x, CEIL / 2, z0 - 1.5);
    };
    const sign = (x: number, y: number, z: number, ry: number): void => void K.put('exitlit', x, y, z, ry);
    if (i === 0) across(z0, WALL_X, WIDE);
    if (i < 4) along(14.5);
    if (i === 4) {
      across(z0, WALL_X, 10);
      this.gate(11.5, z0, 0, 1);
      sign(11.5, 2.62, z0 + 0.1, 0);
      across(z0, 13, WIDE);
      along(10);
    }
    if (i === 5) {
      across(z0, 10, 19);
      this.gate(20.5, z0, 0, 1);
      sign(20.5, 2.62, z0 + 0.1, 0);
    }
    if (i >= 5 && i < 9) along(10);
    if (i === 9) {
      across(z0, WALL_X, 10);
      this.gate(11.5, z0, 0, 1);
      sign(11.5, 2.62, z0 + 0.1, 0);
      across(z0, 13, WIDE);
      along(13);
      across(z0 - BAY, 10, 13);
      sign(WALL_X + 0.16, 2.62, z0 - 1.5, HP);
    }
    // ---- What's in them
    const put = (kind: string, x: number, u: number, ry: number, w: number, d: number, h: number): void => {
      if (Math.floor(u / BAY) === i) this.stand(kind, x, z0 + i * BAY - u, ry, w, d, h);
    };
    // (the first: where they've been eating, and keeping their kit)
    for (const u of [1.6, 2.9, 7.4, 8.7]) put('locker', 14.15, u, -HP, 0.5, 1.2, 1.95);
    put('mess', 9.9, 5.0, 0.08, 1.8, 0.85, 0.8);
    put('mess', 6.4, 9.7, HP, 0.85, 1.8, 0.8);
    put('rack', 8.6, 11.7, 0, 1.5, 0.34, 1.2);
    put('crate', 12.9, 1.0, 0.1, 0.95, 0.6, 0.5);
    put('crate', 5.0, 1.1, HP, 0.6, 0.95, 0.5);
    put('sofa', 7.6, 0.75, Math.PI, 1.9, 0.9, 0.8);
    // (the passage: what's always left stood in one)
    put('cooler', 13.4, 12.42, Math.PI, 0.4, 0.4, 1.3);
    put('planter', 16.4, 14.55, 1, 0.56, 0.56, 1);
    // (and somebody's office)
    const pair = (x: number, u: number): void => {
      if (Math.floor(u / BAY) !== i) return;
      const z = z0 + i * BAY - u;
      this.walls.set(K.put('desk', x, 0, z + 0.42, 0), this.wall(x - 0.85, x + 0.85, 0, 1.24, z - 0.85, z + 0.85));
      K.put('deskB', x, 0, z - 0.42, Math.PI);
      K.put('chair', x + 0.2, 0, z + 1.15, Math.PI + 0.4);
      K.put('chair', x - 0.1, 0, z - 1.15, 0.3);
    };
    pair(15.2, 17.4);
    pair(12.1, 19.4);
    pair(19.9, 21.4);
    pair(17.5, 25.0);
    pair(20.6, 25.0);
    put('shelf', 10.3, 22.6, HP, 0.36, 1.3, 2.1);
    put('copier', 21.4, 17.8, -HP, 0.8, 0.9, 1.2);
    put('sideboard', 15.6, 26.7, 0, 1.4, 0.44, 0.84);
    if (i === 6) K.put('board2', 21.9, 1.62, z0 - 1.5, -HP);
    if (i === 5) K.put('art1', 13.4, 1.72, z0 - 0.09, Math.PI);
    if (i === 4) K.put('notice', 14.8, 1.62, z0 - 2.92, 0);
    if (i === 9) K.put('art4', 8.2, 1.72, z0 - 2.92, 0);
    if (i === 2) K.put('banner', 14.42, 2.0, z0 - 0.2, -HP);
    if (i % 3 === 1) K.put('beacon', i === 4 ? 21.9 : 14.4, 2.62, z0 - 1.5, -HP);
    if (i === 9) K.put('beacon', 9, 2.62, z0 - 0.08, Math.PI);
  }

  /** The room by the gun: theirs, since this morning. */
  private lounge(i: number, z0: number): void {
    const K = this.kit;
    const put = (kind: string, x: number, u: number, ry: number, w: number, d: number, h: number): void => {
      if (Math.floor(u / BAY) === i) this.stand(kind, x, z0 + i * BAY - u, ry, w, d, h);
    };
    put('rack', 9.72, 2.0, -HP, 0.34, 1.5, 1.2);
    put('crate', 9.4, 4.6, HP, 0.6, 0.95, 0.5);
    put('sofa', 9.3, 7.6, -HP, 0.9, 1.9, 0.8);
    put('lowtable', 7.9, 7.6, HP, 0.62, 1.2, 0.42);
    put('mess', 5.1, 10.4, HP, 0.85, 1.8, 0.8);
    put('sofa', 9.3, 12.6, -HP, 0.9, 1.9, 0.8);
    put('crate', 9.4, 15.4, 0.2, 0.95, 0.6, 0.5);
    put('crate', 8.5, 15.7, HP + 0.2, 0.6, 0.95, 0.5);
    put('mess', 8.9, 18.6, HP, 0.85, 1.8, 0.8);
    put('locker', 4.42, 17.2, HP, 0.5, 1.2, 1.95);
    put('locker', 4.42, 18.5, HP, 0.5, 1.2, 1.95);
    put('rack', 9.72, 22.4, -HP, 0.34, 1.5, 1.2);
    put('planter', 4.6, 21.6, 2, 0.56, 0.56, 1);
    put('sideboard', 7.2, 29.6, 0, 1.4, 0.44, 0.84);
    if (i === 3) {
      K.put('banner', DEEP - 0.08, 2.05, z0 - 1.1, -HP);
      K.put('rug', 7.2, 0, z0 - 0.6);
    }
    if (i === 5) K.put('board2', DEEP - 0.08, 1.62, z0 - 1.5, -HP);
    if (i === 7) K.put('art2', DEEP - 0.08, 1.75, z0 - 2.4, -HP);
    if (i % 3 === 1) K.put('beacon', DEEP - 0.07, 2.62, z0 - 0.4, -HP);
    if (i === 8) K.put('exitlit', WALL_X + 0.16, 2.62, z0 - 1.5, HP);
  }

  /** Something stood on the floor, too big to walk through. */
  private stand(kind: string, x: number, z: number, ry: number, w: number, d: number, h: number): Part {
    const p = this.kit.put(kind, x, 0, z, ry);
    this.walls.set(p, this.wall(x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2));
    return p;
  }

  /** The rooms off the corridor: seen when a door goes, or a wall does. */
  private office(b: number, i: number, s: Section, zc: number): void {
    const K = this.kit;
    const r = this.rnd;
    if (i % 3 === 2 && !(s.type === 'hall' && i === s.n - 1)) for (let k = 0; k < 4; k++) this.panel('plaster', WALL_X + 0.75 + k * 1.5, zc - 1.5, 0);
    if (i % 3 === 0) {
      K.put('desk', 7.6, 0, zc, -HP + (r() - 0.5) * 0.1);
      K.put('chair', 8.5, 0, zc + (r() - 0.5) * 0.4, HP + (r() - 0.5));
      K.put('shelf', 9.68, 0, zc - 0.9, -HP);
    } else if (i % 3 === 1) {
      K.put('chair', 6.2, 0, zc - 0.6, r() * 6);
      K.put(b % 2 ? 'board2' : 'notice', 9.9, 1.6, zc, -HP);
    } else {
      K.put('sofa', 9.2, 0, zc, -HP);
      K.put('lowtable', 7.8, 0, zc, HP);
      K.put('lampstand', 9.5, 0, zc + 1.2, 0);
    }
  }

  /** Open floor: desks back to back down the far side, the way through kept clear. */
  private desks(b: number, i: number, s: Section, zc: number): void {
    const K = this.kit;
    const r = this.rnd;
    const lane = s.type === 'fork';
    if (STACKS.some((q) => q.ev === s.ev && q.bay === i && lane)) {
      this.stacks(zc);
      return;
    }
    if (lane && (i === 0 || i === s.n - 1)) {
      if (i) this.stand('copier', 9.2, zc, -HP, 0.8, 0.9, 1.2);
      return;
    }
    // Four sets of shelves across the way through, two and two: they'll not be stood up for long
    if (s.ev === 'fire' && i === 6) {
      for (const [x, z] of [[4.95, zc + 0.9], [6.3, zc + 0.9], [7.65, zc - 0.9], [9.0, zc - 0.9]]) this.shelves.push(this.stand('shelf', x, z, Math.PI, 1.3, 0.36, 2.1));
      return;
    }
    // A pair of desks end on to the back wall, a chair to each
    if (i % 2 === 1 && !(s.ev === 'fire' && (i === 5 || i === 7))) {
      const z = zc;
      this.walls.set(K.put('desk', 8.8, 0, z + 0.42, 0), this.wall(7.95, 9.65, 0, 1.24, z - 0.85, z + 0.85));
      K.put('deskB', 8.8, 0, z - 0.42, Math.PI);
      K.put('chair', 8.6 + r() * 0.4, 0, z + 1.15, Math.PI + (r() - 0.5));
      K.put('chair', 8.6 + r() * 0.4, 0, z - 1.15, (r() - 0.5));
    } else {
      K.put(b % 4 ? 'board2' : 'notice', 9.92, 1.62, zc, -HP);
      if (r() < 0.6) this.stand('shelf', 9.7, zc + 0.9, -HP, 0.36, 1.3, 2.1);
      if (r() < 0.5) K.put('clock', 9.92, 2.5, zc - 0.8, -HP);
    }
    if (lane && i !== 4) {
      // Along the back of the corridor's wall
      if (i % 3 === 1) this.stand('shelf', 4.28, zc, HP, 0.36, 1.3, 2.1);
      else if (i % 3 === 2) this.stand('cooler', 4.35, zc, HP, 0.4, 0.4, 1.3);
    }
    if (s.type === 'open') {
      // Nothing between it and the glass: more desks down the middle, two ways round them
      if (i % 3 === 1) {
        this.walls.set(K.put('desk', 5.3, 0, zc + 0.42, 0), this.wall(4.45, 6.15, 0, 1.24, zc - 0.85, zc + 0.85));
        K.put('deskB', 5.3, 0, zc - 0.42, Math.PI);
        K.put('chair', 5.1 + r() * 0.4, 0, zc + 1.2, Math.PI + (r() - 0.5));
        K.put('chair', 5.1 + r() * 0.4, 0, zc - 1.2, r() - 0.5);
      } else if (i % 3 === 2) this.stand('planter', 3.7, zc, r() * 6, 0.56, 0.56, 1);
    }
  }

  // -------------------------------------------------------------- the lobby

  private lobby(): void {
    const K = this.kit;
    // The wall at the near end of it: stone, from the corner to the back
    K.kind('stonewall', model((k) => {
      const col = [0x4b443d, 0x443e38, 0x514a42];
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) k.box('satin', col[(i * 5 + j * 3) % 3], 1.19, 0.77, 0.12, -2.4 + i * 1.2, 0.39 + j * 0.78, 0.06, 0, 0, 0, 0.006);
      // Its end, squared off, at the corner
      for (let j = 0; j < 4; j++) k.box('satin', col[(j + 1) % 3], 0.5, 0.77, 0.4, -2.76, 0.39 + j * 0.78, 0.13, 0, 0, 0, 0.012);
      for (const y of [0.05, 3.03]) k.box('metal', 0xb08d4c, 0.53, 0.05, 0.43, -2.76, y, 0.13, 0, 0, 0, 0.006);
    }), { fall: 'stays' });
    const stone = K.put('stonewall', 7, 0, 0);
    this.edge.add(stone);
    this.wall(WALL_X - 0.02, HALL.x0, 0, 3.9, 0, 0.32, false);
    this.proxy(6, CEIL, 0.3, 7, CEIL / 2, 0.15, 'stone');
    K.put('art4', 7, 1.75, -0.045, Math.PI);
    // Rugs, somewhere to wait, a stand of green, the sign for the roof
    K.put('rug', 5, 0, -5);
    K.put('rug', 5, 0, -11.5);
    this.stand('sofa', 9.2, -4.6, -HP, 0.9, 1.9, 0.8);
    this.stand('sofa', 9.2, -8.2, -HP, 0.9, 1.9, 0.8);
    this.stand('lowtable', 7.7, -6.4, HP, 0.62, 1.2, 0.42);
    K.put('lampstand', 9.5, 0, -6.4);
    this.stand('rack', 9.72, -2.6, -HP, 0.34, 1.5, 1.2);
    // Somewhere to play cards: one of their crates between two more
    this.stand('crate', 7.6, -12.4, 0, 0.95, 0.6, 0.5);
    this.stand('crate', 7.6, -11.25, 0, 0.95, 0.6, 0.5);
    this.stand('crate', 7.6, -13.55, 0, 0.95, 0.6, 0.5);
    this.stand('crate', 9.3, -15.9, HP, 0.6, 0.95, 0.5);
    K.put('banner', DEEP - 0.08, 2.1, -15.4, -HP);
    this.stand('plinth', 9.4, -10.6, -HP, 0.46, 0.46, 1.6);
    for (const [x, z] of [[4.5, -0.5], [9.4, -1.2], [1.1, -9.2], [9.4, -17]]) this.stand('planter', x, z, z, 0.56, 0.56, 1);
    K.put('art0', DEEP - 0.08, 1.75, -4.6, -HP);
    K.put('art2', DEEP - 0.08, 1.75, -8.2, -HP);
    K.put('art3', DEEP - 0.08, 1.75, -12.6, -HP);
    K.put('roofsign', WALL_X - 0.05, 2.42, -19.6, -HP);
  }

  // -------------------------------------------------------------- the way in

  /** A length of the corridor's floor laid somewhere else: `w` across it, `l` along it, along X or along Z. */
  private laid(w: number, l: number, alongX: boolean): THREE.Mesh {
    const g = new THREE.PlaneGeometry(alongX ? l : w, alongX ? w : l).rotateX(-HP);
    const p = g.attributes.position;
    const u = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) u.setXY(i, (alongX ? p.getZ(i) : p.getX(i)) / w + 0.5, (alongX ? p.getX(i) : -p.getZ(i)) / BAY);
    return new THREE.Mesh(g, this.runner);
  }

  /**
   * From the lifts to the corridor: the passage, the hall, the south glass and
   * the corner. It's all parts, like the rest (the same light, the same few
   * draws), but it stays put.
   */
  private halls(): Halls {
    const K = this.kit;
    const H = HALL;
    const had = new Map([...K.kinds.values()].map((k) => [k, k.parts.length]));
    // ---- The passage: blockwork painted to the shoulder, the same as the stairs at the other end; pipes and cable overhead
    const L = H.far - H.x1;
    K.kind('passage', model((k) => {
      const W = 1.3;
      const T = 2.75;
      k.box('satin', 0x6b6c67, L + 0.1, 0.1, W * 2, 0, -0.05, 0, 0, 0, 0, 0);
      for (let i = 0; i < 5; i++) k.box('matte', 0x484945, 0.012, 0.002, W * 2, -4 + i * 2, 0.001, 0, 0, 0, 0, 0);
      k.box('matte', 0x55574f, L, 0.12, W * 2 + 0.4, 0, T + 0.06, 0, 0, 0, 0, 0);
      const r = dice(41);
      for (const s of [-1, 1]) {
        k.box('matte', 0x9a9c94, L, T, 0.2, 0, T / 2, s * (W + 0.1), 0, 0, 0, 0);
        k.box('satin', 0x4f6157, L, 1.3, 0.006, 0, 0.65, s * (W - 0.002), 0, 0, 0, 0);
        k.box('satin', 0xd8a02a, L, 0.06, 0.008, 0, 1.33, s * (W - 0.003), 0, 0, 0, 0);
        k.box('satin', 0x2c2f2d, L, 0.1, 0.012, 0, 0.05, s * (W - 0.004), 0, 0, 0, 0);
        k.box('satin', 0xc89a2c, L, 0.003, 0.06, 0, 0.0015, s * 1.08, 0, 0, 0, 0);
        for (let j = 0; j < 7; j++) {
          k.box('matte', 0x7d8078, L, 0.008, 0.004, 0, 1.5 + j * 0.2, s * (W - 0.0015), 0, 0, 0, 0);
          for (let x = -L / 2 + (j % 2 ? 0.2 : 0.4); x < L / 2; x += 0.4) k.box('matte', 0x7d8078, 0.008, 0.2, 0.004, x, 1.4 + j * 0.2, s * (W - 0.0015), 0, 0, 0, 0);
        }
        // (scuffed where the trolleys catch it)
        for (let i = 0; i < 9; i++) k.box('matte', 0x39463f, 0.3 + r() * 0.8, 0.012, 0.003, (r() - 0.5) * (L - 1), 0.5 + r() * 0.3, s * (W - 0.006), 0, 0, (r() - 0.5) * 0.08, 0);
      }
      // A tray of cable, a red main and two of steel, all the way along
      k.box('metal', 0x7f868c, L, 0.012, 0.34, 0, T - 0.24, -0.86, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('metal', 0x8d9498, L, 0.06, 0.012, 0, T - 0.21, -0.86 + s * 0.17, 0, 0, 0, 0);
      for (let i = 0; i < 6; i++) k.cyl('satin', [0x24272b, 0x2a5ca6, 0x24272b, 0xc8a02a, 0x8a2a24, 0x24272b][i], 0.014, 0.014, L, 0, T - 0.218, -0.98 + i * 0.045, 0, 0, HP, 6, true);
      k.cyl('satin', 0x8f2a20, 0.055, 0.055, L, 0, T - 0.17, 1.02, 0, 0, HP, 12, true);
      for (const z of [0.86, 0.78]) k.cyl('metal', 0x9aa2a8, 0.022, 0.022, L, 0, T - 0.14, z, 0, 0, HP, 8, true);
      for (let x = -4.2; x < 5; x += 2.1) {
        k.box('metal', G.gun, 0.04, 0.03, 0.42, x, T - 0.24, 0.92, 0, 0, 0, 0);
        k.rod('metal', G.gun, [x, T, -0.86], [x, T - 0.24, -0.86], 0.006, 5);
        k.cyl('satin', 0x8f2a20, 0.075, 0.075, 0.09, x + 0.6, T - 0.17, 1.02, 0, 0, HP, 12);
      }
      // Tubes, in battens; a board of breakers, its conduit up to the tray
      for (const x of [-3.3, 0, 3.3]) {
        k.box('satin', G.white, 1.36, 0.05, 0.15, x, T - 0.025, 0, 0, 0, 0, 0.006);
        for (const z of [-0.035, 0.035]) k.cyl('glow', 0xeaf2ff, 0.014, 0.014, 1.26, x, T - 0.066, z, 0, 0, HP, 8);
      }
      k.box('satin', 0x6f7a80, 0.62, 0.8, 0.14, 1.5, 1.72, -W + 0.07, 0, 0, 0, 0.01);
      k.box('satin', 0x7c878d, 0.54, 0.72, 0.012, 1.5, 1.72, -W + 0.146, 0, 0, 0, 0.004);
      k.box('metal', G.steel, 0.02, 0.09, 0.02, 1.72, 1.7, -W + 0.16, 0, 0, 0, 0.003);
      for (const x of [1.34, 1.5, 1.66]) k.cyl('metal', 0x9aa2a8, 0.013, 0.013, 0.42, x, 2.32, -W + 0.05, 0, 0, 0, 7);
      // The end of it, a door's width out of it; and a bit of what's the other side of that
      const x = L / 2 + 0.1;
      for (const s of [-1, 1]) {
        k.box('matte', 0x8b8d85, 0.2, T, W - 0.55, x, T / 2, s * (W + 0.55) / 2, 0, 0, 0, 0);
        k.box('satin', 0x3a4046, 0.26, 2.16, 0.07, x, 1.08, s * 0.585, 0, 0, 0, 0.006);
      }
      k.box('matte', 0x8b8d85, 0.2, T - 2.14, 1.1, x, (T + 2.14) / 2, 0, 0, 0, 0, 0);
      k.box('satin', 0x3a4046, 0.26, 0.07, 1.24, x, 2.165, 0, 0, 0, 0, 0.006);
      k.box('metal', 0x8d9498, 0.3, 0.012, 1.1, x, 0.005, 0, 0, 0, 0, 0);
      k.box('matte', 0x4c5055, 2.2, 0.1, 1.9, x + 1.2, -0.05, 0, 0, 0, 0, 0);
      k.box('matte', 0x33373c, 2.2, 0.1, 1.9, x + 1.2, 2.5, 0, 0, 0, 0, 0);
      for (const s of [-1, 1]) k.box('satin', 0x3f454c, 2.2, 2.5, 0.1, x + 1.2, 1.25, s * 0.9, 0, 0, 0, 0);
      k.box('satin', 0x3f454c, 0.1, 2.5, 1.9, x + 2.3, 1.25, 0, 0, 0, 0, 0);
    }), { fall: 'stays' });
    K.put('passage', (H.x1 + H.far) / 2, 0, H.mid);
    // The door: steel, a bar across the inside of it, a slot of wired glass
    K.kind('steeldoor', model((k) => {
      const c = 0x5b6670;
      const w = 1.08;
      k.box('satin', c, w, 2.12, 0.05, w / 2, 1.07, 0, 0, 0, 0, 0.008);
      for (const s of [-1, 1]) {
        k.box('metal', G.steel, w - 0.06, 0.24, 0.004, w / 2, 0.15, s * 0.027, 0, 0, 0, 0);
        k.box('satin', 0x3a4046, 0.2, 0.7, 0.008, w - 0.26, 1.5, s * 0.027, 0, 0, 0, 0);
        k.box('satin', 0x9fb0ac, 0.15, 0.64, 0.004, w - 0.26, 1.5, s * 0.031, 0, 0, 0, 0);
        for (let i = 1; i < 5; i++) k.box('matte', 0x2a2f33, 0.15, 0.004, 0.002, w - 0.26, 1.18 + i * 0.128, s * 0.034, 0, 0, 0, 0);
        for (const x of [-0.025, 0.025]) k.box('matte', 0x2a2f33, 0.004, 0.64, 0.002, w - 0.26 + x, 1.5, s * 0.034, 0, 0, 0, 0);
      }
      k.cyl('metal', G.steel, 0.018, 0.018, w - 0.2, w / 2, 1.02, -0.09, 0, 0, HP, 12);
      for (const x of [0.12, w - 0.12]) k.box('satin', 0x2a2d31, 0.07, 0.14, 0.08, x, 1.02, -0.06, 0, 0, 0, 0.01);
      k.box('metal', G.steel, 0.03, 0.14, 0.03, w - 0.1, 1.04, 0.05, 0, 0, 0, 0.006);
      for (const y of [0.3, 1.05, 1.8]) k.cyl('metal', G.steel, 0.014, 0.014, 0.12, 0, y, 0.03, 0, 0, 0, 8);
    }), { fall: 'stays' });
    const door = K.put('steeldoor', H.far + 0.02, 0.008, H.mid - 0.54, -HP);
    // ---- The hall, and the south side: the corridor's own walnut and slats, its floor, its timber over
    const lid = (k: GK, w: number, d: number): void => void k.box('matte', 0x14110f, w, 0.1, d, 0, 3.36, 0, 0, 0, 0, 0);
    const cut = (m: THREE.Group, ...more: THREE.Mesh[]): THREE.Group => {
      m.add(...more);
      return m;
    };
    const w = H.x1 - H.x0;
    const len = -H.z0;
    K.kind('hallfloor', cut(model((k) => {
      lid(k, w + 0.5, len + 0.4);
      k.box('metal', 0xb08d4c, w, 0.008, 0.05, 0, 0.007, len / 2 + 0.05, 0, 0, 0, 0);
    }), this.laid(w, len + 0.1, false)), { fall: 'stays' });
    K.put('hallfloor', H.x0 + w / 2, 0, -len / 2);
    {
      const m = this.laid(H.z1 - 0.12, H.x1 - WALL_X, true);
      m.position.set(0, 0.006, 0);
      K.kind('southfloor', cut(model((k) => {
        lid(k, H.x1 - WALL_X + 0.3, H.z1 + 0.4);
        k.box('matte', 0x8b8880, H.x1 - WALL_X, 0.28, H.z1 - 0.15, 0, -0.16, 0, 0, 0, 0, 0);
        k.box('metal', 0xb08d4c, 0.05, 0.008, H.z1 - 0.12, -(H.x1 - WALL_X) / 2, 0.007, 0, 0, 0, 0, 0);
        // (where the hall's wall turns the corner into this one's)
        k.box('satin', 0x2a1d15, 0.2, CEIL, 0.3, H.x0 - (H.x1 + WALL_X) / 2 - 0.05, CEIL / 2, 0.11 - 0.06 - H.z1 / 2, 0, 0, 0, 0.008);
      }), m), { fall: 'stays' });
      K.put('southfloor', (H.x1 + WALL_X) / 2, 0, 0.06 + H.z1 / 2);
    }
    {
      // The corner: its floor runs on in from the corridor's (under the first few lumps of that), and a post where the two glasses meet
      const m = this.laid(WALL_X + 0.1, H.z1 - 0.1, false);
      m.position.set(-0.05, -0.004, 0.05);
      const ps = m.geometry.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < ps.count; i++) ps.setY(i, ps.getY(i) - (H.z1 / 2 + 0.05) / BAY);
      K.kind('corner', cut(model((k) => {
        lid(k, WALL_X + 0.6, H.z1 + 0.4);
        k.box('matte', 0x8b8880, WALL_X, 0.28, H.z1 - 0.15, 0, -0.17, 0.07, 0, 0, 0, 0);
        k.box('metal', 0x5b5249, 0.2, CEIL, 0.2, -WALL_X / 2, CEIL / 2, H.z1 / 2, 0, 0, 0, 0.012);
        k.box('metal', 0x8b7350, 0.05, CEIL, 0.05, -WALL_X / 2 + 0.1, CEIL / 2, H.z1 / 2 - 0.1, 0, Math.PI / 4, 0, 0);
        // What it opens through, on to the corridor: a beam across over his head, a line of brass along the foot of it
        k.box('satin', 0x2a1d15, WALL_X + 0.1, 0.2, 0.26, 0, CEIL - 0.1, -H.z1 / 2 + 0.1, 0, 0, 0, 0.01);
        for (const s of [-1, 1]) k.box('metal', 0xb08d4c, WALL_X + 0.1, 0.02, 0.008, 0, CEIL - 0.185, -H.z1 / 2 + 0.1 + s * 0.131, 0, 0, 0, 0);
      }), m), { fall: 'stays' });
      K.put('corner', WALL_X / 2, 0, H.z1 / 2);
    }
    const skin = (i: number): string => (Math.floor(i / 2) % 2 ? 'slats' : 'walnut');
    for (let i = 0; i < 10; i++) this.panel(skin(i), H.x0, H.z0 + 0.75 + i * 1.5, HP);
    for (let i = 2; i < 12; i++) this.panel(skin(i + 1), H.x1, H.z0 + 0.75 + i * 1.5, -HP);
    for (const i of [0, 1]) this.panel('slats', H.x0 + 0.75 + i * 1.5, H.z0, 0);
    for (let i = 0; i < 5; i++) this.panel(skin(i + 1), 5.25 + i * 1.5, 0.22, 0);
    K.put('gate', H.x1 - 0.02, 0, H.mid, -HP);
    for (const s of [-1, 1]) this.wall(H.x1 - 0.12, H.x1 + 0.14, 0, CEIL, H.mid + s * 0.86, H.mid + s * 1.5, false);
    for (let i = 0; i < 10; i++) for (const x of [0.76, 2.24]) K.put('timber', H.x0 + x, CEIL, H.z0 + 0.75 + i * 1.5, 0);
    for (let i = 0; i < 5; i++) K.put('strip', H.x0 + 1.5, CEIL - 0.03, H.z0 + 1.5 + i * 3, HP);
    for (let i = 0; i < 7; i++) for (const z of [0.86, 2.26]) K.put('timber', WALL_X + 0.786 + i * 1.571, CEIL, z, HP);
    for (const x of [5.5, 8.6, 11.7]) K.put('strip', x, CEIL - 0.03, 1.56, 0);
    for (const x of [0.98, 2.94]) for (const z of [0.75, 2.25]) K.put('timber', x, CEIL, z, Math.PI);
    K.put('strip', 1.96, CEIL - 0.03, 1.5, HP);
    // The glass: the last of the corridor's side, and along the south
    K.put('rails', 0, 0, 1.5, HP);
    K.put('fin', 0, 0, 1.5, HP);
    for (const z of [0.75, 2.25]) K.put('pane', 0, 0, z, HP);
    for (let i = 0; i < 5; i++) K.put('rails', 1.5 + i * 3, 0, H.z1, Math.PI);
    for (let i = 0; i < 10; i++) {
      if (i) K.put('fin', i * 1.5, 0, H.z1, Math.PI);
      K.put('pane', 0.75 + i * 1.5, 0, H.z1, Math.PI);
    }
    this.wall(-0.6, H.x1 + 0.4, 0, 3.9, H.z1 - 0.16, H.z1 + 0.4, false);
    this.wall(H.x1, H.far + 2.4, 0, 3, H.mid - 1.6, H.mid - 1.3, false);
    this.wall(H.x1, H.far + 2.4, 0, 3, H.mid + 1.3, H.mid + 1.6, false);
    const shut = this.wall(H.far - 0.03, H.far + 0.3, 0, 3, H.mid - 1.3, H.mid + 1.3, false);
    // ---- What's in it: the company's pictures, and what the new tenants have left about
    K.put('art2', H.x0 + 0.045, 1.72, H.mid, HP);
    K.put('art0', H.x0 + 0.045, 1.72, -6.0, HP);
    K.put('art3', H.x1 - 0.045, 1.72, -7.5, -HP);
    K.put('art4', 9.75, 1.72, 0.265, 0);
    this.stand('sideboard', H.x0 + 0.36, -6.0, HP, 0.44, 1.4, 0.84);
    this.stand('bench', 9.75, 0.66, 0, 1.7, 0.7, 0.7);
    this.stand('plinth', 5.3, 0.56, 0, 0.46, 0.46, 1.6);
    this.stand('planter', H.x1 - 0.5, 2.4, 1, 0.56, 0.56, 1);
    this.stand('rack', H.x1 - 0.28, -4.4, -HP, 0.34, 1.5, 1.2);
    this.stand('crate', H.x1 - 0.42, -10.6, HP, 0.6, 0.95, 0.5);
    this.stand('locker', 17.4, H.mid - 1.03, 0, 1.2, 0.5, 1.95);
    this.stand('crate', 23.2, H.mid + 0.98, 0, 0.95, 0.6, 0.5);
    this.stand('crate', 22.1, H.mid + 1.0, 0.06, 0.95, 0.6, 0.5);
    K.put('exting', 24.4, 0, H.mid - 1.28, 0);
    K.put('notice', 20.6, 1.62, H.mid - 1.27, 0);
    // For bullets
    const at = (x0: number, x1: number, z0: number, z1: number, s = 'wood'): void => this.proxy(x1 - x0, CEIL, z1 - z0, (x0 + x1) / 2, CEIL / 2, (z0 + z1) / 2, s);
    at(H.x0 - 0.1, H.x0 + 0.02, H.z0, 0.2);
    at(H.x1 - 0.02, H.x1 + 0.1, H.mid + 0.86, H.z1);
    at(H.x1 - 0.02, H.x1 + 0.1, H.z0, H.mid - 0.86);
    at(H.x0, H.x1, H.z0 - 0.1, H.z0 + 0.02);
    at(4.5, H.x0, 0.14, 0.24);
    for (const s of [-1, 1]) at(H.x1, H.far, H.mid + s * 1.36 - 0.05, H.mid + s * 1.36 + 0.05, 'concrete');
    at(H.far, H.far + 0.1, H.mid - 1.3, H.mid + 1.3, 'metal');
    this.proxy(H.x1, 0.2, H.z1, H.x1 / 2, -0.1, H.z1 / 2, 'carpet');
    this.proxy(H.x1, 0.2, H.z1, H.x1 / 2, CEIL + 0.12, H.z1 / 2);
    this.proxy(w, 0.2, len, H.x0 + w / 2, -0.1, -len / 2, 'carpet');
    this.proxy(w, 0.2, len, H.x0 + w / 2, CEIL + 0.12, -len / 2);
    this.proxy(L, 0.2, 2.6, H.x1 + L / 2, -0.1, H.mid, 'concrete');
    this.proxy(L, 0.2, 2.6, H.x1 + L / 2, 2.85, H.mid, 'concrete');

    const parts = new Set<Part>(this.edge);
    for (const k of K.kinds.values()) for (let i = had.get(k) ?? 0; i < k.parts.length; i++) parts.add(k.parts[i]);
    // (the rooms behind the lobby's back wall are stood right where the hall is: not there till it isn't)
    const rooms = [0, 1, 2].flatMap((v) => K.kinds.get(`beyond${v}`)!.parts).filter((p) => p.p.z > H.z0);
    for (const p of rooms) p.state = GONE;
    const tower = new THREE.Group();
    tower.visible = false;
    this.group.add(tower);
    this.behind = tower;
    return {
      parts,
      first: () => {
        const some = new Set(parts);
        // (and the slabs and columns, a good way on: it's them keeping the sun off the walls)
        for (const [n, k] of K.kinds) for (const p of k.parts) if (p.p.z > H.mid - 10 ? p.p.x > DEEP - 1.5 || /^(slab|column)/.test(n) : p.p.z > H.mid - 50 && /^(slab|column)/.test(n)) some.add(p);
        return some;
      },
      door,
      shut,
      tower,
      close: () => {
        if (!this.hallsOpen) return;
        this.hallsOpen = false;
        tower.visible = true;
        for (const p of parts) if (p.p.x > DEEP + 0.2) {
          p.state = GONE;
          p.kind.dirty = true;
        }
        for (const p of rooms) {
          p.state = STILL;
          p.kind.dirty = true;
        }
      }
    };
  }
  /** What's the other side of all that, for when it's not there. */
  private behind!: THREE.Group;

  // -------------------------------------------------------------- the frame

  /** Down behind the corner, for as far as there's anything to see before the dust. */
  private depths(): void {
    this.behind.add(model((k) => {
      k.box('matte', 0x77736b, DEEP + 4.4, 9, 0.3, DEEP / 2 + 2, -4.9, 2.9, 0, 0, 0, 0);
      k.box('matte', 0x5f5b55, 7, 24, 0.3, 13.6, 3, 2.92, 0, 0, 0, 0);
    }));
  }

  /** The rest of the tower, past the last of the rooms there are: storey over storey of it, however much of this side of it's gone. There's no daylight that way. */
  private tower(): void {
    const c = cv(768, 538, (g, w, h) => {
      // Six metres of one storey: the slab over it, a dark room, a door, a desk with something left on
      const m = w / 6;
      const r = dice(613);
      g.fillStyle = '#2f2b27';
      g.fillRect(0, 0, w, h);
      const f = g.createLinearGradient(0, 0, 0, h);
      f.addColorStop(0, 'rgba(0,0,0,0.5)');
      f.addColorStop(0.5, 'rgba(0,0,0,0)');
      f.addColorStop(1, 'rgba(0,0,0,0.4)');
      g.fillStyle = f;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#6d6962';
      g.fillRect(0, 0, w, 0.5 * m);
      g.fillStyle = '#8b867d';
      g.fillRect(0, 0.42 * m, w, 0.07 * m);
      for (let i = 0; i < 60; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(20,18,15,0.35)' : 'rgba(170,164,152,0.2)';
        g.fillRect(r() * w, r() * 0.42 * m, 4 + r() * 40, 2 + r() * 9);
      }
      g.fillStyle = '#4b4640';
      for (const x of [0, 3 * m]) g.fillRect(x, 0.5 * m, 0.34 * m, h);
      g.fillStyle = '#1d1814';
      g.fillRect(1.1 * m, h - 2.2 * m, 0.95 * m, 2.2 * m);
      g.fillStyle = '#151210';
      g.fillRect(3.9 * m, h - 0.76 * m, 1.6 * m, 0.76 * m);
      g.fillRect(4.3 * m, h - 1.2 * m, 0.7 * m, 0.42 * m);
      g.fillStyle = 'rgba(226,166,98,0.5)';
      g.fillRect(4.2 * m, 0.58 * m, 1.2 * m, 0.06 * m);
      const l = g.createRadialGradient(4.8 * m, 0.7 * m, 4, 4.8 * m, 0.7 * m, 1.7 * m);
      l.addColorStop(0, 'rgba(210,150,90,0.4)');
      l.addColorStop(1, 'rgba(210,150,90,0)');
      g.fillStyle = l;
      g.fillRect(3.1 * m, 0.5 * m, 3 * m, 3 * m);
    });
    const t = tex(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const mat = insideLight(new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, side: THREE.DoubleSide }));
    // (down to the dust; and up well over what's left of the roof, once there isn't any)
    const y0 = -0.3 - 4.2 * 2;
    const y1 = -0.3 + 4.2 * 5;
    const sheet = (x0: number, z0: number, x1: number, z1: number): void => {
      const w = Math.hypot(x1 - x0, z1 - z0);
      const g = new THREE.PlaneGeometry(w, y1 - y0);
      const u = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < u.count; i++) u.setXY(i, (u.getX(i) * w) / 6, (y0 + u.getY(i) * (y1 - y0) + 0.3) / 4.2);
      const p = new THREE.Mesh(g, mat);
      p.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      p.rotation.y = Math.atan2(-(z1 - z0), x1 - x0);
      this.behind.add(p);
    };
    const a = -INNER.at * BAY + 0.09;
    const b = -(INNER.at + INNER.n) * BAY - 0.09;
    sheet(15.3, 3, 15.3, a);
    sheet(10.2, a, 27.5, a);
    sheet(27.4, a, 27.4, b);
    sheet(27.5, b, 10.2, b);
    sheet(15.3, b, 15.3, END_Z - 0.4);
  }

  private frame(): void {
    for (let b = 0; b <= BAYS; b += 4) if (!innerAt(b)) this.column(DEEP - 0.1, -b * BAY - 0.3);
    for (const x of [10, 18.6]) for (const u of [0.24, 29.76]) this.column(x, -INNER.at * BAY - u);
  }

  /** A column stood there: both halves of it, turned some way of its own. */
  private column(x: number, z: number): void {
    const ry = this.columns++ * 1.7;
    for (const k of [0, 1]) this.kit.put(`column${k}`, x, 0, z, ry);
  }
  private columns = 0;

  /** The bottom of a column, or the rest of it (`up`), about where it stands: they meet along one crooked break. */
  private half(up: boolean): THREE.Group {
    const r = dice(97);
    const N = 18;
    const R = 0.235;
    const at = Array.from({ length: N }, (_, i) => 1.62 + 0.2 * Math.sin((i / N) * 6.283 + 0.6) + (r() - 0.5) * 0.17);
    const pos: number[] = [];
    const col: number[] = [];
    const tri = (a: number[], b: number[], c: number[], g: [number, number, number]): void => {
      pos.push(...a, ...b, ...c);
      for (let i = 0; i < 3; i++) col.push(...g);
    };
    const p = (i: number, y: number, k = 1): number[] => [Math.cos((i / N) * 6.283) * R * k, y, Math.sin((i / N) * 6.283) * R * k];
    const skin: [number, number, number] = [0.024, 0.02, 0.018];
    const far = up ? ROOF_UNDER : 0;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      const a = p(i, at[i]);
      const b = p(j, at[j]);
      const c = p(i, far);
      const d = p(j, far);
      if (up) {
        tri(a, c, b, skin);
        tri(b, c, d, skin);
      } else {
        tri(a, b, c, skin);
        tri(b, d, c, skin);
      }
      // The broken end: concrete, up to a rough point inside the other half (or down into a hollow that fits it)
      const g = 0.2 + r() * 0.16;
      const m = [Math.cos(i * 2.1) * 0.05, 1.62 + (up ? 0.06 : 0.02), Math.sin(i * 2.1) * 0.05];
      if (up) tri(a, b, m, [g, g * 0.97, g * 0.92]);
      else tri(b, a, m, [g, g * 0.97, g * 0.92]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const out = model((k) => {
      for (const y of [0.05, 1.05, 3.02]) if (y > 1.6 === up) k.cyl('metal', 0xb08d4c, 0.245, 0.245, 0.035, 0, y, 0, 0, 0, 0, 24, true);
      // (its bars, inside the other half till they part)
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05 + (up ? 0.5 : 0);
        const s = up ? -1 : 1;
        const l = 0.24 + r() * 0.3;
        const x = Math.cos(a) * 0.13;
        const z = Math.sin(a) * 0.13;
        k.hose('matte', 0x5a3524, [[x, 1.62 - s * 0.2, z], [x * 0.95, 1.62 + s * l * 0.5, z * 0.95], [x * 0.8 + (r() - 0.5) * 0.08, 1.62 + s * l, z * 0.8 + (r() - 0.5) * 0.08]], 0.013, 5, 5);
      }
    });
    out.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 })));
    return out;
  }

  // -------------------------------------------------- the end of it, the stairs, the roof

  private stairs(): { stairDoor: THREE.Group; exitGlow: THREE.Mesh } {
    const S = STAIR;
    const zTop = TOP_DOOR_Z;
    const shell = model((k) => {
      const con = [0x8b8880, 0x827f77, 0x949188];
      // The wall across the end of the floor, a door's width out of it; and down the tower under it, for when there's nothing else
      const dx0 = 1.3;
      const dx1 = 2.5;
      const z = END_Z - 0.2;
      k.box('matte', con[0], dx0 + 0.6, 34, 0.4, (dx0 - 0.6) / 2, 3.9 - 17, z, 0, 0, 0, 0);
      k.box('matte', con[1], 16.6 - dx1, 34, 0.4, (16.6 + dx1) / 2, 3.9 - 17, z, 0, 0, 0, 0);
      k.box('matte', con[0], dx1 - dx0, 1.75, 0.4, (dx0 + dx1) / 2, 3.02, z, 0, 0, 0, 0);
      k.box('matte', con[2], dx1 - dx0, 30, 0.4, (dx0 + dx1) / 2, -15.06, z, 0, 0, 0, 0);
      // Its face to the corridor: the same walnut, a green-lit sign, a red frame
      for (let i = 0; i < 5; i++) if (i !== 1) board(k, 'walnut', 0.72, 3.0, 0.03, dx1 + 0.45 + (i - (i > 1 ? 1 : 0)) * 0.74, 1.55, END_Z + 0.02);
      board(k, 'walnut', 0.72, 3.0, 0.03, 0.72, 1.55, END_Z + 0.02);
      for (const s of [dx0 - 0.05, dx1 + 0.05]) k.box('satin', 0x8f2a20, 0.12, 2.24, 0.5, s, 1.12, z, 0, 0, 0, 0.01);
      k.box('satin', 0x8f2a20, dx1 - dx0 + 0.2, 0.12, 0.5, (dx0 + dx1) / 2, 2.2, z, 0, 0, 0, 0.01);
      k.in((dx0 + dx1) / 2, 2.95, END_Z + 0.25, 0, 0, 0, () => exitBlade(k, 0.12));
      // The stairs' own walls: block, painted to the shoulder
      const len = Math.abs(zTop - END_Z) - 0.2;
      const zc = (zTop + END_Z - 0.2) / 2;
      const H = 8.3;
      for (const [x, s] of [[S.x0 - 0.1, 1], [S.x1 + 0.1, -1]] as const) {
        k.box('matte', 0x9a9c94, 0.2, H, len, x, H / 2 - 0.3, zc, 0, 0, 0, 0);
        for (let j = 0; j < 40; j++) k.box('matte', 0x7f827a, 0.004, 0.008, len, x + s * 0.101, j * 0.2, zc, 0, 0, 0, 0);
        k.cyl('satin', 0xb8322a, 0.024, 0.024, Math.hypot(S.run, S.rise), x + s * 0.18, S.rise / 2 + 0.95, S.foot - S.run / 2, Math.atan2(S.rise, S.run) - HP, 0, 0, 10);
        for (let i = 0; i < 5; i++) {
          const u = (i + 0.5) / 5;
          k.rod('satin', 0xb8322a, [x + s * 0.18, u * S.rise + 0.93, S.foot - u * S.run], [x + s * 0.1, u * S.rise + 0.86, S.foot - u * S.run], 0.012, 6);
        }
      }
      k.box('matte', 0x8b8880, S.x1 - S.x0, 0.2, len, (S.x0 + S.x1) / 2, 7.9, zc, 0, 0, 0, 0);
      k.box('matte', 0x8b8880, S.x1 - S.x0 + 0.3, 4.4, 0.3, (S.x0 + S.x1) / 2, 5.95, END_Z - 0.25, 0, 0, 0, 0);
      // The way up
      k.box('matte', 0x77756e, S.x1 - S.x0, 0.2, Math.abs(S.foot - END_Z), (S.x0 + S.x1) / 2, -0.1, (S.foot + END_Z) / 2, 0, 0, 0, 0);
      const rise = S.rise / S.steps;
      const go = S.run / S.steps;
      for (let i = 0; i < S.steps; i++) {
        const y = (i + 1) * rise;
        const zz = S.foot - (i + 0.5) * go;
        k.box('matte', con[i % 3], S.x1 - S.x0, rise + 0.16, go + 0.01, (S.x0 + S.x1) / 2, y - rise / 2 - 0.08, zz, 0, 0, 0, 0);
        k.box('satin', 0xd8a02a, S.x1 - S.x0 - 0.3, 0.006, 0.05, (S.x0 + S.x1) / 2, y + 0.002, zz + go / 2 - 0.03, 0, 0, 0, 0);
      }
      k.box('matte', 0x77756e, S.x1 - S.x0, 0.2, S.land + 0.2, (S.x0 + S.x1) / 2, S.rise - 0.1, zTop + S.land / 2, 0, 0, 0, 0);
      // The head of it: the wall with the roof door in
      const tx0 = 1.3;
      const tx1 = 2.4;
      k.box('matte', con[0], tx0 - S.x0 + 0.3, 3.6, 0.24, (S.x0 - 0.3 + tx0) / 2, S.rise + 1.5, zTop, 0, 0, 0, 0);
      k.box('matte', con[1], S.x1 + 0.3 - tx1, 3.6, 0.24, (S.x1 + 0.3 + tx1) / 2, S.rise + 1.5, zTop, 0, 0, 0, 0);
      k.box('matte', con[2], tx1 - tx0, 1.3, 0.24, (tx0 + tx1) / 2, S.rise + 2.75, zTop, 0, 0, 0, 0);
      for (const x of [tx0, tx1]) k.box('satin', 0x3a4046, 0.07, 2.14, 0.3, x, S.rise + 1.07, zTop, 0, 0, 0, 0);
      k.box('satin', 0x3a4046, tx1 - tx0 + 0.07, 0.07, 0.3, (tx0 + tx1) / 2, S.rise + 2.12, zTop, 0, 0, 0, 0);
      // Painted to the shoulder, the line of it going up with the stairs; a landing's worth either end
      const tilt = Math.atan2(S.rise, S.run);
      const hyp = Math.hypot(S.run, S.rise);
      for (const [x, s] of [[S.x0, 1], [S.x1, -1]] as const) {
        k.box('satin', 0x4f6157, 0.006, 1.24, hyp, x + s * 0.004, S.rise / 2 + 0.62, S.foot - S.run / 2, tilt, 0, 0, 0);
        k.box('satin', 0xd8a02a, 0.008, 0.07, hyp, x + s * 0.005, S.rise / 2 + 1.36, S.foot - S.run / 2, tilt, 0, 0, 0);
        k.box('satin', 0x4f6157, 0.007, 1.36, 1.72, x + s * 0.0045, 0.62, S.foot + 0.86, 0, 0, 0, 0);
        k.box('satin', 0xd8a02a, 0.009, 0.07, 1.72, x + s * 0.0055, 1.33, S.foot + 0.86, 0, 0, 0, 0);
        k.box('satin', 0x4f6157, 0.007, 1.36, S.land + 0.45, x + s * 0.0045, S.rise + 0.62, zTop + S.land / 2 + 0.225, 0, 0, 0, 0);
        k.box('satin', 0xd8a02a, 0.009, 0.07, S.land, x + s * 0.0055, S.rise + 1.33, zTop + S.land / 2, 0, 0, 0, 0);
      }
      // Bulkhead lamps in their cages, on the battery
      for (const [x, s, y, zz] of [[S.x0, 1, 2.45, S.foot - 0.7], [S.x1, -1, 4.75, S.foot - 4.2], [S.x0, 1, S.rise + 2.3, zTop + 1.2]] as const) {
        k.box('satin', 0x2f3337, 0.06, 0.2, 0.36, x + s * 0.03, y, zz, 0, 0, 0, 0.01);
        for (const dz of [-0.09, 0, 0.09]) k.box('metal', G.gun, 0.012, 0.18, 0.012, x + s * 0.115, y, zz + dz, 0, 0, 0, 0);
        k.cyl('metal', 0x9aa2a8, 0.012, 0.012, 7.9 - y, x + s * 0.03, (7.9 + y) / 2, zz, 0, 0, 0, 6);
      }
      // What's been shaken down on to them
      const q = dice(5);
      for (let i = 0; i < 46; i++) {
        const u = q();
        const zz = u < 0.3 ? S.foot + q() * 1.6 : S.foot - q() * S.run;
        const up = Math.max(0, S.foot - zz);
        const y = up <= 0 ? 0 : (Math.floor((up / S.run) * S.steps) + 1) * (S.rise / S.steps);
        const d = 0.03 + q() * q() * 0.16;
        k.box('matte', [0x9a978e, 0x7d7972, 0xb4b0a6][i % 3], d, d * 0.6, d * 0.8, S.x0 + 0.15 + q() * (S.x1 - S.x0 - 0.3), y + d * 0.28, zz, 0, q() * 6, (q() - 0.5) * 0.3, 0);
      }
      k.in(S.x0 + 0.2, 0, S.foot + 1.2, 0, HP, 0, () => extinguisher(k));
      // A pipe up the corner, a conduit, a bulkhead lamp gone out
      k.cyl('satin', 0x8f2a20, 0.05, 0.05, 8.2, S.x1 - 0.12, 3.9, END_Z - 0.42, 0, 0, 0, 12);
      k.cyl('metal', 0x9aa2a8, 0.016, 0.016, 8.2, S.x0 + 0.06, 3.9, END_Z - 0.6, 0, 0, 0, 8);
      k.box('satin', 0xd8d4c8, 0.12, 0.2, 0.34, S.x0 + 0.06, S.rise + 1.9, zTop + 1.4, 0, 0, 0, 0.02);
    });
    const kitIn = (g: THREE.Object3D): void => g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mm = m.material as THREE.Material;
      m.castShadow = m.receiveShadow = !mm.transparent;
    });
    kitIn(shell);
    this.group.add(shell);
    // Colliders: the end wall round its door, the stairs' sides
    this.wall(-0.6, 1.3, 0, 3.9, END_Z - 0.4, END_Z, false);
    this.wall(2.5, DEEP + 0.4, 0, 3.9, END_Z - 0.4, END_Z, false);
    this.wall(1.3, 2.5, 2.14, 3.9, END_Z - 0.4, END_Z, false);
    this.wall(S.x0 - 0.3, S.x0, 0, 8, zTop, END_Z - 0.3, false);
    this.wall(S.x1, S.x1 + 0.3, 0, 8, zTop, END_Z - 0.3, false);
    this.wall(S.x0 - 0.3, 1.3, S.rise, S.rise + 3, zTop - 0.12, zTop + 0.12, false);
    this.wall(2.4, S.x1 + 0.3, S.rise, S.rise + 3, zTop - 0.12, zTop + 0.12, false);
    this.proxy(DEEP + 1, 8, 0.4, DEEP / 2, 4, END_Z - 3, 'concrete');

    const door = (w: number, col: number, bar: boolean): THREE.Group => {
      const g = model((k) => {
        k.box('satin', col, w, 2.1, 0.05, w / 2, 1.05, 0, 0, 0, 0, 0.008);
        for (const s of [-1, 1]) {
          k.box('satin', col, w - 0.24, 0.8, 0.006, w / 2, 0.55, s * 0.027, 0, 0, 0, 0);
          k.box('metal', G.steel, w - 0.06, 0.22, 0.004, w / 2, 0.14, s * 0.027, 0, 0, 0, 0);
        }
        if (bar) {
          k.cyl('metal', G.steel, 0.018, 0.018, w - 0.2, w / 2, 1.02, 0.09, 0, 0, HP, 12);
          for (const x of [0.12, w - 0.12]) k.box('satin', 0x2a2d31, 0.07, 0.14, 0.08, x, 1.02, 0.06, 0, 0, 0, 0.01);
          k.print('fireDoor', 0.16, 0.16, w / 2, 1.62, 0.028);
        }
        for (const y of [0.3, 1.05, 1.8]) k.cyl('metal', G.steel, 0.014, 0.014, 0.12, 0, y, 0.03, 0, 0, 0, 8);
      });
      kitIn(g);
      this.group.add(g);
      return g;
    };
    const stairDoor = door(1.2, 0x8f2a20, true);
    stairDoor.position.set(1.3, 0.01, END_Z - 0.05);
    const topDoor = door(1.1, 0x5b6670, true);
    topDoor.position.set(1.3, S.rise + 0.01, zTop + 0.02);

    // The lamps' own light (theirs is off the battery, not the mains)
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffedcf, toneMapped: false });
    const halo = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffc987, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 });
    for (const [x, s, y, zz] of [[S.x0, 1, 2.45, S.foot - 0.7], [S.x1, -1, 4.75, S.foot - 4.2], [S.x0, 1, S.rise + 2.3, zTop + 1.2]] as const) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.13, 0.28), lampMat);
      l.position.set(x + s * 0.075, y, zz);
      const h = new THREE.Sprite(halo);
      h.position.set(x + s * 0.2, y, zz);
      h.scale.setScalar(1.3);
      this.group.add(l, h);
    }

    // What it says on the wall
    const say = cv(512, 512, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = 'rgba(232,226,208,0.92)';
      g.textAlign = 'center';
      g.font = '900 150px "Arial Black",Arial,sans-serif';
      g.fillText('ROOF', w / 2, 190, 470);
      g.font = '800 38px Arial,sans-serif';
      g.fillText('CALAMITY COMPANY', w / 2, 260, 440);
      g.lineWidth = 34;
      g.lineCap = 'butt';
      g.strokeStyle = g.fillStyle;
      g.beginPath();
      g.moveTo(130, 460);
      g.lineTo(350, 330);
      g.stroke();
      g.beginPath();
      g.moveTo(262, 318);
      g.lineTo(372, 318);
      g.lineTo(340, 418);
      g.stroke();
      // (stencilled: the paint's thin)
      g.globalCompositeOperation = 'destination-out';
      const r = dice(77);
      for (let i = 0; i < 900; i++) {
        g.globalAlpha = r() * 0.6;
        g.fillRect(r() * w, r() * h, 1 + r() * 5, 1 + r() * 2);
      }
    });
    const stencil = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35), insideLight(new THREE.MeshStandardMaterial({ map: tex(say), transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 })));
    stencil.position.set(S.x1 - 0.004, 2.55, S.foot + 0.6);
    stencil.rotation.y = -HP;
    this.group.add(stencil);

    // Daylight round the edges of it
    const c = cv(128, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.shadowColor = '#fff';
      g.shadowBlur = 16;
      g.strokeStyle = '#fff';
      g.lineWidth = 5;
      g.strokeRect(22, 20, w - 44, h - 40);
      g.strokeRect(22, 20, w - 44, h - 40);
    });
    const exitGlow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.45), new THREE.MeshBasicMaterial({ map: tex(c), color: 0xffd6a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    exitGlow.position.set(1.85, S.rise + 1.06, zTop + 0.09);
    this.group.add(exitGlow);

    return { stairDoor, exitGlow };
  }

  // --------------------------------------------------------------- outside

  private outside(): THREE.Group {
    const g = new THREE.Group();
    // The same sunrise and the same city as from the roof, the tower turned so its long side's down −z
    const turn = new THREE.Group();
    turn.rotation.y = -HP;
    turn.position.set(52, 0, -240);
    const town = city();
    turn.add(town.group);
    const low = new DawnClouds(-190, 60, 420, 2600, 3, { x: -110, z: 0, r: 520 }, 0.9);
    const far = new DawnClouds(330, 90, 460, 2600, 7, null, 1.0);
    turn.add(low.mesh, far.mesh);
    g.add(turn);
    const dome = skyDome();
    g.add(dome);
    g.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m?.uniforms?.uSun) m.uniforms.uSun.value.copy(SUN2);
    });
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffa860, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0.7 }));
    flare.scale.setScalar(1500);
    flare.position.copy(SUN2).multiplyScalar(7000);
    g.add(flare);
    void SUN;
    this.group.add(g);
    return g;
  }

  private light(): { sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight } {
    const sun = new THREE.DirectionalLight(0xffa45c, 5.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 1024);
    const c = sun.shadow.camera as THREE.OrthographicCamera;
    c.left = -17;
    c.right = 17;
    c.top = 9;
    c.bottom = -9;
    c.near = 5;
    c.far = 170;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.group.add(sun, sun.target);
    const hemi = new THREE.HemisphereLight(0xb4c2e2, 0xa07c66, 2.3);
    this.group.add(hemi);
    kitLight.uPower.value = 1;
    kitLight.uSky.value = 1;
    kitLight.uFlash.value = 0;
    kitLight.uAlarm.value = 0;
    unscorch();
    kitLight.uCut.value.set(0, -999, 0, 0);
    return { sun, hemi };
  }
}
