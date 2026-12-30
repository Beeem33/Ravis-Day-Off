import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './OfficeLevelBuilder';
import { Kit, M, doorLeaf, flatMonitor, keyboardSet, sideboard, std, taskChair, towerCase, waterCoolerDetailed, workDesk, coffeeMachine, mug } from './WorkstationProps';
import { cable, cageLamp, duct, pipe } from './MechanicalProps';
import { airDiffuser, smokeDetector, sprinklerHead, trimWalls } from './Trim';
import { fileCabinet, flowerPot, paperStack, roomSign, scatteredPaper, vendingMachine } from './OfficeProps';
import { fireExtinguisher } from './Dressing';
import { gasBottles, mopBucket, staffLockers } from './BasementClutter';
import { SodaMachine } from './SodaMachine';

/**
 * Level5Halls — the back corridors of Ravi's floor, between the door he comes
 * down through and the service lift: a corridor off the stairs, the staff
 * area with everything in it turned over, a cross corridor, and the last
 * stretch to the lift doors. The power's off and the ceiling's coming down.
 *
 * The ceiling is a real one: a grid of tiles under the slab, with the ducts,
 * the sprinkler main and the cables in the gap to be seen up through the
 * holes. The doors are real too, each set back in an opening in the wall.
 * Whatever moves (tiles that fall, the duct, the door somebody shuts) comes
 * back separately in `HallsData` for the scene to run.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Wall thickness; the tiles' height; the slab's over them; a doorway's. */
const T = 0.24;
export const CEIL = 2.86;
const DECK = 3.55;
const DOOR = { w: 1.0, h: 2.12 };

/** The last hall's end wall, where the lift doors are. */
export const HALL_END = 18;

export interface FallTile {
  obj: THREE.Mesh;
  /** Which of the events it goes with, and how long after it starts. */
  group: 'first' | 'duct' | 'row' | 'lift';
  delay: number;
  /** The way the corner that lets go first is. */
  tip: THREE.Vector3;
}

export interface Smear {
  mesh: THREE.Mesh;
  /** How many of its segments are down. */
  segments: number;
}

export interface HallsData {
  /** Everything that moves: goes in after the rest has been folded together. */
  live: THREE.Group;
  tiles: FallTile[];
  /** The light fitting that comes down at one end (turned about its Z), and where it sparks. */
  dangler: { pivot: THREE.Group; tip: THREE.Object3D };
  /** The duct that comes through the ceiling: how it's held, how it ends up, and what it blocks once it's down. */
  duct: { obj: THREE.Group; up: { pos: THREE.Vector3; rot: THREE.Euler }; hung: { pos: THREE.Vector3; rot: THREE.Euler }; down: { pos: THREE.Vector3; rot: THREE.Euler }; block: Collider; mouth: THREE.Object3D };
  /** The cover on the open end of it, and what else comes off it. */
  vent: { grille: THREE.Object3D; panels: THREE.Object3D[]; torch: THREE.PointLight };
  soda: SodaMachine;
  /** The door somebody is looking round: swings about its Y; 0 shut. */
  peek: { hinge: THREE.Group; block: Collider };
  /** The tube that's on its way out, and its light. */
  tube: { mat: THREE.MeshStandardMaterial; light: THREE.PointLight };
  vending: { light: THREE.PointLight };
  smears: Smear[];
}

export interface HallsHost {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  put(o: THREE.Object3D, x: number, z: number, yaw?: number, y?: number): void;
}

// ------------------------------------------------------------------ the plan

/** Ceilings and floors, x0 x1 z0 z1. */
const ROOMS = {
  stairs: [-34, -16, 12.2, 15.6],
  staff: [-16, -4, 9.5, 18],
  cross: [-4, 0, -1.7, 16],
  hall: [0, HALL_END, -1.7, 1.7],
  records: [-29, -22.5, 7.6, 12.2],
  office: [-9.5, -4, 2, 7],
  cupboard: [6.9, 9.5, -3.7, -1.7]
} as const;

/** Where the people and the things that happen to them are (shared with Level5Life). */
export const PLAN = {
  spawn: V(-32.6, 0, 13.9),
  recordsDoor: V(-26, 0, 12.2),
  tube: V(-25.4, CEIL, 14.1),
  dangler: V(-20.6, CEIL, 14.75),
  duct: V(-9.2, 0, 13.1),
  rowZ: [9.6, 4.0] as const,
  officeDoor: V(-4, 0, 4.5),
  peekDoor: V(8.2, 0, -1.7),
  /** Against the wall at the far end of the cross corridor, facing up it. */
  soda: V(-2.45, 0, -1.18)
};

interface Opening {
  at: number;
  w?: number;
  h?: number;
  /** A door shut in it: its colour. None: a way through. */
  leaf?: number;
  /** Which end the handle's at. */
  hand?: 1 | -1;
}

let rnd = 7;
/** The same dirt and the same missing tiles every time. */
const rand = (): number => {
  rnd = (rnd * 16807) % 2147483647;
  return rnd / 2147483647;
};

// ------------------------------------------------------------------ surfaces

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const WALL_U = 5.2;

/** Painted plaster, 5.2 m of it by the slab's height: gloss dado below, a stripe, years of trolleys. */
function wallTexture(): THREE.CanvasTexture {
  const W = 2048;
  const H = 1400;
  const [c, g] = canvas(W, H);
  const y = (m: number): number => H - (m / DECK) * H;
  g.fillStyle = '#a9a798';
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#5c6f69';
  g.fillRect(0, y(1.12), W, H);
  g.fillStyle = '#35423f';
  g.fillRect(0, y(1.16), W, y(1.12) - y(1.16));
  // Mottling: big soft patches where it's been painted over, and grain
  for (let i = 0; i < 240; i++) {
    const r = 40 + rand() * 170;
    const px = rand() * W;
    const py = rand() * H;
    const gr = g.createRadialGradient(px, py, 0, px, py, r);
    const d = rand() < 0.55;
    gr.addColorStop(0, d ? 'rgba(48,44,34,0.07)' : 'rgba(255,252,236,0.05)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(px - r, py - r, r * 2, r * 2);
  }
  const img = g.getImageData(0, 0, W, H);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 11;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // Damp down from the ceiling
  for (let i = 0; i < 26; i++) {
    const x = rand() * W;
    const l = 90 + rand() * 420;
    const w = 5 + rand() * 24;
    const gr = g.createLinearGradient(0, y(CEIL), 0, y(CEIL) + l);
    gr.addColorStop(0, `rgba(70,54,30,${0.12 + rand() * 0.2})`);
    gr.addColorStop(1, 'rgba(70,54,30,0)');
    g.fillStyle = gr;
    g.fillRect(x, y(CEIL) - 10, w, l + 10);
  }
  // Trolley scuffs along the dado, chips through to the plaster, cracks
  g.lineCap = 'round';
  for (let i = 0; i < 90; i++) {
    const x = rand() * W;
    const py = y(0.25 + rand() * 0.75);
    g.strokeStyle = rand() < 0.5 ? 'rgba(20,22,22,0.3)' : 'rgba(210,214,204,0.16)';
    g.lineWidth = 1 + rand() * 3;
    g.beginPath();
    g.moveTo(x, py);
    g.lineTo(x + 30 + rand() * 240, py + (rand() - 0.5) * 9);
    g.stroke();
  }
  for (let i = 0; i < 46; i++) {
    const x = rand() * W;
    const py = y(0.1 + rand() * 1.1);
    g.fillStyle = rand() < 0.6 ? '#b9b4a4' : '#8d8775';
    g.beginPath();
    const n = 7;
    const r = 3 + rand() * 12;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const q = r * (0.55 + rand() * 0.6);
      g[k ? 'lineTo' : 'moveTo'](x + Math.cos(a) * q, py + Math.sin(a) * q * 0.7);
    }
    g.fill();
  }
  for (let i = 0; i < 9; i++) {
    let x = rand() * W;
    let py = y(CEIL) + rand() * 200;
    g.strokeStyle = 'rgba(30,28,24,0.55)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(x, py);
    for (let k = 0; k < 14; k++) {
      x += (rand() - 0.5) * 44;
      py += 12 + rand() * 34;
      g.lineTo(x, py);
    }
    g.stroke();
  }
  // Feet of dirt along the skirting
  const foot = g.createLinearGradient(0, y(0.5), 0, H);
  foot.addColorStop(0, 'rgba(18,17,14,0)');
  foot.addColorStop(1, 'rgba(18,17,14,0.42)');
  g.fillStyle = foot;
  g.fillRect(0, y(0.5), W, H);
  return tex(c);
}

/** Vinyl floor tiles, 4.8 m square of them, and how wet they are. */
function floorTextures(): { map: THREE.CanvasTexture; rough: THREE.CanvasTexture } {
  const S = 1536;
  const [c, g] = canvas(S, S);
  const [r, q] = canvas(S / 2, S / 2);
  const N = 12;
  const t = S / N;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const v = 74 + rand() * 13 + ((i + j) % 2 ? 7 : 0);
      g.fillStyle = `rgb(${v},${v + 3},${v + 1})`;
      g.fillRect(i * t, j * t, t, t);
      g.save();
      g.beginPath();
      g.rect(i * t, j * t, t, t);
      g.clip();
      for (let k = 0; k < 70; k++) {
        g.fillStyle = rand() < 0.5 ? 'rgba(178,182,172,0.13)' : 'rgba(16,18,20,0.16)';
        g.fillRect(i * t + rand() * t, j * t + rand() * t, 1 + rand() * 6, 1 + rand() * 4);
      }
      g.restore();
      g.strokeStyle = 'rgba(14,15,16,0.75)';
      g.lineWidth = 2;
      g.strokeRect(i * t, j * t, t, t);
      const rv = 118 + rand() * 40;
      q.fillStyle = `rgb(${rv},${rv},${rv})`;
      q.fillRect((i * t) / 2, (j * t) / 2, t / 2, t / 2);
    }
  for (let i = 0; i < 120; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const a = 40 + rand() * 150;
    const gr = g.createRadialGradient(x, y, 0, x, y, a);
    gr.addColorStop(0, `rgba(22,19,14,${0.06 + rand() * 0.12})`);
    gr.addColorStop(1, 'rgba(22,19,14,0)');
    g.fillStyle = gr;
    g.fillRect(x - a, y - a, a * 2, a * 2);
  }
  // Heel marks and grit
  for (let i = 0; i < 70; i++) {
    g.strokeStyle = `rgba(10,10,10,${0.2 + rand() * 0.3})`;
    g.lineWidth = 2 + rand() * 4;
    const x = rand() * S;
    const y = rand() * S;
    const a = rand() * 7;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(x + Math.cos(a) * 40, y + Math.sin(a) * 40, x + Math.cos(a + 0.5) * 90, y + Math.sin(a + 0.5) * 90);
    g.stroke();
  }
  // Where the water's lying
  for (let i = 0; i < 9; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const a = 60 + rand() * 150;
    for (const [cx, k] of [[g, 1], [q, 0.5]] as const) {
      const gr = cx.createRadialGradient(x * k, y * k, 0, x * k, y * k, a * k);
      const dark = cx === g ? 'rgba(12,15,17,0.2)' : 'rgba(24,24,24,1)';
      gr.addColorStop(0, dark);
      gr.addColorStop(0.72, dark);
      gr.addColorStop(1, 'rgba(24,24,24,0)');
      cx.fillStyle = gr;
      cx.beginPath();
      cx.ellipse(x * k, y * k, a * k, a * k * (0.5 + rand() * 0.4), rand() * 3, 0, 7);
      cx.fill();
    }
  }
  return { map: tex(c), rough: tex(r, false) };
}

/** A mineral-fibre ceiling tile: fissured, pinholed; `wet` ones brown round the middle. */
function tileTexture(wet: boolean): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S, S);
  g.fillStyle = '#c9c8bf';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(58,56,48,${0.1 + rand() * 0.35})`;
    const l = rand() < 0.2 ? 4 + rand() * 9 : 1 + rand() * 2;
    g.save();
    g.translate(rand() * S, rand() * S);
    g.rotate(rand() * 3.1);
    g.fillRect(0, 0, l, 1.3);
    g.restore();
  }
  if (wet) {
    // Tide marks: it's dried and come through again, each time a little further out
    const edge = (a: number): number => 0.62 + 0.13 * Math.sin(a * 2 + 0.7) + 0.09 * Math.sin(a * 3 + 2) + 0.05 * Math.sin(a * 5) + 0.03 * Math.sin(a * 11 + 1);
    for (const [r, fill, line] of [[0.5, 0.2, 0.42], [0.38, 0.13, 0.28], [0.26, 0.12, 0.2]] as const) {
      g.beginPath();
      for (let k = 0; k <= 90; k++) {
        const a = (k / 90) * Math.PI * 2;
        const q = S * r * edge(a + r * 2);
        g[k ? 'lineTo' : 'moveTo'](S * 0.47 + Math.cos(a) * q, S * 0.54 + Math.sin(a) * q);
      }
      g.fillStyle = `rgba(112,82,38,${fill})`;
      g.fill();
      g.strokeStyle = `rgba(86,58,22,${line})`;
      g.lineWidth = 2.5;
      g.stroke();
    }
  }
  const e = g.createLinearGradient(0, 0, 0, S);
  e.addColorStop(0, 'rgba(0,0,0,0.25)');
  e.addColorStop(0.04, 'rgba(0,0,0,0)');
  e.addColorStop(0.96, 'rgba(0,0,0,0)');
  e.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = e;
  g.fillRect(0, 0, S, S);
  return tex(c);
}

const bloodMats = new Map<string, THREE.MeshStandardMaterial>();
/** Blood, dried a little: a drag's length of it (runs up V), a pool, a hand down a wall, a spray. */
function bloodMat(kind: 'smear' | 'pool' | 'hand' | 'spray'): THREE.MeshStandardMaterial {
  const had = bloodMats.get(kind);
  if (had) return had;
  const S = kind === 'smear' ? 512 : 256;
  const [c, g] = canvas(kind === 'smear' ? 256 : S, S);
  const W = c.width;
  const red = (a: number): string => `rgba(${96 + rand() * 24},${4 + rand() * 6},${6 + rand() * 5},${a})`;
  if (kind === 'smear') {
    // Two heels and a back: long streaks, wrapping top to bottom
    for (let i = 0; i < 240; i++) {
      const u = rand();
      const mid = Math.abs(u - 0.5) * 2;
      const x = W * (0.12 + u * 0.76);
      g.fillStyle = red((1 - mid * mid) * (0.1 + rand() * 0.24));
      const l = 60 + rand() * 330;
      const y = rand() * S;
      const w = 1.5 + rand() * 9;
      for (const o of [0, -S]) {
        g.beginPath();
        g.ellipse(x + Math.sin(i) * 3, y + o + l / 2, w, l / 2, 0, 0, 7);
        g.fill();
      }
    }
    for (const h of [0.25, 0.74])
      for (let i = 0; i < 24; i++) {
        g.fillStyle = red(0.2);
        g.fillRect(W * h + (rand() - 0.5) * 16, rand() * S, 2 + rand() * 5, 80 + rand() * 200);
      }
  } else if (kind === 'pool') {
    g.fillStyle = 'rgba(92,5,8,0.96)';
    g.beginPath();
    for (let k = 0; k <= 40; k++) {
      const a = (k / 40) * Math.PI * 2;
      const r = S * (0.33 + 0.06 * Math.sin(a * 3 + 1) + 0.035 * Math.sin(a * 7) + 0.015 * Math.sin(a * 13));
      g[k ? 'lineTo' : 'moveTo'](S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r);
    }
    g.fill();
    for (let i = 0; i < 30; i++) {
      const a = rand() * 7;
      const r = S * (0.36 + rand() * 0.12);
      g.beginPath();
      g.arc(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 1 + rand() * 4, 0, 7);
      g.fill();
    }
  } else if (kind === 'hand') {
    // The palm, four fingers and a thumb; then dragged down
    for (let y = 0; y < 150; y += 3) {
      const k = 1 - y / 150;
      g.globalAlpha = 0.12 * k + 0.02;
      g.fillStyle = 'rgb(110,8,10)';
      for (let f = 0; f < 5; f++) g.fillRect(88 + f * 18 + (rand() - 0.5) * 3, 96 + y, 11 * (0.5 + k * 0.6), 4);
    }
    g.globalAlpha = 0.9;
    g.fillStyle = 'rgb(112,8,10)';
    g.beginPath();
    g.ellipse(128, 108, 36, 32, 0, 0, 7);
    g.fill();
    for (const [x, y, a, l] of [[98, 62, -0.2, 27], [118, 50, -0.05, 31], [138, 50, 0.07, 30], [157, 62, 0.22, 24], [80, 106, -1.05, 24]] as const) {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.beginPath();
      g.ellipse(0, 0, 8.5, l, 0, 0, 7);
      g.fill();
      g.restore();
    }
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 240; i++) {
      g.globalAlpha = rand() * 0.5;
      g.fillRect(60 + rand() * 130, 20 + rand() * 130, 1 + rand() * 4, 1 + rand() * 3);
    }
  } else {
    for (let i = 0; i < 260; i++) {
      const a = (rand() - 0.5) * 1.7 - Math.PI / 2;
      const r = Math.pow(rand(), 0.7) * S * 0.72;
      g.fillStyle = red(0.6 + rand() * 0.4);
      g.save();
      g.translate(S / 2 + Math.cos(a) * r, S * 0.9 + Math.sin(a) * r);
      g.rotate(a);
      g.beginPath();
      g.ellipse(0, 0, 2 + rand() * 7, 1 + rand() * 2.6, 0, 0, 7);
      g.fill();
      g.restore();
    }
  }
  const map = tex(c);
  const m = new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: kind === 'pool' ? 0.12 : 0.34, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  bloodMats.set(kind, m);
  return m;
}

/** A box whose texture runs on in metres from its neighbours', however long it is. */
function runBox(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, su: number, sv: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const [a, b] = Math.abs(n.getY(i)) > 0.5 ? [p.getX(i), p.getZ(i)] : Math.abs(n.getX(i)) > 0.5 ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv.setXY(i, a / su, b / sv);
  }
  return g;
}

// ------------------------------------------------------------------ one-offs

/** A recessed fitting, 1.2 × 0.6: tray, three tubes behind a prismatic panel. `lit`: what the panel's made of. */
function troffer(panel: THREE.Material): THREE.Group {
  const k = new Kit();
  const tray = std(0xc6cac8, 0.5, 0.2);
  k.box(1.19, 0.012, 0.59, tray, 0, 0.1, 0);
  for (const s of [-1, 1]) {
    k.box(1.19, 0.1, 0.012, tray, 0, 0.05, s * 0.29);
    k.box(0.012, 0.1, 0.58, tray, s * 0.589, 0.05, 0);
    k.box(1.19, 0.014, 0.035, tray, 0, 0.004, s * 0.275);
    k.box(0.035, 0.014, 0.59, tray, s * 0.577, 0.004, 0);
  }
  for (const z of [-0.17, 0, 0.17]) k.cyl(0.013, 0.013, 1.12, panel, 0, 0.055, z, 0, 0, Math.PI / 2, 8);
  for (let x = -0.5; x <= 0.51; x += 0.1) k.box(0.004, 0.034, 0.52, tray, x, 0.022, 0);
  for (const z of [-0.0866, 0.0866]) k.box(1.12, 0.034, 0.004, tray, 0, 0.022, z);
  return k.build();
}

/** Somebody under a sheet: the shape of them, the folds, and where it's come through. */
function sheeted(seed: number): THREE.Group {
  const NX = 30;
  const NZ = 58;
  const W = 1.02;
  const L = 2.12;
  const g = new THREE.PlaneGeometry(W, L, NX, NZ);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  // Along him (−Z the head): how high and how wide he is
  const shape: [number, number, number][] = [[-0.92, 0.0, 0.1], [-0.84, 0.17, 0.1], [-0.72, 0.19, 0.11], [-0.62, 0.12, 0.09], [-0.5, 0.2, 0.24], [-0.3, 0.215, 0.25], [-0.05, 0.17, 0.21], [0.12, 0.17, 0.22], [0.4, 0.13, 0.19], [0.7, 0.1, 0.17], [0.84, 0.13, 0.15], [0.93, 0.235, 0.13], [0.985, 0.18, 0.12], [1.03, 0, 0.12]];
  const at = (z: number): [number, number] => {
    for (let i = 0; i < shape.length - 1; i++) {
      const [z0, h0, w0] = shape[i];
      const [z1, h1, w1] = shape[i + 1];
      if (z >= z0 && z <= z1) {
        const k = (z - z0) / (z1 - z0);
        const s = k * k * (3 - 2 * k);
        return [h0 + (h1 - h0) * s, w0 + (w1 - w0) * s];
      }
    }
    return [0, 0.1];
  };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const [h, w] = at(z);
    const d = Math.max(0, Math.abs(x) - w * 0.62);
    const fall = Math.exp(-Math.pow(d / 0.1, 2) * 1.1);
    // Folds run off him to the floor, and there's one down the middle where it was folded
    const run = Math.sin(z * 26 + 2.4 * Math.sin(z * 7 + seed) + seed * 3) * Math.exp(-Math.pow((d - 0.12) / 0.13, 2));
    const crease = 0.011 * run + 0.0035 * Math.sin(x * 31 + z * 9 + seed);
    const hem = 0.004 * (1 + Math.sin(z * 17 + x * 23 + seed));
    p.setY(i, Math.max(0.006, h * 1.22 * fall + crease + hem * (1 - fall)));
    p.setX(i, x + 0.03 * Math.sin(z * 5 + seed) + 0.014 * Math.sin(z * 19 + seed * 3) * Math.sign(x));
  }
  g.computeVertexNormals();
  const [c, q] = canvas(256, 512);
  q.fillStyle = '#c3c4bd';
  q.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 500; i++) {
    q.fillStyle = rand() < 0.5 ? 'rgba(90,92,86,0.1)' : 'rgba(255,255,250,0.1)';
    q.fillRect(rand() * 256, rand() * 512, 1, 6 + rand() * 40);
  }
  for (const [x, y, r] of [[118 + seed * 9, 160 + seed * 31, 46], [140, 60 + seed * 8, 20]]) {
    for (let k = 0; k < 8; k++) {
      const gr = q.createRadialGradient(x, y, 0, x + (rand() - 0.5) * 20, y + (rand() - 0.5) * 24, r * (0.6 + rand() * 0.7));
      gr.addColorStop(0, 'rgba(96,6,8,0.55)');
      gr.addColorStop(0.75, 'rgba(110,12,12,0.4)');
      gr.addColorStop(1, 'rgba(120,20,16,0)');
      q.fillStyle = gr;
      q.fillRect(0, 0, 256, 512);
    }
  }
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.92, side: THREE.DoubleSide }));
  const out = new THREE.Group();
  out.add(m);
  return out;
}

/** A green running-man sign over a way out, on its battery. */
function exitSign(): THREE.Group {
  const [c, g] = canvas(256, 128);
  g.fillStyle = '#0c7a3a';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = g.fillStyle = '#effff2';
  g.lineWidth = 9;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.arc(66, 28, 9, 0, 7);
  g.fill();
  const line = (pts: number[][]): void => {
    g.beginPath();
    pts.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x, y));
    g.stroke();
  };
  line([[60, 44], [52, 74], [68, 88], [62, 110]]);
  line([[52, 74], [38, 94], [18, 94]]);
  line([[60, 46], [40, 54], [34, 70]]);
  line([[62, 46], [80, 60], [94, 54]]);
  g.fillRect(108, 14, 34, 100);
  line([[166, 64], [234, 64]]);
  line([[208, 40], [234, 64], [208, 88]]);
  const t = tex(c);
  const k = new Kit();
  k.round(0.42, 0.22, 0.06, 0.012, std(0xd9ddd8, 0.5), 0, 0, 0);
  const o = k.build();
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.18), new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.75, roughness: 0.4 }));
  face.position.z = 0.0315;
  o.add(face);
  const b = face.clone();
  b.position.z = -0.0315;
  b.rotation.y = Math.PI;
  o.add(b);
  return o;
}

/** Bits of broken tile and plaster on the floor under a hole. */
function wreckage(seed: number, r: number, mat: THREE.Material, n = 16): THREE.Group {
  const k = new Kit();
  const grit = std(0x9a978c, 0.95);
  for (let i = 0; i < n; i++) {
    const a = rand() * 7;
    const d = Math.sqrt(rand()) * r;
    const s = 0.05 + rand() * 0.2;
    // Snapped, not sawn: three to five sides, none the same
    const sh = new THREE.Shape();
    const m = 3 + Math.floor(rand() * 3);
    for (let q = 0; q < m; q++) {
      const b = (q / m) * Math.PI * 2 + rand() * 0.7;
      sh[q ? 'lineTo' : 'moveTo'](Math.cos(b) * s * (0.6 + rand() * 0.6), Math.sin(b) * s * (0.6 + rand() * 0.6));
    }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.018, bevelEnabled: false });
    k.add(g, mat, Math.cos(a + seed) * d, 0.012 + rand() * 0.02, Math.sin(a + seed) * d, -Math.PI / 2 + (rand() - 0.5) * 0.35, (rand() - 0.5) * 0.3, rand() * 7);
  }
  for (let i = 0; i < n * 2; i++) {
    const a = rand() * 7;
    const d = Math.sqrt(rand()) * r * 1.3;
    const s = 0.008 + rand() * 0.024;
    k.add(new THREE.DodecahedronGeometry(s, 0), grit, Math.cos(a) * d, s * 0.5, Math.sin(a) * d, rand() * 3, rand() * 3, 0);
  }
  return k.build();
}

// ------------------------------------------------------------------- the lot

export function buildHalls(h: HallsHost): HallsData {
  rnd = 7;
  const live = new THREE.Group();
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.72 });
  const fl = floorTextures();
  const floorMat = new THREE.MeshStandardMaterial({ map: fl.map, roughnessMap: fl.rough, roughness: 1, metalness: 0 });
  const deckMat = std(0x4a4a48, 0.95);
  const tileMat = new THREE.MeshStandardMaterial({ map: tileTexture(false), roughness: 0.95 });
  const wetMat = new THREE.MeshStandardMaterial({ map: tileTexture(true), roughness: 0.95 });
  const deadTube = std(0xb9bfc0, 0.35);
  const tubeMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, emissive: 0xe4f1ff, emissiveIntensity: 2.2, roughness: 0.4 });
  const boxes: THREE.Box3[] = [];

  const solid = (g: THREE.BufferGeometry, mat: THREE.Material, surface = 'plaster', collide = true): void => {
    const m = new THREE.Mesh(g, mat);
    m.userData.surface = surface;
    h.group.add(m);
    h.shootables.push(m);
    if (collide) {
      g.computeBoundingBox();
      h.colliders.push({ box: g.boundingBox!.clone() });
    }
  };

  // ---- Walls, a run at a time: the openings left in each, and what's in them
  const wall = (axis: 'x' | 'z', line: number, a0: number, a1: number, holes: Opening[] = []): void => {
    const piece = (p0: number, p1: number, y0: number, y1: number): void => {
      const g = axis === 'x' ? runBox(p0, p1, y0, y1, line - T / 2, line + T / 2, WALL_U, DECK) : runBox(line - T / 2, line + T / 2, y0, y1, p0, p1, WALL_U, DECK);
      solid(g, wallMat);
      boxes.push(new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute));
    };
    let from = a0;
    for (const o of [...holes].sort((p, q) => p.at - q.at)) {
      const w = o.w ?? DOOR.w;
      const top = o.h ?? DOOR.h;
      piece(from, o.at - w / 2, 0, DECK);
      piece(o.at - w / 2, o.at + w / 2, top, DECK);
      from = o.at + w / 2;
      if (o.leaf === undefined) continue;
      const leaf = doorLeaf(w - 0.05, top - 0.03, o.leaf, o.hand ?? 1);
      h.put(leaf, axis === 'x' ? o.at : line, axis === 'x' ? line : o.at, axis === 'x' ? Math.PI / 2 : 0, 0.008);
      h.colliders.push({ box: axis === 'x' ? new THREE.Box3(V(o.at - w / 2, 0, line - 0.06), V(o.at + w / 2, top, line + 0.06)) : new THREE.Box3(V(line - 0.06, 0, o.at - w / 2), V(line + 0.06, top, o.at + w / 2)) });
    }
    piece(from, a1, 0, DECK);
  };
  const t = T / 2;
  const OAK = 0x6e5a42;
  const BLUE = 0x46586a;
  // The corridor from the stairs
  wall('z', -34, 12.2 - t, 15.6 + t, [{ at: 13.9, w: 1.06, leaf: 0x7d2a22, hand: -1 }]);
  wall('x', 12.2, -34 + t, -16 - t, [{ at: -31, leaf: OAK }, { at: PLAN.recordsDoor.x, w: 1.1 }]);
  wall('x', 15.6, -34 + t, -16 - t, [{ at: -28.4, leaf: OAK, hand: -1 }, { at: -18.4, leaf: BLUE }]);
  // Records
  wall('z', -29, 7.6 - t, 12.2 - t);
  wall('z', -22.5, 7.6 - t, 12.2 - t);
  wall('x', 7.6, -29 + t, -22.5 - t);
  // The staff area
  wall('z', -16, 9.5 - t, 12.2 + t);
  wall('z', -16, 15.6 - t, 18 + t);
  wall('x', 9.5, -16 + t, -4 - t, [{ at: -13.4, leaf: OAK }]);
  wall('x', 18, -16 + t, -4 - t);
  wall('z', -4, 15, 18 + t);
  // The cross corridor (its west wall runs the length of it, with the staff area's opening)
  wall('z', -4, -1.7 - t, 15, [{ at: PLAN.officeDoor.z, w: 1.1 }, { at: 13.3, w: 3.4, h: 2.5 }]);
  wall('z', 0, 1.7 - t, 16 + t, [{ at: 6.6, leaf: BLUE, hand: -1 }, { at: 12.4, leaf: OAK }]);
  wall('x', 16, -4 + t, 0 - t);
  // The office off it
  wall('z', -9.5, 2 - t, 7 + t);
  wall('x', 2, -9.5 + t, -4 - t);
  wall('x', 7, -9.5 + t, -4 - t);
  // The last stretch
  wall('x', -1.7, -4 + t, HALL_END - t, [{ at: PLAN.peekDoor.x }]);
  wall('x', 1.7, 0 + t, HALL_END - t, [{ at: 3.6, leaf: OAK }, { at: 12.4, leaf: BLUE, hand: -1 }]);
  wall('z', HALL_END, -1.7 - t, 1.7 + t, [{ at: 0, w: 1.24, h: 2.15 }]);
  wall('z', 6.9, -3.7 - t, -1.7 - t);
  wall('z', 9.5, -3.7 - t, -1.7 - t);
  wall('x', -3.7, 6.9 + t, 9.5 - t);

  // ---- Floors and the slab over
  for (const [x0, x1, z0, z1] of Object.values(ROOMS)) {
    solid(runBox(x0, x1, -0.3, 0, z0, z1, 4.8, 4.8), floorMat, 'concrete');
    solid(runBox(x0, x1, DECK, DECK + 0.25, z0, z1, 3, 3), deckMat, 'concrete');
  }

  h.put(trimWalls(boxes, { h: CEIL, skirting: 0x25292b, casing: 0x8d938c, angle: 0xb9bab2, skip: (w) => w.max.x > HALL_END - 0.2 && w.min.x > HALL_END - 0.3 }), 0, 0);

  // ---- The ceiling
  const tiles: FallTile[] = [];
  const grid: THREE.BufferGeometry[] = [];
  const dry: THREE.BufferGeometry[] = [];
  const wet: THREE.BufferGeometry[] = [];
  const holesAt: THREE.Vector3[] = [];
  const lights: { x: number; z: number; along: 'x' | 'z'; kind: 'dead' | 'tube' | 'dangler' | 'gone' }[] = [
    { x: -31.9, z: 13.9, along: 'x', kind: 'dead' }, { x: PLAN.tube.x, z: PLAN.tube.z, along: 'x', kind: 'tube' }, { x: PLAN.dangler.x, z: PLAN.dangler.z, along: 'x', kind: 'dangler' },
    { x: -13.6, z: 11.6, along: 'x', kind: 'dead' }, { x: -13.6, z: 16, along: 'x', kind: 'dead' }, { x: -6.4, z: 11.6, along: 'x', kind: 'dead' }, { x: -6.4, z: 16, along: 'x', kind: 'dead' },
    { x: -2, z: 13.2, along: 'z', kind: 'dead' }, { x: -2, z: 2.2, along: 'z', kind: 'dead' },
    { x: 2.7, z: 0, along: 'x', kind: 'dead' }, { x: 8.1, z: 0, along: 'x', kind: 'gone' }, { x: 13.5, z: 0, along: 'x', kind: 'dead' },
    { x: -25.7, z: 9.9, along: 'x', kind: 'dead' }, { x: -6.75, z: 4.5, along: 'x', kind: 'dead' }
  ];
  const bar = (x0: number, x1: number, z0: number, z1: number): void => {
    const b = new THREE.BoxGeometry(x1 - x0, 0.034, z1 - z0);
    b.translate((x0 + x1) / 2, CEIL + 0.012, (z0 + z1) / 2);
    grid.push(b);
  };
  const drops: { group: FallTile['group']; has(x: number, z: number): number }[] = [
    // (each gives how long after it starts that tile lets go; −1 not one of its)
    { group: 'first', has: (x, z) => (Math.abs(x + 21.8) < 0.95 && Math.abs(z - 13.3) < 0.65 ? 0.05 + (x + 22.8) * 0.16 : -1) },
    { group: 'duct', has: (x, z) => (Math.abs(x - PLAN.duct.x) < 1.35 && Math.abs(z - PLAN.duct.z) < 0.65 ? Math.abs(x - PLAN.duct.x) * 0.08 : -1) },
    { group: 'row', has: (x, z) => (x > -3.6 && x < -0.3 && z < PLAN.rowZ[0] && z > PLAN.rowZ[1] && (Math.floor((x + 4) * 1.7) + Math.floor(z * 1.7)) % 3 !== 0 ? (PLAN.rowZ[0] - z) * 0.1 + Math.abs((x * 7) % 1) * 0.06 + 0.04 : -1) },
    { group: 'lift', has: (x, z) => (Math.abs(x - 11.6) < 0.62 && z > 0.1 && z < 1.4 ? (z - 0.1) * 0.25 : -1) }
  ];
  const TH = 0.02;
  for (const [name, [x0, x1, z0, z1]] of Object.entries(ROOMS)) {
    const nx = Math.round((x1 - x0) / 0.6);
    const nz = Math.round((z1 - z0) / 0.6);
    const sx = (x1 - x0) / nx;
    const sz = (z1 - z0) / nz;
    for (let i = 0; i <= nx; i++) bar(x0 + i * sx - 0.012, x0 + i * sx + 0.012, z0, z1);
    for (let j = 0; j <= nz; j++) bar(x0, x1, z0 + j * sz - 0.012, z0 + j * sz + 0.012);
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x = x0 + (i + 0.5) * sx;
        const z = z0 + (j + 0.5) * sz;
        const l = lights.find((o) => Math.abs(o.x - x) < (o.along === 'x' ? 0.62 : 0.32) && Math.abs(o.z - z) < (o.along === 'x' ? 0.32 : 0.62));
        if (l) continue;
        const g = new THREE.BoxGeometry(sx - 0.02, TH, sz - 0.02);
        const damp = rand() < 0.2;
        const d = drops.map((o) => [o.group, o.has(x, z)] as const).find(([, k]) => k >= 0);
        if (d) {
          const m = new THREE.Mesh(g, damp ? wetMat : tileMat);
          m.position.set(x, CEIL + 0.036, z);
          live.add(m);
          const a = rand() * Math.PI * 2;
          tiles.push({ obj: m, group: d[0], delay: d[1], tip: V(Math.cos(a), 0, Math.sin(a)) });
          continue;
        }
        const r = rand();
        if (r < (name === 'staff' ? 0.17 : name === 'hall' ? 0.07 : 0.11)) {
          holesAt.push(V(x, CEIL, z));
          continue;
        }
        if (r > 0.965) {
          // Hanging out of the grid by one edge
          g.translate(0, 0, sz / 2);
          g.rotateX(0.5 + rand() * 0.9);
          g.rotateY(Math.floor(rand() * 4) * (Math.PI / 2));
          const q = V(0, 0, 0);
          g.computeBoundingBox();
          g.boundingBox!.getCenter(q);
          g.translate(x - q.x * 0.3, CEIL + 0.03, z - q.z * 0.3);
        } else {
          g.rotateY(Math.floor(rand() * 4) * (Math.PI / 2) * (Math.abs(sx - sz) < 0.02 ? 1 : 0));
          g.translate(x, CEIL + 0.036, z);
        }
        (damp ? wet : dry).push(g);
      }
  }
  const sheet = (list: THREE.BufferGeometry[], mat: THREE.Material): void => {
    const m = new THREE.Mesh(mergeGeometries(list, false)!, mat);
    m.userData.surface = 'plaster';
    h.group.add(m);
    h.shootables.push(m);
  };
  sheet(dry, tileMat);
  sheet(wet, wetMat);
  sheet(grid, std(0xb4b6b0, 0.5, 0.25));

  // Under a hole, what came out of it (here and there: some of it's been kicked away)
  holesAt.forEach((p, i) => {
    if (i % 3 !== 1) h.put(wreckage(i, 0.34, tileMat, 9), p.x + (rand() - 0.5) * 0.3, p.z + (rand() - 0.5) * 0.3);
    if (i % 4 === 0) {
      // A wire let down through it
      const l = 0.35 + rand() * 0.75;
      h.put(cable([V(0, 0.45, 0), V(0.05, 0.1, 0.03), V(0.02, -l * 0.6, 0), V(0.09, -l, 0.05)], 0.009), p.x, p.z, rand() * 6, CEIL);
    }
  });

  // ---- Up there: the ducts, the sprinkler main, the cable tray
  const over = CEIL + 0.38;
  h.put(duct(17.6, 0.7, 0.34), -25, 12.95, 0, over);
  h.put(duct(11.6, 0.8, 0.36), -10, 16.6, 0, over);
  h.put(duct(17.4, 0.6, 0.34), -0.9, 7.2, Math.PI / 2, over);
  h.put(duct(17.6, 0.6, 0.34), 9, -1.05, 0, over);
  const main = (len: number, x: number, z: number, yaw: number): void => h.put(pipe(len, 0.045, 'rust'), x, z, yaw, CEIL + 0.22);
  main(17.8, -25, 14.9, 0);
  main(11.8, -10, 14.9, 0);
  main(17.4, -3.2, 7.2, Math.PI / 2);
  main(17.8, 9, 0.9, 0);
  for (const [len, x, z, yaw] of [[17.8, -25, 13.75, 0], [11.8, -10, 11.2, 0], [17.4, -2.1, 7.2, Math.PI / 2], [17.8, 9, 0.2, 0]] as const) {
    const k = new Kit();
    const st = std(0x8f969a, 0.45, 0.5);
    for (const s of [-1, 1]) k.box(len, 0.06, 0.012, st, 0, 0, s * 0.15);
    for (let a = -len / 2 + 0.2; a < len / 2; a += 0.4) k.box(0.03, 0.01, 0.3, st, a, -0.02, 0);
    for (let q = 0; q < 6; q++) k.cyl(0.013, 0.013, len, [M.black(), std(0x3a5f8a, 0.7), std(0x8a3a30, 0.7)][q % 3], 0, 0.0, -0.11 + q * 0.043, 0, 0, Math.PI / 2, 6);
    h.put(k.build(), x, z, yaw, CEIL + 0.5);
  }

  // ---- The fittings
  let dangler!: HallsData['dangler'];
  for (const l of lights) {
    if (l.kind === 'gone') {
      h.put(cable([V(0, 0.4, 0), V(0.06, 0.05, 0), V(-0.04, -0.4, 0.05), V(0.05, -0.62, 0.02)], 0.01), l.x, l.z, 0, CEIL);
      // It's on the floor, on its edge
      const f = troffer(deadTube);
      f.rotation.set(0.35, 0.7, 0.12);
      const o = new THREE.Group();
      o.add(f);
      h.put(o, l.x + 0.25, l.z + (l.along === 'x' && l.z === 0 ? 1.02 : 0.5), 0, 0.14);
      continue;
    }
    if (l.kind === 'dangler') {
      const pivot = new THREE.Group();
      pivot.position.set(l.x - 0.58, CEIL, l.z);
      const f = troffer(deadTube);
      f.position.set(0.58, 0, 0);
      pivot.add(f);
      const w = cable([V(1.1, 0.1, 0.1), V(1.16, 0.02, 0.12), V(1.24, 0.06, 0.12)], 0.008);
      pivot.add(w);
      const tip = new THREE.Object3D();
      tip.position.set(1.22, 0.06, 0.12);
      pivot.add(tip);
      live.add(pivot);
      dangler = { pivot, tip };
      continue;
    }
    const f = troffer(l.kind === 'tube' ? tubeMat : deadTube);
    f.position.set(l.x, CEIL, l.z);
    if (l.kind === 'tube') live.add(f);
    else h.put(f, l.x, l.z, l.along === 'x' ? 0 : Math.PI / 2, CEIL);
  }
  for (const [x, z] of [[-29.2, 14.2], [-23, 13.6], [-17.2, 14.2], [-10.3, 15.2], [-7.6, 13.4], [-1.7, 10.6], [-2.3, -0.4], [5.3, 0.3], [10.7, -0.4], [15.8, 0.3]]) h.put(sprinklerHead(), x, z, 0, CEIL);
  for (const [x, z] of [[-30.1, 14.8], [-14.8, 13.9], [-1.4, 15.1], [6.6, 0.9]]) h.put(airDiffuser(), x, z, 0, CEIL);
  for (const [x, z] of [[-27.6, 13.4], [-9.7, 10.9], [-2.6, 7.8], [12, -0.2]]) h.put(smokeDetector(), x, z, 0, CEIL);

  // ---- The duct that comes through (the other ducts' sheet steel, a run of it with its end torn off)
  const dg = new THREE.Group();
  dg.add(duct(3.1, 0.62, 0.38));
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.34, 0.58), std(0x101112, 0.9));
  mouth.position.x = -1.552;
  dg.add(mouth);
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.1 + 0.05 * (i % 3), 0.004, 0.07), std(0x8d949b, 0.4, 0.55));
    s.position.set(-1.6, i % 2 ? 0.19 : -0.19, -0.26 + i * 0.085);
    s.rotation.z = (i % 2 ? 1 : -1) * (0.3 + rand() * 0.6);
    dg.add(s);
  }
  const lip = new THREE.Object3D();
  lip.position.x = -1.56;
  dg.add(lip);
  // The cover over the end of it, and the sheets of its sides
  const gk = new Kit();
  const tin = std(0x9aa1a7, 0.4, 0.55);
  for (const s of [-1, 1]) {
    gk.box(0.66, 0.035, 0.018, tin, 0, s * 0.19, 0);
    gk.box(0.035, 0.4, 0.018, tin, s * 0.315, 0, 0);
  }
  for (let i = 0; i < 7; i++) gk.box(0.6, 0.034, 0.006, tin, 0, -0.145 + i * 0.048, 0, 0.6);
  const grille = gk.build();
  grille.userData.size = [0.66, 0.41, 0.02];
  grille.position.set(-1.59, 0, 0);
  grille.rotation.y = -Math.PI / 2;
  dg.add(grille);
  const panels = [-1, 1].map((s) => {
    const p = new Kit().box(0.7, 0.36, 0.008, std(0x868d94, 0.42, 0.55)).box(0.7, 0.02, 0.016, tin, 0, 0.17, 0).box(0.7, 0.02, 0.016, tin, 0, -0.17, 0).build();
    p.userData.size = [0.7, 0.36, 0.012];
    p.position.set(-1.1, 0, s * 0.318);
    dg.add(p);
    return p;
  });
  const strap = cable([V(1.2, 0.2, 0.28), V(1.28, 0.5, 0.33), V(1.22, 0.78, 0.3)], 0.008);
  dg.add(strap);
  live.add(dg);
  const D = PLAN.duct;
  const ductBlock: Collider = { box: new THREE.Box3(V(D.x - 1.0, 0, D.z - 0.34), V(D.x + 0.1, 2.3, D.z + 0.34)), disabled: true };
  h.colliders.push(ductBlock);

  // ---- The door with somebody behind it
  const hinge = new THREE.Group();
  hinge.position.set(PLAN.peekDoor.x - 0.475, 0.008, PLAN.peekDoor.z);
  const pl = doorLeaf(0.95, 2.09, OAK, -1);
  pl.rotation.y = Math.PI / 2;
  pl.position.x = 0.475;
  hinge.add(pl);
  live.add(hinge);
  const peekBlock: Collider = { box: new THREE.Box3(V(PLAN.peekDoor.x - 0.5, 0, -1.8), V(PLAN.peekDoor.x + 0.5, DOOR.h, -1.6)) };
  h.colliders.push(peekBlock);

  // ---- Lamps
  const lamp = (color: number, power: number, reach: number, x: number, y: number, z: number, decay = 1.6): THREE.PointLight => {
    const l = new THREE.PointLight(color, power, reach, decay);
    l.position.set(x, y, z);
    h.group.add(l);
    return l;
  };
  const tube = lamp(0xdcecff, 7, 9, PLAN.tube.x, CEIL - 0.35, PLAN.tube.z, 1.7);
  const sign = (x: number, z: number, yaw: number, lx: number, lz: number): void => {
    h.put(exitSign(), x, z, yaw, 2.52);
    lamp(0x37ff86, 0.75, 4.2, lx, 2.3, lz);
  };
  sign(-16.6, 13.9, Math.PI / 2, -17.1, 13.9);
  sign(-2, 2.6, 0, -2, 3.0);
  // A red one on its own battery half way down the cross corridor
  h.put(cageLamp(), -0.12, 8.9, -Math.PI / 2, 2.3);
  lamp(0xff2a18, 2.4, 7.5, -0.6, 2.2, 8.9);
  // A camping lantern on the floor of the records room
  const ln = new Kit();
  ln.cyl(0.07, 0.08, 0.05, std(0x2c5a34, 0.5), 0, 0.025, 0, 0, 0, 0, 16);
  ln.cyl(0.055, 0.055, 0.13, new THREE.MeshStandardMaterial({ color: 0xffe2b0, emissive: 0xffc070, emissiveIntensity: 2.6 }), 0, 0.115, 0, 0, 0, 0, 16);
  ln.cyl(0.05, 0.075, 0.05, std(0x2c5a34, 0.5), 0, 0.205, 0, 0, 0, 0, 16);
  for (let i = 0; i < 4; i++) ln.cyl(0.004, 0.004, 0.14, M.black(), Math.cos(i * 1.57) * 0.066, 0.115, Math.sin(i * 1.57) * 0.066, 0, 0, 0, 5);
  h.put(ln.build(), -24.1, 9.6);
  lamp(0xffb56a, 3.6, 7, -24.2, 0.75, 9.8);

  // ---- The corridor from the stairs: a trolley shoved aside, a locker down, papers, and what they've left on the floor
  const face = 0.121;
  const label = (text: string, x: number, z: number, yaw: number): void => h.put(roomSign(text), x, z, yaw, 1.62);
  label('PLANT', -30.2, 12.2 + face + 0.02, 0);
  label('RECORDS', -25.15, 12.2 + face + 0.02, 0);
  label('CLEANERS', -29.25, 15.6 - face - 0.02, Math.PI);
  label('SWITCH ROOM', -17.55, 15.6 - face - 0.02, Math.PI);
  h.put(fireExtinguisher(), -32.2, 15.6 - 0.25, Math.PI, 0);
  h.put(mopBucket(), -29.4, 15.05, 0.6);
  const lock = staffLockers();
  lock.rotation.z = 0;
  h.put(lock, -22.2, 15.2, Math.PI);
  h.colliders.push({ box: new THREE.Box3(V(-22.95, 0, 14.95), V(-21.45, 1.9, 15.5)) });
  h.put(scatteredPaper(9, 1.3), -28.3, 14.4, 0.4);
  h.put(scatteredPaper(7, 1.1), -19.5, 13.4, 1.4);
  h.put(wreckage(3, 0.7, wetMat, 14), -30.6, 13.1);
  // A trolley on its side with its boxes out
  {
    const k = new Kit();
    const steel = std(0x868d92, 0.4, 0.6);
    for (const y of [0.18, 0.78]) k.round(0.9, 0.03, 0.5, 0.01, steel, 0, y, 0);
    for (const [x, z] of [[-0.43, -0.23], [0.43, -0.23], [-0.43, 0.23], [0.43, 0.23]]) {
      k.cyl(0.014, 0.014, 0.92, steel, x, 0.52, z, 0, 0, 0, 8);
      k.cyl(0.05, 0.05, 0.025, M.black(), x, 0.05, z, Math.PI / 2, 0, 0, 14);
    }
    k.cyl(0.014, 0.014, 0.46, steel, -0.43, 0.98, 0, Math.PI / 2, 0, 0, 8);
    const tr = k.build();
    tr.rotation.set(-Math.PI / 2, 0, 0);
    tr.position.y = 0.26;
    const o = new THREE.Group();
    o.add(tr);
    h.put(o, -18.6, 12.95, 0.25);
    h.colliders.push({ box: new THREE.Box3(V(-19.1, 0, 12.35), V(-18.1, 0.5, 13.4)) });
  }
  const box = (w: number, hh: number, d: number): THREE.Group => {
    const k = new Kit();
    const card = std(0x9b7a50, 0.9);
    k.box(w, hh, d, card, 0, hh / 2, 0);
    k.box(w + 0.01, hh * 0.24, d + 0.01, std(0x8a6a42, 0.9), 0, hh * 0.86, 0);
    k.box(w * 0.4, hh * 0.26, 0.004, std(0xe6e2d4, 0.8), 0, hh * 0.45, d / 2 + 0.002);
    k.box(0.09, 0.028, 0.004, M.black(), 0, hh * 0.76, d / 2 + 0.008);
    return k.build();
  };
  h.put(box(0.4, 0.3, 0.32), -19.7, 12.75, 0.7);
  h.put(box(0.4, 0.3, 0.32), -17.6, 13.5, 2.1);

  // Records: racking down one side, the ones already in there under sheets
  const rack = (len: number): THREE.Group => {
    const k = new Kit();
    const st = std(0x6d767c, 0.5, 0.4);
    const card = std(0x9b7a50, 0.9);
    const lid = std(0x86663f, 0.9);
    const pale = std(0xe2ded0, 0.8);
    for (let x = -len / 2; x <= len / 2 + 0.01; x += len / 2) for (const z of [-0.2, 0.2]) k.box(0.04, 2.1, 0.04, st, x, 1.05, z);
    for (const y of [0.12, 0.62, 1.12, 1.62, 2.06]) k.box(len, 0.025, 0.44, st, 0, y, 0);
    for (const y of [0.132, 0.632, 1.132, 1.632])
      for (let x = -len / 2 + 0.24; x < len / 2 - 0.15; x += 0.39) {
        if (rand() < 0.2) continue;
        const a = (rand() - 0.5) * 0.12;
        k.box(0.34, 0.27, 0.38, card, x, y + 0.135, 0, 0, a, 0);
        k.box(0.35, 0.06, 0.39, lid, x, y + 0.25, 0, 0, a, 0);
        k.box(0.13, 0.07, 0.004, pale, x + Math.sin(a) * 0.19, y + 0.12, 0.192, 0, a, 0);
      }
    return k.build();
  };
  h.put(rack(3.4), -28.6, 9.9, Math.PI / 2);
  h.colliders.push({ box: new THREE.Box3(V(-28.9, 0, 8.2), V(-28.3, 2.1, 11.6)) });
  h.put(rack(4.4), -25.7, 7.98, 0);
  h.colliders.push({ box: new THREE.Box3(V(-27.9, 0, 7.7), V(-23.5, 2.1, 8.25)) });
  h.put(sheeted(1), -27.5, 10.05, 0.06);
  h.put(sheeted(2), -26.35, 9.95, -0.05);

  // ---- The staff area: tables over, chairs every way, the machine still on its own battery
  const desk = (x: number, z: number, yaw: number): void => {
    h.put(workDesk(1.7, 0.8), x, z, yaw);
    h.put(flatMonitor(M.black()), x + Math.sin(yaw) * -0.18, z + Math.cos(yaw) * -0.18, yaw, 0.735);
    h.put(keyboardSet(), x + Math.sin(yaw) * 0.14, z + Math.cos(yaw) * 0.14, yaw, 0.738);
    const q = Math.abs(Math.sin(yaw)) > 0.5;
    h.colliders.push({ box: new THREE.Box3(V(x - (q ? 0.42 : 0.86), 0, z - (q ? 0.86 : 0.42)), V(x + (q ? 0.42 : 0.86), 0.76, z + (q ? 0.86 : 0.42))) });
  };
  desk(-12.6, 16.7, Math.PI);
  desk(-10.7, 16.7, Math.PI);
  h.put(towerCase(), -11.6, 16.9, 0.1);
  const toppled = (o: THREE.Object3D, x: number, z: number, yaw: number, rx: number, rz: number, y: number): void => {
    o.rotation.set(rx, 0, rz);
    const g = new THREE.Group();
    g.add(o);
    h.put(g, x, z, yaw, y);
  };
  toppled(workDesk(1.7, 0.8), -13.2, 12.0, 0.5, Math.PI / 2, 0, 0.42);
  h.colliders.push({ box: new THREE.Box3(V(-13.95, 0, 11.65), V(-12.45, 0.85, 12.4)) });
  toppled(taskChair(0x33424d), -10.6, 11.5, 0.8, 0, Math.PI / 2, 0.3);
  toppled(taskChair(0x33424d), -14.4, 14.9, 2.4, Math.PI / 2, 0, 0.36);
  toppled(taskChair(0x4a3a34), -9.0, 16.9, 1.1, 0, -Math.PI / 2, 0.3);
  h.put(taskChair(0x4a3a34), -12.4, 15.7, 0.5);
  const cab = fileCabinet(0.5, 1.35, 0.62);
  toppled(cab, -6.0, 10.9, 0.3, Math.PI / 2, 0, 0.32);
  h.colliders.push({ box: new THREE.Box3(V(-6.4, 0, 10.2), V(-5.5, 0.62, 11.7)) });
  h.put(sideboard(1.9, 0.92, 0.5, 0x7c6a52), -9.6, 9.92, 0);
  h.colliders.push({ box: new THREE.Box3(V(-10.6, 0, 9.6), V(-8.6, 0.95, 10.2)) });
  h.put(coffeeMachine(), -10.1, 9.9, 0, 0.93);
  h.put(mug(0xc2553f), -9.4, 9.98, 1, 0.93);
  toppled(mug(0x4f7a9a), -9.1, 10.02, 0.4, Math.PI / 2, 0, 0.97);
  h.put(waterCoolerDetailed(), -7.8, 9.95, 0);
  h.colliders.push({ box: new THREE.Box3(V(-8.0, 0, 9.6), V(-7.6, 1.2, 10.2)) });
  const vend = vendingMachine();
  h.put(vend, -15.35, 16.75, -Math.PI / 2);
  h.colliders.push({ box: new THREE.Box3(V(-15.9, 0, 16.2), V(-14.9, 1.9, 17.3)) });
  const vendLight = lamp(0x8ec8ff, 3.4, 6.5, -14.4, 1.3, 16.6);
  toppled(flowerPot('bushy'), -14.9, 10.6, 0.6, Math.PI / 2, 0, 0.17);
  h.put(wreckage(9, 0.4, std(0x3a2a1c, 0.95), 6), -14.5, 10.5);
  for (const [x, z, n, r] of [[-12, 13.6, 14, 1.8], [-8.4, 15.6, 12, 1.6], [-6, 13, 8, 1.2], [-2.2, 11.4, 8, 1.2], [-2, 6.4, 7, 1.0], [2.4, 0.4, 6, 1.0], [10.2, -0.4, 6, 1.0], [15, 0.5, 5, 0.8]]) h.put(scatteredPaper(n, r), x, z, x);
  h.put(paperStack(9), -10.3, 16.55, 0.3, 0.74);
  // The row by the wall: people who were at those desks an hour ago
  h.put(sheeted(3), -6.9, 16.9, Math.PI / 2 + 0.05);
  h.put(sheeted(4), -4.8, 16.3, 0.06);
  // A phone's light, between the two of them sat against the wall
  lamp(0xcfe2ff, 1.5, 3.4, -11.75, 0.75, 10.35);

  // ---- The cross corridor: something heavy's been pulled over for cover and it hasn't helped
  toppled(fileCabinet(0.5, 1.35, 0.62), -3.45, 11.0, 0.1, Math.PI / 2, 0, 0.32);
  h.colliders.push({ box: new THREE.Box3(V(-3.8, 0, 10.3), V(-3.1, 0.64, 11.75)) });
  h.put(gasBottles(), -3.55, 0.2, Math.PI / 2);
  h.colliders.push({ box: new THREE.Box3(V(-3.88, 0, -0.35), V(-3.2, 1.5, 0.75)) });
  h.put(fireExtinguisher(), -0.25, 14.6, -Math.PI / 2, 0);
  label('LIFT →', -0.9, -1.7 + face + 0.02, 0);
  // The one thing down here that's still lit up: a drinks machine, at the end of it
  const soda = new SodaMachine(PLAN.soda);
  live.add(soda.group, soda.cans);
  h.group.add(soda.light);
  h.colliders.push({ box: new THREE.Box3(V(PLAN.soda.x - 0.54, 0, -1.6), V(PLAN.soda.x + 0.54, 1.96, PLAN.soda.z + 0.4)) });
  label('STORES', -0.14, 7.45, -Math.PI / 2);
  label('DUTY OFFICE', -4 + face + 0.02, 5.4, Math.PI / 2);
  // The office: a desk with somebody under it, its screen still up on the battery
  h.put(workDesk(1.8, 0.85), -8.1, 4.6, -Math.PI / 2);
  h.colliders.push({ box: new THREE.Box3(V(-8.55, 0, 3.7), V(-7.65, 0.76, 5.5)) });
  {
    const [c, g] = canvas(256, 160);
    g.fillStyle = '#0b1c2c';
    g.fillRect(0, 0, 256, 160);
    g.fillStyle = '#c7e2f6';
    g.font = 'bold 17px monospace';
    g.fillText('MAINS FAILED', 16, 34);
    g.fillStyle = '#7fb0d0';
    g.font = '12px monospace';
    ['UPS 04  ........ 11 MIN', 'LIFT B  ..... OWN SUPPLY', 'FLOOR 5 ... NO RESPONSE', 'FLOOR 4 ... NO RESPONSE', 'FLOOR 3 ... NO RESPONSE'].forEach((s, i) => g.fillText(s, 16, 62 + i * 18));
    const tt = tex(c);
    h.put(flatMonitor(new THREE.MeshStandardMaterial({ map: tt, emissiveMap: tt, emissive: 0xffffff, emissiveIntensity: 1 })), -8.3, 4.7, -Math.PI / 2 + Math.PI, 0.735);
  }
  lamp(0x7fc4ff, 1.8, 4.5, -7.6, 1.15, 4.7);
  h.put(taskChair(0x2b3138), -6.7, 5.7, 2.2);
  h.put(rack(2.2), -8.2, 2.42, 0);
  h.colliders.push({ box: new THREE.Box3(V(-9.4, 0, 2.1), V(-7.0, 2.1, 2.7)) });
  h.put(scatteredPaper(8, 0.9), -6.4, 4.2, 2);

  // ---- The last stretch
  label('STORES 2', 4.45, 1.7 - face - 0.02, Math.PI);
  label('CLEANERS', 9.05, -1.7 + face + 0.02, 0);
  label('PUMPS', 11.55, 1.7 - face - 0.02, Math.PI);
  h.put(box(0.4, 0.3, 0.32), 1.0, -1.25, 0.3);
  h.put(box(0.4, 0.3, 0.32), 1.05, -1.24, 0.12, 0.3);
  h.put(box(0.4, 0.3, 0.32), 1.5, -1.28, -0.2);
  h.colliders.push({ box: new THREE.Box3(V(0.78, 0, -1.58), V(1.75, 0.6, -1.05)) });
  h.put(mopBucket(), 8.95, -3.1, 1.2);
  h.put(wreckage(12, 0.6, tileMat, 12), 14.1, 0.8);

  // ---- What's on the floor and the walls
  const flat = (kind: 'pool' | 'spray', w: number, d: number, x: number, z: number, yaw: number, y = 0.006): void => {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    h.put(new THREE.Mesh(g, bloodMat(kind)), x, z, yaw, y);
  };
  const print = (kind: 'hand' | 'spray', s: number, x: number, y: number, z: number, yaw: number, roll = 0): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), bloodMat(kind));
    m.rotation.z = roll;
    const g = new THREE.Group();
    g.add(m);
    h.put(g, x, z, yaw, y);
  };
  flat('pool', 1.1, 0.9, -22.9, 13.5, 0.4);
  flat('spray', 1.3, 1.3, -23.4, 14.3, 2.2);
  flat('pool', 0.9, 0.7, -9.9, 14.9, 1.2);
  flat('pool', 0.8, 0.6, -1.9, 9.9, 0);
  flat('spray', 1.2, 1.2, -8.8, 14.3, 0.4);
  flat('pool', 0.55, 0.45, 16.7, -1.05, 0.3);
  print('hand', 0.3, -24.9, 1.25, 12.2 + face + 0.003, 0, 0.15);
  print('hand', 0.3, -24.55, 1.05, 12.2 + face + 0.003, 0, -0.35);
  print('spray', 1.1, -21.2, 1.5, 12.2 + face + 0.003, 0, 0.2);
  print('hand', 0.3, -3.878, 1.2, 5.75, Math.PI / 2, 0.3);
  print('hand', 0.3, -0.122, 1.3, 11.4, -Math.PI / 2, -0.2);
  print('hand', 0.3, 16.2, 1.0, -1.7 + face + 0.003, 0, 0.5);
  print('spray', 0.9, 12.9, 1.3, 1.7 - face - 0.003, Math.PI, -0.4);

  // ---- The trails they leave: laid along each path, shown as the body goes over it
  const smears = SMEARS.map((pts): Smear => {
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.4);
    const len = curve.getLength();
    const n = Math.ceil(len / 0.1);
    const pos: number[] = [];
    const uv: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= n; i++) {
      const p = curve.getPointAt(i / n);
      const d = curve.getTangentAt(i / n);
      const w = 0.23 + 0.03 * Math.sin(i * 0.7);
      for (const s of [-1, 1]) {
        pos.push(p.x - d.z * s * w, 0.007, p.z + d.x * s * w);
        uv.push((s + 1) / 2, (i / n) * len * 0.55);
        nor.push(0, 1, 0);
      }
      if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    const m = new THREE.Mesh(g, bloodMat('smear'));
    m.material.side = THREE.DoubleSide;
    m.frustumCulled = false;
    m.renderOrder = 1;
    live.add(m);
    return { mesh: m, segments: n };
  });

  const phone = lamp(0xe6efff, 0, 7.5, -4.4, CEIL, 13.1, 1.4);
  phone.userData.carried = true;
  phone.userData.priority = 6;
  return {
    live,
    tiles,
    dangler,
    duct: {
      obj: dg,
      up: { pos: V(D.x, CEIL + 0.3, D.z), rot: new THREE.Euler(0, 0, 0) },
      // Caught by the strap the first time, its open end down at about the height of his chest
      hung: { pos: V(D.x - 0.07, 2.29, D.z + 0.01), rot: new THREE.Euler(0.03, 0.02, 0.55) },
      // And then one end on the floor, the other still up in the hole
      down: { pos: V(D.x - 0.05, 1.55, D.z + 0.02), rot: new THREE.Euler(0.06, 0.05, 1.08) },
      block: ductBlock,
      mouth: lip
    },
    vent: { grille, panels, torch: phone },
    soda,
    peek: { hinge, block: peekBlock },
    tube: { mat: tubeMat, light: tube },
    vending: { light: vendLight },
    smears
  };
}

/** Where each body is dragged, from where it lay: into the records room; along the staff area to the row by the wall. */
export const SMEARS: THREE.Vector3[][] = [
  [V(-22.9, 0, 13.6), V(-24.4, 0, 13.75), V(-25.6, 0, 13.45), V(-26, 0, 12.6), V(-25.95, 0, 11.6), V(-25.3, 0, 10.5), V(-25.2, 0, 9.4)],
  [V(-9.9, 0, 14.9), V(-8.9, 0, 15.1), V(-7.8, 0, 14.95), V(-6.4, 0, 14.6)]
];
