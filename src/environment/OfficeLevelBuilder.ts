import * as THREE from 'three';
import type { StaffSpot } from '../entities/CivilianAI';
import { mergeStatic } from './mergeStatic';
import { BreakableGlass } from './BreakableGlass';
import { breakableVendingGlass, type LevelParts } from './vendingGlass';
import { FlickeringLight } from './FlickeringLight';
import { doorLeaf } from './WorkstationProps';
import { wallBoard } from './Dressing';
import {
  officeChair, trashCan, scatteredPaper, vendingMachine, sodaCan,
  fileCabinet, book, spilledCoffee, chipsBox, wallArt, flowerPot, paperStack, coffeeTable
} from './OfficeProps';

/**
 * Axis-aligned movement collider. `glass` links a pane so shattering it
 * disables the collider; `pierceable` marks cubicle-style soft cover.
 */
export interface Collider {
  box: THREE.Box3;
  disabled?: boolean;
  glass?: BreakableGlass;
  pierceable?: boolean;
}

export interface Waypoint {
  pos: THREE.Vector3;
  links: number[];
}

export interface EnemySpawn {
  pos: THREE.Vector3;
  yaw: number;
}

export interface LevelData {
  /** Somewhere for the staff to hide, hammer, or slide down a wall. */
  staffSpots: StaffSpot[];
  group: THREE.Group;
  colliders: Collider[];
  /** Raycast targets for bullets (everything solid + glass + enemies get added later). */
  shootables: THREE.Object3D[];
  /** Raycast targets for AI vision (walls/cubicles — NOT glass). */
  occluders: THREE.Object3D[];
  waypoints: Waypoint[];
  enemySpawns: EnemySpawn[];
  playerSpawn: THREE.Vector3;
  playerSpawnYaw: number;
  flickering: FlickeringLight[];
  glassPanes: BreakableGlass[];
  /** Staff still alive and running when the shift starts. */
  civilianSpawns: EnemySpawn[];
  /** Staff who didn't make it — bodies already on the floor. */
  corpseSpawns: EnemySpawn[];
  /** Panel over the exit door: red while the floor is hot, green when clear. */
  exitPanel: THREE.MeshStandardMaterial;
  exitPanelLight: THREE.PointLight;
  /** Step in here, once the floor is clear, to move on. */
  exitTrigger: THREE.Box3;
  /** The doors in off the hallways: two leaves to turn about y, and what blocks the way while they're shut. */
  entryDoor: { leaves: THREE.Object3D[]; collider: Collider };
}

// ---------------------------------------------------------------- textures

export function noiseCanvas(base: [number, number, number], variance: number, cells = 64): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = cells;
  const g = c.getContext('2d')!;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const v = (Math.random() - 0.5) * variance;
      g.fillStyle = `rgb(${base[0] + v | 0}, ${base[1] + v | 0}, ${base[2] + v | 0})`;
      g.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

export function ceilingTileCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#cfd2cd';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = '#9a9d99';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 64, 64);
  g.strokeRect(64, 0, 64, 64);
  g.strokeRect(0, 64, 64, 64);
  g.strokeRect(64, 64, 64, 64);
  // speckle
  g.fillStyle = 'rgba(140,140,138,0.5)';
  for (let i = 0; i < 300; i++) g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
  return c;
}

export function spreadsheetCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0d1b2e';
  g.fillRect(0, 0, 128, 96);
  g.strokeStyle = '#274b73';
  for (let x = 0; x < 128; x += 18) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 96);
    g.stroke();
  }
  for (let y = 0; y < 96; y += 10) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(128, y);
    g.stroke();
  }
  g.fillStyle = '#5f9ed6';
  for (let i = 0; i < 26; i++) {
    g.fillRect(2 + Math.floor(Math.random() * 7) * 18, 1 + Math.floor(Math.random() * 9) * 10, 10 + Math.random() * 5, 6);
  }
  return c;
}

export function makeTex(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.Texture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

// ------------------------------------------------------------------ layout

const WALL_H = 3.0; // clear interior height
const SLAB_T = 0.3;

// Service door out of the east wall, just south of the stairwell: the way
// on to the next level. Its panel stays red until the floor is clear.
const EAST_X = 12.4; // east wall — the building used to run out to 18.4
const EXIT_Z0 = 0.5;
const EXIT_Z1 = 2.2;

// The way in from the intro floor, in the west wall right behind the spawn.
const ENTRY_Z0 = -0.9;
const ENTRY_Z1 = 1.1;

// Carpet and ceiling-tile textures are authored for the full 36.8 x 24.8
// footprint; slabs of other sizes rescale their UVs against these.
const SLAB_REPEAT_X = 18;
const SLAB_REPEAT_Y = 12;
/** Texture repeats per metre on floor/ceiling surfaces — one tile per 2m. */
const SLAB_TILE_DENSITY = 0.5;

/**
 * BoxGeometry gives every face 0..1 UVs, so a shared texture with a fixed
 * `repeat` is squashed by a different amount on every differently-sized
 * slab — the narrow strips of upper floor smeared the ceiling grid across
 * 2m instead of tiling it. Rescale the top and bottom face UVs so every
 * slab tiles at the same world-space density.
 */
function normalizeSlabUVs(geo: THREE.BoxGeometry, w: number, d: number): void {
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const su = (w * SLAB_TILE_DENSITY) / SLAB_REPEAT_X;
  const sv = (d * SLAB_TILE_DENSITY) / SLAB_REPEAT_Y;
  for (const face of [2, 3]) { // BoxGeometry face order: px nx py ny pz nz
    for (let i = face * 4; i < face * 4 + 4; i++) {
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
  }
  uv.needsUpdate = true;
}

/**
 * OfficeLevelBuilder — constructs the whole two-storey call-center complex:
 * geometry, movement colliders, bullet/vision raycast sets, patrol waypoint
 * graph, spawns, glass partitions and flickering fixtures.
 */
export class OfficeLevelBuilder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private glassPanes: BreakableGlass[] = [];
  private flickering: FlickeringLight[] = [];

  private carpetMat!: THREE.MeshLambertMaterial;
  private carpetUpMat!: THREE.MeshLambertMaterial;
  private wallMat!: THREE.MeshLambertMaterial;
  private ceilMat!: THREE.MeshLambertMaterial;
  private cubicleMat!: THREE.MeshLambertMaterial;
  private deskMat!: THREE.MeshLambertMaterial;
  private darkMetalMat!: THREE.MeshLambertMaterial;
  private screenMat!: THREE.MeshBasicMaterial;
  private paperMat!: THREE.MeshLambertMaterial;
  private plasticMat!: THREE.MeshLambertMaterial;
  private beigeMat!: THREE.MeshLambertMaterial;
  private accentMats!: THREE.MeshLambertMaterial[];
  private stickyMats!: THREE.MeshLambertMaterial[];
  private exitPanelMat!: THREE.MeshStandardMaterial;
  private exitPanelLight!: THREE.PointLight;
  private entryDoor!: LevelData['entryDoor'];

  /** The collections a shared prop helper needs to register things into. */
  private parts(): LevelParts {
    return { group: this.group, shootables: this.shootables, glassPanes: this.glassPanes };
  }

  build(): LevelData {
    this.makeMaterials();
    this.buildShell();
    this.buildGroundFloor();
    this.buildVendingMachines();
    this.buildDecor();
    this.buildDebris();
    this.buildLighting();
    this.buildLounges();
    this.foldDressing();

    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      occluders: this.occluders,
      waypoints: this.makeWaypoints(),
      staffSpots: this.makeStaffSpots(),
      enemySpawns: [
        { pos: new THREE.Vector3(0, 0, 10.5), yaw: Math.PI },
        { pos: new THREE.Vector3(-5, 0, -8), yaw: 0 },
        { pos: new THREE.Vector3(9.5, 0, -3), yaw: Math.PI / 2 },
        { pos: new THREE.Vector3(-13, 0, -8.5), yaw: 0.4 },
        { pos: new THREE.Vector3(3.5, 0, -8.5), yaw: 2.6 },
      ],
      playerSpawn: new THREE.Vector3(-16.5, 0, 0.1),
      playerSpawnYaw: -Math.PI / 2, // facing east down the cubicle aisle
      flickering: this.flickering,
      glassPanes: this.glassPanes,
      // Staff still on their feet somewhere out on the floor
      civilianSpawns: [
        { pos: new THREE.Vector3(-7.5, 0, 5.5), yaw: 0.3 },
        { pos: new THREE.Vector3(6.5, 0, -6.5), yaw: -1.2 },
        { pos: new THREE.Vector3(-15, 0, -3.5), yaw: 1.4 },
        { pos: new THREE.Vector3(1.2, 0, 8.1), yaw: 0 },
        { pos: new THREE.Vector3(11.5, 0, 1.35), yaw: -Math.PI / 2 },
        { pos: new THREE.Vector3(-10.6, 0, -2.2), yaw: Math.PI / 2 },
      ],
      // And the ones who were already caught
      exitPanel: this.exitPanelMat,
      exitPanelLight: this.exitPanelLight,
      entryDoor: this.entryDoor,
      exitTrigger: new THREE.Box3(
        new THREE.Vector3(EAST_X - 1.3, 0, EXIT_Z0 + 0.1),
        new THREE.Vector3(EAST_X - 0.05, 2.2, EXIT_Z1 - 0.1)
      ),
      corpseSpawns: [
        { pos: new THREE.Vector3(-2.5, 0, 4.6), yaw: 1.1 },
        { pos: new THREE.Vector3(-11.8, 0, -6.2), yaw: -2.2 },
        { pos: new THREE.Vector3(8.6, 0, 2.4), yaw: 0.4 },
      ]
    };
  }

  // ------------------------------------------------------------- materials

  private makeMaterials(): void {
    const sx = SLAB_REPEAT_X;
    const sy = SLAB_REPEAT_Y;
    this.carpetMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([46, 52, 64], 14), sx, sy) });
    this.carpetUpMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([58, 52, 48], 12), sx, sy) });
    this.wallMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([196, 192, 182], 7), 4, 2) });
    this.ceilMat = new THREE.MeshLambertMaterial({ map: makeTex(ceilingTileCanvas(), sx, sy) });
    this.cubicleMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([96, 104, 116], 10), 2, 2) });
    this.deskMat = new THREE.MeshLambertMaterial({ color: 0x8a7358 });
    this.darkMetalMat = new THREE.MeshLambertMaterial({ color: 0x3c4148 });
    this.screenMat = new THREE.MeshBasicMaterial({ map: makeTex(spreadsheetCanvas()) });
    this.paperMat = new THREE.MeshLambertMaterial({ color: 0xe9e7dd });
    this.plasticMat = new THREE.MeshLambertMaterial({ color: 0x24272c });
    this.beigeMat = new THREE.MeshLambertMaterial({ color: 0xc8c2ad }); // old office plastic
    this.accentMats = [0xb4463c, 0x2f6f9e, 0x3f8a55, 0xd8a13a, 0x7a4f8c].map(
      (c) => new THREE.MeshLambertMaterial({ color: c })
    );
    this.stickyMats = [0xe8d86a, 0xe6a8b8, 0x9fd9a8].map((c) => new THREE.MeshLambertMaterial({ color: c }));
  }

  /** Decorative box. `y` is the BASE, matching `solid`. No collider, not shootable. */
  private prop(
    parent: THREE.Object3D,
    w: number, h: number, d: number,
    x: number, y: number, z: number,
    mat: THREE.Material,
    yaw = 0
  ): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = yaw;
    parent.add(m);
    return m;
  }

  /** Decorative cylinder (mugs, cups, pen holders). `y` is the BASE. */
  private cyl(
    parent: THREE.Object3D,
    r: number, h: number,
    x: number, y: number, z: number,
    mat: THREE.Material
  ): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.88, h, 10), mat);
    m.position.set(x, y + h / 2, z);
    parent.add(m);
    return m;
  }

  private pick<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
  }

  // --------------------------------------------------------------- helpers

  /**
   * File cabinet: detailed drawer geometry for looks, plus a plain box
   * collider and a shootable shell so ballistics stay simple.
   */
  private cabinet(w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0, drawers = 4): void {
    const g = fileCabinet(w, h, d, drawers);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.group.add(g);
    const swap = Math.abs(Math.sin(yaw)) > 0.5;
    const hw = (swap ? d : w) / 2;
    const hd = (swap ? w : d) / 2;
    // Invisible shell carries the raycast hits so bullets read 'metal'
    const shell = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, h, hd * 2), this.darkMetalMat);
    shell.position.set(x, y + h / 2, z);
    shell.visible = false;
    shell.userData.surface = 'metal';
    this.group.add(shell);
    this.shootables.push(shell);
    this.occluders.push(shell);
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(x - hw, y, z - hd), new THREE.Vector3(x + hw, y + h, z + hd))
    });
  }

  /** Add a solid box: mesh + collider + shootable (+ optional vision occluder). */
  private solid(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    opts: { occlude?: boolean; surface?: string; pierce?: boolean; collide?: boolean } = {}
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.userData.surface = opts.surface ?? 'concrete';
    if (opts.pierce) mesh.userData.pierce = true;
    this.group.add(mesh);
    this.shootables.push(mesh);
    if (opts.occlude !== false) this.occluders.push(mesh);
    if (opts.collide !== false) {
      const collider: Collider = {
        box: new THREE.Box3(
          new THREE.Vector3(x - w / 2, y, z - d / 2),
          new THREE.Vector3(x + w / 2, y + h, z + d / 2)
        )
      };
      if (opts.pierce) collider.pierceable = true;
      this.colliders.push(collider);
    }
    return mesh;
  }

  /** Wall running along X (thin in Z). y = base height. */
  private wallX(x0: number, x1: number, z: number, y: number, h: number, mat?: THREE.Material): void {
    this.solid(Math.abs(x1 - x0), h, 0.22, (x0 + x1) / 2, y, z, mat ?? this.wallMat);
  }

  /** Wall running along Z (thin in X). */
  private wallZ(z0: number, z1: number, x: number, y: number, h: number, mat?: THREE.Material): void {
    this.solid(0.22, h, Math.abs(z1 - z0), x, y, (z0 + z1) / 2, this.wallMat);
    void mat;
  }

  /** Wall along X with a doorway gap [gap0, gap1]; header above the gap. */
  private wallXDoor(x0: number, x1: number, z: number, y: number, h: number, gap0: number, gap1: number): void {
    if (gap0 > x0) this.wallX(x0, gap0, z, y, h);
    if (x1 > gap1) this.wallX(gap1, x1, z, y, h);
    this.solid(gap1 - gap0, h - 2.1, 0.22, (gap0 + gap1) / 2, y + 2.1, z, this.wallMat);
  }

  private wallZDoor(z0: number, z1: number, x: number, y: number, h: number, gap0: number, gap1: number): void {
    if (gap0 > z0) this.wallZ(z0, gap0, x, y, h);
    if (z1 > gap1) this.wallZ(gap1, z1, x, y, h);
    this.solid(0.22, h - 2.1, gap1 - gap0, x, y + 2.1, (gap0 + gap1) / 2, this.wallMat);
  }

  /** Floor/ceiling slab rectangle (top surface at y + SLAB_T). */
  private slab(x0: number, x1: number, z0: number, z1: number, y: number, topMat: THREE.Material): void {
    const w = x1 - x0;
    const d = z1 - z0;
    const geo = new THREE.BoxGeometry(w, SLAB_T, d);
    normalizeSlabUVs(geo, w, d);
    const mesh = new THREE.Mesh(geo, [
      this.wallMat, this.wallMat, topMat, this.ceilMat, this.wallMat, this.wallMat
    ]);
    mesh.position.set((x0 + x1) / 2, y + SLAB_T / 2, (z0 + z1) / 2);
    mesh.userData.surface = 'concrete';
    this.group.add(mesh);
    this.shootables.push(mesh);
    this.occluders.push(mesh);
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(x0, y, z0), new THREE.Vector3(x1, y + SLAB_T, z1))
    });
  }

  /** Breakable glass pane spanning [a0,a1] along an axis at fixed cross position. */
  private glass(axis: 'x' | 'z', a0: number, a1: number, cross: number, yBase: number, h: number): void {
    const width = a1 - a0;
    const pane = new BreakableGlass(width, h, axis);
    if (axis === 'x') pane.group.position.set((a0 + a1) / 2, yBase + h / 2, cross);
    else pane.group.position.set(cross, yBase + h / 2, (a0 + a1) / 2);
    this.group.add(pane.group);
    this.shootables.push(pane.mesh);
    this.glassPanes.push(pane);
    const box =
      axis === 'x'
        ? new THREE.Box3(new THREE.Vector3(a0, yBase, cross - 0.06), new THREE.Vector3(a1, yBase + h, cross + 0.06))
        : new THREE.Box3(new THREE.Vector3(cross - 0.06, yBase, a0), new THREE.Vector3(cross + 0.06, yBase + h, a1));
    pane.colliderIndex = this.colliders.length;
    this.colliders.push({ box, glass: pane });
  }

  /** Simple railing: posts + top bar. Low collider so you can shoot over it. */
  private railing(x0: number, z0: number, x1: number, z1: number, y: number, broken = false): void {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const dir = new THREE.Vector3(x1 - x0, 0, z1 - z0).normalize();
    const posts = Math.max(2, Math.round(len / 1.2) + 1);
    for (let i = 0; i < posts; i++) {
      const t = i / (posts - 1);
      const px = x0 + (x1 - x0) * t;
      const pz = z0 + (z1 - z0) * t;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), this.darkMetalMat);
      post.position.set(px, y + 0.5, pz);
      if (broken && i === Math.floor(posts / 2)) {
        post.rotation.z = 0.9;
        post.position.y = y + 0.3;
      }
      this.group.add(post);
    }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.07), this.darkMetalMat);
    bar.position.set((x0 + x1) / 2, y + 1.0, (z0 + z1) / 2);
    bar.rotation.y = -Math.atan2(dir.z, dir.x);
    if (broken) {
      bar.rotation.z = -0.5;
      bar.position.y = y + 0.6;
    }
    this.group.add(bar);
    if (!broken) {
      // Thin blocking collider (waist height) so you don't stroll off the edge
      const pad = 0.08;
      this.colliders.push({
        box: new THREE.Box3(
          new THREE.Vector3(Math.min(x0, x1) - pad, y, Math.min(z0, z1) - pad),
          new THREE.Vector3(Math.max(x0, x1) + pad, y + 1.05, Math.max(z0, z1) + pad)
        )
      });
    }
  }

  // --------------------------------------------------------- big structure

  private buildShell(): void {
    // Single storey. The upper floor, the mezzanine and the stairwell that
    // served it are all gone, so the roof sits straight on the walls.
    this.slab(-18.4, EAST_X, -12.4, 12.4, -SLAB_T, this.carpetMat);
    this.slab(-18.4, EAST_X, -12.4, 12.4, WALL_H, this.ceilMat);

    this.wallX(-18.3, EAST_X - 0.1, -12.3, 0, WALL_H); // north
    this.wallX(-18.3, EAST_X - 0.1, 12.3, 0, WALL_H); // south
    // West wall, split round the door Ravi came in by from the call floor
    this.wallZ(-12.3, ENTRY_Z0, -18.3, 0, WALL_H);
    this.wallZ(ENTRY_Z1, 12.3, -18.3, 0, WALL_H);
    this.solid(0.22, WALL_H - 2.3, ENTRY_Z1 - ENTRY_Z0, -18.3, 2.3, (ENTRY_Z0 + ENTRY_Z1) / 2, this.wallMat, {
      collide: false
    });
    this.buildEntryDoor();
    // East wall, with the service door on to the next level
    this.wallZ(-12.3, EXIT_Z0, EAST_X - 0.1, 0, WALL_H);
    this.wallZ(EXIT_Z1, 12.3, EAST_X - 0.1, 0, WALL_H);
    this.solid(0.22, WALL_H - 2.25, EXIT_Z1 - EXIT_Z0, EAST_X - 0.1, 2.25, (EXIT_Z0 + EXIT_Z1) / 2, this.wallMat, {
      collide: false
    });
    this.buildExitDoor();
  }

  /**
   * The double doors in off the back corridors (OfficeHallwayBuilder): shut,
   * till the scene pushes them open for him, and shut again behind him.
   * Each leaf hangs on its own jamb; turn the pivots about y.
   */
  private buildEntryDoor(): void {
    const cz = (ENTRY_Z0 + ENTRY_Z1) / 2;
    const w = ENTRY_Z1 - ENTRY_Z0;
    for (const z of [ENTRY_Z0, ENTRY_Z1]) {
      this.solid(0.3, 2.3, 0.1, -18.28, 0, z, this.darkMetalMat, { surface: 'metal', collide: false });
    }
    this.solid(0.3, 0.1, w, -18.28, 2.3, cz, this.darkMetalMat, { surface: 'metal', collide: false });
    const lw = w / 2 - 0.055;
    const leaves = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(-18.2, 0.01, cz + s * (w / 2 - 0.05));
      const leaf = doorLeaf(lw, 2.26, 0x7d674c, -s);
      leaf.position.set(0, 0, -s * (lw / 2));
      pivot.add(leaf);
      this.group.add(pivot);
      leaf.traverse((c) => {
        if (!(c as THREE.Mesh).isMesh) return;
        c.userData.surface = 'wood';
        this.shootables.push(c);
        this.occluders.push(c); // (nobody sees through it, open or shut)
      });
      return pivot;
    });
    const collider: Collider = { box: new THREE.Box3(new THREE.Vector3(-18.28, 0, ENTRY_Z0), new THREE.Vector3(-18.1, 2.3, ENTRY_Z1)) };
    this.colliders.push(collider);
    this.entryDoor = { leaves, collider };
  }

  /**
   * The way out to the next level: a service door in the east wall with a
   * status panel over it. The panel is red — locked — until the last
   * intruder on the floor is down, then it turns green.
   */
  private buildExitDoor(): void {
    const cz = (EXIT_Z0 + EXIT_Z1) / 2;
    const w = EXIT_Z1 - EXIT_Z0;
    // Frame
    for (const z of [EXIT_Z0, EXIT_Z1]) {
      this.solid(0.26, 2.25, 0.08, EAST_X - 0.1, 0, z, this.darkMetalMat, { surface: 'metal', collide: false });
    }
    this.solid(0.26, 0.09, w, EAST_X - 0.1, 2.25, cz, this.darkMetalMat, { surface: 'metal', collide: false });
    // The leaf stays shut and solid — without it the doorway is a hole in
    // the east wall and the player can walk straight off the floor slab. The
    // trigger box in front of it is what actually gates the level change.
    const leaf = this.solid(0.1, 2.2, w - 0.06, (EAST_X - 0.22), 0, cz, this.deskMat, {
      surface: 'wood', occlude: false
    });
    leaf.userData.surface = 'wood';
    this.solid(0.06, 0.26, 0.06, (EAST_X - 0.3), 1.0, cz - w / 2 + 0.28, this.darkMetalMat, {
      surface: 'metal', occlude: false, collide: false
    }); // handle

    // Status panel above the door
    this.exitPanelMat = new THREE.MeshStandardMaterial({
      color: 0x2a0a0a,
      emissive: 0xff2b1c,
      emissiveIntensity: 1.6
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, w * 0.82), this.exitPanelMat);
    panel.position.set(EAST_X - 0.25, 2.62, cz);
    this.group.add(panel);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, w * 0.9), this.darkMetalMat);
    hood.position.set(EAST_X - 0.2, 2.82, cz);
    this.group.add(hood);
    this.exitPanelLight = new THREE.PointLight(0xff3b28, 4.5, 5, 1.9);
    this.exitPanelLight.position.set(EAST_X - 0.7, 2.5, cz);
    this.group.add(this.exitPanelLight);
  }

  private buildGroundFloor(): void {
    // Reception desk
    this.solid(4.6, 1.1, 0.9, 0, 0, 7, this.deskMat, { surface: 'wood' });
    this.solid(0.9, 1.1, 1.8, -2.3, 0, 7.6, this.deskMat, { surface: 'wood' });
    this.solid(0.9, 1.1, 1.8, 2.3, 0, 7.6, this.deskMat, { surface: 'wood' });
    this.screen(0.6, 0.4, 0.5, 1.35, 6.9, Math.PI);
    // "RAVI-CALL SYSTEMS" over reception, lettered both sides, hung on rods
    this.companySign(0, 2.42, 6.2);

    // Cubicle farm: pods centered x {-13.5,-9.5,-5.5,-1.5}, banks at z -1.9 / 2.1
    for (const cx of [-13.5, -9.5, -5.5, -1.5]) {
      this.cubiclePod(cx, -1.9, 0); // facing north
      this.cubiclePod(cx, 2.1, Math.PI); // facing south
    }

    // Back office (z -12..-3, x -9..12): copier, file cabinets, desks
    this.solid(1.5, 1.15, 0.8, 6.5, 0, -11.4, this.darkMetalMat, { surface: 'metal' }); // copier
    this.cabinet(0.6, 1.5, 2.4, -5.0, 0, -11.85, Math.PI / 2); // bank on the north wall, drawers south
    this.cabinet(0.6, 1.3, 1.6, -8.9, 0, -8.4, Math.PI, 3); // short bank, drawers east
    this.deskCluster(-1.5, -10.5, 0);
    this.deskCluster(2.5, -6.2, Math.PI / 2);
    this.solid(0.5, 1.1, 0.5, 11.2, 0, -10.5, this.darkMetalMat, { surface: 'metal', occlude: false }); // water cooler

  }

  /** A 3m-wide cubicle pod: U-shaped fabric panels + desk + monitor + chair. */
  private cubiclePod(cx: number, cz: number, facing: number): void {
    const s = Math.sign(Math.cos(facing)) || 1; // +1 opening north, -1 opening south
    const panelH = 1.5;
    // Back panel
    this.solid(3.0, panelH, 0.08, cx, 0, cz + 0.9 * s, this.cubicleMat, { surface: 'cubicle', pierce: true });
    // Side panels
    this.solid(0.08, panelH, 1.8, cx - 1.5, 0, cz, this.cubicleMat, { surface: 'cubicle', pierce: true });
    this.solid(0.08, panelH, 1.8, cx + 1.5, 0, cz, this.cubicleMat, { surface: 'cubicle', pierce: true });
    // Desk slab along the back
    const deskZ = cz + 0.55 * s;
    this.solid(2.7, 0.72, 0.6, cx, 0, deskZ, this.deskMat, { surface: 'wood', occlude: false });
    // Monitor, offset along the desk — the workstation is built around it.
    // The occupant sits 0.85 back from it along -s, so the panel has to turn
    // through 180 to look at them; at `facing` it showed them its back.
    const seatX = cx + (Math.random() - 0.5) * 1.4;
    this.screen(0.55, 0.35, seatX, 0.95, cz + 0.6 * s, facing + Math.PI);
    // Office chair — the same task chair the intro uses
    const chair = officeChair();
    chair.position.set(cx + (Math.random() - 0.5) * 0.8, 0, cz - 0.25 * s);
    // Back towards the desk, turned a little as if pushed away in a hurry
    chair.rotation.y = (s > 0 ? Math.PI : 0) + (Math.random() - 0.5) * 0.9;
    this.group.add(chair);

    // Clutter, built in desk-local space then turned to face the same way
    const clutter = this.deskClutter(1.35, seatX - cx);
    clutter.position.set(cx, 0, deskZ);
    clutter.rotation.y = s > 0 ? 0 : Math.PI;
    this.group.add(clutter);

    this.panelClutter(cx, 0, cz + 0.85 * s, s);
  }

  /**
   * The usual workstation debris — tower, keyboard and mouse, paper, a mug,
   * phone, pen cup, letter tray — returned in DESK-LOCAL space: origin at the
   * desk centre on the floor, +X along the desk, +Z towards the back of it.
   * Purely decorative: no colliders and not shootable, so bullets still fly
   * over desks exactly as before.
   */
  private deskClutter(halfW: number, seatOffX: number): THREE.Group {
    const g = new THREE.Group();
    const top = 0.72; // desk surface
    const near = -0.16; // towards the chair
    const far = 0.18; // towards the back
    // Keep props on the desk even when the seat sits near an end
    const sx = THREE.MathUtils.clamp(seatOffX, -halfW + 0.45, halfW - 0.45);
    const jitter = (a: number): number => (Math.random() - 0.5) * a;
    const awayFromSeat = sx > 0 ? -1 : 1;

    // Keyboard + mouse in front of the monitor
    this.prop(g, 0.44, 0.022, 0.15, sx, top, near, this.plasticMat, jitter(0.25));
    this.prop(g, 0.062, 0.028, 0.095, sx + 0.34, top, near + 0.02, this.plasticMat, jitter(0.5));
    // Tower on the floor, tucked under the far end of the desk
    this.prop(g, 0.2, 0.44, 0.46, awayFromSeat * (halfW - 0.35), 0, 0.05, this.beigeMat);

    // Loose sheets, plus a stack of printouts
    for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) {
      const px = sx + (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * Math.max(0.1, halfW - 0.6));
      this.prop(g, 0.21, 0.004, 0.28, THREE.MathUtils.clamp(px, -halfW + 0.15, halfW - 0.15), top, jitter(0.3), this.paperMat, jitter(1.4));
    }
    if (Math.random() < 0.75) {
      this.prop(g, 0.22, 0.045, 0.29, awayFromSeat * (0.55 + Math.random() * 0.4), top, far, this.paperMat, jitter(0.5));
    }

    // Mug, pen cup, desk phone, letter tray — each desk gets its own mix
    if (Math.random() < 0.8) {
      this.cyl(g, 0.042, 0.1, sx - 0.36 + jitter(0.1), top, near + jitter(0.08), this.pick(this.accentMats));
    }
    if (Math.random() < 0.6) {
      const px = THREE.MathUtils.clamp(sx + 0.5, -halfW + 0.1, halfW - 0.1);
      this.cyl(g, 0.038, 0.1, px, top, far, this.plasticMat);
      for (let i = 0; i < 3; i++) {
        this.prop(g, 0.008, 0.14, 0.008, px + jitter(0.04), top + 0.04, far + jitter(0.04), this.pick(this.accentMats));
      }
    }
    if (Math.random() < 0.65) {
      const px = awayFromSeat * (0.7 + Math.random() * 0.3);
      this.prop(g, 0.17, 0.05, 0.21, px, top, far, this.beigeMat);
      this.prop(g, 0.16, 0.045, 0.06, px, top + 0.05, far - 0.06, this.beigeMat); // handset
    }
    // Stacking letter tray: base shelf, a wad of paper, upper shelf
    if (Math.random() < 0.5) {
      const px = awayFromSeat * (halfW - 0.2);
      this.prop(g, 0.3, 0.012, 0.24, px, top, far, this.plasticMat);
      this.prop(g, 0.27, 0.05, 0.21, px, top + 0.012, far, this.paperMat);
      this.prop(g, 0.3, 0.012, 0.24, px, top + 0.062, far, this.plasticMat);
    }
    return g;
  }

  /** Sticky notes and a pinned memo on the fabric back panel of a cubicle. */
  private panelClutter(cx: number, baseY: number, faceZ: number, s: number): void {
    const yaw = s > 0 ? Math.PI : 0; // face the inside of the pod
    const count = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
      const note = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.09), this.pick(this.stickyMats));
      note.position.set(cx + (Math.random() - 0.5) * 2.4, baseY + 1.0 + Math.random() * 0.34, faceZ);
      note.rotation.set(0, yaw, (Math.random() - 0.5) * 0.3);
      this.group.add(note);
    }
    if (Math.random() < 0.7) {
      const memo = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.29), this.paperMat);
      memo.position.set(cx + (Math.random() - 0.5) * 2.0, baseY + 1.16, faceZ);
      memo.rotation.set(0, yaw, (Math.random() - 0.5) * 0.14);
      this.group.add(memo);
    }
  }

  /**
   * Freestanding desk in the back office. These were a bare slab with a
   * monitor stood on it; they now get a worktop with an edge band, a modesty
   * panel, a drawer pedestal, legs, a chair, a bin and paperwork, so they
   * read as somewhere somebody actually worked.
   *
   * The occupant sits on the desk's local +Z side, so `rot` points at
   * whichever way the worker faces away from — 0 seats them to the south.
   */
  private deskCluster(cx: number, cz: number, rot: number): void {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    g.rotation.y = rot;
    this.group.add(g);

    const W = 2.4;
    const D = 1.1;
    const TOP = 0.72;
    // Worktop with a slight overhang, on a darker edge band
    const desk = new THREE.Mesh(new THREE.BoxGeometry(W, 0.05, D), this.deskMat);
    desk.position.y = TOP - 0.025;
    desk.userData.surface = 'wood';
    g.add(desk);
    this.shootables.push(desk);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W + 0.03, 0.022, D + 0.03), this.darkMetalMat);
    lip.position.y = TOP - 0.055;
    g.add(lip);
    // Modesty panel across the back, set in from the edge
    const panel = new THREE.Mesh(new THREE.BoxGeometry(W - 0.2, 0.42, 0.03), this.deskMat);
    panel.position.set(0, 0.4, -D / 2 + 0.13);
    panel.userData.surface = 'wood';
    g.add(panel);
    this.shootables.push(panel);
    // Drawer pedestal under the far end: three fronts with chrome pulls
    const pedX = W / 2 - 0.36;
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.58, TOP - 0.09, D - 0.16), this.deskMat);
    ped.position.set(pedX, (TOP - 0.09) / 2 + 0.04, 0);
    ped.userData.surface = 'wood';
    g.add(ped);
    this.shootables.push(ped);
    for (let i = 0; i < 3; i++) {
      const dy = 0.13 + i * 0.185;
      const front = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.02), this.plasticMat);
      front.position.set(pedX, dy, (D - 0.16) / 2 + 0.015);
      g.add(front);
      const pull = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.02, 0.022), this.darkMetalMat);
      pull.position.set(pedX, dy + 0.048, (D - 0.16) / 2 + 0.032);
      g.add(pull);
    }
    // Legs on the open end
    for (const lz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, TOP - 0.06, 0.06), this.darkMetalMat);
      leg.position.set(-W / 2 + 0.1, (TOP - 0.06) / 2, lz * (D / 2 - 0.13));
      g.add(leg);
    }

    // World-space collider (rot is 0 or 90°, so swap extents)
    const swap = Math.abs(Math.sin(rot)) > 0.5;
    const w = swap ? D : W;
    const d = swap ? W : D;
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(cx - w / 2, 0, cz - d / 2), new THREE.Vector3(cx + w / 2, 0.72, cz + d / 2))
    });

    // Monitor off-centre, clear of the drawer pedestal. `screen` takes world
    // coordinates, so the desk-local offset has to be rotated out by hand.
    const seatX = -W / 2 + 0.78;
    const monZ = -0.16;
    const sr = Math.sin(rot);
    const cr = Math.cos(rot);
    this.screen(
      0.55, 0.35,
      cx + seatX * cr + monZ * sr, 0.95, cz - seatX * sr + monZ * cr,
      rot
    );
    g.add(this.deskClutter(1.2, seatX));

    // Task chair pulled out from the working side, and a bin beside it
    const chair = officeChair();
    chair.position.set(seatX + 0.08, 0, D / 2 + 0.4);
    chair.rotation.y = Math.PI + (Math.random() - 0.5) * 0.7;
    g.add(chair);
    const bin = trashCan();
    bin.position.set(-W / 2 + 0.2, 0, D / 2 + 0.28);
    g.add(bin);
    // Paperwork stacked on the far end, and a plant in the corner
    const stack = paperStack(9, 0.05);
    stack.position.set(W / 2 - 0.44, TOP, -0.14);
    stack.rotation.y = (Math.random() - 0.5) * 0.5;
    g.add(stack);
    const pot = flowerPot('bushy');
    pot.position.set(W / 2 - 0.3, TOP, 0.3);
    g.add(pot);
  }

  /**
   * A monitor: solid bezel shell, glowing face inset in the front, neck and
   * base. Built as a group so it reads correctly from every angle — it used
   * to be a bare single-sided plane that vanished when seen edge-on.
   * `y` is the centre of the panel; the base lands 0.055 below it.
   */
  private screen(w: number, h: number, x: number, y: number, z: number, yaw: number): void {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.group.add(g);

    // Shell — slightly larger than the picture, giving the bezel
    const shell = new THREE.Mesh(new THREE.BoxGeometry(w + 0.045, h + 0.045, 0.042), this.plasticMat);
    shell.position.z = -0.022;
    g.add(shell);
    // Glowing face, just proud of the shell front so it never z-fights
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), this.screenMat);
    face.position.z = 0.0015;
    g.add(face);

    const bottom = -h / 2;
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 0.05), this.darkMetalMat);
    neck.position.set(0, bottom - 0.0225, -0.02);
    g.add(neck);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.014, 0.13), this.darkMetalMat);
    base.position.set(0, bottom - 0.048, -0.02);
    g.add(base);
  }

  /**
   * Underside of whatever is overhead at a ground-floor point: normally the
   * upper-floor slab, but the roof where that slab is cut away (the
   * mezzanine void over the cubicle farm, and the stairwell void).
   */
  private groundCeilingY(_x: number, _z: number): number {
    return WALL_H; // single storey: the roof is the only thing overhead
  }

  /**
   * Mounting hardware so a fixture is attached to something: a short canopy
   * where the ceiling is right above, or a pair of drop rods where the
   * fixture hangs in open air below the roof.
   */
  private mountFixture(x: number, z: number, top: number, ceilY: number): void {
    const drop = ceilY - top;
    if (drop <= 0.01) return; // already flush against the tile

    if (drop < 0.3) {
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.42, drop, 0.16), this.darkMetalMat);
      canopy.position.set(x, top + drop / 2, z);
      this.group.add(canopy);
      return;
    }
    // Suspended pendant: a rod at each end, capped with a ceiling canopy
    for (const off of [-0.45, 0.45]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, drop, 6), this.darkMetalMat);
      rod.position.set(x + off, top + drop / 2, z);
      this.group.add(rod);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 8), this.darkMetalMat);
      cap.position.set(x + off, ceilY - 0.025, z);
      this.group.add(cap);
    }
  }

  /**
   * Vending machines: the bank along the west strip plus one in the back
   * office. Each gets a box collider — they're solid cover.
   */
  /**
   * Framed art and potted plants. The walls were bare boxes and the floor
   * had nothing living on it. Pictures sit just proud of the plaster (the
   * frame is 0.05 deep, so 0.03 clear of the inner face is enough), and the
   * plants get a collider only where one would actually be in the way.
   *
   * Wall art faces +Z at yaw 0, so: 0 on the north wall, PI on the south,
   * PI/2 on the west and -PI/2 on the east all point into the room.
   */
  private buildDecor(): void {
    const NORTH = -12.16;
    const SOUTH = 12.16;
    const WEST = -18.16;
    const EAST = EAST_X - 0.24;

    const hang = (k: Parameters<typeof wallArt>[0], x: number, y: number, z: number, yaw: number): void => {
      const a = wallArt(k);
      a.position.set(x, y, z);
      a.rotation.y = yaw;
      this.group.add(a);
      this.shootables.push(a.children[0] as THREE.Mesh);
    };

    // Reception: the house and the car, the two things the floor is sold on
    hang('house', -5.6, 1.95, SOUTH, Math.PI);
    hang('newcar', 5.4, 2.0, SOUTH, Math.PI);
    hang('together', 8.8, 1.95, SOUTH, Math.PI); // lobby, east end
    // Down the west strip
    hang('house', WEST, 1.95, 3.4, Math.PI / 2);
    hang('dial', WEST, 2.0, -3.2, Math.PI / 2);
    hang('newcar', WEST, 2.0, -8.6, Math.PI / 2);
    // Back office
    hang('coast', -2.6, 1.95, NORTH, 0);
    hang('newcar', 2.4, 2.0, NORTH, 0);
    hang('dunes', -9.6, 1.95, NORTH, 0);
    // East wall, either side of the service door
    hang('peaks', EAST, 1.95, -4.2, -Math.PI / 2);
    hang('house', EAST, 1.95, 6.4, -Math.PI / 2);

    // Plants. Tall ones stand on the floor and are worth walking round;
    // the small ones sit on counters and ledges.
    const potAt = (kind: 'tall' | 'bushy' | 'dying', x: number, y: number, z: number, solid = false): void => {
      const pot = flowerPot(kind);
      pot.position.set(x, y, z);
      pot.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(pot);
      if (!solid) return;
      const r = kind === 'tall' ? 0.22 : 0.18;
      this.colliders.push({
        box: new THREE.Box3(new THREE.Vector3(x - r, y, z - r), new THREE.Vector3(x + r, y + 1.1, z + r))
      });
    };
    // Reception, where a visitor would see them, and the two lobby corners
    potAt('tall', 3.2, 0, 6.2, true);
    potAt('tall', -3.2, 0, 6.2, true);
    potAt('tall', 10.6, 0, 10.6, true);
    potAt('bushy', 2.1, 1.1, 7.2); // on the reception counter
    // One at the far end of the west strip, and one nobody has watered
    potAt('tall', -17.4, 0, 1.2, true);
    potAt('dying', -16.2, 0, -7.4, true);
  }

  private buildVendingMachines(): void {
    const place = (x: number, y: number, z: number, yaw: number): void => {
      const m = vendingMachine();
      m.position.set(x, y, z);
      m.rotation.y = yaw;
      this.group.add(m);
      // The product window is real glass — shoot it and it goes
      breakableVendingGlass(m, x, z, yaw, this.parts());
      // Footprint is 1.0 x 0.78 before rotation; swap for the quarter turns
      const swap = Math.abs(Math.sin(yaw)) > 0.5;
      const hw = (swap ? 0.78 : 1.0) / 2;
      const hd = (swap ? 1.0 : 0.78) / 2;
      this.colliders.push({
        box: new THREE.Box3(
          new THREE.Vector3(x - hw, y, z - hd),
          new THREE.Vector3(x + hw, y + 1.95, z + hd)
        )
      });
    };
    // West strip, backs to the outside wall, serving east into the room
    place(-17.7, 0, -6.6, -Math.PI / 2);
    place(-17.7, 0, -5.5, -Math.PI / 2);
    // Back office, by the copier, serving south
    place(8.0, 0, -11.7, Math.PI);
  }

  /**
   * The raid has already been through here: paperwork off the desks, chairs
   * knocked over, bins spilled. Purely visual — none of it collides, so it
   * never snags the player mid-fight.
   */
  private buildDebris(): void {
    const paperAt = (x: number, y: number, z: number, n: number, r: number): void => {
      const p = scatteredPaper(n, r);
      p.position.set(x, y, z);
      this.group.add(p);
    };
    // Cubicle aisle, back office and lobby
    paperAt(-11.5, 0, 0.1, 7, 1.2);
    paperAt(-3.5, 0, 0.1, 5, 0.9);
    paperAt(-1.5, 0, -9.5, 8, 1.4);
    paperAt(4.5, 0, -7.0, 6, 1.1);
    paperAt(-0.5, 0, 6.5, 5, 1.0);
    paperAt(-13, 0, -8.0, 4, 0.8);
    paperAt(9.5, 0, -2.0, 5, 1.0);

    // Chairs shoved back or tipped over as people ran
    const chairAt = (x: number, y: number, z: number, yaw: number, tipped: boolean): void => {
      const c = officeChair();
      c.position.set(x, y, z);
      c.rotation.y = yaw;
      if (tipped) {
        c.rotation.z = Math.PI / 2 + (Math.random() - 0.5) * 0.3;
        c.position.y = y + 0.28;
      }
      this.group.add(c);
    };
    chairAt(-9.5, 0, 0.4, 1.2, true);
    chairAt(-5.5, 0, 0.6, 2.6, false);
    chairAt(-13.5, 0, -0.4, 0.4, true);
    chairAt(1.1, 0, -4.4, 1.9, false); // was overlapping the desk at (2.5,-6.2)
    chairAt(-2.0, 0, -9.8, 0.8, true);


    // Bins over on their sides, and a couple of dropped cans
    for (const [x, y, z] of [[-7.8, 0, 1.0], [3.6, 0, -9.6], [-16.0, 0, 4.2]] as const) {
      const b = trashCan();
      b.position.set(x, y + 0.16, z);
      b.rotation.z = Math.PI / 2;
      b.rotation.y = Math.random() * Math.PI;
      this.group.add(b);
    }
    // DEADBULL everywhere — this is a room full of people on a night shift.
    // Tipped over on the floor...
    for (const [x, y, z] of [
      [-10.4, 0, 0.6], [1.2, 0, -8.4], [-6.6, 0, 1.2], [-14.6, 0, 0.4],
      [3.4, 0, 6.8], [-2.2, 0, -6.4], [10.2, 0, -1.6], [-16.2, 0, -9.4],
    ] as const) {
      const can = sodaCan();
      can.position.set(x, y + 0.05, z);
      can.rotation.z = Math.PI / 2;
      can.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(can);
    }
    // ...and standing on desks and counters
    for (const [x, y, z] of [
      [-13.1, 0.72, -1.35], [-9.1, 0.72, -1.35], [-5.1, 0.72, 1.55], [-1.1, 0.72, -1.35],
      [0.9, 1.1, 7.05], [-2.1, 0.72, -10.3], [2.9, 0.72, -6.5], [-5.0, 1.5, -11.85],
    ] as const) {
      const can = sodaCan();
      can.position.set(x, y, z);
      this.group.add(can);
    }

    // Reading matter, dropped where people left it
    const bookAt = (kind: 'persuade' | 'scamming' | 'comic', x: number, y: number, z: number): void => {
      const b = book(kind);
      b.position.set(x, y, z);
      b.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(b);
    };
    bookAt('persuade', -12.2, 0, 0.9); // the training manuals, on the aisle floor
    bookAt('scamming', -4.8, 0, -0.7);
    bookAt('persuade', 2.6, 0, -9.2);
    bookAt('comic', -8.2, 0, 1.1);
    bookAt('comic', -15.4, 0, 4.6);

    // Coffee gone over as people ran
    for (const [x, y, z] of [
      [-9.2, 0, -0.4], [1.8, 0, 6.2],
    ] as const) {
      const c = spilledCoffee();
      c.position.set(x, y, z);
      c.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(c);
    }

    // PRINTED CHIPS, on desks and spilled out of the machines
    const chipsAt = (x: number, y: number, z: number, tipped = false): void => {
      const b = chipsBox();
      b.position.set(x, y, z);
      b.rotation.y = Math.random() * Math.PI * 2;
      if (tipped) {
        b.rotation.z = Math.PI / 2;
        b.position.y = y + 0.085;
      }
      this.group.add(b);
    };
    chipsAt(7.1, 0, -11.2, true); // by the back-office machine
    chipsAt(-0.3, 0, 7.05); // reception desk
    chipsAt(-3.6, 0, 0.9, true); // cubicle aisle
  }

  private buildLighting(): void {
    const g = this.group;
    // Warmer and a touch lifted, to match the intro. The old mix left the
    // floor between fixtures reading as flat cold grey.
    g.add(new THREE.AmbientLight(0x4a4436, 0.95));
    g.add(new THREE.HemisphereLight(0xa39a86, 0x2a2620, 0.6));

    const addLight = (x: number, y: number, z: number, intensity = 9, dist = 11, color = 0xfff2dc) => {
      const l = new THREE.PointLight(color, intensity, dist, 1.6);
      l.position.set(x, y, z);
      g.add(l);
      const fix = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.07, 0.28),
        new THREE.MeshStandardMaterial({ color: 0x999999, emissive: 0xfff6e0, emissiveIntensity: 1.4 })
      );
      fix.position.set(x, y + 0.12, z);
      g.add(fix);
      this.mountFixture(x, z, y + 0.155, this.groundCeilingY(x, z)); // fixture box: centered y+0.12, 0.07 tall
    };

    // Ground floor (ceiling ~2.95)
    addLight(0, 2.8, 8.5); // reception
    addLight(-7.5, 2.8, 0.1); // cubicles W
    addLight(-1.5, 2.8, 0.1); // cubicles E
    addLight(0, 2.8, -8, 8); // back office
    addLight(-16.5, 2.8, 3, 6); // west strip
    // Fill for the stretches that had nothing overhead: the east half of the
    // lobby, the run down to the stairwell door, the south-west corner of the
    // cubicle farm and the east end of the back office.
    addLight(8.5, 2.8, 8.0, 7); // lobby east
    addLight(9.5, 2.8, 2.0, 6, 10); // east corridor north
    addLight(-11.5, 2.8, 6.5, 7); // lobby south-west
    addLight(-17.0, 2.8, 8.5, 5, 9); // west corner
    addLight(7.0, 2.8, -9.5, 7); // back office east
    addLight(-6.0, 2.8, -4.5, 6, 10); // between the farm and the back office
    addLight(-17.5, 2.8, -1.5, 5, 9); // west strip south
    // North-west quarter — the old breakroom took its only fixture with it
    addLight(-15.5, 2.8, -9.0, 8, 13);
    addLight(-11.0, 2.8, -10.6, 7, 12);
    addLight(-15.8, 2.8, -5.0, 6, 10); // west strip, mid
    addLight(-13.5, 2.8, 10.8, 6, 11); // lobby, south-west corner
    addLight(5.0, 2.8, 1.5, 6, 10); // between the farm and the east corridor
    addLight(6.5, 2.8, 10.8, 6, 11); // lobby, south-east corner

    // Ground east corridor — flickering (dark hallway)
    this.addFlickering(9.5, 2.8, -3, 8, 10);

  }

  /** Flickering tube plus the hardware holding it to the ceiling. */
  private addFlickering(x: number, y: number, z: number, intensity: number, dist: number): void {
    this.flickering.push(new FlickeringLight(this.group, new THREE.Vector3(x, y, z), intensity, dist));
    this.mountFixture(x, z, y + 0.115, this.groundCeilingY(x, z)); // fixture box: centered y+0.08, 0.07 tall
  }

  // -------------------------------------------------------------- lounges

  /** The company name in the house style: navy, white capitals, an orange underline and the strapline. */
  private companySign(x: number, y: number, z: number): void {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 144;
    const g = c.getContext('2d')!;
    g.fillStyle = '#16213a';
    g.fillRect(0, 0, 1024, 144);
    g.fillStyle = '#e8a33a';
    g.beginPath();
    g.arc(86, 66, 38, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#16213a';
    g.font = 'bold 50px Arial';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('R', 86, 68);
    g.fillStyle = '#f2f4f6';
    g.textAlign = 'left';
    g.font = 'bold 66px Arial';
    g.fillText('RAVI-CALL SYSTEMS', 150, 62);
    g.fillStyle = '#9fb0c8';
    g.font = 'italic 26px Georgia, serif';
    g.fillText("We'll call you.", 154, 116);
    g.fillStyle = '#e8a33a';
    g.fillRect(0, 136, 1024, 8);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const face = new THREE.MeshLambertMaterial({ map: tex, emissive: 0x111822 });
    const W = 5;
    const H = 0.7;
    const board = new THREE.Mesh(new THREE.BoxGeometry(W, H, 0.12), new THREE.MeshLambertMaterial({ color: 0x16213a }));
    board.position.set(x, y + H / 2, z);
    this.group.add(board);
    for (const sd of [1, -1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.99, H * 0.97), face);
      f.position.set(x, y + H / 2, z + sd * 0.061);
      if (sd < 0) f.rotation.y = Math.PI;
      this.group.add(f);
    }
    for (const dx of [-2.0, 2.0]) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, WALL_H - (y + H), 6), this.darkMetalMat);
      rod.position.set(x + dx, (WALL_H + y + H) / 2, z);
      this.group.add(rod);
    }
  }

  /** A sofa along X, seat facing +Z at yaw 0. Quarter turns only (for the collider). */
  private sofa(x: number, z: number, yaw: number, len: number, color: number): void {
    const fabric = new THREE.MeshLambertMaterial({ color });
    const dark = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).multiplyScalar(0.72) });
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    this.group.add(g);
    const add = (w: number, h: number, d: number, px: number, py: number, pz: number, m: THREE.Material): void => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(px, py + h / 2, pz);
      b.userData.surface = 'wood';
      g.add(b);
    };
    add(len, 0.3, 0.82, 0, 0.08, 0, dark); // base
    add(len - 0.36, 0.5, 0.2, 0, 0.38, -0.31, fabric); // back
    for (const sx of [-1, 1]) add(0.18, 0.56, 0.82, sx * (len / 2 - 0.09), 0.08, 0, dark); // arms
    const n = Math.max(2, Math.round((len - 0.36) / 0.62));
    const cw = (len - 0.36) / n;
    for (let i = 0; i < n; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(cw - 0.03, 0.13, 0.6), fabric);
      c.position.set(-len / 2 + 0.18 + cw * (i + 0.5), 0.445, 0.08);
      c.rotation.x = -0.03;
      g.add(c);
    }
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.06), this.darkMetalMat);
        f.position.set(sx * (len / 2 - 0.1), 0.04, sz * 0.33);
        g.add(f);
      }
    const swap = Math.abs(Math.sin(yaw)) > 0.5;
    const hw = (swap ? 0.82 : len) / 2;
    const hd = (swap ? len : 0.82) / 2;
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(x - hw, 0, z - hd), new THREE.Vector3(x + hw, 0.64, z + hd)) });
  }

  /** A rug on the carpet, a border round it. */
  private rug(x: number, z: number, w: number, d: number, field: string, border: string): void {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = Math.round((256 * d) / w);
    const g = c.getContext('2d')!;
    g.fillStyle = border;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = field;
    g.fillRect(14, 14, c.width - 28, c.height - 28);
    g.strokeStyle = border;
    g.lineWidth = 3;
    g.strokeRect(26, 26, c.width - 52, c.height - 52);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
      g.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.006, z);
    this.group.add(m);
  }

  /**
   * The east half of the floor and the lobby were carpet and nothing else.
   * A break-out corner off the cubicle exit, a waiting area by the doors, a
   * coffee point and a bank of files on the east wall, the company's mat
   * inside the doors, the league table on the south wall where the glass
   * entrance used to be. All of it clear of the patrol routes (the links between
   * waypoints), the spawns and the exit trigger.
   */
  private buildLounges(): void {
    // Break-out corner, between the cubicle exit and the lobby
    this.rug(5.0, 4.3, 4.2, 3.0, '#5a3f36', '#2c2422');
    this.sofa(5.0, 5.55, Math.PI, 2.4, 0x3f5f78);
    this.sofa(3.3, 4.2, Math.PI / 2, 1.8, 0x3f5f78);
    const ct = coffeeTable();
    ct.position.set(5.0, 0, 4.2);
    this.group.add(ct);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(4.45, 0, 3.87), new THREE.Vector3(5.55, 0.44, 4.53)) });
    const mags = paperStack(4, 0.03);
    mags.position.set(4.8, 0.43, 4.1);
    mags.rotation.y = 0.4;
    this.group.add(mags);
    const mug = sodaCan();
    mug.position.set(5.3, 0.43, 4.35);
    this.group.add(mug);
    const fern = flowerPot('tall');
    fern.position.set(6.7, 0, 5.6);
    this.group.add(fern);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(6.48, 0, 5.38), new THREE.Vector3(6.92, 1.1, 5.82)) });

    // Waiting area on the south wall, west of the doors
    this.rug(-9.0, 10.6, 5.0, 2.6, '#3b4a5e', '#1f2733');
    this.sofa(-10.2, 11.7, 0, 2.2, 0x6a4a3a);
    this.sofa(-7.6, 11.7, 0, 2.2, 0x6a4a3a);
    const wt = coffeeTable();
    wt.position.set(-8.9, 0, 10.55);
    this.group.add(wt);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-9.45, 0, 10.22), new THREE.Vector3(-8.35, 0.44, 10.88)) });
    const brochure = paperStack(6, 0.03);
    brochure.position.set(-9.1, 0.43, 10.5);
    this.group.add(brochure);
    const bk = book('persuade');
    bk.position.set(-8.6, 0.43, 10.6);
    bk.rotation.y = 1.1;
    this.group.add(bk);

    // The mat inside the doors off the hallways
    {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = '#20242a';
      g.fillRect(0, 0, 256, 128);
      g.strokeStyle = '#3a4048';
      g.lineWidth = 4;
      g.strokeRect(8, 8, 240, 112);
      g.fillStyle = '#e8a33a';
      g.font = 'bold 30px Arial';
      g.textAlign = 'center';
      g.fillText('RAVI-CALL', 128, 62);
      g.fillStyle = '#9aa2ab';
      g.font = '16px Arial';
      g.fillText('PLEASE WIPE YOUR FEET', 128, 92);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 8;
      const mat = new THREE.Mesh(
        new THREE.PlaneGeometry(1.8, 0.9),
        new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
      );
      mat.rotation.x = -Math.PI / 2;
      mat.rotation.z = -Math.PI / 2; // reads as he comes in
      mat.position.set(-17.25, 0.006, 0.1);
      this.group.add(mat);
    }

    // South wall: a sofa for whoever's waiting to be told off, and the reason why over it
    this.sofa(0, 11.72, Math.PI, 2.6, 0x6a4038);
    {
      const c = document.createElement('canvas');
      c.width = 768;
      c.height = 384;
      const g = c.getContext('2d')!;
      g.fillStyle = '#f4f3ee';
      g.fillRect(0, 0, 768, 384);
      g.fillStyle = '#16304e';
      g.fillRect(0, 0, 768, 62);
      g.fillStyle = '#fff';
      g.font = 'bold 34px Arial';
      g.fillText('CALL FLOOR 2 — THIS WEEK', 24, 43);
      const rows: [string, number, string][] = [['RAVI', 212, '#2f8a4a'], ['PRIYA', 131, '#2f6f9e'], ['SANJAY', 118, '#2f6f9e'], ['DEV', 84, '#d8a13a'], ['FARAH', 79, '#d8a13a'], ['ANIL', 12, '#b4463c']];
      rows.forEach(([n, v, col], i) => {
        const y = 106 + i * 44;
        g.fillStyle = '#23262c';
        g.font = 'bold 24px Arial';
        g.fillText(n, 24, y);
        g.fillStyle = '#d9d7cf';
        g.fillRect(150, y - 22, 500, 26);
        g.fillStyle = col;
        g.fillRect(150, y - 22, (500 * v) / 220, 26);
        g.fillStyle = '#23262c';
        g.fillText(`${v}%`, 670, y);
      });
      g.strokeStyle = '#c62828';
      g.lineWidth = 5;
      g.beginPath();
      g.ellipse(80, 318, 74, 24, -0.05, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#c62828';
      g.font = 'italic bold 22px Arial';
      g.fillText('see me  — Mgmt', 330, 366);
      const board = wallBoard(c, 2.4, 1.2);
      board.position.set(0, 1.75, 12.18);
      board.rotation.y = Math.PI;
      this.group.add(board);
    }

    // Coffee point on the east wall, north of the lobby picture
    const counterX = EAST_X - 0.1 - 0.11 - 0.32;
    this.solid(0.64, 0.9, 2.0, counterX, 0, 4.4, this.deskMat, { surface: 'wood', occlude: false });
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 2.06), this.darkMetalMat);
    top.position.set(counterX, 0.92, 4.4);
    this.group.add(top);
    const machine = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.36), this.plasticMat);
    body.position.y = 0.25;
    machine.add(body);
    const spout = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.1), this.darkMetalMat);
    spout.position.set(-0.2, 0.32, 0);
    machine.add(spout);
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.03, 0.08), new THREE.MeshBasicMaterial({ color: 0x3aff7a }));
    led.position.set(-0.205, 0.42, 0.08);
    machine.add(led);
    machine.position.set(counterX, 0.94, 3.8);
    this.group.add(machine);
    for (const [mz, col] of [[4.5, 0x2f6f9e], [4.7, 0xb4463c], [4.9, 0xe8e6de]] as const) {
      const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.1, 12), new THREE.MeshLambertMaterial({ color: col }));
      mug.position.set(counterX - 0.1, 0.99, mz);
      this.group.add(mug);
    }
    const cb = chipsBox();
    cb.position.set(counterX, 0.94, 5.15);
    this.group.add(cb);
    const bin = trashCan();
    bin.position.set(counterX, 0, 5.75);
    this.group.add(bin);

    // A bank of files on the east wall of the back office
    this.cabinet(0.6, 1.3, 2.4, EAST_X - 0.1 - 0.11 - 0.3, 0, -7.4, 0, 3);
  }

  /**
   * Fold every fixed prop into one mesh per look (see mergeStatic). Walls and
   * anything that blocks sight stay as they are (the occluders), and so does
   * whatever the scene changes: the glass, the exit panel, the failing tube.
   */
  private foldDressing(): void {
    const live = new Set<THREE.Object3D>();
    for (const p of this.glassPanes) live.add(p.group);
    for (const f of this.flickering) live.add(f.fixture);
    const occ = new Set(this.occluders);
    const roots: THREE.Object3D[] = [];
    for (const c of [...this.group.children]) {
      if (live.has(c)) continue;
      let skip = false;
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (occ.has(o) || (o as THREE.Light).isLight || (o as THREE.Sprite).isSprite || !o.visible || m.material === this.exitPanelMat) skip = true;
      });
      if (!skip) roots.push(c);
    }
    this.shootables = mergeStatic(this.group, roots, this.shootables);
  }

  // ------------------------------------------------------------- waypoints

  private makeStaffSpots(): StaffSpot[] {
    const at = (kind: StaffSpot['kind'], x: number, z: number, yaw: number): StaffSpot => ({ kind, pos: new THREE.Vector3(x, 0, z), yaw });
    const out: StaffSpot[] = [];
    // In the corner of each booth, back against its side panel, looking at the way in
    for (const [i, cx] of [-13.5, -9.5, -5.5, -1.5].entries()) {
      for (const s of [1, -1]) {
        const side = i % 2 === (s > 0 ? 0 : 1) ? 1 : -1;
        out.push(at('cover', cx + 1.12 * side, (s > 0 ? -1.9 : 2.1) - 0.34 * s, side > 0 ? Math.PI / 2 : -Math.PI / 2));
      }
    }
    out.push(at('cover', -1.3, 7.95, 0), at('cover', 1.3, 7.95, 0)); // under reception
    out.push(at('cover', 7.75, -11.2, Math.PI / 2), at('cover', -5.0, -10.9, Math.PI)); // beside the copier, against the cabinets
    out.push(at('door', EAST_X - 0.8, 1.35, -Math.PI / 2), at('door', -17.55, 0.1, Math.PI / 2));
    out.push(at('wall', 11.75, 6.6, Math.PI / 2), at('wall', 11.75, -5.2, Math.PI / 2), at('wall', -17.6, 3.4, -Math.PI / 2), at('wall', -17.6, 7.6, -Math.PI / 2));
    return out;
  }

  private makeWaypoints(): Waypoint[] {
    const y0 = 0;
    const pts: [number, number, number][] = [
      [0, y0, 8], // 0 reception
      [-8, y0, 8], // 1 lobby west
      [7, y0, 8], // 2 lobby east
      [9.5, y0, 1], // 3 east corridor N
      [9.5, y0, -7], // 4 east corridor S
      [-3.5, y0, -7], // 5 back office W
      [3.5, y0, -8.5], // 6 back office E
      [-13, y0, -8.5], // 7 west back corner
      [-16.5, y0, 6], // 8 west strip N
      [-11.5, y0, 0.1], // 9 central aisle W
      [-3.5, y0, 0.1], // 10 central aisle E
      [-16.5, y0, -2], // 11 west strip S
      [2, y0, 0.1], // 12 cubicle exit E
      [-11.5, y0, 6] // 13 lobby SW
    ];
    const links: [number, number][] = [
      [0, 1], [0, 2], [1, 8], [1, 13], [2, 3], [3, 12], [3, 4], [4, 6], [6, 5],
      [5, 7], [5, 10], [10, 12], [10, 9], [9, 13], [13, 8], [8, 11]
    ];
    const wps: Waypoint[] = pts.map(([x, y, z]) => ({ pos: new THREE.Vector3(x, y, z), links: [] }));
    for (const [a, b] of links) {
      wps[a].links.push(b);
      wps[b].links.push(a);
    }
    return wps;
  }
}
