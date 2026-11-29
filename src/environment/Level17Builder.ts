import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider, Waypoint } from './OfficeLevelBuilder';
import { BreakableGlass } from './BreakableGlass';
import { FlickeringLight } from './FlickeringLight';
import { uziModel } from '../entities/DualUzis';
import { rackAK, droppedAK } from '../entities/AkModel';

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

export interface Level17Data {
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
  b7Door: Door;
  /** The stair doors at the hallway's two ends (the crew come up the south stairs and go on up the north). */
  stairs: { n: Door; s: Door };
  /** The security lounge's door, off the records room: shut, until he kicks it in. */
  loungeDoor: KickDoor;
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
  /** Guards for the rooms behind B-7, by room. */
  guards: { pos: THREE.Vector3; yaw: number; room: number }[];
  /** The scientists, dead on the lab floor. */
  corpses: { pos: THREE.Vector3; yaw: number }[];
  /** The man through the partition: where he stands, where he hits, the pane. */
  thrown: { from: THREE.Vector3; to: THREE.Vector3; pane: BreakableGlass; trigger: THREE.Box3 };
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
  R('rec', 25.0, -0.5, -3.0, 36.0, 2.9, 7.0, ['h2', 'lounge']),
  R('lounge', 17.0, -0.5, 0.0, 25.0, 2.8, 8.0, ['rec'])
];
/** The region a point is in (ducts before rooms), or null between them. */
export function regionAt(p: THREE.Vector3): Region | null {
  for (const r of L17_REGIONS) if (r.box.containsPoint(p)) return r;
  return null;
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

/** A door that comes off its hinges and goes down flat into the room behind it when it's kicked. */
export interface KickDoor {
  pivot: THREE.Object3D;
  collider: Collider;
  at: THREE.Vector3;
  /** 0 shut … 1 flat on the floor. */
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
    labFloor: this.sm({ map: tiles('#9aa4a8', 'rgba(40,50,56,0.35)'), roughness: 0.5 }),
    hallFloor: this.sm({ map: tiles('#8c8a84', 'rgba(30,30,30,0.3)', 4), roughness: 0.35, metalness: 0.1 }),
    carpet: this.sm({ map: tiles('#4a5260', 'rgba(20,24,30,0.4)', 6), roughness: 0.95 }),
    concrete: this.sm({ map: tiles('#6a6862', 'rgba(20,20,20,0.25)', 2), roughness: 0.9 }),
    lino: this.sm({ map: tiles('#b8ad94', 'rgba(60,50,40,0.3)', 8), roughness: 0.6 }),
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
  private room(x0: number, z0: number, x1: number, z1: number, h: number, floor: THREE.Material, holes: [number, number, number, number][] = []): void {
    this.box(x1 - x0, 0.1, z1 - z0, (x0 + x1) / 2, -0.05, (z0 + z1) / 2, floor, { shoot: true, surface: 'concrete' });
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
    p(new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, d), this.M.deskTop), 0, 0.74, 0);
    for (const s of [-1, 1]) p(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.72, d - 0.05), this.M.darkSteel), s * (w / 2 - 0.03), 0.36, 0);
    p(new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 0.4, 0.02), this.M.darkSteel), 0, 0.5, d / 2 - 0.05);
    // A pedestal of drawers
    p(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.62, d - 0.1), this.M.plastic), w / 2 - 0.26, 0.31, 0);
    for (let k = 0; k < 3; k++) p(new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.015, 0.015), this.M.steel), w / 2 - 0.26, 0.15 + k * 0.2, -(d / 2 - 0.04));
    g.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(g);
    bb.max.y = 0.76;
    this.colliders.push({ box: bb });
    for (const c of g.children) this.shootables.push(c);
    if (!clutter) return;
    const top = 0.76;
    const loc = (lx: number, lz: number): THREE.Vector3 => new THREE.Vector3(lx, 0, lz).applyAxisAngle(V(0, 1, 0), ry).add(V(x, 0, z));
    const m = loc(-0.1, 0.15);
    this.monitor(m.x, top, m.z, ry);
    const kb = loc(-0.1, -0.15);
    this.box(0.42, 0.02, 0.14, kb.x, top + 0.01, kb.z, this.M.plastic, { ry });
    const ph = loc(-w / 2 + 0.25, 0.1);
    this.phone(ph.x, top, ph.z, ry + 0.3);
    const mg = loc(w / 2 - 0.3, -0.1);
    this.mug(mg.x, top, mg.z);
    if (Math.random() < 0.7) {
      const bk = loc(w / 2 - 0.25, 0.22);
      this.books(bk.x, top, bk.z, ry, 2 + Math.floor(Math.random() * 4));
    }
    if (Math.random() < 0.6) {
      const sn = loc(-w / 2 + 0.3, -0.18);
      this.snack(sn.x, top, sn.z);
    }
    for (let k = 0; k < 3; k++) {
      const pp = loc((Math.random() - 0.5) * w * 0.7, (Math.random() - 0.5) * d * 0.6);
      this.paper(pp.x, top + 0.005 + k * 0.002, pp.z, Math.random() * 6);
    }
  }

  private chair(x: number, z: number, ry: number, fallen = false): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.set(fallen ? Math.PI / 2 - 0.1 : 0, ry, 0);
    if (fallen) g.position.y = 0.28;
    this.group.add(g);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.08, 0.46), this.M.fabric);
    seat.position.y = 0.46;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.55, 0.07), this.M.fabric);
    back.position.set(0, 0.8, 0.22);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.38, 8), this.M.darkSteel);
    post.position.y = 0.24;
    g.add(seat, back, post);
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.3), this.M.darkSteel);
      leg.position.set(Math.sin(a) * 0.14, 0.05, Math.cos(a) * 0.14);
      leg.rotation.y = a;
      g.add(leg);
    }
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
    p(0.8, 0.4, 0.78, 0, 0.2, 0.52);
    p(0.66, 0.1, 0.62, 0, 0.45, 0.48);
    p(0.8, 0.62, 0.18, 0, 0.71, 0.86);
    for (const s of [-1, 1]) p(0.14, 0.24, 0.78, s * 0.36, 0.52, 0.52);
    g.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(g);
    this.colliders.push({ box: bb });
    for (const c of g.children) this.shootables.push(c);
  }

  private monitor(x: number, y: number, z: number, ry: number, screen?: THREE.Material): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    this.group.add(g);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.015, 0.16), this.M.plastic);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.22, 0.03), this.M.plastic);
    neck.position.set(0, 0.11, 0.03);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.34, 0.03), this.M.plastic);
    frame.position.set(0, 0.32, 0);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.53, 0.3), screen ?? this.M.screenOff);
    scr.position.set(0, 0.32, -0.017);
    scr.rotation.y = Math.PI;
    g.add(base, neck, frame, scr);
    this.shootables.push(frame);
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
      this.box(w, t, d, x + (Math.random() - 0.5) * 0.02, yy + t / 2, z, this.sm({ color: cols[Math.floor(Math.random() * cols.length)], roughness: 0.7 }), { ry: ry + (Math.random() - 0.5) * 0.3 });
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
  }

  /** Papers thrown about the floor round (x, z), radius r. */
  private floorPapers: [number, number][] = [];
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

  private board(x: number, y: number, z: number, ry: number, w: number, h: number, lines: string[], cork = false): void {
    const t = canvas(512, Math.round((512 * h) / w), (g) => {
      const H = g.canvas.height;
      g.fillStyle = cork ? '#a8804a' : '#f4f4f0';
      g.fillRect(0, 0, 512, H);
      grain(g, 512, H, cork ? 4000 : 400, cork ? 0.3 : 0.05);
      if (cork) {
        const cols = ['#f8f0a0', '#f8c0c0', '#c0e0f8', '#ffffff'];
        for (let i = 0; i < 9; i++) {
          g.save();
          g.translate(30 + Math.random() * 420, 20 + Math.random() * (H - 100));
          g.rotate((Math.random() - 0.5) * 0.3);
          g.fillStyle = cols[i % 4];
          g.fillRect(0, 0, 70 + Math.random() * 30, 60 + Math.random() * 40);
          g.fillStyle = 'rgba(30,30,40,0.6)';
          for (let k = 0; k < 4; k++) g.fillRect(6, 12 + k * 10, 40 + Math.random() * 40, 2);
          g.fillStyle = '#c01a1a';
          g.beginPath();
          g.arc(35, 6, 4, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
      }
      g.fillStyle = cork ? '#1a1a1a' : '#1a3a8a';
      g.font = 'bold 30px Arial';
      lines.forEach((l, i) => g.fillText(l, 24, 50 + i * 40));
      if (!cork) {
        g.strokeStyle = '#c01a1a';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(300, 60);
        g.lineTo(460, 140);
        g.lineTo(380, 220);
        g.stroke();
        g.strokeRect(330, 160, 120, 80);
      }
    });
    const frame = this.box(w + 0.06, h + 0.06, 0.03, x, y, z, this.M.steel, { ry });
    void frame;
    const face = this.plane(w, h, x, y, z, this.sm({ map: t, roughness: 0.6 }), 0, ry);
    face.translateZ(0.017);
  }

  private filingCabinet(x: number, z: number, ry: number, open = -1): void {
    this.box(0.46, 1.32, 0.62, x, 0.66, z, this.M.beige, { solid: true, ry, surface: 'metal' });
    const f = new THREE.Vector3(0, 0, -0.32).applyAxisAngle(V(0, 1, 0), ry);
    for (let k = 0; k < 4; k++) {
      const out = k === open ? 0.32 : 0;
      const d = new THREE.Vector3(0, 0, -out).applyAxisAngle(V(0, 1, 0), ry);
      this.box(0.42, 0.29, 0.02, x + f.x + d.x, 0.18 + k * 0.32, z + f.z + d.z, this.M.beige, { ry });
      this.box(0.12, 0.02, 0.03, x + f.x * 1.06 + d.x, 0.26 + k * 0.32, z + f.z * 1.06 + d.z, this.M.steel, { ry });
      if (k === open) {
        this.box(0.4, 0.24, 0.3, x + f.x * 0.5 + d.x, 0.2 + k * 0.32, z + f.z * 0.5 + d.z, this.M.cardboard, { ry });
        for (let j = 0; j < 4; j++) this.box(0.36, 0.22, 0.004, x + f.x * (0.2 + j * 0.15) + d.x, 0.26 + k * 0.32, z + f.z * (0.2 + j * 0.15) + d.z, this.sm({ color: 0xd8c890, roughness: 0.9 }), { ry, rx: 0.1 });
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
    for (let k = 0; k < 5; k++) {
      const y = 0.1 + k * (h - 0.15) / 4;
      this.box(w, 0.025, dd, cx, y, cz, this.M.steel);
      // What's on it: archive boxes, binders, loose files
      let a = 0.05;
      while (a < len - 0.2 && k < 4) {
        const r = Math.random();
        if (r < 0.5) {
          const bw = 0.32;
          const bh = 0.25;
          if (alongZ) this.box(0.38, bh, bw, x0, y + bh / 2 + 0.015, z0 + a + bw / 2, this.M.cardboard);
          else this.box(bw, bh, 0.38, x0 + a + bw / 2, y + bh / 2 + 0.015, z0, this.M.cardboard);
          a += bw + 0.03;
        } else if (r < 0.85) {
          const n = 3 + Math.floor(Math.random() * 6);
          for (let j = 0; j < n; j++) {
            const m = this.sm({ color: [0x1a3a7a, 0x7a1a1a, 0x2a2a2a, 0x3a6a3a][j % 4], roughness: 0.6 });
            if (alongZ) this.box(0.28, 0.3, 0.05, x0, y + 0.165, z0 + a + j * 0.055, m);
            else this.box(0.05, 0.3, 0.28, x0 + a + j * 0.055, y + 0.165, z0, m);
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

  private plantPot(x: number, z: number): void {
    this.cyl(0.18, 0.14, 0.35, x, 0.175, z, this.M.wallDark);
    for (let k = 0; k < 9; k++) {
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 4), this.M.plant);
      leaf.scale.set(0.5, 1.6, 0.25);
      const a = (k / 9) * Math.PI * 2;
      leaf.position.set(x + Math.cos(a) * 0.09, 0.55 + Math.random() * 0.25, z + Math.sin(a) * 0.09);
      leaf.rotation.set(Math.cos(a) * 0.6, a, Math.sin(a) * 0.6);
      this.group.add(leaf);
    }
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
  }

  /** A sliding door in a wall along Z at x (or X at z): it opens by sliding along the wall. */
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
  private kickDoor(c: number, a0: number, a1: number, label: string, h = 2.2): KickDoor {
    const w = a1 - a0;
    const mid = (a0 + a1) / 2;
    const pivot = new THREE.Group();
    pivot.position.set(c - 0.03, 0, mid);
    this.group.add(pivot);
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
    pivot.traverse((o) => this.live.add(o));
    this.shootables.push(leaf);
    this.occluders.push(leaf);
    const collider: Collider = { box: new THREE.Box3(V(c - 0.08, 0, a0), V(c + 0.08, h, a1)) };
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
      const sign = this.plane(0.62, 0.22, c + s * 0.11, h + 0.2, mid, sm, 0, s > 0 ? Math.PI / 2 : -Math.PI / 2);
      void sign;
    }
    return {
      pivot,
      collider,
      at: V(c, 0, mid),
      fall: (k: number) => {
        // Off the hinges first (a jump back into the room), then over, with a little bounce flat
        const e = k < 0.82 ? Math.pow(k / 0.82, 1.7) : 1 - Math.sin(((k - 0.82) / 0.18) * Math.PI) * 0.04;
        pivot.position.x = c - 0.03 - Math.min(1, k * 3) * 0.32;
        pivot.rotation.z = (Math.PI / 2 - 0.035) * e;
        pivot.position.y = Math.min(1, k * 3) * 0.02;
        collider.disabled = k > 0.15;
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
  private grille(cx: number, cy: number, cz: number, w: number, h: number, alongZ: boolean, ry = 0, fallen = false): void {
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
  }

  private boiler(x: number, z: number, r: number, h: number): void {
    this.cyl(r, r, h, x, h / 2, z, this.M.rust, { seg: 28, solid: true });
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
    const labDoor = this.kickDoor(6, 3.6, 4.8, 'LAB 3');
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
    this.board(-3.88, 1.75, -2.2, Math.PI / 2, 2.2, 1.1, ['RECEIVER 3 — RECALIBRATE', 'K09-A LINK: UNSTABLE', 'DO NOT STAND ON PAD']);
    // Bench clutter: monitors, beakers, a microscope, a laptop face down, papers
    this.monitor(-2.6, 0.95, -5.5, Math.PI);
    this.monitor(1.4, 0.95, -5.5, Math.PI + 0.3);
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
    this.box(1.1, 0.5, 0.7, crateAt.x, 0.25, crateAt.z, M.green, { solid: true, ry: 0.15 });
    this.box(1.0, 0.04, 0.6, crateAt.x, 0.5, crateAt.z, M.black, { ry: 0.15 });
    this.box(1.1, 0.05, 0.7, crateAt.x + 0.1, 0.58, crateAt.z + 0.42, M.green, { ry: 0.15, rx: -1.1 });
    const stencil = this.plane(0.7, 0.16, crateAt.x - 0.05, 0.3, crateAt.z + 0.36, this.sm({ map: canvas(256, 64, (g) => {
      g.fillStyle = '#2a5a3a';
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = '#e8e0c0';
      g.font = 'bold 30px monospace';
      g.fillText('EC ARMORY  ×2', 14, 42);
    }), roughness: 0.8 }), 0, 0.15);
    void stencil;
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
      const u = uziModel();
      u.group.position.set(crateAt.x + s * 0.22, 0.54, crateAt.z);
      u.group.rotation.set(-Math.PI / 2, 0, 0.15 + s * 0.1);
      u.group.rotateZ(Math.PI / 2);
      this.group.add(u.group);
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
    const corpses = [
      { pos: V(-1.8, 0, -3.6), yaw: 0.6 },
      { pos: V(2.2, 0, 1.8), yaw: 2.4 },
      { pos: V(-2.9, 0, 0.8), yaw: -1.2 },
      { pos: V(1.2, 0, -4.4), yaw: 3.0 }
    ];
    for (const c of corpses) this.corpseBlood(c.pos.x, c.pos.z);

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
      this.board(6.12, 1.8, zA + s * 2.0, Math.PI / 2, 0.9, 0.5, ['STAIRS', 'ROOF  ↑'], false);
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
    const b7Door = this.door(true, 10, -4.6, -3.4, 'B-7');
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
    this.board(9.88, 2.2, 2, -Math.PI / 2, 1.4, 0.4, ['B ROOMS  →  B-5 … B-8'], false);

    // ============ B-7, R1 the security office: x 10..17, z −8..−1
    this.room(10, -8, 17, -1, 2.6, M.carpet);
    this.wallX(-1, 10, 17.1, 2.6);
    // North wall: the vent at floor level, its grille lying in front of it
    this.wallX(-8, 10, 17.1, 2.6, [[14.55, 15.65, 0, 1.23]]);
    this.grille(15.1, 0.03, -7.55, 1.0, 1.1, false, 0.2, true);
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
    feeds.forEach((m, k) => this.monitor(11.0 + (k % 3) * 0.62, 0.795 + Math.floor(k / 3) * 0.42, -7.55, 0, m));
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
    this.grille(17.02, 0.6, -12.4, 1.0, 1.1, true, 0, false);
    // (the grille on the corridor side has been kicked out: it's lying in the corridor)
    this.group.children[this.group.children.length - 1].position.set(17.6, 0.03, -12.4);
    this.group.children[this.group.children.length - 1].rotation.set(-Math.PI / 2, Math.PI / 2, 0);

    {
      const l = new THREE.PointLight(0xc8d8ff, 1.4, 3.5, 1.6);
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

    // ============ R2 the offices: x 12..24, z −26..−14; the glass partition across at z −20
    this.room(12, -26, 24, -14, 2.6, M.carpet, [[22.3, -25.3, 23.3, -24.3]]);
    this.wallX(-14, 11.9, 24.1, 2.6, [[17.4, 18.6, 0, 2.2]]);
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
    // The partition: low wall, glass over it, a gap in its middle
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
    }
    const throwPane = this.glassPanes[this.glassPanes.length - 1];
    // Cubicles: desks in rows with partitions, chairs, the clutter of the place
    for (const [x, z, ry] of [
      [14, -16.2, 0],
      [16, -16.2, 0],
      [20.5, -16.2, 0],
      [22.5, -17.5, Math.PI / 2],
      [14, -22.3, Math.PI],
      [16.2, -22.3, Math.PI],
      [20, -22.6, Math.PI],
      [13.2, -25.2, 0]
    ] as [number, number, number][]) {
      this.desk(x, z, ry);
      this.chair(x + 0.1, z + (ry === 0 ? 0.6 : ry === Math.PI ? -0.6 : 0), ry + Math.PI + (Math.random() - 0.5) * 0.8);
    }
    for (const [x0, z, len] of [
      [13, -17, 4],
      [13, -21.5, 4.2]
    ] as [number, number, number][]) {
      this.span(x0, 0, z - 0.03, x0 + len, 1.25, z + 0.03, M.fabric, false);
      this.shootables[this.shootables.length - 1].userData.pierce = true;
    }
    // The corner desk under the open hatch (the way on), its chair pushed back, a box on it to step from
    this.desk(22.8, -24.8, Math.PI, 1.4, 0.8, false);
    this.chair(21.4, -23.4, 0.8, true);
    // An archive box beside it: a step up on to the desk
    this.box(0.5, 0.4, 0.45, 22.45, 0.2, -24.0, M.cardboard, { solid: true });
    // The hatch itself: its panel hanging down off one hinge
    this.box(1.0, 0.03, 1.0, 22.3, 2.15, -24.8, M.ceiling, { rz: Math.PI / 2 - 0.25 });
    this.board(12.1, 1.5, -18, Math.PI / 2, 2.0, 1.0, ['Q3 TARGETS', 'CALL VOLUME ↓ 12%', 'MORALE: ???'], false);
    this.board(23.88, 1.5, -15.6, -Math.PI / 2, 1.4, 0.9, ['TEAM B'], true);
    this.filingCabinet(12.35, -24.0, Math.PI / 2, 1);
    this.filingCabinet(12.35, -23.4, Math.PI / 2);
    this.plantPot(23.4, -14.6);
    this.plantPot(12.5, -14.6);
    this.camera(23.8, 2.5, -14.2, Math.PI * 0.75);
    // A water cooler, a printer and its paper everywhere
    this.cyl(0.16, 0.16, 0.95, 23.5, 0.475, -21.5, M.beige, { solid: true });
    this.cyl(0.14, 0.14, 0.36, 23.5, 1.13, -21.5, this.sm({ color: 0x7ab0e8, transparent: true, opacity: 0.6, roughness: 0.05 }));
    this.box(0.6, 0.45, 0.5, 19.6, 0.98, -25.5, M.beige);
    this.box(0.8, 0.75, 0.6, 19.6, 0.375, -25.5, M.darkSteel, { solid: true });
    this.scatter(19.6, -24.4, 1.3, 16);
    for (const [x, z] of [
      [15, -18],
      [21, -18],
      [15, -24],
      [21, -24]
    ])
      this.light(x, 2.6, z, 5.5, 8, Math.random() < 0.35);
    this.wpChain([
      [18, -15],
      [14.5, -18.5],
      [21.5, -18.5],
      [18, -20],
      [15, -23.8],
      [21, -24]
    ]);
    this.waypoints[this.waypoints.length - 1].links.push(this.waypoints.length - 3);
    this.waypoints[this.waypoints.length - 3].links.push(this.waypoints.length - 1);

    // ============ The duct over the ceiling: up through the hatch, east, out over the boiler room
    this.duct(22.3, 2.7, -25.3, 28.2, -24.3, 1.18, ['x1'], [22.3, -25.3, 23.3, -24.3]);
    // Its end, hanging out into the boiler room's air: the grille gone, the drop under it
    this.grille(28.6, 1.2, -24.8, 1.0, 1.0, true, 0, true);
    this.group.children[this.group.children.length - 1].position.set(28.9, 0.03, -23.6);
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
    this.wallX(7, 24.9, 36.1, 2.8);
    this.wallZ(36, -3, 7, 2.8);
    // West wall: the door on, at the end of the last aisle, half behind a shelf pushed across it
    this.wallZ(25, -3, 8.1, 2.8, [[5, 6.2, 0, 2.2]]);
    for (const z of [-0.6, 1.9, 4.4]) {
      this.shelving(26.6, z, 3.4, false);
      this.shelving(31.0, z, 4.2, false);
    }
    // The pushed shelf in front of the door: angled, a gap at its end to squeeze past
    this.shelving(25.7, 5.75, 1.05, true, 1.9);
    this.board(35.88, 1.5, 0, -Math.PI / 2, 1.6, 1.0, ['RECORDS — B WING', 'RETENTION: FOREVER'], false);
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
    this.wallX(0, 16.9, 25.1, 2.7);
    this.wallX(8, 16.9, 25.1, 2.7);
    this.wallZ(17, 0, 8, 2.7, [], M.wallDark);
    const loungeDoor = this.kickDoor(25, 5, 6.2, 'SECURITY');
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
    this.box(2.0, 0.08, 0.16, 22.4, 0.3, 7.82, M.wood);
    this.box(2.0, 0.06, 0.1, 22.4, 1.35, 7.85, M.wood);
    this.box(2.1, 1.4, 0.03, 22.4, 0.95, 7.885, M.darkSteel);
    const rackGuns: THREE.Group[] = [];
    for (const x of [21.75, 22.4, 23.05]) {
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
      { pos: V(18.95, 0, 6.05), yaw: armYaw, act: 'armchair', gun: rackGuns[1], gunAt: V(22.4, 0, 7.2) },
      { pos: V(18.2, 0, 4.25), yaw: Math.PI / 2, act: 'console', gun: consoleGun, gunAt: V(18.0, 0, 6.05) },
      { pos: V(24.2, 0, 1.05), yaw: 0, act: 'coffee', gun: null, gunAt: null },
      { pos: V(23.0, 0, 3.92), yaw: 0, act: 'table', gun: diningGun, gunAt: V(22.75, 0, 3.75) }
    ];
    // ---- The guards behind B-7, by room
    const guards: Level17Data['guards'] = [
      { pos: V(12.5, 0, -5.5), yaw: Math.PI * 0.7, room: 1 },
      { pos: V(15.5, 0, -6.6), yaw: 0.3, room: 1 },
      { pos: V(13.5, 0, -2.2), yaw: Math.PI, room: 1 },
      { pos: V(14.6, 0, -18.4), yaw: Math.PI, room: 2 },
      { pos: V(21.5, 0, -18.6), yaw: Math.PI * 0.8, room: 2 },
      { pos: V(16, 0, -24.0), yaw: 0, room: 2 },
      { pos: V(21.2, 0, -23.8), yaw: 0.4, room: 2 },
      { pos: V(18.2, 0, -21.2), yaw: Math.PI, room: 2 },
      { pos: V(26, 0, -16), yaw: Math.PI * 1.2, room: 3 },
      { pos: V(30.5, 0, -16.2), yaw: Math.PI, room: 3 },
      { pos: V(26, 0, -21.5), yaw: -Math.PI / 2, room: 3 },
      { pos: V(29.8, 0, -25.2), yaw: 0.3, room: 3 },
      { pos: V(33, 0, -19.5), yaw: Math.PI / 2, room: 3 },
      { pos: V(34.8, 0, -9), yaw: Math.PI, room: 3 },
      { pos: V(30.2, 0, -1.9), yaw: -Math.PI / 2, room: 4 },
      { pos: V(26.2, 0, 0.7), yaw: Math.PI, room: 4 },
      { pos: V(33.2, 0, 3.1), yaw: Math.PI / 2, room: 4 },
      { pos: V(28.2, 0, 5.7), yaw: 0, room: 4 },
      { pos: V(34.6, 0, 5.7), yaw: Math.PI, room: 4 },
    ];
    const rooms = [
      { name: 'HALL', box: new THREE.Box3(V(6, 0, -28), V(10, 3, 28)) },
      { name: 'SECURITY', box: new THREE.Box3(V(10, 0, -8), V(17, 3, -1)) },
      { name: 'OFFICES', box: new THREE.Box3(V(12, 0, -26), V(24, 3, -14)) },
      { name: 'BOILERS', box: new THREE.Box3(V(24, 0, -26), V(35.6, 4.5, -3)) },
      { name: 'RECORDS', box: new THREE.Box3(V(25, 0, -3), V(36, 3, 7)) },
      { name: 'SECURITY', box: new THREE.Box3(V(17, 0, 0), V(25, 3, 8)) }
    ];

    // ---- Everything that doesn't move, drawn as a few meshes (one per material)
    this.bake();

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
      stuck: [V(17, 0, -4.4), V(24, 0, -20), V(6, 0, -16.4), V(6, 0, 14), V(10, 0, -18), V(10, 0, 12), V(10, 0, 20)],
      hatch: { stand: new THREE.Box3(V(22.1, 0.7, -25.3), V(23.5, 1.6, -24.3)), up: V(23.7, 2.67, -24.8), yaw: -Math.PI / 2 },
      horde: { from: 30.5, to: -30.5, x: [7.3, 8.7], doors: [] },
      brief: { from: V(8.6, 0, 9), stand: V(7.4, 0, 5.4) },
      brawls: [
        { centre: V(8.2, 0, 9.5), yaw: 0.4 },
        { centre: V(7.8, 0, -11), yaw: -0.8 }
      ],
      duel: { crew: V(8, 0, 20.2), guard: V(8, 0, -22.2) },
      guards,
      corpses,
      thrown: { from: V(21.2, 0, -22.6), to: V(19.0, 1.3, -14.25), pane: throwPane, trigger: new THREE.Box3(V(17, 0, -16.5), V(19.5, 3, -13.5)) },
      rooms,
      lounge: { guards: loungeGuards, feeds: loungeFeeds },
      regionGroups: this.regionGroups
    };
  }

  /**
   * One mesh per material for everything that never moves: a level built of
   * a few thousand boxes drawn in a few dozen calls. Shot at and seen past
   * as before (what was a shootable or an occluder still is: its merged mesh).
   */
  private regionGroups = new Map<string, THREE.Group>();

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
        continue;
      }
      const groups: Record<'s' | 'so' | 'n', THREE.Mesh[]> = { s: [], so: [], n: [] };
      for (const m of list) groups[occl.has(m) ? 'so' : shoot.has(m) ? 's' : 'n'].push(m);
      for (const [k, ms] of Object.entries(groups) as ['s' | 'so' | 'n', THREE.Mesh[]][]) {
        if (ms.length < 2) {
          for (const m of ms) if (region !== shared) region.attach(m);
          continue;
        }
        const geos = ms.map((m) => {
          let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
          if (g.index) g = g.toNonIndexed();
          for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
          if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
          return g;
        });
        const merged = mergeGeometries(geos, false);
        if (!merged) continue;
        const surf = ms[0].userData.surface;
        for (const m of ms) {
          m.removeFromParent();
          const i = this.shootables.indexOf(m);
          if (i >= 0) this.shootables.splice(i, 1);
          const j = this.occluders.indexOf(m);
          if (j >= 0) this.occluders.splice(j, 1);
        }
        const mesh = new THREE.Mesh(merged, mat);
        if (surf) mesh.userData.surface = surf;
        region.add(mesh);
        if (k !== 'n') this.shootables.push(mesh);
        if (k === 'so') this.occluders.push(mesh);
      }
    }
  }
}
