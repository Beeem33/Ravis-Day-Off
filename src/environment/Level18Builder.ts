import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider, Waypoint } from './OfficeLevelBuilder';
import { controlConsole, warningSign, barrel, electricalBox, cageLamp } from './MechanicalProps';
import { heliModel } from '../entities/Helicopter';
import { mergeStatic } from './mergeStatic';
import {
  liftModel, laserModel, mountedGun, canvasTex, hazardCanvas, facadeCanvas, skyCanvas, helipadCanvas,
  concreteCanvas, gratingCanvas, wiredGlassCanvas, stencilCanvas, LIFT_W,
  type LiftModel, type LaserModel, type MountedGun
} from './Level18Props';

/**
 * Level 18 — THE LIFT LOBBY. The Collective's works tower: a hollow
 * concrete square, an open shaft eighteen metres across straight up through
 * twelve levels to the sky, and in it a grid of nine open cage lifts on
 * steel rails, every one going up or down. Round the shaft on every level,
 * a steel catwalk and a concrete front with wired-glass windows and steel
 * doors into a service corridor; behind the corridor, the building's
 * concrete. At the bottom, the yard; at the top, the steel crown the lifts
 * hang from and, in the middle of it, the glass control cab the middle lift
 * rises into, with the roof and its helipad outside.
 */

/** The fronts stand at ±A; the catwalks' open edges at ±BAL; the corridors' back walls at ±COR. */
export const A = 9;
export const BAL = 7.6;
export const COR = 12;
/** The building's outside. */
export const OUT = 21;
export const FH = 5.5;
export const FLOORS = 12;
export const ROOF_Y = (FLOORS + 1) * FH;
/** The underside of the crown's girders: no lift but the middle one goes above this. */
export const CROWN_Y = ROOF_Y + 1.6;
/** The control cab's floor (the middle lift's deck, all the way up). */
export const ROOM_Y = ROOF_Y + 4;
/** Shaft spacing: the grid's lines at -SH, 0, SH. */
export const SH = 5.4;
/** The highest any lift but the middle one can go (its crosshead under the crown). */
export const LIFT_MAX = CROWN_Y - 3.1;
/** The deck's top at the bottom of travel (on the buffers). */
export const LIFT_MIN = 0.35;
/** Which level each part of it happens on. */
export const EV = { nw: 4, barrel: 6, hall: 5, laser: 11 } as const;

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
  heli: { rotor: THREE.Object3D; tail: THREE.Object3D; beacon: THREE.MeshStandardMaterial };
  start: { pos: THREE.Vector3; yaw: number };
  hallGuards: { pos: THREE.Vector3; yaw: number }[];
  beacons: THREE.Object3D[];
}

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
  /** World-space UVs, this many metres to a repeat. */
  tile?: number;
}

/** The doors that open in the course of things ("floor, side, along"); the rest are built shut and merged. */
const LIVE_DOORS = new Set([`${EV.nw}n-5.4`, `${EV.barrel}w5.4`, `${EV.hall}w0`, `${EV.hall}n0`, `${EV.laser}n0`]);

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
  private beacons: THREE.Object3D[] = [];
  private dressing: THREE.Object3D[] = [];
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
    const geo = g.index ? g.toNonIndexed() : g;
    const tile = this.flags.get(m)?.tile;
    if (tile) worldUVs(geo, tile);
    l.push(geo);
  }

  private solid(m: THREE.Material, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, collide = true): Collider | null {
    this.add(m, span(x0, y0, z0, x1, y1, z1));
    return collide ? this.block(x0, y0, z0, x1, y1, z1) : null;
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

  /** A box along a side of the square: u along it, w out from the middle. */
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

  /** Yaw that faces in toward the shaft from this side. */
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

  /** A pipe along a side, horizontal (merged). */
  private pipeRun(side: Side, u0: number, u1: number, w: number, y: number, r: number, m: THREE.Material): void {
    const p0 = this.sidePoint(side, u0, w, y);
    const p1 = this.sidePoint(side, u1, w, y);
    const len = p0.distanceTo(p1);
    const g = new THREE.CylinderGeometry(r, r, len, 10);
    if (side === 'n' || side === 's') g.rotateZ(Math.PI / 2);
    else g.rotateX(Math.PI / 2);
    g.translate((p0.x + p1.x) / 2, y, (p0.z + p1.z) / 2);
    this.add(m, g);
  }

  // -------------------------------------------------------------- build

  build(): Level18Data {
    this.makeMaterials();
    this.buildSky();
    this.buildYard();
    for (let k = 0; k <= FLOORS; k++) this.buildFloor(k);
    this.buildShell();
    this.buildRoof();
    this.buildShafts();
    const lifts = this.buildLifts();
    const laser = this.buildLaser();
    const gun = mountedGun();
    const heli = this.buildHelipad();
    this.buildControlRoom();
    this.buildHall();
    this.buildLights();
    this.shootables = mergeStatic(this.group, this.dressing, this.shootables, { cell: 20 });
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
      heli,
      start: { pos: V(1.2, 0, 8.3), yaw: 0.65 },
      hallGuards: [
        { pos: V(-10.6, hy, -4.5), yaw: 0 },
        { pos: V(-10.4, hy, -10.4), yaw: -Math.PI / 4 },
        { pos: V(-4.5, hy, -10.6), yaw: -Math.PI / 2 }
      ],
      beacons: this.beacons
    };
  }

  private makeMaterials(): void {
    this.M = {};
    const t = (c: HTMLCanvasElement): THREE.CanvasTexture => canvasTex(c, 1, 1);
    const conc = t(concreteCanvas(1));
    const concDark = t(concreteCanvas(3, 34));
    const grate = t(gratingCanvas());
    this.mat('concrete', new THREE.MeshStandardMaterial({ map: conc, color: 0xb0aea8, roughness: 0.9 }), { tile: 4 });
    this.mat('darkConcrete', new THREE.MeshStandardMaterial({ map: concDark, color: 0x8a8884, roughness: 0.92 }), { tile: 4 });
    this.mat('floor', new THREE.MeshStandardMaterial({ map: concDark, color: 0x7c7a76, roughness: 0.8, metalness: 0.05 }), { tile: 3 });
    this.mat('grating', new THREE.MeshStandardMaterial({ map: grate, color: 0xb4b8bc, roughness: 0.5, metalness: 0.65, alphaTest: 0.5, side: THREE.DoubleSide }), { surface: 'metal', tile: 1.2, occlude: false });
    this.mat('steel', new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.5, metalness: 0.7 }), { surface: 'metal' });
    this.mat('darkSteel', new THREE.MeshStandardMaterial({ color: 0x33373c, roughness: 0.55, metalness: 0.65 }), { surface: 'metal' });
    this.mat('rust', new THREE.MeshStandardMaterial({ color: 0x5e4232, roughness: 0.8, metalness: 0.35 }), { surface: 'metal' });
    this.mat('rail', new THREE.MeshStandardMaterial({ color: 0x4e5258, roughness: 0.5, metalness: 0.7 }), { surface: 'metal' });
    this.mat('yellow', new THREE.MeshStandardMaterial({ color: 0xc8a020, roughness: 0.55, metalness: 0.3, emissive: 0x2a1c00 }), { surface: 'metal' });
    this.mat('pipe', new THREE.MeshStandardMaterial({ color: 0x4e5a48, roughness: 0.6, metalness: 0.5 }), { surface: 'metal', occlude: false });
    this.mat('pipeRed', new THREE.MeshStandardMaterial({ color: 0x7a2a20, roughness: 0.6, metalness: 0.4 }), { surface: 'metal', occlude: false });
    this.mat('hazard', new THREE.MeshStandardMaterial({ map: t(hazardCanvas()), roughness: 0.6 }), { occlude: false });
    this.mat('wired', new THREE.MeshStandardMaterial({ map: t(wiredGlassCanvas()), color: 0xc8dcd4, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }), { shoot: false, occlude: false, tile: 1.6 });
    this.mat('cabGlass', new THREE.MeshStandardMaterial({ color: 0xa8c8d8, roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }), { shoot: false, occlude: false });
    this.mat('lamp', new THREE.MeshStandardMaterial({ color: 0x222222, emissive: 0xffc070, emissiveIntensity: 2.4 }), { occlude: false, shoot: false });
    this.mat('doorLamp', new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 1.6 }), { occlude: false, shoot: false });
    this.mat('redLight', new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2010, emissiveIntensity: 2 }), { occlude: false, shoot: false });
    this.mat('hvac', new THREE.MeshStandardMaterial({ color: 0x9a9ea2, roughness: 0.6, metalness: 0.4 }), { surface: 'metal' });
    this.mat('roof', new THREE.MeshStandardMaterial({ map: concDark, color: 0x6e6e70, roughness: 0.95 }), { tile: 5 });
    this.mat('helipad', new THREE.MeshStandardMaterial({ map: t(helipadCanvas()), roughness: 0.85 }));
    this.mat('city', new THREE.MeshStandardMaterial({ map: canvasTex(facadeCanvas(0.18, 5), 3, 6), roughness: 0.7, emissive: 0xffffff, emissiveMap: canvasTex(facadeCanvas(0.18, 5), 3, 6), emissiveIntensity: 0.45 }), { shoot: false, occlude: false });
    this.mat('ground', new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 0.95 }), { shoot: false });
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

  private buildSky(): void {
    const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), new THREE.MeshBasicMaterial({ map: canvasTex(skyCanvas()), side: THREE.BackSide, fog: false, depthWrite: false }));
    sky.renderOrder = -10;
    this.group.add(sky);
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,220,170,1)');
    grd.addColorStop(0.2, 'rgba(255,160,90,0.7)');
    grd.addColorStop(1, 'rgba(255,100,50,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    sun.position.set(-360, 50, 120);
    sun.scale.setScalar(130);
    this.group.add(sun);
    // The works and the city round about, far off in the haze
    let s = 7;
    const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 50; i++) {
      const a = r() * Math.PI * 2;
      const d = 90 + r() * 170;
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      const w = 14 + r() * 24;
      const dd = 14 + r() * 24;
      const h = 15 + r() * r() * 110;
      this.add(this.M.city, span(x - w / 2, 0, z - dd / 2, x + w / 2, h, z + dd / 2));
      if (r() < 0.35) {
        const ch = new THREE.CylinderGeometry(1.2, 1.8, h * 0.6 + 20, 10);
        ch.translate(x + w / 2 - 3, (h * 0.6 + 20) / 2 + h * 0.5, z);
        this.add(this.M.darkConcrete, ch);
        this.add(this.M.redLight, span(x + w / 2 - 3.3, h * 1.1 + 20, z - 0.3, x + w / 2 - 2.7, h * 1.1 + 20.6, z + 0.3));
      }
    }
    this.add(this.M.ground, span(-420, -0.6, -420, 420, -0.05, 420));
  }

  // ---------------------------------------------------------------- the yard

  private buildYard(): void {
    const M = this.M;
    this.solid(M.floor, -OUT, -0.6, -OUT, OUT, 0, OUT);
    for (const g of [-SH * 1.5, -SH / 2, SH / 2, SH * 1.5]) {
      this.add(M.yellow, span(g - 0.06, 0.002, -A, g + 0.06, 0.006, A));
      this.add(M.yellow, span(-A, 0.002, g - 0.06, A, 0.006, g + 0.06));
    }
    for (const g of [-SH / 2, SH / 2]) this.add(M.darkSteel, span(g - 0.25, 0.003, -A, g + 0.25, 0.008, A));
    const pal = (x: number, z: number, h: number, yaw: number): void => {
      const grp = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.9 });
      const sack = new THREE.MeshStandardMaterial({ color: 0xc8b890, roughness: 0.95 });
      for (let i = 0; i < h; i++) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.14, 1.0), wood);
        p.position.y = 0.07 + i * 0.5;
        grp.add(p);
        const sk = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.34, 0.9), sack);
        sk.position.y = 0.31 + i * 0.5;
        grp.add(sk);
      }
      this.place(grp, x, 0, z, yaw);
      this.block(x - 0.6, 0, z - 0.6, x + 0.6, h * 0.5, z + 0.6);
    };
    pal(-8.2, 8.2, 3, 0.2);
    pal(8.2, -8.2, 2, -0.3);
    pal(8.0, 8.3, 1, 0.1);
    for (const [x, z, k] of [[-8.3, -7.6, 'rust'], [-7.6, -8.4, 'yellow'], [-8.4, -8.4, 'blue'], [8.4, 7.2, 'rust'], [-2.7, 8.5, 'yellow']] as const) {
      this.place(barrel(k), x, 0, z, Math.random() * 3);
      this.block(x - 0.3, 0, z - 0.3, x + 0.3, 0.9, z + 0.3);
    }
    {
      const reel = new THREE.Group();
      const wood = new THREE.MeshStandardMaterial({ color: 0x6e5236, roughness: 0.9 });
      for (const s of [-0.35, 0.35]) {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 20), wood);
        disc.rotation.z = Math.PI / 2;
        disc.position.set(s, 0.75, 0);
        reel.add(disc);
      }
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.64, 20), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 }));
      core.rotation.z = Math.PI / 2;
      core.position.y = 0.75;
      reel.add(core);
      this.place(reel, 8.2, 0, -2.7, Math.PI / 2);
      this.block(7.8, 0, -3.5, 8.6, 1.5, -1.9);
    }
    for (const [x, z] of [[-8.6, 3.0], [8.6, -3.0]] as const) {
      this.add(M.darkSteel, span(x - 0.1, 0, z - 0.1, x + 0.1, 6, z + 0.1));
      this.add(M.darkSteel, span(x - 0.5, 6, z - 0.12, x + 0.5, 6.2, z + 0.12));
      this.add(M.lamp, span(x - 0.4, 5.85, z - 0.2, x + 0.4, 6.0, z + 0.2));
    }
  }

  // ---------------------------------------------------------------- the levels

  /**
   * One level: the slab round the shaft (out to the corridor's back wall),
   * the catwalk on its edge with railings broken at each landing, the
   * concrete front with its wired-glass windows and three steel doors a
   * side, and the corridor behind: pipes along its back wall, cage lamps.
   * k = 0 is the yard's own level (no slab, no catwalk).
   */
  private buildFloor(k: number): void {
    const M = this.M;
    const y = k * FH;
    const ceil = y + FH - 0.45;
    if (k > 0) {
      this.solid(M.darkConcrete, -COR - 0.3, y - 0.45, -COR - 0.3, COR + 0.3, y, -A);
      this.solid(M.darkConcrete, -COR - 0.3, y - 0.45, A, COR + 0.3, y, COR + 0.3);
      this.solid(M.darkConcrete, -COR - 0.3, y - 0.45, -A, -A, y, A);
      this.solid(M.darkConcrete, A, y - 0.45, -A, COR + 0.3, y, A);
    }
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      if (k > 0) {
        // Catwalk: grating on steel bearers, its own collider
        this.sideBox(side, -BAL, BAL, y - 0.04, y, BAL, A, M.grating);
        const [x0, z0, x1, z1] = this.sideRect(side, -BAL, BAL, BAL, A);
        this.block(x0, y - 0.3, z0, x1, y, z1);
        for (let u = -BAL + 0.4; u < BAL; u += 1.8) this.sideBox(side, u - 0.06, u + 0.06, y - 0.3, y - 0.04, BAL, A, M.darkSteel);
        this.sideBox(side, -BAL, BAL, y - 0.3, y - 0.04, BAL, BAL + 0.12, M.darkSteel);
        // Pipe railings, broken at the three landings
        const gaps = [-SH, 0, SH];
        const runs: [number, number][] = [];
        let u = -BAL;
        for (const gx of gaps) {
          runs.push([u, gx - 1.45]);
          u = gx + 1.45;
        }
        runs.push([u, BAL]);
        for (const [u0, u1] of runs) {
          for (const yy of [1.05, 0.55]) this.sideBox(side, u0, u1, y + yy - 0.03, y + yy + 0.03, BAL + 0.02, BAL + 0.08, M.yellow);
          this.sideBox(side, u0, u1, y, y + 0.12, BAL + 0.03, BAL + 0.06, M.yellow);
          const n = Math.max(1, Math.round((u1 - u0) / 1.5));
          for (let i = 0; i <= n; i++) {
            const p = u0 + ((u1 - u0) * i) / n;
            this.sideBox(side, p - 0.03, p + 0.03, y, y + 1.08, BAL + 0.02, BAL + 0.08, M.yellow);
          }
          const [rx0, rz0, rx1, rz1] = this.sideRect(side, u0, u1, BAL, BAL + 0.1);
          this.block(rx0, y, rz0, rx1, y + 1.08, rz1);
        }
        for (const gx of gaps) this.sideBox(side, gx - 1.45, gx + 1.45, y + 0.002, y + 0.008, BAL, BAL + 0.3, M.hazard);
      }
      this.buildFront(side, y, ceil, k);
      // The corridor: its back wall, pipes and lamps
      const ns = side === 'n' || side === 's';
      this.sideBox(side, ns ? -COR : -A, ns ? COR : A, y, ceil, COR, COR + 0.3, M.concrete, true);
      this.sideBox(side, ns ? -COR : -A, ns ? COR : A, y + 0.004, y + 0.01, A + 0.15, A + 0.3, M.yellow);
      this.pipeRun(side, -COR, COR, COR - 0.18, y + 3.6, 0.12, M.pipe);
      this.pipeRun(side, -COR, COR, COR - 0.18, y + 3.95, 0.08, M.pipeRed);
      this.pipeRun(side, -COR, COR, COR - 0.5, ceil - 0.25, 0.14, M.pipe);
      this.sideBox(side, -COR, COR, ceil - 0.55, ceil - 0.5, A + 1.0, A + 1.5, M.darkSteel);
      for (let s2 = -COR + 2; s2 < COR; s2 += 5) {
        const lp = this.sidePoint(side, s2, A + 1.5, ceil - 0.35);
        this.add(M.lamp, span(lp.x - 0.18, lp.y - 0.1, lp.z - 0.18, lp.x + 0.18, lp.y, lp.z + 0.18));
        this.add(M.darkSteel, span(lp.x - 0.22, lp.y, lp.z - 0.22, lp.x + 0.22, lp.y + 0.12, lp.z + 0.22));
      }
      // The level number stencilled on the front (the four of a level merged into one)
      const sm = this.signMat(k);
      if (!this.flags.has(sm)) this.flags.set(sm, { shoot: false, occlude: false });
      const sg = new THREE.PlaneGeometry(2.4, 1.2);
      sg.rotateY(this.inward(side));
      const sp = this.sidePoint(side, -SH / 2, A - 0.13, y + 3.7);
      sg.translate(sp.x, sp.y, sp.z);
      this.add(sm, sg);
    }
  }

  private signMats = new Map<number, THREE.Material>();
  /** One stencil material per level, shared by its four. */
  private signMat(k: number): THREE.Material {
    let m = this.signMats.get(k);
    if (!m) this.signMats.set(k, (m = new THREE.MeshStandardMaterial({ map: canvasTex(stencilCanvas(k)), transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })));
    return m;
  }

  /**
   * A side's front: concrete, a band of wired-glass windows between the
   * doors (the corridor seen through it), and three sliding steel doors with
   * a wired-glass panel each and a lamp over: red locked, green open.
   */
  private buildFront(side: Side, y: number, ceil: number, floor: number): void {
    const M = this.M;
    const doorsAt = [-SH, 0, SH];
    const DW = 0.95;
    const DH = 2.6;
    const W0 = 1.1;
    const W1 = 2.4;
    let u = -A;
    const panels: [number, number][] = [];
    for (const d of doorsAt) {
      panels.push([u, d - DW - 0.15]);
      u = d + DW + 0.15;
    }
    panels.push([u, A]);
    for (const [u0, u1] of panels) {
      this.sideBox(side, u0, u1, y, y + W0, A - 0.12, A + 0.12, M.concrete, true);
      this.sideBox(side, u0, u1, y + W1, ceil, A - 0.12, A + 0.12, M.concrete, true);
      this.sideBox(side, u0 + 0.3, u1 - 0.3, y + W0, y + W1, A - 0.01, A + 0.01, M.wired, true);
      this.sideBox(side, u0, u0 + 0.3, y + W0, y + W1, A - 0.12, A + 0.12, M.concrete, true);
      this.sideBox(side, u1 - 0.3, u1, y + W0, y + W1, A - 0.12, A + 0.12, M.concrete, true);
      const n = Math.max(1, Math.round((u1 - u0 - 0.6) / 1.4));
      for (let i = 1; i < n; i++) {
        const m = u0 + 0.3 + ((u1 - u0 - 0.6) * i) / n;
        this.sideBox(side, m - 0.035, m + 0.035, y + W0, y + W1, A - 0.06, A + 0.06, M.darkSteel);
      }
      this.sideBox(side, u0 + 0.3, u1 - 0.3, y + W0 - 0.05, y + W0, A - 0.18, A + 0.06, M.darkSteel);
    }
    for (const d of doorsAt) {
      this.sideBox(side, d - DW - 0.15, d - DW, y, y + DH, A - 0.14, A + 0.14, M.darkSteel);
      this.sideBox(side, d + DW, d + DW + 0.15, y, y + DH, A - 0.14, A + 0.14, M.darkSteel);
      this.sideBox(side, d - DW - 0.15, d + DW + 0.15, y + DH, y + DH + 0.15, A - 0.14, A + 0.14, M.darkSteel);
      this.sideBox(side, d - DW - 0.15, d + DW + 0.15, y + DH + 0.15, ceil, A - 0.12, A + 0.12, M.concrete, true);
      this.sideBox(side, d - DW - 0.15, d + DW + 0.15, y + 0.002, y + 0.008, A - 0.6, A - 0.12, M.hazard);
      const axis: 'x' | 'z' = side === 'n' || side === 's' ? 'x' : 'z';
      const at = this.sidePoint(side, d, A, y);
      const lp = this.sidePoint(side, d, A - 0.2, y + DH + 0.32);
      const [x0, z0, x1, z1] = this.sideRect(side, d - DW, d + DW, A - 0.05, A + 0.05);
      const collider = this.block(x0, y, z0, x1, y + DH, z1);
      const out = this.sidePoint(side, 0, -1, 0).sub(this.sidePoint(side, 0, 0, 0)).normalize();
      const leaves: THREE.Mesh[] = [];
      const leafAt = (s: number): [number, number] => [at.x + (axis === 'x' ? (s * DW) / 2 : 0), at.z + (axis === 'z' ? (s * DW) / 2 : 0)];
      if (!LIVE_DOORS.has(`${floor}${side}${d}`)) {
        for (const s of [-1, 1]) {
          const [cx, cz] = leafAt(s);
          const hx = axis === 'x' ? DW / 2 : 0.04;
          const hz = axis === 'z' ? DW / 2 : 0.04;
          this.add(M.steel, span(cx - hx, y, cz - hz, cx + hx, y + DH, cz + hz));
        }
        this.add(M.doorLamp, span(lp.x - 0.1, lp.y - 0.05, lp.z - 0.1, lp.x + 0.1, lp.y + 0.05, lp.z + 0.1));
        this.doors.push({ floor, side, at, axis, out, leaves, lampMat: M.doorLamp as THREE.MeshStandardMaterial, collider, k: 0, want: 0 });
        continue;
      }
      for (const s of [-1, 1]) {
        const [cx, cz] = leafAt(s);
        const leaf = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(DW, DH, 0.08) : new THREE.BoxGeometry(0.08, DH, DW), M.steel);
        const pane = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(DW * 0.5, 0.7, 0.09) : new THREE.BoxGeometry(0.09, 0.7, DW * 0.5), M.wired);
        pane.position.y = 0.45;
        leaf.add(pane);
        const handle = new THREE.Mesh(axis === 'x' ? new THREE.BoxGeometry(0.05, 0.3, 0.12) : new THREE.BoxGeometry(0.12, 0.3, 0.05), M.darkSteel);
        handle.position.set(axis === 'x' ? -s * DW * 0.4 : 0, -0.15, axis === 'z' ? -s * DW * 0.4 : 0);
        leaf.add(handle);
        leaf.position.set(cx, y + DH / 2, cz);
        leaf.userData.home = leaf.position.clone();
        leaf.userData.dir = s;
        leaf.userData.surface = 'metal';
        this.group.add(leaf);
        this.shootables.push(leaf);
        leaves.push(leaf);
      }
      const lampMat = new THREE.MeshStandardMaterial({ color: 0x300000, emissive: 0xff2a1a, emissiveIntensity: 1.6 });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.22), lampMat);
      lamp.position.copy(lp);
      this.group.add(lamp);
      this.doors.push({ floor, side, at, axis, out, leaves, lampMat, collider, k: 0, want: 0 });
    }
  }

  /** The building's outside: four concrete faces, banded, from the yard to the roof (only seen from the top). */
  private buildShell(): void {
    const M = this.M;
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      const ns = side === 'n' || side === 's';
      this.sideBox(side, ns ? -OUT : -OUT + 0.5, ns ? OUT : OUT - 0.5, 0, ROOF_Y, OUT - 0.5, OUT, M.darkConcrete);
      for (let k = 1; k <= FLOORS; k++) this.sideBox(side, ns ? -OUT - 0.1 : -OUT, ns ? OUT + 0.1 : OUT, k * FH - 0.3, k * FH, OUT, OUT + 0.1, M.concrete);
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
      this.sideBox(side, -OUT, OUT, y, y + 1.1, OUT - 0.4, OUT, M.concrete, true);
      for (const yy of [1.05, 0.55]) this.sideBox(side, -A, A, y + yy - 0.03, y + yy + 0.03, A - 0.04, A + 0.04, M.yellow);
      const [x0, z0, x1, z1] = this.sideRect(side, -A, A, A - 0.05, A + 0.05);
      this.block(x0, y, z0, x1, y + 1.1, z1);
      for (let u = -OUT + 2; u < OUT; u += 6) {
        const p = this.sidePoint(side, u, OUT - 0.2, y + 1.15);
        this.add(M.redLight, span(p.x - 0.08, p.y, p.z - 0.08, p.x + 0.08, p.y + 0.12, p.z + 0.08));
      }
    }
    for (const [x, z] of [[-15, 13], [-15, 17.5], [-10.5, 15.5]] as const) {
      this.solid(M.hvac, x - 1.8, y, z - 1.3, x + 1.8, y + 1.9, z + 1.3);
      for (const fx of [-0.9, 0.9]) {
        const fan = new THREE.CylinderGeometry(0.75, 0.75, 0.08, 20);
        fan.translate(x + fx, y + 1.94, z);
        this.add(M.darkSteel, fan);
      }
      for (let i = 0; i < 6; i++) this.add(M.darkSteel, span(x - 1.8, y + 0.3 + i * 0.25, z + 1.3, x + 1.8, y + 0.36 + i * 0.25, z + 1.33));
    }
    {
      const [x, z] = [15, 15];
      const tank = new THREE.CylinderGeometry(2.4, 2.4, 3.2, 24);
      tank.translate(x, y + 4.0, z);
      this.add(M.rust, tank);
      const cap = new THREE.ConeGeometry(2.5, 0.8, 24);
      cap.translate(x, y + 6.0, z);
      this.add(M.darkSteel, cap);
      for (const [lx, lz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]] as const) this.solid(M.steel, x + lx - 0.12, y, z + lz - 0.12, x + lx + 0.12, y + 2.4, z + lz + 0.12);
      this.block(x - 2.4, y, z - 2.4, x + 2.4, y + 5.6, z + 2.4);
    }
    {
      this.solid(M.concrete, -17.5, y, -17.5, -12.5, y + 3.2, -13.5);
      this.add(M.steel, span(-15.6, y, -13.48, -14.4, y + 2.2, -13.42));
      this.place(warningSign(['ROOF ACCESS', 'AUTHORISED ONLY'], 0.7, 0.4), -15, y + 2.55, -13.38, 0);
    }
    {
      const [x, z] = [17, -3];
      const mast = new THREE.CylinderGeometry(0.12, 0.2, 16, 8);
      mast.translate(x, y + 8, z);
      this.add(M.steel, mast);
      for (const h of [8, 16]) this.add(M.redLight, span(x - 0.15, y + h, z - 0.15, x + 0.15, y + h + 0.3, z + 0.15));
    }
    for (const z of [-19.5, -19.1]) {
      const p = new THREE.CylinderGeometry(0.14, 0.14, 30, 10);
      p.rotateZ(Math.PI / 2);
      p.translate(0, y + 0.4, z);
      this.add(M.pipe, p);
    }
  }

  private buildHelipad(): Level18Data['heli'] {
    const M = this.M;
    const y = ROOF_Y;
    const [cx, cz] = [14.5, -14.5];
    const R = 5.6;
    this.solid(M.darkSteel, cx - R, y, cz - R, cx + R, y + 0.6, cz + R);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(2 * R - 0.2, 2 * R - 0.2), M.helipad);
    top.rotation.x = -Math.PI / 2;
    top.position.set(cx, y + 0.605, cz);
    this.group.add(top);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const lx = cx + Math.cos(a) * (R - 0.25);
      const lz = cz + Math.sin(a) * (R - 0.25);
      this.add(i % 2 ? M.lamp : M.redLight, span(lx - 0.07, y + 0.6, lz - 0.07, lx + 0.07, y + 0.7, lz + 0.07));
    }
    const pole = new THREE.CylinderGeometry(0.05, 0.05, 4, 8);
    pole.translate(cx + R + 0.8, y + 2, cz + R + 0.8);
    this.add(M.steel, pole);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.12, 1.6, 12, 1, true), new THREE.MeshStandardMaterial({ map: canvasTex(hazardCanvas(), 1, 1), side: THREE.DoubleSide }));
    sock.position.set(cx + R + 1.6, y + 3.8, cz + R + 0.8);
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
      this.solid(M.concrete, x - 1.7, 0, z - 1.7, x + 1.7, 0.08, z + 1.7);
      for (const [bx, bz] of [[-0.9, -0.9], [0.9, 0.9], [0.9, -0.9], [-0.9, 0.9]] as const) {
        const spring = new THREE.CylinderGeometry(0.12, 0.12, 0.26, 10);
        spring.translate(x + bx, 0.21, z + bz);
        this.add(M.yellow, spring);
      }
      this.add(M.hazard, span(x - 1.7, 0.081, z - 1.7, x + 1.7, 0.085, z - 1.5));
      for (const [sx, sz] of [[1, -1], [-1, 1]] as const) {
        const rx = x + sx * H;
        const rz = z + sz * H;
        this.add(M.rail, span(rx - 0.04, 0, rz - 0.11, rx + 0.04, top, rz + 0.11));
        this.add(M.rail, span(rx - 0.11, 0, rz - 0.115, rx + 0.11, top, rz - 0.085));
        this.add(M.rail, span(rx - 0.11, 0, rz + 0.085, rx + 0.11, top, rz + 0.115));
        for (let k = 1; k <= FLOORS + 1; k++) this.add(M.rust, span(rx - 0.15, k * FH - 0.2, rz - 0.15, rx + 0.15, k * FH + 0.2, rz + 0.15));
        this.block(rx - 0.11, 0, rz - 0.11, rx + 0.11, top, rz + 0.11);
      }
    }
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
      this.add(M.darkSteel, span(x - 0.55, Y1, z - 0.15, x + 0.55, Y1 + 0.2, z + 0.15));
      this.add(M.rust, span(x + 0.7, Y1, z - 0.4, x + 1.5, Y1 + 0.7, z + 0.4));
    }
  }

  private buildLifts(): Record<LiftId, Lift> {
    const out = {} as Record<LiftId, Lift>;
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.4, metalness: 0.8 });
    for (const id of Object.keys(SHAFTS) as LiftId[]) {
      const [x, z] = SHAFTS[id];
      const model = liftModel({ crates: id === 'N' ? 2 : id === 'S' ? 1 : 0, panelCorner: id === 'E' ? -1 : 1 });
      const max = id === 'C' ? ROOM_Y : LIFT_MAX;
      model.group.position.set(x, LIFT_MIN, z);
      this.group.add(model.group);
      const colliders = model.solids.map((local) => ({ c: { box: local.clone().translate(V(x, LIFT_MIN, z)) } as Collider, local }));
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

  /** The laser's level, the north door in the middle: the laser just inside it, pointing out across the shaft. */
  private buildLaser(): LaserModel {
    const L = laserModel();
    const y = EV.laser * FH;
    L.group.position.set(0, y, -A - 1.55);
    L.group.rotation.y = Math.PI;
    this.group.add(L.group);
    this.block(-1.6, y, -A - 2.9, 1.6, y + 2.2, -A - 0.7);
    return L;
  }

  /** The control cab at the top of the middle shaft: a ring of floor round the lift, consoles, glass all round. */
  private buildControlRoom(): void {
    const M = this.M;
    const y = ROOM_Y;
    const R = 3.0;
    const h = LIFT_W / 2 + 0.05;
    this.solid(M.darkSteel, -R, y - 0.3, -R, R, y, -h);
    this.solid(M.darkSteel, -R, y - 0.3, h, R, y, R);
    this.solid(M.darkSteel, -R, y - 0.3, -h, -h, y, h);
    this.solid(M.darkSteel, h, y - 0.3, -h, R, y, h);
    this.add(M.hazard, span(-h - 0.12, y + 0.002, -h - 0.12, h + 0.12, y + 0.006, -h));
    this.add(M.hazard, span(-h - 0.12, y + 0.002, h, h + 0.12, y + 0.006, h + 0.12));
    for (const [x, z] of [[-R, -R], [R, -R], [-R, R], [R, R]] as const) this.add(M.yellow, span(x - 0.15, CROWN_Y + 0.9, z - 0.15, x + 0.15, y - 0.3, z + 0.15));
    const top = y + 3.0;
    for (const side of ['n', 's', 'e', 'w'] as Side[]) {
      this.sideBox(side, -R, R, y + 0.9, top, R - 0.04, R, M.cabGlass, true);
      this.sideBox(side, -R, R, y, y + 0.9, R - 0.08, R, M.darkSteel, true);
      this.sideBox(side, -R, R, top - 0.12, top, R - 0.08, R, M.darkSteel);
    }
    for (const [x, z] of [[-R, -R], [R, -R], [-R, R], [R, R], [0, -R], [0, R], [-R, 0], [R, 0]] as const) this.add(M.darkSteel, span(x - 0.06, y, z - 0.06, x + 0.06, top, z + 0.06));
    this.solid(M.rust, -R - 0.1, top, -R - 0.1, R + 0.1, top + 0.25, R + 0.1);
    this.add(M.lamp, span(-1.2, top - 0.05, -R + 0.4, 1.2, top, -R + 0.7));
    this.add(M.lamp, span(-1.2, top - 0.05, R - 0.7, 1.2, top, R - 0.4));
    for (const [x, z, yaw] of [[0, -R + 0.55, 0], [-R + 0.55, 0, Math.PI / 2], [R - 0.55, 0.6, -Math.PI / 2]] as const) {
      const c = controlConsole();
      c.scale.setScalar(0.8);
      this.place(c, x, y, z, yaw);
    }
    this.add(M.redLight, span(-0.12, top + 0.25, -0.12, 0.12, top + 0.45, 0.12));
  }

  // ---------------------------------------------------------------- the hall level

  /**
   * The way through on the hall level: in at the west front's middle door,
   * up the west corridor and round the corner, out at the north front's
   * middle door. Lockers, a workbench, drums and an electrical cabinet to
   * get behind.
   */
  private buildHall(): void {
    const M = this.M;
    const y = EV.hall * FH;
    for (let i = 0; i < 5; i++) {
      const z = -6.8 + i * 0.6;
      this.solid(M.steel, -11.95, y, z - 0.29, -11.45, y + 1.9, z + 0.29);
      this.add(M.darkSteel, span(-11.46, y + 1.3, z - 0.2, -11.44, y + 1.6, z + 0.2));
    }
    this.solid(M.rust, -11.9, y, -11.9, -10.2, y + 0.9, -11.2);
    this.add(M.darkSteel, span(-11.3, y + 0.9, -11.7, -11.0, y + 1.1, -11.4));
    for (const [x, z, k] of [[-11.5, 2.2, 'blue'], [-11.5, 2.85, 'rust'], [-2.5, -11.5, 'yellow'], [3.8, -11.5, 'rust']] as const) {
      this.place(barrel(k), x, y, z, Math.random() * 3);
      this.block(x - 0.3, y, z - 0.3, x + 0.3, y + 0.9, z + 0.3);
    }
    this.place(electricalBox(1.0, 1.6), -6.5, y, -11.75, 0);
    this.block(-7.0, y, -12, -6.0, y + 1.6, -11.5);
    for (const [x, z, yaw, text] of [[-11.95, 0.6, Math.PI / 2, [`LEVEL ${EV.hall}`, 'NORTH LIFTS →']], [-5, -11.95, 0, [`LEVEL ${EV.hall}`, 'NORTH LANDING']]] as const) {
      this.place(warningSign([...text], 0.8, 0.4), x + (yaw ? 0.05 : 0), y + 1.9, z + (yaw ? 0 : 0.05), yaw);
    }
  }

  private hallWaypoints(): Waypoint[] {
    const y = EV.hall * FH;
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

  /** Sodium lamps for the budget: on the fronts every other level, the yard, the hall level, the cab. */
  private buildLights(): void {
    for (let k = 1; k <= FLOORS; k++)
      for (const side of ['n', 's', 'e', 'w'] as Side[]) {
        if ((k + (side === 'n' || side === 's' ? 0 : 1)) % 2) continue;
        const p = this.sidePoint(side, 0, A - 0.6, k * FH + FH - 0.9);
        const l = new THREE.PointLight(0xffb060, 16, 17, 1.4);
        l.position.copy(p);
        this.group.add(l);
      }
    for (const [x, z] of [[-8.6, 3.0], [8.6, -3.0], [0, 0]] as const) {
      const l = new THREE.PointLight(0xffc080, 18, 18, 1.4);
      l.position.set(x, 5.6, z);
      this.group.add(l);
    }
    for (const [x, z] of [[-10.5, 3], [-10.5, -5], [-8, -10.5], [0, -10.5], [5, -10.5]] as const) {
      const l = new THREE.PointLight(0xffd8a0, 10, 10, 1.4);
      l.position.set(x, EV.hall * FH + 4.3, z);
      this.group.add(l);
    }
    const room = new THREE.PointLight(0xdfeeff, 6, 9, 1.4);
    room.position.set(0, ROOM_Y + 2.6, 0);
    this.group.add(room);
  }
}
