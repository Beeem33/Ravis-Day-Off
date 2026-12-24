import * as THREE from 'three';
import type { Collider, Waypoint } from './OfficeLevelBuilder';
import type { BreakableGlass } from './BreakableGlass';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeStatic } from './mergeStatic';
import { flesh, reorder, weld } from './LabKit';
import * as C from './PlanePrints';
import { tex, canvas, rng, cloudCanvas } from './PlanePrints';
import * as P from './PlaneProps';
import { A } from './PlaneProps';
import { bakeCabin, cabinReflection, CabinLight, cutout, inCabin, pkit, plump, soft, type CabinLamp, type PK, type PlanePrint } from './PlaneKit';
import { PlaneLoose } from './PlaneLoose';
import type { SunWindow } from '../fx/CabinSun';

/**
 * Level19Builder — the inside of the boss's plane: a widebody airliner
 * fitted out as a flying penthouse, at cruise, high over the clouds.
 *
 * One long tube, nose toward −Z, tail toward +Z, the floor at y = 0 and the
 * aisle down x = 0; the main door on the left (−X). From the back:
 *
 *   aft galley   z 23.5 .. 30    where Ravi climbs up out of the hold; the
 *                                main aft door, and the locker of chutes
 *   the suite    z 8 .. 23.5     a corridor down the middle between four
 *                                rooms: the boss's bedroom and bathroom on
 *                                the left, a guest room and his study right
 *   conference   z −6 .. 8       the long table, the screen, the security post
 *   the lounge   z −22 .. −6     sofas, the bar, the boss's own chair
 *   forward      z −28 .. −22    the crew's galley, the cockpit door
 *   cockpit      z −33 .. −28    two seats, the panel, the windscreen
 *
 * The centre doorways all line up, so from the cockpit door you can see all
 * the way down the plane to the back. The windows are real holes: what's
 * outside (the sky dome, the sun, two decks of cloud far below) is drawn in
 * the scene, and the scene scrolls the clouds.
 *
 * What's in it is out of PlaneProps, and how it's lit is in PlaneKit. All
 * that stands still is folded, room by room, into one mesh per finish — what
 * stops a bullet in one fold, the fine trim in another. Vision is tested
 * against the walls and the tall furniture only, as plain meshes kept for
 * the purpose.
 */

export const HW = 2.8;
export const CEIL = 2.42;
const T = 0.12;
export const Z_AFT = 30;
export const P_GALLEY = 23.5;
export const P_SUITE = 8;
export const P_CONF = -6;
export const P_LOUNGE = -22;
export const P_COCKPIT = -28;
export const Z_NOSE = -33;
/** The main aft door, in the left wall. */
export const DOOR = { z0: 24.7, z1: 26.5, h: 1.95 };
/** Each centre doorway's width. */
const DW = 1.2;
const DH = 2.08;
/** The suite's corridor walls. */
const CX = 0.72;

export interface GuardSpawn {
  pos: THREE.Vector3;
  yaw: number;
  /** How far from where he's posted his patrol goes (0: he stands his post). */
  zone: number;
  /** Which part of the plane he's in, for the checkpoints. */
  section: 'suite' | 'conf' | 'lounge' | 'fwd';
}

export interface Level19Data {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  occluders: THREE.Object3D[];
  glassPanes: BreakableGlass[];
  waypoints: Waypoint[];
  /** What's out of the windows: the sky dome, the sun, the cloud decks. Not part of `group`. */
  outside: THREE.Group;
  /** The two cloud decks' maps, for the scene to scroll. */
  cloudMaps: THREE.Texture[];
  playerSpawn: THREE.Vector3;
  playerSpawnYaw: number;
  /** Where a retry from each checkpoint puts him, and which way he faces. */
  checkpoints: { pos: THREE.Vector3; yaw: number }[];
  guards: GuardSpawn[];
  /** The two pilots' seats: where each one's hips go, facing forward. */
  pilotSeats: THREE.Vector3[];
  /** Each pilot's control column (left seat, right seat): pivots at the floor; rotation.x forward is nose down. */
  yokes: THREE.Group[];
  /** The bottles on the bar and its back shelves, each its own mesh: they can be shot. */
  barBottles: THREE.Mesh[];
  /** The cockpit door: its leaf on a hinge (on the left of the frame), and the collider it blocks with. */
  cockpitDoor: { pivot: THREE.Group; collider: Collider; at: THREE.Vector3 };
  /** The aft door: a plug that moves in, then swings out and forward on its arm. */
  aftDoor: { leaf: THREE.Group; collider: Collider; at: THREE.Vector3 };
  /** The locker of chutes across from it: one pack per hook; the scene takes one. */
  chutes: THREE.Object3D[];
  lockerAt: THREE.Vector3;
  /** The closet's two doors, each on its hinge: rotation.y opens them (the first negative, the second positive). */
  closetDoors: THREE.Group[];
  /** The boss's chair in the lounge, and the cigar still going in the ashtray beside it. */
  bossChair: THREE.Vector3;
  cigarTip: THREE.Vector3;
  /** Where the boss has been hiding (his bedroom), and his way from there to the open door. */
  bossHide: THREE.Vector3;
  bossRun: THREE.Vector3[];
  /** The alarm's red lights: there all along at nothing, turned up when the pilots go. */
  alarmLights: THREE.PointLight[];
  alarmMat: THREE.MeshStandardMaterial;
  /** The cabin's own lights, which flicker as she goes into the dive. */
  cabinLights: THREE.PointLight[];
  /** The light with no direction to it, which goes down with them. */
  sky: THREE.HemisphereLight;
  /** Loose things that fly about when the door goes: glasses, papers, cushions. */
  loose: THREE.Object3D[];
  /** The trap in the galley floor he comes up through. */
  hatch: THREE.Vector3;
  /** The cockpit's screens: the scene can set them flashing. */
  screenMat: THREE.MeshStandardMaterial;
  /** The LED strips and the ceiling's trough: they flicker with the lights. */
  ledMat: THREE.MeshStandardMaterial;
  /** The small things put away about the cabin, and what the dive shakes out: drawn a kind at a time. */
  swarm: PlaneLoose;
  /** The mirror ball, to turn. */
  ball: THREE.Group;
  /** The sun, and the windows it's in at (CabinSun). */
  sun: { dir: THREE.Vector3; windows: SunWindow[]; x: number; y: number; ry: number; rz: number; z0: number; z1: number };
}

/**
 * A box's UVs by the metre (`k` of the texture to one), so a texture keeps
 * its scale whatever the size of the box (BoxGeometry stretches the whole map
 * over every face). Faces come ±x, ±y, ±z, however finely each is cut.
 */
function metreUVs(g: THREE.BoxGeometry, w: number, h: number, d: number, k: number): void {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const { widthSegments: sw, heightSegments: sh, depthSegments: sd } = g.parameters;
  const dims: [number, number, number][] = [[d, h, (sd + 1) * (sh + 1)], [d, h, (sd + 1) * (sh + 1)], [w, d, (sw + 1) * (sd + 1)], [w, d, (sw + 1) * (sd + 1)], [w, h, (sw + 1) * (sh + 1)], [w, h, (sw + 1) * (sh + 1)]];
  let i = 0;
  for (const [su, sv, n] of dims) for (const end = i + n; i < end; i++) uv.setXY(i, uv.getX(i) * su * k, uv.getY(i) * sv * k);
}

// ================================================================ the builder

type Mat = THREE.Material;
type Part = 'shell' | 'aft' | 'suite' | 'conf' | 'lounge' | 'fwd' | 'cockpit';

const HP = Math.PI / 2;
/** Half a bulkhead's thickness: from its middle to its face. */
const FACE = T * 0.75;

/** Where the sun is: low on the starboard side, a bit ahead. */
const SUN = new THREE.Vector3(0.88, 0.125, -0.42).normalize();
/** Every window: its middle's height, its half-sizes. */
const WIN = { y: 1.25, ry: 0.285, rz: 0.21 };

/** The rooms, for the light in them: each lamp's stops at its own walls. */
const room = (x0: number, x1: number, z0: number, z1: number): THREE.Box3 => new THREE.Box3(new THREE.Vector3(x0, -0.35, z0), new THREE.Vector3(x1, 3, z1));
const ROOMS = {
  aft: room(-3, 3, P_GALLEY + 0.04, Z_AFT + 0.1),
  corridor: room(-CX - 0.02, CX + 0.02, P_SUITE + 0.04, P_GALLEY - 0.04),
  bed: room(-3, -CX - 0.02, 12.62, P_GALLEY - 0.04),
  bath: room(-3, -CX - 0.02, P_SUITE + 0.04, 12.58),
  guest: room(CX + 0.02, 3, 15.62, P_GALLEY - 0.04),
  study: room(CX + 0.02, 3, P_SUITE + 0.04, 15.58),
  conf: room(-3, 3, P_CONF + 0.04, P_SUITE - 0.04),
  lounge: room(-3, 3, P_LOUNGE + 0.04, P_CONF - 0.04),
  fwd: room(-3, 3, P_COCKPIT + 0.04, P_LOUNGE - 0.04),
  cockpit: room(-3, 3, Z_NOSE - 0.5, P_COCKPIT - 0.04)
};
type Room = keyof typeof ROOMS;

export class Level19Builder {
  private group = new THREE.Group();
  /** Each part of the plane's things, folded on their own so what's out of sight isn't drawn: what stops a bullet, and the fine trim it needn't know about. */
  private parts = {} as Record<Part, { solid: THREE.Group; fine: THREE.Group }>;
  /** The part being built. */
  private in: Part = 'shell';
  private colliders: Collider[] = [];
  private occluders: THREE.Object3D[] = [];
  private loose: THREE.Object3D[] = [];
  private yokes: THREE.Group[] = [];
  private barBottles: THREE.Mesh[] = [];
  private cabinLights: THREE.PointLight[] = [];
  private alarmLights: THREE.PointLight[] = [];
  private lamps: CabinLamp[] = [];
  private shadows: { x: number; y: number; z: number; w: number; d: number; ry: number; k: number }[] = [];
  private sunWindows: SunWindow[] = [];
  private ball = new THREE.Group();
  private sky = new THREE.HemisphereLight(0xdfe6f4, 0x6a4e36, 0.48);

  private M = Level19Builder.materials();

  build(): Level19Data {
    for (const p of ['shell', 'aft', 'suite', 'conf', 'lounge', 'fwd', 'cockpit'] as Part[]) this.parts[p] = { solid: new THREE.Group(), fine: new THREE.Group() };
    this.group.add(...Object.values(this.parts).flatMap((p) => [p.solid, p.fine]));
    this.shell();
    this.partitions();
    this.in = 'aft';
    this.galley();
    const aftDoor = this.aftDoor();
    const locker = this.locker();
    this.in = 'suite';
    const boss = this.suite();
    this.in = 'conf';
    this.conference();
    this.in = 'lounge';
    const lounge = this.lounge();
    this.in = 'fwd';
    this.forward();
    this.in = 'cockpit';
    const cockpit = this.cockpit();
    this.lights();

    // Fold: each part's things into one mesh per material
    let shootables: THREE.Object3D[] = [];
    for (const { solid, fine } of Object.values(this.parts)) {
      // (the shell's in lengths: only the windows in front of him are drawn)
      const cell = solid === this.parts.shell.solid ? 16 : 1e4;
      shootables.push(...mergeStatic(this.group, [solid], [], { cell }));
      mergeStatic(this.group, [fine], [], { cell });
    }
    shootables = shootables.filter((o) => !(o as THREE.Mesh).isMesh || !((o as THREE.Mesh).material as THREE.Material).transparent || o.userData.surface === 'glass');
    // The doors move, so they stay their own meshes, and take bullets as themselves
    for (const leaf of [cockpit.door.pivot, aftDoor.leaf]) leaf.traverse((o) => (o as THREE.Mesh).isMesh && shootables.push(o));
    reorder(this.group);
    weld(this.group);
    const light = new CabinLight(this.lamps);
    bakeCabin(this.group, light);
    const swarm = new PlaneLoose(light);
    this.group.add(swarm.group, this.contactShadows());
    // What blends goes down before anything in the air: smoke in front of a sign is in front of it
    const first: Record<string, number> = { label: -4, lit: -4, fluid: -3, glass: -2 };
    this.group.traverse((o) => {
      const k = first[((o as THREE.Mesh).material as THREE.Material | undefined)?.userData?.kit as string];
      if (k) o.renderOrder = k;
    });

    const outside = this.outside();

    return {
      group: this.group,
      colliders: this.colliders,
      shootables,
      occluders: this.occluders,
      glassPanes: [],
      waypoints: this.waypoints([cockpit.door.collider, aftDoor.collider]),
      outside: outside.group,
      cloudMaps: outside.maps,
      playerSpawn: new THREE.Vector3(1.15, 0, 27.3),
      playerSpawnYaw: 0,
      checkpoints: [
        { pos: new THREE.Vector3(1.15, 0, 27.3), yaw: 0 },
        // Through into the lounge, past the conference room
        { pos: new THREE.Vector3(0, 0, -4.6), yaw: 0 },
        // At the cockpit door, the pilots done
        { pos: new THREE.Vector3(0, 0, -27.0), yaw: Math.PI }
      ],
      guards: this.guards(),
      pilotSeats: cockpit.seats,
      yokes: this.yokes,
      barBottles: this.barBottles,
      cockpitDoor: cockpit.door,
      aftDoor,
      chutes: locker.chutes,
      lockerAt: locker.at,
      closetDoors: locker.doors,
      bossChair: lounge.chair,
      cigarTip: lounge.cigar,
      bossHide: boss.hide,
      bossRun: boss.run,
      alarmLights: this.alarmLights,
      alarmMat: this.M.alarm,
      cabinLights: this.cabinLights,
      sky: this.sky,
      loose: this.loose,
      hatch: new THREE.Vector3(1.2, 0, 28.2),
      screenMat: this.M.screen,
      ledMat: this.M.warmLed,
      ball: this.ball,
      swarm,
      sun: { dir: SUN.clone(), windows: this.sunWindows, x: HW, y: WIN.y, ry: WIN.ry, rz: WIN.rz, z0: P_COCKPIT, z1: Z_AFT }
    };
  }

  // -------------------------------------------------------------- materials

  private static made: ReturnType<typeof Level19Builder.newMaterials> | null = null;
  /** The big surfaces' own, made once and kept: the scene's built again on every retry. */
  private static materials(): ReturnType<typeof Level19Builder.newMaterials> {
    return (Level19Builder.made ??= Level19Builder.newMaterials());
  }

  private static newMaterials() {
    const std = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial(o);
    const env = cabinReflection();
    const cabinMat = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => inCabin(std(o));
    return {
      carpet: cabinMat({ color: new THREE.Color(1.55, 1.55, 1.55), map: tex(C.carpetCanvas(), 1, 1), roughness: 0.97 }),
      rug: cabinMat({ color: new THREE.Color(1.5, 1.5, 1.5), map: tex(C.rugCanvas(), 1, 1), roughness: 0.97 }),
      marble: cabinMat({ map: tex(C.marbleCanvas(), 1, 1), roughness: 0.2, envMap: env, envMapIntensity: 0.5 }),
      lining: cabinMat({ map: tex(C.liningCanvas(), 1, 1), roughness: 0.75, side: THREE.DoubleSide }),
      ceiling: cabinMat({ color: 0xcdc2ae, roughness: 0.85, side: THREE.DoubleSide }),
      walnut: cabinMat({ color: new THREE.Color(1.25, 1.2, 1.15), map: tex(C.walnutCanvas(), 1, 1), roughness: 0.36, envMap: env, envMapIntensity: 0.42 }),
      // (overhead, dulled: a lamp under it's no streak down it)
      soffit: cabinMat({ color: new THREE.Color(1.7, 1.6, 1.5), map: tex(C.walnutCanvas(), 1, 1), roughness: 0.92 }),
      grey: cabinMat({ color: 0x5f666f, roughness: 0.7 }),
      crew: cabinMat({ color: 0xc9ccce, roughness: 0.55, side: THREE.DoubleSide }),
      gold: cabinMat({ color: 0xc8a050, metalness: 0.92, roughness: 0.26, envMap: env, envMapIntensity: 1.5 }),
      steel: std({ color: 0xb8bcc2, metalness: 0.9, roughness: 0.32 }),
      black: cabinMat({ color: 0x15171b, roughness: 0.4 }),
      tunnel: cabinMat({ color: 0xb8b0a2, roughness: 0.65 }),
      warmLed: std({ color: 0x000000, emissive: 0xffb262, emissiveIntensity: 1 }),
      glass: std({ color: 0xcfe0ea, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.3, depthWrite: false, envMap: env, envMapIntensity: 1.6 }),
      screen: std({ color: 0x000000, emissive: 0xffffff, emissiveMap: tex(C.displayCanvas(), 1, 1), emissiveIntensity: 1.1 }),
      alarm: std({ color: 0xa81a12, roughness: 0.25, emissive: 0xff1a10, emissiveIntensity: 0 }),
      hold: std({ color: 0x3b3c40, roughness: 0.9, side: THREE.DoubleSide }),
      skin: std({ color: 0xf4f5f7, roughness: 0.35, metalness: 0.1 }),
      belly: std({ color: 0x1c2741, roughness: 0.4, metalness: 0.1 }),
      stripe: std({ color: 0xc9a24a, metalness: 1, roughness: 0.28 })
    };
  }

  // -------------------------------------------------------------- helpers

  /**
   * A box, its bottom at y. Into the shootable statics (or the trim), and
   * optionally a collider and a vision blocker. Cut up small enough for the
   * light thrown on it to show.
   */
  private box(
    w: number, h: number, d: number,
    x: number, y: number, z: number,
    mat: Mat,
    o: { collide?: boolean; occlude?: boolean; trim?: boolean; surface?: string; ry?: number; rx?: number; rz?: number; into?: THREE.Object3D; cell?: number; uv?: number } = {}
  ): THREE.Mesh {
    const cell = o.cell ?? 0.26;
    const n = (v: number): number => (mat.userData.takesGlow && v > cell * 1.6 ? Math.min(240, Math.round(v / cell)) : 1);
    const geo = new THREE.BoxGeometry(w, h, d, n(w), n(h), n(d));
    if ((mat as THREE.MeshStandardMaterial).map) metreUVs(geo, w, h, d, o.uv ?? 1);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + h / 2, z);
    if (o.ry) m.rotation.y = o.ry;
    if (o.rx) m.rotation.x = o.rx;
    if (o.rz) m.rotation.z = o.rz;
    m.userData.surface = o.surface ?? 'wood';
    (o.into ?? this.parts[this.in][o.trim ? 'fine' : 'solid']).add(m);
    if (o.collide) {
      m.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(m);
      this.colliders.push({ box: b });
    }
    if (o.occlude) {
      // A plain twin for the eyes: the drawn one is about to be folded away
      const eye = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      eye.position.copy(m.position);
      eye.rotation.copy(m.rotation);
      eye.updateMatrixWorld(true);
      this.occluders.push(eye);
    }
    return m;
  }

  /** A collider only, nothing drawn. */
  private block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Collider {
    const c = { box: new THREE.Box3(new THREE.Vector3(Math.min(x0, x1), y0, Math.min(z0, z1)), new THREE.Vector3(Math.max(x0, x1), y1, Math.max(z0, z1))) };
    this.colliders.push(c);
    return c;
  }

  /**
   * Something out of PlaneProps, put together by `fn` and stood at (x, y, z),
   * turned `ry`. Bullets stop on it unless it's `fine`. `into` something of
   * its own if it's to move.
   */
  private kit(x: number, y: number, z: number, ry: number, fn: (k: PK) => void, o: { fine?: boolean; rx?: number; rz?: number; s?: number; surface?: string; into?: THREE.Object3D } = {}): THREE.Group {
    const k = pkit();
    fn(k);
    const g = k.build();
    g.position.set(x, y, z);
    g.rotation.set(o.rx ?? 0, ry, o.rz ?? 0, 'YXZ');
    if (o.s) g.scale.setScalar(o.s);
    for (const m of g.children as THREE.Mesh[]) {
      const f = (m.material as THREE.Material).userData.kit as string;
      m.userData.surface = o.surface ?? (f === 'metal' ? 'metal' : f === 'glass' || f === 'fluid' ? 'glass' : 'wood');
    }
    (o.into ?? this.parts[this.in][o.fine ? 'fine' : 'solid']).add(g);
    return g;
  }

  /** A baked lamp (PlaneKit): what it throws, how strongly, how far. */
  private lamp(r: Room, x: number, y: number, z: number, hex: number, k: number, reach: number, o: { cone?: number; red?: boolean } = {}): void {
    const c = new THREE.Color(hex);
    this.lamps.push({ p: [x, y, z], c: o.red ? [k, 0, 0] : [c.r * k, c.g * k, c.b * k], r: reach, room: ROOMS[r], ...o });
  }

  /** A strip of light, as lamps along it. */
  private strip(r: Room, a: [number, number, number], b: [number, number, number], hex: number, k: number, reach: number, step = 0.45): void {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const n = Math.max(1, Math.round(L / step));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      this.lamp(r, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, hex, (k * L) / n, reach);
    }
  }

  /** Where something heavy keeps the light off the floor (or a tabletop, at y): soft-edged, w × d. */
  private shade(x: number, z: number, w: number, d: number, k = 0.62, ry = 0, y = 0.004): void {
    this.shadows.push({ x, y, z, w, d, ry, k });
  }

  private contactShadows(): THREE.Mesh {
    const c = C.canvas(128, 128, (g) => {
      const img = g.createImageData(128, 128);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
        // Full in the middle, off over the outer quarter, its corners round
        const u = Math.max(0, Math.abs(x - 63.5) / 63.5 - 0.6) / 0.4;
        const v = Math.max(0, Math.abs(y - 63.5) / 63.5 - 0.6) / 0.4;
        const e = Math.max(0, 1 - Math.hypot(u, v));
        img.data[(y * 128 + x) * 4 + 3] = 255 * e * e * (3 - 2 * e);
      }
      g.putImageData(img, 0, 0);
    });
    const geos = this.shadows.map((s) => {
      const g = new THREE.PlaneGeometry(s.w * 1.45, s.d * 1.45);
      g.rotateX(-HP).rotateY(s.ry).translate(s.x, s.y, s.z);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(16).map((_, i) => (i % 4 === 3 ? s.k : 1)), 4));
      return g;
    });
    const m = new THREE.Mesh(
      mergeGeometries(geos, false)!,
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    m.renderOrder = -6;
    m.name = 'contact-shadows';
    return m;
  }

  // -------------------------------------------------------------- the shell

  /** Which spans of each sidewall have no window (bulkheads, the door, the cockpit, whatever's stood against the wall there). */
  private static noWindow(side: -1 | 1, z: number): boolean {
    if (z > Z_AFT - 0.8 || z < P_COCKPIT + 0.2) return true;
    for (const p of [P_GALLEY, P_SUITE, P_CONF, P_LOUNGE]) if (Math.abs(z - p) < 0.45) return true;
    // The doors, both sides (the right one stays shut: it's drawn as a panel)
    if (z > DOOR.z0 - 0.35 && z < DOOR.z1 + 0.35) return true;
    // Port: the bathroom's mirror and shower, the wall beyond it, the forward galley. Starboard: the wall
    // between the guest room and the study, the security post's screens, the bar, the lavatory
    const none: [number, number][] = side === -1 ? [[9.9, 12.9], [-26.9, -23.1]] : [[15.3, 15.9], [4.2, 6.8], [-13, -6.6], [-28, -25.4]];
    return none.some(([a, b]) => z > a && z < b);
  }

  private shell(): void {
    const M = this.M;
    const len = Z_AFT - P_COCKPIT;
    const midZ = (Z_AFT + P_COCKPIT) / 2;

    // ---- Floor: carpet through the cabins, marble in the galleys
    const floor = (x0: number, x1: number, z0: number, z1: number, mat: Mat): void => {
      const w = x1 - x0;
      const d = z1 - z0;
      const m = this.box(w, 0.3, d, (x0 + x1) / 2, -0.3, (z0 + z1) / 2, mat, { surface: 'concrete', cell: 0.22, uv: mat === M.carpet ? 0.62 : 0.8 });
      void m;
    };
    // The galley's floor goes round the hatch: 0.8 square at (1.2, 28.2)
    const H0 = 0.8, H1 = 1.6, HZ0 = 27.8, HZ1 = 28.6;
    floor(-HW, HW, P_GALLEY, HZ0, M.marble);
    floor(-HW, HW, HZ1, Z_AFT, M.marble);
    floor(-HW, H0, HZ0, HZ1, M.marble);
    floor(H1, HW, HZ0, HZ1, M.marble);
    floor(-HW, HW, P_SUITE, P_GALLEY, M.carpet);
    floor(-HW, HW, P_CONF, P_SUITE, M.carpet);
    floor(-HW, HW, P_LOUNGE, P_CONF, M.carpet);
    floor(-HW, HW, Z_NOSE, P_LOUNGE, M.marble);
    // Under the floor: solid, except the hatch (a body can't drop down it: it's capped just below)
    this.block(-HW - 1, -1, Z_NOSE - 1, HW + 1, 0, HZ0);
    this.block(-HW - 1, -1, HZ1, HW + 1, 0, Z_AFT + 1);
    this.block(-HW - 1, -1, HZ0, H0, 0, HZ1);
    this.block(H1, -1, HZ0, HW + 1, 0, HZ1);
    this.block(H0, -1, HZ0, H1, -0.05, HZ1);
    // The hold under it: a dark box of a room, a ladder up to the hatch, a work lamp
    this.in = 'aft';
    const quad = (w: number, h: number, x: number, y: number, z: number, rx: number, ry: number): void => {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.hold);
      q.position.set(x, y, z);
      q.rotation.set(rx, ry, 0);
      this.parts.aft.fine.add(q);
    };
    // Its floor, four walls, and a ceiling with the hatch left open in it
    const hx = 1.2, hz = 28.2, HB = -2.6, HT = -0.32, HR = 1.3;
    quad(HR * 2, HR * 2, hx, HB, hz, -HP, 0);
    quad(HR * 2, HT - HB, hx, (HB + HT) / 2, hz - HR, 0, 0);
    quad(HR * 2, HT - HB, hx, (HB + HT) / 2, hz + HR, 0, 0);
    quad(HR * 2, HT - HB, hx - HR, (HB + HT) / 2, hz, 0, HP);
    quad(HR * 2, HT - HB, hx + HR, (HB + HT) / 2, hz, 0, HP);
    quad(HR * 2, HR - 0.4, hx, HT, hz - (HR + 0.4) / 2, HP, 0);
    quad(HR * 2, HR - 0.4, hx, HT, hz + (HR + 0.4) / 2, HP, 0);
    quad(HR - 0.4, 0.8, hx - (HR + 0.4) / 2, HT, hz, HP, 0);
    quad(HR - 0.4, 0.8, hx + (HR + 0.4) / 2, HT, hz, HP, 0);
    // The hatch's own shaft, through the floor's thickness
    for (const [dx, dz, ry] of [[0, -0.392, 0], [0, 0.392, 0], [-0.392, 0, HP], [0.392, 0, HP]] as const) quad(0.784, 0.33, hx + dx, -0.155, hz + dz, 0, ry);
    this.kit(0, 0, 0, 0, (k) => {
      for (const x of [0.95, 1.45]) k.rod('metal', A.steel, [x, -2.6, 28.55], [x, 0.1, 28.55], 0.02, 10);
      for (let y = -2.3; y < 0.1; y += 0.3) k.rod('metal', A.steel, [0.95, y, 28.55], [1.45, y, 28.55], 0.014, 8);
      // His way in: crates, a golf bag
      k.box('satin', 0x6a4a2c, 0.8, 0.7, 0.6, 0.4, -2.25, 27.4);
      for (const y of [-2.5, -2.25, -2.0]) k.box('satin', 0x8a6640, 0.82, 0.1, 0.62, 0.4, y, 27.4);
      k.cyl('satin', A.navy, 0.14, 0.12, 1.0, 2.1, -2.12, 28.9, 0, 0, 0.3, 16);
      for (let i = 0; i < 4; i++) k.rod('metal', A.steel, [1.94 + i * 0.03, -1.66, 28.88 + (i % 2) * 0.05], [1.88 + i * 0.03, -1.44, 28.88 + (i % 2) * 0.05], 0.006, 6);
    }, { fine: true });
    const lamp = new THREE.PointLight(0xffc070, 1.2, 3.5, 1.6);
    lamp.position.set(1.8, -0.9, 27.6);
    this.group.add(lamp);
    this.in = 'shell';

    // ---- Ceiling, flat between the two shoulders
    this.box(4.3, 0.06, len, 0, CEIL, midZ, M.ceiling, { cell: 0.24 });
    this.block(-HW, CEIL, P_COCKPIT, HW, CEIL + 0.6, Z_AFT);

    // ---- The fuselage outside: white, a navy belly, a gold cheatline. Only its
    // outer faces are drawn, so from in the cabin (through a window, or the
    // open door) it's not there, and from the door looking along her it is
    const skin = (r: number, a0: number, a1: number, mat: Mat): void => {
      const g = new THREE.CylinderGeometry(r, r, len + 8, 48, 1, true, a0, a1 - a0);
      const m = new THREE.Mesh(g, mat);
      m.rotation.x = HP;
      m.position.set(0, 0.95, midZ - 1);
      // (the sun's in at the windows, not stopped by it)
      m.userData.noSun = true;
      this.group.add(m);
    };
    // Around from the bottom (θ = 0 is underneath, after the turn)
    skin(3.25, 1.05, Math.PI * 2 - 1.05, M.skin);
    skin(3.26, -1.05, 1.05, M.belly);
    skin(3.262, 1.0, 1.06, M.stripe);
    skin(3.262, Math.PI * 2 - 1.06, Math.PI * 2 - 1.0, M.stripe);

    // ---- The sidewalls, each side: a lower panel, a band with the window
    // holes in it, an upper panel, and the shoulder curving into the ceiling
    for (const side of [-1, 1] as const) {
      const x = side * HW;
      const sx = side * (HW + T / 2);
      // Windows: fewer than an airliner's and bigger, every 1.6 m where the wall allows
      const wins: number[] = [];
      for (let z = Z_AFT - 1.5; z > P_COCKPIT; z -= 1.6) if (!Level19Builder.noWindow(side, z)) wins.push(z);
      const W0 = 0.95;
      const W1 = 1.55;
      const HALF = 0.25;
      // Spans to build solid, as [z0, z1], with the door left open on the left
      // (only a span the door actually falls in is split round it: split every span, and the
      // pieces between the windows each grew into a strip from there to the door, over every window)
      const spans = (z0: number, z1: number, door: boolean): [number, number][] => {
        if (!(door && side === -1) || z1 <= DOOR.z0 || z0 >= DOOR.z1) return [[z0, z1]];
        return ([[z0, DOOR.z0], [DOOR.z1, z1]] as [number, number][]).filter(([a, b]) => b > a);
      };
      for (const [a, b] of spans(P_COCKPIT, Z_AFT, true)) {
        this.box(T, W0, b - a, sx, 0, (a + b) / 2, M.lining, { surface: 'metal' });
        this.box(T, 1.85 - W1, b - a, sx, W1, (a + b) / 2, M.lining, { surface: 'metal', cell: 0.2 });
      }
      // The band: solid between holes
      const cuts = wins.map((z) => [z - HALF, z + HALF] as [number, number]).sort((p, q) => p[0] - q[0]);
      let at = P_COCKPIT;
      const pier = (a: number, b: number): void => {
        for (const [p, q] of spans(a, b, true)) if (q - p > 0.005) this.box(T, W1 - W0, q - p, sx, W0, (p + q) / 2, M.lining, { surface: 'metal', cell: 0.2 });
      };
      for (const [c0, c1] of cuts) {
        pier(at, c0);
        at = c1;
      }
      pier(at, Z_AFT);
      // Above the door: the wall carries on over it
      if (side === -1) this.box(T, 1.85 - DOOR.h, DOOR.z1 - DOOR.z0, sx, DOOR.h, (DOOR.z0 + DOOR.z1) / 2, M.lining, { surface: 'metal' });
      // The shoulder: a quarter-ellipse from the top of the wall to the ceiling's edge
      const shape = new THREE.Shape();
      const pts: THREE.Vector2[] = [];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * HP;
        pts.push(new THREE.Vector2(side * (2.15 + 0.65 * Math.cos(a)), 1.85 + 0.57 * Math.sin(a)));
      }
      shape.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) shape.lineTo(p.x, p.y);
      for (let i = pts.length - 1; i >= 0; i--) shape.lineTo(pts[i].x + side * 0.06, pts[i].y + 0.06);
      const sh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: len, steps: 220, bevelEnabled: false, curveSegments: 1 }), M.lining);
      sh.geometry.clearGroups();
      sh.position.z = P_COCKPIT;
      sh.userData.surface = 'metal';
      this.parts.shell.solid.add(sh);
      // A gold pinstripe along the top of the wall, and an LED wash up the shoulder
      // (all of it stopping either side of the door)
      for (const [a, b] of spans(P_COCKPIT, Z_AFT, true)) {
        const l = b - a;
        const m = (a + b) / 2;
        this.box(0.045, 0.03, l, side * (HW - 0.0225), 1.835, m, M.gold, { trim: true, cell: 0.5 });
        this.box(0.03, 0.012, l, side * (HW - 0.03), 1.866, m, M.warmLed, { trim: true });
        // A dado rail of walnut at sill height, a line of brass on it, a skirting
        this.box(0.045, 0.075, l, side * (HW - 0.0225), 0.835, m, M.walnut, { trim: true });
        this.box(0.05, 0.01, l, side * (HW - 0.025), 0.868, m, M.gold, { trim: true, cell: 0.5 });
        this.box(0.03, 0.11, l, side * (HW - 0.015), 0, m, M.walnut, { trim: true });
      }
      // Below it, where he entertains and where he sleeps: walnut to the floor, a brass fillet at every bay
      for (const [a, b] of [[P_SUITE + 0.1, P_GALLEY - 0.1], [P_CONF + 0.1, P_SUITE - 0.1], [P_LOUNGE + 0.1, P_CONF - 0.1]]) {
        this.box(0.014, 0.73, b - a, side * (HW - 0.007), 0.108, (a + b) / 2, M.walnut, { trim: true });
        for (let z = Z_AFT - 2.3; z > a; z -= 1.6) if (z < b) this.box(0.02, 0.725, 0.014, side * (HW - 0.012), 0.11, z, M.gold, { trim: true, cell: 0.4 });
      }
      this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(side < 0 ? -HW - 0.5 : HW, -0.5, P_COCKPIT - 0.2), new THREE.Vector3(side < 0 ? -HW : HW + 0.5, 3, Z_AFT + 0.2)) });
      // The left wall's collider has a gap at the door: put it back in two halves, the door's own collider in between
      if (side === -1) {
        const c = this.colliders[this.colliders.length - 1];
        c.box.max.z = DOOR.z0;
        this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-HW - 0.5, -0.5, DOOR.z1), new THREE.Vector3(-HW, 3, Z_AFT + 0.2)) });
        this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-HW - 0.5, DOOR.h, DOOR.z0), new THREE.Vector3(-HW, 3, DOOR.z1)) });
      }
      // Each window: its moulding round an oval, and a short tunnel out through the skin
      const tunnel = new THREE.CylinderGeometry(1, 1, 0.16, 24, 1, true);
      tunnel.rotateZ(HP);
      tunnel.scale(-1, WIN.ry, WIN.rz);
      const nor = tunnel.attributes.normal as THREE.BufferAttribute;
      for (let i = 0; i < nor.count; i++) nor.setXYZ(i, -nor.getX(i), -nor.getY(i), -nor.getZ(i));
      for (const z of wins) {
        this.kit(x, WIN.y, z, -side * HP, (k) => P.windowTrim(k), { fine: true });
        const tn = new THREE.Mesh(tunnel, M.tunnel);
        tn.position.set(x + side * 0.08, WIN.y, z);
        this.parts.shell.fine.add(tn);
        // The day coming in round it: blue and soft on the port side, the sun's own warmth on the other
        const r = (Object.keys(ROOMS) as Room[]).find((n) => ROOMS[n].containsPoint(new THREE.Vector3(side * 2.7, 1, z)))!;
        this.lamp(r, side * (HW - 0.1), WIN.y, z, side < 0 ? 0xa8c8ff : 0xffdcae, side < 0 ? 0.16 : 0.24, 1.5);
        this.lamp(r, side * (HW + 0.05), WIN.y, z, 0xe6f0ff, 0.1, 0.5);
        if (side === 1 && Math.abs(z - P_LOUNGE) > 1.4 && Math.abs(z - P_GALLEY) > 1.5) {
          // How far in the sun goes: to the corridor's wall in the suite, or near enough across the cabin
          this.sunWindows.push({ z, stop: z > P_SUITE && z < P_GALLEY ? CX + T / 2 : z > 28 ? -0.2 : -HW + 0.06 });
        }
      }
    }
  }

  /** A transverse bulkhead across the whole width at z, a doorway in the middle. */
  private bulkhead(z: number, face: Mat, o: { door?: number } = {}): void {
    const w = o.door ?? DW;
    const l = -w / 2;
    const r = w / 2;
    this.box(l + HW, CEIL, T * 1.5, (l - HW) / 2, 0, z, face, { collide: true, occlude: true });
    this.box(HW - r, CEIL, T * 1.5, (r + HW) / 2, 0, z, face, { collide: true, occlude: true });
    this.box(w, CEIL - DH, T * 1.5, 0, DH, z, face, { collide: true, occlude: true });
    // Both faces: a brass architrave round the opening, a line of brass and a skirting across the panelling
    for (const s of [-1, 1]) {
      const fz = z + s * (FACE + 0.012);
      for (const e of [-1, 1]) {
        this.box(0.055, DH, 0.028, e * (w / 2 + 0.0275), 0, fz, this.M.gold, { trim: true });
        this.box(0.012, DH - 0.02, 0.05, e * (w / 2 + 0.004), 0, fz, this.M.gold, { trim: true });
        const x0 = w / 2 + 0.055;
        this.box(HW - x0, 0.11, 0.02, (e * (HW + x0)) / 2, 0, fz - s * 0.002, this.M.walnut, { trim: true });
        this.box(HW - x0, 0.012, 0.014, (e * (HW + x0)) / 2, 0.862, fz - s * 0.004, this.M.gold, { trim: true });
        this.box(0.012, CEIL, 0.012, e * (x0 + 0.1), 0, fz - s * 0.005, this.M.gold, { trim: true });
      }
      this.box(w + 0.11, 0.055, 0.028, 0, DH, fz, this.M.gold, { trim: true });
    }
  }

  private partitions(): void {
    const M = this.M;
    // (the galley's doorway as wide as the corridor that runs into it: no corner to catch on running for the door)
    this.bulkhead(P_GALLEY, M.walnut, { door: 2 * CX - T });
    this.bulkhead(P_SUITE, M.walnut);
    this.bulkhead(P_CONF, M.walnut);
    this.bulkhead(P_LOUNGE, M.walnut);
    // The aft pressure bulkhead and the cockpit's front are the ends of the tube
    this.box(HW * 2, CEIL, T, 0, 0, Z_AFT + T / 2, M.crew, { collide: true, occlude: true, surface: 'metal' });
  }

  // -------------------------------------------------------------- ceilings

  /**
   * A panel hung just under the ceiling, w × len, its middle at (x, z), light
   * coming out all round it from behind: `face` what it's made of.
   */
  private raft(r: Room, x: number, z: number, w: number, len: number, face: 'walnut' | 'cream' | 'stars', glow: number, k: number): void {
    const y = CEIL - 0.062;
    if (face === 'walnut') this.box(w, 0.03, len, x, y, z, this.M.soffit, { trim: true });
    else if (face === 'cream') this.box(w, 0.03, len, x, y, z, this.M.ceiling, { trim: true });
    this.kit(x, y, z, 0, (q) => {
      if (face === 'stars') {
        q.box('satin', 0x05070e, w, 0.03, len, 0, 0.015, 0, 0, 0, 0, 0);
        const n = Math.round(len / w);
        for (let i = 0; i < n; i++) q.print('stars', w, len / n, 0, -0.001, -len / 2 + ((i + 0.5) * len) / n, HP, 0, (i % 2) * Math.PI, true);
      }
      for (const s of [-1, 1]) {
        q.box('metal', A.brass, 0.014, 0.044, len + 0.028, s * (w / 2 + 0.007), 0.016, 0, 0, 0, 0, 0.003);
        q.box('metal', A.brass, w + 0.028, 0.044, 0.014, 0, 0.016, s * (len / 2 + 0.007), 0, 0, 0, 0.003);
        // The strip itself, on top of the panel's edge: only its light shows, and a line of it
        q.box('glow', glow, 0.014, 0.012, len - 0.04, s * (w / 2 + 0.004), 0.045, 0, 0, 0, 0, 0);
        q.box('glow', glow, w - 0.04, 0.012, 0.014, 0, 0.045, s * (len / 2 + 0.004), 0, 0, 0, 0);
      }
    }, { fine: true });
    const o = 0.13;
    const yy = CEIL - 0.09;
    for (const s of [-1, 1]) {
      this.strip(r, [x + s * (w / 2 + o), yy, z - len / 2], [x + s * (w / 2 + o), yy, z + len / 2], glow, k, 1.5);
      this.strip(r, [x - w / 2, yy, z + s * (len / 2 + o)], [x + w / 2, yy, z + s * (len / 2 + o)], glow, k, 1.2);
    }
  }

  /** A light let into the ceiling, the pool it makes under it. */
  private spot(r: Room, x: number, z: number, hex: number, k: number, o: { cone?: number; y?: number } = {}): void {
    const y = o.y ?? CEIL;
    this.kit(x, y, z, 0, (q) => P.downlight(q, hex === 0xeaf2ff ? A.cool : A.warm), { fine: true });
    this.lamp(r, x, y - 0.02, z, hex, k, 3.1, { cone: o.cone ?? 0.8 });
  }

  // -------------------------------------------------------------- aft galley

  private galley(): void {
    const M = this.M;
    // The unit across the back wall: carts in their bays under a marble top, lockers and ovens over it
    const back = Z_AFT - 0.4;
    this.block(-1.8, 0, back - 0.375, 1.8, 0.95, back + 0.375);
    this.block(-1.8, 1.45, back - 0.105, 1.8, 2.35, back + 0.345);
    this.kit(0, 0, Z_AFT - 0.02, Math.PI, (k) => {
      P.galleyBase(k, 3.6, 0.75, 4);
      k.box('satin', A.gun, 3.6, 0.92, 0.46, 0, 1.905, 0.24, 0, 0, 0, 0.004);
      k.box('satin', A.alu, 3.62, 0.03, 0.49, 0, 1.455, 0.245, 0, 0, 0, 0.004);
      k.box('glow', A.cool, 3.4, 0.008, 0.03, 0, 1.437, 0.36, 0, 0, 0, 0);
      // The splashback, tiled in steel
      k.box('satin', A.alu, 3.6, 0.46, 0.012, 0, 1.22, 0.006, 0, 0, 0, 0);
      for (let i = 1; i < 6; i++) k.box('satin', A.gun, 0.006, 0.46, 0.003, -1.8 + i * 0.6, 1.22, 0.0135, 0, 0, 0, 0);
      for (const s of [-1, 1]) {
        k.in(s * 0.45, 1.79, 0.475, 0, 0, 0, () => P.oven(k, s < 0));
        k.in(s * 0.45, 2.21, 0.475, 0, 0, 0, () => P.lockerDoor(k, 0.52, 0.24));
        for (const dx of [-0.22, 0.22]) {
          k.in(s * 1.35 + dx, 1.73, 0.475, 0, 0, 0, () => P.lockerDoor(k, 0.42, 0.5));
          k.in(s * 1.35 + dx, 2.16, 0.475, 0, 0, 0, () => P.lockerDoor(k, 0.42, 0.32));
        }
      }
      for (const x of [-0.9, 0, 0.9]) k.box('satin', A.alu, 0.03, 0.9, 0.03, x, 1.9, 0.478, 0, 0, 0, 0.005);
      // Two pots on the go
      for (const x of [1.42, 1.06]) k.in(x, 0.99, 0.02, 0, 0, 0, () => P.brewer(k));
      // The crew's notes, stuck where they'd be read
      k.print('stickyA', 0.13, 0.13, -1.1, 1.78, 0.485, 0, 0, 0.08);
      k.print('stickyC', 0.13, 0.13, 1.57, 1.78, 0.485, 0, 0, -0.06);
      k.print('stickyB', 0.12, 0.12, 0.6, 2.24, 0.485, 0, 0, 0.1);
      // His birthday cake, on its board; the card that came with it
      k.in(-0.45, 0.99, 0.52, 0, 0, 0, () => {
        k.cyl('metal', A.brass, 0.17, 0.17, 0.008, 0, 0.004, 0, 0, 0, 0, 30);
        k.turn('matte', 0xfbf3ea, [[0, 0.008], [0.135, 0.008], [0.138, 0.02], [0.138, 0.1], [0.128, 0.112], [0, 0.112]], 0, 0, 0, 32);
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * Math.PI * 2;
          k.ball('matte', 0xe07aa4, 0.013, Math.cos(a) * 0.137, 0.017, Math.sin(a) * 0.137, 1, 1, 1, 7);
          k.ball('matte', 0xe07aa4, 0.012, Math.cos(a) * 0.118, 0.114, Math.sin(a) * 0.118, 1, 1, 1, 7);
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          k.cyl('satin', i % 2 ? 0x7ab0e0 : 0xf2c84a, 0.0035, 0.0035, 0.05, Math.cos(a) * 0.07, 0.137, Math.sin(a) * 0.07, 0, 0, 0, 6);
        }
      });
      k.in(-0.75, 0.99, 0.55, 0, 0, 0, () => {
        for (const s of [-1, 1]) k.in(0, 0.055, s * 0.018, -s * 0.3, s > 0 ? 0 : Math.PI, 0, () => {
          k.box('matte', 0xf6f0e2, 0.16, 0.11, 0.0012);
          if (s > 0) k.print('birthday', 0.156, 0.106, 0, 0, 0.0012);
        });
      });
    }, { surface: 'metal' });
    this.box(3.64, 0.04, 0.8, 0, 0.95, back, M.marble, { trim: true, uv: 0.8 });
    this.shade(0, back - 0.02, 3.7, 0.95, 0.7);
    // Two carts out on the floor, by the right wall: cover to come up behind
    for (const [z, laid] of [[26.6, true], [25.6, false]] as const) {
      this.kit(2.2, 0, z, 0, (k) => P.cart(k, laid), { surface: 'metal' });
      this.block(1.99, 0, z - 0.41, 2.41, 1.0, z + 0.41);
      this.shade(2.2, z, 0.5, 0.9);
    }
    // The crew's seats on the bulkhead either side of its doorway, their notices over them
    for (const s of [-1, 1]) {
      for (const x of [1.27, 1.77]) this.kit(s * x, 0, P_GALLEY + FACE, 0, (k) => P.jumpSeat(k), { fine: true });
      this.kit(s * 1.52, 1.95, P_GALLEY + FACE, 0, (k) => P.framed(k, s < 0 ? 'emergency' : 'crewNotice', 0.4, 0.533, { c: A.dark, f: 'satin' }), { fine: true });
      this.shade(s * 1.52, P_GALLEY + 0.3, 1.0, 0.5, 0.45);
    }
    // The hatch he comes up through: a steel coaming, its lid stood up open on its hinge, aft
    this.kit(1.2, 0, 28.2, 0, (k) => {
      for (const s of [-1, 1]) {
        k.box('metal', A.steel, 0.035, 0.014, 0.87, s * 0.418, 0.007, 0, 0, 0, 0, 0.004);
        k.box('metal', A.steel, 0.87, 0.014, 0.035, 0, 0.007, s * 0.418, 0, 0, 0, 0.004);
        k.cyl('metal', A.gun, 0.016, 0.016, 0.12, s * 0.26, 0.018, 0.43, 0, 0, HP, 12);
      }
      k.in(0, 0.012, 0.445, 0.3, 0, 0, () => {
        k.box('satin', A.alu, 0.8, 0.8, 0.03, 0, 0.4, 0.0, 0, 0, 0, 0.012);
        k.box('satin', A.gun, 0.68, 0.68, 0.012, 0, 0.4, -0.018, 0, 0, 0, 0.006);
        for (const s of [-1, 1]) k.box('satin', A.alu, 0.05, 0.66, 0.02, s * 0.17, 0.4, -0.028, 0, 0, 0, 0.005);
        for (let i = 0; i < 10; i++) k.box('satin', i % 2 ? 0x15171b : 0xe2b21c, 0.078, 0.036, 0.003, -0.351 + i * 0.078, 0.775, -0.0165, 0, 0, 0, 0);
        k.hose('metal', A.steel, [[-0.07, 0.62, -0.03], [-0.07, 0.62, -0.075], [0.07, 0.62, -0.075], [0.07, 0.62, -0.03]], 0.009, 18, 7);
      });
      k.rod('metal', A.steel, [0.36, 0.01, 0.2], [0.36, 0.5, 0.6], 0.007, 7);
    }, { surface: 'metal' });
    // Signs: over the doorway into the cabin, and by the door
    this.kit(0, 2.24, P_GALLEY + FACE, 0, (k) => P.plate(k, 'crewOnly', 0.86, 0.215), { fine: true });
    this.kit(-2.05, 2.27, (DOOR.z0 + DOOR.z1) / 2, 0, (k) => {
      for (const s of [-1, 1]) k.rod('metal', A.steel, [0, 0.05, s * 0.12], [0, 0.15, s * 0.12], 0.005, 6);
      k.box('satin', A.dark, 0.03, 0.13, 0.34, 0, 0, 0, 0, 0, 0, 0.006);
      for (const s of [-1, 1]) k.print('exit', 0.31, 0.105, s * 0.0158, 0, 0, 0, s * HP, 0, true);
    }, { fine: true });
    this.lamp('aft', -2.0, 2.15, 25.6, 0x40e080, 0.09, 1.3);
    // An extinguisher in the corner by the bulkhead, on its bracket
    this.kit(-HW + 0.11, 0.25, P_GALLEY + 0.24, HP, (k) => {
      k.turn('satin', A.red, [[0, 0], [0.066, 0], [0.07, 0.012], [0.07, 0.36], [0.05, 0.41], [0.02, 0.43], [0, 0.43]], 0, 0, 0, 20);
      k.cyl('metal', A.steel, 0.018, 0.02, 0.05, 0, 0.45, 0, 0, 0, 0, 12);
      k.box('satin', A.black, 0.03, 0.014, 0.13, 0, 0.485, 0.03, 0.2, 0, 0, 0.004);
      k.hose('satin', A.black, [[0.02, 0.45, 0], [0.075, 0.44, 0.01], [0.09, 0.3, 0.02], [0.08, 0.14, 0.02]], 0.009, 14, 7);
      k.box('matte', 0xf2efe6, 0.07, 0.1, 0.001, 0, 0.22, 0.0705, 0, 0, 0, 0);
      k.box('metal', A.steel, 0.15, 0.03, 0.012, 0, 0.28, -0.074, 0, 0, 0, 0.003);
    }, { fine: true });
    // Light: the crew's, white, out of three flat panels, and along under the lockers
    for (const z of [24.7, 26.9, 28.9]) {
      this.kit(0, CEIL, z, 0, (k) => {
        k.box('satin', A.alu, 1.3, 0.02, 0.5, 0, -0.01, 0, 0, 0, 0, 0.005);
        k.box('glow', 0xe4eefc, 1.22, 0.004, 0.42, 0, -0.021, 0, 0, 0, 0, 0);
      }, { fine: true });
      for (const x of [-0.4, 0.4]) this.lamp('aft', x, 2.2, z, 0xe6f0ff, 0.46, 3.6);
    }
    this.strip('aft', [-1.7, 1.38, Z_AFT - 0.36], [1.7, 1.38, Z_AFT - 0.36], 0xe6f0ff, 0.16, 1.0, 0.3);
    this.lamp('aft', 0.45, 1.75, Z_AFT - 0.6, 0xff9a40, 0.05, 0.7);
  }

  // -------------------------------------------------------------- the suite

  private suite(): { hide: THREE.Vector3; run: THREE.Vector3[] } {
    const M = this.M;
    const z0 = P_SUITE;
    const z1 = P_GALLEY;
    const mid = (z0 + z1) / 2;
    // The corridor's two walls, each with its doorways
    const corridorWall = (side: -1 | 1, doors: number[]): void => {
      const x = side * CX;
      const edges: [number, number][] = [];
      let at = z0 + T;
      for (const d of doors.sort((a, b) => a - b)) {
        edges.push([at, d - 0.45]);
        at = d + 0.45;
      }
      edges.push([at, z1 - T]);
      for (const [a, b] of edges) {
        this.box(T, CEIL, b - a, x, 0, (a + b) / 2, M.walnut, { collide: true, occlude: true });
        // Its skirting and its dado line, both sides
        for (const s of [-1, 1]) {
          this.box(0.018, 0.11, b - a, x + s * (T / 2 + 0.006), 0, (a + b) / 2, M.walnut, { trim: true });
          this.box(0.012, 0.012, b - a, x + s * (T / 2 + 0.004), 0.862, (a + b) / 2, M.gold, { trim: true, cell: 0.5 });
        }
      }
      // Panelled, both sides: a tall panel over a square one to every bay, a brass line let in round each
      const bays = [z0 + T, 10.65, 12.25, 13.75, 15.27, 16.85, 18.4, 19.8, 20.9, 22.1, z1 - T];
      this.kit(0, 0, 0, 0, (k) => {
        for (const [a, b] of edges) for (let i = 0; i + 1 < bays.length; i++) {
          const p = Math.max(a, bays[i]) + 0.09;
          const q = Math.min(b, bays[i + 1]) - 0.09;
          if (q - p < 0.3) continue;
          for (const s of [-1, 1]) for (const [y0, y1] of [[0.2, 0.78], [0.97, 2.12]]) {
            const fx = x + s * (T / 2 + 0.002);
            for (const [zz, w] of [[p, 0.012], [q, 0.012]]) k.box('metal', A.brass, 0.01, y1 - y0, w, fx, (y0 + y1) / 2, zz, 0, 0, 0, 0.002);
            for (const y of [y0, y1]) k.box('metal', A.brass, 0.01, 0.012, q - p, fx, y, (p + q) / 2, 0, 0, 0, 0.002);
          }
        }
      }, { fine: true });
      for (const d of doors) this.box(T, CEIL - DH, 0.9, x, DH, d, M.walnut, { collide: true, occlude: true });
      for (const d of doors) for (const f of [-1, 1]) {
        const fx = x + f * (T / 2 + 0.012);
        for (const s of [-1, 1]) this.box(0.025, DH, 0.05, fx, 0, d + s * 0.475, M.gold, { trim: true });
        this.box(0.025, 0.05, 1.0, fx, DH, d, M.gold, { trim: true });
      }
    };
    // Left: the bedroom (z 12.6 .. 23.5, door at 21.4) and its bathroom (z 8 .. 12.6, door at 9.4)
    // Right: the guest room (z 15.6 .. 23.5, door at 17) and the study (z 8 .. 15.6, door at 9.8)
    corridorWall(-1, [21.4, 9.4]);
    corridorWall(1, [17, 9.8]);
    this.box(HW - CX, CEIL, T, -(HW + CX) / 2, 0, 12.6, M.walnut, { collide: true, occlude: true });
    this.box(HW - CX, CEIL, T, (HW + CX) / 2, 0, 15.6, M.walnut, { collide: true, occlude: true });

    // ---- The corridor: a runner down it, him in gilt on both walls with a
    // light over every one, a low ceiling panel lit at its edges
    this.box(0.9, 0.012, z1 - z0 - 0.6, 0, 0.001, mid, M.rug, { trim: true, uv: 0.9 });
    for (const s of [-1, 1]) this.box(0.02, 0.013, z1 - z0 - 0.6, s * 0.44, 0.001, mid, M.gold, { trim: true, cell: 0.6 });
    this.raft('corridor', 0, mid, 0.72, z1 - z0 - 1.0, 'cream', 0xffd9a0, 0.2);
    const pictures: [number, number, PlanePrint][] = [[-1, 11.5, 'chairman'], [-1, 14.5, 'golf'], [-1, 17.6, 'office'], [1, 11.5, 'airworthy'], [1, 14.5, 'board'], [1, 20.4, 'registration']];
    const face = CX - T / 2;
    for (const [s, z, p] of pictures) {
      this.kit(s * face, 1.5, z, -s * HP, (k) => P.framed(k, p, 0.42, 0.525, { lamp: true }), { fine: true });
      this.lamp('corridor', s * (face - 0.14), 1.86, z, 0xffcf90, 0.075, 0.95);
    }
    for (const [s, z] of [[-1, 13], [-1, 16.05], [-1, 19.2], [-1, 22.7], [1, 13], [1, 18.8], [1, 22], [1, 8.75], [-1, 8.55]] as const) {
      this.kit(s * face, 1.62, z, -s * HP, (k) => P.sconce(k), { fine: true });
      this.lamp('corridor', s * (face - 0.14), 1.72, z, 0xffbe74, 0.24, 2.1);
    }
    for (const s of [-1, 1]) {
      this.box(0.012, 0.008, z1 - z0 - 0.5, s * (face - 0.02), 0.012, mid, M.warmLed, { trim: true });
      this.strip('corridor', [s * (face - 0.05), 0.06, z0 + 0.3], [s * (face - 0.05), 0.06, z1 - 0.3], 0xffb468, 0.05, 0.7, 0.5);
    }
    this.kit(face, 2.24, 17, -HP, (k) => P.plate(k, 'guestRoom', 0.62, 0.178), { fine: true });

    // ---- The bedroom: through the door from the corridor, the bed against
    // the outer wall, its head at a panel stood across behind it with him in
    // gilt on it; a walkway down the corridor side; his wardrobe beyond
    // (its head no wider than leaves him room to walk round to the rest of it)
    const bx = -2.155;
    this.block(bx - 0.6, 0, 16.75, bx + 0.6, 0.42, 18.85);
    this.block(bx - 0.66, 0, 16.56, bx + 0.66, 1.15, 16.74);
    this.kit(bx, 0, 17.8, 0, (k) => P.bed(k, 1.2, 2.1, 1.15), {});
    this.shade(bx, 17.85, 1.35, 2.3, 0.75);
    this.box(1.32, CEIL, 0.07, bx, 0, 16.6, M.walnut, { collide: true, occlude: true });
    for (const s of [-1, 1]) this.box(0.02, CEIL, 0.085, bx + s * 0.66, 0, 16.6, M.gold, { trim: true });
    this.kit(bx, 1.75, 16.636, 0, (k) => P.framed(k, 'chairman', 0.44, 0.55, { lamp: true }), { fine: true });
    for (const s of [-1, 1]) {
      this.kit(bx + s * 0.52, 1.5, 16.636, 0, (k) => P.sconce(k), { fine: true });
      this.lamp('bed', bx + s * 0.5, 1.6, 16.8, 0xffb466, 0.24, 2.4);
    }
    this.kit(bx, 0, 19.22, 0, (k) => P.bedBench(k, 1.1), {});
    this.block(bx - 0.55, 0, 19.02, bx + 0.55, 0.42, 19.42);
    this.shade(bx, 19.22, 1.15, 0.45, 0.55);
    // The wardrobe, forward of the bed, against the corridor's wall: where he waits it out
    this.kit(-0.79, 0, 14.2, -HP, (k) => P.wardrobe(k, 1.6, 0.53, 2.1, 4), {});
    this.box(0.5, 2.1, 1.56, -1.05, 0, 14.2, M.walnut, { collide: true, occlude: true, trim: true });
    this.shade(-1.05, 14.2, 0.65, 1.7);
    this.lamp('bed', -1.7, 2.1, 14.2, 0xffca88, 0.3, 2.4);
    // A rug under it all, a chair by the window with a lamp
    this.box(1.9, 0.012, 3.6, -1.86, 0.001, 18.1, M.rug, { trim: true });
    this.kit(-2.24, 0, 14.0, -HP - 0.35, (k) => P.club(k, A.cream), {});
    this.block(-2.64, 0, 13.62, -1.86, 0.6, 14.38);
    this.shade(-2.24, 14.0, 0.9, 0.9);
    this.kit(-2.52, 0, 14.95, 0, (k) => {
      P.endTable(k);
      k.in(0, 0.5, 0, 0, 0, 0, () => P.tableLamp(k, A.oxblood));
    }, {});
    this.block(-2.7, 0, 14.77, -2.34, 0.5, 15.13);
    this.lamp('bed', -2.5, 0.95, 14.95, 0xffb060, 0.4, 2.3);
    this.shade(-2.52, 14.95, 0.42, 0.42, 0.5);
    this.raft('bed', -1.76, 19.6, 1.1, 5.6, 'stars', 0xffc98a, 0.14);
    this.raft('bed', -1.76, 14.6, 1.1, 2.6, 'cream', 0xffc98a, 0.12);

    // ---- The bathroom: marble, his basin under a mirror with a light round it, a shower, and the gold lavatory
    this.box(HW - CX - 0.12, 0.02, 4.4, -(HW + CX) / 2, 0.001, 10.3, M.marble, { trim: true, uv: 0.8, cell: 0.2 });
    this.box(0.02, 0.92, 4.4, -HW + 0.012, 0, 10.3, M.marble, { trim: true, uv: 0.8 });
    this.kit(-HW + 0.024, 0, 10.6, HP, (k) => P.vanity(k, 1.2), {});
    this.block(-HW, 0, 10, -2.16, 0.86, 11.2);
    this.shade(-2.45, 10.6, 0.7, 1.3);
    for (const z of [10.2, 11.0]) this.lamp('bath', -2.6, 1.45, z, 0xfff0d8, 0.42, 2.6);
    this.kit(-2.24, 0, 12.06, HP, (k) => P.shower(k, 0.94, 1.06), {});
    this.block(-HW, 0, 11.58, -1.7, 2.0, 12.54);
    this.kit(-2.4, 0, P_SUITE + FACE, 0, (k) => P.lavatory(k), {});
    this.block(-2.62, 0, P_SUITE + FACE, -2.18, 0.82, 8.72);
    this.shade(-2.4, 8.5, 0.5, 0.75, 0.55);
    this.kit(-1.5, 1.55, P_SUITE + FACE, 0, (k) => P.framed(k, 'pleaseNote', 0.5, 0.3), { fine: true });
    for (const [x, z] of [[-1.5, 9.0], [-1.5, 10.6], [-2.2, 8.6], [-2.2, 12.0]]) this.spot('bath', x, z, 0xfff0d8, 0.75);
    this.lamp('bath', -1.7, 2.1, 10.2, 0xfff0d8, 0.4, 3);

    // ---- The guest room: a smaller bed, its head aft; a lamp and a sconce or two
    this.kit(1.9, 0, 20.4, Math.PI, (k) => P.bed(k, 1.3, 2.0, 1.0, A.cognac), {});
    this.block(1.25, 0, 19.4, 2.55, 0.42, 21.4);
    this.block(1.22, 0, 21.39, 2.58, 1.0, 21.51);
    this.shade(1.9, 20.35, 1.45, 2.2, 0.75);
    this.kit(2.48, 0, 18.7, 0, (k) => {
      P.endTable(k);
      k.in(0, 0.5, 0, 0, 0, 0, () => P.tableLamp(k, 0x2f5a50));
    }, {});
    this.block(2.3, 0, 18.52, 2.66, 0.5, 18.88);
    this.lamp('guest', 2.46, 0.95, 18.7, 0xffb060, 0.4, 2.4);
    for (const z of [19, 22.4]) {
      this.kit(CX + T / 2, 1.62, z, HP, (k) => P.sconce(k), { fine: true });
      this.lamp('guest', CX + T / 2 + 0.12, 1.72, z, 0xffbe74, 0.22, 2.2);
    }
    this.raft('guest', 1.76, 19.4, 1.1, 5.4, 'cream', 0xffc98a, 0.13);

    // ---- The study: a desk under the windows with a green lamp on it, a chair, a safe, the shredder, busy
    this.kit(2.36, 0, 12.4, -HP, (k) => {
      P.desk(k, 1.6, 0.7);
      k.in(0.52, 0.752, -0.16, 0, -0.35, 0, () => P.bankersLamp(k));
      k.in(-0.1, 0.753, -0.02, 0, 0.08, 0, () => P.laptop(k));
      k.in(-0.62, 0.752, -0.18, 0, 0, 0, () => {
        k.turn('metal', A.brass, [[0, 0], [0.036, 0], [0.04, 0.09], [0.036, 0.09], [0.032, 0.006], [0, 0.006]], 0, 0, 0, 16);
        for (let i = 0; i < 4; i++) k.rod('satin', [A.black, A.red, A.navy, 0xe2b21c][i], [0, 0.01, 0], [Math.cos(i * 1.7) * 0.036, 0.15, Math.sin(i * 1.7) * 0.036], 0.0036, 6);
      });
    }, {});
    this.block(2.0, 0, 11.6, 2.7, 0.75, 13.2);
    this.shade(2.36, 12.4, 0.8, 1.7);
    this.lamp('study', 2.4, 1.02, 12.95, 0xffe0a0, 0.3, 1.4);
    this.lamp('study', 2.25, 1.0, 12.3, 0xcfe0ff, 0.06, 0.8);
    this.boardChair(1.75, 12.4, -HP, A.oxblood);
    this.kit(2.72, 0, 9.0, -HP, (k) => P.safe(k, 0.6, 0.8, 0.6), { surface: 'metal' });
    this.block(2.1, 0, 8.7, 2.7, 0.8, 9.3);
    this.shade(2.42, 9.0, 0.7, 0.7);
    this.kit(2.45, 0, 15.53, Math.PI, (k) => P.shredder(k), {});
    this.block(2.24, 0, 15.22, 2.66, 0.58, 15.54);
    this.shade(2.45, 15.38, 0.5, 0.4, 0.5);
    this.raft('study', 1.76, 11.8, 1.1, 5.0, 'cream', 0xffc98a, 0.13);
    for (const z of [10.2, 12.4, 14.4]) this.spot('study', 1.76, z, 0xffdca8, 1.0, { y: CEIL - 0.062 });

    // Where the boss hides (in the wardrobe's shadow), and his run from there
    // out of the bedroom, down the corridor and across the galley to the door
    // He waits it out in there, just inside the door; then out into the
    // corridor, where he stops and turns to look up the plane (the scene
    // holds him at the third point), and on at a run to the aft door
    const hide = new THREE.Vector3(-1.35, 0, 21.4);
    const run = [
      hide.clone(),
      new THREE.Vector3(-0.2, 0, 21.25),
      new THREE.Vector3(0, 0, 20.9),
      new THREE.Vector3(0, 0, 22.8),
      new THREE.Vector3(-0.6, 0, 24.6),
      new THREE.Vector3(-2.05, 0, 25.6)
    ];
    // A teddy on his pillows (loose: it floats in the dive, like everything else)
    const teddy = new THREE.Group();
    this.kit(0, 0, 0, 0, (k) => {
      const fur = 0x9a6634;
      const pale = 0xd8b088;
      k.add('matte', 0xffffff, flesh([
        { a: [0, 0.075, 0], ra: 0.07, s: [1, 1.05, 0.92], k: 0.02 },
        { a: [0, 0.182, -0.008], ra: 0.056, s: [1.08, 0.96, 0.96], k: 0.012 },
        { a: [0, 0.17, -0.05], ra: 0.025, s: [1.1, 0.85, 1], k: 0.01 },
        ...[-1, 1].flatMap((s) => [
          { a: [s * 0.046, 0.228, -0.004] as [number, number, number], ra: 0.021, s: [1, 1, 0.6] as [number, number, number], k: 0.006 },
          { a: [s * 0.055, 0.115, -0.01] as [number, number, number], b: [s * 0.082, 0.065, -0.05] as [number, number, number], ra: 0.024, rb: 0.022, k: 0.01 },
          { a: [s * 0.04, 0.03, -0.02] as [number, number, number], b: [s * 0.055, 0.024, -0.09] as [number, number, number], ra: 0.03, rb: 0.027, k: 0.012 }
        ])
      ], 0.0075, undefined, (x, y, z, c) => {
        // (his muzzle, his tummy, the soles of his feet paler)
        const muzzle = Math.hypot(x, y - 0.168, z + 0.066) < 0.03;
        const tummy = z < -0.04 && Math.hypot(x, y - 0.075) < 0.045;
        const sole = z < -0.105;
        c.multiply(new THREE.Color(muzzle || tummy || sole ? pale : fur));
      }));
      k.ball('satin', A.black, 0.0085, 0, 0.181, -0.076, 1.3, 0.9, 0.8, 8);
      for (const s of [-1, 1]) {
        k.ball('satin', A.black, 0.0068, s * 0.022, 0.2, -0.057, 1, 1, 0.7, 8);
        k.add('satin', A.red, plump(0.034, 0.024, 0.012, { n: 3, seg: [5, 4, 3] }), s * 0.02, 0.128, -0.054, 0, 0, s * 0.25);
      }
      k.ball('satin', A.red, 0.007, 0, 0.128, -0.058, 1, 1, 1, 7);
    }, { into: teddy });
    teddy.position.set(-2.155, 0.62, 17.42);
    teddy.rotation.y = Math.PI + 0.25;
    this.group.add(teddy);
    this.loose.push(teddy);
    return { hide, run };
  }

  // -------------------------------------------------------------- conference

  private boardChair(x: number, z: number, ry: number, c?: number): void {
    this.kit(x, 0, z, ry, (k) => P.boardChair(k, c), {});
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(x - 0.24, 0, z - 0.24), new THREE.Vector3(x + 0.24, 0.52, z + 0.24)) });
    this.shade(x, z, 0.56, 0.56, 0.55);
  }

  private conference(): void {
    const M = this.M;
    // The long table, down the middle, chairs either side
    const top = new THREE.Mesh(cutout(P.boatPlan(1.15, 6.8), 0.05, 0.012, 20), M.walnut);
    top.position.set(0, 0.74, 1.4);
    top.userData.surface = 'wood';
    this.parts.conf.solid.add(top);
    this.block(-0.575, 0.74, -2.0, 0.575, 0.79, 4.8);
    const places = Array.from({ length: 6 }, (_, i) => -1.4 + i * 1.12);
    this.kit(0, 0, 1.4, 0, (k) => P.boardTableParts(k, 1.15, 6.8, places, 1.4), {});
    this.shade(0, 1.4, 1.35, 6.9, 0.72);
    places.forEach((z, i) => {
      for (const s of [-1, 1]) {
        this.boardChair(s * 0.95, z, s * HP);
        this.kit(s * 0.37, 0.79, z, s < 0 ? 0 : Math.PI, (k) => P.place(k, `yes${i * 2 + (s < 0 ? 1 : 2)}` as PlanePrint), { fine: true });
      }
    });
    // On the forward bulkhead: the quarterly numbers, all bad; and a poster
    this.kit(1.68, 1.5, P_CONF + FACE, 0, (k) => P.screen(k, 'chart', 1.62, 0.93), { fine: true });
    this.lamp('conf', 1.68, 1.5, P_CONF + 0.35, 0x6a92d8, 0.22, 1.6);
    this.kit(-1.7, 1.46, P_CONF + FACE, 0, (k) => P.framed(k, 'ambition', 0.62, 0.775, { c: A.dark, f: 'satin', lamp: true }), { fine: true });
    // On the aft one: the plan, on a whiteboard, and his wanted man
    this.kit(-1.75, 1.46, P_SUITE - FACE, Math.PI, (k) => {
      k.box('metal', A.steel, 1.42, 0.92, 0.02, 0, 0, 0.01, 0, 0, 0, 0.006);
      k.print('whiteboard', 1.36, 0.86, 0, 0, 0.0208);
      k.box('metal', A.steel, 0.7, 0.012, 0.07, 0, -0.47, 0.045, 0, 0, 0, 0.004);
      [A.navy, A.red, A.green, A.black].forEach((c, i) => k.rod('satin', c, [-0.24 + i * 0.13, -0.456, 0.05], [-0.14 + i * 0.13, -0.456, 0.055], 0.008, 8));
      k.box('satin', A.dark, 0.13, 0.035, 0.045, 0.26, -0.446, 0.05, 0, 0.1, 0, 0.006);
    }, { fine: true });
    this.kit(1.6, 1.48, P_SUITE - FACE, Math.PI, (k) => P.framed(k, 'wanted', 0.44, 0.585, { c: A.walnutDark, f: 'satin', lamp: true }), { fine: true });
    for (const [x, z] of [[-1.7, P_CONF + 0.3], [1.6, P_SUITE - 0.3], [-1.75, P_SUITE - 0.35]]) this.lamp('conf', x, 2.0, z, 0xffd9a0, 0.16, 1.3);
    // The security post: its console against the right wall by the aft bulkhead, the cameras over it
    this.kit(2.74, 0, 5.8, -HP, (k) => P.console(k, 2.2), {});
    this.block(2.0, 0, 4.7, 2.7, 0.78, 6.9);
    this.shade(2.38, 5.8, 0.85, 2.3);
    this.kit(HW - 0.002, 1.44, 5.8, -HP, (k) => P.monitorWall(k, 0.84, 0.47), {});
    for (const z of [5.35, 6.25]) this.lamp('conf', 2.5, 1.35, z, 0x8ff0b0, 0.17, 1.5);
    this.boardChair(1.6, 5.8, -HP, A.oxblood);
    // A credenza along the left with this very plane on it in little, and a lamp
    this.kit(-HW + 0.03, 0, 4.6, HP, (k) => P.credenza(k, 2.6, 0.5), {});
    this.block(-HW, 0, 3.3, -2.25, 0.8, 5.9);
    this.shade(-2.5, 4.6, 0.65, 2.7);
    this.kit(-2.5, 0.802, 4.6, 0, (k) => P.planeModel(k), { fine: true });
    this.kit(-2.52, 0.802, 5.6, 0, (k) => P.tableLamp(k), { fine: true });
    this.lamp('conf', -2.5, 1.2, 5.6, 0xffb060, 0.42, 2.3);
    // Over the doorways: what the rooms are
    this.kit(0, 2.245, P_SUITE - FACE, Math.PI, (k) => P.plate(k, 'suite', 0.86, 0.2), { fine: true });
    this.kit(0, 2.245, P_CONF + FACE, 0, (k) => P.plate(k, 'boardroomA', 0.86, 0.2), { fine: true });
    this.kit(0, 2.245, P_CONF - FACE, Math.PI, (k) => P.plate(k, 'boardroomB', 0.86, 0.2), { fine: true });
    // Overhead: a long walnut panel, light round its edge, and two bars of it hung low over the table
    this.raft('conf', 0, 1.2, 2.3, 10.6, 'walnut', 0xffd2a0, 0.21);
    for (const z of [-0.2, 3.0]) {
      this.kit(0, CEIL - 0.062, z, 0, (k) => {
        for (const s of [-1, 1]) k.rod('metal', A.brass, [0, 0, s * 1.0], [0, -0.17, s * 1.0], 0.004, 6);
        k.box('metal', A.brass, 0.05, 0.034, 2.6, 0, -0.187, 0, 0, 0, 0, 0.008);
        k.box('glow', 0xfff0d2, 0.036, 0.006, 2.54, 0, -0.2055, 0, 0, 0, 0, 0);
      }, { fine: true });
      this.strip('conf', [0, 2.1, z - 1.25], [0, 2.1, z + 1.25], 0xffe2b8, 0.5, 2.6, 0.42);
    }
    for (let z = -5.1; z < 7.6; z += 1.6) for (const s of [-1, 1]) this.spot('conf', s * 1.75, z, 0xffdca8, 0.95);
  }

  // -------------------------------------------------------------- the lounge

  private lounge(): { chair: THREE.Vector3; cigar: THREE.Vector3 } {
    const M = this.M;
    // A rug the width of it, a gold border
    this.box(4.4, 0.012, 13.6, 0, 0.001, -14, M.rug, { trim: true, cell: 0.2 });
    for (const s of [-1, 1]) {
      this.box(0.05, 0.014, 13.6, s * 2.12, 0.001, -14, M.gold, { trim: true });
      this.box(4.29, 0.014, 0.05, 0, 0.001, -14 + s * 6.72, M.gold, { trim: true });
    }
    // ---- Left: two long sofas under the windows, each with its table, a lamp at its end
    for (const z of [-9.6, -16.8]) {
      this.kit(-2.25, 0, z, -HP, (k) => P.sofa(k, 3), {});
      this.block(-2.675, 0, z - 1.24, -1.825, 0.55, z + 1.24);
      this.shade(-2.2, z, 1.0, 2.6, 0.7);
      this.lowTable(-1.15, z);
    }
    for (const z of [-7.98, -18.46]) {
      this.kit(-2.48, 0, z, 0, (k) => {
        P.endTable(k);
        k.in(0, 0.5, 0, 0, 0, 0, () => P.tableLamp(k, z > -10 ? A.oxblood : 0x2f5a50));
      }, {});
      this.block(-2.66, 0, z - 0.18, -2.3, 0.5, z + 0.18);
      this.shade(-2.48, z, 0.42, 0.42, 0.5);
      this.lamp('lounge', -2.46, 0.95, z, 0xffac58, 0.62, 2.9);
    }
    this.loose.push(this.glass(-1.02, 0.452, -9.42), this.glass(-1.3, 0.452, -16.62), this.glass(-0.98, 0.452, -17.0));
    // ---- Right, aft: the bar, its back wall lit through the stone
    const barX = 1.95;
    const bz = -9.4;
    this.kit(barX - 0.5, 0, bz, 0, (k) => P.barFront(k, 4.6), {});
    this.block(barX - 0.775, 0, bz - 2.3, barX - 0.225, 1.08, bz + 2.3);
    this.shade(barX - 0.55, bz, 0.8, 4.7);
    this.box(0.7, 0.05, 4.7, barX - 0.52, 1.08, bz, M.marble, { trim: true, uv: 0.8, cell: 0.16 });
    this.kit(barX - 0.52, 1.08, bz, 0, (k) => {
      for (const s of [-1, 1]) {
        k.box('metal', A.brass, 0.008, 0.022, 4.716, s * 0.354, 0.012, 0, 0, 0, 0, 0.002);
        k.box('metal', A.brass, 0.716, 0.022, 0.008, 0, 0.012, s * 2.354, 0, 0, 0, 0.002);
      }
    }, { fine: true });
    this.strip('lounge', [1.12, 1.02, bz - 2.2], [1.12, 1.02, bz + 2.2], 0xffb868, 0.13, 1.2, 0.28);
    // (looked over: the men can see across it)
    this.kit(2.77, 0, -9.6, 0, (k) => P.backBar(k, 5.2, [1.05, 1.5]), {});
    this.block(2.48, 0, -12.18, 2.76, 2.0, -7.02);
    this.box(0.1, 2.0, 5.16, 2.72, 0, -9.6, M.black, { occlude: true, trim: true });
    this.strip('lounge', [2.42, 1.25, -12.0], [2.42, 1.25, -7.2], 0xff9a3c, 0.3, 2.3, 0.4);
    this.strip('lounge', [2.42, 1.7, -12.0], [2.42, 1.7, -7.2], 0xff9a3c, 0.24, 2.0, 0.4);
    const r = C.rng(31);
    const tints = [0x7a3a0c, 0x2c5a30, 0xd8c89a, 0x7a1020, 0x32406a, 0xb87a20];
    // Drawn all together; each has a plain twin of its own, drawn nowhere, to be hit, and to take its share of the drawing with it
    const glassware = pkit();
    const shapes: THREE.Mesh[] = [];
    const bottle = (x: number, y: number, z: number, h: number, kind: number, tint: number, rz = 0): void => {
      const ry = (r() - 0.5) * 0.7;
      const label = (['labelA', 'labelB', 'labelC', 'labelD'] as PlanePrint[])[Math.floor(r() * 4)];
      glassware.in(x, y, z, 0, ry, rz, () => P.bottle(glassware, kind, h, tint, label));
      const twin = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.042, h, 8).translate(0, h / 2, 0), M.glass);
      twin.position.set(x, y, z);
      twin.rotation.z = rz;
      twin.updateMatrixWorld(true);
      twin.userData.surface = 'glass';
      twin.userData.tint = tint;
      twin.userData.shatter = (): void => {
        const back = twin.matrixWorld.clone().invert();
        const v = new THREE.Vector3();
        for (const m of shapes) {
          const p = m.geometry.attributes.position as THREE.BufferAttribute;
          for (let i = 0; i < p.count; i++) {
            v.fromBufferAttribute(p, i).applyMatrix4(back);
            if (v.x * v.x + v.z * v.z < 0.0039 && v.y > -0.02 && v.y < h + 0.04) p.setXYZ(i, x, y, z);
          }
          p.needsUpdate = true;
        }
      };
      this.barBottles.push(twin);
    };
    for (const y of [1.05, 1.5]) {
      let i = 0;
      for (let z = -11.98; z < -7.2; i++) {
        const kind = Math.floor(r() * 4.4);
        // (none behind a post)
        if (![-12.15, -10.467, -8.733, -7.05].some((q) => Math.abs(z - q) < 0.08)) bottle(2.5, y, z, [0.35, 0.36, 0.29, 0.33, 0.34][kind] + r() * 0.03, kind, tints[Math.floor(r() * tints.length)]);
        z += 0.115 + r() * 0.035 + (i % 6 === 5 ? 0.09 : 0);
      }
    }
    // And a few out on the bar top, open; one on ice
    for (const [z, k, t] of [[-11.4, 2, 0], [-10.62, 0, 3], [-9.7, 4, 5], [-7.92, 3, 2]]) bottle(barX - 0.42, 1.13, z, 0.33, k, tints[t]);
    this.kit(barX - 0.42, 1.13, -9.02, 0, (k) => P.iceBucket(k), { fine: true });
    bottle(barX - 0.4, 1.16, -9.02, 0.36, 1, tints[1], -0.24);
    const drawn = glassware.build();
    shapes.push(...(drawn.children as THREE.Mesh[]));
    this.group.add(drawn);
    this.kit(barX - 0.42, 1.13, -8.72, 0, (k) => k.in(0, 0, 0, 0, 0, 0, () => P.barThings(k), 0.86), { fine: true });
    // Stools, turned to it
    for (let i = 0; i < 4; i++) {
      const z = -11.2 + i * 1.2;
      this.kit(barX - 1.05, 0, z, -HP + [0.15, -0.3, 0.05, 0.5][i], (k) => P.stool(k), {});
      this.shade(barX - 1.05, z, 0.42, 0.42, 0.5);
    }
    this.loose.push(this.glass(barX - 0.6, 1.13, -8.95 + 0.45), this.glass(barX - 0.66, 1.13, -10.2), this.glass(barX - 0.62, 1.13, -11.0));
    // The lounge's name in pink over it
    const neon = new THREE.Mesh(
      new THREE.PlaneGeometry(1.8, 0.24),
      new THREE.MeshBasicMaterial({ map: tex(C.neonCanvas(['The Lounge'], '#ff3fa8'), 1, 1), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    neon.position.set(2.472, 2.12, -9.6);
    neon.rotation.y = -HP;
    this.group.add(neon);
    this.strip('lounge', [2.2, 2.1, -10.4], [2.2, 2.1, -8.8], 0xff3fa8, 0.14, 1.7, 0.4);
    // A tip jar, and whose tips they are
    this.kit(1.32, 1.13, -7.4, 0, (k) => {
      k.turn('glass', 0, [[0, 0], [0.05, 0], [0.055, 0.01], [0.055, 0.12], [0.045, 0.135], [0.048, 0.145]], 0, 0, 0, 18);
      for (let i = 0; i < 6; i++) k.box('matte', 0x7ab07a, 0.066, 0.002, 0.03, 0, 0.012 + i * 0.013, 0, 0.3 * Math.sin(i * 3), i * 1.1, 0.25, 0);
      k.wrap('tips', 0.0556, 0.045, 1.5, 0, 0.07, 0, -HP);
    }, { fine: true });

    // ---- Right, forward: the boss's own corner. Two club chairs, and his,
    // bigger, buttoned, gold-footed, facing down the cabin, the cigar still going
    for (const [z, ry] of [[-15.9, 0.2], [-19.1, Math.PI - 0.2]] as const) {
      this.kit(1.75, 0, z, ry, (k) => P.club(k, A.cognac), {});
      this.block(1.33, 0, z - 0.36, 2.17, 0.6, z + 0.36);
      this.shade(1.75, z, 0.95, 0.9);
    }
    const chair = new THREE.Vector3(0.9, 0, -17.5);
    this.kit(chair.x, 0, chair.z, Math.PI, (k) => P.throne(k), {});
    this.block(chair.x - 0.44, 0, chair.z - 0.42, chair.x + 0.44, 0.6, chair.z + 0.42);
    this.shade(chair.x, chair.z, 1.05, 1.05);
    this.lowTable(1.85, -17.5);
    this.spot('lounge', 0.95, -17.3, 0xffd8a0, 2.0, { cone: 0.84 });
    this.spot('lounge', 1.8, -17.5, 0xffd8a0, 1.3, { cone: 0.86 });
    // His ashtray, the cigar, his mug
    this.kit(1.7, 0.452, -17.3, 0, (k) => {
      k.turn('satin', 0x20262c, [[0, 0], [0.074, 0], [0.084, 0.012], [0.086, 0.034], [0.074, 0.034], [0.066, 0.012], [0, 0.01]], 0, 0, 0, 24);
      k.cyl('matte', 0x9a968e, 0.05, 0.04, 0.006, 0, 0.014, 0, 0, 0, 0, 14);
      k.rod('matte', 0x5a3418, [-0.075, 0.032, 0], [0.056, 0.045, 0], 0.0105, 12, 0.0095);
      k.rod('metal', A.brass, [-0.045, 0.035, 0], [-0.03, 0.0365, 0], 0.0111, 12);
      k.rod('matte', 0xb8b4ac, [0.052, 0.0446, 0], [0.068, 0.0462, 0], 0.0096, 12, 0.0084);
      k.ball('glow', 0xff5a1c, 0.0072, 0.066, 0.046, 0, 1, 1, 1, 8);
    }, { fine: true });
    const cigarTip = new THREE.Vector3(1.77, 0.5, -17.3);
    this.loose.push(this.glass(1.98, 0.452, -17.66));
    const mug = new THREE.Group();
    this.kit(0, 0, 0, 0, (k) => {
      k.turn('satin', A.linen, [[0, 0], [0.036, 0], [0.04, 0.008], [0.04, 0.09], [0.036, 0.09], [0.035, 0.012], [0, 0.01]], 0, 0, 0, 18);
      k.ring('satin', A.linen, 0.026, 0.006, 0.044, 0.047, 0, 0, 0, 0, 14, 6);
      k.box('satin', A.navy, 0.04, 0.03, 0.002, 0, 0.05, 0.04, 0, 0, 0, 0);
    }, { into: mug });
    mug.position.set(2.06, 0.452, -17.24);
    mug.rotation.y = 2.2;
    this.group.add(mug);
    this.loose.push(mug);
    // Him in gold, on a plinth by the forward bulkhead, his own light on him
    this.kit(2.3, 0, -21.35, 0, (k) => P.plinth(k, 0.46, 1.0), { surface: 'concrete' });
    this.block(2.05, 0, -21.6, 2.55, 1.0, -21.1);
    this.kit(2.3, 1.0, -21.35, Math.PI - 0.5, (k) => P.bust(k), { surface: 'metal' });
    this.kit(2.3, 0.8, -21.35 + 0.231, 0, (k) => P.plate(k, 'chairmanPlate', 0.34, 0.095), { fine: true });
    this.shade(2.3, -21.35, 0.62, 0.62);
    this.spot('lounge', 2.02, -20.75, 0xffe0a8, 2.2, { cone: 0.86 });
    this.lamp('lounge', 1.85, 1.95, -20.7, 0xffdca0, 0.5, 1.5);
    // On the bulkheads: his business news; the way there; darts, and who at
    this.kit(-1.68, 1.5, P_LOUNGE + FACE, 0, (k) => P.screen(k, 'news', 1.7, 0.97), { fine: true });
    this.lamp('lounge', -1.68, 1.5, P_LOUNGE + 0.35, 0x5a8ce0, 0.3, 1.9);
    this.kit(1.24, 1.55, P_LOUNGE + FACE, 0, (k) => P.framed(k, 'route', 0.6, 0.3), { fine: true });
    this.kit(1.72, 1.7, P_CONF - FACE, Math.PI, (k) => P.plate(k, 'noSmoking', 0.44, 0.3), { fine: true });
    this.kit(-1.55, 1.5, P_CONF - FACE, Math.PI, (k) => {
      k.cyl('satin', A.walnutDark, 0.33, 0.33, 0.02, 0, 0, 0.01, HP, 0, 0, 40);
      k.cyl('satin', 0x101113, 0.245, 0.245, 0.035, 0, 0, 0.02, HP, 0, 0, 40);
      k.add('label', 0xffffff, k.cut(new THREE.CircleGeometry(0.232, 40), 'dartboard'), 0, 0, 0.0382);
      k.ring('metal', A.steel, 0.234, 0.004, 0, 0, 0.038, 0, 0, 0, 40, 5);
      k.print('raviPhoto', 0.15, 0.1875, -0.04, 0.03, 0.0395, 0, 0, -0.1);
      for (const [x, y, a, b] of [[-0.06, 0.07, 0.2, 0.12], [0.0, 0.03, -0.25, 0.2], [-0.075, -0.01, 0.35, -0.05]]) {
        k.in(x, y, 0.04, b, a, 0, () => {
          k.rod('metal', A.steel, [0, 0, 0], [0, 0, 0.034], 0.0014, 5);
          k.rod('metal', A.brass, [0, 0, 0.032], [0, 0, 0.078], 0.0044, 8);
          k.rod('satin', A.black, [0, 0, 0.078], [0, 0, 0.12], 0.002, 5);
          for (const q of [0, HP]) k.box('satin', A.red, 0.03, 0.0012, 0.03, 0, 0, 0.13, 0, 0, q, 0);
        });
      }
    }, { fine: true });
    this.spot('lounge', -1.55, -6.75, 0xffe0b0, 1.5, { cone: 0.86 });
    // His putting green, between the sofas: two cuts of grass in a walnut kerb, a cup and its flag; the putter against the wall
    this.kit(-1.95, 0.013, -13.2, 0, (k) => {
      const w = 1.2;
      const l = 3.2;
      for (let i = 0; i < 12; i++) k.slab('matte', i % 2 ? 0x2c6a34 : 0x377a3e, w, 0.02, l / 12, 0, 0.01, -l / 2 + ((i + 0.5) * l) / 12, 0.2);
      for (const s of [-1, 1]) {
        k.box('satin', A.walnut, 0.045, 0.034, l + 0.09, s * (w / 2 + 0.0225), 0.017, 0, 0, 0, 0, 0.008);
        k.box('satin', A.walnut, w, 0.034, 0.045, 0, 0.017, s * (l / 2 + 0.0225), 0, 0, 0, 0.008);
      }
      k.cyl('satin', 0x060708, 0.054, 0.054, 0.001, -0.2, 0.0206, -1.25, 0, 0, 0, 24);
      k.ring('satin', 0xf2f2ee, 0.056, 0.0035, -0.2, 0.0208, -1.25, HP, 0, 0, 26, 5);
      k.cyl('satin', 0xf2f2ee, 0.005, 0.005, 0.72, -0.2, 0.38, -1.25, 0, 0, 0, 8);
      for (const s of [-1, 1]) k.print('flag18', 0.2, 0.13, -0.098, 0.665, -1.25 + s * 0.001, 0, s > 0 ? 0 : Math.PI);
      k.in(0.7, 0, -1.42, 0, HP, 0, () => {
        k.box('satin', A.walnut, 0.28, 0.18, 0.016, 0, 0.13, 0, -0.18, 0, 0, 0.004);
        k.in(0, 0.13, 0, -0.18, 0, 0, () => k.print('hole1', 0.25, 0.156, 0, 0, 0.0088));
        for (const s of [-1, 1]) k.rod('metal', A.brass, [s * 0.09, 0, 0.03], [s * 0.09, 0.09, 0.0], 0.006, 7);
      });
      // The putter, leaning on the wall
      k.rod('metal', A.steel, [-0.62, 0.02, 1.86], [-0.79, 0.62, 1.9], 0.0055, 8);
      k.rod('satin', A.black, [-0.79, 0.62, 1.9], [-0.84, 0.86, 1.915], 0.01, 9);
      k.box('metal', A.steel, 0.022, 0.03, 0.115, -0.615, 0.018, 1.9, 0, 0, 0, 0.006);
    }, { fine: true });
    for (const [gx, gz] of [[-1.55, -12.05], [-1.7, -12.3], [-1.42, -11.85]] as const) {
      const golfBall = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 9), new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.4 }));
      golfBall.position.set(gx, 0.055, gz);
      this.group.add(golfBall);
      this.loose.push(golfBall);
    }
    // Cushions, against the sofas' backs: they'll fly about later
    for (const [z, c, tilt] of [[-8.64, A.cognac, 0.16], [-10.52, A.navy, -0.12], [-15.84, A.navy, 0.1], [-17.72, A.oxblood, -0.18]] as const) {
      const k = pkit();
      k.add('matte', c, plump(0.4, 0.4, 0.14, { n: 3, seg: [9, 9, 4] }));
      const m = k.build().children[0] as THREE.Mesh;
      m.rotation.set(-0.3, HP, tilt, 'YXZ');
      m.position.set(-2.15, 0.685, z);
      m.userData.cushion = true;
      this.group.add(m);
      this.loose.push(m);
    }
    // ---- Overhead: a night sky with light all round it, and a mirror ball, because it's his plane
    this.raft('lounge', 0, -14, 2.5, 14.8, 'stars', 0xffb878, 0.22);
    this.ball.position.set(0, CEIL - 0.36, -13.4);
    this.kit(0, 0, 0, 0, (k) => P.mirrorBall(k, 0.16), { into: this.ball });
    this.group.add(this.ball);
    this.kit(0, CEIL - 0.062, -13.4, 0, (k) => {
      k.cyl('metal', A.brass, 0.045, 0.045, 0.02, 0, -0.01, 0, 0, 0, 0, 20);
      k.rod('metal', A.steel, [0, -0.02, 0], [0, -0.14, 0], 0.004, 6);
    }, { fine: true });
    // Two little lamps on the ceiling that light it
    for (const s of [-1, 1]) {
      this.kit(0, CEIL - 0.062, -13.4 + s * 1.5, 0, (k) => {
        k.box('satin', A.black, 0.05, 0.03, 0.05, 0, -0.015, 0, 0, 0, 0, 0.006);
        k.cyl('satin', A.black, 0.036, 0.03, 0.09, 0, -0.06, -s * 0.03, -s * 1.35, 0, 0, 16);
        k.cyl('glow', 0xfff4dc, 0.028, 0.028, 0.003, 0, -0.069, -s * 0.0765, -s * 1.35, 0, 0, 16);
      }, { fine: true });
    }
    for (const z of [-14.4, -16.8, -19.2, -21]) this.spot('lounge', -1.75, z, 0xffd8a0, 0.9);
    for (const z of [-7.2, -9.6, -12.1]) this.spot('lounge', -1.75, z, 0xffd8a0, 0.9);
    for (const z of [-11.6, -10.1, -8.6, -7.1]) this.spot('lounge', 1.42, z, 0xffdca8, 1.0, { cone: 0.88 });
    return { chair, cigar: cigarTip };
  }

  private lowTable(x: number, z: number): void {
    this.kit(x, 0, z, 0, (k) => P.lowTable(k), {});
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(x - 0.4, 0, z - 0.4), new THREE.Vector3(x + 0.4, 0.45, z + 0.4)) });
    this.shade(x, z, 0.8, 0.8, 0.6);
  }

  /** A crystal tumbler, a finger of something in it (loose: it's kept as itself, to fly about later). */
  private glass(x: number, y: number, z: number): THREE.Object3D {
    const g = new THREE.Group();
    this.kit(0, 0, 0, 0, (k) => {
      k.turn('glass', 0, [[0, 0.002], [0.032, 0], [0.037, 0.09], [0.0345, 0.09], [0.03, 0.012], [0, 0.012]], 0, 0, 0, 16);
      k.ring('satin', 0xe6eef2, 0.0358, 0.0011, 0, 0.09, 0, HP, 0, 0, 20, 4);
      k.cyl('satin', 0xc8d4da, 0.03, 0.031, 0.004, 0, 0.003, 0, 0, 0, 0, 16);
      k.turn('fluid', 0xb86a1c, [[0, 0.013], [0.0295, 0.013], [0.031, 0.036], [0, 0.036]], 0, 0, 0, 14);
    }, { into: g });
    g.position.set(x, y, z);
    this.group.add(g);
    return g;
  }

  // -------------------------------------------------------------- forward

  private forward(): void {
    const M = this.M;
    // The crew's galley along the left: carts under a marble top, ovens and lockers over it
    this.block(-2.77, 0, -26.7, -2.07, 0.95, -23.3);
    this.block(-2.775, 1.45, -26.7, -2.325, 2.3, -23.3);
    this.kit(-HW + 0.02, 0, -25.0, HP, (k) => {
      P.galleyBase(k, 3.4, 0.7, 4);
      k.box('satin', A.gun, 3.4, 0.86, 0.44, 0, 1.88, 0.23, 0, 0, 0, 0.004);
      k.box('satin', A.alu, 3.42, 0.03, 0.47, 0, 1.455, 0.235, 0, 0, 0, 0.004);
      k.box('glow', A.cool, 3.2, 0.008, 0.03, 0, 1.437, 0.35, 0, 0, 0, 0);
      k.box('satin', A.alu, 3.4, 0.46, 0.012, 0, 1.22, 0.006, 0, 0, 0, 0);
      for (let i = 1; i < 6; i++) k.box('satin', A.gun, 0.006, 0.46, 0.003, -1.7 + i * 0.567, 1.22, 0.0135, 0, 0, 0, 0);
      for (const s of [-1, 1]) {
        k.in(s * 0.425, 1.76, 0.455, 0, 0, 0, () => P.oven(k, s > 0));
        k.in(s * 0.425, 2.16, 0.455, 0, 0, 0, () => P.lockerDoor(k, 0.52, 0.22));
        for (const dx of [-0.21, 0.21]) k.in(s * 1.275 + dx, 1.88, 0.455, 0, 0, 0, () => P.lockerDoor(k, 0.4, 0.76));
      }
      k.in(-1.45, 0.99, 0.02, 0, 0, 0, () => P.brewer(k));
      k.box('satin', A.linen, 0.42, 0.012, 0.3, 0.9, 0.996, 0.36, 0, 0, 0, 0.004);
      for (let i = 0; i < 6; i++) k.turn('satin', A.linen, [[0, 0], [0.06, 0], [0.1, 0.012], [0.098, 0.015], [0.058, 0.004], [0, 0.004]], 1.3, 0.99 + i * 0.007, 0.36, 24);
    }, { surface: 'metal' });
    this.box(0.74, 0.04, 3.44, -2.42, 0.95, -25.0, M.marble, { trim: true, uv: 0.8 });
    this.shade(-2.42, -25, 0.9, 3.5);
    this.loose.push(this.glass(-2.3, 0.99, -24.2), this.glass(-2.25, 0.99, -25.8));
    // A lavatory, right, its door shut
    this.box(1.3, CEIL, T, 2.15, 0, -25.6, M.walnut, { collide: true, occlude: true });
    this.box(T, CEIL, 2.2, 1.5, 0, -26.75, M.walnut, { collide: true, occlude: true });
    this.kit(1.44, 0, -26.6, -HP, (k) => {
      k.box('satin', A.alu, 0.8, 2.02, 0.02, 0, 1.01, 0.006, 0, 0, 0, 0.005);
      k.box('satin', 0xe4dfd2, 0.7, 1.94, 0.03, 0, 0.98, 0.014, 0, 0, 0, 0.008);
      k.box('metal', A.brass, 0.006, 1.9, 0.004, 0, 0.98, 0.0305, 0, 0, 0, 0);
      k.box('metal', A.steel, 0.09, 0.16, 0.014, -0.22, 1.05, 0.034, 0, 0, 0, 0.005);
      k.hose('metal', A.steel, [[-0.24, 1.05, 0.04], [-0.24, 1.05, 0.07], [-0.18, 1.05, 0.075], [-0.13, 1.05, 0.072]], 0.008, 12, 7);
      k.print('occupied', 0.24, 0.09, 0, 1.68, 0.0302);
    }, { fine: true });
    // The crew's seats, on the lavatory's wall
    for (const x of [1.86, 2.36]) this.kit(x, 0, -25.6 + T / 2, 0, (k) => P.jumpSeat(k), { fine: true });
    this.shade(2.1, -25.3, 1.0, 0.5, 0.45);
    this.kit(-1.62, 1.5, P_LOUNGE - FACE, Math.PI, (k) => P.framed(k, 'menu', 0.86, 0.4, { c: A.walnutDark, f: 'satin' }), { fine: true });
    // Light: the same flat white panels as aft
    for (const z of [-23.4, -25.4, -27.2]) {
      this.kit(-0.4, CEIL, z, 0, (k) => {
        k.box('satin', A.alu, 1.2, 0.02, 0.46, 0, -0.01, 0, 0, 0, 0, 0.005);
        k.box('glow', 0xe4eefc, 1.12, 0.004, 0.38, 0, -0.021, 0, 0, 0, 0, 0);
      }, { fine: true });
      for (const x of [-0.75, 0]) this.lamp('fwd', x, 2.2, z, 0xe6f0ff, 0.38, 3.4);
    }
    this.strip('fwd', [-2.42, 1.38, -26.6], [-2.42, 1.38, -23.4], 0xe6f0ff, 0.16, 1.0, 0.3);
  }

  // -------------------------------------------------------------- cockpit

  private cockpit(): { seats: THREE.Vector3[]; door: Level19Data['cockpitDoor'] } {
    const M = this.M;
    // The cockpit's own bulkhead, its armoured door (hinged on the left, swinging in)
    const z = P_COCKPIT;
    const dw = 0.86;
    this.in = 'fwd';
    this.box(HW - dw / 2, CEIL, 0.16, -(HW + dw / 2) / 2, 0, z, M.crew, { collide: true, occlude: true, surface: 'metal' });
    this.box(HW - dw / 2, CEIL, 0.16, (HW + dw / 2) / 2, 0, z, M.crew, { collide: true, occlude: true, surface: 'metal' });
    this.box(dw, CEIL - 2.0, 0.16, 0, 2.0, z, M.crew, { collide: true, occlude: true, surface: 'metal' });
    this.kit(0, 0, z + 0.08, 0, (k) => {
      for (const s of [-1, 1]) k.box('metal', A.gun, 0.05, 2.02, 0.02, s * (dw / 2 + 0.025), 1.01, 0.008, 0, 0, 0, 0.005);
      k.box('metal', A.gun, dw + 0.1, 0.05, 0.02, 0, 2.025, 0.008, 0, 0, 0, 0.005);
      k.in(0, 2.21, 0, 0, 0, 0, () => P.plate(k, 'flightDeck', 0.76, 0.19));
    }, { fine: true });
    const pivot = new THREE.Group();
    pivot.position.set(-dw / 2, 0, z);
    this.kit(dw / 2, 0, 0, 0, (k) => {
      k.box('satin', 0x8d949c, dw, 2.0, 0.06, 0, 1.0, 0, 0, 0, 0, 0.01);
      for (const f of [-1, 1]) k.in(0, 1.0, f * 0.03, 0, f > 0 ? 0 : Math.PI, 0, () => {
        k.box('satin', 0x9ca3ab, dw - 0.14, 1.86, 0.012, 0, 0, 0, 0, 0, 0, 0.006);
        for (const [bx, by] of [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]]) k.bolt(bx * (dw / 2 - 0.035), by * 0.94, 0, 0.012);
        k.box('metal', A.steel, 0.05, 0.22, 0.03, f * 0.33, 0.0, 0.012, 0, 0, 0, 0.008);
      });
      // Its cabin side: a keypad with its red light, a peephole, a word for whoever knocks
      k.in(dw / 2 - 0.14, 1.3, 0.036, 0, 0, 0, () => {
        k.box('satin', A.black, 0.1, 0.16, 0.02, 0, 0, 0.008, 0, 0, 0, 0.006);
        for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) k.box('satin', 0xc9ccd0, 0.018, 0.018, 0.006, (c - 1) * 0.026, 0.02 - r * 0.027, 0.02, 0, 0, 0, 0.003);
        k.box('glow', 0xff3020, 0.05, 0.01, 0.003, 0, 0.058, 0.0185, 0, 0, 0, 0);
      });
      k.cyl('metal', A.steel, 0.016, 0.016, 0.01, 0, 1.52, 0.04, HP, 0, 0, 16);
      k.cyl('satin', 0x0a0c10, 0.01, 0.01, 0.011, 0, 1.52, 0.041, HP, 0, 0, 12);
      k.in(0, 1.7, 0.036, 0, 0, 0, () => P.plate(k, 'knock', 0.34, 0.195));
    }, { into: pivot, surface: 'metal' });
    this.group.add(pivot);
    this.lamp('fwd', dw / 2 - 0.14, 1.35, z + 0.25, 0xff3020, 0.03, 0.5);
    const collider = this.block(-dw / 2, 0, z - 0.06, dw / 2, 2.0, z + 0.06);
    this.in = 'cockpit';

    // The cockpit: narrower, its walls angling in to the nose, grey, with its own low ceiling
    const grey = M.grey;
    this.box(3.6, 0.1, Math.abs(Z_NOSE - z), 0, CEIL - 0.2, (z + Z_NOSE) / 2, grey, { surface: 'metal' });
    const w0 = 1.75;
    const w1 = 1.25;
    for (const s of [-1, 1]) {
      this.box(T, CEIL, 5.0, s * ((w0 + w1) / 2), 0, (z + Z_NOSE) / 2, grey, { collide: true, occlude: true, surface: 'metal', ry: s * Math.atan2(w0 - w1, 5) });
      // Fill between the angled wall and the tube: nobody gets in there
      this.block(s * w1, 0, Z_NOSE, s * HW, CEIL, z);
      // The side consoles, by each pilot's elbow: switches along the top, the little wheel she's steered on the ground by
      this.kit(s * 1.25, 0, z - 2.95, s * 0.1, (k) => {
        k.box('satin', 0x4a5058, 0.27, 0.66, 1.7, 0, 0.33, 0, 0, 0, 0, 0.02);
        k.box('satin', 0x33383f, 0.28, 0.03, 1.72, 0, 0.67, 0, 0, 0, 0, 0.008);
        k.print('sidePanel', 1.2, 0.2, 0, 0.6858, 0.12, -HP, 0, HP);
        k.cyl('satin', A.dark, 0.05, 0.06, 0.05, 0, 0.7, -0.62, 0, 0, 0, 18);
        k.ring('satin', A.black, 0.052, 0.011, 0, 0.745, -0.62, HP, 0, 0, 20, 7);
        k.rod('satin', A.black, [-0.05, 0.745, -0.62], [0.05, 0.745, -0.62], 0.007, 7);
      }, { fine: true });
      // Behind them, the breakers: a wall of them each side, a document case under, an oxygen mask's box
      this.kit(s * 1.572, 1.18, z - 1.15, -s * HP + s * 0.1, (k) => {
        k.box('satin', 0x4a5058, 1.5, 1.3, 0.05, 0, 0, 0.02, 0, 0, 0, 0.012);
        for (const x of [-0.36, 0.36]) k.print('overhead', 0.66, 0.94, x, 0.12, 0.0458);
        for (const x of [-0.36, 0.36]) k.box('satin', 0x5c636c, 0.66, 0.2, 0.02, x, -0.5, 0.05, 0, 0, 0, 0.006);
        for (const x of [-0.36, 0.36]) k.box('metal', A.steel, 0.12, 0.014, 0.02, x, -0.46, 0.066, 0, 0, 0, 0.004);
      }, { fine: true });
      this.lamp('cockpit', s * 1.15, 1.95, z - 1.15, 0xffe0b4, 0.2, 1.6);
      this.kit(s * (w1 + 0.02), 0, Z_NOSE + 2.0, 0, (k) => {
        // A headset on its hook
        k.ring('satin', A.black, 0.085, 0.009, -s * 0.05, 1.5, 0.3, 0, HP, 0, 20, 6, Math.PI);
        for (const e of [-1, 1]) k.cyl('satin', A.dark, 0.036, 0.036, 0.03, -s * 0.05, 1.49, 0.3 + e * 0.085, HP, 0, 0, 16);
      }, { fine: true });
    }
    // The panel, the glareshield over it, the screens
    this.block(-1.2, 0, Z_NOSE + 0.35, 1.2, 0.95, Z_NOSE + 0.85);
    this.kit(0, 0, Z_NOSE + 0.6, 0, (k) => {
      k.box('satin', 0x26292e, 2.4, 0.74, 0.46, 0, 0.37, -0.01, 0, 0, 0, 0.012);
      k.add('satin', 0x1b1d20, soft(2.44, 0.085, 0.66, 0.035), 0, 1.175, 0.02);
      k.box('satin', 0x33383f, 1.44, 0.1, 0.03, 0, 1.165, 0.345, 0, 0, 0, 0.008);
      k.print('mcp', 1.36, 0.09, 0, 1.165, 0.361);
      for (let i = 0; i < 9; i++) k.cyl('satin', A.black, 0.0125, 0.014, 0.018, -0.6 + i * 0.15, 1.155, 0.37, HP, 0, 0, 12);
      for (const s of [-1, 1]) k.leds([0xffb83a, 0xff3020], s * 0.9 - 0.02, 1.165, 0.3535, 0.045, 0.036, 0.022, 0);
      // His coffee, on the coaming
      k.turn('satin', A.linen, [[0, 0], [0.033, 0], [0.04, 0.1], [0.037, 0.1], [0.03, 0.008], [0, 0.008]], 0.86, 1.217, 0.02, 16);
      k.cyl('satin', 0x2a160c, 0.0355, 0.0355, 0.002, 0.86, 1.3, 0.02, 0, 0, 0, 16);
    }, { surface: 'metal' });
    this.kit(0, 0.93, Z_NOSE + 0.865, 0, (k) => P.mainPanel(k, 2.24), { rx: -0.25, surface: 'metal' });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.33), M.screen);
    scr.position.set(0, 0.93, Z_NOSE + 0.88);
    scr.rotation.x = -0.25;
    this.group.add(scr);
    this.strip('cockpit', [-1, 1.02, Z_NOSE + 1.0], [1, 1.02, Z_NOSE + 1.0], 0x6ab0ff, 0.16, 1.5, 0.3);
    // The pedestal between the seats
    this.kit(0, 0, Z_NOSE + 1.6, 0, (k) => P.pedestal(k), { surface: 'metal' });
    this.block(-0.18, 0, Z_NOSE + 1.05, 0.18, 0.7, Z_NOSE + 2.15);
    this.shade(0, Z_NOSE + 1.6, 0.5, 1.3);
    // The observer's seat, folded out on the bulkhead by the door
    this.kit(1.0, 0, z - 0.08, Math.PI, (k) => P.jumpSeat(k), { fine: true });
    this.shade(1.0, z - 0.32, 0.5, 0.5, 0.45);
    // Overhead
    this.kit(0, CEIL - 0.255, Z_NOSE + 1.8, 0, (k) => P.overhead(k, 1.1, 1.6), { fine: true });
    for (const x of [-0.35, 0.35]) this.lamp('cockpit', x, CEIL - 0.45, Z_NOSE + 1.8, 0x9ad0ff, 0.09, 1.1);
    // The windscreen: panes in a dark frame, angled back, the sky through them
    this.kit(0, 0, Z_NOSE, 0, (k) => {
      for (let i = 0; i <= 4; i++) k.rod('satin', 0x1b1d20, [-1.2 + i * 0.6, 1.2, 0.46], [-1.14 + i * 0.57, 1.86, 0.12], i % 2 ? 0.022 : 0.034, 10);
      k.box('satin', 0x1b1d20, 2.44, 0.07, 0.08, 0, 1.86, 0.11, 0, 0, 0, 0.012);
      for (const s of [-1, 1]) {
        k.box('satin', 0x15171b, 0.62, 0.13, 0.012, s * 0.62, 1.8, 0.28, -0.6, 0, 0, 0.005);
        k.rod('metal', A.steel, [s * 0.62 - 0.2, 1.88, 0.2], [s * 0.62 - 0.2, 1.85, 0.27], 0.005, 6);
      }
    }, { fine: true });
    this.box(2.6, 0.5, 0.06, 0, 1.86, Z_NOSE + 0.1, grey, { surface: 'metal' });
    for (const x of [-0.7, 0, 0.7]) this.lamp('cockpit', x, 1.6, Z_NOSE + 0.45, 0xcfe2ff, 0.95, 5);
    // The two seats, each a shell on a rail
    const seats = [new THREE.Vector3(-0.55, 0.48, Z_NOSE + 2.05), new THREE.Vector3(0.55, 0.48, Z_NOSE + 2.05)];
    for (const s of seats) {
      this.kit(s.x, 0, s.z, 0, (k) => P.pilotSeat(k), {});
      this.block(s.x - 0.3, 0, s.z - 0.3, s.x + 0.3, 1.3, s.z + 0.45);
      this.shade(s.x, s.z + 0.05, 0.65, 0.75);
    }
    // The control columns, one in front of each seat: a post up from the floor and the yoke's horns on it.
    // Their own objects (not folded): they move — pushed forward, she noses down
    this.yokes = seats.map((s) => {
      const post = new THREE.Group();
      post.position.set(s.x, 0.12, s.z - 0.62);
      this.kit(0, 0, 0, 0, (k) => {
        k.turn('satin', A.black, [[0.07, -0.12], [0.06, -0.02], [0.04, 0.02], [0.03, 0.08], [0.026, 0.6], [0.034, 0.64], [0, 0.66]], 0, 0, 0, 16);
        k.in(0, 0.66, 0.03, -0.12, 0, 0, () => P.yokeWheel(k));
      }, { into: post, surface: 'metal' });
      this.group.add(post);
      return post;
    });
    // Dice off the overhead, the crew's checklist on the pedestal
    this.kit(0, 0, 0, 0, (k) => {
      for (const [dx, drop] of [[0.12, 0.2], [0.2, 0.25]]) {
        k.rod('matte', A.black, [dx, CEIL - 0.2, Z_NOSE + 0.85], [dx, CEIL - 0.2 - drop, Z_NOSE + 0.85], 0.0015, 4);
        k.in(dx, CEIL - 0.23 - drop, Z_NOSE + 0.85, 0.3, dx * 4, 0.2, () => {
          k.add('matte', 0xf2ecf8, soft(0.055, 0.055, 0.055, 0.009, 2));
          for (let i = 0; i < 4; i++) k.in(0, 0, 0, 0, i * HP, 0, () => k.print('dice', 0.046, 0.046, 0, 0, 0.0278));
        });
      }
      k.in(0.0, 0.7, Z_NOSE + 2.0, 0, 0.15, 0, () => {
        k.box('satin', 0xe8bc18, 0.16, 0.026, 0.23, 0, 0.013, 0, 0, 0, 0, 0.004);
        k.print('checklist', 0.152, 0.22, 0, 0.0265, 0, -HP);
      });
    }, { fine: true });
    // The ceilings, as solids, for whatever floats up to them in the dive: the cabin's, and the cockpit's lower one
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-HW, CEIL - 0.03, P_COCKPIT), new THREE.Vector3(HW, CEIL + 0.6, Z_AFT)) });
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-HW, CEIL - 0.25, Z_NOSE), new THREE.Vector3(HW, CEIL + 0.6, P_COCKPIT)) });
    return { seats, door: { pivot, collider, at: new THREE.Vector3(0, 0, z + 0.6) } };
  }

  // -------------------------------------------------------------- the aft door

  private aftDoor(): Level19Data['aftDoor'] {
    const M = this.M;
    const leaf = new THREE.Group();
    const zc = (DOOR.z0 + DOOR.z1) / 2;
    const dl = DOOR.z1 - DOOR.z0;
    leaf.position.set(-HW - T / 2, 0, zc);
    // The plug: a thick panel, lined inside, a porthole, the bustle its slide's
    // packed in, and the big lever in its recess
    const slab = this.box(T + 0.04, DOOR.h - 0.02, dl - 0.04, 0, 0.01, 0, M.crew, { into: leaf, surface: 'metal' });
    slab.userData.surface = 'metal';
    this.kit(T / 2 + 0.02, 0, 0, HP, (k) => {
      k.add('satin', 0xd6d2c8, soft(dl - 0.16, 1.8, 0.05, 0.022), 0, 1.0, 0.0);
      k.add('satin', 0xc2beb4, plump(dl - 0.34, 0.6, 0.24, { n: 7, seg: [12, 6, 5] }), 0, 0.42, 0.06);
      k.box('satin', 0xa8a49a, dl - 0.36, 0.006, 0.006, 0, 0.42, 0.181, 0, 0, 0, 0);
      k.cyl('satin', A.dark, 0.16, 0.16, 0.02, 0, 1.5, 0.022, HP, 0, 0, 30);
      k.cyl('glow', 0xbfd8f4, 0.125, 0.125, 0.004, 0, 1.5, 0.0325, HP, 0, 0, 30);
      k.ring('metal', A.steel, 0.14, 0.012, 0, 1.5, 0.034, 0, 0, 0, 30, 8);
      k.box('satin', 0x8e929a, 0.9, 0.24, 0.012, 0, 1.02, 0.026, 0, 0, 0, 0.005);
      k.cyl('metal', A.steel, 0.05, 0.055, 0.05, -0.3, 1.02, 0.05, HP, 0, 0, 20);
      k.rod('metal', A.steel, [-0.3, 1.02, 0.075], [0.22, 1.02, 0.09], 0.017, 12);
      k.rod('satin', A.red, [0.08, 1.02, 0.086], [0.34, 1.02, 0.0935], 0.024, 12);
      for (const s of [-1, 1]) k.box('satin', A.red, 0.09, 0.02, 0.002, 0.05 + s * 0.2, 1.115, 0.0335, 0, 0, s * 0.3, 0);
      k.in(-0.52, 1.52, 0.024, 0, 0, 0, () => P.plate(k, 'doNotOpen', 0.46, 0.23));
    }, { into: leaf, surface: 'metal' });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.06, dl - 0.2), M.alarm);
    stripe.position.set(T / 2 + 0.05, 1.8, 0);
    leaf.add(stripe);
    this.group.add(leaf);
    // The frame round it, its sill
    this.kit(-HW + 0.02, 0, zc, 0, (k) => {
      for (const s of [-1, 1]) {
        k.box('metal', A.steel, 0.05, DOOR.h, 0.07, 0, DOOR.h / 2, s * (dl / 2 + 0.035), 0, 0, 0, 0.01);
        k.hose('metal', A.steel, [[0.02, 0.95, s * (dl / 2 + 0.1)], [0.075, 0.98, s * (dl / 2 + 0.1)], [0.075, 1.32, s * (dl / 2 + 0.1)], [0.02, 1.35, s * (dl / 2 + 0.1)]], 0.013, 18, 8);
      }
      k.box('metal', A.steel, 0.05, 0.07, dl + 0.14, 0, DOOR.h + 0.035, 0, 0, 0, 0, 0.01);
      for (let i = 0; i < 12; i++) k.box('satin', i % 2 ? 0x15171b : 0xe2b21c, 0.06, 0.002, dl / 12, 0.05, 0.002, -dl / 2 + ((i + 0.5) * dl) / 12, 0, 0, 0, 0);
    }, { fine: true });
    const collider = this.block(-HW - 0.5, 0, DOOR.z0, -HW + 0.02, DOOR.h, DOOR.z1);
    return { leaf, collider, at: new THREE.Vector3(-HW + 0.5, 0, zc) };
  }

  /**
   * The emergency closet across from the door: a walnut cupboard on the right
   * wall with two doors (hung on their outer edges, swinging out into the
   * galley), lit inside, three chutes on hooks in it.
   */
  private locker(): { chutes: THREE.Object3D[]; at: THREE.Vector3; doors: THREE.Group[] } {
    const M = this.M;
    const lz = 24.35;
    const D = 0.6;
    const W = 1.3;
    const H = 2.1;
    const fx = HW - D;
    // The carcass: back, sides, top, floor (open at the front)
    this.box(0.04, H, W, HW - 0.02, 0, lz, M.walnut, {});
    for (const s of [-1, 1]) this.box(D, H, 0.04, HW - D / 2, 0, lz + s * (W / 2 - 0.02), M.walnut, {});
    this.box(D, 0.05, W, HW - D / 2, H - 0.05, lz, M.walnut, {});
    this.box(D, 0.06, W, HW - D / 2, 0, lz, M.walnut, {});
    this.block(fx, 0, lz - W / 2, HW, H, lz + W / 2);
    this.shade(HW - D / 2, lz, D + 0.12, W + 0.1);
    // A light inside it, and the rail the packs hang from; the sign over it
    this.kit(0, 0, lz, 0, (k) => {
      k.rod('metal', A.steel, [HW - 0.3, H - 0.25, -W / 2 + 0.04], [HW - 0.3, H - 0.25, W / 2 - 0.04], 0.015, 10);
      for (let i = 0; i < 3; i++) k.hose('metal', A.steel, [[HW - 0.3, H - 0.23, -0.38 + i * 0.38], [HW - 0.27, H - 0.25, -0.38 + i * 0.38], [HW - 0.3, H - 0.29, -0.38 + i * 0.38], [HW - 0.3, 1.52, -0.38 + i * 0.38]], 0.005, 12, 6);
      k.box('metal', A.brass, 0.02, 0.02, W + 0.02, fx - 0.004, H - 0.01, 0, 0, 0, 0, 0.004);
      k.in(fx - 0.004, H + 0.15, 0, 0, -HP, 0, () => {
        k.box('satin', A.dark, 1.02, 0.25, 0.03, 0, 0, 0, 0, 0, 0, 0.006);
        k.print('parachutes', 0.96, 0.21, 0, 0, 0.0158, 0, 0, 0, true);
      });
    }, { fine: true });
    this.box(0.02, 0.02, W - 0.2, fx + 0.06, H - 0.08, lz, M.warmLed, { trim: true });
    this.strip('aft', [fx + 0.12, H - 0.12, lz - 0.5], [fx + 0.12, H - 0.12, lz + 0.5], 0xffd09a, 0.22, 1.4, 0.25);
    this.lamp('aft', fx - 0.25, H + 0.12, lz, 0xff5040, 0.07, 0.9);
    // The two doors, each its own hinge
    const doors: THREE.Group[] = [];
    for (const s of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(fx - 0.02, 0, lz + s * (W / 2));
      this.box(0.032, H - 0.04, W / 2 - 0.008, 0, 0.02, -s * (W / 4), M.walnut, { into: hinge });
      this.kit(-0.016, 0, -s * (W / 4), -HP, (k) => {
        for (const [y, h] of [[1.42, 0.98], [0.5, 0.78]]) {
          for (const e of [-1, 1]) {
            k.box('metal', A.brass, 0.006, h, 0.005, e * (W / 4 - 0.05), y, 0.001, 0, 0, 0, 0);
            k.box('metal', A.brass, W / 2 - 0.1, 0.006, 0.005, 0, y + e * h / 2, 0.001, 0, 0, 0, 0);
          }
        }
        k.box('satin', 0x9a1414, W / 2 - 0.02, 0.09, 0.006, 0, 1.6, 0.002, 0, 0, 0, 0);
        const hx = -s * (W / 4 - 0.075);
        k.rod('metal', A.brass, [hx, 0.92, 0.045], [hx, 1.24, 0.045], 0.009, 10);
        for (const y of [0.95, 1.21]) k.rod('metal', A.brass, [hx, y, 0], [hx, y, 0.045], 0.006, 7);
      }, { into: hinge });
      this.group.add(hinge);
      doors.push(hinge);
    }
    const chutes: THREE.Object3D[] = [];
    for (let i = 0; i < 3; i++) {
      const p = parachutePack();
      p.position.set(HW - 0.28, 1.25, lz - 0.38 + i * 0.38);
      p.rotation.y = -HP;
      this.group.add(p);
      chutes.push(p);
    }
    return { chutes, at: new THREE.Vector3(fx - 0.75, 0, lz), doors };
  }

  // -------------------------------------------------------------- lights

  /** The real lights: one or two to a room, for the men in it and for the bus to pull down; the alarm's; the fittings overhead. */
  private lights(): void {
    const add = (x: number, y: number, z: number, c: number, i: number, d: number, list = this.cabinLights): THREE.PointLight => {
      const l = new THREE.PointLight(c, i, d, 1.6);
      l.position.set(x, y, z);
      this.group.add(l);
      list.push(l);
      return l;
    };
    add(0, 2.0, 26.6, 0xe8f0ff, 5.0, 9);
    add(0, 1.9, 15.5, 0xffc588, 3.4, 10);
    add(-1.75, 1.8, 17.4, 0xffb670, 2.8, 7);
    add(1.75, 1.8, 13.5, 0xffc588, 2.8, 8);
    add(0, 1.6, 1.2, 0xffe0b8, 5.4, 11);
    add(-0.1, 1.9, -10.2, 0xffbe84, 5.0, 11);
    add(0, 1.9, -18.2, 0xffbe84, 5.0, 11);
    add(0, 2.0, -25.2, 0xe8f0ff, 3.0, 8);
    add(0, 1.7, -30.0, 0xc4d8ff, 3.4, 7);
    // The alarm: two red lamps, there from the start at nothing, and every beacon's own red round it
    for (const z of [-14, 14]) add(0, 2.25, z, 0xff2010, 0, 18, this.alarmLights);
    const beacons: [Room, Part, number, number][] = [['fwd', 'fwd', 0.95, -25], ['lounge', 'lounge', 0, -20.2], ['lounge', 'lounge', 0, -7.4], ['conf', 'conf', 0, -3], ['conf', 'conf', 0, 5.4], ['corridor', 'suite', 0, 11], ['corridor', 'suite', 0, 18], ['aft', 'aft', 0, 25.8], ['aft', 'aft', -0.8, 28]];
    for (const [r, part, x, z] of beacons) {
      this.in = part;
      const y = r === 'fwd' || r === 'aft' ? CEIL : CEIL - 0.062;
      this.kit(x, y, z, 0, (k) => P.beacon(k), { fine: true });
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 9, 0, Math.PI * 2, HP, HP), this.M.alarm);
      lens.position.set(x, y - 0.02, z);
      this.parts[part].fine.add(lens);
      this.lamp(r, x, y - 0.12, z, 0xff0000, 1.5, 4.6, { red: true });
    }
    for (const [r, x, z] of [['bed', -1.7, 18], ['guest', 1.7, 19], ['study', 1.7, 12], ['bath', -1.7, 10], ['cockpit', 0, -30.4]] as [Room, number, number][]) this.lamp(r, x, 1.9, z, 0xff0000, 0.9, 4, { red: true });
    // The wash up each shoulder, off the strip along the top of the wall
    for (const r of ['aft', 'bed', 'bath', 'guest', 'study', 'conf', 'lounge', 'fwd'] as Room[]) {
      const b = ROOMS[r];
      const crew = r === 'aft' || r === 'fwd';
      for (const s of [-1, 1]) {
        if ((s < 0 && b.min.x > 0) || (s > 0 && b.max.x < 0)) continue;
        for (const [a, c] of r === 'aft' && s < 0 ? [[b.min.z, DOOR.z0], [DOOR.z1, b.max.z]] : [[b.min.z, b.max.z]]) {
          this.strip(r, [s * (HW - 0.12), 1.93, a], [s * (HW - 0.12), 1.93, c], crew ? 0xffe6c8 : 0xffbe7c, crew ? 0.1 : 0.15, 0.95, 0.4);
        }
      }
    }
    // Over the seats along each side: a reading light either side of its air
    const cabins: [Part, number, number][] = [['aft', P_GALLEY + 0.4, Z_AFT - 0.8], ['suite', P_SUITE + 0.5, P_GALLEY - 0.5], ['conf', P_CONF + 0.5, P_SUITE - 0.5], ['lounge', P_LOUNGE + 0.5, P_CONF - 0.5], ['fwd', P_COCKPIT + 0.5, P_LOUNGE - 0.5]];
    for (const [part, a, b] of cabins) {
      this.in = part;
      for (let z = Z_AFT - 2.3; z > a; z -= 1.6) if (z < b) for (const s of [-1, 1]) this.kit(s * 2.12, CEIL - 0.004, z, 0, (k) => P.reader(k), { fine: true });
    }
    // What comes back up off the floors and tables
    for (const [r, x0, x1, a, b, y, c, k] of [['conf', -0.9, 0.9, -4.5, 7, 0.9, 0xffd8a8, 0.3], ['lounge', -0.8, 0.6, -20.5, -7, 0.4, 0xffbe88, 0.28], ['aft', -1.4, 1.2, 24, 29.4, 0.3, 0xe6f0ff, 0.26], ['fwd', -1.2, 0.8, -27.4, -22.6, 0.3, 0xe6f0ff, 0.26]] as [Room, number, number, number, number, number, number, number][]) for (const x of [x0, x1]) this.strip(r, [x, y, a], [x, y, b], c, k, 2.6, 0.9);
    // A breath of light with no direction to it: the sky's, and the carpet's
    this.group.add(this.sky);
  }

  // -------------------------------------------------------------- enemies

  private guards(): GuardSpawn[] {
    const g = (x: number, z: number, yaw: number, zone: number, section: GuardSpawn['section']): GuardSpawn => ({ pos: new THREE.Vector3(x, 0, z), yaw, zone, section });
    return [
      // The suite: one at the galley door with his back to it, one going
      // round the guest room and out into the corridor, one in the study
      g(0, 22.3, 0, 0, 'suite'),
      g(1.9, 19.2, Math.PI, 2.6, 'suite'),
      g(1.8, 11.0, Math.PI / 2, 0, 'suite'),
      // Conference: two walking round the table, one at the security post
      g(-1.9, 3.5, 0, 5.5, 'conf'),
      g(1.9, -1.5, Math.PI, 5.5, 'conf'),
      g(1.65, 4.3, -Math.PI / 2, 0, 'conf'),
      // The lounge: one at the bar, two walking, one by the boss's chair
      g(0.6, -10.8, -Math.PI / 2, 0, 'lounge'),
      g(-0.6, -13.0, 0, 6, 'lounge'),
      g(0.3, -19.5, Math.PI, 6, 'lounge'),
      g(1.3, -16.0, Math.PI * 0.6, 0, 'lounge'),
      // Forward: one on the cockpit door
      g(0.2, -26.6, Math.PI, 0, 'fwd')
    ];
  }

  // -------------------------------------------------------------- waypoints

  /** Sampled walkable floor, linked wherever a body can be swept between two points. */
  private waypoints(ignore: Collider[]): Waypoint[] {
    const R = 0.36;
    const walls = this.colliders.filter((c) => !ignore.includes(c)).map((c) => c.box).filter((b) => b.min.y < 1.5 && b.max.y > 0.2);
    const clear = (x: number, z: number, r = R): boolean => {
      for (const b of walls) if (x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r) return false;
      return true;
    };
    const walkable = (ax: number, az: number, bx: number, bz: number): boolean => {
      const dx = bx - ax;
      const dz = bz - az;
      const n = Math.ceil(Math.hypot(dx, dz) / 0.15);
      for (let i = 1; i < n; i++) if (!clear(ax + (dx * i) / n, az + (dz * i) / n, R + 0.04)) return false;
      return true;
    };
    const pts: [number, number][] = [];
    // The doorways and the corridor's middle first: they're narrower than the grid
    for (const z of [P_GALLEY, P_SUITE, P_CONF, P_LOUNGE]) for (const dz of [-0.6, 0, 0.6]) pts.push([0, z + dz]);
    for (const [x, z] of [[-CX, 21.4], [-CX, 9.4], [CX, 17], [CX, 9.8]] as const) {
      const s = Math.sign(x);
      for (const dx of [-0.55, 0, 0.55]) pts.push([x + s * dx, z]);
    }
    for (let z = Z_AFT - 0.5; z > P_COCKPIT + 0.3; z -= 0.8) {
      for (let x = -HW + 0.45; x <= HW - 0.45; x += 0.8) pts.push([x, z]);
      pts.push([0, z]);
    }
    const ok = pts.filter(([x, z]) => clear(x, z));
    const wps: Waypoint[] = ok.map(([x, z]) => ({ pos: new THREE.Vector3(x, 0, z), links: [] }));
    for (let i = 0; i < wps.length; i++) {
      for (let j = i + 1; j < wps.length; j++) {
        const a = wps[i].pos;
        const b = wps[j].pos;
        if (a.distanceTo(b) > 1.75) continue;
        if (!walkable(a.x, a.z, b.x, b.z)) continue;
        wps[i].links.push(j);
        wps[j].links.push(i);
      }
    }
    // Keep the biggest island only
    const seen = new Set<number>();
    let best: number[] = [];
    for (let i = 0; i < wps.length; i++) {
      if (seen.has(i)) continue;
      const comp: number[] = [];
      const q = [i];
      seen.add(i);
      while (q.length) {
        const c = q.pop()!;
        comp.push(c);
        for (const n of wps[c].links) if (!seen.has(n)) {
          seen.add(n);
          q.push(n);
        }
      }
      if (comp.length > best.length) best = comp;
    }
    const keep = new Map<number, number>();
    best.sort((a, b) => a - b).forEach((old, k) => keep.set(old, k));
    return best.map((old) => ({ pos: wps[old].pos, links: wps[old].links.filter((l) => keep.has(l)).map((l) => keep.get(l)!) }));
  }

  // -------------------------------------------------------------- outside

  /**
   * The sky: a dome, deep blue overhead to a pale haze at the horizon, the
   * sun low on the right; and two decks of cloud far below, the near one
   * broken, the far one solid. All of it fog-free and unlit.
   */
  private outside(): { group: THREE.Group; maps: THREE.Texture[] } {
    const group = new THREE.Group();
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1800, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: { sun: { value: SUN.clone() } },
        vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `
          uniform vec3 sun; varying vec3 vDir;
          void main(){
            float h = vDir.y;
            vec3 top = vec3(0.10,0.27,0.62);
            vec3 hor = vec3(0.52,0.70,0.93);
            vec3 below = vec3(0.36,0.52,0.68);
            vec3 c = h > 0.0 ? mix(hor, top, pow(clamp(h,0.0,1.0), 0.55)) : mix(hor, below, clamp(-h*6.0,0.0,1.0));
            float s = max(dot(normalize(vDir), sun), 0.0);
            c += vec3(1.0,0.92,0.75) * (pow(s, 900.0) * 6.0 + pow(s, 12.0) * 0.25);
            gl_FragColor = vec4(c, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    dome.renderOrder = -2;
    group.add(dome);
    const maps: THREE.Texture[] = [];
    // Each layer thins out to nothing toward its edge, well inside the
    // camera's far plane, so neither a plane's edge nor the clip ever shows
    const fade = new THREE.CanvasTexture(
      canvas(128, 128, (g) => {
        const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        gr.addColorStop(0, '#fff');
        gr.addColorStop(0.45, '#fff');
        gr.addColorStop(1, '#000');
        g.fillStyle = gr;
        g.fillRect(0, 0, 128, 128);
      })
    );
    const deck = (y: number, size: number, rep: number, seed: number, density: number, opacity: number): void => {
      const map = tex(cloudCanvas(seed, density), rep, rep);
      maps.push(map);
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size),
        new THREE.MeshBasicMaterial({ map, alphaMap: fade, color: 0xeef2f8, transparent: true, opacity, depthWrite: false, fog: false })
      );
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      m.renderOrder = -1;
      group.add(m);
    };
    // The sea, miles down: deep blue, a ripple of light on it
    const seaC = canvas(256, 256, (g) => {
      const r = rng(77);
      g.fillStyle = '#163f66';
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 1800; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(40,96,140,0.35)' : 'rgba(10,36,64,0.35)';
        g.fillRect(r() * 256, r() * 256, 2 + r() * 6, 1);
      }
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshBasicMaterial({ map: tex(seaC, 16, 16), alphaMap: fade, transparent: true, fog: false, depthWrite: false }));
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -2600;
    sea.renderOrder = -1.5;
    group.add(sea);
    deck(-1100, 7000, 4, 41, 0.42, 0.85);
    deck(-300, 7000, 9, 42, 0.3, 0.7);
    return { group, maps };
  }
}

/**
 * A parachute pack: the container with its flaps and the ripcord handle, and
 * the harness hanging off it. Its back (the side against a man) faces +Z,
 * its top up. About 0.5 × 0.6 × 0.2.
 */
export function parachutePack(): THREE.Group {
  const g = new THREE.Group();
  const nylon = new THREE.MeshStandardMaterial({ color: 0x1d2a4a, roughness: 0.8 });
  const trimM = new THREE.MeshStandardMaterial({ color: 0xd04020, roughness: 0.6 });
  const strap = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.7 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.9, roughness: 0.3 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.56, 0.18), nylon);
  g.add(body);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.2, 0.04), nylon);
  flap.position.set(0, 0.2, -0.1);
  flap.rotation.x = 0.12;
  g.add(flap);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.19), trimM);
  edge.position.y = 0.28;
  g.add(edge);
  const pilot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), trimM);
  pilot.rotation.x = Math.PI / 2;
  pilot.position.set(0.16, -0.22, -0.1);
  g.add(pilot);
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.02), strap);
    sh.position.set(s * 0.14, 0.02, 0.1);
    g.add(sh);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.02), metal);
    buckle.position.set(s * 0.14, -0.08, 0.115);
    g.add(buckle);
  }
  return g;
}
