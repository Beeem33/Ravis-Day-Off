import * as THREE from 'three';
import { Supplies } from '../core/Supplies';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { AlienSong } from '../core/AlienSong';
import {
  Level16Builder,
  type Level16Data,
  type TreeTrunk,
  groundY,
  inLake,
  inCave,
  outside,
  valleyX,
  WATER_Y,
  CLIFF_Z,
  MASSIF,
  ARENA,
  MEADOW,
  PONDS,
  HILL,
  DENS,
  CAVE_MOUTH_Z,
  LAKE_BED,
  CEIL_Y,
  inChasm,
  PILLARS
} from '../environment/Level16Builder';
import { Level16CaveBuilder, caveGround, caveConfine, caveNormal, caveFloor, caveRoof, caveOffAxis, caveRoofMap, WAY_OUT, type CaveExtras } from '../environment/Level16CaveBuilder';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { KnifeTwirlViewmodel, karambit, GRIP_HOLD } from '../entities/KnifeTwirlViewmodel';
import { Arsenal, loadoutFor } from '../entities/Arsenal';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { hideInventory } from '../ui/InventoryUI';
import { FPSHUD } from '../ui/FPSHUD';
import { FirstPersonArms, HAND, RaviVisual, grip, mixGrip, type Grip } from '../entities/RaviVisual';
import { GateHand } from '../entities/GateHand';
import { keycard } from '../environment/AlienGate';
import { wallOver } from '../environment/AlienCrag';
import { dressSuit } from '../entities/SuitDress';
import { Hound, SpiderBoss, MawTrap, GlowShots, Droplets, grabberHead, wetFlesh, rawStump, KIND_GLOW, type GlowShot } from '../entities/AlienCreatures';
import { AlienBlaster } from '../entities/AlienBlaster';
import { GrabRig, SLAM_HURT, SLAM_KILL, type GrabContact, type GrabWorld } from '../entities/GrabRig';
import { GrabTongue } from '../entities/GrabTongue';
import { AIR, airOn, clearAir } from '../environment/AlienAir';
import { TrackerTablet } from '../entities/TrackerTablet';
import { SwimArms } from '../entities/SwimArms';
import { PanicArms } from '../entities/PanicArms';
import { StruggleArms } from '../entities/StruggleArms';
import { pistolProp, shotgunProp, rifleProp } from '../entities/RaviRagdoll';
import type { RaviRig } from '../entities/RaviVisual';
import { dressSuitBody } from '../entities/SuitDress';
import type { HelmetBreath } from '../core/AudioManager';
import { HelmetVisor } from '../ui/HelmetVisor';
import { FisheyeLens } from '../fx/FisheyeLens';
import { AcidBubbles } from '../fx/AcidBubbles';
import { puddleMaterial } from '../fx/AcidPuddle';
import { Controls } from '../core/Controls';
import type { Enemy } from '../entities/Enemy';
import { HoundRagdoll } from '../entities/HoundRagdoll';
import { Crawler } from '../entities/Crawler';
import { Spiderling, SpiderlingRagdoll } from '../entities/Spiderling';
import { AlienReticle } from '../ui/AlienReticle';
import { Colognes } from '../entities/Colognes';

/**
 * Level16Scene — the far side.
 *
 *  1. The station: he comes to in a little survey station, in the suit. A
 *     button by the door lifts it, and there's the planet.
 *  2. The canyon: a crashed drone in a meadow, smoke going up, its beacon
 *     blinking; the tracker in the sponge beside it. Hounds come out of the
 *     trees on the way; maws lie open in the ground.
 *  3. A cliff — over it with the pressure shotgun; the massif, and under it
 *     through the lake, the suit's lamp on.
 *  4. The big one in its clearing: it lobs acid, sprays it, reaches for him
 *     with its grabber, tears trees up and drags them at him. Kill it, take
 *     both its cannons (E): the acid on his right arm, the grabber on his left.
 *  5. The cave in the canyon's end wall, and the portal at the back of it.
 */

type Phase = 'play' | 'intro' | 'harvest' | 'end';

/**
 * The world the scene plays in, asked through here so the one scene can play
 * both parts of the level: the canyon (part one) and the cave (part two).
 */
export interface World16 {
  groundY(x: number, z: number): number;
  inLake(x: number, z: number): boolean;
  inCave(x: number, z: number): boolean;
  outside(x: number, z: number): number;
  /** Inside rock at this point (the cave's walls and roof, for shots). */
  solid(x: number, y: number, z: number): boolean;
  /** Pushed back inside the walls (the cave's): true if it had to be. */
  confine(p: THREE.Vector3, r: number): boolean;
  /** Which way the ground or rock faces at a point on it. */
  normal(x: number, y: number, z: number): THREE.Vector3;
  /** The floor only (what a shot can hit by height alone; the cave's walls are its rock mesh). */
  floorY(x: number, z: number): number;
}
/** The slope of a height function at (x, z). */
function slopeNormal(f: (x: number, z: number) => number, x: number, z: number): THREE.Vector3 {
  const e = 0.3;
  return new THREE.Vector3(f(x - e, z) - f(x + e, z), 2 * e, f(x, z - e) - f(x, z + e)).normalize();
}
const CANYON: World16 = { groundY, inLake, inCave, outside, solid: () => false, confine: () => false, normal: (x, _y, z) => slopeNormal(groundY, x, z), floorY: groundY };
// (the cave's walls and roof are hit as the rock that's drawn, its mesh, not a smooth outline of it
// that stands in front of the rock in places: shots, swings and splats find what you can see)
const CAVE: World16 = { groundY: caveGround, inLake: () => false, inCave: () => true, outside: () => -1, solid: () => false, confine: caveConfine, normal: caveNormal, floorY: caveFloor };
const W: World16 = { ...CANYON };
type BossMove = 'idle' | 'mortar' | 'spray' | 'grab' | 'tree' | 'brood' | 'stagger';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
const SWIM_DEPTH = 1.25;
/** Under his sprint (6.6), over his walk: he can get away, but not by strolling. */
const HOUND_SPEED = 4.8;
/** The big one's fight: "Dark Cinematic" by leberch (from the top once, then round on the bar). */
const BOSS_SONG: [url: string, loopStart: number, loopEnd: number] = ['audio/dark-cinematic.mp3', 26.39, 118];
/** The boss's acid pools, and the rings that warn of them: the same size. */
const PUDDLE_R = 1.9;
/** A hound on the grabber: how far its body stands off what it's swung into. */
const HELD_R = 0.45;
/** How far out in front of him a hound's held (they're longer than a man), and how high its middle is off its feet. */
const HOUND_OUT = 4.2;
const HOUND_MID = 0.72;
/** How fast what's out of the big one's sacs comes at him (m/s): slower than he walks (4.3), so he can always back away from it. */
const SPIDERLING_SPEED = 3.5;
/** What acid turns a body as it dies in it. */
const ACID_GREEN = new THREE.Color(0x8cff2a);
const ACID_GLOW = new THREE.Color(0x2f8a08);
const BOSS_NAME = 'THE MAW';
const ALIEN_BLOOD = 0x9ad02a;
const BOSS_BLOOD = 0x9a2a6a;
const ACID = KIND_GLOW.acid;
/** Acid globs fall this hard. */
export const ACID_G = 11;
/** F presses to tear free of its grabber. */
const BREAK_FREE = 10;
/** A hound on the tongue hangs by its front end. */
const NOSE_UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.42);

export interface Hit {
  dist: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  kind: 'terrain' | 'world' | 'trunk' | 'hound' | 'boss' | 'trap' | 'tongue' | 'spider';
  hound?: Hound;
  spider?: Spiderling;
  trap?: MawTrap;
  head?: boolean;
  /** The mesh, for a hit on the world. */
  obj?: THREE.Object3D;
}

export interface Pack {
  trigger: number;
  at: { x: number; z: number }[];
  spawned: boolean;
  needs?: 'tablet';
}

/** A pool of acid on the ground: it eats whatever stands in it, then dries away. */
interface Puddle {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  x: number;
  z: number;
  y: number;
  r: number;
  life: number;
  max: number;
  enemy: boolean;
  /** For Ravi's hurt in it: time since the last burn. */
  burn: number;
}

/** A warning ring where a glob is going to come down. */
interface Marker {
  mesh: THREE.Mesh;
  t: number;
  land: number;
  r: number;
}

/** A tongue: the grabber's, his or the big one's — a stretch of flesh with a mouth on the end. */
// ================================================================ the harvest

/** Left hand closed round something thick (the cannon's barrel). */
const L_HOLD = grip([-0.024, -0.004, 0.07], [-0.08, 0.04, -1], [1, 0, -0.1], [-0.3, -0.4, 0.86], {
  fingers: [[52, 66, 40], [56, 70, 42], [58, 72, 42], [60, 72, 42]],
  thumb: [0.4, 0.55, 0.45]
});
const L_OPEN = grip([-0.03, -0.004, 0.075], [-0.06, 0.12, -1], [0.9, 0.42, -0.1], [-0.3, -0.4, 0.86], {
  fingers: [[10, 14, 8], [10, 14, 8], [12, 16, 10], [16, 20, 12]],
  thumb: [0.05, 0.12, 0.1],
  spread: 5
});

/** His hands for the cutting: the karambit in his right, his left holding the thing still. */
export class HarvestHands {
  readonly knifeRoot = new THREE.Group();
  readonly knifeHand = new THREE.Group();
  readonly leftRoot = new THREE.Group();
  readonly leftHand = new THREE.Group();
  private knifeArms: FirstPersonArms;
  private leftArms: FirstPersonArms;

  constructor(camera: THREE.Camera) {
    camera.add(this.knifeRoot, this.leftRoot);
    this.knifeRoot.add(this.knifeHand);
    const k = karambit();
    const piv = new THREE.Group();
    piv.position.y = -0.064;
    k.rotation.y = Math.PI / 2;
    piv.add(k);
    this.knifeHand.add(piv);
    this.knifeArms = new FirstPersonArms(this.knifeRoot, camera).set('r', this.knifeHand, GRIP_HOLD);
    this.leftRoot.add(this.leftHand);
    this.leftArms = new FirstPersonArms(this.leftRoot, camera).set('l', this.leftHand, L_OPEN);
    // Leaning into it: his shoulders come forward
    this.knifeArms.shoulder('r', new THREE.Vector3(0.2, -0.3, -0.08));
    this.leftArms.shoulder('l', new THREE.Vector3(-0.2, -0.3, -0.08));
    this.knifeRoot.visible = false;
    this.leftRoot.visible = false;
  }

  /** The grip with his forearm leaving it the way it would, down and back to his own shoulder, however the hand's turned. */
  private hung(arms: FirstPersonArms, side: 'l' | 'r', hand: THREE.Object3D, g: Grip): Grip {
    return { ...g, toward: arms.forearm(side, hand, g.wrist, new THREE.Vector3(side === 'l' ? -0.5 : 0.5, -1, 0.1)) };
  }

  update(leftClosed: number): void {
    if (this.knifeRoot.visible) this.knifeArms.set('r', this.knifeHand, this.hung(this.knifeArms, 'r', this.knifeHand, GRIP_HOLD)).update();
    if (this.leftRoot.visible) {
      this.leftArms.set('l', this.leftHand, this.hung(this.leftArms, 'l', this.leftHand, mixGrip(L_OPEN, L_HOLD, leftClosed)));
      this.leftArms.update();
    }
  }
}

// ================================================================ acid

// ================================================================ scene

export class Level16Scene extends CombatScene<Level16Data> {
  protected arsenal!: Arsenal;
  protected knife!: KnifeTwirlViewmodel;
  protected drink!: DrinkViewmodel;
  /** The two cannons on his arms: the acid on the right, the grabber on the left. */
  protected acidArm!: AlienBlaster;
  protected grabArm!: AlienBlaster;
  protected tablet!: TrackerTablet;
  /** Looking out through his helmet's visor. */
  protected visor!: HelmetVisor;
  protected breath!: HelmetBreath;
  protected lens = new FisheyeLens();
  /** His arms doing the breaststroke in the lake. */
  protected swimArms!: SwimArms;
  protected bubbles!: AcidBubbles;
  /** A floating key over the door button and over the tracker, until each is used. */
  protected keyMarks: { door: THREE.Sprite; tablet: THREE.Sprite; card: THREE.Sprite } | null = null;
  protected hands!: HarvestHands;
  protected hud!: FPSHUD;
  protected phase: Phase = 'play';
  protected phaseT = 0;
  protected t = 0;
  protected dead = false;
  protected checkpoint = 0;
  protected hounds: Hound[] = [];
  protected houndHits: THREE.Mesh[] = [];
  protected flung = new Map<Hound, THREE.Vector3>();
  /** Thrown off the grabber and not landed yet: it can't die of it. */
  protected thrown = new Set<Hound>();
  /** When the last slam into the rock was (one per contact, not one a frame). */
  protected slamAt = -9;
  protected slamHinted = false;
  /** Bodies dying in acid: going green, smoking. */
  protected greening: { root: THREE.Object3D; t: number; mats: { m: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; c0: THREE.Color; e0: THREE.Color | null }[] | null }[] = [];
  protected ragdolls: HoundRagdoll[] = [];
  /** Each hound's ragdoll (thrown and still alive, or dead), to hit again or stand it up. */
  protected houndRag = new Map<Hound, HoundRagdoll>();
  /** A thrown one's body's speed last frame: a sudden stop is it hitting something. */
  protected ragPrev = new Map<Hound, THREE.Vector3>();
  /** Getting back up off its side, from how it lay. */
  protected gettingUp = new Map<Hound, { q0: THREE.Quaternion; y0: number; t: number }>();
  /** The blood's colour in the spray: theirs is yellow-green. */
  protected bloodHue = 0.2;
  // ---- The spiderlings out of its sacs
  protected spiders: Spiderling[] = [];
  protected spiderHits: THREE.Mesh[] = [];
  protected spiderRags: SpiderlingRagdoll[] = [];
  protected broodHinted = false;
  // ---- An egg on the end of the grabber, coming in to be eaten
  protected eggGrab: { egg: { mesh: THREE.Object3D; at: THREE.Vector3; eaten: boolean }; stage: 'reel' | 'eat'; t: number; bites: number } | null = null;
  protected reticle: AlienReticle | null = null;
  protected reticleT = 0;
  protected reticleOn = false;
  /** One light for the chasm's pillars, moved to the one nearest him (a light per pillar is a light on every surface). */
  protected pillarLight: THREE.PointLight | null = null;
  /** The cave's eggs' glow: a few lights kept on the eggs nearest him. */
  protected eggLights: THREE.PointLight[] = [];
  protected eggLightT = 0;
  /** Walking in at the cave's mouth: seconds in (−1 not yet). */
  protected caveWalk = -1;
  /** Hounds that have been in acid: when they first touched it. Three seconds and they're gone. */
  protected acidFuse = new Map<Hound, number>();
  protected bloodPools: { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; r: number; t: number }[] = [];
  protected packs: Pack[] = [];
  protected traps: MawTrap[] = [];
  protected trapHits: THREE.Mesh[] = [];
  protected heldBy: MawTrap | null = null;
  protected heldBite = 0;
  // ---- the big one
  protected boss!: SpiderBoss;
  protected bossAwake = false;
  protected bossVel = new THREE.Vector3();
  protected bossSide = 1;
  protected bossSideT = 0;
  protected move: BossMove = 'idle';
  protected moveT = 0;
  protected moveI = 0;
  protected moveShots = 0;
  protected lastStomp = 0;
  protected bossTongue!: GrabTongue;
  protected tongueHit!: THREE.Mesh;
  protected tongueHp = 0;
  /** Its grabber has him: presses of F so far. */
  protected grabbed = false;
  protected presses = 0;
  /** A cave crawler has hold of him: how long, the next bite, his tries to tear free. */
  protected seizedBy: Crawler | null = null;
  protected seizeT = 0;
  protected seizeBite = 0;
  protected tearPresses = 0;
  protected seizeHinted = false;
  protected crawlerHinted = false;
  /** Didn't break free: up to its mouth, in, and eaten. */
  protected eating: {
    t: number;
    from: THREE.Vector3;
    /** He's dead (the very end). */
    done: boolean;
    /** Cut from his eyes to outside, where it's chewing on him. */
    cut: boolean;
    munches: number;
    lastChew: number;
    gun: THREE.Object3D | null;
    gunVel: THREE.Vector3;
    gunSpin: THREE.Vector3;
    gunDown: boolean;
    body: RaviRig | null;
    scream: { set(distance: number): void; stop(): void } | null;
    swallowed: boolean;
  } | null = null;
  /** His hands up in front of him, shoving at it and shaking. */
  protected panic!: PanicArms;
  /** His hands on a crawler that's on him. */
  protected struggle!: StruggleArms;
  /** The tracker's up (M toggles it). */
  protected tabletOn = false;
  protected eatFade: HTMLElement | null = null;
  protected wasSwimming = false;
  protected tree: {
    i: number;
    stage: 'reach' | 'wrap' | 'lift' | 'carry' | 'drag';
    t: number;
    from: THREE.Vector3;
    to: THREE.Vector3;
    dir: THREE.Vector3;
    hit: boolean;
    p0: THREE.Vector3;
    q0: THREE.Quaternion;
  } | null = null;
  protected treeCols: Collider[] = [];
  protected treeUsed: boolean[] = [];
  // ---- his arms
  protected tongue!: GrabTongue;
  protected holding: Hound | null = null;
  /** What the tongue's got hold of has weight: see GrabRig. */
  protected rig: GrabRig | null = null;
  protected rigWorld: GrabWorld | null = null;
  protected barrel = new THREE.Vector3(0, 0, -1);
  protected prey: Hound | null = null;
  protected whooshAt = -9;
  protected lmbWas = false;
  /** His alien arms work at a sprint too. */
  protected armsOnTheRun = false;
  protected acidShots!: GlowShots;
  protected bossAcid!: GlowShots;
  protected puddles: Puddle[] = [];
  protected markers: Marker[] = [];
  protected drops!: Droplets;
  protected acidLight!: THREE.PointLight;
  /** The acid arm's heat: each glob adds to it, it cools when he lets it be; full, and it's spent a while. */
  protected acidHeat = 0;
  /** The cave lamp's next stutter (s); below 0 it's stuttering. */
  protected lampFlicker = 8;
  /** Out of the cave: seconds since the roof started to go (−1 till it does), the noise of it, and whether he's been told there's a way. */
  protected exitT = -1;
  protected exitRumble: { set(k: number): void; stop(): void } | null = null;
  protected exitHinted = false;
  protected acidSpent = 0;
  protected acidIdle = 0;
  protected spentHinted = false;
  protected portalLight!: THREE.PointLight;
  protected lamp!: THREE.SpotLight;
  protected lampSpill!: THREE.PointLight;
  protected lampOn = 0;
  protected hasTablet = false;
  protected harvested = false;
  protected doorT = -1;
  protected underwater = false;
  protected swimHinted = false;
  protected cliffHinted = false;
  protected trapHinted = false;
  protected tabletHinted = 0;
  protected smokeT = 0;
  protected bubbleT = 0;
  protected hissT = 0;
  protected burnT = 0.5;
  protected shake = 0;
  protected flashT = 9;
  protected flash = 0;
  protected lastGrowl = -10;
  // ---- the harvest
  protected harvestOrder = [0, 1];
  protected harvestFrom = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  protected fallen: (THREE.Group | null)[] = [null, null];
  protected fallV: (THREE.Vector3 | null)[] = [null, null];
  /** Where he stands for the graft, which way the big one's lying (out of its mouth), where the cut-off heads land. */
  protected harvestSet: { out: THREE.Vector3; stand: THREE.Vector3; nest: THREE.Vector3[] } | null = null;
  protected gashes: THREE.Mesh[] = [];
  protected strands: THREE.Mesh[] = [];
  protected heldAt = new THREE.Vector3(-0.3, -0.6, -0.25);
  protected leapFrom: { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }[] = [];
  protected lastInside = new THREE.Vector3();
  protected nearCols: Collider[] = [];
  protected nearPool: Collider[] = [];
  protected nearAt = new THREE.Vector3(1e9, 0, 0);
  protected trunkGrid = new Map<string, TreeTrunk[]>();
  protected allCols: Collider[] = [];
  protected floorBody!: CANNON.Body;
  protected hemi!: THREE.HemisphereLight;
  protected moon!: THREE.DirectionalLight;
  protected ui!: HTMLElement;
  protected banner!: HTMLElement;
  protected fadeEl!: HTMLElement;
  protected letterbox!: HTMLElement;
  protected murk!: HTMLElement;
  protected vignette!: HTMLElement;
  protected hintEl!: HTMLElement;
  protected unsubs: (() => void)[] = [];
  protected keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  protected clickHandler = (): void => this.onClick();
  protected underLoop: { set(k: number): void; stop(): void } | null = null;
  protected static readonly FOG_AIR = new THREE.Color(0x1b1836);
  protected static readonly shown = new THREE.Color();
  protected static readonly FOG_CAVE = new THREE.Color(0x020204);
  /** Down in the long cave: not black, but near it, and blue. */
  protected static readonly FOG_DEEP = new THREE.Color(0x070a14);
  /** ...and at its way out, the moon in it. */
  protected static readonly FOG_OUT = new THREE.Color(0x1d2947);
  protected static readonly FOG_WATER = new THREE.Color(0x082a0e);
  protected static readonly HEMI = 1.6;
  protected static readonly MOON = 3.2;

  constructor(
    ctx: GameContext,
    protected from = 0,
    /** 1 the canyon; 2 the cave; 3 the sinkhole (its own scene, on this one). */
    protected part: 1 | 2 | 3 = 1
  ) {
    super(ctx);
  }

  // ============================================================ lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    RaviVisual.dressArms = dressSuit;
    // ...and all of him, for when he dies out here
    RaviVisual.dressBody = dressSuitBody;
    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = new THREE.FogExp2(Level16Scene.FOG_AIR.getHex(), 0.022);
    Object.assign(W, this.lie());
    this.level = this.makeLevel();
    const L = this.level;
    this.scene.add(L.group);
    // The trees round the clearing stand in the way until they're torn up
    for (const t of L.arenaTrees) {
      const c: Collider = { box: new THREE.Box3(V(t.x - 0.4, W.groundY(t.x, t.z) - 1, t.z - 0.4), V(t.x + 0.4, W.groundY(t.x, t.z) + 5, t.z + 0.4)) };
      L.colliders.push(c);
      this.treeCols.push(c);
      this.treeUsed.push(false);
    }
    // (in the cave, nothing but the rock itself: its walls as drawn, and its floor)
    this.world = this.createPhysicsWorld(this.inRock ? [] : L.colliders);
    HoundRagdoll.round = this.inRock;
    // (the rock wet and smooth: what lands on a wall slides off it, it doesn't stick)
    if (this.part === 2) this.world.defaultContactMaterial.friction = 0.12;
    if (this.inRock) {
      const C = L as Level16Data & Partial<CaveExtras>;
      if (C.caveTri) {
        const rock = new CANNON.Body({ mass: 0, shape: new CANNON.Trimesh(Array.from(C.caveTri.pos), Array.from(C.caveTri.idx)) });
        rock.collisionFilterGroup = HoundRagdoll.ROCK;
        this.world.addBody(rock);
        // A limb starting clear of the rock may touch it; one that starts in it (a leg into a fold) mustn't
        HoundRagdoll.clear = (p) => this.clearOfRock(p);
      }
    }
    // Lighter gravity out here for everything that falls, as for him
    this.world.gravity.set(0, -12, 0);
    {
      const es = 2;
      const X0 = -150;
      const Z1 = 165;
      const nx = 151;
      const nz = 200;
      const data: number[][] = [];
      for (let i = 0; i < nx; i++) {
        const col: number[] = [];
        for (let j = 0; j < nz; j++) col.push(W.floorY(X0 + i * es, Z1 - j * es));
        data.push(col);
      }
      this.floorBody = new CANNON.Body({ mass: 0, shape: new CANNON.Heightfield(data, { elementSize: es }) });
      this.floorBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
      this.floorBody.position.set(X0, 0, Z1);
      this.world.addBody(this.floorBody);
    }
    for (const t of L.trunks) {
      const k = `${Math.floor(t.x / 8)},${Math.floor(t.z / 8)}`;
      let a = this.trunkGrid.get(k);
      if (!a) this.trunkGrid.set(k, (a = []));
      a.push(t);
    }
    for (let i = 0; i < 64; i++) this.nearPool.push({ box: new THREE.Box3() });

    this.checkpoint = Math.min(this.from, [7, 2, 8][this.part - 1]);

    const start = this.checkpointPose(this.checkpoint);
    this.player = new FPSPlayer(start.pos.clone(), start.yaw, input, audio, bus);
    // Lighter gravity out here: higher, floatier jumps
    this.player.gravity = 10.5;
    this.player.jumpSpeed = 5.4;
    this.player.ground = (x, z) => W.groundY(x, z);
    if (this.part === 1) {
      // The canyon's walls, its outcrops: not to be climbed, walked up or jumped up a ledge at a time
      this.player.steepSlides = true;
      // (bar the cliff across the canyon floor: that one he's meant to get up, the pressure gun throwing him at it)
      this.player.climbable = (x, z) => Math.abs(z - CLIFF_Z) < 2.5 && W.outside(x, z) < -0.5;
    } else if (this.part === 2) {
      // The cave's roof is rock: a jump, or the pressure gun's kick, stops with his head against it
      const C = this.level as Level16Data & Partial<CaveExtras>;
      if (C.caveTri) {
        const roof = caveRoofMap(C.caveTri);
        const r = 0.22;
        this.player.ceiling = (x, z) =>
          Math.min(roof(x, z), roof(x + r, z), roof(x - r, z), roof(x, z + r), roof(x, z - r)) - 0.1;
      }
    }
    this.player.camera.far = 1300;
    this.player.camera.updateProjectionMatrix();
    this.scene.add(this.player.camera);
    this.lastInside.copy(start.pos);
    this.ragdollOnDeath(() => (!this.arsenal.knifeActive && this.arsenal.held.stow < 0.5 ? this.arsenal.active : null));

    this.particles = new ParticleManager(this.scene);
    // (the ground here's violet-grey, and so's what comes up off it)
    Object.assign(this.particles.dustTint, this.part === 2 ? { r: 0.3, g: 0.29, b: 0.35 } : { r: 0.37, g: 0.36, b: 0.5 });
    this.flashPool = new MuzzleFlashPool(this.scene, 4);
    this.decals = new BloodDecalSystem(this.scene, { alien: true, lit: false });
    this.arsenal = new Arsenal(
      {
        player: this.player,
        audio,
        bus,
        world: this.world,
        particles: this.particles,
        castBullet: (o, d) => this.castBullet(o, d, null),
        addDebris: (m, b, life) => this.addDebris(m, b, life),
        dropMagazine: (p) => this.dropMagazine(p)
      },
      loadoutFor('hq'),
      'rifle'
    );
    const a = this.arsenal;
    a.give('quad');
    a.quadShells = 6;
    a.pressureOn = true;
    a.pressure = 1;
    a.hasKnife = true;
    a.equip('rifle', 0);
    a.onPressureShot = () => (this.shake = Math.max(this.shake, 0.5));
    this.knife = new KnifeTwirlViewmodel(this.player.camera);
    this.knife.onSlash = () => this.knifeSlash();
    this.knife.onCatch = () => audio.pocket();
    this.knife.stow = 1;
    this.drink = new DrinkViewmodel(this.player.camera);
    this.drink.onEvent = (e, i) => {
      if (e === 'crack') audio.canCrack();
      else if (e === 'gulp') audio.gulp(i);
      else if (e === 'heal') this.player.healFull();
      else if (e === 'crush') audio.canCrush();
      else if (e === 'toss') this.dropCan(this.drink.tossPose());
    };
    this.acidArm = new AlienBlaster(this.player.camera, 'r', 'acid');
    this.grabArm = new AlienBlaster(this.player.camera, 'l', 'grabber');
    this.tablet = new TrackerTablet(this.player.camera, L.mapCanvas, L.mapBounds);
    this.hands = new HarvestHands(this.player.camera);

    // ---- Light
    this.hemi = new THREE.HemisphereLight(0x7e86c4, 0x3a3048, Level16Scene.HEMI);
    // The star, low up the canyon ahead of him: what's coming at him is edged with it
    this.moon = new THREE.DirectionalLight(0xbcd8ff, Level16Scene.MOON);
    this.moon.position.copy(AIR.uAirSun.value).multiplyScalar(300);
    this.scene.add(this.hemi, this.moon, this.moon.target);
    if (this.part === 1) {
      // The great planet's light off the canyon walls behind him, so nothing's only an outline
      this.fill = new THREE.DirectionalLight(0xaeb0dc, 0);
      this.fill.position.set(-90, 130, 200);
      this.scene.add(this.fill, this.fill.target);
    }
    this.lamp = new THREE.SpotLight(0xe8f4ff, 0, 40, 0.55, 0.5, 1.2);
    // Out past his hands, so it lights what's ahead and not his own arms a foot from it
    this.lamp.position.set(0.05, 0.02, -0.95);
    this.lamp.target.position.set(0.02, -0.4, -9);
    this.player.camera.add(this.lamp, this.lamp.target);
    // The lamp's spill back on his own arms: soft, and only a metre
    this.lampSpill = new THREE.PointLight(0xdfe8ff, 0, 1.6, 1.2);
    this.lampSpill.position.set(0, 0.25, -0.15);
    this.player.camera.add(this.lampSpill);
    this.acidLight = new THREE.PointLight(ACID, 0, 9, 1.6);
    this.scene.add(this.acidLight);
    this.portalLight = new THREE.PointLight(0x6ae0ff, 6, 30, 1.3);
    // Part one's is out in front of the cave's mouth, lighting the arch and not the way in
    this.portalLight.position.copy(L.portal.at).add(this.part === 1 ? V(0, 3.2, 7) : V(0, 2.6, 1.5));
    if (this.part === 1) this.portalLight.distance = 55;
    // (the cave's is the moon, just in from its mouth)
    if (this.part === 2) {
      this.portalLight.color.setHex(0xa9c4ff);
      this.portalLight.position.add(V(0.8, 0.8, 1.5));
    }
    this.scene.add(this.portalLight);
    if (this.part === 1) {
      this.pillarLight = new THREE.PointLight(0x5affc0, 0, 12, 1.4);
      this.pillarLight.position.set(0, -500, 0);
      this.scene.add(this.pillarLight);
    }

    this.acidShots = new GlowShots(ACID, 0.09, ACID_G, 0.3, 30);
    this.bossAcid = new GlowShots(ACID, 0.17, ACID_G, 0.3, 160);
    this.drops = new Droplets(900);
    this.scene.add(this.acidShots.group, this.bossAcid.group, this.drops.points);
    this.buildPools();
    this.tongue = new GrabTongue(this.scene, 0.034, 1);
    this.tongue.barrel = this.barrel;
    this.bossTongue = new GrabTongue(this.scene, 0.09, 2.4);
    this.tongueHit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    this.tongueHit.userData.tongue = true;
    this.scene.add(this.tongueHit);

    // ---- The big one, waiting in its clearing; the packs; the maws
    this.boss = new SpiderBoss((x, z) => W.groundY(x, z));
    this.scene.add(this.boss.group);
    this.boss.place(ARENA.x, ARENA.z - 8, 0);
    const at = (z: number, dx: number): { x: number; z: number } => ({ x: valleyX(z) + dx, z });
    void at;
    // Out of a den: in a bunch just inside its mouth
    const den = (i: number, n: number): { x: number; z: number }[] => {
      const d = DENS[i];
      const side = V(Math.cos(d.yaw), 0, -Math.sin(d.yaw));
      const out = V(Math.sin(d.yaw), 0, Math.cos(d.yaw));
      return Array.from({ length: n }, (_, k) => {
        const p = d.inner.clone().addScaledVector(side, (k - (n - 1) / 2) * 0.7).addScaledVector(out, -(k % 2) * 0.6);
        return { x: p.x, z: p.z };
      });
    };
    this.packs = [
      { trigger: 121, at: [], spawned: true },
      { trigger: 26, at: den(0, 4), spawned: false, needs: 'tablet' },
      // (the last of them: once the big one's dead, nothing more comes, all the way to the cave)
      { trigger: -60, at: den(1, 4), spawned: false }
    ];
    this.introDone = this.checkpoint > 0;
    // The dead explorer's cologne
    if (this.part === 1)
      Colognes.place(this.scene, 'maw', L.note.cologne, 0.6, () => (this.player && this.player.alive && !this.player.cinematic ? this.player.camera : null));
    const done = [this.checkpoint >= 1, this.checkpoint >= 3, this.checkpoint >= 4];
    // (the first is the hill's pack: the cutscene brings those, so it's always "spawned")
    done.forEach((d, i) => (this.packs[i].spawned = this.packs[i].spawned || d));
    for (const s of L.trapSpots) {
      const m = new MawTrap();
      // Sat on the ground, tilted to its slope, not half sunk in it
      const e = 0.5;
      const n = V(W.groundY(s.x - e, s.z) - W.groundY(s.x + e, s.z), 2 * e, W.groundY(s.x, s.z - e) - W.groundY(s.x, s.z + e)).normalize();
      m.group.quaternion.setFromUnitVectors(V(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.random() * 6.28));
      m.group.position.set(s.x, s.y + 0.1, s.z);
      this.scene.add(m.group);
      this.traps.push(m);
      this.trapHits.push(m.hitbox);
    }

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.setCounter(null);
    this.hud.setAmmo(...a.ammoReadout());
    this.buildUI();
    // The HUD from the start: his health, and the prompts (it used to stay hidden until the boss fight's cutscene)
    this.hud.show();
    this.visor = new HelmetVisor(this.ctx.uiRoot);
    this.breath = audio.helmetBreath();
    audio.helmetGuns(true);
    this.swimArms = new SwimArms(this.player.camera);
    this.panic = new PanicArms(this.player.camera);
    this.struggle = new StruggleArms(this.player.camera);
    this.bubbles = new AcidBubbles(this.scene, {
      inWater: (x, z) => W.inLake(x, z),
      bed: (x, z) => Math.max(LAKE_BED - 0.4, W.groundY(x, z)),
      // Under the massif the water runs right up to the rock
      top: (x, z) => (x > MASSIF.x0 && x < MASSIF.x1 && z > MASSIF.z0 && z < MASSIF.z1 ? CEIL_Y : WATER_Y)
    });
    this.keyMarks = { door: Level16Scene.keyMarker(), tablet: Level16Scene.keyMarker(), card: Level16Scene.keyMarker() };
    this.scene.add(this.keyMarks.door, this.keyMarks.tablet, this.keyMarks.card);
    this.buildScout();
    if (this.checkpoint >= 1 || this.inRock) {
      this.openDoor(true);
      this.takeTablet(true);
    }
    if (this.part === 2) this.setupCave();
    else if (this.part === 3) this.setupWorld();
    else if (this.checkpoint >= 7) this.pastTheBoss();
    else if (this.checkpoint >= 5) this.besideTheBoss();
    // Every creature the packs still to come will bring, built now under the loading card
    // (a pack of four built on the frame he trips it was a tenth of a second's hitch)
    // and parked hidden in the scene, so the warm-up sends their meshes to the GPU too
    const toCome = this.packs.reduce((n, pk) => n + (pk.spawned ? 0 : pk.at.length), 0) + (this.part === 1 && !this.introDone ? 5 : 0); // (+ the hill's five)
    {
      for (let i = 0; i < toCome; i++) {
        const h = this.inRock ? new Crawler() : new Hound();
        h.group.position.set(0, -200, 0);
        h.group.visible = false;
        this.scene.add(h.group);
        this.packPool.push(h);
      }
    }
    // The creatures, and all the scene's own things, in the same air as the ground they're on
    airOn(this.scene, this.player.camera);

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.dead = true;
        this.hud.setBoss(null, 0);
        this.release();
        this.grabbed = false;
      })
    );
    document.addEventListener('keydown', this.keyHandler);
    document.addEventListener('click', this.clickHandler);
    this.underLoop = audio.underwaterLoop();
    this.ambientSong(4);
    if (this.part === 1) audio.readyTrackMusic(...BOSS_SONG);

    this.player.camera.fov = 74;
    this.player.camera.updateProjectionMatrix();
    this.fadeEl.style.transition = 'opacity 1.6s';
    this.later(0.05, () => (this.fadeEl.style.opacity = '0'));
    // (from the big one's clearing on, setting that up has said what's next)
    if (this.part === 1 && this.checkpoint < 5) this.setObjective(this.checkpoint === 0 ? 'RELEASE THE STATION DOOR' : 'FOLLOW THE TRACKER — [M]');
    input.requestPointerLock();
  }

  exit(): void {
    this.closeNote();
    RaviVisual.dressArms = null;
    RaviVisual.dressBody = null;
    this.eatFade?.remove();
    this.visor?.dispose();
    this.exitRumble?.stop();
    this.lens.dispose();
    this.breath?.stop();
    this.ctx.audio.helmetGuns(false);
    this.swimArms?.dispose();
    this.panic?.dispose();
    this.struggle?.dispose();
    this.eating?.scream?.stop();
    this.bubbles?.dispose();
    this.ctx.audio.stopTrackMusic(0.8);
    this.underLoop?.stop();
    for (const u of this.unsubs) u();
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('click', this.clickHandler);
    this.hud.destroy();
    hideInventory();
    this.flashPool.dispose();
    this.reticle?.dispose();
    this.ui.remove();
    this.level.dispose?.();
    // Everything this level made for itself, off the card: it's all made again if he comes back
    const mats = new Set<THREE.Material>();
    this.level.group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose();
      for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mats.add(x);
    });
    for (const m of mats) {
      for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) (v as THREE.Texture).dispose();
      m.dispose();
    }
    // And everyone and everything else in it: him, his guns, the creatures. (Whatever of it's shared with other levels goes back
    // up by itself when it's next drawn. Their shaders are kept: compiling them's most of what a retry would wait for.)
    const pictures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      for (const x of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) for (const v of Object.values(x)) if (v && (v as THREE.Texture).isTexture) pictures.add(v as THREE.Texture);
    });
    for (const t of pictures) t.dispose();
    clearAir();
  }

  // ---- What another place under the same sky changes (SinkholeScene)

  /** Walled and roofed in rock (the cave; the sinkhole). */
  protected get inRock(): boolean {
    return this.part !== 1;
  }
  protected lie(): World16 {
    return this.part === 2 ? CAVE : CANYON;
  }
  protected makeLevel(): Level16Data {
    return this.part === 2 ? new Level16CaveBuilder().build() : new Level16Builder().build();
  }
  /** Is this point well inside the open, off the rock (for a loose limb to start touching it)? */
  protected clearOfRock(p: THREE.Vector3): boolean {
    const a = caveOffAxis(p.x, p.z);
    return a.d < a.w * 0.9 && p.y > caveFloor(p.x, p.z) - 0.05 && p.y < caveRoof(p.x, p.z) - 0.5;
  }
  protected setupWorld(): void {}
  /** Just before he's moved. */
  protected beforeMove(_dt: number): void {}
  /** After everything else each frame. */
  protected updateWorld(_dt: number): void {}
  /** One of the creatures that's about its own business this frame, not his: true if it's been seen to. */
  protected ownBusiness(_h: Hound, _dt: number): boolean {
    return false;
  }
  /** One of them going from `g` to (x, z): would that be over an edge? */
  protected overEdge(x: number, z: number, g: THREE.Vector3): boolean {
    return this.part === 1 && inChasm(x, z) && !inChasm(g.x, g.z);
  }
  /** Something the tongue can take hold of and haul on, there under his aim (within `clear`). */
  protected gripAimed(_o: THREE.Vector3, _dir: THREE.Vector3, _clear: number): THREE.Vector3 | null {
    return null;
  }
  /** ...or there on the stretch it's just covered: taken hold of, if so. */
  protected gripTaken(_a: THREE.Vector3, _b: THREE.Vector3): boolean {
    return false;
  }
  /** How far the tongue goes. */
  protected reach = 26;

  protected checkpointPose(c: number): { pos: THREE.Vector3; yaw: number } {
    const at = (x: number, z: number, yaw: number): { pos: THREE.Vector3; yaw: number } => ({ pos: V(x, W.groundY(x, z), z), yaw });
    if (this.part === 2) return c >= 2 ? at(-3.2, -124, -0.15) : c >= 1 ? at(6, -54, 0) : this.level.start;
    switch (c) {
      case 1:
        return at(MEADOW.x - 2, MEADOW.z - 2, 0.2);
      case 2:
        return at(valleyX(CLIFF_Z - 4), CLIFF_Z - 4, 0);
      case 3:
        return at(0, -60, 0);
      case 4:
      case 5:
      case 6:
        return at(valleyX(-80), -80, 0);
      case 7:
        return at(valleyX(-142), -142, 0);
      default:
        return this.level.start;
    }
  }

  protected buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="l16-vig" style="position:absolute;inset:0;pointer-events:none;
        background:radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(4,0,10,0.62) 100%)"></div>
      <div class="l16-hurt" style="position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .15s;
        background:radial-gradient(ellipse at center, rgba(120,0,10,0) 40%, rgba(120,0,10,0.55) 100%)"></div>
      <div class="l16-murk" style="position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .25s;
        background:radial-gradient(ellipse at center, rgba(40,140,50,0.22) 0%, rgba(6,40,10,0.88) 100%)"></div>
      <div class="intro-letterbox open"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
      <div class="l16-hint" style="position:absolute;left:50%;bottom:17%;transform:translateX(-50%);color:#e8f0ea;font:bold 15px 'Courier New',monospace;
        letter-spacing:2px;text-shadow:0 0 6px #000,0 0 2px #000;opacity:0;transition:opacity .4s;pointer-events:none;text-align:center"></div>
      <div class="intro-fade" style="opacity:1"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.murk = el.querySelector('.l16-murk')!;
    this.vignette = el.querySelector('.l16-hurt')!;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.banner = el.querySelector('.intro-objective')!;
    this.hintEl = el.querySelector('.l16-hint')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
  }

  protected setObjective(text: string): void {
    if (this.banner.textContent === text) return;
    this.banner.textContent = text;
    this.banner.classList.remove('show');
    void this.banner.offsetWidth;
    if (text) this.banner.classList.add('show');
  }

  protected hintTimer = 0;
  protected hint(text: string, sec = 5): void {
    this.hintEl.textContent = text;
    this.hintEl.style.opacity = '1';
    this.hintTimer = sec;
  }

  protected cinema(on: boolean): void {
    this.letterbox.classList.toggle('open', !on);
    if (on) this.hud.hide();
    else this.hud.show();
  }

  protected get playable(): boolean {
    return this.phase === 'play' && this.player.alive;
  }

  protected solids(): Collider[] {
    return this.allCols.length ? this.allCols : this.level.colliders;
  }

  /** Something else has the prompt (a maw, its grabber): leave it be. */
  protected get promptBusy(): boolean {
    return !!this.heldBy || this.grabbed;
  }

  // ============================================================ frame

  /** Skippable: the pack coming over the hill, and the graft. */
  get cutscene(): boolean {
    return !this.dead && (this.phase === 'intro' || this.phase === 'harvest');
  }

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    this.t += dt;
    this.phaseT += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.t < this.timers[i].at) continue;
      const f = this.timers[i].fn;
      this.timers.splice(i, 1);
      f();
    }
    if (this.playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    const L = this.level;
    const p = this.player;
    const a = this.arsenal;

    const pos = p.position;
    const lake = W.inLake(pos.x, pos.z);
    p.swimming = p.alive && this.phase === 'play' && lake && pos.y < WATER_Y - SWIM_DEPTH && !this.heldBy && !this.grabbed;
    p.swimTop = WATER_Y - 1.45;
    this.underwater = W.inLake(p.camera.position.x, p.camera.position.z) && p.camera.position.y < WATER_Y - 0.02;
    if (p.swimming && !this.swimHinted) {
      this.swimHinted = true;
      this.ctx.audio.splash(true);
      this.splash(V(pos.x, WATER_Y, pos.z), 30);
      this.hint('SUIT LAMP ON — [W] SWIM WHERE YOU LOOK · [SPACE] UP · [C] DOWN', 7);
    }

    const free = this.playable && input.pointerLocked && !p.swimming;
    // M puts the tracker up, M again puts it away
    if (this.hasTablet && free && !this.drink.engaged && input.wasPressed('KeyM')) this.tabletOn = !this.tabletOn;
    if (!this.hasTablet || !free || this.drink.engaged) this.tabletOn = false;
    const wantTablet = this.tabletOn;
    if (input.wasPressed('KeyG') && free && !a.reloading && !this.knife.busy && !wantTablet) this.drink.start();
    if (!p.alive) this.drink.abort();
    const busy = this.phase !== 'play' || p.swimming || !!this.eating || this.drink.engaged || this.tablet.up > 0.05 || wantTablet || this.handsFull > 0;
    a.preUpdate(dt, input, { canSwitch: free && !this.knife.busy, busy, hold: this.phase === 'harvest' });
    const aiming = !busy && input.rightHeld && input.pointerLocked && this.playable && !a.reloading && !a.switching && !a.pressureArmed;
    p.aiming = aiming;

    if (this.phase === 'play' || this.dead) {
      this.refreshNear();
      this.beforeMove(dt);
      p.update(dt, this.allCols);
      this.keepInside();
    }
    this.updateTraps(dt);
    this.updateBossGrip(dt);
    this.updateEat(dt);

    // ---- Weapons: the guns, the knife, or the two alien arms
    const sideOut = a.knifeActive;
    const armsOut = sideOut && a.side === 'blaster';
    this.knife.stow = sideOut && a.side === 'knife' ? a.knifeStow : 1;
    if (this.phase !== 'harvest') {
      this.acidArm.stow = armsOut ? Math.max(this.handsFull, a.knifeStow) : 1;
      this.grabArm.stow = armsOut ? Math.max(this.handsFull, a.knifeStow) : 1;
    }
    const canFire = this.playable && input.pointerLocked && !busy;
    if (sideOut && a.side === 'knife' && a.knifeWanted && canFire && a.knifeStow < 0.15 && input.consumeClick() && this.knife.trick()) this.ctx.audio.punchSwish();
    if (armsOut) {
      input.consumeClick();
      this.updateArms(dt, canFire && (this.armsOnTheRun || !p.sprinting));
    } else if (this.tongue.state !== 'idle') this.retract(this.tongue);
    // (pressed while the tongue's still on its way back in: it goes again the moment it's home, if he's still holding)
    this.lmbWas = input.mouseHeld && (this.lmbWas || this.tongue.state !== 'back');
    this.knife.update(dt, p);
    if (this.phase !== 'harvest') {
      const out = this.tongue.state === 'out' || this.tongue.state === 'hold';
      this.grabArm.aim = out && !this.eggGrab ? this.tongue.tip : null;
      if (this.tongue.state !== 'hold') this.grabArm.drag = out ? 0.5 : 0;
      this.acidArm.update(dt, p);
      this.grabArm.update(dt, p);
    }
    a.updateViewmodels(dt, aiming);
    a.updateFire(dt, input, canFire, (r, m, re) => this.hud.setAmmo(r, m, re));
    this.hud.setAmmoShown(!a.knifeActive && !a.knifeWanted);
    this.hud.setPressure(a.pressureArmed ? a.pressure : null);
    this.drink.update(dt, p);
    this.tablet.update(dt, wantTablet, pos, p.yaw, L.portal.at, p.bob);
    this.swimArms.update(dt, p.swimming && p.alive, p.velocity.length());
    this.panic.update(dt);
    this.handsFull = Math.max(0, Math.min(1, this.handsFull + (this.gateHand?.busy || this.struggle.busy ? dt * (this.struggle.busy ? 9 : 5) : -dt * 3)));
    this.breath.update(dt, this.effort(), p.alive && !this.eating);
    this.visor.update(dt, this.breath.mist, p.lastMouseDX, p.lastMouseDY, p.bob.phase * Math.min(1, p.bob.amount * 1.5));
    // Up out of the lake: water running down the visor
    if (this.wasSwimming && !p.swimming && p.alive) this.visor.splash();
    this.wasSwimming = p.swimming;
    this.visor.visible = p.alive && !this.eating?.cut && !this.outOfHead; // the death camera, and the last of the cutscene, are out of his head
    this.bubbles.update(dt, pos);
    this.updateMarkers();
    if (this.phase === 'play') {
      const targetFov = 74 - a.zoomFov;
      if (Math.abs(p.camera.fov - targetFov) > 0.01) {
        p.camera.fov = targetFov;
        p.camera.updateProjectionMatrix();
      }
    }
    this.hud.setAiming(a.aimBlend > 0.5 || this.reticleOn);
    this.updateReticle(dt, armsOut && this.playable && !p.swimming);

    // ---- The route
    this.updateDoor(dt);
    this.updateTabletPickup(dt);
    this.updatePacks();
    this.updateHounds(dt);
    this.updateSeize(dt);
    this.struggle.update(dt);
    this.updateSpiders(dt);
    this.updateLocalLights(dt);
    this.updateBoss(dt);
    this.updateTongues(dt);
    this.updateAcid(dt);
    this.updateGreening(dt);
    this.updateHarvestPrompt();
    this.updateNote();
    if (this.inRock) this.updateCave(dt);
    if (this.phase === 'play') this.maybeIntro();
    if (this.phase === 'intro') this.updateIntro(dt);
    if (this.phase === 'harvest') this.updateHarvest(dt);
    this.updatePortal(dt);
    this.updateCheckpoints();
    this.updateHints(dt);

    this.updateAtmosphere(dt);
    this.drops.update(dt, (x, z) => W.groundY(x, z));
    this.hud.setHealth(p.health, p.regenProgress);
    this.updateDebris(dt);
    for (let i = this.ragdolls.length - 1; i >= 0; i--) {
      const rd = this.ragdolls[i];
      // In the cave: anything that's got through the rock (thrown hard at a thin wall) comes back in
      if (this.part === 2 && !rd.done) {
        const tp = rd.torsoAt(new THREE.Vector3());
        const ax = caveOffAxis(tp.x, tp.z);
        const fl = caveFloor(tp.x, tp.z);
        if (ax.d > ax.w * 1.15 + 0.3) {
          const k = (ax.w * 0.9) / ax.d;
          rd.nudge(V(ax.cx + (tp.x - ax.cx) * k - tp.x, 0, ax.cz + (tp.z - ax.cz) * k - tp.z));
        }
        if (tp.y < fl - 0.15) rd.nudge(V(0, fl + 0.3 - tp.y, 0));
      }
      rd.update(dt);
      if (rd.done) this.ragdolls.splice(i, 1);
    }
    this.updateWorld(dt);
    this.updateBloodPools(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.acidLight.intensity = Math.max(0, this.acidLight.intensity - dt * 50);
    this.world.step(1 / 60, dt, 3);
    this.applyShake(dt);
    input.endFrame();
  }

  protected refreshNear(): void {
    const p = this.player.position;
    if (this.nearAt.distanceToSquared(p) > 1 || this.allCols.length === 0) {
      this.nearAt.copy(p);
      this.nearCols.length = 0;
      const cx = Math.floor(p.x / 8);
      const cz = Math.floor(p.z / 8);
      let n = 0;
      for (let i = cx - 1; i <= cx + 1; i++)
        for (let j = cz - 1; j <= cz + 1; j++) {
          for (const t of this.trunkGrid.get(`${i},${j}`) ?? []) {
            if (n >= this.nearPool.length) break;
            if (Math.hypot(t.x - p.x, t.z - p.z) > 6 + t.r) continue;
            const c = this.nearPool[n++];
            const r = t.r * 0.85;
            const y = W.groundY(t.x, t.z);
            c.box.min.set(t.x - r, y - 1, t.z - r);
            c.box.max.set(t.x + r, y + t.h, t.z + r);
            this.nearCols.push(c);
          }
        }
      this.allCols = this.level.colliders.concat(this.nearCols);
    }
  }

  /** How hard he's breathing: fighting for his life, running or swimming, or just walking about. */
  protected effort(): number {
    const p = this.player;
    const by = (g: THREE.Object3D, r: number): boolean => g.position.distanceToSquared(p.position) < r * r;
    const fight =
      this.grabbed ||
      !!this.heldBy ||
      !!this.seizedBy ||
      (this.bossAwake && this.boss.alive) ||
      this.spiders.some((s) => s.alive) ||
      this.hounds.some((h) => h.alive && h.state !== 'lurk' && by(h.group, 34));
    return fight ? 1 : p.sprinting || p.swimming ? 0.45 : 0;
  }

  protected keepInside(): void {
    const p = this.player;
    if (!p.alive) return;
    const pos = p.position;
    if (this.inRock) {
      W.confine(pos, 0.38);
      return;
    }
    // Off the rock of the walls: pushed back out of it the way it faces, so he slides along
    for (let k = 0; k < 3 && !W.inCave(pos.x, pos.z); k++) {
      const over = wallOver(pos.x, pos.z, pos.y);
      if (over <= 0) break;
      const e = 0.4;
      const gx = W.outside(pos.x + e, pos.z) - W.outside(pos.x - e, pos.z);
      const gz = W.outside(pos.x, pos.z + e) - W.outside(pos.x, pos.z - e);
      const l = Math.hypot(gx, gz) || 1;
      pos.x -= (gx / l) * over;
      pos.z -= (gz / l) * over;
      const v = p.velocity.x * gx + p.velocity.z * gz;
      if (v > 0) {
        p.velocity.x -= (v * gx) / (l * l);
        p.velocity.z -= (v * gz) / (l * l);
      }
    }
    if (W.inCave(pos.x, pos.z) || W.outside(pos.x, pos.z) < 0.6) {
      this.lastInside.copy(pos);
      return;
    }
    pos.x = this.lastInside.x;
    pos.z = this.lastInside.z;
    p.velocity.x = 0;
    p.velocity.z = 0;
    p.boost.set(0, 0, 0);
  }

  // ============================================================ the markers

  /** A key, floating: "E" in a rounded box with a little arrow under it, always drawn on top. */
  protected static keyMarker(): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 160;
    const g = c.getContext('2d')!;
    const key = Controls.label('E');
    g.fillStyle = 'rgba(10, 14, 12, 0.75)';
    g.strokeStyle = '#7dffb0';
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(14, 10, 100, 100, 18);
    g.fill();
    g.stroke();
    g.fillStyle = '#e8fff0';
    g.font = `bold ${key.length > 2 ? 34 : 64}px "Courier New", monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(key, 64, 62);
    g.fillStyle = '#7dffb0';
    g.beginPath();
    g.moveTo(44, 122);
    g.lineTo(84, 122);
    g.lineTo(64, 150);
    g.closePath();
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }));
    s.renderOrder = 999;
    s.scale.set(0.32, 0.4, 1);
    s.visible = false;
    return s;
  }

  /** Over the door button until it's pressed, over the tracker until it's picked up, when he's near enough to see them. */
  protected updateMarkers(): void {
    const m = this.keyMarks;
    if (!m) return;
    const L = this.level;
    const eye = this.player.camera.position;
    const bob = Math.sin(this.t * 3) * 0.04;
    m.door.position.copy(L.door.button).add(V(0, 0.32 + bob, 0));
    m.door.visible = this.doorT < 0 && this.playable && eye.distanceTo(L.door.button) < 10;
    m.tablet.position.copy(L.tablet.at).add(V(0, 0.75 + bob, 0));
    m.tablet.scale.set(0.42, 0.52, 1);
    m.tablet.visible = !this.hasTablet && this.playable && eye.distanceTo(L.tablet.at) < 18;
  }

  // ============================================================ the station

  protected updateDoor(dt: number): void {
    const L = this.level;
    const p = this.player;
    const d = L.door;
    if (this.doorT < 0) {
      const eye = p.camera.position;
      const near = eye.distanceTo(d.button) < 1.7;
      const look = p.camera.getWorldDirection(new THREE.Vector3()).dot(d.button.clone().sub(eye).normalize()) > 0.75;
      d.buttonMat.emissiveIntensity = 0.9 + 0.6 * Math.sin(this.t * 5);
      if (this.playable && near && look) {
        this.hud.setPrompt('[ E ] RELEASE DOOR');
        if (this.ctx.input.wasPressed('KeyE')) this.openDoor(false);
      } else this.hud.setPrompt(null);
      return;
    }
    if (this.doorT < 3) {
      this.doorT += dt;
      const k = smooth((this.doorT - 0.6) / 2.2);
      d.open(k);
      if (k > 0.75) d.collider.disabled = true;
      if (this.doorT > 0.6 && this.doorT - dt <= 0.6) this.particles.dust(V(0, W.groundY(0, 131.3) + 0.2, 131.3), 2);
      if (this.doorT < 0.6) this.shake = Math.max(this.shake, 0.15);
    }
  }

  /**
   * In the station with its door still shut, nothing outside can be seen —
   * but the whole canyon (a million and a half triangles of forest, rock and
   * terrain) was drawn behind its walls anyway. While he's sealed in, all of
   * the level but the room is hidden; it comes back the moment the door
   * starts to move. Nothing with a light in it is touched (that would change
   * every shader), and anything hidden here is put back exactly as it was.
   */
  protected sealStation(): void {
    const L = this.level;
    if (L.roomFar) L.roomFar.obj.visible = this.player.camera.position.distanceTo(L.roomFar.at) < L.roomFar.r;
    const room = L.stationRoom;
    const box = L.stationBox;
    if (!room || !box) return;
    const e = this.player.camera.position;
    const sealed = this.doorT < 0.5 && e.x > box.x0 && e.x < box.x1 && e.z > box.z0 && e.z < box.z1;
    if (!sealed) {
      if (this.sealedOff.size) {
        for (const o of this.sealedOff) o.visible = true;
        this.sealedOff.clear();
      }
      return;
    }
    if (!this.sealable) {
      this.sealable = L.group.children.filter((c) => {
        if (c === room) return false;
        let lit = false;
        c.traverse((o) => {
          if ((o as THREE.Light).isLight) lit = true;
        });
        return !lit;
      });
    }
    for (const c of this.sealable) {
      if (!c.visible) continue;
      c.visible = false;
      this.sealedOff.add(c);
    }
  }
  protected sealable: THREE.Object3D[] | null = null;
  protected sealedOff = new Set<THREE.Object3D>();

  protected openDoor(instant: boolean): void {
    const d = this.level.door;
    d.buttonMat.emissive.setHex(0x20ff40);
    d.buttonMat.emissiveIntensity = 1.2;
    this.hud.setPrompt(null);
    if (instant) {
      this.doorT = 3;
      d.open(1);
      d.collider.disabled = true;
      return;
    }
    this.doorT = 0;
    this.ctx.audio.breakerThrow();
    this.later(0.4, () => this.ctx.audio.doorOpen());
    this.later(1.0, () => this.ctx.audio.elevatorDoors(1.8));
    this.later(2.6, () => {
      this.setObjective('INVESTIGATE THE CRASHED DRONE');
      this.hint('SMOKE, AND A RED BEACON — DOWN THE CANYON', 6);
    });
  }

  // ============================================================ the tracker

  protected updateTabletPickup(dt: number): void {
    const L = this.level;
    L.tablet.beacon.emissiveIntensity = Math.sin(this.t * 6) > 0.3 ? 3 : 0.2;
    this.smokeT -= dt;
    if (this.smokeT <= 0) {
      this.smokeT = 0.35;
      if (this.player.position.distanceTo(L.tablet.at) < 140) this.particles.smokeColumn(L.tablet.at.clone().add(V(1.8, 0.4, -0.8)), 0.9, 1);
    }
    if (this.hasTablet || !this.playable) return;
    const d = this.player.position.distanceTo(L.tablet.at);
    if (d < 2.2) {
      this.hud.setPrompt('[ E ] PICK UP THE TRACKER');
      if (this.ctx.input.wasPressed('KeyE')) this.takeTablet(false);
    } else if (this.doorT >= 0 && !this.promptBusy) this.hud.setPrompt(null);
  }

  protected takeTablet(silent: boolean): void {
    this.hasTablet = true;
    this.level.tablet.obj.visible = false;
    this.hud.setPrompt(null);
    if (silent) return;
    this.ctx.audio.itemGet();
    this.checkpoint = Math.max(this.checkpoint, 1);
    this.setObjective('FOLLOW THE TRACKER — [M]');
    this.hint('PRESS [M] TO BRING UP THE TRACKER (AND AGAIN TO PUT IT AWAY) — IT HAS A FIX ON AN EXIT PORTAL', 7);
    this.tabletHinted = 1;
  }

  // ============================================================ maws

  protected updateTraps(dt: number): void {
    const p = this.player;
    const pos = p.position;
    for (const m of this.traps) {
      m.update(dt);
      if (m.state === 'shut' && m.stateT > 6) {
        m.state = 'open';
        m.stateT = 0;
      }
      if (m.state !== 'open' || this.heldBy || this.grabbed || !p.alive || this.phase !== 'play' || p.swimming) continue;
      const g = m.group.position;
      if (Math.hypot(pos.x - g.x, pos.z - g.z) < MawTrap.REACH && pos.y - g.y < 0.6) {
        m.snap();
        this.heldBy = m;
        this.heldBite = 0;
        this.ctx.audio.mawSnap();
        this.shake = Math.max(this.shake, 0.8);
        this.drops.burst(pos.clone().add(V(0, 0.4, 0)), V(0, 1, 0), 20, 3, 0xa01010);
        p.hit('A MAW IN THE GROUND', g.clone());
        if (!this.trapHinted) {
          this.trapHinted = true;
          this.hint('IT HAS YOU — LOOK DOWN AND SHOOT IT', 5);
        }
      }
    }
    const m = this.heldBy;
    if (!m) {
      if (!this.grabbed && !this.seizedBy) {
        p.stunned = false;
        this.vignette.style.opacity = '0';
      }
      return;
    }
    const g = m.group.position;
    p.stunned = true;
    pos.x += (g.x - pos.x) * Math.min(1, dt * 10);
    pos.z += (g.z - pos.z) * Math.min(1, dt * 10);
    p.velocity.set(0, Math.min(0, p.velocity.y), 0);
    p.boost.set(0, 0, 0);
    this.vignette.style.opacity = String(0.6 + 0.3 * Math.sin(this.t * 9));
    this.heldBite += dt;
    if (this.heldBite > 1.4 && p.alive) {
      this.heldBite = 0;
      this.ctx.audio.houndBite(0);
      this.shake = Math.max(this.shake, 0.5);
      p.hit('A MAW IN THE GROUND', g.clone());
    }
    if (m.stateT > 3.2) {
      m.state = 'shut';
      m.stateT = 0;
      this.release();
    }
  }

  protected release(): void {
    this.heldBy = null;
    this.player.stunned = this.grabbed;
  }

  protected hurtTrap(m: MawTrap, dmg: number, point: THREE.Vector3, dir: THREE.Vector3): void {
    this.drops.burst(point, dir.clone().negate().setY(0.5), 10, 2.5, 0xa01828);
    if (m.state === 'dead') return;
    m.hp -= dmg;
    this.ctx.bus.emit(Events.HitMarker, { lethal: m.hp <= 0 });
    if (m.hp > 0) return;
    m.state = 'dead';
    m.stateT = 0;
    this.bloodPool(m.group.position.x, m.group.position.z, 1.4, 0x5a0a18);
    const i = this.trapHits.indexOf(m.hitbox);
    if (i >= 0) this.trapHits.splice(i, 1);
    if (this.heldBy === m) this.release();
  }

  // ============================================================ hounds

  protected updatePacks(): void {
    const z = this.player.position.z;
    for (const pk of this.packs) {
      if (pk.spawned) continue;
      if (pk.needs === 'tablet' && !this.hasTablet) continue;
      if (z < pk.trigger && this.playable) this.spawnPack(pk);
    }
  }

  /** The packs' creatures, built at load (see enter). */
  protected packPool: Hound[] = [];

  /** One of the creatures built at load, or a new one if they've run out. */
  protected takeHound(): Hound {
    const h = this.packPool.pop() ?? (this.inRock ? new Crawler() : new Hound());
    h.group.visible = true;
    return h;
  }

  protected spawnPack(pk: Pack): void {
    pk.spawned = true;
    if (!pk.at.length) return; // nothing to bring (and nothing to screech from)
    pk.at.forEach((s, i) => {
      const h = this.takeHound();
      h.group.position.set(s.x, W.groundY(s.x, s.z), s.z);
      if (h instanceof Crawler && i % 2 === 0) {
        h.mode = 'ceiling';
        h.roll = Math.PI;
        h.roofY = this.roofOver(s.x, s.z, h.group.position.y);
        h.roofAt.copy(h.group.position);
        h.group.position.y = h.roofY;
      }
      h.yaw = Math.atan2(this.player.position.x - s.x, this.player.position.z - s.z);
      h.group.rotation.y = h.yaw;
      h.state = 'lurk';
      h.stateT = -i * 0.35 - Math.random() * 0.4;
      this.scene.add(h.group);
      this.hounds.push(h);
      this.houndHits.push(...h.hitboxes);
    });
    this.later(0.4, () => {
      const far = this.player.position.distanceTo(V(pk.at[0].x, 0, pk.at[0].z)) * 0.6;
      if (this.part === 2) this.ctx.audio.crawlerChitter(far);
      else this.ctx.audio.houndScreech(far, 'bark');
    });
  }

  /** Its feet coming down at a gallop: heard, and what they kick up. */
  protected houndStep(h: Hound): void {
    if (!h.strode) return;
    const g = h.group.position;
    const big = h.group.scale.x;
    const d = g.distanceTo(this.player.camera.position);
    this.ctx.audio.houndStride(d, big > 1.3 ? 1.3 : 0.8);
    if (d > 40) return;
    this.drops.burst(g.clone().add(V(0, 0.08, 0)), V(-Math.sin(h.yaw) * 0.8, 0.9, -Math.cos(h.yaw) * 0.8), big > 1.3 ? 9 : 5, 2.2 * big, 0x4a4660);
  }

  protected updateHounds(dt: number): void {
    const p = this.player;
    const pp = p.position;
    const tmp = new THREE.Vector3();
    for (const h of this.hounds) {
      const g = h.group.position;
      h.stateT += dt;
      if (!h.alive) {
        h.deadT += dt;
        if (h.ragdoll) continue;
        const fv = this.flung.get(h);
        if (fv) {
          // Still flying when it died: it lands
          fv.y -= 18 * dt;
          g.addScaledVector(fv, dt);
          const gy = W.groundY(g.x, g.z);
          if (g.y <= gy) {
            g.y = gy;
            this.flung.delete(h);
          }
        } else {
          h.knock.multiplyScalar(Math.exp(-4 * dt));
          g.x += h.knock.x * dt;
          g.z += h.knock.z * dt;
          g.y = W.groundY(g.x, g.z);
        }
        h.animate(dt, this.t);
        continue;
      }
      if (h.held) {
        h.animate(dt, this.t);
        continue;
      }
      if (!h.ragdoll && this.ownBusiness(h, dt)) continue;
      if (h.ragdoll) {
        this.updateThrown(h);
        continue;
      }
      // Thrown: through the air till it lands, and the landing hurts
      const fv = this.flung.get(h);
      if (fv) {
        fv.y -= 18 * dt;
        // Into a wall, a rock, a trunk on the way: it hits it and drops (and if he threw it, it lives)
        const sp0 = fv.length();
        if (sp0 > 0.5) {
          const d = fv.clone().divideScalar(sp0);
          const wall = this.trace(g.clone().add(V(0, 0.6, 0)), d, sp0 * dt + HELD_R, false);
          if (wall && Math.abs(wall.normal.y) < 0.75) {
            const into = Math.max(0, -fv.dot(wall.normal));
            fv.addScaledVector(wall.normal, into * 1.3).multiplyScalar(0.35);
            g.copy(wall.point).addScaledVector(d, -HELD_R).sub(V(0, 0.6, 0));
            if (into > 3) {
              this.wallSplat(wall.point, wall.normal, d, into > SLAM_KILL, wall.obj);
              this.ctx.audio.bodyThud(g.distanceTo(pp));
              this.hurtHound(h, Math.max(1, into * 0.15), wall.point.clone(), d, false, { mercy: true });
            }
          }
        }
        g.addScaledVector(fv, dt);
        h.group.rotation.x += h.spin.x * dt;
        h.group.rotation.z += h.spin.z * dt;
        // Into another one on the way
        for (const o of this.hounds) {
          if (o === h || !o.alive || o.held) continue;
          if (o.group.position.distanceTo(g) < 1.3) {
            o.knock.copy(fv).setY(0).multiplyScalar(0.8);
            this.hurtHound(o, 99, o.group.position.clone().add(V(0, 0.7, 0)), fv.clone().normalize());
            fv.multiplyScalar(0.5);
          }
        }
        const gy = W.groundY(g.x, g.z);
        if (g.y <= gy) {
          g.y = gy;
          const sp = fv.length();
          this.flung.delete(h);
          h.group.rotation.x = 0;
          h.group.rotation.z = 0;
          this.ctx.audio.bodyThud(g.distanceTo(pp));
          this.drops.burst(g.clone().add(V(0, 0.4, 0)), V(0, 1, 0), 14, 2.5, ALIEN_BLOOD);
          this.hurtHound(h, Math.max(1, sp * 0.4), g.clone().add(V(0, 0.6, 0)), fv.clone().normalize(), false, { mercy: true });
          this.thrown.delete(h);
          if (h.alive) {
            h.state = 'recover';
            h.stateT = -0.8;
          }
        }
        h.animate(dt, this.t);
        continue;
      }
      if (h instanceof Crawler) {
        this.updateCrawler(h, dt);
        continue;
      }
      if (this.intro) {
        // (the first sight of them: updateIntro moves them)
        h.animate(dt, this.t);
        this.houndStep(h);
        continue;
      }
      const dx = pp.x - g.x;
      const dz = pp.z - g.z;
      const dist = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      let target = 0;
      if (h.state === 'lurk') {
        if (h.stateT > 0.6) {
          h.state = 'run';
          h.stateT = 0;
        }
      } else if (h.state === 'run') {
        target = p.alive && this.phase === 'play' ? HOUND_SPEED : 0;
        if (dist < 2.8 && p.alive && this.phase === 'play' && Math.abs(Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw))) < 0.5) {
          h.state = 'lunge';
          h.stateT = 0;
          h.bit = false;
          h.airV = 3.6;
          this.ctx.audio.houndScreech(dist, 'snarl');
          h.vel.set(Math.sin(h.yaw), 0, Math.cos(h.yaw)).multiplyScalar(9);
        }
        h.growlT -= dt;
        if (h.growlT <= 0) {
          h.growlT = 6 + Math.random() * 6;
          if (this.t - this.lastGrowl > 2.5) {
            this.lastGrowl = this.t;
            this.ctx.audio.houndScreech(dist, dist > 9 ? 'bark' : 'growl');
          }
        }
      } else if (h.state === 'lunge') {
        if (!h.bit && dist < 1.5 && Math.abs(h.air + g.y - pp.y) < 1.4) {
          h.bit = true;
          this.ctx.audio.houndBite(0);
          this.drops.burst(p.camera.position.clone().addScaledVector(p.forwardDir(), 0.5), V(0, 0.4, 0), 10, 2.5, 0xa01010);
          this.shake = Math.max(this.shake, 0.5);
          p.hit('AN ALIEN HOUND', g.clone());
        }
        if (h.stateT > 0.25 && h.air <= 0) {
          h.state = 'recover';
          h.stateT = 0;
        }
      } else if (h.state === 'recover') {
        target = h.bit ? -3 : -1.5;
        if (h.stateT > (h.bit ? 1.1 : 0.5)) {
          h.state = 'run';
          h.stateT = 0;
        }
      }
      if (h.state !== 'lunge') {
        const d = Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw));
        h.yaw += THREE.MathUtils.clamp(d, -dt * 6, dt * 6);
        h.speed += (target - h.speed) * Math.min(1, dt * 4);
        h.vel.set(Math.sin(h.yaw), 0, Math.cos(h.yaw)).multiplyScalar(h.speed);
      } else {
        h.speed = 9;
      }
      for (const o of this.hounds) {
        if (o === h || !o.alive) continue;
        tmp.subVectors(g, o.group.position).setY(0);
        const l = tmp.length();
        if (l < 1.3 && l > 1e-3) h.vel.addScaledVector(tmp, ((1.3 - l) / l) * 4);
      }
      for (const t of this.trunkGrid.get(`${Math.floor(g.x / 8)},${Math.floor(g.z / 8)}`) ?? []) {
        tmp.set(g.x - t.x, 0, g.z - t.z);
        const l = tmp.length();
        const r = t.r + 0.45;
        if (l < r && l > 1e-3) {
          g.x += (tmp.x / l) * (r - l);
          g.z += (tmp.z / l) * (r - l);
        }
      }
      if (dist < 0.9 && dist > 1e-3) {
        g.x -= (dx / dist) * (0.9 - dist);
        g.z -= (dz / dist) * (0.9 - dist);
      }
      const nx = g.x + h.vel.x * dt;
      const nz = g.z + h.vel.z * dt;
      if (this.overEdge(nx, nz, g)) {
        // At the edge: no further (they can't see, but they know where the ground stops)
        h.vel.set(0, 0, 0);
        if (h.state === 'lunge') h.state = 'recover';
      } else {
        g.x = nx;
        g.z = nz;
      }
      W.confine(g, 0.5);
      if (h.airV !== 0 || h.air > 0) {
        h.air += h.airV * dt;
        h.airV -= 16 * dt;
        if (h.air <= 0) {
          h.air = 0;
          h.airV = 0;
        }
      }
      let gy = W.groundY(g.x, g.z);
      if (W.inLake(g.x, g.z)) gy = Math.max(gy, WATER_Y - 0.55);
      g.y = gy + h.air;
      h.group.rotation.y = h.yaw;
      // Up off its side: turned upright from how it lay, over a moment
      const up = this.gettingUp.get(h);
      if (up) {
        up.t += dt;
        const k = smooth(Math.min(1, up.t / 0.45));
        h.group.quaternion.slerpQuaternions(up.q0, new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), h.yaw), k);
        g.y = THREE.MathUtils.lerp(up.y0, g.y, k);
        if (up.t >= 0.45) {
          this.gettingUp.delete(h);
          h.group.rotation.set(0, h.yaw, 0);
        }
      }
      h.animate(dt, this.t);
      this.houndStep(h);
      if (this.part === 1 && h.alive && inChasm(g.x, g.z) && gy < 0) this.hurtHound(h, 99, g.clone().add(V(0, 0.6, 0)), V(0, -1, 0));
    }
  }

  /**
   * `o.knock`: how hard it's thrown back if it dies (else by the damage).
   * One on the grabber, or thrown off it and still in the air, is hurt but
   * never killed by this: only a slam into the rock kills one he's got hold of.
   */
  /** The rock over (x, z): the cave's roof as drawn, found looking straight up from just over the floor. */
  protected roofOver(x: number, z: number, floor: number): number {
    this.raycaster.set(V(x, floor + 1.2, z), V(0, 1, 0));
    this.raycaster.far = 14;
    const hit = this.raycaster.intersectObjects(this.level.shootables, false)[0];
    return hit ? hit.point.y - 0.02 : caveRoof(x, z);
  }

  /**
   * A cave crawler's turn. Across the roof toward him, upside down, its legs
   * up on the rock (pausing now and then, as if listening); within reach of
   * him, it lets go and drops, turning over as it falls. On the floor it comes
   * at him low and fast, weaving; close, it stops and puts its arms out, and if
   * he's still there when they've reached him it has him.
   */
  protected updateCrawler(h: Crawler, dt: number): void {
    const p = this.player;
    const pp = p.position;
    const g = h.group.position;
    h.modeT += dt;
    const dx = pp.x - g.x;
    const dz = pp.z - g.z;
    const dist = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz);
    const live = p.alive && this.phase === 'play';
    const free = live && !this.seizedBy && !this.heldBy && !this.grabbed && !this.eating;
    const floor = W.groundY(g.x, g.z);
    let speed = 0;
    let weave = 0;
    const id = this.hounds.indexOf(h);
    switch (h.mode) {
      case 'ceiling': {
        // Still for a moment now and then, then on
        const pause = Math.sin(this.t * 0.8 + id * 1.7) > 0.75;
        speed = live && !pause ? 3.1 : 0;
        weave = 0.4;
        if (h.roofAt.distanceToSquared(g) > 0.2) {
          h.roofY = this.roofOver(g.x, g.z, floor);
          h.roofAt.copy(g);
        }
        g.y += (h.roofY - g.y) * Math.min(1, dt * 10);
        h.roll = Math.PI;
        if (free && dist < 3.3) {
          h.mode = 'drop';
          h.modeT = 0;
          h.vy = 0;
          this.ctx.audio.crawlerChitter(dist);
          if (!this.crawlerHinted) {
            this.crawlerHinted = true;
            this.hint('ON THE ROOF — SHOOT IT DOWN, OR GET OUT FROM UNDER IT', 4);
          }
        }
        break;
      }
      case 'drop': {
        h.vy -= 16 * dt;
        g.y += h.vy * dt;
        h.roll = Math.PI * (1 - smooth(h.modeT / 0.42));
        speed = 1.4;
        if (g.y <= floor) {
          g.y = floor;
          h.roll = 0;
          h.mode = dist < 2.5 ? 'reach' : 'floor';
          h.modeT = 0;
          this.ctx.audio.bodyThud(dist);
          if (dist < 5) this.shake = Math.max(this.shake, 0.3);
        }
        break;
      }
      case 'floor': {
        speed = live ? 4.4 : 0;
        weave = 0.55;
        if (free && dist < 2.1) {
          h.mode = 'reach';
          h.modeT = 0;
          this.ctx.audio.crawlerChitter(dist);
        }
        break;
      }
      case 'reach': {
        speed = 0.9;
        if (h.modeT > 0.42) {
          if (free && dist < 1.8) this.crawlerSeize(h);
          else {
            h.mode = 'recoil';
            h.modeT = 0;
          }
        }
        break;
      }
      case 'recoil': {
        speed = -1.6;
        if (h.modeT > 0.9) {
          h.mode = 'floor';
          h.modeT = 0;
        }
        break;
      }
      case 'grab':
        // (where it stands and what it does: updateSeize)
        h.armTarget = 2;
        h.chewing = true;
        h.speed = 0;
        h.group.rotation.set(0, h.yaw, 0);
        h.animate(dt, this.t);
        return;
    }
    h.armTarget = h.mode === 'reach' ? 1 : 0;
    h.chewing = false;
    // Turned toward him (on the roof as well: it knows where he is)
    const d = Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw));
    h.yaw += THREE.MathUtils.clamp(d, -dt * 7, dt * 7);
    h.speed += (Math.abs(speed) - h.speed) * Math.min(1, dt * 5);
    const fx = Math.sin(h.yaw);
    const fz = Math.cos(h.yaw);
    const w = Math.sin(this.t * 3.2 + id * 2.1) * weave;
    h.vel.set(fx * speed + fz * w * Math.abs(speed), 0, fz * speed - fx * w * Math.abs(speed));
    const tmp = new THREE.Vector3();
    for (const o of this.hounds) {
      if (o === h || !o.alive) continue;
      tmp.subVectors(g, o.group.position).setY(0);
      const l = tmp.length();
      if (l < 1.6 && l > 1e-3) h.vel.addScaledVector(tmp, ((1.6 - l) / l) * 4);
    }
    if (dist < 0.95 && dist > 1e-3 && h.mode !== 'ceiling') {
      g.x -= (dx / dist) * (0.95 - dist);
      g.z -= (dz / dist) * (0.95 - dist);
    }
    if (h.mode === 'ceiling' || !this.overEdge(g.x + h.vel.x * dt, g.z + h.vel.z * dt, g)) {
      g.x += h.vel.x * dt;
      g.z += h.vel.z * dt;
    }
    W.confine(g, h.mode === 'ceiling' ? 0.9 : 0.6);
    if (h.mode !== 'ceiling' && h.mode !== 'drop') g.y = W.groundY(g.x, g.z);
    h.group.rotation.set(0, h.yaw, h.roll);
    const up = this.gettingUp.get(h);
    if (up) {
      up.t += dt;
      const k = smooth(Math.min(1, up.t / 0.45));
      h.group.quaternion.slerpQuaternions(up.q0, new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), h.yaw), k);
      g.y = THREE.MathUtils.lerp(up.y0, g.y, k);
      if (up.t >= 0.45) this.gettingUp.delete(h);
    }
    h.growlT -= dt;
    if (h.growlT <= 0) {
      h.growlT = 3 + Math.random() * 5;
      if (dist < 16) this.ctx.audio.crawlerChitter(dist, true);
    }
    h.animate(dt, this.t);
  }

  /** It has him: its arms round him, its jaws at his face. */
  protected crawlerSeize(h: Crawler): void {
    this.seizedBy = h;
    h.mode = 'grab';
    h.modeT = 0;
    this.seizeT = 0;
    this.seizeBite = 0.5;
    this.tearPresses = 0;
    this.struggle.start(h);
    this.player.stunned = true;
    this.ctx.audio.crawlerChitter(0);
    this.shake = Math.max(this.shake, 0.6);
    if (!this.seizeHinted) {
      this.seizeHinted = true;
      this.hint('IT HAS YOU — HAMMER [F] TO TEAR FREE', 4);
    }
  }

  /**
   * Held by a crawler: stood in front of him, its face at his, its arms round
   * him; his view dragged round onto its jaws. It bites; he hammers F to tear
   * free (or shoots it, or burns it); too slow and it eats him.
   */
  protected updateSeize(dt: number): void {
    const h = this.seizedBy;
    if (!h) return;
    const p = this.player;
    if (!h.alive || h.held || h.ragdoll || !p.alive) {
      this.endSeize(false);
      return;
    }
    this.seizeT += dt;
    const pp = p.position;
    p.stunned = true;
    p.velocity.set(0, Math.min(0, p.velocity.y), 0);
    p.boost.set(0, 0, 0);
    // It, in front of him, close
    const g = h.group.position;
    const f = V(g.x - pp.x, 0, g.z - pp.z);
    if (f.lengthSq() < 1e-4) f.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    f.normalize();
    // (bearing down on him, bent back by every shove of his, and by a little more each time)
    const off = 0.74 + Math.sin(this.t * 5.3) * 0.03 + this.struggle.heave * 0.2 + this.tearPresses * 0.01;
    g.x += (pp.x + f.x * off - g.x) * Math.min(1, dt * 14);
    g.z += (pp.z + f.z * off - g.z) * Math.min(1, dt * 14);
    g.y = W.groundY(g.x, g.z);
    h.yaw = Math.atan2(-f.x, -f.z);
    // His view onto its face
    const head = h.mouthWorld();
    const to = head.sub(p.camera.position);
    let dy = Math.atan2(-to.x, -to.z) - p.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const k = Math.min(1, dt * 5);
    p.yaw += dy * k;
    p.pitch += (Math.atan2(to.y, Math.hypot(to.x, to.z)) - p.pitch) * k;
    this.vignette.style.opacity = String(0.55 + 0.3 * Math.sin(this.t * 9));
    this.shake = Math.max(this.shake, 0.1);
    // Its bites
    this.seizeBite -= dt;
    if (this.seizeBite <= 0) {
      this.seizeBite = 0.85;
      this.ctx.audio.houndBite(0);
      this.shake = Math.max(this.shake, 0.5);
      this.drops.burst(p.camera.position.clone().addScaledVector(f, 0.35), V(0, 0.2, 0).sub(f), 14, 2.5, 0xa01010);
      p.hit('A CAVE CRAWLER', g.clone());
      if (!p.alive) {
        this.endSeize(false);
        return;
      }
    }
    // His tries to tear free
    const NEED = 7;
    if (this.ctx.input.wasPressed('KeyF')) {
      this.tearPresses++;
      this.struggle.push();
      this.shake = Math.max(this.shake, 0.3);
      this.ctx.audio.effortGrunt(0.6);
    }
    this.hud.setPrompt(`[ F ] TEAR FREE  ${Math.max(0, NEED - this.tearPresses)}`);
    if (this.tearPresses >= NEED) {
      // Torn free: it's flung off him, reeling
      this.endSeize(true);
      h.mode = 'recoil';
      h.modeT = -0.8;
      g.addScaledVector(f, 0.9);
      p.launch(f.clone().negate().setY(0.3).normalize(), 5);
      this.ctx.audio.squelchPop();
      this.drops.burst(head.add(p.camera.position), f, 16, 2.5, ALIEN_BLOOD);
    } else if (this.seizeT > 3.8) {
      // Too slow: it eats him
      this.ctx.audio.houndBite(0);
      this.ctx.audio.crawlerChitter(0);
      this.drops.burst(p.camera.position.clone().addScaledVector(f, 0.25), f.clone().negate(), 40, 4, 0xa01010);
      p.kill('A CAVE CRAWLER', g.clone());
      this.endSeize(false);
    }
  }

  protected endSeize(freed: boolean): void {
    const h = this.seizedBy;
    this.seizedBy = null;
    this.struggle.release(freed);
    this.hud.setPrompt(null);
    this.player.stunned = !!this.heldBy || this.grabbed;
    if (!this.heldBy && !this.grabbed) this.vignette.style.opacity = '0';
    if (h && !freed && h.alive && !h.held) {
      h.mode = this.player.alive ? 'recoil' : 'grab';
      h.modeT = 0;
    }
  }

  /** Back inside the passage (out of the rock) before it goes limp: a body started in the rock sticks there. */
  protected intoCave(h: Hound): void {
    W.confine(h.group.position, 0.7);
    h.group.updateMatrixWorld(true);
  }

  protected hurtHound(h: Hound, dmg: number, point: THREE.Vector3, dir: THREE.Vector3, acid = false, o: { knock?: number; mercy?: boolean } = {}): void {
    if (!acid) {
      this.drops.burst(point, dir.clone().negate().setY(0.3), 12, 3, ALIEN_BLOOD);
      this.alienSpatter(point, dir, h.alive ? dmg >= 2 || h.hp - dmg <= 0 : dmg >= 1.5);
    }
    if (!h.alive) {
      // Already dead: the body jerks with the hit, and bleeds
      const rd = this.houndRag.get(h);
      if (rd && !acid) {
        rd.hit(point, dir, 3.5 + Math.min(dmg, 5) * 1.8);
        if (!this.ragdolls.includes(rd)) this.ragdolls.push(rd);
      }
      return;
    }
    h.hp -= dmg;
    if ((h.held || o.mercy) && h.hp < 1) h.hp = 1;
    // Shot off the roof: it lets go and falls
    if (h instanceof Crawler && h.mode === 'ceiling' && h.hp > 0) {
      h.mode = 'drop';
      h.modeT = 0;
      h.vy = 0;
    }
    if (!acid) this.ctx.bus.emit(Events.HitMarker, { lethal: h.hp <= 0 });
    if (h.hp > 0) {
      if (!acid) h.speed *= 0.4;
      if (!(h instanceof Crawler)) this.ctx.audio.houndYelp(point.distanceTo(this.player.position));
      return;
    }
    if (acid) this.ctx.bus.emit(Events.HitMarker, { lethal: true });
    h.alive = false;
    h.state = 'dead';
    h.deadT = 0;
    h.air = 0;
    h.airV = 0;
    h.melted = acid;
    if (h.held) this.dropHeld(false);
    h.knock.set(dir.x, 0, dir.z).normalize().multiplyScalar(acid ? 0 : o.knock ?? 6.5 + Math.min(dmg, 6) * 1.3);
    this.drops.burst(point, V(0, 1, 0), acid ? 24 : 30, acid ? 2 : 4, acid ? ACID : ALIEN_BLOOD);
    this.acidFuse.delete(h);
    this.thrown.delete(h);
    this.ragPrev.delete(h);
    this.gettingUp.delete(h);
    const loose = this.houndRag.get(h);
    if (loose) {
      // Killed while it was tumbling: it stays loose, and takes the hit
      if (!acid) loose.hit(point, dir, 2.5 + Math.min(dmg, 5) * 1.4);
      else this.greening.push({ root: h.group, t: 0, mats: null });
      this.bloodPool(h.group.position.x, h.group.position.z, 1.1, acid ? 0x7ab01a : 0x6a7a12);
    } else if (!acid) {
      const fv = this.flung.get(h);
      this.flung.delete(h);
      const v = fv ? fv.clone() : h.knock.clone().add(V(0, o.knock !== undefined ? 1.5 + o.knock * 0.3 : 3.2 + Math.min(dmg, 6) * 0.5, 0)).add(h.vel.clone().multiplyScalar(0.5));
      h.group.rotation.x = 0;
      h.group.rotation.z = 0;
      if (this.inRock) this.intoCave(h);
      const rd = new HoundRagdoll(this.world, h, v);
      this.houndRag.set(h, rd);
      rd.onRest = (at) => {
        this.bloodPool(at.x, at.z, 1.1 + Math.random() * 0.5, 0x6a7a12);
        this.groundSplat(at, 1.6 + Math.random() * 0.6, 'pool');
      };
      this.ragdolls.push(rd);
    } else {
      // Its legs go and it falls over into it, limp, and goes green through as the acid takes it
      this.bloodPool(h.group.position.x, h.group.position.z, 1.3, 0x7ab01a);
      if (this.inRock) this.intoCave(h);
      const rd = new HoundRagdoll(this.world, h, V(0, 0.3, 0).add(h.vel.clone().multiplyScalar(0.3)), 1);
      this.houndRag.set(h, rd);
      rd.topple();
      this.ragdolls.push(rd);
      this.greening.push({ root: h.group, t: 0, mats: null });
    }
    // A one-in-five chance of a Deadbull where the body comes to rest
    const rag = this.houndRag.get(h);
    if (rag) {
      const was = rag.onRest;
      rag.onRest = (at) => {
        was?.(at);
        Supplies.creatureDied(at);
      };
    } else Supplies.creatureDied(h.group.position);
    if (this.t - this.lastGrowl > 1) {
      this.lastGrowl = this.t;
      const far = point.distanceTo(this.player.position);
      if (h instanceof Crawler) this.ctx.audio.crawlerChitter(far);
      else this.ctx.audio.houndYelp(far);
    }
  }

  // ============================================================ blood, the way a man's goes

  /** Their blood thrown from a hit: on whatever's behind (rocks, trees, the station) and splashed over the ground past it. */
  protected alienSpatter(point: THREE.Vector3, dir: THREE.Vector3, big: boolean): void {
    this.spatter(point, dir, big);
    const d = V(dir.x, 0, dir.z);
    if (d.lengthSq() < 1e-4) d.set(0, 0, 1);
    d.normalize();
    const n = big ? 4 : 2;
    for (let i = 0; i < n; i++) {
      const r = 0.4 + Math.random() * (big ? 2.6 : 1.3);
      const q = point.clone().addScaledVector(d, r).add(V((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9));
      this.groundSplat(q, (big ? 0.75 : 0.45) + Math.random() * 0.6, 'blood', d);
    }
  }

  /** A splat of it on the ground at (x, z), lying on the slope there. */
  protected groundSplat(at: THREE.Vector3, size: number, kind: 'blood' | 'pool', stretch?: THREE.Vector3): void {
    if (W.inLake(at.x, at.z) || (this.part === 1 && inChasm(at.x, at.z))) return;
    const y = W.groundY(at.x, at.z);
    if (y > at.y + 1) return;
    const e = 0.3;
    const n = V(W.groundY(at.x - e, at.z) - W.groundY(at.x + e, at.z), 2 * e, W.groundY(at.x, at.z - e) - W.groundY(at.x, at.z + e)).normalize();
    if (n.y < 0.6) return;
    this.decals.place(kind, V(at.x, y, at.z), n, size, stretch, stretch ? 1.8 : 1);
  }

  // ============================================================ the spiderlings

  /** Out of a burst sac at `at`: `n` of them, flung out and down. */
  protected hatch(at: THREE.Vector3, n: number): void {
    const b = this.boss;
    this.drops.burst(at, V(0, 0.5, 0), 26, 3.5, 0xffa060);
    for (let k = 0; k < n; k++) {
      const s = new Spiderling();
      s.group.position.copy(at).add(V((Math.random() - 0.5) * 0.4, 0, (Math.random() - 0.5) * 0.4));
      const out = V(at.x - b.at.x, 0, at.z - b.at.z).normalize();
      const side = V(-out.z, 0, out.x).multiplyScalar((Math.random() - 0.5) * 3);
      s.vel.copy(out).multiplyScalar(3 + Math.random() * 2.5).add(side).add(V(0, 3 + Math.random() * 2, 0));
      s.yaw = Math.atan2(out.x, out.z);
      s.state = 'hatch';
      this.scene.add(s.group);
      this.spiders.push(s);
      this.spiderHits.push(s.hitbox);
    }
  }

  protected hurtSpider(s: Spiderling, point: THREE.Vector3, dir: THREE.Vector3, k: number, acid = false): void {
    if (!s.alive) return;
    s.alive = false;
    s.state = 'dead';
    this.ctx.bus.emit(Events.HitMarker, { lethal: true });
    this.drops.burst(point, V(0, 1, 0), 18, 3, acid ? ACID : ALIEN_BLOOD);
    if (acid) {
      this.ctx.audio.gooSplat(point.distanceTo(this.player.position));
      this.greening.push({ root: s.group, t: 0, mats: null });
    } else {
      this.alienSpatter(point, dir, false);
    }
    const v = acid ? V((Math.random() - 0.5) * 1.2, 0.8, (Math.random() - 0.5) * 1.2) : V(dir.x, 0, dir.z).normalize().multiplyScalar(6 * k + 2.5).add(V(0, 3 + Math.random() * 2.5, 0));
    const rd = new SpiderlingRagdoll(this.world, s, v);
    rd.onRest = (at) => this.groundSplat(at, 0.55 + Math.random() * 0.4, 'pool');
    this.spiderRags.push(rd);
    const i = this.spiderHits.indexOf(s.hitbox);
    if (i >= 0) this.spiderHits.splice(i, 1);
  }

  /** At him, weaving, low and fast; a leap and a bite at the end. Acid on the ground melts them. */
  protected updateSpiders(dt: number): void {
    for (let i = this.spiderRags.length - 1; i >= 0; i--) {
      this.spiderRags[i].update(dt);
      if (this.spiderRags[i].done) this.spiderRags.splice(i, 1);
    }
    const p = this.player;
    const pp = p.position;
    for (const s of this.spiders) {
      if (!s.alive) continue;
      s.stateT += dt;
      const g = s.group.position;
      if (s.state === 'hatch' || s.state === 'leap') {
        s.vel.y -= 14 * dt;
        g.addScaledVector(s.vel, dt);
        if (s.state === 'leap' && !s.bit && p.alive && g.distanceTo(V(pp.x, pp.y + 0.7, pp.z)) < 1.0) {
          s.bit = true;
          p.hit('A SPIDERLING', g.clone(), 0.7);
          this.ctx.audio.houndBite(0);
          this.shake = Math.max(this.shake, 0.3);
          this.drops.burst(p.camera.position.clone().addScaledVector(p.forwardDir(), 0.4), V(0, 0.3, 0), 6, 2, 0xa01010);
          s.vel.multiplyScalar(-0.3);
        }
        const gy = W.groundY(g.x, g.z);
        if (g.y <= gy && s.vel.y < 0) {
          g.y = gy;
          s.state = 'run';
          s.stateT = 0;
          s.vel.set(0, 0, 0);
        }
        s.animate(dt, s.state === 'hatch' ? 3 : 0);
      } else {
        const dx = pp.x - g.x;
        const dz = pp.z - g.z;
        const dist = Math.hypot(dx, dz) || 1;
        const want = Math.atan2(dx, dz) + Math.sin(this.t * 3.2 + s.weave * 5) * 0.65 * Math.min(1, dist / 7);
        const d = Math.atan2(Math.sin(want - s.yaw), Math.cos(want - s.yaw));
        s.yaw += THREE.MathUtils.clamp(d, -dt * 9, dt * 9);
        const sp = p.alive ? SPIDERLING_SPEED : 0;
        const nx = g.x + Math.sin(s.yaw) * sp * dt;
        const nz = g.z + Math.cos(s.yaw) * sp * dt;
        if (!(this.part === 1 && inChasm(nx, nz))) {
          g.x = nx;
          g.z = nz;
        }
        for (const o of this.spiders) {
          if (o === s || !o.alive) continue;
          const ox = g.x - o.group.position.x;
          const oz = g.z - o.group.position.z;
          const l = Math.hypot(ox, oz);
          if (l < 0.7 && l > 1e-3) {
            g.x += (ox / l) * (0.7 - l) * 0.5;
            g.z += (oz / l) * (0.7 - l) * 0.5;
          }
        }
        g.y = W.groundY(g.x, g.z);
        if (dist < 2.4 && s.stateT > 0.5 && p.alive) {
          s.state = 'leap';
          s.stateT = 0;
          s.bit = false;
          s.vel.set((dx / dist) * 5, 4.4, (dz / dist) * 5);
          s.yaw = Math.atan2(dx, dz);
        }
        s.animate(dt, sp);
        // His acid on the ground eats them
        for (const pd of this.puddles) {
          if (pd.life <= 0 || pd.enemy) continue;
          if (Math.hypot(g.x - pd.x, g.z - pd.z) < pd.r) {
            this.hurtSpider(s, g.clone().add(V(0, 0.25, 0)), V(0, 1, 0), 0.3, true);
            break;
          }
        }
      }
      if (s.alive) s.group.rotation.set(0, s.yaw, 0);
    }
  }

  // ============================================================ an egg on the grabber

  /** An uneaten egg the tongue passes through between a and b, or null. */
  protected eggOnSegment(a: THREE.Vector3, b: THREE.Vector3, r = 0.6): { mesh: THREE.Object3D; at: THREE.Vector3; eaten: boolean } | null {
    const C = this.level as Level16Data & Partial<CaveExtras>;
    const ab = b.clone().sub(a);
    const l2 = Math.max(1e-6, ab.lengthSq());
    for (const e of C.eggs ?? []) {
      if (e.eaten) continue;
      const u = THREE.MathUtils.clamp(e.at.clone().sub(a).dot(ab) / l2, 0, 1);
      if (a.clone().addScaledVector(ab, u).distanceTo(e.at) < r) return e;
    }
    return null;
  }

  /**
   * The egg the crosshair's right on (the ray from `o` along `dir` through
   * its shell, give or take a hand's width), nearest first; none past
   * `clear` (the first rock or body along the ray), so none behind a wall.
   */
  protected eggUnderAim(o: THREE.Vector3, dir: THREE.Vector3, clear: number): { mesh: THREE.Object3D; at: THREE.Vector3; eaten: boolean } | null {
    const C = this.level as Level16Data & Partial<CaveExtras>;
    let best: { mesh: THREE.Object3D; at: THREE.Vector3; eaten: boolean } | null = null;
    let bd = Infinity;
    const to = new THREE.Vector3();
    for (const e of C.eggs ?? []) {
      if (e.eaten) continue;
      to.subVectors(e.at, o);
      const along = to.dot(dir);
      if (along < 0.3 || along > Math.min(26, clear + 0.6) || along > bd) continue;
      // (a little more room the further off it is: a degree or so)
      const r = 0.3 * e.mesh.scale.x + 0.08 + along * 0.02;
      if (to.addScaledVector(dir, -along).length() > r) continue;
      bd = along;
      best = e;
    }
    return best;
  }

  /** The tongue's got an egg: off the wall, on its way in. */
  protected grabEgg(egg: { mesh: THREE.Object3D; at: THREE.Vector3; eaten: boolean }): void {
    egg.eaten = true;
    egg.mesh.userData.grabbed = true;
    this.scene.attach(egg.mesh);
    egg.mesh.userData.off = egg.mesh.position.clone().sub(egg.at);
    egg.mesh.userData.pos = egg.at.clone();
    egg.mesh.userData.scale0 = egg.mesh.scale.x;
    this.eggGrab = { egg, stage: 'reel', t: 0, bites: 0 };
    this.tongue.state = 'hold';
    this.tongue.tip.copy(egg.at);
    this.ctx.audio.squelchPop();
    this.ctx.audio.houndBite(this.tongue.len);
    this.drops.burst(egg.at, V(0, 0.4, 0), 14, 2, 0xffa060);
  }

  /** Reeled in to the grabber's mouth; then the mouth eats it, bite by bite, and he heals. */
  protected updateEggGrab(dt: number): void {
    const E = this.eggGrab!;
    const T = this.tongue;
    const arm = this.grabArm;
    const m = E.egg.mesh;
    const pos = m.userData.pos as THREE.Vector3;
    const off = m.userData.off as THREE.Vector3;
    E.t += dt;
    const mouthAt = arm.muzzleWorld();
    if (E.stage === 'reel') {
      const sp = Math.min(24, 6 + E.t * 40);
      const to = mouthAt.clone().sub(pos);
      const d = to.length();
      pos.addScaledVector(to.normalize(), Math.min(d, sp * dt));
      // Smaller as it comes (the mouth takes it in; it doesn't fill his view)
      const s0 = m.userData.scale0 as number;
      const kk = 1 - 0.55 * smooth(1 - Math.min(1, d / 3));
      m.scale.setScalar(s0 * kk);
      m.position.copy(pos).add(off.clone().multiplyScalar(kk));
      m.rotation.x += dt * 4;
      T.tip.copy(pos);
      T.len = T.tip.distanceTo(T.from);
      arm.chomp = Math.min(1, E.t * 4);
      arm.tremor = 0.4;
      arm.recoil = Math.max(arm.recoil, 0.3);
      if (d < 0.32 || E.t > 2.5) {
        E.stage = 'eat';
        E.t = 0;
        T.state = 'idle';
        T.len = 0;
      }
      return;
    }
    // Eating: the arm brought up in front of him, the mouth working on it, juice running
    const t = E.t;
    const up = smooth(Math.min(1, t / 0.25)) * (1 - smooth((t - 1.15) / 0.3));
    const rest = { p: V(0.25, -0.31, -0.34), r: new THREE.Euler(0.05, 0.06, -0.06) };
    const eat = { p: V(0.08, -0.17, -0.27), r: new THREE.Euler(0.6, 0.5, 0.3) };
    arm.pose = {
      p: rest.p.clone().lerp(eat.p, up),
      r: new THREE.Euler(THREE.MathUtils.lerp(rest.r.x, eat.r.x, up), THREE.MathUtils.lerp(rest.r.y, eat.r.y, up), THREE.MathUtils.lerp(rest.r.z, eat.r.z, up))
    };
    const chew = t < 1.0 ? 0.5 + 0.5 * Math.sin(t * 17) : 0;
    arm.chomp = chew;
    arm.tremor = 0.25;
    const left = 1 - smooth(t / 0.95);
    const sz = 0.45 * left;
    m.scale.setScalar(Math.max(0.001, (m.userData.scale0 as number) * sz * (t < 0.95 ? 1 : 0)));
    m.position.copy(mouthAt).add(off.clone().multiplyScalar(sz)).addScaledVector(this.player.camera.getWorldDirection(new THREE.Vector3()), 0.08);
    const bite = Math.floor(t * 17 / (Math.PI * 2));
    if (bite > E.bites && t < 1.0) {
      E.bites = bite;
      this.drops.burst(mouthAt, V(0, 0.2, 0), 10, 1.4, 0xffa060);
      this.ctx.audio.squelchPop();
      this.shake = Math.max(this.shake, 0.12);
    }
    if (t >= 0.95 && m.visible) {
      m.visible = false;
      const p = this.player;
      p.health = Math.min(p.maxHealth, p.health + 2);
      this.ctx.audio.gulp(0);
      this.drops.burst(mouthAt, V(0, 0.4, 0), 18, 2, 0xffa060);
    }
    if (t > 1.45) {
      arm.pose = null;
      arm.chomp = 0;
      arm.tremor = 0;
      this.eggGrab = null;
    }
  }

  // ============================================================ the reticle

  protected reticleTarget = false;
  /** The egg the grabber's tongue was aimed at, if any. */
  protected tongueEgg: { mesh: THREE.Object3D; at: THREE.Vector3; eaten: boolean } | null = null;

  /** The alien arms' crosshair: up while they're out, the guns' put away; it looks for something alive under it. */
  protected updateReticle(dt: number, on: boolean): void {
    if (!this.reticle) this.reticle = new AlienReticle(this.ctx.uiRoot);
    this.reticleOn = on;
    this.reticle.visible = on;
    if (!on) return;
    this.reticleT -= dt;
    if (this.reticleT <= 0) {
      this.reticleT = 0.1;
      const cam = this.player.camera;
      const dir = cam.getWorldDirection(new THREE.Vector3());
      const h = this.trace(cam.position, dir, 35, true);
      this.reticleTarget = (!!h && ['hound', 'spider', 'boss', 'trap', 'tongue'].includes(h.kind) && !(h.kind === 'hound' && !h.hound?.alive)) || (this.inRock && !!this.eggUnderAim(cam.position, dir, h ? h.dist : 35)) || !!this.gripAimed(cam.position, dir, h ? h.dist : 38);
    }
    this.reticle.update(dt, {
      acid: this.acidArm.recoil,
      heat: this.acidHeat,
      spent: this.acidSpent > 0,
      grab: this.eggGrab || this.tongue.state === 'hold' ? 'hold' : this.tongue.state === 'out' ? 'out' : 'idle',
      target: this.reticleTarget
    });
  }

  protected lent: { c: number; i: number; d: number } | null = null;
  /** The chasm's light over the pillar nearest him; the cave's over its nearest eggs. */
  protected updateLocalLights(dt: number): void {
    const pp = this.player.position;
    if (this.pillarLight) {
      let best = PILLARS[0];
      let bd = Infinity;
      for (const q of PILLARS) {
        const d = Math.hypot(q.x - pp.x, q.z - pp.z);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      const on = pp.z < -128 && bd < 40;
      this.pillarLight.position.set(best.x, best.y + 1.6, best.z);
      this.pillarLight.intensity += ((on ? 6 : 0) - this.pillarLight.intensity) * Math.min(1, dt * 3);
    }
    if (this.eggLights.length) {
      // (with one of them at his face, the nearest's lent to that: his visor's own light on it, and on his hands)
      const near0 = this.eggLights[0];
      if (this.struggle.busy) {
        this.lent ??= { c: near0.color.getHex(), i: near0.intensity, d: near0.distance };
        near0.color.setHex(0xdfeaff);
        near0.intensity = 1.5;
        near0.distance = 3;
        near0.position.copy(this.player.camera.position).add(this.player.forwardDir().multiplyScalar(0.12)).add(V(0, 0.3, 0));
        this.eggLightT = 0;
        return;
      }
      if (this.lent) {
        near0.color.setHex(this.lent.c);
        near0.intensity = this.lent.i;
        near0.distance = this.lent.d;
        this.lent = null;
      }
      this.eggLightT -= dt;
      if (this.eggLightT > 0) return;
      this.eggLightT = 0.4;
      const C = this.level as Level16Data & Partial<CaveExtras>;
      const near = (C.eggs ?? []).filter((e) => !e.eaten).sort((a, b) => a.at.distanceToSquared(pp) - b.at.distanceToSquared(pp));
      this.eggLights.forEach((l, i) => {
        const e = near[i];
        if (e) l.position.copy(e.at);
        else l.position.set(0, -500, 0);
      });
    }
  }

  protected knifeSlash(): void {
    const p = this.player.position;
    const f = this.player.forwardDir();
    for (const h of this.hounds) {
      if (!h.alive || h.held) continue;
      const at = h.group.position;
      const dx = at.x - p.x;
      const dz = at.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.0) continue;
      if ((dx * f.x + dz * f.z) / Math.max(d, 1e-4) < 0.4) continue;
      this.hurtHound(h, 2, at.clone().setY(at.y + 0.7), V(dx, 0, dz).normalize());
      this.ctx.audio.knifeStab();
      return;
    }
    if (this.heldBy) {
      this.hurtTrap(this.heldBy, 2, this.heldBy.group.position.clone().add(V(0, 0.4, 0)), V(0, -1, 0));
      this.ctx.audio.knifeStab();
    }
  }

  // ============================================================ his alien arms

  /**
   * Right mouse: the acid arm lobs a glob that bursts into a pool. Left
   * mouse: the grabber's tongue shoots out; if it takes a hound, he has it
   * on the end while he holds the button — swing it about with the mouse,
   * let go and it's thrown.
   */
  /** A level's own say in where a glob of his goes. */
  protected lobAt(_from: THREE.Vector3, _v: THREE.Vector3): void {}

  protected updateArms(dt: number, canFire: boolean): void {
    const { input } = this.ctx;
    const p = this.player;
    // ---- Acid
    // Its heat: cooling once he's let it be a moment; spent (nothing comes) till it's cooled right down
    this.acidIdle += dt;
    if (this.acidSpent > 0) {
      this.acidSpent -= dt;
      this.acidHeat = Math.max(0, this.acidHeat - dt * 0.4);
      if (Math.random() < dt * 14) this.particles.smokeColumn(this.acidArm.muzzleWorld(), 0.12, 1);
      if (this.acidSpent <= 0) this.acidHeat = 0.35;
    } else if (this.acidIdle > 0.5) this.acidHeat = Math.max(0, this.acidHeat - dt * 0.3);
    if (canFire && input.rightHeld && this.acidSpent <= 0 && this.acidArm.fire(0.42)) {
      this.acidIdle = 0;
      this.acidHeat += 0.17;
      if (this.acidHeat >= 1) {
        // Spat itself dry: two and a half seconds of nothing, the arm steaming
        this.acidHeat = 1;
        this.acidSpent = 2.5;
        this.ctx.audio.fireCrackle(0);
        this.ctx.audio.gooSplat(0);
        if (!this.spentHinted) {
          this.spentHinted = true;
          this.hint('THE ACID ARM IS SPENT — LET IT COOL', 3.5);
        }
      }
      const from = this.acidArm.muzzleWorld();
      const dir = p.camera.getWorldDirection(new THREE.Vector3());
      const v = dir.multiplyScalar(25).add(V(0, 2.2, 0)).add(p.velocity.clone().multiplyScalar(0.5));
      this.lobAt(from, v);
      this.acidShots.fire(from, v, 'player', 1.5);
      this.ctx.audio.gooShot();
      this.acidLight.position.copy(from);
      this.acidLight.intensity = 12;
      this.shake = Math.max(this.shake, 0.1);
    }
    // ---- The grabber
    const T = this.tongue;
    const lmb = input.mouseHeld && canFire;
    this.grabArm.muzzleWorld(T.from);
    if (lmb && !this.lmbWas && T.state === 'idle' && this.grabArm.stow < 0.1) {
      // Out along where he's aiming
      const dir = p.camera.getWorldDirection(new THREE.Vector3());
      const aim = this.trace(p.camera.position, dir, this.reach + 4, true);
      let at = aim ? aim.point : p.camera.position.clone().addScaledVector(dir, this.reach + 4);
      const grip = this.gripAimed(p.camera.position, dir, aim ? aim.dist : this.reach + 4);
      // In the cave: an egg he's got the crosshair right on, in plain sight (not behind rock), the tongue goes for it
      this.tongueEgg = this.inRock && !grip ? this.eggUnderAim(p.camera.position, dir, aim ? aim.dist : 30) : null;
      // A hound he's on, or as good as: it goes after that one
      this.prey = this.tongueEgg || grip ? null : (aim?.hound ?? this.houndUnderAim(p.camera.position, dir, aim ? aim.dist : 30));
      if (grip) at = grip.clone();
      else if (this.tongueEgg) at = this.tongueEgg.at.clone();
      else if (this.prey) at = this.midOf(this.prey, new THREE.Vector3());
      T.shoot(at);
      this.grabArm.recoil = 1;
      this.ctx.audio.kickWhoosh();
      this.ctx.audio.squelchPop();
    }
    if (T.state === 'out') {
      const prey = this.prey;
      if (prey?.alive && !prey.held) {
        const to = this.midOf(prey, new THREE.Vector3()).sub(T.from);
        if (to.length() > T.len) T.dir.lerp(to.normalize(), 1 - Math.exp(-dt * 30)).normalize();
      }
      const before = T.len;
      const a = new THREE.Vector3();
      const step = T.advance(dt, a);
      this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.6);
      if (this.gripTaken(a, T.tip)) return;
      const h = this.trace(a, T.dir, step, true);
      // An egg it gets to before anything else in the way: the one he aimed at, or one square on its line.
      // (Eggs sit on the rock, so the rock just behind the one he aimed at doesn't count as in the way.)
      const reach = h ? before + h.dist : T.len;
      const aimed = this.tongueEgg;
      let egg = aimed && !aimed.eaten && aimed.at.distanceTo(T.from) <= reach + 0.45 ? aimed : null;
      if (!egg && this.inRock) egg = this.eggOnSegment(a, h ? h.point : T.tip, 0.38);
      // ...or a hound it brushes past before it gets there
      const near = egg || (h?.kind === 'hound' && h.hound?.alive) ? null : this.houndBrushed(a, h ? h.point : T.tip);
      if (egg) this.grabEgg(egg);
      else if (near) this.takeHold(near);
      else if (h && h.kind === 'spider' && h.spider) {
        this.hurtSpider(h.spider, h.point, T.dir, 1);
        T.tip.copy(h.point);
        T.state = 'back';
        this.ctx.audio.squelchPop();
      } else if (h && h.kind === 'hound' && h.hound && h.hound.alive) {
        this.takeHold(h.hound);
      } else if (h && h.kind === 'trap' && h.trap) {
        // Torn out of the ground
        this.hurtTrap(h.trap, 99, h.point, T.dir);
        this.ctx.audio.squelchPop();
        T.state = 'back';
      } else if (h) {
        T.tip.copy(h.point);
        T.len = T.tip.distanceTo(T.from);
        T.state = 'back';
        this.ctx.audio.squelchPop();
        this.drops.burst(h.point, h.normal, 6, 1.5, 0xc04a8a);
      } else if (T.len > this.reach || !lmb) T.state = 'back';
      if (T.state !== 'out') {
        this.tongueEgg = null;
        this.prey = null;
      }
    }
    if (this.eggGrab) this.updateEggGrab(dt);
    else if (T.state === 'hold' && this.holding && this.rig) this.swingHeld(dt, this.holding, this.rig, lmb);
    else this.grabArm.tremor = 0;
  }

  /** The middle of a hound, as it stands. */
  protected midOf(h: Hound, out: THREE.Vector3): THREE.Vector3 {
    return h.ragdoll ? (this.houndRag.get(h)?.torsoAt(out) ?? out.copy(h.group.position)) : out.set(0, HOUND_MID, 0).applyQuaternion(h.group.quaternion).add(h.group.position);
  }

  /** The hound a shot at the crosshair's meant for: the one it only just misses, in plain sight. */
  protected houndUnderAim(o: THREE.Vector3, dir: THREE.Vector3, clear: number): Hound | null {
    let best: Hound | null = null;
    let score = 1;
    const c = new THREE.Vector3();
    for (const h of this.hounds) {
      if (!h.alive || h.held || !h.group.visible) continue;
      this.midOf(h, c).sub(o);
      const along = c.dot(dir);
      if (along < 0.5 || along > Math.min(26, clear + 1)) continue;
      const off = c.addScaledVector(dir, -along).length() / (0.8 + along * 0.025);
      if (off >= score) continue;
      const to = this.midOf(h, new THREE.Vector3()).sub(o);
      const far = to.length();
      if (this.trace(o, to.divideScalar(far), far - 0.5, false)) continue;
      score = off;
      best = h;
    }
    return best;
  }

  /** A hound the tongue goes by near enough to catch, on its way from `a` to `b`. */
  protected houndBrushed(a: THREE.Vector3, b: THREE.Vector3): Hound | null {
    const ab = b.clone().sub(a);
    const l2 = Math.max(1e-6, ab.lengthSq());
    const c = new THREE.Vector3();
    for (const h of this.hounds) {
      if (!h.alive || h.held || !h.group.visible) continue;
      this.midOf(h, c).sub(a);
      const u = THREE.MathUtils.clamp(c.dot(ab) / l2, 0, 1);
      if (c.addScaledVector(ab, -u).length() < 0.62 * Math.max(1, h.group.scale.x)) return h;
    }
    return null;
  }

  /** What a held hound comes up against: the lie of the land, the trees and rocks, the cave round it. */
  protected grabWorld(): GrabWorld {
    if (this.rigWorld) return this.rigWorld;
    const up = V(0, 1, 0);
    const was = new THREE.Vector3();
    return (this.rigWorld = {
      ray: (from, d, len) => {
        const h = this.trace(from, d, len, false);
        if (!h) return null;
        const n = h.normal.clone();
        if (n.dot(d) > 0) n.negate();
        return { point: h.point, normal: n, object: h.obj };
      },
      limit: (q) => {
        const hd = this.holding;
        const crawls = hd instanceof Crawler;
        let out: THREE.Vector3 | null = null;
        if (this.inRock) {
          was.copy(q);
          W.confine(q, crawls ? 0.95 : 0.6);
          if (was.distanceToSquared(q) > 1e-6) out = q.clone().sub(was).setY(0).normalize();
        }
        const fl = W.floorY(q.x, q.z);
        const low = crawls ? HOUND_MID + 0.25 : 0.4;
        if (q.y < fl + low) {
          const n = W.normal(q.x, fl, q.z);
          if (this.inRock || n.y > 0.5) {
            q.y = fl + low;
            out ??= this.inRock ? up : n;
          } else {
            // (up against the foot of a wall: out from it, not up it)
            q.addScaledVector(n, Math.min(0.5, (fl + low - q.y) * n.y + 0.05));
            out = n;
          }
        }
        if (crawls) {
          // Curled up, its legs fold up over it to about here: kept under the roof
          if (hd.roofAt.distanceToSquared(q) > 0.1) {
            hd.roofY = this.roofOver(q.x, q.z, fl);
            hd.roofAt.copy(q);
          }
          const top = Math.max(fl + low, hd.roofY - 1.5 + HOUND_MID);
          if (q.y > top) {
            q.y = top;
            out ??= V(0, -1, 0);
          }
        }
        return out;
      }
    });
  }

  /** On the end of the tongue: hauled about after where he looks, hung by the scruff, kicking. */
  protected swingHeld(dt: number, hd: Hound, rig: GrabRig, lmb: boolean): void {
    const p = this.player;
    const T = this.tongue;
    if (!hd.alive || !lmb || rig.slipped) {
      this.dropHeld(lmb);
      return;
    }
    const dir = p.camera.getWorldDirection(new THREE.Vector3());
    const carry = V(p.velocity.x, 0, p.velocity.z);
    const there = rig.arrived;
    const hit = rig.hold(dt, p.camera.position, dir, HOUND_OUT, carry, this.grabWorld());
    this.seatHound(hd, rig);
    if (hit && there) this.slamHeld(hd, hit);
    if (this.holding !== hd || !hd.alive) return;
    // By the scruff, at the front of it
    T.tip.copy(rig.at).addScaledVector(rig.facing(new THREE.Vector3()), 0.42).addScaledVector(rig.up, 0.24);
    T.len = T.tip.distanceTo(T.from);
    const rel = rig.v.clone().sub(carry);
    const sp = rel.length();
    this.grabArm.tremor = 0.4 + Math.min(0.6, sp * 0.03);
    this.grabArm.drag = 0.5 + Math.min(0.5, sp * 0.04);
    this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.25);
    if (sp > 10.5 && this.t - this.whooshAt > 0.42) {
      this.whooshAt = this.t;
      this.ctx.audio.kickWhoosh();
    }
    // Swung into the others
    if (sp > 4.5 && there)
      for (const o of this.hounds) {
        if (o === hd || !o.alive || o.held) continue;
        const oc = this.midOf(o, new THREE.Vector3());
        if (oc.distanceTo(rig.at) < 1.45) {
          // Knocked flying with the swing
          const d = rel.clone().setY(0).normalize();
          o.knock.copy(d).multiplyScalar(Math.min(14, sp * 1.1));
          this.hurtHound(o, 99, oc, d);
          this.hurtHound(hd, 1, rig.at.clone(), d.clone().negate());
          rig.v.multiplyScalar(0.8);
          this.ctx.audio.bodyThud(0);
          this.shake = Math.max(this.shake, 0.35);
        }
      }
  }

  /** The hound where the rig has it, its nose up (hung by its front end). */
  protected seatHound(hd: Hound, rig: GrabRig): void {
    const g = hd.group;
    g.quaternion.copy(rig.q);
    if (!(hd instanceof Crawler)) g.quaternion.multiply(NOSE_UP);
    g.position.set(0, -HOUND_MID, 0).applyQuaternion(g.quaternion).add(rig.at);
  }

  protected takeHold(h: Hound): void {
    const T = this.tongue;
    const at = this.midOf(h, new THREE.Vector3());
    // (caught on its way through the air, or lying where it was thrown: it's the tongue's now, not the fall's)
    const rd = this.houndRag.get(h);
    if (rd) {
      const f = rd.facing(new THREE.Vector3()).setY(0);
      rd.release();
      const i = this.ragdolls.indexOf(rd);
      if (i >= 0) this.ragdolls.splice(i, 1);
      this.houndRag.delete(h);
      this.ragPrev.delete(h);
      h.ragdoll = false;
      h.body.position.set(0, HOUND_MID, 0);
      h.body.rotation.set(0, 0, 0);
      h.body.scale.set(1, 1, 1);
      if (f.lengthSq() > 1e-4) h.yaw = Math.atan2(f.x, f.z);
    }
    this.gettingUp.delete(h);
    this.holding = h;
    h.held = true;
    h.air = 0;
    h.airV = 0;
    h.state = 'recover';
    this.flung.delete(h);
    this.thrown.delete(h);
    this.acidFuse.delete(h);
    if (h instanceof Crawler) {
      // Torn off the roof, or off him
      if (this.seizedBy === h) this.endSeize(false);
      // Off the roof: down clear of it first (the right way up its legs would be in the rock)
      if (h.mode === 'ceiling' || h.mode === 'drop') at.y = Math.min(at.y, h.roofY - 1.6 + HOUND_MID);
      h.mode = 'floor';
      h.roll = 0;
      h.armTarget = 0;
      h.chewing = false;
    }
    T.state = 'hold';
    const k = Math.max(1, h.group.scale.x);
    this.rig = new GrabRig({ drop: 0.72 * k, r: (h instanceof Crawler ? 0.85 : 0.5) * k, flat: 0.36 * k, head: 0, front: 1 }).begin(at, h.yaw, V(0, 2.6, 0));
    this.drops.burst(T.tip, T.dir.clone().negate(), 8, 2, 0xc04a8a);
    if (!this.slamHinted) {
      this.slamHinted = true;
      this.hint('SWING IT INTO THE ROCK — HARD — TO KILL IT', 5);
    }
    this.ctx.audio.houndBite(0);
    if (h instanceof Crawler) this.ctx.audio.crawlerChitter(T.len);
    else this.ctx.audio.houndScreech(T.len, 'snarl');
    this.shake = Math.max(this.shake, 0.3);
  }

  /** Let go of what's on the end: thrown (`throwIt`) or just dropped as the tongue comes back. */
  protected dropHeld(stillHeld: boolean): void {
    const h = this.holding;
    const rig = this.rig;
    this.holding = null;
    this.rig = null;
    if (h && rig) {
      h.held = false;
      const p = this.player;
      if (p.alive) rig.launch(p.camera.getWorldDirection(new THREE.Vector3()), V(p.velocity.x, 0, p.velocity.z), 24);
      const v = rig.v.clone();
      if (h.alive) {
        if (this.inRock) this.intoCave(h);
        // (tumbling as hard as it's thrown)
        const rd = new HoundRagdoll(this.world, h, v, 5 + v.length() * 0.45);
        this.ragdolls.push(rd);
        this.houndRag.set(h, rd);
        this.ragPrev.set(h, v.clone());
        this.thrown.add(h);
        if (v.length() > 6) this.ctx.audio.kickWhoosh();
      } else if (!stillHeld) {
        this.flung.set(h, v);
        h.spin.set((Math.random() - 0.5) * 12, 0, (Math.random() - 0.5) * 12);
      }
    }
    this.tongue.state = 'back';
  }

  /**
   * The hound on the grabber's just been swung into something. Hard
   * enough and it bursts against it, dead, blood across the rock; less hard
   * and it's hurt, a smear where it hit; gently, nothing.
   */
  protected slamHeld(hd: Hound, c: GrabContact): void {
    if (c.speed < SLAM_HURT || this.t - this.slamAt < 0.25) return;
    this.slamAt = this.t;
    const n = c.normal;
    const kill = c.speed >= SLAM_KILL;
    const at = c.point;
    this.wallSplat(at, n, c.dir, kill, c.object);
    this.ctx.audio.bodyThud(0);
    this.ctx.audio.punchImpact(kill);
    this.drops.burst(at.clone().addScaledVector(n, 0.2), n, kill ? 40 : 14, kill ? 5 : 3, ALIEN_BLOOD);
    if (kill) {
      // Let go of it: it drops off the rock, broken
      this.holding = null;
      this.rig = null;
      hd.held = false;
      this.tongue.state = 'back';
      this.shake = Math.max(this.shake, 0.6);
      this.ctx.audio.kickImpact();
      const away = n.clone().setY(Math.max(0, n.y));
      if (away.lengthSq() < 1e-4) away.copy(c.dir).negate();
      this.hurtHound(hd, 99, at.clone().addScaledVector(n, 0.3), away.normalize(), false, { knock: 1.5 + c.speed * 0.12 });
    } else {
      this.shake = Math.max(this.shake, 0.15 + c.speed * 0.015);
      if (hd instanceof Crawler) this.ctx.audio.crawlerChitter(0);
      else this.ctx.audio.houndYelp(0);
      this.hurtHound(hd, 1, at.clone().addScaledVector(n, 0.3), c.dir);
    }
  }

  /** Blood across the rock where something hit it: a burst, stretched the way it was going, flecks round it; it runs. */
  /**
   * The rock you'd see near `at` (a hit on the cave's shape is on its smooth
   * outline; its real wall bulges in front of that or folds back behind):
   * found looking back at it along `n` from in front. Null if there's no mesh there.
   */
  protected onRock(at: THREE.Vector3, n: THREE.Vector3): { point: THREE.Vector3; normal: THREE.Vector3; obj: THREE.Object3D } | null {
    this.raycaster.set(at.clone().addScaledVector(n, 1.4), n.clone().negate());
    this.raycaster.far = 3.4;
    const w = this.raycaster.intersectObjects(this.level.shootables, false)[0];
    if (!w || !w.face) return null;
    const nn = w.face.normal.clone().transformDirection(w.object.matrixWorld);
    if (nn.dot(n) < 0) nn.negate();
    return { point: w.point.clone(), normal: nn, obj: w.object };
  }

  protected wallSplat(at: THREE.Vector3, n: THREE.Vector3, d: THREE.Vector3, big: boolean, obj?: THREE.Object3D): void {
    if (!obj) {
      const r = this.onRock(at, n);
      if (r) {
        at = r.point;
        n = r.normal;
        obj = r.obj;
      }
    }
    const tang = d.clone().addScaledVector(n, -d.dot(n));
    this.decals.place('blood', at, n, big ? 1.2 + Math.random() * 0.5 : 0.55 + Math.random() * 0.3, tang.lengthSq() > 0.01 ? tang : undefined, big ? 1.7 : 1.3, obj);
    // Round it, each found on the rock itself (it's not flat)
    const u = new THREE.Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).normalize();
    const w = new THREE.Vector3().crossVectors(n, u);
    const k = big ? 8 : 3;
    const back = n.clone().negate();
    for (let i = 0; i < k; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = (0.3 + Math.random()) * (big ? 1.5 : 0.7);
      const off = u.clone().multiplyScalar(Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r).addScaledVector(tang, 0.4 * r);
      const q = at.clone().add(off);
      const rk = obj ? this.onRock(q, n) : null;
      const h = rk ?? this.trace(q.clone().addScaledVector(n, 0.6), back, 1.5, false);
      if (h) this.decals.place('blood', h.point, h.normal, 0.15 + Math.random() * (big ? 0.55 : 0.3), off, 1.6, rk ? rk.obj : (h as Hit).obj);
    }
    // And a pool below, where it runs down to
    if (big) this.groundSplat(at.clone().addScaledVector(n, 0.5), 0.9 + Math.random() * 0.5, 'pool');
  }

  /**
   * A hound thrown off the grabber, loose: whatever it hits on the way it
   * hits hard (blood where it does, and it's hurt, but a throw never kills
   * it); it bowls over any it flies into; once it's lain still a moment it
   * gets back up.
   */
  protected updateThrown(h: Hound): void {
    const rd = this.houndRag.get(h);
    if (!rd) {
      h.ragdoll = false;
      return;
    }
    const at = rd.torsoAt(new THREE.Vector3());
    const v = rd.torsoVel(new THREE.Vector3());
    const prev = this.ragPrev.get(h) ?? v.clone();
    const sp0 = prev.length();
    if (sp0 > 6 && prev.distanceTo(v) > 5.5) {
      // Stopped short: it's hit something
      const d = prev.clone().normalize();
      const wall = this.trace(at, d, 1.4, false);
      if (wall) this.wallSplat(wall.point, wall.normal, d, sp0 > SLAM_KILL, wall.obj);
      else this.groundSplat(at, 0.6 + Math.random() * 0.4, 'blood', d);
      this.ctx.audio.bodyThud(at.distanceTo(this.player.position));
      this.drops.burst(at.clone(), d.clone().negate().setY(0.5), 14, 3, ALIEN_BLOOD);
      this.hurtHound(h, Math.max(1, (sp0 - v.length()) * 0.18), at.clone(), d, false, { mercy: true });
    }
    this.ragPrev.set(h, v.clone());
    if (v.length() > 5)
      for (const o of this.hounds) {
        if (o === h || !o.alive || o.held || o.ragdoll) continue;
        if (o.group.position.clone().setY(at.y).distanceTo(at) < 1.3 && Math.abs(o.group.position.y + 0.7 - at.y) < 1.2) {
          o.knock.copy(v).setY(0).multiplyScalar(0.8);
          this.hurtHound(o, 99, o.group.position.clone().add(V(0, 0.7, 0)), v.clone().normalize());
          this.ctx.audio.bodyThud(0);
        }
      }
    // Lain still a moment (or near enough: wet rock lets a body creep), or long enough
    if (rd.stillT > 0.35 || (rd.age > 1.6 && v.length() < 0.7) || rd.age > 4) {
      // Lain still a moment: up again, facing the way its body lay
      const f = rd.facing(new THREE.Vector3()).setY(0);
      const q0 = h.group.quaternion.clone();
      const y0 = h.group.position.y;
      rd.release();
      const i = this.ragdolls.indexOf(rd);
      if (i >= 0) this.ragdolls.splice(i, 1);
      this.houndRag.delete(h);
      this.ragPrev.delete(h);
      this.thrown.delete(h);
      if (f.lengthSq() > 1e-4) h.yaw = Math.atan2(f.x, f.z);
      h.group.rotation.set(0, h.yaw, 0);
      h.group.position.set(at.x, 0, at.z);
      W.confine(h.group.position, 0.6);
      h.group.position.y = W.groundY(h.group.position.x, h.group.position.z);
      h.body.position.set(0, 0.72, 0);
      h.body.rotation.set(0, 0, 0);
      h.body.scale.set(1, 1, 1);
      h.state = 'recover';
      h.stateT = -0.6;
      h.speed = 0;
      this.gettingUp.set(h, { q0, y0, t: 0 });
    }
  }

  /** Bodies dying in acid: through green, glowing faintly, smoking. */
  protected updateGreening(dt: number): void {
    for (let i = this.greening.length - 1; i >= 0; i--) {
      const b = this.greening[i];
      b.t += dt;
      if (!b.mats) {
        // Its own copies of its materials, to colour (they're shared by every one of them)
        b.mats = [];
        const seen = new Map<THREE.Material, THREE.Material>();
        b.root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh || !m.visible) return;
          const src = m.material as THREE.Material;
          if (Array.isArray(src) || !('color' in src)) return;
          let c = seen.get(src);
          if (!c) {
            c = src.clone();
            // (what's been done to how it's drawn isn't copied with it: without that it's made all over again, on the frame it's hit)
            c.onBeforeCompile = src.onBeforeCompile;
            c.customProgramCacheKey = src.customProgramCacheKey;
            seen.set(src, c);
            const mm = c as THREE.MeshStandardMaterial;
            b.mats!.push({ m: mm, c0: mm.color.clone(), e0: mm.emissive ? mm.emissive.clone() : null });
          }
          m.material = c;
        });
      }
      const k = smooth(Math.min(1, b.t / 1.8));
      for (const e of b.mats) {
        e.m.color.copy(e.c0).lerp(ACID_GREEN, k * 0.9);
        if (e.e0) (e.m as THREE.MeshStandardMaterial).emissive.copy(e.e0).lerp(ACID_GLOW, k * 0.6);
      }
      const at = b.root.getWorldPosition(new THREE.Vector3());
      if (b.t < 3.5 && Math.random() < dt * 5) this.particles.smokeColumn(at.clone().add(V(0, 0.3, 0)), 0.3, 1);
      if (b.t < 2.5 && Math.random() < dt * 6) this.drops.burst(at.clone().add(V(0, 0.4, 0)), V(0, 1, 0), 3, 1.2, ACID);
      if (b.t > 4) this.greening.splice(i, 1);
    }
  }

  protected retract(T: GrabTongue): void {
    if (T === this.tongue && this.holding) this.dropHeld(false);
    if (T.state !== 'idle') T.state = 'back';
  }

  /** Both tongues: his from where his cannon's mouth is now, the arm having moved. */
  protected updateTongues(dt: number): void {
    if (this.tongue.state !== 'idle') {
      this.grabArm.muzzleWorld(this.tongue.from);
      this.grabArm.barrelWorld(this.barrel);
    }
    this.tongue.update(dt);
    this.bossTongue.update(dt);
    // The big one's tongue-tip is a thing to shoot
    const BT = this.bossTongue;
    this.tongueHit.position.copy(BT.tip);
    this.tongueHit.visible = BT.state === 'out';
  }

  // ============================================================ acid

  protected buildPools(): void {
    for (let i = 0; i < 280; i++) {
      const mat = puddleMaterial(Math.random() * 40);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2, 10, 10), mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.puddles.push({ mesh, mat, x: 0, z: 0, y: 0, r: 1, life: 0, max: 1, enemy: false, burn: 0 });
    }
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff5a20, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    for (let i = 0; i < 48; i++) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), ringMat.clone());
      ring.rotation.x = -Math.PI / 2;
      ring.visible = false;
      ring.renderOrder = 4;
      this.scene.add(ring);
      this.markers.push({ mesh: ring, t: 0, land: -1, r: 1 });
    }
  }

  /** A pool of acid where something came down: lying on the ground, whatever its shape. */
  /**
   * Where a pool lands at (x, z) from a splash at height `y`: if that's up a
   * wall (the ground there far above the splash), out from the wall to the
   * floor at its foot. Its height there.
   */
  protected floorAt(x: number, y: number, z: number): { x: number; z: number; y: number } {
    let gy = W.groundY(x, z);
    if (gy <= y + 0.6) return { x, z, y: gy };
    const n = W.normal(x, y, z).setY(0);
    if (n.lengthSq() < 1e-4) n.set(-x, 0, -z);
    n.normalize();
    for (let k = 0; k < 24 && gy > y + 0.6; k++) {
      x += n.x * 0.25;
      z += n.z * 0.25;
      gy = W.groundY(x, z);
    }
    return { x, z, y: gy };
  }

  /**
   * A point of a pool's outline (`u`, `v` in −1..1 across it) laid on the
   * ground round its middle at height `y0`: where the ground steps up a wall
   * or drops away, the outline's pulled in short of it rather than climbing it.
   */
  protected drape(cx: number, cz: number, r: number, u: number, v: number, y0: number, out: THREE.Vector3): THREE.Vector3 {
    let s = 1;
    let x = cx + u * r;
    let z = cz + v * r;
    let gy = W.groundY(x, z);
    for (let k = 0; k < 8 && Math.abs(gy - y0) > 0.45; k++) {
      s *= 0.72;
      x = cx + u * r * s;
      z = cz + v * r * s;
      gy = W.groundY(x, z);
    }
    return out.set(x, THREE.MathUtils.clamp(gy, y0 - 0.45, y0 + 0.45), z);
  }

  protected spawnPuddle(x0: number, z0: number, r: number, enemy: boolean, life = 6, fromY = Infinity): void {
    const f = this.floorAt(x0, fromY, z0);
    const x = f.x;
    const z = f.z;
    const y0 = f.y;
    if (W.inLake(x, z) && y0 < WATER_Y) return;
    const pd = this.puddles.reduce((a, b) => (b.life < a.life ? b : a));
    pd.x = x;
    pd.z = z;
    pd.y = y0;
    pd.r = r;
    pd.life = life;
    pd.max = life;
    pd.enemy = enemy;
    pd.burn = 0.5;
    const pos = pd.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uv = pd.mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
    const q = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      this.drape(x, z, r, uv.getX(i) * 2 - 1, -(uv.getY(i) * 2 - 1), y0, q);
      pos.setXYZ(i, q.x, q.y + 0.06, q.z);
    }
    pos.needsUpdate = true;
    pd.mesh.geometry.computeBoundingSphere();
    pd.mesh.visible = true;
    this.drops.burst(V(x, y0 + 0.1, z), V(0, 1, 0), 16, 3, ACID);
    this.ctx.audio.gooSplat(Math.hypot(x - this.player.position.x, z - this.player.position.z));
  }

  protected static poolTex: THREE.CanvasTexture | null = null;
  private static poolMat(color: number): THREE.MeshStandardMaterial {
    if (!Level16Scene.poolTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = '#fff';
      for (let k = 0; k < 14; k++) {
        const a = Math.random() * 6.28;
        const d = Math.random() * 30;
        g.beginPath();
        g.ellipse(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 18 + Math.random() * 22, 14 + Math.random() * 18, Math.random() * 3, 0, Math.PI * 2);
        g.fill();
      }
      for (let k = 0; k < 20; k++) {
        g.beginPath();
        const a = Math.random() * 6.28;
        g.arc(64 + Math.cos(a) * (40 + Math.random() * 18), 64 + Math.sin(a) * (40 + Math.random() * 18), 2 + Math.random() * 5, 0, Math.PI * 2);
        g.fill();
      }
      Level16Scene.poolTex = new THREE.CanvasTexture(c);
    }
    return new THREE.MeshStandardMaterial({ color, alphaMap: Level16Scene.poolTex, transparent: true, opacity: 0.92, roughness: 0.08, metalness: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  }
  protected bloodPool(x: number, z: number, r: number, color: number): void {
    const geo = new THREE.PlaneGeometry(2, 2, 8, 8);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const y0 = W.groundY(x, z);
    const q = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      this.drape(x, z, r, uv.getX(i) * 2 - 1, -(uv.getY(i) * 2 - 1), y0, q);
      pos.setXYZ(i, q.x, q.y + 0.035, q.z);
    }
    geo.computeVertexNormals();
    const mat = Level16Scene.poolMat(color);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 2;
    mesh.scale.setScalar(0.01);
    this.scene.add(mesh);
    this.bloodPools.push({ mesh, mat, r, t: 0 });
    if (this.bloodPools.length > 40) {
      const old = this.bloodPools.shift()!;
      this.scene.remove(old.mesh);
      old.mesh.geometry.dispose();
      old.mat.dispose();
    }
  }

  /** Spreading out from the middle (the geometry's in world space, so it grows about its own centre). */
  protected updateBloodPools(dt: number): void {
    for (const b of this.bloodPools) {
      if (b.t >= 3) continue;
      b.t += dt;
      const k = Math.min(1, b.t / 3);
      const s = 0.15 + 0.85 * (1 - Math.pow(1 - k, 2));
      const pos = b.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      b.mesh.geometry.computeBoundingSphere();
      const c = b.mesh.geometry.boundingSphere!.center;
      b.mesh.position.set(c.x * (1 - s), 0, c.z * (1 - s));
      b.mesh.scale.set(s, 1, s);
      void pos;
    }
  }

  protected mark(x: number, z: number, r: number, land: number): void {
    const m = this.markers.find((k) => k.land < 0);
    if (!m) return;
    m.t = 0;
    m.land = land;
    m.r = r;
    m.mesh.position.set(x, W.groundY(x, z) + 0.12, z);
    m.mesh.visible = true;
  }

  protected updateAcid(dt: number): void {
    const p = this.player;
    const pp = p.position;
    const seg = new THREE.Vector3();
    // ---- His globs: whatever they hit, a pool where they land
    this.acidShots.update(dt, this.t, (s, a, b) => {
      seg.subVectors(b, a);
      const len = seg.length();
      if (len < 1e-5) return false;
      seg.divideScalar(len);
      const h = this.trace(a, seg, len, true);
      if (!h) return false;
      this.acidHit(s, h, seg);
      return true;
    });
    // ---- Its globs: on him, or on the ground
    this.bossAcid.update(dt, this.t, (shot, a, b) => {
      seg.subVectors(b, a);
      const len = seg.length();
      if (len < 1e-5) return false;
      seg.divideScalar(len);
      if (p.alive) {
        const c = pp.clone().add(V(0, 0.95, 0));
        const t = THREE.MathUtils.clamp(c.clone().sub(a).dot(seg), 0, len);
        const near = a.clone().addScaledVector(seg, t);
        if (Math.abs(near.x - c.x) < 0.4 && Math.abs(near.z - c.z) < 0.4 && Math.abs(near.y - c.y) < 0.95) {
          this.shake = Math.max(this.shake, 0.4);
          this.vignette.style.opacity = '0.8';
          p.hit('ACID', a.clone());
          this.spawnPuddle(near.x, near.z, 1.7, true, 6, near.y);
          return true;
        }
      }
      if (b.y < W.groundY(b.x, b.z)) {
        this.spawnPuddle(b.x, b.z, PUDDLE_R, true, shot.damage, a.y);
        return true;
      }
      return false;
    });
    // ---- The warning rings: closing in on where it'll land, pulsing
    for (const m of this.markers) {
      if (m.land < 0) continue;
      m.t += dt;
      const k = Math.min(1, m.t / m.land);
      m.mesh.scale.setScalar(m.r * (1 + (1 - k) * 1.3));
      (m.mesh.material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.35 * Math.abs(Math.sin(m.t * (6 + k * 10)));
      if (m.t >= m.land) {
        m.land = -1;
        m.mesh.visible = false;
      }
    }
    // ---- Melting: stopped where it stands, smoking, and down in it a second and a half from the first touch
    for (const [h, t0] of this.acidFuse) {
      if (!h.alive) {
        this.acidFuse.delete(h);
        continue;
      }
      const g = h.group.position;
      const k = (this.t - t0) / 1.6;
      h.speed *= Math.exp(-dt * (5 + k * 8));
      h.knock.multiplyScalar(Math.exp(-dt * 6));
      if (Math.random() < dt * 6) this.particles.smokeColumn(g.clone().add(V(0, 0.5, 0)), 0.35, 1);
      if (Math.random() < dt * 5) this.drops.burst(g.clone().add(V(0, 0.6, 0)), V(0, 1, 0), 3, 1.2, ACID);
      if (this.hissT <= 0) {
        this.hissT = 0.45;
        this.ctx.audio.fireCrackle(g.distanceTo(pp));
      }
      if (k >= 1) this.hurtHound(h, 999, g.clone().add(V(0, 0.5, 0)), V(0, 1, 0), true);
    }
    // ---- The pools: eat what's in them, then dry up
    this.hissT -= dt;
    let inAcid: Puddle | null = null;
    for (const pd of this.puddles) {
      if (pd.life <= 0) continue;
      pd.life -= dt;
      const grow = Math.min(1, (pd.max - pd.life) / 0.25);
      pd.mat.uniforms.uFade.value = Math.min(1, pd.life / 0.9) * grow;
      pd.mat.uniforms.uT.value = this.t;
      if (pd.life <= 0) {
        pd.mesh.visible = false;
        continue;
      }
      const r = pd.r * 0.82;
      if (Math.random() < dt * 3) this.drops.burst(V(pd.x + (Math.random() - 0.5) * pd.r, W.groundY(pd.x, pd.z) + 0.1, pd.z + (Math.random() - 0.5) * pd.r), V(0, 1, 0), 2, 0.8, ACID);
      // Hounds that step in it are done for
      for (const h of this.hounds) {
        if (!h.alive || h.held || this.flung.has(h)) continue;
        if (h instanceof Crawler && (h.mode === 'ceiling' || h.mode === 'drop')) continue;
        const g = h.group.position;
        if (Math.hypot(g.x - pd.x, g.z - pd.z) > r + 0.3 || Math.abs(g.y - pd.y) > 2.5) continue;
        if (!this.acidFuse.has(h)) this.acidFuse.set(h, this.t);
      }
      // Maws in it die
      for (const m of this.traps) {
        if (m.state === 'dead') continue;
        const g = m.group.position;
        if (Math.hypot(g.x - pd.x, g.z - pd.z) < r + 0.4) {
          m.hp -= dt * 1.5;
          if (m.hp <= 0) this.hurtTrap(m, 1, g.clone().add(V(0, 0.3, 0)), V(0, 1, 0));
        }
      }
      // Its acid burns him
      if (pd.enemy && p.alive && Math.hypot(pp.x - pd.x, pp.z - pd.z) < r && pp.y - W.groundY(pp.x, pp.z) < 0.4) inAcid = pd;
    }
    if (inAcid) {
      this.burnT += dt;
      this.vignette.style.opacity = '0.55';
      if (this.burnT > 0.85) {
        this.burnT = 0;
        this.ctx.audio.fireCrackle(0);
        this.shake = Math.max(this.shake, 0.25);
        p.hit('ACID', V(inAcid.x, pp.y, inAcid.z));
      }
    } else this.burnT = Math.min(this.burnT, 0.5);
  }

  protected acidHit(s: GlowShot, h: Hit, dir: THREE.Vector3): void {
    this.drops.burst(h.point, h.normal, 14, 2.6, ACID);
    if (h.kind === 'hound' && h.hound) {
      if (!this.acidFuse.has(h.hound)) this.acidFuse.set(h.hound, this.t - 0.5);
      this.hurtHound(h.hound, s.damage, h.point, dir, true);
    }
    else if (h.kind === 'spider' && h.spider) this.hurtSpider(h.spider, h.point, dir, 0.6);
    else if (h.kind === 'boss') this.hurtBoss(s.damage * 2, h.point, dir, !!h.head);
    else if (h.kind === 'trap' && h.trap) this.hurtTrap(h.trap, s.damage * 2, h.point, dir);
    else if (h.kind === 'tongue') this.hurtTongue(3);
    this.spawnPuddle(h.point.x, h.point.z, 1.6, false, 3.2, h.point.y);
  }

  // ============================================================ the big one

  /**
   * It circles him; every so often it does one of four things. It lobs acid
   * at him (rings on the ground where it'll land); it sprays a whole field
   * of it round him (get out — the pressure shotgun); it sends its grabber
   * for him (shoot the tongue-tip, or if it gets him, F to tear free before
   * it pulls him in to its mouth); or it reaches for a tree, tears it up and
   * drags it along the ground through where he's standing (jump it, or get
   * out of the way).
   */
  protected updateBoss(dt: number): void {
    const b = this.boss;
    const p = this.player;
    if (!b.alive) {
      b.update(dt, this.bossVel.set(0, 0, 0), [null, null]);
      return;
    }
    if (!this.bossAwake) {
      b.update(dt, this.bossVel.set(0, 0, 0), [null, null]);
      if (this.playable && p.position.z < -82) this.wakeBoss();
      return;
    }
    const pp = p.position;
    const to = V(pp.x - b.at.x, 0, pp.z - b.at.z);
    const dist = to.length();
    to.normalize();
    const enraged = b.hp < b.maxHp * 0.5;
    // ---- Moving: circling him, standing still while it reaches
    const still = this.move === 'grab' || this.move === 'tree' || this.move === 'stagger' || this.move === 'spray';
    this.bossSideT -= dt;
    if (this.bossSideT <= 0) {
      this.bossSideT = 4 + Math.random() * 4;
      this.bossSide = Math.random() < 0.5 ? -1 : 1;
    }
    const radial = THREE.MathUtils.clamp((dist - 15) * 0.5, -3.5, 2.5);
    const want = to.clone().multiplyScalar(radial).add(V(-to.z, 0, to.x).multiplyScalar(this.bossSide * (enraged ? 3.2 : 2.2)));
    const off = V(b.at.x - ARENA.x, 0, b.at.z - ARENA.z);
    if (off.length() > 20) want.addScaledVector(off.normalize(), -3);
    if (!p.alive || this.phase !== 'play' || still) want.set(0, 0, 0);
    this.bossVel.lerp(want, Math.min(1, dt * 1.5));
    b.at.x += this.bossVel.x * dt;
    b.at.z += this.bossVel.z * dt;
    b.at.y = W.groundY(b.at.x, b.at.z);
    // Faces him (or, reaching for a tree, the tree)
    let faceAt = pp;
    if (this.tree && this.tree.stage !== 'drag') faceAt = this.bossTongue.tip;
    const face = Math.atan2(faceAt.x - b.at.x, faceAt.z - b.at.z);
    const dy = Math.atan2(Math.sin(face - b.yaw), Math.cos(face - b.yaw));
    b.yaw += THREE.MathUtils.clamp(dy, -dt * 1.6, dt * 1.6);
    // Arms: the acid one up for a lob, the grabber at its tongue's tip
    const up = b.at.clone().addScaledVector(to, 6).add(V(0, 14, 0));
    const aimAcid = this.move === 'mortar' || this.move === 'spray' ? up : p.camera.position.clone();
    const aimGrab = this.bossTongue.state !== 'idle' ? this.bossTongue.tip.clone() : p.camera.position.clone();
    if (this.eating) {
      // (eating: its arms down and out of the way of its mouth)
      const F = V(Math.sin(b.yaw), 0, Math.cos(b.yaw));
      aimAcid.copy(b.muzzle(0)).addScaledVector(F, 2).add(V(-F.z * -4, -6, F.x * -4));
      if (this.eating.munches > 1) aimGrab.copy(b.muzzle(1)).addScaledVector(F, 2).add(V(-F.z * 4, -6, F.x * 4));
    }
    b.update(dt, this.bossVel, [aimAcid, aimGrab]);
    // He's in its way: it shoves him off
    if (dist < 3.4 && p.alive && !this.grabbed && !this.eating) {
      p.launch(V(to.x, 0.35, to.z).normalize(), 7);
      if (this.t - this.lastStomp > 1.2) {
        this.lastStomp = this.t;
        p.hit(BOSS_NAME, b.at.clone());
        this.ctx.audio.stomp(dist);
        this.shake = Math.max(this.shake, 0.7);
      }
    }
    this.hud.setBoss(BOSS_NAME, b.hp / b.maxHp);
    if (!p.alive || this.phase !== 'play') return;
    // ---- What it's doing
    this.moveT += dt;
    const T = this.bossTongue;
    T.from.copy(b.muzzle(1));
    // (its mouth full: nothing else till he's down)
    if (this.eating) return;
    switch (this.move) {
      case 'idle': {
        if (this.moveT > (enraged ? 1.3 : 2.1)) {
          const order: BossMove[] = ['mortar', 'grab', 'brood', 'spray', 'tree'];
          let next = order[this.moveI++ % order.length];
          if (next === 'tree' && this.treeUsed.every((u) => u)) next = 'mortar';
          if (next === 'brood' && (b.ripeSacs() < 3 || this.spiders.filter((s) => s.alive).length > 3)) next = 'grab';
          this.startMove(next);
        }
        break;
      }
      case 'mortar': {
        // A barrage up into the air, coming down all over the ground round him: a ring where each will land,
        // spaced so there's somewhere between them to stand — he has to get into a gap before it comes down
        const pts = this.mortarPts;
        const n = pts.length;
        while (this.moveShots < n && this.moveT > 0.35 + this.moveShots * 0.07) {
          const q = pts[this.moveShots];
          this.lob(q.x, q.z, PUDDLE_R, 2.1 + this.moveShots * 0.02);
          this.moveShots++;
        }
        if (this.moveShots >= n && this.moveT > 0.35 + n * 0.07 + 2.8) this.startMove('idle');
        break;
      }
      case 'spray': {
        // Arc after arc of it, out from its feet toward him, each wider than the last; the near ones dry first,
        // so the way out is over the wave toward the tip (a pressure shot)
        const S = this.spray;
        const gap = enraged ? 0.32 : 0.38;
        if (this.moveShots < S.arcs && this.moveT >= 0.7 + this.moveShots * gap) {
          const k = this.moveShots;
          const r = 4 + k * S.step;
          // Each arc fans wider than the last: by the far ones, well over a right angle across
          const w = 0.38 + k * 0.17;
          const n = Math.max(3, Math.ceil((2 * w * r) / 3.1) + 1);
          for (let j = 0; j < n; j++) {
            const a = S.base - w + (2 * w * j) / (n - 1);
            this.lob(S.o.x + Math.sin(a) * r, S.o.z + Math.cos(a) * r, PUDDLE_R, 0.9, 1.9 + k * 0.05, false);
          }
          this.moveShots++;
          this.shake = Math.max(this.shake, 0.2);
          if (k === 0 && !this.sprayHinted) {
            this.sprayHinted = true;
            this.hint('A WAVE OF ACID — JUMP IT WITH A PRESSURE SHOT, TOWARD WHERE IT STARTED (IT DRIES THERE FIRST)', 6);
          }
        }
        if (this.moveShots >= S.arcs && this.moveT > 0.7 + S.arcs * gap + 1.4) this.startMove('idle');
        break;
      }
      case 'grab': {
        // Its tongue comes for him, steering after him; shoot the tip
        if (T.state === 'out') {
          // Locked on: it goes for where he is now, whatever he does; it can't be outrun or dodged, only shot
          const target = p.camera.position.clone().add(V(0, -0.35, 0));
          T.dir.copy(target).sub(T.tip).normalize();
          const sp = (enraged ? 11 : 9) + Math.min(4, this.moveT * 0.8);
          T.tip.addScaledVector(T.dir, Math.min(sp * dt, T.tip.distanceTo(target)));
          T.len = T.tip.distanceTo(T.from);
          if (T.tip.distanceTo(target) < 0.9) {
            if (this.eating || this.grabbed) this.retract(T);
            else this.seize();
          } else if (this.moveT > 16) this.retract(T);
        }
        if (T.state === 'idle' && !this.grabbed) this.startMove('idle');
        break;
      }
      case 'tree':
        this.updateTreeDrag(dt);
        break;
      case 'brood': {
        // Its sacs swell, pulse, glow; then they burst and what's in them comes out running
        b.swell = Math.min(1, this.moveT / 1.6);
        if (Math.random() < dt * 8) this.shake = Math.max(this.shake, 0.1 * b.swell);
        if (this.moveShots === 0 && this.moveT > 1.6) {
          this.moveShots = 1;
          // (one sac in three has one fewer in it: ten out of the six, fifteen or so once it's angry)
          b.popSacs().forEach((at, i) => this.hatch(at, (enraged ? 3 : 2) - (i % 3 === 1 ? 1 : 0)));
          this.ctx.audio.gooSplat(this.player.position.distanceTo(b.at));
          this.ctx.audio.beastCall(this.player.position.distanceTo(b.at));
          this.shake = Math.max(this.shake, 0.45);
          if (!this.broodHinted) {
            this.broodHinted = true;
            this.hint('ITS SACS BURST — KILL EVERY ONE OF THEM BEFORE THEY GET TO YOU', 6);
          }
        }
        if (this.moveT > 3.2) this.startMove('idle');
        break;
      }
      case 'stagger':
        if (this.moveT > 1.6) this.startMove('idle');
        break;
    }
  }
  protected sprayHinted = false;
  protected mortarPts: { x: number; z: number }[] = [];
  /** Under half its health: angrier. */
  protected bossHalf(): boolean {
    return this.boss.hp < this.boss.maxHp * 0.5;
  }
  protected treeHitT = -10;
  protected treeR = 12;
  /** The spray: where it comes from, which way, how many arcs. */
  protected spray = { o: new THREE.Vector3(), base: 0, arcs: 6, step: 2.4 };
  protected grabHinted = false;

  protected startMove(m: BossMove): void {
    this.move = m;
    this.moveT = 0;
    this.moveShots = 0;
    const b = this.boss;
    const T = this.bossTongue;
    const d = this.player.position.distanceTo(b.at);
    if (m === 'spray') {
      this.ctx.audio.giantRoar(0.8, d);
      const pp = this.player.position;
      this.spray.o.copy(b.at);
      this.spray.base = Math.atan2(pp.x - b.at.x, pp.z - b.at.z);
      this.spray.arcs = THREE.MathUtils.clamp(Math.ceil((d + 12 - 4) / 2.6), 5, 12);
      // Far off, the arcs further apart: it still reaches well past him
      this.spray.step = Math.max(2.6, (d + 12 - 4) / (this.spray.arcs - 1));
    }
    if (m === 'mortar') {
      // Where it all comes down: one on him (where he's heading), the rest thrown over the ground round him,
      // never closer than 5.4 m to each other, so a ring's width of clear ground lies between them
      const pp = this.player.position;
      const lead = this.player.velocity.clone().multiplyScalar(0.5);
      const pts: { x: number; z: number }[] = [{ x: pp.x + lead.x, z: pp.z + lead.z }];
      const want = this.bossHalf() ? 18 : 14;
      for (let tries = 0; tries < 600 && pts.length < want; tries++) {
        const a = Math.random() * Math.PI * 2;
        const r = 2 + Math.sqrt(Math.random()) * 11;
        const x = pp.x + Math.cos(a) * r;
        const z = pp.z + Math.sin(a) * r;
        if (pts.every((q) => Math.hypot(q.x - x, q.z - z) > 5.4)) pts.push({ x, z });
      }
      // Fired nearest-first, so the ones close to him are up first
      this.mortarPts = pts.sort((u, v) => Math.hypot(u.x - pp.x, u.z - pp.z) - Math.hypot(v.x - pp.x, v.z - pp.z));
    }
    if (m === 'grab') {
      T.from.copy(b.muzzle(1));
      T.tip.copy(T.from);
      T.dir.copy(this.player.camera.position).sub(T.from).normalize();
      T.state = 'out';
      T.len = 0;
      this.tongueHp = 4.5;
      this.ctx.audio.kickWhoosh();
      this.ctx.audio.beastCall(d);
      if (!this.grabHinted) {
        this.grabHinted = true;
        this.hint('ITS GRABBER — SHOOT THE TIP BEFORE IT GETS YOU', 5);
      }
    }
    if (m === 'tree') {
      // The tree with him most nearly between it and the big one
      let best = -1;
      let bestScore = Infinity;
      const pp = this.player.position;
      this.level.arenaTrees.forEach((t, i) => {
        if (this.treeUsed[i]) return;
        const ax = t.x;
        const az = t.z;
        const dx = b.at.x - ax;
        const dz = b.at.z - az;
        const l2 = dx * dx + dz * dz;
        const u = THREE.MathUtils.clamp(((pp.x - ax) * dx + (pp.z - az) * dz) / l2, 0, 1);
        const off = Math.hypot(pp.x - ax - dx * u, pp.z - az - dz * u);
        const score = off + (u < 0.1 || u > 0.9 ? 20 : 0);
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      });
      if (best < 0) {
        this.startMove('idle');
        return;
      }
      this.treeUsed[best] = true;
      const t = this.level.arenaTrees[best];
      T.from.copy(b.muzzle(1));
      T.tip.copy(T.from);
      T.state = 'out';
      T.len = 0;
      this.tongueHp = 99;
      const grabAt = V(t.x, W.groundY(t.x, t.z) + 2.2, t.z);
      T.dir.copy(grabAt).sub(T.from).normalize();
      this.tree = { i: best, stage: 'reach', t: 0, from: V(t.x, W.groundY(t.x, t.z), t.z), to: new THREE.Vector3(), dir: new THREE.Vector3(), hit: false, p0: new THREE.Vector3(), q0: new THREE.Quaternion() };
      this.ctx.audio.giantRoar(0.6, d);
    }
  }

  /** One glob of acid on a high arc from the acid arm to (x, z), landing in `tf` seconds; a ring there till it does. */
  protected lob(x: number, z: number, r: number, tf: number, life = 6, ring = true): void {
    const from = this.boss.muzzle(0);
    const y = W.groundY(x, z);
    const v = V((x - from.x) / tf, (y - from.y) / tf + 0.5 * ACID_G * tf, (z - from.z) / tf);
    // (the shot's 'damage' is how long the pool it leaves lasts)
    this.bossAcid.fire(from, v, 'enemy', life);
    if (ring) this.mark(x, z, r, tf);
    this.boss.kick[0] = 1;
    this.ctx.audio.gooShot();
  }

  /** The tree: the tongue to it, round it, it comes down across the way, and it's dragged at him. */
  protected updateTreeDrag(dt: number): void {
    const tr = this.tree;
    const b = this.boss;
    const T = this.bossTongue;
    if (!tr) {
      this.startMove('idle');
      return;
    }
    const tree = this.level.arenaTrees[tr.i];
    const g = tree.group;
    tr.t += dt;
    if (tr.stage === 'reach') {
      const target = tr.from.clone().add(V(0, 2.2, 0));
      T.dir.copy(target).sub(T.tip).normalize();
      T.tip.addScaledVector(T.dir, Math.min(18 * dt, T.tip.distanceTo(target)));
      T.len = T.tip.distanceTo(T.from);
      if (T.tip.distanceTo(target) < 0.2) {
        tr.stage = 'wrap';
        tr.t = 0;
        this.ctx.audio.houndBite(T.len);
        this.drops.burst(target, V(0, 1, 0), 10, 2, 0x6a5040);
      }
    } else if (tr.stage === 'wrap') {
      g.rotation.z = Math.sin(tr.t * 30) * 0.03;
      if (tr.t > 0.5) {
        tr.stage = 'lift';
        tr.t = 0;
        this.treeCols[tr.i].disabled = true;
        this.allCols = [];
        this.ctx.audio.wallCollapse();
        this.shake = Math.max(this.shake, 0.6);
        this.particles.dust(tr.from.clone(), 3);
        this.drops.burst(tr.from.clone().add(V(0, 0.2, 0)), V(0, 1, 0), 30, 4, 0x5a4a30);
        g.rotation.z = 0;
        tr.q0.copy(g.quaternion);
      }
    } else if (tr.stage === 'lift') {
      // Torn up out of the ground, roots and all, shaking
      const k = smooth(tr.t / 0.55);
      g.quaternion.copy(tr.q0).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.sin(tr.t * 25) * 0.05 * (1 - k))));
      g.position.set(tr.from.x + Math.sin(tr.t * 40) * 0.04 * (1 - k), tr.from.y + k * 1.8, tr.from.z);
      T.tip.copy(g.position).add(V(0, 2.2, 0));
      T.len = T.tip.distanceTo(T.from);
      if (Math.random() < 0.5) this.particles.dust(tr.from.clone(), 1.2);
      if (tr.t > 0.55) {
        // Where it'll be set down to drag from: on a circle round it, the way round that brings it to him soonest
        const a0 = Math.atan2(tr.from.x - b.at.x, tr.from.z - b.at.z);
        const ap = Math.atan2(this.player.position.x - b.at.x, this.player.position.z - b.at.z);
        const R0 = THREE.MathUtils.clamp(Math.hypot(tr.from.x - b.at.x, tr.from.z - b.at.z), 7, 14);
        tr.dir.set(a0, Math.sin(ap - a0) >= 0 ? 1 : -1, R0);
        this.treeR = R0;
        tr.p0.copy(g.position);
        tr.q0.copy(g.quaternion);
        tr.stage = 'carry';
        tr.t = 0;
        this.ctx.audio.kickWhoosh();
      }
    } else if (tr.stage === 'carry') {
      // Swung through the air on the tongue to where it starts, turning to lie down as it comes, and slammed down
      const D = 0.8;
      const k = smooth(Math.min(1, tr.t / D));
      const a0 = tr.dir.x;
      const R0 = tr.dir.z;
      const tan = V(Math.cos(a0), 0, -Math.sin(a0)).multiplyScalar(tr.dir.y);
      tr.to.set(b.at.x + Math.sin(a0) * R0, 0, b.at.z + Math.cos(a0) * R0);
      tr.to.y = W.groundY(tr.to.x, tr.to.z) + 0.35;
      const q1 = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), tan.clone().negate());
      g.position.lerpVectors(tr.p0, tr.to, k);
      g.position.y += Math.sin(k * Math.PI) * 3.4;
      g.quaternion.copy(tr.q0).slerp(q1, k);
      T.tip.copy(g.position).add(V(0, THREE.MathUtils.lerp(2.2, 0.4, k), 0).applyQuaternion(g.quaternion));
      T.len = T.tip.distanceTo(T.from);
      if (tr.t >= D) {
        tr.stage = 'drag';
        tr.t = 0;
        this.shake = Math.max(this.shake, 0.7);
        this.ctx.audio.stomp(this.player.position.distanceTo(g.position));
        this.particles.dust(g.position.clone(), 4);
      }
    } else {
      // Swung round and round it on the end of the tongue, trailing; the circle drawing in and out
      // (tr.dir holds: x the angle it started at, y the way round, z the radius it started at)
      const enraged = b.hp < b.maxHp * 0.5;
      const w = (enraged ? 1.95 : 1.55) * Math.min(1, tr.t / 0.8);
      const turn = tr.dir.x + tr.dir.y * (tr.t * w - (w * Math.min(tr.t, 0.8)) / 2);
      // Out to where he is, give or take, so it comes round through him
      const pd = Math.hypot(this.player.position.x - b.at.x, this.player.position.z - b.at.z);
      this.treeR += (THREE.MathUtils.clamp(pd, 6, 18) - this.treeR) * Math.min(1, dt * 0.8);
      const R = THREE.MathUtils.lerp(tr.dir.z, this.treeR + 2.5 * Math.sin(tr.t * 0.9), Math.min(1, tr.t / 1.2));
      const base = V(b.at.x + Math.sin(turn) * R, 0, b.at.z + Math.cos(turn) * R);
      base.y = W.groundY(base.x, base.z) + 0.35;
      const tan = V(Math.cos(turn), 0, -Math.sin(turn)).multiplyScalar(tr.dir.y);
      g.position.copy(base);
      g.quaternion.setFromUnitVectors(V(0, 1, 0), tan.clone().negate());
      T.tip.copy(base).add(V(0, 0.4, 0));
      T.len = T.tip.distanceTo(T.from);
      if (Math.random() < 0.6) this.particles.dust(base.clone(), 1.5);
      if (Math.random() < 0.3) this.shake = Math.max(this.shake, 0.15);
      // What it sweeps over: the trunk (0.8 high) and the crown behind it
      const p = this.player;
      const pp = p.position;
      const rel = V(pp.x - base.x, 0, pp.z - base.z);
      const behind = -rel.dot(tan);
      const radial = Math.abs(rel.x * tan.z - rel.z * tan.x);
      const lowEnough = pp.y - W.groundY(pp.x, pp.z) < (behind > 3.2 ? 1.6 : 0.85);
      if (this.t - this.treeHitT > 1.2 && p.alive && behind > -0.6 && behind < 5.8 && radial < 1.1 && lowEnough) {
        this.treeHitT = this.t;
        p.hit('A TREE', base.clone());
        p.launch(V(tan.x, 0.6, tan.z).normalize(), 9);
        this.shake = Math.max(this.shake, 0.8);
        this.ctx.audio.bodyThud(0);
      }
      for (const h of this.hounds) {
        if (!h.alive) continue;
        const r2 = V(h.group.position.x - base.x, 0, h.group.position.z - base.z);
        const bh = -r2.dot(tan);
        if (bh > -0.6 && bh < 5.8 && Math.abs(r2.x * tan.z - r2.z * tan.x) < 1.2) {
          h.knock.copy(tan).multiplyScalar(9);
          this.hurtHound(h, 99, h.group.position.clone().add(V(0, 0.6, 0)), tan);
        }
      }
      // A turn and a half, then let go: it rolls away and lies there
      if (tr.t * w > Math.PI * 3) {
        this.retract(T);
        this.tree = null;
        this.startMove('idle');
      }
    }
  }

  /** Its grabber has him: pulled in toward its mouth; F, again and again, to tear free. */
  protected seize(): void {
    this.grabbed = true;
    this.presses = 0;
    this.gripT = 0;
    // Hauled in hard; from close by, no harder than leaves him time to tear himself free
    const far = Math.hypot(this.boss.at.x - this.player.position.x, this.boss.at.z - this.player.position.z) - 4.2;
    this.gripPull = THREE.MathUtils.clamp(far / 2.1, 2.9, 5);
    this.bossTongue.state = 'hold';
    this.player.stunned = true;
    this.ctx.audio.houndBite(0);
    this.shake = Math.max(this.shake, 0.7);
    this.player.hit(BOSS_NAME, this.boss.at.clone());
    this.hud.setPrompt(`[ F ] BREAK FREE  ${BREAK_FREE}`);
  }

  protected gripT = 0;
  /** How fast it's dragging him in, m/s. */
  protected gripPull = 4;
  protected updateBossGrip(dt: number): void {
    if (!this.grabbed) return;
    const p = this.player;
    const b = this.boss;
    const T = this.bossTongue;
    if (!p.alive || !b.alive) {
      this.grabbed = false;
      p.stunned = !!this.heldBy;
      this.retract(T);
      this.hud.setPrompt(null);
      return;
    }
    const pp = p.position;
    // Pulled in
    const to = V(b.at.x - pp.x, 0, b.at.z - pp.z);
    const d = to.length();
    to.normalize();
    // (hauled, a heave at a time, not drawn along evenly: the same way in all, over a heave)
    const heave = Math.sin(this.gripT * 5.2) ** 2;
    this.gripT += dt;
    pp.addScaledVector(to, this.gripPull * (0.35 + 1.3 * heave) * dt);
    b.kick[1] = Math.max(b.kick[1], heave * 0.5);
    p.velocity.set(0, Math.min(0, p.velocity.y), 0);
    p.boost.set(0, 0, 0);
    T.tip.copy(p.camera.position).add(V(0, -0.5, 0));
    T.len = T.tip.distanceTo(T.from);
    this.vignette.style.opacity = String(0.5 + 0.3 * Math.sin(this.t * 10));
    this.shake = Math.max(this.shake, 0.12);
    if (this.ctx.input.wasPressed('KeyF')) {
      this.presses++;
      this.shake = Math.max(this.shake, 0.3);
      this.ctx.audio.effortGrunt(0.6);
      this.drops.burst(T.tip.clone(), V(0, 0.5, 0), 4, 1.5, 0xc04a8a);
    }
    const need = b.hp < b.maxHp * 0.5 ? BREAK_FREE + 3 : BREAK_FREE;
    this.hud.setPrompt(`[ F ] BREAK FREE  ${Math.max(0, need - this.presses)}`);
    if (this.presses >= need) {
      // Torn free: the tongue snaps back, the big one reels
      this.grabbed = false;
      p.stunned = !!this.heldBy;
      this.hud.setPrompt(null);
      this.retract(T);
      this.drops.burst(T.tip.clone(), V(0, 1, 0), 30, 3, BOSS_BLOOD);
      this.ctx.audio.squelchPop();
      p.launch(to.clone().negate().setY(0.4).normalize(), 6);
      this.stagger();
    } else if (d < 4.2) {
      // He didn't get free: up to its mouth, and in
      this.startEat();
    }
  }

  /**
   * Eaten. First through his own eyes: the gun goes out of his hand, his
   * hands come up shaking and he screams, as the tongue hauls him up to the
   * mouth gaping open in front of him and in past the teeth. Then outside:
   * his legs hanging out of its mouth, kicking, as it chews him down — mouth
   * open, jaws shut, again and again — and swallows.
   */
  protected startEat(): void {
    const p = this.player;
    this.grabbed = false;
    this.hud.setPrompt(null);
    this.tabletOn = false;
    p.stunned = true;
    p.cinematic = true;
    p.velocity.set(0, 0, 0);
    this.eating = {
      t: 0,
      from: p.camera.position.clone(),
      done: false,
      cut: false,
      munches: 0,
      lastChew: 0,
      gun: null,
      gunVel: V(0, 0, 0),
      gunSpin: V(0, 0, 0),
      gunDown: false,
      body: null,
      scream: null,
      swallowed: false
    };
    this.cinema(true);
    this.ctx.audio.giantRoar(1, 3);
    this.shake = Math.max(this.shake, 0.6);
    if (!this.eatFade) {
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;z-index:5;background:radial-gradient(ellipse at 50% 50%, rgba(90,0,10,0.75) 0%, rgba(20,0,2,0.97) 60%, #000 100%);';
      this.ctx.uiRoot.appendChild(el);
      this.eatFade = el;
    }
  }

  protected updateEat(dt: number): void {
    const e = this.eating;
    if (!e) return;
    const p = this.player;
    const b = this.boss;
    const T = this.bossTongue;
    const audio = this.ctx.audio;
    e.t += dt;
    const t = e.t;
    // Its mouth, the way it faces, and the plane of its lips
    const M = b.mouthCore.getWorldPosition(new THREE.Vector3());
    const C = b.body.getWorldPosition(new THREE.Vector3());
    const F = M.clone().sub(C).normalize();
    const lips = M.clone().addScaledVector(F, 0.85);
    this.updateDroppedGun(dt);

    if (!e.cut) {
      // ---- through his eyes
      const lipFront = M.clone().addScaledVector(F, 1.8);
      let eye: THREE.Vector3;
      if (t < 1.45) {
        const k = smooth(t / 1.45);
        eye = e.from.clone().lerp(lipFront, k);
        eye.y += Math.sin(k * Math.PI) * 0.7;
        b.gape = 0.25 + 0.75 * k;
      } else {
        const k = smooth((t - 1.45) / 0.5);
        eye = lipFront.clone().lerp(lips.clone().addScaledVector(F, -0.2), k);
        b.gape = 1;
      }
      this.shake = Math.max(this.shake, 0.12 + (t > 1.45 ? 0.25 : 0));
      // The gun goes, and his hands come up
      if (!e.gun && t > 0.2) this.dropGun();
      this.panic.active = t > 0.25;
      this.panic.push = Math.min(1, 0.3 + t * 0.45);
      this.panic.fear = 1 + Math.max(0, t - 1) * 0.6;
      if (!e.scream && t > 0.3) {
        e.scream = audio.fallScream();
        audio.enemyScream(1);
      }
      e.scream?.set(0);
      if (this.eatFade) this.eatFade.style.opacity = String(Math.min(1, smooth((t - 1.55) / 0.4)));
      const look = M.clone().sub(eye);
      p.position.copy(eye).add(V(0, -p.eyeHeight, 0));
      p.yaw = Math.atan2(-look.x, -look.z);
      p.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
      T.tip.copy(eye).add(V(0, -0.45, 0));
      T.len = T.tip.distanceTo(T.from);
      if (t >= 2.0) this.cutToChewing(M, F);
      return;
    }

    // ---- outside: chewing him down
    const tm = t - 2.0;
    const CHEW = 0.62;
    const c = (tm % CHEW) / CHEW;
    if (!e.swallowed) {
      // Open wide... and shut
      b.gape = c < 0.62 ? 0.2 + 0.8 * smooth(c / 0.62) : Math.max(0.12, 1 - smooth((c - 0.62) / 0.12) * 0.9);
      const chew = Math.floor(tm / CHEW);
      if (c > 0.72 && chew >= e.lastChew) {
        e.lastChew = chew + 1;
        e.munches++;
        audio.houndBite(4);
        audio.squelchPop();
        if (e.munches % 2) audio.bodyThud(4);
        this.shake = Math.max(this.shake, 0.45);
        this.drops.burst(lips.clone(), F.clone().setY(0.5), 16, 2.6, BOSS_BLOOD);
        this.drops.burst(lips.clone(), F.clone().setY(0.2), 8, 2, 0x8a1010);
      }
      // Further in with every bite; kicking, then less, then not at all
      const ins = Math.min(1.75, 0.3 + e.munches * 0.24 + smooth(c) * 0.06);
      this.poseEaten(e.body!, lips, F, ins, Math.max(0, 1 - e.munches / 5), t);
      if (e.munches >= 6) {
        // And down
        e.swallowed = true;
        e.body!.root.visible = false;
        audio.squelchPop();
        audio.giantRoar(0.9, 6);
        this.shake = Math.max(this.shake, 0.8);
        b.gape = 0;
      }
    } else {
      b.gape = Math.max(0, b.gape - dt * 3);
    }
    // (its grabber lets go once its teeth have him)
    if (e.munches > 1) this.retract(T);
    else if (T.state === 'hold') {
      T.tip.copy(lips);
      T.len = T.tip.distanceTo(T.from);
    }
    if (e.swallowed && !e.done && tm > CHEW * 6 + 1.2) {
      e.done = true;
      this.retract(T);
      // Dead where he is, in it: the camera stays out here, no body on the ground
      p.deathHandler = { begin: () => true, update: () => {} };
      p.kill(BOSS_NAME, M);
    }
  }

  /** The gun out of his hand: tumbling down past his feet to the ground. */
  protected dropGun(): void {
    const e = this.eating!;
    const p = this.player;
    const kind = this.arsenal.kind;
    const prop = kind === 'pistol' ? pistolProp() : kind === 'shotgun' ? shotgunProp() : rifleProp();
    const cam = p.camera;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const right = new THREE.Vector3().crossVectors(fwd, V(0, 1, 0)).normalize();
    prop.position.copy(cam.position).addScaledVector(fwd, 0.45).addScaledVector(right, 0.18).add(V(0, -0.32, 0));
    prop.quaternion.copy(cam.quaternion);
    this.scene.add(prop);
    e.gun = prop;
    e.gunVel.copy(fwd).multiplyScalar(0.8).add(V(0, -0.6, 0));
    e.gunSpin.set(Math.random() * 6 - 3, Math.random() * 4 - 2, 4 + Math.random() * 3);
    // ...and out of his hand in first person
    this.arsenal.held.stow = 1;
  }

  protected updateDroppedGun(dt: number): void {
    const e = this.eating;
    if (!e?.gun || e.gunDown) return;
    const g = e.gun;
    e.gunVel.y -= 10.5 * dt;
    g.position.addScaledVector(e.gunVel, dt);
    g.rotation.x += e.gunSpin.x * dt;
    g.rotation.y += e.gunSpin.y * dt;
    g.rotation.z += e.gunSpin.z * dt;
    const floor = W.groundY(g.position.x, g.position.z) + 0.06;
    if (g.position.y <= floor) {
      g.position.y = floor;
      e.gunDown = true;
      // Down flat on its side
      g.rotation.set(0, g.rotation.y, Math.PI / 2);
      this.ctx.audio.clink();
      this.ctx.audio.bodyThud(this.player.camera.position.distanceTo(g.position));
    }
  }

  /** Cut to outside: his body, head first in its mouth, legs out; the camera off to one side of it. */
  protected cutToChewing(M: THREE.Vector3, F: THREE.Vector3): void {
    const e = this.eating!;
    const p = this.player;
    e.cut = true;
    e.scream?.stop();
    e.scream = null;
    // (one last one, muffled by the mouth closing on it)
    this.ctx.audio.enemyScream(0.6);
    this.panic.hide();
    if (this.eatFade) this.eatFade.style.opacity = '0';
    const body = RaviVisual.rig('body');
    RaviVisual.dressBody?.(body);
    this.scene.add(body.root);
    e.body = body;
    // The camera: out to one side of its face, a little low, looking at the mouth
    const side = new THREE.Vector3().crossVectors(F, V(0, 1, 0)).normalize();
    const lips = M.clone().addScaledVector(F, 0.85);
    const cam = lips.clone().addScaledVector(F, 3.3).addScaledVector(side, 2.5);
    cam.y = Math.max(W.groundY(cam.x, cam.z) + 1.0, lips.y + 0.1);
    const look = lips.clone().addScaledVector(F, 0.9).sub(cam);
    p.position.copy(cam).add(V(0, -p.eyeHeight, 0));
    p.yaw = Math.atan2(-look.x, -look.z);
    p.pitch = Math.atan2(look.y, Math.hypot(look.x, look.z));
    this.shake = Math.max(this.shake, 0.6);
    this.ctx.audio.houndBite(4);
  }

  /**
   * His body, head first `ins` metres into its mouth, legs drooping out of
   * it; `kick` 0..1 how hard his legs are going.
   */
  protected poseEaten(rig: RaviRig, lips: THREE.Vector3, F: THREE.Vector3, ins: number, kick: number, t: number): void {
    // Out of its mouth and sagging down under his own weight
    const out = F.clone().add(V(0, -0.35, 0)).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), out.clone().negate());
    // Turned onto his front, so his legs bend down the way legs do
    q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.PI));
    rig.root.quaternion.copy(q);
    // His head `ins` inside the lips: the feet (model origin) that far back out along the sag
    const jolt = Math.sin(t * 40) * 0.015 * kick;
    rig.root.position.copy(lips).addScaledVector(out, 1.65 - ins + jolt);
    rig.clear();
    const k = Math.sin(t * 13);
    rig.turn('thigh_l', [1, 0, 0], 28 * kick * k - 8);
    rig.turn('thigh_r', [1, 0, 0], -28 * kick * k - 8);
    rig.turn('calf_l', [1, 0, 0], -(30 + 25 * kick * Math.max(0, k)));
    rig.turn('calf_r', [1, 0, 0], -(30 + 25 * kick * Math.max(0, -k)));
    rig.turn('upperarm_l', [0, 0, 1], -60);
    rig.turn('upperarm_r', [0, 0, 1], 60);
    rig.apply();
  }

  protected hurtTongue(dmg: number): void {
    if (this.move !== 'grab' || this.bossTongue.state !== 'out') return;
    this.tongueHp -= dmg;
    this.drops.burst(this.bossTongue.tip.clone(), V(0, 0.5, 0), 6, 2, BOSS_BLOOD);
    this.ctx.bus.emit(Events.HitMarker, { lethal: this.tongueHp <= 0 });
    if (this.tongueHp > 0) return;
    // Shot off: it pulls back, hurt
    this.drops.burst(this.bossTongue.tip.clone(), V(0, 1, 0), 30, 3, BOSS_BLOOD);
    this.ctx.audio.squelchPop();
    this.retract(this.bossTongue);
    this.boss.hp -= 4;
    this.stagger();
  }

  protected stagger(): void {
    this.move = 'stagger';
    this.moveT = 0;
    this.ctx.audio.giantRoar(0.9, this.player.position.distanceTo(this.boss.at));
    this.shake = Math.max(this.shake, 0.4);
  }

  /** What plays when nothing's got a song of its own: one out on the planet, another in the cave. */
  protected ambientSong(fadeIn: number): void {
    if (this.part === 2) this.ctx.audio.startTrackMusic('audio/dark-amb.mp3', 0, 0, 0.5, fadeIn);
    else AlienSong.start(this.ctx.audio, fadeIn);
  }

  protected wakeBoss(): void {
    this.bossAwake = true;
    this.checkpoint = Math.max(this.checkpoint, 4);
    this.ctx.audio.giantRoar(1, this.player.position.distanceTo(this.boss.at));
    this.shake = 0.8;
    this.ctx.audio.startTrackMusic(...BOSS_SONG, 0.8, 0.4);
    this.setObjective('KILL IT');
    this.move = 'idle';
    this.moveT = -0.5;
    this.lightning(1);
  }

  protected hurtBoss(dmg: number, point: THREE.Vector3, dir: THREE.Vector3, head: boolean): void {
    const b = this.boss;
    this.drops.burst(point, dir.clone().negate().setY(0.2), head ? 14 : 8, 3, BOSS_BLOOD);
    if (!b.alive) return;
    if (!this.bossAwake) this.wakeBoss();
    b.hp -= dmg * (head ? 2 : 1);
    this.ctx.bus.emit(Events.HitMarker, { lethal: b.hp <= 0 });
    if (b.hp > 0) return;
    b.hp = 0;
    b.alive = false;
    // Dead is dead: whatever gets him from here on, it stays that way
    this.checkpoint = Math.max(this.checkpoint, 5);
    this.hud.setBoss(null, 0);
    this.bossAcid.clear();
    for (const m of this.markers) {
      m.land = -1;
      m.mesh.visible = false;
    }
    this.retract(this.bossTongue);
    if (this.grabbed) {
      this.grabbed = false;
      this.player.stunned = !!this.heldBy;
      this.hud.setPrompt(null);
    }
    this.ctx.audio.giantRoar(1.2, this.player.position.distanceTo(b.at));
    this.later(0.9, () => this.ctx.audio.giantFall());
    this.later(1.1, () => (this.shake = Math.max(this.shake, 0.9)));
    this.ctx.audio.stopTrackMusic(3);
    this.later(1.2, () => this.layCorpse());
    this.later(2.5, () => {
      this.setObjective('TAKE ITS CANNONS');
      this.hint('GO TO THE END OF ONE OF ITS ARMS', 5);
    });
  }

  // ============================================================ ballistics

  protected trace(o: THREE.Vector3, dir: THREE.Vector3, far: number, creatures: boolean): Hit | null {
    let best: Hit | null = null;
    {
      const step = 0.6;
      let prev = 0;
      for (let t = step; t <= far + step; t += step) {
        const tt = Math.min(t, far);
        const x = o.x + dir.x * tt;
        const y = o.y + dir.y * tt;
        const z = o.z + dir.z * tt;
        if (y < W.floorY(x, z) || W.solid(x, y, z)) {
          let lo = prev;
          let hi = tt;
          for (let k = 0; k < 8; k++) {
            const m = (lo + hi) / 2;
            const mx = o.x + dir.x * m;
            const my = o.y + dir.y * m;
            const mz = o.z + dir.z * m;
            if (my < W.floorY(mx, mz) || W.solid(mx, my, mz)) hi = m;
            else lo = m;
          }
          const pt = o.clone().addScaledVector(dir, hi);
          best = { dist: hi, point: pt, normal: W.normal(pt.x, pt.y, pt.z), kind: 'terrain' };
          break;
        }
        prev = tt;
        if (tt >= far) break;
      }
    }
    const lim = best ? best.dist : far;
    const hd = Math.hypot(dir.x, dir.z);
    if (hd > 1e-4) {
      const ux = dir.x / hd;
      const uz = dir.z / hd;
      let bestT = lim;
      let bt: TreeTrunk | null = null;
      for (const t of this.level.trunks) {
        const rx = t.x - o.x;
        const rz = t.z - o.z;
        const along = rx * ux + rz * uz;
        if (along < 0 || along / hd > bestT + t.r) continue;
        const perp = Math.abs(rx * uz - rz * ux);
        if (perp > t.r) continue;
        const h = (along - Math.sqrt(t.r * t.r - perp * perp)) / hd;
        if (h < 0 || h >= bestT) continue;
        const y = o.y + dir.y * h;
        const gy = W.groundY(t.x, t.z);
        if (y < gy || y > gy + t.h) continue;
        bestT = h;
        bt = t;
      }
      if (bt) {
        const pt = o.clone().addScaledVector(dir, bestT);
        best = { dist: bestT, point: pt, normal: V(pt.x - bt.x, 0, pt.z - bt.z).normalize(), kind: 'trunk' };
      }
    }
    this.raycaster.set(o, dir);
    this.raycaster.far = best ? best.dist : far;
    const w = this.raycaster.intersectObjects(this.level.shootables, false).find((h) => h.distance > 0.02);
    if (w) {
      const n = (w.face?.normal ?? V(0, 1, 0)).clone().transformDirection(w.object.matrixWorld);
      best = { dist: w.distance, point: w.point.clone(), normal: n, kind: 'world', obj: w.object };
    }
    if (creatures) {
      this.raycaster.far = best ? best.dist : far;
      const held = this.holding;
      const targets: THREE.Object3D[] = (this.houndHits as THREE.Object3D[]).filter((m) => !held || !held.hitboxes.includes(m as THREE.Mesh)).concat(this.trapHits);
      if (this.boss.alive) targets.push(...this.boss.hitMeshes);
      if (this.tongueHit.visible) targets.push(this.tongueHit);
      targets.push(...this.spiderHits);
      const c = this.raycaster.intersectObjects(targets, false)[0];
      if (c) {
        const hound = c.object.userData.hound as Hound | undefined;
        const trap = c.object.userData.trap as MawTrap | undefined;
        const spider = c.object.userData.spider as Spiderling | undefined;
        best = {
          dist: c.distance,
          point: c.point.clone(),
          normal: dir.clone().negate(),
          kind: hound ? 'hound' : trap ? 'trap' : spider ? 'spider' : c.object.userData.tongue ? 'tongue' : 'boss',
          hound,
          trap,
          spider,
          head: !!c.object.userData.head
        };
      }
    }
    return best;
  }

  protected castBullet(origin: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null): THREE.Vector3 {
    const h = this.trace(origin, dir, 120, shooter === null);
    if (!h) return origin.clone().addScaledVector(dir, 120);
    const gun = this.arsenal.firing;
    const dmg = gun === 'shotgun' ? 0.5 : gun === 'pistol' ? 1.5 : 1;
    if (h.kind === 'hound' && h.hound) this.hurtHound(h.hound, dmg * (h.head ? 1.6 : 1), h.point, dir);
    else if (h.kind === 'spider' && h.spider) this.hurtSpider(h.spider, h.point, dir, 1);
    else if (h.kind === 'boss') this.hurtBoss(dmg, h.point, dir, !!h.head);
    else if (h.kind === 'trap' && h.trap) this.hurtTrap(h.trap, dmg, h.point, dir);
    else if (h.kind === 'tongue') this.hurtTongue(dmg);
    else {
      const tint = h.kind === 'terrain' ? 0xc8c49a : h.kind === 'trunk' ? 0x5a4a40 : 0xa8a49a;
      this.particles.concreteChips(h.point, h.normal, tint);
      if (h.kind !== 'trunk') this.decals.place('bullethole', h.point, h.normal);
      if (h.kind === 'world') this.ctx.audio.ricochet(h.point.distanceTo(this.player.position));
    }
    return h.point;
  }

  protected killEnemy(): void {}

  // ============================================================ the harvest

  protected updateHarvestPrompt(): void {
    if (this.boss.alive || this.harvested || this.phase !== 'play' || !this.player.alive) return;
    if (this.boss.deadT < 2) return;
    const pp = this.player.position;
    let best = -1;
    let bd = 3.2;
    for (const i of [0, 1]) {
      const s = this.boss.wrist(i);
      const d = Math.hypot(s.x - pp.x, s.z - pp.z);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best < 0) {
      if (!this.promptBusy) this.hud.setPrompt(null);
      return;
    }
    this.hud.setPrompt('[ E ] TAKE ITS CANNONS');
    if (this.ctx.input.wasPressed('KeyE')) this.startHarvest(best);
  }

  protected startHarvest(i: number): void {
    this.phase = 'harvest';
    this.phaseT = 0;
    this.harvestOrder = [i, 1 - i];
    this.hud.setPrompt(null);
    this.player.cinematic = true;
    this.cinema(true);
    const a = this.arsenal;
    for (const v of a.all) v.stow = 1;
    a.knifeActive = false;
    a.knifeWanted = false;
    a.knifeStow = 1;
    this.knife.stow = 1;
    this.harvestFrom.p.copy(this.player.camera.position);
    this.harvestFrom.q.copy(this.player.camera.quaternion);
    for (const arm of [this.acidArm, this.grabArm]) {
      arm.stow = 1;
      arm.grip = 0;
      arm.open = 1;
      arm.gun.root.visible = false;
      arm.pose = { p: V(0.2, -0.3, -0.5), r: new THREE.Euler(0.25, 0.12, -0.1) };
    }
    this.fallen = [null, null];
    this.fallV = [null, null];
    this.leapFrom = [];
    // Where it all happens: laid out from how it's lying, once (its arms don't move again)
    const b = this.boss;
    const out = V(Math.sin(b.yaw), 0, Math.cos(b.yaw));
    const mid = b.wrist(0).lerp(b.wrist(1), 0.5);
    const stand = mid.clone().addScaledVector(out, 1.45);
    stand.y = W.groundY(stand.x, stand.z);
    // (standing in front of it, looking at it: his right is its left)
    const right = V(out.z, 0, -out.x);
    this.harvestSet = {
      out,
      stand,
      nest: [0, 1].map((k) => {
        const p = mid.clone().addScaledVector(out, 0.22).addScaledVector(right, k === 0 ? 0.36 : -0.36);
        return p.setY(W.groundY(p.x, p.z) + 0.13);
      })
    };
    if (!this.gashes.length) {
      const red = new THREE.MeshPhysicalMaterial({ color: 0x7a0a28, emissive: 0x3a0010, roughness: 0.12, clearcoat: 1, side: THREE.DoubleSide });
      const loop = new THREE.CatmullRomCurve3(Array.from({ length: 16 }, (_, k) => V(Math.sin((k / 16) * Math.PI * 2) * 0.101, Math.cos((k / 16) * Math.PI * 2) * 0.101, Math.sin(k * 2.4) * 0.005)), true);
      for (const arm of b.arms) {
        const g = new THREE.Mesh(new THREE.TubeGeometry(loop, 64, 0.009, 8, true), red);
        g.position.z = 0.03;
        g.visible = false;
        arm.wrist.add(g);
        this.gashes.push(g);
      }
      for (let k = 0; k < 6; k++) {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 7), red);
        m.visible = false;
        this.scene.add(m);
        this.strands.push(m);
      }
    }
  }

  /** The blaster that the cannon off boss arm i goes on: its right arm's (the acid) on his right. */
  protected armFor(i: number): AlienBlaster {
    return i === 0 ? this.acidArm : this.grabArm;
  }

  /** Off: the cannon comes away in the world, raw at both ends. */
  protected severCannon(i: number): THREE.Group {
    const b = this.boss;
    const f = b.sever(i, this.scene);
    const back = rawStump(0.088);
    back.rotation.y = Math.PI;
    f.add(back);
    const left = rawStump(0.098);
    left.position.z = 0.03;
    b.arms[i].wrist.add(left);
    if (this.gashes[i]) this.gashes[i].visible = false;
    return f;
  }

  /**
   * Both cannons. Down on one knee beside the first arm, it lying across in
   * front of him: his left hand pins the cannon, the karambit goes in at the
   * wrist and saws, the cut opening round it; then he levers and wrenches it
   * off in strings, has a look at it, and tosses it down. The second goes
   * quicker: hooked underneath, two hard pulls, out. Up in front of the dead
   * thing, hands out and open. The two heads on the ground shiver, drag
   * themselves at him on their feelers, and leap: one arm knocked back, then
   * the other; they wind on, light up, and he turns them over and makes fists.
   */
  protected updateHarvest(dt: number): void {
    const t = this.phaseT;
    const b = this.boss;
    const cam = this.player.camera;
    const H = this.hands;
    const au = this.ctx.audio;
    const set = this.harvestSet!;
    const [ia, ib] = this.harvestOrder;
    const past = (at: number): boolean => t >= at && t - dt < at;
    /** 0 up to 1 at `a`+`d`, over `d`. */
    const ramp = (tt: number, a: number, d: number): number => smooth((tt - a) / d);
    const T2 = 4.75;
    const UP = 8.0;
    const LEAP = [10.05, 10.4];
    const END = 13.9;
    // ---- Where the camera is: beside the first wrist, then the second (the cannon lying off to his left), then standing
    const kneelAt = (i: number, lift: number): { p: THREE.Vector3; look: THREE.Vector3 } => {
      const w = b.wrist(i);
      const d = set.out;
      const f = V(-d.z, 0, d.x);
      const p = w.clone().addScaledVector(f, -0.4).addScaledVector(d, 0.1).add(V(0, 0.46, 0));
      p.y = Math.max(p.y, W.groundY(p.x, p.z) + 0.6);
      return { p, look: w.clone().addScaledVector(d, 0.1).addScaledVector(f, 0.05 + lift * 0.5).add(V(0, 0.08 + lift * 0.3, 0)) };
    };
    const liftUp = ramp(t, 3.45, 0.45) * (1 - ramp(t, 4.4, 0.4));
    const A = kneelAt(ia, liftUp);
    const B = kneelAt(ib, 0);
    const kIn = ramp(t, 0, 0.95);
    const kMove = ramp(t, T2 - 0.2, 0.9);
    const kOut = ramp(t, UP - 0.55, 0.95);
    const stand = set.stand.clone().add(V(0, 1.63, 0));
    cam.position.lerpVectors(this.harvestFrom.p, A.p, kIn).lerp(B.p, kMove).lerp(stand, kOut);
    // (up off one knee and across to the other arm, not slid along the ground)
    cam.position.y += Math.sin(kMove * Math.PI) * 0.28;
    const look = (at: THREE.Vector3): THREE.Quaternion => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(cam.position, at, V(0, 1, 0)));
    const yaw = Math.atan2(set.out.x, set.out.z);
    const pitch = -0.72 + 0.44 * ramp(t, LEAP[0] - 0.15, 0.55);
    const qStand = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    cam.quaternion.copy(this.harvestFrom.q).slerp(look(A.look), kIn).slerp(look(B.look), kMove).slerp(qStand, kOut);
    // What the cutting, and the graft, do to his head: rocked by each stroke, rolled by each hit
    const roll = (x: number, a: number, w: number): number => (x > 0 ? a * Math.exp(-x * 5) * Math.sin(x * w) : 0);
    const sawA = t > 1.45 && t < 3.0 ? Math.sin((t - 1.45) * (8 + (t - 1.45) * 3)) : 0;
    cam.rotateX(sawA * 0.008);
    cam.rotateZ(sawA * 0.006 + roll(t - 3.3, 0.09, 14) + roll(t - (T2 + 2.25), 0.12, 13) + roll(t - LEAP[0] - 0.4, -0.14, 12) + roll(t - LEAP[1] - 0.4, 0.14, 12));
    cam.updateMatrixWorld(true);

    const blood = (at: THREE.Vector3, n: number, v: number, up = 0.7): void => this.drops.burst(at, set.out.clone().multiplyScalar(0.4).setY(up), n, v, BOSS_BLOOD);
    const inCam = (w: THREE.Vector3): THREE.Vector3 => cam.worldToLocal(w);
    const L0 = V(-0.3, -0.62, -0.25);
    const R0 = V(0.3, -0.62, -0.25);
    let closed = 0;
    H.leftHand.position.copy(L0);
    H.leftHand.rotation.set(-0.35, -0.35, -1.35);
    H.knifeHand.position.copy(R0);
    H.knifeHand.rotation.set(-0.35, 0.55, 0.35);

    // ---- The first: pinned, stabbed, sawn, wrenched off
    if (t < T2) {
      const i = ia;
      const head = b.arms[i].head.root;
      const w = b.wrist(i);
      if (past(1.25)) {
        blood(w, 26, 3);
        au.knifeStab();
        au.fleshHit();
        this.shake = Math.max(this.shake, 0.4);
      }
      if (t > 1.45 && t < 3.0) {
        const ph = (x: number): number => Math.floor(((x - 1.45) * (8 + (x - 1.45) * 3)) / Math.PI);
        if (ph(t) !== ph(t - dt)) {
          blood(w, 12, 2.4);
          au.fleshHit();
          this.shake = Math.max(this.shake, 0.14);
        }
      }
      const cutK = ramp(t, 1.25, 1.75);
      const gash = this.gashes[i];
      const cutting = !this.fallen[i];
      if (cutting) {
        gash.visible = t > 1.25;
        gash.geometry.setDrawRange(0, Math.floor(64 * (0.08 + 0.92 * cutK)) * 48);
        // The arm's nerves going; the cannon coming loose in his grip, then the wrench
        const pull = ramp(t, 3.0, 0.3);
        head.rotation.set(-0.16 * cutK - pull * 0.3 + Math.sin(t * 31) * 0.012 * cutK, pull * 0.14, Math.sin(t * 23) * 0.02 * cutK);
        head.position.z = pull * 0.06;
      }
      if (t >= 3.3 && cutting) {
        this.fallen[i] = this.severCannon(i);
        blood(w, 46, 4, 1);
        au.squelchPop();
        au.knifeStab();
        this.shake = Math.max(this.shake, 0.6);
        cam.attach(this.fallen[i]!);
        this.leapFrom[i] = { p: this.fallen[i]!.position.clone(), q: this.fallen[i]!.quaternion.clone(), s: this.fallen[i]!.scale.clone() };
      }
      const f = this.fallen[i];
      if (f && f.parent === cam) {
        // Held up to look at, dripping; then tossed down
        const L = this.leapFrom[i];
        const k = ramp(t, 3.3, 0.55);
        const turn = ramp(t, 3.75, 0.6);
        // (lying across in front of his eyes, its mouth coming round to him)
        const along = V(-0.9, 0.22, -0.4).lerp(V(-0.66, 0.1, 0.62), turn).normalize();
        f.position.lerpVectors(L.p, V(-0.02, -0.1, -0.74).addScaledVector(along, -0.36), k);
        f.quaternion.copy(L.q).slerp(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), along), k);
        f.updateMatrixWorld(true);
        if (Math.random() < 0.3) this.drops.burst(f.getWorldPosition(new THREE.Vector3()), V(0, -1, 0), 1, 0.5, BOSS_BLOOD);
        if (t >= 4.4) {
          this.toss(i, 0.5);
          au.kickWhoosh();
        }
      }
      // His left hand: down on top of the cannon, gripping; with it when it comes away; let go
      const on = this.fallen[i] ?? head;
      const at = inCam(on.localToWorld(V(0, 0.125, 0.3)));
      const reach = ramp(t, 0.45, 0.45) * (1 - ramp(t, 4.42, 0.3));
      if (on.parent !== this.scene) this.heldAt.copy(at);
      H.leftHand.position.lerpVectors(L0, this.heldAt, reach);
      closed = ramp(t, 0.75, 0.25) * (1 - ramp(t, 4.32, 0.15));
      // His right: up, down into it, sawing, levering
      const wc = inCam(w.clone());
      const up = ramp(t, 0.55, 0.45);
      const stab = ramp(t, 1.08, 0.17);
      const s2 = sawA * ramp(t, 1.45, 0.2);
      const pry = ramp(t, 2.95, 0.35);
      const gone = ramp(t, 3.5, 0.4);
      H.knifeHand.position
        .lerpVectors(R0, wc.clone().add(V(0.12, 0.22, 0.2)), up)
        .lerp(wc.clone().add(V(0.07 + pry * 0.05, 0.1 - cutK * 0.04 + pry * 0.05 + s2 * 0.014, 0.19 + s2 * 0.05)), stab)
        .lerp(R0, gone);
      H.knifeHand.rotation.set(-0.35 + 0.5 * (up - stab) - 0.85 * stab + s2 * 0.12, 0.35 + pry * 0.35, 0.35 + stab * 0.25 + s2 * 0.08 - pry * 0.5);
    } else if (t < UP + 0.4) {
      // ---- The second: hooked from underneath, two pulls, out
      const i = ib;
      const u = t - T2;
      const head = b.arms[i].head.root;
      const w = b.wrist(i);
      const jerk = (a: number): number => ramp(u, a, 0.1) * (1 - ramp(u, a + 0.12, 0.28));
      const pulls = jerk(1.35) * 0.45 + jerk(1.8) * 0.7 + ramp(u, 2.13, 0.14);
      if (past(T2 + 1.1) || past(T2 + 1.42) || past(T2 + 1.87)) {
        blood(w, 24, 3.2);
        au.knifeStab();
        au.fleshHit();
        this.shake = Math.max(this.shake, 0.4);
      }
      const cutK = Math.min(1, ramp(u, 1.05, 0.15) * 0.25 + ramp(u, 1.38, 0.1) * 0.35 + ramp(u, 1.83, 0.1) * 0.4);
      if (!this.fallen[i]) {
        this.gashes[i].visible = u > 1.1;
        this.gashes[i].geometry.setDrawRange(0, Math.floor(64 * cutK) * 48);
        head.rotation.set(-pulls * 0.2 + Math.sin(t * 29) * 0.012 * cutK, -pulls * 0.1, 0);
        if (u >= 2.25) {
          this.fallen[i] = this.severCannon(i);
          this.toss(i, 0.62);
          blood(w, 60, 5, 1.2);
          au.squelchPop();
          au.punchSwish();
          this.shake = Math.max(this.shake, 0.7);
        }
      }
      const at = this.fallen[i] ? null : inCam(head.localToWorld(V(0, 0.125, 0.3)));
      if (at) this.heldAt.copy(at);
      const reach = ramp(u, 0.55, 0.4) * (1 - ramp(u, 2.4, 0.35));
      H.leftHand.position.lerpVectors(L0, this.heldAt, reach);
      closed = ramp(u, 0.85, 0.2) * (1 - ramp(u, 2.25, 0.12));
      const wc = inCam(w.clone());
      const up = ramp(u, 0.6, 0.45);
      const rip = ramp(u, 2.13, 0.2);
      const gone = ramp(u, 2.55, 0.4);
      H.knifeHand.position
        .lerpVectors(R0, wc.clone().add(V(0.11, 0.0, 0.17)), up)
        .add(V(pulls * 0.035, pulls * 0.05 + rip * 0.14, pulls * 0.06 + rip * 0.06))
        .lerp(R0, gone);
      H.knifeHand.rotation.set(-1.0 * up + pulls * 0.5, 0.35 + pulls * 0.2, 0.75 - pulls * 0.5 - rip * 0.5);
    }
    H.knifeRoot.visible = (t > 0.55 && t < 3.9) || (t > T2 + 0.6 && t < T2 + 2.95);
    H.leftRoot.visible = (t > 0.45 && t < 4.72) || (t > T2 + 0.55 && t < T2 + 2.75);

    // ---- Strings of it between the two raw ends, thinning, snapping
    for (const [n, i] of [ia, ib].entries()) {
      const f = this.fallen[i];
      const since = t - (n ? T2 + 2.25 : 3.3);
      for (let k = 0; k < 3; k++) {
        const m = this.strands[n * 3 + k];
        const life = 0.34 + k * 0.13;
        m.visible = !!f && since < life;
        if (!m.visible || !f) continue;
        const a = k * 2.1 + 0.5;
        const p0 = b.arms[i].wrist.localToWorld(V(Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.05));
        const p1 = f.localToWorld(V(Math.cos(a) * 0.05, Math.sin(a) * 0.05, 0));
        const v = p1.clone().sub(p0);
        const len = v.length();
        m.position.copy(p0).addScaledVector(v, 0.5);
        m.quaternion.setFromUnitVectors(V(0, 1, 0), v.normalize());
        const r = (0.013 - k * 0.002) * (1 - (since / life) * 0.8) / (1 + len * 2.5);
        m.scale.set(r, len, r);
      }
    }

    // ---- The heads, once off: thrown down, a bounce, twitching; then coming for him
    for (const i of [0, 1]) {
      const f = this.fallen[i];
      if (!f || f.parent !== this.scene) continue;
      const v = this.fallV[i];
      const rest = set.nest[i];
      if (v) {
        v.y -= 14 * dt;
        f.position.addScaledVector(v, dt);
        f.rotateX(dt * 5);
        if (f.position.y <= rest.y && v.y < 0) {
          f.position.y = rest.y;
          au.bodyThud(1.5);
          blood(f.position, 10, 1.5);
          if (v.y < -2) v.set(v.x * 0.15, 1.2, v.z * 0.15);
          else this.fallV[i] = null;
        }
        continue;
      }
      // Lying level, its mouth toward him; shivers, in fits; then it hauls itself at him, a heave at a time
      const wake = ramp(t, UP + 0.2 + i * 0.25, 0.4);
      const flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05, Math.atan2(set.out.x, set.out.z) + (i ? 0.35 : -0.35) * (1 - wake), 0, 'YXZ'));
      f.quaternion.slerp(flat, Math.min(1, dt * (1.5 + wake * 5)));
      f.rotateZ(Math.sin(t * (27 + i * 5)) * (0.02 + 0.05 * wake) * (Math.sin(t * 5 + i * 2) > 0 ? 1 : 0.2));
      const heave = Math.max(0, Math.sin((t - UP - 0.45 - i * 0.2) * 9));
      if (t > UP + 0.45 + i * 0.2 && t < LEAP[i]) {
        f.position.addScaledVector(set.out, dt * heave * 0.42);
        f.position.y = W.groundY(f.position.x, f.position.z) + 0.13 + heave * 0.035;
        if (heave > 0 && Math.sin((t - dt - UP - 0.45 - i * 0.2) * 9) <= 0) au.fleshHit();
      }
      // Drawn up on its haunches just before it goes
      const crouch = ramp(t, LEAP[i] - 0.22, 0.2);
      f.rotateX(-crouch * 0.12);
      const part = b.arms[i].head;
      part.core.scale.setScalar(0.3 + wake * 0.8 + Math.random() * 0.2 * wake);
      (part.glow.material as THREE.SpriteMaterial).opacity = 0.5 * wake;
      part.flare.scale.setScalar(1 + crouch * 0.35 + 0.08 * wake * Math.sin(t * 15));
    }

    // ---- His hands out, open; the heads leap onto his forearms, wind on, light up; he looks them over; fists
    if (t > UP + 0.3) for (const arm of [this.acidArm, this.grabArm]) arm.stow = Math.max(0, 1 - ramp(t, UP + 0.3, 0.7));
    for (const i of [0, 1]) {
      const f = this.fallen[i];
      const arm = this.armFor(i);
      if (!f) continue;
      const t0 = LEAP[i];
      const FLY = 0.4;
      const tg = t0 + FLY;
      // Out and flinching as it comes; knocked back; then turned over, slowly, and squared up
      const x = t - tg;
      const hit = x > 0 ? Math.exp(-x * 6) * Math.cos(x * 16) : 0;
      const see = ramp(t, tg + 0.75, 0.55) * (1 - ramp(t, END - 0.95, 0.45));
      const sway = Math.sin((t - tg) * 2.4 + i) * see;
      const inn = i === 0 ? 1 : 0.6;
      arm.pose!.p.set(0.23 - see * 0.02 * inn, -0.3 + see * 0.055 + 0.02 * Math.sin(t * 2.1 + i) - 0.07 * hit, -0.44 + 0.13 * hit - see * 0.04);
      arm.pose!.r.set(0.25 - 0.4 * hit + see * 0.16, 0.12 - see * 0.2, -0.1 + sway * 0.6);
      if (t >= t0 && f.parent === this.scene) {
        cam.attach(f);
        this.leapFrom[i] = { p: f.position.clone(), q: f.quaternion.clone(), s: f.scale.clone() };
        au.squelchPop();
        au.kickWhoosh();
      }
      if (t >= t0 && f.visible && f.parent === cam) {
        const kL = Math.min(1, (t - t0) / FLY);
        arm.hand.updateMatrix();
        const seat = new THREE.Object3D();
        arm.seat(seat);
        seat.updateMatrix();
        const tp = new THREE.Vector3();
        const tq = new THREE.Quaternion();
        const ts = new THREE.Vector3();
        arm.hand.matrix.clone().multiply(seat.matrix).decompose(tp, tq, ts);
        const L = this.leapFrom[i];
        // Back end first, turning over in the air, up past his hand and down onto it
        f.position.lerpVectors(L.p, tp, kL).add(V(0, Math.sin(kL * Math.PI) * 0.22, -Math.sin(kL * Math.PI) * 0.12));
        f.quaternion.copy(L.q).slerp(tq, smooth(kL * 1.15));
        f.scale.lerpVectors(L.s, ts, kL);
        if (kL >= 1) {
          f.visible = false;
          arm.gun.root.visible = true;
          au.squelchPop();
          au.fleshHit();
          au.groan(0.8);
          this.shake = Math.max(this.shake, 0.8);
          this.drops.burst(arm.muzzleWorld(), V(0, 1, 0), 26, 2.2, BOSS_BLOOD);
        }
      }
      // Its feelers wind on; the light in it catches, surges, settles
      arm.grip = ramp(t, tg + 0.05, 0.75);
      arm.open = 1 - ramp(t, tg + 0.35, 0.35);
      if (x > 0) {
        const surge = ramp(t, tg + 0.3, 0.35) * (1 - ramp(t, tg + 0.75, 0.6));
        arm.tremor = Math.max(0, 1.3 - x * 1.1);
        arm.recoil = Math.max(arm.recoil, surge * 0.45);
        if (past(tg + 0.45)) au.electricCrackle(0);
        if (x < 1.1 && Math.random() < 0.3) this.drops.burst(arm.muzzleWorld(), V(0, 0.6, 0), 2, 1.2, KIND_GLOW[arm.kind]);
        // It tries its mouth: once, while he's looking at it
        arm.chomp = Math.max(0, Math.sin(ramp(t, tg + 1.15 + i * 0.3, 0.7) * Math.PI));
        if (past(tg + 1.4 + i * 0.3)) {
          au.squelchPop();
          this.drops.burst(arm.muzzleWorld(), arm.barrelWorld().multiplyScalar(0.7), 12, 1.6, KIND_GLOW[arm.kind]);
        }
      }
    }
    if (past(END - 0.5)) {
      this.acidArm.recoil = 1;
      this.grabArm.recoil = 1;
      this.shake = Math.max(this.shake, 0.35);
      au.electricCrackle(0);
      au.giantRoar(0.35, 14);
    }
    if (t > UP + 0.25) {
      this.acidArm.update(dt, this.player);
      this.grabArm.update(dt, this.player);
    }
    H.update(closed);
    if (t > END) this.endHarvest();
  }

  /** Cannon i let go of: through the air to where it'll lie, in `T` seconds. */
  protected toss(i: number, T: number): void {
    const f = this.fallen[i]!;
    if (f.parent !== this.scene) this.scene.attach(f);
    const to = this.harvestSet!.nest[i];
    const d = to.clone().sub(f.position);
    this.fallV[i] = V(d.x / T, (d.y + 7 * T * T) / T, d.z / T);
  }

  protected endHarvest(): void {
    this.harvested = true;
    this.phase = 'play';
    this.phaseT = 0;
    const p = this.player;
    const e = new THREE.Euler().setFromQuaternion(p.camera.quaternion, 'YXZ');
    p.yaw = e.y;
    p.pitch = e.x;
    p.cinematic = false;
    this.cinema(false);
    this.hands.knifeRoot.visible = false;
    this.hands.leftRoot.visible = false;
    for (const arm of [this.acidArm, this.grabArm]) {
      arm.grip = 1;
      arm.open = 0;
      arm.tremor = 0;
      arm.pose = null;
      arm.gun.root.visible = true;
    }
    for (const f of this.fallen) if (f) f.visible = false;
    for (const m of this.strands) m.visible = false;
    if (this.harvestSet) {
      p.position.copy(this.harvestSet.stand);
      p.velocity.set(0, 0, 0);
    }
    this.checkpoint = Math.max(this.checkpoint, 6);
    const a = this.arsenal;
    a.hasBlaster = true;
    a.knifeWanted = true;
    a.knifeActive = true;
    a.side = 'blaster';
    a.sideWant = 'blaster';
    a.knifeStow = 0;
    a.showInventory();
    this.ctx.audio.itemGet();
    this.setObjective('FIND THE EXIT PORTAL — THROUGH THE CAVE');
    this.hint('[LMB] GRABBER — HOLD TO KEEP HOLD, SWING, LET GO TO THROW · [RMB] ACID · [5] ALIEN ARMS', 8);
    this.ctx.audio.portalHum();
    this.ambientSong(3);
    this.lightning(1);
  }

  // ============================================================ the portal

  protected updatePortal(dt: number): void {
    const P = this.level.portal;
    if (this.part === 2) {
      this.updateWayOut(dt);
      return;
    }
    const on = this.harvested;
    const u = P.disc.uniforms;
    u.uT.value = this.t;
    u.uK.value += ((on ? 1 : 0.2) - u.uK.value) * Math.min(1, dt * 1.5);
    this.portalLight.intensity = 4 + 30 * u.uK.value + Math.sin(this.t * 3) * 3;
    if (this.part === 1) {
      this.updateGate(dt);
      return;
    }
    if (!on || this.phase !== 'play' || !this.player.alive) return;
    const d = Math.hypot(this.player.position.x - P.at.x, this.player.position.z - P.at.z);
    if (d < 2.3) this.finish();
  }

  /**
   * The way out of the cave: moonlight in it. A few steps short of the mouth
   * the roof goes behind him: he looks round, sees it coming down the way he
   * came, and runs for the light.
   */
  protected updateWayOut(dt: number): void {
    const X = (this.level as Level16Data & Partial<CaveExtras>).exit;
    const p = this.player;
    if (!X) return;
    X.night.uniforms.uT.value = this.t;
    X.night.uniforms.uFog.value.copy(AIR.uHaze.value);
    this.portalLight.intensity = 26 * this.outK;
    const play = this.phase === 'play' && p.alive;
    if (play && !this.exitHinted && p.position.z < -150) {
      this.exitHinted = true;
      this.hint('COLD AIR — THERE\'S A WAY OUT UP AHEAD', 5);
    }
    if (play && p.position.z < WAY_OUT.z && !this.heldBy && !this.grabbed) this.leaveCave();
    if (this.exitT < 0) return;
    const was = this.exitT;
    const t = (this.exitT += dt);
    // ---- The rock: each piece let go in its turn, bigger the nearer the end, dust where it lands
    const m = Level16Scene.fallM;
    const q = Level16Scene.fallQ;
    X.falls.forEach((f, i) => {
      const k = t - 0.45 - f.at;
      if (k <= 0) return;
      const H = f.from.y - f.to.y;
      const y = Math.max(f.to.y, f.from.y - 9 * k * k);
      const down = Math.min(1, (f.from.y - y) / H);
      q.setFromAxisAngle(Level16Scene.fallAxis.set(Math.sin(i), 0.3, Math.cos(i)).normalize(), (1 - down) * 2.4).multiply(f.q);
      X.rocks.setMatrixAt(i, m.compose(Level16Scene.look.set(f.to.x, y, f.to.z), q, Level16Scene.fallS.setScalar(f.s)));
      const land = Math.sqrt(H / 9);
      if (k >= land && k - dt < land) {
        this.shake = Math.max(this.shake, 0.25 + f.s * 0.3);
        this.particles.dust(f.to.clone().add(V(0, 0.2, 0)), 2 + f.s * 1.8, 1.6);
        if (i % 16 === 7) this.ctx.audio.wallCollapse();
      }
    });
    X.rocks.instanceMatrix.needsUpdate = true;
    this.shake = Math.max(this.shake, t < 0.5 ? 0.35 : 0.22);
    this.exitRumble?.set(Math.min(1, t * 1.6));
    // (grit off the roof over him, and the dust of it catching him up)
    if (Math.floor(t * 7) !== Math.floor(was * 7)) {
      const a = Math.random() * 6.28;
      this.particles.dust(V(p.position.x + Math.cos(a) * 1.6, caveRoof(p.position.x, p.position.z) - 0.5, p.position.z + Math.sin(a) * 1.6), 0.7, 1);
      if (t > 1.6) this.particles.dust(V(p.position.x + 1.2 + Math.random(), p.position.y + 0.8, p.position.z + 3.4), 2.4, 1.2);
    }
    // ---- Him: round to look, a step back from it, then about and out
    const back = smooth((t - 0.35) / 0.55) * (1 - smooth((t - 2.25) / 0.5));
    const out = Math.atan2(-(WAY_OUT.mouth.x - p.position.x), -(WAY_OUT.mouth.z - 6 - p.position.z));
    const behind = Math.atan2(-(7.5 - p.position.x), -(-173 - p.position.z));
    const turn = Math.atan2(Math.sin(behind - out), Math.cos(behind - out));
    const yaw = out + turn * back;
    p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, dt * 12);
    p.pitch += ((back > 0.5 ? 0.12 : 0.02) - p.pitch) * Math.min(1, dt * 6);
    const speed = t < 0.4 ? 1.2 * (1 - t / 0.4) : t < 2.3 ? 0.7 * smooth((t - 1.25) / 0.4) : 6.4 * smooth((t - 2.3) / 0.55);
    const to = Level16Scene.look.set(WAY_OUT.mouth.x - p.position.x, 0, WAY_OUT.mouth.z + 1 - p.position.z);
    if (to.length() > 0.4) p.position.addScaledVector(to.normalize(), speed * dt);
    p.position.y = W.groundY(p.position.x, p.position.z);
    this.exitStep += speed * dt;
    p.camera.position.copy(p.position).add(V(0, 1.63 + Math.sin(this.exitStep * 2.6) * 0.035 * Math.min(1, speed / 3), 0));
    p.camera.quaternion.setFromEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ'));
  }
  protected exitStep = 0;
  /** How near the way out he is: 0 in the dark of the cave, 1 at its mouth. */
  protected outK = 0;
  protected static readonly fallM = new THREE.Matrix4();
  protected static readonly fallQ = new THREE.Quaternion();
  protected static readonly fallS = new THREE.Vector3();
  protected static readonly fallAxis = new THREE.Vector3();

  protected leaveCave(): void {
    this.phase = 'end';
    this.exitT = 0;
    this.player.cinematic = true;
    this.player.velocity.set(0, 0, 0);
    this.cinema(true);
    this.hud.setPrompt(null);
    this.ctx.audio.wallCollapse();
    this.exitRumble = this.ctx.audio.rumbleLoop();
    this.ctx.audio.stopTrackMusic(2.4);
    this.fadeEl.style.transition = 'opacity 1s ease-in';
    this.fadeEl.style.background = '#000';
    this.hintTimer = 0;
    this.hintEl.style.opacity = '0';
    this.later(3.8, () => (this.fadeEl.style.opacity = '1'));
    this.later(5, () => {
      this.exitRumble?.stop();
      this.exitRumble = null;
    });
    this.later(5.3, () => this.ctx.bus.emit(Events.Level16Out));
  }

  /**
   * The gate across the cave at the end of the canyon. It wants a keycard:
   * the one who ran it is sat against a crate by it, dead, with theirs. Card
   * in the reader, the button goes green; press it, and the gate opens. Then
   * in he goes, it shuts behind him, and the rest of the level loads (part two).
   */
  protected updateGate(dt: number): void {
    const L = this.level;
    const G = L.gate;
    const S = L.scout;
    if (!G || !S) return;
    const p = this.player;
    const gp = G.group.position;
    const O = gp.z;
    const g = this.gateState;
    this.gateHand?.update(dt);
    // Down here: one light over the camp and the reader, his way lit
    const d = Math.hypot(p.position.x - gp.x, p.position.z - O);
    if (d > 45 && this.caveWalk < 0) return;
    // ---- The card
    S.card.led.emissiveIntensity = Math.sin(this.t * 4) > 0.2 ? 3 : 0.3;
    const cardAt = this.cardAt;
    if (this.keyMarks) {
      const m = this.keyMarks.card;
      m.position.copy(cardAt).add(V(0, 0.75 + Math.sin(this.t * 3) * 0.04, 0));
      m.visible = !this.hasCard && this.playable && p.position.distanceTo(cardAt) < 16;
    }
    const eye = p.camera.position;
    const slot = G.reader.clone().add(gp);
    const btn = G.button.clone().add(gp);
    const facing = (at: THREE.Vector3): boolean => p.camera.getWorldDirection(new THREE.Vector3()).dot(at.clone().sub(eye).normalize()) > 0.72;
    const can = this.playable && !this.promptBusy && !this.gateHand?.busy;
    let prompt: string | null = null;
    const E = can && this.ctx.input.wasPressed('KeyE');
    if (can && !this.hasCard && p.position.distanceTo(cardAt) < 1.9) {
      prompt = '[ E ] TAKE THE KEYCARD';
      if (E) {
        this.takeCard();
        prompt = null;
      }
    } else if (can && g.state === 'locked' && eye.distanceTo(slot) < 2.1 && facing(slot)) {
      prompt = '[ E ] SCAN KEYCARD';
      if (E) {
        if (this.hasCard && this.harvested) {
          this.useGate('card', slot);
          prompt = null;
        } else {
          G.say(this.hasCard ? 'NO ENTRY' : 'DENIED', this.hasCard ? 'LIFE SIGNS DETECTED' : 'KEYCARD REQUIRED', '#ff4a38');
          this.ctx.audio.gateRefuse();
          this.later(1.6, () => this.gateState.state === 'locked' && !this.gateHand?.busy && G.say('LOCKED', 'INSERT KEYCARD', '#ff4a38'));
          if (this.hasCard) this.hint('IT WON\'T OPEN WITH THE BIG ONE STILL UP AND ABOUT', 5);
          else {
            this.setObjective('FIND A KEYCARD');
            this.hint('WHOEVER RAN THIS GATE HAD A CARD FOR IT — THEY CAN\'T HAVE GOT FAR', 6);
          }
        }
      }
    } else if (can && g.state === 'ready' && eye.distanceTo(btn) < 2.1 && facing(btn)) {
      prompt = '[ E ] OPEN THE GATE';
      if (E) {
        this.useGate('press', btn);
        prompt = null;
      }
    }
    if (prompt) this.hud.setPrompt(prompt);
    else if (this.gatePrompt && !this.promptBusy) this.hud.setPrompt(null);
    this.gatePrompt = !!prompt;
    if (this.gateHand?.busy && this.caveWalk < 0) {
      // Stood square to it, looking at what his hand's doing
      const at = this.gateState.state === 'ready' || this.gateState.pressing ? btn : slot;
      const stand = V(at.x - 0.16, 0, at.z + 0.66);
      p.position.x += (stand.x - p.position.x) * Math.min(1, dt * 7);
      p.position.z += (stand.z - p.position.z) * Math.min(1, dt * 7);
      p.position.y = W.groundY(p.position.x, p.position.z);
      const look = at.clone().add(V(-0.02, 0.1, 0)).sub(V(p.position.x, p.position.y + 1.63, p.position.z));
      const yaw = Math.atan2(-look.x, -look.z);
      p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, dt * 8);
      p.pitch += (Math.atan2(look.y, Math.hypot(look.x, look.z)) - p.pitch) * Math.min(1, dt * 8);
      p.camera.position.set(p.position.x, p.position.y + 1.63, p.position.z);
      p.camera.quaternion.setFromEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ'));
    }
    G.cap.position.z = 1.02 - 0.028 * (this.gateHand?.pressed ?? 0);
    if (g.state === 'ready') G.capMat.emissiveIntensity = 1.6 + 1.2 * Math.sin(this.t * 5);
    // ---- Opening: the bolts, the wheel, the leaves
    if (g.state === 'opening' || g.state === 'open') {
      g.t += dt;
      const t = g.t;
      const bolts = smooth((t - 0.5) / 1.5);
      const k = (t - 2.3) / 5.2;
      // (heavy: a jerk as they come unstuck, then slow and even)
      const open = k <= 0 ? 0 : Math.min(1, 0.03 * smooth(k * 14) + 0.97 * smooth((k - 0.06) / 0.94));
      const shut = this.caveWalk >= 0 ? smooth((this.caveWalk - 0.5) / 2.1) : 0;
      G.set(bolts, open * (1 - shut));
      G.alarm(Math.min(1, t * 3) * (t > 8.6 && this.caveWalk < 0 ? Math.max(0, 1 - (t - 8.6)) : 1), this.t);
      if (k > 0 && k < 1) {
        this.shake = Math.max(this.shake, 0.1 * (d < 14 ? 1 : 0.4));
        g.dust -= dt;
        if (g.dust <= 0) {
          g.dust = 0.22;
          const x = gp.x + (Math.random() < 0.5 ? -1 : 1) * (0.2 + 2.5 * open);
          this.particles.dust(V(x, gp.y + (Math.random() < 0.6 ? 0.08 : 4.2), O + 0.35), 2);
        }
      }
      if (open > 0.5) L.caveGate.disabled = true;
      if (g.state === 'opening' && k >= 1) {
        g.state = 'open';
        g.klaxon?.stop();
        g.klaxon = null;
        this.shake = Math.max(this.shake, 0.4);
        this.setObjective('INTO THE CAVE');
      }
    }
    if (this.caveWalk >= 0) {
      // On in, a few steps down the lined way, the gate running shut behind him
      this.caveWalk += dt;
      const dir = V(gp.x - p.position.x, 0, O - 8 - p.position.z);
      if (dir.length() > 0.2) p.position.addScaledVector(dir.normalize(), 1.7 * dt);
      p.position.y = W.groundY(p.position.x, p.position.z);
      const yaw = Math.atan2(-dir.x, -dir.z);
      p.yaw += Math.atan2(Math.sin(yaw - p.yaw), Math.cos(yaw - p.yaw)) * Math.min(1, dt * 3);
      p.pitch += (-0.03 - p.pitch) * Math.min(1, dt * 3);
      p.camera.position.copy(p.position).add(V(0, 1.63 + Math.sin(this.caveWalk * 7.5) * 0.02, 0));
      p.camera.quaternion.setFromEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ'));
      return;
    }
    if ((g.state === 'open' || g.state === 'opening') && L.caveGate.disabled && this.phase === 'play' && p.alive && p.position.z < O - 1.1 && Math.abs(p.position.x - gp.x) < 3) this.enterCave();
  }

  protected gateState: { state: 'locked' | 'ready' | 'opening' | 'open'; t: number; dust: number; pressing: boolean; klaxon: { stop(): void } | null } = { state: 'locked', t: 0, dust: 0, pressing: false, klaxon: null };
  protected gateHand: GateHand | null = null;
  protected hasCard = false;
  protected gatePrompt = false;
  /** Where the card's hanging (world), till he takes it. */
  protected cardAt = new THREE.Vector3(0, -999, 0);
  /** His own hands are at something: whatever's on his arms or in them is down out of the way (0..1). */
  protected handsFull = 0;

  /**
   * The one with the card: sat against their crate in an orange suit, legs
   * out, head fallen forward, one hand in their lap; the card on a cord round
   * their neck, its light still going.
   */
  protected buildScout(): void {
    const S = this.level.scout;
    if (!S) return;
    this.gateHand = new GateHand(this.player.camera, keycard().obj);
    this.gateHand.onEvent = (e) => this.gateEvent(e);
    RaviVisual.whenReady(() => {
      const rig = RaviVisual.rig('body');
      dressSuitBody(rig);
      const orange = new THREE.MeshStandardMaterial({ color: 0x86401c, roughness: 0.86, metalness: 0.05, side: THREE.DoubleSide });
      const worn = new THREE.MeshStandardMaterial({ color: 0x8f8a7c, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
      rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.MeshPhysicalMaterial;
        // (its white parts: cloth orange, plates gone dull)
        if (mat.isMeshPhysicalMaterial) m.material = (m as unknown as THREE.SkinnedMesh).isSkinnedMesh ? orange : worn;
      });
      const g = new THREE.Group();
      g.position.copy(S.at);
      g.rotation.y = S.yaw;
      this.scene.add(g);
      g.add(rig.root);
      rig.seat({
        hips: V(0, 0.13, 0.1),
        lean: [-18, 0, 5, 9, 4, -6],
        twist: [0, 0, 2, 4, 8, 10],
        roll: [0, 2, 3, 4, 10, 14],
        legs: {
          l: { ankle: V(0.16, 0.09, 0.9), knee: V(0.25, 1, 0.1), turn: 34 },
          r: { ankle: V(-0.2, 0.1, 0.66), knee: V(-0.5, 1, 0.1), turn: -38 }
        },
        arms: {
          l: { wrist: V(0.4, 0.09, 0.3), along: V(0.35, -0.12, 1), palm: V(0.1, 1, 0.1), elbow: V(1, 0.1, -0.6), shape: HAND.relaxed },
          r: { wrist: V(-0.12, 0.27, 0.28), along: V(0.75, -0.25, 0.6), palm: V(0.1, -1, 0.1), elbow: V(-1, 0.1, -0.4), shape: HAND.relaxed }
        }
      });
      // The card on its cord, lying on their chest
      const chest = rig.at('spine_03');
      const card = S.card.obj;
      card.scale.setScalar(1.5);
      card.position.set(chest.x + 0.01, chest.y - 0.06, chest.z + 0.215);
      card.rotation.set(-0.18, 0.1, 0.12);
      g.add(card);
      const neck = rig.at('neck_01');
      const cordM = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.8 });
      const cord = new THREE.Group();
      for (const s of [-1, 1]) {
        const c = new THREE.CatmullRomCurve3([neck.clone().add(V(s * 0.1, 0.0, 0.02)), neck.clone().lerp(card.position, 0.5).add(V(s * 0.055, 0.01, 0.075)), card.position.clone().add(V(s * 0.004, 0.065, 0.002))]);
        cord.add(new THREE.Mesh(new THREE.TubeGeometry(c, 14, 0.0035, 5), cordM));
      }
      g.add(cord);
      this.scoutCord = cord;
      g.updateMatrixWorld(true);
      card.getWorldPosition(this.cardAt);
      this.level.far.push({ obj: g, at: S.at.clone(), r: 60 });
      if (this.hasCard) this.stripCard();
    });
  }
  protected scoutCord: THREE.Object3D | null = null;

  protected stripCard(): void {
    if (this.level.scout) this.level.scout.card.obj.visible = false;
    if (this.scoutCord) this.scoutCord.visible = false;
  }

  protected takeCard(): void {
    this.hasCard = true;
    this.stripCard();
    this.ctx.audio.pocket();
    this.later(0.25, () => this.ctx.audio.itemGet());
    this.hud.setPrompt(null);
    this.setObjective(this.harvested ? 'OPEN THE GATE' : 'KILL THE BIG ONE');
    this.hint('KEYCARD — "SURVEY 2, CAVE ACCESS". THE READER IS ON THE GATE', 6);
  }

  protected useGate(what: 'card' | 'press', at: THREE.Vector3): void {
    this.hud.setPrompt(null);
    this.gateState.pressing = what === 'press';
    this.player.cinematic = true;
    this.player.velocity.set(0, 0, 0);
    this.gateHand!.start(what, at);
  }

  protected gateEvent(e: 'in' | 'read' | 'press' | 'done'): void {
    const G = this.level.gate!;
    const g = this.gateState;
    const audio = this.ctx.audio;
    if (e === 'in') {
      audio.keyClatter(1);
      G.say('READING', '. . .', '#ffc040');
    } else if (e === 'read') {
      audio.lockBeep();
      G.say('GRANTED', 'PRESS TO OPEN', '#50ff80');
      G.capMat.color.setHex(0x0c5a22);
      G.capMat.emissive.setHex(0x30ff60);
      g.state = 'ready';
    } else if (e === 'press') {
      audio.breakerThrow();
      g.state = 'opening';
      g.t = 0;
      G.capMat.emissiveIntensity = 0.4;
      G.say('OPENING', 'STAND CLEAR', '#ffc040');
      const k = audio.klaxonLoop();
      k.set(0.55);
      g.klaxon = k;
      this.later(0.5, () => audio.boltBack());
      this.later(1.2, () => audio.boltBack());
      this.later(2.1, () => audio.steamHiss(3));
      this.later(2.3, () => audio.bigGate(5.1));
    } else {
      this.player.cinematic = false;
      g.pressing = false;
    }
  }

  protected enterCave(): void {
    this.phase = 'end';
    this.caveWalk = 0;
    this.player.cinematic = true;
    this.cinema(true);
    this.hud.setPrompt(null);
    this.gateState.klaxon?.stop();
    this.gateState.klaxon = null;
    this.later(0.4, () => this.ctx.audio.bigGate(2.1));
    this.fadeEl.style.transition = 'opacity 1.7s ease-in 1s';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    this.ctx.audio.stopTrackMusic(1.6);
    this.later(3.3, () => this.ctx.bus.emit(Events.Level16Cave));
  }

  /** The big one's arms on his: both cannons, out. */
  protected giveArms(): void {
    for (const arm of [this.acidArm, this.grabArm]) {
      arm.grip = 1;
      arm.open = 0;
      arm.tremor = 0;
      arm.pose = null;
      arm.gun.root.visible = true;
    }
    const a = this.arsenal;
    a.hasBlaster = true;
    a.knifeWanted = true;
    a.knifeActive = true;
    a.side = 'blaster';
    a.sideWant = 'blaster';
    a.knifeStow = 0;
  }

  /** Its body in the way, where it fell. */
  protected layCorpse(): void {
    const b = this.boss;
    const c = Math.abs(Math.cos(b.yaw));
    const s = Math.abs(Math.sin(b.yaw));
    const hx = c * 1.5 + s * 2.4;
    const hz = s * 1.5 + c * 2.4;
    const y = b.at.y;
    this.level.colliders.push({ box: new THREE.Box3(V(b.at.x - hx, y, b.at.z - hz), V(b.at.x + hx, y + 2.4, b.at.z + hz)) });
    this.allCols = [];
  }

  /**
   * Starting in the clearing with the big one already dead: it's lying there.
   * Not cut up yet (5): he does that. Or it is (6): its cannons are his.
   */
  protected besideTheBoss(): void {
    const b = this.boss;
    b.alive = false;
    b.hp = 0;
    this.bossAwake = true;
    const still = V(0, 0, 0);
    for (let k = 0; k < 160; k++) b.update(1 / 30, still, [null, null]);
    this.layCorpse();
    if (this.checkpoint >= 6) {
      for (const i of [0, 1]) this.severCannon(i).visible = false;
      this.harvested = true;
      this.giveArms();
      this.setObjective('FIND THE EXIT PORTAL — THROUGH THE CAVE');
      this.hint('[LMB] GRABBER — HOLD TO KEEP HOLD, SWING, LET GO TO THROW · [RMB] ACID · [5] ALIEN ARMS', 8);
    } else this.setObjective('TAKE ITS CANNONS');
  }

  /** Starting past the clearing (the chasm's checkpoint): the big one's dead and its cannons are his. */
  protected pastTheBoss(): void {
    this.scene.remove(this.boss.group);
    this.boss.alive = false;
    this.boss.deadT = 99;
    this.harvested = true;
    this.giveArms();
    this.setObjective('CROSS THE CHASM — THE CAVE');
  }

  /** Part two: in the cave, already armed, the big one long behind him; its packs, its eggs, its drips. */
  protected setupCave(): void {
    const C = this.level as Level16Data & Partial<CaveExtras>;
    this.introDone = true;
    this.scene.remove(this.boss.group);
    this.boss.alive = false;
    this.boss.deadT = 99;
    this.harvested = true;
    this.giveArms();
    this.packs = (C.packs ?? []).map((p) => ({ trigger: p.trigger, at: p.at, spawned: this.checkpoint >= 2 }));
    this.tablet.label = 'THE WAY OUT';
    this.setObjective('FIND A WAY OUT — FOLLOW THE TRACKER [M]');
    // The eggs' glow on the rock round them: a few warm lights among the clusters
    // (two, and dim: the dark is the point)
    for (let k = 0; k < 2; k++) {
      const l = new THREE.PointLight(0xff5a2a, 0.9, 5, 1.8);
      l.position.set(0, -500, 0);
      this.scene.add(l);
      this.eggLights.push(l);
    }
    // In out of the dark
    this.fadeEl.style.transition = 'none';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    this.later(0.15, () => {
      this.fadeEl.style.transition = 'opacity 1.8s';
      this.fadeEl.style.opacity = '0';
    });
    if (this.checkpoint < 2) this.later(2, () => this.hint('THE EGGS ON THE WALLS — [E], OR GRAB ONE WITH THE GRABBER [LMB]: IT HEALS', 7));
  }

  /** The cave's eggs (E: eaten, he heals) and its drips. */
  protected updateCave(dt: number): void {
    const C = this.level as Level16Data & Partial<CaveExtras>;
    const p = this.player;
    const eye = p.camera.position;
    let near: CaveExtras['eggs'][number] | null = null;
    let nd = 1.9;
    for (const e of C.eggs ?? []) {
      if (e.eaten) {
        if (e.mesh.userData.grabbed) continue;
        // Burst: collapsing, gone
        const s = e.mesh.scale.x;
        if (s > 0.01) e.mesh.scale.setScalar(Math.max(0, s - dt * 3));
        continue;
      }
      // (what's in it, stirring; the shell swelling with it)
      e.mesh.children[0]?.scale.setScalar(0.96 + 0.045 * Math.sin(this.t * 2.5 + e.at.x));
      const d = e.at.distanceTo(eye);
      if (d < nd) {
        nd = d;
        near = e;
      }
    }
    if (near && this.playable && !this.promptBusy) {
      this.hud.setPrompt('[ E ] EAT THE EGG');
      if (this.ctx.input.wasPressed('KeyE')) {
        near.eaten = true;
        this.drops.burst(near.at, V(0, 0.6, 0), 24, 2.2, 0xffa060);
        this.ctx.audio.squelchPop();
        this.later(0.25, () => this.ctx.audio.gulp(0));
        p.health = Math.min(p.maxHealth, p.health + 2);
        this.shake = Math.max(this.shake, 0.15);
        this.hud.setPrompt(null);
      }
    } else if (!near && this.cavePrompt) this.hud.setPrompt(null);
    this.cavePrompt = !!near;
    // Drips off the roof, splashing into the puddles under them
    for (const d of C.drips ?? []) {
      d.t -= dt;
      if (d.t > 0) continue;
      d.t = d.every;
      this.drops.burst(d.top, V(0, -0.1, 0), 1, 0.05, 0x9ad8ff);
      const fall = Math.sqrt((2 * Math.max(0.1, d.top.y - d.floor)) / 14);
      this.later(fall, () => {
        this.drops.burst(V(d.top.x, d.floor + 0.05, d.top.z), V(0, 1, 0), 4, 0.9, 0x9ad8ff);
        const dist = Math.hypot(d.top.x - p.position.x, d.top.z - p.position.z);
        if (dist < 5) this.ctx.audio.drip(dist);
      });
    }
  }
  protected cavePrompt = false;

  protected finish(): void {
    this.phase = 'end';
    this.phaseT = 0;
    this.player.cinematic = true;
    this.cinema(true);
    this.ctx.audio.portalHum();
    this.ctx.audio.revealSting();
    // Into the portal's white, and that white down to black: the same card as every level next
    this.fadeEl.style.transition = 'opacity 0.5s';
    this.fadeEl.style.background = '#e8fbff';
    this.fadeEl.style.opacity = '1';
    for (let i = 1; i <= 8; i++) {
      const k = 1 - i / 8;
      this.later(0.6 + i * 0.08, () => (this.fadeEl.style.background = `rgb(${Math.round(232 * k)},${Math.round(251 * k)},${Math.round(255 * k)})`));
    }
    this.later(1.6, () => this.ctx.bus.emit(Events.Level16Complete));
  }

  // ============================================================ progress

  protected updateCheckpoints(): void {
    const p = this.player.position;
    if (!this.player.alive || this.phase !== 'play') return;
    let c = this.checkpoint;
    if (this.part === 2) {
      if (c < 1 && p.z < -50) this.checkpoint = 1;
      if (c < 2 && p.z < -122 && !this.heldBy) this.checkpoint = 2;
      return;
    }
    if (inChasm(p.x, p.z) && p.y < -1) {
      this.player.kill('THE CHASM');
      return;
    }
    if (c < 7 && this.harvested && p.z < -138) c = 7;
    if (c < 2 && this.hasTablet && p.z < CLIFF_Z - 2 && p.y > 3.8) c = 2;
    if (c < 3 && p.z < MASSIF.z0 - 14 && !W.inLake(p.x, p.z)) c = 3;
    if (c !== this.checkpoint) this.checkpoint = c;
  }

  protected updateHints(dt: number): void {
    const p = this.player.position;
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hintEl.style.opacity = '0';
    }
    if (this.phase !== 'play' || this.part !== 1) return;
    if (!this.chasmHinted && this.harvested && p.z < -141) {
      this.chasmHinted = true;
      this.hint('TOO FAR TO JUMP — SHOTGUN [2], JUMP, THEN A PRESSURE SHOT [RMB] LOOKING DOWN AND BACK', 9);
    }
    if (!this.cliffHinted && this.hasTablet && p.z < CLIFF_Z + 7 && p.z > CLIFF_Z && p.y < 3) {
      this.cliffHinted = true;
      this.hint('TOO HIGH TO CLIMB — SHOTGUN [2], JUMP, LOOK STRAIGHT DOWN AND [RMB] A PRESSURE SHOT', 9);
    }
    if (this.tabletHinted === 1 && p.z < 18 && p.z > 6 && p.y > 3.5) {
      this.tabletHinted = 2;
      this.hint('THE ROCK BLOCKS THE CANYON — THE WAY ON IS UNDER IT, THROUGH THE WATER', 7);
    }
  }

  // ============================================================ the atmosphere

  protected static readonly look = new THREE.Vector3();
  protected static readonly fogTo = new THREE.Color();
  protected near = new THREE.Color();
  protected fill: THREE.DirectionalLight | null = null;
  protected lightning(strength = 0.7): void {
    this.flash = strength;
    const a = Math.random() * Math.PI * 2;
    this.level.sky.uniforms.uFlashDir.value.set(Math.cos(a), Math.sin(a));
    this.later(0.12, () => (this.flash = Math.max(this.flash, strength * 0.4)));
    this.later(0.22, () => (this.flash = Math.max(this.flash, strength * 0.9)));
    this.later(1.2 + Math.random() * 1.8, () => this.ctx.audio.thunder(400 + Math.random() * 600));
  }

  protected updateAtmosphere(dt: number): void {
    const L = this.level;
    const p = this.player;
    const fog = this.scene.fog as THREE.FogExp2;
    const uw = this.underwater;
    const cave = W.inCave(p.camera.position.x, p.camera.position.z);
    this.flashT -= dt;
    if (this.flashT <= 0) {
      this.flashT = 9 + Math.random() * 14;
      if (!cave && !uw) this.lightning(0.5 + Math.random() * 0.5);
    }
    this.flash = Math.max(0, this.flash - dt * 4.5);
    const fl = cave || uw ? 0 : this.flash;
    const want = uw ? Level16Scene.FOG_WATER : this.part === 2 ? Level16Scene.FOG_DEEP : cave ? Level16Scene.FOG_CAVE : Level16Scene.FOG_AIR;
    this.outK = this.part === 2 ? THREE.MathUtils.smoothstep(-p.camera.position.z, 163, 190) : 0;
    fog.color.lerp(this.outK > 0 ? Level16Scene.fogTo.copy(want).lerp(Level16Scene.FOG_OUT, this.outK) : want, uw ? 1 : Math.min(1, dt * 3));
    const dens = uw ? 0.13 : this.part === 2 ? 0.058 - 0.022 * this.outK : cave ? 0.05 : 0.0195;
    // The air: the haze's glow and the mist, gone under water and in rock
    AIR.uAirT.value = this.t;
    const open = this.part === 1 && !uw && !cave ? 1 : 0;
    AIR.uAirOn.value += (open - AIR.uAirOn.value) * (uw ? 1 : Math.min(1, dt * 3));
    AIR.uGlowK.value = this.part === 1 ? 3.4 : 1.7;
    AIR.uCave.value = this.part === 2 ? 1 : 0;
    AIR.uBakeK.value = 1 + 0.08 * Math.sin(this.t * 0.7) + 0.05 * Math.sin(this.t * 1.9);
    AIR.uMistK.value = 0.55;
    const under = W.groundY(p.camera.position.x, p.camera.position.z);
    if (Math.abs(under - AIR.uMistY.value) < 12) AIR.uMistY.value += (under + 0.2 - AIR.uMistY.value) * Math.min(1, dt * 1.2);
    else AIR.uMistY.value = Math.max(under, LAKE_BED);
    const shown = fog.color.getRGB(Level16Scene.shown, THREE.SRGBColorSpace);
    AIR.uHaze.value.set(shown.r, shown.g, shown.b);
    if (this.fill) this.fill.intensity = 1.7 * AIR.uAirOn.value;
    L.groundFog.uniforms.uT.value = this.t;
    L.groundFog.uniforms.uScale.value = Math.max(window.innerHeight, 400) * 0.75;
    L.groundFog.uniforms.uAlpha.value = cave || uw ? 0 : 0.2;
    fog.density = uw ? dens : fog.density + (dens - fog.density) * Math.min(1, dt * 3);
    this.murk.style.opacity = uw ? '1' : '0';
    const dark = uw ? 0.5 : this.part === 2 ? 0.2 : cave ? 0.18 : 1;
    this.hemi.intensity += (Level16Scene.HEMI * dark + fl * 2.5 - this.hemi.intensity) * Math.min(1, dt * 8 + fl);
    this.moon.intensity += (Level16Scene.MOON * (cave ? 0 : uw ? 0.3 : 1) + fl * 4 - this.moon.intensity) * Math.min(1, dt * 8 + fl);
    L.sky.uniforms.uFlash.value = fl;
    const lampWant = (uw || cave) && p.alive ? 1 : 0;
    this.lampOn += (lampWant - this.lampOn) * Math.min(1, dt * 4);
    // In the long cave it's soft at its edges, and shows in the damp air; now and then it stutters
    if (this.part === 2) {
      this.lamp.distance = 34;
      this.lamp.angle = 0.78;
      this.lamp.penumbra = 1;
      this.lamp.decay = 0.85;
      this.lampFlicker -= dt;
      if (this.lampFlicker < -0.35) this.lampFlicker = 6 + Math.random() * 10;
    }
    const stutter = this.part === 2 && this.lampFlicker < 0 ? (Math.random() < 0.5 ? 0.15 : 0.7) : 1;
    this.lamp.intensity = (this.part === 2 ? 21 : 70) * this.lampOn * stutter;
    this.lampSpill.intensity = 1.4 * this.lampOn;
    if (this.part === 2) {
      this.lamp.getWorldPosition(AIR.uBeamDir.value);
      AIR.uBeamDir.value.subVectors(this.lamp.target.getWorldPosition(Level16Scene.look), AIR.uBeamDir.value).normalize();
      const k = 0.2 * this.lampOn * stutter;
      AIR.uBeamC.value.set(0.78 * k, 0.9 * k, k);
      // The light where he is, on him and on whatever's near him
      const C = L as Level16Data & Partial<CaveExtras>;
      if (C.lightAt) {
        const c = C.lightAt(p.camera.position, this.near);
        this.hemi.color.lerp(this.near.setRGB(0.21 + c.r * 1.6, 0.24 + c.g * 1.6, 0.36 + c.b * 1.6), Math.min(1, dt * 3));
        this.hemi.groundColor.copy(this.hemi.color).multiplyScalar(0.6);
      }
      C.eyes?.forEach((e, i) => {
        const pk = this.packs[e.pack];
        const d = e.at.distanceTo(p.camera.position);
        // Watching from the dark; a slow blink; back in it if he comes right up
        const blink = Math.sin(this.t * 0.9 + i * 2) > 0.985 || Math.sin(this.t * 0.53 + i) > 0.992;
        e.obj.visible = !!pk && !pk.spawned && d < 34 && d > 2.2 && !blink;
      });
      for (const m of this.traps) m.group.visible = m.group.position.distanceTo(p.camera.position) < 40;
    }
    this.underLoop?.set(uw ? 1 : 0);
    L.water.uniforms.uT.value = this.t;
    L.water.uniforms.fogColor.value.setRGB(shown.r, shown.g, shown.b);
    L.water.uniforms.fogDensity.value = fog.density;
    L.sky.uniforms.uT.value = this.t;
    for (const [i, s] of L.specimens.entries()) s.rotation.y = Math.sin(this.t * 0.4 + i) * 0.4;
    L.station.update(this.t, dt, p.camera.position, p.camera);
    L.glowMats.forEach((m, i) => (m.emissiveIntensity = (m.userData.base ??= m.emissiveIntensity) * (0.75 + 0.25 * Math.sin(this.t * (0.8 + i * 0.3) + i))));
    const px = p.camera.position.x;
    const pz = p.camera.position.z;
    for (const c of L.chunks) {
      const s = (c.mesh as THREE.InstancedMesh).boundingSphere;
      const d = c.z0 !== undefined ? Math.max(c.z0 - pz, pz - c.z1!) : s ? Math.hypot(s.center.x - px, s.center.z - pz) - s.radius : 0;
      // (inside its bounds it's nothing off, however far in)
      c.mesh.visible = Math.max(0, d) >= c.lo && d < c.hi;
    }
    const look = p.camera.getWorldDirection(Level16Scene.look);
    L.lod?.(px, pz, Math.atan2(-look.x, -look.z));
    for (const f of L.far) f.obj.visible = Math.hypot(f.at.x - px, f.at.z - pz) < f.r;
    if (this.part === 1) {
      // The maws, and the big one in its clearing, only once the haze would let them be seen
      for (const m of this.traps) m.group.visible = Math.hypot(m.group.position.x - px, m.group.position.z - pz) < 62;
      this.boss.group.visible = Math.hypot(this.boss.body.position.x - px, this.boss.body.position.z - pz) < 112;
    }
    this.sealStation();
    this.bubbleT -= dt;
    if (this.bubbleT <= 0) {
      this.bubbleT = 0.12;
      const spot = L.bubbleSpots[Math.floor(Math.random() * L.bubbleSpots.length)];
      if (Math.hypot(spot.x - px, spot.z - pz) < 60) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.random() * spot.r;
        this.drops.burst(V(spot.x + Math.cos(a) * r, spot.y + 0.02, spot.z + Math.sin(a) * r), V(0, 1, 0), 3, 0.9, 0x9aff6a);
      }
    }
    L.planets.forEach((pl, i) => (pl.rotation.y = this.t * 0.004 * (i + 1)));
  }

  protected splash(at: THREE.Vector3, n: number): void {
    this.drops.burst(at, V(0, 1, 0), n, 3, 0x7aff5a);
  }

  protected applyShake(dt: number): void {
    this.shake = Math.max(0, this.shake - dt * 1.6);
    if (this.shake <= 0) return;
    const s = this.shake * this.shake * 0.025;
    const cam = this.player.camera;
    cam.rotation.x += (Math.random() - 0.5) * s;
    cam.rotation.y += (Math.random() - 0.5) * s;
  }

  protected timers: { at: number; fn: () => void }[] = [];
  protected later(sec: number, fn: () => void): void {
    this.timers.push({ at: this.t + sec, fn });
  }

  protected onClick(): void {
    if (this.dead) this.restart();
  }

  // ============================================================ the pack on the hill

  protected intro: { t: number; alpha: Hound; pack: { h: Hound; from: THREE.Vector3; to: THREE.Vector3; at: number }[]; q0: THREE.Quaternion } | null = null;
  protected introDone = false;

  /** Out of the station, a few steps: up on the hill ahead, one of them. */
  protected maybeIntro(): void {
    if (this.introDone || this.doorT < 3 || !this.player.alive || this.player.position.z > 128.5) return;
    this.introDone = true;
    const p = this.player;
    this.phase = 'intro';
    this.phaseT = 0;
    p.cinematic = true;
    this.cinema(true);
    this.hud.setPrompt(null);
    const top = V(HILL.x, W.groundY(HILL.x, HILL.z), HILL.z);
    const toward = V(p.position.x - top.x, 0, p.position.z - top.z).normalize();
    const away = toward.clone().negate();
    const side = V(-toward.z, 0, toward.x);
    // The big one on the crest, facing him
    const alpha = this.takeHound();
    alpha.group.scale.setScalar(1.8);
    alpha.hp = 9;
    const at = top.clone().addScaledVector(toward, 0.8);
    alpha.group.position.set(at.x, W.groundY(at.x, at.z), at.z);
    alpha.yaw = Math.atan2(toward.x, toward.z);
    alpha.group.rotation.y = alpha.yaw;
    alpha.state = 'lurk';
    alpha.stateT = -1e9;
    this.scene.add(alpha.group);
    this.hounds.push(alpha);
    this.houndHits.push(...alpha.hitboxes);
    // A horde behind the hill, out of sight, to come up over it in waves: the first five
    // full-grown, the rest the pack's runts (smaller, and one good hit each), from further back
    const pack: { h: Hound; from: THREE.Vector3; to: THREE.Vector3; at: number }[] = [];
    const N = 4;
    for (let i = 0; i < N; i++) {
      const h = this.takeHound();
      const wave = i < 5 ? 0 : 1 + Math.floor((i - 5) / 5);
      if (i >= 5) {
        h.group.scale.setScalar(0.72 + Math.random() * 0.18);
        h.hp = 1;
      }
      const inRow = i < 5 ? i : (i - 5) % 5;
      const lat = (inRow - 2) * (2.3 + wave * 0.5) + (Math.random() - 0.5) * 1.4;
      // Up onto the crest itself, either side of it, against the sky
      const to = top.clone().addScaledVector(away, 0.2 + wave * 1.6 + Math.random() * 0.4).addScaledVector(side, lat);
      const from = to.clone().addScaledVector(away, 7 + wave * 4);
      h.group.position.set(from.x, W.groundY(from.x, from.z), from.z);
      h.yaw = alpha.yaw;
      h.group.rotation.y = h.yaw;
      h.state = 'lurk';
      h.stateT = -1e9;
      this.scene.add(h.group);
      this.hounds.push(h);
      this.houndHits.push(...h.hitboxes);
      pack.push({ h, from, to, at: 2.9 + wave * 0.45 + inRow * 0.14 + Math.random() * 0.1 });
    }
    this.intro = { t: 0, alpha, pack, q0: p.camera.quaternion.clone() };
    this.ctx.audio.stopTrackMusic(1.5);
  }

  /**
   * He looks up: the thing on the crest. The view closes in on it, standing
   * there, its mouth working; thunder; then heads come up over the hill
   * behind it, five of them. It screams, and they all come down at him.
   */
  protected updateIntro(dt: number): void {
    const I = this.intro;
    if (!I) return;
    I.t += dt;
    const t = I.t;
    const p = this.player;
    const cam = p.camera;
    const a = I.alpha;
    cam.position.copy(p.position).add(V(0, 1.63, 0));
    // On it; then, as they come, back to take in the lot of them pouring down the hill
    const look = a.group.position.clone().add(V(0, 0.95 * a.group.scale.x, 0));
    const mid = new THREE.Vector3();
    for (const m of I.pack) mid.add(m.h.group.position);
    mid.divideScalar(I.pack.length).add(V(0, 0.6, 0));
    // They break: down among them for it, running ahead of the big one, low, as they come over the ground at
    // the lens; then his own eyes again, the lot of them pouring down on him
    const chase = t > 5.75 && t < 7.7;
    if (t >= 7.7) look.lerp(mid, 0.45);
    const qLook = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(cam.position, look, V(0, 1, 0)));
    cam.quaternion.copy(I.q0).slerp(qLook, smooth(t / 1.2));
    if (chase) {
      const k = (t - 5.75) / 1.95;
      const ag = a.group.position;
      const f = V(Math.sin(a.yaw), 0, Math.cos(a.yaw));
      const s = V(f.z, 0, -f.x);
      cam.position.copy(ag).addScaledVector(f, 6.4 - 2.6 * smooth(k)).addScaledVector(s, 2.6 - 1.5 * k);
      cam.position.y = Math.max(W.groundY(cam.position.x, cam.position.z) + 0.55, ag.y + 0.35);
      const jolt = 0.018;
      cam.position.x += Math.sin(this.t * 41) * jolt;
      cam.position.y += Math.sin(this.t * 53) * jolt;
      const aim = ag.clone().addScaledVector(f, 0.6).add(V(0, 1.15, 0)).lerp(mid, 0.12);
      cam.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(cam.position, aim, V(0, 1, 0)));
      cam.rotateZ(Math.sin(this.t * 2.3) * 0.03);
    }
    // Zoom in on it; out again, wide, as they come
    const fov = chase ? 66 : t >= 7.7 ? 50 + 24 * smooth((t - 7.9) / 0.9) : 74 - 58 * smooth((t - 1.0) / 1.8) + 10 * smooth((t - 3.2) / 1.2);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    // It stands there; then its head goes back, and it howls, and the others come up to it
    const at = (s: number): boolean => t > s && t - dt <= s;
    a.speed = 0;
    a.howl = smooth((t - 2.0) / 0.6) * (1 - smooth((t - 4.1) / 0.45));
    if (at(0.9)) this.ctx.audio.houndScreech(16, 'growl');
    if (at(2.15)) this.ctx.audio.houndHowl(9);
    if (at(4.5)) this.ctx.audio.houndScreech(12, 'growl');
    if (t > 2.6 && t - dt <= 2.6) this.lightning(1);
    // The others up over the crest behind it
    const pp = p.position;
    // The line across the valley from him to the hill, and its side-to-side
    const ax = HILL.x - pp.x;
    const az = HILL.z - pp.z;
    const al = Math.hypot(ax, az) || 1;
    const sx = -az / al;
    const sz = ax / al;
    const charge = (h: Hound, sp: number, lane: number): void => {
      // Down the hill at him, flat out, each fanning out to its own lane so they come as a line,
      // not a column; and stop short (control comes back before they reach him)
      const g = h.group.position;
      let dx = pp.x + sx * lane - g.x;
      let dz = pp.z + sz * lane - g.z;
      const d = Math.hypot(dx, dz) || 1;
      dx /= d;
      dz /= d;
      // Round the acid ponds, not through them (they would sink out of sight): slide along the edge
      for (const pd of PONDS) {
        const ox = g.x - pd.x;
        const oz = g.z - pd.z;
        const od = Math.hypot(ox, oz);
        if (od > pd.r + 2.5 || od < 0.01) continue;
        const nx = ox / od;
        const nz = oz / od;
        const k = 1 - Math.max(0, (od - pd.r) / 2.5);
        const inward = dx * nx + dz * nz;
        if (inward < 0) {
          dx -= nx * inward * k;
          dz -= nz * inward * k;
        }
        if (od < pd.r + 0.5) {
          dx += nx * 0.6;
          dz += nz * 0.6;
        }
        const n = Math.hypot(dx, dz) || 1;
        dx /= n;
        dz /= n;
      }
      h.yaw = Math.atan2(dx, dz);
      h.group.rotation.y = h.yaw;
      const go = d > 5.5;
      if (go) {
        g.x += dx * sp * dt;
        g.z += dz * sp * dt;
      }
      g.y = W.groundY(g.x, g.z);
      h.speed = go ? sp : 0;
    };
    I.pack.forEach((m, i) => {
      if (t > 5.4) {
        // Off the mark hard, one after another, the outside ones quickest
        m.h.howl = 0;
        const go = smooth((t - 5.4 - (i % 3) * 0.09) / 0.55);
        charge(m.h, go * (6.6 + (i % 2) * 0.5), (t > 7.7 ? [-2.6, 5.2, -5.4, 2.7][i % 4] * 0.7 : (i - 1.5) * 3.4) + Math.sin(t * 2.2 + i * 2) * 0.5);
        return;
      }
      const k = smooth((t - m.at) / 1.2);
      const g = m.h.group.position;
      g.lerpVectors(m.from, m.to, k);
      g.y = W.groundY(g.x, g.z);
      m.h.speed = k > 0 && k < 1 ? 6 * 4 * k * (1 - k) + 0.6 : 0;
      if (at(m.at + 0.5)) this.ctx.audio.houndScreech(14 + i, i % 2 ? 'bark' : 'snarl');
    });
    if (t > 5.3 && t - dt <= 5.3) {
      this.ctx.audio.houndScreech(2, 'snarl');
      this.later(0.3, () => this.ctx.audio.houndScreech(6, 'bark'));
      this.later(1.1, () => this.ctx.audio.houndScreech(5, 'bark'));
      this.later(1.7, () => this.ctx.audio.houndScreech(3, 'snarl'));
      this.later(2.6, () => this.ctx.audio.houndScreech(9, 'bark'));
      this.shake = Math.max(this.shake, 0.6);
    }
    if (at(7.7)) {
      this.lightning(0.8);
      // (they've covered the ground between while he wasn't looking through his own eyes: out past the pond now,
      // spread across the valley and nearly on him)
      [a, ...I.pack.map((m) => m.h)].forEach((h, i) => {
        const back = 17 + [0, 1.6, 2.6, 3.4, 1.2][i % 5];
        const lane = [0, -2.6, 5.2, -5.4, 2.7][i % 5];
        h.group.position.set(pp.x + (ax / al) * back + sx * lane, 0, pp.z + (az / al) * back + sz * lane);
        h.speed = 7.5;
      });
    }
    if (t > 5.4) charge(a, 7.2 * smooth((t - 5.4) / 0.5), 0);
    if (t > 9.0) this.endIntro();
  }

  protected endIntro(): void {
    const I = this.intro;
    if (!I) return;
    this.intro = null;
    for (const m of I.pack) {
      const g = m.h.group.position;
      g.y = W.groundY(g.x, g.z);
    }
    for (const h of [I.alpha, ...I.pack.map((m) => m.h)]) {
      h.state = 'run';
      h.stateT = 0;
      h.howl = 0;
    }
    const p = this.player;
    const cam = p.camera;
    cam.position.copy(p.position).add(V(0, 1.63, 0));
    const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ');
    p.yaw = e.y;
    p.pitch = e.x;
    cam.fov = 74;
    cam.updateProjectionMatrix();
    p.cinematic = false;
    this.phase = 'play';
    this.phaseT = 0;
    this.cinema(false);
    this.setObjective('KILL THE PACK');
    this.ambientSong(2);
    this.later(9, () => {
      if (this.phase === 'play') this.setObjective(this.hasTablet ? 'FOLLOW THE TRACKER — HOLD [M]' : 'INVESTIGATE THE CRASHED DRONE');
    });
  }

  // ============================================================ the explorer's note

  protected noteEl: HTMLElement | null = null;

  /** By the body: E to read what he wrote; E again (or walking off) to put it down. */
  protected updateNote(): void {
    const N = this.level.note;
    const p = this.player;
    const near = this.playable && p.position.distanceTo(N.at) < 2.2;
    if (this.noteEl) {
      if (!near || this.ctx.input.wasPressed('KeyE')) this.closeNote();
      return;
    }
    if (!near) return;
    if (!this.promptBusy) this.hud.setPrompt('[ E ] READ THE NOTE');
    if (this.ctx.input.wasPressed('KeyE')) this.openNote();
  }

  protected openNote(): void {
    this.ctx.audio.pocket();
    const el = document.createElement('div');
    el.style.cssText =
      'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-1.5deg);width:min(520px,86vw);padding:30px 34px;background:#e9e2cf;' +
      'color:#2a2418;font:17px/1.55 "Segoe Print","Bradley Hand","Comic Sans MS",cursive;box-shadow:0 10px 40px rgba(0,0,0,.7);z-index:20;pointer-events:none;' +
      'background-image:repeating-linear-gradient(transparent 0 25px, rgba(60,90,140,.18) 25px 26px)';
    el.innerHTML = `
      <div style="font-weight:bold;margin-bottom:6px">SURVEY TEAM 2 — LOG, by hand (the tablet's dead)</div>
      <div><b>Day 9.</b> Lost the drone over the north canyon. The hounds took Marek at the meadow. They don't see. They <i>hear</i> you. They live in holes in the canyon walls and they come out all at once.</div>
      <div style="margin-top:8px"><b>Day 11.</b> The portal signal's real. It's past the big one, the thing with the arms. One arm spits acid. The other one reaches for you. Don't let it.</div>
      <div style="margin-top:8px"><b>Day 12.</b> Can't feel my legs. The suit keeps telling me my heart rate like that's going to help.</div>
      <div style="margin-top:8px">If you're reading this: stay out of the green. Stay away from the holes. And take the bottle in my pocket — it's the only thing on this planet that doesn't smell like the inside of a mouth.</div>
      <div style="margin-top:14px;font-size:13px;opacity:.6">[ ${'E'} ] put it down</div>`;
    this.ctx.uiRoot.appendChild(el);
    this.noteEl = el;
    this.hud.setPrompt(null);
  }

  protected closeNote(): void {
    this.noteEl?.remove();
    this.noteEl = null;
  }

  protected onKey(e: KeyboardEvent): void {
    if (this.dead) {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') this.restart();
      return;
    }
    if (e.code === 'Escape' && this.phase === 'end') this.ctx.bus.emit(Events.ReturnToMenu);
  }

  protected chasmHinted = false;

  protected restart(): void {
    this.ctx.bus.emit(this.part === 3 ? Events.RestartSinkhole : this.part === 2 ? Events.RestartLevel16b : Events.RestartLevel16, { checkpoint: this.checkpoint });
  }

  /** The creatures that only turn up mid-level: their shaders paid for under the loading card. */
  protected warmExtras(): THREE.Object3D[] {
    return [new Hound().group, new Crawler().group, new Spiderling().group, new THREE.Mesh(new THREE.PlaneGeometry(1, 1), Level16Scene.poolMat(ACID))];
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    // Through the helmet's glass, while it's his eyes we're looking out of
    if (this.visor.visible) this.lens.render(renderer, this.scene, this.player.camera);
    else renderer.render(this.scene, this.player.camera);
  }
}
