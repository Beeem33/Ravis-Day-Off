import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { CameraFX } from '../core/CameraFX';
import { RUN_DROP, RUN_FROM, RunSong } from '../core/RunSong';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { DUE, FLY, GONE, REST, STILL, bake, burnsNear, kitLight, sagAt, scorch, type Part } from '../environment/BreakKit';
import { CollapseDust } from '../fx/CollapseDust';
import { BAY, BAYS, CEIL, DEEP, END_Z, HALL, INNER, ROOF_UNDER, SECTIONS, STAIR, SUN2, TOP_DOOR_Z, TopFloorBuilder, WALL_X, WIDE, backAt, innerAt, type Gate, type HallDoor, type Lane, type Section, type TopFloorData } from '../environment/TopFloorBuilder';
import { DAWN_HAZE } from '../environment/Level18Roof';
import { Beams, Embers, Haze, Motes, Scraps, Sprinklers, pageMaterial } from '../fx/GalleryBits';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { Flames } from '../fx/Flames';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { ParticleManager } from '../fx/ParticleManager';
import { RocketTrails, WallHoles } from '../fx/TopFloorFx';
import { armWithAK, rackAK } from '../entities/AkModel';
import { BodyActor, hauled } from '../entities/BodyActor';
import { AK, TUBE, act, blendHand, tumbled, turn, type ActName, type ActOpts, type HandOn, type Placed } from '../entities/CrewActs';
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { Enemy } from '../entities/Enemy';
import { FPSPlayer } from '../entities/FPSPlayer';
import { rocketLauncher } from '../entities/General';
import { Gunship } from '../entities/Gunship';
import { PanicArms } from '../entities/PanicArms';
import { Rockets } from '../entities/Rockets';
import { Caption } from '../ui/Caption';
import { FPSHUD } from '../ui/FPSHUD';
import { CombatScene } from './CombatScene';

/**
 * TopFloorScene — Level 18 part three, though it comes before part two: out
 * of the lifts' control room there's one more floor before the roof. A
 * passage, a hall, along the south side's glass and round the corner; and
 * there's a corridor of glass down the whole side of the tower with the sun
 * coming up through it. Ravi's coworkers have it already: they've taken Calamity
 * Company's building off them, and they're sat about in their kit, pleased
 * with it.
 *
 * Then the helicopter comes up alongside. It shoots the place to pieces, its
 * own men with it; its rockets take the floor out behind him, and the end of
 * the building starts coming after him along the corridor. From there he
 * runs: whichever way is still there, over what's fallen, under what
 * hasn't yet, to the stairs at the far end, and up them to the roof
 * (Level18RoofScene). Its music's cued to that: RunSong.
 *
 * Nothing's written up on the screen to tell him what to do. What happens
 * does that: it happens well ahead of him, where he can see it and see what
 * it's left him (a way that's shut, a hole, the one opening with light in
 * it), with the time to do something about it.
 *
 * Everything's measured along the corridor in metres from the corner (`s`,
 * which is −z). `front` is how far the floor's gone.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const HP = Math.PI / 2;
const R = Math.random;
const clamp = THREE.MathUtils.clamp;
const smooth = (x: number): number => {
  const k = clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};
const UZI_RATE = 20;
const UZI_MAG = 50;
const END = -END_Z;
/** Where each lane runs, across. */
const LANE: Record<Lane, { x0: number; x1: number; mid: number }> = {
  glass: { x0: -0.2, x1: 4.05, mid: 2.05 },
  desks: { x0: 3.95, x1: 10.2, mid: 6.4 }
};
/** Which strip of the floor a lump of it's from: the corridor's, the offices', further in. */
const zoneOf = (p: Part): 0 | 1 | 2 => (p.kind.name.charCodeAt(5) - 48) as 0 | 1 | 2;
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
/** (a layer no camera looks at) */
const FAR_OFF = 30;
/** Nothing worked out about where any of it is while it can't be seen: fifty people with a skeleton each, and nine of them about. */
function restful(o: THREE.Object3D): void {
  const f = o.updateMatrixWorld;
  o.updateMatrixWorld = function (this: THREE.Object3D, force?: boolean): void {
    if (this.visible) f.call(this, force);
  };
}
const HEAVY = /^(stack|heap|slab|girder|plant)/;
const sec = (i: number): number => SECTIONS[i].at * BAY;
/** The sections, by what happens in them. */
const S = { hallA: 1, rocket: 2, hallB: 3, fire: 4, openA: 5, guns: 6, hallC: 7, plant: 8, inner: 9, hallE: 10, openB: 11, beams: 12, hallD: 13, rotor: 14, end: 15 };
/** Where he starts from, by checkpoint; and where the helicopter comes down across the end of it. */
const FROM = [0, 35, sec(S.hallC) + 1, sec(S.hallE) + 1, sec(S.hallD) + 1];
const CRASH = sec(S.end) + 18;
/** How fast its rockets come: slow enough to be watched the whole way. */
const RV = 25;
/** Which way he looks, to look behind him: a bit to the side the helicopter's on. */
const BACK = Math.PI - 0.36;
/** Through the middle of the building: the way there is (across, and how far in from where he turns off). */
const ROUTE: [number, number][] = [[2.2, -14], [2.4, 3.6], [5.4, 4.8], [11.5, 11.2], [11.5, 13.5], [20.5, 13.5], [20.5, 15.8], [11.5, 26.2], [11.5, 28.5], [3.0, 28.5], [2.3, 46]];
const LEGS = ROUTE.map(([x, u], i) => (i ? Math.hypot(x - ROUTE[i - 1][0], u - ROUTE[i - 1][1]) : 0));
/** How far along that (x, u) is. */
const routeAt = (x: number, u: number): number => {
  let best = 1e9;
  let at = 0;
  let L = 0;
  for (let i = 1; i < ROUTE.length; i++) {
    const [ax, au] = ROUTE[i - 1];
    const [bx, bu] = ROUTE[i];
    const k = clamp(((x - ax) * (bx - ax) + (u - au) * (bu - au)) / (LEGS[i] * LEGS[i]), 0, 1);
    const d = Math.hypot(ax + (bx - ax) * k - x, au + (bu - au) * k - u);
    if (d < best) {
      best = d;
      at = L + k * LEGS[i];
    }
    L += LEGS[i];
  }
  return at;
};
/** And how far in that far along it is. */
const routeU = (l: number): number => {
  for (let i = 1; i < ROUTE.length; i++) {
    if (l <= LEGS[i] || i === ROUTE.length - 1) return ROUTE[i - 1][1] + ((ROUTE[i][1] - ROUTE[i - 1][1]) * l) / LEGS[i];
    l -= LEGS[i];
  }
  return 0;
};

/** Ravi's own, by how they look (Level 18's roof, and before that the third floor). */
const CREW: { name: string; look: { cap?: boolean; shirt?: number; glasses?: boolean } }[] = [
  { name: 'MARCUS', look: {} }, { name: 'OWEN', look: { cap: false } }, { name: 'NIKHIL', look: {} }, { name: 'TOMMY', look: { cap: false } },
  { name: 'RAJ', look: { cap: false } }, { name: 'DEV', look: { cap: false, glasses: true } }, { name: 'PRIYA', look: {} }, { name: 'KEVIN', look: { cap: false } }
];
/** Down low: what's fired over their heads goes over them. */
const LOW = new Set<ActName>(['lounge', 'tell', 'listen', 'floor', 'doze', 'cards', 'clean', 'duck', 'flat', 'clutch', 'crawl', 'patch', 'reload']);
/** With the day to themselves. */
const EASY = new Set<ActName>(['lounge', 'tell', 'listen', 'floor', 'doze', 'wall', 'rail', 'point', 'cards', 'clean', 'chat', 'chatBack', 'stride']);
/** Sat on something, or against it: they come forward off it as they get up. */
const SAT = new Set<ActName>(['lounge', 'tell', 'listen', 'floor', 'doze', 'cards', 'clean']);

/**
 * What one of them's up to. Guards look after themselves (Enemy's own legs);
 * the crew are always in the middle of something (`act`), on the move or not.
 */
type Mode = 'off' | 'act' | 'run' | 'aim' | 'drop' | 'dead';
interface Man {
  e: Enemy;
  guard: boolean;
  name: string;
  /** What he's doing (what he does next, once he's got where he's running to: `next`); what's particular to it. */
  act: ActName;
  next: ActName;
  o: ActOpts;
  /** What he was last seen doing, and where that had his hands and his rifle (from where he's stood): he gets from there to here. */
  last: ActName | null;
  from: { L: HandOn | null; R: HandOn | null; gun: Placed | null } | null;
  now: { L: HandOn | null; R: HandOn | null; gun: Placed | null };
  k: number;
  len: number;
  gun: THREE.Group | null;
  /** Whether that's still his (or lying about somewhere). */
  armed: boolean;
  /** Something else he's got: a mug, his cards. */
  prop: { mug?: THREE.Object3D; cards?: THREE.Object3D };
  tube: THREE.Group | null;
  /** How far he's run (strides), how fast he's really going, how long he's off balance for. */
  pace: number;
  v: number;
  trip: number;
  talk: boolean;
  /** Whether he's looking at Ravi, or at it. */
  eyes: 'ravi' | 'ship' | null;
  eyesK: number;
  readonly at: THREE.Vector3;
  /** Who he's got hold of; who's got hold of him. */
  hauls: Man | null;
  /** Who he's seeing to. */
  tends: Man | null;
  by: Man | null;
  /** Where he's still getting to as he gets up (or down). */
  slide: THREE.Vector3;
  /** What he does when he's got where he's going, if it's more than just `next`. */
  then: (() => void) | null;
  /** What he does when Ravi's this close (and how close that is). */
  near: { d: number; fn: () => void } | null;
  /** Hit. */
  hurt: boolean;
  shots: number;
  mode: Mode;
  t: number;
  path: THREE.Vector3[];
  speed: number;
  fireT: number;
  hp: number;
  yaw: number;
  actor: BodyActor;
  seed: number;
  pooled: boolean;
  /** How long he's been up against something. */
  stuck: number;
  /** Where his body last was with nothing solid through it. */
  clear: THREE.Vector3;
}
/** Something on its way down on to the floor in front of him: where it ends up, how it's lying there, and how far off to the side of that it starts. */
interface Fall {
  p: Part;
  x: number;
  z: number;
  wait: number;
  vy: number;
  from: number;
  to: number;
  r: THREE.Euler;
  fx: number;
  fz: number;
  land: (() => void) | null;
  /** It comes down on one edge, `a` round from +x and `arm` from its middle: how far over it is, and how fast that's closing. */
  a: number;
  arm: number;
  lean: number;
  vl: number;
  down: boolean;
  hops: number;
  /** How far it's still to slide, and how much it turns doing it. */
  off: number;
  spin: number;
}
interface Fire {
  at: THREE.Vector3;
  size: number;
  life: number;
  seed: number;
  age: number;
}
/** The gun's run: where it's laid (along, across, how high), where that's going, how fast. */
interface Run {
  s: number;
  to: number;
  v: number;
  x: number;
  y: number;
  done: (() => void) | null;
  /** Through the corridor's wall, into the room behind it. */
  through?: boolean;
  /** Everything it's got. */
  heavy?: boolean;
}

export class TopFloorScene extends CombatScene<TopFloorData> {
  checkpoint: number;
  private t = 0;
  private timers: { at: number; fn: () => void }[] = [];
  private hud!: FPSHUD;
  private caption!: Caption;
  private dead = false;
  private phase: 'door' | 'calm' | 'run' | 'blown' | 'stairs' | 'top' = 'door';
  private phaseT = 0;
  private shake = 0;
  private warmLeft = 4;

  // The floor going
  private running = false;
  private front = -60;
  private gone = 0;
  private frontV = 0;
  private hold = 1e9;
  /** Every loose part by when the front takes it. */
  private queue: { p: Part; at: number }[] = [];
  private queued = 0;
  private bays: Part[][] = [];
  /** The lumps of floor, the panes and the posts near him, as a thrown body finds them; and which bays that's been done for. */
  private bits = new Map<Part, CANNON.Body>();
  private bitBays = new Set<number>();
  private decks = new Map<number, CANNON.Body>();
  private bayOf = new Map<Part, number>();
  private boxes: (Collider[] | undefined)[] = [];
  private bodyOf = new Map<Collider, CANNON.Body>();
  private loose: Collider[] = [];
  private near: Collider[] = [];
  private fallT = -1;
  private fallSpin = V();

  // What's happening, by how far along he is
  private beats: { s: number; fn: () => void }[] = [];
  private fires: Fire[] = [];
  private fireZones: { s0: number; s1: number; lane: Lane; t: number }[] = [];
  private falls: Fall[] = [];
  private ambientT = 1;
  private streams: { at: THREE.Vector3; t: number }[] = [];
  private girders = 0;
  private chunks = 0;

  // The helicopter
  private ship!: Gunship;
  private shipMode: 'off' | 'rise' | 'behind' | 'pace' | 'station' | 'rotor' | 'off2' | 'dive' | 'wreck' = 'off';
  /** What it's just turned its nose to, and till when: it looks where it's shooting. */
  private readonly faceTo = V();
  private faceT = -1;
  private station = V();
  private run: Run | null = null;
  private roundAcc = 0;
  private shotSoundT = 0;
  private hitT = 0;
  private rotorT = 0;
  private diveT = -1;
  private hurt = 0;
  private rockets!: Rockets;
  private rocketAt: { to: THREE.Vector3; fn: (at: THREE.Vector3, dir: THREE.Vector3) => void }[] = [];
  private blades: { m: THREE.Mesh; v: THREE.Vector3; w: THREE.Vector3 }[] = [];
  private readonly rotorFrom = V();
  private rotorOn = false;
  private shredT = 0;

  // Everybody
  /** Rifles nobody's got hold of any more. */
  private dropped: { g: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; still: boolean }[] = [];
  /** Two of them with something to say to each other. */
  private pairs: { a: Man; b: Man; say: ActName; hear: ActName; len: number; off: number }[] = [];
  private staff: Man[] = [];
  private guards: Man[] = [];
  private manOf = new Map<Enemy, Man>();
  private screamT = 0;

  // His guns
  private uzis!: DualUziViewmodel;
  private ammo: Record<UziSide, number> = { l: UZI_MAG, r: UZI_MAG };
  private cd: Record<UziSide, number> = { l: 0, r: 0 };
  private held: Record<UziSide, boolean> = { l: false, r: false };
  private retFlash: Record<UziSide, number> = { l: 0, r: 0 };
  private heat = 0;
  private reloadPending = false;
  private hitFlash = 0;

  // The look of it
  private beams!: Beams;
  private motes!: Motes;
  private embers!: Embers;
  private flames!: Flames;
  private paper!: Scraps;
  private shards!: Scraps;
  private fireLights: THREE.PointLight[] = [];
  private power = 1;
  private readonly wind = V();
  private camRoll = 0;
  private haze!: Haze;
  private hazeIn!: Haze;
  private trails!: RocketTrails;
  private bullets!: WallHoles;
  /** Lamps on the battery, over the doors through the middle of the building. */
  private lamps: { at: THREE.Vector3; k: number }[] = [];
  private panic!: PanicArms;
  private wet: { s: Sprinklers; s0: number; s1: number }[] = [];
  private leaks: { at: THREE.Vector3; dir: THREE.Vector3; t: number; steam: boolean }[] = [];
  private holes = 0;
  /** How far over the whole building's gone; and the lurch it's just given. */
  private lean = 0;
  private heave = 0;
  private outsideT = 0;

  // Sound
  private heli: { setDistance(m: number): void; stop(): void } | null = null;
  private rumble: { set(k: number): void; stop(): void } | null = null;
  private air: { set(k: number): void; setRush(k: number): void; stop(): void } | null = null;
  private room: { set(k: number): void; stop(): void } | null = null;

  // UI
  private ui!: HTMLElement;
  private fadeEl!: HTMLElement;
  private flashEl!: HTMLElement;
  private edgeEl!: HTMLElement;
  private letterbox!: HTMLElement;
  private objectiveEl!: HTMLElement;
  private reticle!: HTMLElement;
  private ring!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private exposure0 = 1.05;
  private clip0 = false;
  private clickHandler = (): void => this.again();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  /** The doors: how far open they are, and how far they're meant to be: the one to the stairs, and the one he comes in by. */
  private readonly doorNow = { stair: 0, stairTo: 0, in: 0, inTo: 0 };
  /** He's been round the corner. */
  private seen = false;

  constructor(ctx: GameContext, checkpoint = 0) {
    super(ctx);
    this.checkpoint = clamp(checkpoint, 0, FROM.length - 1);
  }

  // ================================================================ setting it up

  /** How far along he is. */
  private get ps(): number {
    return -this.player.position.z;
  }
  private get lane(): Lane {
    return this.player.position.x < WALL_X ? 'glass' : 'desks';
  }

  enter(): void {
    const { bus, input, audio, engine } = this.ctx;
    const r = engine.renderer;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.exposure0 = r.toneMappingExposure;
    this.clip0 = r.localClippingEnabled;
    r.localClippingEnabled = true;
    this.scene.fog = new THREE.FogExp2(DAWN_HAZE.getHex(), 0.0011);
    this.level = new TopFloorBuilder().build();
    const L = this.level;
    this.scene.add(L.group);

    // ---- What's solid: the walls (in the order they went in), and the floor under each lane, a bay at a time
    this.world = this.createPhysicsWorld(L.colliders);
    (this.world.broadphase as CANNON.SAPBroadphase).axisIndex = 2;
    L.colliders.forEach((c, i) => this.bodyOf.set(c, this.world.bodies[i]));
    // (the line of the glass stops him; what's thrown at it goes on out, wherever it's broken)
    const line = this.bodyOf.get(L.front);
    if (line) this.world.removeBody(line);
    this.bodyOf.delete(L.front);
    const inBay = new Set(L.byBay.flat());
    this.loose = L.colliders.filter((c) => !inBay.has(c));
    const slab = (x0: number, x1: number, y: number, z0: number, z1: number): CANNON.Body => {
      const b = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, 0.25, Math.abs(z1 - z0) / 2)) });
      b.position.set((x0 + x1) / 2, y - 0.25, (z0 + z1) / 2);
      this.world.addBody(b);
      return b;
    };
    slab(0, HALL.x1, 0, 0, HALL.z1);
    slab(HALL.x0, HALL.x1, 0, HALL.z0, 0);
    slab(HALL.x1, HALL.far + 2, 0, HALL.mid - 1.3, HALL.mid + 1.3);
    slab(STAIR.x0, STAIR.x1, 0, END_Z, STAIR.foot);

    // ---- Every loose part, in the order the end of the building gets to it
    this.bays = Array.from({ length: BAYS }, () => []);
    for (const k of L.kit.kinds.values()) {
      if (k.o.fall === 'stays') continue;
      for (const p of k.parts) {
        // (the way in stays put)
        if (p.state === GONE || L.halls.parts.has(p)) continue;
        const s = -p.p.z;
        const f = k.o.fall;
        if (f === 'frame') {
          // What holds it up: left stood on the edge a moment with nothing round it, and then over, back into the hole.
          // And the roof after it: from the glass in, a slab at a time, and what's hung off it with it
          const n = k.name;
          const post = n.startsWith('column');
          const lag = post ? 1.1 + ((Math.floor(s / BAY) * 0.37) % 1) * 1.3 + (n === 'column1' ? 0.25 : 0) : n === 'beam' ? 3.4 : n === 'wires' ? 3 : 3.7 + ((p.i * 0.617) % 1) * 1.5 + (n.startsWith('slab') ? Number(n.slice(-1)) * 0.35 : 0);
          if (post) p.turn = V(1.1 + R() * 0.9, (R() - 0.5) * 0.8, (R() - 0.5) * 1.1).multiplyScalar(n === 'column1' ? 0.8 : 1.15);
          else if (n === 'beam') p.turn = V(0.3 - R() * 0.6, 0, (R() < 0.5 ? -1 : 1) * (0.12 + R() * 0.2));
          else if (n.startsWith('slab')) p.turn = V(0.35 + R() * 0.9, (R() - 0.5) * 0.4, (R() - 0.5) * 0.9);
          this.queue.push({ p, at: s + lag });
          continue;
        }
        this.bays[clamp(Math.floor(s / BAY), 0, BAYS - 1)].push(p);
        const lead = f === 'floor' ? 2.4 + R() * 1.7 : f === 'ceiling' ? 2 + R() * R() * 7 : f === 'glass' ? 2.5 + R() * 4 : 1.6 + R() * 1.4;
        this.queue.push({ p, at: s - lead });
      }
    }
    this.queue.sort((a, b) => a.at - b.at);
    L.floors.forEach((l, b) => l.forEach((p) => this.bayOf.set(p, b)));
    L.kit.roof = ROOF_UNDER - 0.1;
    this.dust = new CollapseDust(SUN2);
    this.scene.add(this.dust.group);
    kitLight.uDust.value.set(this.dust.shade.r, this.dust.shade.g, this.dust.shade.b, 0);
    L.kit.under = (z) => this.dust.top(z) - 0.4;
    L.kit.solidAt = (z) => this.boxesAt(-z);
    L.kit.onGo = (p) => {
      this.bullets?.gone(p);
      for (const c of L.more.get(p) ?? []) if (!c.disabled) this.unblock(c);
      const c = L.walls.get(p);
      if (c) {
        this.unblock(c);
        this.stirNear(p.p.x, p.p.z, 1.8);
      }
      if (p.kind.o.fall === 'floor') {
        const b = this.bayOf.get(p) ?? 0;
        for (let i = b - 1; i <= b + 1; i++) this.split(i, zoneOf(p));
        this.unbit(p);
        this.stirNear(p.p.x, p.p.z, 1.7);
      } else this.unbit(p);
      // What was tucked up over it drops out of the hole
      if (p.kind.o.fall === 'ceiling' && p.kind.name !== 'duct') for (const w of L.wires) if (w.s.y < 0.2 && Math.abs(w.p.z - p.p.z) < 1 && Math.abs(w.p.x - p.p.x) < 1.1) {
        w.s.y = 0.6 + R() * 0.5;
        L.kit.redraw(w);
      }
    };
    L.kit.onLand = (p, v) => this.landed(p, v);

    // ---- Him
    const from = FROM[this.checkpoint];
    this.player = new FPSPlayer(this.checkpoint ? V(2.1, 0, -from) : V(HALL.far + 1.35, 0, HALL.mid), this.checkpoint ? 0 : HP, input, audio, bus);
    const p = this.player;
    p.ground = L.ground;
    p.noLift = 0.6;
    this.ragdollOnDeath(() => null);
    const cam = p.camera;
    cam.near = 0.06;
    cam.far = 12000;
    cam.updateProjectionMatrix();
    this.scene.add(cam);
    cam.add(this.dust.veil);
    this.particles = new ParticleManager(this.scene, { lit: true, smoke: 900 });
    Object.assign(this.particles.dustTint, { r: 0.62, g: 0.55, b: 0.5 });
    this.flashPool = new MuzzleFlashPool(this.scene, 3);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene, { lit: true, max: 260 });
    this.debrisFloor = -60;
    this.uzis = new DualUziViewmodel(cam);
    this.scene.add(this.uzis.heat.smoke);
    this.uzis.shown = false;
    this.uzis.raise = 0;
    this.panic = new PanicArms(cam);

    // ---- What flies about in it
    const under = (q: THREE.Vector3): number => (q.x < -0.05 ? -400 : L.ground(q.x, q.z));
    this.paper = new Scraps(new THREE.PlaneGeometry(0.21, 0.29), pageMaterial(), 420, 1.15, under);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.09, 0, -0.06, -0.05, 0, 0.05, -0.06, 0], 3));
    tri.computeVertexNormals();
    this.shards = new Scraps(tri, new THREE.MeshStandardMaterial({ color: 0xd4ecf4, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.72, side: THREE.DoubleSide }), 520, 0, under);
    this.embers = new Embers(220);
    this.motes = new Motes(new THREE.Box3(V(-0.5, 0, -14), V(10, 3.1, 14)), 900);
    this.flames = new Flames(280);
    this.scene.add(this.flames.mesh);
    this.beams = new Beams(BAYS * 2 + 150);
    this.trails = new RocketTrails();
    this.bullets = new WallHoles();
    this.scene.add(this.trails.group, this.bullets.group);
    this.scene.add(this.paper.mesh, this.shards.mesh, this.embers.points, this.motes.points, this.beams.mesh);
    // Smoke, along under the ceiling; and the sprinklers, where the pipes still have anything in them
    this.haze = new Haze(-0.1, DEEP, END_Z, 0, [2.3, 2.62, 2.92]);
    this.haze.u.uK.value = 0;
    this.scene.add(this.haze.mesh);
    this.hazeIn = new Haze(DEEP, WIDE, -(INNER.at + INNER.n) * BAY, -INNER.at * BAY, [2.3, 2.62, 2.92]);
    this.hazeIn.u.uK.value = 0;
    this.scene.add(this.hazeIn.mesh);
    const wet = (s0: number, s1: number, x0: number, x1: number, heads: [number, number][], pool: boolean): void => {
      const q = new Sprinklers(heads.map(([x, s]) => V(x, 3.02, -s)), 0, { x0, x1, z0: -s1, z1: -s0 });
      q.most = 0.36;
      this.scene.add(q.rain, q.splash);
      if (pool) this.scene.add(q.pool);
      this.wet.push({ s: q, s0, s1 });
    };
    const f0 = sec(S.fire);
    wet(f0 + 15.5, f0 + 23.5, 4.3, 9.8, [[5.4, f0 + 16.8], [8.2, f0 + 16.4], [6.4, f0 + 22.6], [8.8, f0 + 23]], false);
    const c0 = sec(S.hallC);
    wet(c0 + 1, c0 + 11, 0.3, 3.8, [[2, c0 + 2.5], [2, c0 + 6.5], [2, c0 + 10.5]], true);
    const i0 = sec(S.inner);
    wet(i0 + 15.4, i0 + 26.6, 10.4, 21.6, [[13, i0 + 17.5], [18.6, i0 + 18.4], [15.6, i0 + 21.6], [12.4, i0 + 24.6], [19.4, i0 + 24]], true);
    for (const [x, u] of [[11.5, 11.4], [20.5, 14.4], [11.5, 26.4], [5, 28.5]]) this.lamps.push({ at: V(x, 2.3, -(i0 + u)), k: x < 6 ? 5 : 7 });
    // (and in the room by the gun: over the middle of it, and at the way out)
    const g0 = sec(S.guns);
    for (const [x, u, k] of [[7.4, 13.5, 5.5], [5.2, 25.4, 6]]) this.lamps.push({ at: V(x, 2.3, -(g0 + u)), k });
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xff8a3a, 0, 13, 1.7);
      l.position.set(0, -60, 0);
      this.scene.add(l);
      this.fireLights.push(l);
    }

    // ---- The helicopter, and what it fires
    this.ship = new Gunship(this.scene);
    this.ship.put(V(-16, -40, -from), 0);
    this.ship.visible = false;
    for (const h of this.ship.hits) L.shootables.push(h);
    this.rockets = new Rockets(this.scene, this.particles, (a, b) => this.rocketHit(a, b), 1.7);
    this.rockets.trails = this.trails;
    this.rockets.onBurst = (at, dir) => {
      const r0 = this.rocketAt.shift();
      if (r0) r0.fn(at.clone(), dir.clone());
      else this.boom(at.clone(), 2.6, dir.clone());
    };

    // ---- Everybody who's up here: made now, put where they're wanted as he gets to them
    // (enough of them for the whole way: whoever's gone down with a floor doesn't get up again further on)
    for (let i = 0; i < 44; i++) this.staff.push(this.make(false, i));
    for (let i = 0; i < 8; i++) this.guards.push(this.make(true, i));

    this.enemyAim = 0.45;
    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, p.maxHealth);
    this.hud.setCounter(null);
    this.caption = new Caption(this.ctx.uiRoot);
    this.buildUI();
    document.body.dataset.gun = 'uzi';
    document.body.dataset.level = 'top';
    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
    this.unsubs.push(
      bus.on(Events.Resize, () => {
        cam.aspect = window.innerWidth / window.innerHeight;
        cam.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.dead = true;
        audio.stopTrackMusic(0.8);
        this.uzis.shown = false;
        this.caption.hush();
        this.setObjective('CLICK TO TRY AGAIN');
      }),
      bus.on<{ lethal: boolean }>(Events.HitMarker, (h) => {
        this.hitFlash = Math.max(this.hitFlash, h?.lethal ? 0.28 : 0.08);
      })
    );
    this.heli = audio.heliLoop();
    this.heli.setDistance(400);
    this.rumble = audio.rumbleLoop();
    this.air = audio.windLoop(0.4);
    this.air.set(0);
    input.requestPointerLock();
    RunSong.ready(audio);
    this.script();
    this.start();
  }

  exit(): void {
    for (const u of this.unsubs) u();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.ctx.audio.stopTrackMusic(0.4);
    this.heli?.stop();
    this.rumble?.stop();
    this.air?.stop();
    this.room?.stop();
    const r = this.ctx.engine.renderer;
    r.shadowMap.enabled = false;
    r.toneMappingExposure = this.exposure0;
    r.localClippingEnabled = this.clip0;
    Enemy.flashPool = null;
    this.caption.destroy();
    this.hud.destroy();
    this.flashPool.dispose();
    this.level.kit.dispose();
    this.ui.remove();
    this.reticle.remove();
    this.panic.dispose();
    kitLight.uCut.value.w = 0;
    kitLight.uSag.value.set(-1e4, 1, 0);
    delete document.body.dataset.gun;
    delete document.body.dataset.level;
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  private make(guard: boolean, i: number): Man {
    const who = CREW[i % CREW.length];
    const e = new Enemy(V(0, -80, 0), 0, guard ? 300 + i * 7 : 40 + i * 13, guard ? { name: 'CALAMITY SECURITY' } : { name: who.name, civilian: true });
    let gun: THREE.Group | null = null;
    if (guard) {
      armWithAK(e);
      for (const q of e.parts) this.level.shootables.push(q);
    } else {
      // In their kit, each with a rifle that's wherever they've put it down
      e.hideWeapon();
      e.restyleCrew(who.look);
      e.wearCrewKit();
      // (all of them the one model, and each of them one thing to draw)
      gun = new THREE.Group();
      for (const s of (this.rifle ??= bake(rackAK()))) {
        const q = new THREE.Mesh(s.geo, s.mat);
        q.castShadow = q.receiveShadow = !s.mat.transparent;
        gun.add(q);
      }
      const much = this.rifle.map((s) => s.geo.attributes.position.count);
      this.rifleMost = much.indexOf(Math.max(...much));
      gun.visible = false;
      restful(gun);
      this.scene.add(gun);
    }
    e.root.visible = false;
    const fine: THREE.Object3D[] = [];
    const big: THREE.Object3D[] = [];
    e.root.traverse((o) => {
      const q = o as THREE.Mesh;
      if (!q.isMesh) return;
      q.castShadow = q.receiveShadow = true;
      const n = (q.geometry.index?.count ?? q.geometry.attributes.position?.count ?? 0) / 3;
      // What throws his shadow: his coat, his legs, his head. The buttons and the rest of it wouldn't show
      if ((q as THREE.SkinnedMesh).isSkinnedMesh && n > 3000) big.push(q);
      else {
        q.castShadow = false;
        if (n < 1000) fine.push(q);
      }
    });
    restful(e.root);
    this.scene.add(e.root);
    this.kitOf.set(e, { fine, big, near: true, cast: true });
    const m: Man = {
      e, guard, name: guard ? 'GUARD' : who.name, mode: 'off', t: 0, path: [], speed: 1.2, fireT: 1, hp: 2, yaw: 0, actor: new BodyActor(e), seed: i * 1.7, pooled: false, stuck: 0, clear: V(),
      act: 'stand', next: 'duck', o: {}, last: null, from: null, now: { L: null, R: null, gun: null }, k: 1, len: 0.4, gun, armed: !guard, prop: {}, tube: null, pace: 0, v: 0, trip: 0, talk: false, eyes: null, eyesK: 0, at: V(), hauls: null, by: null, tends: null, slide: V(), then: null, near: null, hurt: false, shots: 0
    };
    this.manOf.set(e, m);
    return m;
  }

  private rifle: ReturnType<typeof bake> | null = null;
  /** The most of it: what its shadow's made of. */
  private rifleMost = 0;
  private readonly kitOf = new Map<Enemy, { fine: THREE.Object3D[]; big: THREE.Object3D[]; near: boolean; cast: boolean }>();
  private tidyT = 0;
  private inPassage: Set<Part> | null = null;
  private apart = false;
  private left: Man[] = [];

  /** Not drawn, or drawn: him, and whatever he's got. */
  private unseen(m: Man, on: boolean): void {
    const near = this.kitOf.get(m.e)!;
    const fine = new Set(near.fine);
    for (const g of [m.e.root, m.gun, m.tube, ...Object.values(m.prop)]) g?.traverse((o) => o.layers.set(on || (fine.has(o) && !near.near) ? FAR_OFF : 0));
  }

  /** What nobody could see the want of, left out: the buttons on somebody thirty metres off; shadows that far away; what's left of whoever's gone down with the floor behind. */
  private tidy(dt: number): void {
    if ((this.tidyT -= dt) > 0) return;
    this.tidyT = 0.25;
    const ps = this.ps;
    // (whoever's along the glass, while he's still in the halls behind it: they'll be there when he's round the corner)
    const me = this.player.position;
    const apart = this.phase === 'door' || (this.phase === 'calm' && me.x > HALL.x0 - 0.2 && me.z < -4);
    if (apart !== this.apart) {
      this.apart = apart;
      if (apart) this.left = [...this.manOf.values()].filter((m) => m.e.position.x < HALL.x0 - 0.4 && m.e.position.z < 0);
      for (const m of this.left) this.unseen(m, apart);
      if (!apart) this.left = [];
    }
    for (const [e, k] of this.kitOf) {
      const m = this.manOf.get(e)!;
      if (m.mode === 'off') continue;
      const s = -(m.mode === 'dead' ? e.corpseBase().z : e.position.z);
      const near = Math.abs(s - ps) < 15;
      if (near !== k.near) {
        k.near = near;
        if (!this.left.includes(m)) for (const o of k.fine) o.layers.set(near ? 0 : FAR_OFF);
      }
      const cast = s > ps - 9 && s < ps + 26;
      if (cast === k.cast) continue;
      k.cast = cast;
      for (const o of k.big) o.castShadow = cast;
      if (m.gun) m.gun.children.forEach((o, i) => (o.castShadow = cast && i === this.rifleMost));
    }
    this.levelGore?.dropWhere((at) => -at.z < ps - 14 || (at.x > -0.5 && at.y < -4) || at.y < -40);
  }

  private later(sec: number, fn: () => void): void {
    this.timers.push({ at: this.t + sec, fn });
  }

  // ================================================================ on the screen

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="tf-edge" style="position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse 75% 70% at 50% 48%, rgba(60,46,36,0) 45%, rgba(52,38,28,0.55) 78%, rgba(24,14,8,0.9) 100%)"></div>
      <div class="tf-flash" style="position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(circle at 50% 50%, rgba(255,232,196,0.95), rgba(255,176,96,0.4) 60%, rgba(255,140,60,0.12) 100%)"></div>
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
      <div class="intro-fade" style="opacity:1"></div>`;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.edgeEl = el.querySelector('.tf-edge')!;
    this.flashEl = el.querySelector('.tf-flash')!;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objectiveEl = el.querySelector('.intro-objective')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
    if (!document.getElementById('tf-css')) {
      const s = document.createElement('style');
      s.id = 'tf-css';
      s.textContent = `
        .tf-ret{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:6;display:none}
        .tf-ret.on{display:block}
        .tf-ret i{position:absolute;border-radius:50%;border:2px solid rgba(255,255,255,.92);box-shadow:0 0 2px rgba(0,0,0,.9),inset 0 0 2px rgba(0,0,0,.9);transition:border-color .06s}
        .tf-ret i.hot{border-color:#ffc878}
        .tf-ret i.hit{border-color:#ff3131;box-shadow:0 0 6px #ff3131,inset 0 0 3px rgba(255,49,49,.6)}
        body[data-gun="uzi"] .crosshair{display:none}
        body[data-level="top"] .hitmarker,body[data-level="top"] .hud-bottom{display:none!important}`;
      document.head.appendChild(s);
    }
    const r = document.createElement('div');
    r.className = 'tf-ret';
    r.innerHTML = '<i></i>';
    this.ctx.uiRoot.appendChild(r);
    this.reticle = r;
    this.ring = r.querySelector('i')!;
  }

  private setObjective(text: string): void {
    this.objectiveEl.textContent = text;
    this.objectiveEl.classList.remove('show');
    if (!text) return;
    void this.objectiveEl.offsetWidth;
    this.objectiveEl.classList.add('show');
  }

  private cinema(on: boolean): void {
    this.letterbox.classList.toggle('open', !on);
    if (on) this.hud.hide();
    else this.hud.show();
  }

  /** Said while he runs: small, and gone by itself. */
  private say(who: string, text: string, hold = 1.3): void {
    this.caption.say(who, text, Math.max(1.4, text.length * 0.05) + hold);
  }

  private fade(to: number, sec: number, colour = '#000'): void {
    const s = this.fadeEl.style;
    s.transition = `opacity ${sec}s`;
    s.background = colour;
    s.opacity = String(to);
  }

  /** No song for it here. Off the edge of the floor, it's gone black by the time he's dead: only the words. */
  deathStyle(): { song: boolean; black?: boolean; promptAt: number } {
    return this.fallT >= 0 ? { song: false, black: true, promptAt: 350 } : { song: false, promptAt: 1900 };
  }

  private again(): void {
    if (this.dead) this.ctx.bus.emit(Events.RestartTopfloor, { checkpoint: this.checkpoint });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dead && e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
    else if (this.dead && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR')) this.again();
  }

  private go(phase: TopFloorScene['phase']): void {
    this.phase = phase;
    this.phaseT = 0;
  }

  // ================================================================ how it goes

  private start(): void {
    const { audio } = this.ctx;
    const p = this.player;
    this.fade(0, 0.9);
    const cp = this.checkpoint;
    if (cp === 0) {
      this.go('door');
      p.cinematic = true;
      this.cinema(true);
      this.room = audio.officeRoom();
      this.room.set(0.5);
      this.populate(0);
      this.level.halls.shut.disabled = true;
      this.later(0.45, () => {
        this.doorNow.inTo = 1;
        audio.doorOpen();
      });
      for (const at of [0.75, 1.2, 1.65]) this.later(at, () => audio.footstep(false, false));
      this.later(1.9, () => (this.doorNow.inTo = 0));
      this.later(1.7, () => this.say('RAVI', 'Top floor. One set of stairs, then the roof.', 1.5));
      this.later(2.2, () => {
        this.level.halls.shut.disabled = false;
        p.cinematic = false;
        this.cinema(false);
        this.go('calm');
        this.uzis.shown = true;
      });
      return;
    }
    // Already going: everything behind him's gone, the lights with it
    this.level.halls.close();
    this.cinema(false);
    this.uzis.shown = true;
    this.uzis.raise = 1;
    const s = FROM[cp];
    this.power = 0;
    kitLight.uPower.value = 0;
    this.ship.visible = true;
    this.ship.put(V(-13, 3, -(s + 9)), 0);
    this.shipMode = 'pace';
    this.takeAway(s - (cp === 1 ? 26 : 17));
    for (let i = 0; i < this.level.panes.length; i++) if ((i + 0.5) * 1.5 < s + (cp === 1 ? 14 : 4) && (i + 0.5) * 1.5 > s - 20 && R() < 0.85) this.breakPane(i, V(1, 0, 0), true);
    this.go('run');
    this.alarm = 1;
    if (cp === 1) this.theBlast(true);
    else {
      this.later(0.05, () => RunSong.start(audio, 0.45));
      this.later(0.5, () => {
        this.boom(V(3, 1.2, -(this.ps - 9)), 4, V(0, 0, -1));
        this.running = true;
      });
    }
  }

  /** Everything up to `s`, gone already. */
  private takeAway(s: number): void {
    const kit = this.level.kit;
    this.front = s;
    while (this.queued < this.queue.length && this.queue[this.queued].at <= s) {
      const p = this.queue[this.queued++].p;
      kit.onGo?.(p);
      p.state = GONE;
      p.kind.dirty = true;
    }
    this.dropBays();
  }

  /** What happens as he gets to each place: all of it a good way ahead of him. */
  private script(): void {
    const at = (s: number, fn: () => void): void => {
      // (nothing that's behind where he's starting)
      if (s >= FROM[this.checkpoint] - 18 || this.checkpoint === 0) this.beats.push({ s, fn });
    };
    if (this.checkpoint === 0) {
      at(24, () => this.shipRises());
      at(31, () => this.guardsOut());
      // (he hasn't stopped for any of it)
      at(47, () => this.theBlast());
    }
    const rocket = sec(S.rocket);
    at(rocket + 0.5, () => this.roomGoes(S.rocket));
    at(rocket + 6.9, () => this.catchUp(11.5));
    at(sec(S.hallB) - 12.5, () => this.ambush());
    const fire = sec(S.fire);
    at(fire - 30, () => this.populate(S.fire));
    at(fire - 20, () => this.forkFire());
    at(fire - 13, () => this.lurch());
    at(fire + 12.4, () => this.topple());
    at(fire + 18.5, () => this.catchUp(12));
    const openA = sec(S.openA);
    at(openA - 24, () => this.populate(S.openA));
    at(openA - 5, () => this.openFloor(S.openA));
    const guns = sec(S.guns);
    at(guns - 30, () => this.gunCrew());
    at(guns - 21, () => this.gunHall());
    at(guns - 13, () => this.opens(0));
    at(sec(S.hallC) - 7.5, () => this.frontsBlow());
    at(sec(S.hallC) + 1, () => this.keep(2));
    const plant = sec(S.plant);
    at(plant - 26, () => this.populate(S.plant));
    at(plant - 17, () => this.forkPlant());
    at(plant - 6, () => this.ledge(plant + 16.6, plant + 23.4));
    at(plant + 0.5, () => this.roomGoes(S.plant));
    const inner = sec(S.inner);
    at(inner - 26, () => this.middleCrew());
    at(inner - 21, () => this.intoMiddle());
    at(inner - 12, () => this.opens(2));
    at(sec(S.hallE) + 1, () => this.keep(3));
    at(sec(S.hallE) + 5, () => this.lurch());
    const openB = sec(S.openB);
    at(openB - 24, () => this.populate(S.openB));
    at(openB - 5, () => this.openFloor(S.openB));
    const beams = sec(S.beams);
    at(beams - 26, () => this.populate(S.beams));
    at(beams - 18, () => this.forkBeams());
    at(beams + 0.5, () => this.roomGoes(S.beams));
    const hallD = sec(S.hallD);
    at(hallD - 17, () => this.launcherOut());
    at(hallD + 1, () => this.keep(4));
    at(hallD + 6, () => this.lurch());
    at(sec(S.rotor) - 34, () => this.populate(S.rotor));
    // (when that rocket's hit it, or now if it never did)
    at(sec(S.rotor) - 13, () => this.forkRotor());
    at(CRASH - 28, () => this.comesDown());
    at(END - 2.6, () => this.blownThrough());
    this.beats.sort((a, b) => a.s - b.s);
  }

  private keep(cp: number): void {
    if (cp > this.checkpoint && this.player.alive && this.fallT < 0) this.checkpoint = cp;
  }

  // ---------------------------------------------------------------- 1. it comes up alongside

  private shipRises(): void {
    this.shipMode = 'rise';
    this.ship.visible = true;
    this.ship.put(V(-14, -26, -(this.ps + 17)), 0);
    this.ship.hurry = 0.8;
    this.later(1.7, () => this.say('RAVI', 'That\'s not the window cleaner.', 1.3));
    // They've all seen it: up on their feet, and whatever they had in their hands where it falls
    this.later(1.5, () => {
      for (const m of this.staff) if (this.easy(m)) this.later(R() * 0.9 + (m.act === 'doze' ? 1.1 : 0), () => {
        if (this.easy(m) && !this.begun) this.does(m, 'stand', {}, 0.5 + R() * 0.25);
      });
    });
    this.later(2.9, () => {
      // And two or three of them don't wait to be asked
      const l = this.staff.filter((m) => m.mode === 'act' && m.act === 'stand' && m.e.position.x < WALL_X && -m.e.position.z > this.ps - 2).sort((a, b) => b.e.position.z - a.e.position.z);
      for (const [i, m] of l.slice(0, 3).entries()) this.later(i * 0.25, () => {
        if (m.mode === 'act' && m.act === 'stand' && !this.begun) this.does(m, 'fire', {}, 0.35);
      });
    });
  }

  /** Not a care in the world. */
  private easy(m: Man): boolean {
    return m.e.alive && ((m.mode === 'act' && EASY.has(m.act)) || (m.mode === 'run' && m.act === 'stride'));
  }

  private guardsOut(): void {
    const door = this.doorsFrom(this.ps + 7);
    // (slow to it, these: the helicopter gets there first, and nobody's shot for doing as everybody else does and getting down)
    if (door[0]) this.burst(door[0], 2, 2.9);
    if (door[1]) this.later(0.35, () => this.burst(door[1], 1, 2.6));
    this.later(0.5, () => this.say('GUARD', 'It\'s our building! Take it back!', 0.7));
    this.later(1.5, () => {
      if (this.begun) return;
      this.ship.firing = true;
      this.ship.aim.set(2, 1.2, -(this.ps + 26));
      this.say('PILOT', 'I see them. Lighting it up.', 0.6);
      // Everybody who can see it down on the floor
      for (const m of this.staff) if (m.mode === 'act' && m.e.alive && !LOW.has(m.act)) this.later(0.15 + R() * 0.7, () => {
        if (m.mode === 'act' && m.e.alive) this.does(m, R() < 0.45 ? 'flat' : 'duck', {}, 0.3);
      });
    });
    this.later(2.15, () => {
      if (this.begun) return;
      const from = Math.min(this.ps + 30, sec(S.rocket) - 3);
      // (along the glass, back towards him, at the height of a man's chest: he can see it the whole way)
      this.run = {
        s: from, to: this.ps - 7, v: 11.5, x: 2.1, y: 1.32,
        done: () => {
          this.ship.firing = false;
          this.say('PILOT', 'They\'re all down. Use the rockets.', 0.6);
          this.later(0.55, () => this.theBlast());
        }
      };
    });
  }

  /**
   * Past him, down the length of the corridor, and round behind: two rockets
   * into the floor back there. He turns to look, and so do we: at what fired
   * them, at the floor going a row at a time from there to here, and whoever
   * was on it. Then it's behind him, and he's running. (`again`: he's seen
   * it; just enough to know where it is.)
   */
  private theBlast(again = false): void {
    if (this.begun || this.running || !this.player.alive) return;
    this.begun = true;
    this.run = null;
    this.ship.firing = false;
    const { audio } = this.ctx;
    const p = this.player;
    const s = this.ps;
    this.checkpoint = Math.max(this.checkpoint, 1);
    p.cinematic = true;
    this.cinema(true);
    this.uzis.shown = false;
    const B = { t: 0, s, yaw: again ? BACK : Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw)), pitch: again ? -0.1 : p.pitch, out: again ? 0.01 : 0.7, hold: again ? 2.5 : 3.8, home: 0.55, on: 0 };
    this.back = B;
    // (the song's from half a minute in: that much of it, and it drops as he's let go)
    const all = B.out + B.hold + B.home;
    this.later(Math.max(0.05, all - (RUN_DROP - RUN_FROM)), () => RunSong.start(audio, all - B.t));
    this.shipMode = 'behind';
    this.ship.hurry = 3.4;
    if (again) this.ship.put(V(-9.4, 3.2, -(s - 12.5)), -HP - 0.35);
    // Who's back there: one of them having a go at it, three of them on their way out
    for (const m of this.staff) if (m.mode !== 'off' && -m.e.position.z < s - 20) this.away(m);
    const cast = (x: number, back: number, speed: number): Man | null => {
      const m = this.take(false);
      if (!m) return null;
      this.put(m, x, -(s - back), 0, 'act', 'stand');
      if (speed) this.sends(m, [[x, s + 12], [2, s + 30]], speed, 'duck', 0.2);
      return m;
    };
    const gunner = cast(2.8, 15, 0);
    if (gunner) this.does(gunner, 'fire', {}, 0.2);
    // (one who makes it, two who don't)
    this.later(again ? 0 : 0.6, () => cast(3.15, 8.6, 6.2));
    this.later(again ? 0.3 : 1.1, () => {
      const a = cast(1.45, 12.4, 2.3);
      const b = cast(2.3, 15.6, 3.4);
      for (const m of [a, b]) if (m) m.trip = 1;
    });
    const fire = again ? 0.05 : 0.9;
    this.later(fire, () => this.fireRocket(V(2.4, 0.1, -(s - 18.4)), (at, dir) => {
      this.boom(at, 4.3, dir.setY(0.3), { power: 12, floor: 3.4 });
      this.power = 0;
      this.alarm = 1;
      audio.powerDown();
      this.room?.stop();
      this.room = null;
      this.go('run');
      this.level.halls.close();
      this.running = true;
      this.front = Math.max(this.front, s - 20);
      audio.towerCollapse(12);
      this.heave = 1.5;
      // The split it starts from, all the way across: alight underneath
      for (let k = 0; k < 6; k++) this.burn(V(0.6 + k * 1.7, -0.5, -(s - 19.6 - (k % 2) * 0.8)), 0.9, 9);
    }, 1));
    this.later(fire + 0.28, () => this.fireRocket(V(1.6, 0.3, -(s - 21.4)), (at, dir) => {
      this.boom(at, 4.6, dir.setY(0.2), { power: 12, floor: 3.4 });
      this.shake = 1.3;
      audio.towerCollapse(8);
    }, -1));
    this.populate(S.rocket);
    // Everybody else who can still run is running, and the same way
    this.later(fire + 0.6, () => {
      for (const m of this.staff) if (m.mode === 'act' && m.e.alive && !m.hurt && -m.e.position.z < sec(S.rocket) - 4 && -m.e.position.z > s - 7) this.later(R() * 0.5, () => this.flee(m));
    });
    this.later(fire + (again ? 0.8 : 1.7), () => this.say('RAVI', 'The floor! The FLOOR!', 0.9));
    this.later(B.out + B.hold - 0.7, () => {
      this.shipMode = 'pace';
      this.ship.hurry = 3.6;
    });
    this.later(B.out + B.hold + 0.35, () => this.forkRocket());
  }

  /** While he's looking behind him. */
  private stepBack(dt: number): void {
    const B = this.back!;
    const p = this.player;
    B.t += dt;
    const away = B.out + B.hold;
    // (it's the song that says when, if a frame or two's been dropped on the way)
    const song = this.ctx.audio.trackTime();
    if (song >= 0) B.t += clamp(song - RUN_DROP + away + B.home - B.t, -dt * 0.3, dt * 0.5);
    const t = B.t;
    // At the helicopter first; and then, once it's hit, straight down the corridor at what's coming up it
    const onIt = this.running ? (B.on = Math.min(1, B.on + dt / 0.55)) : 0;
    const at = THREE.MathUtils.lerp(BACK, Math.PI - 0.07, smooth(onIt));
    p.yaw = t < away ? THREE.MathUtils.lerp(B.yaw, at, smooth(t / B.out)) : THREE.MathUtils.lerp(at, 0, smooth((t - away) / B.home));
    this.zoom = 1 - 0.2 * smooth(onIt) * (1 - smooth((t - away) / (B.home * 0.7)));
    // (and down at it, more and more, as it comes)
    const near = clamp((this.front - (B.s - 18)) / 12, 0, 1);
    const look = -0.08 - 0.2 * near;
    p.pitch = t < away ? THREE.MathUtils.lerp(B.pitch, look, smooth(t / B.out)) : THREE.MathUtils.lerp(look, 0, smooth((t - away) / B.home));
    // Up on his toes to see it: from any lower a hole in a floor's only a line
    p.position.y = 0.55 * smooth(t / B.out) * (1 - smooth((t - away) / B.home));
    // Backing off from it
    const k = smooth((t - B.out * 0.6) / 0.6) * (t < away ? 1 : 2.4);
    p.position.z -= dt * 0.45 * k;
    p.position.x += (clamp(p.position.x, 1.5, 2.6) - p.position.x) * Math.min(1, dt * 2);
    this.clearOf(p.position, 0.36);
    if (t < away + B.home) return;
    this.back = null;
    this.zoom = 1;
    p.position.y = 0;
    p.yaw = p.pitch = 0;
    p.cinematic = false;
    this.cinema(false);
    this.uzis.shown = true;
    this.frontV = 4;
  }
  private back: { t: number; s: number; yaw: number; pitch: number; out: number; hold: number; home: number; on: number } | null = null;
  /** How close in we are, of what he usually sees (1: not at all). */
  private zoom = 1;
  private begun = false;
  private alarm = 0;

  // ---------------------------------------------------------------- 2. the ways on

  /** One way's shut: `lane` from s0 to s1, for good. */
  private shut(lane: Lane, s0: number, s1: number, high = CEIL): void {
    const L = LANE[lane];
    this.addBlock({ box: new THREE.Box3(V(L.x0, 0, -s1), V(L.x1, high, -s0)) }, (s0 + s1) / 2, true);
  }

  /** Something solid put down there: he walks into it, and so does anybody thrown at it. `bury`: whoever's under it is under it. */
  private addBlock(c: Collider, s: number, bury = false): Collider {
    const L = this.level;
    L.colliders.push(c);
    const b = clamp(Math.floor(s / BAY), 0, BAYS - 1);
    L.byBay[b].push(c);
    this.near = [];
    for (let i = b - 2; i <= b + 2; i++) this.boxes[i] = undefined;
    const at = c.box.getCenter(V());
    const h = c.box.getSize(V()).multiplyScalar(0.5);
    // Whoever's there already
    let under = false;
    if (c.box.min.y < 0.8) for (const m of this.manOf.values()) {
      if (m.mode === 'off' || m.mode === 'drop') continue;
      const q = m.mode === 'dead' ? m.e.corpseBase() : m.e.position;
      if (Math.abs(q.x - at.x) > h.x + 0.2 || Math.abs(q.z - at.z) > h.z + 0.2) continue;
      if (bury) this.away(m);
      else under = true;
    }
    if (!under) {
      const body = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3(h.x, h.y, h.z)) });
      body.position.set(at.x, at.y, at.z);
      this.world.addBody(body);
      this.bodyOf.set(c, body);
    }
    return c;
  }

  /** The floor of a lane taken out from s0 to s1, now. */
  private holeIn(lane: Lane, s0: number, s1: number, push = 0, keep: RegExp | null = null): void {
    const kit = this.level.kit;
    const kind = lane === 'glass' ? 'floor0' : 'floor1';
    for (let b = Math.floor(s0 / BAY) - 1; b <= Math.floor(s1 / BAY) + 1; b++) for (const p of this.bays[b] ?? []) {
      const s = -p.p.z;
      if (s <= s0 || s >= s1) continue;
      if (keep?.test(p.kind.name)) continue;
      if (p.kind.name.startsWith(kind)) kit.due(p, R() * 0.16, V((R() - 0.5) * 3, push ? push * (0.5 + R()) : -2 - R() * 3, (R() - 0.5) * 3));
      // (and what was stood on it goes after it)
      else if (p.kind.o.fall === 'thing' && p.p.y < 0.5 && (lane === 'glass') === (p.p.x < WALL_X)) kit.due(p, 0.1 + R() * 0.25);
    }
  }

  private shutFires(lane: Lane, s0: number, s1: number): void {
    const L = LANE[lane];
    for (let i = 0; i < 4; i++) this.burn(V(THREE.MathUtils.lerp(L.x0 + 0.5, L.x1 - 0.5, i / 3), 0.05, -(i % 2 ? s0 : s1)), 0.55 + R() * 0.4, 14);
  }

  /** Daylight, in through the roof there. */
  private openSky(x: number, s: number): void {
    const H = this.level.skyHoles[this.holes++ % this.level.skyHoles.length];
    H.position.x = x;
    H.position.z = -s;
    H.rotation.y = R() * 6;
    H.visible = true;
  }

  /** The far end of the room he's having to go through: hit, and its floor gone, before he's half way to it. Out by the gap in the wall, then, and quick. */
  private roomGoes(k: number): void {
    const s = sec(k) + 19.4;
    for (const [i, x] of [5.4, 8.2].entries()) this.later(i * 0.16, () => this.fireRocket(V(x, 1.0, -(s - 1 + i * 2)), (at, dir) => {
      this.boom(at, 4.6, dir, { power: 12 });
      if (i) return;
      this.holeIn('desks', s - 3.4, s + 3.6);
      this.dropLane('desks', s - 5, s + 4, 0.8);
      this.shutFires('desks', s - 3.5, s + 3.7);
      this.burn(V(6.6, 0.05, -(s - 4.3)), 0.7, 16);
      this.leak(V(7.2, 3.3, -(s - 4)), V(0.1, -1, 0.5), 9);
    }, 1));
  }

  /** The roof over the corridor, down into it: a heap of it from wall to wall and up to the ceiling. */
  private forkRocket(): void {
    const s0 = sec(S.rocket);
    if (this.ps > s0 - 5) return;
    const x = LANE.glass.mid;
    this.ship.hurry = 2;
    // Into the ceiling, one after another, coming towards him
    for (const [i, s] of [9.4, 7, 4.8].entries()) this.later(i * 0.17, () => this.fireRocket(V(1.2 + i * 0.7, 2.5, -(s0 + s)), (at, dir) => {
      this.boom(at, 4.2, dir.setY(-0.3), { power: 11 });
      if (!i) this.pileUp(x, s0);
    }, i % 2 ? 1 : -1));
    // Whoever was coming up it sees where they can go
    this.later(0.35, () => {
      for (const m of this.staff) {
        const s = -m.e.position.z;
        if (m.mode === 'off' || m.mode === 'dead' || !m.e.alive || m.guard || m.hurt || m.e.position.x > 4 || s < s0 - 16 || s > s0 + 2.4) continue;
        const i = m.seed % 2 < 1 ? 0 : 1;
        this.sends(m, [[2.6 + i * 0.5, s0 + 0.6 + i * 0.5], [4.9, s0 + 1.4 + i * 0.5], [8.3 + i * 0.8, s0 + 1.2 + i * 1.3]], 5.8, i ? 'duck' : 'reload');
      }
    });
  }

  private pileUp(x: number, s0: number): void {
    const P = this.level.spare;
    const kit = this.level.kit;
    this.dropLane('glass', s0 + 2, s0 + 12, 0.35);
    for (const p of [...this.bays[Math.floor((s0 + 4) / BAY)], ...this.bays[Math.floor((s0 + 7) / BAY)], ...this.bays[Math.floor((s0 + 10) / BAY)]]) if (p.kind.name === 'strip' || p.kind.name === 'pipes' || (p.kind.name === 'duct' && p.p.x < 4)) kit.due(p, R() * 0.4);
    this.openSky(x + 0.1, s0 + 6.4);
    const D = (p: Part | undefined, dx: number, s: number, to: number, wait: number, rx: number, ry: number, rz: number): void => this.fall(p, x + dx, s0 + s, wait, 4.4, to, { rx, ry, rz, v: 6 });
    const free = (l: Part[]): Part | undefined => l.find((p) => p.state === GONE && !this.falls.some((f) => f.p === p));
    // The bulk of it, then what was still hanging, down on top of that
    for (const [i, s] of [5.0, 7.5, 9.9].entries()) D(free(P.heap), 0, s, 0, 0.02 + i * 0.05, 0, i * Math.PI + 0.06, 0);
    for (const [i, s] of [6.1, 8.8].entries()) D(free(P.heap), 0.1, s, 1.15, 0.3 + i * 0.08, 0.1, 1 + i * 2.6, 0.06);
    D(free(P.slabA), -0.7, 4.3, 1.0, 0.12, 0.95, 0.35, 0.12);
    D(free(P.slabA), 1.0, 4.9, 1.7, 0.34, 1.15, -0.5, -0.16);
    D(free(P.slabA), -0.5, 6.6, 2.5, 0.46, 0.5, 0.9, 0.3);
    D(free(P.slabA), 0.7, 9.2, 2.3, 0.4, -0.6, 0.2, 0.2);
    for (const [i, [dx, s, y, rx, ry, rz]] of [[1.3, 3.5, 0.24, 0.12, 0.4, -0.1], [-1.2, 3.3, 0.3, 0.3, 1.4, 0.2], [0.2, 3.9, 0.75, 0.75, 2.2, 0.35], [-1.4, 5.4, 2.2, 0.7, 0.4, -0.5], [1.4, 6.6, 2.6, 0.9, 2.4, 0.4], [0, 11.2, 0.4, -0.5, 0.7, 0.2]].entries()) D(free(P.slabB), dx, s, y, 0.2 + i * 0.07, rx, ry, rz);
    this.girder(x + 0.3, s0 + 4.0, 1.35, 0.35, 0.5, undefined, 0.5);
    this.girder(x - 0.2, s0 + 5.6, 2.55, -0.5, 0.58, undefined, -0.24);
    this.later(0.42, () => {
      this.shut('glass', s0 + 3.6, s0 + 11.2);
      this.ctx.audio.carCrash(Math.max(8, s0 + 4 - this.ps), true);
      this.ctx.audio.wallCollapse();
      this.shake = 1.3;
      this.heave = 1;
      for (let i = 0; i < 4; i++) this.particles.dust(V(0.8 + i, 0.1, -(s0 + 3.2)), 2.4, 1);
    });
    // (a hum of it still coming down; fire in it; the main that fed the sprinklers, let go)
    for (let i = 0; i < 3; i++) this.stream(V(0.8 + i * 1.2, 3.3, -(s0 + 3.8 + i * 0.3)), 2.6);
    this.later(0.7, () => {
      this.burn(V(0.9, 0.7, -(s0 + 4.0)), 0.75, 30);
      this.burn(V(2.9, 1.5, -(s0 + 4.9)), 0.6, 30);
      this.leak(V(3.2, 3.2, -(s0 + 2.9)), V(-0.5, -0.7, 0.4), 12);
    });
  }

  /** The gas main goes: the near end of the room's a furnace, and the far end of the corridor hasn't got a floor. */
  private forkFire(): void {
    const s0 = sec(S.fire);
    const { audio } = this.ctx;
    this.sparksAt(V(WALL_X, 2.4, -(s0 + 1.5)), 14);
    audio.electricCrackle(12);
    this.later(0.25, () => {
      this.boom(V(6.4, 1.3, -(s0 + 2.5)), 5, V(-1, 0.2, 0.3), { power: 11 });
      for (let i = 0; i < 9; i++) this.burn(V(4.9 + R() * 4.4, 0.05, -(s0 + 1.8 + (i / 8) * 9)), 1.1 + R() * 0.6, 16);
      this.fireZones.push({ s0: s0 + 0.6, s1: s0 + 11.6, lane: 'desks', t: 0 });
      this.leak(V(4.3, 2.6, -(s0 + 1.5)), V(-1, 0.05, 0.2), 9, true);
      const m = this.take(false);
      if (m) {
        this.put(m, 6.2, -(s0 + 1.5), HP, 'act', 'stand');
        this.later(0.05, () => this.fling(m, V(-9, 4, 2), 5));
      }
    });
    // Further on: hit from underneath, and gone, with whoever's on it
    const s = s0 + 19.8;
    this.later(0.75, () => {
      for (const [i, q] of [-2.2, 1.2].entries()) this.later(i * 0.2, () => this.fireRocket(V(2, 0.3, -(s + q)), (at, dir) => {
        this.boom(at, 4.4, dir, { power: 12 });
        if (i) return;
        this.holeIn('glass', s0 + 16, s0 + 23.4);
        this.dropLane('glass', s0 + 15, s0 + 24, 0.7);
        this.shutFires('glass', s0 + 15.8, s0 + 23.6);
        this.openSky(2, s + 1);
      }, 1));
    });
  }

  /** The air plant comes through from the roof on to the corridor; and on down through the floor. */
  private forkPlant(): void {
    const s0 = sec(S.plant);
    const L = LANE.glass;
    const s = s0 + 6;
    const { audio } = this.ctx;
    this.stream(V(L.mid - 0.8, 3, -s), 0.9);
    this.stream(V(L.mid + 0.8, 3, -(s + 1)), 0.9);
    this.dropLane('glass', s - 2.4, s + 2.4, 0.3);
    audio.carCrash(20);
    this.later(0.4, () => {
      this.openSky(L.mid, s);
      const p = this.level.spare.plant[0];
      this.fall(p, L.mid, s, 0, 5.2, 0.02, { v: 9, land: () => {
        this.boom(V(L.mid, 0.4, -s), 4.4, V(0, 0.4, 0), { power: 10, quiet: true });
        this.particles.sparks(V(L.mid, 0.6, -(s - 1.1)), V(0, 0.4, 1), 30);
        audio.carCrash(Math.max(6, s - this.ps), true);
        this.shake = 1.1;
        this.heave = 1;
        this.shut('glass', s - 1.3, s + 1.3);
        this.leak(V(L.mid + 1, 1.2, -(s - 1.1)), V(0.2, 0.5, 1), 1.2, true);
        for (let i = 0; i < 3; i++) this.chunk(0.8 + i * 1.3, s - 2 - R() * 0.8, 0.05 + i * 0.12);
        // Too much for the floor
        this.later(0.95, () => {
          this.holeIn('glass', s - 2.8, s + 2.8);
          this.level.kit.due(p, 0.1, V(0, -3, 0));
          this.shutFires('glass', s - 2.9, s + 3);
          this.ctx.audio.towerCollapse(12);
          this.particles.dust(V(L.mid, 0, -s), 3, 1);
        });
      } });
    });
  }

  /** The outside half of the corridor's floor, shot away: what's left of it's along the wall. */
  private ledge(s0: number, s1: number): void {
    const mid = (s0 + s1) / 2;
    if (this.ps > s0 - 1) return;
    for (const [i, q] of [-1.9, 1.5].entries()) this.later(i * 0.24, () => this.fireRocket(V(0.8, 0.15, -(mid + q)), (at, dir) => {
      this.boom(at, 3.7, dir.setY(0.5), { power: 11, walls: false });
      if (i) return;
      this.ctx.audio.towerCollapse(12);
      this.heave = 1;
      // (the lumps along the wall hold: half of them)
      this.holeIn('glass', s0, s1, 3, /^floor0_[3-5]$/);
      this.dropLane('glass', s0 - 1, s1 + 1, 0.6);
      for (let b = Math.floor((s0 - 1) / BAY); b <= Math.floor((s1 + 1) / BAY); b++) for (const p of this.bays[b] ?? []) {
        const s = -p.p.z;
        if (p.kind.o.fall === 'thing' && p.state === STILL && p.p.y < 0.5 && p.p.x < WALL_X && s > s0 - 1 && s < s1 + 1) this.level.kit.throw(p, V(-4 - R() * 3, 2 + R() * 2, (R() - 0.5) * 3), 5);
      }
      for (let k = 0; k < 4; k++) this.burn(V(0.5 + R() * 1.6, -0.4, -(s0 + 0.8 + k * ((s1 - s0 - 1.6) / 3))), 0.6 + R() * 0.3, 14);
      this.leak(V(3.2, 3.1, -(s0 + 1)), V(-0.7, -0.6, 0.1), 9);
    }, i ? -1 : 1));
  }

  // ---------------------------------------------------------------- the shelves

  private tips: { p: Part; a: number; w: number; x: number; z: number }[] = [];
  /** Four of them, over, one lot and then the other: and lying right across his way when he gets there. */
  private topple(): void {
    this.level.shelves.forEach((p, i) => this.later([0, 0.14, 0.42, 0.55][i] ?? 0, () => {
      if (p.state !== STILL) return;
      const c = this.level.walls.get(p);
      if (c && !c.disabled) this.unblock(c);
      this.tips.push({ p, a: 0, w: 0.8, x: p.p.x, z: p.p.z });
      this.stream(V(p.p.x, 3.2, p.p.z), 0.6);
    }));
    this.ctx.audio.wallCollapse();
    this.heave = Math.max(this.heave, 1);
  }
  private stepTips(dt: number): void {
    for (let i = this.tips.length - 1; i >= 0; i--) {
      const f = this.tips[i];
      const p = f.p;
      if (p.state !== STILL) {
        this.tips.splice(i, 1);
        continue;
      }
      f.w += 8.5 * Math.sin(f.a + 0.12) * dt;
      f.a = Math.min(HP - 0.02, f.a + f.w * dt);
      // (over its front edge, away from him)
      const q = new THREE.Quaternion().setFromAxisAngle(_v.set(1, 0, 0), -f.a);
      p.p.set(0, 0, 0.18).applyQuaternion(q).add(V(f.x, 0.01, f.z - 0.18));
      p.q.setFromEuler(new THREE.Euler(0, Math.PI, 0)).premultiply(q);
      this.level.kit.redraw(p);
      if (f.a > 0.5 && R() < dt * 26) this.papers(V(f.x + (R() - 0.5), 1.4 * Math.cos(f.a), f.z - 0.3 - 1.4 * Math.sin(f.a)), 2, V(0, 0.5, -2.5));
      if (f.a < HP - 0.021) continue;
      this.tips.splice(i, 1);
      const s = -f.z;
      const d = Math.hypot(this.player.position.x - f.x, this.ps - s - 1);
      this.ctx.audio.carCrash(d + 4, false);
      this.shake = Math.max(this.shake, 0.8 - d * 0.05);
      for (let k = 0; k < 3; k++) this.particles.dust(V(f.x, 0.05, f.z - 0.5 - k * 0.7), 1.1, 0.8);
      this.papers(V(f.x, 0.5, f.z - 1.4), 14, V(0, 2, -1));
      if (d < 1 && this.player.alive && this.fallT < 0) this.player.hit('THE SHELVES', V(f.x, 2, f.z), 1.5);
      this.addBlock({ box: new THREE.Box3(V(f.x - 0.65, 0, f.z - 2.28), V(f.x + 0.65, 0.37, f.z - 0.18)) }, s + 1.2);
    }
  }

  // ---------------------------------------------------------------- the room by the gun

  /** Whether it's got the corridor, or the room. */
  private nest: 'off' | 'hall' | 'room' = 'off';
  private sweeps = 0;

  /** A pair of the double doors: open. */
  private opens(i: number): void {
    const g = this.level.gates[i];
    if (!g || g.want) return;
    g.want = 1;
    if (!g.shut.disabled) this.unblock(g.shut);
    this.ctx.audio.doorBreach();
  }

  /** Who's in it: some of them getting themselves together, some of them not quick enough about it. */
  private gunCrew(): void {
    const s0 = sec(S.guns);
    const add = (x: number, u: number, yaw: number, doing: ActName, name = ''): Man | null => {
      const m = this.take(false, name);
      return m && this.put(m, x, -(s0 + u), yaw, 'act', doing);
    };
    const raj = add(3.05, 6.35, Math.PI + 0.25, 'wave', 'RAJ');
    if (raj) {
      this.when(s0 - 9, () => {
        if (raj.mode === 'act') this.say('RAJ', 'In here! IN HERE!', 0.8);
      });
      raj.near = { d: 4.4, fn: () => this.sends(raj, [[3.4, s0 + 4.8], [5.2, s0 + 4.6], [6.6, s0 + 8.6], [6.5, s0 + 13.8]], 5.8, 'duck') };
    }
    add(6.6, 7.4, HP, 'stand');
    this.gunMen = [add(7.3, 13.6, HP, 'stand'), add(6.2, 17.6, HP * 0.8, 'stand'), add(7.4, 20.8, HP * 1.2, 'fire')].filter((m): m is Man => !!m);
    this.mates = [add(8.3, 10.3, HP, 'reload'), add(7.7, 16.6, HP, 'duck'), add(5.4, 23.6, -2.2, 'duck')].filter((m): m is Man => !!m);
  }
  private gunMen: Man[] = [];
  private mates: Man[] = [];

  /** The gun, laid across the corridor and held there: a wall of it. In by the door there is, then. */
  private gunHall(): void {
    const s0 = sec(S.guns);
    this.nest = 'hall';
    this.sweeps = 0;
    this.shipMode = 'station';
    this.station.set(-10.4, 2.5, -(s0 + 11.8));
    this.ship.hurry = 2.7;
    this.ship.firing = true;
    this.say('PILOT', 'Nobody gets past that.', 0.9);
    let up = false;
    const on = (): void => {
      if (this.nest !== 'hall') return;
      up = !up;
      this.run = { s: s0 + (up ? 9.5 : 13.1), to: s0 + (up ? 13.1 : 9.5), v: 12, x: 2, y: up ? 0.7 : 1.25, heavy: true, done: on };
    };
    on();
    for (let b = Math.floor((s0 + 8) / BAY); b <= Math.floor((s0 + 13) / BAY); b++) for (const p of this.bays[b] ?? []) if (p.p.x < WALL_X - 0.02 && p.kind.o.fall === 'thing') this.later(0.8 + R() * 1.4, () => {
      if (p.state === STILL) this.level.kit.throw(p, V(1 - R() * 3, 2 + R() * 2, (R() - 0.5) * 5), 6);
    });
  }

  private stepNest(): void {
    if (this.nest === 'off') return;
    const s0 = sec(S.guns);
    const p = this.player;
    const u = this.ps - s0;
    if (this.nest === 'hall') {
      if (p.alive && !p.cinematic && this.fallT < 0 && this.ship.blazing && p.position.x < WALL_X - 0.05 && u > 8.6 && u < 14) {
        this.spatter(p.eyePosition(), V(1, -0.2, 0), true);
        p.hit('THE GUNSHIP', this.ship.muzzle(), 99);
      }
      if (p.position.x < WALL_X + 0.35 || u < 2.5) return;
      this.nest = 'room';
      this.run = null;
      this.later(0.12, () => this.sweep());
      return;
    }
    this.station.z = -(s0 + clamp(u + 5, 10, 22));
    if ((p.position.x < WALL_X - 0.25 && u > 22) || u > 29.5 || !p.alive) {
      this.nest = 'off';
      this.run = null;
      this.ship.firing = false;
      this.shipMode = 'pace';
    } else if (u > 12.5) this.opens(1);
  }

  /** It knows where he's gone: through the wall, the length of the room. Ahead of him, and back, and then after him. */
  private sweep(): void {
    if (this.nest !== 'room') return;
    const s0 = sec(S.guns);
    const n = this.sweeps++;
    const u = this.ps - s0;
    this.run = { s: 0, to: 0, v: 0, x: 7, y: 1.35, through: true, heavy: n === 0, done: () => this.later(0.1, () => this.sweep()) };
    if (n === 0) {
      Object.assign(this.run, { s: s0 + 8.4, to: s0 + 24.6, v: 16 });
      this.later(0.15, () => this.say('PILOT', 'They\'re behind the wall. So shoot the wall!', 0.7));
      // Whoever that got: somebody goes to them
      this.later(1.35, () => {
        const [a, b, c] = this.gunMen;
        const [x, y] = this.mates;
        if (y && a?.hurt && a.mode === 'act' && y.mode === 'act' && !y.hurt) this.drags(y, a, [[8.6, s0 + 16.6]]);
        if (x && b?.hurt && x.mode === 'act' && !x.hurt) this.sends(x, [[7.2, s0 + 14.2], [6.7, s0 + 16.9]], 5, 'patch');
        void c;
      });
      const door = this.mates[2];
      if (door) this.later(1.5, () => this.sends(door, [[5.0, s0 + 25.4], [2.6, s0 + 25.7], [2.2, s0 + 46]], 5.6, 'duck'));
    } else if (n % 2) {
      Object.assign(this.run, { s: s0 + 24.6, to: s0 + clamp(u - 3, 1.5, 21), v: 11, y: 1.42 });
      // A length of the wall goes altogether: there it is
      // (well in front of him, not in his face)
      const q = u < 13 ? this.wallPart(-(s0 + clamp(u + 7.6, 13, 21.4))) : null;
      if (q && q.state === STILL && n < 4) this.level.kit.throw(q, V(4.5, 1.2, -1), 3);
    } else Object.assign(this.run, { s: s0 + clamp(u - 5.6, 1, 20), to: s0 + 24.6, v: 6.8, y: 1.3 });
  }

  /** What there is of the corridor's wall at z. */
  private wallPart(z: number): Part | null {
    for (const p of this.bays[clamp(Math.floor(-z / BAY), 0, BAYS - 1)]) if (p.kind.o.fall === 'wall' && p.kind.name !== 'leaf' && Math.abs(p.p.x - WALL_X) < 0.2 && Math.abs(p.p.z - z) < (p.kind.name === 'gate' ? 1.5 : 0.78)) return p;
    return null;
  }

  // ---------------------------------------------------------------- through the middle of the building

  /** How far along the way through it the floor's gone (nothing: he's not in there). */
  private chase: number | null = null;
  private guide: Man | null = null;

  private middleCrew(): void {
    const s0 = sec(S.inner);
    const add = (x: number, u: number, yaw: number, doing: ActName, name = ''): Man | null => {
      const m = this.take(false, name);
      return m && this.put(m, x, -(s0 + u), yaw, 'act', doing);
    };
    // One who knows the way
    const g = (this.guide = add(3.2, 4.0, Math.PI + 0.2, 'wave', 'NIKHIL'));
    if (g) {
      this.when(s0 - 9, () => {
        if (g.mode === 'act') this.say('NIKHIL', 'Corridor\'s gone! Through the middle!', 0.9);
      });
      g.near = { d: 7.5, fn: () => this.sends(g, ROUTE.slice(1).map(([x, u]) => [x, s0 + u]), 6.2, 'duck') };
    }
    const w = add(8.4, 7.6, 0, 'clutch');
    if (w) {
      w.hurt = true;
      const h = add(8.4, 7.0, Math.PI, 'stand');
      if (h) this.drags(h, w, [[10.6, s0 + 10.4]], 1.0);
    }
    add(12.6, 6.6, 2.0, 'reload');
    const r = add(13.4, 13.8, -HP, 'stand');
    if (r) r.near = { d: 6.5, fn: () => this.sends(r, [[20.4, s0 + 13.4], [20.4, s0 + 16], [11.6, s0 + 26], [11.4, s0 + 28.4], [3, s0 + 28.5], [2.2, s0 + 44]], 5.9) };
    add(14.0, 20.8, -HP, 'duck');
    add(18.6, 23.4, 0.6, 'clutch');
  }

  /** The corridor in front of him, end to end: hit four times, and nothing left of it to stand on. */
  private intoMiddle(): void {
    const s0 = sec(S.inner);
    this.shipMode = 'station';
    this.station.set(-10.2, 2.7, -(s0 + 13));
    this.ship.hurry = 2.8;
    for (const [i, u] of [9.6, 14.4, 19.4, 24].entries()) this.later(0.55 + i * 0.32, () => this.fireRocket(V(2, 0.2, -(s0 + u)), (at, dir) => {
      this.boom(at, 3.9, dir.setY(0.4), { power: 11, walls: false });
      this.holeIn('glass', s0 + [7.3, 12, 17, 21.6][i], s0 + [12.1, 17.1, 21.7, 26.4][i]);
      this.dropLane('glass', s0 + u - 2.6, s0 + u + 2.6, 0.8);
      this.heave = 1;
      this.burn(V(0.9 + (i % 2) * 2, -0.35, -(s0 + u - 1.6)), 0.8, 14);
      if (i === 0) {
        this.shutFires('glass', s0 + 7.2, s0 + 8.4);
        this.ctx.audio.towerCollapse(12);
      }
    }, i % 2 ? -1 : 1));
    this.later(2.6, () => {
      if (this.shipMode === 'station') this.shipMode = 'pace';
    });
  }

  private stepMiddle(dt: number): void {
    const s0 = sec(S.inner);
    const p = this.player;
    const u = this.ps - s0;
    if (u < -20 || u > 40) return;
    const x = p.position.x;
    const G = this.level.gates;
    const at = routeAt(x, u);
    const g = this.guide;
    // The one in front: never so far ahead that he's lost, and through each door before it's needed
    if (g && g.mode === 'run') {
      const his = routeAt(g.e.position.x, -g.e.position.z - s0);
      g.speed = clamp(6.3 + (6.5 - (his - at)) * 0.7, 3.4, 8);
      for (let i = 3; i < 7; i++) if (Math.hypot(G[i].x - g.e.position.x, G[i].z - g.e.position.z) < 1.7) this.opens(i);
    }
    const inside = x > WALL_X + 0.1 && u > 0 && u < 30;
    if (inside) {
      for (let i = 3; i < 7; i++) if (at > routeAt(G[i].x, -G[i].z - s0) - 4.5) this.opens(i);
      if (this.chase === null && this.running) this.chase = at - clamp(this.ps - this.front - 3.2, 8.5, 16);
    } else if (this.chase !== null) {
      this.chase = null;
      this.frontV = 3.2;
    }
    if (this.chase !== null && p.alive && !p.cinematic) {
      // As if something were running after him, as fast as he can go and not quite: wherever that's got to, there's no floor
      const d = at - this.chase;
      this.chase += dt * (d > 16 ? 9 : d > 11 ? 6.6 : d > 7.5 ? 5.9 : 5.1);
    }
  }

  /** The steel over it lets go: a stack of it across the corridor, and one length of it to get over in the room. */
  private forkBeams(): void {
    const s0 = sec(S.beams);
    const { audio } = this.ctx;
    audio.wallCollapse();
    this.lurch();
    const x = LANE.glass.mid;
    for (const [i, ry, rz] of [[0, 0.16, 0], [1, -0.3, 0.06], [2, 0.05, -0.05], [3, -0.12, 0.1], [4, 0.3, 0.28]] as const) this.girder(x, s0 + 4.2 + (i % 3) * 1.1, 0.22 + i * 0.34, ry, 0.35 + i * 0.13, undefined, rz);
    this.dropLane('glass', s0 + 2, s0 + 9, 0.3);
    this.chunkRow('glass', s0 + 3.5, 0.6);
    this.chunkRow('glass', s0 + 6.6, 0.75);
    const P = this.level.spare;
    const slab = (l: Part[]): Part | undefined => l.find((p) => p.state === GONE && !this.falls.some((f) => f.p === p));
    this.fall(slab(P.heap), x, s0 + 5.4, 0.55, 4.4, 0.1, { v: 6, ry: 0.4 });
    this.fall(slab(P.slabA), x - 0.6, s0 + 4.4, 0.8, 4.4, 2.0, { v: 5, rx: 0.8, ry: 0.4, rz: 0.2 });
    this.fall(slab(P.slabA), x + 0.9, s0 + 5.6, 0.9, 4.4, 2.3, { v: 5, rx: 0.7, ry: -0.6, rz: -0.2 });
    this.later(0.95, () => {
      this.shut('glass', s0 + 3.4, s0 + 7.4);
      this.burn(V(1.2, 0.4, -(s0 + 3.3)), 0.7, 20);
    });
    // And one over there, down between the desks, red hot where it broke
    this.later(0.5, () => {
      this.dropLane('desks', s0 + 6, s0 + 9, 0.2);
      for (const o of [-1.55, 1.7]) this.girder(LANE.desks.mid + 0.7 + o, s0 + 7.4, 0.42, 0.04 * Math.sign(o), 0.1, o > 0 ? undefined : () => {
        this.addBlock({ box: new THREE.Box3(V(LANE.desks.x0, 0, -(s0 + 7.62)), V(DEEP, 0.56, -(s0 + 7.18))) }, s0 + 7.4);
        for (const q of [4.8, 7, 9.2]) this.burn(V(q, 0.05, -(s0 + 7.9)), 0.3, 14);
      });
    });
  }

  /** Hit, and not flying straight: its blades come in through the glass, a good way in front of him, and right across. Not that way, then. */
  private forkRotor(): void {
    if (this.rotorOn || !this.player.alive) return;
    this.rotorOn = true;
    this.shipMode = 'rotor';
    this.rotorT = 0;
    this.ship.hub(this.rotorFrom, V());
    this.rotorYaw = this.ship.yaw;
    this.ship.wild = 0;
    this.say('PILOT', 'Pull up, pull UP—', 0.8);
  }

  // ---------------------------------------------------------------- 3. between them

  /** Out of the doors ahead of him, guns up: and what the helicopter thinks of that. */
  private ambush(): void {
    const s0 = sec(S.hallB);
    const d = this.doorsFrom(s0);
    if (d[0]) this.burst(d[0], 2, 0.9);
    if (d[1]) this.later(0.2, () => this.burst(d[1], 1, 0.9));
    this.later(0.2, () => this.say('GUARD', 'Shoot him! He\'s right—', 0.5));
    this.later(0.85, () => {
      for (const [i, x] of [3.4, 1.2].entries()) this.later(i * 0.24, () => this.fireRocket(V(x, 1.2, -(s0 + 5 + i * 7.5)), (at, dir) => {
        this.boom(at, 4.6, dir, { power: 13 });
        this.burn(V(i ? 0.8 : 3.4, 0.05, at.z - 0.6), 0.75, 12);
        if (i) this.leak(V(3.5, 3.1, at.z), V(-0.6, -0.6, 0.2), 8);
      }, i ? -1 : 1));
    });
  }

  /** The offices' fronts blown out across the corridor, one after another, well ahead of him. */
  private frontsBlow(): void {
    const d = this.doorsFrom(sec(S.hallC))[0];
    if (!d || -d.z > sec(S.hallC) + 14 || this.ps > -d.z - 6) return;
    const s = -d.z;
    const m = this.take(false);
    if (m) this.put(m, 6.4, -s, HP, 'act', 'stand');
    const n = this.take(false);
    if (n) this.put(n, 2.4, -(s + 0.6), HP, 'act', 'duck');
    this.later(0.05, () => {
      this.boom(V(5.2, 1.2, -(s + 0.9)), 3.9, V(-1, 0.15, -0.1), { power: 14, bias: V(-9, 1.5, 0), past: sec(S.hallC) + 0.5 });
      this.unblockDoor(d);
      for (const q of this.bays[Math.floor(s / BAY)]) if (q.kind.name === 'desk' || q.kind.name === 'chair' || q.kind.name === 'shelf') this.level.kit.throw(q, V(-9 - R() * 4, 3 + R() * 2, (R() - 0.5) * 3), 6);
      for (const w of [m, n]) if (w && w.e.alive) this.fling(w, V(-8.5 - R() * 2, 3.2 + R() * 1.2, (R() - 0.5) * 2), 4);
      this.papers(V(4.6, 1.5, -s), 46, V(-7, 2, 0));
      this.burn(V(4.7, 0.05, -s), 1.1, 12);
      this.burn(V(0.8, 0.05, -(s + 1.4)), 0.5, 12);
      for (let j = -3; j < 4; j++) this.breakPane(Math.floor(s / 1.5) + j, V(-1, 0, 0));
    });
  }

  /** Open floor: lumps of the roof coming down on it, and a split right across, hit while he's still the far side of it. */
  private openFloor(k: number): void {
    const s0 = sec(k);
    const gap = s0 + 15.4;
    // (the second time there's too much of it gone to jump, and one strip still hanging on)
    const neck = k === S.openB;
    const half = neck ? 2.75 : 1.05;
    // (one in front of wherever he is, each time, with time to go round it)
    for (let i = 0; i < 5; i++) this.when(s0 - 3 + i * 3.1, () => {
      const x = i % 2 ? clamp(this.player.position.x + (R() - 0.5) * 1.6, 1, 9) : 1.2 + R() * 8;
      const s = this.ps + 14 + R() * 2;
      if (s < gap - 6.5 || s > gap + 5.5) this.chunk(x, s, 0.2);
    });
    // Three of them, along it, one after another
    for (const [i, x] of [8, 5, 2].entries()) this.later(i * 0.13, () => this.fireRocket(V(x, 0.3, -gap), (at, dir) => {
      this.boom(at, 3.6, dir.setY(0.5), { power: 11 });
      if (i) return;
      this.ctx.audio.towerCollapse(14);
      this.heave = 1;
      for (const l of ['glass', 'desks'] as Lane[]) {
        this.holeIn(l, gap - half, gap + half, 5, neck ? /^floor1_[2-4]$/ : null);
        this.dropLane(l, gap - half - 2, gap + half + 2, 0.5);
      }
      this.openSky(5, gap);
      // Whatever's stood by it goes in: there's a clear run at it, and somewhere to land
      for (let b = Math.floor((gap - 5.6) / BAY); b <= Math.floor((gap + 4) / BAY); b++) for (const p of this.bays[b] ?? []) {
        const f = p.kind.o.fall;
        const s = -p.p.z;
        if ((f === 'thing' || p.kind.name === 'planter') && p.state === STILL && p.p.y < 1.4 && s > gap - 5.4 && s < gap + 3.6) this.level.kit.throw(p, V((R() - 0.5) * 1.5, 1.2 + R(), (s - gap) * 1.6), 2.5);
      }
      // Lit from underneath, end to end of it, so there's no missing it
      this.later(0.35, () => {
        for (let q = 0; q < 9; q++) {
          const x1 = 0.7 + q * 1.1;
          if (!neck || Math.abs(x1 - 6.7) > 1.9) this.burn(V(x1, -0.35, -(gap + (q % 2 ? 0.75 : -0.7) * (half - 0.3))), 0.62 + R() * 0.25, 16);
        }
        this.glows.push({ s: gap, t: 9 });
      });
    }, i % 2 ? 1 : -1));
  }
  /** Splits in the floor, with what's burning under them coming up through. */
  private glows: { s: number; t: number }[] = [];

  /** The whole building shifts under him: the glass goes along the length of it, the ceiling lets go of its dust, everything loose slides. */
  private lurch(): void {
    if (!this.running || !this.player.alive) return;
    this.heave = 1.5;
    this.shake = Math.max(this.shake, 1);
    this.ctx.audio.towerCollapse(9);
    const s0 = this.ps + 7;
    for (let i = 0; i < 30; i++) if (R() < 0.7) this.later(i * 0.035, () => this.breakPane(Math.floor((s0 + i * 1.5) / 1.5), V(-1, 0, -0.4)));
    for (let i = 0; i < 9; i++) this.later(i * 0.11, () => {
      this.stream(V(0.6 + R() * 8, 3.2, -(s0 + 2 + i * 3.6 + R() * 2)), 0.7);
      if (i % 3 === 1) this.sparksAt(V(1 + R() * 6, 3.0, -(s0 + i * 3.6)), 14);
    });
    for (let b = Math.floor(s0 / BAY); b < Math.floor(s0 / BAY) + 11; b++) for (const p of this.bays[b] ?? []) {
      if (p.state !== STILL) continue;
      if (p.kind.o.fall === 'ceiling' && R() < 0.12) this.level.kit.due(p, 0.1 + R() * 1.4);
      else if ((p.kind.name === 'chair' || p.kind.name.startsWith('art')) && R() < 0.6) this.level.kit.throw(p, V(-2.5 - R() * 2, 0.6 + R(), (R() - 0.5) * 1.5), 2);
    }
  }

  /** One of Ravi's own, with something he found in their armoury; and where that goes. */
  private launcherOut(): void {
    const d = this.doorsFrom(sec(S.hallD) + 1)[0];
    const m = this.take(false, 'TOMMY');
    if (!m || !d) return;
    const s = -d.z;
    this.shipMode = 'station';
    this.ship.hurry = 2.2;
    this.station.set(-10.2, 2.3, -(s + 2.5));
    this.openDoor(d);
    this.put(m, 5.6, -s, HP, 'act', 'stand');
    if (!m.tube) {
      m.tube = rocketLauncher();
      m.tube.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) o.castShadow = true;
      });
      this.scene.add(m.tube);
    }
    this.dropped = this.dropped.filter((q) => q.g !== m.tube);
    this.sends(m, [[3.4, s], [2.7, s - 1.5]], 4.8, 'duck', 0.15);
    m.then = () => this.does(m, 'rise', { aim: this.ship.pos.clone() }, 0.25);
    this.later(0.35, () => this.say('TOMMY', 'Heads down, Ravi! This one\'s mine!', 0.8));
    const fire = (): void => {
      if (!m.e.alive || m.mode === 'off' || m.mode === 'drop') {
        // (gone first: his finger goes, all the same)
        this.shipHit(V(2.8, 1.3, -s));
        return;
      }
      if (this.ps < s - 11.5 || m.act !== 'shoulder' || m.t < 0.45) {
        this.later(0.05, fire);
        return;
      }
      const g = m.tube!;
      const from = TUBE.mouth.clone().applyQuaternion(g.quaternion).add(g.position);
      const back = TUBE.back.clone().applyQuaternion(g.quaternion).add(g.position);
      const out = back.clone().sub(from).normalize();
      this.shipHit(from);
      m.o.k = 1;
      // Out of the back of it as much as the front
      this.trails.flare(back);
      this.trails.flare(from);
      this.flashPool.flash(back, 40);
      this.particles.sparks(back, out, 24);
      for (let i = 0; i < 7; i++) this.particles.dustPuff(back.clone().addScaledVector(out, i * 0.32), out.clone().add(V((R() - 0.5) * 0.4, (R() - 0.5) * 0.3, (R() - 0.5) * 0.4)), 1.1, 0);
      this.particles.dust(m.e.position.clone(), 1.6, 1);
      this.papers(back, 26, out.clone().multiplyScalar(8).setY(1.5));
      this.shake = Math.max(this.shake, 0.7);
      this.later(0.75, () => {
        if (m.mode !== 'act') return;
        this.does(m, 'cheer', {}, 0.35);
        this.say('TOMMY', 'Got him! Did you SEE—', 0.2);
      });
      this.later(2.1, () => {
        if (m.mode !== 'act') return;
        const r = sec(S.rotor);
        this.say('TOMMY', '…Oh.', 0.8);
        this.sends(m, [[2.7, r - 1.5], [6.6, r + 1.8], [8.3, r + 6], [8.3, r + 13], [3, r + 16], [2.2, r + 40]], 6.3, 'duck', 0.3);
      });
    };
    this.later(0.6, fire);
  }

  /** Out through the glass, and into its engine. */
  private shipHit(from: THREE.Vector3): void {
    const { audio } = this.ctx;
    audio.rocketLaunch(from.distanceTo(this.player.position));
    this.particles.smokeColumn(from, 0.4, 3);
    const to = this.ship.pos.clone().add(V(0.8, 0.9, 0.6));
    const dir = to.sub(from).normalize();
    this.rocketAt.push({
      to: this.ship.pos.clone(),
      fn: (at) => {
        this.particles.blast(at, V(0.4, 0.3, 0.6), 3.4, -40, 40);
        this.particles.sparks(at, V(1, 0.4, 0), 40, -60);
        this.flash(at, 0.55);
        audio.explosion(at.distanceTo(this.player.position));
        this.shake = 1;
        this.hurt = 1;
        this.ship.vel.add(V(-3, 2.5, -2));
        this.ship.wild = 0.2;
        this.later(0.4, () => this.forkRotor());
        for (let i = -3; i < 4; i++) this.breakPane(Math.floor(-at.z / 1.5) + i, V(1, 0, 0));
        this.papers(V(1, 1.6, at.z), 24, V(5, 1.5, 0));
        this.later(0.6, () => this.say('PILOT', 'WHO FIRED THAT?!', 0.8));
      }
    });
    this.rockets.fire(from, dir, RV);
  }

  // ---------------------------------------------------------------- 4. the end of it

  /** Down across the corridor in front of him, nose first. */
  private comesDown(): void {
    this.shipMode = 'dive';
    this.ship.revs = 26;
    this.diveFrom.copy(this.ship.pos);
    this.diveYaw = this.ship.yaw;
    this.diveT = 0;
    this.hold = CRASH - 14;
    this.say('RAVI', 'No. No no no—', 0.9);
  }

  private readonly diveFrom = V();
  private diveYaw = 0;

  private stepDive(dt: number): void {
    const was = this.diveT;
    this.diveT += dt;
    const t = this.diveT;
    const { audio } = this.ctx;
    const sh = this.ship;
    const IN = 1.15;
    const OUT = 2.2;
    if (t < IN) {
      const k = t / IN;
      const at = this.diveFrom.clone().lerp(V(-3.2, 1.5, -CRASH), k * k * 0.6 + k * 0.4);
      let turn = -HP - this.diveYaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      sh.hold(at, this.diveYaw + turn * smooth(k), -0.12 + 0.2 * k, Math.sin(t * 9) * 0.35 * (1 - k));
    } else {
      const k = clamp((t - IN) / (OUT - IN), 0, 1);
      const e = 1 - (1 - k) ** 2;
      sh.hold(V(THREE.MathUtils.lerp(-3.2, 5.9, e), THREE.MathUtils.lerp(1.5, 1.12, smooth(k * 2)) + Math.sin(k * 26) * 0.05 * (1 - k), -CRASH), -HP + Math.sin(k * 5) * 0.07 * (1 - k), -0.15 * smooth(k * 1.6), 0.1 * Math.sin(k * 9) * (1 - k));
    }
    if (was < IN && t >= IN) {
      // Through the glass
      const at = V(0.6, 1.4, -CRASH);
      this.boom(at, 5, V(1, 0.1, 0), { power: 14, frame: true, bias: V(8, 1, 0) });
      this.heave = 1.5;
      audio.carCrash(9, true);
      audio.glassShatter(5);
      this.shake = 1.4;
      for (let i = -3; i < 4; i++) this.breakPane(Math.floor(CRASH / 1.5) + i, V(1, 0, 0));
      for (const m of sh.shed()) {
        m.position.copy(sh.pos).add(V(0, 1.6, 0));
        m.rotation.y = R() * 6;
        this.scene.add(m);
        this.blades.push({ m, v: V((R() - 0.4) * 14, 3 + R() * 7, (R() - 0.5) * 18), w: V(R() * 6, 8 + R() * 14, R() * 6) });
      }
    }
    if (t > IN && t < OUT + 0.15) {
      const nose = sh.pos.x + 4.4;
      this.level.kit.blast(V(nose, 1.3, -CRASH), 2.1, 9, (p) => p.kind.o.fall !== 'floor', V(6, 1, 0));
      for (let i = 0; i < 3; i++) this.particles.sparks(V(sh.pos.x - 1 + R() * 4, 0.05, -CRASH + (R() - 0.5) * 2), V(-0.6, 0.6, (R() - 0.5) * 2), 7);
      if (R() < dt * 9) this.particles.dust(V(sh.pos.x + 2, 0.1, -CRASH), 1.3, 0.5);
      this.shake = Math.max(this.shake, 0.6);
    }
    if (was < OUT && t >= OUT) {
      this.shipMode = 'wreck';
      audio.carCrash(8, true);
      // The body's too low to get by; the tail's just high enough, on your knees
      this.addBlock({ box: new THREE.Box3(V(2.35, 0, -(CRASH + 1.2)), V(DEEP + 0.3, 3, -(CRASH - 1.2))) }, CRASH, true);
      this.addBlock({ box: new THREE.Box3(V(-0.4, 1.12, -(CRASH + 0.42)), V(2.4, 3.2, -(CRASH - 0.42))) }, CRASH);
      this.burn(V(4.6, 0.6, -(CRASH - 1.3)), 0.9, 30);
      this.burn(V(7, 1.4, -(CRASH + 1.1)), 1.2, 30);
      this.burn(V(3.4, 0.05, -(CRASH + 1.7)), 0.5, 30);
      // (what's burning beyond it shows how much room there is under it)
      this.burn(V(1.1, 0.05, -(CRASH + 3.4)), 0.45, 30);
      this.later(2.5, () => (this.hold = 1e9));
    }
  }

  /** Nearly there; and it goes up behind him. The rest of the way he's not on his feet. */
  private blownThrough(): void {
    const p = this.player;
    if (!p.alive || this.fallT >= 0) return;
    this.go('blown');
    p.cinematic = true;
    this.cinema(true);
    this.uzis.shown = false;
    this.running = true;
    this.hold = 1e9;
    this.doorNow.stairTo = 1;
    this.flash(V(3, 1.4, -(END - 5)), 1);
    this.boom(V(3.6, 1.2, -(END - 5.5)), 6, V(0, 0.2, -1), { power: 15, frame: true, bias: V(0, 1, -5), spare: true });
    this.ctx.audio.stairDoorBang();
    this.shake = 1.6;
    this.blownFrom.copy(p.position);
    this.blownYaw = p.yaw;
    this.later(0.35, () => this.ctx.audio.effortGrunt(1));
    this.later(1.15, () => {
      this.ctx.audio.bodyThud(0);
      this.shake = 1;
      this.particles.dust(V(1.9, 0, STAIR.foot + 0.6), 1.2, 1);
    });
    this.later(1.9, () => (this.doorNow.stairTo = 0));
    this.later(2.25, () => {
      this.ctx.audio.stairDoorBang();
      this.ctx.audio.stopTrackMusic(1.1);
      this.shake = 0.9;
    });
    // (flat on his back, getting his breath: he can be up those stairs in a second and a half)
    this.later(3.1, () => this.say('RAVI', 'I am never… taking the lift… again.', 1.3));
  }
  private readonly blownFrom = V();
  private blownYaw = 0;

  private stepBlown(dt: number): void {
    const p = this.player;
    const t = this.phaseT;
    // Off his feet, turning over on to his back as he goes; down on the foot of the stairs, looking back the way he came
    const k = clamp(t / 1.15, 0, 1);
    const to = V(1.9, 0, STAIR.foot + 0.75);
    p.position.lerpVectors(this.blownFrom, to, 1 - (1 - k) ** 1.5);
    const up = t < 1.15 ? Math.sin(k * Math.PI) * 0.5 : 0;
    const low = smooth(t / 0.9) * (1 - smooth((t - 3.5) / 1.1));
    const turn = smooth(t / 1.0) * (1 - smooth((t - 3.7) / 1.2));
    p.yaw = this.blownYaw * (1 - smooth(t)) + turn * Math.PI * 1.0;
    p.pitch = 0.1 * low + Math.sin(k * Math.PI) * 0.5;
    p.position.y = up;
    p.crouching = false;
    p.update(dt, this.near);
    p.camera.position.y = p.position.y + THREE.MathUtils.lerp(1.63, 0.42, low);
    p.camera.rotation.z = Math.sin(k * Math.PI) * 0.7 + low * 0.12;
    // (all of it gone, out there)
    if (t > 0.8) this.front = Math.max(this.front, END - 12 + (t - 0.8) * 9);
    if (t > 2.6 && this.level.kit.group.visible) {
      this.level.kit.group.visible = false;
      this.ship.visible = false;
      this.running = false;
      this.fires = [];
      for (const m of this.manOf.values()) this.away(m);
    }
    if (t > 5) {
      this.go('stairs');
      p.cinematic = false;
      p.position.y = 0;
      p.pitch = 0;
      this.cinema(false);
      this.uzis.shown = true;
    }
  }

  /** The door at the top: the last couple of steps to it in the dark, and the next thing's the roof. */
  private toTheRoof(): void {
    const p = this.player;
    this.go('top');
    p.cinematic = true;
    this.cinema(true);
    this.uzis.shown = false;
    this.blownFrom.copy(p.position);
    this.blownYaw = p.yaw;
    this.fade(1, 0.75);
    this.later(1, () => this.ctx.bus.emit(Events.Level18Roof));
  }

  private stepTop(dt: number): void {
    const p = this.player;
    const k = smooth(this.phaseT / 0.9);
    p.position.lerpVectors(this.blownFrom, V(1.85, STAIR.rise, TOP_DOOR_Z + 0.55), k);
    p.position.y = STAIR.rise;
    p.yaw = this.blownYaw + Math.atan2(Math.sin(-this.blownYaw), Math.cos(-this.blownYaw)) * k;
    p.pitch += (0 - p.pitch) * Math.min(1, dt * 6);
    p.update(dt, []);
  }

  // ================================================================ things going off

  /** Something going off: what it does to the place, and to whoever's in it. */
  private boom(at: THREE.Vector3, r: number, dir: THREE.Vector3, o: { power?: number; floor?: number; quiet?: boolean; frame?: boolean; bias?: THREE.Vector3; spare?: boolean; walls?: boolean; past?: number } = {}): void {
    const { audio } = this.ctx;
    const p = this.player;
    const kit = this.level.kit;
    const d = at.distanceTo(p.camera.position);
    if (dir.lengthSq() < 0.01) dir.set(0, 0.3, 1);
    if (!o.quiet) {
      this.particles.blast(at, dir.clone().normalize(), r * 0.72, 0, CEIL);
      this.flash(at, clamp(0.85 - d / 26, 0, 0.6));
      this.flashPool.flash(at.clone().setY(1.6), 46);
      audio.explosion(d);
    }
    this.particles.dust(at.clone().setY(0.05), r * 0.7, 1);
    this.particles.sparks(at, V(0, 0.6, 0), 16);
    // Black all round it, and what's over it down for a good way either side
    scorch(at.clone().setY(clamp(at.y, 0.2, 2.8)), r * 0.8);
    if (o.floor === undefined) for (let b = Math.floor((-at.z - r * 1.9) / BAY); b <= Math.floor((-at.z + r * 1.9) / BAY); b++) for (const q of this.bays[b] ?? []) {
      if (q.state !== STILL || q.kind.o.fall !== 'ceiling') continue;
      const far = Math.hypot(q.p.x - at.x, q.p.z - at.z);
      if (far > r * 0.9 && far < r * 1.9 && R() < 0.75 - 0.35 * (far / r)) kit.due(q, 0.08 + R() * 0.9);
    }
    // The dust and the grit of it, off along the corridor both ways
    if (d < 34) this.particles.dustPuff(at.clone().setY(0.7 + R() * 0.8), V(0, 0.02, -Math.sign(at.z - p.position.z) || 1), r * 0.34, 0);
    const keep = new Set(o.frame ? ['rails'] : ['fin', 'rails', 'strip']);
    kit.blast(at, r * 1.22, o.power ?? 9, (q) => {
      const f = q.kind.o.fall;
      if (f === 'glass' || keep.has(q.kind.name) || q.kind.name === 'jag') return false;
      // (tonnes of it: that stays where it's come down)
      if (HEAVY.test(q.kind.name)) return false;
      if ((o.walls === false && f === 'wall' && q.p.x > 3.5) || (o.past && f !== 'thing' && -q.p.z < o.past)) return false;
      if (f === 'floor') return o.floor !== undefined && Math.hypot(q.p.x - at.x, q.p.z - at.z) < o.floor;
      return true;
    }, o.bias ?? dir.clone().multiplyScalar(2.5));
    const i0 = Math.floor((-at.z - r * 1.5 - 1) / 1.5);
    const i1 = Math.floor((-at.z + r * 1.5 + 1) / 1.5);
    if (at.x < r + 3.5) for (let i = i0; i <= i1; i++) this.breakPane(i, V(-1, 0, 0));
    this.papers(at.clone().setY(1), Math.round(8 + r * 5), dir.clone().multiplyScalar(3).setY(2.5));
    this.paper.gust(at.clone().setY(0), r * 1.6, 5);
    for (let i = 0; i < 16; i++) this.embers.spawn(at.x + (R() - 0.5) * r, 0.3 + R() * 1.8, at.z + (R() - 0.5) * r, 1.6, 5);
    this.shake = Math.max(this.shake, clamp(1.5 - d / 18, 0.15, 1.3));
    CameraFX.jolt(clamp(1 - d / 24, 0, 0.9));
    // ---- Who's in it
    const torn: Enemy[] = [];
    let thrown = 0;
    for (const m of this.manOf.values()) {
      if (m.mode === 'off' || !m.e.alive) continue;
      if ((o.walls === false && m.e.position.x > WALL_X) || m.near) continue;
      const away = m.e.position.clone().sub(at).setY(0);
      const far = away.length();
      if (far > r * 1.6) continue;
      if (far < 0.1) away.set(R() - 0.5, 0, R() - 0.5);
      away.normalize();
      const f = 1 - far / (r * 1.6);
      const v = away.multiplyScalar(3 + f * 8).add(dir.clone().multiplyScalar(2)).add(V(0, 3.2 + f * 3, 0)).add(o.bias ?? V());
      // (one a frame: a whole squad of them at once is a frame you can feel)
      const n = thrown++;
      if (n) this.later(n * 0.018, () => this.fling(m, v, 3 + R() * 3));
      else this.fling(m, v, 3 + R() * 3);
      if (m.guard && far < r * 0.6 && !torn.length) torn.push(m.e);
    }
    // (the rooms behind the wall it didn't go through never felt it)
    if (torn.length) this.later(0.05 + thrown * 0.018, () => this.blowApart(at, r * 0.8, torn));
    if (!o.spare && p.alive && !p.cinematic && this.fallT < 0) {
      const pd = p.position.clone().add(V(0, 1, 0)).distanceTo(at);
      // (too near one's most of him gone)
      if (pd < r * 0.55) p.hit('AN EXPLOSION', at, 3);
      else if (pd < r * 0.9) p.hit('AN EXPLOSION', at, 2);
      else if (pd < r * 1.25) p.hit('AN EXPLOSION', at);
      if (pd < r * 1.9) {
        const push = p.position.clone().sub(at).setY(0).normalize().multiplyScalar(4.6 * (1 - pd / (r * 2)));
        // (never back the way it's all going)
        if (push.z > 0) push.z *= 0.15;
        p.boost.add(push);
      }
    }
  }

  /** A pipe let go: water, or steam, out of there for so long. */
  private leak(at: THREE.Vector3, dir: THREE.Vector3, t: number, steam = false): void {
    this.leaks.push({ at, dir: dir.clone().normalize(), t, steam });
  }

  private flash(at: THREE.Vector3, k: number): void {
    const c = this.player.camera;
    const to = at.clone().sub(c.position).normalize();
    const facing = to.dot(c.getWorldDirection(V()));
    this.flashK = Math.max(this.flashK, k * (0.45 + 0.55 * clamp(facing + 0.3, 0, 1)));
    this.flashV = Math.max(this.flashV, k * 1.4);
  }
  private flashK = 0;
  private flashV = 0;

  private papers(at: THREE.Vector3, n: number, v: THREE.Vector3): void {
    for (let i = 0; i < n; i++) this.paper.spawn(at.x + (R() - 0.5) * 2.4, at.y + (R() - 0.5) * 1.4, at.z + (R() - 0.5) * 2.4, v.x * (0.4 + R()) + (R() - 0.5) * 5, v.y * (0.4 + R()) + R() * 2, v.z * (0.4 + R()) + (R() - 0.5) * 5);
  }

  private sparksAt(at: THREE.Vector3, n: number): void {
    this.particles.sparks(at, V(0, -0.4, 0), n);
    this.particles.electricSparks(at, 8);
    this.flashPool.flash(at, 8);
  }

  private burn(at: THREE.Vector3, size: number, life: number): void {
    this.fires.push({ at, size, life, seed: R() * 40, age: 0 });
  }

  private stream(at: THREE.Vector3, t: number): void {
    this.streams.push({ at, t });
  }

  /** A pane goes, blown along `dir`. `still`: it went a while ago. */
  private breakPane(i: number, dir: THREE.Vector3, still = false): void {
    const L = this.level;
    const p = L.panes[i];
    if (!p || p.state !== STILL) return;
    L.kit.drop(p);
    this.unbit(p);
    const j = L.jags[i];
    if (j.state === STILL) {
      j.s.setScalar(1);
      L.kit.redraw(j);
    }
    if (still) return;
    const z = p.p.z;
    const near = Math.abs(z - this.player.position.z);
    if (near < 40) for (let k = 0; k < (near < 16 ? 22 : 9); k++) this.shards.spawn(0.02, 0.3 + R() * 2.4, z + (R() - 0.5) * 1.3, dir.x * (1.5 + R() * 5), (R() - 0.3) * 3, (R() - 0.5) * 3 + dir.z * 3, 0.5 + R() * 1.5);
    if (this.t - this.glassAt > 0.07 && near < 40) {
      this.glassAt = this.t;
      this.ctx.audio.glassShatter(near);
      this.particles.glassShards(V(0.05, 1.5, z), dir, 0);
    }
  }
  private glassAt = 0;

  /** What's over a lane, down on to it. */
  private dropLane(lane: Lane, s0: number, s1: number, spread = 0.35): void {
    const L = LANE[lane];
    for (let b = Math.floor(s0 / BAY); b <= Math.floor(s1 / BAY); b++) for (const p of this.bays[b] ?? []) {
      if (p.kind.o.fall !== 'ceiling' || p.state !== STILL) continue;
      const s = -p.p.z;
      if (s > s0 && s < s1 && p.p.x > L.x0 && p.p.x < L.x1) this.level.kit.due(p, R() * spread);
    }
    this.particles.dust(V(L.mid, 2.4, -(s0 + s1) / 2), 2, 0.9);
  }

  /** One of the things kept for it, down on to (x, s) after `wait` (from `fx` to the side, if it's been thrown there). */
  private fall(p: Part | undefined, x: number, s: number, wait: number, from: number, to: number, o: { rx?: number; ry?: number; rz?: number; v?: number; fx?: number; land?: () => void } = {}): void {
    if (!p) return;
    // (which edge of it hits first, and how far over it is when that does)
    const long = p.kind.half.x > p.kind.half.z * 2.2;
    const a = long ? (R() < 0.5 ? 0 : Math.PI) + (R() - 0.5) * 0.3 : R() * 6.283;
    const arm = Math.abs(Math.cos(a)) * p.kind.half.x + Math.abs(Math.sin(a)) * p.kind.half.z;
    this.falls.push({ p, x, z: -s, wait, vy: o.v ?? 3, from, to, r: new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ'), fx: o.fx ?? 0, fz: 0, land: o.land ?? null, lean: Math.min(0.5, (0.2 + R() * 0.16) / Math.max(0.55, arm) + 0.03), vl: 0, a, arm, down: false, hops: 0, off: 0.1 + R() * 0.22, spin: (R() - 0.5) * 0.5 });
  }

  private chunk(x: number, s: number, wait: number): void {
    const list = this.level.spare.chunk;
    const p = list[this.chunks++ % list.length];
    if (p.state !== GONE) return;
    this.stream(V(x, 3.2, -s), wait + 0.2);
    this.fall(p, x, s, wait, 3.9, 0, { ry: R() * 6, land: () => {
      const d = Math.hypot(this.player.position.x - x, this.ps - s);
      this.particles.dust(V(x, 0.05, -s), 1.6, 1);
      this.particles.concreteChips(V(x, 0.2, -s), V(0, 1, 0));
      this.ctx.audio.carCrash(d + 5, false);
      this.shake = Math.max(this.shake, 0.7 - d * 0.05);
      if (d < 0.95 && this.player.alive && this.fallT < 0) this.player.hit('THE CEILING', V(x, 3, -s));
      for (const m of this.manOf.values()) if (m.e.alive && m.mode !== 'off' && Math.hypot(m.e.position.x - x, m.e.position.z + s) < 0.9) this.fling(m, V(0, -2, 0), 0);
      this.addBlock({ box: new THREE.Box3(V(x - 0.5, 0, -s - 0.5), V(x + 0.5, 0.62, -s + 0.5)) }, s);
    } });
  }

  /** Lumps of it right across a lane. */
  private chunkRow(lane: Lane, s: number, wait: number): void {
    const L = LANE[lane];
    const n = lane === 'glass' ? 3 : 4;
    for (let i = 0; i < n; i++) this.chunk(THREE.MathUtils.lerp(L.x0 + 0.6, L.x1 - 0.6, i / (n - 1)), s + (R() - 0.5) * 0.7, wait + R() * 0.2);
  }

  private girder(x: number, s: number, to: number, ry: number, wait: number, land?: () => void, rz = 0): void {
    const list = this.level.spare.girder;
    const p = list[this.girders++ % list.length];
    this.fall(p, x, s, wait, 4.0, to, { ry, rz, land: () => {
      const d = Math.hypot(this.player.position.x - x, this.ps - s);
      this.ctx.audio.carCrash(d + 2, true);
      for (let i = -2; i < 3; i++) this.particles.sparks(V(x + i * 0.9, 0.2, -s), V(0, 1, 0), 5);
      this.particles.dust(V(x, 0.05, -s), 2.2, 1);
      this.shake = Math.max(this.shake, 1 - d * 0.05);
      if (Math.abs(this.ps - s) < 0.5 && (x < WALL_X) === (this.player.position.x < WALL_X) && this.player.alive) this.player.hit('THE ROOF', V(x, 3, -s), 2);
      land?.();
    } });
  }

  private stepFalls(dt: number): void {
    const kit = this.level.kit;
    const q = new THREE.Quaternion();
    for (let i = this.falls.length - 1; i >= 0; i--) {
      const f = this.falls[i];
      if ((f.wait -= dt) > 0) continue;
      const p = f.p;
      if (p.state === GONE) {
        kit.place(p, f.x + f.fx, f.from, f.z);
        f.fz = 0;
      }
      const over = q.setFromEuler(f.r);
      if (!f.down) {
        if (f.fx) {
          // Thrown across: up off the floor and over, and in against whatever stops it
          f.fz = Math.min(1, f.fz + dt / 0.46);
          const k = f.fz;
          p.p.x = f.x + f.fx * (1 - k) ** 1.5;
          p.p.y = f.to + Math.sin(k * Math.PI) * 0.3 + (f.from - f.to) * (1 - k);
          f.vy = 2;
          if (k >= 1) p.p.y = f.to - 1e-4;
        } else {
          f.vy += 22 * dt;
          p.p.y -= f.vy * dt;
        }
        if (f.fx ? f.fz >= 1 : p.p.y <= f.to + Math.sin(f.lean) * f.arm) {
          // One edge of it's down
          f.down = true;
          if (f.fx) f.off = 0;
          f.vl = f.vy / Math.max(0.6, f.arm) * 0.5;
          f.land?.();
          for (let j = 0; j < 3; j++) this.particles.dustPuff(V(f.x + Math.cos(f.a + (j - 1) * 1.3) * f.arm * 0.8, 0.08, f.z + Math.sin(f.a + (j - 1) * 1.3) * f.arm * 0.8), V(Math.cos(f.a + (j - 1) * 1.3), 0.25, Math.sin(f.a + (j - 1) * 1.3)), 0.6, 0);
          // (it goes when the floor under it does)
          const at = -f.z;
          let k = this.queued;
          while (k < this.queue.length && this.queue[k].at < at - 1.4) k++;
          this.queue.splice(k, 0, { p, at: at - 1.4 });
          this.bays[clamp(Math.floor(at / BAY), 0, BAYS - 1)].push(p);
        }
      } else {
        // And the rest of it after that, hard; up off that side a bit, and down; and it's lying there
        f.vl += (15 / Math.max(0.6, f.arm)) * dt;
        f.lean -= f.vl * dt;
        f.off *= Math.exp(-dt * 9);
        if (f.lean <= 0) {
          f.lean = 0;
          f.vl *= f.hops ? -0.22 : -0.3;
          if (!f.hops++) {
            this.shake = Math.max(this.shake, 0.4 - Math.hypot(this.player.position.x - f.x, this.player.position.z - f.z) * 0.03);
            this.particles.dust(V(f.x, 0.05, f.z), 0.9 + f.arm * 0.4, 0.8);
          }
          if (f.hops > 3 || Math.abs(f.vl) < 0.12) {
            f.vl = f.off = 0;
            this.falls.splice(i, 1);
          }
        }
        p.p.y = f.to + Math.sin(f.lean) * f.arm;
      }
      if (p.state !== STILL) {
        // (the floor's gone from under it before it had done)
        this.falls = this.falls.filter((g) => g !== f);
        continue;
      }
      if (!f.fx || f.down) {
        p.p.x = f.x + Math.cos(f.a) * f.off;
        p.p.z = f.z + Math.sin(f.a) * f.off;
      }
      p.q.copy(over).premultiply(_q.setFromAxisAngle(_v.set(0, 1, 0), f.spin * f.off * 4)).premultiply(_q.setFromAxisAngle(_v.set(-Math.sin(f.a), 0, Math.cos(f.a)), -f.lean));
      kit.redraw(p);
    }
  }

  private landed(p: Part, v: number): void {
    const d = Math.abs(p.p.z - this.player.position.z);
    if (d > 22) return;
    const big = p.kind.reach > 0.7;
    if (big && R() < 0.5) this.particles.dust(V(p.p.x, 0.04, p.p.z), 0.7, 0.5);
    if (this.t - this.thudAt > 0.09 && v > 3) {
      this.thudAt = this.t;
      this.ctx.audio.bodyThud(d + (big ? 2 : 8));
    }
    // On his head
    const pp = this.player.position;
    if (p.kind.o.fall === 'ceiling' && Math.hypot(p.p.x - pp.x, p.p.z - pp.z) < 0.7) CameraFX.jolt(0.5);
  }
  private thudAt = 0;

  /** When he's got as far as `s`. */
  private when(s: number, fn: () => void): void {
    if (this.ps >= s) {
      fn();
      return;
    }
    this.beats.push({ s, fn });
    this.beats.sort((a, b) => a.s - b.s);
  }

  // ================================================================ the floor

  private unblock(c: Collider): void {
    c.disabled = true;
    const b = this.bodyOf.get(c);
    if (b) {
      this.world.removeBody(b);
      this.bodyOf.delete(c);
    }
  }

  private still(half: THREE.Vector3, at: THREE.Vector3): CANNON.Body {
    const b = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z)) });
    b.position.set(at.x, at.y, at.z);
    this.world.addBody(b);
    return b;
  }

  /** The floor and the front of the building, for as far as anybody could be thrown from here: a slab to each side of a bay till some of it goes. */
  private stepBits(): void {
    const at = Math.floor(this.ps / BAY);
    const b0 = Math.max(this.gone, at - 4);
    const b1 = Math.min(BAYS - 1, at + 14);
    for (const b of [...this.bitBays]) if (b < b0 || b > b1) this.clearBay(b);
    for (let b = b0; b <= b1; b++) {
      if (this.bitBays.has(b)) continue;
      this.bitBays.add(b);
      const zc = -(b + 0.5) * BAY;
      this.decks.set(b * 4, this.still(V((WALL_X + 0.1) / 2, 0.15, BAY / 2), V((WALL_X - 0.1) / 2, -0.15, zc)));
      this.decks.set(b * 4 + 1, this.still(V((DEEP + 0.1 - WALL_X) / 2, 0.15, BAY / 2), V((DEEP + 0.1 + WALL_X) / 2, -0.15, zc)));
      if (innerAt(b)) this.decks.set(b * 4 + 2, this.still(V((WIDE - DEEP) / 2, 0.15, BAY / 2), V((WIDE + DEEP + 0.2) / 2, -0.15, zc)));
      for (let k = b - 1; k <= b + 1; k++) for (const p of this.level.floors[k] ?? []) if (p.state !== STILL && p.state !== DUE) this.split(b, zoneOf(p));
      // The panes, till they're broken; and the sill they stand on
      for (const i of [b * 2, b * 2 + 1]) {
        const p = this.level.panes[i];
        if (p && p.state === STILL) this.bits.set(p, this.still(V(0.09, 1.4, 0.75), V(-0.08, 1.52, p.p.z)));
      }
      this.decks.set(-1 - b, this.still(V(0.08, 0.06, BAY / 2), V(-0.02, 0.06, zc)));
    }
  }

  private clearBay(b: number): void {
    if (!this.bitBays.delete(b)) return;
    for (const k of [b * 4, b * 4 + 1, b * 4 + 2, -1 - b]) {
      const d = this.decks.get(k);
      if (d) this.world.removeBody(d);
      this.decks.delete(k);
    }
    for (const p of this.level.floors[b]) this.unbit(p);
    for (const i of [b * 2, b * 2 + 1]) if (this.level.panes[i]) this.unbit(this.level.panes[i]);
  }

  private unbit(p: Part): void {
    const b = this.bits.get(p);
    if (!b) return;
    this.world.removeBody(b);
    this.bits.delete(p);
  }

  /** Some of a bay's floor's gone: the lumps that are left of it, each by itself. */
  private split(b: number, lane: 0 | 1 | 2): void {
    const d = this.decks.get(b * 4 + lane);
    if (!d) return;
    this.world.removeBody(d);
    this.decks.delete(b * 4 + lane);
    for (const p of this.level.floors[b]) {
      if ((p.state !== STILL && p.state !== DUE) || zoneOf(p) !== lane) continue;
      const g = new THREE.Box3();
      for (const s of p.kind.surfaces) g.union(s.geo.boundingBox!);
      const c = g.getCenter(V());
      const h = g.getSize(V()).multiplyScalar(0.46);
      this.bits.set(p, this.still(V(h.x, 0.14, h.z), V(p.p.x + c.x, -0.14, p.p.z + c.z)));
    }
  }

  /** What there is to walk into, or be thrown into, about there. */
  private boxesAt(s: number): Collider[] {
    const b = clamp(Math.floor(s / BAY), 0, BAYS - 1);
    return (this.boxes[b] ??= [...(this.level.byBay[b - 1] ?? []), ...this.level.byBay[b], ...(this.level.byBay[b + 1] ?? [])]);
  }

  /** Whoever's lying round there: what they were on, or up against, has gone. */
  private stirNear(x: number, z: number, r: number): void {
    for (const m of this.manOf.values()) {
      if (m.mode !== 'dead' || !m.e.settled) continue;
      const c = m.e.corpseBase();
      if (Math.abs(c.x - x) < r && Math.abs(c.z - z) < r) m.e.wakeCorpse();
    }
  }

  /** Where the line from a to b goes into a box: how far along (nothing, if it doesn't). */
  private into(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, q: THREE.Box3): number | null {
    let t0 = 0;
    let t1 = 1;
    for (const k of ['x', 'y', 'z'] as const) {
      const d = b[k] - a[k];
      if (Math.abs(d) < 1e-6) {
        if (a[k] <= q.min[k] || a[k] >= q.max[k]) return null;
        continue;
      }
      const u = (q.min[k] - a[k]) / d;
      const v = (q.max[k] - a[k]) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
      if (t0 >= t1) return null;
    }
    return t0 > 0 ? t0 : null;
  }

  /** A body in the air: kept this side of whatever's solid, all of him, however hard he was thrown at it. */
  private keepOut(m: Man): void {
    const parts = m.e.ragdollParts();
    const torso = parts.get('torso');
    if (!torso) return;
    const T = torso.position;
    if (T.y < -0.5) return;
    const boxes = this.boxesAt(-T.z).filter((c) => !c.disabled && this.bodyOf.has(c));
    // His middle: from the last place it was clear
    for (const c of boxes) {
      const t = this.into(m.clear, T, c.box);
      if (t === null) continue;
      const L = Math.hypot(T.x - m.clear.x, T.y - m.clear.y, T.z - m.clear.z) || 1;
      const k = Math.max(0, t - 0.09 / L);
      const dx = (m.clear.x - T.x) * (1 - k);
      const dy = (m.clear.y - T.y) * (1 - k);
      const dz = (m.clear.z - T.z) * (1 - k);
      for (const b of parts.values()) {
        b.position.x += dx;
        b.position.y += dy;
        b.position.z += dz;
        b.velocity.x *= -0.12;
        b.velocity.z *= -0.12;
      }
    }
    if (!boxes.some((c) => c.box.containsPoint(_v.set(T.x, T.y, T.z)))) m.clear.set(T.x, T.y, T.z);
    // And the rest of him: the same side of it as his middle
    for (const b of parts.values()) {
      if (b === torso) continue;
      const p = b.position;
      for (const c of boxes) {
        const inside = c.box.containsPoint(_v.set(p.x, p.y, p.z));
        if (!inside && c.box.max.y - c.box.min.y < 2) continue;
        const t = this.into(T, p, c.box);
        if (t === null) continue;
        const k = Math.max(0, t - 0.05);
        p.x = T.x + (p.x - T.x) * k;
        p.y = T.y + (p.y - T.y) * k;
        p.z = T.z + (p.z - T.z) * k;
        b.velocity.scale(0.2, b.velocity);
      }
    }
  }

  /** Bays altogether gone: nothing solid left of them. */
  private dropBays(): void {
    const L = this.level;
    while (this.gone < BAYS && (this.gone + 1) * BAY + 0.8 < this.front) {
      const b = this.gone++;
      for (const c of L.byBay[b]) if (!c.disabled) this.unblock(c);
      this.clearBay(b);
      for (let i = L.shootables.length - 1; i >= 0; i--) if (L.shootables[i].userData.bay === b) L.shootables.splice(i, 1);
    }
  }

  private stepFront(dt: number): void {
    const kit = this.level.kit;
    const sag = kitLight.uSag.value;
    if (this.running) {
      // It goes down under its own weight, for a way ahead of where it's gone: more of it while he's stood watching
      sag.x = this.front;
      sag.y += ((this.back ? 6.5 : 5) - sag.y) * Math.min(1, dt * 2);
      sag.z += ((this.back ? 0.62 : 0.34) - sag.z) * Math.min(1, dt * 2.5);
    }
    if (this.running) {
      const gap = this.ps - this.front;
      // It's always coming; the further ahead he gets the faster, and it hangs back a little when it's on his heels
      let v = gap > 22 ? 9.6 : gap > 15 ? 7.2 : gap > 9 ? 5.9 : 5.0;
      // (what's left of a room he's in, coming down on him: it's right behind him all of a sudden)
      if (this.surge > 0) {
        if (gap > this.surge) v = 17;
        else {
          this.surge = 0;
          this.frontV = v = 5.0;
        }
      }
      if (this.phase === 'blown') v = 9;
      this.frontV += (v - this.frontV) * Math.min(1, dt * 2);
      if (this.back) {
        // (he's watching: a row at a time, all the way up to just behind him)
        const to = this.back.s - 4.6;
        this.front += dt * clamp((to - this.front) * 2.2, 0.4, 6.4);
        this.frontV = 2.4;
      } else if (this.chase !== null) this.front = Math.max(this.front, sec(S.inner) + routeU(this.chase) - 3.2);
      else if (this.front < Math.min(this.hold, END + 6)) this.front += this.frontV * dt;
      while (this.queued < this.queue.length && this.queue[this.queued].at <= this.front) {
        const p = this.queue[this.queued++].p;
        const floor = p.kind.o.fall === 'floor';
        if (p.kind.o.fall === 'frame') {
          this.frameGoes(p);
          continue;
        }
        // (while he's watching it: tipping, a row of them at a time, back into the hole)
        if (this.back && floor) kit.due(p, 0.16 + R() * 0.22, V((R() - 0.5) * 0.6, 0.5 - R() * 0.8, 1.2 + R() * 1.4), 0.1 + R() * 0.12);
        else kit.due(p, floor ? 0.35 + R() * 0.25 : R() * 0.35, null, floor ? 0.05 + R() * 0.08 : 0);
      }
      this.dropBays();
      // The dust off it, rolling up the corridor ahead of it
      this.dustAcc += dt * 9;
      while (this.dustAcc > 1) {
        this.dustAcc--;
        const x = this.chase !== null ? clamp(this.player.position.x + (R() - 0.5) * 9, 4.3, 21.8) : R() * 10;
        // (not in the way of what he's meant to be seeing)
        if (this.back) this.particles.dust(V(x, -1.2 - R(), -(this.front - 1.5)), 1.6 + R(), 0.7);
        else this.particles.dust(V(x, 0.05 + R() * 0.6, -(this.front + 0.4)), 1.5 + R(), 0.7);
      }
      if (R() < dt * 1.2) this.ctx.audio.towerCollapse(clamp(gap, 6, 40) + 14);
      if (R() < dt * 3) this.sparksAt(V(R() * 10, 2.6, -(this.front + 1)), 6);
    }
    // What had come to rest on what's gone
    const rest = kit.rested;
    for (let i = rest.length - 1; i >= 0; i--) {
      const p = rest[i];
      if (p.state !== REST) {
        rest[i] = rest[rest.length - 1];
        rest.pop();
      } else if (p.base?.disabled || (kit.middle(p, _v) && this.level.ground(_v.x, _v.z) < -50)) {
        p.base = null;
        kit.due(p, 0);
        rest[i] = rest[rest.length - 1];
        rest.pop();
      }
    }
  }
  private dustAcc = 0;
  private surge = 0;

  /** A column, a beam, a piece of the roof: the last of it there. */
  private frameGoes(p: Part): void {
    const { kit } = this.level;
    const n = p.kind.name;
    if (n === 'screed') {
      kit.drop(p);
      return;
    }
    const post = n.startsWith('column');
    kit.due(p, post ? 0.02 : R() * 0.2, post ? V((R() - 0.5) * 0.5, n === 'column1' ? -0.6 : 0.1, 0.7 + R() * 0.6) : V(0, -0.4 - R() * 0.8, 0.3 + R() * 0.5));
    if (Math.abs(-p.p.z - this.ps) > 26 || !this.running) return;
    const at = kit.middle(p);
    if (post) {
      if (n !== 'column0') return;
      // (out of the break, and off the top of it)
      this.particles.concreteChips(at.clone().setY(1.6), V(0, 0.4, 0.6));
      this.particles.dustPuff(at.clone().setY(1.6), V(0, 0.1, 0.5), 0.8, -60);
      this.particles.dustPuff(at.clone().setY(3.5), V(0, -0.6, 0.2), 0.9, -60);
      this.ctx.audio.wallCollapse();
    } else if (n.startsWith('slab') && R() < 0.4) this.particles.dustPuff(at, V(0, -0.8, 0.3), 1.3, -60);
  }

  /** The near end of the room he's in goes: down to so many metres behind him, and its ceiling after it. */
  private catchUp(gap: number): void {
    if (!this.running || !this.player.alive) return;
    this.surge = gap;
    this.frontV = 14;
    this.heave = Math.max(this.heave, 1);
    this.shake = Math.max(this.shake, 1);
    this.ctx.audio.towerCollapse(10);
    this.ctx.audio.wallCollapse();
    this.dropLane(this.lane, this.ps - 9, this.ps - 1.5, 0.5);
    for (let i = 0; i < 3; i++) this.stream(V(this.player.position.x - 1.5 + i * 1.5, 3.2, this.player.position.z - 1 - i), 0.9);
    for (let i = 0; i < 4; i++) this.particles.dustPuff(V(5 + R() * 4, 0.6 + R(), this.player.position.z + 4), V(0, 0, -1), 1.2, 0);
  }

  /** Nothing under him. */
  private goesDown(): void {
    const p = this.player;
    this.fallT = 0;
    p.cinematic = true;
    this.cinema(true);
    this.uzis.shown = false;
    this.fallSpin.set((R() - 0.5) * 1.6, (R() - 0.5) * 2, (R() < 0.5 ? -1 : 1) * (0.8 + R()));
    this.ctx.audio.fallScream().set(0);
    this.air?.set(1);
    this.air?.setRush(1);
    this.panic.push = 0.9;
    this.panic.fear = 1.6;
    this.panic.wave = 1;
    this.panic.active = true;
    this.later(1.45, () => this.fade(1, 0.6));
    this.later(2.3, () => p.kill('THE DROP'));
  }

  private stepDrop(dt: number): void {
    const p = this.player;
    this.fallT += dt;
    const t = this.fallT;
    p.position.y -= Math.min(30, 5 + t * 15) * dt;
    p.position.z += 1.2 * dt;
    // Back over on to his back: the floor he was on, going away
    p.pitch += (1.15 - p.pitch) * Math.min(1, dt * 1.9);
    p.yaw += this.fallSpin.y * dt * 0.5;
    p.update(dt, []);
    p.camera.rotation.z = this.fallSpin.z * smooth(t / 1.5) * 0.9;
    p.camera.updateMatrixWorld(true);
    this.panic.update(dt);
  }

  // ================================================================ the helicopter

  private stepShip(dt: number): void {
    const sh = this.ship;
    if (this.shipMode === 'off') return;
    const p = this.player;
    const ps = this.ps;
    const eye = p.eyePosition();
    if (this.shipMode === 'rise') {
      sh.want.set(-11.5, 2.5, -(ps + 15));
      sh.face.copy(eye);
      if (!this.run) sh.aim.copy(eye);
      if (sh.pos.y > 0) sh.hurry = 1;
    } else if (this.shipMode === 'pace') {
      sh.want.set(-10.6 + Math.sin(this.t * 0.6) * 0.8, 2.3 + Math.sin(this.t * 0.9) * 0.8, -(ps + 18));
      sh.face.copy(eye).add(V(0, 0, -4));
      sh.hurry = Math.max(1.6, sh.hurry - dt * 0.4);
      sh.aim.copy(eye);
    } else if (this.shipMode === 'behind') {
      sh.want.set(-9.4, 3.2, -((this.back?.s ?? ps) - 12.5));
      sh.face.set(3, 0.5, sh.want.z + 5);
      sh.aim.set(3, 0.5, sh.want.z + 5);
    } else if (this.shipMode === 'station') {
      sh.want.copy(this.station);
      sh.face.set(3, 1, this.station.z + 2);
      if (!this.run) sh.aim.set(2, 1, this.station.z);
    } else if (this.shipMode === 'rotor') this.stepRotor(dt);
    else if (this.shipMode === 'off2') {
      sh.want.set(-19, 6.5, -(ps + 15));
      sh.face.set(sh.pos.x + Math.sin(this.t * 3) * 6, 0, sh.pos.z - 6);
      sh.hurry = 1.4;
      sh.wild = 0.4;
      sh.revs = Math.min(31, sh.revs + dt * 14);
    } else if (this.shipMode === 'dive') this.stepDive(dt);
    // (nose round to whatever it's just let go at)
    if (this.t < this.faceT && !this.run) sh.face.copy(this.faceTo);
    // ---- The gun
    const g = this.run;
    if (g) {
      sh.aim.set(g.x, g.y, -g.s);
      if (sh.blazing) {
        const d = Math.sign(g.to - g.s);
        g.s += d * g.v * dt;
        this.fireGun(dt, g);
        if ((g.to - g.s) * d <= 0) {
          this.run = null;
          g.done?.();
        }
      }
    }
    sh.update(dt);
    // ---- What's wrong with it
    if (this.hurt > 0) {
      const at = sh.hurt();
      this.particles.smokeColumn(at, 1.1, 2.2);
    }
    const d = sh.pos.distanceTo(p.camera.position);
    this.heli?.setDistance(this.shipMode === 'wreck' ? 400 : this.phase === 'stairs' || this.phase === 'top' ? 400 : d * 1.6);
    // The wind off its blades, in through whatever glass there isn't
    const wash = clamp(1.2 - Math.abs(sh.pos.y - 2.4) / 16, 0, 1) * (this.shipMode === 'wreck' ? 0 : 1);
    this.wash += (wash - this.wash) * Math.min(1, dt);
    if (this.level.panes[Math.floor(-sh.pos.z / 1.5)]?.state === GONE && R() < dt * 5 * wash) this.paper.gust(V(1.5, 0, sh.pos.z + (R() - 0.5) * 8), 4, 2.4);
  }
  private wash = 0;

  /**
   * Round to face him, over on its nose, and in sideways through the glass,
   * blades first: they go into the building the way a saw does, and wherever
   * they've been there's a slot through all of it (walls, ceiling, roof, the
   * floor), the edges of it white hot; and then it's dragging itself back
   * along the corridor towards him, and the slot with it, till he's gone
   * round by the desks.
   */
  private stepRotor(dt: number): void {
    const sh = this.ship;
    const s0 = sec(S.rotor);
    this.rotorT += dt;
    const t = this.rotorT;
    const k = smooth(t / 0.8);
    const slide = smooth((t - 0.62) / 0.8);
    const IN = 1.42;
    const c = Math.max(0, t - IN);
    const on = Math.min(1.7, c * 0.6);
    const Z = -(s0 + 10.8);
    const lerp = THREE.MathUtils.lerp;
    const hub = V(
      lerp(lerp(this.rotorFrom.x, -9.6, k), -2.0, slide) + Math.sin(t * 6.1) * 0.1 * slide,
      lerp(this.rotorFrom.y, 1.55, k) + Math.sin(t * 9.3) * 0.03 * k,
      lerp(this.rotorFrom.z, Z, k) + on + Math.sin(t * 4.7) * 0.05 * slide
    );
    let turn = Math.PI - this.rotorYaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const yaw = this.rotorYaw + turn * k + Math.sin(t * 3.7) * 0.02 * k;
    const pitch = -0.5 * k + Math.sin(t * 7.7) * 0.008 * k;
    const roll = Math.sin(t * 5.1) * 0.012 * k;
    // (put by its hub: that's what has to be in the right place)
    sh.hold(hub, yaw, pitch, roll);
    const at = V();
    const up = V();
    sh.hub(at, up);
    sh.hold(hub.clone().multiplyScalar(2).sub(at), yaw, pitch, roll);
    sh.hub(at, up);
    sh.revs = lerp(31, 10.5, k);
    sh.bite = clamp((at.x + 7.5) / 3.5, 0, 1);
    // What they've been through: from where they came in to where they are
    if (at.x + 6.3 > -0.3) {
      const u = V(0, Math.cos(0.5), Math.sin(0.5));
      kitLight.uCut.value.set(Math.min(-2.0, Math.max(at.x, kitLight.uCut.value.w ? kitLight.uCut.value.x : -99)), 1.55, Z, 6.35);
      kitLight.uCutUp.value.copy(u);
      kitLight.uCutIn.value.set(-0.11, 0.11 + on * u.z, 1);
    }
    this.blades_(dt, at, up);
    if (this.ps > s0 + 10.4 || t > 9 || !this.player.alive) {
      // Something gives: off it, and away round
      this.shipMode = 'off2';
      sh.free(V(-10, 3.5, -3));
      sh.bite = 0;
      this.particles.blast(sh.hurt(), V(-0.4, 0.5, 0), 2.6, -40, 40);
      this.ctx.audio.carCrash(9, true);
      this.shake = 1.1;
    }
  }

  /** Its blades, through whatever they're in: turning about `mast`, `up` the way they face. */
  private blades_(dt: number, mast: THREE.Vector3, up: THREE.Vector3): void {
    const kit = this.level.kit;
    const r = 6.35;
    const s = -mast.z;
    // How high they are over (x, z); and whether they get that far
    const high = (x: number, z: number): number => mast.y - ((x - mast.x) * up.x + (z - mast.z) * up.z) / up.y;
    const cut = (x: number, z: number, lo: number, hi: number, less = 0): boolean => {
      const y = high(x, z);
      return y > lo && y < hi && (x - mast.x) ** 2 + (z - mast.z) ** 2 + (y - mast.y) ** 2 < (r - less) ** 2;
    };
    let bit = 0;
    for (let b = Math.floor((s - r) / BAY); b <= Math.floor((s + r) / BAY); b++) for (const p of this.bays[b] ?? []) {
      const f = p.kind.o.fall;
      if (p.state !== STILL || p.kind.name === 'rails' || f === 'stays') continue;
      if (f === 'floor') {
        // (what of the floor they've gone through goes a moment after)
        if (p.p.x < WALL_X + 0.3 && cut(p.p.x, p.p.z, -0.3, 0.25)) {
          kit.due(p, 0.45 + R() * 0.8, null, 0.06);
          bit++;
        }
        continue;
      }
      const c = kit.middle(p);
      const h = f === 'wall' ? 1.45 : f === 'glass' ? 1.3 : 0.4;
      if (!cut(c.x, c.z, c.y - h, c.y + h)) continue;
      bit++;
      if (f === 'glass' && this.level.panes.includes(p)) {
        this.breakPane(this.level.panes.indexOf(p), V(1, 0, 0));
        continue;
      }
      const dx = c.x - mast.x;
      const dz = c.z - mast.z;
      const d = Math.hypot(dx, dz) || 1;
      // Cut through where it stands, first; and then what's left of it lets go (the odd one's caught by a blade, and flung)
      if (R() < 0.14 || f === 'thing') kit.throw(p, V((dz / d) * 13 + 2, 2 + R() * 4, (-dx / d) * 13 + (R() - 0.3) * 8), 9);
      else kit.due(p, (f === 'wall' ? 1.0 : 0.6) + R() * 1.5, V(1 + R() * 2, 0.5, 1 + R() * 3), 0.05);
      if (bit < 8) this.particles.sparks(c, V(dz / d, 0.3, -dx / d), 6);
    }
    if (mast.x + r < 0.2) return;
    // Where they're biting: along the floor at the near side of it, into the ceiling at the far, and through the frame
    const along = (y: number, x: number): number => mast.z + ((mast.y - y) * up.y - (x - mast.x) * up.x) / (up.z || 1e-3);
    for (const y of [0.03, 3.05]) for (let i = 0; i < 4; i++) {
      const x = 0.1 + R() * 3.8;
      const z = along(y, x);
      if ((x - mast.x) ** 2 + (z - mast.z) ** 2 > r * r || R() > dt * 34) continue;
      this.particles.sparks(V(x, y, z), V(0.8, y < 1 ? 0.55 : -0.3, 0.7), 7);
      if (y < 1 && R() < 0.25) this.particles.dustPuff(V(x, 0.1, z), V(0.4, 0.15, 1), 0.9, 0);
      if (y > 1 && R() < 0.3) this.particles.dustPuff(V(x, 2.9, z), V(0.3, -0.5, 0.8), 0.8, 0);
      if (R() < 0.12) this.particles.concreteChips(V(x, y + (y < 1 ? 0.1 : -0.1), z), V(0.5, y < 1 ? 1 : -1, 0.8));
    }
    // The light off it, all over the walls, on and off with every blade
    this.flickT -= dt;
    if (this.flickT <= 0) {
      this.flickT = 0.06;
      const y = R() < 0.6 ? 0.5 : 2.4;
      this.flashPool.flash(V(0.8 + R() * 2.6, y, along(y, 2) + 0.5), 16 + R() * 22);
    }
    // And where they come through the corridor's wall: a line of it, floor to ceiling, thrown back at him
    for (let i = 0; i < 2; i++) if (R() < dt * 26) {
      const y = 0.3 + R() * 2.5;
      const z = along(y, 3.95);
      if ((3.95 - mast.x) ** 2 + (z - mast.z) ** 2 + (y - mast.y) ** 2 > r * r) continue;
      this.particles.sparks(V(3.9, y, z), V(-0.5, 0.35, 0.9), 11);
      if (R() < 0.3) this.particles.dustPuff(V(3.8, y, z), V(-0.4, 0.1, 1), 0.7, 0);
    }
    // (and through the edge of the building, on their way in)
    for (let i = 0; i < 2; i++) if (R() < dt * 26) {
      const y = 0.1 + R() * 3;
      const z = along(y, 0.05);
      if ((0.05 - mast.x) ** 2 + (z - mast.z) ** 2 + (y - mast.y) ** 2 < r * r) this.particles.sparks(V(0.08, y, z), V(0.7, 0.3, 0.8), 8);
    }
    if (R() < dt * 16) this.papers(V(2, 1.2, mast.z + 3), 3, V(2, 2, 7));
    this.paper.gust(V(2, 0, mast.z + 3), 6, dt * 60);
    if (R() < dt * 5) this.sparksAt(V(R() * 4, 2.8, mast.z + 2 - R() * 5), 10);
    this.shake = Math.max(this.shake, clamp(1 - Math.abs(this.ps - s) / 26, 0.3, 0.9));
    if (bit && this.t - this.biteAt > 0.2) {
      this.biteAt = this.t;
      this.ctx.audio.carCrash(Math.max(5, s - this.ps), false);
      this.flashPool.flash(V(1, 1.6, mast.z + 2), 18);
    }
    const p = this.player;
    this.cutT -= dt;
    if (p.alive && this.fallT < 0 && !p.cinematic && this.cutT <= 0 && cut(p.position.x, p.position.z, p.position.y - 0.05, p.position.y + p.eyeHeight + 0.12, 0.2)) {
      // The tip of one: off his feet and back the way he came, if that's all he had coming
      this.cutT = 0.5;
      this.spatter(p.eyePosition(), V(1, 0.3, 0), true);
      p.hit('THE ROTOR', mast, 3);
      p.boost.x += 3;
      p.boost.z += p.position.z > mast.z ? 8 : -8;
      CameraFX.jolt(1);
    }
    for (const m of this.manOf.values()) if (m.e.alive && m.mode !== 'off' && m.mode !== 'drop' && cut(m.e.position.x, m.e.position.z, 0, m.mode === 'act' && LOW.has(m.act) ? 0.8 : 1.7)) {
      const at = m.e.position.clone().setY(1.2);
      this.particles.bloodMist(at, V(0.7, 0.2, 0.7), true, 0);
      this.fling(m, V(6, 3, 5), 7);
      this.blowApart(at, 1.2, [m.e]);
    }
  }
  private rotorYaw = 0;
  private flickT = 0;
  private biteAt = 0;
  private cutT = 0;

  /** Its gun, along the run it's on: every round of it. */
  private fireGun(dt: number, g: Run): void {
    const p = this.player;
    const { audio } = this.ctx;
    const from = this.ship.muzzle();
    this.roundAcc += dt * (g.heavy || g.through ? 46 : 28);
    let last: THREE.Vector3 | null = null;
    let first = true;
    while (this.roundAcc >= 1) {
      this.roundAcc--;
      const to = V(g.x + (R() - 0.5) * 2.2, Math.max(0.03, g.y + (R() - 0.5) * (g.heavy ? 1.5 : 1.1)), -g.s + (R() - 0.5) * 1.3);
      if (g.through) to.x = WALL_X;
      // Through the glass on its way, if there's any left there; on into what's behind
      const dir = to.clone().sub(from).normalize();
      const u = -from.x / Math.max(0.05, to.x - from.x);
      const zAt = THREE.MathUtils.lerp(from.z, to.z, u);
      this.breakPane(Math.floor(-zAt / 1.5), dir);
      const wall = Math.floor(g.s / BAY);
      const mid = SECTIONS.find((q) => wall >= q.at && wall < q.at + q.n);
      const deep = !g.through && mid && this.wallAt(mid, wall);
      const far = deep ? WALL_X - 0.12 : DEEP - 0.1;
      const k = (far - from.x) / Math.max(0.05, dir.x);
      const end = from.clone().addScaledVector(dir, k);
      if (end.y < 0.02) end.copy(from).addScaledVector(dir, -from.y / Math.min(-0.01, dir.y));
      this.particles.tracer(from, end, 0xffb050, g.heavy ? 4.2 : 3.4);
      const up = end.y < 0.1;
      this.particles.bulletDust(end, up ? V(0, 1, 0) : V(-1, 0, 0), up ? 0x9a9284 : 0xc8b498);
      if (R() < 0.5) this.particles.sparks(end, up ? V(0, 1, 0.3) : V(-1, 0.2, 0.2), 6);
      if (R() < 0.35) this.particles.dustPuff(end.clone().add(V(up ? 0 : -0.2, up ? 0.1 : 0, 0)), up ? V(0, 1, 0.3) : V(-1, 0.1, 0.4), 0.8, 0);
      if (R() < 0.12) this.particles.concreteChips(end, up ? V(0, 1, 0) : V(-1, 0.3, 0));
      if (g.through) {
        // Out of the wall into the room: a hole with the morning in it, and what was in the way
        const hole = to.clone().setX(WALL_X + 0.075);
        const part = this.wallPart(hole.z);
        if (part && part.state === STILL && hole.y > 0.15 && !(part.kind.name === 'gate' && Math.abs(part.p.z - hole.z) < 0.86)) {
          this.bullets.through(hole, part, dir);
          this.particles.bulletDust(hole, V(1, 0, 0), 0xd8d0c0);
          this.particles.dustPuff(hole, V(1, 0.05, (R() - 0.5) * 0.4), 0.5, 0);
          if (R() < 0.5) this.particles.sparks(hole, V(1, 0.2, 0), 5);
        }
        if (!up && end.x > DEEP - 0.3) {
          const at = end.clone().setX(DEEP - 0.125);
          const back = (this.bays[clamp(Math.floor(-at.z / BAY), 0, BAYS - 1)] ?? []).find((q) => q.kind.o.fall === 'wall' && q.state === STILL && Math.abs(q.p.x - DEEP) < 0.3 && Math.abs(q.p.z - at.z) < 0.76);
          if (back) this.bullets.into(at, back);
        }
        if (R() < 0.3) this.papers(end, 2, V(-2, 1.5, 0));
      }
      if (R() < (g.through ? 0.16 : 0.3)) this.level.kit.blast(end, 0.95, 5.5, (q) => q.kind.o.fall === 'thing' || (!g.through && !g.heavy && q.kind.o.fall === 'wall' && !['fin', 'rails', 'jag'].includes(q.kind.name) && R() < 0.4), V(3, 1, 0));
      last = end;
      if (!first) continue;
      first = false;
      for (const m of this.manOf.values()) {
        if (!m.e.alive || m.mode === 'off' || m.mode === 'drop' || m.by || (!m.guard && m.mode === 'act' && LOW.has(m.act))) continue;
        const x = m.e.position.x;
        if (Math.abs(-m.e.position.z - g.s) > 0.75 || (g.through ? x < WALL_X + 0.2 : Math.abs(x - g.x) > 2.3 || (x > WALL_X && deep))) continue;
        const hit = m.e.position.clone().add(V(0, 1.25, 0));
        // (what's come through a wall takes a man off his feet, and not to pieces)
        if (g.through && !m.guard) {
          this.wound(m, V(dir.x, 0, dir.z).normalize());
          continue;
        }
        this.spatter(hit, dir, true);
        this.fling(m, dir.clone().multiplyScalar(5).add(V(0, 1.5, 0)), 1);
      }
    }
    if (last) {
      this.shotSoundT -= dt * 60;
      if (this.t - this.gunAt > 0.055) {
        this.gunAt = this.t;
        audio.turretShot(from.distanceTo(p.position) * 0.6);
      }
      this.flashPool.flash(from.clone().add(V(1, 0, 0)), 14);
      // (and where it's landing, lit up by it)
      this.flashPool.flash(g.through ? V(WALL_X + 0.6, g.y, -g.s) : last.clone().add(V(-0.7, 0.4, 0)), 15);
      this.shake = Math.max(this.shake, clamp(0.5 - Math.abs(this.ps - g.s) * 0.03, 0, 0.5));
    }
    // Him: in the way of it, and not down
    this.hitT -= dt;
    const inWay = g.through ? p.position.x > WALL_X && Math.abs(this.ps - g.s) < 0.7 : Math.abs(this.ps - g.s) < 0.95 && Math.abs(p.position.x - g.x) < 2.2 && p.position.x < WALL_X + 0.1;
    if (p.alive && !p.cinematic && this.fallT < 0 && this.hitT <= 0 && inWay && !(p.crouching && g.y > 1.2)) {
      this.hitT = 0.9;
      p.hit('THE GUNSHIP', from, 1.5);
      CameraFX.jolt(0.8);
    }
  }
  private gunAt = 0;

  /** Whether the corridor's own wall runs along there. */
  private wallAt(s: Section, b: number): boolean {
    if (s.type === 'hall' || s.type === 'end' || s.type === 'guns' || s.type === 'inner') return true;
    if (s.type !== 'fork') return false;
    const i = b - s.at;
    return i !== 0 && i !== 4 && i !== s.n - 1;
  }

  private fireRocket(to: THREE.Vector3, fn: (at: THREE.Vector3, dir: THREE.Vector3) => void, side: number): void {
    const sh = this.ship;
    // It turns its nose to what it's firing at, and holds it there
    this.faceTo.copy(to);
    this.faceT = this.t + 0.9;
    const from = sh.pod(1);
    const other = sh.pod(-1);
    if (other.x > from.x) from.copy(other);
    from.y += side * 0.1;
    const dir = to.clone().sub(from).normalize();
    this.ctx.audio.rocketLaunch(from.distanceTo(this.player.position));
    // Out of the pod under its wing: the flare of it, the blast of it back past the tail, and it's knocked back
    this.trails.flare(from);
    this.flashPool.flash(from, 40);
    this.particles.sparks(from, dir, 14, -60);
    for (let i = 0; i < 6; i++) this.particles.dustPuff(from.clone().addScaledVector(dir, -0.6 - i * 0.55), dir.clone().negate().add(V((R() - 0.5) * 0.4, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4)), 1.0, -60);
    sh.vel.addScaledVector(dir, -2.4);
    this.rocketAt.push({ to, fn });
    this.rockets.fire(from, dir, RV);
    // The glass, on its way in
    const u = -from.x / Math.max(0.05, dir.x);
    if (u > 0) this.later(u / RV, () => this.breakPane(Math.floor(-(from.z + dir.z * u) / 1.5), V(1, 0, 0)));
  }

  private rocketHit(a: THREE.Vector3, b: THREE.Vector3): { t: number; direct: boolean } | null {
    let best: { t: number; direct: boolean } | null = null;
    const ab = b.clone().sub(a);
    const l2 = Math.max(1e-6, ab.lengthSq());
    for (const r of this.rocketAt) {
      const t = r.to.clone().sub(a).dot(ab) / l2;
      if (t < 0 || t > 1) continue;
      if (a.clone().addScaledVector(ab, t).distanceTo(r.to) < 1.6 && (!best || t < best.t)) best = { t, direct: false };
    }
    if (best) {
      // (the one that's got there is the first in the list: that's the one that goes off)
      const at = a.clone().addScaledVector(ab, best.t);
      this.rocketAt.sort((p, q) => p.to.distanceTo(at) - q.to.distanceTo(at));
    }
    return best;
  }

  // ================================================================ everybody

  private take(guard: boolean, name = ''): Man | null {
    const list = guard ? this.guards : this.staff;
    const free = (m: Man): boolean => m.mode === 'off' && m.e.alive;
    const named = name && list.find((m) => free(m) && m.name === name);
    if (named) return named;
    const any = list.find((m) => free(m) && !['RAJ', 'NIKHIL', 'TOMMY'].includes(m.name)) ?? list.find(free);
    if (any || guard) return any ?? null;
    // None left over: whoever he's furthest past
    const past = list.filter((m) => m.e.alive && m.mode !== 'drop' && !m.by && !m.hauls && -m.e.position.z < this.ps - 9).sort((a, b) => b.e.position.z - a.e.position.z)[0];
    if (past) this.away(past);
    return past ?? null;
  }

  private put(m: Man, x: number, z: number, yaw: number, mode: Mode, doing: ActName = 'stand', o: ActOpts = {}): Man {
    const e = m.e;
    e.position.set(x, 0, z);
    e.yaw = yaw;
    e.root.rotation.set(0, yaw, 0);
    e.root.visible = true;
    e.pose = null;
    m.yaw = yaw;
    m.mode = mode;
    m.t = 0;
    m.path = [];
    m.v = 0;
    m.trip = 0;
    e.setWalk(0);
    e.setRun(false);
    if (!m.guard) {
      m.act = doing;
      m.next = 'duck';
      m.o = o;
      m.last = null;
      m.from = null;
      m.now = { L: null, R: null, gun: null };
      m.k = 1;
      m.eyes = null;
      m.eyesK = 0;
      m.hauls = m.by = m.tends = null;
      m.near = m.then = null;
      m.hurt = false;
      m.slide.set(0, 0, 0);
      m.actor = new BodyActor(e);
      this.takesBack(m);
      if (!EASY.has(doing)) e.setScared();
    }
    return m;
  }

  /** His own rifle in his hands again, wherever it had got to. */
  private takesBack(m: Man): void {
    this.dropped = this.dropped.filter((d) => d.g !== m.gun);
    m.armed = !m.guard;
  }

  private away(m: Man): void {
    m.mode = 'off';
    m.stuck = 0;
    m.e.root.visible = false;
    m.e.position.set(0, -80, 0);
    if (m.armed && m.gun) m.gun.visible = false;
    if (m.tube) m.tube.visible = false;
    for (const p of Object.values(m.prop)) if (!this.dropped.some((d) => d.g === p)) p.visible = false;
    delete m.e.armGoal.L;
    delete m.e.armGoal.R;
    m.e.speaking = false;
    if (!m.e.alive) m.e.removeCorpse();
  }

  // ---------------------------------------------------------------- the crew: always in the middle of something

  /** On to something else: he gets from what he was doing to that in `len` seconds. */
  private does(m: Man, name: ActName, o: ActOpts = {}, len = 0.4): void {
    if (m.mode === 'off' || m.mode === 'dead' || m.mode === 'drop') return;
    // (up off whatever he was sat on, and clear of it)
    if (m.mode === 'act' && SAT.has(m.act) && !SAT.has(name)) m.slide.set(-Math.sin(m.yaw), 0, -Math.cos(m.yaw)).multiplyScalar(m.act === 'floor' || m.act === 'doze' ? 0.3 : 0.52);
    m.mode = 'act';
    m.act = name;
    m.o = o;
    m.t = 0;
    m.len = len;
    m.path = [];
  }

  /** And off somewhere: `path` (x, s), and what he does when he's there. */
  private sends(m: Man, path: [number, number][], speed: number, next: ActName = 'duck', len = 0.35): void {
    if (m.mode === 'off' || m.mode === 'dead' || m.mode === 'drop' || m.by || (m.hurt && !m.hauls)) return;
    if (m.mode === 'act' && SAT.has(m.act)) m.slide.set(-Math.sin(m.yaw), 0, -Math.cos(m.yaw)).multiplyScalar(0.5);
    m.mode = 'run';
    m.act = speed < 2.4 ? 'stride' : 'sprint';
    m.next = next;
    m.o = {};
    m.t = 0;
    m.len = len;
    m.speed = speed;
    m.path = path.map(([x, s]) => V(x, 0, -s));
    m.then = null;
    m.eyes = null;
    if (speed > 2.4) m.e.setScared();
  }

  /** Let go of: down on to the floor, or after him. */
  private letGo(g: THREE.Object3D, v: THREE.Vector3): void {
    if (this.dropped.some((d) => d.g === g)) return;
    this.dropped.push({ g, v, w: V((R() - 0.5) * 7, (R() - 0.5) * 7, (R() - 0.5) * 7), still: false });
  }

  private stepDropped(dt: number): void {
    const q = new THREE.Quaternion();
    for (let i = this.dropped.length - 1; i >= 0; i--) {
      const d = this.dropped[i];
      const p = d.g.position;
      const floor = this.level.ground(p.x, p.z);
      if (d.still) {
        if (floor > -1) continue;
        d.still = false;
      }
      d.v.y -= 13 * dt;
      p.addScaledVector(d.v, dt);
      const w = d.w.length();
      if (w > 0.01) d.g.quaternion.premultiply(q.setFromAxisAngle(_v.copy(d.w).divideScalar(w), w * dt));
      if (p.y < 0.05 && d.v.y < 0 && floor > -1 && p.y > -0.5) {
        p.y = 0.05;
        if (d.v.y < -2) {
          d.v.set(d.v.x * 0.45, -d.v.y * 0.25, d.v.z * 0.45);
          d.w.multiplyScalar(0.45);
        } else {
          // On its side
          d.still = true;
          const f = V(0, 0, -1).applyQuaternion(d.g.quaternion);
          const a = Math.atan2(-f.x, -f.z);
          d.g.quaternion.setFromEuler(new THREE.Euler(0, a, HP * 0.97, 'YXZ'));
        }
      }
      if (p.y < -45) {
        d.g.visible = false;
        this.dropped.splice(i, 1);
      }
    }
  }

  private mug(): THREE.Object3D {
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0xd9d4c6, roughness: 0.35 });
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.034, 0.09, 18, 1, true), m);
    m.side = THREE.DoubleSide;
    const t = new THREE.Mesh(new THREE.CircleGeometry(0.036, 18), new THREE.MeshStandardMaterial({ color: 0x2a1608, roughness: 0.2 }));
    t.rotation.x = -HP;
    t.position.y = 0.03;
    const h = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.006, 8, 16), m);
    h.position.x = -0.045;
    g.add(c, t, h);
    this.scene.add(g);
    return g;
  }
  private cards(): THREE.Object3D {
    const g = new THREE.Group();
    const back = new THREE.MeshStandardMaterial({ color: 0x7c1f22, roughness: 0.6 });
    const face = new THREE.MeshStandardMaterial({ color: 0xece6d6, roughness: 0.6 });
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Group();
      const a = new THREE.Mesh(new THREE.PlaneGeometry(0.058, 0.088), back);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(0.063, 0.093), face);
      b.position.z = 0.0006;
      const n = new THREE.Mesh(b.geometry, face);
      n.rotation.y = Math.PI;
      n.position.z = -0.0006;
      a.rotation.y = Math.PI;
      a.position.z = -0.0012;
      c.add(a, b, n);
      c.position.set((i - 2) * 0.017, -Math.abs(i - 2) * 0.004, i * 0.0022);
      c.rotation.z = -(i - 2) * 0.17;
      g.add(c);
    }
    this.scene.add(g);
    return g;
  }

  /** This moment of whatever he's doing: his body, his hands, his rifle. */
  private perform(m: Man, dt: number): void {
    const e = m.e;
    const falls = m.mode === 'drop';
    const name: ActName = falls ? 'flail' : m.mode === 'run' && m.hauls ? 'haul' : m.act;
    // What he's looking at
    if (m.eyes) m.at.copy(m.eyes === 'ship' ? this.ship.pos : this.player.eyePosition());
    m.eyesK = clamp(m.eyesK + (m.eyes ? dt * 2.4 : -dt * 2), 0, 1);
    const going = name === 'sprint' || name === 'stride' || name === 'haul';
    const t = going ? m.pace : EASY.has(name) ? this.t + m.seed : m.t;
    const s = act(name, t, m.seed, e.position, m.yaw, { ...m.o, look: m.eyesK > 0.01 ? m.at : null, lookK: m.eyesK, k: name === 'sprint' ? Math.sin(clamp(m.trip, 0, 1) * Math.PI) : m.o.k });
    if (name !== m.last) {
      m.from = m.last ? { ...m.now } : null;
      m.k = m.from ? 0 : 1;
      if (m.from) m.actor.ease(m.len);
      if (m.last === 'wall' && m.prop.mug) this.letGo(m.prop.mug, V((R() - 0.5) * 2, 0.6, (R() - 0.5) * 2));
      if (m.last === 'cards' && m.prop.cards) this.letGo(m.prop.cards, V((R() - 0.5) * 2, 1.4, (R() - 0.5) * 2));
      m.last = name;
    }
    m.k = Math.min(1, m.k + dt / Math.max(0.05, m.len));
    const k = smooth(m.k);
    const hand = (a: HandOn | null | undefined, b: HandOn | null): HandOn | null => (a && b && k < 1 ? blendHand(a, b, k) : b);
    m.now.L = hand(m.from?.L, s.L);
    m.now.R = hand(m.from?.R, s.R);
    // ---- What he's got in them
    const tube = name === 'rise' || name === 'shoulder' || name === 'cheer';
    if (m.tube) {
      if (tube && s.gun) {
        m.tube.visible = true;
        m.tube.position.copy(s.gun.p);
        m.tube.quaternion.copy(s.gun.q);
      } else if (m.tube.visible) this.letGo(m.tube, V(0, 0.5, 0.6));
    }
    const g = tube ? s.back ?? null : s.gun;
    if (m.armed && m.gun) {
      if (g) {
        const from = m.from?.gun;
        const q = g.q.clone();
        const p = g.p.clone();
        if (from && k < 1) {
          p.lerpVectors(from.p, g.p, k);
          q.copy(from.q).slerp(g.q, k);
        }
        m.now.gun = { p, q };
        m.gun.visible = true;
        m.gun.position.copy(p);
        m.gun.quaternion.copy(q);
      } else {
        m.armed = false;
        this.letGo(m.gun, falls ? V((R() - 0.5) * 2, 1, (R() - 0.5) * 2) : V((R() - 0.5) * 1.5, 1.2, (R() - 0.5) * 1.5));
      }
    }
    if (s.prop) {
      const p = name === 'cards' ? (m.prop.cards ??= this.cards()) : (m.prop.mug ??= this.mug());
      p.visible = true;
      p.position.copy(s.prop.p);
      p.quaternion.copy(s.prop.q);
    }
    e.speaking = s.speak && !falls;
    e.yaw = m.yaw;
    e.root.rotation.set(0, m.yaw, 0);
    if (falls) {
      delete e.armGoal.L;
      delete e.armGoal.R;
      const spin = new THREE.Quaternion().setFromAxisAngle(_v.set(Math.cos(m.seed), 0, Math.sin(m.seed)).normalize(), m.t * (1.2 + (m.seed % 1) * 1.6));
      m.actor.set(tumbled(s.pose, e.position.clone().add(V(0, 0.95, 0)), spin), dt);
      return;
    }
    if (m.now.L) e.armGoal.L = m.now.L;
    else delete e.armGoal.L;
    if (m.now.R) e.armGoal.R = m.now.R;
    else delete e.armGoal.R;
    m.actor.set(s.pose, dt, 1, s.flat);
  }

  /** Along his way: turned toward it, up to speed and round what's in it. True once he's there. */
  private travel(m: Man, dt: number): boolean {
    const p = m.e.position;
    const fast = m.speed > 2.4;
    let to = m.path[0];
    while (to && Math.hypot(to.x - p.x, to.z - p.z) < (fast ? 0.5 : 0.22)) {
      m.path.shift();
      to = m.path[0];
    }
    if (!to) return true;
    const d = _v.copy(to).sub(p).setY(0).normalize().clone();
    let a = Math.atan2(-d.x, -d.z) + (m.hauls ? Math.PI : 0) - m.yaw;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    m.yaw += clamp(a, -dt * (fast ? 9 : 4.5), dt * (fast ? 9 : 4.5));
    const v = m.speed * clamp(0.25 + 0.75 * Math.cos(a), 0.25, 1) * (m.trip > 0 ? 0.72 : 1);
    m.v += (v - m.v) * Math.min(1, dt * 5);
    const x = p.x;
    const z = p.z;
    this.walkOn(m, d, m.v * dt, dt);
    m.pace += Math.hypot(p.x - x, p.z - z) * (m.hauls ? 1.21 : fast ? 1 / 2.4 : 1 / 1.2);
    return !m.path.length;
  }

  private stepCrew(m: Man, dt: number): void {
    const e = m.e;
    const p = this.player;
    // Being dragged: on his back, by the shoulders of his vest
    if (m.by) {
      const h = m.by;
      if (h.mode === 'run' && h.hauls === m && h.now.L && h.now.R) {
        const grip = h.now.L.at.clone().add(h.now.R.at).multiplyScalar(0.5);
        const pull = V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
        const pose = hauled(grip, pull, 0, Math.sin(h.pace * 6) * 0.5);
        e.position.set(pose.pelvis.p.x, 0, pose.pelvis.p.z);
        m.yaw = h.yaw;
        delete e.armGoal.L;
        delete e.armGoal.R;
        if (m.last !== null) m.actor.ease(0.5);
        m.last = null;
        e.speaking = false;
        m.actor.set(pose, dt);
        if (R() < dt * 5) this.smear(e.position);
        return;
      }
      // (unless he's only just got to him: his hands aren't on him yet)
      if (h.mode !== 'run' || h.hauls !== m) {
        m.by = null;
        m.act = 'clutch';
        m.mode = 'act';
        m.len = 0.4;
        m.actor.ease(0.4);
      }
    }
    if (m.mode === 'act' && m.act === 'patch') this.sees(m, dt);
    if (m.mode === 'run' && this.travel(m, dt)) {
      if (m.hauls) {
        const w = m.hauls;
        m.hauls = null;
        m.tends = w;
        if (w.e.alive) this.does(m, 'patch', {}, 0.4);
        else this.does(m, m.next, {}, 0.4);
      } else if (m.then) {
        const fn = m.then;
        m.then = null;
        fn();
      } else this.does(m, m.next, {}, 0.45);
    }
    if (m.slide.lengthSq() > 1e-5) {
      const k = Math.min(1, dt * 5);
      e.position.addScaledVector(m.slide, k);
      m.slide.multiplyScalar(1 - k);
    }
    let near = Math.hypot(p.position.x - e.position.x, p.position.z - e.position.z);
    // Out of his way, as he comes past them: a step to whichever side they're on already
    if (near < 0.95 && !m.hauls && !p.cinematic && (m.mode === 'run' || (m.mode === 'act' && !LOW.has(m.act) && !SAT.has(m.act)))) {
      const side = Math.sign(e.position.x - p.position.x) || 1;
      const k = dt * 5.5 * (1 - near / 0.95);
      e.position.x += side * k * 0.8 + (e.position.x - p.position.x) * k * 0.6;
      e.position.z += (e.position.z - p.position.z) * k * 0.6;
      this.clearOf(e.position, 0.26);
      near = Math.hypot(p.position.x - e.position.x, p.position.z - e.position.z);
    }
    // (on the floor as it is: it's going down)
    e.position.y = -sagAt(e.position.z);
    // (not through the wall, while he's still on his way round to them)
    if (m.near && near < m.near.d && (this.phase !== 'calm' || (p.position.x < DEEP && p.position.z < 0.4))) {
      const fn = m.near.fn;
      m.near = null;
      fn();
    }
    if (m.mode === 'act') {
      if (EASY.has(m.act)) {
        // Whatever comes up outside the glass; and Ravi, going by
        const up = this.shipMode !== 'off' && this.ship.pos.y > -11;
        m.eyes = up && m.act !== 'doze' ? 'ship' : near < 5.6 && m.act !== 'doze' && m.act !== 'rail' && m.act !== 'point' && p.position.z > e.position.z - 1.5 ? 'ravi' : null;
      } else if (m.act === 'stand') m.eyes = this.shipMode === 'off' ? 'ravi' : 'ship';
      else if (m.act === 'wave' || m.act === 'cheer') m.eyes = 'ravi';
      else if (m.act === 'reel' && m.t > 0.4) this.does(m, 'clutch', {}, 0.38);
      else if (m.act === 'clutch') {
        m.eyes = near < 7 ? 'ravi' : null;
        m.o.k = clamp((m.o.k ?? 0) + (near < 6 && m.t > 0.7 ? dt * 2.4 : -dt * 1.5), 0, 1);
      } else if (m.act === 'rise' && m.t > 0.62) this.does(m, 'shoulder', m.o, 0.1);
      if (m.o.k && (m.act === 'fire' || m.act === 'shoulder')) m.o.k = Math.max(0, m.o.k - dt * (m.act === 'fire' ? 11 : 2.2));
      if (m.act === 'fire') this.shootsBack(m, dt);
      else if ((m.act === 'rise' || m.act === 'shoulder') && m.o.aim) {
        m.o.aim.copy(this.ship.pos).add(_v.set(0, 0.5, 0));
        let a = Math.atan2(-(m.o.aim.x - e.position.x), -(m.o.aim.z - e.position.z)) - m.yaw;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        m.yaw += clamp(a, -dt * 6, dt * 6);
      }
    } else if (m.act === 'sprint') {
      m.trip = m.trip > 0 ? m.trip - dt * 1.5 : 0;
      // (off balance, now and then; and every time the building moves)
      if (m.trip <= 0 && m.t > 0.6 && R() < dt * (0.12 + Math.max(0, this.heave - 0.8) * 3)) m.trip = 1;
    }
    this.perform(m, dt);
  }

  /** Off at the helicopter, in threes and fours. */
  private shootsBack(m: Man, dt: number): void {
    if (this.shipMode === 'off' || !m.gun || !m.armed || m.k < 1) return;
    m.o.aim ??= V();
    m.o.aim.copy(this.ship.pos).add(_v.set(0, 0.3, 0));
    const to = Math.atan2(-(m.o.aim.x - m.e.position.x), -(m.o.aim.z - m.e.position.z));
    let a = to - m.yaw;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    m.yaw += clamp(a, -dt * 5, dt * 5);
    if ((m.fireT -= dt) > 0 || Math.abs(a) > 0.4) return;
    m.shots = (m.shots + 1) % 4;
    m.fireT = m.shots ? 0.1 : 0.35 + R() * 0.5;
    m.o.k = 1;
    const from = AK.muzzle.clone().applyQuaternion(m.gun.quaternion).add(m.gun.position);
    const end = m.o.aim.clone().add(V((R() - 0.5) * 1.6, (R() - 0.5) * 1.6, (R() - 0.5) * 3));
    this.particles.tracer(from, end, 0xffe0b0);
    this.flashPool.flash(from, 9);
    if (R() < 0.6) this.particles.sparks(end, V(1, 0.3, 0), 4, -60);
    this.ctx.audio.enemyGunshot(from.distanceTo(this.player.position) + 3, m.e.gunKind);
    this.breakPane(Math.floor(-(from.z + (end.z - from.z) * clamp(from.x / Math.max(0.1, from.x - end.x), 0, 1)) / 1.5), V(-1, 0, 0));
  }

  /** Hit: not dead, but he's no use to anybody. */
  private wound(m: Man, dir: THREE.Vector3): void {
    if (m.hurt || m.mode === 'off' || m.mode === 'dead' || m.mode === 'drop' || m.by) return;
    m.hurt = true;
    if (m.hauls) m.hauls = null;
    const e = m.e;
    this.spatter(e.position.clone().add(V(0, 1.2, 0)), dir, true);
    this.particles.bloodMist(e.position.clone().add(V(0, 1.25, 0)), dir, true, 0);
    m.path = [];
    m.mode = 'act';
    m.act = 'reel';
    m.o = {};
    m.t = 0;
    m.len = 0.12;
    m.yaw = Math.atan2(dir.x, dir.z);
    e.setScared();
    // (a step the way it knocked him)
    m.slide.copy(dir).setY(0).multiplyScalar(0.45);
    if (this.t - this.screamT > 0.45) {
      this.screamT = this.t;
      this.ctx.audio.stormScream('aah', e.position.distanceTo(this.player.position), 0, 150 + R() * 120, 0.5);
    }
  }

  /** Knelt by somebody who's hurt, his hands on him; and if there's nobody there to see to any more, he's off. */
  private sees(m: Man, dt: number): void {
    const p = m.e.position;
    const ok = (w: Man | null): w is Man => !!w && w !== m && w.e.alive && w.mode === 'act' && w.act !== 'patch' && (w.hurt || w.act === 'clutch') && w.e.position.distanceTo(p) < 1.7;
    if (!ok(m.tends)) {
      m.tends = null;
      let best = 1.7;
      for (const w of this.staff) {
        if (!ok(w)) continue;
        const d = w.e.position.distanceTo(p);
        if (d < best) {
          best = d;
          m.tends = w;
        }
      }
    }
    const w = m.tends;
    if (!w) {
      if (p.x < WALL_X && this.chase === null) this.flee(m);
      else this.does(m, 'duck', {}, 0.35);
      return;
    }
    const d = _v.copy(p).sub(w.e.position).setY(0);
    const far = d.length();
    if (far < 0.05) d.set(1, 0, 0);
    else d.divideScalar(far);
    const k = Math.min(1, dt * 5);
    p.addScaledVector(d, (0.64 - far) * k);
    const a = Math.atan2(d.x, d.z) - m.yaw;
    m.yaw += Math.atan2(Math.sin(a), Math.cos(a)) * k;
  }

  /** `h` gets hold of `w` and pulls him out of there. */
  private drags(h: Man, w: Man, path: [number, number][], speed = 1.05): void {
    if (h.mode === 'off' || !h.e.alive || h.hurt || !w.e.alive || w.mode !== 'act') return;
    // (to him first, if he's not beside him)
    const gap = h.e.position.distanceTo(w.e.position);
    if (gap > 1.15) {
      const k = 0.6 / gap;
      this.sends(h, [[w.e.position.x + (h.e.position.x - w.e.position.x) * k, -(w.e.position.z + (h.e.position.z - w.e.position.z) * k)]], 4.6, 'patch');
      h.then = () => {
        if (h.e.position.distanceTo(w.e.position) < 1.15) this.drags(h, w, path, speed);
        else this.does(h, 'duck');
      };
      return;
    }
    this.sends(h, path, speed, 'patch', 0.4);
    h.act = 'stride';
    h.hauls = w;
    w.by = h;
    w.hurt = true;
  }

  private smear(at: THREE.Vector3): void {
    if (this.level.ground(at.x, at.z) > -1) this.decals.place('blood', at.clone().setY(0.012), V(0, 1, 0), 0.3 + R() * 0.25);
  }

  /** Who's got the floor, of every two that are talking. */
  private stepPairs(): void {
    for (let i = this.pairs.length - 1; i >= 0; i--) {
      const q = this.pairs[i];
      const on = (m: Man): boolean => m.mode === 'act' && (m.act === q.say || m.act === q.hear);
      if (!on(q.a) || !on(q.b)) {
        this.pairs.splice(i, 1);
        continue;
      }
      const a = turn(this.t + q.off, q.len).who === 0;
      for (const [m, me] of [[q.a, a], [q.b, !a]] as const) {
        const want = me ? q.say : q.hear;
        if (m.act !== want) this.does(m, want, m.o, 0.7);
      }
    }
  }

  /** Who's where, at the start of each stretch. */
  private populate(k: number): void {
    const add = (x: number, s: number, yaw: number, doing: ActName, o: ActOpts = {}, name = ''): Man | null => {
      const m = this.take(false, name);
      if (!m) return null;
      this.put(m, x, -s, yaw, 'act', doing, o);
      // (beside the furniture, not in it)
      if (!SAT.has(doing) && !EASY.has(doing)) for (let i = 0; i < 3; i++) {
        this.clearOf(m.e.position, 0.36);
        m.e.position.x = clamp(m.e.position.x, 0.6, backAt(-s) - 0.5);
      }
      return m;
    };
    const runs = (x: number, s: number, path: [number, number][], speed: number, next: ActName = 'duck', name = ''): Man | null => {
      const m = add(x, s, 0, 'stand', {}, name);
      if (m) this.sends(m, path.map(([a, b]) => [a, b]), speed, next);
      return m;
    };
    /** Somebody hit, and somebody seeing to it. */
    const seen = (x: number, s: number, yaw: number): void => {
      const w = add(x, s, yaw, 'clutch');
      if (!w) return;
      w.hurt = true;
      const f = V(-Math.sin(yaw), 0, -Math.cos(yaw));
      const at = w.e.position.clone().addScaledVector(V(Math.cos(yaw), 0, -Math.sin(yaw)), 0.62).addScaledVector(f, 0.12);
      const h = add(at.x, -at.z, yaw + HP, 'patch');
      if (h) h.e.position.copy(at);
    };
    const s = sec(k);
    if (k === 0) {
      // They've had the place since four this morning, and nobody's come to take it off them
      const pair = (a: Man | null, b: Man | null, say: ActName, hear: ActName, len: number, off: number): void => {
        if (a && b) this.pairs.push({ a, b, say, hear, len, off });
      };
      // In the passage: one with his back to the wall and his breakfast, one holding the other wall up; and by the crates in the hall, one asleep
      add(20.6, -(HALL.mid + 1.04), 0, 'floor');
      add(18.9, -(HALL.mid - 0.96), Math.PI, 'wall');
      add(HALL.x1 - 0.26, 8.9, HP, 'doze');
      // Two of them talking in the light at the end of it; two more at the south side's glass
      pair(add(12.95, 2.9, -0.35, 'chat'), add(13.5, 4.35, Math.PI - 0.35, 'chatBack'), 'chat', 'chatBack', 4.6, 2);
      add(7.7, 0.66 - HALL.z1, Math.PI * 0.97, 'rail');
      add(6.55, 0.66 - HALL.z1, Math.PI * 1.08, 'point');
      // On the sofas: one of them well back in it, the other telling him all about it
      const boss = add(9.16, 5.02, HP, 'lounge', { seat: 0.5 }, 'MARCUS');
      pair(add(9.12, 4.16, HP, 'tell', { seat: 0.48 }, 'OWEN'), add(7.75, 7.55, -2.5, 'listen', { seat: 0.42 }, 'NIKHIL'), 'tell', 'listen', 5.2, 1);
      add(9.12, 8.55, HP, 'clean', { seat: 0.48 }, 'PRIYA');
      if (boss) boss.near = { d: 6.2, fn: () => this.say('MARCUS', 'Floor\'s ours, Ravi. Quietest watch I\'ve ever stood.', 1.6) };
      // At the window
      add(0.66, 6.3, HP * 0.94, 'rail', {}, 'RAJ');
      add(0.66, 7.35, HP * 1.1, 'point', {}, 'TOMMY');
      // Cards, on a crate
      const dev = add(7.6, 11.22, 0, 'cards', { seat: 0.48 }, 'DEV');
      add(7.6, 13.58, Math.PI, 'cards', { seat: 0.48 }, 'KEVIN');
      if (dev) dev.near = { d: 5.2, fn: () => this.say('DEV', 'That\'s forty you owe me, Kevin.', 1.3) };
      // Up the corridor: two talking, one sat down against the wall, one with his coffee, one asleep
      pair(add(1.2, 23.3, -0.35, 'chat'), add(1.75, 24.75, Math.PI - 0.35, 'chatBack'), 'chat', 'chatBack', 4.4, 0);
      add(3.74, 20.6, HP, 'floor');
      add(3.66, 28.1, HP, 'wall');
      add(3.74, 34.9, HP, 'doze');
      add(0.66, 32.6, HP, 'rail');
      add(0.66, 42.2, HP * 0.9, 'point');
      // And one who's meant to be on patrol
      const w = add(2.7, 45, Math.PI, 'stride');
      if (w) {
        this.sends(w, [[2.6, 30], [2.4, 20]], 1.25, 'stand');
        w.near = { d: 6, fn: () => (w.eyes = 'ravi') };
      }
      return;
    }
    if (k === S.rocket) {
      seen(8.7, s + 11.9, 2.6);
      add(5.0, s + 10.6, HP, 'reload');
      runs(2.4, s + 1.5, [[4.8, s + 1.6], [8.8, s + 3.4]], 5.4);
    } else if (k === S.fire) {
      add(4.8, s + 13.4, -HP, 'duck');
      seen(9.0, s + 24.4, 1.2);
      runs(2.4, s + 11, [[4.9, s + 13.4], [6.2, s + 16.4], [6.4, s + 25.6], [2.4, s + 27], [2.2, s + 46]], 5.6, 'reload');
      runs(1.6, s + 9, [[4.7, s + 12.8], [6.2, s + 16.2], [6.9, s + 25.2], [2.8, s + 27], [2.4, s + 44]], 5.2);
    } else if (k === S.openA || k === S.openB) {
      seen(3.2, s + 4.6, 0.4);
      const x = k === S.openB ? 6.3 : 7;
      runs(7.4, s + 1.6, [[x, s + 13], [x, s + 18.6], [3, s + 27], [2.4, s + 44]], 5.7);
      runs(2.4, s + 3, [[k === S.openB ? 6.0 : 2.4, s + 12.6], [k === S.openB ? 6.2 : 2.3, s + 18.6], [2.2, s + 46]], 5.3, 'reload');
      const h = add(6.4, s + 7.6, 0, 'stand');
      const w = add(6.4, s + 8.1, Math.PI, 'clutch');
      if (h && w) this.drags(h, w, [[x, s + 12.4]], 1.15);
    } else if (k === S.plant) {
      add(8.2, s + 8.2, HP, 'reload');
      seen(8.8, s + 14.4, 1.9);
      runs(6.2, s + 2.4, [[6.2, s + 11], [3.4, s + 14.2], [3.35, s + 24], [2.6, s + 44]], 5.5);
    } else if (k === S.beams) {
      seen(8.8, s + 11.4, 2.2);
      add(4.9, s + 10.2, HP, 'duck');
      runs(6.2, s + 2, [[6.4, s + 11.6], [3, s + 14.6], [2.4, s + 44]], 5.5);
    } else if (k === S.rotor) {
      add(8.8, s + 3.2, 2.4, 'flat');
      add(8.9, s + 14.0, 2.4, 'duck');
      runs(7.0, s + 1.4, [[8.2, s + 6], [8.2, s + 13.4], [3, s + 15.6], [2.2, s + 40]], 5.4);
    }
  }

  private flee(m: Man): void {
    this.sends(m, [[1.6 + R() * 1.8, this.ps + 30], [2, this.ps + 60]], 5.4 + R() * 1.3, R() < 0.5 ? 'duck' : 'flat', 0.45);
  }

  /** Off his feet, and that's the end of him. */
  private fling(m: Man, v: THREE.Vector3, tumble: number): void {
    const e = m.e;
    if (!e.alive || m.mode === 'off') return;
    this.killEnemy(e, e.position.clone().add(V(0, 1.1, 0)), v.clone().normalize(), false, false, 'torso', 0.5, { wound: false });
    e.launch(v, tumble);
    if (this.t - this.screamT > 0.5) {
      this.screamT = this.t;
      this.ctx.audio.stormScream(R() < 0.7 ? 'aah' : 'help', e.position.distanceTo(this.player.position), 0, 170 + R() * 120, 0.6);
    }
  }

  protected killEnemy(enemy: Enemy, point: THREE.Vector3, dir: THREE.Vector3, byPlayer: boolean, headshot: boolean, hitPart?: string, impulseScale = 1, opts: { wound?: boolean; keepWeapon?: boolean } = {}): void {
    if (!enemy.alive) return;
    const was = this.manOf.get(enemy);
    const crew = was && !was.guard;
    if (was) was.clear.copy(enemy.position).setY(enemy.position.y + (crew && (LOW.has(was.act) || was.by) && was.mode === 'act' ? 0.55 : 1.1));
    if (was && crew && was.last !== null) {
      // (from however he was: not stood up straight first; and whatever he had goes where it goes)
      enemy.ragdollFromPose = enemy.ragdollKeepBends = true;
      delete enemy.armGoal.L;
      delete enemy.armGoal.R;
      enemy.speaking = false;
      enemy.root.updateMatrixWorld(true);
      const v = dir.clone().multiplyScalar(2 + R() * 2).add(V(0, 1.5 + R() * 1.5, 0));
      if (was.armed && was.gun?.visible) {
        was.armed = false;
        this.letGo(was.gun, v);
      }
      if (was.tube?.visible) this.letGo(was.tube, v.clone());
      if (was.prop.mug?.visible) this.letGo(was.prop.mug, v.clone());
      if (was.prop.cards?.visible) this.letGo(was.prop.cards, v.clone());
    } else {
      enemy.pose = null;
      enemy.setSitting(false, true);
    }
    enemy.die(point, dir, this.world, hitPart === 'head' ? 'head' : 'torso', byPlayer ? impulseScale * 1.4 : impulseScale, opts);
    if (was) {
      if (was.hauls) was.hauls = null;
      was.by = null;
      was.mode = 'dead';
    }
    if (byPlayer) {
      this.ctx.bus.emit(Events.HitMarker, { lethal: true });
      this.ctx.bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: 0, headshot, by: 'RAVI' });
    }
  }

  protected claimHit(hit: THREE.Intersection, point: THREE.Vector3, normal: THREE.Vector3): boolean {
    if (!this.ship.hits.includes(hit.object as THREE.Mesh)) return false;
    this.particles.sparks(point, normal, 6, -60);
    this.ctx.bus.emit(Events.HitMarker, { lethal: false });
    this.ctx.audio.ricochet(point.distanceTo(this.player.position));
    return true;
  }

  /** The doors from there on that haven't been opened yet. */
  private doorsFrom(s: number): HallDoor[] {
    return this.level.doors.filter((d) => -d.z >= s && d.want === 0 && d.leaf.state === STILL).sort((a, b) => b.z - a.z);
  }

  private openDoor(d: HallDoor): void {
    d.want = 1;
    this.unblockDoor(d);
    this.ctx.audio.doorBreach();
  }
  private unblockDoor(d: HallDoor): void {
    const c = this.level.walls.get(d.leaf);
    if (c && !c.disabled) {
      this.unblock(c);
      // (what's either side of it's still there)
      for (const s of [-1, 1]) this.addBlock({ box: new THREE.Box3(V(WALL_X - 0.12, 0, d.z + s * 0.64 - 0.11), V(WALL_X + 0.12, CEIL, d.z + s * 0.64 + 0.11)) }, -d.z);
    }
  }

  /** `n` of them out of that door, into the corridor. */
  private burst(d: HallDoor, n: number, draw = 0.35): void {
    this.openDoor(d);
    for (let i = 0; i < n; i++) {
      const m = this.take(true);
      if (!m) return;
      this.put(m, 5.2 + i * 0.9, d.z, HP, 'run');
      m.path = [V(3.7, 0, d.z), V(2.7 - i * 1.2, 0, d.z - 0.9 + i * 1.1)];
      m.speed = 4.6;
      m.t = -i * 0.28;
      m.hp = 2;
      m.fireT = draw + R() * 0.4;
    }
  }

  private stepMen(dt: number): void {
    const p = this.player;
    const eye = p.eyePosition();
    this.stepPairs();
    this.stepDropped(dt);
    for (const m of this.manOf.values()) {
      if (m.mode === 'off') continue;
      const e = m.e;
      m.t += dt;
      if (m.mode === 'dead') {
        const c = e.corpseBase();
        if (c.y < (c.x > -0.5 && this.dust.thick > 0.9 ? this.dust.top(c.z) - 1.5 : -45) || -c.z < this.ps - 32) {
          this.away(m);
          continue;
        }
        if (!e.settled || c.y < -0.4) {
          this.keepOut(m);
          e.update(dt);
        } else if ((m.stuck -= dt) < 0 && c.x > -0.1 && this.level.ground(c.x, c.z) < -50) {
          m.stuck = 2.5;
          e.wakeCorpse();
        }
        if (e.settled && !m.pooled && c.y > -0.4) {
          m.pooled = true;
          this.poolUnder(e);
        }
        continue;
      }
      const s = -e.position.z;
      // Nothing under them either
      if (m.mode !== 'drop' && !m.by && (this.running || this.begun || s < this.ps) && this.level.ground(e.position.x, e.position.z) < -50 && e.position.x > 0) {
        m.mode = 'drop';
        m.t = 0;
        m.len = 0.15;
        if (m.hauls) m.hauls = null;
        if (m.guard) {
          e.pose = null;
          e.setSitting(false, true);
          e.setHandsUp(true);
        } else e.setScared();
        if (this.t - this.screamT > 0.4 && s > this.ps - 14) {
          this.screamT = this.t;
          this.ctx.audio.stormScream('aah', e.position.distanceTo(this.player.position), 0, 170 + R() * 120, 1.1);
        }
      }
      if (m.mode === 'drop') {
        e.position.y -= Math.min(30, 1.2 + m.t * 15) * dt;
        if (m.guard) {
          e.root.rotation.x += dt * (1 + (m.seed % 1) * 2);
          e.root.rotation.z += dt * (0.5 - (m.seed % 1));
          e.update(dt);
        } else this.perform(m, dt);
        if (e.position.y < (this.dust.thick > 0.9 ? this.dust.top(e.position.z) - 3 : -40)) {
          e.setHandsUp(false);
          this.away(m);
        }
        continue;
      }
      if (s < this.ps - 30 || s > this.ps + 95) {
        e.root.visible = false;
        if (s < this.ps - 30) this.away(m);
        continue;
      }
      e.root.visible = true;
      if (!m.guard) {
        this.stepCrew(m, dt);
        continue;
      }
      switch (m.mode) {
        case 'run': {
          if (m.t < 0) {
            e.root.visible = false;
            continue;
          }
          const to = m.path[0];
          if (!to) {
            e.setWalk(0);
            e.setRun(false);
            m.mode = 'aim';
            m.t = 0;
            break;
          }
          const d = to.clone().sub(e.position).setY(0);
          const L = d.length();
          e.setWalk(1);
          e.setRun(true);
          e.faceToward(to, dt, 9);
          if (L < 0.2) m.path.shift();
          else this.walkOn(m, d.divideScalar(L), Math.min(L, m.speed * dt), dt);
          break;
        }
        case 'aim': {
          e.setWalk(0);
          e.setRun(false);
          e.faceToward(p.position, dt, 9);
          const d = eye.clone().sub(e.eyePosition());
          e.setAimPitch(Math.atan2(d.y, Math.hypot(d.x, d.z)));
          e.setAiming(true);
          if ((m.fireT -= dt) <= 0 && p.alive && !p.cinematic && this.fallT < 0 && d.length() < 34) {
            m.fireT = 0.5 + R() * 0.5;
            this.enemyFire(e);
          }
          break;
        }
        default:
          break;
      }
      e.update(dt);
    }
  }

  /** One step for somebody on their feet: round what's in the way of it, not through; and not off the edge of anything. */
  private walkOn(m: Man, dir: THREE.Vector3, step: number, dt: number): void {
    const p = m.e.position;
    const x0 = p.x;
    const z0 = p.z;
    p.addScaledVector(dir, step);
    this.clearOf(p, 0.27);
    const got = Math.hypot(p.x - x0, p.z - z0);
    m.stuck = got < step * 0.4 ? m.stuck + dt : Math.max(0, m.stuck - dt * 2);
    const edge = this.running && this.level.ground(p.x + dir.x * 0.9, p.z + dir.z * 0.9) < -50 && this.level.ground(p.x, p.z) > -1;
    if (m.stuck < 0.4 && !edge) return;
    m.stuck = 0;
    m.path = [];
    if (edge) {
      p.x = x0;
      p.z = z0;
    }
  }

  /** Whatever's solid there, he's beside it: `r` from the nearest face. */
  private clearOf(p: THREE.Vector3, r: number): void {
    for (const c of this.boxesAt(-p.z)) {
      const b = c.box;
      if (c.disabled || b.min.y > 1.5 || b.max.y < 0.35) continue;
      const nx = clamp(p.x, b.min.x, b.max.x);
      const nz = clamp(p.z, b.min.z, b.max.z);
      const dx = p.x - nx;
      const dz = p.z - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        p.x = nx + (dx / d) * r;
        p.z = nz + (dz / d) * r;
      } else {
        // (right in it: out by the nearest side)
        const out = [p.x - b.min.x, b.max.x - p.x, p.z - b.min.z, b.max.z - p.z];
        const k = out.indexOf(Math.min(...out));
        if (k === 0) p.x = b.min.x - r;
        else if (k === 1) p.x = b.max.x + r;
        else if (k === 2) p.z = b.min.z - r;
        else p.z = b.max.z + r;
      }
    }
  }

  protected absorbHit(enemy: Enemy, point: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null, part: string): boolean {
    const m = this.manOf.get(enemy);
    if (!m || shooter !== null || part === 'head') return false;
    if (--m.hp <= 0) return false;
    enemy.flinch(1);
    this.spatter(point, dir, false);
    this.ctx.bus.emit(Events.HitMarker, { lethal: false });
    return true;
  }

  // ================================================================ what never stops

  /** Somewhere ahead of him, all the time: something coming loose. */
  private stepAmbient(dt: number): void {
    if (!this.running || this.phase !== 'run') return;
    this.ambientT -= dt;
    if (this.ambientT > 0) return;
    this.ambientT = 0.22 + R() * 0.34;
    const s = this.ps + 3 + R() * 15;
    const b = Math.floor(s / BAY);
    const list = this.bays[b];
    if (!list || b >= BAYS - 1) return;
    const kit = this.level.kit;
    const x = this.player.position.x;
    const pick = (f: (p: Part) => boolean): Part | undefined => {
      const l = list.filter((p) => p.state === STILL && f(p));
      return l[Math.floor(R() * l.length)];
    };
    const r = R();
    if (r < 0.42) {
      const p = pick((q) => q.kind.o.fall === 'ceiling' && Math.abs(q.p.x - x) < 5);
      if (p) {
        kit.due(p, 0.05);
        this.particles.dust(V(p.p.x, 2.9, p.p.z), 0.8, 0.6);
      }
    } else if (r < 0.62) this.sparksAt(V(x + (R() - 0.5) * 4, 3.0, -s), 12);
    else if (r < 0.74) this.papers(V(clamp(x + (R() - 0.5) * 5, 0.5, 9), 1.6, -s), 9, V(-2, 1.5, -2));
    else if (r < 0.86) this.breakPane(Math.floor(s / 1.5), V(1, 0, 0));
    else {
      const p = pick((q) => q.kind.o.fall === 'thing' && !this.level.walls.has(q));
      if (p) kit.throw(p, V((R() - 0.5) * 5, 2 + R() * 3, -2 - R() * 4), 5);
      this.stream(V(clamp(x + (R() - 0.5) * 3, 0.6, 9), 3.2, -s), 0.7);
    }
  }

  /** Everything it's doing that isn't aimed at him: the smoke, the water, the alarm, what's coming down past the windows. */
  private stepPlace(dt: number): void {
    const ps = this.ps;
    const on = this.running && this.phase === 'run';
    const { u } = this.haze;
    u.uT.value += dt;
    u.uK.value += ((on ? 0.5 : 0) - u.uK.value) * Math.min(1, dt * 0.8);
    this.haze.mesh.visible = u.uK.value > 0.01 && (this.phase === 'run' || this.phase === 'calm');
    const i0 = sec(S.inner);
    this.hazeIn.u.uT.value += dt;
    this.hazeIn.u.uK.value = u.uK.value;
    this.hazeIn.mesh.visible = this.haze.mesh.visible && ps > i0 - 30 && ps < i0 + 36;
    const hot = this.fires.filter((f) => -f.at.z > ps - 4 && -f.at.z < ps + 30).sort((a, b) => b.size - a.size);
    u.uHot.value.forEach((v: THREE.Vector3, i: number) => {
      const f = hot[i];
      if (f) v.set(f.at.x, f.at.z, clamp(f.size, 0, 1));
      else v.z *= Math.exp(-dt * 3);
    });
    for (const w of this.wet) {
      w.s.on = on && ps > w.s0 - 42 && ps < w.s1 + 8;
      const near = ps > w.s0 - 45 && ps < w.s1 + 14;
      w.s.rain.visible = w.s.splash.visible = near && w.s.on;
      if (near) w.s.update(dt);
      if (near && this.running) {
        w.s.u.uSink.value.copy(kitLight.uSag.value);
        w.s.over(this.level.ground);
      }
    }
    if (this.running) {
      const { ground } = this.level;
      this.decals.sweep((q) => (q.y < 0.4 ? ground(q.x, q.z) < -1.5 : -q.z < this.front - 1.5));
      if (this.front > sec(S.guns) - 3 && this.front < sec(S.hallC) + 6) this.bullets.behind(this.front - 0.5);
    }
    // Red, round and round, once there's something to be alarmed about
    this.alarm += ((on || this.alarm > 0.5 ? (this.phase === 'run' || this.phase === 'calm' ? 1 : 0) : 0) - this.alarm) * Math.min(1, dt * 2);
    kitLight.uAlarm.value = this.alarm * 0.3;
    const beat = Math.pow(0.5 + 0.5 * Math.sin(this.t * 5.2), 3) * this.alarm;
    this.level.beacon.color.setRGB(0.12 + beat * 3.4, 0.01 + beat * 0.12, 0.01 + beat * 0.05);
    for (let i = this.leaks.length - 1; i >= 0; i--) {
      const l = this.leaks[i];
      l.t -= dt;
      if (l.t <= 0 || -l.at.z < this.front) {
        this.leaks.splice(i, 1);
        continue;
      }
      if (Math.abs(-l.at.z - ps) > 30) continue;
      if (l.steam) {
        if (R() < dt * 26) this.particles.vapour(l.at.clone(), l.dir.clone().add(V((R() - 0.5) * 0.3, (R() - 0.5) * 0.3, (R() - 0.5) * 0.3)), 0.6, 0.86, 0.34, 5, 0.6);
      } else if (R() < dt * 34) this.particles.squirt(l.at, l.dir.clone().add(V((R() - 0.5) * 0.25, 0, (R() - 0.5) * 0.25)), 5, 5.5, 0);
    }
    // Splits in the floor with a fire under them: up through them, all along
    for (let i = this.glows.length - 1; i >= 0; i--) {
      const g = this.glows[i];
      if ((g.t -= dt) <= 0 || g.s < this.front) {
        this.glows.splice(i, 1);
        continue;
      }
      if (R() < dt * 30) this.embers.spawn(0.4 + R() * 9, -0.6, -g.s + (R() - 0.5) * 1.6, 1.4, 2.4);
      if (R() < dt * 5) this.particles.smokeColumn(V(0.6 + R() * 9, 0.2, -g.s), 0.7, 1);
    }
    // The front of the building, and what was on the roof, going down past the glass
    this.outsideT -= dt;
    if (on && this.outsideT <= 0) {
      this.outsideT = 0.3 + R() * 0.7;
      const p = this.level.spare.rain.find((q) => q.state === GONE);
      const s = ps + 5 + R() * 26;
      if (p) {
        this.level.kit.place(p, -1.7 - R() * 3.2, 7.5, -s, R() * 6);
        this.level.kit.throw(p, V(-R() * 1.2, -6 - R() * 5, (R() - 0.5) * 2), 5);
        for (let i = 0; i < 5; i++) this.shards.spawn(-0.7 - R() * 2, 4.4 + R() * 2, -s + (R() - 0.5) * 2, -R(), -3 - R() * 4, (R() - 0.5) * 2, 0.7 + R() * 1.4);
        if (R() < 0.6) this.particles.dustPuff(V(-1.4, 4, -s), V(0, -1, 0), 1.1, -60);
      }
    }
    // It's not upright any more; and every so often it's a bit less so
    this.heave = Math.max(0, this.heave - dt * 0.75);
    const over = on ? 0.012 + 0.02 * clamp((ps - 50) / 300, 0, 1) : 0;
    this.lean += (over - this.lean) * Math.min(1, dt * 0.7);
  }

  private stepFires(dt: number): void {
    const p = this.player;
    const ps = this.ps;
    this.flames.begin(dt);
    if (this.hurt > 0 && this.ship.visible) this.flames.add(this.ship.hurt(), this.shipMode === 'wreck' ? 1.5 : 0.9, 3.3, 1);
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.life -= dt;
      f.age += dt;
      if (f.life <= 0 || -f.at.z < this.front - 1) {
        this.fires.splice(i, 1);
        continue;
      }
      if (Math.abs(-f.at.z - ps) > 34) continue;
      this.flames.add(f.at, f.size * (0.35 + 0.65 * smooth(f.age / 0.5)), f.seed, smooth(f.life / 1.5));
      if (R() < dt * 1.6) this.particles.smokeColumn(f.at.clone().setY(1.7), f.size * 0.8, 1.2);
      if (R() < dt * 9 * f.size) this.embers.spawn(f.at.x + (R() - 0.5) * f.size, 0.4, f.at.z + (R() - 0.5) * f.size, 1.8, 0.8);
    }
    if (this.phase === 'stairs' || this.phase === 'top' || (this.phase === 'blown' && this.phaseT > 1)) {
      const [a, b] = this.fireLights;
      a.color.setHex(0xffdcae);
      a.position.set(STAIR.x0 + 0.5, 2.5, STAIR.foot - 0.6);
      a.intensity = 7;
      b.color.setHex(0xffcf96);
      b.position.set(1.9, STAIR.rise + 1.5, TOP_DOOR_Z + 1.3);
      b.intensity = 9;
      return;
    }
    this.flames.end();
    // The two nearest light the place
    const near: { at: THREE.Vector3; size: number; lamp?: number }[] = this.fires.filter((f) => -f.at.z > ps - 6);
    near.sort((a, b) => a.at.distanceToSquared(p.position) - b.at.distanceToSquared(p.position));
    // (in the middle of the building there's no daylight, and nothing's on fire yet: only what's left lit over the doors)
    const i0 = sec(S.inner);
    const g0 = sec(S.guns);
    const by = ps > i0 - 3 && ps < i0 + 30 ? i0 : ps > g0 && ps < g0 + 30 ? g0 : -1;
    if (by >= 0 && p.position.x > WALL_X - (by === g0 ? 1.4 : 0)) {
      const l = this.lamps.filter((q) => -q.at.z > ps - 3 && -q.at.z > by && -q.at.z < by + 31).slice(0, 2);
      near.splice(0, near.length, ...l.flatMap((q) => [{ at: q.at.clone().setY(1.5), size: 1, lamp: q.k }]));
    }
    this.fireLights.forEach((l, i) => {
      const lamps = near[0]?.lamp !== undefined;
      const f = lamps ? near[i] : near[i * 3] ?? near[i];
      l.color.setHex(f?.lamp ? 0xffd9a8 : 0xff8a3a);
      const k = f?.lamp ? f.lamp * 2.2 * (R() < 0.03 + this.heave * 0.12 ? 0.35 : 1) : f ? 9 * (0.6 + f.size * 0.6) * (0.75 + 0.25 * Math.sin(this.t * 17 + i * 2) * Math.sin(this.t * 11.3 + i)) : 0;
      if (f) l.position.lerp(f.at.clone().add(V(0, 1.1, 0)), l.intensity < 0.5 ? 1 : Math.min(1, dt * 6));
      l.intensity += (k - l.intensity) * Math.min(1, dt * 8);
    });
    for (const z of this.fireZones) {
      if (!p.alive || p.cinematic || this.lane !== z.lane || ps < z.s0 || ps > z.s1) continue;
      z.t -= dt;
      if (z.t <= 0) {
        z.t = 0.24;
        p.hit('THE FIRE', V(p.position.x, 0.5, -(z.s0 + 2)));
      }
    }
    for (let i = this.streams.length - 1; i >= 0; i--) {
      const q = this.streams[i];
      q.t -= dt;
      if (q.t <= 0) this.streams.splice(i, 1);
      else if (R() < dt * 22) this.particles.dustPuff(q.at.clone().add(V((R() - 0.5) * 0.6, 0, (R() - 0.5) * 0.6)), V(0, -1, 0), 0.55, 0);
    }
  }

  /** Light through the glass that you can see, wherever there's dust for it to be seen in. */
  private stepLight(dt: number): void {
    const p = this.player;
    const L = this.level;
    kitLight.uPower.value += (this.power - kitLight.uPower.value) * Math.min(1, dt * (this.power ? 3 : 14));
    // (coming on and off once or twice as it dies, no more)
    const indoors = this.phase === 'stairs' || this.phase === 'blown' || this.phase === 'top';
    const sky = indoors && this.ps > END ? 0.34 : 1;
    kitLight.uSky.value += (sky - kitLight.uSky.value) * Math.min(1, dt * 2.4);
    L.hemi.intensity = 2.3 * (0.5 + 0.5 * kitLight.uSky.value);
    this.flashV *= Math.exp(-dt * 9);
    kitLight.uFlash.value = this.flashV;
    kitLight.uTime.value = this.t;
    // The sun, and the shadows of whatever's round him, held to the grain of the shadow map so they don't crawl
    const dir = SUN2;
    const right = V(0, 1, 0).cross(dir).normalize();
    const up = dir.clone().cross(right);
    const c = V(3.4 + clamp(p.position.x - 9, 0, 9), 1.9, p.position.z - 13);
    const px = 34 / 2048;
    const cx = Math.round(c.dot(right) / px) * px;
    const cy = Math.round(c.dot(up) / (18 / 1024)) * (18 / 1024);
    const t = right.multiplyScalar(cx).addScaledVector(up, cy).addScaledVector(dir, c.dot(dir));
    L.sun.target.position.copy(t);
    L.sun.position.copy(t).addScaledVector(dir, 90);
    L.sun.target.updateMatrixWorld();
    // Dust in the air round him
    this.motes.u.uT.value += dt;
    this.motes.u.uLo.value.set(p.position.x > DEEP - 1 ? p.position.x - 5 : -0.5, 0, p.position.z - 20);
    this.motes.u.uSpan.value.set(10.5, 3.1, 24);
    this.motes.u.uK.value = indoors ? 0.25 : this.running ? 1.5 : 1;
    const k = this.beamK;
    k.t -= dt;
    if (k.t <= 0) {
      k.t = 0.2;
      // One through each bay of glass there is near him
      this.beams.list.length = 0;
      if (!indoors) {
        const b0 = Math.floor(this.ps / BAY);
        const s = SUN2;
        for (let b = Math.max(0, b0 - 3); b < Math.min(BAYS, b0 + 26); b++) {
          if ((b + 1) * BAY < this.front) continue;
          const wide = SECTIONS.find((q) => b >= q.at && b < q.at + q.n)!;
          const run = this.wallAt(wide, b) ? 4 : 7.5;
          for (const h of [0, 1]) {
            const z = -(b * BAY + 0.75 + h * 1.5);
            const a = V(0.05, h ? 2.2 : 1.35, z);
            const e = a.clone().addScaledVector(s, run / s.x);
            this.beams.add(a, e, 0.5, 0.62, 0xffb070, this.running ? 0.5 : 0.36);
          }
        }
        for (const h of this.level.skyHoles) {
          const H = h.position;
          if (!h.visible || Math.abs(-H.z - this.ps) > 60) continue;
          this.beams.add(V(H.x, 3.8, H.z), V(H.x + 1.0, 0.05, H.z + 1.9), 1.2, 1.7, 0xffdcb4, 0.85);
        }
        // In at a hole through that wall, the way the round that made it came: on to where it went
        for (const h of this.bullets.list) {
          if (!h?.shaft || Math.abs(-h.at.z - this.ps) > 26) continue;
          const d = h.dir;
          const far = Math.min((DEEP - 0.1 - h.at.x) / Math.max(0.05, d.x), d.y < -0.01 ? (h.at.y - 0.03) / -d.y : 99, 7);
          const sink = -sagAt(h.at.z);
          this.beams.add(h.at.clone().setY(h.at.y + sink), h.at.clone().addScaledVector(d, far).setY(h.at.y + d.y * far + sink), 0.045, 0.11, 0xffd6a0, 0.95);
        }
        for (const g of this.glows) for (const x of [1.4, 3.8, 6.2, 8.6]) this.beams.add(V(x, -0.7, -g.s), V(x + 0.1, 2.1, -g.s), 1.3, 1.6, 0xff7a2a, 0.5 * clamp(g.t, 0, 1));
      }
    }
    this.beams.update(dt);
    L.sky.position.set(0, 0, 0);
  }
  private readonly beamK = { t: 0 };
  /** What's under it all, and where it's been. */
  private dust!: CollapseDust;

  // ================================================================ his guns

  private updateAmmoHud(): void {
    this.hud.setAmmoPair(this.ammo.l, this.ammo.r, UZI_MAG, this.uzis.reloadT >= 0, 'UZIS');
  }

  private dryClick(s: UziSide): void {
    this.ctx.audio.dryFire();
    this.uzis.dry(s);
    this.cd[s] = Math.max(this.cd[s], 0.2);
  }

  private updateGuns(dt: number, canFire: boolean): void {
    const { input } = this.ctx;
    for (const s of ['l', 'r'] as UziSide[]) {
      this.cd[s] -= dt;
      this.retFlash[s] = Math.max(0, this.retFlash[s] - dt * 8);
    }
    if (this.reloadPending && this.uzis.reloadT < 0) {
      this.reloadPending = false;
      this.ammo.l = this.ammo.r = UZI_MAG;
    }
    let reloading = this.uzis.reloadT >= 0;
    if (canFire && !reloading && input.wasPressed('KeyR') && (this.ammo.l < UZI_MAG || this.ammo.r < UZI_MAG)) {
      this.reload();
      reloading = true;
    }
    const want: Record<UziSide, boolean> = { l: canFire && input.mouseHeld, r: canFire && input.rightHeld };
    this.uzis.triggers.l = want.l;
    this.uzis.triggers.r = want.r;
    if (!reloading && (want.l || want.r) && this.ammo.l <= 0 && this.ammo.r <= 0) {
      this.reload();
      reloading = true;
    }
    let firing = false;
    for (const s of ['l', 'r'] as UziSide[]) {
      const pulled = want[s] && !this.held[s];
      this.held[s] = want[s];
      if (!want[s] || reloading) continue;
      if (this.ammo[s] <= 0) {
        if (pulled) this.dryClick(s);
        continue;
      }
      firing = true;
      while (this.cd[s] <= 0) {
        if (this.ammo[s] <= 0) {
          this.dryClick(s);
          break;
        }
        this.cd[s] += 1 / UZI_RATE;
        this.fireOne(s);
      }
    }
    if (!firing) for (const s of ['l', 'r'] as UziSide[]) this.cd[s] = Math.max(this.cd[s], 0);
    this.heat = firing ? Math.min(1, this.heat + dt * 1.6) : Math.max(0, this.heat - dt * 3);
    const r = 17 + this.heat * 14 + Math.max(this.retFlash.l, this.retFlash.r) * 3;
    const st = this.ring.style;
    st.width = st.height = `${r * 2}px`;
    st.left = st.top = `${-r - 2}px`;
    this.ring.classList.toggle('hot', this.retFlash.l > 0.3 || this.retFlash.r > 0.3);
    this.updateAmmoHud();
  }

  private fireOne(s: UziSide): void {
    const p = this.player;
    const { audio, bus } = this.ctx;
    this.uzis.fire(s);
    CameraFX.kick('uzi');
    this.retFlash[s] = 1;
    this.ammo[s]--;
    const sp = 0.01 + this.heat * 0.03 + Math.min(1, p.currentSpeed / 6.6) * 0.015;
    const dir = p.camera.getWorldDirection(V());
    dir.x += (R() - 0.5) * sp * 2;
    dir.y += (R() - 0.5) * sp * 2;
    dir.z += (R() - 0.5) * sp * 2;
    dir.normalize();
    this.impactDust = true;
    const eye = p.eyePosition();
    const end = this.castBullet(eye, dir, null);
    this.impactDust = false;
    // (his own go through the glass too)
    const u = -eye.x / Math.min(-1e-4, dir.x);
    if (dir.x < 0 && u < eye.distanceTo(end) + 0.4) {
      const y = eye.y + dir.y * u;
      const z = eye.z + dir.z * u;
      if (y > 0.1 && y < 2.8 && z < 0) this.breakPane(Math.floor(-z / 1.5), dir);
    }
    const muzzle = this.uzis.muzzleWorld(s);
    if (this.ammo[s] % 2 === 0) this.particles.tracer(muzzle, end, 0xffd9a0);
    this.flashPool.flash(muzzle, 4);
    audio.uziShot(s === 'l' ? -0.4 : 0.4);
    bus.emit(Events.Sound, { position: p.position.clone(), radius: 30, kind: 'gunshot' });
    p.pitch += 0.002 + R() * 0.0011;
    p.yaw += (s === 'l' ? 1 : -1) * 0.0007 + (R() - 0.5) * 0.0012;
  }

  private reload(): void {
    if (this.uzis.reloadT >= 0) return;
    this.uzis.startReload();
    this.reloadPending = true;
    const a = this.ctx.audio;
    const T = DualUziViewmodel.RELOAD;
    const B = DualUziViewmodel.BEAT;
    this.later(T * B.drop, () => a.magStrike());
    this.later(T * B.slam, () => a.magStrike());
    this.later(T * (B.slam + 0.025), () => a.magStrike());
    this.later(T * (B.hookR + 0.02), () => a.boltBack());
    this.later(T * B.rackR, () => a.boltForward());
    this.later(T * (B.hookL + 0.02), () => a.boltBack());
    this.later(T * B.rackL, () => a.boltForward());
  }

  // ================================================================ every frame

  /** What there is round him to walk into. */
  private around(): Collider[] {
    const b = clamp(Math.floor(this.ps / BAY), 0, BAYS - 1);
    if (this.near.length && b === this.nearAt) return this.near;
    this.nearAt = b;
    this.near = [...this.loose];
    for (let i = Math.max(0, b - 2); i <= Math.min(BAYS - 1, b + 2); i++) this.near.push(...this.level.byBay[i]);
    return this.near;
  }
  private nearAt = -1;

  protected solids(): Collider[] {
    return this.around();
  }

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    if (this.warmLeft > 0) {
      input.endFrame();
      return;
    }
    const p = this.player;
    const L = this.level;
    this.t += dt;
    this.phaseT += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at > this.t) continue;
      const fn = this.timers[i].fn;
      this.timers.splice(i, 1);
      if (!this.dead) fn();
    }
    const playable = p.alive && !this.dead && !p.cinematic;
    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    while (this.beats.length && this.beats[0].s <= this.ps && p.alive && this.fallT < 0) this.beats.shift()!.fn();

    // ---- The door he came in by, and the others
    const D = this.doorNow;
    if (D.in !== D.inTo) {
      // (shoved, and back on its closer)
      D.in += clamp(D.inTo - D.in, -dt * 1.1, dt * 3.2);
      L.halls.door.q.setFromEuler(new THREE.Euler(0, -HP - 1.62 * smooth(D.in), 0));
      L.kit.redraw(L.halls.door);
    }
    for (const d of L.doors) {
      if (d.open >= d.want || d.leaf.state !== STILL) continue;
      d.open = Math.min(1, d.open + dt * 5.5);
      d.leaf.q.setFromEuler(new THREE.Euler(0, -HP - (1 - (1 - d.open) ** 2) * 1.75, 0));
      L.kit.redraw(d.leaf);
    }
    for (const g of L.gates) {
      if (g.open >= g.want) continue;
      g.open = Math.min(1, g.open + dt * 4.6);
      const a = g.way * (1 - (1 - g.open) ** 2) * 1.68;
      g.leaves.forEach((l, i) => {
        if (l.state !== STILL) return;
        l.q.setFromEuler(new THREE.Euler(0, i ? g.ry + Math.PI - a : g.ry + a, 0));
        L.kit.redraw(l);
      });
    }
    D.stair += clamp(D.stairTo - D.stair, -dt * 3.4, dt * 9);
    L.stairDoor.rotation.y = -1.75 * smooth(D.stair);

    // ---- Him
    if (this.phase === 'blown') this.stepBlown(dt);
    else if (this.phase === 'top') this.stepTop(dt);
    else if (this.fallT >= 0 && p.alive) this.stepDrop(dt);
    else {
      if (this.back && p.alive) this.stepBack(dt);
      // Three steps in, his shoulder to it
      if (this.phase === 'door') p.position.x = HALL.far + 1.35 - 3.3 * smooth((this.t - 0.5) / 1.7);
      p.update(dt, this.around());
      if (this.phase === 'calm' && !this.seen && p.position.x < WALL_X - 0.4) {
        this.seen = true;
        this.later(0.7, () => {
          if (this.phase === 'calm' && !this.begun) this.say('RAVI', 'Now that\'s a view.', 1.2);
        });
      }
      if (p.alive && p.position.y < -1.1 && this.ps < END) this.goesDown();
      if (this.phase === 'stairs' && p.alive && p.position.z < TOP_DOOR_Z + 0.95) this.toTheRoof();
    }

    // ---- It
    this.stepNest();
    this.stepMiddle(dt);
    // (the slot its blades left, cooling)
    if (this.shipMode !== 'rotor' && kitLight.uCutIn.value.z > 0) kitLight.uCutIn.value.z = Math.max(0, kitLight.uCutIn.value.z - dt * 0.22);
    this.trails.update(dt);
    this.stepTips(dt);
    this.stepFront(dt);
    this.stepAmbient(dt);
    this.stepShip(dt);
    this.rockets.update(dt);
    this.stepFalls(dt);
    this.stepBits();
    this.stepMen(dt);
    this.tidy(dt);
    this.stepFires(dt);
    this.stepPlace(dt);
    for (const b of this.blades) {
      b.v.y -= 12 * dt;
      b.m.position.addScaledVector(b.v, dt);
      b.m.rotation.x += b.w.x * dt;
      b.m.rotation.y += b.w.y * dt;
      if (b.m.position.y < 0.05 && b.v.y < 0 && b.m.position.x > 0 && L.ground(b.m.position.x, b.m.position.z) > -1) {
        b.v.set(b.v.x * 0.5, -b.v.y * 0.3, b.v.z * 0.5);
        b.w.multiplyScalar(0.4);
      }
    }

    // ---- What's in his hands
    const canFire = playable && this.fallT < 0 && input.pointerLocked && !this.outOfHead;
    this.updateGuns(dt, canFire);
    const speed = p.currentSpeed;
    this.uzis.update(dt, { dx: p.lastMouseDX, dy: p.lastMouseDY }, this.t * (5 + speed * 1.4), speed);
    this.reticle.classList.toggle('on', this.uzis.raise > 0.5 && this.uzis.shown && p.alive);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.ring.classList.toggle('hit', this.hitFlash > 0);

    // ---- What it's like to be in it
    // (in at the broken glass, and out again, with everything light)
    this.wind.set(this.running ? 0.4 + Math.sin(this.t * 0.9) * 2.4 : this.wash * 0.6, 0, this.running ? -0.8 : 0);
    this.paper.update(dt, this.wind);
    this.shards.update(dt, this.wind);
    this.embers.update(dt, this.wind);
    L.kit.update(dt);
    const going = this.running || this.checkpoint > 1;
    this.dust.update(dt, this.ps, this.front, going && this.phase !== 'stairs' && this.phase !== 'top', this.t < 0.6);
    kitLight.uDust.value.w = this.dust.thick;
    const eye = p.camera.position;
    const deep = eye.x > -4 && this.dust.group.visible ? smooth((this.dust.top(eye.z) + (this.fallT >= 0 ? 4.6 : 2.6) - eye.y) / 2.4) : 0;
    this.dust.within(deep, p.camera.aspect);
    if (this.fallT >= 0) L.kit.group.visible = this.dust.group.visible = L.sky.visible = deep < 1;
    burnsNear(p.position.z + 30, p.position.z - 60);
    L.kit.only(this.phase === 'door' || (this.phase === 'calm' && p.position.x > HALL.x1 + 0.4) ? (this.inPassage ??= L.halls.first()) : null);
    L.kit.look(p.position.z, going ? -this.front : 1e9, p.camera, this.dust.thick >= 1 ? -this.front + 27 : 1e9);
    // (now, not next time round: he can turn right about between one frame and the next)
    L.kit.flush();
    this.stepLight(dt);
    const close = this.running && this.phase === 'run' ? clamp(1 - (this.ps - this.front - 3) / 14, 0, 1) : 0;
    this.rumble?.set(this.phase === 'run' && this.running ? 0.5 + close * 0.7 : this.phase === 'blown' ? 1 : 0);
    this.air?.set(this.fallT >= 0 ? 1 : this.running && this.phase === 'run' ? 0.35 : this.wash * 0.15);
    this.shake = Math.max(this.shake - dt * 2.6, close * 0.35);
    this.edgeEl.style.opacity = (close * close * 0.8).toFixed(3);
    this.flashK = Math.max(0, this.flashK - dt * 3.4);
    this.flashEl.style.opacity = this.flashK.toFixed(3);
    this.caption.update(dt);
    const cam = p.camera;
    if (Math.abs(cam.fov - 74 * this.zoom) > 0.01) {
      cam.fov = 74 * this.zoom;
      cam.updateProjectionMatrix();
    }
    if (p.alive && !p.cinematic && this.phase === 'run') cam.rotation.z += this.lean + Math.sin(this.t * 6.5) * this.heave * this.heave * 0.018;
    if (this.shake > 0.01 && p.alive) {
      const k = this.shake * 0.045;
      cam.position.x += (R() - 0.5) * k;
      cam.position.y += (R() - 0.5) * k;
      this.camRoll += ((R() - 0.5) * this.shake * 0.05 - this.camRoll) * 0.4;
      cam.rotation.z += this.camRoll;
    }
    this.hud.setHealth(p.health, p.regenProgress);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    input.endFrame();
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (this.warmLeft > 0) {
      const kit = this.level.kit;
      const step = 4 - this.warmLeft--;
      // Every part of it, wherever it is, sent to the card before he can see
      this.uzis.shown = true;
      this.uzis.raise = 1;
      this.uzis.reloadT = step === 1 ? DualUziViewmodel.RELOAD * 0.5 : -1;
      this.uzis.update(0.016, { dx: 0, dy: 0 }, 0, 0);
      if (step === 0) {
        kit.flush(true);
        this.stepLight(0.3);
        const { tower } = this.level.halls;
        const was = tower.visible;
        tower.visible = true;
        this.warmUp(renderer, this.player.camera);
        tower.visible = was;
      } else {
        kit.look(this.player.position.z, -this.front, this.player.camera);
        kit.flush();
        renderer.render(this.scene, this.player.camera);
      }
      if (!this.warmLeft) {
        this.uzis.reloadT = -1;
        this.uzis.shown = this.phase !== 'door' && !this.back;
        if (!this.uzis.shown) this.uzis.raise = 0;
        this.uzis.update(0, { dx: 0, dy: 0 }, 0, 0);
      }
      return;
    }
    renderer.render(this.scene, this.player.camera);
  }
}
