import * as THREE from 'three';
import type { StaffSpot } from '../entities/CivilianAI';
import { FlickeringLight } from './FlickeringLight';
import { BreakableGlass } from './BreakableGlass';
import { breakableVendingGlass, type LevelParts } from './vendingGlass';
import {
  Collider, Waypoint, EnemySpawn, noiseCanvas, ceilingTileCanvas, spreadsheetCanvas, makeTex
} from './OfficeLevelBuilder';
import {
  trashCan, sodaCan, paperStack, scatteredPaper, fileCabinet, book, spilledCoffee,
  chipsBox, snack, vent, fireAlarm, breakTable, vendingMachine,
  wallArt, microwave, kitchenSink, wallCupboards, coffeeTable, flowerPot, deskPhone
} from './OfficeProps';
import { breachTruck, type BreachTruckRig } from './BreachTruck';
import { rubbleHeap, wallRemains, wallSlab } from './BreachProps';
import { mergeStatic } from './mergeStatic';
import { RollingChairs } from './RollingChairs';
import {
  Kit, std, taskChair, workDesk, flatMonitor, keyboardSet, towerCase, mug, waterCoolerDetailed, coffeeMachine, mfp,
  sideboard, doorLeaf, officeShredder, hardDrive, archiveBox
} from './WorkstationProps';

/** How somebody hides: arms over the head, knees hugged, whispering down the phone, or eyes over the edge of the desk. */
export type HideStyle = 'duck' | 'hug' | 'phone' | 'peek';

/** The way in: a steel door with a slot in it at the height of a pair of eyes, and a plate across the slot. */
export interface EntryDoor {
  /** Hung at its hinge; `swing(k)` turns it, 0 shut to 1 stood open. */
  leaf: THREE.Group;
  swing(k: number): void;
  /** The plate: 0 across the slot, 1 slid clear of it. */
  slide(k: number): void;
  /** The bolts on the back of it, each 0 home to 1 drawn. */
  bolts(a: number, b: number): void;
  /** The handle on the inside, on the leaf. */
  handle: THREE.Object3D;
  /** The middle of the slot, and of the door below it where he knocks (world). */
  slot: THREE.Vector3;
  knock: THREE.Vector3;
  /** Solid while it's shut: for the scene to put in. */
  collider: Collider;
}

export interface Level3Data {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  occluders: THREE.Object3D[];
  waypoints: Waypoint[];
  /** Somewhere for the staff to hide, hammer, slide down a wall, or stop for a word. */
  staffSpots: StaffSpot[];
  /** The desk chairs, which roll. */
  chairs: RollingChairs;
  glassPanes: BreakableGlass[];
  flickering: FlickeringLight[];
  playerSpawn: THREE.Vector3;
  playerSpawnYaw: number;
  /** Where the player stands, unable to move, for the opening. */
  introStand: THREE.Vector3;
  introYaw: number;
  /** The one who lets Ravi in, and where he stops to talk to him. */
  greeterTalkPos: THREE.Vector3;
  /** The steel door off the corridor, shut and bolted. */
  entry: EntryDoor;
  /** The staff who are hiding, and how each of them's going about it (`floor`: sat on it, his back to something). */
  hiders: (EnemySpawn & { how: HideStyle; floor?: boolean })[];
  /** Sat at a desk wiping it. */
  wiper: EnemySpawn;
  /** Down on the carpet with a hammer and a heap of hard drives: `drive` is the one he's on. */
  smasher: EnemySpawn & { drive: THREE.Vector3 };
  /** Fetching files from the cabinets to the shredder: from one end to the other. */
  runner: { from: THREE.Vector3; to: THREE.Vector3 };
  /** The truck, and the pieces of it the scene drives. */
  truck: THREE.Group;
  truckDoor: THREE.Group;
  truckGunMount: THREE.Group;
  truckGunYaw: THREE.Group;
  /** Everything else about it: wheels, beams, the gun's grips, where the gunner stands. */
  truckRig: BreachTruckRig;
  /** Where the team steps out, in truck-local space. */
  truckDoorMouth: THREE.Vector3;
  /** Where the truck starts (outside) and where it ends up (inside). */
  truckFrom: THREE.Vector3;
  truckTo: THREE.Vector3;
  /** Where the gunner sits once the truck is parked. */
  /** Team members pour out of here. */
  agentSpawns: EnemySpawn[];
  /** Rubble + fire that seals the hole; enabled after the crash. */
  breachBarrier: THREE.Group;
  breachColliders: Collider[];
  /** The wall panel the truck destroys, and its collider index. */
  breachWall: THREE.Mesh;
  /** What's left of that panel: something to shoot at, once it's there. */
  breachRemains: THREE.Mesh;
  /** The shredder stood against it, and whoever's feeding it. */
  copier: THREE.Group;
  copierCollider: Collider;
  /** The boxes of files stood next to it. */
  loose: { group: THREE.Group; collider: Collider }[];
  copierWorker: EnemySpawn;
  breachColliderIndex: number;
  /** The parked vehicle itself, as something solid to walk into. */
  truckColliders: Collider[];
  /** World z of the wall the truck comes through. */
  breachZ: number;
  /** How far the push bumper reaches ahead of the truck group origin. */
  truckNoseZ: number;
  /** Where the wreckage burns, and how big. */
  fires: { at: THREE.Vector3; size: number }[];
  /** The way on to level four: red until the floor is clear, then green. */
  exitPanel: THREE.MeshStandardMaterial;
  exitPanelLight: THREE.PointLight;
  exitTrigger: THREE.Box3;
}

const WALL_H = 3.2; // corridor
const OFF_H = 4.6; // the office floor is a tall open-plan space, so a
// gunner on the truck roof fits under the ceiling without tearing it open
const T = 0.24;

// ---- Footprint: a long corridor in from the west, then the office floor.
const HALL_X0 = -34;
const HALL_X1 = -16;
const HALL_Z0 = -2.2;
const HALL_Z1 = 2.2;
const OFF_X0 = -16;
const OFF_X1 = 13;
const OFF_Z0 = -13;
const OFF_Z1 = 8;
// Breakroom in the south-east corner
const BR_X0 = 6.0;
const BR_Z0 = 2.6;
// The service door out of the east wall, the way on to the dark floor. It
// sits between the filing bank and the breakroom, on the far side of the
// room from the corridor Ravi walks in by.
const EXIT_Z0 = -0.4;
const EXIT_Z1 = 1.4;

// The truck comes through the north wall here
const BREACH_X = 1.0;
const BREACH_W = 7.0;
// Half the hole's width, and how high: the truck, with a bit to spare for its gun
const HOLE_HW = 1.72;
const HOLE_TOP = 3.35;
// How far off outside it starts from
const TRUCK_RUN = 24;
const COPIER_X = BREACH_X + 0.3;
const DOOR_HW = 1.05; // half-width of the doorway he came in by, at the far end of the corridor
// The door into the office: a single steel leaf, hinged on the south side, opening into the room
const ENTRY_HW = 0.58;
const ENTRY_TOP = 2.28;
const LEAF_W = 1.05;
const LEAF_X = OFF_X0 + 0.07;
/** The slot in it: how high, how tall, how wide. */
const SLOT_Y = 1.6;
const SLOT_H = 0.115;
const SLOT_W = 0.3;

/**
 * Level3Builder — the sister office. A long featureless corridor in, then a
 * single-storey open-plan floor: rows of desks (no cubicles), a breakroom,
 * and the north wall that a Bureau truck is about to come through.
 *
 * Same conventions as the other builders: `solid()` registers mesh +
 * collider + raycast target, and `y` is always the BASE of a box.
 */
export class Level3Builder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private glassPanes: BreakableGlass[] = [];
  private flickering: FlickeringLight[] = [];
  private fires: { at: THREE.Vector3; size: number }[] = [];
  private breachRemains!: THREE.Mesh;
  private copier!: THREE.Group;
  private copierCollider!: Collider;
  private breachColliders: Collider[] = [];
  private chairs = new RollingChairs();
  private entry!: EntryDoor;
  /** Boxes of files in front of the wall the truck comes through: thrown with it. */
  private loose: { group: THREE.Group; collider: Collider }[] = [];
  /** The drive under the hammer. */
  private driveAt = new THREE.Vector3(-10.72, 0, -3.55);
  private breachBarrier = new THREE.Group();
  private breachWall!: THREE.Mesh;
  private breachColliderIndex = -1;
  private truckColliders: Collider[] = [];
  private exitPanel!: THREE.MeshStandardMaterial;
  private exitPanelLight!: THREE.PointLight;

  private carpetMat!: THREE.MeshLambertMaterial;
  private wallMat!: THREE.MeshLambertMaterial;
  private ceilMat!: THREE.MeshLambertMaterial;
  private deskMat!: THREE.MeshLambertMaterial;
  private darkMetalMat!: THREE.MeshLambertMaterial;
  private screenMat!: THREE.MeshBasicMaterial;
  private plasticMat!: THREE.MeshLambertMaterial;
  private coolerMat!: THREE.MeshLambertMaterial;

  private truckParts!: BreachTruckRig;

  /** The collections a shared prop helper needs to register things into. */
  private parts(): LevelParts {
    return { group: this.group, shootables: this.shootables, glassPanes: this.glassPanes };
  }

  build(): Level3Data {
    this.makeMaterials();
    this.buildCorridor();
    this.buildOfficeShell();
    this.buildDesks();
    this.buildBreakroom();
    this.buildServices();
    this.buildTruck();
    this.buildLighting();
    this.buildDressing();
    this.foldDressing();
    this.group.add(this.chairs.build(taskChair()).group);

    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      occluders: this.occluders,
      waypoints: this.makeWaypoints(),
      staffSpots: this.makeStaffSpots(),
      chairs: this.chairs,
      glassPanes: this.glassPanes,
      flickering: this.flickering,
      playerSpawn: new THREE.Vector3(HALL_X0 + 1.4, 0, 0),
      playerSpawnYaw: -Math.PI / 2, // facing east, down the corridor
      introStand: new THREE.Vector3(OFF_X0 + 1.5, 0, 0),
      introYaw: -Math.PI / 2,
      entry: this.entry,
      // Down behind whatever there is, and all of them where he can see them from the door
      hiders: [
        { pos: new THREE.Vector3(-8.0, 0, 1.2), yaw: Math.PI / 2, how: 'peek', floor: true }, // over the end of the nearest desk
        { pos: new THREE.Vector3(-13.2, 0, -4.37), yaw: Math.PI, how: 'duck', floor: true }, // his back to the pillar
        { pos: new THREE.Vector3(-8.68, 0, -5.72), yaw: Math.PI, how: 'duck' },
        { pos: new THREE.Vector3(-3.48, 0, 0.58), yaw: Math.PI, how: 'duck' },
        { pos: new THREE.Vector3(1.72, 0, 0.58), yaw: Math.PI, how: 'hug' },
        { pos: new THREE.Vector3(-9.25, 0, OFF_Z1 - 0.5), yaw: 0, how: 'phone', floor: true } // between the cupboards and the copier
      ],
      wiper: { pos: new THREE.Vector3(-4.2, 0, -5.88), yaw: Math.PI },
      smasher: { pos: new THREE.Vector3(-10.5, 0, -2.95), yaw: 0.35, drive: this.driveAt },
      runner: { from: new THREE.Vector3(-7.4, 0, OFF_Z0 + 1.5), to: new THREE.Vector3(-1.1, 0, OFF_Z0 + 1.62) },
      greeterTalkPos: new THREE.Vector3(OFF_X0 + 3.4, 0, 0.35),
      truck: this.truckParts.group,
      truckDoor: this.truckParts.doorPivot,
      truckGunMount: this.truckParts.gunMount,
      truckGunYaw: this.truckParts.gunYaw,
      truckRig: this.truckParts,
      truckDoorMouth: this.truckParts.doorMouth,
      truckFrom: new THREE.Vector3(BREACH_X, 0, OFF_Z0 - TRUCK_RUN),
      truckTo: new THREE.Vector3(BREACH_X, 0, OFF_Z0 + 3.2),
      // All on the door side of the vehicle — spawning to the west put them
      // inside the hull.
      // A stack fanning out to cover the whole floor, not a queue down one
      // side of the truck. Marks run from the west aisle round to the east
      // wall so they are spread the moment they are through the door.
      agentSpawns: [
        { pos: new THREE.Vector3(BREACH_X - 4.6, 0, OFF_Z0 + 3.1), yaw: Math.PI * 1.18 },
        { pos: new THREE.Vector3(BREACH_X - 2.4, 0, OFF_Z0 + 5.6), yaw: Math.PI * 1.06 },
        { pos: new THREE.Vector3(BREACH_X + 2.6, 0, OFF_Z0 + 1.5), yaw: Math.PI * 0.86 },
        { pos: new THREE.Vector3(BREACH_X + 4.4, 0, OFF_Z0 + 4.2), yaw: Math.PI * 0.76 },
        { pos: new THREE.Vector3(BREACH_X + 1.2, 0, OFF_Z0 + 7.4), yaw: Math.PI * 0.94 },
        { pos: new THREE.Vector3(BREACH_X + 7.4, 0, OFF_Z0 + 6.4), yaw: Math.PI * 0.66 },
        { pos: new THREE.Vector3(BREACH_X - 7.8, 0, OFF_Z0 + 6.8), yaw: Math.PI * 1.3 },
        { pos: new THREE.Vector3(BREACH_X + 5.0, 0, OFF_Z0 + 9.6), yaw: Math.PI * 0.86 }
      ],
      breachBarrier: this.breachBarrier,
      breachColliders: this.breachColliders,
      breachWall: this.breachWall,
      breachRemains: this.breachRemains,
      copier: this.copier,
      copierCollider: this.copierCollider,
      loose: this.loose,
      copierWorker: { pos: new THREE.Vector3(COPIER_X + 0.02, 0, OFF_Z0 + 1.24), yaw: 0 },
      breachColliderIndex: this.breachColliderIndex,
      truckColliders: this.truckColliders,
      exitPanel: this.exitPanel,
      exitPanelLight: this.exitPanelLight,
      exitTrigger: new THREE.Box3(
        new THREE.Vector3(OFF_X1 - 1.4, 0, EXIT_Z0 + 0.1),
        new THREE.Vector3(OFF_X1 - 0.15, 2.2, EXIT_Z1 - 0.1)
      ),
      breachZ: OFF_Z0,
      truckNoseZ: this.truckParts.bounds.z1,
      fires: this.fires
    };
  }

  // ------------------------------------------------------------- materials

  private makeMaterials(): void {
    this.carpetMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([50, 47, 42], 13), 16, 13) });
    this.wallMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([198, 194, 184], 7), 5, 2) });
    this.ceilMat = new THREE.MeshLambertMaterial({ map: makeTex(ceilingTileCanvas(), 16, 13) });
    this.deskMat = new THREE.MeshLambertMaterial({ color: 0x8f7a5e });
    this.darkMetalMat = new THREE.MeshLambertMaterial({ color: 0x3c4148 });
    this.screenMat = new THREE.MeshBasicMaterial({ map: makeTex(spreadsheetCanvas()) });
    this.plasticMat = new THREE.MeshLambertMaterial({ color: 0x24272c });
    this.coolerMat = new THREE.MeshLambertMaterial({ color: 0xd8dde2 });
  }

  // --------------------------------------------------------------- helpers

  private solid(
    w: number, h: number, d: number, x: number, y: number, z: number,
    mat: THREE.Material,
    opts: { occlude?: boolean; surface?: string; collide?: boolean; pierce?: boolean } = {}
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.userData.surface = opts.surface ?? 'concrete';
    if (opts.pierce) mesh.userData.pierce = true;
    this.group.add(mesh);
    this.shootables.push(mesh);
    if (opts.occlude !== false) this.occluders.push(mesh);
    if (opts.collide !== false) {
      const c: Collider = {
        box: new THREE.Box3(
          new THREE.Vector3(x - w / 2, y, z - d / 2),
          new THREE.Vector3(x + w / 2, y + h, z + d / 2)
        )
      };
      if (opts.pierce) c.pierceable = true;
      this.colliders.push(c);
    }
    return mesh;
  }

  private wallX(x0: number, x1: number, z: number, h = WALL_H): void {
    this.solid(Math.abs(x1 - x0), h, T, (x0 + x1) / 2, 0, z, this.wallMat);
  }

  private wallZ(z0: number, z1: number, x: number, h = WALL_H): void {
    this.solid(T, h, Math.abs(z1 - z0), x, 0, (z0 + z1) / 2, this.wallMat);
  }

  private slabAt(x0: number, x1: number, z0: number, z1: number, y: number, mat: THREE.Material): void {
    this.solid(x1 - x0, 0.3, z1 - z0, (x0 + x1) / 2, y, (z0 + z1) / 2, mat, { surface: 'concrete' });
  }

  /** A piece of furniture you can walk into and shoot: its parts are targets, its box a collider. */
  private unit(g: THREE.Group, x: number, z: number, w: number, h: number, d: number, yaw = 0, surface = 'wood'): void {
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    this.group.add(g);
    for (const m of g.children) {
      m.userData.surface = surface;
      this.shootables.push(m);
    }
    const swap = Math.abs(Math.sin(yaw)) > 0.5;
    const hw = (swap ? d : w) / 2;
    const hd = (swap ? w : d) / 2;
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(x - hw, 0, z - hd), new THREE.Vector3(x + hw, h, z + hd)) });
  }

  /** Decorative group: placed, but no collider and not shot at. */
  private place(g: THREE.Object3D, x: number, y: number, z: number, yaw = 0): THREE.Object3D {
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.group.add(g);
    return g;
  }

  /** Breakable pane spanning [a0,a1] along one axis at a fixed cross position. */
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

  /** Monitor: solid shell, glowing face, neck and base. `y` is panel centre. */
  private screen(w: number, h: number, x: number, y: number, z: number, yaw: number, stand = 0.235): void {
    const g = flatMonitor(this.screenMat, w, h, stand);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.group.add(g);
  }

  // --------------------------------------------------------------- corridor

  private buildCorridor(): void {
    this.slabAt(HALL_X0, HALL_X1 + 0.2, HALL_Z0, HALL_Z1, -0.3, this.carpetMat);
    this.slabAt(HALL_X0, HALL_X1 - T / 2, HALL_Z0, HALL_Z1, WALL_H, this.ceilMat); // (stops at the office wall: it used to show through it)
    // Nothing off it — just the two long walls and the end cap
    this.wallX(HALL_X0, HALL_X1, HALL_Z0);
    this.wallX(HALL_X0, HALL_X1, HALL_Z1);
    // The door he came in by, shut behind him
    this.wallZ(HALL_Z0, -DOOR_HW, HALL_X0);
    this.wallZ(DOOR_HW, HALL_Z1, HALL_X0);
    this.solid(T, WALL_H - 2.35, DOOR_HW * 2, HALL_X0, 2.35, 0, this.wallMat, { collide: false });
    const back = this.solid(0.09, 2.3, DOOR_HW * 2 - 0.08, HALL_X0 + 0.1, 0, 0, this.deskMat, { surface: 'wood', occlude: false });
    back.userData.surface = 'wood';
    back.visible = false;
    this.place(doorLeaf(DOOR_HW * 2 - 0.08, 2.3, 0x8f7a5e, 1), HALL_X0 + 0.1, 0, 0);
    for (const dz of [-DOOR_HW, DOOR_HW]) {
      this.solid(0.28, 2.35, 0.1, HALL_X0 + 0.05, 0, dz, this.darkMetalMat, { surface: 'metal', collide: false });
    }
    this.solid(0.28, 0.1, DOOR_HW * 2, HALL_X0 + 0.05, 2.35, 0, this.darkMetalMat, { surface: 'metal', collide: false });


    // Skirting details so eighteen metres of corridor isn't a blank tube
    // One alarm by the door and a couple of vents — a corridor does not have
    // a pull station every four metres.
    this.place(fireAlarm(), HALL_X0 + 2.2, 1.45, HALL_Z0 + T / 2 + 0.03);
    for (const x of [HALL_X0 + 6, HALL_X0 + 13]) {
      this.place(vent(0.55, 0.3), x, 2.55, HALL_Z1 - T / 2 - 0.03, Math.PI);
    }
    for (let x = HALL_X0 + 2; x < HALL_X1; x += 6) {
      const p = scatteredPaper(2, 0.5);
      p.position.set(x, 0, (Math.random() - 0.5) * 2);
      this.group.add(p);
    }

    // Two waiting bays down the length of it, so the walk in is not a bare
    // tube. Both sit tight against a wall — the corridor is only 4.4m across
    // and the player has to be able to get past without catching on anything.
    const bay = (x: number, side: number): void => {
      const wallZ = side < 0 ? HALL_Z0 + T / 2 : HALL_Z1 - T / 2;
      const tz = wallZ - side * 0.42;
      this.place(coffeeTable(), x, 0, tz, side < 0 ? 0 : Math.PI);
      this.colliders.push({
        box: new THREE.Box3(
          new THREE.Vector3(x - 0.55, 0, tz - 0.33),
          new THREE.Vector3(x + 0.55, 0.44, tz + 0.33)
        )
      });
      // Magazines and a mug left on the glass
      const stack = paperStack(5, 0.04);
      stack.position.set(x + 0.24, 0.43, tz);
      stack.rotation.y = Math.random() * Math.PI;
      this.group.add(stack);
      // A plant at each end of the table
      for (const dx of [-0.95, 0.95]) {
        const pot = flowerPot(Math.random() < 0.35 ? 'dying' : 'tall');
        pot.position.set(x + dx, 0, wallZ - side * 0.36);
        pot.rotation.y = Math.random() * Math.PI * 2;
        this.group.add(pot);
        this.colliders.push({
          box: new THREE.Box3(
            new THREE.Vector3(x + dx - 0.2, 0, wallZ - side * 0.36 - 0.2),
            new THREE.Vector3(x + dx + 0.2, 1.1, wallZ - side * 0.36 + 0.2)
          )
        });
      }
    };
    bay(HALL_X0 + 5.5, -1);
    bay(HALL_X0 + 12.5, 1);
    // A bushy one on the far table, and a bin by the office door
    const deskPot = flowerPot('bushy');
    deskPot.position.set(HALL_X0 + 12.2, 0.43, HALL_Z1 - T / 2 - 0.42);
    this.group.add(deskPot);
    const bin = trashCan();
    bin.position.set(HALL_X1 - 1.2, 0, HALL_Z0 + 0.55);
    this.group.add(bin);
    // Something to look at on the long blank stretches
    this.place(wallArt('house'), HALL_X0 + 8.6, 1.95, HALL_Z0 + T / 2 + 0.03, 0);
    this.place(wallArt('newcar'), HALL_X0 + 15.2, 2.0, HALL_Z0 + T / 2 + 0.03, 0);
    this.place(wallArt('peaks'), HALL_X0 + 9.4, 1.95, HALL_Z1 - T / 2 - 0.03, Math.PI);
  }

  // ------------------------------------------------------------ office shell

  private buildOfficeShell(): void {
    this.slabAt(OFF_X0, OFF_X1, OFF_Z0, OFF_Z1, -0.3, this.carpetMat);
    this.slabAt(OFF_X0, OFF_X1, OFF_Z0, OFF_Z1, OFF_H, this.ceilMat);

    // North wall, with the stretch the truck destroys left out — the barrier
    // group fills it after the crash.
    this.wallX(OFF_X0, BREACH_X - BREACH_W / 2, OFF_Z0, OFF_H);
    this.wallX(BREACH_X + BREACH_W / 2, OFF_X1, OFF_Z0, OFF_H);
    // The stretch the truck destroys. Solid like the rest of the building
    // until impact, when the scene hides it and disables its collider.
    this.breachWall = this.solid(BREACH_W, OFF_H, T, BREACH_X, 0, OFF_Z0, this.wallMat);
    this.breachColliderIndex = this.colliders.length - 1;
    this.wallX(OFF_X0, OFF_X1, OFF_Z1, OFF_H);
    // East wall, split round the service door on to the next floor
    this.wallZ(OFF_Z0, EXIT_Z0, OFF_X1, OFF_H);
    this.wallZ(EXIT_Z1, OFF_Z1, OFF_X1, OFF_H);
    this.solid(T, OFF_H - 2.25, EXIT_Z1 - EXIT_Z0, OFF_X1, 2.25, (EXIT_Z0 + EXIT_Z1) / 2, this.wallMat, {
      collide: false
    });
    this.buildExitDoor();
    // West wall, split round the doorway in from the corridor. This is the
    // only wall at x = OFF_X0 — the corridor does not build its own, or the
    // two overlap and leave slivers the player can squeeze through.
    this.wallZ(OFF_Z0, -ENTRY_HW, OFF_X0, OFF_H);
    this.wallZ(ENTRY_HW, OFF_Z1, OFF_X0, OFF_H);
    this.solid(T, OFF_H - ENTRY_TOP, ENTRY_HW * 2, OFF_X0, ENTRY_TOP, 0, this.wallMat, { collide: false });
    this.buildEntryDoor();

    // The same stretch with a hole through it, there once the truck has been
    const left = wallRemains(BREACH_W, OFF_H, T, this.wallMat, HOLE_HW, HOLE_TOP);
    left.group.position.set(BREACH_X, 0, OFF_Z0);
    this.breachBarrier.add(left.group);
    this.breachRemains = left.panel;

    // A shredder against it, and somebody at it when it goes
    this.copier = officeShredder();
    this.copier.position.set(COPIER_X, 0, OFF_Z0 + 0.62);
    this.group.add(this.copier);
    for (const m of this.copier.children) {
      m.userData.surface = 'metal';
      this.shootables.push(m);
    }
    this.copierCollider = { box: new THREE.Box3(new THREE.Vector3(COPIER_X - 0.38, 0, OFF_Z0 + 0.12), new THREE.Vector3(COPIER_X + 0.38, 1.18, OFF_Z0 + 0.96)) };
    this.colliders.push(this.copierCollider);
  }

  /**
   * The way out. Leaf shut and solid — the scene gates the level change on a
   * trigger in front of it rather than on walking through — with a status
   * panel overhead that stays red until the last agent is down.
   */
  private buildExitDoor(): void {
    const cz = (EXIT_Z0 + EXIT_Z1) / 2;
    const w = EXIT_Z1 - EXIT_Z0;
    for (const z of [EXIT_Z0, EXIT_Z1]) {
      this.solid(0.3, 2.25, 0.1, OFF_X1, 0, z, this.darkMetalMat, { surface: 'metal', collide: false });
    }
    this.solid(0.3, 0.1, w, OFF_X1, 2.25, cz, this.darkMetalMat, { surface: 'metal', collide: false });
    // (the solid leaf is the collider and the target; what's drawn is the panelled door)
    const leaf = this.solid(0.1, 2.2, w - 0.06, OFF_X1 - 0.14, 0, cz, this.deskMat, { surface: 'wood' });
    leaf.userData.surface = 'wood';
    leaf.visible = false;
    this.place(doorLeaf(w - 0.06, 2.2, 0x8f7a5e, -1), OFF_X1 - 0.14, 0, cz);

    this.exitPanel = new THREE.MeshStandardMaterial({
      color: 0x2a0a0a,
      emissive: 0xff2b1c,
      emissiveIntensity: 1.6
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.3, w * 0.82), this.exitPanel);
    panel.position.set(OFF_X1 - 0.26, 2.62, cz);
    this.group.add(panel);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, w * 0.9), this.darkMetalMat);
    hood.position.set(OFF_X1 - 0.21, 2.82, cz);
    this.group.add(hood);
    this.exitPanelLight = new THREE.PointLight(0xff3b28, 4.5, 5, 1.9);
    this.exitPanelLight.position.set(OFF_X1 - 0.72, 2.5, cz);
    this.group.add(this.exitPanelLight);
  }

  /**
   * The way in: a steel door in a steel frame, shut. Built round its slot (a
   * hole right through it, trimmed both sides), with a plate behind the slot
   * that runs in two rails, and two bolts and a chain on the back. It hangs
   * in a group of its own at the hinge, and stays out of the merge.
   */
  private buildEntryDoor(): void {
    const steel = std(0x9aa0a6, 0.35, 0.75);
    const paint = std(0x3d4a50, 0.5, 0.35);
    const dark = std(0x2b3338, 0.55, 0.35);
    for (const s of [-1, 1]) {
      this.solid(0.3, ENTRY_TOP, 0.1, OFF_X0, 0, s * ENTRY_HW, this.darkMetalMat, { surface: 'metal', collide: false });
    }
    this.solid(0.3, 0.1, ENTRY_HW * 2 + 0.1, OFF_X0, ENTRY_TOP - 0.04, 0, this.darkMetalMat, { surface: 'metal', collide: false });

    const t = 0.05;
    // Stops round it, this side: it opens the other way
    const sx = LEAF_X - t / 2 - 0.031;
    const sw = ENTRY_HW - 0.04 - (LEAF_W / 2 - 0.012);
    for (const s of [-1, 1]) this.solid(0.024, ENTRY_TOP - 0.03, sw, sx, 0, s * (ENTRY_HW - 0.04 - sw / 2), this.darkMetalMat, { surface: 'metal', collide: false });
    this.solid(0.024, 0.05, ENTRY_HW * 2 - 0.06, sx, ENTRY_TOP - 0.075, 0, this.darkMetalMat, { surface: 'metal', collide: false });
    const leaf = new THREE.Group();
    leaf.position.set(LEAF_X, 0, LEAF_W / 2);
    const H = ENTRY_TOP - 0.05;
    const mid = -LEAF_W / 2;
    const y0 = SLOT_Y - SLOT_H / 2;
    const y1 = SLOT_Y + SLOT_H / 2;
    const k = new Kit();
    // The leaf, in four pieces round the slot
    k.box(t, y0 - 0.01, LEAF_W, paint, 0, 0.01 + (y0 - 0.01) / 2, mid);
    k.box(t, H - y1, LEAF_W, paint, 0, (H + y1) / 2, mid);
    const side = (LEAF_W - SLOT_W) / 2;
    for (const s of [-1, 1]) k.box(t, SLOT_H, side, paint, 0, SLOT_Y, mid + s * (SLOT_W + side) / 2);
    for (const s of [-1, 1]) {
      const fx = s * (t / 2 + 0.005);
      // A pressed border, a kick plate, rivets down the edges
      for (const dz of [-1, 1]) k.box(0.01, H - 0.06, 0.05, dark, fx, H / 2 + 0.01, mid + dz * (LEAF_W / 2 - 0.035));
      for (const y of [0.045, H - 0.02]) k.box(0.01, 0.05, LEAF_W - 0.02, dark, fx, y, mid);
      k.box(0.006, 0.26, LEAF_W - 0.14, steel, s * (t / 2 + 0.003), 0.21, mid);
      for (const dz of [-1, 1]) for (let i = 0; i < 8; i++) k.cyl(0.009, 0.011, 0.007, steel, s * (t / 2 + 0.012), 0.12 + i * ((H - 0.24) / 7), mid + dz * (LEAF_W / 2 - 0.035), 0, 0, Math.PI / 2, 8);
      // The slot's trim
      for (const dy of [-1, 1]) k.box(0.012, 0.022, SLOT_W + 0.044, steel, s * (t / 2 + 0.005), SLOT_Y + dy * (SLOT_H / 2 + 0.011), mid);
      for (const dz of [-1, 1]) k.box(0.012, SLOT_H, 0.022, steel, s * (t / 2 + 0.005), SLOT_Y, mid + dz * (SLOT_W / 2 + 0.011));
      // A lever on a plate, a lock over it
      const hz = -LEAF_W + 0.1;
      k.round(0.012, 0.2, 0.055, 0.005, steel, s * (t / 2 + 0.006), 1.05, hz);
      k.cyl(0.01, 0.01, 0.05, steel, s * (t / 2 + 0.03), 1.08, hz, 0, 0, Math.PI / 2, 10);
      k.cyl(0.01, 0.01, 0.13, steel, s * (t / 2 + 0.055), 1.08, hz + 0.055, Math.PI / 2, 0, 0, 10);
      k.cyl(0.017, 0.017, 0.014, steel, s * (t / 2 + 0.008), 1.24, hz, 0, 0, Math.PI / 2, 16);
      k.box(0.004, 0.016, 0.004, dark, s * (t / 2 + 0.016), 1.24, hz);
    }
    // The plate's rails on the back, and the bolts' brackets and keeps
    for (const dy of [-1, 1]) k.box(0.02, 0.014, SLOT_W * 2 + 0.16, dark, t / 2 + 0.018, SLOT_Y + dy * (SLOT_H / 2 + 0.03), mid + 0.15);
    for (const y of [0.55, 1.86]) for (const dz of [0.1, 0.24]) k.box(0.03, 0.05, 0.02, dark, t / 2 + 0.018, y, -LEAF_W + dz);
    // Hinges
    for (const y of [0.3, 1.1, H - 0.3]) k.cyl(0.014, 0.014, 0.13, steel, 0, y, 0.008, 0, 0, 0, 10);
    k.build(leaf);

    const plate = new THREE.Group();
    {
      const p = new Kit();
      p.box(0.006, SLOT_H + 0.05, SLOT_W + 0.07, steel, 0, 0, 0);
      p.box(0.03, 0.03, 0.016, dark, 0.016, 0, -0.1);
      p.build(plate);
    }
    plate.position.set(t / 2 + 0.016, SLOT_Y, mid);
    leaf.add(plate);
    const bolt = (y: number): THREE.Group => {
      const b = new Kit();
      b.cyl(0.009, 0.009, 0.24, steel, 0, 0, 0, Math.PI / 2, 0, 0, 10);
      b.cyl(0.006, 0.006, 0.045, steel, 0.02, 0, 0.04, 0, 0, Math.PI / 2, 8);
      const g = b.build();
      g.position.set(t / 2 + 0.02, y, -LEAF_W + 0.11);
      leaf.add(g);
      return g;
    };
    const top = bolt(1.86);
    const low = bolt(0.55);
    const sign = this.signBoard('STAFF ONLY', 0.36, 0.1);
    sign.position.set(-0.018, 1.86, mid);
    sign.rotation.y = -Math.PI / 2;
    leaf.add(sign);
    const handle = new THREE.Object3D();
    handle.position.set(t / 2 + 0.055, 1.08, -LEAF_W + 0.16);
    leaf.add(handle);
    this.group.add(leaf);
    leaf.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.userData.surface = 'metal';
      this.shootables.push(m);
    });
    this.entry = {
      leaf,
      swing: (u) => (leaf.rotation.y = -1.83 * u),
      slide: (u) => (plate.position.z = mid + 0.34 * u),
      bolts: (a, b) => {
        top.position.z = -LEAF_W + 0.11 + 0.09 * a;
        low.position.z = -LEAF_W + 0.11 + 0.09 * b;
      },
      handle,
      slot: new THREE.Vector3(LEAF_X, SLOT_Y, 0),
      knock: new THREE.Vector3(LEAF_X - t / 2, 1.41, -0.13),
      collider: { box: new THREE.Box3(new THREE.Vector3(OFF_X0 - 0.1, 0, -ENTRY_HW), new THREE.Vector3(OFF_X0 + 0.12, ENTRY_TOP, ENTRY_HW)) }
    };
  }

  // ------------------------------------------------------------------ desks

  /** One workstation: desk, monitor, keyboard, chair and a bit of clutter. */
  private workstation(x: number, z: number, yaw: number): void {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    this.group.add(g);

    // The desk on its frame (local: runs along X, occupant on the −Z side)
    const desk = workDesk(1.9, 0.85, 0.72);
    for (const m of desk.children) {
      m.userData.surface = 'wood';
      this.shootables.push(m);
    }
    g.add(desk);
    // World-space collider (yaw is a quarter turn or none)
    const swap = Math.abs(Math.sin(yaw)) > 0.5;
    const hw = (swap ? 0.85 : 1.9) / 2;
    const hd = (swap ? 1.9 : 0.85) / 2;
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(x - hw, 0, z - hd), new THREE.Vector3(x + hw, 0.72, z + hd))
    });

    // Monitor at the back of the desk, facing the occupant
    const mz = z + Math.cos(yaw) * 0.26;
    const mx = x - Math.sin(yaw) * 0.26;
    this.screen(0.56, 0.36, mx, 0.72 + 0.055 + 0.18, mz, Math.PI - yaw);
    // Keyboard, mouse on its mat, the tower under the desk turned to the sitter
    const kb = keyboardSet();
    kb.position.set(-0.04, 0.72, -0.27);
    kb.rotation.y = (Math.random() - 0.5) * 0.12;
    g.add(kb);
    const tower = towerCase();
    tower.position.set(-0.58, 0, 0.13);
    tower.rotation.y = Math.PI / 2;
    g.add(tower);
    // A mug, a pen pot with pens in it, sticky notes on the desk and the bezel
    if (Math.random() < 0.65) {
      const cup = mug([0x2f6f9e, 0xb4463c, 0x3f8a55, 0xe8e4da, 0x222428][Math.floor(Math.random() * 5)]);
      cup.position.set(0.66 + Math.random() * 0.12, 0.72, -0.31);
      cup.rotation.y = Math.random() * Math.PI * 2;
      g.add(cup);
    }
    {
      const k = new Kit();
      k.cyl(0.034, 0.03, 0.1, std(0x1b1c1f, 0.5), 0.78, 0.77, 0.28, 0, 0, 0, 12);
      [0x1a3a9a, 0xb01a14, 0x141518, 0xe8e8e0].forEach((c, i) =>
        k.cyl(0.004, 0.004, 0.14, std(c, 0.4), 0.78 + Math.cos(i * 1.6) * 0.012, 0.83, 0.28 + Math.sin(i * 1.6) * 0.012, Math.cos(i * 1.6) * 0.2, 0, Math.sin(i * 1.6) * 0.2, 6)
      );
      const note = std([0xf0e04a, 0xf28fb0, 0x8fd0f2][Math.floor(Math.random() * 3)], 0.9);
      k.box(0.075, 0.02, 0.075, note, 0.36, 0.73, -0.22, 0, 0.3, 0);
      k.box(0.06, 0.06, 0.002, note, 0.25, 1.09, 0.243, 0, 0, 0.15);
      k.build(g);
    }

    // Desk clutter — paper, a can, a snack, sometimes a mug
    const pap = paperStack(4 + Math.floor(Math.random() * 4));
    const papSide = Math.random() < 0.5 ? -1 : 1;
    pap.position.set(0.62 * papSide, 0.72, 0.1);
    pap.rotation.y = Math.random();
    g.add(pap);
    const phone = deskPhone();
    phone.position.set(-0.64 * papSide, 0.72, 0.14);
    phone.rotation.y = Math.PI + (Math.random() - 0.5) * 0.5;
    g.add(phone);
    if (Math.random() < 0.7) {
      const can = sodaCan();
      can.position.set(-0.5 + Math.random() * 0.3, 0.72, -0.06);
      g.add(can);
    }
    if (Math.random() < 0.75) {
      const kinds = ['nutbar', 'gumdrops', 'cakes', 'jerky'] as const;
      const s = snack(kinds[Math.floor(Math.random() * kinds.length)]);
      s.position.set(0.24 + Math.random() * 0.4, 0.72, -0.1);
      s.rotation.z = Math.PI / 2; // lying flat
      s.position.y = 0.72 + 0.03;
      s.rotation.y = Math.random() * Math.PI;
      g.add(s);
    }
    if (Math.random() < 0.5) {
      const c = chipsBox();
      c.position.set(-0.3, 0.72, 0.22);
      c.rotation.z = Math.PI / 2;
      c.position.y = 0.72 + 0.085;
      g.add(c);
    }

    // Chair, tucked in
    const chair = new THREE.Object3D();
    chair.position.set(x - Math.sin(yaw) * -0.78, 0, z + Math.cos(yaw) * -0.78);
    chair.rotation.y = yaw + Math.PI;
    this.chairs.add(chair.position.x, chair.position.z, chair.rotation.y);
  }

  private buildDesks(): void {
    // Four rows of paired desks, all facing north — no cubicle panels
    for (const z of [-5.1, 1.2]) {
      for (const x of [-9.4, -4.2, 1.0]) this.workstation(x, z, 0);
    }
    for (const x of [-9.4, -4.2]) this.workstation(x, -9.4, 0);
    // A short row along the east side, turned a quarter
    for (const z of [-9.4, -6.4]) this.workstation(9.6, z, Math.PI / 2);
  }

  // -------------------------------------------------------------- breakroom

  private buildBreakroom(): void {
    const gap0 = 4.2; // doorway in the west partition
    const gap1 = 5.6;
    // West partition: waist-high below, glazed above, so you can see in
    this.solid(T, 1.05, gap0 - BR_Z0, BR_X0, 0, (BR_Z0 + gap0) / 2, this.wallMat);
    this.glass('z', BR_Z0, gap0, BR_X0, 1.05, 1.5);
    this.solid(T, OFF_H - 2.55, gap0 - BR_Z0, BR_X0, 2.55, (BR_Z0 + gap0) / 2, this.wallMat, { collide: false });
    this.solid(T, OFF_H, OFF_Z1 - gap1, BR_X0, 0, (gap1 + OFF_Z1) / 2, this.wallMat);
    this.solid(T, OFF_H - 2.35, gap1 - gap0, BR_X0, 2.35, (gap0 + gap1) / 2, this.wallMat, { collide: false });
    // North partition, also glazed above the counter line
    this.solid(OFF_X1 - BR_X0, 1.05, T, (BR_X0 + OFF_X1) / 2, 0, BR_Z0, this.wallMat);
    this.glass('x', BR_X0, OFF_X1, BR_Z0, 1.05, 1.5);
    this.solid(OFF_X1 - BR_X0, OFF_H - 2.55, T, (BR_X0 + OFF_X1) / 2, 2.55, BR_Z0, this.wallMat, { collide: false });

    this.place(breakTable(), 9.0, 0, 5.4);

    // Machines against the east wall, backs to it
    // Backs to the east wall, fronts facing WEST into the room
    for (const vz of [4.0, 5.6]) {
      const m = this.place(vendingMachine(), OFF_X1 - 0.5, 0, vz, Math.PI / 2) as THREE.Group;
      breakableVendingGlass(m, OFF_X1 - 0.5, vz, Math.PI / 2, this.parts());
      this.colliders.push({
        box: new THREE.Box3(new THREE.Vector3(OFF_X1 - 0.95, 0, vz - 0.5), new THREE.Vector3(OFF_X1 - 0.05, 1.95, vz + 0.5))
      });
    }
    // Counter run along the south wall: units below, cupboards above
    const counterZ = OFF_Z1 - 0.42;
    this.unit(sideboard(5.2, 0.9, 0.62, 0x8f7a5e, 6), 9.6, counterZ, 5.2, 0.9, 0.62);
    // The worktop over them, its front edge rounded down, an upstand against the wall
    {
      const k = new Kit();
      const worktop = std(0x3b3f45, 0.45, 0.1);
      k.box(5.3, 0.04, 0.68, worktop, 9.6, 0.92, counterZ);
      k.round(5.3, 0.05, 0.04, 0.018, worktop, 9.6, 0.915, counterZ - 0.33);
      k.box(5.3, 0.1, 0.02, worktop, 9.6, 0.99, counterZ + 0.33);
      k.build(this.group);
    }
    this.place(wallCupboards(2.4), 8.4, 1.86, counterZ + 0.14, 0);
    this.place(wallCupboards(1.6), 11.2, 1.86, counterZ + 0.14, 0);

    // Sink, with somebody's washing up still in it
    // yaw PI puts the tap at the back against the wall, bowl open to the room
    this.place(kitchenSink(), 8.2, 0.94, counterZ, Math.PI);
    // Counter is against the SOUTH wall, so everything on it faces NORTH
    this.place(microwave(), 11.2, 0.94, counterZ - 0.02, 0);
    this.place(coffeeMachine(), 11.95, 0.94, counterZ + 0.02, Math.PI);

    // Dirty plates and mugs stacked beside the sink
    const plateMat = new THREE.MeshLambertMaterial({ color: 0xe8e6de });
    for (let i = 0; i < 4; i++) {
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.105, 0.014, 16), plateMat);
      pl.position.set(9.35, 0.95 + i * 0.016, counterZ - 0.06);
      pl.rotation.y = Math.random();
      this.group.add(pl);
    }
    for (const [mx, mc] of [[9.7, 0x2f6f9e], [9.95, 0xb4463c], [10.2, 0x3f8a55]] as const) {
      this.place(mug(mc), mx, 0.94, counterZ + 0.08, Math.random() * Math.PI * 2);
    }
    // Snacks left out on the counter
    for (const [sx, k] of [[10.0, 'cakes'], [10.3, 'nutbar'], [10.6, 'jerky']] as const) {
      this.place(snack(k as 'cakes'), sx, 0.94, counterZ - 0.1, Math.random());
    }
    const cb = chipsBox();
    cb.position.set(7.4, 0.94 + 0.085, counterZ - 0.08);
    cb.rotation.z = Math.PI / 2;
    this.group.add(cb);
    this.place(trashCan(), 6.6, 0, counterZ - 0.1);
  }

  // --------------------------------------------------------------- services

  private buildServices(): void {
    // Water cooler on the south wall, straight ahead from the door — in
    // frame for the opening, and still tucked against a wall.
    this.waterCooler(-5.6, OFF_Z1 - 0.55);

    // Printers, backs to the wall, controls facing the room
    this.place(mfp(), -13.0, 0, OFF_Z0 + 0.75, Math.PI);
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(-13.4, 0, OFF_Z0 + 0.4), new THREE.Vector3(-12.6, 1.2, OFF_Z0 + 1.15))
    });
    this.place(mfp(), 11.4, 0, OFF_Z0 + 0.75, Math.PI);
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(11.0, 0, OFF_Z0 + 0.4), new THREE.Vector3(11.8, 1.2, OFF_Z0 + 1.15))
    });

    const cab = (x: number, z: number, yaw: number, drawers = 4): void => {
      this.place(fileCabinet(0.6, 1.45, 1.8, drawers), x, 0, z, yaw);
      const swap = Math.abs(Math.sin(yaw)) > 0.5;
      const hw = (swap ? 1.8 : 0.6) / 2;
      const hd = (swap ? 0.6 : 1.8) / 2;
      this.colliders.push({
        box: new THREE.Box3(new THREE.Vector3(x - hw, 0, z - hd), new THREE.Vector3(x + hw, 1.45, z + hd))
      });
      const shell = new THREE.Mesh(new THREE.BoxGeometry(hw * 2, 1.45, hd * 2), this.darkMetalMat);
      shell.position.set(x, 0.725, z);
      shell.visible = false;
      shell.userData.surface = 'metal';
      this.group.add(shell);
      this.shootables.push(shell);
      this.occluders.push(shell);
    };
    // West wall: backs to it, drawers opening east into the room
    cab(OFF_X0 + 0.42, -6.4, Math.PI);
    cab(OFF_X0 + 0.42, -4.4, Math.PI);
    // East wall: drawers opening west
    cab(OFF_X1 - 0.42, -7.6, 0);
    cab(OFF_X1 - 0.42, -5.6, 0);
    // North wall, well clear of the breach: drawers opening south
    cab(-8.5, OFF_Z0 + 0.42, Math.PI / 2, 3);
    cab(-6.5, OFF_Z0 + 0.42, Math.PI / 2, 3);

    // Vents and fire alarms — the alarms do nothing
    for (const [x, z, yaw] of [
      [-11, OFF_Z0 + T / 2, 0], [8, OFF_Z0 + T / 2, 0],
      [-6, OFF_Z1 - T / 2, Math.PI], [2, OFF_Z1 - T / 2, Math.PI],
      [OFF_X0 + T / 2, -8, Math.PI / 2]
    ] as const) {
      this.place(fireAlarm(), x, 1.45, z, yaw);
    }
    for (const [x, z, yaw] of [
      [-12, OFF_Z0 + T / 2, 0], [-3, OFF_Z0 + T / 2, 0],
      [-9, OFF_Z1 - T / 2, Math.PI], [4, OFF_Z1 - T / 2, Math.PI],
      [OFF_X0 + T / 2, 3, Math.PI / 2], [OFF_X1 - T / 2, -2, -Math.PI / 2]
    ] as const) {
      this.place(vent(0.62, 0.34), x, 3.1, z, yaw);
    }
    for (const [x, z] of [[-8, -2], [2, -2], [-8, 5], [5, 0]] as const) {
      const v = vent(0.7, 0.7);
      v.position.set(x, OFF_H - 0.02, z);
      v.rotation.x = Math.PI / 2;
      this.group.add(v);
    }

    // Floor dressing
    for (const [x, z] of [[-6.5, -2.2], [3.4, -8.6], [-11.5, 3.0]] as const) {
      const c = spilledCoffee();
      c.position.set(x, 0, z);
      this.group.add(c);
    }
    for (const [k, x, z] of [['persuade', -7.2, -8.9], ['scamming', 2.6, 4.2], ['comic', -12.0, 5.0]] as const) {
      const b = book(k as 'persuade');
      b.position.set(x, 0, z);
      b.rotation.y = Math.random() * Math.PI;
      this.group.add(b);
    }
    this.place(trashCan(), -10.6, 0, -2.4);
    this.place(trashCan(), 4.2, 0, -2.4);
    this.place(trashCan(), -14.6, 0, 6.6);

    this.buildWallArt();
    this.buildSouthSide();
    this.buildDataPurge();
  }

  /**
   * What the floor's been doing since it heard: getting rid of everything.
   * PCs on their sides with the covers off, drives in a heap by whoever's
   * got the hammer, boxes of files along the wall by the shredder.
   */
  private buildDataPurge(): void {
    const { x, z } = this.driveAt;
    const put = (g: THREE.Object3D, px: number, py: number, pz: number, yaw: number, roll = 0): void => {
      g.position.set(px, py, pz);
      g.rotation.set(0, yaw, roll, 'YXZ');
      this.group.add(g);
    };
    // The one he's on, and the ones he's been through
    put(hardDrive(true), x, 0, z, 0.3);
    for (const [dx, dz, yaw, broken] of [[0.34, -0.12, 1.1, true], [0.46, 0.1, -0.4, true], [0.3, 0.26, 2.2, true], [0.55, -0.16, 0.2, true], [-0.34, -0.1, 0.5, false], [-0.38, 0.14, 1.9, false], [-0.37, -0.09, -0.3, false]] as const) {
      put(hardDrive(broken), x + dx, dx === -0.37 ? 0.026 : 0, z + dz, yaw);
    }
    // The PCs they came out of, over on their sides
    for (const [px, pz, yaw] of [[-12.25, -3.5, 0.5], [-11.95, -4.2, -0.3]] as const) {
      const pc = towerCase();
      put(pc, px, 0.1, pz, yaw, Math.PI / 2);
    }
    // Files: boxes of them by the cabinets, and more waiting their turn by the shredder (which go when the wall does)
    for (const [bx, y, bz, yaw, open] of [[-5.35, 0, OFF_Z0 + 0.5, -0.12, false], [-5.33, 0.27, OFF_Z0 + 0.48, 0.1, true], [-9.9, 0, 2.35, 0.2, true], [COPIER_X - 0.95, 0, OFF_Z0 + 0.5, 0.06, true], [COPIER_X - 1.48, 0, OFF_Z0 + 0.48, 0.16, false], [COPIER_X - 1.46, 0.27, OFF_Z0 + 0.5, -0.1, true]] as const) {
      const box = archiveBox(open);
      put(box, bx, y, bz, yaw);
      const c: Collider = { box: new THREE.Box3(new THREE.Vector3(bx - 0.2, y, bz - 0.17), new THREE.Vector3(bx + 0.2, y + 0.27, bz + 0.17)) };
      this.colliders.push(c);
      if (bx > -3) this.loose.push({ group: box, collider: c });
    }
    for (const [px, pz, n, r] of [[COPIER_X - 0.9, OFF_Z0 + 1.6, 7, 0.8], [-6.2, OFF_Z0 + 1.4, 6, 0.9], [-12.0, -2.6, 5, 0.7], [-10.2, 2.9, 5, 0.6]] as const) {
      const p = scatteredPaper(n, r);
      p.position.set(px, 0, pz);
      this.group.add(p);
    }
  }

  /** Motivational tat and a few landscapes, hung round the floor. */
  private buildWallArt(): void {
    const hang = (k: Parameters<typeof wallArt>[0], x: number, y: number, z: number, yaw: number): void => {
      this.place(wallArt(k), x, y, z, yaw);
    };
    // South wall — the side the player looks down from the door
    hang('together', -1.5, 2.0, OFF_Z1 - T / 2 - 0.03, Math.PI);
    hang('dial', -10.5, 1.95, OFF_Z1 - T / 2 - 0.03, Math.PI);
    hang('coast', 3.2, 1.95, OFF_Z1 - T / 2 - 0.03, Math.PI);
    // North wall, clear of the breach
    hang('dunes', -12.5, 1.95, OFF_Z0 + T / 2 + 0.03, 0);
    hang('peaks', 9.0, 1.95, OFF_Z0 + T / 2 + 0.03, 0);
    // East wall
    hang('dunes', OFF_X1 - T / 2 - 0.03, 1.95, -4.6, -Math.PI / 2);
    // Beside the corridor door
    hang('peaks', OFF_X0 + T / 2 + 0.03, 1.95, -3.4, Math.PI / 2);
  }

  /**
   * The south half was bare. A third printer, a copy bay, plants and a run
   * of storage, so the side the player faces from the door has something in
   * it besides carpet.
   */
  private buildSouthSide(): void {
    // Copy bay against the south wall
    this.place(mfp(), -8.0, 0, OFF_Z1 - 0.7, 0);
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(-8.4, 0, OFF_Z1 - 1.1), new THREE.Vector3(-7.6, 1.2, OFF_Z1 - 0.3))
    });
    this.unit(sideboard(2.2, 0.92, 0.6, 0x8f7a5e, 4), -11.2, OFF_Z1 - 0.5, 2.2, 0.92, 0.6);
    const rm = paperStack(9);
    rm.position.set(-11.2, 0.92, OFF_Z1 - 0.5);
    this.group.add(rm);
    for (const [bx, bz] of [[-10.6, OFF_Z1 - 0.55], [-11.8, OFF_Z1 - 0.45]] as const) {
      const bx2 = chipsBox();
      bx2.position.set(bx, 0.92, bz);
      bx2.rotation.y = Math.random() * Math.PI;
      this.group.add(bx2);
    }
    // Storage cupboards down the south-west corner
    this.place(wallCupboards(2.0), -13.8, 1.85, OFF_Z1 - T / 2 - 0.18, Math.PI);
    // A couple of low units breaking up the floor
    for (const [ux, uz] of [[-3.2, OFF_Z1 - 0.6], [1.0, OFF_Z1 - 0.6]] as const) {
      this.unit(sideboard(1.6, 0.78, 0.5, 0x8f7a5e, 2), ux, uz, 1.6, 0.78, 0.5);
      const b = book(Math.random() < 0.5 ? 'persuade' : 'comic');
      b.position.set(ux + 0.3, 0.78, uz);
      b.rotation.y = Math.random() * Math.PI;
      this.group.add(b);
    }
  }

  /** Cooler against the south wall, taps and bottle facing into the room. */
  private waterCooler(x: number, z: number): void {
    // Taps to the room (north): the prop's front is +Z
    const g = waterCoolerDetailed();
    g.position.set(x, 0, z);
    g.rotation.y = Math.PI;
    this.group.add(g);
    for (const m of g.children) {
      m.userData.surface = 'metal';
      this.shootables.push(m);
    }
    this.colliders.push({
      box: new THREE.Box3(new THREE.Vector3(x - 0.21, 0, z - 0.21), new THREE.Vector3(x + 0.21, 1.51, z + 0.21))
    });
  }

  // ------------------------------------------------------------------ truck

  private buildTruck(): void {
    this.truckParts = breachTruck();
    const truck = this.truckParts.group;
    // Outside until the scene drives it in
    truck.position.set(BREACH_X, 0, OFF_Z0 - TRUCK_RUN);
    this.group.add(truck);
    // Every panel of it stops a bullet (not its headlights' beams)
    truck.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.fx) return;
      m.userData.surface = 'metal';
      this.shootables.push(m);
      this.occluders.push(m);
    });

    // Where it ends up is solid: nobody walks through a truck. Built for the
    // parked pose and pushed into the live set once it has stopped.
    const b = this.truckParts.bounds;
    const tx = BREACH_X;
    const tz = OFF_Z0 + 3.2;
    this.truckColliders.push({
      box: new THREE.Box3(
        new THREE.Vector3(tx - b.hw, 0, tz + b.z0),
        new THREE.Vector3(tx + b.hw, b.top, tz + b.z1)
      )
    });

    // The wreck of the wall, hidden until there is one: heaps either side of
    // the truck and behind it, slabs lying about where they were thrown
    this.breachBarrier.visible = false;
    this.group.add(this.breachBarrier);
    const heap = (x: number, z: number, w: number, d: number, h: number): void => {
      const r = rubbleHeap(w, d, h);
      r.position.set(x, 0, z);
      this.breachBarrier.add(r);
    };
    heap(BREACH_X - 2.25, OFF_Z0 + 0.3, 1.7, 1.5, 0.75);
    heap(BREACH_X + 2.3, OFF_Z0 + 0.35, 1.6, 1.6, 0.8);
    heap(BREACH_X, OFF_Z0 - 0.9, 3.6, 1.4, 0.95);
    for (const [x, z, s, tilt] of [[-2.5, 1.5, 0.8, 0.3], [-3.3, 0.8, 0.6, -0.4], [3.1, 1.2, 0.7, 0.25], [2.1, 2.4, 0.5, 0.1], [-1.9, 2.9, 0.45, 0.08]] as const) {
      const slab = wallSlab(s);
      slab.position.set(BREACH_X + x, 0.09 + Math.abs(tilt) * 0.2, OFF_Z0 + z);
      slab.rotation.set(-Math.PI / 2 + tilt, 0, x * 7);
      this.breachBarrier.add(slab);
    }

    // What its tyres left on the carpet, braking
    const skid = new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 5.2).rotateX(-Math.PI / 2), skid);
      m.position.set(BREACH_X + s * 1.13, 0.012, OFF_Z0 + 2.7);
      this.breachBarrier.add(m);
    }

    // Something burning in it either side, each with its light. (These jump
    // the queue for the level's dozen real lights: see LightBudget)
    for (const s of [-1, 1]) {
      const at = new THREE.Vector3(BREACH_X + s * 2.2, 0.62, OFF_Z0 + 0.15);
      this.fires.push({ at, size: s < 0 ? 0.62 : 0.5 });
      const glow = new THREE.PointLight(0xff7a2a, 5.5, 8, 1.7);
      glow.position.set(at.x, 1.0, at.z + 0.5);
      glow.userData.priority = 12;
      glow.userData.fire = true;
      this.breachBarrier.add(glow);
    }
    // Its headlights on the floor in front of it, once it's in
    const head = new THREE.PointLight(0xffefcc, 13, 10, 1.5);
    head.position.set(BREACH_X, 1.3, OFF_Z0 + 3.2 + b.z1 + 1.5);
    head.userData.priority = 12;
    this.breachBarrier.add(head);

    // Colliders that seal the breach — added to the live set after the crash
    for (const [cx, cz, cw, cd] of [
      [BREACH_X - 2.55, OFF_Z0 + 0.25, 1.9, 1.5],
      [BREACH_X + 2.55, OFF_Z0 + 0.25, 1.9, 1.5],
      [BREACH_X, OFF_Z0 - 0.9, 7.4, 1.4]
    ] as const) {
      this.breachColliders.push({
        box: new THREE.Box3(
          new THREE.Vector3(cx - cw / 2, 0, cz - cd / 2),
          new THREE.Vector3(cx + cw / 2, 2.6, cz + cd / 2)
        )
      });
    }
  }

  // ------------------------------------------------------------- lighting

  private buildLighting(): void {
    const g = this.group;
    const lampLens = std(0xf2f2ea, 0.6, 0, { emissive: 0xfff6e0, emissiveIntensity: 1.4 });
    g.add(new THREE.AmbientLight(0x4a4436, 0.95));
    g.add(new THREE.HemisphereLight(0xa39a86, 0x2a2620, 0.6));

    const addLight = (x: number, z: number, intensity = 8, dist = 12, ceil = WALL_H): void => {
      const l = new THREE.PointLight(0xfff2dc, intensity, dist, 1.6);
      l.position.set(x, ceil - 0.35, z);
      g.add(l);
      // A suspended batten: the steel body, its end caps, two lit diffusers
      // either side of a centre louvre, hung on a pair of wires
      const k = new Kit();
      const body = std(0xd8dad6, 0.5, 0.2);
      const y = ceil - 0.23;
      k.round(1.34, 0.07, 0.32, 0.015, body, x, y + 0.01, z);
      for (const s of [-1, 1]) {
        k.add(new THREE.PlaneGeometry(1.22, 0.11), lampLens, x, y - 0.0255, z + s * 0.075, Math.PI / 2);
        k.box(1.24, 0.012, 0.008, body, x, y - 0.03, z + s * 0.135);
        k.box(0.004, 0.24, 0.004, this.darkMetalMat, x + s * 0.5, ceil - 0.1, z);
        k.box(0.06, 0.012, 0.06, this.darkMetalMat, x + s * 0.5, ceil - 0.006, z);
      }
      k.box(1.24, 0.03, 0.02, body, x, y - 0.035, z);
      for (let i = 0; i < 9; i++) k.box(0.004, 0.026, 0.3, body, x - 0.6 + i * 0.15, y - 0.032, z);
      k.build(g);
    };


    // Corridor — a run of fixtures, one of them failing
    for (let x = HALL_X0 + 3; x < HALL_X1; x += 4.5) addLight(x, 0, 6, 9);
    this.flickering.push(new FlickeringLight(g, new THREE.Vector3(HALL_X1 - 3.4, WALL_H - 0.35, 0), 7, 8));

    // Office floor
    for (const z of [-10, -5, 0, 5]) {
      for (const x of [-12, -6, 0, 6, 11]) addLight(x, z, 9, 15, OFF_H);
    }
    addLight(9.5, 5.5, 7, 12, OFF_H); // breakroom
  }

  // -------------------------------------------------------------- dressing

  /**
   * The floor was a carpet the size of a car park with eleven desks on it.
   * Structural columns (cover, when the Bureau is through the wall), windows
   * with the blinds down along the outside wall, department signs hung from
   * the ceiling, walkway carpet down the two long aisles, a stand-up corner
   * with a whiteboard, plants in the corners and a skirting board round it
   * all. Everything is kept off the aisles the staff and the agents walk, and
   * off the marks the agents run to.
   */
  private buildDressing(): void {
    // Columns, clad to match the walls, with a dark plinth
    const plinthMat = new THREE.MeshLambertMaterial({ color: 0x2c2a27 });
    for (const [cx, cz] of [[-13.2, -5.1], [-6.8, -3.05], [-6.8, 1.2], [-1.6, 1.2]] as const) {
      this.solid(0.7, OFF_H, 0.7, cx, 0, cz, this.wallMat);
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 0.76), plinthMat);
      plinth.position.set(cx, 0.07, cz);
      this.group.add(plinth);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.1, 0.8), this.coolerMat);
      cap.position.set(cx, OFF_H - 0.05, cz);
      this.group.add(cap);
    }

    // Walkway carpet down the middle and south aisles
    const runner = new THREE.MeshLambertMaterial({
      map: makeTex(noiseCanvas([64, 72, 82], 10), 10, 1),
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const strip = (x0: number, x1: number, z: number, w: number): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, w), runner);
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, 0.004, z);
      this.group.add(m);
      // a darker edge either side
      for (const s of [-1, 1]) {
        const e = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, 0.08), plinthMat);
        e.rotation.x = -Math.PI / 2;
        e.position.set((x0 + x1) / 2, 0.005, z + s * (w / 2 - 0.04));
        this.group.add(e);
      }
    };
    strip(OFF_X0 + 0.15, OFF_X1 - 0.15, -2, 1.5);
    strip(OFF_X0 + 0.15, BR_X0 - 0.15, 4, 1.3);

    // Windows on the outside wall, the blinds down for the night
    const blinds = this.blindsMat();
    const frameMat = new THREE.MeshLambertMaterial({ color: 0x8c9096 });
    for (const wx of [-14.5, -9.0, -6.0, 6.6, 11.5]) {
      const w = 1.8;
      const h = 2.0;
      const y = 1.7;
      const z = OFF_Z0 + T / 2;
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), blinds);
      pane.position.set(wx, y + h / 2, z + 0.012);
      this.group.add(pane);
      for (const [fw, fh, fx, fy] of [
        [w + 0.1, 0.06, 0, y - 0.03], [w + 0.1, 0.06, 0, y + h + 0.03],
        [0.06, h, -w / 2 - 0.02, y + h / 2], [0.06, h, w / 2 + 0.02, y + h / 2], [0.04, h, 0, y + h / 2]
      ] as const) {
        const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.05), frameMat);
        f.position.set(wx + fx, fy, z + 0.025);
        this.group.add(f);
      }
      const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.04, 0.16), frameMat);
      sill.position.set(wx, y - 0.06, z + 0.08);
      this.group.add(sill);
      // The blinds' cord, hanging down one side
      const cord = new THREE.Mesh(new THREE.BoxGeometry(0.008, 1.1, 0.008), plinthMat);
      cord.position.set(wx + w / 2 - 0.12, y + h - 0.55, z + 0.03);
      this.group.add(cord);
    }

    // Department signs, hung from the ceiling over the rows, readable from the door
    this.hangSign('CLAIMS', -9.4, -5.1);
    this.hangSign('RECOVERIES', -9.4, 1.2);
    this.hangSign('ACCOUNTS', 9.6, -7.9);
    // and one over the kitchen door
    {
      const s = this.signBoard('KITCHEN', 1.4, 0.36);
      s.position.set(BR_X0 - T / 2 - 0.03, 2.62, 4.9);
      s.rotation.y = -Math.PI / 2;
      this.group.add(s);
    }

    // The stand-up corner: a whiteboard on legs, chairs pulled round it
    this.whiteboard(-15.0, -9.6);
    for (const [cx, cz, yaw] of [[-13.4, -8.8, -1.9], [-13.1, -10.0, -1.4], [-13.6, -11.1, -0.9]] as const) {
      const c = taskChair(0x3a3340);
      c.position.set(cx, 0, cz);
      c.rotation.y = yaw;
      this.group.add(c);
    }
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-15.3, 0, -10.6), new THREE.Vector3(-14.7, 1.9, -8.6)) });

    // Plants in the corners and by the kitchen
    for (const [px, pz, kind] of [
      [OFF_X0 + 0.5, OFF_Z0 + 0.5, 'tall'], [OFF_X1 - 0.5, OFF_Z0 + 0.5, 'tall'], [OFF_X0 + 0.5, OFF_Z1 - 0.5, 'tall'],
      [BR_X0 - 0.55, OFF_Z1 - 0.5, 'dying'], [OFF_X1 - 0.5, -3.4, 'tall'], [-6.8 + 0.62, 1.2 + 0.62, 'bushy']
    ] as const) {
      const pot = flowerPot(kind);
      pot.position.set(px, 0, pz);
      pot.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(pot);
      this.colliders.push({
        box: new THREE.Box3(new THREE.Vector3(px - 0.24, 0, pz - 0.24), new THREE.Vector3(px + 0.24, 1.1, pz + 0.24))
      });
    }
    // A fern on each of the low units by the south wall
    for (const ux of [-3.2 - 0.5, 1.0 + 0.5]) {
      const pot = flowerPot('bushy');
      pot.position.set(ux, 0.78, OFF_Z1 - 0.6);
      this.group.add(pot);
    }

    // Skirting round the floor (not across the doors, the breach, or the kitchen)
    const skirt = (x0: number, x1: number, z0: number, z1: number): void => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(0.03, x1 - x0), 0.1, Math.max(0.03, z1 - z0)), plinthMat);
      m.position.set((x0 + x1) / 2, 0.05, (z0 + z1) / 2);
      this.group.add(m);
    };
    const n = OFF_Z0 + T / 2;
    const s = OFF_Z1 - T / 2;
    const wx = OFF_X0 + T / 2;
    const ex = OFF_X1 - T / 2;
    skirt(OFF_X0, BREACH_X - BREACH_W / 2, n, n + 0.03);
    skirt(BREACH_X + BREACH_W / 2, OFF_X1, n, n + 0.03);
    skirt(OFF_X0, BR_X0, s - 0.03, s);
    skirt(wx, wx + 0.03, OFF_Z0, -ENTRY_HW);
    skirt(wx, wx + 0.03, ENTRY_HW, OFF_Z1);
    skirt(ex - 0.03, ex, OFF_Z0, EXIT_Z0);
  }

  /** Venetian blinds, down: light slats with the dark of the night between them, a couple out of true. */
  private blindsMat(): THREE.MeshLambertMaterial {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#0e1622';
    g.fillRect(0, 0, 128, 256);
    for (let y = 0, i = 0; y < 256; y += 9, i++) {
      const shade = 196 + Math.floor(Math.random() * 14);
      g.fillStyle = `rgb(${shade},${shade + 2},${shade - 4})`;
      if (i === 11) {
        // one bent, where somebody peered through it
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(40, y);
        g.lineTo(64, y + 4);
        g.lineTo(88, y);
        g.lineTo(128, y);
        g.lineTo(128, y + 7);
        g.lineTo(88, y + 7);
        g.lineTo(64, y + 10);
        g.lineTo(40, y + 7);
        g.lineTo(0, y + 7);
        g.fill();
      } else g.fillRect(0, y, 128, 7);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(0, y + 6, 128, 1);
    }
    // the ladder tapes
    g.fillStyle = 'rgba(170,170,160,0.55)';
    g.fillRect(30, 0, 3, 256);
    g.fillRect(95, 0, 3, 256);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshLambertMaterial({ map: tex });
  }

  /** A sign board, both faces lettered: white capitals on the company navy. */
  private signBoard(text: string, w: number, h: number): THREE.Group {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = Math.round((512 * h) / w);
    const g = c.getContext('2d')!;
    g.fillStyle = '#1d2c44';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#e8a33a';
    g.fillRect(0, c.height - 10, c.width, 10);
    g.fillStyle = '#f2f4f6';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${Math.round(c.height * 0.5)}px Arial`;
    g.fillText(text, c.width / 2, c.height / 2 - 4);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshLambertMaterial({ map: tex });
    const grp = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.04), new THREE.MeshLambertMaterial({ color: 0x1d2c44 }));
    grp.add(board);
    for (const sd of [1, -1]) {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.98, h * 0.96), face);
      f.position.z = sd * 0.021;
      if (sd < 0) f.rotation.y = Math.PI;
      grp.add(f);
    }
    return grp;
  }

  /** A department sign on two wires from the ceiling, its faces to the west and east. */
  private hangSign(text: string, x: number, z: number): void {
    const s = this.signBoard(text, 2.0, 0.5);
    s.position.set(x, 3.55, z);
    s.rotation.y = Math.PI / 2;
    this.group.add(s);
    for (const dz of [-0.8, 0.8]) {
      const wire = new THREE.Mesh(new THREE.BoxGeometry(0.01, OFF_H - 3.8, 0.01), this.darkMetalMat);
      wire.position.set(x, (OFF_H + 3.8) / 2, z + dz);
      this.group.add(wire);
    }
  }

  /** A whiteboard on castors, writing to the east: this quarter's targets and somebody's doodle. */
  private whiteboard(x: number, z: number): void {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f4f5f2';
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = 'rgba(120,130,140,0.25)';
    g.lineWidth = 18;
    g.beginPath();
    g.moveTo(300, 40);
    g.lineTo(470, 120); // a smear of something rubbed out
    g.stroke();
    g.font = 'bold 30px "Comic Sans MS", cursive';
    g.fillStyle = '#1c3c8c';
    g.fillText('Q3 CALL TARGETS', 24, 44);
    g.font = '22px "Comic Sans MS", cursive';
    g.fillText('avg handle time  \u2193 4:10', 30, 86);
    g.fillText('first-call fix  \u2191 62%', 30, 118);
    g.fillStyle = '#b4281e';
    g.fillText('NO PERSONAL CALLS!!', 30, 156);
    g.strokeStyle = '#b4281e';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(28, 162);
    g.lineTo(270, 162);
    g.stroke();
    // the chart: down and down
    g.strokeStyle = '#1e7a3a';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(330, 210);
    g.lineTo(330, 70);
    g.moveTo(330, 210);
    g.lineTo(490, 210);
    g.stroke();
    g.strokeStyle = '#b4281e';
    g.beginPath();
    g.moveTo(340, 90);
    g.lineTo(380, 120);
    g.lineTo(410, 110);
    g.lineTo(450, 170);
    g.lineTo(480, 195);
    g.stroke();
    g.fillStyle = '#222';
    g.font = '18px "Comic Sans MS", cursive';
    g.fillText('morale', 400, 238);
    // a sad face in the corner
    g.strokeStyle = '#222';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(70, 214, 22, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(70, 230, 10, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
    g.fillStyle = '#222';
    g.fillRect(61, 204, 4, 4);
    g.fillRect(76, 204, 4, 4);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    grp.rotation.y = Math.PI / 2;
    this.group.add(grp);
    const frameMat = new THREE.MeshLambertMaterial({ color: 0xa8adb3 });
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.98, 0.03), frameMat);
    back.position.y = 1.35;
    grp.add(back);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(1.84, 0.92), new THREE.MeshLambertMaterial({ map: tex }));
    face.position.set(0, 1.35, 0.016);
    grp.add(face);
    const tray = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.025, 0.07), frameMat);
    tray.position.set(0, 0.86, 0.04);
    grp.add(tray);
    for (const [mx, col] of [[-0.3, 0x1c3c8c], [-0.18, 0xb4281e], [0.1, 0x1e7a3a]] as const) {
      const pen = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.018, 0.018), new THREE.MeshLambertMaterial({ color: col }));
      pen.position.set(mx, 0.882, 0.045);
      grp.add(pen);
    }
    for (const sx of [-0.9, 0.9]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.85, 0.04), this.darkMetalMat);
      leg.position.set(sx, 0.925, -0.02);
      grp.add(leg);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.6), this.darkMetalMat);
      foot.position.set(sx, 0.05, -0.02);
      grp.add(foot);
    }
  }

  /**
   * Fold every fixed prop into one mesh per look (see mergeStatic): this
   * floor was nearly sixteen hundred draw calls seen from the corridor.
   * Walls and anything that blocks sight stay as they are (the occluders),
   * and so does everything the scene moves, hides or relights: the truck,
   * the breach, the glass, the exit panel, the failing tube.
   */
  private foldDressing(): void {
    const live = new Set<THREE.Object3D>([this.truckParts.group, this.breachBarrier, this.breachWall, this.copier, this.entry.leaf, ...this.loose.map((l) => l.group)]);
    for (const p of this.glassPanes) live.add(p.group);
    for (const f of this.flickering) live.add(f.fixture);
    const occ = new Set(this.occluders);
    const roots: THREE.Object3D[] = [];
    for (const c of [...this.group.children]) {
      if (live.has(c)) continue;
      let skip = false;
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (occ.has(o) || (o as THREE.Light).isLight || (o as THREE.Sprite).isSprite || !o.visible || m.material === this.exitPanel) skip = true;
      });
      if (!skip) roots.push(c);
    }
    this.shootables = mergeStatic(this.group, roots, this.shootables);
  }

  // ------------------------------------------------------------ waypoints

  private makeStaffSpots(): StaffSpot[] {
    const at = (kind: StaffSpot['kind'], x: number, z: number, yaw: number): StaffSpot => ({ kind, pos: new THREE.Vector3(x, 0, z), yaw });
    const out: StaffSpot[] = [];
    // Down against a desk, beside its chair; and a place to stop at the end of one for a word
    for (const [x, z] of [[-9.4, -5.1], [-4.2, -5.1], [-9.4, 1.2], [-4.2, 1.2], [1.0, 1.2], [-9.4, -9.4], [-4.2, -9.4]]) {
      out.push(at('cover', x + 0.72, z - 0.62, Math.PI));
      if (z > -9) out.push(at('desk', x - 1.35, z - 0.55, -Math.PI / 2 + 0.17));
    }
    for (const z of [-5.1, 1.2]) out.push(at('cover', -4.2 - 0.78, z + 0.72, 0));
    out.push(at('cover', BR_X0 + 0.6, 3.3, 0), at('cover', 9.0, 6.6, 0), at('cover', 12.2, 3.2, Math.PI / 2)); // the breakroom: under the glass, behind the table
    out.push(at('door', OFF_X1 - 0.65, (EXIT_Z0 + EXIT_Z1) / 2, -Math.PI / 2));
    out.push(at('wall', OFF_X0 + 0.5, 3.4, -Math.PI / 2), at('wall', OFF_X0 + 0.6, -2.9, -Math.PI / 2), at('wall', OFF_X1 - 0.6, -1.6, Math.PI / 2), at('wall', -1.6, OFF_Z1 - 0.5, 0), at('wall', 2.6, OFF_Z1 - 0.5, 0));
    return out;
  }

  private makeWaypoints(): Waypoint[] {
    const pts: [number, number, number][] = [
      [-14.5, 0, 0], // 0 office end of the corridor
      [-11, 0, -8], [-3, 0, -8], [6, 0, -8], [11, 0, -8], // 1-4 north aisle
      [-11, 0, -2], [-3, 0, -2], [6, 0, -2], [11, 0, -2], // 5-8 middle aisle
      [-11, 0, 4], [-3, 0, 4], [3, 0, 4], // 9-11 south aisle
      [-14, 0, 6.5], [-6, 0, 6.8], [1, 0, 6.8], // 12-14 south wall
      [8.5, 0, 5.0], [11, 0, 6.5], // 15-16 breakroom
      [BREACH_X, 0, -10.5] // 17 the breach
    ];
    const links: [number, number][] = [
      [0, 5], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11],
      [1, 5], [2, 6], [3, 7], [4, 8], [5, 9], [6, 10], [7, 11],
      [9, 12], [12, 13], [13, 14], [14, 11], [11, 15], [15, 16], [8, 15],
      [2, 17], [17, 6]
    ];
    const wps: Waypoint[] = pts.map(([x, y, z]) => ({ pos: new THREE.Vector3(x, y, z), links: [] }));
    for (const [a, b] of links) {
      wps[a].links.push(b);
      wps[b].links.push(a);
    }
    return wps;
  }
}
