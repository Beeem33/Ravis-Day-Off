import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Level17Builder, L17_REGIONS, regionAt, drawFeed, drawTV, type Level17Data, type Door, type KickDoor, type LoungeGuard, type Region, type RoomGuard, type PropKind, type Computer, type Boiler, type Vat, type Table } from '../environment/Level17Builder';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { Hound } from '../entities/AlienCreatures';
import { Spiderling, SpiderlingRagdoll } from '../entities/Spiderling';
import { HoundRagdoll } from '../entities/HoundRagdoll';
import { Arsenal, loadoutFor } from '../entities/Arsenal';
import { CameraFX } from '../core/CameraFX';
import { GrenadeThrow, Grenades } from '../entities/Grenades';
import { hideInventory } from '../ui/InventoryUI';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { LightBudget, type Lamp } from '../fx/LightBudget';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { armWithAK } from '../entities/AkModel';
import { Brawl, type FightHooks } from '../entities/Skirmish';
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { DoorKickViewmodel } from '../entities/DoorKickViewmodel';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { AlienBlaster } from '../entities/AlienBlaster';
import { GlowShots, KIND_GLOW, Droplets } from '../entities/AlienCreatures';
import { GrabTongue } from '../entities/GrabTongue';
import { puddleMaterial } from '../fx/AcidPuddle';
import { grenade as grenadeModel } from '../environment/VanProps';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';
import { AlienReticle } from '../ui/AlienReticle';
import { quadShotgunModel, type QuadShotgun } from '../entities/QuadShotgun';

/**
 * Level 17 — THE B WING. Home through the receiver into a dead lab on the
 * Collective's floor, the night his coworkers come for the boss: the horde
 * past the glass, two Uzis in a crate, Sanjay kicking the door in (and very
 * nearly shooting him), the fights up and down the hallway, and room B-7 —
 * five tight rooms, the way through them his to find, and at the end of them
 * the night shift's lounge with its door shut.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** Each Uzi: rounds a second, a magazine. */
const UZI_RATE = 20;
const UZI_MAG = 50;
/** A guard takes this many rounds to the body (one to the head). */
const GUARD_HP = 3;
/** The rooms of B-7 in the order he comes to them (room index into Level17Data.rooms): a checkpoint n is at the door of the nth. */
const ORDER = [1, 2, 3, 4, 6, 7, 5];
/** Each room's way in, as an index into Level17Data.kicks (in the order they're met): everything before it is kicked in at that checkpoint. */
const ENTRY_KICK = [0, 3, 4, 6, 7, 8, 9];
/**
 * The fight music: a song in public/audio, and the stretch of it that plays
 * (seconds in, looped round for as long as the fight lasts). It comes in as
 * he busts into a room with guards in it and goes once they're all down;
 * everywhere else, nothing. A missing file just means silence.
 */
const FIGHT_TRACK = 'audio/b-wing-fight.mp3';
const FIGHT_CLIP: [number, number] = [50, 60];
const FIGHT_LEVEL = 0.75;
const CREW_NAMES = ['MARCUS', 'OWEN', 'NIKHIL', 'TOMMY', 'RAJ', 'DEV', 'PRIYA', 'KEVIN', 'ARJUN', 'LEO', 'SAM'];

type Stage = 'arrive' | 'guns' | 'kick' | 'brief' | 'hall' | 'b7' | 'end';

/** The grabber: how far out a man's held, and how hard he has to hit a wall to be hurt by it, or killed. */
const HOLD_OUT = 3.4;
const HELD_R = 0.42;
const SLAM_HURT = 4.5;
const SLAM_KILL = 14;
/** Where a held man's chest is over his feet. */
const CHEST = 1.15;
const ACID = KIND_GLOW.acid;
const ACID_GREEN = new THREE.Color(0x8cff2a);
const ACID_GLOW = new THREE.Color(0x2f8a08);

/** A man off the grabber: flying, down on his back, or getting up. */
interface Flyer {
  g: Guard;
  phase: 'fly' | 'down' | 'up';
  t: number;
  /** His middle, and how it's moving. */
  at: THREE.Vector3;
  v: THREE.Vector3;
  /** Tipped back this far (rad, about his own side to side); how fast it's turning. */
  tilt: number;
  spin: number;
  floor: number;
  yaw: number;
}

/** A pool of acid on the floor, eating whoever's stood in it. */
interface Puddle {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  at: THREE.Vector3;
  r: number;
  life: number;
  max: number;
}

interface Guard {
  e: Enemy;
  room: number;
  hp: number;
  ai: EnemyAI | null;
}

/** How one of the horde goes down the hall: firing, a fist in the air, the gun over his head, a grenade, roaring. */
type RunRole = 'fire' | 'pump' | 'overhead' | 'grenade' | 'roar';

interface Runner {
  e: Enemy;
  /** Seconds into the arrival before he comes through the stair door. */
  at: number;
  x: number;
  speed: number;
  fireT: number;
  role: RunRole;
  /** The grenade: 0 not yet, then its wind-up and throw (seconds into it). */
  throwT: number;
  gone: boolean;
}

/** Somebody on his way somewhere (a fight in the hall, the stairs): the points to go through, and what to do there. */
interface Walker {
  e: Enemy;
  path: THREE.Vector3[];
  speed: number;
  done: () => void;
}

/** A thrown grenade on its way, and what happens when it lands. */
interface Nade {
  g: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  dur: number;
  fuse: number;
  boom: boolean;
  /** A real one (the vent man's): it goes off like his own do, and it can kill him. */
  real?: boolean;
}

/** A guard at his task, and then his scramble: from the door going in to the gun in his hands. */
interface Tasker {
  rg: RoomGuard;
  gd: Guard;
  special: 'armchair' | 'dive' | null;
  phase: 'idle' | 'startle' | 'rise' | 'go' | 'grab' | 'unsling' | 'duck' | 'fight';
  t: number;
  delay: number;
  path: THREE.Vector3[];
  /** Carry/patrol: which point of his path he's walking to. */
  walk: number;
}

/** A sheet of paper in the air (or on the floor where it came down). */
interface Sheet {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Vector3;
  w: THREE.Vector3;
  life: number;
  down: boolean;
  ph: number;
}

export class Level17Scene extends CombatScene<Level17Data> {
  private hud!: FPSHUD;
  private dialogue!: DialogueBox;
  private uzis!: DualUziViewmodel;
  private doorKick!: DoorKickViewmodel;
  private stage: Stage = 'arrive';
  private t = 0;
  private stageT = 0;
  private beats = new Set<string>();
  private dead = false;
  private checkpoint: number;
  private shake = 0;
  private hemi!: THREE.HemisphereLight;
  private lights!: LightBudget;
  /** Muzzle flashes and blasts in the hallway (never reaching through into the lab). */
  private hallFlash: THREE.PointLight[] = [];
  private hallFlashNext = 0;
  private regionNow: Region | null = null;
  /** The torch on Sanjay's rifle as he comes through the door (made up front, only ever turned up and down). */
  private torch!: THREE.SpotLight;
  private torchGlow!: THREE.Sprite;
  private torchOn = 0;
  private seeing = new Set<string>();

  private guards: Guard[] = [];
  private guardOf = new Map<Enemy, Guard>();
  private crew: Enemy[] = [];
  private runners: Runner[] = [];
  private walkers: Walker[] = [];
  private nades: Nade[] = [];
  /** Hidden for good (gone through a door, off up the stairs). */
  private gone = new Set<Enemy>();
  private sanjay: Enemy | null = null;
  private brawls: { b: Brawl; crew: Enemy; guard: Enemy; t: number }[] = [];
  private gunners: { e: Enemy; crew: boolean; t: number; on: boolean }[] = [];
  /** Each of the hall's crewmen and the guard he's up against: when the guard's down, the crewman's free. */
  private hallPairs: { crew: Enemy; guard: Enemy; freed: boolean }[] = [];
  /** A crewman whose fight's over: a fist in the air, then off back down the hall (seconds into it). */
  private cheers: { e: Enemy; t: number; at: THREE.Vector3 }[] = [];
  /** Deadbull (G), and the alien acid arm (6, with the Uzis on 5) and its globs. */
  private drink!: DrinkViewmodel;
  private acidArm!: AlienBlaster;
  private acidShots!: GlowShots;
  /** The grabber on his left arm (6 too): the tongue, who's on it, what's been thrown off it. */
  private grabArm!: AlienBlaster;
  private tongue!: GrabTongue;
  private holding: Guard | null = null;
  private holdVel = new THREE.Vector3();
  private holdPrev = new THREE.Vector3();
  private slamAt = -9;
  private lmbWas = false;
  private flyers: Flyer[] = [];
  /** The acid: its heat, spent (nothing comes) till it's cooled; the pools; who it's eating. */
  private acidHeat = 0;
  private acidSpent = 0;
  private acidIdle = 0;
  private puddles: Puddle[] = [];
  private melting = new Map<Enemy, number>();
  private greening: { root: THREE.Object3D[]; t: number; mats: { m: THREE.MeshStandardMaterial; c0: THREE.Color; e0: THREE.Color }[] | null }[] = [];
  private drops!: Droplets;
  private hissT = 0;
  /** The scientists the receiver kills as he comes through: when its arc takes each, how long it holds him, its bolts. */
  private shocks: { e: Enemy; from: THREE.Vector3; at: number; dur: number; startled: boolean; done: boolean; bolts: THREE.Line[]; zapT: number }[] = [];
  /**
   * The pressure shotgun, out of his hands as he comes through: it falls to
   * the pad, and the receiver's arc that is killing the scientists finds it
   * too — and it goes up. He never has it again.
   */
  private lostGun: { q: QuadShotgun; vel: THREE.Vector3; spin: THREE.Vector3; bounces: number; from: THREE.Vector3; bolts: THREE.Line[]; zapT: number; gone: boolean } | null = null;
  /** Shot screens' static (one canvas for all of them), and the crack over each. */
  private staticTex: THREE.CanvasTexture | null = null;
  private staticT = 0;
  private broken: Computer[] = [];
  /** Where each piece of the canteen's food is (a near miss still bursts it). */
  private foodAt: THREE.Vector3[][] = [];
  /** When the hallway's fights started (the shoot-out at its ends runs its course after a while). */
  private hallT = 0;
  /** Frames past the warm-up the loading card stays for, each of them drawing his weapons out (see render). */
  readonly warmFrames = 8;
  private warmLeft = 8;
  /** The fight music on, and how long the room's been quiet (it holds a moment before it fades). */
  private fightOn = false;
  private quietT = 0;
  /** The canteen's food when it's shot: orange, or green. */
  private goo!: { orange: BloodDecalSystem; green: BloodDecalSystem };
  /** Steam out of the holes in a boiler, a shot-up monitor smouldering, a blown boiler burning. */
  private leaks: { b: Boiler; at: THREE.Vector3; n: THREE.Vector3 }[] = [];
  private smoulder: { at: THREE.Vector3; t: number }[] = [];
  private fires: { at: THREE.Vector3; t: number; lamp: Lamp | null; base: number }[] = [];
  private static box = new THREE.Box3();
  /** Everyone animated this frame (so nobody's stepped twice, and nobody in the hall is left frozen). */
  private animated = new Set<Enemy>();
  private duel: { crew: Enemy; guard: Enemy; nade: THREE.Group; t: number; leg: number; from: THREE.Vector3; to: THREE.Vector3; done: boolean; on: number; fizz: number } | null = null;
  private pooled = new Set<Enemy>();
  private corpses: Enemy[] = [];
  private thrown: Enemy | null = null;
  private thrownT = -1;
  private woken = new Set<number>();
  private taskers: Tasker[] = [];
  private props = new Map<Enemy, THREE.Object3D>();
  private falling: { o: THREE.Object3D; v: THREE.Vector3; spin: number; floor: number }[] = [];
  /** Each kick's fall, 0..1 (absent: not kicked), and where the boot goes on it. */
  private kickK = new Map<KickDoor, number>();
  private kickAim = new Map<KickDoor, THREE.Vector3>();
  private pendingKick: KickDoor | null = null;
  /** Each room's way in. */
  private roomDoor = new Map<number, KickDoor>();
  /** "regionA|regionB" → the one door between them (no window, no vent): until it's kicked in, neither sees the other. */
  private gates = new Map<string, KickDoor>();
  private arsenal!: Arsenal;
  private nadeVm!: GrenadeThrow;
  private grenades!: Grenades;
  private sheets: Sheet[] = [];
  private sheetNext = 0;
  private paperMesh!: THREE.InstancedMesh;
  private paperGrid = new Map<string, THREE.Vector3[]>();
  private static tmpM = new THREE.Matrix4();
  private static tmpQ = new THREE.Quaternion();
  private static tmpE = new THREE.Euler();
  private static one = new THREE.Vector3(1, 1, 1);
  private static zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private ambT = 3;
  private steamT = 0;
  private sparkT = 2;
  private tvT = 0;
  private feedT = 0;
  private feedK = 0;
  private labDoorK = -1;
  /** Sanjay's kick and what follows it, timed from the kick. */
  private sanjayT = 0;
  /** The dialogue moving itself on (the briefing), and how long the current line's been out. */
  private dlgAuto = false;
  /** Taking the Uzis out of the crate: seconds into it, or −1 (the camera leans in to it). */
  private pickT = -1;
  private pickFrom = { yaw: 0, pitch: 0 };
  /** The sight's red flash for a hit (seconds left), and the HUD's own crosshair. */
  private hitFlash = 0;
  private crosshairEl: HTMLElement | null = null;
  private dlgHold = 0;
  /** A thrower's arm (the grenade duel): seconds into the throw, by who's throwing. */
  private throwT = new Map<Enemy, number>();
  private static tmp = new THREE.Vector3();
  /** Things to do a little later, on the scene's own clock (so a paused or stepped game keeps them in step). */
  private timers: { at: number; fn: () => void }[] = [];
  private later(s: number, fn: () => void): void {
    this.timers.push({ at: this.t + s, fn });
  }

  // The guns
  private ammo: Record<UziSide, number> = { l: UZI_MAG, r: UZI_MAG };
  private cd: Record<UziSide, number> = { l: 0, r: 0 };
  /** Each trigger held last frame (a pull on an empty gun clicks once, not every frame). */
  private held: Record<UziSide, boolean> = { l: false, r: false };
  private heat = 0;
  /** A reload under way: the mags go in when the viewmodel's animation ends. */
  private reloadPending = false;
  private reticle!: HTMLElement;
  /** The alien arms' sight, as in the cave: the acid's heat round it, the grabber's teeth, a lock on a man. */
  private alienRet: AlienReticle | null = null;
  private alienRetT = 0;
  private alienTarget = false;
  private alienOn = false;
  private ring!: HTMLElement;
  private retFlash: Record<UziSide, number> = { l: 0, r: 0 };
  private hasGuns = false;

  // Doors
  private doorK = new Map<Door, number>();
  private doorOpening = new Set<Door>();
  /** Sanjay's called it: the lounge's back door to the roof stairs opens for him, and walking through it ends the level. */
  private exitOpen = false;
  private exitDone = false;
  private promptOn: string | null = null;
  private climbT = -1;
  private climbFrom = new THREE.Vector3();

  // UI
  private ui!: HTMLElement;
  private letterbox!: HTMLElement;
  private objective!: HTMLElement;
  private fadeEl!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);

  constructor(ctx: GameContext, checkpoint = 0) {
    super(ctx);
    this.checkpoint = checkpoint;
    this.enemyAim = 0.5;
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x010203);
    this.scene.fog = new THREE.Fog(0x010203, 9, 40);
    this.level = new Level17Builder().build();
    this.scene.add(this.level.group);
    this.hemi = new THREE.HemisphereLight(0x8090a8, 0x101214, 0.06);
    this.scene.add(this.hemi);
    // The lamps: forty of them in the level, a handful of real lights handed round (every real light is paid for on every pixel)
    this.lights = new LightBudget(this.scene, 8);
    this.lights.adopt(this.level.group, (p) => L17_REGIONS.indexOf(regionAt(p) as Region));
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xffc070, 0, 3, 2);
      l.position.set(0, -80, 0);
      this.scene.add(l);
      this.hallFlash.push(l);
    }
    this.torch = new THREE.SpotLight(0xf4f0ff, 0, 16, 0.32, 0.45, 1.2);
    this.torch.position.set(0, -80, 0);
    this.scene.add(this.torch, this.torch.target);
    {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 30);
      r.addColorStop(0, 'rgba(255,255,255,1)');
      r.addColorStop(0.25, 'rgba(235,240,255,0.6)');
      r.addColorStop(1, 'rgba(200,210,255,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, 64, 64);
      this.torchGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      this.torchGlow.scale.setScalar(0.35);
      this.scene.add(this.torchGlow);
    }
    this.world = this.createPhysicsWorld(this.level.colliders);
    const L = this.level;
    const start = this.startPose();
    this.player = new FPSPlayer(start.pos, start.yaw, input, audio, bus);
    this.ragdollOnDeath(() => null);
    this.scene.add(this.player.camera);
    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene, { lit: true, max: 240 });
    this.goo = { orange: new BloodDecalSystem(this.scene, { lit: true, max: 120, orange: true }), green: new BloodDecalSystem(this.scene, { lit: true, max: 120, alien: true }) };
    this.setupTakedown();
    this.uzis = new DualUziViewmodel(this.player.camera);
    this.scene.add(this.uzis.heat.smoke);
    this.doorKick = new DoorKickViewmodel(this.player.camera);
    this.doorKick.onImpact = () => {
      if (this.pendingKick) this.kickIn(this.pendingKick);
      this.pendingKick = null;
    };
    // His own guns too, and grenades: 1-3 and the wheel, 5 the Uzis, T a grenade
    this.arsenal = new Arsenal(
      {
        player: this.player,
        audio,
        bus,
        world: this.world,
        particles: this.particles,
        castBullet: (o, d) => {
          const end = this.castBullet(o, d, null);
          this.paperHit(end);
          return end;
        },
        addDebris: (m, b) => this.addDebris(m, b),
        dropMagazine: (p) => this.dropMagazine(p)
      },
      // (no shotgun: the pressure shotgun didn't make it through the receiver)
      loadoutFor('hq').filter((g) => g !== 'shotgun'),
      'rifle'
    );
    {
      const a = this.arsenal;
      a.grenades = 4;
      a.equip('rifle', 1);
    }
    // Deadbull, G: a full heal, the guns out of frame while he drinks it
    this.drink = new DrinkViewmodel(this.player.camera);
    this.drink.onEvent = (e, i) => {
      if (e === 'crack') audio.canCrack();
      else if (e === 'gulp') audio.gulp(i);
      else if (e === 'heal') this.player.healFull();
      else if (e === 'crush') audio.canCrush();
      else if (e === 'toss') this.dropCan(this.drink.tossPose());
    };
    // The alien acid arm from the cave, on 6: spits globs that melt whoever they hit
    this.acidArm = new AlienBlaster(this.player.camera, 'r', 'acid');
    this.acidShots = new GlowShots(KIND_GLOW.acid, 0.09, 11, 0.3, 30);
    this.scene.add(this.acidShots.group);
    // And the grabber from the cave on his left: its tongue takes a man and he swings him about
    this.grabArm = new AlienBlaster(this.player.camera, 'l', 'grabber');
    this.tongue = new GrabTongue(this.scene);
    this.drops = new Droplets(500);
    this.scene.add(this.drops.points);
    for (let i = 0; i < 14; i++) {
      const mat = puddleMaterial(Math.random() * 40);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.puddles.push({ mesh, mat, at: new THREE.Vector3(), r: 1, life: 0, max: 1 });
    }
    this.nadeVm = new GrenadeThrow(this.player.camera);
    this.nadeVm.onPin = () => audio.grenadePin();
    this.nadeVm.onRelease = (from) => {
      const v = this.player.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(14).add(V(0, 3.4, 0)).add(this.player.velocity);
      this.grenades.throw(from, v);
      audio.punchSwish();
    };
    this.grenades = new Grenades(this.scene, () => this.level.colliders);
    this.grenades.onExplode = (at) => this.explode(at);
    this.grenades.onBounce = (at) => audio.grenadeBounce(at.distanceTo(this.player.position));
    this.grenades.warm().forEach((o) => this.scene.add(o));
    // Paper in the air: one instanced mesh, a ring of sheets
    {
      const n = 90;
      this.paperMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.21, 0.297), Level17Builder.paperMaterial(), n);
      this.paperMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.paperMesh.frustumCulled = false;
      this.scene.add(this.paperMesh);
      for (let i = 0; i < n; i++) {
        this.sheets.push({ p: V(0, -50, 0), v: V(0, 0, 0), r: V(0, 0, 0), w: V(0, 0, 0), life: 0, down: true, ph: 0 });
        this.paperMesh.setMatrixAt(i, Level17Scene.zero);
      }
      for (const s of L.paperSpots) {
        const k = `${Math.floor(s.x)},${Math.floor(s.z)}`;
        if (!this.paperGrid.has(k)) this.paperGrid.set(k, []);
        this.paperGrid.get(k)!.push(s);
      }
    }

    // The scientists at their stations round the pad: alive when he comes through (the receiver's arcs
    // take them one after another), or long dead where they fell if he's back at a checkpoint
    const boltMat = new THREE.LineBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    L.corpses.forEach((c, i) => {
      const e = new Enemy(c.pos, c.yaw, 20 + i, { name: 'SCIENTIST', civilian: true });
      e.restyleCrew({ cap: false, glasses: i % 2 === 0, shirt: [0x9fb8d4, 0xd8d0b8, 0xa8c8b0][i % 3] });
      e.wearLabCoat();
      this.scene.add(e.root);
      for (const p of e.parts) L.shootables.push(p);
      if (this.checkpoint === 0) {
        e.setCalm();
        e.setHeadLook(V(0, 1.1, 0));
        // The arc comes off whichever of the pad's four posts is nearest him
        let from = V(0, 1.38, 0);
        let best = Infinity;
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
          const cap = V(Math.cos(a) * 1.35, 1.38, Math.sin(a) * 1.35);
          const d = cap.distanceTo(c.pos.clone().setY(1.38));
          if (d < best) {
            best = d;
            from = cap;
          }
        }
        const bolts = [0, 1].map(() => {
          const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
          const l = new THREE.Line(g, boltMat);
          l.frustumCulled = false;
          l.visible = false;
          this.scene.add(l);
          return l;
        });
        this.shocks.push({ e, from, at: 0.55 + i * 0.3, dur: 1.35 + Math.random() * 0.35, startled: false, done: false, bolts, zapT: 0 });
      } else e.die(c.pos.clone().add(V(0, 1.2, 0)), V(Math.cos(c.yaw), -0.3, Math.sin(c.yaw)).normalize(), this.world, i % 2 ? 'head' : 'torso');
      this.corpses.push(e);
    });
    if (this.checkpoint === 0) this.buildLostGun(boltMat);
    if (this.checkpoint !== 0)
      for (let f = 0; f < 120; f++) {
        this.world.step(1 / 60);
        for (const c of this.corpses) c.update(1 / 60);
      }
    // The food's places
    this.foodAt = L.food.map((im) => {
      const m = new THREE.Matrix4();
      return Array.from({ length: im.count }, (_, i) => (im.getMatrixAt(i, m), new THREE.Vector3().setFromMatrixPosition(m)));
    });

    // The lab's tanks, the forklift out in the bay (and its driver)
    HoundRagdoll.round = false;
    HoundRagdoll.clear = null;
    this.setupVats();
    this.setupForklift();

    // The guards behind B-7, each at his task (those in rooms already behind him at this checkpoint aren't there)
    const firstRank = Math.max(1, this.checkpoint);
    const rankOf = (room: number): number => ORDER.indexOf(room) + 1;
    L.guards.forEach((g, i) => {
      if (rankOf(g.room) >= firstRank) this.spawnTasker(g, i);
    });
    // The night shift in the lounge, feet up
    L.lounge.guards.forEach((lg, i) => this.spawnTasker(this.loungeTask(lg), 60 + i, lg.act === 'armchair' ? 'armchair' : lg.act === 'dive' ? 'dive' : undefined));
    // The ways in: where the boot goes on each, which room each is the door of
    for (const kd of L.kicks) {
      this.kickAim.set(kd, kd.kind === 'grille' ? kd.pivot.position.clone() : kd.at.clone().add(V(0, 1.1, 0)));
      if (kd.room >= 0) this.roomDoor.set(kd.room, kd);
      // A door that's the only way between two regions shuts each off from the other until it's in
      // (the grilles are see-through, and the lab has its glass on the hall)
      if (kd.kind !== 'door') continue;
      const a = regionAt(kd.at.clone().addScaledVector(kd.n, 0.6).setY(1));
      const b = regionAt(kd.at.clone().addScaledVector(kd.n, -0.6).setY(1));
      if (!a || !b || a === b || a.name === 'lab' || b.name === 'lab') continue;
      this.gates.set(`${a.name}|${b.name}`, kd);
      this.gates.set(`${b.name}|${a.name}`, kd);
    }
    // The one right behind the offices' door, a hand out for its handle as the boot comes through it
    if (this.checkpoint <= 2) {
      const e = new Enemy(L.thrown.from, Math.PI, 40, { name: 'EC SECURITY' });
      e.slingWeapon(true);
      armWithAK(e);
      e.setCalm();
      e.pose = { handR: V(0.16, 1.06, -0.46), lean: 0.08, curl: 0.8 };
      this.scene.add(e.root);
      for (const p of e.parts) L.shootables.push(p);
      this.thrown = e;
    }

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.show();
    this.hud.setGrenades(this.arsenal.grenades);
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.buildUI();
    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.dead = true;
        this.fightMusic(false, 1.2);
        this.uzis.shown = false;
        this.setObjective('CLICK TO TRY AGAIN');
      })
    );
    this.unsubs.push(
      bus.on<{ lethal: boolean }>(Events.HitMarker, (h) => {
        this.hitFlash = Math.max(this.hitFlash, h?.lethal ? 0.28 : 0.08);
      })
    );
    document.body.dataset.level = '17';
    this.crosshairEl = this.ctx.uiRoot.querySelector('.crosshair');
    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
    input.requestPointerLock();
    document.body.dataset.gun = 'none';

    if (this.checkpoint === 0) this.beginArrival();
    else this.skipTo(this.checkpoint);
  }

  private addGuard(e: Enemy, room: number, hp: number): Guard {
    this.scene.add(e.root);
    for (const p of e.parts) this.level.shootables.push(p);
    const gd: Guard = { e, room, hp, ai: null };
    this.guards.push(gd);
    this.guardOf.set(e, gd);
    return gd;
  }

  /** Where he starts: on the receiver's pad, or at a checkpoint. */
  private startPose(): { pos: THREE.Vector3; yaw: number } {
    const L = this.level;
    switch (this.checkpoint) {
      case 1:
        return { pos: V(7.6, 0, 4.2), yaw: 0 };
      case 2:
        return { pos: V(18, 0, -12.4), yaw: 0 };
      case 3:
        return { pos: V(22.7, 0.78, -24.55), yaw: -Math.PI / 2 };
      case 4:
        return { pos: V(34.8, 0, -4.4), yaw: Math.PI };
      case 5:
        return { pos: V(34.2, 0, 5.4), yaw: Math.PI };
      case 6:
        return { pos: V(26.6, 0, 15.6), yaw: Math.PI / 2 };
      case 7:
        return { pos: V(23.2, 0, 9.6), yaw: 0 };
      default:
        return { pos: L.spawn.pos.clone(), yaw: L.spawn.yaw };
    }
  }

  /** A checkpoint: the guns in his hands, the doors behind him open, the hallway's fights going. */
  private skipTo(cp: number): void {
    const L = this.level;
    this.takeGuns(true);
    L.labDoor.fall(1);
    this.labDoorK = 1;
    // Everything on the way before this checkpoint's door is already kicked in
    const upTo = ENTRY_KICK[Math.min(cp, ENTRY_KICK.length) - 1] ?? 0;
    L.kicks.forEach((kd, i) => {
      if (i < upTo) {
        kd.fall(1);
        this.kickK.set(kd, 1);
      }
    });
    this.stage = cp >= 2 ? 'b7' : 'hall';
    if (cp === 1) this.startHallway(true);
    this.fadeIn(0.8);
    this.setObjective('SEARCH ROOM B-7');
  }

  exit(): void {
    this.fightMusic(false, 0.3);
    for (const u of this.unsubs) u();
    for (const g of this.guards) g.ai?.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.hud.destroy();
    this.dialogue.destroy();
    this.ui.remove();
    this.reticle.remove();
    this.alienRet?.dispose();
    this.lights.dispose();
    hideInventory();
    delete document.body.dataset.gun;
    delete document.body.dataset.level;
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  // --------------------------------------------------------------------- UI

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>`;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objective = el.querySelector('.intro-objective')!;
    const fade = document.createElement('div');
    fade.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:9;transition:opacity 1.2s';
    el.appendChild(fade);
    this.fadeEl = fade;
    // The Uzis' sight: a full ring that opens with the spread, a tick each side that jumps with
    // that gun's shot, a pinprick in the middle
    if (!document.getElementById('uzi-ret-css')) {
      const s = document.createElement('style');
      s.id = 'uzi-ret-css';
      s.textContent = `
        .uzi-ret{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:6;display:none}
        .uzi-ret.on{display:block}
        .uzi-ret i{position:absolute;border-radius:50%;border:2px solid rgba(255,255,255,.92);box-shadow:0 0 2px rgba(0,0,0,.9),inset 0 0 2px rgba(0,0,0,.9);transition:border-color .06s}
        .uzi-ret i.hot{border-color:#ffc878}
        .uzi-ret i.hit{border-color:#ff3131;box-shadow:0 0 6px #ff3131,inset 0 0 3px rgba(255,49,49,.6)}
        body[data-level="17"] .hitmarker{display:none!important}
        body[data-level="17"] .crosshair.hit span{background:#ff3131;box-shadow:0 0 5px #ff3131}
        body[data-level="17"] .crosshair.hit .ch-ring{background:transparent;border-color:#ff3131}
        body[data-gun="uzi"] .crosshair{display:none}`;
      document.head.appendChild(s);
    }
    const r = document.createElement('div');
    r.className = 'uzi-ret';
    r.innerHTML = '<i></i>';
    this.ctx.uiRoot.appendChild(r);
    this.reticle = r;
    this.ring = r.querySelector('i')!;
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    if (text) this.objective.classList.add('show');
  }

  private fadeIn(s: number): void {
    this.fadeEl.style.transition = 'none';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    void this.fadeEl.offsetWidth;
    this.fadeEl.style.transition = `opacity ${s}s`;
    this.fadeEl.style.opacity = '0';
  }

  private setPrompt(text: string | null): void {
    if (text === this.promptOn) return;
    this.promptOn = text;
    this.hud.setPrompt(text);
  }

  // ------------------------------------------------------------- light and sight

  /** A muzzle flash in the hall: the flare on the gun, but none of the shared flash light (it'd light the lab through the wall). */
  private hallMuzzle(e: Enemy): void {
    const fp = Enemy.flashPool;
    Enemy.flashPool = null;
    e.flashMuzzle();
    Enemy.flashPool = fp;
  }

  /** One of the hallway's flash lights at `at`: kept on the hall's far side while he's in the lab, so none of it reaches through. */
  private flashHall(at: THREE.Vector3, intensity = 6, reach = 3.2, color = 0xffc070, here = false): void {
    const l = this.hallFlash[this.hallFlashNext];
    l.color.setHex(color);
    this.hallFlashNext = (this.hallFlashNext + 1) % this.hallFlash.length;
    const inLab = this.regionNow?.name === 'lab' && !here;
    l.position.copy(at);
    if (inLab) {
      l.position.x = Math.max(at.x, 8.7);
      l.distance = Math.min(reach, 2.6);
    } else l.distance = reach;
    l.intensity = intensity;
  }

  /**
   * What's drawn and lit from where the camera is: the regions seen from its
   * region, the lamps in them, the people in them; the sky light for the room.
   */
  private updateSight(dt: number): void {
    const eye = this.player.camera.position;
    const r = regionAt(eye);
    if (r) this.regionNow = r;
    this.seeing.clear();
    const here = this.regionNow?.name ?? '';
    for (const n of this.regionNow?.see ?? L17_REGIONS.map((x) => x.name)) {
      // A room through a door that's still shut can't be seen from here: none of it drawn, lit or animated
      const shut = this.gates.get(`${here}|${n}`);
      if (shut && !this.kickK.has(shut)) continue;
      this.seeing.add(n);
    }
    for (const [name, g] of this.level.regionGroups) g.visible = this.seeing.has(name);
    this.lights.update(dt, eye, (l) => l.tag < 0 || this.seeing.has(L17_REGIONS[l.tag].name));
    for (const l of this.hallFlash) l.intensity *= Math.pow(0.002, dt);
    // The fill: near nothing in the lab (it's lit by its failing lamps and the flashes past the glass)
    const name = this.regionNow?.name ?? 'hall';
    const want = name === 'lab' ? 0.05 : name === 'vent' || name === 'cduct' ? 0.1 : name === 'hall' ? 0.15 : name === 'canteen' ? 0.34 : 0.2;
    this.hemi.intensity += (want - this.hemi.intensity) * Math.min(1, dt * 3);
    // People: only those in regions that can be seen
    const show = (e: Enemy): void => {
      if (this.gone.has(e)) {
        e.root.visible = false;
        return;
      }
      const rr = regionAt(Level17Scene.tmp.copy(e.position).setY(1));
      // (and nobody past the fog: at that range he's a black shape on black)
      e.root.visible = (!rr || this.seeing.has(rr.name)) && Level17Scene.tmp.setY(eye.y).distanceToSquared(eye) < 34 * 34;
      // The dead, once they've come to rest: out of the physics, lying as they fell (a round into
      // one puts it straight back in, and it jolts and slides as before; see Enemy.park)
      if (!e.alive && e.settled) e.park();
    };
    for (const g of this.guards) show(g.e);
    for (const e of this.crew) show(e);
    for (const e of this.corpses) show(e);
    if (this.thrown) show(this.thrown);
    if (this.sanjay) show(this.sanjay);
  }

  // ------------------------------------------------------------- the arrival

  /**
   * Out of the receiver in a white flash, into the dark lab; a breath; then
   * his head turns to the right, to the glass — and down the hallway past it
   * comes the whole floor, his coworkers, out of the south stairs, running,
   * firing up the hall, fists in the air, guns over their heads, a grenade
   * lobbed on ahead. Then it's his.
   */
  private beginArrival(): void {
    const p = this.player;
    p.cinematic = true;
    this.fadeEl.style.transition = 'none';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    void this.fadeEl.offsetWidth;
    this.fadeEl.style.transition = 'opacity 1.6s';
    this.fadeEl.style.opacity = '0';
    this.ctx.audio.revealSting();
    const H = this.level.horde;
    const roles: RunRole[] = ['fire', 'pump', 'overhead', 'fire', 'grenade', 'roar', 'pump', 'fire', 'overhead', 'grenade', 'fire', 'pump'];
    for (let i = 0; i < roles.length; i++) {
      const x = H.x[0] + ((i * 0.618) % 1) * (H.x[1] - H.x[0]);
      const e = new Enemy(V(x, 0, H.from), 0, 60 + i, { name: CREW_NAMES[i % CREW_NAMES.length], civilian: true });
      e.restyleCrew({ cap: i % 3 !== 0, glasses: i % 4 === 1 });
      e.wearCrewKit();
      e.setFurious();
      armWithAK(e);
      this.scene.add(e.root);
      this.crew.push(e);
      this.gone.add(e);
      this.runners.push({ e, at: 0.6 + i * 0.42 + Math.random() * 0.15, x, speed: 5.4 + Math.random() * 1.0, fireT: Math.random() * 0.4, role: roles[i], throwT: 0, gone: false });
    }
  }

  private updateArrival(dt: number): void {
    void dt;
    const p = this.player;
    const T = this.stageT;
    const yawFront = 0;
    const yawRight = -Math.PI / 2 + 0.08;
    const turn = THREE.MathUtils.smoothstep(T, 2.8, 4.0) - THREE.MathUtils.smoothstep(T, 10.0, 11.0);
    p.yaw = yawFront + (yawRight - yawFront) * turn;
    // Down at the pad as the pressure shotgun goes out of his hands, and what happens to it
    const down = THREE.MathUtils.smoothstep(T, 0.2, 0.75) - THREE.MathUtils.smoothstep(T, 2.1, 2.75);
    p.pitch = -0.05 + turn * 0.03 - 0.55 * down;
    if (this.beat('flick', 0.4)) this.ctx.audio.ventRattle(4);
    if (this.beat('shout', 3.0)) this.ctx.audio.enemyShout(8);
    if (T > 11.2) {
      this.stage = 'guns';
      this.stageT = 0;
      p.cinematic = false;
      this.setObjective('TAKE WHAT\'S IN THE CRATE');
    }
  }

  /** The horde, down the hall south to north and on up the north stairs. */
  private updateRunners(dt: number): void {
    const H = this.level.horde;
    const pp = this.player.position;
    const T = this.t;
    for (const r of this.runners) {
      if (r.gone) continue;
      const e = r.e;
      if (this.stageT < r.at && this.stage === 'arrive') continue;
      if (this.gone.has(e) && !r.gone) this.gone.delete(e);
      e.position.z -= r.speed * dt;
      e.position.x = r.x + Math.sin(T * 3 + r.at * 5) * 0.12;
      e.faceToward(V(e.position.x, 0, e.position.z - 10), dt, 10);
      e.setWalk(1);
      e.setRun(true);
      // What he's doing as he runs
      const ph = T * 6 + r.at * 3;
      switch (r.role) {
        case 'pump': {
          // The left fist punching the air, over and over
          const k = 0.5 + 0.5 * Math.sin(ph * 1.1);
          e.pose = { handL: V(-0.2, 1.72 + k * 0.38, -0.12 - k * 0.04), curl: 1 };
          if (Math.sin(ph * 1.1) > 0.97) e.roar = 1;
          break;
        }
        case 'overhead': {
          // The rifle up over his head in both hands, shaken at the ceiling
          const k = Math.sin(ph * 1.3) * 0.06;
          e.pose = { handR: V(0.16, 1.98 + k, -0.06), handL: V(-0.2, 1.98 - k, -0.06), curl: 1 };
          e.roar = Math.max(e.roar, 0.6);
          break;
        }
        case 'grenade': {
          // Pin out, an overhand lob on up the hall when he's past the lab's glass
          if (r.throwT === 0 && e.position.z < 4) r.throwT = 0.001;
          if (r.throwT > 0 && r.throwT < 0.75) {
            r.throwT += dt;
            const k = r.throwT;
            if (k < 0.3) e.pose = { handL: V(-0.2, 1.6 + k * 0.6, 0.12 + k * 0.6), curl: 1 };
            else if (k < 0.45) {
              const f = (k - 0.3) / 0.15;
              e.pose = { handL: V(-0.18, 1.78 + f * 0.25, 0.3 - f * 0.85), curl: 1 - f };
              if (!this.beats.has(`nade${r.at}`)) {
                this.beats.add(`nade${r.at}`);
                this.throwNade(e.position.clone().add(V(-0.2, 1.9, -0.4)), V(7 + Math.random() * 2, 0.1, e.position.z - 14 - Math.random() * 4), 1.1);
                this.ctx.audio.grenadePin();
              }
            } else e.pose = null;
          } else if (r.throwT >= 0.75) e.pose = null;
          break;
        }
        case 'roar':
          e.roar = 0.6 + 0.4 * Math.abs(Math.sin(ph * 0.7));
          break;
        default:
          e.pose = null;
      }
      if (r.role !== 'overhead' && r.role !== 'pump') e.roar = Math.max(0, e.roar - dt * 2);
      // Firing up the hall as they run (the gun-over-the-head ones into the ceiling)
      r.fireT -= dt;
      if ((r.role === 'fire' || r.role === 'roar' || r.role === 'overhead') && r.fireT <= 0 && e.position.z < H.from - 3 && e.position.z > -26) {
        r.fireT = r.role === 'overhead' ? 0.4 + Math.random() * 0.5 : 0.1 + Math.random() * 0.25;
        const m = e.muzzleWorld();
        const end = r.role === 'overhead' ? V(m.x + (Math.random() - 0.5), 3.0, m.z - 1 - Math.random() * 2) : V(e.position.x + (Math.random() - 0.5) * 2.5, 0.6 + Math.random() * 2, -27);
        this.hallMuzzle(e);
        this.flashHall(m, 7);
        this.particles.tracer(m, end, 0xffe0b0);
        this.ctx.audio.enemyGunshot(m.distanceTo(pp));
        if (Math.random() < 0.3) this.particles.concreteChips(end, V(0, r.role === 'overhead' ? -1 : 0, 1), 0x9aa2b0);
      }
      if (Math.random() < dt * 0.7) this.ctx.audio.enemyShout(e.position.distanceTo(pp));
      // Through the north stairs' door, and gone
      if (e.position.z < H.to) {
        r.gone = true;
        this.gone.add(e);
        e.pose = null;
      }
      this.anim(e, dt);
    }
  }

  /** A grenade lobbed from `from` to land at `to`, going off `fuse` seconds after it lands. */
  private throwNade(from: THREE.Vector3, to: THREE.Vector3, fuse: number, real = false): void {
    const g = grenadeModel();
    this.scene.add(g);
    g.position.copy(from);
    this.nades.push({ g, from: from.clone(), to: to.clone(), t: 0, dur: 0.9 + from.distanceTo(to) * 0.03, fuse, boom: false, real });
  }

  private updateNades(dt: number): void {
    const pp = this.player.position;
    for (const n of this.nades) {
      if (n.boom) continue;
      n.t += dt;
      const k = Math.min(1, n.t / n.dur);
      n.g.position.lerpVectors(n.from, n.to, k);
      n.g.position.y += Math.sin(k * Math.PI) * 2.0 * (1 - 0.3 * k);
      n.g.rotation.x += dt * 11;
      if (k >= 1 && !n.g.userData.bounced) {
        n.g.userData.bounced = true;
        this.ctx.audio.grenadeBounce(n.to.distanceTo(pp));
      }
      if (n.t > n.dur + n.fuse) {
        n.boom = true;
        n.g.visible = false;
        if (n.real) {
          this.explode(n.to.clone().setY(0.3));
          continue;
        }
        const at = n.to.clone().setY(0.4);
        this.particles.explosion(at, 2.6);
        this.particles.sparks(at, V(0, 1, 0), 14);
        this.flashHall(at.clone().setY(1.4), 22, 6);
        this.ctx.audio.explosion(at.distanceTo(pp));
        this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - at.distanceTo(pp) / 30, 0, 0.6));
        this.decals.place('pool', V(at.x, 0.01, at.z), V(0, 1, 0), 1.4);
      }
    }
  }

  /** The stairwell doors at the hall's two ends: open while anyone's coming or going through them. */
  private updateStairs(dt: number): void {
    const L = this.level;
    for (const d of [L.stairs.n, L.stairs.s]) {
      let near = false;
      for (const r of this.runners) if (!r.gone && !this.gone.has(r.e) && Math.abs(r.e.position.z - d.at.z) < 3.4) near = true;
      for (const w of this.walkers) if (Math.abs(w.e.position.z - d.at.z) < 3.4 && Math.abs(w.e.position.x - d.at.x) < 2.5) near = true;
      if (this.sanjay && Math.abs(this.sanjay.position.z - d.at.z) < 3.4) near = true;
      const k = this.doorK.get(d) ?? 0;
      const next = THREE.MathUtils.clamp(k + (near ? dt * 3 : -dt * 1.4), 0, 1);
      if (next !== k) {
        if (k === 0 && next > 0) this.ctx.audio.doorOpen();
        this.setDoor(d, next);
      }
    }
  }

  /** Everyone on their way somewhere. */
  private updateWalkers(dt: number): void {
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      const e = w.e;
      if (!e.alive) {
        this.walkers.splice(i, 1);
        continue;
      }
      const to = w.path[0];
      const d = to.clone().sub(e.position).setY(0);
      const len = d.length();
      if (len < 0.15) {
        w.path.shift();
        if (!w.path.length) {
          this.walkers.splice(i, 1);
          e.setWalk(0);
          e.setRun(false);
          w.done();
        }
        continue;
      }
      e.position.addScaledVector(d.normalize(), Math.min(len, w.speed * dt));
      e.faceToward(to, dt, 10);
      e.setWalk(1);
      e.setRun(w.speed > 3);
      this.anim(e, dt);
    }
  }

  // ------------------------------------------------------------- the guns

  /** Out of the crate and into his hands. */
  private takeGuns(instant = false): void {
    this.hasGuns = true;
    this.uzis.shown = true;
    this.arsenal.hasUzis = true;
    this.arsenal.hasBlaster = true;
    this.arsenal.startWithSide('uzis');
    if (instant) this.uzis.raise = 1;
    else {
      this.uzis.pickup();
      this.pickT = 0;
      this.player.cinematic = true;
    }
    document.body.dataset.gun = 'uzi';
    this.reticle.classList.add('on');
    if (!instant) {
      this.ctx.audio.itemGet();
      this.later(0.78, () => this.ctx.audio.slideRack());
      this.later(0.86, () => this.ctx.audio.slideRack());
    } else {
      for (const u of this.level.crate.uzis) u.visible = false;
    }
    this.updateAmmoHud();
  }

  private updateAmmoHud(): void {
    this.hud.setAmmoPair(this.ammo.l, this.ammo.r, UZI_MAG, this.uzis.reloadT >= 0, 'R RELOADS BOTH');
  }

  /** An empty gun's trigger: the click, the sight's tick on that side flashes red, the empty gun shown. */
  private dryClick(s: UziSide): void {
    this.ctx.audio.dryFire();
    this.uzis.dry(s);
    this.cd[s] = Math.max(this.cd[s], 0.2);
  }

  /** LMB the left Uzi, RMB the right, both together both: twenty rounds a second each. */
  private updateGuns(dt: number, canFire: boolean): void {
    const { input } = this.ctx;
    for (const s of ['l', 'r'] as UziSide[]) {
      this.cd[s] -= dt;
      this.retFlash[s] = Math.max(0, this.retFlash[s] - dt * 8);
    }
    // (fresh mags in first, the frame the animation ends, before anything asks for another reload)
    if (this.reloadPending && this.uzis.reloadT < 0) this.finishReload();
    let reloading = this.uzis.reloadT >= 0;
    // R: both guns, always, however much is left in either
    if (canFire && !reloading && input.wasPressed('KeyR') && (this.ammo.l < UZI_MAG || this.ammo.r < UZI_MAG)) {
      this.reload();
      reloading = true;
    }
    const want: Record<UziSide, boolean> = { l: canFire && input.mouseHeld, r: canFire && input.rightHeld };
    this.uzis.triggers.l = want.l;
    this.uzis.triggers.r = want.r;
    // Both dry and a trigger pulled: that's a reload (one dry, the other still shoots on)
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
        // That one's empty: a click on the pull, and nothing
        if (pulled) this.dryClick(s);
        continue;
      }
      firing = true;
      while (this.cd[s] <= 0) {
        if (this.ammo[s] <= 0) {
          // Run dry mid-stream: the bolt slams home on nothing
          this.dryClick(s);
          break;
        }
        this.cd[s] += 1 / UZI_RATE;
        this.fireOne(s);
      }
    }
    if (!firing) for (const s of ['l', 'r'] as UziSide[]) this.cd[s] = Math.max(this.cd[s], 0);
    this.heat = firing ? Math.min(1, this.heat + dt * 1.6) : Math.max(0, this.heat - dt * 3);
    // The sight: the ring out with the spread (and a breath wider each shot), the ticks with each gun's kick
    const R = 17 + this.heat * 14 + Math.max(this.retFlash.l, this.retFlash.r) * 3;
    const st = this.ring.style;
    st.width = st.height = `${R * 2}px`;
    st.left = st.top = `${-R - 2}px`;
    this.ring.classList.toggle('hot', this.retFlash.l > 0.3 || this.retFlash.r > 0.3);
  }

  private fireOne(s: UziSide): void {
    const p = this.player;
    const { audio, bus } = this.ctx;
    this.uzis.fire(s);
    CameraFX.kick('uzi');
    this.retFlash[s] = 1;
    this.ammo[s]--;
    // Spread: tight from still, opening up as the stream goes on and as he moves
    const sp = 0.01 + this.heat * 0.035 + Math.min(1, p.currentSpeed / 6.6) * 0.025;
    const dir = p.camera.getWorldDirection(new THREE.Vector3());
    dir.x += (Math.random() - 0.5) * sp * 2;
    dir.y += (Math.random() - 0.5) * sp * 2;
    dir.z += (Math.random() - 0.5) * sp * 2;
    dir.normalize();
    // (the Uzis' rounds kick up grey dust off what they hit, not chips)
    this.impactDust = true;
    const end = this.castBullet(p.eyePosition(), dir, null);
    this.impactDust = false;
    this.paperHit(end);
    const muzzle = this.uzis.muzzleWorld(s);
    if (this.ammo[s] % 2 === 0) this.particles.tracer(muzzle, end, 0xffd9a0);
    // (through the suppressor: a smaller flare)
    this.flashPool.flash(muzzle, 4);
    audio.uziShot(s === 'l' ? -0.4 : 0.4);
    bus.emit(Events.Sound, { position: p.position.clone(), radius: 30, kind: 'gunshot' });
    // The kick: a little up, a little out to that gun's side
    p.pitch += 0.0022 + Math.random() * 0.0012;
    p.yaw += (s === 'l' ? 1 : -1) * 0.0007 + (Math.random() - 0.5) * 0.0012;
    this.shake = Math.max(this.shake, 0.06);
    this.updateAmmoHud();
  }

  private reload(): void {
    if (this.uzis.reloadT >= 0) return;
    this.uzis.startReload();
    this.reloadPending = true;
    const a = this.ctx.audio;
    // On the viewmodel's beats: the empties out, the fresh pair slammed home, then each knob
    // dragged back on the other gun's sight and let go
    const R = DualUziViewmodel.RELOAD;
    const B = DualUziViewmodel.BEAT;
    this.later(R * B.drop, () => a.magStrike());
    this.later(R * B.slam, () => a.magStrike());
    this.later(R * (B.slam + 0.025), () => a.magStrike());
    this.later(R * (B.hookR + 0.02), () => a.boltBack());
    this.later(R * B.rackR, () => a.boltForward());
    this.later(R * (B.hookL + 0.02), () => a.boltBack());
    this.later(R * B.rackL, () => a.boltForward());
    this.updateAmmoHud();
  }

  private finishReload(): void {
    this.reloadPending = false;
    this.ammo.l = UZI_MAG;
    this.ammo.r = UZI_MAG;
    this.updateAmmoHud();
  }

  // ------------------------------------------------------------- doors and the hatch

  private setDoor(d: Door, k: number): void {
    this.doorK.set(d, k);
    d.open(k);
  }

  private updateDoors(dt: number): void {
    for (const d of this.doorOpening) {
      const k = Math.min(1, (this.doorK.get(d) ?? 0) + dt * 1.6);
      this.setDoor(d, k);
      if (k >= 1) this.doorOpening.delete(d);
    }
    // The kicked-in doors going down
    if (this.labDoorK >= 0 && this.labDoorK < 1) {
      this.labDoorK = Math.min(1, this.labDoorK + dt * 2.4);
      this.level.labDoor.fall(this.labDoorK);
      if (this.labDoorK >= 1) this.doorDown(this.level.labDoor);
    }
    for (const [kd, k0] of this.kickK) {
      if (k0 >= 1) continue;
      const k = Math.min(1, k0 + dt * (kd.kind === 'door' ? (kd.reach > 0.3 ? 1.75 : 2.6) : 2.2));
      this.kickK.set(kd, k);
      kd.fall(k);
      if (kd.kind === 'door' && k > 0.03 && k < 0.85) this.doorHits(kd);
      if (k >= 1) {
        if (kd.kind === 'door') this.doorDown(kd);
        else {
          this.ctx.audio.magStrike();
          this.ctx.audio.ventRattle(kd.at.distanceTo(this.player.position));
        }
      }
    }
  }

  /** A kicked door hitting the floor flat. */
  private doorDown(d: KickDoor): void {
    const pp = this.player.position;
    const at = d.pivot.children[0].getWorldPosition(new THREE.Vector3()).setY(0.05);
    this.ctx.audio.bodyThud(at.distanceTo(pp));
    this.ctx.audio.stairDoorBang();
    this.particles.concreteChips(at, V(0, 1, 0), 0x8a8a84);
    this.particles.concreteChips(at.clone().add(V(0.6, 0, 0)), V(0, 1, 0), 0x8a8a84);
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(0.5 - at.distanceTo(pp) / 20, 0, 0.4));
  }

  /** The fight music in, or out (over `fade` seconds). */
  private fightMusic(on: boolean, fade = 2.2): void {
    if (on === this.fightOn) return;
    this.fightOn = on;
    this.quietT = 0;
    const a = this.ctx.audio;
    if (on) a.startTrackMusic(FIGHT_TRACK, FIGHT_CLIP[0], FIGHT_CLIP[1], FIGHT_LEVEL, 0.12, FIGHT_CLIP[0]);
    else a.stopTrackMusic(fade);
  }

  /** On while any room he's woken still has a guard standing in it; a second and a half of nobody left, and it goes. */
  private updateFightMusic(dt: number): void {
    const fighting = this.player.alive && !this.dead && this.stage !== 'end' && this.guards.some((g) => g.e.alive && this.woken.has(g.room));
    if (fighting) {
      this.quietT = 0;
      this.fightMusic(true);
    } else if (this.fightOn) {
      this.quietT += dt;
      if (this.quietT > 1.5) this.fightMusic(false);
    }
  }

  /** A door flying in: anyone in its way is taken off his feet by it, dead. */
  private doorHits(kd: KickDoor): void {
    const box = Level17Scene.box.setFromObject(kd.pivot.children[0]).expandByScalar(0.25);
    const fly = kd.n.clone().negate();
    const hit = (e: Enemy): void => {
      if (!e.alive) return;
      const chest = e.position.clone().add(V(0, 1.2, 0));
      if (!box.containsPoint(chest) && !box.containsPoint(e.position.clone().add(V(0, 0.6, 0)))) return;
      this.killEnemy(e, chest, fly.clone().setY(0.3).normalize(), true, false, 'torso', 3);
      e.launch(fly.clone().multiplyScalar(7).add(V(0, 2.5, 0)));
      this.ctx.audio.punchImpact(true);
      this.ctx.audio.bodyThud(chest.distanceTo(this.player.position));
      this.particles.bloodSpray(chest, fly, false, 0, 0.995);
    };
    for (const g of this.guards) hit(g.e);
    if (this.thrown) hit(this.thrown);
  }

  // ------------------------------------------------------------- things that break

  /** A round into a monitor, the canteen's food, a boiler: each its own way. */
  protected claimHit(hit: THREE.Intersection, point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3): boolean {
    const o = hit.object;
    // Past a plate (or a tray of it) close enough: it goes, whatever the round actually hit behind it
    if (this.foodNear(point.clone().addScaledVector(dir, -hit.distance), dir, hit.distance)) return true;
    const c = o.userData.computer as Computer | undefined;
    if (c) {
      if (!c.dead) {
        if (c.tv) this.breakTV(c, point);
        else this.blowComputer(c, dir);
      }
      return true;
    }
    if (o.userData.food && hit.instanceId !== undefined) {
      this.burstFood(o as THREE.InstancedMesh, hit.instanceId, point, dir);
      return true;
    }
    const b = o.userData.boiler as Boiler | undefined;
    if (b && !b.blown) this.holeBoiler(b, point, normal);
    if (o.userData.vat) {
      this.breakVat(o.userData.vat as Vat, point, dir);
      return true;
    }
    return false;
  }

  /**
   * The canteen's food along a round's path, generously: a portion within a
   * hand's width of it, a tray of it within a forearm's, bursts (the nearest
   * along the way). The food's own shapes are small; this is what makes
   * shooting at it feel like it works.
   */
  private foodNear(from: THREE.Vector3, dir: THREE.Vector3, len: number): boolean {
    const L = this.level;
    if (!L.food.length) return false;
    const box = L17_REGIONS.find((r) => r.name === 'canteen')!.box;
    const end = from.clone().addScaledVector(dir, len);
    if (!box.containsPoint(end) && !box.containsPoint(from)) return false;
    let best: { im: THREE.InstancedMesh; i: number; t: number; at: THREE.Vector3 } | null = null;
    const near = new THREE.Vector3();
    L.food.forEach((im, k) => {
      const round = im.geometry.type === 'CylinderGeometry';
      const r = round ? 0.2 : 0.36;
      this.foodAt[k].forEach((at, i) => {
        if (at.y < -1) return;
        const t = THREE.MathUtils.clamp(at.clone().sub(from).dot(dir), 0, len);
        near.copy(from).addScaledVector(dir, t);
        if (near.distanceTo(at) > r) return;
        if (!best || t < best.t) best = { im, i, t, at };
      });
    });
    if (!best) return false;
    const b = best as { im: THREE.InstancedMesh; i: number; t: number; at: THREE.Vector3 };
    this.burstFood(b.im, b.i, b.at.clone().add(V(0, 0.04, 0)), dir);
    b.at.y = -10;
    return true;
  }

  /** A screen shot (a camera feed, the telly): it cracks, sparks, and from then on shows only static. */
  private breakTV(c: Computer, point: THREE.Vector3): void {
    c.dead = true;
    for (const m of c.meshes) {
      const i = this.level.shootables.indexOf(m);
      if (i >= 0) this.level.shootables.splice(i, 1);
    }
    const d = point.distanceTo(this.player.position);
    this.particles.electricSparks(point, 14);
    this.particles.glassShards(point, c.at.clone().sub(this.player.camera.position).normalize().negate(), 0);
    this.flashHall(point, 4, 2.2, 0x9ad0ff, true);
    this.ctx.audio.electricCrackle(d);
    this.ctx.audio.glassShatter(d + 8);
    c.screen.material = this.staticMaterial();
    // The crack, over the glass where the round went in
    const crack = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), Level17Scene.crackMat());
    const geo = c.screen.geometry as THREE.PlaneGeometry;
    const w = geo.parameters.width;
    const h = geo.parameters.height;
    crack.scale.set(w, h, 1);
    crack.position.z = 0.003;
    c.screen.add(crack);
    this.broken.push(c);
  }

  private staticMat: THREE.MeshBasicMaterial | null = null;
  private staticMaterial(): THREE.MeshBasicMaterial {
    if (this.staticMat) return this.staticMat;
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 80;
    this.staticTex = new THREE.CanvasTexture(cv);
    this.staticTex.colorSpace = THREE.SRGBColorSpace;
    this.drawStatic();
    this.staticMat = new THREE.MeshBasicMaterial({ map: this.staticTex, toneMapped: false });
    return this.staticMat;
  }

  /** The static: snow, a rolling bar, a flicker. */
  private drawStatic(): void {
    const tex = this.staticTex;
    if (!tex) return;
    const cv = tex.image as HTMLCanvasElement;
    const g = cv.getContext('2d')!;
    const img = g.createImageData(cv.width, cv.height);
    const d = img.data;
    const bar = ((this.t * 40) % (cv.height + 30)) - 15;
    const lift = 0.8 + Math.random() * 0.25;
    for (let y = 0; y < cv.height; y++) {
      const b = Math.abs(y - bar) < 8 ? 1.25 : 1;
      for (let x = 0; x < cv.width; x++) {
        const v = Math.min(255, Math.random() * 235 * b * lift);
        const i = (y * cv.width + x) * 4;
        d[i] = v;
        d[i + 1] = v;
        d[i + 2] = v * 1.04;
        d[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    tex.needsUpdate = true;
  }

  private static crack: THREE.MeshBasicMaterial | null = null;
  private static crackMat(): THREE.MeshBasicMaterial {
    if (Level17Scene.crack) return Level17Scene.crack;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d')!;
    g.strokeStyle = 'rgba(230,240,255,0.85)';
    g.lineCap = 'round';
    const cx = 150;
    const cy = 110;
    for (let k = 0; k < 11; k++) {
      let a = (k / 11) * Math.PI * 2 + Math.random() * 0.4;
      let x = cx;
      let y = cy;
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(x, y);
      for (let j = 0; j < 7; j++) {
        a += (Math.random() - 0.5) * 0.6;
        x += Math.cos(a) * (14 + Math.random() * 22);
        y += Math.sin(a) * (14 + Math.random() * 22);
        g.lineTo(x, y);
        g.lineWidth = Math.max(0.6, g.lineWidth - 0.25);
      }
      g.stroke();
    }
    for (const r of [12, 26, 44]) {
      g.lineWidth = 1.2;
      g.beginPath();
      for (let k = 0; k <= 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        const rr = r * (0.8 + Math.random() * 0.4);
        if (k === 0) g.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        else g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.stroke();
    }
    g.fillStyle = 'rgba(10,10,12,0.9)';
    g.beginPath();
    g.arc(cx, cy, 5, 0, Math.PI * 2);
    g.fill();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    Level17Scene.crack = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false });
    return Level17Scene.crack;
  }

  /**
   * The receiver killing the night's team as he comes through: an arc off
   * the nearest of its posts into each in turn — he goes rigid, shaking,
   * arms flung out, screaming — and when it lets go he drops, smoking.
   */
  private updateShocks(dt: number): void {
    for (const s of this.shocks) {
      if (s.done) continue;
      const k = this.t - s.at;
      const e = s.e;
      if (k < -0.35) continue;
      if (!s.startled) {
        // The pad flaring up: a start, a step back from it
        s.startled = true;
        e.setScared();
        e.flinch(0.7);
      }
      if (k < 0) continue;
      const chest = e.position.clone().add(V(0, 1.25, 0));
      if (k >= s.dur) {
        s.done = true;
        for (const b of s.bolts) b.visible = false;
        e.pose = null;
        e.roar = 0;
        const away = chest.clone().sub(V(0, 1.25, 0)).setY(0).normalize().setY(0.35).normalize();
        e.die(chest, away, this.world, 'torso', 1.3);
        this.particles.electricSparks(chest, 22);
        this.smoulder.push({ at: chest.clone(), t: 5 });
        this.ctx.audio.bodyThud(chest.distanceTo(this.player.position));
        continue;
      }
      // The bolts: jagged, re-struck every frame, one of them flickering out now and then
      for (const [bi, b] of s.bolts.entries()) {
        b.visible = bi === 0 || Math.random() < 0.7;
        const pos = b.geometry.getAttribute('position') as THREE.BufferAttribute;
        const n = pos.count;
        for (let i = 0; i < n; i++) {
          const f = i / (n - 1);
          const q = s.from.clone().lerp(chest, f);
          const amp = Math.sin(f * Math.PI) * (0.16 + bi * 0.08);
          q.x += (Math.random() - 0.5) * amp;
          q.y += (Math.random() - 0.5) * amp;
          q.z += (Math.random() - 0.5) * amp;
          pos.setXYZ(i, q.x, q.y, q.z);
        }
        pos.needsUpdate = true;
      }
      // Him: rigid, shaking, arms out, head back, mouth wide
      const j = (): number => (Math.random() - 0.5) * 0.1;
      e.pose = { handR: V(0.38 + j(), 1.42 + j(), -0.08 + j()), handL: V(-0.38 + j(), 1.42 + j(), -0.08 + j()), curl: Math.random() * 0.4, lean: -0.16 + j(), head: new THREE.Euler(-0.4 + j() * 2, j() * 2, j() * 2) };
      e.roar = 1;
      s.zapT -= dt;
      if (s.zapT <= 0) {
        s.zapT = 0.07 + Math.random() * 0.06;
        this.particles.electricSparks(chest.clone().add(V(j(), j(), j())), 7);
        this.particles.electricSparks(s.from, 4);
        this.flashHall(chest.clone().lerp(s.from, 0.5), 5 + Math.random() * 6, 4, 0x7ac4ff, true);
        if (Math.random() < 0.5) this.ctx.audio.electricCrackle(chest.distanceTo(this.player.position));
      }
      if (k < dt * 1.5) this.ctx.audio.electricCrackle(0);
    }
  }

  /** The pressure shotgun, just below the bottom of the frame where his hands were, about to fall. */
  private buildLostGun(boltMat: THREE.LineBasicMaterial): void {
    const s = this.level.spawn.pos;
    const q = quadShotgunModel();
    q.group.position.set(s.x + 0.14, s.y + 1.08, s.z - 0.38);
    q.group.rotation.set(-0.35, 0.12, 0.25);
    q.setPressure(3);
    this.scene.add(q.group);
    // The arc comes off the front-right post: the one nearest where it ends up
    const a = -Math.PI / 4;
    const from = V(s.x + Math.cos(a) * 1.35, 1.38, s.z + Math.sin(a) * 1.35);
    const bolts = [0, 1].map(() => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
      const l = new THREE.Line(g, boltMat);
      l.frustumCulled = false;
      l.visible = false;
      this.scene.add(l);
      return l;
    });
    this.lostGun = { q, vel: V(0.12, 0.25, -1.45), spin: V(-2.2, 1.1, 3.4), bounces: 0, from, bolts, zapT: 0, gone: false };
  }

  /**
   * Out of his hands as the receiver lets him go: down onto the pad with a
   * clatter and a skid, and then the arc — the same one that's taking the
   * scientists — jumps to it. Its gauge flares, it shakes, and it bursts:
   * sparks, a flash, smoke, the barrels and the stock in pieces across the pad.
   */
  private updateLostGun(dt: number): void {
    const G = this.lostGun;
    if (!G || G.gone) return;
    const T = this.stageT;
    const g = G.q.group;
    const padY = this.level.spawn.pos.y + 0.035;
    if (T < 0.15) return;
    // Falling, and coming to rest on its side
    if (G.bounces < 2) {
      G.vel.y -= 9.8 * dt;
      g.position.addScaledVector(G.vel, dt);
      g.rotation.x += G.spin.x * dt;
      g.rotation.y += G.spin.y * dt;
      g.rotation.z += G.spin.z * dt;
      if (g.position.y <= padY && G.vel.y < 0) {
        g.position.y = padY;
        G.bounces++;
        this.ctx.audio.canClatter(0.5);
        this.ctx.audio.bodyThud(4);
        G.vel.set(G.vel.x * 0.45, G.bounces === 1 ? 0.9 : 0, G.vel.z * 0.45);
        G.spin.multiplyScalar(G.bounces === 1 ? 0.4 : 0);
        if (G.bounces === 2) g.rotation.set(0, 0.35, Math.PI / 2);
      }
    }
    // The arc
    const ZAP = 0.95;
    const BURST = 2.05;
    if (T < ZAP) return;
    const at = g.position.clone().add(V(0, 0.04, 0));
    if (T >= BURST) {
      this.burstLostGun(at);
      return;
    }
    const k = (T - ZAP) / (BURST - ZAP);
    for (const [bi, b] of G.bolts.entries()) {
      b.visible = bi === 0 || Math.random() < 0.7;
      const pos = b.geometry.getAttribute('position') as THREE.BufferAttribute;
      const n = pos.count;
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1);
        const p = G.from.clone().lerp(at, f);
        const amp = Math.sin(f * Math.PI) * (0.14 + bi * 0.08);
        p.x += (Math.random() - 0.5) * amp;
        p.y += (Math.random() - 0.5) * amp;
        p.z += (Math.random() - 0.5) * amp;
        pos.setXYZ(i, p.x, p.y, p.z);
      }
      pos.needsUpdate = true;
    }
    // The gauge overloading: flaring brighter and brighter, the gun shaking on the pad
    G.q.setPressure(3, 0.4 + 0.6 * k * (0.6 + 0.4 * Math.random()));
    const j = 0.006 + 0.01 * k;
    g.position.x += (Math.random() - 0.5) * j;
    g.position.z += (Math.random() - 0.5) * j;
    G.zapT -= dt;
    if (G.zapT <= 0) {
      G.zapT = 0.06 + Math.random() * 0.05;
      this.particles.electricSparks(at, 6 + Math.round(10 * k));
      this.particles.electricSparks(G.from, 3);
      this.flashHall(at.clone().lerp(G.from, 0.4), 5 + Math.random() * 5, 3.5, 0x7ac4ff, true);
      if (Math.random() < 0.6) this.ctx.audio.electricCrackle(1);
    }
  }

  /** It goes up: the canister first, then the rest of it in pieces. */
  private burstLostGun(at: THREE.Vector3): void {
    const G = this.lostGun!;
    G.gone = true;
    G.q.group.visible = false;
    for (const b of G.bolts) b.visible = false;
    this.particles.electricSparks(at, 34);
    this.particles.explosion(at, 0.8);
    this.particles.smokeColumn(at, 0.5, 1);
    this.flashHall(at, 16, 5, 0x9ad8ff, true);
    this.ctx.audio.explosion(9);
    this.smoulder.push({ at: at.clone(), t: 6 });
    // The pieces: four barrels, the receiver, the stock, the pump, and shards of the gauge's jar
    const steel = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.45, metalness: 0.7 });
    const poly = new THREE.MeshStandardMaterial({ color: 0x16181b, roughness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x35e0ff, emissive: 0x35e0ff, emissiveIntensity: 0.6, transparent: true, opacity: 0.7 });
    const parts: [THREE.Material, number, number, number][] = [
      [steel, 0.03, 0.03, 0.32], [steel, 0.03, 0.03, 0.3], [steel, 0.03, 0.03, 0.26], [steel, 0.03, 0.03, 0.22],
      [steel, 0.07, 0.09, 0.16], [poly, 0.05, 0.1, 0.2], [poly, 0.06, 0.05, 0.12],
      [glass, 0.03, 0.02, 0.025], [glass, 0.025, 0.02, 0.02], [glass, 0.02, 0.015, 0.03]
    ];
    for (const [mat, w, h, d] of parts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.copy(at).add(V((Math.random() - 0.5) * 0.15, 0.03, (Math.random() - 0.5) * 0.15));
      m.castShadow = true;
      const body = new CANNON.Body({ mass: 0.4, shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)) });
      body.position.set(m.position.x, m.position.y, m.position.z);
      body.quaternion.setFromEuler(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const out = V(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      body.velocity.set(out.x * (1.5 + Math.random() * 2), 2 + Math.random() * 2.5, out.z * (1.5 + Math.random() * 2));
      body.angularVelocity.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
      this.addDebris(m, body);
    }
    this.scene.remove(G.q.group);
  }

  // ------------------------------------------------------------- the alien arms

  /**
   * The acid arm, right mouse: lobs a glob that bursts into a pool of acid.
   * Whoever it hits, or whoever's stood in the pool, stops dead, goes green,
   * smokes, and melts down where he stands. Spit too fast and it's spent: a
   * couple of seconds of nothing while it steams.
   */
  private updateAcid(dt: number, canFire: boolean): void {
    const p = this.player;
    const input = this.ctx.input;
    this.acidIdle += dt;
    if (this.acidSpent > 0) {
      this.acidSpent -= dt;
      this.acidHeat = Math.max(0, this.acidHeat - dt * 0.4);
      if (this.acidArm.stow < 0.5 && Math.random() < dt * 12) this.particles.smokeColumn(this.acidArm.muzzleWorld(), 0.12, 1);
      if (this.acidSpent <= 0) this.acidHeat = 0.35;
    } else if (this.acidIdle > 0.5) this.acidHeat = Math.max(0, this.acidHeat - dt * 0.3);
    if (canFire && input.rightHeld && this.acidSpent <= 0 && this.acidArm.fire(0.42)) {
      this.acidIdle = 0;
      this.acidHeat += 0.17;
      if (this.acidHeat >= 1) {
        this.acidHeat = 1;
        this.acidSpent = 2.5;
        this.ctx.audio.fireCrackle(0);
      }
      const from = this.acidArm.muzzleWorld();
      const v = p.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(25).add(V(0, 2.2, 0)).add(p.velocity.clone().multiplyScalar(0.5));
      this.acidShots.fire(from, v, 'player', 1.5);
      this.ctx.audio.gooShot();
      this.flashHall(from, 9, 4, ACID, true);
      this.shake = Math.max(this.shake, 0.1);
      this.ctx.bus.emit(Events.Sound, { position: p.position.clone(), radius: 20, kind: 'gunshot' });
    }
    this.acidArm.update(dt, p);
    const seg = new THREE.Vector3();
    this.acidShots.update(dt, this.t, (_s, a, b) => {
      seg.subVectors(b, a);
      const len = seg.length();
      if (len < 1e-5) return false;
      seg.divideScalar(len);
      this.raycaster.set(a, seg);
      this.raycaster.far = len;
      const h = this.raycaster.intersectObjects(this.level.shootables, false)[0];
      if (!h) return b.y < -0.5;
      this.acidHit(h, seg);
      return true;
    });
    this.drops.update(dt, () => 0.02);
  }

  /** A glob landing: whoever it hits melts; whatever it hits is splashed green and smokes; a pool where it comes down. */
  private acidHit(h: THREE.Intersection, dir: THREE.Vector3): void {
    const o = h.object;
    const at = h.point.clone();
    const normal = (h.face?.normal ?? V(0, 1, 0)).clone().transformDirection(o.matrixWorld);
    const d = at.distanceTo(this.player.position);
    const e = o.userData.enemy as Enemy | undefined;
    this.drops.burst(at, normal, 16, 2.6, ACID);
    if (o.userData.glass) this.shatterPane(o.userData.glass, at, dir);
    else if (o.userData.vat) this.breakVat(o.userData.vat, at, dir);
    else if (e) {
      if (e.alive) this.startMelt(e, 0.5);
      else {
        e.hitCorpse(at, dir);
        this.greenUp(e);
      }
    } else if (o.userData.computer) {
      const c = o.userData.computer as Computer;
      if (!c.dead) {
        if (c.tv) this.breakTV(c, at);
        else this.blowComputer(c, dir);
      }
    } else if (o.userData.boiler) {
      const b = o.userData.boiler as Boiler;
      for (let k = 0; k < 3 && !b.blown; k++) this.holeBoiler(b, at, normal);
    } else if (!o.userData.noDecal) {
      this.goo.green.place('blood', at, normal, 0.8 + Math.random() * 0.5, undefined, 1, o);
    }
    this.foodNear(at.clone().addScaledVector(dir, -0.4), dir, 0.8);
    this.smoulder.push({ at: at.clone(), t: 2.5 });
    this.ctx.audio.gooSplat(d * 0.5);
    // The pool, on the floor under where it burst
    const under = this.surfaceBelow(at.clone().add(V(0, 0.1, 0)), 3);
    if (under) this.spawnPuddle(V(at.x, under.point.y, at.z), 1.25, 4.5);
    const room = this.level.rooms.findIndex((r) => r.box.containsPoint(V(at.x, 1, at.z)));
    if (room > 0) this.wakeRoom(room);
  }

  private spawnPuddle(at: THREE.Vector3, r: number, life: number): void {
    const pd = this.puddles.reduce((a, b) => (b.life < a.life ? b : a));
    pd.at.copy(at);
    pd.r = r;
    pd.life = pd.max = life;
    pd.mesh.position.set(at.x, at.y + 0.025, at.z);
    pd.mesh.scale.setScalar(r);
    pd.mesh.visible = true;
  }

  /**
   * The acid has him: stopped where he stands, his gun forgotten, clawing at
   * himself as he goes green and smokes, and down in it in a second and a half.
   */
  private startMelt(e: Enemy, head = 0): void {
    if (!e.alive || this.melting.has(e)) return;
    const g = this.guardOf.get(e);
    if (g) {
      if (this.holding === g) this.dropHeld(false);
      this.flyers = this.flyers.filter((f) => f.g !== g);
      this.calm(g);
      g.ai?.dispose();
      g.ai = null;
    }
    this.melting.set(e, this.t - head);
    e.setScared();
    e.setWalk(0);
    e.setRun(false);
    e.flinch(1);
    this.greenUp(e);
    this.ctx.audio.gooSplat(e.position.distanceTo(this.player.position));
    this.ctx.bus.emit(Events.HitMarker, { lethal: false });
  }

  /** Green creeping over him (his own copies of his materials, coloured a bit more each frame). */
  private greenUp(e: Enemy): void {
    const roots: THREE.Object3D[] = [e.root];
    const model = (e as unknown as { hitman?: { model: THREE.Object3D } }).hitman?.model;
    if (model && model.parent !== e.root) roots.push(model);
    if (this.greening.some((b) => b.root[0] === e.root)) return;
    this.greening.push({ root: roots, t: 0, mats: null });
  }

  private updateMelting(dt: number): void {
    const pp = this.player.position;
    this.hissT -= dt;
    for (const [e, t0] of this.melting) {
      if (!e.alive) {
        this.melting.delete(e);
        continue;
      }
      const k = (this.t - t0) / 1.6;
      const c = e.position.clone().add(V(0, 1.1, 0));
      e.pose = { crouch: Math.min(0.7, k * 0.8), lean: Math.min(0.5, k * 0.5), handR: V(0.1, 1.25 - k * 0.3, -0.15), handL: V(-0.1, 1.2 - k * 0.3, -0.18), curl: 0.9 };
      if (Math.random() < dt * 7) this.particles.smokeColumn(e.position.clone().add(V(0, 0.6 + Math.random() * 0.8, 0)), 0.35, 1);
      if (Math.random() < dt * 6) this.drops.burst(c, V(0, 1, 0), 3, 1.2, ACID);
      if (this.hissT <= 0) {
        this.hissT = 0.45;
        this.ctx.audio.fireCrackle(c.distanceTo(pp));
      }
      this.anim(e, dt);
      if (k >= 1) {
        this.melting.delete(e);
        this.killEnemy(e, c, V(Math.random() - 0.5, -0.6, Math.random() - 0.5).normalize(), true, false, 'torso', 0.25, { wound: false });
        this.goo.green.place('pool', V(e.position.x, 0.01, e.position.z), V(0, 1, 0), 1.1 + Math.random() * 0.4);
        this.ctx.audio.gooSplat(c.distanceTo(pp));
      }
    }
    // The green taking him over
    for (let i = this.greening.length - 1; i >= 0; i--) {
      const b = this.greening[i];
      b.t += dt;
      if (!b.mats) {
        b.mats = [];
        const seen = new Map<THREE.Material, THREE.Material>();
        for (const r of b.root)
          r.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.visible) return;
            const src = m.material as THREE.MeshStandardMaterial;
            if (Array.isArray(src) || !src.isMeshStandardMaterial) return;
            let c = seen.get(src);
            if (!c) {
              c = src.clone();
              seen.set(src, c);
              const mm = c as THREE.MeshStandardMaterial;
              b.mats!.push({ m: mm, c0: mm.color.clone(), e0: mm.emissive.clone() });
            }
            m.material = c;
          });
      }
      const k = THREE.MathUtils.smoothstep(b.t, 0, 1.8);
      for (const m of b.mats) {
        m.m.color.copy(m.c0).lerp(ACID_GREEN, k * 0.85);
        m.m.emissive.copy(m.e0).lerp(ACID_GLOW, k * 0.55);
      }
      const at = b.root[0].getWorldPosition(new THREE.Vector3());
      if (b.t > 1.6 && b.t < 4 && Math.random() < dt * 4) this.particles.smokeColumn(at.clone().add(V(0, 0.3, 0)), 0.3, 1);
      if (b.t > 2.2) this.greening.splice(i, 1);
    }
    // The pools: whoever's stood in one goes the same way; then they dry up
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
      if (Math.random() < dt * 3) this.drops.burst(pd.at.clone().add(V((Math.random() - 0.5) * pd.r, 0.1, (Math.random() - 0.5) * pd.r)), V(0, 1, 0), 2, 0.8, ACID);
      const r = pd.r * 0.85;
      for (const g of this.guards) {
        const e = g.e;
        if (!e.alive || this.melting.has(e) || this.holding === g || this.flyers.some((f) => f.g === g && f.phase === 'fly')) continue;
        const q = e.position;
        if (Math.hypot(q.x - pd.at.x, q.z - pd.at.z) < r + 0.25 && Math.abs(q.y - pd.at.y) < 0.6) this.startMelt(e);
      }
    }
  }

  /** Out of whatever he was doing (sat, at his task): he's in the fight now, off his task's script. */
  private calm(g: Guard): void {
    const s = this.taskers.find((x) => x.gd === g);
    if (s && s.phase !== 'fight') {
      s.phase = 'fight';
      this.dropProp(g.e);
      g.e.setSitting(false, true);
      if (s.rg.gun?.visible) {
        s.rg.gun.visible = false;
        g.e.showWeapon();
      }
    }
    g.e.slingWeapon(false);
    g.e.setHeadLook(null);
    g.e.pose = null;
    this.wakeRoom(g.room);
  }

  /**
   * The grabber, left mouse: the tongue shoots out along his aim; if it
   * takes a man, he has him on the end of it while he holds the button,
   * held out in front of him, swung about with the mouse. Swing him into a
   * wall hard and he bursts against it; into his mates and they go flying;
   * let go and he's thrown. A throw, a drop, a soft knock: he lives, and
   * gets back up. (Only a hard slam while he's held kills him.)
   */
  private updateGrab(dt: number, canFire: boolean): void {
    const T = this.tongue;
    const p = this.player;
    const lmb = this.ctx.input.mouseHeld && canFire;
    T.from.copy(this.grabArm.muzzleWorld());
    if (lmb && !this.lmbWas && T.state === 'idle' && this.grabArm.stow < 0.1) {
      const dir = p.camera.getWorldDirection(new THREE.Vector3());
      this.raycaster.set(p.camera.position, dir);
      this.raycaster.far = 26;
      const aim = this.raycaster.intersectObjects(this.level.shootables, false)[0];
      const at = aim ? aim.point : p.camera.position.clone().addScaledVector(dir, 26);
      T.dir.copy(at).sub(T.from).normalize();
      T.state = 'out';
      T.len = 0;
      this.grabArm.recoil = 1;
      this.ctx.audio.kickWhoosh();
      this.ctx.audio.squelchPop();
    }
    this.lmbWas = lmb;
    if (T.state === 'out') {
      const before = T.len;
      T.len += 46 * dt;
      T.tip.copy(T.from).addScaledVector(T.dir, T.len);
      this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.6);
      this.raycaster.set(T.from.clone().addScaledVector(T.dir, before), T.dir);
      this.raycaster.far = T.len - before;
      const h = this.raycaster.intersectObjects(this.level.shootables, false)[0];
      const e = h?.object.userData.enemy as Enemy | undefined;
      const g = e ? this.guardOf.get(e) : undefined;
      if (h && g && e!.alive && !this.melting.has(e!)) this.takeHold(g);
      else if (h && h.object.userData.glass) this.shatterPane(h.object.userData.glass, h.point, T.dir);
      else if (h) {
        if (e && !e.alive) e.hitCorpse(h.point, T.dir.clone().negate());
        T.tip.copy(h.point);
        T.state = 'back';
        this.drops.burst(h.point, T.dir.clone().negate(), 6, 1.5, 0xc04a8a);
      } else if (T.len > 26 || !lmb) T.state = 'back';
    }
    if (T.state === 'hold' && this.holding) {
      const g = this.holding;
      const e = g.e;
      if (!e.alive || !lmb) this.dropHeld(lmb);
      else {
        // Out in front of him where he looks, swung round as he turns; never through a wall
        const dir = p.camera.getWorldDirection(new THREE.Vector3());
        const want = p.camera.position.clone().addScaledVector(dir, HOLD_OUT);
        want.y = THREE.MathUtils.clamp(want.y, 0.75, 1.95);
        const c = e.position.clone().add(V(0, CHEST, 0));
        this.holdPrev.copy(c);
        const vIn = this.holdVel.clone();
        const next = c.clone().lerp(want, Math.min(1, dt * 12));
        const mv = next.clone().sub(c);
        const L = mv.length();
        let hit: THREE.Intersection | null = null;
        if (L > 1e-4) {
          const d = mv.clone().divideScalar(L);
          hit = this.wallAlong(c, d, L + HELD_R);
          if (hit) {
            next.copy(hit.point).addScaledVector(d, -HELD_R);
            if (next.clone().sub(c).dot(d) < 0) next.copy(c);
          }
        }
        e.position.copy(next).y -= CHEST;
        this.holdVel.subVectors(next, this.holdPrev).divideScalar(Math.max(dt, 1e-4));
        e.root.rotation.set(Math.sin(this.t * 7) * 0.12 - THREE.MathUtils.clamp(this.holdVel.y * 0.03, -0.4, 0.4), p.yaw + Math.PI, Math.sin(this.t * 5.3) * 0.1, 'YXZ');
        if (hit) this.slamHeld(g, hit, vIn, mv.normalize());
        if (this.holding === g) {
          T.tip.copy(next);
          T.len = T.tip.distanceTo(T.from);
          this.grabArm.tremor = 0.6;
          this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.4);
          // Swung into the others: they're knocked flat, dead
          const sp = this.holdVel.length();
          if (sp > 3.5)
            for (const o of this.guards) {
              if (o === g || !o.e.alive || this.melting.has(o.e)) continue;
              const oc = o.e.position.clone().add(V(0, 1.1, 0));
              if (oc.distanceTo(next) > 1.15) continue;
              const d = this.holdVel.clone().setY(0.25).normalize();
              this.killEnemy(o.e, oc, d, true, false, 'torso', 1.6 + sp * 0.08);
              this.spatter(oc, d, true);
              this.ctx.audio.bodyThud(0);
              this.ctx.audio.punchImpact(true);
              e.flinch(1);
              this.shake = Math.max(this.shake, 0.35);
            }
          this.anim(e, dt);
        }
      }
    } else this.grabArm.tremor = 0;
    if (T.state !== 'hold' && this.holding) this.dropHeld(false);
    this.grabArm.update(dt, p);
    T.update(dt);
  }

  /** The first wall, floor or fitting along a line (no people, nothing that's glass: that shatters). */
  private wallAlong(from: THREE.Vector3, d: THREE.Vector3, len: number): THREE.Intersection | null {
    this.raycaster.set(from, d);
    this.raycaster.far = len;
    for (const h of this.raycaster.intersectObjects(this.level.shootables, false)) {
      const o = h.object;
      if (o.userData.enemy) continue;
      if (o.userData.glass) {
        if (!o.userData.glass.broken) this.shatterPane(o.userData.glass, h.point, d);
        continue;
      }
      if (o.userData.vat) {
        this.breakVat(o.userData.vat, h.point, d);
        continue;
      }
      if (o.userData.food) continue;
      return h;
    }
    return null;
  }

  private takeHold(g: Guard): void {
    const e = g.e;
    const T = this.tongue;
    this.calm(g);
    g.ai?.dispose();
    g.ai = null;
    this.flyers = this.flyers.filter((f) => f.g !== g);
    this.holding = g;
    T.state = 'hold';
    e.setScared();
    e.setWalk(1);
    e.setRun(true);
    e.flinch(1);
    this.holdPrev.copy(e.position).y += CHEST;
    this.holdVel.set(0, 0, 0);
    if (!this.beats.has('slamHint')) {
      this.beats.add('slamHint');
      this.setPrompt('SWING HIM INTO A WALL — HARD — TO FINISH HIM');
      this.later(4.5, () => this.setPrompt(null));
    }
    this.ctx.audio.squelchPop();
    this.ctx.audio.enemyScream(T.len);
    this.shake = Math.max(this.shake, 0.3);
  }

  /** Let go of the man on the end: thrown with the swing (or just dropped), alive. */
  private dropHeld(_stillHeld: boolean): void {
    const g = this.holding;
    this.holding = null;
    this.tongue.state = 'back';
    this.grabArm.tremor = 0;
    if (!g || !g.e.alive) return;
    const e = g.e;
    const v = this.holdVel.clone().multiplyScalar(1.15).add(V(0, 2.5, 0));
    if (v.length() > 20) v.setLength(20);
    const at = e.position.clone().add(V(0, CHEST - 0.25, 0));
    this.flyers.push({ g, phase: 'fly', t: 0, at, v, tilt: e.root.rotation.x, spin: -2 - Math.random() * 3 - v.length() * 0.25, floor: 0, yaw: e.root.rotation.y });
    if (v.length() > 6) this.ctx.audio.kickWhoosh();
  }

  /**
   * The man on the grabber's just been swung into a wall at `vIn`. Hard
   * enough and he bursts against it, dead, blood up the wall; less hard and
   * he's hurt, a smear where he hit; gently, nothing.
   */
  private slamHeld(g: Guard, hit: THREE.Intersection, vIn: THREE.Vector3, d: THREE.Vector3): void {
    const n = (hit.face?.normal ?? V(0, 0, 1)).clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(d) > 0) n.negate();
    const speed = Math.max(-vIn.dot(n), vIn.dot(d) * 0.8);
    if (speed < SLAM_HURT || this.t - this.slamAt < 0.3) return;
    this.slamAt = this.t;
    const kill = speed >= SLAM_KILL;
    const at = hit.point.clone();
    const e = g.e;
    this.wallSplat(at, n, vIn.lengthSq() > 1e-4 ? vIn.clone().normalize() : d, kill, hit.object);
    this.ctx.audio.bodyThud(0);
    this.ctx.audio.punchImpact(kill);
    if (kill) {
      this.holding = null;
      this.tongue.state = 'back';
      this.holdVel.set(0, 0, 0);
      this.shake = Math.max(this.shake, 0.6);
      this.ctx.audio.kickImpact();
      const away = n.clone().setY(Math.max(0.1, n.y)).normalize();
      this.killEnemy(e, at.clone().addScaledVector(n, 0.3), away, true, false, 'torso', 1.2 + speed * 0.06);
      this.particles.bloodSpray(at.clone().addScaledVector(n, 0.2), n, true, 0.02, 0.995);
    } else {
      this.shake = Math.max(this.shake, 0.25);
      e.flinch(1);
      g.hp = Math.max(1, g.hp - 1);
      this.particles.bloodSpray(at.clone().addScaledVector(n, 0.2), n, false, 0.02, 0.995);
      if (Math.random() < 0.6) this.ctx.audio.enemyScream(0);
    }
  }

  /** Blood across the wall where he hit it: a burst, stretched the way he was going, flecks round it; a pool under if it was hard. */
  private wallSplat(at: THREE.Vector3, n: THREE.Vector3, d: THREE.Vector3, big: boolean, obj?: THREE.Object3D): void {
    const tang = d.clone().addScaledVector(n, -d.dot(n));
    if (!obj?.userData.noDecal) this.decals.place('blood', at, n, big ? 1.2 + Math.random() * 0.5 : 0.55 + Math.random() * 0.3, tang.lengthSq() > 0.01 ? tang : undefined, big ? 1.7 : 1.3, obj);
    const u = new THREE.Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).normalize();
    const w = new THREE.Vector3().crossVectors(n, u);
    const k = big ? 5 : 2;
    for (let i = 0; i < k; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = (0.3 + Math.random()) * (big ? 1.2 : 0.6);
      const q = at.clone().addScaledVector(u, Math.cos(a) * r).addScaledVector(w, Math.sin(a) * r).addScaledVector(n, 0.5);
      const h = this.wallAlong(q, n.clone().negate(), 1.0);
      if (h && !h.object.userData.noDecal) this.decals.place('blood', h.point, n, 0.15 + Math.random() * (big ? 0.5 : 0.25), undefined, 1, h.object);
    }
    if (big) {
      const under = this.surfaceBelow(at.clone().addScaledVector(n, 0.4), 3);
      if (under && !under.object.userData.noDecal) this.decals.place('pool', under.point, under.normal, 0.9 + Math.random() * 0.5);
    }
  }

  /**
   * Men off the grabber: flying (whatever they hit on the way they hit
   * hard, but it doesn't kill them; they bowl over whoever they fly into),
   * flat on their backs a moment, then up and back at him.
   */
  private updateFlyers(dt: number): void {
    const pp = this.player.position;
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      const g = f.g;
      const e = g.e;
      if (!e.alive) {
        this.flyers.splice(i, 1);
        continue;
      }
      f.t += dt;
      if (f.phase === 'fly') {
        f.v.y -= 19 * dt;
        const step = f.v.clone().multiplyScalar(dt);
        const L = step.length();
        if (L > 1e-5) {
          const d = step.clone().divideScalar(L);
          const h = this.wallAlong(f.at, d, L + 0.35);
          const n = h ? (h.face?.normal ?? V(0, 1, 0)).clone().transformDirection(h.object.matrixWorld) : null;
          if (h && n && Math.abs(n.y) < 0.6) {
            // Into a wall: he hits it hard, blood where he did, and drops
            if (n.dot(d) > 0) n.negate();
            const sp = f.v.length();
            if (sp > 5) {
              this.wallSplat(h.point, n, d, false, h.object);
              this.ctx.audio.bodyThud(h.point.distanceTo(pp));
              g.hp = Math.max(1, g.hp - 1);
              e.flinch(1);
            }
            f.at.copy(h.point).addScaledVector(n, 0.36);
            const into = f.v.dot(n);
            f.v.addScaledVector(n, -into * 1.25).multiplyScalar(0.3);
            f.spin *= 0.5;
          } else if (h && n) {
            // The ceiling (back down off it), or the floor, or a table top (down on it)
            if (n.dot(d) > 0) n.negate();
            f.at.copy(h.point).addScaledVector(n, 0.32);
            if (n.y < 0) {
              f.v.y = -Math.abs(f.v.y) * 0.3;
              this.ctx.audio.bodyThud(h.point.distanceTo(pp));
            } else f.v.y = Math.min(f.v.y, 0);
            f.v.x *= 0.6;
            f.v.z *= 0.6;
          } else f.at.add(step);
        }
        // Into the others on the way: they go down with him
        if (f.v.length() > 5)
          for (const o of this.guards) {
            if (o === g || !o.e.alive || this.melting.has(o.e)) continue;
            const oc = o.e.position.clone().add(V(0, 1.0, 0));
            if (oc.distanceTo(f.at) > 1.0) continue;
            const d = f.v.clone().setY(0.2).normalize();
            this.killEnemy(o.e, oc, d, true, false, 'torso', 1.5);
            this.spatter(oc, d, false);
            this.ctx.audio.bodyThud(oc.distanceTo(pp));
            f.v.multiplyScalar(0.6);
          }
        f.tilt += f.spin * dt;
        const floor = this.surfaceBelow(f.at, 4);
        f.floor = floor ? Math.min(floor.point.y, f.at.y) : 0;
        if (f.v.y < 0 && f.at.y - f.floor < 0.3) {
          f.phase = 'down';
          f.t = 0;
          f.at.y = f.floor + 0.18;
          e.setWalk(0);
          e.setRun(false);
          this.ctx.audio.bodyThud(f.at.distanceTo(pp));
          this.particles.dust(f.at.clone(), 0.6, 0.6);
          if (f.v.length() > 9) this.decals.place('blood', V(f.at.x, f.floor + 0.01, f.at.z), V(0, 1, 0), 0.7, f.v.clone(), 1.6);
        }
        if (f.t > 4) f.phase = 'down';
      } else if (f.phase === 'down') {
        // On his back: settled flat, a groan, then up
        f.tilt += (-Math.PI / 2 - f.tilt) * Math.min(1, dt * 10);
        if (f.t > 1.5) {
          f.phase = 'up';
          f.t = 0;
          e.setScared();
        }
      } else {
        const k = Math.min(1, f.t / 0.7);
        f.tilt = -Math.PI / 2 * (1 - k * k * (3 - 2 * k));
        if (k >= 1) {
          e.root.rotation.set(0, f.yaw, 0, 'XYZ');
          e.position.set(f.at.x, f.floor, f.at.z);
          e.pose = null;
          this.hunt(g);
          this.flyers.splice(i, 1);
          continue;
        }
      }
      // His middle at f.at, tipped back about his feet by f.tilt
      e.root.rotation.set(f.tilt, f.yaw, 0, 'YXZ');
      const mid = V(0, f.phase === 'fly' ? 0.9 : 0.15 + 0.75 * Math.cos(f.tilt), 0).applyEuler(e.root.rotation);
      if (f.phase === 'fly') e.position.copy(f.at).sub(mid);
      else {
        // Lying, or getting up: his feet on the floor where he came down
        const flat = V(0, 0.9, 0).applyEuler(e.root.rotation);
        e.position.set(f.at.x - flat.x, f.floor + Math.max(0, 0.12 * Math.sin(-f.tilt)), f.at.z - flat.z);
      }
      void mid;
      this.anim(e, dt);
    }
  }

  // ------------------------------------------------------------- the lab's tanks

  /** The specimens floating in the lab's tanks: hung in the fluid, turning slowly, bubbles going up past them. */
  private setupVats(): void {
    for (const v of this.level.vats) {
      const holder = new THREE.Group();
      const mid = (v.base + v.top) / 2;
      holder.position.set(v.at.x, mid, v.at.z);
      this.scene.add(holder);
      let hound: Hound | null = null;
      const spiders: Spiderling[] = [];
      if (v.kind === 'hound') {
        // Hung head-up in the fluid, legs trailing, mouth slack
        hound = new Hound();
        const s = 0.72;
        hound.group.scale.setScalar(s);
        hound.ragdollRest();
        const tilt = new THREE.Group();
        tilt.rotation.set(-1.3, 0.4, 0.15);
        holder.add(tilt);
        tilt.add(hound.group);
        hound.group.position.set(0, -0.72 * s, 0.05);
      } else {
        // A brood of them, curled up, at all heights
        for (let i = 0; i < 5; i++) {
          const sp = new Spiderling();
          sp.animate(0.2, 0);
          for (const l of sp.legs) l.knee.rotation.x = 1.5;
          const a = (i / 5) * Math.PI * 2 + 0.4;
          sp.group.position.set(Math.cos(a) * 0.38, -0.55 + i * 0.27, Math.sin(a) * 0.38);
          sp.group.rotation.set(Math.random() * 1.2 - 0.6, Math.random() * 6, Math.random() * 1.2 - 0.6);
          holder.add(sp.group);
          spiders.push(sp);
        }
      }
      // Bubbles: one instanced mesh of little spheres
      const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(v.color).lerp(new THREE.Color(0xffffff), 0.6), transparent: true, opacity: 0.55, depthWrite: false }), 26);
      bubbles.frustumCulled = false;
      bubbles.renderOrder = 1;
      this.scene.add(bubbles);
      const bub = Array.from({ length: 26 }, () => ({ x: (Math.random() - 0.5) * v.r, z: (Math.random() - 0.5) * v.r, y: v.base + Math.random() * (v.top - v.base), s: 0.012 + Math.random() * 0.025, sp: 0.25 + Math.random() * 0.4, ph: Math.random() * 6 }));
      // Its static body in the physics (the specimens come out against what's left of it: the plinth)
      const c = v.collider.box.getCenter(new THREE.Vector3());
      const body = this.world.bodies.find((b) => b.type === CANNON.Body.STATIC && Math.abs(b.position.x - c.x) < 1e-3 && Math.abs(b.position.y - c.y) < 1e-3 && Math.abs(b.position.z - c.z) < 1e-3) ?? null;
      this.vatLife.push({ v, holder, hound, spiders, bubbles, bub, drain: 0, rags: [], flood: null, body, sparkT: 2 });
    }
  }

  private vatLife: {
    v: Vat;
    holder: THREE.Group;
    hound: Hound | null;
    spiders: Spiderling[];
    bubbles: THREE.InstancedMesh;
    bub: { x: number; z: number; y: number; s: number; sp: number; ph: number }[];
    /** 0 full .. 1 drained (once it's broken). */
    drain: number;
    rags: (HoundRagdoll | SpiderlingRagdoll)[];
    flood: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; t: number } | null;
    body: CANNON.Body | null;
    sparkT: number;
  }[] = [];

  private updateVats(dt: number): void {
    const seen = this.seeing.has('off');
    const m = Level17Scene.tmpM;
    const q = Level17Scene.tmpQ;
    const one = Level17Scene.one;
    const pos = new THREE.Vector3();
    for (const L of this.vatLife) {
      const v = L.v;
      L.holder.visible = seen;
      L.bubbles.visible = seen && L.drain < 0.95;
      if (!v.broken) {
        if (!seen) continue;
        L.holder.position.y = (v.base + v.top) / 2 + Math.sin(this.t * 0.6 + v.at.x) * 0.05;
        L.holder.rotation.y += dt * 0.12;
      } else {
        // Draining out of it: the level going down, the lamp in it dying
        L.drain = Math.min(1, L.drain + dt / 1.3);
        const full = v.top - v.base - 0.14;
        v.liquid.scale.y = Math.max(0.001, full * (1 - L.drain) * (1 - L.drain));
        v.liquid.visible = L.drain < 1;
        v.lamp.intensity = 2.4 * (1 - L.drain * 0.96) * (L.drain < 1 && Math.random() < 0.1 ? 0.3 : 1);
        for (let i = L.rags.length - 1; i >= 0; i--) {
          L.rags[i].update(dt);
          if (L.rags[i].done) L.rags.splice(i, 1);
        }
        if (L.flood) {
          // The flood across the floor: out fast, lying there a long while, then soaking away
          const f = L.flood;
          f.t += dt;
          const k = 1 - Math.pow(1 - Math.min(1, f.t / 1.6), 3);
          f.mesh.scale.setScalar(0.6 + 2.8 * k);
          f.mat.uniforms.uT.value = this.t * 0.4;
          f.mat.uniforms.uFade.value = Math.min(1, f.t * 3) * Math.max(0, Math.min(1, (40 - f.t) / 8)) * 0.85;
          if (f.t > 40) {
            f.mesh.removeFromParent();
            L.flood = null;
          }
        }
        // The wiring in its cap shorting now and then
        L.sparkT -= dt;
        if (seen && L.sparkT <= 0 && L.drain < 1.5) {
          L.sparkT = 1.5 + Math.random() * 4;
          const at = V(v.at.x + (Math.random() - 0.5) * v.r, v.top - 0.05, v.at.z + (Math.random() - 0.5) * v.r);
          this.particles.electricSparks(at, 8);
          this.flashHall(at, 3, 2.5, 0x9ad0ff);
        }
      }
      if (!L.bubbles.visible) continue;
      const lvl = v.liquid.position.y + v.liquid.scale.y;
      for (let i = 0; i < L.bub.length; i++) {
        const b = L.bub[i];
        b.y += b.sp * dt;
        if (b.y > lvl - 0.03) b.y = v.base + 0.05;
        pos.set(v.at.x + b.x + Math.sin(this.t * 3 + b.ph) * 0.03, b.y, v.at.z + b.z + Math.cos(this.t * 2.6 + b.ph) * 0.03);
        one.setScalar(b.s);
        m.compose(pos, q.identity(), one);
        L.bubbles.setMatrixAt(i, m);
      }
      L.bubbles.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * A tank shot: its glass bursts, the fluid floods out across the floor in
   * a wave, and what was floating in it comes out with it, limp, thrown out
   * onto the tiles.
   */
  private breakVat(v: Vat, at: THREE.Vector3, dir: THREE.Vector3): void {
    if (v.broken) return;
    v.broken = true;
    const L = this.vatLife.find((x) => x.v === v);
    const pp = this.player.position;
    const d = at.distanceTo(pp);
    v.glass.visible = false;
    for (const o of [v.glass, v.liquid]) {
      const i = this.level.shootables.indexOf(o);
      if (i >= 0) this.level.shootables.splice(i, 1);
    }
    // What stands of it now: the plinth
    v.collider.box.max.y = v.base;
    if (L?.body) {
      this.world.removeBody(L.body);
      const sz = v.collider.box.getSize(new THREE.Vector3());
      const c = v.collider.box.getCenter(new THREE.Vector3());
      this.world.addBody(new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3(sz.x / 2, sz.y / 2, sz.z / 2)), position: new CANNON.Vec3(c.x, c.y, c.z) }));
      L.body = null;
    }
    // The glass: shards out all round, most of them the way the round went
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const p = V(v.at.x + Math.cos(a) * v.r, v.base + 0.3 + Math.random() * 1.4, v.at.z + Math.sin(a) * v.r);
      this.particles.glassShards(p, V(Math.cos(a), 0.2, Math.sin(a)).add(dir.clone().multiplyScalar(0.6)).normalize(), 0);
    }
    this.particles.glassShards(at, dir, 0);
    this.ctx.audio.glassShatter(d);
    this.ctx.audio.gooSplat(d * 0.3);
    this.ctx.audio.kickImpact();
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - d / 15, 0, 0.45));
    // The fluid: a wave of it out over the floor, spray off it, the flood left lying
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      this.drops.burst(V(v.at.x + Math.cos(a) * v.r * 0.9, v.base + 0.4 + Math.random() * 0.8, v.at.z + Math.sin(a) * v.r * 0.9), V(Math.cos(a), 0.15, Math.sin(a)), 18, 4.5, v.color);
    }
    this.drops.burst(at, dir, 40, 6, v.color);
    if (L) {
      const mat = puddleMaterial(Math.random() * 40, new THREE.Color(v.color).multiplyScalar(0.55).getHex());
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(v.at.x, 0.022, v.at.z);
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      L.flood = { mesh, mat, t: 0 };
      const goo = v.kind === 'hound' ? this.goo.green : this.goo.orange;
      for (let k = 0; k < 5; k++) {
        const a = Math.random() * Math.PI * 2;
        const r = 0.8 + Math.random() * 1.8;
        goo.place('pool', V(v.at.x + Math.cos(a) * r, 0.01, v.at.z + Math.sin(a) * r), V(0, 1, 0), 0.6 + Math.random() * 0.6);
      }
      // Out with the wave: what was in it, limp, onto the floor (ragdolls from here on)
      const out = dir.clone().negate().setY(0);
      if (out.lengthSq() < 1e-4) out.set(0, 0, 1);
      out.normalize();
      L.holder.updateMatrixWorld(true);
      if (L.hound) {
        this.scene.attach(L.hound.group);
        const rd = new HoundRagdoll(this.world, L.hound, out.clone().multiplyScalar(3.2).add(V(0, 1.2, 0)), 5);
        L.rags.push(rd);
      }
      for (const s of L.spiders) {
        this.scene.attach(s.group);
        const a = Math.random() * Math.PI * 2;
        const vv = out.clone().multiplyScalar(2.2).add(V(Math.cos(a) * 1.8, 1 + Math.random() * 1.5, Math.sin(a) * 1.8));
        L.rags.push(new SpiderlingRagdoll(this.world, s, vv));
      }
      L.holder.removeFromParent();
      this.scene.add(L.holder);
      L.holder.clear();
    }
    this.particles.electricSparks(V(v.at.x, v.top, v.at.z), 14);
    this.flashHall(V(v.at.x, 1.2, v.at.z), 8, 4, v.color, true);
    this.wakeRoom(2);
  }

  // ------------------------------------------------------------- the canteen's tables, blown apart

  /** A table caught in a blast: all of it out of the level, its top in halves and its legs and stools flung about, the food on it gone. */
  private wreckTable(tb: Table, from: THREE.Vector3): void {
    if (tb.gone) return;
    tb.gone = true;
    const L = this.level;
    for (const t of L.tagged.get(tb.tag) ?? []) {
      if (t.count < 0) {
        t.mesh.visible = false;
        const i = L.shootables.indexOf(t.mesh);
        if (i >= 0) L.shootables.splice(i, 1);
        continue;
      }
      const p = t.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = t.start; i < t.start + t.count; i++) p.setXYZ(i, 0, -60, 0);
      p.needsUpdate = true;
    }
    for (const c of tb.colliders) {
      c.disabled = true;
      const cc = c.box.getCenter(new THREE.Vector3());
      const b = this.world.bodies.find((x) => x.type === CANNON.Body.STATIC && x.position.distanceTo(new CANNON.Vec3(cc.x, cc.y, cc.z)) < 1e-3);
      if (b) this.world.removeBody(b);
    }
    // Anyone dead on it or against it: back into the physics, to fall
    for (const g of this.guards) {
      const d = g.e;
      if (d.alive) continue;
      const b = d.corpseBase();
      if (Math.abs(b.x - tb.at.x) > 2 || Math.abs(b.z - tb.at.z) > 1.4) continue;
      d.hitCorpse(b.add(V(0, 0.3, 0)), V(0, 1, 0));
    }
    // The food on it
    L.food.forEach((im, k) =>
      this.foodAt[k].forEach((p, i) => {
        if (p.y > -1 && Math.abs(p.x - tb.at.x) < 1.3 && Math.abs(p.z - tb.at.z) < 0.6) this.burstFood(im, i, p.clone(), p.clone().sub(from).setY(0.3).normalize());
      })
    );
    // The pieces
    const top = Level17Scene.wreck ?? (Level17Scene.wreck = new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.9 }));
    void top;
    const topMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.55 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x33373c, roughness: 0.5, metalness: 0.7 });
    const seat = new THREE.MeshStandardMaterial({ color: 0xb83a2a, roughness: 0.5 });
    const fling = (mesh: THREE.Mesh, half: CANNON.Vec3, at: THREE.Vector3, mass: number): void => {
      mesh.position.copy(at);
      const body = new CANNON.Body({ mass, shape: new CANNON.Box(half), position: new CANNON.Vec3(at.x, at.y, at.z), linearDamping: 0.05, angularDamping: 0.1 });
      const away = at.clone().sub(from).setY(0);
      const dist = Math.max(0.3, away.length());
      away.normalize().multiplyScalar(6 / Math.max(0.6, dist) + Math.random() * 2);
      body.velocity.set(away.x, 4 + Math.random() * 4, away.z);
      body.angularVelocity.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 14);
      this.addDebris(mesh, body);
    };
    const { x, z } = tb.at;
    for (const s of [-1, 1]) fling(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.05, 0.9), topMat), new CANNON.Vec3(0.575, 0.025, 0.45), V(x + s * 0.6, 0.75, z), 8);
    for (const [dx, dz] of [[-1.05, -0.35], [1.05, -0.35], [-1.05, 0.35], [1.05, 0.35]]) fling(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), steel), new CANNON.Vec3(0.025, 0.36, 0.025), V(x + dx, 0.36, z + dz), 2);
    for (const dz of [-0.74, 0.74])
      for (const dx of [-0.8, 0, 0.8]) {
        const g = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12), seat);
        fling(g, new CANNON.Vec3(0.17, 0.025, 0.17), V(x + dx, 0.46, z + dz), 1.5);
      }
    this.particles.dust(V(x, 0.6, z), 1.4, 1.2);
    this.particles.sparks(V(x, 0.8, z), V(0, 1, 0), 10);
    this.paperHit(V(x, 0.8, z), 6);
  }

  // ------------------------------------------------------------- the canteen's vent

  private vent: { phase: 'wait' | 'grille' | 'lower' | 'drop' | 'throw' | 'done'; t: number; inT: number; g: Guard | null; vy: number } = { phase: 'wait', t: 0, inT: 0, g: null, vy: 0 };

  /**
   * In the canteen, once the fight's on: a bang in the ceiling, the vent's
   * grille drops out, a guard's legs come down through the hole and he drops
   * to the floor, and the first thing he does is lob a grenade at Ravi's
   * feet. Run. It goes up by the nearest table and takes it apart.
   */
  private updateVent(dt: number): void {
    const V0 = this.vent;
    const L = this.level;
    const at = L.vent.at;
    const p = this.player;
    if (V0.phase === 'done') return;
    if (V0.phase === 'wait') {
      if (!this.woken.has(6) || !p.alive || this.regionNow?.name !== 'canteen') return;
      V0.inT += dt;
      const left = this.guards.filter((g) => g.room === 6 && g.e.alive).length;
      const clear = Math.hypot(p.position.x - at.x, p.position.z - at.z) > 2.2;
      if (!clear || (V0.inT < 5 || (left > 3 && V0.inT < 14))) return;
      // Up in the duct, his feet over the hole
      const e = new Enemy(V(at.x, 3.3, at.z), 0, 90, { name: 'EC SECURITY' });
      armWithAK(e);
      e.slingWeapon(true);
      e.setSerious();
      V0.g = this.addGuard(e, 6, GUARD_HP);
      e.faceToward(p.position, 1, 100);
      V0.phase = 'grille';
      V0.t = 0;
      this.ctx.audio.ventRattle(at.distanceTo(p.position) * 0.5);
      return;
    }
    const g = V0.g!;
    const e = g.e;
    if (!e.alive) {
      V0.phase = 'done';
      return;
    }
    V0.t += dt;
    if (V0.phase === 'grille') {
      // Kicked from above: it jumps in its frame, then drops out
      const gr = L.vent.grille;
      gr.position.y = 3.165 + (Math.random() < 0.5 ? -0.02 : 0);
      if (V0.t > 0.25 && V0.t - dt <= 0.25) this.ctx.audio.ventRattle(at.distanceTo(p.position) * 0.5);
      if (V0.t > 0.55) {
        this.ctx.audio.kickImpact();
        this.scene.attach(gr);
        this.falling.push({ o: gr, v: V(0.6, -1.5, 0.4), spin: 5, floor: 0.02 });
        this.particles.dust(V(at.x, 3.0, at.z), 0.6, 0.8);
        V0.phase = 'lower';
        V0.t = 0;
        e.setWalk(0.4);
        e.pose = { handR: V(0.2, 2.0, 0.0), handL: V(-0.2, 2.0, 0.0), curl: 0.9 };
      }
    } else if (V0.phase === 'lower') {
      // Lowering himself through by his hands, legs kicking
      e.position.set(at.x, THREE.MathUtils.lerp(3.25, 1.35, Math.min(1, V0.t / 0.6)), at.z);
      e.faceToward(p.position, dt, 6);
      if (V0.t > 0.75) {
        V0.phase = 'drop';
        V0.t = 0;
        V0.vy = 0;
        e.pose = null;
        e.setWalk(0);
      }
    } else if (V0.phase === 'drop') {
      V0.vy -= 19 * dt;
      e.position.y = Math.max(0, e.position.y + V0.vy * dt);
      if (e.position.y <= 0) {
        this.ctx.audio.bodyThud(at.distanceTo(p.position));
        this.particles.dust(V(at.x, 0.1, at.z), 0.7, 0.7);
        V0.phase = 'throw';
        V0.t = 0;
      }
    } else if (V0.phase === 'throw') {
      // Up out of the landing, the pin out, the grenade lobbed at his feet; then away from it
      e.faceToward(p.position, dt, 12);
      const k = Math.min(1, V0.t / 0.35);
      e.pose = V0.t < 0.35 ? { crouch: 0.7 * (1 - k) } : V0.t < 0.75 ? { handR: V(0.22, 1.75, 0.25), handL: V(-0.15, 1.2, -0.25), curl: 0.9, lean: -0.1 } : { handR: V(0.2, 1.3, -0.55), curl: 0.3, lean: 0.15 };
      if (V0.t > 0.45 && V0.t - dt <= 0.45) this.ctx.audio.grenadePin();
      if (V0.t > 0.78 && V0.t - dt <= 0.78) {
        // At his feet, a step toward the nearest table (so it takes it with it)
        const to = p.position.clone().setY(0);
        const tb = L.tables.filter((t) => !t.gone).sort((a, b) => a.at.distanceTo(to) - b.at.distanceTo(to))[0];
        if (tb) to.add(tb.at.clone().sub(to).setY(0).clampLength(0, 0.9));
        const from = e.rightHandWorld(new THREE.Vector3());
        this.throwNade(from, to, 1.8, true);
        this.setPrompt('GRENADE — GET CLEAR!');
        this.later(2.2, () => this.setPrompt(null));
        this.ctx.audio.enemyShout(at.distanceTo(p.position));
      }
      if (V0.t > 1.1) {
        // Off out of the way of it, then on him
        e.pose = null;
        const away = e.position.clone().sub(p.position).setY(0).normalize().multiplyScalar(3.5).add(e.position);
        away.x = THREE.MathUtils.clamp(away.x, 26, 40);
        away.z = THREE.MathUtils.clamp(away.z, 8, 20);
        e.slingWeapon(false);
        this.walkers.push({ e, path: [away], speed: 4.2, done: () => this.hunt(g) });
        V0.phase = 'done';
      }
    }
    if (V0.phase !== 'done') this.anim(e, dt);
  }

  // ------------------------------------------------------------- the forklift

  private fork!: {
    phase: 'out' | 'open' | 'in' | 'patrol' | 'loose' | 'crashed';
    t: number;
    driver: Guard | null;
    leg: number;
    gear: 1 | -1;
    speed: number;
    yaw: number;
    door: number;
    doorCol: Collider;
    fireT: number;
    wheelA: number;
  };
  private static readonly FORK_ROUTE = [V(18.2, 0, 22.9), V(20.6, 0, 22.6), V(23.4, 0, 20.4), V(23.4, 0, 14.3)];

  private setupForklift(): void {
    const F = this.level.forklift;
    const doorCol: Collider = { box: F.doorBox.clone() };
    this.level.colliders.push(doorCol);
    this.fork = { phase: 'out', t: 0, driver: null, leg: 0, gear: 1, speed: 0, yaw: 0, door: 0, doorCol, fireT: 2, wheelA: 0 };
    // Its driver, sat up in it with his pistol (unless the stores are already done with)
    if (ORDER.indexOf(7) + 1 >= Math.max(1, this.checkpoint)) {
      const e = new Enemy(F.group.position.clone(), 0, 95, { name: 'EC SECURITY' });
      e.equipPistol();
      e.setSitting(true, true);
      e.setCalm();
      this.fork.driver = this.addGuard(e, 7, GUARD_HP);
      this.seatDriver();
    }
  }

  /** The driver to his seat, wherever it's got to. */
  private seatDriver(): void {
    const F = this.level.forklift;
    const g = this.fork.driver;
    if (!g) return;
    const e = g.e;
    F.group.updateMatrixWorld(true);
    const seat = F.group.localToWorld(F.seat.clone());
    // (his feet out in front of the seat, down off it as a chair's are)
    const fwd = V(-Math.sin(this.fork.yaw), 0, -Math.cos(this.fork.yaw));
    e.position.set(seat.x + fwd.x * 0.12, seat.y - 0.47, seat.z + fwd.z * 0.12);
    e.root.rotation.y = this.fork.yaw;
  }

  /** Is the driver still at the wheel (alive, and not off on the grabber, melting, or thrown)? */
  private driverIn(): boolean {
    const g = this.fork.driver;
    return !!g && g.e.alive && this.holding !== g && !this.flyers.some((f) => f.g === g);
  }

  private updateForklift(dt: number): void {
    const F = this.level.forklift;
    const K = this.fork;
    const p = this.player;
    const pp = p.position;
    K.t += dt;
    // The roller door: up when it's coming in, down behind it
    const want = K.phase === 'open' || (K.phase === 'in' && F.group.position.z > 21.6) ? 1 : 0;
    if (K.phase !== 'out') {
      const before = K.door;
      K.door = THREE.MathUtils.clamp(K.door + (want ? dt / 1.5 : -dt / 1.8), 0, 1);
      if (before !== K.door && (Math.floor(before * 6) !== Math.floor(K.door * 6))) this.ctx.audio.ventRattle(F.doorBox.getCenter(new THREE.Vector3()).distanceTo(pp) * 0.6);
      F.door.scale.y = 1 - 0.94 * K.door;
      K.doorCol.disabled = K.door > 0.55;
    }
    const driving = this.driverIn();
    switch (K.phase) {
      case 'out':
        if (this.woken.has(7)) {
          K.phase = 'open';
          K.t = 0;
        }
        break;
      case 'open':
        if (K.door >= 1) {
          K.phase = 'in';
          K.leg = 0;
        }
        break;
      case 'in':
      case 'patrol': {
        if (!driving) {
          K.phase = 'loose';
          break;
        }
        // Round the route: through the door, round the end of the racks and down the side aisle;
        // then backing up it and down it again
        const R = Level17Scene.FORK_ROUTE;
        const at = F.group.position;
        const target = K.gear > 0 ? R[K.leg] : R[2];
        const to = target.clone().sub(at).setY(0);
        const dist = to.length();
        K.speed += ((dist < 1.2 ? 1.2 : 2.6) - K.speed) * Math.min(1, dt * 1.5);
        if (K.gear > 0) {
          const fwd = V(-Math.sin(K.yaw), 0, -Math.cos(K.yaw));
          const head = Math.atan2(-to.x, -to.z);
          let dy = head - K.yaw;
          while (dy > Math.PI) dy -= Math.PI * 2;
          while (dy < -Math.PI) dy += Math.PI * 2;
          K.yaw += THREE.MathUtils.clamp(dy, -1.4 * dt, 1.4 * dt);
          if (dist < 0.9 || (to.dot(fwd) < 0 && dist < 2.5)) {
            if (K.leg < R.length - 1) K.leg++;
            else {
              K.gear = -1;
              K.speed = 0;
              K.phase = 'patrol';
            }
          }
        } else if (dist < 0.5) {
          K.gear = 1;
          K.speed = 0;
          K.leg = 3;
        }
        break;
      }
      case 'loose':
        // Nobody at the wheel: it carries on the way it was going, foot still on the pedal, till it hits something
        K.speed = Math.min(3.2, K.speed + dt * 0.6);
        break;
      case 'crashed':
        K.speed = 0;
        break;
    }
    // Him right in front of it (or behind it, backing up): it stops short of him rather than pin him to a wall
    {
      const lp = this.forkLocal(pp);
      const ahead = K.gear > 0 ? -lp.z - F.half.y : lp.z - F.half.y;
      if (Math.abs(lp.x) < F.half.x + 0.5 && ahead > -0.2 && ahead < 0.9 && pp.y < 1.8) K.speed = Math.max(0, K.speed - dt * 9);
    }
    const moving = K.phase === 'in' || K.phase === 'patrol' || K.phase === 'loose';
    if (moving && K.speed > 0.01) {
      const fwd = V(-Math.sin(K.yaw), 0, -Math.cos(K.yaw));
      const step = fwd.clone().multiplyScalar(K.speed * K.gear * dt);
      if (K.phase === 'loose' && this.forkHits(fwd)) {
        K.phase = 'crashed';
        const d = F.group.position.distanceTo(pp);
        this.ctx.audio.kickImpact();
        this.ctx.audio.bodyThud(d);
        this.ctx.audio.magStrike();
        this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - d / 14, 0, 0.5));
        const nose = F.group.position.clone().addScaledVector(fwd, K.gear > 0 ? 2.0 : -1.2).setY(0.6);
        this.particles.sparks(nose, fwd.clone().negate().setY(0.5), 22);
        this.particles.dust(nose, 1.0, 1.0);
      } else F.group.position.add(step);
      F.group.rotation.y = K.yaw;
      K.wheelA += (K.speed * K.gear * dt) / 0.27;
      for (const w of F.wheels) w.rotation.x = -K.wheelA;
      // Whoever's in its way when there's nobody at the wheel (or a guard not quick enough): run down
      if (K.phase === 'loose' && K.speed > 1)
        for (const g of this.guards) {
          if (!g.e.alive || g === K.driver || this.holding === g) continue;
          if (this.inFork(g.e.position, 0.25)) {
            const d = fwd.clone().multiplyScalar(K.gear).setY(0.3).normalize();
            this.killEnemy(g.e, g.e.position.clone().add(V(0, 1, 0)), d, true, false, 'torso', 2.5);
            this.spatter(g.e.position.clone().add(V(0, 1, 0)), d, true);
            this.ctx.audio.bodyThud(g.e.position.distanceTo(pp));
          }
        }
    }
    // Him: it never runs him over; he's shoved out of its way (or it's a wall to him, stopped)
    const local = this.forkLocal(pp);
    const hx = F.half.x + 0.38;
    const hz = F.half.y + 0.38;
    if (Math.abs(local.x) < hx && Math.abs(local.z) < hz && pp.y < 1.8) {
      const px = hx - Math.abs(local.x);
      const pz = hz - Math.abs(local.z);
      if (px < pz) local.x = Math.sign(local.x || 1) * hx;
      else local.z = Math.sign(local.z || 1) * hz;
      const w = this.forkWorld(local);
      pp.x = w.x;
      pp.z = w.z;
    }
    // The driver: in his seat, turned to him, shooting while he's got a line on him
    const g = K.driver;
    if (g && g.e.alive && driving) {
      this.seatDriver();
      const e = g.e;
      if (this.woken.has(7)) {
        const toP = pp.clone().sub(e.position);
        let tw = Math.atan2(-toP.x, -toP.z) - K.yaw;
        while (tw > Math.PI) tw -= Math.PI * 2;
        while (tw < -Math.PI) tw += Math.PI * 2;
        e.pose = { twist: THREE.MathUtils.clamp(tw, -1.3, 1.3) };
        e.setAiming(Math.abs(tw) < 1.6);
        K.fireT -= dt;
        if (K.fireT <= 0 && p.alive && Math.abs(tw) < 1.6) {
          K.fireT = 0.8 + Math.random() * 0.9;
          const eye = e.eyePosition(new THREE.Vector3());
          const cam = p.camera.position;
          const dir = cam.clone().sub(eye);
          const len = dir.length();
          this.raycaster.set(eye, dir.divideScalar(len));
          this.raycaster.far = len;
          const block = this.raycaster.intersectObjects(this.level.occluders, false)[0];
          if (!block) this.enemyFire(e);
        }
      }
      this.anim(e, dt);
    }
  }

  /** A point in the forklift's own frame (x across, z along, from its middle), and back. */
  private forkLocal(p: THREE.Vector3): THREE.Vector3 {
    const F = this.level.forklift;
    const c = F.group.position;
    const yaw = this.fork.yaw;
    const dx = p.x - c.x;
    const dz = p.z - c.z;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    return V(dx * cs - dz * sn, 0, dx * sn + dz * cs).sub(F.centre);
  }
  private forkWorld(l: THREE.Vector3): THREE.Vector3 {
    const F = this.level.forklift;
    const yaw = this.fork.yaw;
    const x = l.x + F.centre.x;
    const z = l.z + F.centre.z;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    return V(F.group.position.x + x * cs + z * sn, 0, F.group.position.z - x * sn + z * cs);
  }
  private inFork(p: THREE.Vector3, pad: number): boolean {
    const F = this.level.forklift;
    const l = this.forkLocal(p);
    return Math.abs(l.x) < F.half.x + pad && Math.abs(l.z) < F.half.y + pad;
  }

  /** Has its nose (the fork tips going forward, its back end in reverse) met anything solid? */
  private forkHits(fwd: THREE.Vector3): boolean {
    const F = this.level.forklift;
    const c = F.group.position;
    const side = V(-fwd.z, 0, fwd.x);
    const ahead = this.fork.gear > 0 ? 2.1 : -1.3;
    for (const s of [-0.5, 0, 0.5]) {
      const q = c.clone().addScaledVector(fwd, ahead).addScaledVector(side, s);
      for (const y of [0.3, 1.2]) {
        q.y = y;
        for (const col of this.level.colliders) if (!col.disabled && !col.glass && col !== this.fork.doorCol && col.box.containsPoint(q)) return true;
      }
    }
    return false;
  }

  private static zap: THREE.MeshBasicMaterial | null = null;
  private static wreck: THREE.MeshStandardMaterial | null = null;

  /** Shot, a monitor shorts out — a crackle of blue arcs off the screen, a flash — and a beat later it blows apart. */
  private blowComputer(c: Computer, dir: THREE.Vector3): void {
    c.dead = true;
    for (const m of c.meshes) {
      const i = this.level.shootables.indexOf(m);
      if (i >= 0) this.level.shootables.splice(i, 1);
    }
    const at = c.at.clone();
    const d = at.distanceTo(this.player.position);
    this.particles.electricSparks(at, 30);
    this.particles.electricSparks(at.clone().add(V(0, 0.08, 0)), 14);
    this.flashHall(at, 10, 3.5, 0x4aa8ff, true);
    this.ctx.audio.electricCrackle(d);
    c.meshes[1].material = (Level17Scene.zap ??= new THREE.MeshBasicMaterial({ color: 0xa8e0ff }));
    this.later(0.08, () => {
      this.particles.electricSparks(at, 18);
      this.flashHall(at, 7, 3, 0x7ac8ff);
    });
    this.later(0.24, () => {
      this.particles.explosion(at, 0.9);
      this.particles.electricSparks(at, 20);
      this.particles.sparks(at, dir.clone().negate().setY(0.4).normalize(), 16, 0);
      this.flashHall(at, 16, 4.5, 0xffa040);
      this.ctx.audio.explosion(d + 14);
      this.ctx.audio.glassShatter(d);
      this.shake = Math.max(this.shake, THREE.MathUtils.clamp(0.35 - d / 30, 0, 0.3));
      c.group.visible = false;
      // Its case in pieces, and the screen's glass
      const mat = (Level17Scene.wreck ??= new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5 }));
      for (let i = 0; i < 5; i++) {
        const w = 0.08 + Math.random() * 0.16;
        const h = 0.06 + Math.random() * 0.12;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.02), mat);
        mesh.position.copy(at).add(V((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.4));
        const body = new CANNON.Body({ mass: 0.3, shape: new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, 0.01)), position: new CANNON.Vec3(mesh.position.x, mesh.position.y, mesh.position.z), linearDamping: 0.1, angularDamping: 0.2 });
        const v = V((Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5).addScaledVector(dir, 2);
        body.velocity.set(v.x, v.y, v.z);
        body.angularVelocity.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
        this.addDebris(mesh, body);
      }
      // Anyone leant over it takes it in the face
      for (const g of this.guards) {
        const e = g.e;
        if (!e.alive || Math.hypot(e.position.x - at.x, e.position.z - at.z) > 0.9) continue;
        const away = V(e.position.x - at.x, 0.4, e.position.z - at.z).normalize();
        this.killEnemy(e, e.position.clone().add(V(0, 1.4, 0)), away, true, false, 'head', 2);
      }
      this.smoulder.push({ at, t: 6 });
    });
  }

  /** A piece of the canteen's food shot: it bursts, orange or green, splattered over the table and what's round it. */
  private burstFood(im: THREE.InstancedMesh, id: number, point: THREE.Vector3, dir: THREE.Vector3): void {
    const m = new THREE.Matrix4();
    im.getMatrixAt(id, m);
    if (m.elements[0] === 0 && m.elements[5] === 0) return;
    im.setMatrixAt(id, Level17Scene.zero);
    im.instanceMatrix.needsUpdate = true;
    const fk = this.level.food.indexOf(im);
    if (fk >= 0 && this.foodAt[fk]?.[id]) this.foodAt[fk][id].y = -10;
    const green = Math.random() < 0.5;
    const hue = green ? 0.27 : 0.075;
    const sys = green ? this.goo.green : this.goo.orange;
    this.level.group.updateMatrixWorld(true);
    const under = this.surfaceBelow(point.clone().add(V(0, 0.05, 0)), 3);
    const floorY = under ? under.point.y + 0.02 : 0.02;
    this.particles.bloodSpray(point, V(dir.x * 0.5, 0.9, dir.z * 0.5).normalize(), true, floorY, hue);
    this.particles.bloodSpray(point, dir, false, floorY, hue);
    const from = point.clone().add(V(0, 0.06, 0));
    const cast = (d: THREE.Vector3, size: number, stretch: number, far: number): void => {
      this.raycaster.set(from, d);
      this.raycaster.far = far;
      const h = this.raycaster.intersectObjects(this.level.shootables, false).find((x) => !x.object.userData.enemy && !x.object.userData.glass && !x.object.userData.food && !x.object.userData.computer);
      if (!h || h.object.userData.noDecal) return;
      const n = (h.face?.normal ?? V(0, 1, 0)).clone().transformDirection(h.object.matrixWorld);
      sys.place('blood', h.point, n, size * Math.max(0.4, 1 - h.distance / far), d, stretch, h.object);
    };
    cast(dir.clone().setY(Math.min(dir.y, -0.05)).normalize(), 0.6 + Math.random() * 0.4, 2 + Math.random(), 4);
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      cast(V(Math.cos(a), -0.25 - Math.random() * 0.7, Math.sin(a)).normalize(), 0.22 + Math.random() * 0.35, 1.2 + Math.random(), 2.5);
    }
    if (under) sys.place('pool', under.point, under.normal, 0.35 + Math.random() * 0.3, undefined, 1, under.object);
    this.ctx.audio.gooSplat(point.distanceTo(this.player.position) * 0.4);
  }

  /** A round into a boiler: a jet of steam out of the hole; past so much, the steel groans; too much, it goes. */
  private holeBoiler(b: Boiler, point: THREE.Vector3, normal: THREE.Vector3): void {
    b.hits++;
    this.wakeRoom(3);
    const d = point.distanceTo(this.player.position);
    if (this.leaks.filter((l) => l.b === b).length < 6) {
      this.leaks.push({ b, at: point.clone().addScaledVector(normal, 0.04), n: normal.clone() });
      this.ctx.audio.steamHiss(d);
    }
    if (b.hits === 12 || b.hits === 20) {
      this.ctx.audio.boilerStrain(d);
      this.shake = Math.max(this.shake, 0.12);
    }
    if (b.hits >= 26) this.blowBoiler(b);
  }

  /**
   * A boiler going up: the shell torn open, a fireball through the room,
   * everyone in it thrown down dead, the other boiler going with it a beat
   * later. What's left of it burns.
   */
  private blowBoiler(b: Boiler): void {
    if (b.blown) return;
    b.blown = true;
    const L = this.level;
    const p = this.player;
    const pp = p.position;
    const mid = b.at.clone().setY(b.h * 0.55);
    const d = mid.distanceTo(p.camera.position);
    this.particles.explosion(mid, 5);
    this.particles.explosion(mid.clone().setY(b.h * 0.95), 4);
    this.particles.sparks(mid, V(0, 1, 0), 30, 0);
    this.particles.dust(b.at.clone(), 5, 1.6);
    this.flashHall(mid, 40, 12, 0xffa050);
    this.ctx.audio.explosion(d * 0.5);
    this.later(0.07, () => this.ctx.audio.explosion(d * 0.5 + 3));
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1.2 - d / 25, 0.3, 1));
    this.paperHit(mid, 16);
    // The shell gone (and the holes shot in it with it): a torn stump of it left
    b.group.updateMatrixWorld(true);
    this.decals.adopt(new THREE.Box3().setFromObject(b.body).expandByScalar(0.06), b.group);
    b.group.visible = false;
    const si = L.shootables.indexOf(b.body);
    if (si >= 0) L.shootables.splice(si, 1);
    b.collider.box.max.y = 1.0;
    this.scene.add(this.boilerStump(b));
    this.leaks = this.leaks.filter((l) => l.b !== b);
    // Everyone in the room, down and thrown
    const room = L.rooms[3].box;
    for (const g of this.guards) {
      const e = g.e;
      const at = e.alive ? e.position : e.corpseBase();
      if (!room.containsPoint(V(at.x, 1, at.z))) continue;
      const away = V(at.x - b.at.x, 0, at.z - b.at.z);
      if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
      away.normalize();
      if (e.alive) this.killEnemy(e, e.position.clone().add(V(0, 1.1, 0)), away.clone().setY(0.5).normalize(), true, false, 'torso', 5);
      e.launch(away.multiplyScalar(8).add(V(0, 5, 0)));
    }
    // And him, if he's in there with it
    if (p.alive && room.containsPoint(V(pp.x, 1, pp.z))) {
      const pd = Math.hypot(pp.x - b.at.x, pp.z - b.at.z);
      if (pd < 7) p.hit('THE BOILER', mid);
      if (pd < 4) p.hit('THE BOILER', mid);
    }
    // The other one goes with it
    for (const o of L.boilers) if (!o.blown) this.later(0.45, () => this.blowBoiler(o));
    // What's left burns: its firebox lamp roaring up
    const lamp = this.lights.lamps.find((l) => l.pos.distanceTo(V(b.at.x, 0.6, b.at.z + b.r + 0.4)) < 0.6) ?? null;
    this.fires.push({ at: b.at.clone().setY(0.95), t: 30, lamp, base: lamp?.src.intensity ?? 0 });
  }

  /** What's left of a blown boiler: the bottom of its shell, torn open in petals, black inside. */
  private boilerStump(b: Boiler): THREE.Group {
    const g = new THREE.Group();
    g.position.copy(b.at);
    const rust = new THREE.MeshStandardMaterial({ color: 0x4a3222, roughness: 0.9, metalness: 0.3, side: THREE.DoubleSide });
    const char = new THREE.MeshStandardMaterial({ color: 0x0e0a08, roughness: 1 });
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(b.r, b.r, 0.95, 28, 1, true), rust);
    shell.position.y = 0.475;
    shell.userData.surface = 'metal';
    g.add(shell);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(b.r * 0.98, 28), char);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.4;
    g.add(floor);
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + Math.random() * 0.2;
      const w = 0.45 + Math.random() * 0.3;
      const h = 0.3 + Math.random() * 0.6;
      const geo = new THREE.BoxGeometry(w, h, 0.03).translate(0, h / 2, 0);
      const petal = new THREE.Mesh(geo, rust);
      const o = V(Math.cos(a), 0, Math.sin(a));
      petal.position.copy(o).multiplyScalar(b.r).setY(0.93);
      petal.lookAt(petal.position.clone().add(o));
      petal.rotateX(0.5 + Math.random() * 0.9);
      g.add(petal);
    }
    g.updateMatrixWorld(true);
    this.level.shootables.push(shell);
    return g;
  }

  /** Steam out of the holes, monitors smouldering, the boilers burning. */
  private updateBreakables(dt: number): void {
    const boil = this.seeing.has('boil');
    if (boil) for (const l of this.leaks) this.particles.tyreSmoke(l.at, l.n, 0.13);
    for (let i = this.smoulder.length - 1; i >= 0; i--) {
      const s = this.smoulder[i];
      s.t -= dt;
      if (s.t <= 0) this.smoulder.splice(i, 1);
      else this.particles.smokeColumn(s.at, 0.18, 0.6 * Math.min(1, s.t / 2));
    }
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.t -= dt;
      const k = Math.min(1, f.t / 6);
      if (f.lamp) f.lamp.src.intensity = f.t > 0 ? f.base + k * (7 + Math.sin(this.t * 13 + i) * 1.5 + Math.sin(this.t * 31) * 1) : f.base;
      if (f.t <= 0) {
        this.fires.splice(i, 1);
        continue;
      }
      if (boil) {
        this.particles.smokeColumn(f.at, 0.9, k);
        if (Math.random() < dt * 5 * k) this.particles.sparks(f.at.clone().add(V((Math.random() - 0.5) * 0.8, 0.2, (Math.random() - 0.5) * 0.8)), V(0, 1, 0), 3, 0);
      }
    }
  }

  /** What E would do where he is now (the crate, a door, the hatch, a door that won't open), and doing it. */
  private updateUse(): void {
    const { input } = this.ctx;
    const p = this.player;
    const L = this.level;
    if (!p.alive || p.cinematic || this.climbT >= 0 || this.doorKick.engaged) {
      this.setPrompt(null);
      return;
    }
    const eye = p.camera.position;
    const look = p.camera.getWorldDirection(new THREE.Vector3());
    const facing = (at: THREE.Vector3, r: number): boolean => {
      const to = at.clone().sub(eye);
      const d = to.length();
      return d < r && to.normalize().dot(look) > 0.55;
    };
    let prompt: string | null = null;
    let act: (() => void) | null = null;
    if (!this.hasGuns && facing(L.crate.at.clone().add(V(0, 0.5, 0)), 2.2)) {
      prompt = '[ E ] TAKE THEM';
      act = () => {
        this.takeGuns();
        this.stage = 'kick';
        this.stageT = 0;
        this.setObjective('');
      };
    } else if (this.hasGuns && (this.stage === 'hall' || this.stage === 'b7') && this.kickable(facing)) {
      const kd = this.kickable(facing)!;
      prompt = kd.kind === 'door' ? '[ E ] KICK IT IN' : '[ E ] KICK IT OUT';
      act = () => {
        this.pendingKick = kd;
        this.doorKick.start();
        this.ctx.audio.effortGrunt(0.6);
        if (kd === L.b7Door) {
          this.stage = 'b7';
          this.setObjective('');
        }
      };
    } else if (L.hatch.stand.containsPoint(p.position.clone().add(V(0, 0.1, 0)))) {
      prompt = '[ E ] CLIMB UP';
      act = () => this.climb();
    } else {
      for (const s of L.stuck) {
        if (facing(s.clone().add(V(0, 1.1, 0)), 1.7)) {
          prompt = '[ E ] OPEN';
          act = () => {
            this.ctx.audio.ventRattle(0);
            this.ctx.audio.stairDoorBang();
            this.shake = Math.max(this.shake, 0.1);
            this.hud.setPrompt('IT WON\'T BUDGE');
            this.promptOn = 'IT WON\'T BUDGE';
          };
          break;
        }
      }
    }
    if (this.promptOn === 'IT WON\'T BUDGE' && prompt === '[ E ] OPEN') prompt = 'IT WON\'T BUDGE';
    this.setPrompt(prompt);
    if (act && input.wasPressed('KeyE')) act();
  }

  /** The door or grille in front of him (from its kicking side), not yet kicked in. */
  private kickable(facing: (at: THREE.Vector3, r: number) => boolean): KickDoor | null {
    const pp = this.player.position;
    for (const kd of this.level.kicks) {
      if (this.kickK.has(kd) || kd === this.pendingKick) continue;
      const aim = this.kickAim.get(kd)!;
      if (Level17Scene.tmp.copy(pp).sub(kd.at).setY(0).dot(kd.n) < 0.05) continue;
      if (facing(aim, kd.kind === 'door' ? 2.0 : 1.6)) return kd;
    }
    return null;
  }

  /** A lounge guard as a guard at a task. */
  private loungeTask(lg: LoungeGuard): RoomGuard {
    const task = ({ couch: 'watch', dive: 'watch', armchair: 'watch', console: 'type', coffee: 'drink', table: 'eat' } as const)[lg.act];
    return { pos: lg.pos, yaw: lg.yaw, room: 5, task, sit: lg.act !== 'coffee', gun: lg.gun, gunAt: lg.gunAt, prop: lg.act === 'coffee' ? 'mug' : undefined, look: lg.act === 'table' || lg.act === 'coffee' ? undefined : V(17.2, 1.7, 3.6) };
  }

  /** Up through the hatch from the desk: hands up on its rim, hauled up into the duct, crouched. */
  private climb(): void {
    this.climbT = 0;
    this.climbFrom.copy(this.player.position);
    this.player.cinematic = true;
    this.ctx.audio.effortGrunt(0.8);
    this.ctx.audio.ventRattle(0);
  }

  private updateClimb(dt: number): void {
    if (this.climbT < 0) return;
    const p = this.player;
    const H = this.level.hatch;
    this.climbT += dt;
    const k = THREE.MathUtils.smoothstep(this.climbT, 0, 0.9);
    p.position.lerpVectors(this.climbFrom, H.up, k);
    p.position.y = THREE.MathUtils.lerp(this.climbFrom.y, H.up.y, THREE.MathUtils.smoothstep(this.climbT, 0, 0.6));
    p.pitch = THREE.MathUtils.lerp(0.6, -0.1, k);
    p.yaw += (H.yaw - p.yaw) * Math.min(1, dt * 4);
    p.crouching = true;
    (p as unknown as { height: number }).height = 1.05;
    p.velocity.set(0, 0, 0);
    if (this.climbT > 1.0) {
      this.climbT = -1;
      p.cinematic = false;
      this.ctx.audio.ventRattle(0);
    }
  }

  // ------------------------------------------------------------- the door coming in

  /**
   * The guns in his hands: running feet in the hall, past the glass; the lab
   * door kicked in off its hinges; Sanjay through it with his rifle on Ravi,
   * a breath from pulling the trigger — and then it's Ravi. The briefing,
   * where he stands; then he's off up the north stairs, and the hallway's
   * fights have started.
   */
  private updateKick(dt: number): void {
    const L = this.level;
    const p = this.player;
    const T = this.stageT;
    const door = L.labDoor.at;
    if (this.beat('sanjay', 0.9)) {
      const e = new Enemy(V(8.4, 0, -7), Math.PI, 6, { name: 'SANJAY', civilian: true });
      e.restyleCrew({});
      e.wearCrewKit();
      e.setSerious();
      armWithAK(e);
      this.scene.add(e.root);
      this.sanjay = e;
      this.ctx.audio.enemyShout(10);
      this.walkers.push({ e, path: [V(8.0, 0, 1.5), V(7.15, 0, door.z)], speed: 5.6, done: () => this.beats.add('atDoor') });
    }
    const e = this.sanjay;
    if (!e) return;
    // At the door: the kick
    if (this.beats.has('atDoor') && !this.beats.has('kicked')) {
      if (!this.beats.has('windup')) {
        this.beats.add('windup');
        this.sanjayT = 0;
      }
      this.sanjayT += dt;
      const k = this.sanjayT;
      e.faceToward(door, dt, 20);
      e.pose = { liftR: Math.min(1, k / 0.22), lean: -0.15 * Math.min(1, k / 0.22) };
      if (k > 0.26) {
        this.beats.add('kicked');
        this.sanjayT = 0;
        this.labDoorK = 0;
        this.ctx.audio.kickImpact();
        this.ctx.audio.stairDoorBang();
        this.shake = Math.max(this.shake, 0.45);
        this.particles.concreteChips(door.clone().add(V(0, 1.1, 0)), V(-1, 0, 0), 0x8a8a84);
        // He's frozen where he stands, the camera on the door
        p.cinematic = true;
        this.startHallway(false);
        e.pose = { liftR: 0.4 };
      }
      e.update(dt);
      return;
    }
    if (!this.beats.has('kicked')) {
      e.update(dt);
      return;
    }
    // The briefing's over: he's off up the hall on his own (his walk moves and animates him), and
    // Ravi's view is Ravi's again — nothing here turns it after him any more
    if (this.beats.has('talked')) {
      if (!this.walkers.some((w) => w.e === e)) e.update(dt);
      this.updateTorch(dt, e);
      return;
    }
    this.sanjayT += dt;
    const k = this.sanjayT;
    // Ravi's eyes to the doorway, then to the man in it
    const look = (at: THREE.Vector3, rate: number): void => {
      const tp = at.clone().sub(p.camera.position);
      let dy = Math.atan2(-tp.x, -tp.z) - p.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      p.yaw += dy * Math.min(1, dt * rate);
      p.pitch += (Math.atan2(tp.y, Math.hypot(tp.x, tp.z)) - p.pitch) * Math.min(1, dt * rate);
    };
    look(e.position.clone().add(V(0, 1.55, 0)), k < 0.4 ? 7 : 4);
    if (k < 0.25) {
      e.pose = { liftR: 0.4 * (1 - k / 0.25) };
    } else if (k < 0.9) {
      // In through it, the rifle up on him
      e.pose = null;
      const to = V(5.2, 0, door.z);
      const d = to.clone().sub(e.position).setY(0);
      if (d.length() > 0.05) e.position.addScaledVector(d.normalize(), Math.min(d.length(), 3.5 * dt));
      e.setWalk(d.length() > 0.05 ? 0.7 : 0);
      e.setAiming(true);
      e.faceToward(p.position, dt, 12);
      if (k > 0.45 && !this.beats.has('freeze')) {
        this.beats.add('freeze');
        e.speaking = true;
        this.dlgAuto = true;
        this.dialogue.play(
          [
            { speaker: 'SANJAY', text: 'HANDS UP! ...Oh — wait. It\'s you, Ravi.', pitch: 0.92 },
            { speaker: 'SANJAY', text: 'Where have you been? I need you to search B-7.', pitch: 0.92 }
          ],
          () => this.briefed(e)
        );
      }
    } else if (k < 1.6) {
      // The rifle on him, held
      e.setAiming(true);
      e.setWalk(0);
      e.faceToward(p.position, dt, 8);
      const aim = p.camera.position.clone().sub(e.eyePosition());
      e.setAimPitch(Math.atan2(aim.y, Math.hypot(aim.x, aim.z)));
    } else if (!this.beats.has('talk')) {
      // It's Ravi. The gun comes down.
      this.beats.add('talk');
      e.setAiming(false);
      e.setHeadLook(p.camera.position);
    }
    if (!this.walkers.some((w) => w.e === e)) e.update(dt);
    this.updateTorch(dt, e);
  }

  /** Into the crate for them: a lean in, the guns gone from the foam as his hands get there, and up again. */
  private updatePickup(dt: number): void {
    if (this.pickT < 0) return;
    const p = this.player;
    if (this.pickT === 0) this.pickFrom = { yaw: p.yaw, pitch: p.pitch };
    this.pickT += dt;
    const k = this.pickT;
    const c = this.level.crate.at.clone().add(V(0, 0.45, 0)).sub(p.camera.position);
    const down = Math.atan2(c.y, Math.hypot(c.x, c.z));
    const lean = THREE.MathUtils.smoothstep(k, 0, 0.3) - THREE.MathUtils.smoothstep(k, 0.45, 1.0);
    const base = THREE.MathUtils.lerp(this.pickFrom.pitch, -0.05, THREE.MathUtils.smoothstep(k, 0.3, 1.0));
    p.pitch = THREE.MathUtils.lerp(base, down, lean);
    if (k > 0.2) for (const u of this.level.crate.uzis) u.visible = false;
    if (k >= 1.05) {
      this.pickT = -1;
      p.cinematic = false;
    }
  }

  /** The alien arms' sight (the cave's): the acid's heat and its recoil, the grabber's state, and whether there's a man under it. */
  private updateAlienReticle(dt: number, on: boolean): void {
    if (!on) this.alienOn = false;
    if (!this.alienRet) {
      if (!on) return;
      this.alienRet = new AlienReticle(this.ctx.uiRoot);
    }
    this.alienRet.visible = on;
    this.alienOn = on;
    if (!on) return;
    this.alienRetT -= dt;
    if (this.alienRetT <= 0) {
      this.alienRetT = 0.1;
      const cam = this.player.camera;
      this.raycaster.set(cam.position, cam.getWorldDirection(new THREE.Vector3()));
      this.raycaster.far = 30;
      const h = this.raycaster.intersectObjects(this.level.shootables, false)[0];
      const e = h?.object.userData.enemy as Enemy | undefined;
      this.alienTarget = !!e && e.alive && this.guardOf.has(e);
    }
    this.alienRet.update(dt, {
      acid: this.acidArm.recoil,
      heat: this.acidHeat,
      spent: this.acidSpent > 0,
      grab: this.holding ? 'hold' : this.tongue.state === 'out' ? 'out' : 'idle',
      target: this.alienTarget
    });
  }

  /** The briefing over: Ravi's again, and Sanjay's off up the north stairs. */
  private briefed(e: Enemy): void {
    const p = this.player;
    const door = this.level.labDoor.at;
    this.dlgAuto = false;
    if (!this.beats.has('talk')) {
      this.beats.add('talk');
      e.setAiming(false);
    }
    p.cinematic = false;
    this.stage = 'hall';
    this.stageT = 0;
    this.setObjective('SEARCH ROOM B-7');
    this.reachCheckpoint(1);
    e.speaking = false;
    e.setHeadLook(null);
    this.beats.add('talked');
    this.walkers.push({
      e,
      path: [V(6.9, 0, door.z), V(8.0, 0, 2), V(8.0, 0, -27.2), V(8.0, 0, -31)],
      speed: 5.4,
      done: () => {
        this.gone.add(e);
        this.sanjay = null;
      }
    });
  }

  private updateTorch(dt: number, e: Enemy): void {
    const want = !this.beats.has('kicked') || this.beats.has('talked') ? 0 : this.beats.has('talk') ? 0.3 : 1;
    this.torchOn += (want - this.torchOn) * Math.min(1, dt * 8);
    const m = e.muzzleWorld(Level17Scene.tmp);
    this.torch.position.copy(m);
    // Along the rifle's line (the muzzle out from the eye), or at Ravi while it's on him
    const aim = this.beats.has('talk') ? e.forwardDir(new THREE.Vector3()).setY(-0.35).add(m) : this.player.camera.position.clone().add(V(0, -0.15, 0));
    this.torch.target.position.copy(aim);
    this.torch.target.updateMatrixWorld();
    this.torch.intensity = 26 * this.torchOn;
    this.torchGlow.position.copy(m);
    (this.torchGlow.material as THREE.SpriteMaterial).opacity = this.torchOn * (this.beats.has('talk') ? 0.4 : 1);
  }

  // ------------------------------------------------------------- the hallway's fights

  /**
   * Up and down the hall: two crewmen in fistfights with guards, a grenade
   * going back and forth, the two ends shooting it out. They come running in
   * through the stairwell doors to it (or, at a checkpoint, are already at it).
   */
  private startHallway(immediate: boolean): void {
    const L = this.level;
    if (this.beats.has('hall')) return;
    this.beats.add('hall');
    this.hallT = this.t;
    const north = V(8.0, 0, -30.5);
    const south = V(8.0, 0, 30.5);
    const through = (from: THREE.Vector3): THREE.Vector3 => V(from.x, 0, Math.sign(from.z) * 26.8);
    const run = (e: Enemy, from: THREE.Vector3, to: THREE.Vector3, delay: number, done: () => void): void => {
      if (immediate) {
        e.position.copy(to);
        done();
        return;
      }
      e.position.copy(from);
      this.gone.add(e);
      this.later(delay, () => {
        this.gone.delete(e);
        this.walkers.push({ e, path: [through(from), to], speed: 5.2 + Math.random() * 0.6, done });
      });
    };
    const hooks: FightHooks = {
      thrown: () => this.ctx.audio.punchSwish(),
      landed: (_a, victim, at, dir, head) => {
        this.ctx.audio.distantPunch(at.distanceTo(this.player.position), head);
        this.particles.bloodSpray(at, dir, false, 0, 0.995);
        victim.flinch(0.6);
      },
      fire: () => {}
    };
    L.brawls.forEach((b, i) => {
      const guard = new Enemy(north.clone(), 0, 80 + i, { name: 'EC SECURITY' });
      armWithAK(guard);
      const crew = new Enemy(south.clone(), Math.PI, 90 + i, { name: CREW_NAMES[(i + 3) % CREW_NAMES.length], civilian: true });
      crew.restyleCrew({ cap: i === 0 });
      crew.wearCrewKit();
      crew.setFurious();
      for (const e of [guard, crew]) this.scene.add(e.root);
      for (const p of guard.parts) L.shootables.push(p);
      this.crew.push(crew, guard);
      let arrived = 0;
      const meet = (): void => {
        // (the guard shot on his way in: there's no fight to have)
        if (++arrived < 2 || !guard.alive || !crew.alive) return;
        this.brawls.push({ b: new Brawl(guard, crew, b.centre, b.yaw, hooks), crew, guard, t: 7 + i * 5 });
      };
      this.hallPairs.push({ crew, guard, freed: false });
      run(guard, north, b.centre.clone().add(V(0, 0, -0.7)), 0.3 + i * 0.8, meet);
      run(crew, south, b.centre.clone().add(V(0, 0, 0.7)), 0.5 + i * 1.1, meet);
    });
    // The far ends: two guards behind their table, shooting it out with two crew behind theirs
    for (const [x, z, crewSide] of [
      [7.2, -23.6, false],
      [9.0, -24.4, false],
      [7.1, 21.6, true],
      [9.1, 22.4, true]
    ] as [number, number, boolean][]) {
      const e = new Enemy(crewSide ? south.clone() : north.clone(), crewSide ? Math.PI : 0, crewSide ? 70 + x : 50 + x, crewSide ? { name: 'CREW', civilian: true } : { name: 'EC SECURITY' });
      if (crewSide) {
        e.restyleCrew({});
        e.wearCrewKit();
      }
      armWithAK(e);
      this.scene.add(e.root);
      this.crew.push(e);
      if (!crewSide) for (const p of e.parts) L.shootables.push(p);
      const gn = { e, crew: crewSide, t: Math.random(), on: false };
      this.gunners.push(gn);
      run(e, crewSide ? south : north, V(x, 0, z), 0.1 + Math.random() * 0.8, () => {
        e.setKneeling(true);
        e.faceToward(V(x, 0, crewSide ? -30 : 30), 1, 100);
        gn.on = true;
      });
    }
    // The grenade: crew at the south table, a guard at the north one
    const dc = new Enemy(south.clone(), Math.PI, 99, { name: 'TOMMY', civilian: true });
    dc.restyleCrew({ cap: false });
    dc.wearCrewKit();
    const dg = new Enemy(north.clone(), 0, 98, { name: 'EC SECURITY' });
    armWithAK(dg);
    for (const e of [dc, dg]) {
      this.scene.add(e.root);
      this.crew.push(e);
    }
    for (const p of dg.parts) L.shootables.push(p);
    this.hallPairs.push({ crew: dc, guard: dg, freed: false });
    const nade = grenadeModel();
    nade.visible = false;
    this.scene.add(nade);
    const duel = { crew: dc, guard: dg, nade, t: 0, leg: -1, from: new THREE.Vector3(), to: new THREE.Vector3(), done: false, on: 0, fizz: 0 };
    this.duel = duel;
    const ready = (e: Enemy): void => {
      e.setKneeling(true);
      duel.on++;
    };
    run(dc, south, L.duel.crew.clone(), 1.4, () => ready(dc));
    run(dg, north, L.duel.guard.clone(), 1.0, () => ready(dg));
  }

  private updateHallway(dt: number): void {
    if (!this.beats.has('hall')) return;
    const pp = this.player.position;
    // Far from it (deep in B-7): leave it be
    if (pp.x > 16) return;
    for (const br of this.brawls) {
      if (br.b.done) continue;
      br.b.update(dt);
      this.anim(br.crew, dt);
      this.anim(br.guard, dt);
      br.t -= dt;
      if (!br.guard.alive) {
        br.b.end();
        continue;
      }
      if (br.t <= 0) {
        // The crewman puts him down
        br.b.end();
        const dir = br.guard.position.clone().sub(br.crew.position).setY(0.25).normalize();
        this.killEnemy(br.guard, br.guard.position.clone().add(V(0, 1.5, 0)), dir, false, true, 'head', 1.8, { wound: false });
        this.ctx.audio.punchImpact(true);
      }
    }
    // A crewman whose guard is down (put down by him, or by Ravi), and who isn't still on his way in: free
    for (const hp of this.hallPairs) {
      if (hp.freed || hp.guard.alive || !hp.crew.alive || this.walkers.some((w) => w.e === hp.crew)) continue;
      // (the grenade man sees his duel out first: it's still going off)
      if (this.duel && hp.crew === this.duel.crew && !this.duel.done) continue;
      hp.freed = true;
      this.freeCrew(hp.crew, hp.guard.position);
    }
    // The shoot-out at the ends
    for (const g of this.gunners) {
      if (!g.on) continue;
      this.anim(g.e, dt);
      if (!g.e.alive) continue;
      g.t -= dt;
      if (g.t > 0) continue;
      g.t = 0.25 + Math.random() * 0.6;
      if (!this.gunners.some((o) => o.crew !== g.crew && o.e.alive)) {
        // Nobody left alive at the other end: up off his knee, and that's his fight done
        g.on = false;
        if (g.crew) this.freeCrew(g.e, V(8, 0, -24));
        continue;
      }
      const targets = this.gunners.filter((o) => o.crew !== g.crew && o.e.alive && o.on);
      const tgt = targets[Math.floor(Math.random() * targets.length)];
      const at = tgt ? tgt.e.position.clone().add(V((Math.random() - 0.5) * 1.6, 0.6 + Math.random() * 1.2, (g.crew ? 1 : -1) * 1.6)) : V(8, 1.2, g.crew ? -26 : 26);
      g.e.faceToward(at, 1, 100);
      this.hallMuzzle(g.e);
      const m = g.e.muzzleWorld();
      this.flashHall(m, 6);
      this.particles.tracer(m, at, 0xffe0b0);
      this.particles.concreteChips(at, V(0, 0, g.crew ? 1 : -1), 0x9aa2b0);
      this.ctx.audio.enemyGunshot(m.distanceTo(pp));
      if (g.crew && tgt && this.t - this.hallT > 16 && Math.random() < 0.09) {
        const dir = tgt.e.position.clone().sub(g.e.position).setY(0.1).normalize();
        this.killEnemy(tgt.e, tgt.e.position.clone().add(V(0, 1.3, 0)), dir, false, Math.random() < 0.4, 'torso', 1.2);
      }
    }
    this.updateDuel(dt);
    this.updateCheers(dt);
    // Everyone else out there still moves: the dead fall and settle (and bleed), the living breathe
    for (const e of this.crew) {
      if (this.animated.has(e) || this.gone.has(e)) continue;
      if (e.alive && !e.root.visible) continue;
      this.tick(e, dt);
      this.animated.add(e);
    }
  }

  /** Step one of them, once a frame however many things want him stepped. */
  private anim(e: Enemy, dt: number): void {
    if (this.animated.has(e)) return;
    this.animated.add(e);
    this.tick(e, dt);
  }

  /** His fight's over: a look at the man on the floor, a fist up, and off back down the hall to the south stairs. */
  private freeCrew(e: Enemy, at: THREE.Vector3): void {
    if (this.cheers.some((c) => c.e === e)) return;
    e.pose = null;
    e.poseCurl = null;
    e.setKneeling(false);
    e.setAiming(false);
    e.setWalk(0);
    e.setRun(false);
    this.cheers.push({ e, t: 0, at: at.clone() });
    if (Math.random() < 0.7) this.later(0.3, () => this.ctx.audio.enemyShout(e.position.distanceTo(this.player.position)));
  }

  private updateCheers(dt: number): void {
    for (let i = this.cheers.length - 1; i >= 0; i--) {
      const c = this.cheers[i];
      const e = c.e;
      c.t += dt;
      if (c.t < 1.3) {
        // On his feet, looking at what he's done, a fist in the air
        e.faceToward(c.at, dt, 6);
        const k = THREE.MathUtils.smoothstep(c.t, 0.25, 0.5) * (1 - THREE.MathUtils.smoothstep(c.t, 1.0, 1.3));
        e.pose = k > 0.01 ? { handR: V(0.2, 1.3 + k * 0.6, -0.1 - k * 0.05), curl: 1 } : null;
        e.roar = Math.max(e.roar, k * 0.8);
        this.anim(e, dt);
        continue;
      }
      // Then away down the hall and through the south stairs' door
      this.cheers.splice(i, 1);
      e.pose = null;
      const x = e.position.x < 8 ? 7.0 : 9.0;
      this.walkers.push({
        e,
        path: [V(x, 0, e.position.z + 0.5), V(x, 0, 26.8), V(8.0, 0, 30.5)],
        speed: 4.6 + Math.random() * 0.8,
        done: () => this.gone.add(e)
      });
    }
  }

  /**
   * The grenade: Tommy lobs it up the hall at the guard behind the north
   * table; he snatches it up and throws it back; Tommy throws it straight
   * back again — and it goes off at the guard's feet.
   */
  private updateDuel(dt: number): void {
    const D = this.duel;
    if (!D || D.done) return;
    // (the guard shot before they're both down behind their tables: no duel)
    if (D.on < 2) {
      if (!D.guard.alive && D.leg < 0) D.done = true;
      return;
    }
    this.anim(D.crew, dt);
    this.anim(D.guard, dt);
    D.t += dt;
    const legs: [number, Enemy, Enemy][] = [
      [1.5, D.crew, D.guard],
      [5.0, D.guard, D.crew],
      [8.4, D.crew, D.guard]
    ];
    const pp = this.player.position;
    for (let i = 0; i < legs.length; i++) {
      const [at, by, to] = legs[i];
      if (D.leg < i && D.t >= at) {
        if (!by.alive) {
          // Whoever was to throw it back is down: it goes off where it lies, by him
          if (D.leg < 0) {
            D.done = true;
            D.nade.visible = false;
            return;
          }
          if (!D.fizz) D.fizz = D.t + 0.6;
          break;
        }
        D.leg = i;
        D.from.copy(by.position).add(V(0, 1.4, 0));
        D.to.copy(to.position).add(V((Math.random() - 0.5) * 0.6, 0.1, (by === D.crew ? 1 : -1) * 0.8));
        D.nade.visible = true;
        this.ctx.audio.grenadePin();
        if (i > 0) this.ctx.audio.enemyShout(by.position.distanceTo(pp));
        by.faceToward(to.position, 1, 100);
        this.throwT.set(by, 0);
      }
    }
    // The thrower's arm: back, then over
    for (const e of [D.crew, D.guard]) {
      const t0 = this.throwT.get(e);
      if (t0 === undefined || t0 < 0) continue;
      const k = t0 + dt;
      this.throwT.set(e, k);
      if (k < 0.22) e.pose = { handL: V(-0.18, 1.5 + k * 1.5, 0.2), curl: 1 };
      else if (k < 0.4) e.pose = { handL: V(-0.15, 1.85, 0.2 - (k - 0.22) * 4), curl: 0.2 };
      else {
        e.pose = null;
        this.throwT.set(e, -1);
      }
    }
    if (D.leg >= 0) {
      const at = legs[D.leg][0];
      const k = Math.min(1, (D.t - at) / 1.6);
      D.nade.position.lerpVectors(D.from, D.to, k);
      D.nade.position.y += Math.sin(k * Math.PI) * 3.2;
      D.nade.rotation.x += dt * 12;
      if (k >= 1 && !this.beats.has(`bounce${D.leg}`)) {
        this.beats.add(`bounce${D.leg}`);
        this.ctx.audio.grenadeBounce(D.to.distanceTo(pp));
      }
    }
    // The last one (or one nobody's left to throw back): it goes off
    if ((D.leg === 2 && D.t > 8.4 + 2.2) || (D.fizz > 0 && D.t > D.fizz)) {
      D.done = true;
      D.nade.visible = false;
      const at = D.to.clone().setY(0.4);
      this.particles.explosion(at, 3.2);
      this.particles.sparks(at, V(0, 1, 0), 18);
      this.flashHall(at.clone().setY(1.4), 24, 6);
      this.ctx.audio.explosion(at.distanceTo(pp));
      this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - at.distanceTo(pp) / 30, 0, 0.8));
      // (him, or what's left of him if Ravi got to him first)
      const live = D.guard.alive;
      const where = live ? D.guard.position.clone() : D.guard.corpseBase();
      if (live || where.clone().setY(0).distanceTo(at.clone().setY(0)) < 3) {
        const dir = where.clone().sub(at).setY(0.8).normalize();
        if (live) this.killEnemy(D.guard, D.guard.position.clone().add(V(0, 1.0, 0)), dir, false, false, 'torso', 4.5);
        D.guard.launch(dir.clone().multiplyScalar(live ? 7 : 4).add(V(0, live ? 5 : 3, 0)));
      }
      this.decals.place('pool', V(at.x, 0.01, at.z), V(0, 1, 0), 1.6);
    }
  }

  // ------------------------------------------------------------- B-7

  /** A room's guards come for him when he comes into it (or shoots into it). */
  private updateRooms(): void {
    const p = this.player.position;
    const L = this.level;
    void p;
    if (this.thrownT >= 0) {
      this.thrownT += 1 / 60;
      // Into the wall: his torso there (or near enough, or time's up)
      const at = this.thrown!.corpseBase().setY(0);
      const to = L.thrown.to;
      if (!this.beats.has('slam') && (this.thrownT > 0.9 || at.distanceTo(V(to.x, 0, to.z)) < 0.85)) {
        this.beats.add('slam');
        const pp = this.player.position;
        this.ctx.audio.bodyThud(to.distanceTo(pp) * 0.5);
        this.ctx.audio.punchImpact(true);
        this.shake = Math.max(this.shake, 0.35);
        // His head and shoulders through the glass over the low wall, his back into the wall under it
        const pane = L.thrown.pane;
        if (!pane.broken) {
          const hitAt = V(THREE.MathUtils.clamp(to.x, pane.group.position.x - 2, pane.group.position.x + 2), 1.25, pane.group.position.z);
          this.shatterPane(pane, hitAt, L.thrown.n.clone().negate().setY(-0.15).normalize());
          this.ctx.audio.glassShatter(hitAt.distanceTo(pp));
        }
        this.decals.place('blood', to.clone(), L.thrown.n, 1.2, V(0.25, -1, 0), 1.6);
        this.spatter(to.clone().addScaledVector(L.thrown.n, 0.2), L.thrown.n.clone().setY(-0.2).normalize(), true);
      }
    }
  }

  /** The room's door is in (or he's shot into it): everyone in it scrambles. */
  private wakeRoom(i: number): void {
    if (this.woken.has(i)) return;
    this.woken.add(i);
    for (const s of this.taskers) {
      if (s.rg.room !== i || s.phase !== 'idle') continue;
      s.phase = 'startle';
      s.t = 0;
    }
    this.later(0.25, () => this.ctx.audio.enemyShout(4));
    this.later(0.6, () => this.ctx.audio.enemyShout(6));
  }

  /** On him, and staying on him: no wandering, no standing about. */
  private hunt(g: Guard, gap: [number, number] = [0.65, 1.05]): void {
    g.ai = this.makeAI(g.e);
    const box = this.level.rooms[g.room]?.box;
    g.ai.hunt(this.player.position, gap, box ? () => box.containsPoint(V(this.player.position.x, 1, this.player.position.z)) : null);
  }

  /**
   * The door comes in off its hinges straight into the man behind it: he's
   * taken off his feet and thrown back down the aisle, into the partition's
   * low wall, his head and shoulders through the glass over it.
   */
  private throwGuard(): void {
    if (!this.thrown || this.thrownT >= 0) return;
    const e = this.thrown;
    const L = this.level;
    this.thrownT = 0;
    const chest = e.position.clone().add(V(0, 1.25, 0));
    const dir = L.thrown.to.clone().sub(chest).setY(0.15).normalize();
    this.killEnemy(e, chest, dir, true, false, 'torso', 3);
    // Lifted off the floor by the door's face and flung flat out, legs coming up after him
    e.hurl(L.thrown.to, 15, 0.3, 2.5);
    const pp = this.player.position;
    this.ctx.audio.punchImpact(true);
    this.ctx.audio.bodyThud(chest.distanceTo(pp));
    this.ctx.audio.enemyScream(chest.distanceTo(pp));
    this.particles.bloodSpray(chest, dir, false, 0, 0.995);
  }

  // ------------------------------------------------------------- the rooms' people, at their tasks

  /**
   * One of a room's guards, at whatever he's doing when Ravi kicks the door
   * in: sat at a desk, reading in the aisle, at the vending machine, asleep
   * on a pallet. His gun's slung, or put down near him. Nobody shoots before
   * their door goes in.
   */
  private spawnTasker(rg: RoomGuard, i: number, special?: 'armchair' | 'dive'): void {
    const e = new Enemy(rg.pos, rg.yaw, 120 + i, { name: 'EC SECURITY' });
    armWithAK(e);
    const armour = i % 5 === 2;
    if (armour) e.wearArmour();
    const gd = this.addGuard(e, rg.room, GUARD_HP + (armour ? 2 : 0));
    if (rg.gun) e.hideWeapon();
    else if (rg.task !== 'patrol') e.slingWeapon(true);
    if (rg.sit) e.setSitting(true, true);
    e.setCalm();
    if (rg.prop) {
      const prop = this.makeProp(rg.prop);
      // A tray or a box is carried level in both hands (poseTask keeps it between them); the rest is in a fist
      if (rg.prop === 'tray' || rg.prop === 'box') e.root.add(prop);
      else e.holdProp(prop, 0.03, rg.prop === 'clipboard' || rg.prop === 'paper' ? 'L' : 'R');
      this.props.set(e, prop);
    }
    const t: Tasker = { rg, gd, special: special ?? null, phase: 'idle', t: Math.random() * 10, delay: 0.15 + Math.random() * 0.55, path: [], walk: 0 };
    this.taskers.push(t);
    this.poseTask(t, 0);
  }

  /** What he's holding at his task: made of a few boxes, held in his hand. */
  private makeProp(kind: PropKind): THREE.Object3D {
    const g = new THREE.Group();
    const m = (c: number, r = 0.6, em = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: r, emissive: em });
    const b = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material): void => {
      const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      o.position.set(x, y, z);
      g.add(o);
    };
    switch (kind) {
      case 'book':
        b(0.16, 0.22, 0.02, -0.08, 0, 0, m(0xf0ead8, 0.9));
        b(0.16, 0.22, 0.02, 0.08, 0, 0, m(0xf0ead8, 0.9));
        b(0.34, 0.235, 0.012, 0, 0, 0.014, m([0x7a1a1a, 0x1a3a6a, 0x2a5a2a][Math.floor(Math.random() * 3)], 0.7));
        g.rotation.x = -0.4;
        break;
      case 'mug':
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 12), m([0xd8d2c4, 0x2a4a7a, 0xa01a14][Math.floor(Math.random() * 3)], 0.4)));
        break;
      case 'phone':
        b(0.06, 0.2, 0.04, 0, 0, 0, m(0x141518, 0.4));
        break;
      case 'clipboard':
      case 'paper':
        b(kind === 'paper' ? 0.42 : 0.23, kind === 'paper' ? 0.3 : 0.32, 0.008, 0, 0, 0, m(kind === 'paper' ? 0xe8e4d8 : 0x8a6a4a, 0.8));
        if (kind === 'clipboard') b(0.21, 0.28, 0.004, 0, -0.01, 0.006, m(0xf4f0e6, 0.9));
        break;
      case 'tray':
        b(0.42, 0.02, 0.3, 0, 0, 0, m(0x2a2c30, 0.5));
        b(0.18, 0.02, 0.18, -0.06, 0.02, 0, m(0xd8d2c4, 0.5));
        b(0.12, 0.03, 0.12, -0.06, 0.04, 0, m(0xc8a040, 0.8));
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.03, 0.1, 10), m(0xc81a1a, 0.3)));
        g.children[g.children.length - 1].position.set(0.12, 0.06, 0);
        break;
      case 'box':
        b(0.45, 0.32, 0.38, 0, 0, 0, m(0xa47a4a, 0.9));
        b(0.46, 0.05, 0.39, 0, 0.0, 0, m(0xc8b890, 0.9));
        break;
      case 'cig':
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.08, 5), m(0xf4f0e6, 0.8)));
        b(0.01, 0.01, 0.01, 0, 0.04, 0, m(0x200000, 0.5, 0xff5a10));
        break;
      case 'torch':
        g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.2, 10), m(0x1a1a1a, 0.4)));
        b(0.03, 0.005, 0.03, 0, 0.1, 0, m(0xffffff, 0.2, 0xfff4d0));
        break;
    }
    return g;
  }

  private static _hl = new THREE.Vector3();
  /** A point in the world, in his own frame (for a hand to go to it). */
  private local(e: Enemy, p: THREE.Vector3): THREE.Vector3 {
    e.root.updateMatrixWorld();
    return e.root.worldToLocal(p.clone());
  }

  /**
   * His task, posed for this moment: the hands where the task has them, the
   * head on what he's doing, walking it if it's a walking task.
   */
  private poseTask(t: Tasker, dt: number): void {
    const e = t.gd.e;
    const rg = t.rg;
    const T = (t.t += dt);
    const s = rg.sit ? -0.42 : 0;
    const wave = (f: number, ph = 0): number => Math.sin(T * f + ph);
    const up = (f: number): number => Math.max(0, Math.sin(T * f));
    const look = rg.look ?? null;
    let pose: NonNullable<Enemy['pose']> | null = null;
    if (t.special === 'armchair') {
      pose = { handR: V(0.1, 1.72 + s, 0.08), handL: V(-0.1, 1.72 + s, 0.08), curl: 0.2, lean: 0.15 };
    } else
      switch (rg.task) {
        case 'watch':
          pose = { handR: V(0.15, 1.02 + s, -0.3), handL: V(-0.15, 1.0 + s, -0.28), curl: 0.3 };
          break;
        case 'type':
          pose = { handR: V(0.16, 1.22 + s + Math.abs(wave(13)) * 0.015, -0.42), handL: V(-0.16, 1.22 + s + Math.abs(wave(11, 1)) * 0.015, -0.42), curl: 0.15 };
          break;
        case 'phone':
          pose = { handR: V(0.13, 1.6, -0.06), handL: V(-0.13, 1.0, -0.08), curl: 0.85, head: new THREE.Euler(0.05, 0, 0.15) };
          e.speaking = up(0.7) > 0.2;
          break;
        case 'drink':
          pose = { handR: up(0.45) > 0.85 ? V(0.06, 1.5 + s, -0.16) : V(0.12, 1.15 + s, -0.3), handL: V(-0.12, 1.0 + s, -0.1), curl: 0.8 };
          break;
        case 'chat':
          pose = { handR: V(0.2 + wave(2.3) * 0.05, 1.18 + s + wave(3.1) * 0.08, -0.34), handL: V(-0.16, 1.02 + s, -0.18), curl: 0.3 };
          e.speaking = wave(0.6, rg.pos.x) > 0;
          break;
        case 'read':
          pose = { handR: V(0.1, 1.22 + s, -0.32), handL: V(-0.1, 1.22 + s, -0.32), curl: 0.6 };
          if (wave(0.3) > 0.96) pose.handL = V(-0.02, 1.3 + s, -0.33);
          break;
        case 'browse':
          pose = { handR: V(0.15, 1.6 + wave(0.9) * 0.15, -0.48), handL: V(-0.1, 1.02, -0.12), curl: 0.4 };
          break;
        case 'clipboard':
          pose = { handL: V(-0.1, 1.2, -0.3), handR: V(0.04 + wave(7) * 0.01, 1.24, -0.31), curl: 0.6 };
          break;
        case 'valve': {
          // Both hands on the wheel, turning it a quarter at a time
          const c = look ?? e.position.clone().add(V(0, 1.2, -0.5));
          const a = T * 1.1;
          const hR = this.local(e, c.clone().add(V(Math.cos(a) * 0.14, Math.sin(a) * 0.14, 0)));
          const hL = this.local(e, c.clone().add(V(Math.cos(a + Math.PI) * 0.14, Math.sin(a + Math.PI) * 0.14, 0)));
          pose = { handR: hR, handL: hL, curl: 0.9, lean: -0.08 };
          break;
        }
        case 'inspect':
          pose = { crouch: 0.75, handR: V(0.12, 0.85, -0.45 + wave(0.8) * 0.05), handL: V(-0.15, 0.7, -0.35), curl: 0.8 };
          break;
        case 'smoke':
          pose = { handR: up(0.35) > 0.9 ? V(0.04, 1.52 + s, -0.12) : V(0.18, 1.12 + s, -0.16), handL: V(-0.16, 1.0 + s, -0.04), curl: 0.6, lean: rg.sit ? 0 : 0.06 };
          break;
        case 'eat':
          pose = { handR: up(0.8) > 0.8 ? V(0.08, 1.48 + s, -0.18) : V(0.15, 1.2 + s, -0.4), handL: V(-0.15, 1.2 + s, -0.38), curl: 0.5 };
          break;
        case 'queue':
          pose = { handR: V(0.18, 1.05, -0.32), handL: V(-0.18, 1.05, -0.32), curl: 0.7 };
          if (wave(0.25) > 0.95) e.faceToward(e.position.clone().add(V(-1, 0, 0.3)), dt, 2);
          break;
        case 'vend':
          pose = { handR: V(0.1, 1.3 + (Math.floor(T * 1.5) % 3) * 0.06, -0.5), handL: V(-0.12, 1.0, -0.1), curl: 0.5 };
          break;
        case 'tv':
          pose = { handR: V(-0.06, 1.27, -0.16), handL: V(0.07, 1.24, -0.14), curl: 0.5 };
          break;
        case 'stack': {
          const k = up(0.6);
          pose = { handR: V(0.235, 1.05 + k * 0.45, -0.32 - k * 0.12), handL: V(-0.235, 1.05 + k * 0.45, -0.32 - k * 0.12), curl: 0.7 };
          break;
        }
        case 'nap':
          pose = { handR: V(0.12, 0.98 + s, -0.25), handL: V(-0.12, 0.98 + s, -0.22), curl: 0.2, head: new THREE.Euler(0.65, 0, 0.25) };
          break;
        case 'carry':
        case 'patrol': {
          // There and back along his path
          const path = rg.path!;
          const to = path[t.walk % path.length];
          const d = to.clone().sub(e.position).setY(0);
          if (d.length() < 0.15) t.walk++;
          else {
            e.position.addScaledVector(d.normalize(), Math.min(d.length(), (rg.task === 'patrol' ? 1.25 : 1.05) * dt));
            e.faceToward(to, dt, 4);
          }
          e.setWalk(0.45);
          if (rg.task === 'carry') pose = { handR: V(0.235, 1.05, -0.32), handL: V(-0.235, 1.05, -0.32), curl: 0.7 };
          break;
        }
      }
    if (pose) e.pose = pose;
    if (look && rg.task !== 'valve') e.setHeadLook(look);
    // The prop rides his hand; a mug or a cig goes where his hand does. A tray or a box sits level
    // between his two hands: the tray on his palms, its near edge in them; the box held by its sides
    const prop = this.props.get(e);
    if (prop && prop.parent === e.root && pose?.handR && pose.handL) {
      prop.position.copy(pose.handR).add(pose.handL).multiplyScalar(0.5);
      if (rg.prop === 'tray') prop.position.add(Level17Scene.trayAt);
      else prop.position.z -= 0.02;
    }
  }
  private static trayAt = new THREE.Vector3(0, 0.025, -0.09);

  /** The boot lands on a door or a grille: down it goes, and the room behind it wakes. */
  private kickIn(kd: KickDoor): void {
    if ((this.kickK.get(kd) ?? -1) >= 0) return;
    this.kickK.set(kd, 0);
    // The blood and the bullet holes on it go down with it (not left hanging in the doorway)
    kd.pivot.updateWorldMatrix(true, true);
    this.decals.adopt(new THREE.Box3().setFromObject(kd.pivot).expandByScalar(0.04), kd.pivot);
    const at = this.kickAim.get(kd)!;
    const { audio } = this.ctx;
    audio.kickImpact();
    if (kd.kind === 'door') audio.stairDoorBang();
    else {
      audio.ventRattle(0);
      audio.magStrike();
    }
    this.shake = Math.max(this.shake, kd.kind === 'door' ? 0.6 : 0.35);
    this.particles.concreteChips(at, kd.n.clone().negate(), 0x8a8a84);
    this.particles.dust(at.clone().addScaledVector(kd.n, -0.6), 0.8, 0.6);
    if (kd.room >= 0) {
      this.wakeRoom(kd.room);
      // Busting in on a room of them: the music, on the boot
      if (this.guards.some((g) => g.room === kd.room && g.e.alive)) this.fightMusic(true);
      // Dying in there puts him back at this door, the room as it was
      const rank = ORDER.indexOf(kd.room) + 1;
      if (rank > this.checkpoint) this.checkpoint = rank;
      // The offices: the door goes straight into the man stood behind it
      if (kd.room === 2 && this.thrown) this.throwGuard();
      if (kd.room === 5) this.setObjective('');
    }
  }

  /**
   * Each of them, from his task to his gun: a start, a look at the door,
   * whatever was in his hand dropped; up out of the seat; to his gun where
   * he left it and a grab at it, or his own off his back — some down behind
   * something first. Then they're hunting him.
   */
  private updateTaskers(dt: number): void {
    for (const s of this.taskers) {
      const e = s.gd.e;
      if (!e.alive) {
        this.dropProp(e);
        continue;
      }
      if (s.phase === 'fight') continue;
      if (s.phase === 'idle') {
        if (e.root.visible || s.rg.task === 'patrol' || s.rg.task === 'carry') {
          this.poseTask(s, dt);
          e.update(dt);
        }
        continue;
      }
      const door = this.roomDoor.get(s.rg.room)?.at ?? this.player.position;
      s.t += dt;
      switch (s.phase) {
        case 'startle':
          e.setHeadLook(door.clone().add(V(0, 1.4, 0)));
          e.speaking = false;
          if (s.t < dt * 1.5) {
            e.flinch(0.7);
            e.setScared();
          }
          if (s.t > s.delay * 0.5) this.dropProp(e);
          if (s.t >= s.delay) {
            s.t = 0;
            if (s.rg.task === 'patrol') {
              this.fight(s);
              break;
            }
            if (s.rg.sit) {
              e.setSitting(false);
              e.pose = s.special === 'armchair' ? { lean: -0.2 } : null;
              s.phase = 'rise';
            } else {
              e.pose = null;
              this.afterRise(s);
            }
          }
          break;
        case 'rise':
          if (e.standing || s.t > 0.55) {
            s.t = 0;
            e.pose = null;
            this.afterRise(s);
          }
          break;
        case 'go': {
          const to = s.path[0];
          const d = to.clone().sub(e.position).setY(0);
          if (d.length() < 0.12) {
            s.path.shift();
            if (!s.path.length) {
              s.t = 0;
              e.setWalk(0);
              e.setRun(false);
              s.phase = s.special === 'dive' ? 'duck' : 'grab';
            }
          } else {
            e.position.addScaledVector(d.normalize(), Math.min(d.length(), 4.4 * dt));
            e.faceToward(to, dt, 14);
            e.setWalk(1);
            e.setRun(true);
          }
          break;
        }
        case 'grab': {
          const gun = s.rg.gun!;
          const reach = gun.getWorldPosition(new THREE.Vector3());
          e.faceToward(reach, dt, 14);
          const k = Math.sin(Math.min(1, s.t / 0.42) * Math.PI);
          const low = reach.y < 0.6;
          e.pose = { crouch: low ? k * 0.6 : k * 0.2, handR: V(0.12, low ? 0.9 - k * 0.3 : 0.95, -0.3 - k * 0.25), curl: 0.6 };
          if (s.t > 0.21 && gun.visible) {
            gun.visible = false;
            e.showWeapon();
            this.ctx.audio.magStrike();
          }
          if (s.t > 0.42) this.fight(s);
          break;
        }
        case 'unsling':
          e.faceToward(door, dt, 10);
          if (s.t > 0.3) {
            e.slingWeapon(false);
            this.fight(s);
          }
          break;
        case 'duck':
          // Down behind whatever's nearest, the gun off his back, then up
          e.pose = { crouch: 0.85 };
          e.faceToward(door, dt, 8);
          if (s.t > 0.5) e.slingWeapon(false);
          if (s.t > 1.0) {
            e.pose = null;
            this.fight(s);
          }
          break;
      }
      e.update(dt);
    }
    // What they dropped, falling
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.v.y -= 9.8 * dt;
      f.o.position.addScaledVector(f.v, dt);
      f.o.rotation.x += f.spin * dt;
      f.o.rotation.z += f.spin * 0.6 * dt;
      if (f.o.position.y <= f.floor) {
        f.o.position.y = f.floor;
        this.ctx.audio.magStrike();
        this.falling.splice(i, 1);
      }
    }
  }

  /** On his feet: for his gun where he left it, or his own off his back (some get down first). */
  private afterRise(s: Tasker): void {
    const e = s.gd.e;
    if (s.special === 'dive') {
      s.path = [V(20.12, 0, 2.3)];
      s.phase = 'go';
    } else if (s.rg.gun && s.rg.gunAt) {
      s.path = [s.rg.gunAt.clone()];
      s.phase = 'go';
    } else if (Math.random() < 0.35) {
      s.phase = 'duck';
    } else s.phase = 'unsling';
    e.setHeadLook(null);
  }

  /** Whatever's in his hand, let go of: off out of it, to the floor. */
  private dropProp(e: Enemy): void {
    const o = this.props.get(e);
    if (!o) return;
    this.props.delete(e);
    o.updateWorldMatrix(true, false);
    const p = o.getWorldPosition(new THREE.Vector3());
    const q = o.getWorldQuaternion(new THREE.Quaternion());
    this.scene.attach(o);
    o.position.copy(p);
    o.quaternion.copy(q);
    this.falling.push({ o, v: V((Math.random() - 0.5) * 1.5, 1.2, (Math.random() - 0.5) * 1.5), spin: (Math.random() - 0.5) * 12, floor: 0.03 });
  }

  private fight(s: Tasker): void {
    s.phase = 'fight';
    const e = s.gd.e;
    e.pose = null;
    e.setHeadLook(null);
    e.setSerious();
    e.speaking = false;
    e.slingWeapon(false);
    this.hunt(s.gd, s.rg.room === 5 ? [0.8, 1.25] : [0.7, 1.1]);
  }

  private makeAI(e: Enemy): EnemyAI {
    return new EnemyAI(e, {
      player: this.player,
      waypoints: this.level.waypoints,
      occluders: this.level.occluders,
      colliders: this.level.colliders,
      bus: this.ctx.bus,
      audio: this.ctx.audio,
      enemyFire: (x) => this.enemyFire(x)
    });
  }

  private reachCheckpoint(n: number): void {
    n = Math.min(4, n);
    if (n > this.checkpoint) this.checkpoint = n;
  }

  /** The lounge quiet: Sanjay on the radio — the boss isn't on this floor. */
  private updateEnd(): void {
    if (this.stage === 'end' || !this.player.alive) return;
    if (!this.woken.has(5)) return;
    if (this.guards.some((g) => g.room === 5 && g.e.alive)) return;
    this.stage = 'end';
    this.stageT = 0;
    this.setObjective('');
    this.ctx.audio.radioChirp(0);
    window.setTimeout(() => {
      this.dialogue.play(
        [
          { speaker: 'SANJAY (RADIO)', text: 'Ravi — it\'s Sanjay. He\'s not in the B rooms. None of them.', pitch: 0.92 },
          { speaker: 'SANJAY (RADIO)', text: 'Somebody saw him on the stairs — he\'s going up. The roof. His jet!', pitch: 0.92 },
          { speaker: 'SANJAY (RADIO)', text: 'Get up there. We\'re right behind you.', pitch: 0.92 }
        ],
        () => {
          // The way up: the fire door behind the lounge, its lock thrown — he walks out through it
          this.exitOpen = true;
          this.setObjective('THROUGH THE BACK DOOR — UP TO THE ROOF');
        }
      );
    }, 900);
  }

  /** The back door to the roof stairs: opens as he comes to it (once Sanjay's called it); through it, the level's done. */
  private updateExit(dt: number): void {
    if (!this.exitOpen || this.exitDone) return;
    const d = this.level.roofDoor;
    const pp = this.player.position;
    const near = Math.abs(pp.x - d.at.x) < 2.6 && pp.z > d.at.z - 3 && pp.z < d.at.z + 3.2;
    const k = this.doorK.get(d) ?? 0;
    const next = THREE.MathUtils.clamp(k + (near ? dt * 2.2 : -dt * 1.2), 0, 1);
    if (next !== k) {
      if (k === 0 && next > 0) this.ctx.audio.doorOpen();
      this.setDoor(d, next);
    }
    if (!this.player.alive || !this.level.roofExit.containsPoint(pp)) return;
    this.exitDone = true;
    this.setObjective('');
    this.fadeEl.style.transition = 'opacity 1.2s';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    window.setTimeout(() => this.ctx.bus.emit(Events.Level17Complete), 1500);
  }

  // ------------------------------------------------------------- deaths

  protected absorbHit(enemy: Enemy, point: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null, part: string): boolean {
    const g = this.guardOf.get(enemy);
    if (!g || shooter !== null || part === 'head') return false;
    g.hp--;
    if (g.hp <= 0) return false;
    // Hit, still up: he jerks, he bleeds, he's angrier
    enemy.flinch(1);
    this.spatter(point, dir, false);
    this.ctx.audio.fleshHit();
    this.ctx.bus.emit(Events.HitMarker, { lethal: false });
    this.wakeRoom(g.room);
    return true;
  }

  protected killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    hitPart?: string,
    impulseScale = 1,
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    if (!enemy.alive) return;
    enemy.pose = null;
    // (the Uzis throw a man about: every round in a stream is a shove)
    enemy.die(point, dir, this.world, hitPart === 'head' ? 'head' : 'torso', byPlayer ? impulseScale * 1.4 : impulseScale, opts);
    if (byPlayer) this.ctx.bus.emit(Events.HitMarker, { lethal: true });
    const g = this.guardOf.get(enemy);
    if (g) {
      g.ai?.dispose();
      g.ai = null;
    }
    this.ctx.bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: 0, headshot, by: byPlayer ? 'RAVI' : 'THE CREW' });
  }

  // ------------------------------------------------------------- the frame

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    const p = this.player;
    const a = this.arsenal;
    // Under the loading card, his weapons being drawn out once each (see render): the world waits
    if (this.warmLeft > 0) {
      input.endFrame();
      return;
    }
    this.t += dt;
    this.stageT += dt;
    this.animated.clear();
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at > this.t) continue;
      const fn = this.timers[i].fn;
      this.timers.splice(i, 1);
      fn();
    }
    const playable = p.alive && !this.dead && this.stage !== 'arrive' && (this.stage !== 'end' || (this.exitOpen && !this.exitDone));
    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    // The bars and the frozen camera only while a cutscene actually has him (they can't be left on)
    const cut = this.stage === 'arrive' || (this.stage === 'kick' && this.beats.has('kicked') && !this.beats.has('talked'));
    if (!cut && this.climbT < 0 && this.pickT < 0 && p.cinematic) p.cinematic = false;
    this.updatePickup(dt);
    this.letterbox.classList.toggle('open', !cut);
    const free = playable && !cut && input.pointerLocked && this.climbT < 0 && this.pickT < 0;

    // The knife, F, as everywhere
    const grab = this.guards.filter((g) => g.e.alive && g.ai).map((g) => g.e);
    this.stepTakedown(dt, grab, free && !a.reloading && this.uzis.reloadT < 0 && !this.doorKick.engaged && !this.nadeVm.busy, (on) => this.hud.setTakedownHint(on));
    // T: a grenade, if he's got one
    if (input.wasPressed('KeyT') && free && this.hasGuns && !this.inTakedown && !this.doorKick.engaged && !this.nadeVm.busy && !a.reloading && this.uzis.reloadT < 0) {
      if (a.takeGrenade()) {
        this.nadeVm.start();
        this.hud.setGrenades(a.grenades);
      } else this.ctx.audio.dryFire();
    }
    // The guns: his own (1-3, the wheel) or the Uzis (5); stowed until he's taken the Uzis
    // G: a can of Deadbull
    if (input.wasPressed('KeyG') && free && this.hasGuns && !a.reloading && this.uzis.reloadT < 0 && !this.inTakedown && !this.doorKick.engaged && !this.nadeVm.busy) this.drink.start();
    if (!p.alive) this.drink.abort();
    const busy = !this.hasGuns || cut || this.inTakedown || this.doorKick.engaged || this.nadeVm.busy || this.climbT >= 0 || this.drink.engaged;
    a.preUpdate(dt, input, { canSwitch: free && this.hasGuns, busy });
    const uzisOut = a.knifeActive && a.side === 'uzis';
    const blasterOut = a.knifeActive && a.side === 'blaster';
    const aiming = !busy && !uzisOut && !blasterOut && input.rightHeld && free && !a.reloading && !a.switching;
    p.aiming = aiming;

    if (this.stage === 'arrive') this.updateArrival(dt);
    p.update(dt, this.level.colliders);
    this.holdTakedown();
    this.doorKick.update(dt);
    this.doorKick.applyCamera(p);
    this.updateClimb(dt);
    this.updateRunners(dt);
    this.updateNades(dt);
    if (this.stage === 'kick' || this.sanjay) this.updateKick(dt);
    this.updateWalkers(dt);
    this.updateStairs(dt);
    this.updateHallway(dt);
    this.updateRooms();
    this.updateTaskers(dt);
    this.updateVats(dt);
    this.updateVent(dt);
    this.updateForklift(dt);
    this.updateUse();
    this.updateDoors(dt);
    this.updateEnd();
    this.updateExit(dt);
    this.updateFightMusic(dt);

    // Everyone in B-7 (those out of sight and not yet after him aren't animated)
    for (const g of this.guards) {
      g.ai?.update(dt);
      if (!g.ai && g.e.alive) continue;
      if (!g.e.alive && g.e.settled && !g.e.root.visible) continue;
      this.tick(g.e, dt);
    }
    if (this.thrown) this.tick(this.thrown, dt);
    for (const c of this.corpses) if (c.root.visible || !c.settled) c.update(dt);
    this.updateSight(dt);

    // Firing: the Uzis, or whichever of his own is in his hands
    const canFire = free && this.hasGuns && !busy && !this.dialogue.isActive && this.stage !== 'kick';
    this.uzis.shown = uzisOut && a.knifeStow < 0.6 && !busy && p.alive;
    this.updateGuns(dt, canFire && uzisOut && a.knifeStow < 0.15);
    this.acidArm.stow = blasterOut && !busy && p.alive ? a.knifeStow : 1;
    this.grabArm.stow = this.acidArm.stow;
    this.updateAcid(dt, canFire && blasterOut && a.knifeStow < 0.15);
    this.updateGrab(dt, canFire && blasterOut && a.knifeStow < 0.15);
    this.updateAlienReticle(dt, blasterOut && a.knifeStow < 0.5 && p.alive && !busy);
    this.updateFlyers(dt);
    this.updateMelting(dt);
    this.drink.update(dt, p);
    const speed = p.currentSpeed;
    this.uzis.update(dt, { dx: 0, dy: 0 }, this.t * (5 + speed * 1.4), speed);
    a.updateViewmodels(dt, aiming);
    if (!uzisOut && !a.knifeWanted) {
      const fired = a.updateFire(dt, input, canFire, (r, m, re) => this.hud.setAmmo(r, m, re));
      if (fired) this.ctx.bus.emit(Events.Sound, { position: p.position.clone(), radius: 30, kind: 'gunshot' });
      if (!a.switching) this.hud.setAmmo(...a.ammoReadout());
    } else if (uzisOut) this.updateAmmoHud();
    this.hud.setAmmoShown(this.hasGuns && !blasterOut && !this.drink.engaged);
    this.hud.setAiming(a.aimBlend > 0.5 || this.alienOn);
    this.nadeVm.update(dt);
    this.updateGrenades(dt);
    this.reticle.classList.toggle('on', uzisOut && this.uzis.raise > 0.5 && p.alive && !this.inTakedown);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.ring.classList.toggle('hit', this.hitFlash > 0);
    this.crosshairEl?.classList.toggle('hit', this.hitFlash > 0);

    // The camera: the sights' zoom, the takedown's lens, and the shake
    const targetFov = 74 - 10 * this.takedownCinema - a.zoomFov;
    this.hud.setCinematic(this.takedownCinema > 0.5, false);
    if (Math.abs(p.camera.fov - targetFov) > 0.01) {
      p.camera.fov = targetFov;
      p.camera.updateProjectionMatrix();
    }
    if (this.shake > 0) {
      p.camera.position.x += (Math.random() - 0.5) * this.shake * 0.06;
      p.camera.position.y += (Math.random() - 0.5) * this.shake * 0.06;
      this.shake = Math.max(0, this.shake - dt * 3);
    }
    // The lounge's camera feeds, one redrawn every tenth of a second while they can be seen
    this.feedT += dt;
    if (this.feedT > 0.1 && this.seeing.has('lounge')) {
      this.feedT = 0;
      const f = this.level.lounge.feeds[this.feedK++ % this.level.lounge.feeds.length];
      drawFeed(f.g, f.k, this.t);
      f.tex.needsUpdate = true;
    }
    this.updateLife(dt);
    this.updatePapers(dt);
    for (const f of this.level.flickering) f.update(dt);
    this.dialogue.update(dt);
    // A line played straight through: on to the next a beat after it's all out
    if (this.dlgAuto && this.dialogue.isActive && !this.dialogue.typing) {
      this.dlgHold += dt;
      if (this.dlgHold > 1.15) {
        this.dlgHold = 0;
        this.dialogue.advance();
      }
    } else this.dlgHold = 0;
    this.hud.setHealth(p.health, p.regenProgress);
    for (const g of this.level.glassPanes) g.update(dt);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.goo.orange.update(dt);
    this.goo.green.update(dt);
    this.updateBreakables(dt);
    this.updateShocks(dt);
    this.updateLostGun(dt);
    if (this.broken.length) {
      this.staticT -= dt;
      if (this.staticT <= 0 && (this.seeing.has('sec') || this.seeing.has('lounge') || this.seeing.has('canteen'))) {
        this.staticT = 0.07;
        this.drawStatic();
      }
    }
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    input.endFrame();
  }

  // ------------------------------------------------------------- grenades

  /** A grenade going off: everyone near it down, those further off flinching, the room woken. */
  private explode(at0: THREE.Vector3): void {
    const at = at0.clone();
    if (at.y < 0.3) at.y = 0.3;
    const p = this.player;
    this.particles.explosion(at, 3.2);
    this.particles.sparks(at, V(0, 1, 0), 18);
    this.flashHall(at.clone().setY(1.4), 24, 7);
    const dist = at.distanceTo(p.camera.position);
    this.ctx.audio.explosion(dist);
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - dist / 30, 0, 1));
    this.decals.place('pool', V(at.x, 0.01, at.z), V(0, 1, 0), 1.6);
    this.paperHit(at, 14);
    for (const tb of this.level.tables) {
      if (tb.gone) continue;
      const dx = Math.max(0, Math.abs(at.x - tb.at.x) - 1.2);
      const dz = Math.max(0, Math.abs(at.z - tb.at.z) - 0.45);
      if (Math.hypot(dx, dz) < 1.6) this.wreckTable(tb, at);
    }
    for (const v of this.level.vats) if (!v.broken && Math.hypot(at.x - v.at.x, at.z - v.at.z) < 3) this.breakVat(v, V(v.at.x, 1.2, v.at.z), V(v.at.x - at.x, 0, v.at.z - at.z).normalize());
    for (const g of this.guards) {
      const e = g.e;
      if (!e.alive) continue;
      const d = Math.hypot(e.position.x - at.x, e.position.z - at.z);
      if (d > 6) continue;
      if (d > 4) {
        e.flinch(1);
        continue;
      }
      const away = V(e.position.x - at.x, 0, e.position.z - at.z);
      if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
      away.normalize();
      this.killEnemy(e, e.position.clone().add(V(0, 1.0, 0)), away.clone().setY(0.6).normalize(), true, false, 'torso', 4);
      e.launch(away.multiplyScalar(6 - d).add(V(0, 4, 0)));
    }
    const rr = regionAt(at);
    const room = this.level.rooms.findIndex((r) => r.box.containsPoint(V(at.x, 1, at.z)));
    if (room > 0 && rr) this.wakeRoom(room);
    const pd = Math.hypot(p.position.x - at.x, p.position.z - at.z);
    if (pd < 3.2 && p.alive) {
      p.hit('A GRENADE', at);
      if (pd < 2) p.hit('A GRENADE', at);
    }
  }

  private updateGrenades(dt: number): void {
    const a = this.arsenal;
    const p = this.player;
    if (p.alive) {
      const room = 6 - a.grenades;
      if (room > 0) {
        const n = this.grenades.pickUp(p.position, room);
        if (n > 0) {
          a.addGrenades(n);
          this.hud.setGrenades(a.grenades);
          this.ctx.audio.itemGet();
        }
      }
    }
    this.grenades.update(dt);
  }

  // ------------------------------------------------------------- the place alive

  /**
   * The rest of the floor going on round him: the hallway's beacons turning,
   * the fighting elsewhere in the building, steam out of a valve in the
   * boiler room, a broken fitting spitting sparks, the canteen telly, the
   * warehouse lamps swinging on their cables.
   */
  private updateLife(dt: number): void {
    const L = this.level;
    const pp = this.player.position;
    for (const [i, b] of L.beacons.entries()) {
      const a = this.t * 4.2 + i * 1.7;
      b.spin.rotation.y = a;
      b.light.intensity = 0.4 + 2.4 * Math.pow(Math.max(0, Math.cos(a)), 4);
    }
    // Far off: the rest of the floor's fight
    this.ambT -= dt;
    if (this.ambT <= 0 && this.stage !== 'arrive') {
      // (a burst of gunfire somewhere else in the building every so often, now and then a blast; nothing else)
      this.ambT = 7 + Math.random() * 9;
      const far = 40 + Math.random() * 25;
      if (Math.random() < 0.85) {
        const n = 3 + Math.floor(Math.random() * 5);
        for (let k = 0; k < n; k++) this.later(k * (0.08 + Math.random() * 0.06), () => this.ctx.audio.enemyGunshot(far));
      } else this.ctx.audio.explosion(far + 15);
    }
    // Steam, sparks, while they can be seen
    this.steamT -= dt;
    if (this.steamT <= 0) {
      this.steamT = 0.12;
      if (this.seeing.has('boil')) for (const s of L.steam) this.particles.smokeColumn(s, 0.25, 0.25);
    }
    this.sparkT -= dt;
    if (this.sparkT <= 0) {
      this.sparkT = 1.2 + Math.random() * 3.5;
      if (this.seeing.has('h1'))
        for (const s of L.sparks) {
          this.particles.electricSparks(s, 8);
          this.flashHall(s, 2.5, 2.5);
        }
    }
    if (this.seeing.has('canteen')) {
      this.tvT -= dt;
      if (this.tvT <= 0) {
        this.tvT = 0.2;
        drawTV(L.tv.g, this.t);
        L.tv.tex.needsUpdate = true;
      }
    }
    if (this.seeing.has('stores')) for (const [i, o] of L.sway.entries()) {
      o.rotation.x = Math.sin(this.t * 0.9 + i) * 0.05;
      o.rotation.z = Math.sin(this.t * 0.7 + i * 2.1) * 0.04;
    }
  }

  // ------------------------------------------------------------- paper

  /**
   * Shot into paperwork: sheets thrown up off the desk, the floor, out of the
   * binders, tumbling and see-sawing down. A few dozen at once at most, one
   * draw call; they lie where they land a while, then go.
   */
  private paperT = 0;
  private paperLive = true;
  private paperHit(at: THREE.Vector3, n = 0): void {
    // Only the records room (shelves of files from floor to ceiling) throws up a storm of it;
    // anywhere else a round through paperwork sends up a sheet or two, a beat apart
    const records = regionAt(Level17Scene.tmp.copy(at).setY(1))?.name === 'rec';
    if (!records) {
      if (this.t - this.paperT < 0.15) return;
      this.paperT = this.t;
    }
    if (!n) {
      // Near any paper?
      const key = (x: number, z: number): string => `${Math.floor(x)},${Math.floor(z)}`;
      let near = 0;
      for (let dx = -1; dx <= 1; dx++)
        for (let dz = -1; dz <= 1; dz++)
          for (const s of this.paperGrid.get(key(at.x + dx, at.z + dz)) ?? []) if (s.distanceToSquared(at) < 0.8 * 0.8) near++;
      if (!near) return;
      n = Math.min(8, 2 + Math.floor(Math.random() * 3) + Math.floor(near / 2));
    }
    if (!records) n = Math.min(n, n > 4 ? 4 : 2);
    this.paperLive = true;
    for (let i = 0; i < n; i++) {
      const sh = this.sheets[this.sheetNext];
      this.sheetNext = (this.sheetNext + 1) % this.sheets.length;
      sh.p.copy(at).add(V((Math.random() - 0.5) * 0.3, 0.05 + Math.random() * 0.1, (Math.random() - 0.5) * 0.3));
      const out = n > 6 ? 5 : 2.2;
      sh.v.set((Math.random() - 0.5) * out, 1.8 + Math.random() * 2.4, (Math.random() - 0.5) * out);
      sh.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      sh.w.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 14);
      sh.life = records ? 18 + Math.random() * 8 : 7 + Math.random() * 3;
      sh.down = false;
      sh.ph = Math.random() * 6;
    }
  }

  private updatePapers(dt: number): void {
    const m = Level17Scene.tmpM;
    const q = Level17Scene.tmpQ;
    const e = Level17Scene.tmpE;
    const one = Level17Scene.one;
    // (nothing in the air or on the floor: nothing to do)
    if (!this.paperLive) return;
    let live = 0;
    for (let i = 0; i < this.sheets.length; i++) {
      const s = this.sheets[i];
      if (s.life <= 0) {
        this.paperMesh.setMatrixAt(i, Level17Scene.zero);
        continue;
      }
      live++;
      s.life -= dt;
      if (!s.down) {
        // Up, then the slow see-saw down: air on a flat sheet
        s.v.y = Math.max(s.v.y - 9.8 * dt, -0.55);
        s.v.x *= Math.pow(0.25, dt);
        s.v.z *= Math.pow(0.25, dt);
        if (s.v.y < 0) {
          s.v.x += Math.cos(this.t * 4 + s.ph) * dt * 1.6;
          s.v.z += Math.sin(this.t * 3.3 + s.ph) * dt * 1.6;
        }
        s.p.addScaledVector(s.v, dt);
        s.r.x += s.w.x * dt;
        s.r.y += s.w.y * dt;
        s.r.z += s.w.z * dt;
        s.w.multiplyScalar(Math.pow(0.4, dt));
        if (s.p.y <= 0.006) {
          s.p.y = 0.006 + (i % 7) * 0.0015;
          s.down = true;
          s.r.set(-Math.PI / 2, 0, Math.random() * 6);
        }
      }
      const fade = Math.min(1, s.life / 1.5);
      e.set(s.r.x, s.r.y, s.r.z);
      q.setFromEuler(e);
      one.setScalar(fade);
      m.compose(s.p, q, one);
      this.paperMesh.setMatrixAt(i, m);
    }
    this.paperMesh.count = this.sheets.length;
    this.paperMesh.visible = live > 0;
    this.paperLive = live > 0;
    this.paperMesh.instanceMatrix.needsUpdate = true;
  }

  /** One true the first frame past  /** One true the first frame past `at` seconds into the stage. */
  private beat(name: string, at: number): boolean {
    if (this.beats.has(name) || this.stageT < at) return false;
    this.beats.add(name);
    return true;
  }

  private tick(e: Enemy, dt: number): void {
    e.update(dt);
    if (!e.alive && e.settled && !this.pooled.has(e)) {
      this.pooled.add(e);
      this.poolUnder(e);
    }
  }

  // ---------------------------------------------------------------- input

  private onClick(): void {
    if (this.dead) {
      this.ctx.bus.emit(Events.RestartLevel17, { checkpoint: this.checkpoint });
      return;
    }
    if (this.dialogue.isActive) this.dialogue.advance();
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dead) {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') this.ctx.bus.emit(Events.RestartLevel17, { checkpoint: this.checkpoint });
      return;
    }
    if (this.dialogue.isActive && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) this.dialogue.advance();
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    if (this.warmLeft > 0) {
      this.parade(this.warmLeft--);
      return;
    }
    renderer.render(this.scene, this.player.camera);
  }

  /**
   * Under the loading card: each frame a different weapon drawn out in his
   * hands and drawn on screen for real — the pistol, the quad, the AK, the
   * Uzis mid-reload, the acid arm, the can, a grenade — so the first time he
   * pulls any of them out in play costs nothing. Then all put back as it was.
   */
  private parade(left: number): void {
    const a = this.arsenal;
    const p = this.player;
    const R = this.ctx.engine.renderer;
    const step = this.warmFrames - left;
    const guns = ['pistol', 'shotgun', 'rifle'] as const;
    // (the grenade's pin and throw kept quiet: it's only being drawn)
    const nade = this.nadeVm as unknown as { onPin: (() => void) | null; onRelease: ((p: THREE.Vector3) => void) | null };
    const pin = nade.onPin;
    const release = nade.onRelease;
    nade.onPin = null;
    nade.onRelease = null;
    for (const v of a.all) v.stow = 1;
    this.uzis.shown = false;
    this.acidArm.stow = 1;
    this.grabArm.stow = 1;
    if (step < 3) a.vm(guns[step]).stow = 0;
    else if (step === 3) {
      this.uzis.shown = true;
      this.uzis.raise = 1;
      this.uzis.reloadT = DualUziViewmodel.RELOAD * 0.5;
    } else if (step === 4) this.acidArm.stow = this.grabArm.stow = 0;
    else if (step === 5) this.drink.start(true);
    else if (step === 6) this.nadeVm.start();
    p.camera.updateMatrixWorld(true);
    a.updateViewmodels(0.016, false);
    this.uzis.update(0.016, { dx: 0, dy: 0 }, 0, 0);
    this.acidArm.update(0.016, p);
    this.grabArm.update(0.016, p);
    this.drink.update(0.016, p);
    this.nadeVm.update(0.016);
    R.render(this.scene, p.camera);
    nade.onPin = pin;
    nade.onRelease = release;
    if (left === 1) {
      // Everything back as it was before the card comes down
      for (const v of a.all) v.stow = 1;
      if (this.hasGuns) a.held.stow = a.knifeActive ? 1 : 0;
      this.uzis.reloadT = -1;
      this.uzis.shown = this.hasGuns;
      this.uzis.raise = this.hasGuns ? 1 : 0;
      this.acidArm.stow = 1;
      this.grabArm.stow = 1;
      this.drink.abort();
      this.nadeVm.abort?.();
      this.uzis.update(0, { dx: 0, dy: 0 }, 0, 0);
      this.acidArm.update(0, p);
      this.grabArm.update(0, p);
      this.drink.update(0, p);
      this.nadeVm.update(0);
      this.particles.clear();
    }
  }
}
