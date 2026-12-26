import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from '../core/RoundedBoxGeometry';
import { pottedPlant } from './Foliage';
import type { Collider, Waypoint } from './OfficeLevelBuilder';
import { BreakableGlass } from './BreakableGlass';
import { FlickeringLight } from './FlickeringLight';
import { uziModel } from '../entities/DualUzis';
import { rackAK, droppedAK } from '../entities/AkModel';
import { mergeStatic } from './mergeStatic';
import { LabKit, bakeGlow, labSet, reflects, reorder, takesGlow, weld, type GlowLamp } from './LabKit';
import type { TankSpec } from './LabTanks';
import * as LP from './LabProps';
import * as RM from './Level17Rooms';

/**
 * Level17Builder — back on Earth, the Collective's lab floor, the night his
 * coworkers storm it.
 *
 * The arrival lab: a small receiver on its pad, the lights failing, papers
 * everywhere, the scientists dead on the floor; its east wall glass, on to
 * the long main hallway. Across the hallway the doors of the B rooms; his
 * is B-7, a run of five tight rooms behind it:
 *
 *   R1 security office (its way on jammed; a vent at floor level behind a
 *      gap) → duct → H1 service corridor → R2 offices, a glass partition
 *      across them (its door to the boiler room keycarded; the way on is up,
 *      through the open hatch over the corner desk) → duct over the ceiling
 *      → R3 the boiler room, dropped into (the way on behind the far boiler)
 *      → H2 pipe corridor → R4 records archive, aisles of shelving (the door
 *      on half behind a shelf) → R5 server room and break room.
 *
 * World: x east, z south, y up, floor y 0; yaw 0 faces −Z (north).
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export interface Computer {
  /** What goes when it blows (a monitor); a TV stays where it is. */
  group: THREE.Object3D;
  meshes: THREE.Mesh[];
  /** Its screen: a TV's goes to static when it's shot. */
  screen: THREE.Mesh;
  at: THREE.Vector3;
  dead: boolean;
  tv: boolean;
}

export interface Boiler {
  group: THREE.Group;
  body: THREE.Mesh;
  at: THREE.Vector3;
  r: number;
  h: number;
  collider: Collider;
  hits: number;
  blown: boolean;
}

/**
 * A specimen tank in the lab: a glass column of glowing fluid on a steel
 * plinth, something from the far side floating in it. Shot, it leaks: a jet
 * out of every hole, down as far as the lowest of them (see LabTanks).
 */
export interface Vat {
  /** What the laboratory's tanks are run by; its glass is what's shot. */
  spec: TankSpec;
  at: THREE.Vector3;
  base: number;
  top: number;
  r: number;
  kind: 'hound' | 'spider';
  color: number;
  /** The lamp lighting it from inside (dimmed as it goes down). */
  lamp: THREE.PointLight;
}

/** A canteen table, its stools and everything on it: blown up, it all goes (see Level17Data.tagged). */
export interface Table {
  at: THREE.Vector3;
  tag: string;
  colliders: Collider[];
  gone: boolean;
}

/** A bit of the baked level that can be taken out again: a run of vertices in a merged mesh, or a mesh of its own. */
export interface Tagged {
  mesh: THREE.Mesh;
  start: number;
  count: number;
}

/** The forklift: driven in through the roller door from the bay outside, and the door. */
export interface Forklift {
  group: THREE.Group;
  /** Where the driver sits (in its own frame), and its half-size (x, z) round its middle. */
  seat: THREE.Vector3;
  half: THREE.Vector2;
  centre: THREE.Vector3;
  wheels: THREE.Object3D[];
  forks: THREE.Object3D;
  /** The roller door: its curtain (rolls up into the drum), the opening's collider. */
  door: THREE.Group;
  doorBox: THREE.Box3;
}

/** The picture of the lift yard past the lobby's doors: half its width, its height, how far in past them it hangs. */
export const YARD_VIEW = { x: 2.45, top: 5.2, in: 2.0 } as const;

export interface Level17Data {
  /** The lab's specimen tanks. */
  vats: Vat[];
  /** The canteen's tables, and every baked piece of each (and anything else tagged). */
  tables: Table[];
  tagged: Map<string, Tagged[]>;
  /** The canteen's ceiling vent: its grille, and the hole it covers. */
  vent: { grille: THREE.Group; at: THREE.Vector3 };
  forklift: Forklift;
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  glassPanes: BreakableGlass[];
  occluders: THREE.Object3D[];
  waypoints: Waypoint[];
  flickering: FlickeringLight[];
  spawn: { pos: THREE.Vector3; yaw: number };
  /** The receiver's pad (where he arrives), and its glow. */
  receiver: { at: THREE.Vector3; glow: THREE.MeshBasicMaterial; ring: THREE.Mesh };
  /** The crate with the Uzis in it. */
  crate: { at: THREE.Vector3; uzis: THREE.Group[] };
  /** A sliding door: its slab, its collider, where to stand to use it, and how open it is. */
  labDoor: KickDoor;
  b7Door: KickDoor;
  /** The stair doors at the hallway's two ends (the crew come up the south stairs and go on up the north). */
  stairs: { n: Door; s: Door };
  /** The security lounge's door, off the records room: shut, until he kicks it in. */
  loungeDoor: KickDoor;
  /** The lounge's back door, in its south wall: the lobby to the tower's lifts, his way out once the lounge is quiet. */
  roofDoor: Door;
  /** The tower's own doors, across the lobby from it: two steel leaves, the lamp over them, the button beside them. */
  tower: { leaves: THREE.Object3D[]; lamp: THREE.MeshStandardMaterial; button: THREE.Vector3; buttonMat: THREE.MeshStandardMaterial; at: THREE.Vector3; collider: Collider };
  /** Through them: walked into, the level's done. */
  roofExit: THREE.Box3;
  /** The doors that won't open (E on them does nothing but rattle). */
  stuck: THREE.Vector3[];
  /** Up through the hatch over the corner desk: standing on the desk under it here, and where he comes up in the duct. */
  hatch: { stand: THREE.Box3; up: THREE.Vector3; yaw: number };
  /** The way the horde comes down the hallway (south to north), and where they split off into the rooms. */
  horde: { from: number; to: number; x: [number, number]; doors: THREE.Vector3[] };
  /** Where the one who briefs him comes from, and where he stands to talk. */
  brief: { from: THREE.Vector3; stand: THREE.Vector3 };
  /** The fights in the hallway: brawls (a crewman and a guard), and the grenade back and forth. */
  brawls: { centre: THREE.Vector3; yaw: number }[];
  duel: { crew: THREE.Vector3; guard: THREE.Vector3 };
  /** Guards for the rooms behind B-7, each at his task. */
  guards: RoomGuard[];
  /** Everything kicked in on the way through, in order: room doors, vent grilles. */
  kicks: KickDoor[];
  /** Where there's paper to go flying when it's shot (desks, floors, shelves, boards). */
  paperSpots: THREE.Vector3[];
  /** The hallway's alarm beacons: the reflector that spins, and its lamp. */
  beacons: { spin: THREE.Object3D; light: THREE.PointLight }[];
  /** The canteen's television (the scene keeps it on). */
  tv: { tex: THREE.CanvasTexture; g: CanvasRenderingContext2D };
  /** Hung on cables, swaying (the warehouse's lamps). */
  sway: THREE.Object3D[];
  /** A valve leaking steam, a broken fitting sparking. */
  steam: THREE.Vector3[];
  sparks: THREE.Vector3[];
  /** The scientists, dead on the lab floor. */
  corpses: { pos: THREE.Vector3; yaw: number }[];
  /** The man through the partition: where he stands, where he hits, the pane. */
  /** The man behind the offices' door: where he stands, the point on the partition's low wall he's thrown into, that wall's face, the glass over it. */
  thrown: { from: THREE.Vector3; to: THREE.Vector3; n: THREE.Vector3; pane: BreakableGlass; trigger: THREE.Box3 };
  /** Each room's floor plan, for who's woken when he comes in, and the checkpoint. */
  rooms: { name: string; box: THREE.Box3 }[];
  /**
   * The security lounge: who's in it and what they're doing when the door
   * comes in, where each one's gun is (the prop to hide when he's got it),
   * and the camera feeds on its monitor wall (the scene draws them).
   */
  lounge: {
    guards: LoungeGuard[];
    feeds: { tex: THREE.CanvasTexture; g: CanvasRenderingContext2D; k: number }[];
  };
  /** Each region's baked props (drawn only when it can be seen), by region name. */
  regionGroups: Map<string, THREE.Group>;
  /** Every monitor on a desk or a wall: shot, it shorts out and blows (its two meshes, the middle of its screen). */
  computers: Computer[];
  /** The canteen's food, on the tables and in the counter's trays: one instanced mesh of portions, one of trays of it. */
  food: THREE.InstancedMesh[];
  /** The boiler room's two boilers: hole one enough and it goes. */
  boilers: Boiler[];
}

/**
 * The level cut into regions, each with the regions that can be seen from
 * inside it (through its doorways, windows, vents and hatches). Props inside
 * a region are baked into that region's own meshes and drawn only when the
 * camera's region can see it; walls, floors and ceilings on the boundaries
 * are always drawn. The scene culls its people and its lamps the same way.
 */
export interface Region {
  name: string;
  box: THREE.Box3;
  see: string[];
}
const R = (name: string, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, see: string[]): Region => ({
  name,
  box: new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1)),
  see: [name, ...see]
});
/** In lookup order: the ducts first (they run through the rooms' air). */
export const L17_REGIONS: Region[] = [
  R('vent', 14.5, -0.2, -13.0, 17.1, 1.3, -7.9, ['sec', 'h1']),
  R('cduct', 22.2, 2.62, -25.45, 28.35, 3.98, -24.15, ['off', 'boil']),
  R('lab', -4.2, -0.5, -6.2, 6.0, 3.3, 6.2, ['hall']),
  R('hall', 6.0, -0.5, -33, 10.0, 3.3, 33, ['lab', 'sec']),
  R('sec', 10.0, -0.5, -8.0, 17.0, 2.7, -1.0, ['hall', 'vent']),
  R('h1', 17.0, -0.5, -14.0, 19.0, 2.7, -2.0, ['vent', 'off']),
  R('off', 12.0, -0.5, -26.0, 24.0, 2.62, -14.0, ['h1', 'cduct']),
  R('boil', 24.0, -0.5, -26.0, 34.0, 4.3, -14.0, ['cduct', 'h2']),
  R('h2', 34.0, -0.5, -26.0, 35.6, 2.5, -3.0, ['boil', 'rec']),
  R('rec', 25.0, -0.5, -3.0, 36.0, 2.9, 7.0, ['h2', 'canteen']),
  R('canteen', 25.0, -0.5, 7.0, 41.0, 3.3, 21.0, ['rec', 'stores']),
  R('stores', 12.0, -0.5, 8.0, 25.0, 4.7, 31.2, ['canteen', 'lounge']),
  R('lounge', 17.0, -0.5, 0.0, 25.0, 2.8, 8.0, ['stores'])
];
/** How far out from a canteen table's centre line its stools are (a man sat at one is on one). */
const L17_STOOL = 0.74;
/** The region a point is in (ducts before rooms), or null between them. */
export function regionAt(p: THREE.Vector3): Region | null {
  for (const r of L17_REGIONS) if (r.box.containsPoint(p)) return r;
  return null;
}

/**
 * What a guard's doing in his room until the door goes in: the scene poses
 * him for it (and hands him what he's holding), then scrambles him out of it.
 */
export type GuardTask =
  | 'watch' | 'type' | 'phone' | 'drink' | 'chat' | 'read' | 'browse' | 'clipboard' | 'valve' | 'inspect'
  | 'smoke' | 'eat' | 'queue' | 'vend' | 'tv' | 'carry' | 'patrol' | 'stack' | 'nap';
export type PropKind = 'book' | 'mug' | 'phone' | 'clipboard' | 'tray' | 'box' | 'cig' | 'paper' | 'torch';
export interface RoomGuard {
  pos: THREE.Vector3;
  yaw: number;
  room: number;
  task: GuardTask;
  sit?: boolean;
  /** His gun where it lies (hidden when he's got it) and where he goes to take it; null: slung on his back. */
  gun: THREE.Object3D | null;
  gunAt: THREE.Vector3 | null;
  prop?: PropKind;
  /** Where he's looking (or walking, for carry/patrol: there and back). */
  look?: THREE.Vector3;
  path?: THREE.Vector3[];
}

/** What a lounge guard is doing when the door goes in, and so how he scrambles. */
export type LoungeAct = 'couch' | 'dive' | 'armchair' | 'console' | 'coffee' | 'table';
export interface LoungeGuard {
  /** His feet, sitting or standing, and which way he faces. */
  pos: THREE.Vector3;
  yaw: number;
  act: LoungeAct;
  /** His gun where it lies (hidden when he takes it), and where he stands to take it; null if it's slung on him. */
  gun: THREE.Object3D | null;
  gunAt: THREE.Vector3 | null;
}

/**
 * Something that's kicked in to get through: a door, off its hinges and down
 * flat in the room behind it, or a vent's grille, out of its frame and
 * across the floor. `n` points back at the side it's kicked from; `room`
 * the room it's the way into (whose people it wakes), or −1.
 */
export interface KickDoor {
  pivot: THREE.Object3D;
  collider: Collider;
  at: THREE.Vector3;
  n: THREE.Vector3;
  kind: 'door' | 'grille';
  room: number;
  /** How far into the room it flies before it lands (0 for a grille). */
  readonly reach: number;
  /** 0 shut … 1 flat on the floor (a door flung into the room, a grille kicked out). */
  fall(k: number): void;
}

export interface Door {
  slab: THREE.Object3D;
  collider: Collider;
  at: THREE.Vector3;
  /** 0 shut … 1 open. */
  open(k: number): void;
}

// ---------------------------------------------------------------- textures

function canvas(w: number, h: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function grain(g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number): void {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(Math.random() * 255);
    g.fillStyle = `rgba(${v},${v},${v},${a * Math.random()})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

const tiles = (base: string, line: string, n = 8): THREE.CanvasTexture =>
  canvas(256, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    grain(g, 256, 256, 2500, 0.08);
    g.strokeStyle = line;
    g.lineWidth = 2;
    for (let i = 0; i <= 256; i += 256 / n) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.moveTo(0, i);
      g.lineTo(256, i);
      g.stroke();
    }
  });

const paperTex = (lines: string[], stamp?: string): THREE.CanvasTexture =>
  canvas(128, 166, (g) => {
    g.fillStyle = '#f2efe6';
    g.fillRect(0, 0, 128, 166);
    g.fillStyle = '#20242a';
    g.font = 'bold 10px Arial';
    g.fillText(lines[0] ?? 'EXTERMINATOR COLLECTIVE', 8, 16);
    g.font = '7px Arial';
    for (let i = 0; i < 16; i++) {
      g.fillStyle = 'rgba(40,44,52,0.6)';
      g.fillRect(8, 26 + i * 8, 40 + Math.random() * 70, 2);
    }
    lines.slice(1).forEach((l, i) => {
      g.fillStyle = '#20242a';
      g.fillText(l, 8, 30 + i * 9);
    });
    if (stamp) {
      g.save();
      g.translate(70, 120);
      g.rotate(-0.3);
      g.strokeStyle = '#b8201a';
      g.lineWidth = 2;
      g.strokeRect(-36, -12, 72, 22);
      g.fillStyle = '#b8201a';
      g.font = 'bold 11px Arial';
      g.fillText(stamp, -32, 4);
      g.restore();
    }
  });

/** The canteen's TV at time t: the late news, the floor's own siege on it. */
export function drawTV(g: CanvasRenderingContext2D, t: number): void {
  const W = 256;
  const H = 144;
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, '#16324a');
  grd.addColorStop(1, '#0a1622');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  // The presenter: a head and shoulders, the backdrop of a skyline
  g.fillStyle = 'rgba(90,140,190,0.35)';
  for (let i = 0; i < 9; i++) g.fillRect(140 + i * 13, 70 - ((i * 37) % 30), 10, 60);
  g.fillStyle = '#2a2a34';
  g.fillRect(48, 70, 70, 50);
  g.fillStyle = '#c8986a';
  g.beginPath();
  g.arc(83, 58, 16 + Math.sin(t * 9) * 0.4, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#3a2418';
  g.fillRect(67, 40, 32, 10);
  // The mouth going
  g.fillStyle = '#5a2a20';
  g.fillRect(78, 64, 10, 2 + Math.abs(Math.sin(t * 13)) * 3);
  // The strap and the ticker
  g.fillStyle = '#c81a1a';
  g.fillRect(0, 104, W, 18);
  g.fillStyle = '#ffffff';
  g.font = 'bold 12px Arial';
  g.fillText('BREAKING: EXTERMINATOR COLLECTIVE HQ STORMED', 6, 117);
  g.fillStyle = '#0a0a0a';
  g.fillRect(0, 122, W, 22);
  g.fillStyle = '#f0d040';
  g.font = '11px Arial';
  const msg = 'STAFF REPORTED TAKING THE BUILDING FLOOR BY FLOOR · BOSS WHEREABOUTS UNKNOWN · POLICE "NOT INVOLVED" · ';
  const x = -((t * 40) % 600);
  g.fillText(msg + msg, x, 137);
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.font = 'bold 10px Arial';
  g.fillText('LIVE', 8, 14);
  g.fillStyle = '#ff2a1a';
  g.beginPath();
  g.arc(36, 10, 3, 0, Math.PI * 2);
  g.fill();
}

/**
 * One of the lounge's camera feeds at time t: grainy green-grey CCTV of a
 * corridor somewhere on the floor, the crew running through it and the odd
 * muzzle flash — what the night shift were watching.
 */
export function drawFeed(g: CanvasRenderingContext2D, k: number, t: number): void {
  const W = 256;
  const H = 150;
  g.fillStyle = '#0b100e';
  g.fillRect(0, 0, W, H);
  // The corridor
  const vx = 110 + (k % 3) * 18;
  g.strokeStyle = 'rgba(150,190,170,0.5)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(0, H);
  g.lineTo(vx - 26, 62);
  g.lineTo(vx + 26, 62);
  g.lineTo(W, H);
  g.moveTo(vx - 26, 62);
  g.lineTo(vx - 26, 18);
  g.lineTo(vx + 26, 18);
  g.lineTo(vx + 26, 62);
  g.stroke();
  // Doors down its sides
  g.fillStyle = 'rgba(120,150,140,0.25)';
  for (let i = 0; i < 3; i++) {
    const f = 0.25 + i * 0.25;
    g.fillRect(vx - 26 - (vx - 26) * f, 62 - 44 * (1 - f) + 20 * f, 10 + 14 * f, 40 * f + 12);
  }
  // The crew, running through it, small figures getting bigger as they come
  const n = 2 + (k % 3);
  for (let i = 0; i < n; i++) {
    const ph = (t * (0.22 + 0.05 * i) + i * 0.37 + k * 0.13) % 1;
    const s = 0.25 + ph * 1.3;
    const x = vx + Math.sin(i * 2.1 + k) * 40 * ph;
    const y = 62 + ph * 80;
    g.fillStyle = 'rgba(200,225,210,0.75)';
    g.fillRect(x - 3 * s, y - 22 * s, 6 * s, 16 * s);
    g.beginPath();
    g.arc(x, y - 25 * s, 3 * s, 0, Math.PI * 2);
    g.fill();
    const leg = Math.sin(t * 14 + i) * 3 * s;
    g.fillRect(x - 3 * s + leg, y - 6 * s, 2 * s, 7 * s);
    g.fillRect(x + 1 * s - leg, y - 6 * s, 2 * s, 7 * s);
    if (Math.sin(t * 23 + i * 7 + k) > 0.93) {
      g.fillStyle = 'rgba(255,250,220,0.95)';
      g.beginPath();
      g.arc(x + 7 * s, y - 16 * s, 4 * s, 0, Math.PI * 2);
      g.fill();
    }
  }
  // Grain, a roll bar, the overlay
  for (let i = 0; i < 260; i++) {
    const v = Math.floor(Math.random() * 200);
    g.fillStyle = `rgba(${v},${v + 20},${v + 10},0.18)`;
    g.fillRect(Math.random() * W, Math.random() * H, 2, 1);
  }
  const bar = ((t * 40 + k * 30) % (H + 30)) - 15;
  g.fillStyle = 'rgba(200,230,210,0.06)';
  g.fillRect(0, bar, W, 12);
  g.fillStyle = 'rgba(220,255,230,0.9)';
  g.font = '11px monospace';
  g.fillText(`CAM ${String(k + 3).padStart(2, '0')}  ${['HALL N', 'HALL S', 'B-5', 'STAIRS', 'LAB 3', 'B-8'][k]}`, 6, 13);
  const sec = Math.floor(t) % 60;
  g.fillText(`03:4${Math.floor(t / 60) % 10}:${String(sec).padStart(2, '0')}`, W - 70, H - 6);
  if (Math.floor(t * 2) % 2 === 0) {
    g.fillStyle = '#ff3a2a';
    g.beginPath();
    g.arc(W - 10, 9, 4, 0, Math.PI * 2);
    g.fill();
  }
}

/**
 * A floor's surface, drawn to tile across the world at `m` metres a repeat:
 * vinyl lab tiles, the hall's terrazzo, carpet tiles, raw and painted
 * concrete, linoleum, the canteen's quarry tiles. Each with its grout or its
 * seams, its tone varying tile to tile, its grain, and the wear and scuffs of
 * people walking on it.
 */
export type FloorKind = 'lab' | 'hall' | 'carpet' | 'concrete' | 'lino' | 'quarry' | 'epoxy';
function floorTex(kind: FloorKind): { map: THREE.CanvasTexture; bump: THREE.CanvasTexture; m: number } {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  // A second canvas for relief: grout and seams down, the rest flat
  const bc = document.createElement('canvas');
  bc.width = bc.height = S;
  const b = bc.getContext('2d')!;
  b.fillStyle = '#808080';
  b.fillRect(0, 0, S, S);
  const rnd = (a: number, z: number): number => a + Math.random() * (z - a);
  const speck = (n: number, cols: string[], r0: number, r1: number, a: number): void => {
    for (let i = 0; i < n; i++) {
      g.globalAlpha = a * Math.random();
      g.fillStyle = cols[Math.floor(Math.random() * cols.length)];
      const r = rnd(r0, r1);
      g.fillRect(Math.random() * S, Math.random() * S, r, r);
    }
    g.globalAlpha = 1;
  };
  const tilesOf = (n: number, base: [number, number, number], jitter: number, grout: string, gw: number, alt?: [number, number, number]): void => {
    const t = S / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const col = alt && (i + j) % 2 ? alt : base;
        const d = rnd(-jitter, jitter);
        g.fillStyle = `rgb(${col[0] + d},${col[1] + d},${col[2] + d})`;
        g.fillRect(i * t, j * t, t, t);
      }
    // (grout last, over the speckle, by the caller)
    void grout;
    void gw;
  };
  const groutLines = (n: number, grout: string, gw: number): void => {
    const t = S / n;
    g.fillStyle = grout;
    b.fillStyle = '#2a2a2a';
    for (let i = 0; i <= n; i++) {
      g.fillRect(i * t - gw / 2, 0, gw, S);
      g.fillRect(0, i * t - gw / 2, S, gw);
      b.fillRect(i * t - gw / 2, 0, gw, S);
      b.fillRect(0, i * t - gw / 2, S, gw);
    }
  };
  const scuffs = (n: number, col: string, a: number): void => {
    g.strokeStyle = col;
    for (let i = 0; i < n; i++) {
      g.globalAlpha = a * Math.random();
      g.lineWidth = rnd(1, 3);
      g.beginPath();
      const x = Math.random() * S;
      const y = Math.random() * S;
      g.arc(x, y, rnd(8, 40), rnd(0, 6), rnd(0, 6) + rnd(0.3, 1.2));
      g.stroke();
    }
    g.globalAlpha = 1;
  };
  const blotches = (n: number, col: string, a: number, r0: number, r1: number): void => {
    for (let i = 0; i < n; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      const r = rnd(r0, r1);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, col);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = a * Math.random();
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
  };
  let m = 2;
  switch (kind) {
    case 'lab':
      // Anti-static vinyl tiles, 60cm, a blue-grey mottle, black seams
      m = 2.4;
      tilesOf(4, [138, 150, 156], 7, '', 0);
      speck(9000, ['#6e7a80', '#b8c4c8', '#55606a', '#d0d8da'], 1, 2.4, 0.5);
      blotches(30, 'rgba(40,50,60,1)', 0.12, 20, 70);
      scuffs(40, '#1a2024', 0.25);
      groutLines(4, 'rgba(24,30,34,0.85)', 3);
      break;
    case 'hall':
      // Polished terrazzo in 1.2m squares, brass-coloured strips between them
      m = 2.4;
      tilesOf(2, [122, 118, 110], 5, '', 0);
      speck(14000, ['#a9a59c', '#5e5b55', '#cfc8b8', '#3e3c38', '#8a7a64'], 1, 4, 0.75);
      blotches(16, 'rgba(255,250,235,1)', 0.08, 60, 140);
      scuffs(60, '#22201c', 0.22);
      groutLines(2, 'rgba(150,120,70,0.9)', 4);
      break;
    case 'carpet':
      // Carpet tiles, 50cm, laid quarter-turned: fibre grain alternating direction, worn paths
      m = 2.0;
      {
        const n = 4;
        const t = S / n;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++) {
            const d = rnd(-5, 5);
            g.fillStyle = `rgb(${62 + d},${70 + d},${84 + d})`;
            g.fillRect(i * t, j * t, t, t);
            g.strokeStyle = 'rgba(20,24,32,0.22)';
            g.lineWidth = 1;
            for (let k = 0; k < t; k += 3) {
              g.beginPath();
              if ((i + j) % 2) {
                g.moveTo(i * t + k, j * t);
                g.lineTo(i * t + k, j * t + t);
              } else {
                g.moveTo(i * t, j * t + k);
                g.lineTo(i * t + t, j * t + k);
              }
              g.stroke();
            }
          }
      }
      speck(26000, ['#2a303c', '#5a6478', '#4a5466', '#6a7488'], 1, 1.6, 0.6);
      blotches(10, 'rgba(110,118,130,1)', 0.12, 60, 160);
      groutLines(4, 'rgba(26,30,38,0.55)', 1.5);
      break;
    case 'concrete':
      // Trowelled concrete: patchy, a crack or two, a saw-cut joint
      m = 3.0;
      g.fillStyle = '#6b6964';
      g.fillRect(0, 0, S, S);
      blotches(60, 'rgba(40,38,34,1)', 0.16, 30, 110);
      blotches(40, 'rgba(160,156,146,1)', 0.12, 30, 90);
      speck(12000, ['#55534e', '#8a8780', '#46443f'], 1, 2, 0.5);
      g.strokeStyle = 'rgba(30,28,26,0.5)';
      for (let k = 0; k < 4; k++) {
        g.lineWidth = rnd(0.8, 1.6);
        g.beginPath();
        let x = Math.random() * S;
        let y = Math.random() * S;
        g.moveTo(x, y);
        for (let s = 0; s < 14; s++) {
          x += rnd(-18, 18);
          y += rnd(4, 20);
          g.lineTo(x, y);
        }
        g.stroke();
      }
      scuffs(30, '#2a2824', 0.2);
      groutLines(1, 'rgba(30,28,26,0.7)', 3);
      break;
    case 'lino':
      // Marbled linoleum squares, 30cm
      m = 1.2;
      tilesOf(4, [182, 170, 144], 6, '', 0);
      for (let k = 0; k < 40; k++) {
        g.globalAlpha = 0.07;
        g.strokeStyle = Math.random() < 0.5 ? '#f4ead2' : '#6a5c44';
        g.lineWidth = rnd(4, 14);
        g.beginPath();
        g.moveTo(Math.random() * S, Math.random() * S);
        g.bezierCurveTo(Math.random() * S, Math.random() * S, Math.random() * S, Math.random() * S, Math.random() * S, Math.random() * S);
        g.stroke();
      }
      g.globalAlpha = 1;
      speck(6000, ['#7a6a50', '#e8dcc0'], 1, 2, 0.4);
      scuffs(40, '#3a3020', 0.2);
      groutLines(4, 'rgba(70,60,44,0.5)', 1.5);
      break;
    case 'quarry':
      // Quarry tiles: terracotta and cream in a check, 30cm, dark grout
      m = 1.2;
      tilesOf(4, [150, 70, 52], 8, '', 0, [214, 202, 178]);
      speck(9000, ['#5a2a1e', '#e8dcc4', '#7a3a2a', '#b0a488'], 1, 2.5, 0.45);
      blotches(20, 'rgba(40,20,14,1)', 0.12, 20, 60);
      scuffs(50, '#2a1a14', 0.25);
      groutLines(4, 'rgba(40,32,26,0.95)', 4);
      break;
    case 'epoxy':
      // A warehouse's painted concrete: green-grey epoxy, worn through in patches, tyre marks
      m = 3.0;
      g.fillStyle = '#5b6466';
      g.fillRect(0, 0, S, S);
      blotches(40, 'rgba(110,108,100,1)', 0.25, 20, 80);
      blotches(30, 'rgba(30,36,38,1)', 0.2, 30, 90);
      speck(10000, ['#4a5254', '#7a8284', '#3a4042'], 1, 2, 0.45);
      g.strokeStyle = 'rgba(20,20,20,0.35)';
      for (let k = 0; k < 6; k++) {
        g.lineWidth = rnd(6, 10);
        g.beginPath();
        const x = Math.random() * S;
        g.moveTo(x, 0);
        g.bezierCurveTo(x + rnd(-200, 200), S * 0.3, x + rnd(-200, 200), S * 0.7, x + rnd(-120, 120), S);
        g.stroke();
      }
      groutLines(1, 'rgba(30,30,30,0.6)', 3);
      break;
  }
  const mk = (cv: HTMLCanvasElement, color: boolean): THREE.CanvasTexture => {
    const t = new THREE.CanvasTexture(cv);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  return { map: mk(c, true), bump: mk(bc, false), m };
}

/** A floor material from its texture: roughness for how polished it is, the relief from its seams. */
function floorMat(kind: FloorKind, roughness: number, metalness = 0): THREE.MeshStandardMaterial {
  const t = floorTex(kind);
  const mat = new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.bump, bumpScale: 0.6, roughness, metalness });
  mat.userData.texM = t.m;
  return mat;
}

let hazardTexture: THREE.CanvasTexture | null = null;
/** Diagonal yellow and black stripes, for the rings painted round the boilers. */
function hazardTex(): THREE.CanvasTexture {
  if (hazardTexture) return hazardTexture;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8b81c';
  g.fillRect(0, 0, 256, 32);
  g.fillStyle = '#1a1a1a';
  for (let x = -32; x < 256; x += 32) {
    g.beginPath();
    g.moveTo(x, 32);
    g.lineTo(x + 16, 32);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 16, 0);
    g.fill();
  }
  hazardTexture = new THREE.CanvasTexture(c);
  hazardTexture.colorSpace = THREE.SRGBColorSpace;
  hazardTexture.wrapS = THREE.RepeatWrapping;
  hazardTexture.repeat.set(12, 1);
  return hazardTexture;
}

// ------------------------------------------------- the lab's and the canteen's walls

/** 2.4 m of the lab's wall, floor to ceiling: tiles to the shoulder with a green band, sealed panels over them. */
function labWallTex(): THREE.CanvasTexture {
  const t = canvas(1024, 1024, (g) => {
    const px = 1024 / 2.4;
    const py = 1024 / 2.6;
    const Y = (m: number): number => 1024 - m * py;
    // The panels: pale, a little green, stained down from their seams
    const up = g.createLinearGradient(0, 0, 0, Y(1.5));
    up.addColorStop(0, '#8f9b98');
    up.addColorStop(0.35, '#b6c1bd');
    up.addColorStop(1, '#a9b5b1');
    g.fillStyle = up;
    g.fillRect(0, 0, 1024, Y(1.5));
    for (const x of [0, 512]) {
      g.fillStyle = 'rgba(30,40,40,0.75)';
      g.fillRect(x, 0, 4, Y(1.5));
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(x + 4, 0, 3, Y(1.5));
      for (let m = 1.7; m < 2.6; m += 0.4) for (const s of [16, 496]) {
        g.fillStyle = '#6a7674';
        g.beginPath();
        g.arc(x + s, Y(m), 4, 0, 7);
        g.fill();
      }
    }
    for (let i = 0; i < 26; i++) {
      const x = Math.random() * 1024;
      const h = 60 + Math.random() * 240;
      const l = g.createLinearGradient(0, 0, 0, h);
      l.addColorStop(0, 'rgba(50,62,56,0.22)');
      l.addColorStop(1, 'rgba(50,62,56,0)');
      g.fillStyle = l;
      g.fillRect(x, 0, 3 + Math.random() * 16, h);
    }
    // Tiles, 15 cm, no two quite the same
    const s = 0.15;
    for (let j = 0; j < 10; j++)
      for (let i = 0; i < 16; i++) {
        const k = 196 + Math.random() * 22 - (9 - j) * 0 - (j < 2 ? 12 - j * 6 : 0);
        const band = j === 8;
        g.fillStyle = band ? `rgb(${34 + Math.random() * 10},${96 + Math.random() * 16},${82 + Math.random() * 12})` : `rgb(${k - 12},${k + 2},${k - 4})`;
        const x = i * s * px;
        const y = Y((j + 1) * s);
        g.fillRect(x, y, s * px, s * py);
        const sh = g.createLinearGradient(x, y, x + s * px, y + s * py);
        sh.addColorStop(0, 'rgba(255,255,255,0.28)');
        sh.addColorStop(0.3, 'rgba(255,255,255,0.02)');
        sh.addColorStop(1, 'rgba(0,20,20,0.12)');
        g.fillStyle = sh;
        g.fillRect(x, y, s * px, s * py);
        g.strokeStyle = 'rgba(64,78,76,0.85)';
        g.lineWidth = 4;
        g.strokeRect(x, y, s * px, s * py);
        if (Math.random() < 0.035) {
          g.strokeStyle = 'rgba(40,50,50,0.7)';
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(x + Math.random() * 60, y);
          g.lineTo(x + 30 + (Math.random() - 0.5) * 20, y + 30);
          g.lineTo(x + Math.random() * 60, y + 58);
          g.stroke();
        }
      }
    // The steel rail along the top of them; the muck along the foot
    const r = g.createLinearGradient(0, Y(1.55), 0, Y(1.5));
    r.addColorStop(0, '#e2eaec');
    r.addColorStop(0.5, '#8e9a9e');
    r.addColorStop(1, '#4a5558');
    g.fillStyle = r;
    g.fillRect(0, Y(1.55), 1024, Y(1.5) - Y(1.55));
    const m = g.createLinearGradient(0, Y(0.3), 0, 1024);
    m.addColorStop(0, 'rgba(34,40,32,0)');
    m.addColorStop(1, 'rgba(34,40,32,0.55)');
    g.fillStyle = m;
    g.fillRect(0, Y(0.3), 1024, 1024);
  });
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** 2.4 m of the canteen's: long tiles laid like brick to the waist, a wooden rail, paint gone the colour of tea. */
function canteenWallTex(): THREE.CanvasTexture {
  const t = canvas(1024, 1024, (g) => {
    const px = 1024 / 2.4;
    const py = 1024 / 3.2;
    const Y = (m: number): number => 1024 - m * py;
    const up = g.createLinearGradient(0, 0, 0, Y(1.1));
    up.addColorStop(0, '#a58f69');
    up.addColorStop(0.25, '#cbb890');
    up.addColorStop(1, '#d8c9a4');
    g.fillStyle = up;
    g.fillRect(0, 0, 1024, Y(1.1));
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(255,246,220,0.09)' : 'rgba(90,66,30,0.08)';
      g.fillRect(Math.random() * 1024, Math.random() * Y(1.1), 2 + Math.random() * 5, 2 + Math.random() * 4);
    }
    // Two painted stripes round the room
    g.fillStyle = '#8c2a1e';
    g.fillRect(0, Y(2.02), 1024, 0.09 * py);
    g.fillStyle = '#2f6a62';
    g.fillRect(0, Y(1.9), 1024, 0.035 * py);
    for (let i = 0; i < 18; i++) {
      const x = Math.random() * 1024;
      const h = 50 + Math.random() * 190;
      const l = g.createLinearGradient(0, 0, 0, h);
      l.addColorStop(0, 'rgba(84,60,26,0.2)');
      l.addColorStop(1, 'rgba(84,60,26,0)');
      g.fillStyle = l;
      g.fillRect(x, 0, 4 + Math.random() * 22, h);
    }
    const tw = 0.2;
    const th = 0.1;
    for (let j = 0; j < 11; j++)
      for (let i = -1; i < 12; i++) {
        const x = (i * tw + (j % 2 ? tw / 2 : 0)) * px;
        const y = Y((j + 1) * th);
        const v = (((i + 12) % 12) * 7 + j * 5) % 9;
        const cream = j === 9 || j === 1;
        g.fillStyle = cream ? `rgb(${214 + v},${204 + v},${178 + v})` : `rgb(${40 + v * 2.4},${104 + v * 3},${96 + v * 2.6})`;
        g.fillRect(x, y, tw * px, th * py);
        const sh = g.createLinearGradient(0, y, 0, y + th * py);
        sh.addColorStop(0, 'rgba(255,255,255,0.3)');
        sh.addColorStop(0.25, 'rgba(255,255,255,0.03)');
        sh.addColorStop(1, 'rgba(0,0,0,0.16)');
        g.fillStyle = sh;
        g.fillRect(x, y, tw * px, th * py);
        g.strokeStyle = 'rgba(205,196,172,0.85)';
        g.lineWidth = 3;
        g.strokeRect(x, y, tw * px, th * py);
      }
    // The rail
    const r = g.createLinearGradient(0, Y(1.19), 0, Y(1.1));
    r.addColorStop(0, '#9a6a38');
    r.addColorStop(0.35, '#7a4c24');
    r.addColorStop(1, '#3a2210');
    g.fillStyle = r;
    g.fillRect(0, Y(1.19), 1024, 0.09 * py);
    const m = g.createLinearGradient(0, Y(0.25), 0, 1024);
    m.addColorStop(0, 'rgba(30,22,12,0)');
    m.addColorStop(1, 'rgba(30,22,12,0.55)');
    g.fillStyle = m;
    g.fillRect(0, Y(0.25), 1024, 1024);
  });
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Four ceiling tiles in their grid, 1.2 m, full of pinholes. */
function ceilingTex(tint: [number, number, number]): THREE.CanvasTexture {
  const t = canvas(512, 512, (g) => {
    for (let i = 0; i < 4; i++) {
      const k = 1 - (i * 7 % 4) * 0.018;
      g.fillStyle = `rgb(${tint.map((v) => Math.round(v * k)).join(',')})`;
      g.fillRect((i % 2) * 256, (i >> 1) * 256, 256, 256);
    }
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(30,34,34,${0.25 + Math.random() * 0.4})`;
      const s = 1 + Math.random() * 2.2;
      g.fillRect(Math.random() * 512, Math.random() * 512, s, s);
    }
    for (const a of [0, 256]) {
      for (const [o, w, c] of [[-7, 14, '#3c4444'], [-5, 10, '#c4ccca'], [-5, 2, '#eef4f2'], [3, 2, '#7c8684']] as [number, number, string][]) {
        g.fillStyle = c;
        g.fillRect(a + o, 0, w, 512);
        g.fillRect(0, a + o, 512, w);
        if (!a) {
          g.fillRect(512 + o, 0, w, 512);
          g.fillRect(0, 512 + o, 512, w);
        }
      }
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

// ---------------------------------------------------------------- the builder

export class Level17Builder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private glassPanes: BreakableGlass[] = [];
  private flickering: FlickeringLight[] = [];
  private waypoints: Waypoint[] = [];
  /** Meshes that move or change (doors, the crate's guns, light fixtures): left out of the merge. */
  private live = new Set<THREE.Object3D>();
  private computers: Computer[] = [];
  private boilers: Boiler[] = [];
  private foodSpecs: { round: boolean; p: THREE.Vector3; s: THREE.Vector3; ry: number; color: number }[] = [];
  private foodMeshes: THREE.InstancedMesh[] = [];
  /** Things kept out of the bake (they break) that still belong to a room: put in its region group afterwards. */
  private toRegion: THREE.Object3D[] = [];
  /** The same, for things outside every region's box (the city past the canteen's windows): the region named. */
  private toRegionNamed: [THREE.Object3D, string][] = [];
  /** One material per look: a hundred mugs of the same blue are one material (and so one merged mesh). */
  private matCache = new Map<string, THREE.MeshStandardMaterial>();
  private sm(p: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    if (p.map) return new THREE.MeshStandardMaterial(p);
    const key = JSON.stringify(p, (_k, v) => (v instanceof THREE.Color ? v.getHex() : v));
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial(p);
      this.matCache.set(key, m);
    }
    return m;
  }
  private M = {
    wall: this.sm({ color: 0xc4c0b6, roughness: 0.85 }),
    wallDark: this.sm({ color: 0x6e7378, roughness: 0.8 }),
    trim: this.sm({ color: 0x2a2d31, roughness: 0.6 }),
    ceiling: this.sm({ color: 0xd8d8d2, roughness: 0.9 }),
    labFloor: floorMat('lab', 0.42),
    hallFloor: floorMat('hall', 0.22, 0.05),
    carpet: floorMat('carpet', 0.96),
    concrete: floorMat('concrete', 0.88),
    lino: floorMat('lino', 0.5),
    quarry: floorMat('quarry', 0.55),
    epoxy: floorMat('epoxy', 0.62),
    steel: this.sm({ color: 0x8a9096, roughness: 0.4, metalness: 0.75 }),
    darkSteel: this.sm({ color: 0x33373c, roughness: 0.5, metalness: 0.7 }),
    duct: this.sm({ color: 0x8a9096, roughness: 0.55, metalness: 0.3 }),
    desk: this.sm({ color: 0x8a6a4a, roughness: 0.6 }),
    deskTop: this.sm({ color: 0xd8d2c4, roughness: 0.5 }),
    black: this.sm({ color: 0x141518, roughness: 0.5 }),
    plastic: this.sm({ color: 0x2a2c30, roughness: 0.45 }),
    beige: this.sm({ color: 0xd8ceb4, roughness: 0.6 }),
    cardboard: this.sm({ color: 0xa47a4a, roughness: 0.9 }),
    fabric: this.sm({ color: 0x3a4a6a, roughness: 0.95 }),
    red: this.sm({ color: 0xa01a14, roughness: 0.5 }),
    green: this.sm({ color: 0x2a5a3a, roughness: 0.7 }),
    yellow: this.sm({ color: 0xd8b21c, roughness: 0.55 }),
    rust: this.sm({ color: 0x6a4630, roughness: 0.85, metalness: 0.3 }),
    copper: this.sm({ color: 0xb06a3a, roughness: 0.4, metalness: 0.8 }),
    screenOff: this.sm({ color: 0x0c1014, roughness: 0.2, metalness: 0.3 }),
    lamp: this.sm({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 1.4 }),
    plant: this.sm({ color: 0x2e6a2a, roughness: 0.8 }),
    wood: this.sm({ color: 0x6a4a30, roughness: 0.7 }),
    pipe: this.sm({ color: 0x5a6058, roughness: 0.5, metalness: 0.6 })
  };

  // ------------------------------------------------------------ primitives

  private box(w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, o: { solid?: boolean; shoot?: boolean; occlude?: boolean; ry?: number; rx?: number; rz?: number; surface?: string } = {}): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0);
    this.group.add(mesh);
    if (o.surface) mesh.userData.surface = o.surface;
    if (o.solid) {
      mesh.updateMatrixWorld();
      this.colliders.push({ box: new THREE.Box3().setFromObject(mesh) });
    }
    if (o.shoot ?? o.solid) this.shootables.push(mesh);
    if (o.occlude) this.occluders.push(mesh);
    return mesh;
  }

  /** A solid axis box from corner to corner (and its collider). */
  private span(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: THREE.Material, occlude = true): THREE.Mesh {
    return this.box(x1 - x0, y1 - y0, z1 - z0, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, m, { solid: true, occlude });
  }

  private cyl(r0: number, r1: number, h: number, x: number, y: number, z: number, m: THREE.Material, o: { seg?: number; rx?: number; rz?: number; solid?: boolean } = {}): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, o.seg ?? 16), m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(o.rx ?? 0, 0, o.rz ?? 0);
    this.group.add(mesh);
    if (o.solid) {
      mesh.updateMatrixWorld();
      this.colliders.push({ box: new THREE.Box3().setFromObject(mesh) });
      this.shootables.push(mesh);
    }
    return mesh;
  }

  private plane(w: number, h: number, x: number, y: number, z: number, m: THREE.Material, rx: number, ry: number, rz = 0): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    this.group.add(mesh);
    return mesh;
  }

  /**
   * A wall along X at z, from x0 to x1, h high, `t` thick; holes [a0, a1, y0, y1]
   * (doors and windows) left open.
   */
  private wallX(z: number, x0: number, x1: number, h: number, holes: [number, number, number, number][] = [], m = this.M.wall, t = 0.2): void {
    this.wallRun('x', z, x0, x1, h, holes, m, t);
  }

  private wallZ(x: number, z0: number, z1: number, h: number, holes: [number, number, number, number][] = [], m = this.M.wall, t = 0.2): void {
    this.wallRun('z', x, z0, z1, h, holes, m, t);
  }

  private wallRun(axis: 'x' | 'z', c: number, a0: number, a1: number, h: number, holes: [number, number, number, number][], m: THREE.Material, t: number): void {
    const seg = (b0: number, b1: number, y0: number, y1: number): void => {
      if (b1 - b0 < 0.01 || y1 - y0 < 0.01) return;
      if (axis === 'x') this.span(b0, y0, c - t / 2, b1, y1, c + t / 2, m);
      else this.span(c - t / 2, y0, b0, c + t / 2, y1, b1, m);
    };
    // (and a dark skirting along the foot of each piece that comes down to the floor, both faces)
    const skirt = (b0: number, b1: number): void => {
      if (b1 - b0 < 0.05) return;
      for (const s of [-1, 1]) {
        if (axis === 'x') this.box(b1 - b0, 0.12, 0.02, (b0 + b1) / 2, 0.06, c + s * (t / 2 + 0.01), this.M.trim);
        else this.box(0.02, 0.12, b1 - b0, c + s * (t / 2 + 0.01), 0.06, (b0 + b1) / 2, this.M.trim);
      }
    };
    const hs = holes.slice().sort((p, q) => p[0] - q[0]);
    let a = a0;
    for (const [h0, h1, y0, y1] of hs) {
      seg(a, h0, 0, h);
      skirt(a, h0);
      seg(h0, h1, 0, y0);
      if (y0 > 0.3) skirt(h0, h1);
      seg(h0, h1, y1, h);
      a = h1;
    }
    seg(a, a1, 0, h);
    skirt(a, a1);
  }

  /** A room's floor and ceiling (ceiling holes [x0, z0, x1, z1] left open), and its lights' fittings. */
  private room(x0: number, z0: number, x1: number, z1: number, h: number, floor: THREE.Material, holes: [number, number, number, number][] = [], fine?: { region: string; ceiling: THREE.Material }): void {
    if (fine) {
      this.sheet(fine.region, floor, 'floor', 0, x0, z0, x1, z1, [], (floor.userData.texM as number | undefined) ?? 2);
      this.sheet(fine.region, fine.ceiling, 'ceiling', h - 0.003, x0, z0, x1, z1, holes, 1.2);
    }
    const fl = this.box(x1 - x0, 0.1, z1 - z0, (x0 + x1) / 2, -0.05 - (fine ? 0.004 : 0), (z0 + z1) / 2, fine ? this.M.trim : floor, { shoot: !fine, surface: 'concrete' });
    {
      const tm = (floor.userData.texM as number | undefined) ?? 2;
      const uv = fl.geometry.getAttribute('uv') as THREE.BufferAttribute;
      // (offset by where the room is, so neighbouring floors don't all start their pattern at a wall)
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * (x1 - x0) + x0) / tm, (uv.getY(i) * (z1 - z0) - z1) / tm);
      uv.needsUpdate = true;
    }
    this.colliders.push({ box: new THREE.Box3(V(x0, -0.4, z0), V(x1, 0, z1)) });
    // The ceiling, round any holes in it (strips along z between them)
    const ch = (cx0: number, cz0: number, cx1: number, cz1: number): void => {
      if (cx1 - cx0 < 0.01 || cz1 - cz0 < 0.01) return;
      this.box(cx1 - cx0, 0.08, cz1 - cz0, (cx0 + cx1) / 2, h + 0.04, (cz0 + cz1) / 2, this.M.ceiling, { shoot: true });
      this.colliders.push({ box: new THREE.Box3(V(cx0, h, cz0), V(cx1, h + 0.04, cz1)) });
    };
    if (!holes.length) ch(x0, z0, x1, z1);
    else {
      const [hx0, hz0, hx1, hz1] = holes[0];
      ch(x0, z0, hx0, z1);
      ch(hx1, z0, x1, z1);
      ch(hx0, z0, hx1, hz0);
      ch(hx0, hz1, hx1, z1);
    }
    if (fine) return;
    // Ceiling tile grid lines (broken off where there's a hole)
    for (let x = x0 + 1.2; x < x1; x += 1.2) {
      const hole = holes.find(([hx0, , hx1]) => x > hx0 - 0.03 && x < hx1 + 0.03);
      if (!hole) this.box(0.025, 0.01, z1 - z0, x, h - 0.005, (z0 + z1) / 2, this.M.trim);
      else {
        const [, hz0, , hz1] = hole;
        if (hz0 - z0 > 0.05) this.box(0.025, 0.01, hz0 - z0, x, h - 0.005, (z0 + hz0) / 2, this.M.trim);
        if (z1 - hz1 > 0.05) this.box(0.025, 0.01, z1 - hz1, x, h - 0.005, (hz1 + z1) / 2, this.M.trim);
      }
    }
  }

  /** A ceiling light fitting with its own light (steady, or failing). */
  private light(x: number, y: number, z: number, intensity: number, dist: number, flicker = false, color = 0xf0f4ff): void {
    if (flicker) {
      const f = new FlickeringLight(this.group, V(x, y - 0.1, z), intensity, dist, color);
      this.live.add(f.fixture);
      this.flickering.push(f);
      return;
    }
    const l = new THREE.PointLight(color, intensity, dist, 1.6);
    l.position.set(x, y - 0.25, z);
    this.group.add(l);
    this.box(1.2, 0.06, 0.3, x, y - 0.03, z, this.M.lamp);
  }

  // ------------------------------------------------------ the finely made rooms

  /** What's made of the laboratory's parts (see Level17Rooms), and the room each is in: folded together after the bake. */
  private kits: { region: string; g: THREE.Group; tag?: string }[] = [];
  /** What's lit in those rooms without a light (see bakeGlow). */
  private glows: { region: string; lamp: GlowLamp }[] = [];

  /** A model of the lab's parts, put together by `fn` and stood here. */
  private put(region: string, x: number, y: number, z: number, ry: number, fn: (k: LabKit) => void): void {
    this.stand(region, x, y, z, ry, new LabKit(), fn);
  }
  /** The same, with these rooms' own printing on it. */
  private putRoom(region: string, x: number, y: number, z: number, ry: number, fn: (k: RM.RoomKit) => void, tag?: string): void {
    this.stand(region, x, y, z, ry, RM.roomKit(), fn, tag);
  }
  private stand<K extends LabKit | RM.RoomKit>(region: string, x: number, y: number, z: number, ry: number, k: K, fn: (k: K) => void, tag?: string): void {
    fn(k);
    const g = k.build(new THREE.Group(), 0.7);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
    this.live.add(g);
    this.kits.push({ region, g, tag });
  }

  /** Light on what's round it, from something that isn't one of the real lights: how strong, how far. */
  private glow(region: string, x: number, y: number, z: number, hex: number, k: number, r: number): void {
    this.glows.push({ region, lamp: { p: V(x, y, z), c: new THREE.Color(hex).multiplyScalar(k), r } });
  }

  /** What stops being seen past something made of the lab's parts: its box, never drawn. */
  private hidden(box: THREE.Box3): THREE.Mesh {
    const s = box.getSize(V(0, 0, 0));
    const m = new THREE.Mesh(new THREE.BoxGeometry(s.x, s.y, s.z), this.unseen);
    box.getCenter(m.position);
    m.updateMatrixWorld(true);
    return m;
  }
  private unseen = new THREE.MeshBasicMaterial();

  private collide(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider {
    const c: Collider = { box: new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1)) };
    this.colliders.push(c);
    return c;
  }

  /**
   * A floor, a ceiling or a wall's face, cut up finely enough to take what
   * the lamps throw on it, a few metres to a piece (so a shot's only tried
   * on the pieces in its way). A floor or ceiling is at height `c` from
   * (a0, b0) to (a1, b1) across x and z; a wall's at x or z = `c`, from a0
   * to a1 along it and b0 to b1 up. `m`: metres to its texture's width
   * (a wall's is one height tall).
   */
  private sheet(region: string, mat: THREE.Material, kind: 'floor' | 'ceiling' | '+x' | '-x' | '+z' | '-z', c: number, a0: number, b0: number, a1: number, b1: number, holes: [number, number, number, number][], m: number): void {
    const flat = kind === 'floor' || kind === 'ceiling';
    // Round the holes: every line there's an edge on, and the cells between that aren't in one
    const cuts = (lo: number, hi: number, i: 0 | 1): number[] => {
      const v = [lo, hi];
      for (const h of holes) for (const e of [h[i], h[i + 2]]) if (e > lo + 0.01 && e < hi - 0.01) v.push(e);
      v.sort((p, q) => p - q);
      const out: number[] = [];
      for (let k = 0; k < v.length - 1; k++) {
        const n = Math.max(1, Math.ceil((v[k + 1] - v[k]) / 2.4));
        for (let j = 0; j < n; j++) out.push(v[k] + ((v[k + 1] - v[k]) * j) / n);
      }
      return [...out, hi];
    };
    const as = cuts(a0, a1, 0);
    const bs = cuts(b0, b1, 1);
    const g = new THREE.Group();
    const p = V(0, 0, 0);
    for (let i = 0; i < as.length - 1; i++)
      for (let j = 0; j < bs.length - 1; j++) {
        const w = as[i + 1] - as[i];
        const h = bs[j + 1] - bs[j];
        if (w < 0.005 || h < 0.005) continue;
        const ma = (as[i] + as[i + 1]) / 2;
        const mb = (bs[j] + bs[j + 1]) / 2;
        if (holes.some((q) => ma > q[0] && ma < q[2] && mb > q[1] && mb < q[3])) continue;
        const geo = new THREE.PlaneGeometry(w, h, Math.max(1, Math.round(w / 0.3)), Math.max(1, Math.round(h / 0.3)));
        if (kind === 'floor') geo.rotateX(-Math.PI / 2).translate(ma, c, mb);
        else if (kind === 'ceiling') geo.rotateX(Math.PI / 2).translate(ma, c, mb);
        else if (kind === '+z') geo.translate(ma, mb, c);
        else if (kind === '-z') geo.rotateY(Math.PI).translate(ma, mb, c);
        else if (kind === '+x') geo.rotateY(Math.PI / 2).translate(c, mb, ma);
        else geo.rotateY(-Math.PI / 2).translate(c, mb, ma);
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
        for (let k = 0; k < uv.count; k++) {
          p.fromBufferAttribute(pos, k);
          if (flat) uv.setXY(k, p.x / m, -p.z / m);
          else uv.setXY(k, (kind[1] === 'x' ? p.z : p.x) / m, (p.y - b0) / (b1 - b0));
        }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData.surface = 'concrete';
        g.add(mesh);
      }
    this.group.add(g);
    this.live.add(g);
    this.kits.push({ region, g });
  }

  /** What's made of the lab's parts folded up, a mesh a finish for each room, and what its lamps throw worked out. */
  private foldKits(): void {
    this.group.updateMatrixWorld(true);
    for (const [name, room] of this.regionGroups) {
      const mine = this.kits.filter((k) => k.region === name);
      if (!mine.length) continue;
      this.shootables = mergeStatic(room, mine.filter((k) => !k.tag).map((k) => k.g), this.shootables, { cell: 1000 });
      weld(room);
      // The tables: each one's run of every mesh known, so it can be taken out again
      const loose = mine.filter((k) => k.tag);
      if (loose.length) {
        const runs = loose.map((k) => {
          const by = new Map<THREE.Material, number>();
          k.g.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mat = m.material as THREE.Material;
            by.set(mat, (by.get(mat) ?? 0) + (m.geometry.index?.count ?? m.geometry.attributes.position.count));
          });
          return by;
        });
        const was = new Set(room.children);
        this.shootables = mergeStatic(room, loose.map((k) => k.g), this.shootables, { cell: 1000 });
        for (const o of room.children) {
          if (was.has(o)) continue;
          const mesh = o as THREE.Mesh;
          let start = 0;
          loose.forEach((k, i) => {
            const count = runs[i].get(mesh.material as THREE.Material) ?? 0;
            if (count) this.tagPiece(k.tag!, { mesh, start, count });
            start += count;
          });
        }
      }
      reorder(room);
      bakeGlow(room, this.glows.filter((q) => q.region === name).map((q) => q.lamp));
    }
  }

  private wp(x: number, z: number, links: number[] = []): number {
    this.waypoints.push({ pos: V(x, 0, z), links });
    return this.waypoints.length - 1;
  }

  /** A chain of waypoints, each linked to the next (and both ways). */
  private wpChain(pts: [number, number][], loop = false): void {
    const ids = pts.map(([x, z]) => this.wp(x, z));
    ids.forEach((id, i) => {
      const n = ids[(i + 1) % ids.length];
      if (i < ids.length - 1 || loop) {
        this.waypoints[id].links.push(n);
        this.waypoints[n].links.push(id);
      }
    });
  }

  // ------------------------------------------------------------- props

  private desk(x: number, z: number, ry = 0, w = 1.5, d = 0.75, clutter = true): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    this.group.add(g);
    const p = (o: THREE.Mesh, px: number, py: number, pz: number): THREE.Mesh => {
      o.position.set(px, py, pz);
      g.add(o);
      return o;
    };
    const B = (bw: number, bh: number, bd: number, m: THREE.Material): THREE.Mesh => new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), m);
    const edge = this.sm({ color: 0x5a5a58, roughness: 0.5 });
    // The top, its edge banding, a cable grommet at the back corner
    p(B(w, 0.03, d, this.M.deskTop), 0, 0.745, 0);
    for (const s of [-1, 1]) {
      p(B(w + 0.004, 0.032, 0.006, edge), 0, 0.745, s * (d / 2));
      p(B(0.006, 0.032, d, edge), s * (w / 2), 0.745, 0);
    }
    const grom = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.034, 12), this.M.black);
    p(grom, -w / 2 + 0.18, 0.745, -d / 2 + 0.1);
    // Legs: a steel post each end on a foot bar with levelling pads, a rail between them under the top
    for (const s of [-1, 1]) {
      p(B(0.06, 0.7, 0.06, this.M.darkSteel), s * (w / 2 - 0.08), 0.37, -d / 2 + 0.12);
      p(B(0.06, 0.7, 0.06, this.M.darkSteel), s * (w / 2 - 0.08), 0.37, d / 2 - 0.12);
      p(B(0.07, 0.04, d - 0.06, this.M.darkSteel), s * (w / 2 - 0.08), 0.02, 0);
      p(B(0.05, 0.05, d - 0.2, this.M.darkSteel), s * (w / 2 - 0.08), 0.7, 0);
      for (const t of [-1, 1]) p(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.012, 8), this.M.black), s * (w / 2 - 0.08), 0.006, t * (d / 2 - 0.06));
    }
    p(B(w - 0.2, 0.04, 0.04, this.M.darkSteel), 0, 0.7, -d / 2 + 0.12);
    // The modesty panel, perforated look (slots), and the cable tray under the back
    p(B(w - 0.22, 0.38, 0.015, this.M.darkSteel), 0, 0.5, -(d / 2 - 0.08));
    for (let k = 0; k < 9; k++) p(B(0.08, 0.012, 0.004, this.M.black), -w / 2 + 0.3 + k * ((w - 0.6) / 8), 0.52, -(d / 2 - 0.07));
    p(B(w - 0.4, 0.06, 0.12, this.M.darkSteel), 0, 0.66, -d / 2 + 0.2);
    // A pedestal of drawers on castors: the carcass, three fronts with gaps between, a pull on each, a lock
    const px = w / 2 - 0.3;
    p(B(0.4, 0.56, d - 0.14, this.M.plastic), px, 0.33, 0);
    const fronts = [0.14, 0.14, 0.24];
    let fy = 0.6;
    for (const fh of fronts) {
      fy -= fh / 2 + 0.006;
      p(B(0.38, fh, 0.014, this.M.plastic), px, fy, d / 2 - 0.065);
      p(B(0.16, 0.018, 0.02, this.M.steel), px, fy + fh / 2 - 0.035, d / 2 - 0.05);
      fy -= fh / 2 + 0.006;
    }
    p(new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 8).rotateX(Math.PI / 2), this.M.steel), px + 0.14, 0.565, d / 2 - 0.05);
    for (const cx of [-0.15, 0.15]) for (const cz of [-1, 1]) p(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.02, 10).rotateZ(Math.PI / 2), this.M.black), px + cx, 0.03, cz * (d / 2 - 0.12));
    g.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(g);
    bb.max.y = 0.76;
    this.colliders.push({ box: bb });
    for (const c of g.children) this.shootables.push(c);
    if (!clutter) return;
    const top = 0.76;
    const loc = (lx: number, lz: number): THREE.Vector3 => new THREE.Vector3(lx, 0, lz).applyAxisAngle(V(0, 1, 0), ry).add(V(x, 0, z));
    const m = loc(-0.1, -0.15);
    this.monitor(m.x, top, m.z, ry);
    // The keyboard (keys and all), the mouse on its mat, the cable back to the grommet
    const kb = loc(-0.1, 0.17);
    this.keyboard(kb.x, top, kb.z, ry);
    const ms = loc(0.25, 0.18);
    this.box(0.22, 0.004, 0.19, ms.x, top + 0.002, ms.z, this.M.black, { ry });
    const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 6), this.M.plastic);
    mouse.scale.set(0.65, 0.42, 1);
    mouse.position.set(ms.x, top + 0.012, ms.z);
    mouse.rotation.y = ry;
    this.group.add(mouse);
    const ph = loc(-w / 2 + 0.25, 0.1);
    this.phone(ph.x, top, ph.z, ry + 0.3);
    const mg = loc(w / 2 - 0.3, -0.1);
    this.mug(mg.x, top, mg.z);
    // A pen pot, a stack of sticky notes
    const pp = loc(w / 2 - 0.15, -0.26);
    this.cyl(0.035, 0.032, 0.1, pp.x, top + 0.05, pp.z, this.M.black, { seg: 10 });
    for (let k = 0; k < 4; k++) {
      const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.14, 5), this.sm({ color: [0x1a3a9a, 0xb01a14, 0x141518, 0xe8e8e0][k], roughness: 0.4 }));
      pen.position.set(pp.x + Math.cos(k * 1.6) * 0.012, top + 0.12, pp.z + Math.sin(k * 1.6) * 0.012);
      pen.rotation.set(Math.cos(k * 1.6) * 0.18, 0, Math.sin(k * 1.6) * 0.18);
      this.group.add(pen);
    }
    const sn = loc(-w / 2 + 0.45, 0.25);
    this.box(0.075, 0.025, 0.075, sn.x, top + 0.0125, sn.z, this.sm({ color: 0xf0e04a, roughness: 0.9 }), { ry: ry + 0.2 });
    if (Math.random() < 0.7) {
      const bk = loc(w / 2 - 0.25, 0.22);
      this.books(bk.x, top, bk.z, ry, 2 + Math.floor(Math.random() * 4));
    }
    if (Math.random() < 0.6) {
      const sn2 = loc(-w / 2 + 0.3, -0.18);
      this.snack(sn2.x, top, sn2.z);
    }
    for (let k = 0; k < 3; k++) {
      const pq = loc((Math.random() - 0.5) * w * 0.7, (Math.random() - 0.5) * d * 0.6);
      this.paper(pq.x, top + 0.005 + k * 0.002, pq.z, Math.random() * 6);
    }
  }

  /** A keyboard on a desk at (x, y, z), facing whoever's at `ry`: its case, its keys in rows, the space bar. */
  private static keyTex: THREE.CanvasTexture | null = null;
  private keyboard(x: number, y: number, z: number, ry: number): void {
    if (!Level17Builder.keyTex) {
      Level17Builder.keyTex = canvas(256, 80, (g) => {
        g.fillStyle = '#1c1d20';
        g.fillRect(0, 0, 256, 80);
        const rows = [14, 14, 13, 12];
        rows.forEach((n, r) => {
          const kw = 256 / 14.6;
          for (let k = 0; k < n; k++) {
            g.fillStyle = '#34363b';
            g.fillRect(3 + k * kw + r * 4, 3 + r * 15, kw - 2.5, 12);
            g.fillStyle = '#4a4d53';
            g.fillRect(3 + k * kw + r * 4, 3 + r * 15, kw - 2.5, 2);
          }
        });
        g.fillStyle = '#34363b';
        g.fillRect(70, 63, 110, 13);
      });
    }
    this.box(0.44, 0.022, 0.15, x, y + 0.011, z, this.M.plastic, { ry, rx: 0 });
    const keys = this.plane(0.42, 0.13, x, y + 0.0225, z, this.sm({ map: Level17Builder.keyTex, roughness: 0.6 }), -Math.PI / 2, 0, ry);
    void keys;
  }

  private chair(x: number, z: number, ry: number, fallen = false): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.set(fallen ? Math.PI / 2 - 0.1 : 0, ry, 0);
    if (fallen) g.position.y = 0.28;
    this.group.add(g);
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number, rx = 0, rY = 0, rz = 0): THREE.Mesh => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(px, py, pz);
      o.rotation.set(rx, rY, rz);
      g.add(o);
      return o;
    };
    // The seat: a padded cushion on its pan, the front edge rolled down
    add(new RoundedBoxGeometry(0.5, 0.085, 0.48, 2, 0.035), this.M.fabric, 0, 0.47, 0);
    add(new THREE.BoxGeometry(0.42, 0.03, 0.4), this.M.plastic, 0, 0.42, 0);
    // The back on its spine, curved a little, a lumbar bulge, tipped back
    add(new THREE.BoxGeometry(0.07, 0.05, 0.3), this.M.plastic, 0, 0.43, 0.2);
    add(new THREE.BoxGeometry(0.07, 0.34, 0.035), this.M.plastic, 0, 0.6, 0.33, -0.08);
    add(new RoundedBoxGeometry(0.46, 0.52, 0.07, 2, 0.03), this.M.fabric, 0, 0.84, 0.3, -0.1);
    add(new RoundedBoxGeometry(0.4, 0.14, 0.05, 2, 0.02), this.M.fabric, 0, 0.72, 0.26, -0.1);
    // Armrests: a post up out of the seat, a pad on it
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.03, 0.22, 0.05), this.M.plastic, s * 0.24, 0.55, 0.02);
      add(new THREE.BoxGeometry(0.03, 0.025, 0.28), this.M.plastic, s * 0.24, 0.44, 0.02);
      add(new RoundedBoxGeometry(0.06, 0.03, 0.24, 1, 0.012), this.M.black, s * 0.24, 0.67, 0.0);
    }
    // The gas lift: a black shroud over a chrome post; the mechanism under the seat, its lever
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.16, 10), this.M.steel, 0, 0.13, 0);
    add(new THREE.CylinderGeometry(0.038, 0.042, 0.2, 10), this.M.black, 0, 0.3, 0);
    add(new THREE.BoxGeometry(0.16, 0.05, 0.18), this.M.darkSteel, 0, 0.385, 0);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), this.M.black, 0.12, 0.39, -0.04, 0, 0, Math.PI / 2 - 0.2);
    // The five-star base: legs sloping down to a castor on each
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10), this.M.black, 0, 0.085, 0);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      add(new THREE.BoxGeometry(0.04, 0.035, 0.3), this.M.black, Math.sin(a) * 0.15, 0.07, Math.cos(a) * 0.15, 0.12, a, 0);
      add(new THREE.CylinderGeometry(0.008, 0.008, 0.04, 6), this.M.steel, Math.sin(a) * 0.29, 0.055, Math.cos(a) * 0.29);
      add(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 10), this.M.black, Math.sin(a) * 0.3, 0.023, Math.cos(a) * 0.3, 0, a, Math.PI / 2);
    }
  }

  /** A gun put down somewhere: lying on its side, or stood on its butt against something. */
  private gunProp(x: number, y: number, z: number, ry: number, upright: boolean): THREE.Group {
    const g = upright ? rackAK() : droppedAK();
    g.position.set(x, y, z);
    if (upright) g.rotation.set(Math.PI / 2 - 0.22, ry, 0, 'YXZ');
    else g.rotation.y = ry;
    this.group.add(g);
    this.live.add(g);
    return g;
  }

  /** The canteen's food as two instanced meshes (portions on plates, trays of it under the lamps): shot, a piece of it bursts. */
  private buildFood(): void {
    for (const round of [true, false]) {
      const list = this.foodSpecs.filter((f) => f.round === round);
      if (!list.length) continue;
      // (heaped up, lumpy, darker in the hollows: still the shape it was as far as a round's concerned)
      const geo = round ? new THREE.CylinderGeometry(1, 0.85, 1, 18, 3) : new THREE.BoxGeometry(1, 1, 1, 20, 1, 12);
      {
        const p = geo.getAttribute('position') as THREE.BufferAttribute;
        const col = new Float32Array(p.count * 3);
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i);
          const z = p.getZ(i);
          const k = round ? 1 : 2;
          const n = Math.sin(x * 9 * k + Math.sin(z * 11 * k) * 1.6) * Math.sin(z * 8 * k + x * 5) + 0.6 * Math.sin(x * 23 * k + 2) * Math.sin(z * 19 * k);
          const edge = round ? 1 - Math.min(1, x * x + z * z) : Math.min(1, 6 * Math.min(0.5 - Math.abs(x), 0.5 - Math.abs(z)));
          if (p.getY(i) > 0.4) p.setY(i, p.getY(i) + (round ? 0.7 * edge : 0.55 * edge) + 0.22 * n * (round ? 1 : edge));
          const v = p.getY(i) < 0 ? 0.5 : 0.82 + 0.2 * n;
          col.set([v, v * 0.97, v * 0.9], i * 3);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.computeVertexNormals();
      }
      const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.42 }), list.length);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      list.forEach((f, i) => {
        q.setFromAxisAngle(V(0, 1, 0), f.ry);
        im.setMatrixAt(i, m.compose(f.p, q, f.s));
        im.setColorAt(i, new THREE.Color(f.color));
      });
      im.computeBoundingSphere();
      im.computeBoundingBox();
      im.userData.food = true;
      im.userData.noDecal = true;
      this.group.add(im);
      this.live.add(im);
      this.toRegion.push(im);
      this.shootables.push(im);
      this.foodMeshes.push(im);
    }
  }

  /** A canteen table: its top, its legs, six stools tucked in along its sides, a condiment set, and the leavings of the meals at it. */
  private tables: Table[] = [];
  private canteenTable(x: number, z: number, knocked = -1): void {
    const i = this.tables.length;
    const tag = 'table' + i;
    const top = this.collide(x - 1.2, 0.725, z - 0.45, x + 1.2, 0.775, z + 0.45);
    const r = LP.dice(900 + i * 37);
    this.putRoom('canteen', x, 0, z, 0, (k) => {
      RM.diningTable(k, L17_STOOL, knocked, 40 + i * 7);
      // What's been left at it: trays, their dinners; a mug, a can
      for (let j = 0; j < 3; j++)
        for (const side of [-1, 1]) {
          if (r() < 0.52) continue;
          const tx = -0.8 + j * 0.8 + (r() - 0.5) * 0.1;
          const tz = side * 0.24;
          if (j === 1 && side > 0) continue;
          k.in(tx, 0.774, tz, 0, (side > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.24, 0, () => RM.mealTray(k, [0x8a4a12, 0xe0c890, 0x9ac8e0][j], r() < 0.6));
          const px = x + tx - side * 0.05;
          if (r() < 0.8) this.foodSpecs.push({ round: true, p: V(px, 0.812, z + tz), s: V(0.064, 0.026, 0.064), ry: r() * 6, color: [0xc8862a, 0x8a3416, 0x5a7a2a, 0xd8b878][Math.floor(r() * 4)] });
        }
      k.in(0.04 + r() * 0.1, 0.774, 0.3, 0, r() * 6, 0, () => LP.mugOf(k as unknown as LabKit, [0xe8e2d2, 0x3f7a72, 0xb52a1e][i % 3]));
    }, tag);
    this.tables.push({ at: V(x, 0, z), tag, colliders: [top], gone: false });
  }

  private palletRack(x0: number, z: number, len: number): void {
    const orange = this.sm({ color: 0xd8641c, roughness: 0.55, metalness: 0.3 });
    const blue = this.sm({ color: 0x1a4a9a, roughness: 0.5, metalness: 0.3 });
    const d = 1.0;
    const bays = Math.round(len / 2.6);
    const bw = len / bays;
    for (let i = 0; i <= bays; i++) {
      for (const s of [-1, 1]) {
        this.box(0.08, 3.8, 0.08, x0 + i * bw, 1.9, z + s * d / 2, orange, { solid: false });
        this.box(0.16, 0.01, 0.14, x0 + i * bw, 0.005, z + s * d / 2, orange);
      }
      // The frame's zig-zag bracing between its two uprights
      for (let k = 0; k < 5; k++) {
        const y0 = 0.3 + k * 0.7;
        this.box(0.03, Math.hypot(0.7, d), 0.03, x0 + i * bw, y0 + 0.35, z, orange, { rx: (k % 2 ? 1 : -1) * Math.atan2(d, 0.7) });
      }
      // And the post protector round the front foot
      this.box(0.14, 0.4, 0.14, x0 + i * bw, 0.2, z - d / 2, this.sm({ color: 0xe8c21a, roughness: 0.5 }));
    }
    for (const y of [0.15, 1.45, 2.75]) {
      for (const s of [-1, 1]) this.box(len, 0.12, 0.06, x0 + len / 2, y, z + s * d / 2, blue);
      for (let i = 0; i < bays; i++) {
        const cx = x0 + (i + 0.5) * bw;
        // The pallet: three runners and the deck boards across them
        for (const rz of [-0.4, 0, 0.4]) this.box(1.2, 0.09, 0.1, cx, y + 0.105, z + rz, this.M.wood);
        for (let b = 0; b < 7; b++) this.box(0.13, 0.022, 0.95, cx - 0.54 + b * 0.18, y + 0.161, z, this.sm({ color: 0x8a6a46, roughness: 0.85 }));
        // A location label on the beam
        this.box(0.14, 0.06, 0.004, cx, y, z - d / 2 - 0.033, this.sm({ color: 0xf2e04a, roughness: 0.6 }));
        this.box(0.14, 0.06, 0.004, cx, y, z + d / 2 + 0.033, this.sm({ color: 0xf2e04a, roughness: 0.6 }));
        // What's on it: a stack of boxes, a shrink-wrapped load, a crate, sometimes nothing
        const r = Math.random();
        if (r < 0.4) {
          for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) {
            const bx = cx + (Math.random() - 0.5) * 0.5;
            this.box(0.55, 0.4, 0.45, bx, y + 0.38 + k * 0.4, z + (Math.random() - 0.5) * 0.3, this.M.cardboard, { ry: (Math.random() - 0.5) * 0.2 });
          }
        } else if (r < 0.7) {
          this.box(1.1, 0.9, 0.9, cx, y + 0.63, z, this.sm({ color: 0xd8dcd8, roughness: 0.25, metalness: 0.1 }));
          // The boxes showing through the wrap, the strapping round it
          for (const sg of [-1, 1]) this.box(1.0, 0.8, 0.004, cx, y + 0.63, z + sg * 0.452, this.sm({ color: 0xb8a078, roughness: 0.5 }));
          for (const sx of [-0.3, 0.3]) this.box(0.025, 0.91, 0.91, cx + sx, y + 0.63, z, this.sm({ color: 0x2a4a9a, roughness: 0.5 }));
        } else if (r < 0.9) {
          this.box(1.1, 0.75, 0.85, cx, y + 0.55, z, this.M.wood);
          this.box(1.12, 0.06, 0.87, cx, y + 0.95, z, this.M.darkSteel);
        }
      }
    }
    this.colliders.push({ box: new THREE.Box3(V(x0 - 0.05, 0, z - d / 2 - 0.05), V(x0 + len + 0.05, 3.8, z + d / 2 + 0.05)) });
    const occ = this.box(len, 3.8, d, x0 + len / 2, 1.9, z, new THREE.MeshBasicMaterial({ visible: false }));
    this.occluders.push(occ);
    this.shootables.push(occ);
    occ.userData.surface = 'metal';
    occ.userData.pierce = true;
    this.live.add(occ);
  }

  /** A forklift parked at (x, z), its forks towards `ry`. */
  private forklift(x: number, z: number, ry: number): Omit<Forklift, 'door' | 'doorBox'> {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    this.group.add(g);
    this.live.add(g);
    this.toRegionNamed.push([g, 'stores']);
    /** One part of it, folded to a mesh a finish: a shot's only tried on what of it is in the way. */
    const part = (fn: (k: RM.RoomKit) => void, lamps: GlowLamp[] = []): THREE.Group => {
      const k = RM.roomKit();
      fn(k);
      const out = new THREE.Group();
      mergeStatic(out, [k.build(new THREE.Group(), 0.4)], [], { cell: 1000 });
      weld(out);
      reorder(out);
      bakeGlow(out, lamps);
      return out;
    };
    const lampAt = (x: number, y: number, z: number, hex: number, k: number, r: number): GlowLamp => ({ p: V(x, y, z), c: new THREE.Color(hex).multiplyScalar(k), r });
    g.add(part(RM.forkliftBody, [
      lampAt(0.32, 2.42, 0.6, 0xff8a14, 0.16, 1.2),
      lampAt(0, 1.9, 0.2, 0xffd9a0, 0.16, 1.6),
      ...[-1, 1].flatMap((s) => [lampAt(s * 0.4, 2.15, -0.5, 0xfff0c8, 0.1, 1.4), lampAt(s * 0.4, 0.94, 1.5, 0xff2414, 0.05, 0.6)])
    ]));
    const forks = part(RM.forkliftForks, [-1, 1].map((s) => lampAt(s * 0.4, 2.1, -1.3, 0xfff0c8, 0.3, 2.4)));
    g.add(forks);
    const wheels: THREE.Object3D[] = [];
    const tyres = [part((k) => RM.forkliftWheel(k, 0.3, 0.2)), part((k) => RM.forkliftWheel(k, 0.24, 0.18))];
    for (const [wx, wz, r] of [[-0.51, -0.45, 0.3], [0.51, -0.45, 0.3], [-0.47, 0.75, 0.24], [0.47, 0.75, 0.24]]) {
      const w = r > 0.27 ? tyres[0].clone() : tyres[1].clone();
      tyres[r > 0.27 ? 0 : 1].children.forEach((c, i) => (w.children[i].raycast = c.raycast));
      w.position.set(wx, r, wz);
      g.add(w);
      wheels.push(w);
    }
    g.traverse((o) => {
      this.live.add(o);
      if ((o as THREE.Mesh).isMesh) {
        this.shootables.push(o);
        o.userData.surface = 'metal';
        o.userData.noDecal = true;
      }
    });
    return { group: g, seat: V(0, 1.19, 0.35), half: new THREE.Vector2(0.62, 1.7), centre: V(0, 0, -0.4), wheels, forks };
  }

  /** Crates stacked at (x, z), n of them, a little askew. */
  private crateStack(x: number, z: number, n: number): void {
    for (let k = 0; k < n; k++) {
      const s = 0.95 - k * 0.08;
      const y = k === 0 ? s / 2 : 0.95 * k - k * k * 0.04 + s / 2;
      const ry = (Math.random() - 0.5) * 0.3;
      const cx = x + (Math.random() - 0.5) * 0.1;
      const cz = z + (Math.random() - 0.5) * 0.1;
      this.box(s, s, s, cx, y, cz, this.M.wood, { solid: true, ry, surface: 'wood' });
      this.box(s + 0.012, 0.06, s + 0.012, cx, y + s * 0.3, cz, this.M.darkSteel, { ry });
      // Planked sides (the gaps between the boards), battens up the corners and across, a stencil
      const cg = new THREE.Group();
      cg.position.set(cx, y, cz);
      cg.rotation.y = ry;
      this.group.add(cg);
      const gap = this.sm({ color: 0x3a2a1a, roughness: 0.9 });
      const batten = this.sm({ color: 0x7a5a3a, roughness: 0.8 });
      const put = (bw: number, bh: number, bd: number, px: number, py: number, pz: number, m: THREE.Material): void => {
        const o = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), m);
        o.position.set(px, py, pz);
        cg.add(o);
      };
      for (let j = 1; j < 4; j++) {
        const py = -s / 2 + (s * j) / 4;
        for (const sg of [-1, 1]) {
          put(s + 0.004, 0.008, 0.004, 0, py, sg * (s / 2 + 0.001), gap);
          put(0.004, 0.008, s + 0.004, sg * (s / 2 + 0.001), py, 0, gap);
        }
      }
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) put(0.06, s, 0.06, sx * (s / 2 - 0.02), 0, sz * (s / 2 - 0.02), batten);
      for (const sg of [-1, 1]) {
        put(s + 0.02, 0.06, 0.03, 0, s / 2 - 0.03, sg * (s / 2 + 0.005), batten);
        put(0.03, 0.06, s + 0.02, sg * (s / 2 + 0.005), -s / 2 + 0.03, 0, batten);
      }
      put(s * 0.4, s * 0.16, 0.002, 0, 0.05, -(s / 2 + 0.008), this.sm({ color: 0x1a1a1a, roughness: 0.9 }));
    }
  }

  /** A lamp hung on its cable from the roof at height y: its shade, its bulb, its light. Returns what sways. */
  private hangingLamp(x: number, y: number, z: number): THREE.Object3D {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    this.group.add(g);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.2, 4), this.M.black);
    cable.position.y = -0.6;
    g.add(cable);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.22, 18, 1, true), this.sm({ color: 0x2a3a2a, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }));
    shade.position.y = -1.3;
    g.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), this.sm({ color: 0xffffff, emissive: 0xfff0c8, emissiveIntensity: 2.2 }));
    bulb.position.y = -1.4;
    g.add(bulb);
    g.traverse((o) => this.live.add(o));
    const l = new THREE.PointLight(0xffe8c0, 6, 11, 1.5);
    l.position.set(x, y - 1.55, z);
    this.group.add(l);
    return g;
  }

  /** An armchair whose sitter's feet are at (x, z), facing `yaw` (the seat behind them). */
  private armchair(x: number, z: number, yaw: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    this.group.add(g);
    const p = (w: number, h: number, d: number, px: number, py: number, pz: number): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.M.wood);
      m.material = this.sm({ color: 0x5a3a2a, roughness: 0.85 });
      m.position.set(px, py, pz);
      g.add(m);
    };
    p(0.8, 0.3, 0.78, 0, 0.25, 0.52);
    p(0.8, 0.62, 0.18, 0, 0.71, 0.86);
    for (const s of [-1, 1]) p(0.14, 0.24, 0.78, s * 0.36, 0.52, 0.52);
    const leather = this.sm({ color: 0x5a3a2a, roughness: 0.85 });
    const piping = this.sm({ color: 0x3a2418, roughness: 0.8 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number, rx = 0, rz = 0): void => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(px, py, pz);
      o.rotation.set(rx, 0, rz);
      g.add(o);
    };
    // A plump seat cushion and back cushion, rolled arm tops, piping along the edges
    add(new RoundedBoxGeometry(0.6, 0.13, 0.64, 2, 0.05), leather, 0, 0.46, 0.47);
    add(new RoundedBoxGeometry(0.58, 0.46, 0.13, 2, 0.05), leather, 0, 0.75, 0.74, -0.1);
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.085, 0.085, 0.8, 14), leather, s * 0.36, 0.64, 0.52, Math.PI / 2);
      add(new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14), piping, s * 0.36, 0.64, 0.12, Math.PI / 2);
    }
    add(new THREE.BoxGeometry(0.82, 0.02, 0.02), piping, 0, 0.4, 0.13);
    // Buttoned back, turned legs
    for (let k = 0; k < 6; k++) add(new THREE.SphereGeometry(0.012, 6, 4), piping, -0.2 + (k % 3) * 0.2, 0.68 + Math.floor(k / 3) * 0.18, 0.775);
    for (const sx of [-1, 1]) for (const sz of [0.17, 0.87]) add(new THREE.CylinderGeometry(0.03, 0.02, 0.1, 8), this.sm({ color: 0x3a2414, roughness: 0.5 }), sx * 0.35, 0.05, sz);
    g.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(g);
    this.colliders.push({ box: bb });
    for (const c of g.children) this.shootables.push(c);
  }

  private monitor(x: number, y: number, z: number, ry: number, screen?: THREE.Material, tv = false): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
    // (the stand, the neck and the case as one mesh: it breaks, so it's kept out of the bake)
    // (its screen faces +z: towards whoever sits at it — the neck behind, on the −z side)
    const parts = [
      // The foot, its rim, the neck up the back, the clamp onto the case
      new RoundedBoxGeometry(0.22, 0.016, 0.17, 1, 0.006).translate(0, 0.008, -0.01),
      new THREE.BoxGeometry(0.06, 0.012, 0.05).translate(0, 0.02, -0.04),
      new THREE.BoxGeometry(0.045, 0.24, 0.025).translate(0, 0.13, -0.05),
      new THREE.BoxGeometry(0.1, 0.1, 0.02).translate(0, 0.3, -0.035),
      // The case: bezel, the slimmer back of it, a chin with its buttons
      new RoundedBoxGeometry(0.56, 0.34, 0.025, 1, 0.006).translate(0, 0.32, 0),
      new THREE.BoxGeometry(0.4, 0.22, 0.03).translate(0, 0.32, -0.025),
      new THREE.BoxGeometry(0.56, 0.025, 0.03).translate(0, 0.142, 0.003),
      ...[0, 1, 2].map((k) => new THREE.BoxGeometry(0.012, 0.006, 0.006).translate(0.2 + k * 0.02, 0.138, 0.017))
    ].map((q) => {
      const n = q.index ? q.toNonIndexed() : q;
      for (const a of Object.keys(n.attributes)) if (!['position', 'normal', 'uv'].includes(a)) n.deleteAttribute(a);
      return n;
    });
    const frame = new THREE.Mesh(mergeGeometries(parts, false)!, this.M.plastic);
    frame.userData.surface = 'metal';
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.53, 0.3), screen ?? this.M.screenOff);
    scr.position.set(0, 0.32, 0.017);
    g.add(frame, scr);
    this.shootables.push(frame, scr);
    this.live.add(g);
    this.toRegion.push(g);
    g.updateMatrixWorld(true);
    const c: Computer = { group: g, meshes: [frame, scr], screen: scr, at: scr.getWorldPosition(new THREE.Vector3()), dead: false, tv };
    frame.userData.computer = c;
    scr.userData.computer = c;
    this.computers.push(c);
  }

  /** A screen on the wall (a camera feed, the canteen's telly): shot, it goes to static. */
  private tvScreen(scr: THREE.Mesh): void {
    scr.updateMatrixWorld(true);
    const c: Computer = { group: scr, meshes: [scr], screen: scr, at: scr.getWorldPosition(new THREE.Vector3()), dead: false, tv: true };
    scr.userData.computer = c;
    this.shootables.push(scr);
    this.computers.push(c);
  }

  private phone(x: number, y: number, z: number, ry: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.18), this.M.plastic);
    body.position.y = 0.025;
    body.rotation.x = -0.15;
    const hand = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.15, 4, 8), this.M.black);
    hand.rotation.z = Math.PI / 2;
    hand.position.set(-0.035, 0.07, 0.02);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.005, 0.08), this.M.beige);
    pad.position.set(0.05, 0.055, -0.02);
    const cord = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.004, 4, 12), this.M.black);
    cord.position.set(-0.11, 0.03, 0.05);
    cord.rotation.y = 1.2;
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.005, 0.01), this.sm({ color: 0xff2a1a, emissive: 0xff2a1a, emissiveIntensity: 2 }));
    led.position.set(0.08, 0.058, 0.06);
    g.add(body, hand, pad, cord, led);
    // Its keys and its little display
    for (let r = 0; r < 4; r++)
      for (let c = 0; c < 3; c++) {
        const k = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.006, 0.014), this.M.beige);
        k.position.set(0.028 + c * 0.022, 0.06 - r * 0.0035, -0.045 + r * 0.02);
        k.rotation.x = -0.15;
        g.add(k);
      }
    const disp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 0.025), this.sm({ color: 0x1a2a20, emissive: 0x3a6a4a, emissiveIntensity: 0.4 }));
    disp.position.set(-0.01, 0.06, -0.06);
    disp.rotation.x = -0.15;
    g.add(disp);
  }

  private mug(x: number, y: number, z: number): void {
    const cols = [0xd8d2c4, 0x2a4a7a, 0xa01a14, 0x2a5a3a, 0xe8c040];
    const m = this.sm({ color: cols[Math.floor(Math.random() * cols.length)], roughness: 0.4 });
    this.cyl(0.045, 0.04, 0.1, x, y + 0.05, z, m, { seg: 14 });
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 6, 10, Math.PI), m);
    h.position.set(x + 0.045, y + 0.05, z);
    h.rotation.z = -Math.PI / 2;
    this.group.add(h);
    this.cyl(0.04, 0.04, 0.005, x, y + 0.09, z, this.sm({ color: 0x2a1408, roughness: 0.2 }), { seg: 14 });
  }

  private books(x: number, y: number, z: number, ry: number, n: number): void {
    const cols = [0x7a1a1a, 0x1a3a6a, 0x2a5a2a, 0xa87a2a, 0x3a2a4a, 0x1a1a1a, 0xc8b890];
    let yy = y;
    for (let i = 0; i < n; i++) {
      const w = 0.16 + Math.random() * 0.08;
      const d = 0.22 + Math.random() * 0.06;
      const t = 0.025 + Math.random() * 0.03;
      const bx = x + (Math.random() - 0.5) * 0.02;
      const r2 = ry + (Math.random() - 0.5) * 0.3;
      // The boards top and bottom, the spine, and the pages between, set in a little
      const cover = this.sm({ color: cols[Math.floor(Math.random() * cols.length)], roughness: 0.7 });
      this.box(w, 0.004, d, bx, yy + 0.002, z, cover, { ry: r2 });
      this.box(w, 0.004, d, bx, yy + t - 0.002, z, cover, { ry: r2 });
      const sp = new THREE.Vector3(-w / 2 + 0.002, 0, 0).applyAxisAngle(V(0, 1, 0), r2);
      this.box(0.006, t, d, bx + sp.x, yy + t / 2, z + sp.z, cover, { ry: r2 });
      this.box(w - 0.012, t - 0.008, d - 0.01, bx + 0.003 * Math.cos(r2), yy + t / 2, z - 0.003 * Math.sin(r2), this.sm({ color: 0xeee6d2, roughness: 0.9 }), { ry: r2 });
      yy += t;
    }
  }

  /** A row of books standing on a shelf at y, from x0 along +x (or z with `alongZ`). */
  private bookRow(x0: number, y: number, z: number, len: number, alongZ = false): void {
    const cols = [0x7a1a1a, 0x1a3a6a, 0x2a5a2a, 0xa87a2a, 0x3a2a4a, 0x1a1a1a, 0xc8b890, 0x5a3a2a];
    let a = 0;
    while (a < len - 0.05) {
      const t = 0.025 + Math.random() * 0.035;
      const h = 0.18 + Math.random() * 0.1;
      const m = this.sm({ color: cols[Math.floor(Math.random() * cols.length)], roughness: 0.75 });
      if (alongZ) this.box(0.2, h, t, x0, y + h / 2, z + a + t / 2, m);
      else this.box(t, h, 0.2, x0 + a + t / 2, y + h / 2, z, m);
      a += t + 0.003;
      if (Math.random() < 0.06) a += 0.08;
    }
  }

  private snack(x: number, y: number, z: number): void {
    const r = Math.random();
    if (r < 0.35) {
      // A bag of crisps, crumpled
      const cols = [0xd82a1a, 0x2a6ad8, 0xe8c020, 0x2a9a3a];
      const bag = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), this.sm({ color: cols[Math.floor(Math.random() * 4)], roughness: 0.3, metalness: 0.4 }));
      bag.scale.set(1, 0.35, 1.4);
      bag.position.set(x, y + 0.03, z);
      bag.rotation.y = Math.random() * 6;
      this.group.add(bag);
    } else if (r < 0.65) {
      // A can of something
      const cols = [0xc81a1a, 0x1a1a1a, 0x2a8a3a, 0xd8d8d8];
      this.cyl(0.033, 0.033, 0.12, x, y + 0.06, z, this.sm({ color: cols[Math.floor(Math.random() * 4)], roughness: 0.25, metalness: 0.7 }), { seg: 12 });
    } else {
      // A box of doughnuts, open
      this.box(0.3, 0.06, 0.3, x, y + 0.03, z, this.sm({ color: 0xe8d8b8, roughness: 0.8 }));
      for (let k = 0; k < 4; k++) {
        const d = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.018, 6, 12), this.sm({ color: [0xd87aa8, 0x6a3a1a, 0xe8c890][k % 3], roughness: 0.6 }));
        d.rotation.x = Math.PI / 2;
        d.position.set(x - 0.07 + (k % 2) * 0.14, y + 0.075, z - 0.07 + Math.floor(k / 2) * 0.14);
        this.group.add(d);
      }
    }
  }

  private static paperMats: THREE.MeshStandardMaterial[] = [];
  private paper(x: number, y: number, z: number, ry: number): void {
    if (!Level17Builder.paperMats.length) {
      const docs: [string[], string?][] = [
        [['EXTERMINATOR COLLECTIVE', 'ATOM WARPER — RUN LOG', 'RECEIVER NODE 3'], 'CLASSIFIED'],
        [['INCIDENT REPORT', 'SUBJECT: R. (CALL FLOOR)', 'STATUS: UNACCOUNTED'], 'URGENT'],
        [['MEMO — ALL STAFF', 'EVACUATION OF LAB 3', 'IS CANCELLED']],
        [['K09-A SURVEY', 'FAUNA: HOSTILE', 'DO NOT OPEN THE HOLE'], 'DENIED'],
        [['PAYROLL', 'NO BONUS THIS QUARTER']],
        [['BOSS — SCHEDULE', 'TONIGHT: PRIVATE JET', 'GATE 4 (PRIVATE)'], 'CONFIDENTIAL']
      ];
      for (const [l, s] of docs) Level17Builder.paperMats.push(new THREE.MeshStandardMaterial({ map: paperTex(l, s), roughness: 0.9, side: THREE.DoubleSide }));
    }
    const m = Level17Builder.paperMats[Math.floor(Math.random() * Level17Builder.paperMats.length)];
    this.plane(0.21, 0.297, x, y, z, m, -Math.PI / 2, 0, ry);
    this.paperSpots.push(V(x, y, z));
  }

  /** Papers thrown about the floor round (x, z), radius r. */
  private floorPapers: [number, number][] = [];
  private paperSpots: THREE.Vector3[] = [];
  /** A sheet of the level's paperwork, for the scene's flying paper. */
  static paperMaterial(): THREE.Material {
    return Level17Builder.paperMats[1] ?? new THREE.MeshStandardMaterial({ color: 0xf2efe6, side: THREE.DoubleSide });
  }
  private scatter(x: number, z: number, r: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r;
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      // Each one a sheet's thickness over every sheet it lies across
      const under = this.floorPapers.filter(([qx, qz]) => Math.hypot(qx - px, qz - pz) < 0.34).length;
      this.floorPapers.push([px, pz]);
      this.paper(px, 0.004 + under * 0.0022, pz, Math.random() * 6);
    }
  }

  /**
   * A sign or a board on the wall, drawn to fit its words: `cork` a notice
   * board of pinned notes; `white` a whiteboard in marker; `sign` a printed
   * blue sign; `exit` a green one; `notice` a printed notice with a red head;
   * `menu` the canteen's chalkboard (a line "DISH|PRICE" sets out a price);
   * `hazard` yellow and black. Every line's sized down until it fits.
   */
  private board(x: number, y: number, z: number, ry: number, w: number, h: number, lines: string[], style: boolean | 'cork' | 'white' | 'sign' | 'exit' | 'notice' | 'menu' | 'hazard' = false): void {
    const kind = style === true ? 'cork' : style === false ? 'sign' : style;
    const W = 1024;
    const H = Math.max(160, Math.round((W * h) / w));
    const seed = lines.join('').split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    let rs = seed;
    const rnd = (): number => ((rs = (rs * 1664525 + 1013904223) >>> 0) / 4294967296);
    const fit = (g: CanvasRenderingContext2D, text: string, size: number, maxW: number, font = 'Arial', weight = 'bold'): number => {
      let s = size;
      g.font = `${weight} ${s}px ${font}`;
      while (s > 10 && g.measureText(text).width > maxW) {
        s -= 2;
        g.font = `${weight} ${s}px ${font}`;
      }
      return s;
    };
    const t = canvas(W, H, (g) => {
      g.textBaseline = 'middle';
      if (kind === 'cork') {
        g.fillStyle = '#a8804a';
        g.fillRect(0, 0, W, H);
        grain(g, W, H, 9000, 0.3);
        g.strokeStyle = '#5a3a1a';
        g.lineWidth = 18;
        g.strokeRect(0, 0, W, H);
        // The heading on a card pinned at the top, then the rest each on a note of its own, scattered
        const notes = ['#f8f0a0', '#f8c0c0', '#c0e0f8', '#ffffff', '#d8f8c0'];
        lines.forEach((l, i) => {
          g.save();
          const nw = i === 0 ? W * 0.62 : W * (0.36 + rnd() * 0.1);
          const nh = i === 0 ? H * 0.22 : H * 0.2;
          const nx = i === 0 ? W * 0.19 : 40 + ((i - 1) % 2) * W * 0.48 + rnd() * 40;
          const ny = i === 0 ? 30 : 60 + H * 0.24 + Math.floor((i - 1) / 2) * H * 0.3 + rnd() * 20;
          g.translate(nx + nw / 2, ny + nh / 2);
          g.rotate((rnd() - 0.5) * 0.12);
          g.fillStyle = 'rgba(0,0,0,0.25)';
          g.fillRect(-nw / 2 + 6, -nh / 2 + 8, nw, nh);
          g.fillStyle = i === 0 ? '#ffffff' : notes[i % notes.length];
          g.fillRect(-nw / 2, -nh / 2, nw, nh);
          g.fillStyle = '#1a1a2a';
          g.textAlign = 'center';
          fit(g, l, nh * 0.42, nw - 30, 'Arial', i === 0 ? 'bold' : 'normal');
          g.fillText(l, 0, 0);
          g.fillStyle = '#c01a1a';
          g.beginPath();
          g.arc(0, -nh / 2 + 10, 9, 0, Math.PI * 2);
          g.fill();
          g.restore();
        });
        // A few more notes with nothing legible on them
        for (let i = 0; i < 4; i++) {
          g.save();
          g.translate(W * (0.08 + rnd() * 0.8), H * (0.55 + rnd() * 0.35));
          g.rotate((rnd() - 0.5) * 0.3);
          g.fillStyle = notes[(i + 2) % notes.length];
          g.fillRect(-50, -40, 100, 80);
          g.fillStyle = 'rgba(30,30,40,0.5)';
          for (let k = 0; k < 4; k++) g.fillRect(-38, -24 + k * 14, 40 + rnd() * 30, 3);
          g.restore();
        }
      } else if (kind === 'white') {
        g.fillStyle = '#f6f7f4';
        g.fillRect(0, 0, W, H);
        // Old marker ghosted into it, wiped off
        g.fillStyle = 'rgba(120,130,150,0.07)';
        for (let i = 0; i < 14; i++) g.fillRect(rnd() * W, rnd() * H, 80 + rnd() * 260, 8 + rnd() * 18);
        g.strokeStyle = '#9aa0a8';
        g.lineWidth = 22;
        g.strokeRect(0, 0, W, H);
        const ink = ['#1a3a9a', '#141414', '#b81a1a', '#1a7a3a'];
        const lh = (H - 80) / Math.max(3, lines.length + 1);
        lines.forEach((l, i) => {
          g.fillStyle = ink[i % ink.length];
          g.textAlign = 'left';
          fit(g, l, Math.min(lh * 0.7, 64), W * 0.64, 'Comic Sans MS, Marker Felt, Arial', 'bold');
          g.save();
          g.translate(50, 60 + lh * (i + 0.5));
          g.rotate((rnd() - 0.5) * 0.03);
          g.fillText(l, 0, 0);
          g.restore();
          if (i === 0) {
            g.fillRect(50, 60 + lh * 0.95, Math.min(W * 0.6, g.measureText(l).width), 5);
          }
        });
        // In the space at its right: a sketch that's to do with what's written (a circled thing and arrows, or a tally)
        g.strokeStyle = '#b81a1a';
        g.lineWidth = 6;
        const cx = W * 0.84;
        const cy = H * 0.45;
        if (seed % 2) {
          g.beginPath();
          g.ellipse(cx, cy, W * 0.09, H * 0.16, 0.2, 0, Math.PI * 2);
          g.stroke();
          g.beginPath();
          g.moveTo(cx - W * 0.13, cy + H * 0.32);
          g.lineTo(cx - W * 0.06, cy + H * 0.14);
          g.lineTo(cx - W * 0.09, cy + H * 0.16);
          g.stroke();
          g.fillStyle = '#b81a1a';
          g.textAlign = 'center';
          fit(g, '!!', H * 0.2, W * 0.1);
          g.fillText('!!', cx, cy);
        } else {
          g.strokeStyle = '#141414';
          for (let k = 0; k < 7; k++) {
            g.beginPath();
            g.moveTo(cx - 70 + k * 18, cy - 50);
            g.lineTo(cx - 70 + k * 18 + (k === 4 ? -90 : 0), cy + 50);
            g.stroke();
          }
        }
        // The tray along its foot, a marker in it
        g.fillStyle = '#8a9098';
        g.fillRect(0, H - 22, W, 22);
        g.fillStyle = '#1a3a9a';
        g.fillRect(W * 0.7, H - 34, 90, 14);
      } else if (kind === 'menu') {
        // The canteen's chalkboard: a dark board in a wooden frame, chalk writing, prices along the right
        g.fillStyle = '#1c2420';
        g.fillRect(0, 0, W, H);
        g.fillStyle = 'rgba(255,255,255,0.035)';
        for (let i = 0; i < 40; i++) g.fillRect(rnd() * W, rnd() * H, 60 + rnd() * 200, 6 + rnd() * 20);
        g.strokeStyle = '#6a4424';
        g.lineWidth = 26;
        g.strokeRect(0, 0, W, H);
        const lh = (H - 60) / (lines.length + 0.4);
        lines.forEach((l, i) => {
          const [dish, price] = l.split('|');
          const yy = 34 + lh * (i + 0.7);
          if (i === 0) {
            g.fillStyle = '#f4d86a';
            g.textAlign = 'center';
            fit(g, dish, lh * 0.8, W * 0.5, 'Georgia, serif', 'bold italic');
            g.fillText(dish, W / 2, yy);
            g.fillRect(W / 2 - 150, yy + lh * 0.38, 300, 3);
            return;
          }
          g.fillStyle = '#eceae2';
          g.textAlign = 'left';
          fit(g, dish, lh * 0.6, W * 0.6, 'Georgia, serif', 'bold');
          g.fillText(dish, 60, yy);
          const dw = g.measureText(dish).width;
          if (price) {
            g.textAlign = 'right';
            g.fillStyle = '#9ad8f4';
            g.fillText('£' + price, W - 60, yy);
            const pw = g.measureText('£' + price).width;
            g.fillStyle = 'rgba(236,234,226,0.5)';
            for (let xx = 60 + dw + 20; xx < W - 60 - pw - 20; xx += 16) g.fillRect(xx, yy + lh * 0.15, 5, 5);
          }
        });
        // A doodle of a steaming cup in the corner
        g.strokeStyle = '#eceae2';
        g.lineWidth = 4;
        g.strokeRect(60, 30, 44, 34);
        g.beginPath();
        g.arc(107, 47, 10, -Math.PI / 2, Math.PI / 2);
        g.stroke();
      } else {
        // Printed signs
        const pal: Record<string, { bg: string; fg: string; band?: string }> = {
          sign: { bg: '#163a7a', fg: '#ffffff' },
          exit: { bg: '#127a3a', fg: '#ffffff' },
          notice: { bg: '#f4f2ea', fg: '#1a1a1a', band: '#b81a1a' },
          hazard: { bg: '#f2c81a', fg: '#141414' }
        };
        const c = pal[kind] ?? pal.sign;
        g.fillStyle = c.bg;
        g.fillRect(0, 0, W, H);
        grain(g, W, H, 600, 0.04);
        let top = 0;
        let bot = H;
        if (kind === 'hazard') {
          // Black and yellow stripes along the top and bottom
          const sh = H * 0.16;
          for (const yy of [0, H - sh]) {
            g.save();
            g.beginPath();
            g.rect(0, yy, W, sh);
            g.clip();
            g.fillStyle = '#141414';
            for (let xx = -sh; xx < W + sh; xx += 70) {
              g.beginPath();
              g.moveTo(xx, yy + sh);
              g.lineTo(xx + 35, yy + sh);
              g.lineTo(xx + 35 + sh, yy);
              g.lineTo(xx + sh, yy);
              g.fill();
            }
            g.restore();
          }
          top = sh;
          bot = H - sh;
        }
        if (c.band) {
          g.fillStyle = c.band;
          g.fillRect(0, 0, W, H * 0.3);
        } else if (kind !== 'hazard') {
          g.strokeStyle = c.fg;
          g.lineWidth = 8;
          g.strokeRect(18, 18, W - 36, H - 36);
        }
        const n = lines.length;
        lines.forEach((l, i) => {
          g.textAlign = 'center';
          if (c.band && i === 0) {
            g.fillStyle = '#ffffff';
            fit(g, l, H * 0.2, W - 80);
            g.fillText(l, W / 2, H * 0.15);
            return;
          }
          g.fillStyle = c.fg;
          const y0 = c.band ? H * 0.3 : top;
          const k = c.band ? n - 1 : n;
          const j = c.band ? i - 1 : i;
          const lh = (bot - y0) / k;
          fit(g, l, Math.min(lh * (i === 0 ? 0.62 : 0.48), 150), W - 90);
          g.fillText(l, W / 2, y0 + lh * (j + 0.5));
        });
      }
    });
    const frame = this.box(w + 0.06, h + 0.06, 0.03, x, y, z, kind === 'menu' ? this.M.wood : this.M.steel, { ry });
    void frame;
    const face = this.plane(w, h, x, y, z, this.sm({ map: t, roughness: kind === 'white' ? 0.25 : 0.6 }), 0, ry);
    face.translateZ(0.017);
  }

  private filingCabinet(x: number, z: number, ry: number, open = -1): void {
    this.box(0.46, 1.32, 0.62, x, 0.66, z, this.M.beige, { solid: true, ry, surface: 'metal' });
    const at = (lx: number, ly: number, lz: number): THREE.Vector3 => new THREE.Vector3(lx, ly, lz).applyAxisAngle(V(0, 1, 0), ry).add(V(x, 0, z));
    const trimM = this.sm({ color: 0xbcb29a, roughness: 0.6 });
    // A kick plinth, a lip round the top, a lock at the top corner
    let q = at(0, 0.04, -0.3);
    this.box(0.44, 0.08, 0.02, q.x, q.y, q.z, this.M.darkSteel, { ry });
    q = at(0, 1.33, 0);
    this.box(0.47, 0.02, 0.63, q.x, q.y, q.z, trimM, { ry });
    q = at(0.17, 1.27, -0.322);
    this.cyl(0.012, 0.012, 0.01, q.x, q.y, q.z, this.M.steel, { seg: 10, rx: Math.PI / 2 });
    for (let k = 0; k < 4; k++) {
      const out = k === open ? 0.32 : 0;
      const fy = 0.18 + k * 0.32;
      // The drawer front: a pressed panel, its handle in a recess, the label holder above it
      q = at(0, fy, -0.32 - out);
      this.box(0.42, 0.29, 0.02, q.x, q.y, q.z, this.M.beige, { ry });
      q = at(0, fy, -0.332 - out);
      this.box(0.36, 0.23, 0.004, q.x, q.y, q.z, trimM, { ry });
      q = at(0, fy + 0.02, -0.338 - out);
      this.box(0.16, 0.04, 0.006, q.x, q.y, q.z, this.M.darkSteel, { ry });
      q = at(0, fy + 0.02, -0.348 - out);
      this.box(0.12, 0.02, 0.03, q.x, q.y, q.z, this.M.steel, { ry });
      q = at(0, fy + 0.09, -0.336 - out);
      this.box(0.09, 0.035, 0.004, q.x, q.y, q.z, this.M.steel, { ry });
      q = at(0, fy + 0.09, -0.339 - out);
      this.box(0.075, 0.024, 0.002, q.x, q.y, q.z, this.sm({ color: 0xf2efe4, roughness: 0.9 }), { ry });
      if (k === open) {
        q = at(0, 0.2 + k * 0.32, -0.16 - out);
        this.box(0.4, 0.24, 0.3, q.x, q.y, q.z, this.M.cardboard, { ry });
        for (let j = 0; j < 6; j++) {
          q = at(0, 0.27 + k * 0.32, -0.06 - j * 0.04 - out);
          this.box(0.36, 0.22, 0.004, q.x, q.y, q.z, this.sm({ color: [0xd8c890, 0x9ab8d8, 0xd89a9a][j % 3], roughness: 0.9 }), { ry, rx: 0.1 });
          // The tab sticking up off each hanging file
          q = at(-0.12 + (j % 3) * 0.12, 0.395 + k * 0.32, -0.06 - j * 0.04 - out);
          this.box(0.06, 0.025, 0.003, q.x, q.y, q.z, this.sm({ color: 0xf2efe4, roughness: 0.9 }), { ry, rx: 0.1 });
        }
      }
    }
  }

  /** A run of steel shelving from (x0, z) along +x (or +z), stacked with boxes and binders. */
  private shelving(x0: number, z0: number, len: number, alongZ: boolean, h = 2.1): void {
    const d = 0.5;
    const cx = alongZ ? x0 : x0 + len / 2;
    const cz = alongZ ? z0 + len / 2 : z0;
    const w = alongZ ? d : len;
    const dd = alongZ ? len : d;
    // Uprights and shelves
    for (const a of [0, len]) {
      for (const s of [-1, 1]) {
        if (alongZ) this.box(0.04, h, 0.04, x0 + (s * d) / 2, h / 2, z0 + a, this.M.darkSteel);
        else this.box(0.04, h, 0.04, x0 + a, h / 2, z0 + (s * d) / 2, this.M.darkSteel);
      }
    }
    // Cross-bracing at each end and down the back, and a foot plate under every upright
    for (const a of [0, len]) {
      const ex = alongZ ? x0 : x0 + a;
      const ez = alongZ ? z0 + a : z0;
      for (const sgn of [-1, 1]) {
        const brace = this.box(0.02, Math.hypot(h * 0.5, d) , 0.02, ex, h * 0.25 + (sgn > 0 ? h * 0.5 : 0), ez, this.M.darkSteel, { rx: alongZ ? 0 : Math.atan2(d, h * 0.5) * sgn, rz: alongZ ? Math.atan2(d, h * 0.5) * sgn : 0 });
        void brace;
        if (alongZ) this.box(0.1, 0.01, 0.1, x0 + (sgn * d) / 2, 0.005, ez, this.M.darkSteel);
        else this.box(0.1, 0.01, 0.1, ex, 0.005, z0 + (sgn * d) / 2, this.M.darkSteel);
      }
    }
    for (let k = 0; k < 5; k++) {
      const y = 0.1 + k * (h - 0.15) / 4;
      this.box(w, 0.025, dd, cx, y, cz, this.M.steel);
      // The shelf's folded lip front and back
      for (const sgn of [-1, 1]) {
        if (alongZ) this.box(0.012, 0.05, len, x0 + sgn * (d / 2 - 0.006), y - 0.012, cz, this.M.steel);
        else this.box(len, 0.05, 0.012, cx, y - 0.012, z0 + sgn * (d / 2 - 0.006), this.M.steel);
      }
      // What's on it: archive boxes, binders, loose files
      let a = 0.05;
      while (a < len - 0.2 && k < 4) {
        const r = Math.random();
        if (r < 0.5) {
          const bw = 0.32;
          const bh = 0.25;
          if (alongZ) this.box(0.38, bh, bw, x0, y + bh / 2 + 0.015, z0 + a + bw / 2, this.M.cardboard);
          else this.box(bw, bh, 0.38, x0 + a + bw / 2, y + bh / 2 + 0.015, z0, this.M.cardboard);
          // Its lid's edge, the hand-hole and a written label on both faces
          const lid = this.sm({ color: 0x8a6438, roughness: 0.9 });
          const lbl = this.sm({ color: 0xf2efe4, roughness: 0.9 });
          const hole = this.M.black;
          if (alongZ) {
            this.box(0.392, 0.04, bw + 0.012, x0, y + bh - 0.005, z0 + a + bw / 2, lid);
            for (const sg of [-1, 1]) {
              this.box(0.004, 0.03, 0.09, x0 + sg * 0.191, y + bh - 0.06, z0 + a + bw / 2, hole);
              this.box(0.004, 0.06, 0.12, x0 + sg * 0.191, y + 0.1, z0 + a + bw / 2, lbl);
            }
          } else {
            this.box(bw + 0.012, 0.04, 0.392, x0 + a + bw / 2, y + bh - 0.005, z0, lid);
            for (const sg of [-1, 1]) {
              this.box(0.09, 0.03, 0.004, x0 + a + bw / 2, y + bh - 0.06, z0 + sg * 0.191, hole);
              this.box(0.12, 0.06, 0.004, x0 + a + bw / 2, y + 0.1, z0 + sg * 0.191, lbl);
            }
          }
          a += bw + 0.03;
        } else if (r < 0.85) {
          const n = 3 + Math.floor(Math.random() * 6);
          for (let j = 0; j < n; j++) {
            const m = this.sm({ color: [0x1a3a7a, 0x7a1a1a, 0x2a2a2a, 0x3a6a3a][j % 4], roughness: 0.6 });
            if (alongZ) this.box(0.28, 0.3, 0.05, x0, y + 0.165, z0 + a + j * 0.055, m);
            else this.box(0.05, 0.3, 0.28, x0 + a + j * 0.055, y + 0.165, z0, m);
            // The spine's label and its finger ring, both sides (the shelves are seen from either)
            const lb = this.sm({ color: 0xf2efe4, roughness: 0.9 });
            for (const sg of [-1, 1]) {
              if (alongZ) {
                this.box(0.004, 0.08, 0.035, x0 + sg * 0.141, y + 0.22, z0 + a + j * 0.055, lb);
                this.box(0.004, 0.02, 0.02, x0 + sg * 0.141, y + 0.1, z0 + a + j * 0.055, this.M.black);
              } else {
                this.box(0.035, 0.08, 0.004, x0 + a + j * 0.055, y + 0.22, z0 + sg * 0.141, lb);
                this.box(0.02, 0.02, 0.004, x0 + a + j * 0.055, y + 0.1, z0 + sg * 0.141, this.M.black);
              }
            }
            if (j === 0) this.paperSpots.push(alongZ ? V(x0, y + 0.2, z0 + a) : V(x0 + a, y + 0.2, z0));
          }
          a += n * 0.055 + 0.05;
        } else a += 0.2;
      }
    }
    if (alongZ) this.colliders.push({ box: new THREE.Box3(V(x0 - d / 2, 0, z0), V(x0 + d / 2, h, z0 + len)) });
    else this.colliders.push({ box: new THREE.Box3(V(x0, 0, z0 - d / 2), V(x0 + len, h, z0 + d / 2)) });
    const occ = this.box(w, h, dd, cx, h / 2, cz, new THREE.MeshBasicMaterial({ visible: false }));
    this.occluders.push(occ);
    this.shootables.push(occ);
    occ.userData.surface = 'metal';
    occ.userData.pierce = true;
    this.live.add(occ);
  }

  /**
   * The B-7 rooms brought up to the rest: what a security office, a service
   * corridor, a boiler room, a pipe run and a records archive have in them
   * when people work there — kept clear of the doors, the vents, where the
   * kicked doors land and where the guards are at their tasks.
   */
  private dressRooms(): void {
    const M = this.M;
    const red = this.sm({ color: 0xb01a14, roughness: 0.45 });
    const steelGrey = this.sm({ color: 0x5a6068, roughness: 0.5, metalness: 0.5 });
    const ventGrille = (x: number, y: number, z: number, w = 0.6, d = 0.6): void => {
      this.box(w, 0.02, d, x, y - 0.012, z, M.trim);
      for (let k = 1; k < 6; k++) this.box(w - 0.06, 0.012, 0.012, x, y - 0.026, z - d / 2 + (k * d) / 6, M.darkSteel);
    };
    const sprinkler = (x: number, y: number, z: number): void => {
      this.cyl(0.012, 0.012, 0.08, x, y - 0.04, z, M.steel, { seg: 6 });
      this.cyl(0.035, 0.035, 0.008, x, y - 0.085, z, M.copper, { seg: 8 });
    };
    const clock = (x: number, y: number, z: number, ry: number): void => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = ry;
      this.group.add(g);
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.04, 24), M.black);
      rim.rotation.x = Math.PI / 2;
      const face = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.045, 24), M.beige);
      face.rotation.x = Math.PI / 2;
      const hh = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.08, 0.005), M.black);
      hh.position.set(0.02, 0.03, 0.026);
      hh.rotation.z = -0.6;
      const mh = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.12, 0.005), M.black);
      mh.position.set(-0.03, 0.04, 0.027);
      mh.rotation.z = 0.7;
      g.add(rim, face, hh, mh);
    };
    const extinguisher = (x: number, z: number, wallRy: number): void => {
      this.cyl(0.08, 0.08, 0.5, x, 0.55, z, red, { seg: 14 });
      this.cyl(0.03, 0.05, 0.08, x, 0.84, z, M.black, { seg: 10 });
      const hose = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 12, Math.PI * 1.2), M.black);
      hose.position.set(x, 0.75, z);
      hose.rotation.set(0, wallRy, 1.2);
      this.group.add(hose);
      this.box(0.12, 0.04, 0.04, x, 0.32, z, M.darkSteel, { ry: wallRy });
    };
    const bin = (x: number, z: number, full = true): void => {
      this.cyl(0.17, 0.14, 0.42, x, 0.21, z, M.darkSteel, { seg: 14 });
      if (full) for (let k = 0; k < 4; k++) this.box(0.14, 0.1, 0.12, x + (Math.random() - 0.5) * 0.12, 0.44 + k * 0.03, z + (Math.random() - 0.5) * 0.12, M.beige, { ry: Math.random() * 3, rx: Math.random() });
    };

    // ============ R1, the security office (x 10..17, z -8..-1)
    // The key cabinet and the clock on the north wall, either side of the vent
    this.box(0.5, 0.62, 0.08, 13.55, 1.55, -7.86, M.beige);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) this.box(0.012, 0.05, 0.012, 13.35 + c * 0.08, 1.75 - r * 0.13, -7.8, [M.yellow, M.steel, M.red][(r + c) % 3]);
    clock(14.15, 2.2, -7.88, 0);
    // A rifle rack on the west wall, two in it, one gone
    this.box(0.12, 1.3, 0.9, 10.17, 1.05, -5.8, M.darkSteel);
    for (const z of [-6.1, -5.8]) {
      this.box(0.05, 0.9, 0.07, 10.26, 1.0, z, M.black, { rx: 0.05 });
      this.box(0.06, 0.12, 0.05, 10.27, 0.6, z + 0.04, M.wood);
    }
    this.box(0.14, 0.04, 0.9, 10.2, 0.4, -5.8, M.darkSteel);
    // The coffee station on the east wall: a table, the machine, mugs, a carton
    this.box(0.5, 0.05, 0.9, 16.62, 0.76, -2.0, M.deskTop, { solid: true });
    this.box(0.46, 0.72, 0.86, 16.62, 0.37, -2.0, M.darkSteel);
    this.box(0.3, 0.38, 0.28, 16.7, 0.98, -2.25, M.black);
    this.box(0.16, 0.02, 0.12, 16.62, 0.79, -2.25, M.steel);
    this.mug(16.6, 0.785, -1.75);
    this.mug(16.72, 0.785, -1.62);
    this.box(0.07, 0.18, 0.07, 16.7, 0.87, -1.88, M.beige);
    // A TV on the east wall with a feed on it, the coat stand and the bin by the south wall
    this.box(0.06, 0.48, 0.8, 16.86, 1.95, -6.2, M.black);
    this.box(0.01, 0.42, 0.74, 16.83, 1.95, -6.2, this.sm({ color: 0x0a1414, emissive: 0x4a8a6a, emissiveIntensity: 0.55, roughness: 0.2 }));
    this.cyl(0.02, 0.02, 1.7, 15.2, 0.85, -1.45, M.darkSteel, { seg: 6 });
    this.cyl(0.22, 0.22, 0.03, 15.2, 0.015, -1.45, M.darkSteel, { seg: 12 });
    this.box(0.42, 0.75, 0.16, 15.2, 1.32, -1.45, this.sm({ color: 0x1a1e26, roughness: 0.9 }), { ry: 0.3 });
    bin(14.25, -1.4);
    extinguisher(16.82, -7.0, -Math.PI / 2);
    this.board(16.88, 2.42, -4.4, -Math.PI / 2, 0.5, 0.26, ['FIRE EXIT'], 'exit');
    for (const [x, z] of [[12, -3], [15, -6]]) ventGrille(x, 2.6, z);
    for (const [x, z] of [[11.4, -5], [14.6, -2.5], [16, -6.6]]) sprinkler(x, 2.6, z);
    // Cables off the console across to the wall, taped down
    this.box(0.04, 0.01, 1.2, 12.9, 0.005, -6.4, M.black);
    this.box(0.08, 0.003, 0.3, 12.9, 0.011, -6.2, M.yellow);

    // ============ H1, the service corridor (x 17..19, z -14..-2)
    this.box(0.1, 0.62, 0.46, 18.86, 1.5, -10.2, steelGrey);
    this.box(0.02, 0.5, 0.36, 18.81, 1.5, -10.2, M.darkSteel);
    for (const z of [-10.35, -10.2, -10.05]) this.cyl(0.018, 0.018, 0.98, 18.86, 2.3, z, M.darkSteel, { seg: 6 });
    extinguisher(18.82, -8.6, -Math.PI / 2);
    this.board(18.0, 2.42, -13.88, 0, 0.5, 0.18, ['EXIT'], 'exit');
    this.board(17.12, 1.6, -10.4, Math.PI / 2, 0.7, 0.45, ['AUTHORISED', 'PERSONNEL ONLY'], 'hazard');
    for (let k = 0; k < 4; k++) {
      this.box(0.46, 0.05, 0.44, 18.55, 0.46 + k * 0.08, -9.55, M.fabric);
      this.box(0.46, 0.4, 0.05, 18.55, 0.7 + k * 0.08, -9.33, M.fabric);
    }
    for (const s of [-1, 1]) for (const t of [-1, 1]) this.box(0.025, 0.46, 0.025, 18.55 + s * 0.2, 0.23, -9.55 + t * 0.2, M.darkSteel);
    this.cyl(0.2, 0.17, 0.32, 17.32, 0.16, -7.4, M.yellow, { seg: 12 });
    this.cyl(0.012, 0.012, 1.2, 17.3, 0.7, -7.3, M.wood, { seg: 5, rz: 0.15 });
    this.box(0.9, 0.04, 0.04, 18.0, 2.5, -5.0, M.darkSteel);
    sprinkler(18, 2.6, -11);
    sprinkler(18, 2.6, -5);

    // ============ R3, the boiler room (x 24..34, z -26..-14)
    // The tool board and its tools, the ladder up against the wall
    this.box(1.6, 1.0, 0.03, 27.7, 1.55, -25.87, M.wood);
    for (let k = 0; k < 7; k++) {
      const x = 27.05 + k * 0.21;
      if (k % 2) this.box(0.03, 0.26 + Math.random() * 0.12, 0.02, x, 1.55, -25.84, M.darkSteel);
      else this.box(0.1, 0.03, 0.02, x, 1.62, -25.84, red);
      this.box(0.03, 0.18, 0.02, x + 0.05, 1.28, -25.84, M.steel);
    }
    {
      const g = new THREE.Group();
      g.position.set(30.0, 0, -25.25);
      g.rotation.x = -0.2;
      this.group.add(g);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.0, 0.04), M.steel);
        rail.position.set(s * 0.22, 1.5, 0);
        g.add(rail);
      }
      for (let k = 0; k < 9; k++) {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.03, 0.03), M.steel);
        rung.position.set(0, 0.25 + k * 0.32, 0);
        g.add(rung);
      }
    }
    // Pressure tanks along the west wall, gas bottles chained up beside them
    for (const z of [-21.4, -20.7]) {
      this.cyl(0.26, 0.26, 1.2, 24.42, 0.7, z, this.sm({ color: 0x2a5a8a, roughness: 0.4, metalness: 0.4 }), { seg: 18, solid: true });
      this.cyl(0.26, 0.26, 0.05, 24.42, 1.33, z, M.darkSteel, { seg: 18 });
      this.cyl(0.03, 0.03, 0.2, 24.42, 1.42, z, M.copper, { seg: 8 });
      this.box(0.06, 0.1, 0.5, 24.42, 0.05, z, M.darkSteel);
    }
    for (let k = 0; k < 3; k++) this.cyl(0.11, 0.11, 1.3, 24.3, 0.65, -19.4 + k * 0.28, [M.green, M.yellow, M.green][k], { seg: 10 });
    this.box(0.04, 0.04, 0.9, 24.25, 1.05, -19.1, M.darkSteel);
    // The yellow-and-black ring painted round each boiler, the floor drains
    for (const [bx, bz, r] of [[28.2, -18.3, 1.3], [31.6, -23.3, 1.2]] as [number, number, number][]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r + 0.12, r + 0.3, 48, 1), this.sm({ map: hazardTex(), roughness: 0.8 }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(bx, 0.004, bz);
      this.group.add(ring);
    }
    for (const [x, z] of [[26.4, -22.6], [30.4, -16.4], [33.0, -22.0]]) this.box(0.4, 0.006, 0.4, x, 0.003, z, M.darkSteel);
    // The electrical panel over the red box, its conduit up the wall; a chain hoist hung off the roof
    this.box(0.7, 0.9, 0.16, 30.55, 1.7, -14.2, steelGrey);
    this.box(0.62, 0.82, 0.02, 30.55, 1.7, -14.29, M.darkSteel);
    this.box(0.2, 0.12, 0.02, 30.4, 1.95, -14.3, M.yellow);
    for (const x of [30.35, 30.55, 30.75]) this.cyl(0.02, 0.02, 2.05, x, 3.2, -14.2, M.darkSteel, { seg: 6 });
    this.cyl(0.015, 0.015, 1.6, 29.6, 3.4, -21.2, M.darkSteel, { seg: 5 });
    {
      const hook = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 6, 12, Math.PI * 1.5), M.steel);
      hook.position.set(29.6, 2.52, -21.2);
      this.group.add(hook);
      this.box(0.14, 0.18, 0.1, 29.6, 2.7, -21.2, M.yellow);
    }
    // Buckets and a mop by the bench; the warning signs
    this.cyl(0.15, 0.13, 0.3, 27.4, 0.15, -14.5, M.yellow, { seg: 12 });
    this.cyl(0.15, 0.13, 0.3, 27.75, 0.15, -14.55, M.red, { seg: 12 });
    this.board(28.2, 2.45, -25.88, 0, 0.9, 0.4, ['DANGER', 'HIGH PRESSURE STEAM'], 'hazard');
    this.board(33.88, 1.6, -19.0, -Math.PI / 2, 0.7, 0.35, ['HOT SURFACES'], 'hazard');
    this.board(24.12, 1.9, -23.0, Math.PI / 2, 0.8, 0.5, ['BOILER LOG', 'CHECK HOURLY', 'NIGHT: ???'], 'notice');

    // ============ H2, the pipe corridor (x 34..35.6, z -26..-3)
    for (const z of [-20.5, -12.5, -6.0]) {
      this.box(0.1, 0.32, 0.26, 34.15, 1.5, z, steelGrey);
      this.cyl(0.018, 0.018, 0.85, 34.15, 2.0, z, M.darkSteel, { seg: 6 });
    }
    this.cyl(0.02, 0.02, 22, 34.13, 2.3, -14.5, M.darkSteel, { seg: 6, rx: Math.PI / 2 });
    for (const z of [-24, -16, -9]) {
      this.box(0.22, 0.09, 0.12, 34.16, 2.15, z, M.black);
      this.box(0.08, 0.05, 0.02, 34.22, 2.15, z, this.sm({ color: 0xffffff, emissive: 0xfff4d0, emissiveIntensity: 1.2 }));
    }
    this.box(0.42, 0.2, 0.22, 35.3, 0.1, -11.2, red);
    this.box(0.3, 0.02, 0.06, 35.3, 0.22, -11.2, M.darkSteel);
    this.board(35.48, 1.5, -15.0, -Math.PI / 2, 0.6, 0.3, ['MIND YOUR HEAD'], 'hazard');

    // ============ R4, the records archive (x 25..36, z -3..7)
    // The reading desk at the west end, its lamp and its microfiche reader
    this.box(0.7, 0.05, 1.2, 25.5, 0.75, 3.15, M.wood, { solid: true });
    for (const [dx, dz] of [[-0.3, -0.55], [0.3, -0.55], [-0.3, 0.55], [0.3, 0.55]]) this.box(0.04, 0.72, 0.04, 25.5 + dx, 0.36, 3.15 + dz, M.darkSteel);
    this.box(0.42, 0.36, 0.36, 25.42, 0.96, 2.85, M.beige);
    this.box(0.02, 0.24, 0.3, 25.64, 1.0, 2.85, this.sm({ color: 0x101810, emissive: 0x6aa86a, emissiveIntensity: 0.4 }));
    this.cyl(0.06, 0.08, 0.02, 25.4, 0.785, 3.55, M.darkSteel, { seg: 10 });
    this.cyl(0.01, 0.01, 0.4, 25.42, 0.97, 3.5, M.darkSteel, { seg: 5, rz: 0.3 });
    this.cyl(0.05, 0.09, 0.12, 25.55, 1.18, 3.45, M.green, { seg: 12 });
    this.chair(26.1, 3.15, Math.PI / 2);
    for (let k = 0; k < 4; k++) this.paper(25.5 + (Math.random() - 0.5) * 0.4, 0.778 + k * 0.002, 3.3 + (Math.random() - 0.5) * 0.4, Math.random() * 6);
    // The rolling ladder at a shelf, archive boxes stacked on the floor, a trolley of files
    {
      const g = new THREE.Group();
      g.position.set(33.7, 0, -0.12);
      this.group.add(g);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.2, 0.04), M.steel);
        rail.position.set(s * 0.24, 1.1, 0.25);
        rail.rotation.x = -0.3;
        g.add(rail);
      }
      for (let k = 0; k < 6; k++) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.03, 0.14), M.steel);
        st.position.set(0, 0.3 + k * 0.33, 0.45 - k * 0.1);
        g.add(st);
      }
      for (const s of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 10), M.black);
        w.rotation.z = Math.PI / 2;
        w.position.set(s * 0.24, 0.04, 0.5);
        g.add(w);
      }
    }
    for (const [x, z, n] of [[35.55, 6.55, 3], [25.45, -2.55, 4], [28.3, 6.62, 2]] as [number, number, number][])
      for (let k = 0; k < n; k++) this.box(0.4, 0.28, 0.32, x + (Math.random() - 0.5) * 0.05, 0.14 + k * 0.285, z, M.cardboard, { ry: (Math.random() - 0.5) * 0.2 });
    this.box(0.9, 0.04, 0.5, 32.0, 0.7, 5.9, M.steel);
    this.box(0.9, 0.04, 0.5, 32.0, 0.3, 5.9, M.steel);
    for (const s of [-1, 1]) for (const t of [-1, 1]) this.box(0.03, 0.7, 0.03, 32.0 + s * 0.42, 0.35, 5.9 + t * 0.22, M.darkSteel);
    for (let k = 0; k < 6; k++) this.box(0.05, 0.3, 0.26, 31.65 + k * 0.12, 0.87, 5.9, [M.red, M.beige, M.green][k % 3]);
    // A label at the end of every run of shelving, a clock, the overflowing bin
    for (const z of [-0.6, 1.9, 4.4]) {
      this.box(0.01, 0.12, 0.22, 26.58, 1.5, z, M.beige);
      this.box(0.01, 0.12, 0.22, 35.22, 1.5, z, M.beige);
    }
    clock(25.12, 2.2, 0.6, Math.PI / 2);
    bin(25.35, 6.6);
    for (const [x, z] of [[28, 0.6], [33, 3.2]]) sprinkler(x, 2.8, z);
  }

  private plantPot(x: number, z: number): void {
    const g = pottedPlant('tall', (c) => this.sm({ color: c, roughness: 0.75 }));
    g.position.set(x, 0, z);
    g.rotation.y = x * 1.7 + z;
    g.scale.setScalar(1.15);
    this.group.add(g);
  }

  private camera(x: number, y: number, z: number, ry: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.2), this.M.beige);
    arm.position.z = -0.1;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.24), this.M.beige);
    body.position.set(0, -0.06, -0.24);
    body.rotation.x = 0.4;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12), this.M.black);
    lens.rotation.x = Math.PI / 2 + 0.4;
    lens.position.set(0, -0.11, -0.35);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 4), this.sm({ color: 0xff2a1a, emissive: 0xff2a1a, emissiveIntensity: 3 }));
    led.position.set(0.035, -0.04, -0.33);
    g.add(arm, body, lens, led);
    // The wall plate and its screws, a sun hood over the front, the cable along the arm, a joint
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.015), this.M.beige);
    plate.position.z = -0.005;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.012, 0.18), this.M.beige);
    hood.position.set(0, -0.004, -0.27);
    hood.rotation.x = 0.4;
    const joint = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), this.M.darkSteel);
    joint.position.set(0, -0.01, -0.19);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 5), this.M.black);
    cable.rotation.x = Math.PI / 2;
    cable.position.set(0.028, -0.01, -0.1);
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.004, 12), this.sm({ color: 0x1a2a3a, roughness: 0.05, metalness: 0.6 }));
    glass.rotation.x = Math.PI / 2 + 0.4;
    glass.position.set(0, -0.114, -0.358);
    g.add(plate, hood, joint, cable, glass);
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 6), this.M.steel);
      sc.rotation.x = Math.PI / 2;
      sc.position.set(sx * 0.045, sy * 0.045, -0.014);
      g.add(sc);
    }
  }

  /** A sliding door in a wall along Z at x (or X at z): it opens by sliding along the wall. */
  /**
   * Behind the lounge: a bare concrete lobby, and in its far wall the tower's
   * own doors, a pair of steel leaves under a red lamp, a button beside them.
   * Past them there's only the shaft's haze, the yard's floor going off into
   * it, a lift hung on its wires: the same as he walks out into at the start
   * of the next level.
   */
  private liftLobby(): Level17Data['tower'] {
    const M = this.M;
    const H = 3.4;
    const X = 21.6;
    const Z = -4.6;
    const DW = 0.95;
    const DH = 2.6;
    this.room(19.1, Z, 23.0, 0, H, M.concrete);
    this.wallZ(19.1, Z - 0.1, 0.05, H, [], M.wallDark);
    this.wallZ(23.0, Z - 0.1, 0.05, H, [], M.wallDark);
    // (the lounge's ceiling is lower: made up over its door)
    this.span(19.0, 2.7, -0.1, 23.1, H, 0.1, M.wallDark);
    this.wallX(Z, 19.0, 23.1, H, [[X - DW, X + DW, 0, DH]], M.wallDark, 0.5);
    // the doors' frame, striped along the floor in front, a drip rail over
    for (const s of [-1, 1]) this.box(0.12, DH + 0.12, 0.56, X + s * (DW + 0.045), (DH + 0.12) / 2, Z, M.darkSteel);
    this.box(DW * 2 + 0.24, 0.12, 0.58, X, DH + 0.045, Z, M.darkSteel);
    for (let i = 0; i < 9; i++) this.box(0.13, 0.006, 0.3, X - DW + 0.12 + i * 0.21, 0.004, Z + 0.45, i % 2 ? M.black : M.yellow);
    const wired = this.sm({ color: 0x35463f, roughness: 0.2, metalness: 0.4 });
    const leaves: THREE.Object3D[] = [];
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(X + (s * DW) / 2, 0, Z);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(DW, DH, 0.1), M.steel);
      leaf.position.y = DH / 2;
      leaf.userData.surface = 'metal';
      const pane = new THREE.Mesh(new THREE.BoxGeometry(DW * 0.45, 0.6, 0.11), wired);
      pane.position.y = DH / 2 + 0.5;
      g.add(leaf, pane);
      for (const y of [0.35, 1.05]) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(DW - 0.1, 0.07, 0.13), M.darkSteel);
        rib.position.y = y;
        g.add(rib);
      }
      g.userData.home = g.position.clone();
      g.userData.dir = s;
      this.group.add(g);
      g.traverse((o) => this.live.add(o));
      this.shootables.push(leaf);
      this.occluders.push(leaf);
      leaves.push(g);
    }
    const collider: Collider = { box: new THREE.Box3(V(X - DW, 0, Z - 0.1), V(X + DW, DH, Z + 0.1)) };
    this.colliders.push(collider);
    const lamp = this.sm({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 1.8 });
    this.live.add(this.box(0.26, 0.12, 0.2, X, DH + 0.36, Z + 0.36, lamp));
    // the button, on its plate
    const bx = X - DW - 0.4;
    this.box(0.2, 0.32, 0.06, bx, 1.24, Z + 0.28, M.yellow);
    const buttonMat = this.sm({ color: 0x0a4a14, roughness: 0.4, emissive: 0x2aff55, emissiveIntensity: 0.6 });
    this.live.add(this.cyl(0.055, 0.055, 0.05, bx, 1.27, Z + 0.33, buttonMat, { seg: 18, rx: Math.PI / 2 }));
    this.board(19.55, 1.75, Z + 0.27, 0, 0.62, 0.5, ['TOWER', 'LIFTS ↑'], 'exit');
    this.board(19.22, 1.7, -2.4, Math.PI / 2, 0.9, 0.45, ['DANGER', 'MOVING LIFTS'], 'hazard');
    // pipes along one wall, a hard hat's row of hooks and a bench along the other
    for (const [y, m] of [[2.95, M.pipe], [2.72, M.rust]] as const) this.cyl(0.06, 0.06, 4.4, 22.82, y, -2.3, m, { seg: 10, rx: Math.PI / 2 });
    this.box(0.36, 0.05, 1.7, 22.68, 0.46, -2.2, M.wood, { solid: true });
    for (const z of [-2.85, -1.55]) this.box(0.3, 0.44, 0.05, 22.68, 0.22, z, M.darkSteel);
    this.box(0.04, 0.07, 1.7, 22.88, 1.62, -2.2, M.wood);
    for (let i = 0; i < 4; i++) {
      const z = -2.85 + i * 0.44;
      this.box(0.09, 0.02, 0.02, 22.84, 1.6, z, M.steel);
      if (i === 2) continue;
      const hat = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), i === 1 ? M.beige : M.yellow);
      hat.position.set(22.78, 1.5, z);
      hat.rotation.z = Math.PI / 2 - 0.25;
      this.group.add(hat);
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.014, 18), i === 1 ? M.beige : M.yellow);
      brim.position.copy(hat.position);
      brim.rotation.z = Math.PI / 2 - 0.25;
      this.group.add(brim);
    }
    this.light(21.05, H, -2.1, 5.5, 8, false, 0xdfe8ff);
    // ---- Past the doors: the yard at the foot of the shaft. A picture of the real one (Level 18's, from where he
    // stands to open these), hung a couple of metres in, the threshold's floor running up to it and dark all round
    const dark = new THREE.MeshBasicMaterial({ color: 0x0b0c0d, fog: false, side: THREE.BackSide });
    const air = new THREE.Mesh(new THREE.BoxGeometry(5.7, 7, 2.2), dark);
    air.position.set(22.0, 3.45, Z - 1.36);
    this.group.add(air);
    this.live.add(air);
    const map = new THREE.TextureLoader().load('img/lift-yard.jpg');
    map.colorSpace = THREE.SRGBColorSpace;
    const yard = this.plane(YARD_VIEW.x * 2, YARD_VIEW.top, X, YARD_VIEW.top / 2, Z - YARD_VIEW.in, new THREE.MeshBasicMaterial({ map, fog: false, toneMapped: false }), 0, 0);
    this.live.add(yard);
    this.live.add(this.box(DW * 2 + 3, 0.04, YARD_VIEW.in - 0.25, X, -0.022, Z - 0.25 - (YARD_VIEW.in - 0.25) / 2, new THREE.MeshBasicMaterial({ color: 0x191a1a, fog: false, toneMapped: false })));
    return { leaves, lamp, button: V(bx, 1.27, Z + 0.33), buttonMat, at: V(X, 0, Z), collider };
  }

  private door(alongZ: boolean, c: number, a0: number, a1: number, label: string, h = 2.2): Door {
    const w = a1 - a0;
    const slab = new THREE.Group();
    const mid = (a0 + a1) / 2;
    if (alongZ) slab.position.set(c, 0, mid);
    else slab.position.set(mid, 0, c);
    this.group.add(slab);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.06 : w, h, alongZ ? w : 0.06), this.M.steel);
    leaf.position.y = h / 2;
    leaf.userData.surface = 'metal';
    slab.add(leaf);
    const win = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.07 : 0.24, 0.5, alongZ ? 0.24 : 0.07), this.sm({ color: 0x1a2a30, roughness: 0.1, metalness: 0.5 }));
    win.position.y = 1.5;
    slab.add(win);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.1 : 0.03, 0.3, alongZ ? 0.03 : 0.1), this.M.darkSteel);
    if (alongZ) handle.position.set(0, 1.05, w / 2 - 0.12);
    else handle.position.set(w / 2 - 0.12, 1.05, 0);
    slab.add(handle);
    this.live.add(slab);
    leaf.traverse((o) => this.live.add(o));
    win.traverse((o) => this.live.add(o));
    handle.traverse((o) => this.live.add(o));
    this.shootables.push(leaf);
    this.occluders.push(leaf);
    const box = alongZ ? new THREE.Box3(V(c - 0.08, 0, a0), V(c + 0.08, h, a1)) : new THREE.Box3(V(a0, 0, c - 0.08), V(a1, h, c + 0.08));
    const collider: Collider = { box };
    this.colliders.push(collider);
    // The room's number over it, both sides
    const t = canvas(256, 96, (g) => {
      g.fillStyle = '#16181c';
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#e8e8e0';
      g.font = 'bold 56px Arial';
      g.textAlign = 'center';
      g.fillText(label, 128, 68);
    });
    const sm = this.sm({ map: t, roughness: 0.5 });
    for (const s of [-1, 1]) {
      const sign = this.plane(0.5, 0.19, 0, h + 0.2, 0, sm, 0, 0);
      if (alongZ) sign.position.set(c + s * 0.11, h + 0.2, mid);
      else sign.position.set(mid, h + 0.2, c + s * 0.11);
      sign.rotation.y = alongZ ? (s > 0 ? Math.PI / 2 : -Math.PI / 2) : s > 0 ? 0 : Math.PI;
    }
    const at = alongZ ? V(c, 0, mid) : V(mid, 0, c);
    return {
      slab,
      collider,
      at,
      open: (k: number) => {
        const off = (w - 0.1) * k;
        if (alongZ) slab.position.z = mid - off;
        else slab.position.x = mid - off;
        collider.disabled = k > 0.6;
      }
    };
  }

  /**
   * A door in a wall along Z at x = c that's kicked in from the +x side: it
   * comes off its hinges and goes down flat on the floor of the room at −x.
   */
  /**
   * A door in a wall along Z at x = c (`axis` 'z') or along X at z = c ('x'),
   * from a0 to a1, kicked in from the side `fall` points away from: it goes
   * down flat towards +`fall` along the wall's normal.
   */
  private kickDoor(axis: 'x' | 'z', c: number, a0: number, a1: number, label: string, fall: 1 | -1, room = -1, h = 2.2): KickDoor {
    const w = a1 - a0;
    const mid = (a0 + a1) / 2;
    const pivot = new THREE.Group();
    // Built as if in a wall along Z falling to -x, then turned into place
    const holder = new THREE.Group();
    if (axis === 'z') holder.position.set(c, 0, mid);
    else holder.position.set(mid, 0, c);
    holder.rotation.y = axis === 'z' ? (fall < 0 ? 0 : Math.PI) : fall < 0 ? -Math.PI / 2 : Math.PI / 2;
    this.group.add(holder);
    pivot.position.set(-0.03, 0, 0);
    holder.add(pivot);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, w), this.M.steel);
    leaf.position.set(0.03, h / 2, 0);
    leaf.userData.surface = 'metal';
    pivot.add(leaf);
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.24), this.sm({ color: 0x1a2a30, roughness: 0.1, metalness: 0.5 }));
    win.position.set(0.03, 1.5, 0);
    pivot.add(win);
    for (const s of [-1, 1]) {
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.14), this.M.darkSteel);
      handle.position.set(0.03 + s * 0.05, 1.05, w / 2 - 0.12);
      pivot.add(handle);
    }
    // A kick plate along its foot
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.25, w - 0.04), this.M.darkSteel);
    plate.position.set(0.03, 0.15, 0);
    pivot.add(plate);
    holder.traverse((o) => this.live.add(o));
    this.shootables.push(leaf);
    this.occluders.push(leaf);
    const collider: Collider = { box: axis === 'z' ? new THREE.Box3(V(c - 0.08, 0, a0), V(c + 0.08, h, a1)) : new THREE.Box3(V(a0, 0, c - 0.08), V(a1, h, c + 0.08)) };
    this.colliders.push(collider);
    const t = canvas(256, 96, (g) => {
      g.fillStyle = '#16181c';
      g.fillRect(0, 0, 256, 96);
      g.fillStyle = '#e8e8e0';
      g.font = 'bold 50px Arial';
      g.textAlign = 'center';
      g.fillText(label, 128, 66);
    });
    const sm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 });
    for (const s of [-1, 1]) {
      if (axis === 'z') this.plane(0.62, 0.22, c + s * 0.11, h + 0.2, mid, sm, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2);
      else this.plane(0.62, 0.22, mid, h + 0.2, c + s * 0.11, sm, 0, s > 0 ? 0 : Math.PI);
    }
    const n = axis === 'z' ? V(-fall, 0, 0) : V(0, 0, -fall);
    // How far into the room it can fly and still land flat: up to three metres, short of whatever's in the way
    let reach = -1;
    const findReach = (): number => {
      // (along its width and at two heights: a wall, a table, a desk in the way all count)
      const dir = n.clone().negate();
      const side = axis === 'z' ? V(0, 0, 1) : V(1, 0, 0);
      const hp = new THREE.Vector3();
      let best = 9;
      for (const y of [0.45, 0.75, 1.0])
        for (const off of [-w * 0.38, 0, w * 0.38]) {
          const o = (axis === 'z' ? V(c, y, mid) : V(mid, y, c)).addScaledVector(side, off);
          const ray = new THREE.Ray(o.clone().addScaledVector(dir, 0.15), dir);
          for (const col of this.colliders) {
            if (col === collider || col.disabled || col.box.max.y < 0.3) continue;
            if (ray.intersectBox(col.box, hp)) best = Math.min(best, hp.distanceTo(o));
          }
        }
      return THREE.MathUtils.clamp(best - h - 0.45, 0, 3.0);
    };
    return {
      pivot,
      collider,
      at: axis === 'z' ? V(c, 0, mid) : V(mid, 0, c),
      n,
      kind: 'door',
      room,
      get reach(): number {
        if (reach < 0) reach = findReach();
        return reach;
      },
      fall(k: number) {
        // Off the hinges and flung: through the air into the room, going over as it goes, slapping down flat
        // with a bounce as far in as there's room for (a door with no room behind it just goes over)
        if (reach < 0) reach = findReach();
        const f = Math.min(1, k / 0.8);
        const out = 1 - Math.pow(1 - f, 2.2);
        const e = k < 0.8 ? Math.pow(f, 1.6) : 1 - Math.sin(((k - 0.8) / 0.2) * Math.PI) * 0.05;
        pivot.position.x = -0.03 - Math.min(1, k * 4) * 0.3 - reach * out;
        pivot.position.y = Math.sin(f * Math.PI) * 0.45 * Math.min(1, reach / 1.5) + Math.min(1, k * 4) * 0.02;
        pivot.rotation.z = (Math.PI / 2 - 0.035) * e;
        collider.disabled = k > 0.06;
      }
    };
  }

  /**
   * A vent's grille in its opening (centre cx, cy, cz; a wall along Z if
   * `alongZ`), kicked out along `dir`: it flies, tumbling, and lands flat at `land`.
   */
  private kickGrille(cx: number, cy: number, cz: number, w: number, h: number, alongZ: boolean, dir: THREE.Vector3, land: THREE.Vector3, room = -1): KickDoor {
    const g = this.grille(cx, cy, cz, w, h, alongZ);
    g.traverse((o) => this.live.add(o));
    const half = 0.05;
    const collider: Collider = {
      box: alongZ ? new THREE.Box3(V(cx - half, cy - h / 2, cz - w / 2), V(cx + half, cy + h / 2, cz + w / 2)) : new THREE.Box3(V(cx - w / 2, cy - h / 2, cz - half), V(cx + w / 2, cy + h / 2, cz + half))
    };
    this.colliders.push(collider);
    const q0 = g.quaternion.clone();
    // Flat on the floor: turned about the wall's own axis, face up
    const q1 = new THREE.Quaternion().setFromAxisAngle(alongZ ? V(0, 0, 1) : V(1, 0, 0), alongZ ? -Math.sign(dir.x) * Math.PI / 2 : Math.sign(dir.z) * Math.PI / 2).multiply(q0);
    const from = V(cx, cy, cz);
    const spin = new THREE.Quaternion();
    return {
      pivot: g,
      collider,
      at: from.clone().setY(0),
      n: dir.clone().negate(),
      kind: 'grille',
      room,
      reach: 0,
      fall: (k: number) => {
        const e = Math.min(1, k);
        g.position.lerpVectors(from, land, e);
        g.position.y += Math.sin(e * Math.PI) * 0.35 * (1 - e * 0.4);
        // A turn and a half in the air, settling flat
        spin.setFromAxisAngle(V(0, 1, 0), (1 - e) * 2.2);
        g.quaternion.slerpQuaternions(q0, q1, Math.min(1, e * 1.15)).premultiply(spin);
        collider.disabled = k > 0.05;
      }
    };
  }

  /** A crawl duct: walls, floor and roof of sheet steel, `h` inside, from box corner to corner. */
  private duct(x0: number, y0: number, z0: number, x1: number, z1: number, h = 1.18, open: ('x0' | 'x1' | 'z0' | 'z1')[] = [], floorHole?: [number, number, number, number]): void {
    const t = 0.05;
    const y1 = y0 + h;
    const m = this.M.duct;
    // Floor (round a hole, if any)
    if (!floorHole) this.span(x0, y0 - t, z0, x1, y0, z1, m, false);
    else {
      const [hx0, hz0, hx1, hz1] = floorHole;
      if (hx0 > x0) this.span(x0, y0 - t, z0, hx0, y0, z1, m, false);
      if (hx1 < x1) this.span(hx1, y0 - t, z0, x1, y0, z1, m, false);
      if (hz0 > z0) this.span(hx0, y0 - t, z0, hx1, y0, hz0, m, false);
      if (hz1 < z1) this.span(hx0, y0 - t, hz1, hx1, y0, z1, m, false);
    }
    this.span(x0, y1, z0, x1, y1 + t, z1, m, false);
    if (!open.includes('x0')) this.span(x0 - t, y0, z0, x0, y1, z1, m, false);
    if (!open.includes('x1')) this.span(x1, y0, z0, x1 + t, y1, z1, m, false);
    if (!open.includes('z0')) this.span(x0, y0, z0 - t, x1, y1, z0, m, false);
    if (!open.includes('z1')) this.span(x0, y0, z1, x1, y1, z1 + t, m, false);
    // A rib round the inside at every joint (a thin frame, not a plate: you see down the run)
    const alongX = x1 - x0 > z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0;
    const w = alongX ? z1 - z0 : x1 - x0;
    const r = 0.03;
    for (let a = 0.8; a < len; a += 0.9) {
      const u = (alongX ? x0 : z0) + a;
      const mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
      const lo = alongX ? z0 : x0;
      const ribs: [number, number, number, number][] = [
        // [across-size, height, across-centre, y-centre]
        [w, r, mid, y0 + r / 2],
        [w, r, mid, y1 - r / 2],
        [r, h, lo + r / 2, y0 + h / 2],
        [r, h, lo + w - r / 2, y0 + h / 2]
      ];
      for (const [sw, sh, sc, sy] of ribs) {
        if (alongX) this.box(0.04, sh, sw, u, sy, sc, this.M.darkSteel);
        else this.box(sw, sh, 0.04, sc, sy, u, this.M.darkSteel);
      }
    }
  }

  /** A grille: slats across an opening (`fallen`: lying on the floor in front of it, its screws out). */
  private grille(cx: number, cy: number, cz: number, w: number, h: number, alongZ: boolean, ry = 0, fallen = false): THREE.Group {
    const g = new THREE.Group();
    g.position.set(cx, cy, cz);
    g.rotation.set(fallen ? -Math.PI / 2 : 0, ry, 0);
    this.group.add(g);
    const fr = (fw: number, fh: number, x: number, y: number): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.03 : fw, fh, alongZ ? fw : 0.03), this.M.steel);
      if (alongZ) m.position.set(0, y, x);
      else m.position.set(x, y, 0);
      g.add(m);
    };
    fr(w, 0.04, 0, h / 2);
    fr(w, 0.04, 0, -h / 2);
    fr(0.04, h, -w / 2, 0);
    fr(0.04, h, w / 2, 0);
    for (let y = -h / 2 + 0.08; y < h / 2 - 0.04; y += 0.08) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(alongZ ? 0.04 : w - 0.04, 0.012, alongZ ? w - 0.04 : 0.04), this.M.darkSteel);
      s.position.y = y;
      s.rotation[alongZ ? 'z' : 'x'] = 0.5;
      g.add(s);
    }
    return g;
  }

  private boiler(x: number, z: number, r: number, h: number): void {
    const before = this.group.children.length;
    const body = this.cyl(r, r, h, x, h / 2, z, this.M.rust, { seg: 28, solid: true });
    body.userData.surface = 'metal';
    const collider = this.colliders[this.colliders.length - 1];
    this.cyl(r * 1.02, r * 1.02, 0.06, x, h * 0.3, z, this.M.darkSteel, { seg: 28 });
    this.cyl(r * 1.02, r * 1.02, 0.06, x, h * 0.75, z, this.M.darkSteel, { seg: 28 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), this.M.rust);
    dome.scale.y = 0.35;
    dome.position.set(x, h, z);
    this.group.add(dome);
    // A gauge, a valve wheel, the pipe up out of it
    const gauge = this.cyl(0.09, 0.09, 0.04, x, h * 0.55, z - r - 0.02, this.M.darkSteel, { rx: Math.PI / 2 });
    void gauge;
    const face = this.plane(0.15, 0.15, x, h * 0.55, z - r - 0.045, this.sm({ map: canvas(64, 64, (g) => {
      g.fillStyle = '#f0ece0';
      g.beginPath();
      g.arc(32, 32, 30, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#1a1a1a';
      g.lineWidth = 2;
      for (let k = 0; k < 9; k++) {
        const a = Math.PI * 0.75 + (k / 8) * Math.PI * 1.5;
        g.beginPath();
        g.moveTo(32 + Math.cos(a) * 22, 32 + Math.sin(a) * 22);
        g.lineTo(32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28);
        g.stroke();
      }
      g.strokeStyle = '#c01a1a';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(32, 32);
      g.lineTo(52, 18);
      g.stroke();
    }), roughness: 0.4 }), 0, Math.PI);
    void face;
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.025, 8, 20), this.M.red);
    wheel.position.set(x + r * 0.7, h * 0.4, z - r * 0.72);
    wheel.rotation.y = Math.PI / 4;
    this.group.add(wheel);
    this.cyl(0.12, 0.12, 4.2 - h, x, h + (4.2 - h) / 2, z, this.M.pipe);
    // Rivets round both bands, a bolted manway, its legs on the plinth, a maker's plate, the drain cock
    for (const by of [h * 0.3, h * 0.75])
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const rv = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 4), this.M.darkSteel);
        rv.position.set(x + Math.cos(a) * (r * 1.02 + 0.004), by, z + Math.sin(a) * (r * 1.02 + 0.004));
        this.group.add(rv);
      }
    const hatch = this.cyl(0.22, 0.22, 0.06, x + r * 0.71, h * 0.55, z + r * 0.71, this.M.darkSteel, { seg: 18, rx: Math.PI / 2 });
    hatch.rotation.set(0, Math.PI / 4, 0);
    hatch.rotateX(Math.PI / 2);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.03, 6), this.M.steel);
      bolt.position.set(Math.cos(a) * 0.18, 0.03, Math.sin(a) * 0.18);
      hatch.add(bolt);
    }
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k / 4) * Math.PI * 2;
      this.box(0.12, 0.2, 0.12, x + Math.cos(a) * r * 0.75, 0.1, z + Math.sin(a) * r * 0.75, this.M.darkSteel);
    }
    this.box(r * 2.3, 0.06, r * 2.3, x, 0.03, z, this.sm({ color: 0x5a5a56, roughness: 0.9 }));
    this.box(0.22, 0.14, 0.01, x - r * 0.72, h * 0.62, z - r * 0.72, this.sm({ color: 0xb8a060, roughness: 0.4, metalness: 0.7 }), { ry: Math.PI / 4 });
    this.cyl(0.03, 0.03, 0.18, x, 0.35, z - r - 0.08, this.M.steel, { rx: Math.PI / 2 });
    // Everything just made, into a group of its own: out of the bake, culled with the room
    const g = new THREE.Group();
    this.group.add(g);
    for (const o of this.group.children.slice(before)) if (o !== g) g.add(o);
    this.live.add(g);
    this.toRegion.push(g);
    const b: Boiler = { group: g, body, at: V(x, 0, z), r, h, collider, hits: 0, blown: false };
    body.userData.boiler = b;
    this.boilers.push(b);
  }

  private pipeRun(a: THREE.Vector3, b: THREE.Vector3, r: number, m = this.M.pipe): void {
    const d = b.clone().sub(a);
    const len = d.length();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), m);
    mesh.position.copy(a).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    this.group.add(mesh);
    // Brackets along it
    for (let s = 0.6; s < len; s += 1.4) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.01, 0.012, 6, 12), this.M.darkSteel);
      ring.position.copy(a).addScaledVector(d, s);
      ring.quaternion.copy(mesh.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), Math.PI / 2));
      this.group.add(ring);
    }
  }

  private serverRack(x: number, z: number, ry: number): void {
    this.box(0.62, 2.0, 1.0, x, 1.0, z, this.M.black, { solid: true, ry, surface: 'metal' });
    const f = new THREE.Vector3(0, 0, -0.51).applyAxisAngle(V(0, 1, 0), ry);
    for (let k = 0; k < 14; k++) {
      const u = this.box(0.56, 0.09, 0.01, x + f.x, 0.2 + k * 0.12, z + f.z, this.M.darkSteel, { ry });
      void u;
      for (let j = 0; j < 4; j++) {
        if (Math.random() < 0.5) continue;
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.005), this.sm({ color: 0x000000, emissive: [0x2aff5a, 0x2a9aff, 0xffaa2a][j % 3], emissiveIntensity: 2.5 }));
        const side = new THREE.Vector3(-0.22 + j * 0.03, 0, 0).applyAxisAngle(V(0, 1, 0), ry);
        led.position.set(x + f.x * 1.02 + side.x, 0.2 + k * 0.12, z + f.z * 1.02 + side.z);
        led.rotation.y = ry;
        this.group.add(led);
      }
    }
  }

  /**
   * The lab made a lab: the power that feeds the receiver along the south
   * wall (a capacitor bank, the main cabinet, two racks) and the fat cables
   * from it across the floor and up to the pad's posts; the emitter hoop
   * hung over the pad on its own cables from the ceiling tray; hazard
   * stripes round the pad; a fume hood, shelves of reagents and glassware,
   * gas bottles, the signs.
   */
  private labKit(): void {
    const M = this.M;
    const rubber = this.sm({ color: 0x101113, roughness: 0.6 });
    const yellow = this.sm({ color: 0xe0b418, roughness: 0.5 });
    const cable = (pts: [number, number, number][], r: number, m: THREE.Material = rubber): void => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => V(x, y, z)));
      const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(12, Math.round(curve.getLength() * 7)), r, 7, false), m);
      this.group.add(mesh);
    };
    const post = (k: number): [number, number] => {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      return [Math.cos(a) * 1.35, Math.sin(a) * 1.35];
    };
    // ---- The capacitor bank: three tall cans, hazard-banded, copper terminals, a charge lamp each
    for (const [i, x] of [-2.75, -2.1, -1.45].entries()) {
      this.cyl(0.28, 0.28, 1.9, x, 0.95, 5.45, M.darkSteel, { seg: 20, solid: true });
      for (const y of [0.35, 1.55]) this.cyl(0.285, 0.285, 0.12, x, y, 5.45, yellow, { seg: 20 });
      this.cyl(0.12, 0.12, 0.1, x - 0.1, 1.95, 5.45, M.copper, { seg: 10 });
      this.cyl(0.05, 0.05, 0.14, x + 0.12, 1.96, 5.45, M.copper, { seg: 8 });
      this.box(0.08, 0.08, 0.02, x, 1.2, 5.16, this.sm({ color: 0x001a08, emissive: i === 1 ? 0xffaa20 : 0x2aff6a, emissiveIntensity: 2 }));
    }
    this.box(1.95, 0.08, 0.7, -2.1, 0.04, 5.45, M.black);
    // ---- The main power cabinet: meters, a bank of lamps, the big isolator
    this.box(1.5, 2.2, 0.6, 0.55, 1.1, 5.6, M.steel, { solid: true, surface: 'metal' });
    this.box(1.42, 2.1, 0.02, 0.55, 1.12, 5.29, M.darkSteel);
    for (let k = 0; k < 3; k++) {
      this.cyl(0.11, 0.11, 0.03, 0.1 + k * 0.45, 1.75, 5.27, M.beige, { seg: 16, rx: Math.PI / 2 });
      this.box(0.01, 0.08, 0.005, 0.1 + k * 0.45, 1.76, 5.25, M.red, { rz: 0.4 - k * 0.5 });
    }
    for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) this.box(0.04, 0.04, 0.02, 0.0 + c * 0.2, 1.35 - r * 0.12, 5.27, this.sm({ color: 0x000000, emissive: [0x2aff6a, 0xff2a1a, 0xffaa20, 0x2a9aff][(r * 2 + c) % 4], emissiveIntensity: 1.8 }));
    this.box(0.12, 0.5, 0.08, 1.05, 0.8, 5.24, M.red);
    this.box(0.3, 0.08, 0.1, 1.05, 1.05, 5.2, M.darkSteel);
    // ---- Two racks of electronics, their lamps
    for (const x of [2.35, 3.05]) {
      this.box(0.62, 2.0, 0.85, x, 1.0, 5.5, M.black, { solid: true, surface: 'metal' });
      for (let r = 0; r < 9; r++) {
        this.box(0.56, 0.16, 0.02, x, 0.25 + r * 0.19, 5.07, M.darkSteel);
        this.box(0.03, 0.02, 0.01, x - 0.2, 0.25 + r * 0.19, 5.055, this.sm({ color: 0x000000, emissive: r % 3 ? 0x2aff6a : 0x2a9aff, emissiveIntensity: 2 }));
        this.box(0.03, 0.02, 0.01, x - 0.14, 0.25 + r * 0.19, 5.055, this.sm({ color: 0x000000, emissive: r % 4 ? 0xffaa20 : 0x2aff6a, emissiveIntensity: 2 }));
      }
    }
    // ---- The cables: out of the bank, the cabinet and the racks, across the floor, round the pad to its posts
    const [p0x, p0z] = post(0); // (+, +)
    const [p1x, p1z] = post(1); // (-, +)
    const [p2x, p2z] = post(2); // (-, -)
    const [p3x, p3z] = post(3); // (+, -)
    const fl = 0.05;
    cable([[-2.75, 0.3, 5.15], [-2.7, fl, 4.6], [-2.2, fl, 3.4], [-1.6, fl, 2.2], [p1x - 0.1, fl, p1z + 0.15], [p1x, 0.25, p1z + 0.06]], 0.05);
    cable([[-2.1, 0.3, 5.15], [-1.9, fl, 4.4], [-1.3, fl, 3.0], [p1x + 0.15, fl, p1z + 0.3], [p1x + 0.05, 0.22, p1z + 0.07]], 0.045);
    cable([[-1.45, 0.3, 5.15], [-1.2, fl, 4.0], [-2.0, fl, 1.2], [-1.75, fl, 0.0], [-1.6, fl, -0.9], [p2x - 0.15, fl, p2z - 0.1], [p2x - 0.06, 0.22, p2z]], 0.045);
    cable([[0.2, 0.25, 5.28], [0.3, fl, 4.5], [0.6, fl, 2.6], [p0x - 0.2, fl, p0z + 0.35], [p0x - 0.06, 0.24, p0z + 0.05]], 0.055);
    cable([[0.6, 0.25, 5.28], [1.0, fl, 4.3], [1.9, fl, 2.4], [1.85, fl, 1.0], [1.75, fl, -0.2], [p3x + 0.25, fl, p3z + 0.05], [p3x + 0.06, 0.24, p3z]], 0.05);
    cable([[2.35, 0.2, 5.06], [2.2, fl, 4.4], [1.4, fl, 2.6], [p0x + 0.15, fl, p0z + 0.3], [p0x + 0.05, 0.2, p0z + 0.06]], 0.03, this.sm({ color: 0x1a3a8a, roughness: 0.5 }));
    cable([[3.05, 0.2, 5.06], [3.0, fl, 3.8], [2.4, fl, 2.0], [2.1, fl, 0.4], [p0x + 0.3, fl, p0z - 0.1], [p0x + 0.07, 0.18, p0z - 0.02]], 0.03, this.sm({ color: 0x8a1a1a, roughness: 0.5 }));
    // A yellow cable ramp where they cross the way to the door
    this.box(0.5, 0.07, 2.8, 1.6, 0.035, 2.9, yellow, { ry: 0.35 });
    for (let k = 0; k < 5; k++) this.box(0.52, 0.072, 0.12, 1.6 - Math.sin(0.35) * (k - 2) * 0.55, 0.036, 2.9 - Math.cos(0.35) * (k - 2) * 0.55, M.black, { ry: 0.35 });
    // ---- The ceiling tray, and the emitter hoop hung over the pad on its cables, each post wired up to it
    this.box(0.4, 0.06, 5.6, 0.6, 2.9, 2.9, M.darkSteel);
    for (const x of [0.45, 0.6, 0.75]) cable([[x, 2.86, 5.6], [x, 2.84, 3.0], [x * 0.5, 2.7, 1.4], [0, 2.62, 0.95]], 0.03);
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.06, 10, 48), M.darkSteel);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.set(0, 2.55, 0);
    this.group.add(hoop);
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.075, 6, 48), M.copper);
    coil.rotation.x = Math.PI / 2;
    coil.position.set(0, 2.47, 0);
    this.group.add(coil);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const hx = Math.cos(a) * 0.95;
      const hz = Math.sin(a) * 0.95;
      // Hung from the ceiling, and wired down to the post under it
      this.cyl(0.012, 0.012, 0.42, hx, 2.79, hz, M.darkSteel, { seg: 5 });
      const [px, pz] = post(k);
      cable([[hx, 2.5, hz], [hx * 1.2, 2.1, hz * 1.2], [px * 1.08, 1.7, pz * 1.08], [px, 1.45, pz]], 0.028);
    }
    // ---- Hazard stripes round the pad, and a high-voltage sign on the cabinet and the bank
    const stripes = canvas(256, 32, (g) => {
      g.fillStyle = '#e0b418';
      g.fillRect(0, 0, 256, 32);
      g.fillStyle = '#141414';
      for (let x = -32; x < 256; x += 32) {
        g.beginPath();
        g.moveTo(x, 32);
        g.lineTo(x + 16, 32);
        g.lineTo(x + 32, 0);
        g.lineTo(x + 16, 0);
        g.fill();
      }
    });
    stripes.wrapS = THREE.RepeatWrapping;
    stripes.repeat.set(6, 1);
    {
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.68, 64, 1), this.sm({ map: stripes, roughness: 0.7 }));
      // (the ring's UVs run across it; turn them to run round it)
      const uv = ring.geometry.getAttribute('uv') as THREE.BufferAttribute;
      const pos = ring.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) {
        const a = Math.atan2(pos.getY(i), pos.getX(i));
        const r = Math.hypot(pos.getX(i), pos.getY(i));
        uv.setXY(i, (a / (Math.PI * 2) + 0.5) * 1, (r - 1.5) / 0.18);
      }
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(0, 0.004, 0);
      this.group.add(ring);
    }
    const sign = (x: number, y: number, z: number, ry: number, w: number, lines: string[]): void => {
      const t = canvas(256, 192, (g) => {
        g.fillStyle = '#f2d21a';
        g.fillRect(0, 0, 256, 192);
        g.fillStyle = '#141414';
        g.beginPath();
        g.moveTo(128, 18);
        g.lineTo(186, 112);
        g.lineTo(70, 112);
        g.closePath();
        g.fill();
        g.fillStyle = '#f2d21a';
        g.font = 'bold 60px Arial';
        g.textAlign = 'center';
        g.fillText('⚡', 128, 102);
        g.fillStyle = '#141414';
        g.font = 'bold 22px Arial';
        lines.forEach((l, i) => g.fillText(l, 128, 146 + i * 26));
      });
      this.plane(w, w * 0.75, x, y, z, this.sm({ map: t, roughness: 0.6 }), 0, ry);
    };
    sign(0.55, 2.05, 5.285, Math.PI, 0.42, ['DANGER', 'HIGH VOLTAGE']);
    sign(-2.1, 1.85, 5.16, Math.PI, 0.36, ['STORED', 'CHARGE']);
    sign(5.88, 2.2, 1.95, -Math.PI / 2, 0.34, ['KEEP CLEAR', 'OF THE PAD']);
    // ---- The fume hood, on the west wall: its cabinet, the sash, the duct up out of it
    this.box(0.85, 0.9, 1.25, -3.55, 0.45, -4.2, M.beige, { solid: true });
    this.box(0.9, 0.05, 1.3, -3.55, 0.92, -4.2, M.darkSteel);
    this.box(0.85, 1.0, 0.05, -3.55, 1.45, -4.84, M.beige);
    this.box(0.85, 1.0, 0.05, -3.55, 1.45, -3.56, M.beige);
    this.box(0.08, 1.0, 1.25, -3.95, 1.45, -4.2, M.beige);
    this.box(0.9, 0.35, 1.3, -3.55, 2.12, -4.2, M.beige);
    this.cyl(0.18, 0.18, 0.7, -3.6, 2.65, -4.2, M.duct, { seg: 14 });
    {
      const sash = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.55), new THREE.MeshStandardMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.2, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide }));
      sash.position.set(-3.12, 1.65, -4.2);
      sash.rotation.y = Math.PI / 2;
      this.group.add(sash);
    }
    for (let k = 0; k < 4; k++) this.cyl(0.04, 0.035, 0.18, -3.7 + (k % 2) * 0.18, 1.04, -4.5 + k * 0.18, this.sm({ color: [0x6ad0ff, 0xc8ff6a, 0xff8a3a, 0xe8e8ff][k], transparent: true, opacity: 0.7, roughness: 0.05 }), { seg: 10 });
    // ---- Reagents on a shelf over the north benches; glassware and a microscope on them; stools at them
    this.box(5.4, 0.04, 0.32, -0.6, 1.75, -5.78, M.steel);
    this.box(5.4, 0.04, 0.32, -0.6, 2.2, -5.78, M.steel);
    for (let k = 0; k < 22; k++) {
      const x = -3.2 + k * 0.24 + (Math.random() - 0.5) * 0.05;
      const row = k % 2;
      const hgt = 0.14 + Math.random() * 0.12;
      const col = [0x8a4a1a, 0x2a6a3a, 0xe8e8e0, 0x1a3a8a, 0x6a1a1a, 0xd8c060][k % 6];
      this.cyl(0.045, 0.05, hgt, x, (row ? 2.22 : 1.77) + hgt / 2, -5.78, this.sm({ color: col, roughness: 0.25, metalness: 0.05 }), { seg: 10 });
      if (k % 3 === 0) this.box(0.14, 0.16, 0.14, x + 0.1, (row ? 2.22 : 1.77) + 0.08, -5.76, M.cardboard);
    }
    for (const x of [-2.3, -0.4]) {
      // A flask, a stand of test tubes
      this.cyl(0.02, 0.08, 0.16, x, 1.03, -5.25, this.sm({ color: 0xd0f0ff, transparent: true, opacity: 0.45, roughness: 0.05 }), { seg: 12 });
      this.box(0.3, 0.02, 0.08, x + 0.35, 1.0, -5.3, M.steel);
      for (let k = 0; k < 5; k++) this.cyl(0.012, 0.012, 0.14, x + 0.23 + k * 0.06, 1.06, -5.3, this.sm({ color: [0xff6a3a, 0x6aff9a, 0x6ab0ff][k % 3], transparent: true, opacity: 0.6, roughness: 0.1 }), { seg: 6 });
    }
    // The microscope
    this.box(0.18, 0.03, 0.22, 2.0, 0.965, -5.3, M.black);
    this.box(0.05, 0.3, 0.05, 2.0, 1.12, -5.38, M.black);
    this.cyl(0.03, 0.03, 0.2, 2.0, 1.26, -5.3, M.beige, { seg: 10, rx: 0.5 });
    this.box(0.1, 0.02, 0.1, 2.0, 1.03, -5.28, M.steel);
    for (const x of [-2.6, -0.6, 1.4]) {
      this.cyl(0.17, 0.17, 0.04, x, 0.62, -4.6, M.black, { seg: 12 });
      this.cyl(0.025, 0.025, 0.6, x, 0.3, -4.6, M.steel, { seg: 6 });
      this.cyl(0.18, 0.2, 0.02, x, 0.01, -4.6, M.steel, { seg: 12 });
    }
    // ---- Gas bottles chained to the east wall, between its windows
    for (const [z, col] of [[-0.18, 0x2a6a3a], [0.2, 0x2a4a9a]] as [number, number][]) {
      this.cyl(0.12, 0.12, 1.35, 5.72, 0.675, z, this.sm({ color: col, roughness: 0.4, metalness: 0.4 }), { seg: 14, solid: true });
      this.cyl(0.07, 0.12, 0.12, 5.72, 1.41, z, this.sm({ color: col, roughness: 0.4, metalness: 0.4 }), { seg: 14 });
      this.cyl(0.03, 0.03, 0.1, 5.72, 1.52, z, M.steel, { seg: 8 });
    }
    this.box(0.04, 0.03, 0.75, 5.86, 1.1, 0.0, M.darkSteel);
  }

  /**
   * A specimen tank at (x, z), the laboratory's own kind (see LabTanks): its
   * plinth and cap with their pipes and gauges, the glass, the lit fluid, a
   * lamp inside. The scene hangs what's in it (`kind`) in `spec.body`.
   */
  private vats: Vat[] = [];
  private vat(x: number, z: number, kind: 'hound' | 'spider', color: number, open: number): void {
    const r = 0.78;
    const base = 0.36;
    const cap = 2.16;
    const top = 2.42;
    this.put('off', x, 0, z, 0, (k) => {
      LP.tankFrame(k, r, base, cap, top, color, open, kind === 'hound' ? 'temp' : 'bar');
      RM.hazardRing(k, 1.04, 1.18);
      // Pipes from the cap up into the ceiling, a flange on each; a valve on one
      for (const s of [-1, 1]) {
        k.rod('metal', s < 0 ? LP.C.copper : 0x98a3a8, [s * 0.36, top - 0.04, 0.1], [s * 0.36, 2.6, 0.1], 0.045, 12);
        k.cyl('metal', LP.C.gun, 0.075, 0.075, 0.03, s * 0.36, 2.46, 0.1, 0, 0, 0, 14);
        k.cyl('metal', LP.C.gun, 0.085, 0.085, 0.016, s * 0.36, 2.592, 0.1, 0, 0, 0, 14);
      }
      k.cyl('metal', LP.C.brass, 0.05, 0.06, 0.09, 0, top + 0.045, -0.2, 0, 0, 0, 14);
      k.ring('satin', LP.C.red, 0.06, 0.009, 0, top + 0.1, -0.2, Math.PI / 2, 0, 0, 20, 6);
    });
    // Its plate on the plinth's front
    this.board(x + Math.sin(open + 0.62) * 0.915, 0.2, z + Math.cos(open + 0.62) * 0.915, open + 0.62, 0.46, 0.14, [kind === 'hound' ? 'K09-A · HOUND · H-01' : 'K09-A · BROOD · S-05'], 'sign');
    const mats = labSet().mats;
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(r, r, cap - base - 0.02, 56, 1, true), mats.glass);
    glass.position.set(x, (base + cap) / 2, z);
    glass.renderOrder = 3;
    const c = new THREE.Color(color);
    const fluid = new THREE.Mesh(new THREE.CylinderGeometry(r - 0.025, r - 0.025, 1, 48).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: c.clone().multiplyScalar(0.34), emissive: c, emissiveIntensity: 0.62, transparent: true, opacity: 0.3, roughness: 0.1, depthWrite: false }));
    fluid.position.set(x, base + 0.035, z);
    fluid.renderOrder = 2;
    const body = new THREE.Group();
    const mid = kind === 'hound' ? 1.2 : 1.1;
    body.position.set(x, mid, z);
    // (the hound's fed through three lines from the cap)
    const tubes: TankSpec['tubes'] = [];
    if (kind === 'hound')
      for (const [on, off] of [[V(0.02, 0.36, 0.2), V(-0.14, 0, 0.1)], [V(-0.1, 0.12, -0.12), V(0.1, 0, -0.16)], [V(0.12, 0.05, -0.1), V(0.22, 0, 0.06)]]) {
        const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 7), this.sm({ color: 0x2a3430, roughness: 0.35 }));
        this.group.add(mesh);
        tubes.push({ mesh, on, top: V(x + off.x, cap, z + off.z) });
      }
    const own = [glass, fluid, body, ...tubes.map((t) => t.mesh)];
    for (const o of own) {
      this.group.add(o);
      this.live.add(o);
      this.toRegionNamed.push([o, 'off']);
    }
    this.shootables.push(glass);
    glass.userData.noDecal = true;
    const lamp = new THREE.PointLight(color, 3.2, 5, 1.6);
    lamp.position.set(x, 1.25, z);
    this.group.add(lamp);
    this.collide(x - r - 0.14, 0, z - r - 0.14, x + r + 0.14, top, z + r + 0.14);
    for (const y of [0.55, 1.2, 1.9]) this.glow('off', x, y, z, color, 0.62, 4.4);
    const v: Vat = {
      spec: { x, z, glass, fluid, r, rf: r - 0.025, y0: base + 0.035, y1: 2.03, cap, rim: { r: r + 0.08, y: base }, body, home: mid, draft: 0.06, lie: kind === 'hound' ? 0.5 : 0, tubes, color: c },
      at: V(x, 0, z), base, top: cap, r, kind, color, lamp
    };
    glass.userData.vat = v;
    this.vats.push(v);
  }

  private hazardSign(x: number, y: number, z: number, ry: number, l1: string, l2: string): void {
    const t = canvas(384, 512, (g) => {
      g.fillStyle = '#f2c81a';
      g.fillRect(0, 0, 384, 512);
      g.strokeStyle = '#141414';
      g.lineWidth = 12;
      g.strokeRect(14, 14, 356, 484);
      // The trefoil: three rings round a centre, cut through, a ring round them
      g.fillStyle = '#141414';
      const cx = 192;
      const cy = 190;
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        g.beginPath();
        g.arc(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52, 56, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#f2c81a';
      for (let k = 0; k < 3; k++) {
        const a = -Math.PI / 2 + (k * Math.PI * 2) / 3;
        g.beginPath();
        g.arc(cx + Math.cos(a) * 66, cy + Math.sin(a) * 66, 38, 0, Math.PI * 2);
        g.fill();
      }
      g.beginPath();
      g.arc(cx, cy, 22, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#141414';
      g.lineWidth = 14;
      g.beginPath();
      g.arc(cx, cy, 70, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#141414';
      g.beginPath();
      g.arc(cx, cy, 14, 0, Math.PI * 2);
      g.fill();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const [l, yy, s] of [[l1, 375, 52], [l2, 440, 30]] as [string, number, number][]) {
        let fs = s;
        g.font = `bold ${fs}px Arial`;
        while (g.measureText(l).width > 330 && fs > 12) g.font = `bold ${(fs -= 2)}px Arial`;
        g.fillText(l, 192, yy);
      }
    });
    const p = this.plane(0.36, 0.48, x, y, z, this.sm({ map: t, roughness: 0.5 }), 0, ry);
    p.translateZ(0.012);
  }

  private corpseBlood(x: number, z: number): void {
    const m = this.sm({ color: 0x4a0606, roughness: 0.15, transparent: true, opacity: 0.88, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    const pool = this.plane(1.1 + Math.random() * 0.6, 0.8 + Math.random() * 0.5, x, 0.012, z, m, -Math.PI / 2, 0, Math.random() * 6);
    pool.renderOrder = 2;
  }

  // ------------------------------------------------------------- the build

  build(): Level17Data {
    const M = this.M;
    // ============ R0, the arrival lab: x −4..6, z −6..6
    this.room(-4, -6, 6, 6, 3.0, M.labFloor);
    this.wallX(-6, -4.1, 6.1, 3.0);
    this.wallX(6, -4.1, 6.1, 3.0);
    this.wallZ(-4, -6, 6, 3.0);
    // Its east wall on to the hallway: two long windows, and the door at its south end
    this.wallZ(6, -6, 6, 3.0, [
      [-5.2, -0.4, 1.0, 2.5],
      [0.4, 3.0, 1.0, 2.5],
      [3.6, 4.8, 0, 2.2]
    ]);
    for (const [a0, a1] of [
      [-5.2, -0.4],
      [0.4, 3.0]
    ]) {
      const pane = new BreakableGlass(a1 - a0, 1.5, 'z');
      pane.group.position.set(6, 1.75, (a0 + a1) / 2);
      this.group.add(pane.group);
      this.shootables.push(pane.mesh);
      this.glassPanes.push(pane);
      pane.colliderIndex = this.colliders.length;
      this.colliders.push({ box: new THREE.Box3(V(5.94, 1.0, a0), V(6.06, 2.5, a1)), glass: pane });
    }
    const labDoor = this.kickDoor('z', 6, 3.6, 4.8, 'LAB 3', -1);
    // The receiver: a small pad, its rim glowing, four short coil posts, a hoop over it
    const RC = V(0, 0, 0);
    this.cyl(1.15, 1.25, 0.14, RC.x, 0.07, RC.z, M.darkSteel, { seg: 40 });
    this.colliders.push({ box: new THREE.Box3(V(RC.x - 1.2, 0, RC.z - 1.2), V(RC.x + 1.2, 0.14, RC.z + 1.2)) });
    const glow = new THREE.MeshBasicMaterial({ color: 0x6ae0ff, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false });
    const rim = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 48), glow);
    rim.rotation.x = -Math.PI / 2;
    rim.position.set(RC.x, 0.145, RC.z);
    this.group.add(rim);
    this.live.add(rim);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const px = RC.x + Math.cos(a) * 1.35;
      const pz = RC.z + Math.sin(a) * 1.35;
      this.cyl(0.07, 0.09, 1.3, px, 0.65, pz, M.darkSteel, { seg: 12, solid: true });
      for (let j = 0; j < 5; j++) this.cyl(0.1, 0.1, 0.05, px, 0.3 + j * 0.2, pz, M.copper, { seg: 12 });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), glow);
      cap.position.set(px, 1.38, pz);
      this.group.add(cap);
      this.live.add(cap);
      this.cyl(0.1, 0.07, 0.06, px, 1.31, pz, M.steel, { seg: 12 });
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.03, 8, 48), M.steel);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(RC.x, 0.16, RC.z);
    this.group.add(ring);
    this.live.add(ring);
    // Lab benches along the north and west walls, a fume hood, a whiteboard
    for (const x of [-2.6, -0.6, 1.4]) {
      this.box(1.8, 0.06, 0.8, x, 0.92, -5.4, M.darkSteel, { solid: true });
      this.box(1.7, 0.86, 0.7, x, 0.45, -5.4, M.beige, { solid: true });
    }
    this.box(0.8, 0.06, 3.0, -3.4, 0.92, 2.0, M.darkSteel, { solid: true });
    this.box(0.7, 0.86, 2.9, -3.4, 0.45, 2.0, M.beige, { solid: true });
    this.board(-3.88, 1.75, -2.2, Math.PI / 2, 2.2, 1.1, ['RECEIVER 3 — RECALIBRATE', 'K09-A LINK: UNSTABLE', 'DO NOT STAND ON PAD'], 'white');
    // Bench clutter: monitors, beakers, a microscope, a laptop face down, papers
    this.monitor(-2.6, 0.95, -5.5, 0);
    this.monitor(1.4, 0.95, -5.5, -0.3);
    for (let k = 0; k < 6; k++) this.cyl(0.04, 0.05, 0.14, -1.2 + k * 0.18, 1.02, -5.3, this.sm({ color: 0xc8e8f0, transparent: true, opacity: 0.5, roughness: 0.05 }), { seg: 10 });
    this.box(0.32, 0.02, 0.24, 0.4, 0.96, -5.2, M.plastic, { ry: 0.6 });
    for (let k = 0; k < 8; k++) this.paper(-3 + Math.random() * 5, 0.96, -5.4 + (Math.random() - 0.5) * 0.4, Math.random() * 6);
    this.filingCabinet(-3.55, 4.9, Math.PI / 2, 2);
    this.chair(-1.5, -4.3, 2.4, true);
    this.chair(1.0, -3.8, -0.4);
    this.chair(-2.8, 3.2, 1.2, true);
    // The misplaced documents: everywhere
    this.scatter(-1.2, -2.5, 2.5, 26);
    this.scatter(2.8, 2.8, 1.8, 14);
    this.scatter(-2.6, 4.6, 1.2, 10);
    // The crate, open, the two guns in its foam
    const crateAt = V(3.9, 0, -4.4);
    // Turned to face the pad he arrives on: its stencilled front to him, the lid thrown back away from him
    const crate = new THREE.Group();
    crate.position.copy(crateAt);
    crate.rotation.y = Math.atan2(-crateAt.x, -crateAt.z);
    this.group.add(crate);
    const cp = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, parent: THREE.Object3D = crate): THREE.Mesh => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    cp(1.1, 0.06, 0.7, 0, 0.03, 0, M.green);
    cp(1.1, 0.5, 0.05, 0, 0.25, 0.325, M.green);
    cp(1.1, 0.5, 0.05, 0, 0.25, -0.325, M.green);
    for (const s of [-1, 1]) cp(0.05, 0.5, 0.6, s * 0.525, 0.25, 0, M.green);
    // Its steel corners and the handles at the ends
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cp(0.06, 0.52, 0.06, sx * 0.53, 0.26, sz * 0.33, M.darkSteel);
    for (const s of [-1, 1]) cp(0.03, 0.05, 0.22, s * 0.56, 0.36, 0, M.darkSteel);
    // The foam, a cut-out for each gun
    cp(1.0, 0.06, 0.6, 0, 0.41, 0, this.sm({ color: 0x24262a, roughness: 0.95 }));
    for (const z of [-0.19, 0.19]) cp(0.46, 0.003, 0.2, -0.02, 0.4415, z, this.sm({ color: 0x0c0d0f, roughness: 1 }));
    // The lid on its hinge along the back, open past upright
    const hinge = new THREE.Group();
    hinge.position.set(0, 0.5, -0.35);
    hinge.rotation.x = -(Math.PI / 2 + 0.35);
    crate.add(hinge);
    cp(1.1, 0.05, 0.7, 0, 0.025, 0.35, M.green, hinge);
    cp(1.0, 0.03, 0.6, 0, -0.012, 0.35, this.sm({ color: 0x24262a, roughness: 0.95 }), hinge);
    const stencil = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.16), this.sm({ map: canvas(256, 64, (g) => {
      g.fillStyle = '#2a5a3a';
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#e8e0c0';
      g.font = 'bold 30px monospace';
      g.fillText('EC ARMORY  ×2', 14, 42);
    }), roughness: 0.8 }));
    stencil.position.set(-0.05, 0.28, 0.352);
    crate.add(stencil);
    crate.updateMatrixWorld(true);
    this.colliders.push({ box: new THREE.Box3().setFromCenterAndSize(crateAt.clone().setY(0.25), V(1.05, 0.5, 1.05)) });
    // A work lamp clamped over it: the one bright thing in the dark lab
    {
      const l = new THREE.SpotLight(0xfff0d0, 9, 5, 0.6, 0.5, 1.4);
      l.position.set(crateAt.x - 0.3, 2.4, crateAt.z + 0.3);
      l.target.position.copy(crateAt);
      this.group.add(l, l.target);
      this.cyl(0.1, 0.16, 0.18, crateAt.x - 0.3, 2.45, crateAt.z + 0.3, M.darkSteel);
      this.cyl(0.012, 0.012, 0.48, crateAt.x - 0.3, 2.78, crateAt.z + 0.3, M.darkSteel, { seg: 6 });
      this.box(0.14, 0.03, 0.14, crateAt.x - 0.3, 2.985, crateAt.z + 0.3, M.darkSteel);
    }
    const uzis: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      // Lying on its side in its cut-out, muzzle to the left, grip and magazine in towards the other
      const u = uziModel();
      u.group.rotation.order = 'YXZ';
      u.group.rotation.set(0, Math.PI / 2, s * Math.PI / 2);
      u.group.position.set(0.07, 0.468, s * 0.19);
      crate.add(u.group);
      u.group.traverse((o) => this.live.add(o));
      uzis.push(u.group);
    }
    // Lights: two fittings, failing; a red emergency lamp over the door
    this.light(-1.5, 3.0, -2.5, 2.2, 8, true, 0xc8d8e8);
    this.light(2.5, 3.0, 2.0, 1.6, 7, true, 0xc8d8e8);
    {
      const e = new THREE.PointLight(0xff2a1a, 1.7, 5.5, 1.6);
      e.position.set(5.6, 2.6, 4.2);
      this.group.add(e);
      this.box(0.15, 0.08, 0.1, 5.85, 2.65, 4.2, this.sm({ color: 0x400000, emissive: 0xff2a1a, emissiveIntensity: 2 }));
    }
    // The night's team, at their stations round the pad as it fires up (each facing it)
    const facePad = (x: number, z: number): number => Math.atan2(x, z);
    const corpses = [
      { pos: V(-2.5, 0, -2.7), yaw: facePad(-2.5, -2.7) },
      { pos: V(-0.7, 0, -4.15), yaw: facePad(-0.7, -4.15) },
      { pos: V(1.5, 0, -3.7), yaw: facePad(1.5, -3.7) },
      { pos: V(2.75, 0, -1.6), yaw: facePad(2.75, -1.6) }
    ];
    this.labKit();

    // ============ The main hallway: x 6..10, z −28..28
    this.room(6, -28, 10, 28, 3.0, M.hallFloor);
    this.wallX(-28, 5.9, 10.1, 3.0, [[7.2, 8.8, 0, 2.3]], M.wallDark);
    this.wallX(28, 5.9, 10.1, 3.0, [[7.2, 8.8, 0, 2.3]], M.wallDark);
    // The stairwells behind them: a landing, a flight going up, a rail, a lamp
    const stairDoors: Door[] = [];
    for (const s of [-1, 1]) {
      const zA = s * 28;
      const zB = s * 32;
      this.room(6, Math.min(zA, zB), 10, Math.max(zA, zB), 3.0, M.concrete);
      this.wallX(zB, 5.9, 10.1, 3.0, [], M.wallDark);
      this.wallZ(6, Math.min(zA, zB), Math.max(zA, zB), 3.0, [], M.wallDark);
      this.wallZ(10, Math.min(zA, zB), Math.max(zA, zB), 3.0, [], M.wallDark);
      // The flight: up the east side, away from the door
      for (let k = 0; k < 9; k++) {
        const z = zA + s * (0.5 + k * 0.33);
        this.box(1.5, 0.18 * (k + 1), 0.33, 9.2, 0.09 * (k + 1), z, M.concrete, { solid: k < 2 });
        this.box(1.5, 0.025, 0.06, 9.2, 0.18 * (k + 1) + 0.012, z - s * 0.15, M.yellow);
      }
      this.pipeRun(V(8.4, 0.95, zA + s * 0.5), V(8.4, 2.55, zA + s * 3.4), 0.025, M.darkSteel);
      for (const k of [0.5, 1.9, 3.3]) this.cyl(0.02, 0.02, 0.95 + (k - 0.5) * 0.55, 8.4, (0.95 + (k - 0.5) * 0.55) / 2, zA + s * k, M.darkSteel, { seg: 6 });
      this.board(6.12, 1.8, zA + s * 2.0, Math.PI / 2, 0.9, 0.5, ['STAIRS', 'ROOF ↑'], 'exit');
      this.light(7.4, 3.0, zA + s * 2.0, 3.2, 6, false, 0xe0e8ff);
      stairDoors.push(this.door(false, zA, 7.2, 8.8, 'STAIRS'));
    }
    this.wallZ(6, -28, -6, 3.0, [[-17, -15.8, 0, 2.2]]);
    this.wallZ(6, 6, 28, 3.0, [[13.4, 14.6, 0, 2.2]]);
    // Its east side: the B rooms' doors (B-7 his, at z −4)
    this.wallZ(10, -28, 28, 3.0, [
      [-18.6, -17.4, 0, 2.2],
      [-4.6, -3.4, 0, 2.2],
      [11.4, 12.6, 0, 2.2],
      [19.4, 20.6, 0, 2.2]
    ]);
    const b7Door = this.kickDoor('z', 10, -4.6, -3.4, 'B-7', 1, 1);
    // The other B rooms: shut (somebody else's job)
    for (const [z, name] of [
      [-18, 'B-5'],
      [12, 'B-6'],
      [20, 'B-8']
    ] as [number, string][]) this.door(true, 10, z - 0.6, z + 0.6, name);
    // Locked doors on the lab side (B-1, B-2)
    const b1 = this.door(true, 6, -17, -15.8, 'B-1');
    const b2 = this.door(true, 6, 13.4, 14.6, 'B-2');
    void b1;
    void b2;
    // Its lights (some failing), signs, an extinguisher, overturned tables for the fight, debris
    for (let z = -24; z <= 24; z += 6) this.light(8, 3.0, z, 2.4, 8, z === -12 || z === 18 || z === 0, 0xffe2c0);
    for (const [z, ry] of [
      [19, Math.PI / 2],
      [-21, Math.PI / 2]
    ]) {
      this.box(1.6, 0.06, 0.8, 8, 0.4, z, M.wood, { solid: true, rx: Math.PI / 2, ry });
    }
    this.box(0.14, 0.45, 0.14, 9.85, 0.55, 7, M.red);
    this.scatter(8, 0, 3, 18);
    this.scatter(8, 15, 2, 10);
    this.scatter(8, -14, 2, 10);
    // A sign down the hall
    this.board(9.88, 2.2, 2, -Math.PI / 2, 1.4, 0.4, ['B ROOMS', 'B-5 — B-8  →'], 'sign');

    // ============ B-7, R1 the security office: x 10..17, z −8..−1
    this.room(10, -8, 17, -1, 2.6, M.carpet);
    this.wallX(-1, 10, 17.1, 2.6);
    // North wall: the vent at floor level, its grille lying in front of it
    this.wallX(-8, 10, 17.1, 2.6, [[14.55, 15.65, 0, 1.23]]);
    const ventIn = this.kickGrille(15.1, 0.615, -8.0, 1.08, 1.21, false, V(0, 0, -1), V(15.1, 0.03, -9.7));
    // East wall: the door on to the corridor, jammed (a cabinet's fallen against it on the far side)
    this.wallZ(17, -8, -1, 2.6, [[-5, -3.8, 0, 2.2]]);
    const jam = this.door(true, 17, -5, -3.8, 'B-7.1');
    void jam;
    // The monitor wall: the cameras' feeds
    const feeds = [0, 1, 2, 3, 4, 5].map((k) =>
      this.sm({
        map: canvas(256, 160, (g) => {
          g.fillStyle = '#0a0e10';
          g.fillRect(0, 0, 256, 160);
          grain(g, 256, 160, 2500, 0.25);
          g.strokeStyle = 'rgba(160,200,180,0.5)';
          g.lineWidth = 2;
          // Corridors in perspective
          g.beginPath();
          g.moveTo(0, 160);
          g.lineTo(100, 70);
          g.lineTo(156, 70);
          g.lineTo(256, 160);
          g.moveTo(100, 70);
          g.lineTo(100, 20);
          g.moveTo(156, 70);
          g.lineTo(156, 20);
          g.stroke();
          if (k % 2 === 0) {
            g.fillStyle = 'rgba(200,220,210,0.6)';
            g.fillRect(120 + k * 4, 80, 8, 24);
          }
          g.fillStyle = 'rgba(220,255,230,0.9)';
          g.font = '12px monospace';
          g.fillText(`CAM ${String(k + 1).padStart(2, '0')}  B-WING`, 8, 14);
          g.fillText('03:12:4' + k, 180, 154);
          g.fillStyle = '#ff3a2a';
          g.beginPath();
          g.arc(246, 10, 4, 0, Math.PI * 2);
          g.fill();
        }),
        emissive: 0xffffff,
        emissiveIntensity: 0.6,
        roughness: 0.3
      })
    );
    // (each feed glows with its own picture, not flat white)
    for (const m of feeds) m.emissiveMap = m.map;
    feeds.forEach((m, k) => this.monitor(11.0 + (k % 3) * 0.62, 0.795 + Math.floor(k / 3) * 0.42, -7.55, 0, m, true));
    // (the top row on a steel shelf off the wall, on two brackets)
    this.box(1.95, 0.03, 0.38, 11.62, 1.2, -7.69, this.M.darkSteel);
    for (const x of [10.8, 12.45]) this.box(0.03, 0.18, 0.3, x, 1.1, -7.74, this.M.darkSteel);
    this.box(2.4, 0.06, 0.8, 11.6, 0.76, -7.3, M.deskTop, { solid: true });
    this.box(2.3, 0.72, 0.05, 11.6, 0.38, -6.95, M.darkSteel);
    this.desk(15.6, -3.0, Math.PI / 2);
    this.chair(11.6, -6.4, 0);
    this.chair(14.8, -3.2, Math.PI / 2 + 0.4);
    for (let k = 0; k < 4; k++) this.box(0.4, 1.9, 0.4, 10.25, 0.95, -2.75 + k * 0.42, M.darkSteel, { solid: true, surface: 'metal' });
    this.board(12.5, 1.65, -1.12, Math.PI, 1.6, 0.9, ['SHIFT ROTA', 'B-WING PATROL: 0200', 'R. — DO NOT ADMIT'], true);
    this.camera(16.8, 2.5, -1.2, Math.PI * 0.75);
    this.camera(10.2, 2.5, -7.8, -Math.PI * 0.25);
    this.snack(12.3, 0.79, -7.4);
    this.mug(10.9, 0.79, -7.2);
    this.phone(12.6, 0.79, -7.2, 0.2);
    this.plantPot(16.5, -7.4);
    this.light(13.5, 2.6, -4.5, 6.5, 9, false, 0xe8f0ff);
    this.scatter(13, -5, 1.5, 8);
    this.wpChain([
      [11.5, -2],
      [13.5, -4.5],
      [16, -6],
      [12, -6]
    ], true);

    // ============ The duct from R1's vent to H1: north, then east
    this.duct(14.6, 0, -12.9, 15.6, -8.0, 1.18, ['z1', 'x1']);
    this.span(15.6, 0, -11.9, 15.65, 1.18, -8.0, this.M.duct, false);
    this.duct(15.6, 0, -12.9, 17.0, -11.9, 1.18, ['x0', 'x1']);
    const ventOut = this.kickGrille(17.0, 0.615, -12.4, 1.08, 1.21, true, V(1, 0, 0), V(18.15, 0.03, -12.2));

    {
      const l = new THREE.PointLight(0xc8d8ff, 2.4, 4.5, 1.6);
      l.position.set(15.1, 0.9, -10.6);
      this.group.add(l);
    }
    // ============ H1 the service corridor: x 17..19, z −14..−2
    this.room(17, -14, 19, -2, 2.6, M.concrete);
    this.wallZ(17, -14, -8, 2.6, [[-12.95, -11.85, 0, 1.23]]);
    this.wallZ(19, -14, -2, 2.6);
    this.wallX(-2, 17, 19.1, 2.6);
    // On the far side of the jammed door: the cabinet that's fallen against it
    this.box(0.5, 1.8, 0.9, 17.98, 0.77, -4.4, M.beige, { solid: true, rz: 0.9, surface: 'metal' });
    this.pipeRun(V(18.8, 2.3, -14), V(18.8, 2.3, -2), 0.07);
    this.pipeRun(V(18.6, 2.45, -14), V(18.6, 2.45, -2), 0.05, M.copper);
    this.light(18, 2.6, -8, 4.5, 7, true, 0xffe0b0);
    this.box(0.4, 0.6, 0.4, 18.6, 0.3, -6, M.cardboard, { solid: true });
    this.box(0.4, 0.4, 0.4, 18.6, 0.8, -6, M.cardboard, { solid: true, ry: 0.4 });

    // ============ R2 the specimen lab: x 12..24, z −26..−14; the observation glass across at z −20.
    // In front of the glass, the two tanks (the hound, the spiders) and their consoles; behind it the
    // dissection table, the specimen cabinet, the cold store, the paperwork
    const labWall = takesGlow(new THREE.MeshStandardMaterial({ map: labWallTex(), color: 0xc6d2d0, roughness: 0.42 }));
    const labFloor = reflects(takesGlow(floorMat('lab', 0.24)), 0.3);
    labFloor.color.setHex(0xa9b6b6);
    const labCeiling = takesGlow(new THREE.MeshStandardMaterial({ map: ceilingTex([150, 160, 160]), roughness: 0.92 }));
    this.room(12, -26, 24, -14, 2.6, labFloor, [[22.3, -25.3, 23.3, -24.3]], { region: 'off', ceiling: labCeiling });
    this.sheet('off', labWall, '-z', -14.104, 12.1, 0, 23.9, 2.6, [[17.4, 0, 18.6, 2.2]], 2.4);
    this.sheet('off', labWall, '+z', -25.896, 12.1, 0, 23.9, 2.6, [], 2.4);
    this.sheet('off', labWall, '+x', 12.104, -25.9, 0, -14.1, 2.6, [], 2.4);
    this.sheet('off', labWall, '-x', 23.896, -25.9, 0, -14.1, 2.6, [[-20.6, 0, -19.4, 2.2]], 2.4);
    this.wallX(-14, 11.9, 24.1, 2.6, [[17.4, 18.6, 0, 2.2]]);
    const officeDoor = this.kickDoor('x', -14, 17.4, 18.6, 'B-7.2', -1, 2);
    this.wallX(-26, 11.9, 24.1, 2.6);
    this.wallZ(12, -26, -14, 2.6);
    // East wall: its door to the boiler room (keycard: red), and above, the duct's way through
    this.wallZ(24, -26, -14, 4.2, [
      [-20.6, -19.4, 0, 2.2],
      [-25.36, -24.24, 2.6, 3.98]
    ]);
    const keyDoor = this.door(true, 24, -20.6, -19.4, 'BOILER');
    void keyDoor;
    {
      const r = this.box(0.12, 0.18, 0.04, 23.86, 1.3, -18.9, this.sm({ color: 0x400000, emissive: 0xff2a1a, emissiveIntensity: 1.6 }));
      r.rotation.y = -Math.PI / 2;
    }
    // The observation glass: a low wall, glass over it, a gap in its middle
    for (const [a0, a1] of [
      [12.1, 17.2],
      [18.8, 23.9]
    ]) {
      this.span(a0, 0, -20.08, a1, 0.9, -19.92, M.wallDark);
      const pane = new BreakableGlass(a1 - a0, 1.5, 'x');
      pane.group.position.set((a0 + a1) / 2, 1.65, -20);
      this.group.add(pane.group);
      this.shootables.push(pane.mesh);
      this.glassPanes.push(pane);
      pane.colliderIndex = this.colliders.length;
      this.colliders.push({ box: new THREE.Box3(V(a0, 0.9, -20.06), V(a1, 2.4, -19.94)), glass: pane });
      this.box(a1 - a0, 0.05, 0.12, (a0 + a1) / 2, 2.42, -20, M.steel);
      // Panels on the low wall, a steel sill, a frame of posts round the glass
      this.put('off', (a0 + a1) / 2, 0, -20, 0, (k) => {
        const L = a1 - a0;
        const n = Math.round(L / 0.85);
        k.slab('metal', 0xaab5ba, L + 0.02, 0.03, 0.26, 0, 0.912, 0, 0.3);
        for (const s of [-1, 1]) {
          k.slab('satin', LP.C.enamelDark, L, 0.78, 0.012, 0, 0.49, s * 0.087, 0.3);
          k.slab('satin', LP.C.black, L, 0.1, 0.02, 0, 0.05, s * 0.09, 0.4);
          for (let i = 0; i < n; i++) {
            const x = -L / 2 + (L / n) * (i + 0.5);
            k.box('satin', LP.C.enamel, L / n - 0.05, 0.66, 0.012, x, 0.5, s * 0.099, 0, 0, 0, 0.005);
            for (const e of [-1, 1]) for (const u of [0.22, 0.78]) k.bolt(x + e * (L / n / 2 - 0.06), u, s * 0.106, 0.009, 0, s < 0 ? Math.PI : 0);
            if (i === 1) k.print('vent', 0.42, 0.24, x, 0.42, s * 0.1065, 0, s < 0 ? Math.PI : 0);
          }
          k.box('glow', 0x2f6f78, L - 0.1, 0.008, 0.008, 0, 0.892, s * 0.115, 0, 0, 0, 0);
          for (const e of [-1, 1]) k.box('metal', LP.C.steel, 0.05, 1.5, 0.05, e * (L / 2 - 0.025), 1.67, s * 0.035, 0, 0, 0, 0.008);
        }
        k.box('metal', LP.C.steel, L, 0.17, 0.16, 0, 2.51, 0, 0, 0, 0, 0.008);
      });
    }
    const throwPane = this.glassPanes[this.glassPanes.length - 1];
    // ---- The tanks
    this.vat(14.4, -17.0, 'hound', 0x2affb0, 0.85);
    this.vat(21.6, -17.0, 'spider', 0xffa21e, -0.85);
    // Their consoles against the observation wall: a desk of instruments each, its screen on the tank
    for (const [x, col] of [[14.96, 0x2affb0], [22.86, 0xffa21e]] as [number, number][]) {
      this.put('off', x, 0, -19.5, 0, (k) => RM.tankConsole(k, col));
      this.collide(x - 0.7, 0, -19.86, x + 0.7, 0.76, -19.14);
      this.monitor(x - 0.35, 0.76, -19.68, 0, this.sm({ color: 0x0a1a14, emissive: col, emissiveIntensity: 0.35, roughness: 0.3 }));
      this.put('off', x - 0.16, 0, -18.93, 0.12, (k) => LP.swivelChair(k));
      this.glow('off', x + 0.35, 1.05, -19.35, col, 0.09, 1.3);
    }
    // The pump on the wall each tank's lines run to, and the lines across the floor, clipped down
    for (const [x, ry, col] of [[12.104, Math.PI / 2, 0x2affb0], [23.896, -Math.PI / 2, 0xffa21e]] as [number, number, number][]) {
      this.put('off', x, 0, -17.0, ry, (k) => {
        RM.tankPump(k, col);
        for (const [a, c, r] of [[-0.24, LP.C.rubber, 0.034], [-0.13, 0x1c5a38, 0.026], [0.02, LP.C.rubber, 0.034], [0.2, 0x6a2418, 0.022]]) k.hose('matte', c, [[a, 0.14, 1.44], [a, 0.05, 1.3], [a + 0.02, 0.036, 0.9], [a - 0.02, 0.036, 0.45], [a, 0.1, 0.17], [a, 0.42, 0.13]], r, 26, 8);
        for (const z of [0.5, 1.0]) {
          k.box('satin', LP.C.yellow, 0.62, 0.012, 0.05, -0.01, 0.074, z, 0, 0, 0, 0.004);
          for (const s of [-1, 1]) k.box('satin', LP.C.yellow, 0.012, 0.074, 0.05, -0.01 + s * 0.305, 0.037, z, 0, 0, 0, 0);
        }
        // Up from it to the ceiling, along to the rest of the pipes
        k.rod('metal', LP.C.copper, [0.24, 1.04, 0.09], [0.24, 2.58, 0.09], 0.024, 10);
        k.rod('metal', 0x98a3a8, [-0.24, 1.04, 0.09], [-0.24, 2.58, 0.09], 0.024, 10);
        for (const y of [1.4, 2.1]) for (const a of [-0.24, 0.24]) k.box('metal', LP.C.gun, 0.09, 0.03, 0.1, a, y, 0.05, 0, 0, 0, 0.004);
      });
      this.collide(Math.min(x, x + Math.sin(ry) * 0.28), 0.35, -17.32, Math.max(x, x + Math.sin(ry) * 0.28), 1.1, -16.68);
    }
    // Two racks of instruments in the corner behind the hound's console
    [-18.42, -19.44].forEach((z, i) => {
      this.put('off', 12.46, 0, z, Math.PI / 2, (k) => {
        const at = LP.instrumentRack(k, i * 2 + 1);
        k.print(i ? 'vitals' : 'scan', at.w, at.h, at.x, at.y, at.z + 0.002, 0, 0, 0, true);
        for (let c = 0; c < 4; c++) k.hose('matte', [LP.C.rubber, 0x6a2418, 0x243a5c, LP.C.rubber][c], [[-0.3 + c * 0.17, 2.24, -0.1], [-0.28 + c * 0.15, 2.4, -0.14], [-0.2 + c * 0.1, 2.59, -0.2]], 0.018 + (c % 2) * 0.007, 10, 6);
      });
      this.collide(12.1, 0, z - 0.5, 12.82, 2.3, z + 0.5);
      this.glow('off', 13.05, 1.6, z, i ? 0x6fffb0 : 0x8fd8ff, 0.1, 1.7);
    });
    // Overhead: a tray of cables down the middle, off it to each tank; pipes along the walls
    this.put('off', 18, 2.46, -17.05, 0, (k) => {
      LP.cableTray(k, 5.8, 0.14);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) k.hose('matte', [LP.C.rubber, 0x243a5c, 0x6a2418][i], [[s * 0.2, 0.03, 0.2 - i * 0.12], [s * 0.7, 0.07 - i * 0.03, 0.18 - i * 0.12], [s * 1.9, 0.04 - i * 0.02, 0.1 - i * 0.05], [s * 2.9, 0.05, 0.05 - i * 0.05], [s * 3.3, -0.04, 0.05 - i * 0.05]], 0.02 - i * 0.003, 26, 6);
    });
    for (const [z, back] of [[-14.28, 0.17], [-25.72, -0.17]]) {
      this.put('off', 16.4, 2.44, z, 0, (k) => {
        LP.pipeRun(k, 8.5, 0.05, 0x9aa5aa, LP.C.green, back);
        k.in(0, -0.13, 0, 0, 0, 0, () => LP.pipeRun(k, 8.5, 0.028, LP.C.copper, LP.C.blue, back));
      });
    }
    // ---- The way in: biohazard signs either side of the door, a whiteboard of notes on the tanks
    this.hazardSign(16.7, 1.55, -14.12, Math.PI, 'BIOHAZARD', 'SPECIMENS — LEVEL 3');
    this.hazardSign(19.3, 1.55, -14.12, Math.PI, 'NO ENTRY', 'WITHOUT CLEARANCE');
    this.board(12.12, 1.65, -16.4, Math.PI / 2, 2.1, 1.0, ['K09-A FAUNA — TANK 1', 'HOUND: SEDATED, DO NOT TAP', 'GLASS', 'TANK 2: BROOD (x5) FED 0300'], 'white');
    this.board(23.88, 1.6, -16.0, -Math.PI / 2, 1.2, 0.85, ['CLEAN ROOM', 'GLOVES', 'MASKS ON', 'NO FOOD'], true);
    // An emergency shower and eyewash, the bin for what's been touched, the suits hung up, what puts fires out
    this.put('off', 13.0, 0, -14.4, Math.PI, (k) => LP.emergencyShower(k));
    this.collide(12.86, 0, -14.34, 13.14, 2.2, -14.1);
    this.put('off', 16.55, 0, -14.42, 0.6, (k) => RM.bioBin(k));
    this.collide(16.31, 0, -14.66, 16.79, 0.68, -14.18);
    this.put('off', 21.55, 0, -14.104, Math.PI, (k) => LP.hazardSuits(k));
    this.collide(20.75, 0, -14.6, 22.35, 2.05, -14.1);
    this.put('off', 19.95, 0.42, -14.104, Math.PI, (k) => LP.extinguisher(k));
    this.put('off', 23.896, 1.62, -15.05, -Math.PI / 2, (k) => LP.firstAid(k));
    this.put('off', 14.55, 1.62, -14.104, Math.PI, (k) => LP.plate(k, 'bio', 0.42, 0.28));
    this.put('off', 23.4, 0, -14.75, 0.2, (k) => LP.dewar(k));
    this.collide(23.18, 0, -14.97, 23.62, 0.93, -14.53);
    // ---- Behind the glass: the dissection table under its lamp, something from the far side open on it
    this.put('off', 15.3, 0, -23.4, Math.PI / 2, (k) => {
      LP.operatingTable(k, false);
      // The pan over it, lipped, to catch what comes out
      k.box('metal', 0xaab5ba, 0.78, 0.012, 2.0, 0, 0.972, 0, 0, 0, 0, 0.004);
      for (const s of [-1, 1]) {
        k.box('metal', 0xc2ccd0, 0.014, 0.05, 2.0, s * 0.39, 0.992, 0, 0, 0, 0, 0.004);
        k.box('metal', 0xc2ccd0, 0.79, 0.05, 0.014, 0, 0.992, s * 1.0, 0, 0, 0, 0.004);
      }
      k.hose('matte', 0x3a5a48, [[0.3, 0.97, 0.9], [0.44, 0.9, 0.98], [0.46, 0.4, 1.0], [0.4, 0.24, 0.98]], 0.018, 16, 7);
    });
    this.collide(14.3, 0, -23.85, 16.3, 1.0, -22.95);
    this.put('off', 15.25, 0.979, -23.4, 0, (k) => RM.openedHound(k));
    this.glow('off', 15.13, 1.32, -23.4, 0x2affa0, 0.07, 1.1);
    this.put('off', 15.45, 1.92, -23.4, 0.9, (k) => LP.surgicalLamp(k, 0.68));
    this.glow('off', 15.4, 1.78, -23.4, 0xf2f8ff, 0.7, 2.9);
    this.put('off', 16.85, 0, -22.75, -2.2, (k) => LP.mayoStand(k, true));
    this.collide(16.6, 0, -23.0, 17.1, 1.05, -22.5);
    this.put('off', 13.5, 0, -24.35, 0.4, (k) => LP.stool(k));
    // ---- The kept things in their cabinet along the west wall, lit
    this.put('off', 12.104, 0, -21.9, Math.PI / 2, (k) => RM.jarCabinet(k, 2.6));
    this.collide(12.1, 0, -23.2, 12.54, 2.06, -20.6);
    for (const z of [-22.7, -21.9, -21.1]) for (const y of [0.8, 1.6]) this.glow('off', 12.85, y, z, 0xd8f4ff, 0.07, 1.5);
    this.filingCabinet(12.35, -24.0, Math.PI / 2, 1);
    this.filingCabinet(12.35, -24.65, Math.PI / 2);
    // ---- A bench along the south wall: what they've been doing to the bits of it
    this.put('off', 14.75, 0, -25.5, 0, (k) => LP.bench(k, 3.9, 77, ['microscope', 'rack', 'conical', 'petri', 'balance', 'round', 'bottles', 'pipettes', 'notebook'], { sink: 1.25 }));
    this.collide(12.8, 0, -25.9, 16.7, 0.94, -25.1);
    for (const x of [13.4, 14.75, 16.1]) this.glow('off', x, 1.3, -25.4, 0xdff4ff, 0.16, 1.5);
    // ---- The cold store: the fridge of samples, the chest, a dewar breathing beside them
    this.put('off', 17.22, 0, -25.56, 0, (k) => LP.sampleFridge(k));
    this.collide(16.85, 0, -25.9, 17.59, 2.0, -25.23);
    this.glow('off', 17.22, 1.2, -25.05, 0x9ad8ff, 0.2, 1.7);
    this.put('off', 18.22, 0, -25.55, 0, (k) => LP.cryoChest(k));
    this.collide(17.67, 0, -25.9, 18.77, 0.95, -25.2);
    this.put('off', 19.06, 0, -25.55, 0.8, (k) => LP.dewar(k));
    this.board(18.22, 1.62, -25.87, 0, 0.62, 0.42, ['−80°C', 'SAMPLES'], 'notice');
    // The desk by the cold store: the log, the paperwork piled up, the specimen labels
    this.desk(20.2, -25.4, Math.PI, 1.6, 0.75, true);
    this.scatter(20.2, -24.3, 1.0, 9);
    this.box(0.3, 0.3, 0.3, 19.6, 0.9, -25.55, M.cardboard);
    this.books(20.7, 0.76, -25.55, Math.PI, 5);
    // ---- A centrifuge and a rack of sample tubes on a trolley, by the glass
    this.put('off', 20.4, 0, -21.0, 0, (k) => {
      LP.trolley(k);
      k.in(-0.2, 0.866, 0, 0, 0.1, 0, () => LP.centrifuge(k));
      k.in(0.24, 0.866, 0.08, 0, 0.2, 0, () => LP.tubeRack(k, 6, 5));
      k.in(0.1, 0.366, 0, 0, -0.3, 0, () => LP.iceBucket(k));
    });
    this.collide(19.95, 0, -21.25, 20.85, 0.9, -20.75);
    // A gurney with a sheet over something long, a tag on its toe
    this.put('off', 21.6, 0, -22.9, 0, (k) => RM.gurney(k));
    this.collide(20.65, 0, -23.25, 22.55, 0.86, -22.55);
    this.put('off', 23.896, 1.62, -23.05, -Math.PI / 2, (k) => LP.lightBox(k));
    this.glow('off', 23.5, 1.62, -23.05, 0xbfe6f8, 0.16, 2.0);
    this.put('off', 19.4, 0, -22.35, 0, (k) => LP.ivStand(k, null, 0x4cff70));
    // The corner desk under the open hatch (the way on), its chair pushed back, a box on it to step from
    this.desk(22.8, -24.8, Math.PI, 1.4, 0.8, false);
    this.chair(21.4, -23.4, 0.8, true);
    this.box(0.5, 0.4, 0.45, 22.45, 0.2, -24.0, M.cardboard, { solid: true });
    this.box(1.0, 0.03, 1.0, 22.3, 2.15, -24.8, M.ceiling, { rz: Math.PI / 2 - 0.25 });
    this.camera(23.8, 2.5, -14.2, Math.PI * 0.75);
    // A coffee machine on a cabinet by the glass (somebody's always here)
    this.putRoom('off', 23.62, 0, -21.6, -Math.PI / 2, (k) => {
      k.box('satin', LP.C.enamel, 0.62, 0.8, 0.5, 0, 0.45, 0, 0, 0, 0, 0.01);
      k.box('satin', LP.C.black, 0.58, 0.06, 0.44, 0, 0.03, 0, 0, 0, 0, 0);
      k.box('metal', 0xaab5ba, 0.66, 0.03, 0.54, 0, 0.865, 0, 0, 0, 0, 0.006);
      for (const e of [-1, 1]) {
        k.box('satin', LP.C.enamelDark, 0.285, 0.7, 0.014, e * 0.15, 0.46, 0.254, 0, 0, 0, 0.005);
        k.rod('metal', LP.C.steel, [e * 0.04, 0.55, 0.285], [e * 0.04, 0.72, 0.285], 0.006, 7);
      }
      k.in(0, 0.88, -0.02, 0, 0, 0, () => RM.coffeeMachine(k));
    });
    this.collide(23.34, 0, -21.93, 23.9, 1.42, -21.27);
    this.mug(23.45, 0.88, -21.87);
    this.mug(23.47, 0.88, -21.32);
    // The lights: cold fittings, kept low so the tanks do the lighting; the table under its lamp
    for (const [x, z, on] of [[16.9, -15.6, 'on'], [19.1, -18.4, 'on'], [16.9, -18.4, 'dead'], [19.1, -15.6, 'half'], [20.0, -23.6, 'on'], [17.6, -21.6, 'half'], [13.4, -21.6, 'dead']] as [number, number, 'on' | 'dead' | 'half'][]) {
      this.put('off', x, 2.597, z, Math.PI / 2, (k) => LP.ceilingLight(k, on));
      if (on !== 'dead') this.glow('off', x, 2.2, z, 0xcfe8ff, on === 'on' ? 0.5 : 0.24, 3.0);
    }
    for (const [x, z, k, c] of [[18, -15.8, 2.5, 0xc4deff], [18, -18.6, 2.3, 0xc4deff], [15.4, -23.2, 3.6, 0xf0f6ff], [20.4, -23.4, 3.0, 0xcfe4ff]]) {
      const l = new THREE.PointLight(c, k, 7.5, 1.6);
      l.position.set(x, 2.3, z);
      this.group.add(l);
    }
    {
      const w0 = this.wp(18, -15.2);
      const w1 = this.wp(16.4, -15.4);
      const w2 = this.wp(16.6, -18.4);
      const w3 = this.wp(18, -19.3);
      const w4 = this.wp(19.6, -15.4);
      const w5 = this.wp(19.4, -18.4);
      const w6 = this.wp(18, -20.8);
      const w7 = this.wp(14.6, -21.6);
      const w8 = this.wp(17.4, -24.4);
      const w9 = this.wp(20.4, -24.0);
      const w10 = this.wp(19.2, -21.8);
      const link = (a: number, b: number): void => {
        this.waypoints[a].links.push(b);
        this.waypoints[b].links.push(a);
      };
      for (const [a, b] of [[w0, w1], [w1, w2], [w2, w3], [w0, w4], [w4, w5], [w5, w3], [w3, w6], [w6, w7], [w7, w8], [w8, w9], [w9, w10], [w10, w6]]) link(a, b);
    }

    // ============ The duct over the ceiling: up through the hatch, east, out over the boiler room
    this.duct(22.3, 2.7, -25.3, 28.2, -24.3, 1.18, ['x1'], [22.3, -25.3, 23.3, -24.3]);
    // Its end, hanging out into the boiler room's air: the grille gone, the drop under it
    const ductOut = this.kickGrille(28.18, 3.29, -24.8, 1.0, 1.16, true, V(1, 0, 0), V(29.6, 0.03, -24.5), 3);
    for (const x of [23.2, 25.4, 27.4]) {
      const l = new THREE.PointLight(0xffc890, 1.6, 3.5, 1.6);
      l.position.set(x, 3.45, -24.8);
      this.group.add(l);
    }
    // Hangers off the boiler room's roof
    for (const x of [25, 27.5]) {
      this.box(0.03, 0.27, 0.03, x, 4.065, -25.37, M.darkSteel);
      this.box(0.03, 0.27, 0.03, x, 4.065, -24.23, M.darkSteel);
    }

    // ============ R3 the boiler room: x 24..34, z −26..−14, tall
    this.room(24, -26, 34, -14, 4.2, M.concrete);
    this.wallX(-14, 23.9, 34.1, 4.2, [], M.wallDark);
    this.wallX(-26, 23.9, 34.1, 4.2, [], M.wallDark);
    // East wall: the way on, through a gap in the far corner behind the second boiler
    this.wallZ(34, -26, -14, 4.2, [[-25.8, -24.6, 0, 2.2]], M.wallDark);
    const maintDoor = this.kickDoor('z', 34, -25.8, -24.6, 'MAINT', 1);
    this.boiler(28.2, -18.3, 1.3, 3.0);
    this.boiler(31.6, -23.3, 1.2, 2.8);
    // Pipes everywhere: up the walls, along the roof, between the boilers
    this.pipeRun(V(24.32, 2.38, -26), V(24.32, 2.38, -14), 0.1);
    this.pipeRun(V(33.7, 3.2, -26), V(33.7, 3.2, -14), 0.09, M.copper);
    this.pipeRun(V(28.2, 3.6, -18.3), V(31.6, 3.6, -23.3), 0.1);
    for (const x of [24.75, 28.4, 29.7, 31.7]) this.pipeRun(V(x, 0, -14.18), V(x, 4.2, -14.18), 0.05);
    this.pipeRun(V(24.2, 3.3, -14.3), V(33.8, 3.3, -14.3), 0.07, M.copper);
    // A control panel, oil drums, a tool cart, a workbench
    this.box(1.4, 1.6, 0.4, 25.2, 0.8, -25.6, M.darkSteel, { solid: true, surface: 'metal' });
    for (let k = 0; k < 6; k++) this.box(0.06, 0.06, 0.02, 24.8 + (k % 3) * 0.3, 1.1 + Math.floor(k / 3) * 0.3, -25.39, this.sm({ color: 0x000000, emissive: [0x2aff5a, 0xff2a1a, 0xffaa2a][k % 3], emissiveIntensity: 2 }));
    for (const [x, z] of [
      [33.3, -15],
      [32.7, -15.2],
      [33.2, -15.8]
    ]) this.cyl(0.3, 0.3, 0.9, x, 0.45, z, M.red, { solid: true });
    this.box(1.8, 0.06, 0.7, 26.2, 0.9, -14.6, M.wood, { solid: true });
    this.box(1.7, 0.84, 0.6, 26.2, 0.44, -14.6, M.darkSteel, { solid: true });
    this.box(0.6, 0.9, 0.4, 30.5, 0.45, -15.0, M.red, { solid: true });
    this.light(26, 4.2, -21, 9, 12, true, 0xffb070);
    this.light(31, 4.2, -17, 8, 12, false, 0xffa060);
    // The boilers' fireboxes, glowing through their doors
    for (const [bx, bz, r] of [[28.2, -18.3, 1.3], [31.6, -23.3, 1.2]] as [number, number, number][]) {
      const fire = new THREE.PointLight(0xff6a1a, 4, 5, 1.6);
      fire.position.set(bx, 0.6, bz + r + 0.4);
      this.group.add(fire);
      this.box(0.5, 0.35, 0.02, bx, 0.55, bz + r + 0.01, this.sm({ color: 0x200800, emissive: 0xff5a10, emissiveIntensity: 2.2 }));
    }
    this.wpChain([
      [25.6, -16],
      [30.5, -16.5],
      [25.8, -21],
      [29.6, -25],
      [33, -19.5]
    ], true);

    // ============ H2 the pipe corridor: x 34..35.6, z −26..−3
    this.room(34, -26, 35.6, -3, 2.4, M.concrete);
    this.wallZ(35.6, -26, -3, 2.4, [], M.wallDark);
    this.wallZ(34, -14, -3, 2.4, [], M.wallDark);
    this.wallX(-26, 34, 35.7, 2.4, [], M.wallDark);
    this.pipeRun(V(35.4, 2.1, -26), V(35.4, 2.1, -3.6), 0.08);
    this.pipeRun(V(35.4, 1.7, -26), V(35.4, 1.7, -3.7), 0.05, M.copper);
    this.cyl(0.08, 0.08, 0.3, 35.4, 2.25, -3.6, M.pipe, { seg: 12 });
    this.cyl(0.05, 0.05, 0.7, 35.4, 2.05, -3.7, M.copper, { seg: 12 });
    this.light(34.8, 2.4, -14, 4, 7, true, 0xffd0a0);
    this.light(34.8, 2.4, -22, 3, 6, false, 0xffd0a0);

    // ============ R4 the records archive: x 25..36, z −3..7, aisles of shelving
    this.room(25, -3, 36, 7, 2.8, M.lino);
    this.wallX(-3, 24.9, 36.1, 2.8, [[34, 35.6, 0, 2.2]]);
    const recordsDoor = this.kickDoor('x', -3, 34.0, 35.6, 'RECORDS', 1, 4);
    this.wallZ(36, -3, 7, 2.8);
    this.wallZ(25, -3, 7.1, 2.8);
    for (const z of [-0.6, 1.9, 4.4]) {
      this.shelving(26.6, z, 3.4, false);
      this.shelving(31.0, z, 4.2, false);
    }
    this.board(35.88, 1.5, 0, -Math.PI / 2, 1.6, 1.0, ['RECORDS — B WING', 'RETENTION: FOREVER', 'NO FOOD OR DRINK'], 'notice');
    this.box(0.5, 0.4, 0.4, 30.0, 0.2, 3.1, M.cardboard, { solid: true, ry: 0.5 });
    this.scatter(30.3, 3.2, 1.4, 14);
    this.scatter(33.2, -1.8, 1.0, 8);
    for (const [x, z] of [
      [28, 0.6],
      [33, 0.6],
      [28, 5.7],
      [33, 3.2]
    ])
      this.light(x, 2.8, z, 4.6, 8, Math.random() < 0.4, 0xf0f0e0);
    this.wpChain([
      [34.8, -2],
      [30.3, -1.9],
      [26.0, 0.65],
      [30.3, 3.15],
      [34.5, 5.7],
      [26.2, 5.7]
    ]);
    this.camera(35.8, 2.6, 6.8, Math.PI * 0.25);

    // ============ R5 the security lounge: x 17..25, z 0..8. The night shift's room: the camera
    // feeds on one wall, a couch and an armchair in front of them, the coffee, the guns racked
    // (and lying about) — and its door shut on the records room
    this.room(17, 0, 25, 8, 2.7, M.carpet);
    this.wallX(0, 16.9, 25.1, 2.7, [[19.4, 20.6, 0, 2.2]]);
    // Its back door, in the south wall: through to the lobby of the tower's lifts (shut till the lounge is quiet)
    const roofDoor = this.door(false, 0, 19.4, 20.6, 'LIFTS');
    const tower = this.liftLobby();
    this.wallZ(17, 0, 8, 2.7, [], M.wallDark);
    // (its north wall is the stores', with the door in it)
    const loungeDoor = this.kickDoor('x', 8, 22.6, 23.8, 'SECURITY', -1, 5);
    // The monitor wall: two rows of three, in a steel frame, feeds the scene keeps moving
    const loungeFeeds: Level17Data["lounge"]["feeds"] = [];
    this.box(0.06, 1.62, 3.98, 17.13, 1.72, 3.6, M.black);
    for (let k = 0; k < 6; k++) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 150;
      const g = c.getContext('2d')!;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      loungeFeeds.push({ tex, g, k });
      drawFeed(g, k, 0);
      tex.needsUpdate = true;
      const scr = this.plane(1.22, 0.7, 17.17, 1.35 + Math.floor(k / 3) * 0.76, 2.3 + (k % 3) * 1.3, new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.3 }), 0, Math.PI / 2);
      this.live.add(scr);
      this.tvScreen(scr);
    }
    // The console under it: keyboards, a phone, the radio base, the mugs
    this.box(0.8, 0.05, 4.2, 17.55, 0.755, 3.6, M.deskTop, { solid: true });
    this.box(0.04, 0.72, 4.1, 17.93, 0.37, 3.6, M.darkSteel);
    this.box(0.7, 0.72, 0.04, 17.55, 0.37, 1.52, M.darkSteel);
    this.box(0.7, 0.72, 0.04, 17.55, 0.37, 5.68, M.darkSteel);
    for (const z of [2.3, 3.6, 4.9]) this.box(0.16, 0.02, 0.44, 17.78, 0.79, z, M.plastic);
    this.phone(17.5, 0.78, 5.4, Math.PI / 2);
    this.box(0.3, 0.12, 0.2, 17.45, 0.84, 1.85, M.black);
    this.cyl(0.006, 0.006, 0.3, 17.4, 1.05, 1.82, M.black, { seg: 5 });
    this.mug(17.7, 0.78, 3.0);
    this.mug(17.68, 0.78, 4.35);
    this.snack(17.6, 0.78, 2.7);
    this.chair(18.62, 4.25, Math.PI / 2);
    // The couch, facing the screens; the coffee table in front of it, the night's pizza on it
    this.box(0.85, 0.42, 2.6, 21.0, 0.21, 2.3, M.fabric, { solid: true });
    this.box(0.75, 0.1, 1.22, 20.97, 0.47, 1.67, M.fabric);
    this.box(0.75, 0.1, 1.22, 20.97, 0.47, 2.93, M.fabric);
    this.box(0.22, 0.62, 2.6, 21.33, 0.73, 2.3, M.fabric, { solid: true });
    for (const z of [0.95, 3.65]) this.box(0.85, 0.62, 0.16, 21.0, 0.31, z, M.fabric, { solid: true });
    this.box(0.7, 0.04, 1.4, 19.65, 0.42, 2.3, M.wood, { solid: true });
    for (const [dx, dz] of [[-0.3, -0.65], [0.3, -0.65], [-0.3, 0.65], [0.3, 0.65]]) this.box(0.04, 0.4, 0.04, 19.65 + dx, 0.2, 2.3 + dz, M.darkSteel);
    this.box(0.42, 0.04, 0.42, 19.6, 0.46, 2.75, M.cardboard, { ry: 0.2 });
    this.box(0.4, 0.04, 0.4, 19.62, 0.5, 2.78, M.cardboard, { ry: 0.35 });
    this.snack(19.75, 0.44, 1.8);
    this.snack(19.45, 0.44, 2.55);
    this.mug(19.85, 0.44, 2.1);
    for (let k = 0; k < 7; k++) this.box(0.06, 0.003, 0.09, 19.5 + Math.random() * 0.3, 0.442 + k * 0.0035, 2.2 + Math.random() * 0.3, M.beige, { ry: Math.random() * 3 });
    // The armchair in the corner, angled at the screens, a lamp behind it
    const armYaw = 1.19;
    this.armchair(19.35, 6.25, armYaw);
    this.cyl(0.16, 0.2, 0.04, 18.1, 0.02, 7.45, M.darkSteel);
    this.cyl(0.015, 0.015, 1.5, 18.1, 0.77, 7.45, M.darkSteel, { seg: 6 });
    this.cyl(0.14, 0.2, 0.22, 18.1, 1.58, 7.45, M.beige, { seg: 14 });
    // The gun rack on the north wall
    this.box(2.0, 0.08, 0.16, 20.6, 0.3, 7.82, M.wood);
    this.box(2.0, 0.06, 0.1, 20.6, 1.35, 7.85, M.wood);
    this.box(2.1, 1.4, 0.03, 20.6, 0.95, 7.885, M.darkSteel);
    const rackGuns: THREE.Group[] = [];
    for (const x of [19.95, 20.6, 21.25]) {
      const a = rackAK();
      a.position.set(x, 0.36, 7.78);
      a.rotation.set(Math.PI / 2 - 0.08, 0, 0);
      this.group.add(a);
      this.live.add(a);
      rackGuns.push(a);
    }
    // The kitchenette in the south-east corner: counter, the coffee machine, the fridge
    this.box(2.0, 0.9, 0.6, 24.0, 0.45, 0.32, M.beige, { solid: true });
    this.box(2.04, 0.04, 0.64, 24.0, 0.92, 0.32, M.deskTop);
    this.box(0.32, 0.42, 0.3, 24.35, 1.15, 0.3, M.black);
    this.box(0.18, 0.02, 0.14, 24.35, 0.95, 0.42, M.darkSteel);
    this.cyl(0.07, 0.06, 0.16, 24.35, 1.03, 0.36, this.sm({ color: 0x2a1408, roughness: 0.2, metalness: 0.2 }), { seg: 12 });
    this.mug(23.75, 0.94, 0.3);
    this.box(0.7, 1.75, 0.68, 22.55, 0.875, 0.36, M.beige, { solid: true, surface: 'metal' });
    this.box(0.02, 0.5, 0.03, 22.86, 1.2, 0.71, M.steel);
    this.board(17.15, 1.0, 6.6, Math.PI / 2, 0.9, 0.6, ['NIGHT SHIFT', 'NO NAPPING', 'R. — SHOOT ON SIGHT'], true);
    // The dining table, a chair pushed back from it
    this.box(1.2, 0.05, 0.8, 23.0, 0.745, 3.1, M.wood, { solid: true });
    for (const [dx, dz] of [[-0.55, -0.35], [0.55, -0.35], [-0.55, 0.35], [0.55, 0.35]]) this.box(0.05, 0.72, 0.05, 23.0 + dx, 0.36, 3.1 + dz, M.darkSteel);
    this.chair(23.0, 4.35, Math.PI);
    this.snack(23.3, 0.77, 3.0);
    this.mug(22.6, 0.77, 3.3);
    // Cameras in the corners, a dim ceiling lamp; the screens' own glow does most of it
    this.camera(17.2, 2.6, 0.2, -Math.PI * 0.25);
    this.light(21.5, 2.7, 4.0, 2.6, 7, true, 0xffe8c8);
    {
      const glowL = new THREE.PointLight(0x7aa8ff, 3.2, 6.5, 1.6);
      glowL.position.set(18.2, 1.7, 3.6);
      this.group.add(glowL);
      const lampL = new THREE.PointLight(0xffc888, 2.2, 4.5, 1.6);
      lampL.position.set(18.1, 1.45, 7.3);
      this.group.add(lampL);
    }
    this.wpChain([
      [24.2, 5.6],
      [22.0, 5.4],
      [19.6, 4.4],
      [18.8, 1.2],
      [22.0, 1.4],
      [24.0, 2.0]
    ], true);
    const tableGun = droppedAK();
    tableGun.position.set(19.75, 0.43, 2.0);
    tableGun.rotation.y = 0.3;
    const diningGun = droppedAK();
    diningGun.position.set(22.75, 0.77, 2.95);
    diningGun.rotation.y = -1.3;
    const consoleGun = rackAK();
    consoleGun.position.set(17.62, 0.02, 6.0);
    consoleGun.rotation.set(Math.PI / 2 - 0.25, 0, 0);
    for (const g of [tableGun, diningGun, consoleGun]) {
      this.group.add(g);
      this.live.add(g);
    }
    const loungeGuards: LoungeGuard[] = [
      { pos: V(20.42, 0, 1.67), yaw: Math.PI / 2, act: 'couch', gun: tableGun, gunAt: V(20.05, 0, 1.95) },
      { pos: V(20.42, 0, 2.93), yaw: Math.PI / 2, act: 'dive', gun: null, gunAt: null },
      { pos: V(18.95, 0, 6.05), yaw: armYaw, act: 'armchair', gun: rackGuns[1], gunAt: V(20.6, 0, 7.2) },
      { pos: V(18.2, 0, 4.25), yaw: Math.PI / 2, act: 'console', gun: consoleGun, gunAt: V(18.0, 0, 6.05) },
      { pos: V(24.2, 0, 1.05), yaw: 0, act: 'coffee', gun: null, gunAt: null },
      { pos: V(23.0, 0, 3.92), yaw: 0, act: 'table', gun: diningGun, gunAt: V(22.75, 0, 3.75) }
    ];
    // ============ R6 the canteen: x 25..41, z 7..21, through the records room's north door
    const eatWall = takesGlow(new THREE.MeshStandardMaterial({ map: canteenWallTex(), color: 0xd2c6b2, roughness: 0.6 }));
    const eatFloor = reflects(takesGlow(floorMat('quarry', 0.38)), 0.16);
    eatFloor.color.setHex(0xc6b8a8);
    const eatCeiling = takesGlow(new THREE.MeshStandardMaterial({ map: ceilingTex([178, 168, 146]), roughness: 0.92 }));
    this.room(25, 7, 41, 21, 3.2, eatFloor, [], { region: 'canteen', ceiling: eatCeiling });
    this.sheet('canteen', eatWall, '+z', 7.104, 25.1, 0, 40.9, 3.2, [[33.6, 0, 34.8, 2.2]], 2.4);
    this.sheet('canteen', eatWall, '-z', 20.896, 25.1, 0, 40.9, 3.2, [], 2.4);
    this.sheet('canteen', eatWall, '+x', 25.104, 7.1, 0, 20.9, 3.2, [[15, 0, 16.2, 2.2]], 2.4);
    this.sheet('canteen', eatWall, '-x', 40.896, 7.1, 0, 20.9, 3.2, [[11.1, 1.0, 13.7, 2.55], [16.4, 1.0, 18.6, 2.55], [18.9, 1.0, 20.6, 2.55]], 2.4);
    this.wallX(7, 24.9, 41.1, 3.2, [[33.6, 34.8, 0, 2.2]]);
    this.wallX(21, 24.9, 41.1, 3.2);
    // Its east wall: three windows on to the city at night
    const CW: [number, number][] = [[11.1, 13.7], [16.4, 18.6], [18.9, 20.6]];
    this.wallZ(41, 7, 21, 3.2, CW.map(([a, b]) => [a, b, 1.0, 2.55] as [number, number, number, number]));
    for (const [a0, a1] of CW) {
      const pane = new BreakableGlass(a1 - a0, 1.55, 'z');
      pane.group.position.set(41, 1.775, (a0 + a1) / 2);
      this.group.add(pane.group);
      this.shootables.push(pane.mesh);
      this.glassPanes.push(pane);
      pane.colliderIndex = this.colliders.length;
      this.colliders.push({ box: new THREE.Box3(V(40.94, 1.0, a0), V(41.06, 2.55, a1)), glass: pane });
      // Sill and frame
      this.box(0.3, 0.05, a1 - a0 + 0.1, 40.85, 0.99, (a0 + a1) / 2, M.darkSteel);
      for (const z of [a0, a1]) this.box(0.22, 1.6, 0.05, 41, 1.775, z, M.darkSteel);
      this.box(0.22, 0.05, a1 - a0, 41, 2.56, (a0 + a1) / 2, M.darkSteel);
      // A blind half down in the first
      if (a0 === CW[0][0]) for (let k = 0; k < 9; k++) this.box(0.02, 0.03, a1 - a0 - 0.06, 40.83, 2.5 - k * 0.055, (a0 + a1) / 2, M.beige, { rz: 0.5 });
    }
    // Outside: the city at night, built (towers with their windows lit, the street far below with its
    // lamps and traffic, this building's own face under the windows), the sky behind it all. Out of
    // the bake, culled with the canteen; a handful of meshes in all
    {
      const STREET = -16;
      // Windows: one texture of a facade, 8 floors by 8 bays, lit at random; repeated up each tower
      const win = canvas(256, 256, (g) => {
        g.fillStyle = '#0a0c12';
        g.fillRect(0, 0, 256, 256);
        for (let fy = 0; fy < 8; fy++)
          for (let fx = 0; fx < 8; fx++) {
            const r = Math.random();
            g.fillStyle = r < 0.3 ? `rgba(255,${200 + Math.floor(Math.random() * 40)},140,0.95)` : r < 0.4 ? 'rgba(170,205,255,0.9)' : r < 0.45 ? 'rgba(255,240,220,0.6)' : '#141822';
            g.fillRect(fx * 32 + 6, fy * 32 + 8, 20, 18);
            if (r < 0.45 && Math.random() < 0.4) {
              g.fillStyle = 'rgba(0,0,0,0.35)';
              g.fillRect(fx * 32 + 6, fy * 32 + 8, 20, 6 + Math.random() * 10);
            }
          }
        // Floor lines
        g.fillStyle = '#05060a';
        for (let fy = 0; fy < 8; fy++) g.fillRect(0, fy * 32, 256, 3);
      });
      win.wrapS = win.wrapT = THREE.RepeatWrapping;
      win.anisotropy = 8;
      const towers: THREE.BufferGeometry[] = [];
      const tower = (x: number, z: number, w: number, d: number, h: number, base = STREET): void => {
        const g = new THREE.BoxGeometry(w, h, d);
        const uv = g.getAttribute('uv') as THREE.BufferAttribute;
        // Faces: +x, −x, +y, −y, +z, −z (four corners each); a bay every 4m, a floor every 3.5m
        const ox = Math.floor(Math.random() * 8) / 8;
        const oy = Math.floor(Math.random() * 8) / 8;
        for (let f = 0; f < 6; f++) {
          const across = f < 2 ? d : w;
          for (let k = 0; k < 4; k++) {
            const i = f * 4 + k;
            if (f === 2 || f === 3) uv.setXY(i, 0.01, 0.01);
            else uv.setXY(i, ox + (uv.getX(i) * across) / 2.4 / 8, oy + (uv.getY(i) * h) / 3.2 / 8);
          }
        }
        g.translate(x, base + h / 2, z);
        towers.push(g);
        // A red light on top of some
        if (h > 40 && Math.random() < 0.6) towers.push(new THREE.BoxGeometry(0.8, 0.8, 0.8).translate(x, base + h + 0.4, z));
      };
      // Across the street: a row close in, then the towers behind, then the far skyline
      for (let z = -30; z < 70; z += 13 + Math.random() * 6) tower(76 + Math.random() * 5, z, 8 + Math.random() * 5, 9 + Math.random() * 4, 14 + Math.random() * 24);
      for (let z = -60; z < 100; z += 15 + Math.random() * 10) tower(104 + Math.random() * 14, z, 14 + Math.random() * 10, 14 + Math.random() * 8, 40 + Math.random() * 70);
      for (let z = -140; z < 180; z += 22 + Math.random() * 16) tower(170 + Math.random() * 40, z, 20 + Math.random() * 14, 20, 60 + Math.random() * 110);
      const winMat = new THREE.MeshBasicMaterial({ map: win, fog: false });
      const city = new THREE.Mesh(mergeGeometries(towers.map((g) => (g.index ? g.toNonIndexed() : g)), false)!, winMat);
      this.group.add(city);
      this.live.add(city);
      this.toRegionNamed.push([city, 'canteen']);
      // The street down below: dark road, pavements, the lamps along it, cars' lights going by
      const street = canvas(256, 1024, (g) => {
        g.fillStyle = '#0c0d10';
        g.fillRect(0, 0, 256, 1024);
        g.fillStyle = '#1a1b20';
        g.fillRect(0, 0, 40, 1024);
        g.fillRect(216, 0, 40, 1024);
        g.fillStyle = 'rgba(230,220,180,0.55)';
        for (let y = 0; y < 1024; y += 64) g.fillRect(126, y, 4, 34);
        // Pools of lamp-light on it
        for (let y = 40; y < 1024; y += 128)
          for (const x of [40, 216]) {
            const r = g.createRadialGradient(x, y, 0, x, y, 70);
            r.addColorStop(0, 'rgba(255,190,110,0.45)');
            r.addColorStop(1, 'rgba(255,190,110,0)');
            g.fillStyle = r;
            g.fillRect(x - 70, y - 70, 140, 140);
          }
      });
      const road = new THREE.Mesh(new THREE.PlaneGeometry(40, 240), new THREE.MeshBasicMaterial({ map: street, fog: false }));
      road.rotation.x = -Math.PI / 2;
      road.position.set(61, STREET, 20);
      const glow = new THREE.MeshBasicMaterial({ color: 0xffd8a0, fog: false });
      const lamps: THREE.BufferGeometry[] = [];
      for (let z = -100; z < 140; z += 16)
        for (const x of [43, 73.5]) {
          lamps.push(new THREE.BoxGeometry(0.12, 6, 0.12).translate(x, STREET + 3, z));
          lamps.push(new THREE.BoxGeometry(0.5, 0.18, 0.3).translate(x + (x < 50 ? 0.6 : -0.6), STREET + 6, z));
        }
      const lampPosts = new THREE.Mesh(mergeGeometries(lamps, false)!, glow);
      // Cars: pairs of lights, white coming, red going, strung along the lanes (the scene slides them)
      const carGeo: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 14; i++) {
        const lane = i % 2;
        const z = -100 + Math.random() * 240;
        const x = lane ? 56.5 : 65.5;
        for (const s of [-1, 1]) carGeo.push(new THREE.BoxGeometry(0.35, 0.25, 0.1).translate(x + s * 0.6, STREET + 0.6, z));
      }
      const cars = new THREE.Mesh(mergeGeometries(carGeo, false)!, new THREE.MeshBasicMaterial({ color: 0xfff0d0, fog: false }));
      cars.userData.cars = true;
      // This building's own face under the windows, and the next floors' windows down it
      const face = canvas(256, 512, (g) => {
        g.fillStyle = '#1a1c22';
        g.fillRect(0, 0, 256, 512);
        for (let fy = 0; fy < 8; fy++) {
          g.fillStyle = fy % 3 === 1 ? 'rgba(255,214,150,0.5)' : '#0c0e14';
          g.fillRect(20, fy * 64 + 18, 216, 30);
        }
      });
      face.wrapS = face.wrapT = THREE.RepeatWrapping;
      face.repeat.set(4, 2);
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 19), new THREE.MeshBasicMaterial({ map: face, fog: false }));
      wall.rotation.y = Math.PI / 2;
      wall.position.set(41.3, STREET + 9.5 - 0.5, 14);
      // The sky: dark to the top, the city's glow at the bottom, stars
      const skyT = canvas(1024, 512, (g) => {
        const sky = g.createLinearGradient(0, 0, 0, 512);
        sky.addColorStop(0, '#03050a');
        sky.addColorStop(0.55, '#0a1022');
        sky.addColorStop(0.85, '#2a1e30');
        sky.addColorStop(1, '#3a2630');
        g.fillStyle = sky;
        g.fillRect(0, 0, 1024, 512);
        for (let i = 0; i < 220; i++) {
          g.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.6})`;
          g.fillRect(Math.random() * 1024, Math.random() * 280, 1.5, 1.5);
        }
        g.fillStyle = 'rgba(230,236,255,0.9)';
        g.beginPath();
        g.arc(760, 90, 18, 0, Math.PI * 2);
        g.fill();
      });
      const sky = new THREE.Mesh(new THREE.PlaneGeometry(900, 360), new THREE.MeshBasicMaterial({ map: skyT, fog: false, depthWrite: false }));
      sky.rotation.y = -Math.PI / 2;
      sky.position.set(320, 120, 20);
      sky.renderOrder = -1;
      for (const o of [road, lampPosts, cars, wall, sky]) {
        this.group.add(o);
        this.live.add(o);
        this.toRegionNamed.push([o, 'canteen']);
      }
    }
    this.wallZ(25, 6.9, 21.1, 3.2, [[15, 16.2, 0, 2.2]]);
    const canteenDoor = this.kickDoor('x', 7, 33.6, 34.8, 'CANTEEN', 1, 6);
    // The tables in three rows of three, pillars between them
    [30.75, 35.25].forEach((x, i) => [11.8, 15.0].forEach((z, j) => {
      this.putRoom('canteen', x, 0, z, 0, (k) => RM.pillar(k, 3.2, i * 2 + j));
      const c = this.collide(x - 0.25, 0, z - 0.25, x + 0.25, 3.2, z + 0.25);
      this.occluders.push(this.hidden(c.box));
      for (const [dx, dz] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) this.glow('canteen', x + dx, 3.02, z + dz, 0xffb868, 0.1, 1.5);
    }));
    const tableAt: [number, number][] = [];
    for (const x of [28.5, 33, 37.5]) for (const z of [10.2, 13.4, 16.4]) tableAt.push([x, z]);
    tableAt.forEach(([x, z], i) => this.canteenTable(x, z, i === 1 ? 4 : i === 6 ? 0 : -1));
    // The serving counter along the north wall: steel, the sneeze glass, the trays of food under heat lamps
    const wells = Array.from({ length: 8 }, (_, k) => 28.6 + k * 1.1);
    this.putRoom('canteen', 32.5, 0, 19.85, Math.PI, (k) => RM.servery(k, wells.map((x) => 32.5 - x)));
    this.collide(28, 0, 19.425, 37, 0.96, 20.275);
    wells.forEach((x, k) => {
      this.foodSpecs.push({ round: false, p: V(x, 0.99, 19.95), s: V(0.86, 0.05, 0.46), ry: 0, color: [0xc8862a, 0x8a3416, 0x5a8a2a, 0xe0cc94, 0xa8481a][k % 5] });
      this.glow('canteen', x, 1.5, 19.9, 0xff9a4a, 0.34, 1.7);
      this.glow('canteen', x, 0.9, 19.3, 0xffb060, 0.05, 1.0);
    });
    this.putRoom('canteen', 32.5, 0, 20.896, Math.PI, (k) => RM.kitchen(k, 9));
    for (const x of [28.95, 30.15, 34.85, 36.05]) this.glow('canteen', x, 2.0, 20.45, 0xfff0d0, 0.3, 2.0);
    this.board(32.5, 2.62, 20.88, Math.PI, 2.6, 0.72, ['TODAY', 'CHICKEN CURRY|3.50', 'CHIPS|1.20', 'SOUP OF THE DAY|2.00', 'THE USUAL|2.80'], 'menu');
    // The stand of trays at the counter's end; the drinks fridge, lit; the hot drinks by the way in
    this.putRoom('canteen', 27.2, 0, 19.9, Math.PI, (k) => RM.trayStand(k));
    this.collide(26.85, 0, 19.65, 27.55, 0.92, 20.15);
    this.putRoom('canteen', 25.98, 0, 20.5, Math.PI, (k) => RM.drinksFridge(k));
    this.collide(25.53, 0, 20.12, 26.43, 1.95, 20.9);
    this.glow('canteen', 25.98, 1.1, 19.85, 0xa8dcff, 0.42, 2.4);
    this.putRoom('canteen', 27.6, 0, 7.43, 0, (k) => RM.drinksStation(k));
    this.collide(26.48, 0, 7.1, 28.72, 0.92, 7.75);
    // The vending machines on the east wall, the TV over the far end
    ([[9.0, 0xa81c16, 'snax', 0xffe0b0], [10.2, 0x1c469c, 'fizz', 0xa8ccff]] as [number, number, 'snax' | 'fizz', number][]).forEach(([z, col, name, c], i) => {
      this.putRoom('canteen', 40.5, 0, z, -Math.PI / 2, (k) => RM.vending(k, col, name, 21 + i * 8));
      this.collide(40.08, 0, z - 0.5, 40.9, 1.9, z + 0.5);
      this.glow('canteen', 39.75, 1.25, z, c, 0.4, 2.4);
    });
    const tvC = document.createElement('canvas');
    tvC.width = 256;
    tvC.height = 144;
    const tvG = tvC.getContext('2d')!;
    const tvTex = new THREE.CanvasTexture(tvC);
    tvTex.colorSpace = THREE.SRGBColorSpace;
    drawTV(tvG, 0);
    tvTex.needsUpdate = true;
    this.box(0.08, 0.72, 1.24, 40.92, 2.1, 15.2, M.black);
    {
      const scr = this.plane(1.14, 0.64, 40.87, 2.1, 15.2, new THREE.MeshStandardMaterial({ map: tvTex, emissive: 0xffffff, emissiveMap: tvTex, emissiveIntensity: 0.95, roughness: 0.3 }), 0, -Math.PI / 2);
      this.live.add(scr);
      this.tvScreen(scr);
    }
    // Where the trays go, a mop in its bucket, the board that says so, plants, a clock, what they're told to do
    this.putRoom('canteen', 25.104, 0, 12.4, Math.PI / 2, (k) => RM.trayBin(k));
    this.collide(25.1, 0, 12.05, 25.6, 1.12, 12.75);
    this.putRoom('canteen', 40.896, 0, 14.35, -Math.PI / 2, (k) => RM.trayBin(k));
    this.collide(40.4, 0, 14.0, 40.9, 1.12, 14.7);
    this.putRoom('canteen', 38.8, 0, 8.0, 0.4, (k) => RM.mopBucket(k));
    this.putRoom('canteen', 37.7, 0, 8.5, 0.5, (k) => RM.wetSign(k));
    this.putRoom('canteen', 25.104, 2.55, 13.4, Math.PI / 2, (k) => RM.wallClock(k));
    (['hands', 'spill', 'greens', 'shift'] as const).forEach((n, i) => {
      const [x, z, ry] = [[30.6, 7.104, 0], [32.0, 7.104, 0], [36.6, 7.104, 0], [25.104, 18.2, Math.PI / 2]][i];
      this.putRoom('canteen', x, 1.72, z, ry, (k) => RM.framed(k, n, 0.56));
    });
    // A tray dropped on the floor by the door, its dinner across the tiles
    this.putRoom('canteen', 33.1, 0, 8.6, 0.7, (k) => {
      k.in(0, 0.03, 0, Math.PI - 0.06, 0, 0, () => k.box('satin', 0x6a3a22, 0.44, 0.012, 0.33, 0, 0, 0, 0, 0, 0, 0.004));
      k.turn('satin', 0xe8e6dc, [[0, 0], [0.07, 0.002], [0.118, 0.014], [0.116, 0.018], [0.07, 0.007], [0, 0.006]], 0.34, 0.001, 0.3, 18);
      k.add('fluid', 0x7a3a12, new THREE.CircleGeometry(0.17, 22), 0.2, 0.006, 0.16, -Math.PI / 2, 0, 0, 1.4, 1, 1);
      for (let i = 0; i < 9; i++) k.ball('satin', [0x9a4a16, 0xc8862a, 0x5a7a2a][i % 3], 0.014 + (i % 3) * 0.005, 0.2 + Math.cos(i * 2.4) * 0.05 * (1 + (i % 4)), 0.012, 0.16 + Math.sin(i * 2.4) * 0.04 * (1 + (i % 3)), 1.2, 0.7, 1, 7);
    });
    this.plantPot(25.6, 7.6);
    this.plantPot(40.4, 20.4);
    this.board(25.12, 1.65, 10.2, Math.PI / 2, 1.2, 0.8, ['STAFF NOTICE', 'WASH YOUR CUPS', 'BOSS: NO-ONE IN', 'AFTER 2AM'], true);
    this.scatter(30.5, 14.5, 1.5, 8);
    this.scatter(36, 11, 1.2, 6);
    // The lights: an enamel lamp hung over every table, warm; the kitchen's end cooler; the city's blue in at the windows
    tableAt.forEach(([x, z]) => {
      this.putRoom('canteen', x, 1.98, z, 0, (k) => RM.pendant(k, 1.217));
      this.glow('canteen', x, 1.94, z, 0xffc078, 1.15, 3.1);
      this.glow('canteen', x, 1.2, z, 0xffc078, 0.12, 2.6);
    });
    for (const x of [28.8, 32.5, 36.2]) {
      this.putRoom('canteen', x, 3.197, 18.5, 0, (k) => RM.troffer(k, true));
      this.glow('canteen', x, 2.85, 18.5, 0xffeccc, 0.42, 3.2);
    }
    for (const [x, z] of [[30.75, 8.5], [35.25, 8.5], [39.6, 12.4], [26.4, 11.8]]) this.putRoom('canteen', x, 3.197, z, 0, (k) => RM.troffer(k, true));
    for (const [x, z] of [[30.75, 8.5], [35.25, 8.5], [39.6, 12.4], [26.4, 11.8]]) this.glow('canteen', x, 2.8, z, 0xffe4c0, 0.42, 3.4);
    for (const [x, z] of [[28.5, 11.8], [37.5, 14.9], [33, 18.4 - 3.5]]) this.putRoom('canteen', x, 3.197, z, 0, (k) => RM.diffuser(k));
    for (const z of [9.1, 17.6]) this.putRoom('canteen', 33, 3.2, z, 0, (k) => RM.sprinklers(k, 15.4, 0.12));
    for (const [z, w] of [[12.4, 1], [17.5, 0.9], [19.75, 0.7]]) {
      this.glow('canteen', 40.7, 1.9, z, 0x5a8aff, 0.4 * w, 3.4);
      this.glow('canteen', 39.8, 1.2, z, 0x5a8aff, 0.12 * w, 2.8);
    }
    this.glow('canteen', 40.2, 2.1, 15.2, 0x9ab8ff, 0.16, 2.6);
    for (const [x, z, k, c] of [[29.4, 11.4, 5.2, 0xffd2a0], [36.6, 11.4, 5.2, 0xffd2a0], [29.4, 16.0, 4.6, 0xffd2a0], [36.6, 16.0, 4.6, 0xffd2a0], [32.5, 18.6, 4.2, 0xffe6c4]]) {
      const l = new THREE.PointLight(c, k, 11, 1.5);
      l.position.set(x, 2.5, z);
      this.group.add(l);
    }
    // A vent in the ceiling over the aisle between the tables: its grille (it comes down), the duct's dark mouth over it
    const ventAt = V(33, 3.2, 11.8);
    {
      this.box(0.78, 0.02, 0.78, ventAt.x, 3.195, ventAt.z, M.black);
      this.box(0.86, 0.03, 0.06, ventAt.x, 3.185, ventAt.z - 0.42, M.darkSteel);
      this.box(0.86, 0.03, 0.06, ventAt.x, 3.185, ventAt.z + 0.42, M.darkSteel);
      this.box(0.06, 0.03, 0.86, ventAt.x - 0.42, 3.185, ventAt.z, M.darkSteel);
      this.box(0.06, 0.03, 0.86, ventAt.x + 0.42, 3.185, ventAt.z, M.darkSteel);
    }
    const ventGrille = new THREE.Group();
    {
      const parts: THREE.BufferGeometry[] = [];
      for (const s of [-1, 1]) {
        parts.push(new THREE.BoxGeometry(0.76, 0.025, 0.04).translate(0, 0, s * 0.36));
        parts.push(new THREE.BoxGeometry(0.04, 0.025, 0.76).translate(s * 0.36, 0, 0));
      }
      for (let k = -3; k <= 3; k++) parts.push(new THREE.BoxGeometry(0.7, 0.012, 0.03).rotateX(0.6).translate(0, 0, k * 0.095));
      const m = new THREE.Mesh(mergeGeometries(parts, false)!, this.sm({ color: 0xb8bcc0, roughness: 0.5, metalness: 0.6 }));
      ventGrille.add(m);
      ventGrille.position.set(ventAt.x, 3.165, ventAt.z);
      this.group.add(ventGrille);
      this.live.add(ventGrille);
      this.live.add(m);
      this.toRegionNamed.push([ventGrille, 'canteen']);
    }
    this.wpChain([
      [34.2, 8.2],
      [31, 11.8],
      [26.5, 13.4],
      [31, 15],
      [35.3, 18.2],
      [39.5, 13.4],
      [35.3, 11.8]
    ], true);

    // ============ R7 the stores: x 12..25, z 8..24, tall, the warehouse under the B wing
    this.room(12, 8, 25, 24, 4.6, M.epoxy);
    this.wallX(8, 11.9, 25.1, 4.6, [[22.6, 23.8, 0, 2.2]], M.wallDark);
    this.wallX(24, 11.9, 25.1, 4.6, [[16.1, 20.3, 0, 3.6]], M.wallDark);
    this.wallZ(12, 8, 24, 4.6, [], M.wallDark);
    this.wallZ(25, 21, 24.1, 4.6, [], M.wallDark);
    const storesDoor = this.kickDoor('z', 25, 15, 16.2, 'STORES', -1, 7);
    // (its east wall above the canteen's, up to its own roof)
    this.span(24.9, 3.2, 7.9, 25.1, 4.6, 21.1, M.wallDark);
    // Pallet racking: three runs, orange uprights, blue beams, three levels of pallets
    for (const z of [12, 16, 20]) this.palletRack(13.6, z, 7.8);
    // The roller door on the north wall: its curtain of slats hung from the drum over it (the scene rolls it up)
    const rollDoor = new THREE.Group();
    {
      const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(4.2, 3.6, 0.06).translate(0, -1.8, 0)];
      for (let k = 0; k < 18; k++) parts.push(new THREE.BoxGeometry(4.2, 0.03, 0.03).translate(0, -0.1 - k * 0.2, -0.05));
      parts.push(new THREE.BoxGeometry(4.2, 0.1, 0.1).translate(0, -3.55, -0.02));
      const curtain = new THREE.Mesh(mergeGeometries(parts, false)!, M.steel);
      curtain.userData.surface = 'metal';
      rollDoor.add(curtain);
      rollDoor.position.set(18.2, 3.6, 24.0);
      this.group.add(rollDoor);
      this.live.add(rollDoor);
      this.live.add(curtain);
      this.toRegionNamed.push([rollDoor, 'stores']);
      this.shootables.push(curtain);
      this.occluders.push(curtain);
    }
    this.box(4.6, 0.36, 0.42, 18.2, 3.8, 23.86, M.darkSteel);
    for (const s of [-1, 1]) this.box(0.12, 3.6, 0.18, 18.2 + s * 2.16, 1.8, 23.92, M.darkSteel);
    this.box(0.16, 0.24, 0.1, 15.7, 1.4, 23.86, M.yellow);
    this.box(0.05, 0.05, 0.02, 15.7, 1.45, 23.8, this.sm({ color: 0x003000, emissive: 0x2aff4a, emissiveIntensity: 1.2 }));
    this.box(0.05, 0.05, 0.02, 15.7, 1.35, 23.8, this.sm({ color: 0x400000, emissive: 0xff2a1a, emissiveIntensity: 1.2 }));
    // Hazard stripes on the floor under it
    for (let k = 0; k < 9; k++) this.box(0.22, 0.004, 0.4, 16.3 + k * 0.48, 0.003, 23.6, k % 2 ? M.black : M.yellow, { ry: 0.6 });
    // The loading bay outside it: concrete, a lamp, a pallet or two, its own shutter to the yard shut
    this.room(15.3, 24.1, 21.1, 31, 4.6, M.concrete);
    this.wallZ(15.3, 24.1, 31, 4.6, [], M.wallDark);
    this.wallZ(21.1, 24.1, 31, 4.6, [], M.wallDark);
    this.wallX(31, 15.2, 21.2, 4.6, [], M.wallDark);
    this.box(4.8, 3.8, 0.1, 18.2, 1.9, 30.9, M.steel);
    for (let k = 0; k < 19; k++) this.box(4.8, 0.03, 0.03, 18.2, 0.12 + k * 0.2, 30.84, M.darkSteel);
    this.crateStack(16.0, 29.9, 2);
    for (let k = 0; k < 2; k++) this.box(1.2, 0.12, 1.0, 20.3, 0.06 + k * 0.12, 29.6, M.wood, { solid: k === 0 });
    for (const x of [15.4, 21.0]) this.box(0.02, 1.0, 6.8, x, 0.5, 27.6, M.yellow);
    {
      const l = new THREE.PointLight(0xffc888, 9, 10, 1.4);
      l.position.set(18.2, 4.0, 26.3);
      this.group.add(l);
      this.box(1.2, 0.08, 0.3, 18.2, 4.55, 26.3, M.lamp);
    }
    this.board(21.2, 2.6, 23.92, Math.PI, 1.6, 0.5, ['BAY 2', 'KEEP CLEAR — DOOR IN USE'], 'hazard');
    for (const [x0, z0, x1, z1] of [[21.9, 8.4, 22.0, 23.6], [24.4, 8.4, 24.5, 23.6], [13.0, 13.8, 21.6, 13.9], [13.0, 17.8, 21.6, 17.9]]) this.box(x1 - x0, 0.004, z1 - z0, (x0 + x1) / 2, 0.002, (z0 + z1) / 2, M.yellow);
    // The forklift out in the bay (driven in through the roller door), the crates and pallets for cover, drums, the gas cage
    const forklift = this.forklift(18.2, 28.6, 0);
    this.crateStack(18.0, 9.4, 3);
    this.crateStack(23.4, 11.2, 2);
    this.crateStack(14.0, 22.6, 4);
    this.crateStack(20.4, 14.0, 1);
    for (const [x, z] of [[12.6, 10.0], [13.2, 10.1], [12.7, 10.7]]) this.cyl(0.3, 0.3, 0.9, x, 0.45, z, [M.red, M.green, M.darkSteel][Math.floor(Math.random() * 3)], { solid: true });
    for (let k = 0; k < 3; k++) this.box(1.2, 0.12, 1.0, 12.9, 0.06 + k * 0.12, 18.0, M.wood, { solid: k === 0 });
    this.box(0.7, 0.42, 0.5, 14.5, 0.21, 8.55, M.wood, { solid: true, surface: 'wood' });
    {
      // The gas bottles in their cage
      this.box(1.4, 1.8, 0.04, 16.0, 0.9, 23.55, M.darkSteel);
      for (let k = 0; k < 4; k++) this.cyl(0.11, 0.11, 1.4, 15.5 + k * 0.32, 0.7, 23.3, [M.green, M.copper, M.green, M.red][k], { seg: 10 });
    }
    // The lamps hung on their cables, swaying a little in the draught
    const sway: THREE.Object3D[] = [];
    for (const [x, z] of [[17.6, 10.0], [17.6, 14.0], [17.6, 18.0], [17.6, 22.0], [23.2, 12.0], [23.2, 19.0]]) sway.push(this.hangingLamp(x, 4.6, z));
    this.wpChain([
      [23.0, 15.6],
      [23.0, 10],
      [17.5, 10],
      [17.5, 14],
      [21.9, 14],
      [17.5, 18],
      [17.5, 22.5],
      [23.0, 18.5]
    ], true);

    // ---- The guards behind B-7, each at his task (and his gun slung, or left lying about)
    const gp = (x: number, y: number, z: number, ry: number, upright = false): THREE.Group => this.gunProp(x, y, z, ry, upright);
    const at = (x: number, z: number): THREE.Vector3 => V(x, 0, z);
    const face = (x: number, z: number, lx: number, lz: number): number => Math.atan2(-(lx - x), -(lz - z));
    const guards: RoomGuard[] = [
      // R1 security: the monitors, the desk, the phone
      { pos: at(11.6, -6.85), yaw: 0, room: 1, task: 'watch', sit: true, gun: gp(12.55, 0.8, -7.25, 0.4), gunAt: at(12.45, -6.6), look: V(11.6, 1.2, -7.6) },
      { pos: at(15.25, -3.2), yaw: -Math.PI / 2, room: 1, task: 'type', sit: true, gun: null, gunAt: null },
      { pos: at(13.2, -2.0), yaw: face(13.2, -2.0, 12.5, -1.2), room: 1, task: 'phone', gun: null, gunAt: null, prop: 'phone' },
      // R2 the lab: one at each tank's console, one writing up the hound, two talking by the brood,
      // one at the coffee, one at the cold store's paperwork
      { pos: at(14.8, -18.95), yaw: 0, room: 2, task: 'type', sit: true, gun: gp(15.25, 0.77, -19.55, 1.2), gunAt: at(15.5, -18.85) },
      { pos: at(22.7, -18.95), yaw: 0, room: 2, task: 'type', sit: true, gun: null, gunAt: null },
      { pos: at(16.0, -18.1), yaw: face(16.0, -18.1, 14.4, -17.0), room: 2, task: 'clipboard', gun: null, gunAt: null, prop: 'clipboard', look: V(14.4, 1.3, -17.0) },
      { pos: at(19.6, -16.5), yaw: face(19.6, -16.5, 20.1, -17.4), room: 2, task: 'chat', gun: null, gunAt: null },
      { pos: at(20.1, -17.4), yaw: face(20.1, -17.4, 19.6, -16.5), room: 2, task: 'chat', gun: null, gunAt: null, prop: 'mug' },
      { pos: at(23.0, -21.6), yaw: -Math.PI / 2, room: 2, task: 'drink', gun: null, gunAt: null, prop: 'mug' },
      { pos: at(20.2, -24.6), yaw: 0, room: 2, task: 'clipboard', gun: null, gunAt: null, prop: 'paper' },
      // R3 the boilers: the valve, the panel, a smoke by the wall, the pipes, a brew at the bench; H2's walker
      { pos: at(29.6, -19.85), yaw: face(29.6, -19.85, 29.11, -19.24), room: 3, task: 'valve', gun: null, gunAt: null, look: V(29.11, 1.2, -19.24) },
      { pos: at(25.3, -24.9), yaw: face(25.3, -24.9, 25.2, -25.6), room: 3, task: 'clipboard', gun: null, gunAt: null, prop: 'clipboard' },
      { pos: at(24.55, -17.4), yaw: -Math.PI / 2, room: 3, task: 'smoke', gun: null, gunAt: null, prop: 'cig' },
      { pos: at(32.9, -20.2), yaw: -Math.PI / 2, room: 3, task: 'inspect', gun: null, gunAt: null, prop: 'torch' },
      { pos: at(26.0, -15.35), yaw: Math.PI, room: 3, task: 'drink', gun: gp(26.7, 0.94, -14.6, 0.3), gunAt: at(26.55, -15.3), prop: 'mug' },
      { pos: at(34.8, -19.5), yaw: Math.PI, room: 3, task: 'patrol', gun: null, gunAt: null, path: [at(34.8, -19.5), at(34.8, -7.5)] },
      // R4 records: reading in the aisles, browsing the top shelf, one on a box with a file, one with a clipboard, one carrying boxes
      { pos: at(28.3, 0.7), yaw: Math.PI, room: 4, task: 'read', gun: null, gunAt: null, prop: 'book' },
      { pos: at(33.0, 3.2), yaw: Math.PI, room: 4, task: 'browse', gun: gp(35.45, 0.02, 3.3, 0, true), gunAt: at(35.1, 3.2), look: V(33.0, 1.75, 4.4) },
      { pos: at(30.0, 2.72), yaw: 0, room: 4, task: 'read', sit: true, gun: gp(30.7, 0, 2.6, 2.2), gunAt: at(30.55, 2.45), prop: 'book' },
      { pos: at(26.1, 5.7), yaw: face(26.1, 5.7, 27.2, 4.4), room: 4, task: 'clipboard', gun: null, gunAt: null, prop: 'clipboard' },
      { pos: at(27.0, -2.0), yaw: -Math.PI / 2, room: 4, task: 'carry', gun: null, gunAt: null, prop: 'box', path: [at(27.0, -2.0), at(33.0, -2.0)] },
      // R6 the canteen: eating, reading the paper, the queue at the counter, the vending machine, the telly
      { pos: at(27.7, 10.2 + L17_STOOL), yaw: 0, room: 6, task: 'eat', sit: true, gun: gp(28.3, 0.77, 10.05, 0.2), gunAt: at(28.45, 11.2) },
      { pos: at(33.8, 13.4 - L17_STOOL), yaw: Math.PI, room: 6, task: 'eat', sit: true, gun: null, gunAt: null },
      { pos: at(32.2, 13.4 - L17_STOOL), yaw: Math.PI, room: 6, task: 'chat', sit: true, gun: null, gunAt: null },
      { pos: at(37.5, 16.4 + L17_STOOL), yaw: 0, room: 6, task: 'read', sit: true, gun: gp(36.8, 0.77, 16.3, -0.5), gunAt: at(36.7, 17.4), prop: 'paper' },
      { pos: at(31.0, 18.85), yaw: Math.PI, room: 6, task: 'queue', gun: null, gunAt: null, prop: 'tray' },
      { pos: at(32.3, 18.6), yaw: Math.PI, room: 6, task: 'queue', gun: null, gunAt: null, prop: 'tray' },
      { pos: at(39.55, 9.0), yaw: -Math.PI / 2, room: 6, task: 'vend', gun: null, gunAt: null },
      { pos: at(38.9, 15.2), yaw: -Math.PI / 2, room: 6, task: 'tv', gun: null, gunAt: null, look: V(40.9, 2.1, 15.2) },
      // R7 the stores: at the forklift, carrying, a smoke on a pallet, the racks, stacking, asleep
      { pos: at(15.4, 21.3), yaw: face(15.4, 21.3, 14.0, 22.6), room: 7, task: 'clipboard', gun: null, gunAt: null, prop: 'clipboard' },
      { pos: at(22.1, 9.6), yaw: Math.PI, room: 7, task: 'carry', gun: null, gunAt: null, prop: 'box', path: [at(22.1, 9.6), at(22.1, 13.6)] },
      { pos: at(14.5, 9.1), yaw: Math.PI, room: 7, task: 'smoke', sit: true, gun: gp(15.3, 0.02, 8.4, 0.4, true), gunAt: at(15.2, 9.0), prop: 'cig' },
      { pos: at(17.5, 14.6), yaw: Math.PI, room: 7, task: 'browse', gun: null, gunAt: null, look: V(17.5, 1.6, 16) },
      { pos: at(19.6, 18.6), yaw: Math.PI, room: 7, task: 'stack', gun: null, gunAt: null, prop: 'box', look: V(19.6, 1.5, 20) },
      { pos: at(13.45, 18.0), yaw: -Math.PI / 2, room: 7, task: 'nap', sit: true, gun: gp(13.7, 0.24, 17.2, 1.4), gunAt: at(13.9, 17.4) }
    ];
    const rooms = [
      { name: 'HALL', box: new THREE.Box3(V(6, 0, -28), V(10, 3, 28)) },
      { name: 'SECURITY', box: new THREE.Box3(V(10, 0, -8), V(17, 3, -1)) },
      { name: 'LAB B-7.2', box: new THREE.Box3(V(12, 0, -26), V(24, 3, -14)) },
      { name: 'BOILERS', box: new THREE.Box3(V(24, 0, -26), V(35.6, 4.5, -3)) },
      { name: 'RECORDS', box: new THREE.Box3(V(25, 0, -3), V(36, 3, 7)) },
      { name: 'SECURITY', box: new THREE.Box3(V(17, 0, 0), V(25, 3, 8)) },
      { name: 'CANTEEN', box: new THREE.Box3(V(25, 0, 7), V(41, 3.3, 21)) },
      { name: 'STORES', box: new THREE.Box3(V(12, 0, 8), V(25, 4.6, 24)) }
    ];
    // Alarm beacons in the hallway, turning: a red dome, a mirror going round inside it, its light
    const beacons: Level17Data['beacons'] = [];
    for (const z of [-9, 9, 22]) {
      const base = V(9.82, 2.6, z);
      this.box(0.14, 0.1, 0.2, base.x + 0.05, base.y, base.z, M.darkSteel);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), this.sm({ color: 0x600000, emissive: 0xff1a0a, emissiveIntensity: 1.8 }));
      dome.position.copy(base).add(V(-0.04, 0.05, 0));
      this.group.add(dome);
      this.live.add(dome);
      const spin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.02), this.sm({ color: 0xffffff, emissive: 0xff6050, emissiveIntensity: 2.5 }));
      spin.position.copy(dome.position).add(V(0, 0.03, 0));
      this.group.add(spin);
      this.live.add(spin);
      const light = new THREE.PointLight(0xff2010, 2.5, 7, 1.6);
      light.position.copy(base).add(V(-0.5, 0, 0));
      this.group.add(light);
      beacons.push({ spin, light });
    }

    // ---- The rest of the clutter in the B-7 rooms
    this.dressRooms();

    // ---- Everything that doesn't move, drawn as a few meshes (one per material)
    this.buildFood();
    this.bake();
    this.foldKits();
    for (const [o, name] of this.toRegionNamed) this.regionGroups.get(name)!.attach(o);
    for (const o of this.toRegion) {
      const at = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
      const r = regionAt(at);
      if (r) this.regionGroups.get(r.name)!.attach(o);
    }

    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: this.glassPanes,
      occluders: this.occluders,
      waypoints: this.waypoints,
      flickering: this.flickering,
      spawn: { pos: V(RC.x, 0.14, RC.z), yaw: 0 },
      receiver: { at: RC.clone(), glow, ring },
      crate: { at: crateAt, uzis },
      labDoor,
      b7Door,
      stairs: { n: stairDoors[0], s: stairDoors[1] },
      loungeDoor,
      roofDoor,
      tower,
      roofExit: new THREE.Box3(V(20.5, 0, -6.6), V(22.7, 3, -4.75)),
      stuck: [V(17, 0, -4.4), V(24, 0, -20), V(6, 0, -16.4), V(6, 0, 14), V(10, 0, -18), V(10, 0, 12), V(10, 0, 20)],
      hatch: { stand: new THREE.Box3(V(22.1, 0.7, -25.3), V(23.5, 1.6, -24.3)), up: V(23.7, 2.71, -24.8), yaw: -Math.PI / 2 },
      horde: { from: 30.5, to: -30.5, x: [7.3, 8.7], doors: [] },
      brief: { from: V(8.6, 0, 9), stand: V(7.4, 0, 5.4) },
      brawls: [
        { centre: V(8.2, 0, 9.5), yaw: 0.4 },
        { centre: V(7.8, 0, -11), yaw: -0.8 }
      ],
      duel: { crew: V(8, 0, 20.2), guard: V(8, 0, -22.2) },
      guards,
      corpses,
      thrown: { from: V(18.05, 0, -14.62), to: V(19.45, 0.72, -19.86), n: V(0, 0, 1), pane: throwPane, trigger: new THREE.Box3(V(17, 0, -16.5), V(19.5, 3, -13.5)) },
      rooms,
      lounge: { guards: loungeGuards, feeds: loungeFeeds },
      kicks: [b7Door, ventIn, ventOut, officeDoor, ductOut, maintDoor, recordsDoor, canteenDoor, storesDoor, loungeDoor],
      paperSpots: this.paperSpots,
      beacons,
      tv: { tex: tvTex, g: tvG },
      sway,
      steam: [V(31.6 + 0.5, 3.1, -23.3 + 0.9), V(24.35, 2.38, -17.0)],
      sparks: [V(18.0, 2.5, -8.0)],
      regionGroups: this.regionGroups,
      vent: { grille: ventGrille, at: ventAt },
      forklift: { ...forklift, door: rollDoor, doorBox: new THREE.Box3(V(16.1, 0, 23.85), V(20.3, 3.6, 24.15)) },
      vats: this.vats,
      tables: this.tables,
      tagged: this.tagged,
      computers: this.computers,
      food: this.foodMeshes,
      boilers: this.boilers
    };
  }

  /**
   * One mesh per material for everything that never moves: a level built of
   * a few thousand boxes drawn in a few dozen calls. Shot at and seen past
   * as before (what was a shootable or an occluder still is: its merged mesh).
   */
  private regionGroups = new Map<string, THREE.Group>();

  /** What's been tagged in the bake, by tag: each piece's merged mesh and its run of vertices in it. */
  private tagged = new Map<string, Tagged[]>();
  private tagOf(m: THREE.Object3D): string | undefined {
    for (let p: THREE.Object3D | null = m; p && p !== this.group; p = p.parent) if (p.userData.tag) return p.userData.tag as string;
    return undefined;
  }
  private tagPiece(tag: string, t: Tagged): void {
    if (!this.tagged.has(tag)) this.tagged.set(tag, []);
    this.tagged.get(tag)!.push(t);
  }

  private bake(): void {
    // Each mesh to the region it lies wholly inside, or to the shared set (walls, floors, ceilings)
    const shared = new THREE.Group();
    for (const r of L17_REGIONS) {
      const g = new THREE.Group();
      g.name = r.name;
      this.regionGroups.set(r.name, g);
    }
    const inner = L17_REGIONS.map((r) => r.box.clone().expandByScalar(0.02));
    const bb = new THREE.Box3();
    const byMat = new Map<string, { mat: THREE.Material; region: THREE.Group; list: THREE.Mesh[] }>();
    this.group.updateMatrixWorld(true);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || this.live.has(m) || Array.isArray(m.material)) return;
      for (let p: THREE.Object3D | null = m.parent; p && p !== this.group; p = p.parent) if (this.live.has(p)) return;
      if ((m.material as THREE.Material).transparent || m.userData.glass || (m.material as THREE.MeshBasicMaterial).visible === false) return;
      bb.setFromObject(m);
      const ri = inner.findIndex((b) => b.containsBox(bb));
      const region = ri >= 0 ? this.regionGroups.get(L17_REGIONS[ri].name)! : shared;
      const key = (m.material as THREE.Material).uuid + '|' + (ri >= 0 ? L17_REGIONS[ri].name : '*');
      const e = byMat.get(key) ?? { mat: m.material as THREE.Material, region, list: [] };
      e.list.push(m);
      byMat.set(key, e);
    });
    this.group.add(shared);
    for (const g of this.regionGroups.values()) this.group.add(g);
    const shoot = new Set(this.shootables);
    const occl = new Set(this.occluders);
    for (const { mat, region, list } of byMat.values()) {
      if (list.length < 2) {
        // A one-off still goes to its region, so it's culled with it
        const m = list[0];
        if (region !== shared) region.attach(m);
        const tag = this.tagOf(m);
        if (tag) this.tagPiece(tag, { mesh: m, start: 0, count: -1 });
        continue;
      }
      const groups: Record<'s' | 'so' | 'n', THREE.Mesh[]> = { s: [], so: [], n: [] };
      for (const m of list) groups[occl.has(m) ? 'so' : shoot.has(m) ? 's' : 'n'].push(m);
      for (const [k, ms] of Object.entries(groups) as ['s' | 'so' | 'n', THREE.Mesh[]][]) {
        if (ms.length < 2) {
          for (const m of ms) {
            if (region !== shared) region.attach(m);
            const tag = this.tagOf(m);
            if (tag) this.tagPiece(tag, { mesh: m, start: 0, count: -1 });
          }
          continue;
        }
        const tags = ms.map((m) => this.tagOf(m));
        const geos = ms.map((m) => {
          let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
          if (g.index) g = g.toNonIndexed();
          for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
          if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
          return g;
        });
        const merged = mergeGeometries(geos, false);
        if (!merged) continue;
        const pieces: [string, number, number][] = [];
        let off = 0;
        geos.forEach((g, i) => {
          const n = g.getAttribute('position').count;
          if (tags[i]) pieces.push([tags[i]!, off, n]);
          off += n;
        });
        const surf = ms[0].userData.surface;
        for (const m of ms) {
          m.removeFromParent();
          const i = this.shootables.indexOf(m);
          if (i >= 0) this.shootables.splice(i, 1);
          const j = this.occluders.indexOf(m);
          if (j >= 0) this.occluders.splice(j, 1);
        }
        const mesh = new THREE.Mesh(merged, mat);
        for (const [tag, start, count] of pieces) this.tagPiece(tag, { mesh, start, count });
        if (surf) mesh.userData.surface = surf;
        region.add(mesh);
        if (k !== 'n') this.shootables.push(mesh);
        if (k === 'so') this.occluders.push(mesh);
      }
    }
  }
}
