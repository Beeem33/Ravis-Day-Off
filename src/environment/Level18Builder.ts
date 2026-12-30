import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider, Waypoint } from './OfficeLevelBuilder';
import { controlConsole, warningSign, barrel, electricalBox } from './MechanicalProps';
import { mergeStatic, raycastByPiece, type Piece } from './mergeStatic';
import { buildAnnex, bar, cone, nettingCanvas, Y20, Y21, type Annex, type AnnexKit } from './Level18Vents';
import {
  liftModel, laserModel, mountedGun, canvasTex, hazardCanvas, concreteCanvas, gratingCanvas, wiredGlassCanvas, stencilCanvas, signCanvas,
  LIFT_W, type LiftModel, type LaserModel, type MountedGun, type GateSide
} from './Level18Props';

/**
 * Level 18 — THE LIFT LOBBY. Calamity Company's lift shaft: a concrete well
 * eighteen metres across and twenty-two levels deep, steel columns and ring
 * beams up its walls, cold work lamps, the fog closing it in above and below.
 * Nine open works lifts fill it in a grid, each hung on four wires from the
 * crown, every one going up or down. The walls are blank but for the few
 * openings the night needs: the ledge with the barrel, the corridor round
 * one corner, the site office with the keypad's code, the room they swing
 * out of on ropes, the laser's bay. At the bottom, the yard he
 * comes in by; at the top, the crown the lifts hang from and the control
 * cab the middle lift rises into. Two levels short of that, a footbridge
 * half built across the way up, and the way round it (Level18Vents).
 */

/** The shaft's walls stand at ±A. */
export const A = 9;
/** Behind the hall level's doors: its corridor's back wall. */
export const COR = 12.4;
export const FH = 5.5;
export const FLOORS = 22;
/** The top of the shaft: the crown's girders sit here. */
export const CROWN_Y = (FLOORS + 1) * FH;
export const ROOF_Y = CROWN_Y;
/** The control cab's floor (the middle lift's deck, all the way up). */
export const ROOM_Y = CROWN_Y + 2.6;
/** Shaft spacing: the grid's lines at -SH, 0, SH. */
export const SH = 5.7;
/** The highest any lift but the middle one can go (its shackles under the crown). */
export const LIFT_MAX = CROWN_Y - 3.1;
/** The deck's top at the bottom of travel (on the buffers). */
export const LIFT_MIN = 0.35;
/** Which level each part of it happens on. */
export const EV = { barrel: 13, hall: 7, code: 9, swing: 14, laser: 14, store: 20, fans: 21 } as const;

export type LiftId = 'NW' | 'N' | 'NE' | 'W' | 'C' | 'E' | 'SW' | 'S' | 'SE';
export type Side = 'n' | 's' | 'e' | 'w';

export interface Lift {
  id: LiftId;
  x: number;
  z: number;
  /** The deck's top. */
  y: number;
  min: number;
  max: number;
  model: LiftModel;
  /** Its solids in the world, each with its box in the deck's frame. */
  colliders: { c: Collider; local: THREE.Box3 }[];
  ropes: THREE.Mesh;
  sheaveY: number;
}

export interface Door {
  floor: number;
  side: Side;
  at: THREE.Vector3;
  axis: 'x' | 'z';
  out: THREE.Vector3;
  leaves: THREE.Mesh[];
  lampMat: THREE.MeshStandardMaterial;
  collider: Collider;
  k: number;
  want: number;
}

export interface Level18Data {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  occluders: THREE.Object3D[];
  glassPanes: [];
  waypoints: Waypoint[];
  lifts: Record<LiftId, Lift>;
  doors: Door[];
  door(floor: number, side: Side, u: number): Door;
  laser: LaserModel;
  gun: MountedGun;
  start: { pos: THREE.Vector3; yaw: number };
  hallGuards: { pos: THREE.Vector3; yaw: number }[];
  /** Where the barrel's wheeled to the edge from, and the ledge's lip. */
  barrelLedge: { from: THREE.Vector3; edge: THREE.Vector3 };
  /** The site office: the whiteboard's material (the scene writes the code on it), the guards' posts, its middle, the lift's call button inside the door. */
  codeRoom: { board: THREE.MeshStandardMaterial; guards: { pos: THREE.Vector3; yaw: number }[]; centre: THREE.Vector3; call: THREE.Mesh; callMat: THREE.MeshStandardMaterial };
  /**
   * The swing room, across the shaft from the north lift: the floor's height,
   * its big door (blown out), and per rope its anchor on the beam over the
   * shaft, where they grab it at the lip, where they start from, and the hook
   * over the door it's tied off to till then.
   */
  swing: { floorY: number; door: THREE.Mesh; ropes: { anchor: THREE.Vector3; grab: THREE.Vector3; back: THREE.Vector3; hook: THREE.Vector3 }[] };
  /** The door out of the cab: where to stand to open it; the leaf of it, hung on its hinge (0: shut); and what's in the way while it is. */
  wayOut: THREE.Vector3;
  cabDoor: THREE.Group;
  cabShut: Collider;
  /** The bridge across the shaft, and the way round it. */
  annex: Annex;
  /** Where steam comes off the pipes, and which way. */
  steam: { at: THREE.Vector3; dir: THREE.Vector3 }[];
  /** What needn't be drawn from too far down or up the shaft. */
  cull: Cullable[];
}

/** Which sides of each lift's rail have a gap in them to get on and off by. */
export const LIFT_OPENINGS: Record<LiftId, GateSide[]> = {
  SW: ['e', 'n'], W: ['s', 'w'], NW: ['n', 'e'], N: ['w', 'e', 's'], NE: ['w', 's'], E: ['n', 'w', 'e'], C: ['e', 'w', 'n'], S: ['w'], SE: ['w']
};

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const span = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
};

/** UVs from world position, `tile` metres to a repeat, by which plane the face lies in. */
function worldUVs(g: THREE.BufferGeometry, tile: number): void {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i));
    const ny = Math.abs(n.getY(i));
    const nz = Math.abs(n.getZ(i));
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    if (ny > nx && ny > nz) uv.set([x / tile, z / tile], i * 2);
    else if (nx > nz) uv.set([z / tile, y / tile], i * 2);
    else uv.set([x / tile, y / tile], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

interface PartFlags {
  shoot?: boolean;
  occlude?: boolean;
  surface?: string;
  tile?: number;
}

/** An opening in a wall: which level and wall, where along it, how wide and high. */
interface Opening {
  level: number;
  side: Side;
  u: number;
  w: number;
  h: number;
}

const DW = 0.95;
const DH = 2.6;
const OPENINGS: Opening[] = [
  { level: 0, side: 's', u: -2.2, w: DW * 2, h: DH },
  { level: EV.barrel, side: 'w', u: SH, w: DW * 2, h: DH },
  { level: EV.hall, side: 'w', u: 0, w: DW * 2, h: DH },
  { level: EV.hall, side: 'n', u: -SH, w: DW * 2, h: DH },
  { level: EV.hall, side: 'w', u: -3.2, w: 2.4, h: 1.3 },
  { level: EV.code, side: 'n', u: -SH, w: 2.2, h: DH },
  { level: EV.swing, side: 's', u: 0, w: 3.8, h: 3.0 },
  { level: EV.laser, side: 'w', u: -SH, w: 3.2, h: 3.6 },
  { level: EV.store, side: 'n', u: 0, w: DW * 2, h: DH },
  { level: EV.fans, side: 'e', u: 0, w: DW * 2, h: DH },
  { level: EV.fans, side: 'e', u: 1.9, w: 1.3, h: 1.3 }
];

export const SHAFTS: Record<LiftId, [number, number]> = {
  NW: [-SH, -SH], N: [0, -SH], NE: [SH, -SH],
  W: [-SH, 0], C: [0, 0], E: [SH, 0],
  SW: [-SH, SH], S: [0, SH], SE: [SH, SH]
};

/** Something the scene can leave out of the picture: its middle, its reach, and whether it's in the rooms behind the shaft's walls up top. */
export interface Cullable {
  o: THREE.Object3D;
  at: THREE.Vector3;
  r: number;
  annex: boolean;
}

/** Behind the walls, up round the bridge: the store, the ducts, the air shaft, the fan room. */
const isAnnex = (p: THREE.Vector3): boolean => p.y > 92 && p.y < CROWN_Y && (p.x > A + 0.6 || p.z < -A - 0.6);

export class Level18Builder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private flags = new Map<THREE.Material, PartFlags>();
  private doors: Door[] = [];
  private dressing: THREE.Object3D[] = [];
  private M!: Record<string, THREE.Material>;

  private mat(name: string, m: THREE.Material, f: PartFlags = {}): THREE.Material {
    this.flags.set(m, { shoot: true, occlude: true, surface: 'concrete', ...f });
    this.M[name] = m;
    return m;
  }

  private add(m: THREE.Material, g: THREE.BufferGeometry): void {
    let l = this.parts.get(m);
    if (!l) this.parts.set(m, (l = []));
    const geo = g.index ? g.toNonIndexed() : g;
    const tile = this.flags.get(m)?.tile;
    if (tile) worldUVs(geo, tile);
    l.push(geo);
  }

  private solid(m: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, collide = true): void {
    this.add(m, span(x0, y0, z0, x1, y1, z1));
    if (collide) this.block(x0, y0, z0, x1, y1, z1);
  }

  private block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider {
    const c: Collider = { box: new THREE.Box3(V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))) };
    this.colliders.push(c);
    return c;
  }

  private sideRect(side: Side, u0: number, u1: number, w0: number, w1: number): [number, number, number, number] {
    switch (side) {
      case 'n': return [u0, -w1, u1, -w0];
      case 's': return [u0, w0, u1, w1];
      case 'w': return [-w1, u0, -w0, u1];
      default: return [w0, u0, w1, u1];
    }
  }

  private sideBox(side: Side, u0: number, u1: number, y0: number, y1: number, w0: number, w1: number, m: THREE.Material, collide = false): void {
    const [x0, z0, x1, z1] = this.sideRect(side, u0, u1, w0, w1);
    this.solid(m, x0, y0, z0, x1, y1, z1, collide);
  }

  private sidePoint(side: Side, u: number, w: number, y: number): THREE.Vector3 {
    switch (side) {
      case 'n': return V(u, y, -w);
      case 's': return V(u, y, w);
      case 'w': return V(-w, y, u);
      default: return V(w, y, u);
    }
  }

  private inward(side: Side): number {
    return side === 'n' ? Math.PI : side === 's' ? 0 : side === 'w' ? -Math.PI / 2 : Math.PI / 2;
  }

  private place(o: THREE.Object3D, x: number, y: number, z: number, yaw = 0, merge = true): THREE.Object3D {
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    this.group.add(o);
    if (merge) this.dressing.push(o);
    return o;
  }

  // -------------------------------------------------------------- build

  build(): Level18Data {
    this.makeMaterials();
    this.buildWalls();
    this.buildYard();
    this.buildShafts();
    const lifts = this.buildLifts();
    const barrelLedge = this.buildBarrelLedge();
    this.buildHall();
    const codeRoom = this.buildCodeRoom();
    const swing = this.buildSwingRoom();
    const laser = this.buildLaserBay();
    const gun = mountedGun();
    this.buildCab();
    const annex = buildAnnex(this.kit());
    this.door(EV.store, 'n', 0);
    this.door(EV.fans, 'e', 0);
    this.bridge('e', 0, Y21);
    const steam = this.buildDetail();
    this.buildLights();
    this.shootables = mergeStatic(this.group, this.dressing, this.shootables, { cell: 20 });
    const cull = this.cullable();
    this.flush();
    const hy = EV.hall * FH;
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      occluders: this.occluders,
      glassPanes: [],
      waypoints: this.hallWaypoints(),
      lifts,
      doors: this.doors,
      door: (floor, side, u) => this.doors.find((d) => d.floor === floor && d.side === side && Math.abs((d.axis === 'x' ? d.at.x : d.at.z) - u) < 0.1)!,
      laser,
      gun,
      start: { pos: V(-2.2, 0, 7.9), yaw: 0.35 },
      hallGuards: [
        { pos: V(-10.9, hy, -4.5), yaw: 0 },
        { pos: V(-10.7, hy, -10.7), yaw: -Math.PI / 4 },
        { pos: V(-4.5, hy, -10.9), yaw: -Math.PI / 2 }
      ],
      barrelLedge,
      codeRoom,
      swing,
      wayOut: V(0, ROOM_Y, 2.35),
      cabDoor: this.cabDoor,
      cabShut: this.cabShut,
      annex,
      steam,
      cull: [...cull, ...this.annexParts]
    };
  }

  private makeMaterials(): void {
    this.M = {};
    const t = (c: HTMLCanvasElement): THREE.CanvasTexture => canvasTex(c, 1, 1);
    const conc = t(concreteCanvas(1));
    const concDark = t(concreteCanvas(3, 34));
    this.mat('wall', new THREE.MeshStandardMaterial({ map: conc, color: 0x9c9a94, roughness: 0.92 }), { tile: 4.5 });
    this.mat('darkConcrete', new THREE.MeshStandardMaterial({ map: concDark, color: 0x7a7874, roughness: 0.92 }), { tile: 4 });
    this.mat('floor', new THREE.MeshStandardMaterial({ map: concDark, color: 0x6c6a66, roughness: 0.85 }), { tile: 3 });
    this.mat('grating', new THREE.MeshStandardMaterial({ map: t(gratingCanvas()), color: 0xb4b8bc, roughness: 0.5, metalness: 0.65, alphaTest: 0.5, side: THREE.DoubleSide }), { surface: 'metal', tile: 1.2, occlude: false });
    this.mat('steel', new THREE.MeshStandardMaterial({ color: 0x4e545a, roughness: 0.55, metalness: 0.65 }), { surface: 'metal' });
    this.mat('rust', new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.8, metalness: 0.35 }), { surface: 'metal' });
    this.mat('rail', new THREE.MeshStandardMaterial({ color: 0x484c52, roughness: 0.5, metalness: 0.7 }), { surface: 'metal' });
    this.mat('yellow', new THREE.MeshStandardMaterial({ color: 0xc8a020, roughness: 0.55, metalness: 0.3, emissive: 0x2a1c00 }), { surface: 'metal' });
    this.mat('pipe', new THREE.MeshStandardMaterial({ color: 0x4e5a48, roughness: 0.6, metalness: 0.5 }), { surface: 'metal', occlude: false });
    this.mat('hazard', new THREE.MeshStandardMaterial({ map: t(hazardCanvas()), roughness: 0.6 }), { occlude: false });
    this.mat('wired', new THREE.MeshStandardMaterial({ map: t(wiredGlassCanvas()), color: 0xc8dcd4, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }), { shoot: false, occlude: false, tile: 1.6 });
    this.mat('lamp', new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xe4eeff, emissiveIntensity: 2.4 }), { occlude: false, shoot: false });
    this.mat('black', new THREE.MeshBasicMaterial({ color: 0x050505 }), { occlude: false, shoot: false });
  }

  /** The part of each material's fixed geometry that's round the bridge, behind the shaft's walls. */
  private annexParts: Cullable[] = [];

  /**
   * One mesh a material for the shaft and one for the rooms behind its walls up
   * top (never seen from below), rays tried on them piece by piece: a round, or
   * a man's look at Ravi, costs the few girders in its way and not the tower.
   */
  private flush(): void {
    const mid = V(0, 0, 0);
    for (const [m, list] of this.parts) {
      const f = this.flags.get(m) ?? {};
      const zones: [THREE.BufferGeometry[], Piece[]][] = [[[], []], [[], []]];
      for (const g of list) {
        g.computeBoundingBox();
        g.boundingBox!.getCenter(mid);
        const [geos, pieces] = zones[isAnnex(mid) ? 1 : 0];
        const last = pieces[pieces.length - 1];
        geos.push(g);
        pieces.push({ first: last ? last.first + last.count : 0, count: g.attributes.position.count, box: g.boundingBox!.clone() });
      }
      zones.forEach(([geos, pieces], zone) => {
        if (!geos.length) return;
        const geo = mergeGeometries(geos, false);
        if (!geo) return;
        geo.computeBoundingSphere();
        const mesh = new THREE.Mesh(geo, m);
        raycastByPiece(mesh, pieces);
        mesh.userData.surface = f.surface ?? 'concrete';
        this.group.add(mesh);
        if (f.shoot !== false) this.shootables.push(mesh);
        if (f.occlude !== false) this.occluders.push(mesh);
        if (zone) this.annexParts.push({ o: mesh, at: geo.boundingSphere!.center.clone(), r: geo.boundingSphere!.radius, annex: true });
      });
    }
    this.parts.clear();
  }

  /** Everything stood in the level on its own (signs, doors, lamps, props), and where: what the scene needn't draw when it's lost in the haze. */
  private cullable(): Cullable[] {
    const out: Cullable[] = [];
    const box = new THREE.Box3();
    const ball = new THREE.Sphere();
    this.group.updateMatrixWorld(true);
    for (const o of this.group.children) {
      if ((o as THREE.Light).isLight || o.userData.roams) continue;
      box.setFromObject(o).getBoundingSphere(ball);
      if (!(ball.radius > 0) || ball.radius > 24) continue;
      out.push({ o, at: ball.center.clone(), r: ball.radius, annex: isAnnex(ball.center) });
    }
    return out;
  }

  // ---------------------------------------------------------------- the shaft's walls

  /**
   * Four walls, yard to crown, solid but for the openings; a steel ring beam
   * round them at every level, columns up them between the shaft lines, a
   * pipe up two of them, the level's number stencilled on two walls.
   */
  private buildWalls(): void {
    const M = this.M;
    const T = 0.5;
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      const ns = side === 'n' || side === 's';
      const u0 = ns ? -A - T : -A;
      const u1 = ns ? A + T : A;
      for (let k = 0; k <= FLOORS; k++) {
        const y0 = k * FH;
        const y1 = (k + 1) * FH;
        const ops = OPENINGS.filter((o) => o.level === k && o.side === side).sort((a, b) => a.u - b.u);
        if (!ops.length) {
          this.sideBox(side, u0, u1, y0, y1, A, A + T, M.wall, true);
          continue;
        }
        let u = u0;
        for (const o of ops) {
          this.sideBox(side, u, o.u - o.w / 2, y0, y1, A, A + T, M.wall, true);
          const sill = o.h < 2 ? 1.1 : 0;
          if (sill) this.sideBox(side, o.u - o.w / 2, o.u + o.w / 2, y0, y0 + sill, A, A + T, M.wall, true);
          this.sideBox(side, o.u - o.w / 2, o.u + o.w / 2, y0 + sill + o.h, y1, A, A + T, M.wall, true);
          this.sideBox(side, o.u - o.w / 2 - 0.12, o.u - o.w / 2, y0 + sill, y0 + sill + o.h, A - 0.06, A + 0.1, M.steel);
          this.sideBox(side, o.u + o.w / 2, o.u + o.w / 2 + 0.12, y0 + sill, y0 + sill + o.h, A - 0.06, A + 0.1, M.steel);
          this.sideBox(side, o.u - o.w / 2 - 0.12, o.u + o.w / 2 + 0.12, y0 + sill + o.h, y0 + sill + o.h + 0.12, A - 0.06, A + 0.1, M.steel);
          u = o.u + o.w / 2;
        }
        this.sideBox(side, u, u1, y0, y1, A, A + T, M.wall, true);
      }
      for (let k = 1; k <= FLOORS; k++) {
        const y = k * FH;
        this.sideBox(side, -A, A, y - 0.2, y + 0.2, A - 0.22, A, M.steel);
        this.sideBox(side, -A, A, y - 0.24, y - 0.2, A - 0.3, A, M.steel);
      }
      for (const cu of [-SH * 1.5, -SH / 2, SH / 2, SH * 1.5]) {
        const c = Math.sign(cu) * Math.min(Math.abs(cu), A - 0.3);
        // (the one that'd stand in the yard's doorway starts from its lintel)
        const y0 = side === 's' && Math.abs(c + 2.2) < DW + 0.2 ? DH + 0.12 : 0;
        this.sideBox(side, c - 0.2, c + 0.2, y0, CROWN_Y, A - 0.25, A, M.steel);
      }
      if (side === 'e' || side === 'w') {
        const pu = side === 'e' ? -7.6 : 7.6;
        const p = this.sidePoint(side, pu, A - 0.35, 0);
        const g = new THREE.CylinderGeometry(0.16, 0.16, CROWN_Y, 10);
        g.translate(p.x, CROWN_Y / 2, p.z);
        this.add(M.pipe, g);
      }
      for (let k = 0; k <= FLOORS; k++) {
        const y = k * FH;
        if ((k + (ns ? 0 : 1)) % 2 === 0)
          for (const lu of [-SH / 2, SH / 2]) {
            const lp = this.sidePoint(side, lu, A - 0.3, y + 4.2);
            this.add(M.lamp, span(lp.x - 0.18, lp.y - 0.12, lp.z - 0.18, lp.x + 0.18, lp.y + 0.12, lp.z + 0.18));
          }
        if (ns && k > 0) {
          const sm = this.signMat(k);
          if (!this.flags.has(sm)) this.flags.set(sm, { shoot: false, occlude: false });
          const sg = new THREE.PlaneGeometry(2.6, 1.3);
          sg.rotateY(this.inward(side) + Math.PI);
          const sp = this.sidePoint(side, side === 'n' ? SH : -SH, A - 0.03, y + 2.6);
          sg.translate(sp.x, sp.y, sp.z);
          this.add(sm, sg);
        }
      }
    }
  }

  private signMats = new Map<number, THREE.Material>();
  private signMat(k: number): THREE.Material {
    let m = this.signMats.get(k);
    if (!m) this.signMats.set(k, (m = new THREE.MeshStandardMaterial({ map: canvasTex(stencilCanvas(k)), transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })));
    return m;
  }

  /** A pair of sliding steel doors in an opening, a lamp over them: red shut, green open. */
  private door(level: number, side: Side, u: number): Door {
    const M = this.M;
    const y = level * FH;
    const axis: 'x' | 'z' = side === 'n' || side === 's' ? 'x' : 'z';
    const at = this.sidePoint(side, u, A + 0.25, y);
    const [x0, z0, x1, z1] = this.sideRect(side, u - DW, u + DW, A + 0.2, A + 0.3);
    const collider = this.block(x0, y, z0, x1, y + DH, z1);
    const out = this.sidePoint(side, 0, -1, 0).sub(this.sidePoint(side, 0, 0, 0)).normalize();
    const leaves: THREE.Mesh[] = [];
    for (const s of [-1, 1]) {
      const leaf = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(DW, DH, 0.1) : new THREE.BoxGeometry(0.1, DH, DW), M.steel);
      const pane = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(DW * 0.45, 0.6, 0.11) : new THREE.BoxGeometry(0.11, 0.6, DW * 0.45), M.wired);
      pane.position.y = 0.5;
      leaf.add(pane);
      leaf.position.set(at.x + (axis === 'x' ? (s * DW) / 2 : 0), y + DH / 2, at.z + (axis === 'z' ? (s * DW) / 2 : 0));
      leaf.userData.home = leaf.position.clone();
      leaf.userData.dir = s;
      leaf.userData.surface = 'metal';
      this.group.add(leaf);
      this.shootables.push(leaf);
      leaves.push(leaf);
    }
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 1.8 });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.26), lampMat);
    lamp.position.copy(this.sidePoint(side, u, A - 0.15, y + DH + 0.35));
    this.group.add(lamp);
    const d: Door = { floor: level, side, at, axis, out, leaves, lampMat, collider, k: 0, want: 0 };
    this.doors.push(d);
    return d;
  }

  /** A grating bridge from a wall opening out to a lift's way on, railings both sides. */
  private bridge(side: Side, u: number, y: number, w = 1.8): void {
    const M = this.M;
    const w0 = SH + LIFT_W / 2 - 0.02;
    const w1 = A;
    this.sideBox(side, u - w / 2, u + w / 2, y - 0.05, y, w0, w1, M.grating);
    const [x0, z0, x1, z1] = this.sideRect(side, u - w / 2, u + w / 2, w0, w1);
    this.block(x0, y - 0.3, z0, x1, y, z1);
    for (const s of [-1, 1]) {
      const e = u + (s * w) / 2;
      for (const yy of [1.05, 0.55]) this.sideBox(side, e - 0.03, e + 0.03, y + yy - 0.03, y + yy + 0.03, w0, w1, M.yellow);
      this.sideBox(side, e - 0.03, e + 0.03, y, y + 1.08, w0, w0 + 0.06, M.yellow);
      this.sideBox(side, e - 0.03, e + 0.03, y, y + 1.08, w1 - 0.06, w1, M.yellow);
      const [rx0, rz0, rx1, rz1] = this.sideRect(side, e - 0.05, e + 0.05, w0, w1);
      this.block(rx0, y, rz0, rx1, y + 2.4, rz1);
    }
    this.sideBox(side, u - w / 2, u + w / 2, y - 0.25, y - 0.05, w0, w0 + 0.12, M.steel);
    this.sideBox(side, u - w / 2, u + w / 2, y + 0.002, y + 0.008, w0, w0 + 0.3, M.hazard);
  }

  // ---------------------------------------------------------------- the yard

  private buildYard(): void {
    const M = this.M;
    this.solid(M.floor, -A - 1, -0.6, -A - 1, A + 1, 0, A + 1);
    for (const g of [-SH * 1.5, -SH / 2, SH / 2, SH * 1.5]) {
      const gg = Math.sign(g) * Math.min(Math.abs(g), A - 0.4);
      this.add(M.yellow, span(gg - 0.06, 0.002, -A, gg + 0.06, 0.006, A));
      this.add(M.yellow, span(-A, 0.002, gg - 0.06, A, 0.006, gg + 0.06));
    }
    this.door(0, 's', -2.2);
    // (the lobby he comes in from, off the B wing's back stairs)
    this.recess('s', -4.1, -0.3, 0, 3.4, 3.4);
    this.add(M.hazard, span(-3.15, 0.002, A + 0.55, -1.25, 0.006, A + 0.85));
    for (const [x, z, k] of [[-8.3, -7.6, 'rust'], [-7.6, -8.4, 'yellow'], [8.4, 7.4, 'rust'], [8.3, -8.3, 'blue']] as const) {
      this.place(barrel(k), x, 0, z, Math.random() * 3);
      this.block(x - 0.3, 0, z - 0.3, x + 0.3, 0.9, z + 0.3);
    }
    this.place(warningSign(['DANGER', 'MOVING LIFTS'], 0.8, 0.45), 0.5, 1.6, A - 0.05, Math.PI);
  }

  // ---------------------------------------------------------------- shafts and the crown

  private buildShafts(): void {
    const M = this.M;
    const W = LIFT_W / 2 - 0.05;
    for (const id of Object.keys(SHAFTS) as LiftId[]) {
      const [x, z] = SHAFTS[id];
      this.solid(M.darkConcrete, x - 1.7, 0, z - 1.7, x + 1.7, 0.1, z + 1.7);
      this.add(M.hazard, span(x - 1.7, 0.101, z - 1.7, x + 1.7, 0.105, z - 1.45));
      if (id === 'C') continue;
      // the two beams its wires hang from, and a clamp for each wire
      for (const s of [-1, 1]) {
        this.add(M.steel, span(x - SH / 2, CROWN_Y - 0.35, z + s * W - 0.12, x + SH / 2, CROWN_Y, z + s * W + 0.12));
        for (const t of [-1, 1]) this.add(M.steel, span(x + t * W - 0.1, CROWN_Y - 0.5, z + s * W - 0.1, x + t * W + 0.1, CROWN_Y - 0.35, z + s * W + 0.1));
      }
    }
    const Y0 = CROWN_Y;
    const Y1 = CROWN_Y + 0.9;
    for (const g of [-SH * 1.5, -SH / 2, SH / 2, SH * 1.5]) {
      const gg = Math.sign(g) * Math.min(Math.abs(g), A);
      this.add(M.yellow, span(gg - 0.25, Y0, -A, gg + 0.25, Y1, A));
      this.add(M.yellow, span(-A, Y0, gg - 0.25, A, Y1, gg + 0.25));
    }
    // The shaft's own ceiling, shut over the girders and the winding gear: joists under a concrete deck, the one
    // hole through it the middle lift's, lined all the way up into the control cab's floor
    const h = LIFT_W / 2 + 0.05;
    const D0 = CROWN_Y + 0.95;
    const D1 = CROWN_Y + 1.25;
    const E = A + 0.5;
    for (const [x0, z0, x1, z1] of [[-E, -E, E, -h - 0.1], [-E, h + 0.1, E, E], [-E, -h - 0.1, -h - 0.1, h + 0.1], [h + 0.1, -h - 0.1, E, h + 0.1]] as const) this.add(M.darkConcrete, span(x0, D0, z0, x1, D1, z1));
    for (let z = -8.4; z < 8.5; z += 1.2) {
      const runs = Math.abs(z) < h + 0.3 ? [[-A, -h - 0.3], [h + 0.3, A]] : [[-A, A]];
      for (const [x0, x1] of runs) {
        this.add(M.steel, span(x0, D0 - 0.24, z - 0.03, x1, D0, z + 0.03));
        this.add(M.steel, span(x0, D0 - 0.27, z - 0.09, x1, D0 - 0.24, z + 0.09));
      }
    }
    // (the walls carried up to it)
    for (const side of ['n', 's', 'e', 'w'] as Side[]) this.sideBox(side, -E, E, CROWN_Y, D1, A, E, M.wall);
    const top = ROOM_Y - 0.3;
    for (const s of [-1, 1]) {
      this.add(M.steel, span(-h - 0.12, D0 - 0.3, s * h, h + 0.12, top, s * (h + 0.12)));
      this.add(M.steel, span(s * h, D0 - 0.3, -h, s * (h + 0.12), top, h));
      // a striped lip round the way in, a lamp let into each side, a yellow band where the cab begins
      this.add(M.hazard, span(-h - 0.24, D0 - 0.32, s * h, h + 0.24, D0 - 0.3, s * (h + 0.24)));
      this.add(M.hazard, span(s * h, D0 - 0.32, -h, s * (h + 0.24), D0 - 0.3, h));
      this.add(M.lamp, span(-0.55, D0 + 0.55, s * (h - 0.008), 0.55, D0 + 0.63, s * h));
      this.add(M.lamp, span(s * (h - 0.008), D0 + 0.55, -0.55, s * h, D0 + 0.63, 0.55));
      this.add(M.yellow, span(-h, top - 0.1, s * (h - 0.006), h, top, s * h));
      this.add(M.yellow, span(s * (h - 0.006), top - 0.1, -h, s * h, top, h));
    }
  }

  private buildLifts(): Record<LiftId, Lift> {
    const out = {} as Record<LiftId, Lift>;
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.4, metalness: 0.8 });
    for (const id of Object.keys(SHAFTS) as LiftId[]) {
      const [x, z] = SHAFTS[id];
      // (the crew's lift, north-east: its post in the corner between its two ways on, like the rest; the disco clear of it)
      const panelCorner: 1 | -1 | [number, number] = id === 'NE' ? [-1, 1] : id === 'E' || id === 'C' ? -1 : 1;
      const model = liftModel({ crates: id === 'NW' ? 2 : 0, panelCorner, openings: LIFT_OPENINGS[id], keypad: id === 'N' });
      const max = id === 'C' ? ROOM_Y : LIFT_MAX;
      model.group.position.set(x, LIFT_MIN, z);
      model.group.userData.roams = true;
      this.group.add(model.group);
      const colliders: Lift['colliders'] = model.solids.map((local) => ({ c: { box: local.clone().translate(V(x, LIFT_MIN, z)) } as Collider, local }));
      const geo = mergeGeometries(
        model.wires.map((w) => {
          const g = new THREE.CylinderGeometry(0.032, 0.032, 1, 6, 1, true);
          g.translate(w.x, 0.5, w.z);
          return g;
        }),
        false
      )!;
      const ropes = new THREE.Mesh(geo, ropeMat);
      ropes.frustumCulled = false;
      ropes.userData.roams = true;
      this.group.add(ropes);
      const sheaveY = id === 'C' ? ROOM_Y + 3.0 : CROWN_Y - 0.5;
      out[id] = { id, x, z, y: LIFT_MIN, min: LIFT_MIN, max, model, colliders, ropes, sheaveY };
    }
    return out;
  }

  // ---------------------------------------------------------------- the openings

  /** A box of a room behind an opening: floor, ceiling, three walls, a lamp. */
  private recess(side: Side, u0: number, u1: number, level: number, depth: number, h = 3.4): void {
    const M = this.M;
    const y = level * FH;
    const w0 = A + 0.5;
    const w1 = A + 0.5 + depth;
    this.sideBox(side, u0, u1, y - 0.4, y, w0 - 0.5, w1, M.floor, true);
    this.sideBox(side, u0, u1, y + h, y + h + 0.3, w0, w1, M.darkConcrete, true);
    this.sideBox(side, u0, u1, y, y + h, w1, w1 + 0.3, M.darkConcrete, true);
    this.sideBox(side, u0 - 0.3, u0, y, y + h, w0, w1, M.darkConcrete, true);
    this.sideBox(side, u1, u1 + 0.3, y, y + h, w0, w1, M.darkConcrete, true);
    const lp = this.sidePoint(side, (u0 + u1) / 2, (w0 + w1) / 2, y + h - 0.1);
    this.add(M.lamp, span(lp.x - 0.3, lp.y - 0.06, lp.z - 0.3, lp.x + 0.3, lp.y, lp.z + 0.3));
  }

  /** Level 13, west wall: a doorway with a short ledge out of it, over the south-west lift's shaft. */
  private buildBarrelLedge(): Level18Data['barrelLedge'] {
    const M = this.M;
    const y = EV.barrel * FH;
    this.recess('w', SH - 2.2, SH + 2.2, EV.barrel, 3);
    this.door(EV.barrel, 'w', SH);
    this.solid(M.grating, -A, y - 0.05, SH - 0.9, -A + 0.9, y, SH + 0.9, false);
    this.block(-A, y - 0.3, SH - 0.9, -A + 0.9, y, SH + 0.9);
    for (const s of [-1, 1]) {
      this.solid(M.yellow, -A, y + 1.02, SH + s * 0.9 - 0.03, -A + 0.9, y + 1.08, SH + s * 0.9 + 0.03, false);
      this.block(-A, y, SH + s * 0.9 - 0.05, -A + 0.9, y + 1.1, SH + s * 0.9 + 0.05);
    }
    this.solid(M.steel, -A, y - 0.25, SH - 0.9, -A + 0.9, y - 0.05, SH - 0.8, false);
    this.solid(M.steel, -A, y - 0.25, SH + 0.8, -A + 0.9, y - 0.05, SH + 0.9, false);
    return { from: V(-A - 1.6, y, SH), edge: V(-A + 0.75, y, SH) };
  }

  /**
   * Level 7: in at the west wall's middle door from the stalled lift, up the
   * corridor and round the north-west corner, out at the north wall's west
   * door onto the north-west lift. A window beside the west door shows the way.
   */
  private buildHall(): void {
    const M = this.M;
    const y = EV.hall * FH;
    const H = 4.2;
    this.solid(M.floor, -COR, y - 0.4, -COR, -A, y, A - 1);
    this.solid(M.floor, -COR, y - 0.4, -COR, A - 1, y, -A);
    this.solid(M.darkConcrete, -COR, y + H, -COR, -A, y + H + 0.3, A - 1);
    this.solid(M.darkConcrete, -COR, y + H, -COR, A - 1, y + H + 0.3, -A);
    this.solid(M.darkConcrete, -COR - 0.3, y, -COR - 0.3, -COR, y + H, A - 1);
    this.solid(M.darkConcrete, -COR, y, -COR - 0.3, A - 1, y + H, -COR);
    this.solid(M.darkConcrete, -COR, y, A - 1, -A - 0.5, y + H, A - 0.7);
    this.solid(M.darkConcrete, A - 1, y, -COR, A - 0.7, y + H, -A - 0.5);
    for (const [x0, z0, x1, z1] of [[-COR + 0.25, -COR + 0.25, -COR + 0.25, A - 1], [-COR + 0.25, -COR + 0.25, A - 1, -COR + 0.25]] as const) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const g = new THREE.CylinderGeometry(0.12, 0.12, len, 10);
      if (x0 === x1) g.rotateX(Math.PI / 2);
      else g.rotateZ(Math.PI / 2);
      g.translate((x0 + x1) / 2, y + 3.4, (z0 + z1) / 2);
      this.add(M.pipe, g);
    }
    for (const [x, z] of [[-10.7, 4], [-10.7, -2], [-10.7, -8], [-6, -10.7], [0, -10.7], [5, -10.7]] as const) this.add(M.lamp, span(x - 0.3, y + H - 0.08, z - 0.3, x + 0.3, y + H, z + 0.3));
    this.door(EV.hall, 'w', 0);
    this.door(EV.hall, 'n', -SH);
    this.bridge('w', 0, y);
    this.bridge('n', -SH, y);
    // the window beside the west door
    this.sideBox('w', -3.2 - 1.2, -3.2 + 1.2, y + 1.1, y + 2.4, A + 0.22, A + 0.28, M.wired, true);
    // cover: lockers, a workbench, drums, a cabinet
    for (let i = 0; i < 5; i++) {
      const z = -6.8 + i * 0.6;
      this.solid(M.steel, -COR + 0.05, y, z - 0.29, -COR + 0.55, y + 1.9, z + 0.29);
    }
    this.solid(M.rust, -COR + 0.1, y, -COR + 0.1, -10.2, y + 0.9, -COR + 0.8);
    for (const [x, z, k] of [[-11.8, 2.2, 'blue'], [-11.8, 2.85, 'rust'], [-2.5, -11.8, 'yellow'], [3.8, -11.8, 'rust']] as const) {
      this.place(barrel(k), x, y, z, Math.random() * 3);
      this.block(x - 0.3, y, z - 0.3, x + 0.3, y + 0.9, z + 0.3);
    }
    this.place(electricalBox(1.0, 1.6), -6.5, y, -COR + 0.3, 0);
    this.block(-7.0, y, -COR, -6.0, y + 1.6, -COR + 0.5);
    this.place(warningSign([`LEVEL ${EV.hall}`, 'NORTH LIFTS →'], 0.8, 0.4), -COR + 0.05, y + 2.1, 0.8, Math.PI / 2);
  }

  private hallWaypoints(): Waypoint[] {
    const y = EV.hall * FH;
    const pts = [V(-9.4, y, 0), V(-10.7, y, 0), V(-10.7, y, 3.5), V(-10.7, y, 6.5), V(-10.7, y, -3.5), V(-10.7, y, -7.0), V(-10.7, y, -10.7), V(-7.0, y, -10.7), V(-3.5, y, -10.7), V(0, y, -10.7), V(3.5, y, -10.7), V(6.5, y, -10.7), V(-SH, y, -9.4)];
    const links: [number, number][] = [[0, 1], [1, 2], [2, 3], [1, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [7, 12], [8, 12]];
    const wps: Waypoint[] = pts.map((pos) => ({ pos, links: [] }));
    for (const [a, b] of links) {
      wps[a].links.push(b);
      wps[b].links.push(a);
    }
    return wps;
  }

  /**
   * Level 9, north wall, over the north-west lift's shaft: the site office.
   * A bridge out to the lift, a doorway with a sign over it, a desk, a
   * whiteboard on the back wall with the north lift's code on it.
   */
  private buildCodeRoom(): Level18Data['codeRoom'] {
    const M = this.M;
    const lv = EV.code;
    const y = lv * FH;
    const u = -SH;
    this.recess('n', u - 2.6, u + 2.6, lv, 4.6, 3.0);
    this.bridge('n', u, y);
    // the sign over the doorway, on the shaft side
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.6), new THREE.MeshStandardMaterial({ map: canvasTex(signCanvas('SITE OFFICE', 'NO UNAUTHORISED ENTRY')), roughness: 0.7 }));
    sign.position.set(u, y + DH + 0.55, -A + 0.04);
    this.group.add(sign);
    // the desk, its chair, a filing cabinet, a kettle's shelf
    const back = -A - 0.5 - 4.6;
    this.solid(M.rust, u + 0.3, y + 0.72, back + 0.9, u + 2.1, y + 0.78, back + 1.75);
    for (const [dx, dz] of [[0.35, 0.95], [2.05, 0.95], [0.35, 1.7], [2.05, 1.7]] as const) this.solid(M.steel, u + dx - 0.03, y, back + dz - 0.03, u + dx + 0.03, y + 0.72, back + dz + 0.03, false);
    this.block(u + 0.3, y, back + 0.9, u + 2.1, y + 0.78, back + 1.75);
    this.solid(M.steel, u - 2.5, y, back + 0.05, u - 1.9, y + 1.35, back + 0.65);
    // the lift's call button, on the wall inside the door
    const front = -A - 0.5;
    this.add(M.yellow, span(u + 1.38, y + 1.08, front - 0.07, u + 1.62, y + 1.42, front));
    const callMat = new THREE.MeshStandardMaterial({ color: 0x0a4a14, roughness: 0.4, emissive: 0x2aff55, emissiveIntensity: 0.6 });
    const call = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16), callMat);
    call.rotation.x = Math.PI / 2;
    call.position.set(u + 1.5, y + 1.22, front - 0.09);
    this.group.add(call);
    const cs = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.16), new THREE.MeshStandardMaterial({ map: canvasTex(signCanvas('CALL LIFT')), roughness: 0.7 }));
    cs.position.set(u + 1.5, y + 1.58, front - 0.01);
    cs.rotation.y = Math.PI;
    this.group.add(cs);
    this.solid(M.yellow, u + 2.0, y, back + 2.6, u + 2.5, y + 0.9, back + 3.3);
    this.place(barrel('blue'), u - 2.0, y, back + 2.9, 0.4);
    this.block(u - 2.3, y, back + 2.6, u - 1.7, y + 0.9, back + 3.2);
    // the whiteboard, on the back wall, facing the door
    const board = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0), board);
    bm.position.set(u - 0.4, y + 1.55, back + 0.04);
    this.group.add(bm);
    this.add(M.steel, span(u - 1.25, y + 1.0, back, u + 0.45, y + 1.04, back + 0.08));
    this.add(M.steel, span(u - 1.25, y + 2.05, back, u + 0.45, y + 2.1, back + 0.04));
    return {
      board,
      guards: [
        { pos: V(u + 1.4, y, back + 2.2), yaw: 0 },
        { pos: V(u - 1.6, y, back + 1.6), yaw: 0.4 }
      ],
      centre: V(u, y, back + 2.3),
      call,
      callMat
    };
  }

  /**
   * Level 14, south wall, across the shaft from the north lift: a long bare
   * room behind a big steel door, and a beam right across the shaft high
   * over it, three ropes off it tied to hooks over the door, for them to swing
   * the width of the shaft on to whatever's stopped over there.
   */
  private buildSwingRoom(): Level18Data['swing'] {
    const M = this.M;
    const lv = EV.swing;
    const y = lv * FH;
    this.recess('s', -2.2, 2.2, lv, 5.0, 3.0);
    this.add(M.hazard, span(-1.9, y + 0.002, A + 0.1, 1.9, y + 0.006, A + 0.5));
    // The door: a steel slab ribbed and striped, filling the opening, till they blow it out
    const door = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.0, 0.14), M.yellow);
    door.position.set(0, y + 1.5, A + 0.2);
    for (const ry of [-1.0, 0, 1.0]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.12, 0.06), M.steel);
      rib.position.set(0, ry, -0.09);
      door.add(rib);
    }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.22, 0.03), M.hazard);
    stripe.position.set(0, -1.35, -0.08);
    door.add(stripe);
    door.userData.surface = 'metal';
    this.group.add(door);
    this.shootables.push(door);
    // The beam over the shaft, wall to wall, and a clamp on it for each rope
    const AY = y + 19.0;
    const AZ = 2.2;
    this.add(M.steel, span(-A, AY + 0.05, AZ - 0.16, A, AY + 0.45, AZ + 0.16));
    this.add(M.steel, span(-A, AY + 0.05, AZ - 0.25, A, AY + 0.1, AZ + 0.25));
    const ropes: Level18Data['swing']['ropes'] = [];
    for (const x of [-0.75, 0, 0.75]) {
      this.add(M.yellow, span(x - 0.08, AY - 0.1, AZ - 0.08, x + 0.08, AY + 0.06, AZ + 0.08));
      const hook = V(x, y + 3.25, A - 0.06);
      this.add(M.steel, span(x - 0.06, y + 3.2, A - 0.1, x + 0.06, y + 3.32, A));
      ropes.push({ anchor: V(x, AY, AZ), grab: V(x, y, A + 0.35), back: V(x * 0.9, y, A + 0.5 + 1.6), hook });
    }
    for (const [x, z, sz] of [[-1.7, 12.2, 0.8], [1.6, 13.0, 0.9], [1.7, 11.6, 0.6]] as const) this.solid(M.rust, x - sz / 2, y, z - sz / 2, x + sz / 2, y + sz, z + sz / 2);
    return { floorY: y, door, ropes };
  }

  /** Level 14, west wall, in line with the north lift's row: the laser's bay, looking east down it. */
  private buildLaserBay(): LaserModel {
    this.recess('w', -SH - 2.6, -SH + 2.6, EV.laser, 4.5, 3.6);
    const L = laserModel();
    const y = EV.laser * FH;
    L.group.position.set(-A - 2.2, y, -SH);
    L.group.rotation.y = -Math.PI / 2;
    this.group.add(L.group);
    this.block(-A - 3.6, y, -SH - 1.6, -A - 0.8, y + 2.2, -SH + 1.6);
    return L;
  }

  private readonly cabDoor = new THREE.Group();

  /** The control cab over the middle shaft at the top: a steel box, a ring of floor round the lift, consoles, slit windows; and a door out of it, on to the top floor. */
  private buildCab(): void {
    const M = this.M;
    const y = ROOM_Y;
    const R = 3.0;
    const h = LIFT_W / 2 + 0.05;
    this.solid(M.steel, -R, y - 0.3, -R, R, y, -h);
    this.solid(M.steel, -R, y - 0.3, h, R, y, R);
    this.solid(M.steel, -R, y - 0.3, -h, -h, y, h);
    this.solid(M.steel, h, y - 0.3, -h, R, y, h);
    this.add(M.hazard, span(-h - 0.12, y + 0.002, -h - 0.12, h + 0.12, y + 0.006, -h));
    this.add(M.hazard, span(-h - 0.12, y + 0.002, h, h + 0.12, y + 0.006, h + 0.12));
    const top = y + 3.0;
    // (the way out's in the middle of the south one)
    const D = 0.56;
    for (const [side, u0, u1] of [['n', -R, R], ['e', -R, R], ['w', -R, R], ['s', -R, -D], ['s', D, R]] as [Side, number, number][]) {
      this.sideBox(side, u0, u1, y, y + 1.3, R - 0.1, R, M.steel, true);
      this.sideBox(side, u0, u1, y + 1.3, y + 1.9, R - 0.04, R, M.wired, true);
      this.sideBox(side, u0, u1, y + 1.9, top, R - 0.1, R, M.steel, true);
    }
    this.sideBox('s', -D, D, y + 2.16, top, R - 0.1, R, M.steel, true);
    this.solid(M.rust, -R - 0.1, top, -R - 0.1, R + 0.1, top + 0.25, R + 0.1);
    this.add(M.lamp, span(-1.2, top - 0.06, -R + 0.4, 1.2, top, -R + 0.7));
    this.add(M.lamp, span(-1.2, top - 0.06, R - 0.7, 1.2, top, R - 0.4));
    for (const [x, z, yaw] of [[0, -R + 0.55, 0], [-R + 0.55, 0, Math.PI / 2], [R - 0.55, 0.6, -Math.PI / 2]] as const) {
      const c = controlConsole();
      c.scale.setScalar(0.8);
      this.place(c, x, y, z, yaw);
    }
    // ---- The door: its frame, a lamp over it, the leaf hung on it
    for (const s of [-1, 1]) this.add(M.yellow, span(s * (D + 0.05) - 0.05, y, R - 0.17, s * (D + 0.05) + 0.05, y + 2.26, R + 0.05));
    this.add(M.yellow, span(-D, y + 2.16, R - 0.17, D, y + 2.26, R + 0.05));
    this.add(M.hazard, span(-D, y + 0.002, R - 0.5, D, y + 0.007, R - 0.1));
    this.add(M.black, span(-0.3, y + 2.4, R - 0.24, 0.3, y + 2.56, R - 0.1));
    this.add(M.lamp, span(-0.26, y + 2.42, R - 0.26, 0.26, y + 2.54, R - 0.24));
    const g = this.cabDoor;
    const part = (m: THREE.Material, w: number, h: number, d: number, x: number, yy: number, z: number): void => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      o.position.set(x, yy, z);
      o.userData.surface = 'metal';
      g.add(o);
    };
    // (from its hinge, along +x; a slot of wired glass in it, a bar to shove across it, a plate along the foot)
    const paint = new THREE.MeshStandardMaterial({ color: 0x5b6670, roughness: 0.5, metalness: 0.4 });
    const w = D * 2 - 0.02;
    part(paint, w, 1.16, 0.05, w / 2, 0.59, 0);
    part(paint, w, 0.24, 0.05, w / 2, 2.03, 0);
    part(paint, w - 0.34, 0.74, 0.05, (w - 0.34) / 2, 1.54, 0);
    part(paint, 0.14, 0.74, 0.05, w - 0.07, 1.54, 0);
    part(M.wired, 0.2, 0.74, 0.012, w - 0.24, 1.54, 0);
    part(M.rail, w - 0.2, 0.036, 0.036, w / 2, 1.02, -0.09);
    for (const x of [0.12, w - 0.12]) part(M.black, 0.07, 0.14, 0.08, x, 1.02, -0.06);
    part(M.rail, w - 0.06, 0.24, 0.056, w / 2, 0.15, 0);
    g.position.set(-w / 2, y + 0.01, R - 0.06);
    this.group.add(g);
    this.shootables.push(...g.children);
    this.cabShut = this.block(-D, y, R - 0.1, D, y + 2.2, R);
    // ---- And a bit of the top floor's back passage, for the look through it: blockwork, painted to the shoulder
    const P = R + 5.2;
    const block = new THREE.MeshStandardMaterial({ color: 0x9a9c94, roughness: 0.9 });
    const dado = new THREE.MeshStandardMaterial({ color: 0x4f6157, roughness: 0.5 });
    const Q = 0.95;
    this.solid(new THREE.MeshStandardMaterial({ color: 0x6b6c67, roughness: 0.6 }), -Q - 0.1, y - 0.2, R, Q + 0.1, y, P);
    for (const s of [-1, 1]) {
      const [x0, x1] = s < 0 ? [-Q - 0.12, -Q] : [Q, Q + 0.12];
      this.solid(block, x0, y, R, x1, y + 2.5, P, true);
      this.add(dado, span(s * Q - 0.004, y, R, s * Q + 0.004, y + 1.3, P));
      this.add(M.yellow, span(s * Q - 0.007, y + 1.3, R, s * Q + 0.007, y + 1.36, P));
    }
    this.solid(block, -Q - 0.12, y, P, Q + 0.12, y + 2.5, P + 0.12, true);
    this.add(dado, span(-Q, y, P - 0.004, Q, y + 1.3, P + 0.004));
    this.add(M.yellow, span(-Q, y + 1.3, P - 0.007, Q, y + 1.36, P + 0.007));
    this.solid(new THREE.MeshStandardMaterial({ color: 0x55574f, roughness: 0.95 }), -Q - 0.12, y + 2.5, R, Q + 0.12, y + 2.62, P + 0.12);
    this.add(M.lamp, span(-0.08, y + 2.46, R + 0.8, 0.08, y + 2.5, R + 2.1));
    this.add(M.lamp, span(-0.08, y + 2.46, R + 3.3, 0.08, y + 2.5, R + 4.6));
  }
  private cabShut!: Collider;

  // ---------------------------------------------------------------- detail

  private kit(): AnnexKit {
    return {
      M: this.M,
      group: this.group,
      shootables: this.shootables,
      mat: (n, m, f) => this.mat(n, m, f),
      add: (m, g) => this.add(m, g),
      solid: (m, x0, y0, z0, x1, y1, z1, c) => this.solid(m, x0, y0, z0, x1, y1, z1, c),
      block: (x0, y0, z0, x1, y1, z1) => this.block(x0, y0, z0, x1, y1, z1),
      place: (o, x, y, z, yaw, merge) => this.place(o, x, y, z, yaw, merge),
      crownY: CROWN_Y
    };
  }

  /** Whether an opening's in the way of something on `side` from u0 to u1, y0 to y1. */
  private clear(side: Side, u0: number, u1: number, y0: number, y1: number): boolean {
    for (const o of OPENINGS) {
      if (o.side !== side) continue;
      const oy = o.level * FH;
      if (u1 > o.u - o.w / 2 - 0.6 && u0 < o.u + o.w / 2 + 0.6 && y1 > oy - 1.2 && y0 < oy + o.h + 1.2) return false;
    }
    return true;
  }

  /**
   * What a shaft like this has all up its walls: cable trays, a caged ladder,
   * air ducts and their grilles, junction boxes and their conduits, the lamps'
   * light on the concrete, damp running down it, the levels marked on every
   * side; the winding gear at the top; the yard's clutter at the bottom. All
   * of it flat enough to the walls that there's nothing to stand on.
   */
  private buildDetail(): Level18Data['steam'] {
    const M = this.M;
    const sides: Side[] = ['n', 's', 'e', 'w'];
    let seed = 7;
    const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const cableMats = [M.black, M.rail, M.orange];
    const bars = (side: Side, u: number, w: number, y0: number, y1: number, r: number, m: THREE.Material, n = 6): void => {
      const a = this.sidePoint(side, u, A - w, y0);
      const b = this.sidePoint(side, u, A - w, y1);
      this.add(m, bar(a, b, r, n));
    };

    // ---- Cable trays: up each wall, broken where an opening's in the way
    for (const side of sides)
      for (const u of [-4.35, 4.35]) {
        const w = 0.42;
        for (let k = 0; k < FLOORS + 1; k++) {
          const y0 = k * FH;
          const y1 = y0 + FH;
          if (!this.clear(side, u - w / 2, u + w / 2, y0, y1)) continue;
          for (const s of [-1, 1]) this.sideBox(side, u + (s * w) / 2 - 0.015, u + (s * w) / 2 + 0.015, y0 + 0.25, y1 - 0.25, A - 0.12, A, M.steel);
          for (let i = 0; i < 4; i++) this.sideBox(side, u - w / 2, u + w / 2, y0 + 0.7 + i * 1.35, y0 + 0.74 + i * 1.35, A - 0.1, A - 0.02, M.steel);
          for (let i = 0; i < 5; i++) bars(side, u - 0.15 + i * 0.075, 0.07, y0, y1, 0.018 + (i % 2) * 0.008, cableMats[(i + (u > 0 ? 1 : 0)) % 7 === 3 ? 2 : i % 2]);
        }
      }

    // ---- A ladder up the south wall, in its cage, yard to crown
    {
      const u = 7.6;
      for (const s of [-1, 1]) bars('s', u + s * 0.22, 0.28, 0, CROWN_Y, 0.025, M.yellow);
      for (let y = 0.3; y < CROWN_Y; y += 0.32) this.sideBox('s', u - 0.22, u + 0.22, y, y + 0.025, A - 0.29, A - 0.27, M.yellow);
      for (let y = 2.6; y < CROWN_Y; y += 1.1) {
        const g = new THREE.TorusGeometry(0.36, 0.018, 4, 12, Math.PI);
        g.rotateX(-Math.PI / 2);
        g.rotateY(Math.PI);
        const p = this.sidePoint('s', u, A - 0.28, y);
        g.rotateY(Math.PI);
        g.translate(p.x, p.y, p.z);
        this.add(M.rail, g);
      }
      for (const a of [-0.9, 0, 0.9]) {
        const x = u + Math.sin(a) * 0.36;
        const z = A - 0.28 - Math.cos(a) * 0.36;
        this.add(M.rail, bar(V(x, 2.6, z), V(x, CROWN_Y, z), 0.014, 5));
      }
      for (let k = 1; k <= FLOORS; k++) this.sideBox('s', u - 0.3, u + 0.3, k * FH + 1.6, k * FH + 1.66, A - 0.28, A, M.steel);
    }

    // ---- Air ducts along the walls, some levels, with grilles in them
    for (const [side, k, u0, u1] of [['e', 2, -7, 8.4], ['w', 4, -8.4, 7], ['n', 5, -8.4, 8.4], ['s', 9, -8.4, 7], ['e', 11, -7, 8.4], ['e', 16, -7, 8.4], ['s', 17, -8.4, 7], ['w', 18, -8.4, 7]] as const) {
      const y = k * FH + 0.55;
      this.sideBox(side, u0, u1, y, y + 0.62, A - 0.44, A - 0.02, M.duct);
      for (let u = u0 + 0.8; u < u1; u += 1.55) this.sideBox(side, u - 0.03, u + 0.03, y - 0.02, y + 0.64, A - 0.46, A, M.rail);
      for (let u = u0 + 1.6; u < u1 - 1; u += 4.65) {
        this.sideBox(side, u - 0.42, u + 0.42, y + 0.1, y + 0.52, A - 0.452, A - 0.44, M.black);
        for (let i = 0; i < 6; i++) this.sideBox(side, u - 0.42, u + 0.42, y + 0.12 + i * 0.07, y + 0.15 + i * 0.07, A - 0.47, A - 0.445, M.steel);
      }
    }

    // ---- Junction boxes, conduits off them to the nearest tray; vents in the concrete; stub pipes with a red wheel
    const red = this.mat('valve', new THREE.MeshStandardMaterial({ color: 0xa81c12, roughness: 0.5, metalness: 0.3 }), { surface: 'metal', occlude: false });
    for (const side of sides)
      for (let k = 0; k <= FLOORS; k++) {
        const y = k * FH;
        const u = (rnd() * 2 - 1) * 1.3 + (rnd() < 0.5 ? -1 : 1) * 6.6;
        const kind = Math.floor(rnd() * 4);
        if (Math.abs(u) > 8 || (side === 's' && u > 6.4) || !this.clear(side, u - 0.8, u + 0.8, y + 0.6, y + 3)) continue;
        if (kind < 2) {
          const h = 0.5 + rnd() * 0.4;
          this.sideBox(side, u - 0.26, u + 0.26, y + 1.5, y + 1.5 + h, A - 0.17, A, kind ? M.pipe : M.steel);
          this.sideBox(side, u - 0.24, u + 0.24, y + 1.53, y + 1.47 + h, A - 0.185, A - 0.17, M.rail);
          this.sideBox(side, u + 0.14, u + 0.19, y + 1.5 + h * 0.4, y + 1.5 + h * 0.4 + 0.1, A - 0.21, A - 0.185, M.black);
          const to = Math.sign(u) * 4.35 + Math.sign(u) * 0.2;
          const a = this.sidePoint(side, u, A - 0.05, y + 1.5 + h + 0.35);
          this.add(M.rail, bar(this.sidePoint(side, u, A - 0.05, y + 1.5 + h), a, 0.022, 6));
          this.add(M.rail, bar(a, this.sidePoint(side, to, A - 0.05, y + 1.5 + h + 0.35), 0.022, 6));
          if (rnd() < 0.6) this.sideBox(side, u - 0.16, u - 0.1, y + 1.62 + h * 0.5, y + 1.66 + h * 0.5, A - 0.2, A - 0.185, rnd() < 0.5 ? M.glowGreen : M.orange);
        } else if (kind === 2) {
          this.sideBox(side, u - 0.55, u + 0.55, y + 2.0, y + 2.7, A - 0.04, A, M.steel);
          this.sideBox(side, u - 0.47, u + 0.47, y + 2.07, y + 2.63, A - 0.05, A - 0.035, M.black);
          for (let i = 0; i < 7; i++) this.sideBox(side, u - 0.47, u + 0.47, y + 2.09 + i * 0.078, y + 2.125 + i * 0.078, A - 0.07, A - 0.04, M.steel);
        } else {
          const p0 = this.sidePoint(side, u - 0.7, A - 0.16, y + 1.3);
          const p1 = this.sidePoint(side, u + 0.7, A - 0.16, y + 1.3);
          this.add(M.rust, bar(p0, p1, 0.09, 10));
          for (const q of [-0.7, 0.7]) this.add(M.rust, bar(this.sidePoint(side, u + q, A - 0.16, y + 1.3), this.sidePoint(side, u + q, A, y + 1.3), 0.11, 10));
          const w = new THREE.TorusGeometry(0.15, 0.02, 6, 18);
          w.rotateY(this.inward(side));
          const wp = this.sidePoint(side, u, A - 0.33, y + 1.3);
          w.translate(wp.x, wp.y, wp.z);
          this.add(red, w);
          this.add(red, bar(this.sidePoint(side, u, A - 0.16, y + 1.3), wp, 0.02, 6));
          this.sideBox(side, u - 0.14, u + 0.14, y + 1.285, y + 1.315, A - 0.34, A - 0.32, red);
        }
      }

    // ---- The levels marked on the other two walls; a line round at each; a beacon in every corner
    const line = this.mat('line', new THREE.MeshStandardMaterial({ color: 0xb89a30, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 }), { shoot: false, occlude: false });
    const beacon = this.mat('beacon', new THREE.MeshStandardMaterial({ color: 0x2a1400, emissive: 0xffa020, emissiveIntensity: 1.7 }), { shoot: false, occlude: false });
    for (let k = 1; k <= FLOORS; k++) {
      const y = k * FH;
      for (const side of sides) if (this.clear(side, -8, 8, y + 1.1, y + 1.3)) this.sideBox(side, -A, A, y + 1.16, y + 1.24, A - 0.004, A, line);
      for (const side of ['e', 'w'] as Side[]) {
        const u = side === 'e' ? SH : -SH;
        if (!this.clear(side, u - 1.3, u + 1.3, y + 1.9, y + 3.2)) continue;
        const sm = this.signMat(k);
        const sg = new THREE.PlaneGeometry(2.0, 1.0);
        sg.rotateY(this.inward(side) + Math.PI);
        const sp = this.sidePoint(side, u, A - 0.03, y + 3.3);
        sg.translate(sp.x, sp.y, sp.z);
        this.add(sm, sg);
      }
      if (k % 2) for (const [sx, sz] of [[-1, -1], [1, 1]] as const) this.add(beacon, span(sx * (A - 0.12), y + 0.3, sz * (A - 0.12), sx * (A - 0.02), y + 0.46, sz * (A - 0.02)));
    }

    // ---- The wall lamps' light on the concrete behind them; the damp that's run down it
    const overlay = (m: THREE.Material, list: THREE.BufferGeometry[]): void => {
      const o = new THREE.Mesh(mergeGeometries(list, false)!, m);
      o.renderOrder = 1;
      this.group.add(o);
    };
    const quad = (side: Side, u: number, y: number, w: number, h: number, off: number): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(w, h);
      g.rotateY(this.inward(side) + Math.PI);
      const p = this.sidePoint(side, u, A - off, y);
      return g.translate(p.x, p.y, p.z);
    };
    {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(64, 40, 2, 64, 58, 62);
      gr.addColorStop(0, 'rgba(255,255,255,0.8)');
      gr.addColorStop(0.35, 'rgba(255,255,255,0.4)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
      const pool: THREE.BufferGeometry[] = [];
      for (const side of sides) {
        const ns = side === 'n' || side === 's';
        for (let k = 0; k <= FLOORS; k++) if ((k + (ns ? 0 : 1)) % 2 === 0) for (const lu of [-SH / 2, SH / 2]) if (this.clear(side, lu - 0.3, lu + 0.3, k * FH + 3.6, k * FH + 4.6)) pool.push(quad(side, lu, k * FH + 3.3, 5.4, 6.6, 0.012));
      }
      overlay(new THREE.MeshBasicMaterial({ map: canvasTex(c), color: 0xdfeaff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }), pool);
    }
    {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 256;
      const g = c.getContext('2d')!;
      for (let i = 0; i < 46; i++) {
        const x = 14 + rnd() * 100;
        const len = 70 + rnd() * 180;
        const gr = g.createLinearGradient(0, 0, 0, len);
        const v = Math.floor(16 + rnd() * 26);
        gr.addColorStop(0, `rgba(${v + 10},${v + 4},${v - 6},${0.18 + rnd() * 0.25})`);
        gr.addColorStop(1, 'rgba(30,24,18,0)');
        g.fillStyle = gr;
        g.fillRect(x, 0, 1.5 + rnd() * 7, len);
      }
      const damp: THREE.BufferGeometry[] = [];
      for (const side of sides)
        for (let k = 1; k <= FLOORS; k++) {
          const u = (rnd() * 2 - 1) * 7.6;
          const h = 2.4 + rnd() * 2.4;
          if (this.clear(side, u - 0.9, u + 0.9, k * FH - h, k * FH)) damp.push(quad(side, u, k * FH - 0.24 - h / 2, 1.2 + rnd() * 1.3, h, 0.008));
        }
      overlay(new THREE.MeshStandardMaterial({ map: canvasTex(c), transparent: true, depthWrite: false, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -1 }), damp);
    }

    // ---- Cross bracing between the columns, here and there
    for (const [side, k] of [['n', 3], ['e', 5], ['s', 6], ['w', 10], ['e', 14], ['n', 17], ['w', 20], ['s', 20]] as const) {
      const y0 = k * FH + 0.3;
      const y1 = y0 + FH - 0.6;
      for (const [a, b] of [[y0, y1], [y1, y0]] as const) this.add(M.steel, bar(this.sidePoint(side, -SH / 2, A - 0.13, a), this.sidePoint(side, SH / 2, A - 0.13, b), 0.055, 6));
    }

    // ---- Where the bridge gang's been: scaffold up the north wall either side of their door, green netting on it, and where the span will land
    {
      const net = new THREE.MeshStandardMaterial({ map: canvasTex(nettingCanvas(), 4, 6), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9 });
      for (const s of [-1, 1]) {
        const y0 = Y20 - 4;
        const y1 = Y20 + 7.4;
        for (const x of [2.1, 3.9]) for (const z of [A - 0.12, A - 0.72]) this.add(M.rail, bar(V(s * x, y0, -z), V(s * x, y1, -z), 0.03, 6));
        for (let y = y0 + 0.4; y < y1; y += 2.1) {
          for (const z of [A - 0.12, A - 0.72]) this.add(M.rail, bar(V(s * 1.95, y, -z), V(s * 4.05, y, -z), 0.025, 6));
          for (const x of [2.1, 3.9]) this.add(M.rail, bar(V(s * x, y, -(A - 0.12)), V(s * x, y, -(A - 0.72)), 0.025, 6));
          this.add(M.wood, span(s * 1.98, y + 0.03, -(A - 0.14), s * 4.02, y + 0.07, -(A - 0.7)));
        }
        this.add(M.rail, bar(V(s * 2.1, y0 + 0.4, -(A - 0.74)), V(s * 3.9, y0 + 6.7, -(A - 0.74)), 0.022, 6));
        const g = new THREE.PlaneGeometry(2.0, 9.4, 6, 14);
        const p = g.getAttribute('position');
        for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3 + p.getY(i) * 1.3) * 0.05);
        g.computeVertexNormals();
        const m = new THREE.Mesh(g, net);
        m.position.set(s * 3.0, Y20 + 2.2, -(A - 0.8));
        this.group.add(m);
      }
      for (const side of ['e', 'w'] as Side[]) {
        this.sideBox(side, -0.95, 0.95, Y20 + 2.72, Y20 + 2.98, A - 0.34, A, M.orange);
        for (const s of [-0.7, 0.7]) this.add(M.orange, bar(this.sidePoint(side, s, A - 0.3, Y20 + 2.72), this.sidePoint(side, s, A, Y20 + 1.9), 0.05, 6));
      }
    }

    // ---- The winding gear on the crown: a sheave over every wire, a motor over every lift
    for (const id of Object.keys(SHAFTS) as LiftId[]) {
      if (id === 'C') continue;
      const [x, z] = SHAFTS[id];
      const W = LIFT_W / 2 - 0.05;
      for (const s of [-1, 1])
        for (const t of [-1, 1]) {
          const g = new THREE.TorusGeometry(0.24, 0.05, 6, 20);
          g.translate(x + t * (W - 0.24), CROWN_Y + 0.25, z + s * W);
          this.add(M.rail, g);
        }
      this.add(M.rust, span(x - 0.5, CROWN_Y + 0.05, z - 0.4, x + 0.5, CROWN_Y + 0.75, z + 0.4));
      const drum = new THREE.CylinderGeometry(0.3, 0.3, 1.9, 18);
      drum.rotateX(Math.PI / 2);
      drum.translate(x, CROWN_Y + 0.55, z);
      this.add(M.steel, drum);
      this.add(beacon, span(x - 0.08, CROWN_Y - 0.06, z - 0.08, x + 0.08, CROWN_Y + 0.05, z + 0.08));
    }

    // ---- The yard: what gets left at the bottom of a shaft
    {
      const kit = this.kit();
      const pallet = (x: number, z: number, sacks: number): void => {
        for (let i = 0; i < 5; i++) this.add(M.wood, span(x - 0.6, 0.1, z - 0.5 + i * 0.225, x + 0.6, 0.13, z - 0.38 + i * 0.225));
        for (const d of [-0.5, 0, 0.42]) this.add(M.wood, span(x + d, 0, z - 0.5, x + d + 0.09, 0.1, z + 0.52));
        for (let i = 0; i < sacks; i++) {
          const g = new THREE.BoxGeometry(0.56, 0.15, 0.86, 3, 1, 3);
          const p = g.getAttribute('position');
          for (let k = 0; k < p.count; k++) p.setY(k, p.getY(k) * (Math.abs(p.getX(k)) > 0.25 || Math.abs(p.getZ(k)) > 0.4 ? 0.5 : 1.05));
          g.computeVertexNormals();
          g.rotateY((rnd() - 0.5) * 0.12);
          g.translate(x - 0.3 + (i % 2) * 0.6, 0.21 + Math.floor(i / 2) * 0.14, z);
          this.add(M.sack, g);
        }
        this.block(x - 0.6, 0, z - 0.5, x + 0.6, 0.14 + Math.ceil(sacks / 2) * 0.14, z + 0.52);
      };
      pallet(-8.1, 2.2, 6);
      pallet(8.1, 2.5, 4);
      pallet(2.4, -8.3, 0);
      for (const [x, z] of [[2.75, 7.7], [2.9, 3.0], [-2.85, 3.0], [-3.1, -2.9], [2.7, -2.8]] as const) {
        cone(kit, x, 0, z);
        this.block(x - 0.18, 0, z - 0.18, x + 0.18, 0.5, z + 0.18);
      }
      // a cable drum on its side, a skip of broken concrete, scaffold tube stacked along the wall
      const drum = (x: number, z: number): void => {
        for (const y of [0.03, 0.75]) {
          const g = new THREE.CylinderGeometry(0.62, 0.62, 0.06, 26);
          g.translate(x, y, z);
          this.add(M.wood, g);
        }
        const g = new THREE.CylinderGeometry(0.42, 0.42, 0.68, 24);
        g.translate(x, 0.39, z);
        this.add(M.rail, g);
        this.block(x - 0.55, 0, z - 0.55, x + 0.55, 0.78, z + 0.55);
      };
      drum(8.2, -2.6);
      const sx = -8.15;
      const sz = -2.8;
      for (const [a, b, c, d] of [[-0.7, -1.1, -0.64, 1.1], [0.64, -1.1, 0.7, 1.1], [-0.7, -1.1, 0.7, -1.04], [-0.7, 1.04, 0.7, 1.1]] as const) this.add(M.yellow, span(sx + a, 0.08, sz + b, sx + c, 1.0, sz + d));
      this.add(M.black, span(sx - 0.66, 0.5, sz - 1.06, sx + 0.66, 0.6, sz + 1.06));
      for (let i = 0; i < 16; i++) {
        const g = new THREE.DodecahedronGeometry(0.14 + rnd() * 0.17, 0);
        g.rotateX(rnd() * 6);
        g.translate(sx + (rnd() - 0.5) * 1.0, 0.68 + rnd() * 0.3, sz + (rnd() - 0.5) * 1.8);
        this.add(M.darkConcrete, g);
      }
      this.block(sx - 0.7, 0, sz - 1.1, sx + 0.7, 1.05, sz + 1.1);
      for (let i = 0; i < 7; i++) this.add(M.rail, bar(V(4.2, 0.06 + Math.floor(i / 4) * 0.1, A - 0.3 - (i % 4) * 0.11), V(7.2, 0.06 + Math.floor(i / 4) * 0.1, A - 0.3 - (i % 4) * 0.11), 0.045, 8));
      this.block(4.2, 0, A - 0.72, 7.2, 0.2, A - 0.2);
      // puddles, oil under the lifts, the shafts' plates
      const wet = new THREE.MeshStandardMaterial({ color: 0x14181a, roughness: 0.04, metalness: 0.4, transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      const pools: THREE.BufferGeometry[] = [];
      for (const [x, z, r] of [[-2.9, 6.2, 0.9], [2.9, 0.4, 1.1], [-3.0, -6.6, 1.0], [6.2, 2.9, 0.7], [0.4, 8.2, 0.7], [-7.9, 8.1, 0.9]] as const) {
        const g = new THREE.CircleGeometry(r, 30);
        const p = g.getAttribute('position');
        for (let i = 1; i < p.count; i++) {
          const a = Math.atan2(p.getY(i), p.getX(i));
          const k = 1 + 0.2 * Math.sin(a * 3 + x) + 0.12 * Math.sin(a * 5 + z);
          p.setXY(i, p.getX(i) * k, p.getY(i) * k * 0.75);
        }
        g.rotateX(-Math.PI / 2);
        g.translate(x, 0.012, z);
        pools.push(g);
      }
      overlay(wet, pools);
      const names: Record<LiftId, string> = { NW: 'N-W', N: 'NORTH', NE: 'N-E', W: 'WEST', C: 'MIDDLE', E: 'EAST', SW: 'S-W', S: 'SOUTH', SE: 'S-E' };
      for (const id of Object.keys(SHAFTS) as LiftId[]) {
        const [x, z] = SHAFTS[id];
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.375), new THREE.MeshStandardMaterial({ map: canvasTex(signCanvas(names[id], 'LIFT')), roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, 0.012, z + 1.95);
        this.group.add(m);
      }
    }
    const jet = (side: Side, u: number, y: number): { at: THREE.Vector3; dir: THREE.Vector3 } => ({ at: this.sidePoint(side, u, A - 0.4, y), dir: this.sidePoint(side, 0, -1, 0).sub(this.sidePoint(side, 0, 0, 0)).setY(0.25).normalize() });
    return [jet('w', 7.6, 3 * FH + 1), jet('e', -7.6, 8 * FH + 2), jet('w', 7.6, 12 * FH + 3), jet('e', -7.6, 15 * FH + 1), jet('w', 7.6, 19 * FH + 2.5), jet('n', 3.4, 17 * FH + 2)];
  }

  // ---------------------------------------------------------------- lights

  /** Work lamps for the budget: on the walls every other level, the hall, the openings, the cab. */
  private buildLights(): void {
    for (let k = 0; k <= FLOORS; k += 2)
      for (const side of (k / 2) % 2 ? (['n', 's'] as Side[]) : (['e', 'w'] as Side[])) {
        const p = this.sidePoint(side, 0, A - 0.8, k * FH + 4.0);
        const l = new THREE.PointLight(0xdfe6ee, 16, 18, 1.4);
        l.position.copy(p);
        this.group.add(l);
      }
    for (const [x, z] of [[-10.7, 1], [-10.7, -8], [-3, -10.7]] as const) {
      const l = new THREE.PointLight(0xeef3ff, 9, 10, 1.4);
      l.position.set(x, EV.hall * FH + 3.6, z);
      this.group.add(l);
    }
    for (const [x, y, z] of [[-A - 1.5, EV.barrel * FH + 3, SH], [-A - 2, EV.laser * FH + 3.3, -SH], [-SH, EV.code * FH + 2.6, -A - 2.8], [0, EV.swing * FH + 2.6, A + 3], [0, EV.swing * FH + 4.2, A - 1.2]] as const) {
      const l = new THREE.PointLight(0xeef3ff, 9, 9, 1.4);
      l.position.set(x, y, z);
      this.group.add(l);
    }
    const lobby = new THREE.PointLight(0xdfe8ff, 6, 8, 1.5);
    lobby.position.set(-2.2, 3.1, A + 2.0);
    this.group.add(lobby);
    const room = new THREE.PointLight(0xdfeeff, 7, 9, 1.4);
    room.position.set(0, ROOM_Y + 2.6, 0);
    this.group.add(room);
    const past = new THREE.PointLight(0xf2f4ea, 5, 7, 1.4);
    past.position.set(0, ROOM_Y + 2.2, 5.6);
    this.group.add(past);
  }
}
