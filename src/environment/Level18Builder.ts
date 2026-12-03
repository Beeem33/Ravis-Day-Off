import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider, Waypoint } from './OfficeLevelBuilder';
import { noiseCanvas, ceilingTileCanvas } from './OfficeLevelBuilder';
import { controlConsole, warningSign } from './MechanicalProps';
import { flowerPot, vendingMachine, waterCooler } from './OfficeProps';
import { heliModel } from '../entities/Helicopter';
import {
  liftModel, laserModel, mountedGun, canvasTex, pavingCanvas, hazardCanvas, facadeCanvas, skyCanvas,
  floorSignCanvas, helipadCanvas, LIFT_W, LIFT_HEAD, type LiftModel, type LaserModel, type MountedGun
} from './Level18Props';

/**
 * Level 18 — THE LIFT LOBBY. The Collective's tower is a hollow square:
 * eighteen metres of open atrium straight up through seven floors to the
 * sky, and filling it a grid of open cage lifts on steel rails, nine of
 * them, every one going up or down. Round the atrium on every floor, a
 * balcony and a glass front with doors into the corridors; at the bottom,
 * the courtyard; at the top, the steel crown the lifts hang from and, in
 * the middle of it, the glass control room the middle lift rises into.
 * Outside it, the roof: the helipad, the plant, the city at dusk.
 */

/** The atrium's glass fronts stand at ±A; the balconies' open edges at ±BAL. */
export const A = 9;
export const BAL = 7.6;
/** The corridor's office-side glass, and the building's outside. */
export const COR = 12;
export const OUT = 21;
export const FH = 5;
export const FLOORS = 7;
export const ROOF_Y = 40;
/** The underside of the crown's girders: no lift but the middle one goes above this. */
export const CROWN_Y = 41.6;
/** The control room's floor (the middle lift's deck, all the way up). */
export const ROOM_Y = 44;
/** Shaft spacing: the grid's lines at -SH, 0, SH. */
export const SH = 5.4;
/** The highest any lift but the middle one can go (its crosshead under the crown). */
export const LIFT_MAX = 38.5;
/** The deck's top at the bottom of travel (on the buffers). */
export const LIFT_MIN = 0.35;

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
  /** Its solids in the world (moved with it by the scene), each paired with its box in the deck's frame. */
  colliders: { c: Collider; local: THREE.Box3 }[];
  /** The hoist ropes from the shackle to the crown (scaled to length each frame). */
  ropes: THREE.Mesh;
  /** Where the ropes go up to. */
  sheaveY: number;
}

export interface Door {
  floor: number;
  side: Side;
  /** The middle of the doorway at floor level. */
  at: THREE.Vector3;
  /** Along the facade. */
  axis: 'x' | 'z';
  /** Out of the building into the atrium. */
  out: THREE.Vector3;
  leaves: THREE.Mesh[];
  lampMat: THREE.MeshStandardMaterial;
  collider: Collider;
  /** 0 shut .. 1 open, and where it's going. */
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
  heli: { rotor: THREE.Object3D; tail: THREE.Object3D; beacon: THREE.MeshStandardMaterial };
  /** Lamps for the light budget: balconies, courtyard, corridors. */
  lampMats: THREE.MeshStandardMaterial[];
  start: { pos: THREE.Vector3; yaw: number };
  /** The floor-3 corridor guards' posts. */
  hallGuards: { pos: THREE.Vector3; yaw: number }[];
  beacons: THREE.Object3D[];
  sky: THREE.Mesh;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const span = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
};

interface PartFlags {
  shoot?: boolean;
  occlude?: boolean;
  surface?: string;
}

/** The doors that open in the course of things ("floor, side, along"); the rest are built shut, merged. */
const LIVE_DOORS = new Set(['4n-5.4', '4w5.4', '3w0', '3n0', '6n0']);

export const SHAFTS: Record<LiftId, [number, number]> = {
  NW: [-SH, -SH], N: [0, -SH], NE: [SH, -SH],
  W: [-SH, 0], C: [0, 0], E: [SH, 0],
  SW: [-SH, SH], S: [0, SH], SE: [SH, SH]
};

export class Level18Builder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private flags = new Map<THREE.Material, PartFlags>();
  private doors: Door[] = [];
  private lampMats: THREE.MeshStandardMaterial[] = [];
  private beacons: THREE.Object3D[] = [];
  private M!: Record<string, THREE.Material>;

  // -------------------------------------------------------------- helpers

  private mat(name: string, m: THREE.Material, f: PartFlags = {}): THREE.Material {
    this.flags.set(m, { shoot: true, occlude: true, surface: 'concrete', ...f });
    this.M[name] = m;
    return m;
  }

  private add(m: THREE.Material, g: THREE.BufferGeometry): void {
    let l = this.parts.get(m);
    if (!l) this.parts.set(m, (l = []));
    l.push(g.index ? g.toNonIndexed() : g);
  }

  private solid(m: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, collide = true): Collider | null {
    this.add(m, span(x0, y0, z0, x1, y1, z1));
    if (!collide) return null;
    const c: Collider = { box: new THREE.Box3(V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))) };
    this.colliders.push(c);
    return c;
  }

  private block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider {
    const c: Collider = { box: new THREE.Box3(V(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), V(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))) };
    this.colliders.push(c);
    return c;
  }

  /** A box along a side of the square, given in "side" coordinates: u along it, w out from the middle. */
  private sideBox(side: Side, u0: number, u1: number, y0: number, y1: number, w0: number, w1: number, m: THREE.Material, collide = false): void {
    const [x0, z0, x1, z1] = this.sideRect(side, u0, u1, w0, w1);
    this.solid(m, x0, y0, z0, x1, y1, z1, collide);
  }

  private sideRect(side: Side, u0: number, u1: number, w0: number, w1: number): [number, number, number, number] {
    switch (side) {
      case 'n': return [u0, -w1, u1, -w0];
      case 's': return [u0, w0, u1, w1];
      case 'w': return [-w1, u0, -w0, u1];
      default: return [w0, u0, w1, u1];
    }
  }

  private sidePoint(side: Side, u: number, w: number, y: number): THREE.Vector3 {
    switch (side) {
      case 'n': return V(u, y, -w);
      case 's': return V(u, y, w);
      case 'w': return V(-w, y, u);
      default: return V(w, y, u);
    }
  }

  /** Yaw that faces out of the building, into the atrium, from this side's front. */
  private inward(side: Side): number {
    return side === 'n' ? Math.PI : side === 's' ? 0 : side === 'w' ? -Math.PI / 2 : Math.PI / 2;
  }

  private signMats = new Map<number, THREE.Material>();
  /** One material per floor's number, shared by its four signs. */
  private signMat(k: number): THREE.Material {
    let m = this.signMats.get(k);
    if (!m) this.signMats.set(k, (m = new THREE.MeshStandardMaterial({ map: canvasTex(floorSignCanvas(k)), roughness: 0.7 })));
    return m;
  }

  private place(o: THREE.Object3D, x: number, y: number, z: number, yaw = 0): THREE.Object3D {
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    this.group.add(o);
    return o;
  }

  // -------------------------------------------------------------- build

  build(): Level18Data {
    this.makeMaterials();
    this.buildSky();
    this.buildCourtyard();
    for (let k = 1; k <= FLOORS; k++) this.buildFloor(k);
    this.buildGroundFronts();
    this.buildRoof();
    this.buildShafts();
    const lifts = this.buildLifts();
    const laser = this.buildLaser();
    const gun = mountedGun();
    const heli = this.buildHelipad();
    this.buildControlRoom();
    this.buildFloor3();
    this.buildLights();
    this.flush();
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      occluders: this.occluders,
      glassPanes: [],
      waypoints: this.floor3Waypoints(),
      lifts,
      doors: this.doors,
      door: (floor, side, u) => this.doors.find((d) => d.floor === floor && d.side === side && Math.abs((d.axis === 'x' ? d.at.x : d.at.z) - u) < 0.1)!,
      laser,
      gun,
      heli,
      lampMats: this.lampMats,
      start: { pos: V(1.2, 0, 8.3), yaw: 0.65 },
      hallGuards: [
        { pos: V(-10.6, 15, -4.5), yaw: 0 },
        { pos: V(-10.4, 15, -10.4), yaw: -Math.PI / 4 },
        { pos: V(-4.5, 15, -10.6), yaw: -Math.PI / 2 }
      ],
      beacons: this.beacons,
      sky: this.skyMesh
    };
  }

  private makeMaterials(): void {
    this.M = {};
    const tex = (c: HTMLCanvasElement, rx: number, ry: number): THREE.CanvasTexture => canvasTex(c, rx, ry);
    this.mat('concrete', new THREE.MeshStandardMaterial({ map: tex(noiseCanvas([150, 148, 142], 18), 6, 6), roughness: 0.92 }));
    this.mat('slabEdge', new THREE.MeshStandardMaterial({ color: 0xc9c6bd, roughness: 0.85 }));
    this.mat('paving', new THREE.MeshStandardMaterial({ map: tex(pavingCanvas(), 1, 1), roughness: 0.88 }));
    this.mat('carpet', new THREE.MeshStandardMaterial({ map: tex(noiseCanvas([62, 66, 74], 12), 8, 8), roughness: 0.98 }));
    this.mat('ceiling', new THREE.MeshStandardMaterial({ map: tex(ceilingTileCanvas(), 8, 8), roughness: 0.95 }));
    this.mat('plaster', new THREE.MeshStandardMaterial({ color: 0xd8d4cb, roughness: 0.9 }));
    this.mat('frame', new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.45, metalness: 0.6 }), { surface: 'metal' });
    this.mat('steel', new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.5, metalness: 0.7 }), { surface: 'metal' });
    this.mat('rail', new THREE.MeshStandardMaterial({ color: 0x5b6168, roughness: 0.45, metalness: 0.75 }), { surface: 'metal' });
    this.mat('yellow', new THREE.MeshStandardMaterial({ color: 0xd9a91a, roughness: 0.55, metalness: 0.3 }), { surface: 'metal' });
    this.mat('hazard', new THREE.MeshStandardMaterial({ map: tex(hazardCanvas(), 1, 1), roughness: 0.6 }), { occlude: false });
    this.mat('glass', new THREE.MeshStandardMaterial({ color: 0x9fc6dc, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }), { shoot: false, occlude: false });
    { const f = facadeCanvas(0.3, 3); this.mat('outerGlass', new THREE.MeshStandardMaterial({ map: tex(f, 6, 1), emissive: 0xffffff, emissiveMap: tex(f, 6, 1), emissiveIntensity: 0.45, color: 0x8a96a8, roughness: 0.2, metalness: 0.4 })); }
    this.mat('desk', new THREE.MeshStandardMaterial({ color: 0x8f7a5e, roughness: 0.7 }), { surface: 'wood' });
    this.mat('deskLeg', new THREE.MeshStandardMaterial({ color: 0x2e3238, roughness: 0.5, metalness: 0.5 }), { surface: 'metal', occlude: false });
    this.mat('screen', new THREE.MeshStandardMaterial({ color: 0x0a1424, emissive: 0x3a7ac8, emissiveIntensity: 0.9, roughness: 0.3 }), { occlude: false });
    this.mat('chair', new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.8 }), { occlude: false });
    this.mat('lightStrip', new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2dc, emissiveIntensity: 1.3 }), { occlude: false, shoot: false });
    this.mat('balconyLamp', new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffd8a0, emissiveIntensity: 1.6 }), { occlude: false, shoot: false });
    this.mat('plant', new THREE.MeshStandardMaterial({ color: 0x3f6b34, roughness: 0.9 }), { occlude: false, surface: 'wood' });
    this.mat('planter', new THREE.MeshStandardMaterial({ color: 0x55504a, roughness: 0.85 }));
    this.mat('wood', new THREE.MeshStandardMaterial({ color: 0x7a5a3a, roughness: 0.8 }), { surface: 'wood' });
    this.mat('roof', new THREE.MeshStandardMaterial({ map: tex(noiseCanvas([96, 98, 102], 16), 10, 10), roughness: 0.95 }));
    this.mat('helipad', new THREE.MeshStandardMaterial({ map: tex(helipadCanvas(), 1, 1), roughness: 0.85 }));
    this.mat('hvac', new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.6, metalness: 0.4 }), { surface: 'metal' });
    this.mat('dark', new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.3 }), { surface: 'metal' });
    this.mat('water', new THREE.MeshStandardMaterial({ color: 0x2a5a78, roughness: 0.1, metalness: 0.3 }), { occlude: false });
    this.mat('doorLamp', new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 1.6 }), { occlude: false, shoot: false });
    this.mat('redLight', new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2010, emissiveIntensity: 2 }), { occlude: false, shoot: false });
    this.mat('city0', new THREE.MeshStandardMaterial({ map: tex(facadeCanvas(0.32, 5), 3, 6), roughness: 0.6, emissive: 0xffffff, emissiveMap: tex(facadeCanvas(0.32, 5), 3, 6), emissiveIntensity: 0.55 }), { shoot: false, occlude: false });
    this.mat('city1', new THREE.MeshStandardMaterial({ map: tex(facadeCanvas(0.2, 9), 2, 8), roughness: 0.6, emissive: 0xffffff, emissiveMap: tex(facadeCanvas(0.2, 9), 2, 8), emissiveIntensity: 0.5 }), { shoot: false, occlude: false });
    this.mat('street', new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.95 }), { shoot: false });
  }

  /** Merge everything added per material and put it in the scene. */
  private flush(): void {
    for (const [m, list] of this.parts) {
      if (!list.length) continue;
      const geo = mergeGeometries(list, false);
      if (!geo) continue;
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, m);
      const f = this.flags.get(m) ?? {};
      mesh.userData.surface = f.surface ?? 'concrete';
      this.group.add(mesh);
      if (f.shoot !== false) this.shootables.push(mesh);
      if (f.occlude !== false) this.occluders.push(mesh);
    }
    this.parts.clear();
  }

  // ---------------------------------------------------------------- sky and city

  private skyMesh!: THREE.Mesh;

  private buildSky(): void {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(420, 32, 16),
      new THREE.MeshBasicMaterial({ map: canvasTex(skyCanvas()), side: THREE.BackSide, fog: false, depthWrite: false })
    );
    sky.renderOrder = -10;
    // (the canvas runs top to bottom: the sphere's v does too)
    this.group.add(sky);
    this.skyMesh = sky;
    // The sun, low in the west, and a glow round it
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,240,200,1)');
    grd.addColorStop(0.15, 'rgba(255,200,120,0.9)');
    grd.addColorStop(1, 'rgba(255,120,60,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    sun.position.set(-360, 40, 120);
    sun.scale.setScalar(140);
    this.group.add(sun);
    // The city round about: blocks of offices, lit here and there
    let s = 7;
    const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI * 2;
      const d = 70 + r() * 170;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const w = 14 + r() * 22;
      const dd = 14 + r() * 22;
      const h = 18 + r() * r() * 90;
      this.add(i % 2 ? this.M.city0 : this.M.city1, span(x - w / 2, 0, z - dd / 2, x + w / 2, h, z + dd / 2));
      if (h > 60 && r() < 0.6) this.add(this.M.redLight, span(x - 0.3, h, z - 0.3, x + 0.3, h + 0.6, z + 0.3));
    }
    this.add(this.M.street, span(-400, -0.6, -400, 400, -0.05, 400));
  }

  // ---------------------------------------------------------------- courtyard

  private buildCourtyard(): void {
    const M = this.M;
    // The ground: paving inside the atrium, a slab under the whole building
    const pav = new THREE.Mesh(new THREE.PlaneGeometry(2 * A, 2 * A), M.paving);
    (M.paving as THREE.MeshStandardMaterial).map!.repeat.set(4.5, 4.5);
    pav.rotation.x = -Math.PI / 2;
    pav.position.y = 0.001;
    pav.userData.surface = 'concrete';
    this.group.add(pav);
    this.shootables.push(pav);
    this.solid(M.concrete, -OUT, -0.6, -OUT, OUT, 0, OUT);
    // Planters in the four corners with a tree each, a bench along each
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const cx = sx * 8.0;
        const cz = sz * 8.0;
        this.solid(M.planter, cx - 0.85, 0, cz - 0.85, cx + 0.85, 0.55, cz + 0.85);
        this.add(M.plant, span(cx - 0.75, 0.55, cz - 0.75, cx + 0.75, 0.6, cz + 0.75));
        const trunk = new THREE.CylinderGeometry(0.09, 0.13, 2.6, 8);
        trunk.translate(cx, 0.55 + 1.3, cz);
        this.add(M.wood, trunk);
        for (let i = 0; i < 5; i++) {
          const blob = new THREE.IcosahedronGeometry(0.7 + (i % 2) * 0.25, 1);
          blob.translate(cx + Math.cos(i * 1.3) * 0.5, 3.0 + (i % 3) * 0.35, cz + Math.sin(i * 1.3) * 0.5);
          this.add(M.plant, blob);
        }
      }
    // Benches along the open lanes between the shafts
    for (const [x, z, along] of [[-2.7, 8.2, 'x'], [2.7, 8.2, 'x'], [-2.7, -8.2, 'x'], [2.7, -8.2, 'x'], [-8.2, -2.7, 'z'], [8.2, 2.7, 'z']] as const) {
      const [w, d] = along === 'x' ? [1.6, 0.45] : [0.45, 1.6];
      this.solid(M.wood, x - w / 2, 0.42, z - d / 2, x + w / 2, 0.48, z + d / 2);
      for (const k of [-1, 1]) {
        const lx = along === 'x' ? x + k * 0.65 : x;
        const lz = along === 'z' ? z + k * 0.65 : z;
        this.solid(M.dark, lx - 0.04, 0, lz - 0.2, lx + 0.04, 0.42, lz + 0.2, false);
      }
      this.block(x - w / 2, 0, z - d / 2, x + w / 2, 0.48, z + d / 2);
    }
    // Low bollard lights along the lanes
    for (const [x, z] of [[-2.7, 2.7], [2.7, 2.7], [-2.7, -2.7], [2.7, -2.7]] as const) {
      this.solid(M.dark, x - 0.08, 0, z - 0.08, x + 0.08, 0.8, z + 0.08, false);
      this.add(M.balconyLamp, span(x - 0.07, 0.6, z - 0.07, x + 0.07, 0.75, z + 0.07));
    }
  }

  // ---------------------------------------------------------------- floors

  /**
   * One floor: its slab round the atrium (the balcony is its open edge), the
   * glass balustrade with gaps at the outer lifts' landings, the glass front
   * at ±A with its three doors a side, the corridor behind it, the offices
   * behind their own glass, and the building's outer wall.
   */
  private buildFloor(k: number): void {
    const M = this.M;
    const y = k * FH;
    const ceil = y + FH - 0.4;
    // Slab: four boxes round the hole
    this.solid(M.concrete, -OUT, y - 0.4, -OUT, OUT, y, -BAL);
    this.solid(M.concrete, -OUT, y - 0.4, BAL, OUT, y, OUT);
    this.solid(M.concrete, -OUT, y - 0.4, -BAL, -BAL, y, BAL);
    this.solid(M.concrete, BAL, y - 0.4, -BAL, OUT, y, BAL);
    const sides: Side[] = ['n', 's', 'e', 'w'];
    for (const side of sides) {
      // the slab's lip, painted, with a hazard band where the landings are
      this.sideBox(side, -BAL, BAL, y - 0.45, y + 0.02, BAL - 0.02, BAL, M.slabEdge);
      // Balustrade: glass panels on a steel shoe with a top rail, broken at each landing
      const gaps = [-SH, 0, SH];
      const runs: [number, number][] = [];
      let u = -BAL;
      for (const gx of gaps) {
        runs.push([u, gx - 1.5]);
        u = gx + 1.5;
      }
      runs.push([u, BAL]);
      for (const [u0, u1] of runs) {
        this.sideBox(side, u0, u1, y, y + 0.12, BAL, BAL + 0.1, M.steel);
        this.sideBox(side, u0, u1, y + 0.12, y + 1.02, BAL + 0.03, BAL + 0.07, M.glass);
        this.sideBox(side, u0, u1, y + 1.02, y + 1.08, BAL - 0.01, BAL + 0.11, M.rail);
        const [x0, z0, x1, z1] = this.sideRect(side, u0, u1, BAL, BAL + 0.1);
        this.block(x0, y, z0, x1, y + 1.08, z1);
      }
      for (const gx of gaps) this.sideBox(side, gx - 1.5, gx + 1.5, y + 0.002, y + 0.008, BAL, BAL + 0.25, M.hazard);
      // The glass front, its doors at the three landings
      this.buildFront(side, y, ceil, k);
      // The big floor number on the spandrel over the front
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.2), this.signMat(k));
      const p = this.sidePoint(side, -SH / 2 - 0.1, A - 0.03, y + 3.95);
      sign.position.copy(p);
      sign.rotation.y = this.inward(side);
      this.group.add(sign);
      // The corridor: carpet, ceiling, lights; the offices' glass; desks; the outer wall
      // (n and s run the full width, e and w only between them, so nothing overlaps at the corners)
      const ns = side === 'n' || side === 's';
      this.sideBox(side, ns ? -COR : -A, ns ? COR : A, y, y + 0.01, A, COR, M.carpet);
      this.sideBox(side, ns ? -OUT : -A, ns ? OUT : A, ceil, ceil + 0.02, A, OUT, M.ceiling);
      for (let s2 = -COR + 1.5; s2 < COR; s2 += 3.2) this.sideBox(side, s2 - 0.6, s2 + 0.6, ceil - 0.04, ceil, A + 1.35, A + 1.65, M.lightStrip);
      this.sideBox(side, -COR, COR, y, ceil, COR, COR + 0.03, M.glass, true);
      for (let s2 = -COR; s2 <= COR; s2 += 2.4) this.sideBox(side, s2 - 0.03, s2 + 0.03, y, ceil, COR - 0.02, COR + 0.05, M.frame);
      this.sideBox(side, -OUT, OUT, y, ceil, OUT - 0.15, OUT, M.outerGlass, true);
      this.buildOffices(side, y);
      // Two lamps on the front for the balcony, under the slab above
      for (const lu of [-2.7, 2.7]) {
        const lp = this.sidePoint(side, lu, A - 0.35, ceil - 0.15);
        this.add(M.balconyLamp, span(lp.x - 0.35, lp.y - 0.06, lp.z - 0.35, lp.x + 0.35, lp.y, lp.z + 0.35));
      }
    }
  }

  /** A side's glass front: mullions, panels, transom, and three sliding doors. */
  private buildFront(side: Side, y: number, ceil: number, floor: number): void {
    const M = this.M;
    const doorsAt = [-SH, 0, SH];
    const DW = 0.95; // half the doorway
    const DH = 2.6;
    let u = -A;
    const panels: [number, number][] = [];
    for (const d of doorsAt) {
      panels.push([u, d - DW]);
      u = d + DW;
    }
    panels.push([u, A]);
    for (const [u0, u1] of panels) {
      this.sideBox(side, u0, u1, y, ceil, A - 0.02, A + 0.02, M.glass, true);
      for (let m = u0; m <= u1 + 0.01; m += (u1 - u0) / Math.max(1, Math.round((u1 - u0) / 1.6))) this.sideBox(side, m - 0.04, m + 0.04, y, ceil, A - 0.05, A + 0.05, M.frame);
    }
    this.sideBox(side, -A, A, y + DH + 0.6, y + DH + 0.68, A - 0.05, A + 0.05, M.frame);
    this.sideBox(side, -A, A, y, y + 0.08, A - 0.06, A + 0.06, M.frame);
    for (const d of doorsAt) {
      // header and jambs
      this.sideBox(side, d - DW - 0.06, d + DW + 0.06, y + DH, y + DH + 0.12, A - 0.08, A + 0.08, M.frame);
      this.sideBox(side, d - DW - 0.06, d - DW, y, y + DH, A - 0.08, A + 0.08, M.frame);
      this.sideBox(side, d + DW, d + DW + 0.06, y, y + DH, A - 0.08, A + 0.08, M.frame);
      this.sideBox(side, d - DW, d + DW, y + DH, ceil, A - 0.02, A + 0.02, M.glass);
      // the leaves: glass in a frame, sliding apart along the front
      const axis: 'x' | 'z' = side === 'n' || side === 's' ? 'x' : 'z';
      const at = this.sidePoint(side, d, A, y);
      const leaves: THREE.Mesh[] = [];
      const lp = this.sidePoint(side, d, A - 0.12, y + DH + 0.2);
      const [x0, z0, x1, z1] = this.sideRect(side, d - DW, d + DW, A - 0.05, A + 0.05);
      const collider = this.block(x0, y, z0, x1, y + DH, z1);
      const out = this.sidePoint(side, 0, -1, 0).sub(this.sidePoint(side, 0, 0, 0)).normalize();
      // Most never open: those are folded into the floor's own meshes (eighty-odd doors of
      // separate leaves were a third of the draw calls looking up the atrium)
      if (!LIVE_DOORS.has(`${floor}${side}${d}`)) {
        for (const s of [-1, 1]) {
          const cx = at.x + (axis === 'x' ? (s * DW) / 2 : 0);
          const cz = at.z + (axis === 'z' ? (s * DW) / 2 : 0);
          const hx = axis === 'x' ? DW / 2 : 0.02;
          const hz = axis === 'z' ? DW / 2 : 0.02;
          this.add(M.glass, span(cx - hx, y, cz - hz, cx + hx, y + DH, cz + hz));
          const ex = axis === 'x' ? cx - (s * DW) / 2 + s * 0.02 : cx;
          const ez = axis === 'z' ? cz - (s * DW) / 2 + s * 0.02 : cz;
          this.add(M.frame, span(ex - 0.03, y, ez - 0.03, ex + 0.03, y + DH, ez + 0.03));
          const bx = axis === 'x' ? DW * 0.35 : 0.04;
          const bz = axis === 'z' ? DW * 0.35 : 0.04;
          this.add(M.steel, span(cx - bx, y + DH / 2 - 0.125, cz - bz, cx + bx, y + DH / 2 - 0.075, cz + bz));
        }
        this.add(M.doorLamp, span(lp.x - 0.1, lp.y - 0.04, lp.z - 0.1, lp.x + 0.1, lp.y + 0.04, lp.z + 0.1));
        this.doors.push({ floor, side, at, axis, out, leaves, lampMat: M.doorLamp as THREE.MeshStandardMaterial, collider, k: 0, want: 0 });
        continue;
      }
      for (const s of [-1, 1]) {
        const leaf = new THREE.Mesh(
          axis === 'x' ? new THREE.BoxGeometry(DW, DH, 0.04) : new THREE.BoxGeometry(0.04, DH, DW),
          new THREE.MeshStandardMaterial({ color: 0xa8d0e8, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.3, depthWrite: false })
        );
        const frameEdge = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(0.05, DH, 0.06) : new THREE.BoxGeometry(0.06, DH, 0.05), M.frame);
        const off = (s * DW) / 2;
        frameEdge.position.set(axis === 'x' ? -s * DW / 2 + s * 0.02 : 0, 0, axis === 'z' ? -s * DW / 2 + s * 0.02 : 0);
        leaf.add(frameEdge);
        const bar = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(DW * 0.7, 0.05, 0.08) : new THREE.BoxGeometry(0.08, 0.05, DW * 0.7), M.steel);
        bar.position.y = -0.1;
        leaf.add(bar);
        leaf.position.set(at.x + (axis === 'x' ? off : 0), y + DH / 2, at.z + (axis === 'z' ? off : 0));
        leaf.userData.home = leaf.position.clone();
        leaf.userData.dir = s;
        this.group.add(leaf);
        leaves.push(leaf);
      }
      const lampMat = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 1.6 });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.08), lampMat);
      lamp.position.copy(lp);
      lamp.rotation.y = this.inward(side);
      this.group.add(lamp);
      this.doors.push({ floor, side, at, axis, out, leaves, lampMat, collider, k: 0, want: 0 });
    }
  }

  /** The offices behind the corridor: rows of desks with screens and chairs, a plant here and there. Floor 3's are seen close. */
  private buildOffices(side: Side, y: number): void {
    const M = this.M;
    for (let row = 0; row < 3; row++) {
      const w = COR + 1.6 + row * 2.6;
      for (let u = -11.2; u <= 11.3; u += 3.2) {
        if ((u + row * 7) % 5 === 0) continue;
        const [x0, z0, x1, z1] = this.sideRect(side, u - 0.8, u + 0.8, w, w + 0.8);
        this.add(M.desk, span(x0, y + 0.72, z0, x1, y + 0.76, z1));
        this.add(M.deskLeg, span(x0, y, z0, x0 + 0.06, y + 0.72, z0 + 0.06));
        this.add(M.deskLeg, span(x1 - 0.06, y, z1 - 0.06, x1, y + 0.72, z1));
        const sp = this.sidePoint(side, u, w + 0.6, y);
        this.add(M.screen, span(sp.x - 0.3 * (side === 'n' || side === 's' ? 1 : 0.05), y + 0.8, sp.z - 0.3 * (side === 'e' || side === 'w' ? 1 : 0.05), sp.x + 0.3 * (side === 'n' || side === 's' ? 1 : 0.05), y + 1.2, sp.z + 0.3 * (side === 'e' || side === 'w' ? 1 : 0.05)));
        const cp = this.sidePoint(side, u, w - 0.35, y);
        this.add(M.chair, span(cp.x - 0.25, y + 0.42, cp.z - 0.25, cp.x + 0.25, y + 0.5, cp.z + 0.25));
        this.add(M.chair, span(cp.x - 0.25, y + 0.5, cp.z - 0.25, cp.x + 0.25, y + 1.0, cp.z + 0.25).translate(0, 0, 0));
      }
    }
    for (const u of [-14, 9]) {
      const pp = this.sidePoint(side, u, COR + 0.6, y);
      this.add(M.planter, span(pp.x - 0.25, y, pp.z - 0.25, pp.x + 0.25, y + 0.5, pp.z + 0.25));
      const blob = new THREE.IcosahedronGeometry(0.45, 1);
      blob.translate(pp.x, y + 1.0, pp.z);
      this.add(M.plant, blob);
    }
  }

  /** The ground floor's fronts: glass to the lobby all round, the way he came in open behind him. */
  private buildGroundFronts(): void {
    const M = this.M;
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      this.buildFront(side, 0, FH - 0.4, 0);
      const ns = side === 'n' || side === 's';
      this.sideBox(side, ns ? -OUT : -A, ns ? OUT : A, 0, 0.01, A, OUT, M.carpet);
      this.sideBox(side, ns ? -OUT : -A, ns ? OUT : A, FH - 0.4, FH - 0.38, A, OUT, M.ceiling);
      this.sideBox(side, -OUT, OUT, 0, FH - 0.4, OUT - 0.15, OUT, M.outerGlass, true);
      for (let s2 = -COR + 1.5; s2 < COR; s2 += 3.2) this.sideBox(side, s2 - 0.6, s2 + 0.6, FH - 0.44, FH - 0.4, A + 1.35, A + 1.65, M.lightStrip);
      this.sideBox(side, -COR, COR, 0, FH - 0.4, COR, COR + 0.03, M.glass, true);
    }
  }

  // ---------------------------------------------------------------- the roof

  private buildRoof(): void {
    const M = this.M;
    const y = ROOF_Y;
    this.solid(M.roof, -OUT, y - 0.5, -OUT, OUT, y, -A);
    this.solid(M.roof, -OUT, y - 0.5, A, OUT, y, OUT);
    this.solid(M.roof, -OUT, y - 0.5, -A, -A, y, A);
    this.solid(M.roof, A, y - 0.5, -A, OUT, y, A);
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      // Parapet at the outside, a railing at the atrium's edge
      this.sideBox(side, -OUT, OUT, y, y + 1.1, OUT - 0.4, OUT, M.concrete, true);
      this.sideBox(side, -OUT, OUT, y + 1.1, y + 1.16, OUT - 0.45, OUT + 0.05, M.slabEdge);
      this.sideBox(side, -A, A, y, y + 1.1, A, A + 0.08, M.glass, true);
      this.sideBox(side, -A, A, y + 1.1, y + 1.16, A - 0.02, A + 0.1, M.rail);
      // Roof edge lights
      for (let u = -OUT + 2; u < OUT; u += 6) {
        const p = this.sidePoint(side, u, OUT - 0.2, y + 1.2);
        this.add(M.redLight, span(p.x - 0.08, p.y, p.z - 0.08, p.x + 0.08, p.y + 0.12, p.z + 0.08));
      }
    }
    // Plant on the roof: HVAC units with their fans, a water tank, a stair housing, an antenna mast, dishes, pipes
    for (const [x, z] of [[-15, 13], [-15, 17.5], [-10.5, 15.5]] as const) {
      this.solid(M.hvac, x - 1.8, y, z - 1.3, x + 1.8, y + 1.9, z + 1.3);
      for (const fx of [-0.9, 0.9]) {
        const fan = new THREE.CylinderGeometry(0.75, 0.75, 0.08, 20);
        fan.translate(x + fx, y + 1.94, z);
        this.add(M.dark, fan);
        const hub = new THREE.CylinderGeometry(0.12, 0.12, 0.12, 10);
        hub.translate(x + fx, y + 2.0, z);
        this.add(M.steel, hub);
      }
      for (let i = 0; i < 6; i++) this.add(M.dark, span(x - 1.8, y + 0.3 + i * 0.25, z + 1.3, x + 1.8, y + 0.36 + i * 0.25, z + 1.33));
    }
    // water tank on legs
    {
      const [x, z] = [15, 15];
      const tank = new THREE.CylinderGeometry(2.4, 2.4, 3.2, 24);
      tank.translate(x, y + 4.0, z);
      this.add(M.hvac, tank);
      const cap = new THREE.ConeGeometry(2.5, 0.8, 24);
      cap.translate(x, y + 6.0, z);
      this.add(M.steel, cap);
      for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) this.solid(M.steel, x + lx - 0.12, y, z + lz - 0.12, x + lx + 0.12, y + 2.4, z + lz + 0.12);
      for (let i = 0; i < 8; i++) this.add(M.yellow, span(x + 2.45, y + 2.4 + i * 0.4, z - 0.25, x + 2.5, y + 2.44 + i * 0.4, z + 0.25));
      this.block(x - 2.4, y, z - 2.4, x + 2.4, y + 5.6, z + 2.4);
    }
    // stair housing
    {
      this.solid(M.plaster, -17.5, y, -17.5, -12.5, y + 3.2, -13.5);
      this.solid(M.concrete, -17.7, y + 3.2, -17.7, -12.3, y + 3.45, -13.3);
      this.add(M.frame, span(-15.6, y, -13.48, -14.4, y + 2.2, -13.42));
      const sg = warningSign(['ROOF ACCESS', 'AUTHORISED ONLY'], 0.7, 0.4);
      this.place(sg, -15, y + 2.55, -13.38, 0);
    }
    // antenna mast, with its red lamps and a pair of dishes
    {
      const [x, z] = [17, -3];
      const mast = new THREE.CylinderGeometry(0.12, 0.2, 16, 8);
      mast.translate(x, y + 8, z);
      this.add(M.steel, mast);
      for (let i = 0; i < 6; i++) {
        const tie = new THREE.CylinderGeometry(0.015, 0.015, 9, 4);
        tie.rotateZ(i % 2 ? 0.5 : -0.5);
        tie.rotateY((i / 6) * Math.PI * 2);
        tie.translate(x, y + 4.5, z);
        this.add(M.dark, tie);
      }
      for (const h of [8, 16]) this.add(M.redLight, span(x - 0.15, y + h, z - 0.15, x + 0.15, y + h + 0.3, z + 0.15));
      for (const [dx, dz, ry] of [[-2, 2.5, 0.8], [1.8, 3.5, -0.6]] as const) {
        const dish = new THREE.SphereGeometry(0.8, 16, 8, 0, Math.PI * 2, 0, Math.PI / 3.2);
        dish.rotateX(-Math.PI / 2 + 0.6);
        dish.rotateY(ry);
        dish.translate(x + dx, y + 1.5, z + dz);
        this.add(M.hvac, dish);
        this.solid(M.steel, x + dx - 0.06, y, z + dz - 0.06, x + dx + 0.06, y + 1.4, z + dz + 0.06);
      }
    }
    // pipe runs along the roof
    for (const z of [-19.5, -19.1]) {
      const p = new THREE.CylinderGeometry(0.14, 0.14, 30, 10);
      p.rotateZ(Math.PI / 2);
      p.translate(0, y + 0.4, z);
      this.add(M.steel, p);
    }
  }

  /** The helipad on the north-east corner: a raised steel deck, its markings, edge lights, a windsock; the chopper sat on it. */
  private buildHelipad(): Level18Data['heli'] {
    const M = this.M;
    const y = ROOF_Y;
    const [cx, cz] = [14.5, -14.5];
    const R = 5.6;
    this.solid(M.steel, cx - R, y, cz - R, cx + R, y + 0.6, cz + R);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(2 * R - 0.2, 2 * R - 0.2), M.helipad);
    top.rotation.x = -Math.PI / 2;
    top.position.set(cx, y + 0.605, cz);
    this.group.add(top);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const lx = cx + Math.cos(a) * (R - 0.25);
      const lz = cz + Math.sin(a) * (R - 0.25);
      this.add(i % 2 ? M.balconyLamp : M.redLight, span(lx - 0.07, y + 0.6, lz - 0.07, lx + 0.07, y + 0.7, lz + 0.07));
    }
    // steps up to it
    for (let i = 0; i < 3; i++) this.solid(M.steel, cx - R - 0.9 + i * 0.3, y, cz + 2 - 0.7, cx - R - 0.6 + i * 0.3, y + 0.2 + i * 0.2, cz + 2 + 0.7);
    // the windsock
    const pole = new THREE.CylinderGeometry(0.05, 0.05, 4, 8);
    pole.translate(cx + R + 0.8, y + 2, cz + R + 0.8);
    this.add(M.steel, pole);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.12, 1.6, 12, 1, true), new THREE.MeshStandardMaterial({ map: canvasTex(hazardCanvas(), 1, 1), side: THREE.DoubleSide }));
    sock.position.set(cx + R + 0.8 + 0.8, y + 3.8, cz + R + 0.8);
    sock.rotation.z = Math.PI / 2 + 0.2;
    this.group.add(sock);
    this.beacons.push(sock);
    const h = heliModel();
    h.group.position.set(cx, y + 0.6, cz);
    h.group.rotation.y = 0.7;
    this.group.add(h.group);
    return { rotor: h.rotor, tail: h.tail, beacon: h.beacon };
  }

  // ---------------------------------------------------------------- shafts and the crown

  private buildShafts(): void {
    const M = this.M;
    const H = LIFT_W / 2 + 0.15;
    for (const id of Object.keys(SHAFTS) as LiftId[]) {
      const [x, z] = SHAFTS[id];
      const top = id === 'C' ? ROOM_Y + 3 : CROWN_Y + 0.4;
      // the pit: buffers on a plinth
      this.solid(M.concrete, x - 1.7, 0, z - 1.7, x + 1.7, 0.08, z + 1.7);
      for (const [bx, bz] of [[-0.9, -0.9], [0.9, 0.9], [0.9, -0.9], [-0.9, 0.9]] as const) {
        const spring = new THREE.CylinderGeometry(0.12, 0.12, 0.26, 10);
        spring.translate(x + bx, 0.21, z + bz);
        this.add(M.yellow, spring);
      }
      this.add(M.hazard, span(x - 1.7, 0.081, z - 1.7, x + 1.7, 0.085, z - 1.5));
      // the guide rails up two corners: I-beams, bracketed to the crown
      for (const [sx, sz] of [[1, -1], [-1, 1]] as const) {
        const rx = x + sx * H;
        const rz = z + sz * H;
        this.add(M.rail, span(rx - 0.04, 0, rz - 0.11, rx + 0.04, top, rz + 0.11));
        this.add(M.rail, span(rx - 0.11, 0, rz - 0.015 - 0.1, rx + 0.11, top, rz + 0.015 - 0.1));
        this.add(M.rail, span(rx - 0.11, 0, rz - 0.015 + 0.1, rx + 0.11, top, rz + 0.015 + 0.1));
        // rail joints and fishplates every floor
        for (let k = 1; k <= FLOORS + 1; k++) this.add(M.steel, span(rx - 0.14, k * FH - 0.15, rz - 0.14, rx + 0.14, k * FH + 0.15, rz + 0.14));
        this.block(rx - 0.11, 0, rz - 0.11, rx + 0.11, top, rz + 0.11);
      }
    }
    // The crown: box girders over the atrium between the shaft lines, a sheave over each shaft
    const Y0 = CROWN_Y;
    const Y1 = CROWN_Y + 0.9;
    for (const g of [-SH * 1.5, -SH / 2, SH / 2, SH * 1.5]) {
      const gg = Math.sign(g) * Math.min(Math.abs(g), A);
      this.add(M.yellow, span(gg - 0.25, Y0, -A, gg + 0.25, Y1, A));
      this.add(M.yellow, span(-A, Y0, gg - 0.25, A, Y1, gg + 0.25));
    }
    for (const id of Object.keys(SHAFTS) as LiftId[]) {
      if (id === 'C') continue;
      const [x, z] = SHAFTS[id];
      const wheel = new THREE.TorusGeometry(0.45, 0.08, 8, 20);
      wheel.rotateY(Math.PI / 4);
      wheel.translate(x, Y1 + 0.5, z);
      this.add(M.steel, wheel);
      this.add(M.dark, span(x - 0.55, Y1, z - 0.15, x + 0.55, Y1 + 0.2, z + 0.15));
      this.add(M.dark, span(x - 0.15, Y1, z - 0.55, x + 0.15, Y1 + 0.2, z + 0.55));
      // motor housing on the girders
      this.add(M.hvac, span(x + 0.7, Y1, z - 0.4, x + 1.5, Y1 + 0.7, z + 0.4));
    }
  }

  private buildLifts(): Record<LiftId, Lift> {
    const out = {} as Record<LiftId, Lift>;
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.4, metalness: 0.8 });
    for (const id of Object.keys(SHAFTS) as LiftId[]) {
      const [x, z] = SHAFTS[id];
      const model = liftModel({ crates: id === 'N' ? 2 : id === 'S' ? 1 : id === 'SE' ? 1 : 0, panelCorner: id === 'E' ? -1 : 1 });
      const max = id === 'C' ? ROOM_Y : LIFT_MAX;
      model.group.position.set(x, LIFT_MIN, z);
      this.group.add(model.group);
      const colliders = model.solids.map((local) => {
        const c: Collider = { box: local.clone().translate(V(x, LIFT_MIN, z)) };
        return { c, local };
      });
      // Four ropes from the shackle (one mesh, scaled)
      const geo = mergeGeometries(
        [[-0.06, -0.06], [0.06, 0.06], [0.06, -0.06], [-0.06, 0.06]].map(([a, b]) => {
          const g = new THREE.CylinderGeometry(0.014, 0.014, 1, 5);
          g.translate(a, 0.5, b);
          return g.toNonIndexed();
        }),
        false
      )!;
      const ropes = new THREE.Mesh(geo, ropeMat);
      ropes.frustumCulled = false;
      this.group.add(ropes);
      const sheaveY = id === 'C' ? ROOM_Y + 2.8 : CROWN_Y + 1.4;
      out[id] = { id, x, z, y: LIFT_MIN, min: LIFT_MIN, max, model, colliders, ropes, sheaveY };
    }
    return out;
  }

  // ---------------------------------------------------------------- the laser's room

  /** Floor 6, the north door in the middle: the laser just inside it, pointing out across the atrium. */
  private buildLaser(): LaserModel {
    const L = laserModel();
    const y = 6 * FH;
    // (its own front is -Z: turned round to point out of the doorway into the atrium)
    L.group.position.set(0, y, -A - 1.55);
    L.group.rotation.y = Math.PI;
    this.group.add(L.group);
    this.block(-1.6, y, -A - 3.3, 1.6, y + 2.2, -A - 0.7);
    return L;
  }

  // ---------------------------------------------------------------- control room

  /** The glass room at the top of the middle shaft: a ring of floor round the lift, consoles, the glass all round. */
  private buildControlRoom(): void {
    const M = this.M;
    const y = ROOM_Y;
    const R = 3.0;
    const h = LIFT_W / 2 + 0.05;
    // floor ring round the shaft's opening
    this.solid(M.steel, -R, y - 0.3, -R, R, y, -h);
    this.solid(M.steel, -R, y - 0.3, h, R, y, R);
    this.solid(M.steel, -R, y - 0.3, -h, -h, y, h);
    this.solid(M.steel, h, y - 0.3, -h, R, y, h);
    this.add(M.hazard, span(-h - 0.12, y + 0.002, -h - 0.12, h + 0.12, y + 0.006, -h));
    this.add(M.hazard, span(-h - 0.12, y + 0.002, h, h + 0.12, y + 0.006, h + 0.12));
    // under it: legs down onto the crown
    for (const [x, z] of [[-R, -R], [R, -R], [-R, R], [R, R]] as const) this.add(M.yellow, span(x - 0.15, CROWN_Y + 0.9, z - 0.15, x + 0.15, y - 0.3, z + 0.15));
    // glass walls, posts, a roof slab with kit on it
    const top = y + 3.0;
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      this.sideBox(side, -R, R, y, top, R - 0.04, R, M.glass, true);
      this.sideBox(side, -R, R, y, y + 0.12, R - 0.08, R, M.frame);
      this.sideBox(side, -R, R, top - 0.12, top, R - 0.08, R, M.frame);
    }
    for (const [x, z] of [[-R, -R], [R, -R], [-R, R], [R, R], [0, -R], [0, R], [-R, 0], [R, 0]] as const) this.add(M.frame, span(x - 0.06, y, z - 0.06, x + 0.06, top, z + 0.06));
    this.solid(M.dark, -R - 0.1, top, -R - 0.1, R + 0.1, top + 0.25, R + 0.1);
    this.add(M.lightStrip, span(-1.2, top - 0.03, -R + 0.4, 1.2, top, -R + 0.7));
    this.add(M.lightStrip, span(-1.2, top - 0.03, R - 0.7, 1.2, top, R - 0.4));
    // consoles along two walls, facing in
    for (const [x, z, yaw] of [[0, -R + 0.55, 0], [-R + 0.55, 0, Math.PI / 2], [R - 0.55, 0.6, -Math.PI / 2]] as const) {
      const c = controlConsole();
      c.scale.setScalar(0.8);
      this.place(c, x, y, z, yaw);
    }
    // a beacon on the roof of it
    this.add(M.redLight, span(-0.12, top + 0.25, -0.12, 0.12, top + 0.45, 0.12));
  }

  // ---------------------------------------------------------------- floor 3

  /**
   * The way through on floor 3: in at the west front's middle door, up the
   * west corridor and round the north-west corner, out at the north front's
   * middle door. A reception desk at the corner, sofas and plants to get
   * behind, the offices through their glass.
   */
  private buildFloor3(): void {
    const M = this.M;
    const y = 3 * FH;
    // reception at the corner: a curved desk (blocks), a sign over it
    this.solid(M.wood, -11.9, y, -11.9, -10.0, y + 1.05, -11.3);
    this.solid(M.wood, -11.9, y, -11.3, -11.3, y + 1.05, -10.0);
    this.add(M.frame, span(-11.95, y + 1.05, -11.95, -9.95, y + 1.1, -11.25));
    // planters and a sofa along the office glass for cover
    for (const [x, z] of [[-11.6, -1.5], [-11.6, 4.0], [-1.0, -11.6], [4.5, -11.6]] as const) {
      const pot = flowerPot('tall');
      this.place(pot, x, y, z);
      this.block(x - 0.26, y, z - 0.26, x + 0.26, y + 1.1, z + 0.26);
    }
    this.solid(M.chair, -11.85, y, -7.5, -11.0, y + 0.45, -5.6);
    this.add(M.chair, span(-11.95, y + 0.45, -7.5, -11.75, y + 0.9, -5.6));
    this.solid(M.chair, -7.0, y, -11.85, -5.2, y + 0.45, -11.0);
    this.add(M.chair, span(-7.0, y + 0.45, -11.95, -5.2, y + 0.9, -11.75));
    const vm = vendingMachine();
    this.place(vm, 7.4, y, -11.5, 0);
    this.block(6.9, y, -11.95, 7.9, y + 1.95, -11.1);
    const wc = waterCooler();
    this.place(wc, -11.6, y, 7.0, Math.PI / 2);
    this.block(-11.85, y, 6.8, -11.35, y + 1.5, 7.2);
    // the corridor's own signs
    for (const [x, z, yaw, text] of [[-12, 0.5, Math.PI / 2, ['FLOOR 3', 'EAST LIFTS →']], [-6, -12, 0, ['FLOOR 3', 'NORTH LANDING']]] as const) {
      const s = warningSign([...text], 0.8, 0.4);
      this.place(s, x + (yaw ? 0.05 : 0), y + 1.9, z + (yaw ? 0 : 0.05), yaw);
    }
  }

  private floor3Waypoints(): Waypoint[] {
    const y = 3 * FH;
    const pts = [V(-8.2, y, 0), V(-10.5, y, 0), V(-10.5, y, 3.5), V(-10.5, y, 6.5), V(-10.5, y, -3.5), V(-10.5, y, -7.0), V(-10.2, y, -10.2), V(-7.0, y, -10.5), V(-3.5, y, -10.5), V(0, y, -10.5), V(3.5, y, -10.5), V(6.5, y, -10.5), V(0, y, -8.2)];
    const links: [number, number][] = [[0, 1], [1, 2], [2, 3], [1, 4], [4, 5], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10], [10, 11], [9, 12]];
    const wps: Waypoint[] = pts.map((pos) => ({ pos, links: [] }));
    for (const [a, b] of links) {
      wps[a].links.push(b);
      wps[b].links.push(a);
    }
    return wps;
  }

  // ---------------------------------------------------------------- lights

  /** Point lamps for the budget: under each balcony's two lamps on every other floor, the courtyard, floor 3, the control room. */
  private buildLights(): void {
    for (let k = 1; k <= FLOORS; k++)
      for (const side of ['n', 's', 'e', 'w'] as Side[]) {
        if ((k + (side === 'n' || side === 's' ? 0 : 1)) % 2) continue;
        const p = this.sidePoint(side, 0, A - 0.6, k * FH + FH - 0.8);
        const l = new THREE.PointLight(0xffd8a0, 9, 14, 1.5);
        l.position.copy(p);
        this.group.add(l);
      }
    for (const [x, z] of [[-6, 0], [6, 0], [0, 6], [0, -6]] as const) {
      const l = new THREE.PointLight(0xffe0b0, 8, 12, 1.5);
      l.position.set(x, 3.5, z);
      this.group.add(l);
    }
    for (const [x, z] of [[-10.5, 3], [-10.5, -5], [-8, -10.5], [0, -10.5], [5, -10.5]] as const) {
      const l = new THREE.PointLight(0xfff0dc, 7, 9, 1.5);
      l.position.set(x, 3 * FH + 4.0, z);
      this.group.add(l);
    }
    const room = new THREE.PointLight(0xdfeeff, 6, 9, 1.4);
    room.position.set(0, ROOM_Y + 2.6, 0);
    this.group.add(room);
  }
}
