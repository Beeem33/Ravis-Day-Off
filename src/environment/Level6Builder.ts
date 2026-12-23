import * as THREE from 'three';
import type { BreakableGlass } from './BreakableGlass';
import { Collider, Waypoint, noiseCanvas, makeTex } from './OfficeLevelBuilder';
import { deskMonitor, deskPhone, namePlate, paperStack, fileCabinet, flowerPot, trashCan, book } from './OfficeProps';
import { mergeStatic } from './mergeStatic';
import { Kit, M, mug as teaMug, std } from './WorkstationProps';
import { smokeDetector } from './Trim';
import { RaviVisual, type HandShape, type SeatPose } from '../entities/RaviVisual';

export interface Level6Data {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  glassPanes: BreakableGlass[];
  occluders: THREE.Object3D[];
  waypoints: Waypoint[];
  /** Ravi's chair: where his feet are while he is tied into it, facing −z. */
  chairAt: THREE.Vector3;
  /** His wrists, together behind the chair's back, and the one rope round both. */
  wrists: THREE.Vector3;
  rope: THREE.Object3D;
  /** His own arms, round the back of the chair to the rope, until he is free. */
  tied: THREE.Object3D;
  /** The rest of Ravi, sat in the chair — until he gets up out of it. */
  raviSat: THREE.Object3D;
  /** The boss, sat behind the desk facing Ravi. */
  bossAt: THREE.Vector3;
  /** The two agents either side of him: [his left, his right]. */
  agentAt: [THREE.Vector3, THREE.Vector3];
  /** The desk: its back edge (the boss's side), its front, and its top. */
  desk: { backZ: number; frontZ: number; topY: number; halfW: number };
  /** The big picture over him, waiting for its photograph. */
  photo: THREE.MeshStandardMaterial;
  photoMesh: THREE.Mesh;
  /** Where the photographer stands for it. */
  photoCam: { from: THREE.Vector3; to: THREE.Vector3; fov: number; aspect: number };
  /** The bulb over the desk. */
  bulb: THREE.PointLight;
  /** The vent behind the desk: its cover, in place and where it ends up. */
  ventCover: THREE.Group;
  ventCoverOff: { pos: THREE.Vector3; rot: THREE.Euler };
  ventMouth: THREE.Vector3;
  /** The boss's chair and its collider, both shoved aside when he goes. */
  bossChair: THREE.Group;
  bossChairCollider: Collider;
  bossChairShoved: { pos: THREE.Vector3; yaw: number };
  /** Round the back of the desk, where the vent can be seen. */
  behindDesk: THREE.Box3;
  /**
   * The steel door hung in the front doorway, when the options asked for
   * one: the hinge it swings on (its y rotation: 0 shut, π/2 wide open, out
   * of the room), what stops the player while it's shut, the inside middle
   * of the doorway, and the doorway's own span along x.
   */
  exitDoor?: {
    pivot: THREE.Group;
    collider: Collider;
    inside: THREE.Vector3;
    x0: number;
    x1: number;
    outerZ: number;
    /** The dog flap low in the leaf: hinged along its top (x rotation, + swings it into the room, − out), and the middle of its opening in room space. */
    flap: THREE.Object3D;
    flapAt: THREE.Vector3;
  };
}

const T = 0.24;
/**
 * What is through the office door when Ravi opens it: a pale haze, nothing
 * of the floor beyond yet. Level seven comes up out of the same colour.
 */
export const BOSS_DOOR_HAZE = '#cdd1d4';
/** His hands tied at the wrist, hanging slack over the ends of the chair's arms. */
export const TIED_HAND: HandShape = { fingers: [[40, 35, 18], [42, 38, 18], [45, 40, 20], [48, 42, 22]], thumb: [0.25, 0.2, 0.15] };
/** Inside faces of the room: a single office, for somebody important. */
const R = { x0: -2.5, x1: 2.5, z0: -3.0, z1: 3.0, h: 2.8 };
/** The desk, wide and dark, its back edge towards the boss. */
const DESK = { cx: 0, cz: -1.55, w: 1.9, d: 0.85, top: 0.76 };
const DESK_BACK = DESK.cz - DESK.d / 2;
const DESK_FRONT = DESK.cz + DESK.d / 2;
/** The boss sits this far behind the desk's back edge — close enough to lean his elbows on it. */
const BOSS_BACK = 0.17;
/** The vent in the back wall, behind his chair. */
const VENT = { cx: 0, w: 0.62, h: 0.44, y0: 0.05 };

/**
 * Level6Builder — the boss's office. One room, concrete, no windows: a single
 * office sized for someone important, lit by one bare orange bulb hanging over
 * his desk.
 *
 * Ravi's chair is at the door end facing the desk. The boss's chair is behind
 * it with its back to the wall, and behind that, low in the wall and hidden
 * from the front by the chair and the desk, is the vent he leaves by.
 */
/**
 * Ravi as he is tied: sat back in the chair, his arms round behind it with
 * the wrists crossed in the rope, ankles back by the front legs. Model
 * space: his chair at the origin, he faces +z, his right on −x.
 */
export function raviTied(): SeatPose {
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  return {
    hips: V(0, 0.5, -0.07),
    lean: [-8, 4, 5, 4, 0, 0],
    legs: {
      r: { ankle: V(-0.15, 0.078, 0.19), knee: V(-0.1, 0.6, 1) },
      l: { ankle: V(0.15, 0.078, 0.19), knee: V(0.1, 0.6, 1) }
    },
    // Round the back posts to his wrists, crossed behind the chair (model −z)
    arms: {
      r: { wrist: V(-0.02, 0.61, -0.36), along: V(0.45, -0.85, -0.2), palm: V(0, 0.1, -1), elbow: V(-1, -0.2, -0.5), shape: TIED_HAND },
      l: { wrist: V(0.02, 0.59, -0.37), along: V(-0.45, -0.85, -0.2), palm: V(0, 0.1, -1), elbow: V(1, -0.2, -0.5), shape: TIED_HAND }
    }
  };
}

export interface Level6BuildOptions {
  /**
   * An open doorway through the front wall (behind Ravi's chair), centred
   * at this x with this width — for when the office is part of a bigger
   * floor and has to be walked out of. Level six keeps it shut.
   */
  doorway?: { x: number; w: number; leaf?: 'shut' | 'open' };
  /** Leave out the room's own ambient and sky fill: the floor it sits in has its own. */
  ambient?: boolean;
}

export class Level6Builder {
  constructor(private opts: Level6BuildOptions = {}) {}

  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private dressing: THREE.Object3D[] = [];
  private exitDoor?: Level6Data['exitDoor'];

  private wallMat!: THREE.MeshLambertMaterial;
  private floorMat!: THREE.MeshLambertMaterial;
  private ceilMat!: THREE.MeshLambertMaterial;
  private woodMat!: THREE.MeshLambertMaterial;
  private woodDark!: THREE.MeshLambertMaterial;
  private brass!: THREE.MeshStandardMaterial;
  private steel!: THREE.MeshStandardMaterial;
  private rope!: THREE.MeshLambertMaterial;
  private leather!: THREE.MeshStandardMaterial;

  build(): Level6Data {
    this.makeMaterials();
    this.buildShell();
    const desk = this.buildDesk();
    const chair = this.buildRavisChair();
    const bossChair = this.buildBossChair();
    const photo = this.buildPicture();
    const bulb = this.buildBulb();
    const vent = this.buildVent();
    this.dressRoom();
    this.buildLighting();
    this.shootables = mergeStatic(this.group, this.dressing, this.shootables);

    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      occluders: this.occluders,
      waypoints: this.makeWaypoints(),
      chairAt: chair.at,
      wrists: chair.wrists,
      rope: chair.rope,
      tied: chair.tied,
      raviSat: chair.body,
      bossAt: new THREE.Vector3(DESK.cx, 0, DESK_BACK - BOSS_BACK),
      agentAt: [new THREE.Vector3(1.28, 0, -2.12), new THREE.Vector3(-1.28, 0, -2.12)],
      desk,
      photo: photo.mat,
      photoMesh: photo.mesh,
      photoCam: {
        from: new THREE.Vector3(0.03, 1.33, DESK_FRONT + 0.1),
        to: new THREE.Vector3(0, 1.16, DESK_BACK - BOSS_BACK - 0.05),
        fov: 38,
        aspect: 4 / 3
      },
      bulb,
      ventCover: vent.cover,
      ventCoverOff: vent.coverOff,
      ventMouth: vent.mouth,
      bossChair: bossChair.group,
      bossChairCollider: bossChair.collider,
      bossChairShoved: { pos: new THREE.Vector3(-0.72, 0, DESK_BACK - 0.5), yaw: Math.PI + 0.9 },
      behindDesk: new THREE.Box3(new THREE.Vector3(-1.2, -0.1, R.z0), new THREE.Vector3(1.2, 2, DESK_BACK - 0.05)),
      exitDoor: this.exitDoor
    };
  }

  // ------------------------------------------------------------- materials

  private makeMaterials(): void {
    this.wallMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([118, 116, 112], 16), 4, 2) });
    this.floorMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([78, 75, 72], 14), 5, 6) });
    this.ceilMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([92, 90, 88], 12), 4, 4) });
    this.woodMat = new THREE.MeshLambertMaterial({ color: 0x4a2e1c });
    this.woodDark = new THREE.MeshLambertMaterial({ color: 0x2e1c11 });
    this.brass = new THREE.MeshStandardMaterial({ color: 0xb8912f, roughness: 0.35, metalness: 0.8 });
    this.steel = new THREE.MeshStandardMaterial({ color: 0x5c6167, roughness: 0.45, metalness: 0.6 });
    this.rope = new THREE.MeshLambertMaterial({ color: 0x9a7b4f });
    this.leather = new THREE.MeshStandardMaterial({ color: 0x2a1712, roughness: 0.55, metalness: 0.05 });
  }

  // --------------------------------------------------------------- helpers

  /** Solid box: mesh, collider and bullet target. `y` is the base. */
  private solid(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    opts: { collide?: boolean; occlude?: boolean; surface?: string } = {}
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.userData.surface = opts.surface ?? 'concrete';
    this.group.add(mesh);
    this.shootables.push(mesh);
    if (opts.occlude) this.occluders.push(mesh);
    if (opts.collide !== false) {
      this.colliders.push({
        box: new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2))
      });
    }
    return mesh;
  }

  /** Drop a prop, to be folded into the merged dressing. */
  private put(o: THREE.Object3D, x: number, z: number, yaw = 0, y = 0): THREE.Object3D {
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    this.group.add(o);
    this.dressing.push(o);
    return o;
  }

  private blk(x: number, z: number, w: number, d: number, h: number): Collider {
    const c: Collider = {
      box: new THREE.Box3(new THREE.Vector3(x - w / 2, 0, z - d / 2), new THREE.Vector3(x + w / 2, h, z + d / 2))
    };
    this.colliders.push(c);
    return c;
  }

  private box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  }

  // ----------------------------------------------------------------- shell

  /** Four concrete walls, a slab floor and ceiling, and a steel door kept shut. */
  private buildShell(): void {
    const { x0, x1, z0, z1, h } = R;
    const W = x1 - x0 + 2 * T;
    const D = z1 - z0 + 2 * T;
    this.solid(W, 0.3, D, 0, -0.3, (z0 + z1) / 2, this.floorMat);
    this.solid(W, 0.3, D, 0, h, (z0 + z1) / 2, this.ceilMat);
    this.solid(T, h, D, x0 - T / 2, 0, (z0 + z1) / 2, this.wallMat, { occlude: true });
    this.solid(T, h, D, x1 + T / 2, 0, (z0 + z1) / 2, this.wallMat, { occlude: true });
    const dw = this.opts.doorway;
    if (dw) {
      // Through the front wall: a pier either side and a header over the gap
      const a = dw.x - dw.w / 2;
      const b = dw.x + dw.w / 2;
      const left = x0 - T;
      const right = x1 + T;
      const DH = 2.15;
      this.solid(a - left, h, T, (left + a) / 2, 0, z1 + T / 2, this.wallMat, { occlude: true });
      this.solid(right - b, h, T, (b + right) / 2, 0, z1 + T / 2, this.wallMat, { occlude: true });
      this.solid(dw.w, h - DH, T, dw.x, DH, z1 + T / 2, this.wallMat, { occlude: true });
      // A steel frame round it
      const frame = new THREE.Group();
      frame.add(this.box(0.06, DH, T + 0.04, this.steel, a - 0.03, DH / 2, 0));
      frame.add(this.box(0.06, DH, T + 0.04, this.steel, b + 0.03, DH / 2, 0));
      frame.add(this.box(dw.w + 0.12, 0.06, T + 0.04, this.steel, dw.x, DH + 0.03, 0));
      this.put(frame, 0, z1 + T / 2);
      if (dw.leaf) this.exitDoor = this.buildExitDoor(a, b, DH, dw.leaf === 'open');
    } else {
      this.solid(W, h, T, 0, 0, z1 + T / 2, this.wallMat, { occlude: true });
    }
    // The back wall is built round the vent's mouth
    const vx0 = VENT.cx - VENT.w / 2;
    const vx1 = VENT.cx + VENT.w / 2;
    const bz = z0 - T / 2;
    this.solid(vx0 - (x0 - T), h, T, (x0 - T + vx0) / 2, 0, bz, this.wallMat, { occlude: true });
    this.solid(x1 + T - vx1, h, T, (x1 + T + vx1) / 2, 0, bz, this.wallMat, { occlude: true });
    this.solid(VENT.w, h - (VENT.y0 + VENT.h), T, VENT.cx, VENT.y0 + VENT.h, bz, this.wallMat, { occlude: true });
    this.solid(VENT.w, VENT.y0, T, VENT.cx, 0, bz, this.wallMat);

    // A skirting line of darker concrete, and a rug where the important
    // person keeps his feet
    const rug = new THREE.Mesh(
      new THREE.PlaneGeometry(2.9, 2.3),
      new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([96, 22, 24], 10), 3, 3) })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.004, DESK.cz - 0.5);
    this.group.add(rug);
    const border = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.4), new THREE.MeshLambertMaterial({ color: 0x5a3a12 }));
    border.rotation.x = -Math.PI / 2;
    border.position.set(0, 0.003, DESK.cz - 0.5);
    this.group.add(border);

    // The way in, shut and staying shut
    const dz = 1.55;
    const door = this.box(0.05, 2.08, 0.96, this.steel, x1 - 0.03, 1.04, dz);
    this.put(door, 0, 0);
    door.position.set(x1 - 0.03, 1.04, dz);
    const frame = new THREE.Group();
    frame.add(this.box(0.07, 2.18, 0.06, this.steel, 0, 1.09, -0.51));
    frame.add(this.box(0.07, 2.18, 0.06, this.steel, 0, 1.09, 0.51));
    frame.add(this.box(0.07, 0.06, 1.08, this.steel, 0, 2.15, 0));
    frame.add(this.box(0.06, 0.03, 0.14, this.brass, -0.04, 1.02, -0.36));
    frame.add(this.box(0.06, 0.26, 0.2, new THREE.MeshLambertMaterial({ color: 0x15181b }), -0.01, 1.62, 0));
    this.put(frame, x1 - 0.03, dz);
  }

  /**
   * A plain steel door for the front doorway, hung on the jamb at `b` and
   * opening outwards, out of the room. Its own group so it can swing: never
   * merged with the dressing.
   */
  private buildExitDoor(a: number, b: number, DH: number, open: boolean): NonNullable<Level6Data['exitDoor']> {
    const outer = R.z1 + T;
    const lw = b - a - 0.012;
    const lh = DH - 0.025;
    const pivot = new THREE.Group();
    pivot.position.set(b - 0.006, 0, outer - 0.02);
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.55, metalness: 0.45 });
    // The leaf, built round a dog flap low in its middle (somebody's idea of
    // a joke, years ago, that nobody ever took out)
    const FW = 0.42;
    const FY0 = 0.05;
    const FY1 = 0.39;
    const cxl = -lw / 2;
    const leafParts: [number, number, number, number][] = [
      // [x centre, width, y0, y1]
      [cxl, lw, FY1, 0.012 + lh],
      [cxl, lw, 0.012, FY0],
      [(-lw + (cxl - FW / 2)) / 2, cxl - FW / 2 + lw, FY0, FY1],
      [(cxl + FW / 2) / 2, -(cxl + FW / 2), FY0, FY1]
    ];
    for (const [x, w, y0, y1] of leafParts) {
      const part = this.box(w, y1 - y0, 0.045, leafMat, x, (y0 + y1) / 2, -0.0225);
      part.userData.surface = 'metal';
      pivot.add(part);
      this.shootables.push(part);
    }
    // Pressed panels on both faces
    const panel = new THREE.MeshStandardMaterial({ color: 0x41474e, roughness: 0.6, metalness: 0.4 });
    for (const z of [-0.047, 0.002]) {
      pivot.add(this.box(lw - 0.2, 0.78, 0.004, panel, cxl, 1.55, z));
      pivot.add(this.box(lw - 0.2, 0.44, 0.004, panel, cxl, 0.67, z));
    }
    // The flap: a black rubber-edged frame round the hole, and the flap itself
    // hung from its top edge
    const rubber = new THREE.MeshStandardMaterial({ color: 0x1a1b1d, roughness: 0.85 });
    for (const z of [-0.05, 0.005]) {
      pivot.add(this.box(FW + 0.05, 0.025, 0.008, rubber, cxl, FY1 + 0.0125, z));
      pivot.add(this.box(FW + 0.05, 0.025, 0.008, rubber, cxl, FY0 - 0.0125, z));
      for (const s of [-1, 1]) pivot.add(this.box(0.025, FY1 - FY0 + 0.05, 0.008, rubber, cxl + s * (FW / 2 + 0.0125), (FY0 + FY1) / 2, z));
    }
    const flap = new THREE.Group();
    flap.position.set(cxl, FY1 - 0.004, -0.0225);
    const flapMat = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.5, metalness: 0.1, transparent: true, opacity: 0.92 });
    flap.add(this.box(FW - 0.008, FY1 - FY0 - 0.01, 0.006, flapMat, 0, -(FY1 - FY0) / 2, 0));
    pivot.add(flap);
    // A lever handle each side, near the free edge
    const lever = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.3, metalness: 0.85 });
    for (const s of [-1, 1]) {
      const z = s < 0 ? -0.06 : 0.016;
      const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16), lever);
      rose.rotation.x = Math.PI / 2;
      rose.position.set(-lw + 0.085, 1.02, z + s * 0.004);
      pivot.add(rose);
      pivot.add(this.box(0.13, 0.022, 0.022, lever, -lw + 0.13, 1.02, z + s * 0.022));
    }
    // Three hinges on the jamb side
    for (const y of [0.25, 1.06, 1.86]) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8), lever);
      h.position.set(0.004, y, 0);
      pivot.add(h);
    }
    pivot.rotation.y = open ? Math.PI / 2 * 0.97 : 0;
    this.group.add(pivot);
    // Shut, it fills the doorway; open, it stands out in the corridor along the hinge side
    const collider: Collider = open
      ? { box: new THREE.Box3(new THREE.Vector3(b - 0.08, 0, outer), new THREE.Vector3(b + 0.0, 2.15, outer + lw)) }
      : { box: new THREE.Box3(new THREE.Vector3(a, 0, R.z1), new THREE.Vector3(b, 2.15, outer)) };
    this.colliders.push(collider);
    // Where the flap's opening is, in the room, while the door is shut
    const flapAt = new THREE.Vector3(b - 0.006 - lw / 2, (FY0 + FY1) / 2, outer - 0.0425);
    return { pivot, collider, inside: new THREE.Vector3((a + b) / 2, 0, R.z1), x0: a, x1: b, outerZ: outer, flap, flapAt };
  }

  // ------------------------------------------------------------------ desk

  /**
   * An executive desk: a dark top with a leather writing pad, a front panel
   * down to the floor on the visitor's side, and a pedestal of drawers at
   * each end, knee space between them.
   */
  private buildDesk(): { backZ: number; frontZ: number; topY: number; halfW: number } {
    const { cx, cz, w, d, top } = DESK;
    // The top, the front panel and the pedestals are real — they stop bullets
    // and block sight — but plain, and never drawn: the joinery's over them
    const plain = [
      this.solid(w, 0.05, d, cx, top - 0.05, cz, this.woodMat, { collide: false, surface: 'wood' }),
      this.solid(w - 0.06, top - 0.13, 0.04, cx, 0.08, DESK_FRONT - 0.03, this.woodDark, { collide: false, occlude: true, surface: 'wood' }),
      ...[-1, 1].map((s) => this.solid(0.46, top - 0.06, d - 0.06, cx + s * (w / 2 - 0.26), 0.01, cz, this.woodMat, { collide: false, surface: 'wood' }))
    ];
    for (const m of plain) m.visible = false;
    this.blk(cx, cz, w, d, top);
    const k = new Kit();
    const wood = this.woodMat;
    const deep = this.woodDark;
    const gilt = this.brass;
    // The top: an inch of it with a rounded nose, a moulding under, an inlaid line round the edge
    k.round(w + 0.05, 0.038, d + 0.05, 0.014, wood, 0, top - 0.019, 0);
    k.round(w + 0.015, 0.022, d + 0.015, 0.008, deep, 0, top - 0.05, 0);
    k.round(w - 0.02, 0.03, d - 0.02, 0.01, wood, 0, top - 0.076, 0);
    for (const s of [-1, 1]) {
      k.box(w - 0.08, 0.0012, 0.006, gilt, 0, top + 0.0004, s * (d / 2 - 0.045));
      k.box(0.006, 0.0012, d - 0.09, gilt, s * (w / 2 - 0.043), top + 0.0004, 0);
    }
    // The visitor's side: three fielded panels between pilasters, over a plinth
    k.box(w - 0.05, top - 0.17, 0.03, deep, 0, 0.08 + (top - 0.17) / 2, d / 2 - 0.035);
    const pw = (w - 0.05 - 4 * 0.09) / 3;
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * (pw + 0.09);
      k.box(pw, top - 0.27, 0.01, wood, x, 0.1 + (top - 0.19) / 2, d / 2 - 0.018);
      k.round(pw - 0.09, top - 0.36, 0.022, 0.008, wood, x, 0.1 + (top - 0.19) / 2, d / 2 - 0.011);
      for (const s of [-1, 1]) {
        k.box(pw - 0.06, 0.006, 0.006, gilt, x, 0.1 + (top - 0.19) / 2 + s * (top - 0.33) / 2, d / 2 - 0.011);
        k.box(0.006, top - 0.33, 0.006, gilt, x + s * (pw - 0.06) / 2, 0.1 + (top - 0.19) / 2, d / 2 - 0.011);
      }
    }
    for (let i = 0; i < 4; i++) {
      const x = (i - 1.5) * (pw + 0.09);
      k.round(0.075, top - 0.2, 0.03, 0.008, wood, x, 0.1 + (top - 0.2) / 2, d / 2 - 0.01);
      for (const e of [-0.018, 0, 0.018]) k.box(0.007, top - 0.32, 0.004, deep, x + e, 0.1 + (top - 0.2) / 2, d / 2 + 0.0055);
      k.box(0.088, 0.028, 0.042, gilt, x, 0.112, d / 2 - 0.009);
      k.box(0.088, 0.024, 0.042, wood, x, top - 0.112, d / 2 - 0.009);
    }
    // The pedestals: sides with a panel let in, three drawers with brass swan-necks and a keyhole
    for (const s of [-1, 1]) {
      const px = s * (w / 2 - 0.26);
      k.box(0.46, top - 0.15, d - 0.08, wood, px, 0.07 + (top - 0.15) / 2, 0);
      k.box(0.012, top - 0.28, d - 0.24, deep, s * (w / 2 - 0.028), 0.09 + (top - 0.18) / 2, 0);
      k.round(0.018, top - 0.36, d - 0.34, 0.006, wood, s * (w / 2 - 0.028), 0.09 + (top - 0.18) / 2, 0);
      k.box(0.49, 0.08, d - 0.05, deep, px, 0.04, 0);
      k.round(0.5, 0.022, d - 0.035, 0.006, wood, px, 0.086, 0);
      [0.19, 0.19, 0.17].forEach((h, i) => {
        const y = 0.2 + i * 0.197;
        k.box(0.42, h, 0.012, deep, px, y, -d / 2 + 0.037);
        k.round(0.39, h - 0.03, 0.018, 0.006, wood, px, y, -d / 2 + 0.03);
        for (const e of [-0.055, 0.055]) k.cyl(0.011, 0.011, 0.008, gilt, px + e, y + 0.012, -d / 2 + 0.018, Math.PI / 2, 0, 0, 12);
        k.add(new THREE.TorusGeometry(0.055, 0.0045, 6, 16, Math.PI), gilt, px, y + 0.01, -d / 2 + 0.011, 0.15, 0, Math.PI, 1, 0.62, 1);
        k.cyl(0.007, 0.007, 0.004, gilt, px, y + 0.055, -d / 2 + 0.019, Math.PI / 2, 0, 0, 10);
      });
    }
    // The centre drawer over his knees
    k.box(w - 1.04, 0.09, 0.02, wood, 0, top - 0.14, -d / 2 + 0.04);
    k.cyl(0.011, 0.014, 0.02, gilt, 0, top - 0.14, -d / 2 + 0.022, Math.PI / 2, 0, 0, 12);
    // The leather pad his elbows go on, a gilt line tooled round it, corners
    k.round(0.96, 0.006, 0.46, 0.002, std(0x1d3325, 0.7), 0, top + 0.003, -0.13);
    for (const s of [-1, 1]) {
      k.box(0.9, 0.001, 0.004, gilt, 0, top + 0.0064, -0.13 + s * 0.205);
      k.box(0.004, 0.001, 0.41, gilt, s * 0.45, top + 0.0064, -0.13);
    }
    const g = k.build();
    this.put(g, cx, cz);
    return { backZ: DESK_BACK, frontZ: DESK_FRONT, topY: top, halfW: w / 2 };
  }

  /**
   * Everything on the desk. The computer is off to his left, turned in to
   * him; the phone to his right; a nameplate facing whoever is sat opposite;
   * and a stack of money that did not come from the call floor.
   */
  private dressDesk(): void {
    const y = DESK.top;
    const back = DESK_BACK;
    // His left is +x: he faces +z
    // Far enough forward that its keyboard, on his side of it, is still on the desk
    this.put(deskMonitor(), 0.6, back + 0.42, Math.PI + 0.4, y);
    this.put(deskPhone(), -0.66, back + 0.28, Math.PI - 0.35, y);
    this.put(namePlate('THE BOSS', 'CHIEF EXECUTIVE'), -0.12, DESK_FRONT - 0.1, 0, y);
    this.put(paperStack(9, 0.03), -0.46, back + 0.55, 0.2, y);
    this.put(paperStack(4, 0.05), 0.2, back + 0.6, -0.5, y);
    // The payoff: bundled notes, some still banded
    const cash = new THREE.Group();
    const note = new THREE.MeshLambertMaterial({ color: 0x5d7a4c });
    const band = new THREE.MeshLambertMaterial({ color: 0xe3d7b4 });
    let n = 0;
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 3 - row; i++) {
        const b = this.box(0.16, 0.03, 0.07, note, i * 0.17 - 0.17 + row * 0.085, 0.015 + row * 0.03, 0);
        b.rotation.y = (n++ % 2) * 0.06 - 0.03;
        cash.add(b);
        cash.add(this.box(0.03, 0.032, 0.072, band, b.position.x, b.position.y, 0));
      }
    }
    this.put(cash, 0.42, back + 0.52, 0.25, y);
    // Ashtray and a cigar laid across it, still going
    const tray = new THREE.Group();
    {
      const k = new Kit();
      const glass = std(0x59636b, 0.15, 0.1);
      k.cyl(0.07, 0.062, 0.012, glass, 0, 0.006, 0, 0, 0, 0, 24);
      k.add(new THREE.TorusGeometry(0.066, 0.009, 8, 28), glass, 0, 0.02, 0, Math.PI / 2, 0, 0, 1, 1, 1.5);
      k.cyl(0.05, 0.05, 0.004, std(0x77736c, 1), 0, 0.0135, 0, 0, 0, 0, 16);
      for (let i = 0; i < 3; i++) k.cyl(0.0075, 0.0075, 0.03, std(0x4a2c16, 0.9), Math.cos(i * 2.2) * 0.028, 0.021, Math.sin(i * 2.2) * 0.028, 1.2, i, 0, 8);
      tray.add(k.build());
    }
    const cigar = new Kit().cyl(0.009, 0.0095, 0.13, std(0x4a2c16, 0.85), 0.03, 0.036, 0, 0, 0, Math.PI / 2, 12).cyl(0.0102, 0.0102, 0.014, std(0xc8261c, 0.5), -0.005, 0.036, 0, 0, 0, Math.PI / 2, 12).build();
    tray.add(cigar);
    tray.add(this.box(0.008, 0.016, 0.016, new THREE.MeshStandardMaterial({ color: 0x3a0c04, emissive: 0xff5a14, emissiveIntensity: 1.2 }), 0.098, 0.036, 0));
    this.put(tray, -0.8, DESK_FRONT - 0.2, 0.3, y);
    // Mug
    this.put(teaMug(0x8c1d1d), -0.52, back + 0.16, 0.8, y);
    this.put(book('scamming'), 0.78, DESK_FRONT - 0.22, 0.4, y);
  }

  // ------------------------------------------------------------- the chairs

  /**
   * Ravi's: a plain wooden chair with arms, its back to the door, facing
   * the desk. A loop of rope round each arm where his wrists are tied, and
   * more round the back and the front legs.
   */
  private buildRavisChair(): {
    at: THREE.Vector3;
    wrists: THREE.Vector3;
    rope: THREE.Object3D;
    tied: THREE.Object3D;
    body: THREE.Object3D;
  } {
    const at = new THREE.Vector3(0, 0, 2.0);
    const g = new THREE.Group();
    const seatY = 0.46;
    g.add(this.box(0.48, 0.05, 0.46, this.woodMat, 0, seatY - 0.025, 0));
    for (const [x, z] of [[-0.21, -0.2], [0.21, -0.2], [-0.21, 0.2], [0.21, 0.2]]) {
      g.add(this.box(0.045, seatY - 0.05, 0.045, this.woodDark, x, (seatY - 0.05) / 2, z));
    }
    // Back: two posts and slats; he faces -z, so the back is at +z
    for (const x of [-0.21, 0.21]) g.add(this.box(0.05, 0.58, 0.05, this.woodDark, x, seatY + 0.29, 0.21));
    for (const [y, h] of [[0.575, 0.1], [0.69, 0.06], [0.81, 0.06], [0.96, 0.06]]) g.add(this.box(0.44, h, 0.03, this.woodMat, 0, y, 0.215));
    // Arms
    for (const s of [-1, 1]) {
      g.add(this.box(0.06, 0.035, 0.44, this.woodMat, s * 0.25, 0.66, -0.01));
      g.add(this.box(0.04, 0.2, 0.04, this.woodDark, s * 0.25, 0.555, -0.19));
    }
    // Rope round the back and the front legs: he was tied in for good
    const coil = (x: number, y: number, z: number, r: number, rot: THREE.Euler): void => {
      for (let i = 0; i < 3; i++) {
        const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.009, 6, 18), this.rope);
        t.position.set(x, y + (i - 1) * 0.022, z);
        t.rotation.copy(rot);
        g.add(t);
      }
    };
    coil(0, 0.8, 0.215, 0.04, new THREE.Euler(0, Math.PI / 2, 0));
    coil(-0.21, 0.14, -0.2, 0.035, new THREE.Euler(Math.PI / 2, 0, 0));
    coil(0.21, 0.14, -0.2, 0.035, new THREE.Euler(Math.PI / 2, 0, 0));
    this.put(g, at.x, at.z);
    this.blk(at.x, at.z, 0.56, 0.52, 0.5);

    // His wrists, crossed together behind the chair's back, low down, and
    // the one rope round both — tight, several turns, and knotted. Nobody in
    // front of him can see his hands: the chair is between them.
    const wrists = new THREE.Vector3(at.x, 0.6, at.z + 0.36);
    const rope = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.009, 6, 18), this.rope);
      // Round the wrists, which lie across his back: the turns stand along x
      t.rotation.y = Math.PI / 2;
      t.position.set((i - 1.5) * 0.022, 0, 0);
      t.scale.y = 1.25;
      rope.add(t);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), this.rope);
    knot.position.set(0, -0.058, 0.01);
    rope.add(knot);
    // ...and a short length from the knot to the back of the chair, so he can't stand
    const tether = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 6), this.rope);
    tether.position.set(0, 0.05, -0.07);
    tether.rotation.x = 0.95;
    rope.add(tether);
    rope.position.copy(wrists);
    this.group.add(rope);

    // His arms round the back of the chair to the rope. Blocks stand in till
    // the modelled Ravi has loaded; the scene hides the lot as he comes free.
    const skin = new THREE.MeshStandardMaterial({ color: 0x8a5c3b, roughness: 0.8 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x4d6f9c, roughness: 0.9 });
    const tied = new THREE.Group();
    for (const s of [-1, 1]) {
      const shoulder = new THREE.Vector3(at.x + s * 0.18, 0.92, at.z + 0.04);
      const elbow = new THREE.Vector3(at.x + s * 0.28, 0.7, at.z + 0.24);
      const wrist = new THREE.Vector3(at.x + s * 0.03, 0.6, at.z + 0.36);
      for (const [p, q, mat] of [[shoulder, elbow, sleeve], [elbow, wrist, skin]] as const) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, p.distanceTo(q) + 0.03), mat);
        m.position.copy(p).lerp(q, 0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), q.clone().sub(p).normalize());
        tied.add(m);
      }
    }
    this.group.add(tied);

    // The rest of him, sat in it: his back against the chair, thighs along
    // the seat, shins back to the front legs where his ankles are tied, and
    // his shoes. Only ever seen from his own eyes, looking down into his lap.
    const trousers = new THREE.MeshStandardMaterial({ color: 0x3a445a, roughness: 0.9 });
    const shoe = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6 });
    const body = new THREE.Group();
    const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material): void => {
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, a.distanceTo(b), 4, 10), mat);
      m.position.copy(a).lerp(b, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      body.add(m);
    };
    // Topping out at the shoulders, 0.23 under the eye: any higher and its
    // flat top fills the bottom of the frame whenever he looks down at a wrist
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.22), sleeve);
    torso.position.set(0, 0.73, 0.09);
    body.add(torso);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.34), trousers);
    seat.position.set(0, 0.55, 0.05);
    body.add(seat);
    for (const s of [-1, 1]) {
      limb(new THREE.Vector3(s * 0.1, 0.56, 0.08), new THREE.Vector3(s * 0.12, 0.55, -0.34), 0.08, trousers);
      limb(new THREE.Vector3(s * 0.12, 0.52, -0.35), new THREE.Vector3(s * 0.15, 0.14, -0.16), 0.064, trousers);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.25), shoe);
      foot.position.set(s * 0.15, 0.045, -0.23);
      body.add(foot);
    }
    body.position.copy(at);
    this.group.add(body);

    // The modelled Ravi takes the blocks' place once he has loaded: sat back
    // in the chair, his arms round behind it with the wrists crossed in the
    // rope, ankles back by the front legs. His head is left off — the camera
    // is where it would be. His trunk rides `body` (gone when he gets up),
    // and both arms ride `tied` (gone when the rope parts).
    RaviVisual.whenReady(() => {
      for (const m of [skin, sleeve, trousers, shoe]) m.visible = false;
      const rig = RaviVisual.rig('seated');
      rig.root.rotation.y = Math.PI; // he faces −z
      body.add(rig.root);
      rig.seat(raviTied());
      // The skinned arms draw from the bones wherever the meshes hang, so
      // each can live in its own tied group and share that group's fate
      for (const m of [...rig.sideMeshes('r'), ...rig.sideMeshes('l')]) tied.attach(m);
    });

    return {
      at,
      wrists,
      rope,
      tied,
      body
    };
  }

  /**
   * The boss's chair: high-backed leather on a five-star base, turned to
   * face the room. Moves when he leaves, so it is not merged.
   */
  private buildBossChair(): { group: THREE.Group; collider: Collider } {
    const seatH = 0.45;
    const k = new Kit();
    const hide = this.leather;
    const seam = std(0x170c09, 0.8);
    const st = this.steel;
    // The base: five cast legs tapering down to twin castors, the gas lift in its shroud
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const c = Math.cos(a);
      const n = Math.sin(a);
      k.round(0.3, 0.035, 0.055, 0.012, st, c * 0.17, 0.085, n * 0.17, 0, -a, -0.1);
      for (const e of [-1, 1]) k.cyl(0.028, 0.028, 0.018, M.black(), c * 0.31 - n * e * 0.014, 0.028, n * 0.31 + c * e * 0.014, Math.PI / 2, 0, -a + Math.PI / 2, 14);
      k.cyl(0.012, 0.012, 0.03, st, c * 0.31, 0.062, n * 0.31, 0, 0, 0, 8);
    }
    k.cyl(0.045, 0.055, 0.07, st, 0, 0.105, 0, 0, 0, 0, 18);
    k.cyl(0.032, 0.032, 0.16, M.black(), 0, 0.2, 0, 0, 0, 0, 16);
    k.cyl(0.02, 0.02, 0.14, st, 0, 0.29, 0, 0, 0, 0, 14);
    k.round(0.24, 0.035, 0.26, 0.01, M.black(), 0, 0.345, 0);
    k.cyl(0.006, 0.006, 0.14, st, 0.2, 0.345, 0.03, 0, 0, Math.PI / 2, 8);
    // The seat: two cushions deep, piped, its front edge rolled over
    k.round(0.6, 0.06, 0.56, 0.02, seam, 0, seatH - 0.075, 0);
    k.round(0.6, 0.085, 0.55, 0.04, hide, 0, seatH - 0.035, 0);
    k.round(0.58, 0.075, 0.12, 0.036, hide, 0, seatH - 0.032, -0.235);
    for (const x of [-0.1, 0.1]) k.box(0.005, 0.004, 0.42, seam, x, seatH + 0.0075, 0.02);
    // The back at +z (he sits facing −z in the chair's frame): tufted, button
    // by button, between two padded wings, a roll along the top
    const tilt = 0.07;
    const lay = (x: number, y: number, z: number): [number, number, number] => [x, seatH + 0.47 + (y - 0.47) * Math.cos(tilt) - z * Math.sin(tilt), 0.3 + (y - 0.47) * Math.sin(tilt) + z * Math.cos(tilt)];
    k.round(0.6, 0.88, 0.075, 0.03, hide, ...lay(0, 0.47, 0.03), tilt, 0, 0);
    for (const s of [-1, 1]) k.round(0.09, 0.84, 0.13, 0.04, hide, ...lay(s * 0.27, 0.47, 0), tilt, 0, 0);
    for (let r = 0; r < 5; r++) {
      const n = r % 2 ? 3 : 4;
      const y = 0.14 + r * 0.165;
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.118;
        k.add(new THREE.SphereGeometry(0.074, 14, 10), hide, ...lay(x, y, -0.012), tilt, 0, 0, 0.92, 1.18, 0.5);
        if (i < n - 1) k.add(new THREE.SphereGeometry(0.0095, 8, 6), seam, ...lay(x + 0.059, y, -0.04));
      }
    }
    k.cyl(0.066, 0.066, 0.6, hide, ...lay(0, 0.93, -0.005), 0, 0, Math.PI / 2, 20);
    for (const s of [-1, 1]) k.add(new THREE.SphereGeometry(0.066, 14, 10), hide, ...lay(s * 0.3, 0.93, -0.005), 0, 0, 0, 0.5, 1, 1);
    for (let i = 0; i < 9; i++) k.add(new THREE.SphereGeometry(0.007, 6, 5), this.brass, ...lay(-0.24 + i * 0.06, 0.06, 0.07));
    // Arms: a padded rest on a bent steel loop
    for (const s of [-1, 1]) {
      k.round(0.085, 0.055, 0.42, 0.024, hide, s * 0.33, seatH + 0.205, 0.0);
      const loop = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.24, seatH - 0.07, 0.1), new THREE.Vector3(s * 0.33, seatH - 0.03, 0.12), new THREE.Vector3(s * 0.335, seatH + 0.1, 0.13), new THREE.Vector3(s * 0.33, seatH + 0.18, 0.05)]);
      k.add(new THREE.TubeGeometry(loop, 14, 0.016, 8), st);
    }
    const g = k.build();
    g.position.set(DESK.cx, 0, DESK_BACK - BOSS_BACK);
    g.rotation.y = Math.PI;
    this.group.add(g);
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) this.shootables.push(o);
    });
    const collider = this.blk(DESK.cx, DESK_BACK - BOSS_BACK + 0.05, 0.66, 0.66, 1.0);
    return { group: g, collider };
  }

  // --------------------------------------------------------------- picture

  /**
   * The big picture over his head: a heavy gilt frame, and a canvas waiting
   * for the scene to photograph him and put the photograph in it.
   */
  private buildPicture(): { mat: THREE.MeshStandardMaterial; mesh: THREE.Mesh } {
    const W = 1.2;
    const H = 0.9;
    const y = 1.98;
    const z = R.z0;
    const frame = new THREE.Group();
    const bar = 0.075;
    frame.add(this.box(W + 2 * bar, bar, 0.05, this.brass, 0, H / 2 + bar / 2, 0.025));
    frame.add(this.box(W + 2 * bar, bar, 0.05, this.brass, 0, -H / 2 - bar / 2, 0.025));
    frame.add(this.box(bar, H, 0.05, this.brass, -W / 2 - bar / 2, 0, 0.025));
    frame.add(this.box(bar, H, 0.05, this.brass, W / 2 + bar / 2, 0, 0.025));
    frame.add(this.box(W, H, 0.02, this.woodDark, 0, 0, 0.01));
    // The frame's section: an outer lip, a hollow, a beaded inner edge; leaves at the corners
    {
      const k = new Kit();
      const gold = this.brass;
      for (const s of [-1, 1]) {
        k.round(W + 2 * bar + 0.03, 0.022, 0.065, 0.008, gold, 0, s * (H / 2 + bar), 0.034);
        k.round(0.022, H + 2 * bar + 0.03, 0.065, 0.008, gold, s * (W / 2 + bar), 0, 0.034);
        for (let i = 0; i < 34; i++) k.add(new THREE.SphereGeometry(0.009, 6, 5), gold, -W / 2 + 0.018 + (i * (W - 0.036)) / 33, s * (H / 2 + 0.01), 0.052);
        for (let i = 0; i < 26; i++) k.add(new THREE.SphereGeometry(0.009, 6, 5), gold, s * (W / 2 + 0.01), -H / 2 + 0.018 + (i * (H - 0.036)) / 25, 0.052);
        for (const e of [-1, 1]) {
          for (let i = 0; i < 5; i++) k.add(new THREE.SphereGeometry(0.036, 10, 7), gold, s * (W / 2 + bar / 2 - Math.max(0, i - 2) * 0.05), e * (H / 2 + bar / 2 - Math.max(0, 2 - i) * 0.05), 0.05, 0, 0, s * e * (0.785 + (i - 2) * 0.4), 1.25, 0.6, 0.45);
        }
      }
      frame.add(k.build());
    }
    // A brass plate under it
    frame.add(this.box(0.3, 0.06, 0.012, this.brass, 0, -H / 2 - bar - 0.07, 0.006));
    this.put(frame, 0, z, 0, y);
    const mat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.6, emissive: 0xffffff, emissiveIntensity: 0 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
    // In front of the backing board, behind the face of the frame
    mesh.position.set(0, y, z + 0.032);
    this.group.add(mesh);
    return { mat, mesh };
  }

  // ----------------------------------------------------------------- light

  /** One bare bulb on its flex, over the middle of the desk, burning orange. */
  private buildBulb(): THREE.PointLight {
    const x = DESK.cx;
    const z = DESK.cz - 0.05;
    const g = new THREE.Group();
    const flex = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.5, 6), new THREE.MeshLambertMaterial({ color: 0x141414 }));
    flex.position.y = R.h - 0.25;
    g.add(flex);
    g.add(this.box(0.05, 0.02, 0.05, this.steel, 0, R.h - 0.01, 0));
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.07, 12), new THREE.MeshLambertMaterial({ color: 0x2a2a2a }));
    socket.position.y = R.h - 0.535;
    g.add(socket);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0x5a2a08, emissive: 0xffa040, emissiveIntensity: 3 })
    );
    bulb.position.y = R.h - 0.6;
    g.add(bulb);
    g.position.set(x, 0, z);
    this.group.add(g);
    const light = new THREE.PointLight(0xff9a3c, 7, 9, 1.4);
    light.position.set(x, R.h - 0.66, z);
    this.group.add(light);
    return light;
  }

  private buildLighting(): void {
    if (this.opts.ambient === false) return;
    this.group.add(new THREE.AmbientLight(0x3a2a1e, 0.34));
    this.group.add(new THREE.HemisphereLight(0x4a3a2a, 0x0e0a08, 0.14));
  }

  // ------------------------------------------------------------------ vent

  /**
   * The way out he keeps for himself: a low vent in the back wall behind his
   * chair, a duct going back into the dark behind it, and a grille over it
   * that the scene takes off and throws down when he goes.
   */
  private buildVent(): {
    cover: THREE.Group;
    coverOff: { pos: THREE.Vector3; rot: THREE.Euler };
    mouth: THREE.Vector3;
  } {
    const { cx, w, h, y0 } = VENT;
    const z = R.z0;
    // The duct behind the wall: seen from inside, so its inside faces
    const duct = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, 1.2),
      new THREE.MeshLambertMaterial({ color: 0x1a1c1e, side: THREE.BackSide })
    );
    duct.position.set(cx, y0 + h / 2, z - T - 0.6);
    this.group.add(duct);
    // Lining the hole through the wall itself
    const lining = new THREE.Mesh(new THREE.BoxGeometry(w, h, T + 0.01), new THREE.MeshLambertMaterial({ color: 0x3a3d40, side: THREE.BackSide }));
    lining.position.set(cx, y0 + h / 2, z - T / 2);
    this.group.add(lining);
    // Nothing gets through it on foot
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(cx - w / 2, y0, z - T), new THREE.Vector3(cx + w / 2, y0 + h, z))
    });

    const cover = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x8a8f95, roughness: 0.5, metalness: 0.6 });
    cover.add(this.box(w + 0.06, 0.03, 0.02, frameMat, 0, h / 2 + 0.015, 0));
    cover.add(this.box(w + 0.06, 0.03, 0.02, frameMat, 0, -h / 2 - 0.015, 0));
    cover.add(this.box(0.03, h, 0.02, frameMat, -w / 2 - 0.015, 0, 0));
    cover.add(this.box(0.03, h, 0.02, frameMat, w / 2 + 0.015, 0, 0));
    for (let i = 0; i < 7; i++) {
      const slat = this.box(w, 0.02, 0.035, frameMat, 0, -h / 2 + 0.04 + i * 0.058, 0.004);
      slat.rotation.x = -0.6;
      cover.add(slat);
    }
    cover.position.set(cx, y0 + h / 2, z + 0.012);
    this.group.add(cover);
    return {
      cover,
      // Thrown down on its back beside the hole
      coverOff: { pos: new THREE.Vector3(cx + 0.62, 0.02, z + 0.4), rot: new THREE.Euler(-Math.PI / 2, 0, 0.5) },
      mouth: new THREE.Vector3(cx, y0 + h / 2, z)
    };
  }

  // ---------------------------------------------------------------- dressing

  /**
   * The rest of an important man's office: a filing cabinet and a plant in
   * the back corners, a bookcase along one wall, a safe by the door, a
   * clock, a bin by the desk.
   */
  private dressRoom(): void {
    this.dressDesk();
    // Skirting, a dado rail and the ceiling's angle round all four walls, broken for the doorway and the vent
    {
      const k = new Kit();
      const rail = (x0: number, x1: number, z: number, n: number): void => {
        const len = x1 - x0;
        const x = (x0 + x1) / 2;
        k.box(len, 0.11, 0.018, this.woodDark, x, 0.055, z + n * 0.009);
        k.round(len, 0.018, 0.026, 0.006, this.woodMat, x, 0.115, z + n * 0.013);
      };
      k.round(R.x1 - R.x0, 0.05, 0.028, 0.008, this.woodMat, 0, 1.0, R.z0 + 0.014);
      k.box(R.x1 - R.x0, 0.02, 0.034, this.woodDark, 0, 0.97, R.z0 + 0.017);
      rail(R.x0, VENT.cx - VENT.w / 2 - 0.08, R.z0, 1);
      rail(VENT.cx + VENT.w / 2 + 0.08, R.x1, R.z0, 1);
      for (const s of [-1, 1]) {
        const x = s < 0 ? R.x0 : R.x1;
        const len = R.z1 - R.z0;
        k.box(0.018, 0.11, len, this.woodDark, x - s * 0.009, 0.055, 0);
        k.round(0.026, 0.018, len, 0.006, this.woodMat, x - s * 0.013, 0.115, 0);
        k.round(0.028, 0.05, len, 0.008, this.woodMat, x - s * 0.014, 1.0, 0);
        k.box(0.034, 0.02, len, this.woodDark, x - s * 0.017, 0.97, 0);
        k.box(0.05, 0.05, len, this.woodDark, x - s * 0.025, R.h - 0.025, 0);
      }
      for (const s of [-1, 1]) k.box(R.x1 - R.x0, 0.05, 0.05, this.woodDark, 0, R.h - 0.025, s < 0 ? R.z0 + 0.025 : R.z1 - 0.025);
      this.put(k.build(), 0, 0);
      this.put(smokeDetector(), 1.2, 0.9, 0, R.h);
    }
    // Filing cabinet in the back right corner, drawers to the room
    this.put(fileCabinet(0.6, 1.32, 1.0, 4), R.x1 - 0.3, R.z0 + 0.7);
    this.blk(R.x1 - 0.3, R.z0 + 0.7, 0.62, 1.02, 1.32);
    // A plant in the back left corner
    this.put(flowerPot('tall'), R.x0 + 0.35, R.z0 + 0.4);
    this.put(trashCan(), -1.2, DESK_FRONT + 0.2);

    // Bookcase along the left wall, facing into the room
    const shelf = new THREE.Group();
    const SW = 1.3;
    const SH = 1.9;
    const SD = 0.34;
    shelf.add(this.box(SW, SH, 0.03, this.woodDark, 0, SH / 2, -SD / 2 + 0.015));
    for (const s of [-1, 1]) shelf.add(this.box(0.04, SH, SD, this.woodMat, s * (SW / 2 - 0.02), SH / 2, 0));
    const spines = [0x6e1d1d, 0x1d3f6e, 0x2e4a2a, 0x5a4a22, 0x3a2a4a, 0x7a6a4a, 0x222222];
    let k = 0;
    for (let i = 0; i < 5; i++) {
      const y = 0.06 + i * 0.44;
      shelf.add(this.box(SW - 0.06, 0.03, SD - 0.02, this.woodMat, 0, y, 0));
      if (i === 4) break;
      let x = -SW / 2 + 0.08;
      while (x < SW / 2 - 0.16) {
        const bw = 0.03 + ((k * 7) % 5) * 0.008;
        const bh = 0.24 + ((k * 3) % 4) * 0.03;
        const b = this.box(bw, bh, 0.2, new THREE.MeshLambertMaterial({ color: spines[k % spines.length] }), x + bw / 2, y + 0.015 + bh / 2, 0.02);
        if (k % 11 === 5) b.rotation.z = 0.25;
        shelf.add(b);
        x += bw + 0.004;
        k++;
        if (k % 9 === 0) x += 0.12;
      }
    }
    // Its cornice and plinth, a bottle of the good stuff and two glasses, a trophy
    {
      const k = new Kit();
      k.round(SW + 0.08, 0.05, SD + 0.05, 0.014, this.woodDark, 0, SH + 0.015, 0.01);
      k.round(SW + 0.04, 0.03, SD + 0.02, 0.008, this.woodMat, 0, SH - 0.028, 0.01);
      k.box(SW, 0.05, 0.03, this.woodDark, 0, 0.025, SD / 2 - 0.02);
      const ty = SH + 0.04;
      k.cyl(0.036, 0.036, 0.15, std(0x7a3a0c, 0.12, 0.05), -0.36, ty + 0.075, 0, 0, 0, 0, 16);
      k.cyl(0.012, 0.034, 0.05, std(0x7a3a0c, 0.12, 0.05), -0.36, ty + 0.175, 0, 0, 0, 0, 16);
      k.cyl(0.013, 0.013, 0.05, M.black(), -0.36, ty + 0.22, 0, 0, 0, 0, 12);
      k.box(0.052, 0.07, 0.074, M.paper(), -0.36, ty + 0.07, 0);
      for (const x of [-0.25, -0.17]) k.cyl(0.033, 0.029, 0.08, std(0xaebcc4, 0.08, 0.1), x, ty + 0.04, 0.03, 0, 0, 0, 16);
      k.box(0.1, 0.05, 0.1, this.woodDark, 0.3, ty + 0.025, 0);
      k.cyl(0.012, 0.03, 0.06, this.brass, 0.3, ty + 0.08, 0, 0, 0, 0, 14);
      k.cyl(0.06, 0.018, 0.11, this.brass, 0.3, ty + 0.165, 0, 0, 0, 0, 18);
      for (const s of [-1, 1]) k.add(new THREE.TorusGeometry(0.032, 0.006, 6, 14, Math.PI), this.brass, 0.3 + s * 0.052, ty + 0.17, 0, 0, 0, -s * Math.PI / 2);
      shelf.add(k.build());
    }
    this.put(shelf, R.x0 + SD / 2, -0.4, Math.PI / 2);
    this.blk(R.x0 + SD / 2, -0.4, SD, SW, SH);

    // A safe by the door
    const sk = new Kit();
    const plate = std(0x2c3036, 0.4, 0.6);
    sk.round(0.55, 0.6, 0.5, 0.02, plate, 0, 0.32, 0.01);
    sk.round(0.46, 0.5, 0.03, 0.01, std(0x353a41, 0.35, 0.6), 0, 0.32, -0.25);
    for (const y of [0.16, 0.48]) sk.cyl(0.016, 0.016, 0.1, this.steel, 0.235, y, -0.262, 0, 0, 0, 12);
    for (const x of [-0.2, 0.2]) for (const z of [-0.17, 0.19]) sk.cyl(0.03, 0.03, 0.03, M.black(), x, 0.012, z, 0, 0, 0, 12);
    sk.cyl(0.055, 0.06, 0.012, this.steel, 0.05, 0.38, -0.269, Math.PI / 2, 0, 0, 28);
    sk.cyl(0.036, 0.042, 0.03, this.brass, 0.05, 0.38, -0.286, Math.PI / 2, 0, 0, 24);
    for (let i = 0; i < 20; i++) sk.box(0.002, 0.009, 0.002, M.paper(), 0.05 + Math.sin(i * 0.314) * 0.05, 0.38 + Math.cos(i * 0.314) * 0.05, -0.2755, 0, 0, -i * 0.314);
    sk.cyl(0.018, 0.022, 0.03, this.brass, -0.12, 0.36, -0.278, Math.PI / 2, 0, 0, 14);
    for (let i = 0; i < 3; i++) sk.cyl(0.007, 0.007, 0.15, this.brass, -0.12, 0.36, -0.292, 0, 0, (i / 3) * Math.PI, 8);
    sk.box(0.12, 0.03, 0.003, this.brass, 0, 0.52, -0.2665);
    const safe = sk.build();
    this.put(safe, R.x1 - 0.35, R.z1 - 0.45, 0);
    this.blk(R.x1 - 0.35, R.z1 - 0.45, 0.56, 0.54, 0.62);

    // Clock on the right wall
    const clock = new THREE.Group();
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.03, 24), new THREE.MeshLambertMaterial({ color: 0xe8e2d0 }));
    face.rotation.x = Math.PI / 2;
    clock.add(face);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.014, 6, 24), this.woodDark);
    clock.add(rim);
    const hand1 = this.box(0.01, 0.1, 0.005, new THREE.MeshLambertMaterial({ color: 0x111111 }), 0, 0.04, 0.02);
    hand1.rotation.z = 0.9;
    clock.add(hand1);
    const hand2 = this.box(0.01, 0.13, 0.005, new THREE.MeshLambertMaterial({ color: 0x111111 }), 0, -0.05, 0.022);
    hand2.rotation.z = -0.4;
    clock.add(hand2);
    {
      const k = new Kit();
      for (let i = 0; i < 12; i++) k.box(i % 3 ? 0.004 : 0.008, i % 3 ? 0.014 : 0.024, 0.002, M.black(), Math.sin(i * 0.5236) * 0.13, Math.cos(i * 0.5236) * 0.13, 0.016, 0, 0, -i * 0.5236);
      k.cyl(0.009, 0.009, 0.012, this.brass, 0, 0, 0.022, Math.PI / 2, 0, 0, 12);
      clock.add(k.build());
    }
    this.put(clock, R.x1 - 0.015, -0.6, -Math.PI / 2, 2.1);
  }

  /**
   * Walk graph for the one agent left standing: round the room either side
   * of the desk, and through the middle.
   */
  private makeWaypoints(): Waypoint[] {
    const pts: [number, number][] = [
      [-1.75, -2.3], [-1.6, -0.9], [-1.7, 0.8], [-1.0, 2.2],
      [1.0, 2.2], [1.75, 0.8], [1.65, -0.9], [1.6, -2.35],
      [0, 0.3], [0, -2.72]
    ];
    const links: [number, number][] = [
      [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 7],
      [1, 8], [2, 8], [5, 8], [6, 8], [0, 9], [7, 9]
    ];
    const wps: Waypoint[] = pts.map(([x, z]) => ({ pos: new THREE.Vector3(x, 0, z), links: [] }));
    for (const [a, b] of links) {
      wps[a].links.push(b);
      wps[b].links.push(a);
    }
    return wps;
  }
}
