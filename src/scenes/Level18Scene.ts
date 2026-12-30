import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import {
  Level18Builder, FH, A, SH, ROOM_Y, CROWN_Y, LIFT_MIN, EV, type Level18Data, type Lift, type LiftId, type Door
} from '../environment/Level18Builder';
import { Y20, Y21, type Grille } from '../environment/Level18Vents';
import { LIFT_W, RAIL_H, drawLiftScreen, drawScreenText, codeBoardCanvas, canvasTex, explosiveBarrel, discoRig, type DiscoRig } from '../environment/Level18Props';
import { Arsenal, loadoutFor } from '../entities/Arsenal';
import { CameraFX } from '../core/CameraFX';
import { GrenadeThrow, Grenades } from '../entities/Grenades';
import { hideInventory } from '../ui/InventoryUI';
import { CombatScene } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FanLight } from '../fx/FanLight';
import { LightBudget, type Lamp } from '../fx/LightBudget';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { EnemyAI } from '../entities/EnemyAI';
import { armWithAK } from '../entities/AkModel';
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { AlienBlaster } from '../entities/AlienBlaster';
import { GlowShots, KIND_GLOW, Droplets } from '../entities/AlienCreatures';
import { GrabTongue } from '../entities/GrabTongue';
import { ManGrabber } from './ManGrabber';
import { puddleMaterial } from '../fx/AcidPuddle';
import { rocketLauncher } from '../entities/General';
import { FPSHUD } from '../ui/FPSHUD';
import { AlienReticle } from '../ui/AlienReticle';

/**
 * Level 18 (part 1) — THE LIFT LOBBY. The boss has gone up Calamity Company's
 * tower, and the only way after him is its lift shaft: a concrete well
 * twenty-two levels high, lost in its own haze, nine open works lifts in a
 * grid, each hung on four wires, a gap in each one's rail where you get on.
 * A lift's buttons only answer where the way is: he goes where the shaft lets
 * him. Calamity Company coming down past him on one; his lift jammed, a barrel
 * coming over a ledge far above, and seconds to get across to the next; that
 * one hit and stalled at level 7, the way on through its corridor; a machine
 * gun coming down past him; the next lift locked by a keypad, and down to the
 * site office for its code; stopped under a room they swing out of on ropes;
 * a laser in a doorway over his lift, and across to the next before it cuts
 * its wires; two of them coming down the wires at him; the crew partying on
 * their own lift, who put a rocket into the last of Calamity Company's; a
 * footbridge being hung across the shaft, no lift getting past it, and the way
 * round: a store whose door won't budge, its vent, the tower's air shaft,
 * floating up it past the fans, the fan room; and from there the east lift,
 * the middle one beside it, and all the way up into the control cab.
 *
 * Everything he had in the B wing he still has: his own three guns, the
 * Uzis, the alien arms, grenades, the knife, the Deadbull.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UZI_RATE = 20;
const UZI_MAG = 50;
const ACID = KIND_GLOW.acid;
const ACID_GREEN = new THREE.Color(0x8cff2a);
const ACID_GLOW = new THREE.Color(0x2f8a08);
const LIFT_SPEED = 2.2;
/** The tower's machinery, humming under the whole level. */
const HUM_LEVEL = 0.5;
/** A drop of more than this and he doesn't get up from it. */
const FALL_KILL = 6.5;
/** The top of the north-west lift's run, the north lift waiting beside it, locked. */
const NW_TOP = 11 * FH;
/** The site office's level: down there for the north lift's code. */
const CODE_Y = EV.code * FH;
/** Where they stop the north lift: short of level 14, the swing room's floor across the shaft above it. */
const SWING_Y = EV.swing * FH - 2.2;
/** The laser's bay's floor: level 14, west wall, looking down the north row. */
const LASER_Y = EV.laser * FH;
/** Where the north lift's brought after the swing: over the laser's line of fire at the crew. */
const N_HOLD = LASER_Y + 5.5;
/** As far as the north lift goes: up the shaft, crawling, at the end. */
const N_TOP = N_HOLD + 9;
/** The crew's lift dodging the laser: low and high. */
const CREW_LO = LASER_Y + 0.8;
const CREW_HI = CREW_LO + 3.0;
/** His lift, its brake gone, grinding down into the laser's line: where it ends up (the beam's through its deck there). */
const N_SINK = LASER_Y + 1.6;
/** Where the middle lift's sent down to, past him. */
const C_DOWN = 55;
/** The laser's rounds at the crew: the sight tracking them, locked, them jumping their lift, the shot, its sweep, the pause. */
const LOCK_T = 0.85;
const JUKE_T = 1.0;
const CHARGE_T = 1.5;
const FIRE_T = 0.9;
const COOL_T = 1.4;
const SWEEP = 0.18;
/** A swing across the shaft on a rope, from the lip to letting go over his lift. */
const SWING_SECS = 1.6;
/** The top of the crew's lift's run. */
const NE_TOP = 19 * FH;
/** Where the east lift waits, under the crew's, till it's wanted. */
const E_PARK = NE_TOP - 6;
/** As far up as the bridge lets anything go: the east lift, and the middle one brought up beside it (or sent up by him). */
const E_TOP = Y20 + 0.3;
const C_WAIT = Y20;
/** Where the bridge hangs, across the middle of the shaft; and out of the way, up under the crown. */
const SPAN_AT = new THREE.Vector3(0, Y20 + 3, 0);
const SPAN_UP = new THREE.Vector3(0, 123.6, 2.85);
/** Past it: the top of the east lift's run from the fan room, the middle lift brought up beside it for the last of it. */
const E_LAST = 121;
const C_LAST = E_LAST - 0.3;
/** How fast a lift goes for him (a shade quicker than they do by themselves). */
const RIDE_SPEED = 2.6;
const C_LOW = 20;
/** The hall level's floor. */
const HALL_Y = EV.hall * FH;
/** Where they jam his first lift: under the barrel's ledge. */
const SW_STOP = HALL_Y + 2.0;
/** The barrel's fall: about three and a half seconds from the ledge to his deck. */
const BARREL_G = 6.2;
/** How far the laser's bay lets it turn; its pivot in its own frame. */
const LASER_YAW = 0.5;
const LASER_PIVOT = new THREE.Vector3(0, 0.6 + 1.35, -0.2);
const UP = new THREE.Vector3(0, 1, 0);
/** The walk in from the lobby, at the start: from here (z), taking this long. */
const WALK_FROM = 11.6;
const WALK_T = 2.1;
/** Further up or down the shaft than this and there's nothing of a thing left to see through the haze. */
const HAZE_REACH = 80;
const CREW_NAMES = ['MARCUS', 'OWEN', 'NIKHIL', 'TOMMY', 'RAJ', 'DEV', 'PRIYA', 'KEVIN'];

type Kind = 'rider' | 'ai' | 'walk' | 'held' | 'fly' | 'gunner' | 'op' | 'swing' | 'rappel';
type Mode = 'cycle' | 'hold' | 'player' | 'script' | 'dead' | 'wreck' | 'gone';
type LaserPhase = 'off' | 'warm' | 'charge' | 'fire' | 'cool' | 'final' | 'ffire' | 'spent';
type Step = 'intro' | 'start' | 'ride1' | 'hall' | 'nwait' | 'ride2' | 'code' | 'nride' | 'final' | 'store' | 'vents' | 'fans' | 'last' | 'top' | 'end';

interface LiftState {
  L: Lift;
  mode: Mode;
  dir: number;
  speed: number;
  pause: number;
  /** For 'script': where it's going; for 'cycle': its range. */
  target: number;
  lo: number;
  hi: number;
  vy: number;
  dy: number;
  body: CANNON.Body;
  /** What its buttons will do for him: up to here, down to there. Neither: locked out. */
  ways: { up?: number; down?: number } | null;
  /** A word on its screen instead of its level (CODE, STOP). */
  jam: string | null;
  /** Since he last rode it (it goes back to its rounds after a while). */
  idleT: number;
  wreck: { vy: number; rx: number; rz: number; vrx: number; vrz: number; landed: boolean } | null;
  screenT: number;
  /** Following another lift a little below it ('script' with this set). */
  escort: LiftState | null;
  fault: boolean;
  /** What its screen says at the moment. */
  says: string;
}

/** One of them out of the swing room on a rope. */
interface Swinger {
  g: Guard;
  i: number;
  rope: THREE.Mesh;
  anchor: THREE.Vector3;
  grab: THREE.Vector3;
  /** wait → run → grab → swing → jump → done; or hang (shot on it), loose (the rope swinging empty). */
  phase: 'wait' | 'run' | 'grab' | 'swing' | 'jump' | 'done' | 'hang' | 'loose';
  t: number;
  L: number;
  /** The rope's angle off straight down (toward the north lift positive), how fast it's turning; where his swing starts and where he lets go. */
  th: number;
  w: number;
  th0: number;
  th1: number;
  from: THREE.Vector3;
  hang: { c: CANNON.DistanceConstraint; a: CANNON.Body } | null;
}

/** One of them coming down a rope from the crown onto his lift. */
interface Rappeller {
  g: Guard;
  rope: THREE.Mesh;
  /** Where his rope hangs, off the deck's middle. */
  local: THREE.Vector3;
  /** His head torch: what you see of him coming, that far up. */
  lamp: THREE.Sprite;
  y: number;
  on: boolean;
  /** The lift he's coming down onto. */
  lift: LiftState;
}

interface Guard {
  e: Enemy;
  ai: EnemyAI | null;
  hp: number;
  kind: Kind;
  lift: LiftState | null;
  /** On a lift: offset from its deck's middle; on foot and fixed: where he stands. */
  local: THREE.Vector3;
  fireT: number;
  path: THREE.Vector3[];
  speed: number;
  onArrive: (() => void) | null;
}

interface Puddle {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  at: THREE.Vector3;
  r: number;
  life: number;
  max: number;
}

interface Crew {
  e: Enemy;
  local: THREE.Vector3;
  ph: number;
  style: number;
  yaw: number;
}

export class Level18Scene extends CombatScene<Level18Data> {
  private hud!: FPSHUD;
  private step: Step = 'intro';
  private t = 0;
  private stepT = 0;
  private beats = new Set<string>();
  private dead = false;
  private checkpoint: number;
  private shake = 0;
  private lamps!: LightBudget;
  private lifts = {} as Record<LiftId, LiftState>;
  private liftList: LiftState[] = [];
  private onLift: LiftState | null = null;
  private rode: LiftState | null = null;
  private guards: Guard[] = [];
  private guardOf = new Map<Enemy, Guard>();
  private corpses: Enemy[] = [];
  private pooled = new Set<Enemy>();
  private crew: Crew[] = [];
  private disco!: DiscoRig;
  private hum: { stop(): void } | null = null;
  private discoSound: { setDistance(m: number): void; stop(): void } | null = null;
  private laserSound: { set(k: number): void; fire(on: boolean): void; setDistance(m: number): void; stop(): void } | null = null;
  private motor: { set(k: number): void; setDistance(m: number): void; stop(): void } | null = null;
  private wind: { set(k: number): void; setRush(k: number): void; stop(): void } | null = null;
  private losTargets: THREE.Object3D[] = [];
  private buttons: { mesh: THREE.Mesh; lift: LiftState; dir: number }[] = [];
  private airTop: number | null = null;
  /** The north lift's code, on the site office's board. */
  private code = '';
  private kp!: { el: HTMLElement; digits: HTMLElement; msg: HTMLElement; open: boolean; val: string; hp: number; closeT: number; busy: boolean };
  private swingers: Swinger[] = [];
  private swingT = 0;
  private rappellers: Rappeller[] = [];
  private ropeMat = new THREE.MeshStandardMaterial({ color: 0x8a7a52, roughness: 0.9 });
  private ropeGeo = (() => {
    const g = new THREE.CylinderGeometry(0.03, 0.03, 1, 6, 1, true);
    g.translate(0, 0.5, 0);
    return g;
  })();
  /** (and a hairline down each: from across the shaft a rope this thin drops in and out between pixels, in pieces; a line's never less than one) */
  private ropeLineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)]);
  private ropeLineMat = new THREE.LineBasicMaterial({ color: 0x5e5034 });
  /** The bazooka, start to finish: how long since he went for it, and whether it's gone off. */
  private bz: { t: number; fired: boolean; man: Crew; back: boolean } | null = null;
  private launcherRest = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  /** His eyes taken to something: the camera eased onto it, held, then his again. */
  private look: { at: () => THREE.Vector3; t: number; dur: number; y0: number; p0: number } | null = null;
  private liftLamps = new Map<LiftId, Lamp>();
  // The set pieces
  private barrel: { g: THREE.Group; p: THREE.Vector3; v: THREE.Vector3; spin: THREE.Vector3; aim: LiftState; t: number } | null = null;
  private barrelProp: THREE.Group | null = null;
  /** The burning rag in the barrel's bung: what you see of it, that far up. */
  private flare!: THREE.Sprite;
  /** The laser: where it is in its round (warming; at the crew three times, charging, firing, cooling; the last at him), and which round. */
  private lz = { phase: 'off' as LaserPhase, t: 0, c: 0, k: 0, lockY: 0, lockP: 0, dir: 1, juked: false, boardT: -1, open: false, settle: 0 };
  private laserFire = 0;
  private laserOps: Guard[] = [];
  private beam!: THREE.Mesh;
  private beamCore!: THREE.Mesh;
  /** Its sight: a thin red line down the barrel, and the dot where it lands. */
  private aimLine!: THREE.Mesh;
  private aimDot!: THREE.Sprite;
  /** The swing room's door, blown out into the shaft and falling. */
  private slab: { m: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; t: number } | null = null;
  private swingHold = 0;
  /** The north-west lift, a button just pressed: its buttons dead till it's off. */
  private nwPend = 0;
  private gunner: Guard | null = null;
  private gunT = 0;
  private gunBurst = 0;
  private rocket: { g: THREE.Group; p: THREE.Vector3; v: THREE.Vector3; t: number } | null = null;
  private rocketMan: Crew | null = null;
  private rocketT = -1;
  // The way round the bridge
  private spanUp = false;
  private weldT = 0;
  /** The store's door shaken: how long ago. */
  private rattleT = 9;
  /** A vent's cover on its way to the floor. */
  private flying: { m: THREE.Object3D; v: THREE.Vector3; w: number; floor: number; t: number }[] = [];
  /** Him in the air shaft: how high it's holding him, how long he's hung about in one place, and where that is. */
  private air = { on: false, h: 0, still: 0, at: new THREE.Vector3(), danger: 0, beep: 0, near: 0 };
  private gravity0 = 0;
  private streaks!: THREE.LineSegments;
  private fanLight!: FanLight;
  /** Where each of the dead lies once he's still: on a lift (which he then goes with), or not; and how often he's been let go of. */
  private lying = new Map<Enemy, { on: LiftState | null; t: number; drops: number }>();
  private motes!: THREE.Points;
  private steamT = 0;
  /** The green arrow over what's next: a lift that'll take him, a door, a vent. */
  private marker!: THREE.Sprite;
  private timers: { at: number; fn: () => void }[] = [];
  private later(s: number, fn: () => void): void {
    this.timers.push({ at: this.t + s, fn });
  }

  // His kit, as in the B wing
  private arsenal!: Arsenal;
  private nadeVm!: GrenadeThrow;
  private grenades!: Grenades;
  private uzis!: DualUziViewmodel;
  private drink!: DrinkViewmodel;
  private acidArm!: AlienBlaster;
  private acidShots!: GlowShots;
  private grabArm!: AlienBlaster;
  private tongue!: GrabTongue;
  private grabber!: ManGrabber;
  private acidHeat = 0;
  private acidSpent = 0;
  private acidIdle = 0;
  private puddles: Puddle[] = [];
  private melting = new Map<Enemy, number>();
  private greening: { root: THREE.Object3D[]; t: number; mats: { m: THREE.MeshStandardMaterial; c0: THREE.Color; e0: THREE.Color }[] | null }[] = [];
  private drops!: Droplets;
  private hissT = 0;
  private ammo: Record<UziSide, number> = { l: UZI_MAG, r: UZI_MAG };
  private cd: Record<UziSide, number> = { l: 0, r: 0 };
  private held: Record<UziSide, boolean> = { l: false, r: false };
  private heat = 0;
  private reloadPending = false;
  private retFlash: Record<UziSide, number> = { l: 0, r: 0 };
  private hitFlash = 0;
  private alienRet: AlienReticle | null = null;
  private alienRetT = 0;
  private alienTarget = false;
  private alienOn = false;
  readonly warmFrames = 8;
  private warmLeft = 8;

  // UI
  private ui!: HTMLElement;
  private letterbox!: HTMLElement;
  private objective!: HTMLElement;
  private fadeEl!: HTMLElement;
  private reticle!: HTMLElement;
  private ring!: HTMLElement;
  private crosshairEl: HTMLElement | null = null;
  private promptOn: string | null = null;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => this.onClick();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private static tmp = new THREE.Vector3();

  constructor(ctx: GameContext, checkpoint = 0) {
    super(ctx);
    this.checkpoint = checkpoint;
  }

  // ================================================================ setup

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x33383b);
    this.scene.fog = new THREE.FogExp2(0x33383b, 0.026);
    this.level = new Level18Builder().build();
    const L = this.level;
    this.scene.add(L.group);
    this.scene.add(new THREE.HemisphereLight(0xa8b2ba, 0x1c1e1f, 1.05));
    this.scene.add(new THREE.AmbientLight(0xdfe6ee, 0.22));
    // A work lamp over every lift's control post, so whoever's riding it can be seen across the shaft
    for (const id of Object.keys(L.lifts) as LiftId[]) {
      const m = L.lifts[id].model;
      const l = new THREE.PointLight(0xe8eef6, 7, 7, 1.6);
      l.position.copy(m.lampAt).add(V(0, 0.15, 0));
      l.userData.lift = id;
      l.userData.priority = 2;
      m.group.add(l);
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.08), new THREE.MeshBasicMaterial({ color: 0xe8eef6 }));
      bulb.position.copy(m.lampAt);
      // (along the box: the post faces the deck's middle from its corner)
      bulb.rotation.y = Math.PI / 4;
      m.group.add(bulb);
    }
    this.lamps = new LightBudget(this.scene, 11);
    this.lamps.adopt(L.group, () => 0);
    for (const lamp of this.lamps.lamps) if (lamp.src.userData.lift) this.liftLamps.set(lamp.src.userData.lift as LiftId, lamp);
    // Physics: the fixed world, and a moving body under every lift's deck
    this.world = this.createPhysicsWorld(L.colliders);
    for (const id of Object.keys(L.lifts) as LiftId[]) {
      const lift = L.lifts[id];
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(LIFT_W / 2, 0.15, LIFT_W / 2)) });
      body.position.set(lift.x, lift.y - 0.15, lift.z);
      this.world.addBody(body);
      for (const c of lift.colliders) L.colliders.push(c.c);
      const s: LiftState = { L: lift, mode: 'cycle', dir: 1, speed: LIFT_SPEED, pause: 0, target: lift.y, lo: lift.min, hi: lift.max, vy: 0, dy: 0, body, ways: null, jam: null, idleT: 0, wreck: null, screenT: Math.random(), escort: null, fault: false, says: '' };
      this.lifts[id] = s;
      this.liftList.push(s);
      this.buttons.push({ mesh: lift.model.up, lift: s, dir: 1 }, { mesh: lift.model.down, lift: s, dir: -1 });
      if (lift.model.keypad) this.buttons.push({ mesh: lift.model.keypad, lift: s, dir: 0 });
      lift.model.group.traverse((o) => {
        // (not the rails: you see through them, and so do bullets)
        if ((o as THREE.Mesh).isMesh && o !== lift.model.up && o !== lift.model.down && !o.userData.seeThrough) {
          L.shootables.push(o);
          this.losTargets.push(o);
        }
      });
    }
    this.losTargets.push(...L.occluders);
    this.setupLifts();
    // The north lift's code, on the board in the site office
    this.code = String(1000 + Math.floor(Math.random() * 9000));
    L.codeRoom.board.map = canvasTex(codeBoardCanvas(this.code));
    L.codeRoom.board.needsUpdate = true;
    this.lifts.N.jam = 'CODE';

    const start = this.startPose();
    this.player = new FPSPlayer(start.pos, start.yaw, input, audio, bus);
    this.ragdollOnDeath(() => null);
    this.scene.add(this.player.camera);
    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene, { lit: true, max: 480 });
    this.setupTakedown();
    this.setupKit();
    this.setupSetPieces();

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.show();
    this.hud.setGrenades(this.arsenal.grenades);
    this.buildUI();
    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.dead = true;
        this.uzis.shown = false;
        this.setObjective('CLICK TO TRY AGAIN');
      }),
      bus.on<{ lethal: boolean }>(Events.HitMarker, (h) => {
        this.hitFlash = Math.max(this.hitFlash, h?.lethal ? 0.28 : 0.08);
      })
    );
    // (shooting at a man on a moving lift, across the shaft: they're not going to hit much)
    this.enemyAim = 0.6;
    document.body.dataset.level = '18';
    document.body.dataset.gun = 'uzi';
    this.crosshairEl = this.ctx.uiRoot.querySelector('.crosshair');
    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
    input.requestPointerLock();
    // (the draught off the fans and nothing else: rising and falling up the shaft, it sounded like surf)
    this.wind = audio.windLoop(0.12);
    this.discoSound = audio.discoLoop();
    this.laserSound = audio.laserLoop();
    this.motor = audio.winchLoop();
    this.hum = audio.toneLoop('audio/fx/industrial-hum.mp3', 83, HUM_LEVEL);
    this.skipTo(this.checkpoint);
  }

  private startPose(): { pos: THREE.Vector3; yaw: number } {
    const L = this.level.lifts;
    switch (this.checkpoint) {
      case 1:
        return { pos: V(L.W.x - 0.3, HALL_Y, L.W.z + 0.3), yaw: Math.PI / 2 };
      case 2:
        return { pos: V(L.NW.x + 0.3, HALL_Y, L.NW.z + 0.6), yaw: 0.2 };
      case 3:
        return { pos: V(L.N.x - 0.2, NW_TOP, L.N.z + 0.3), yaw: -0.6 };
      case 4:
        return { pos: V(L.N.x + 0.2, N_HOLD, L.N.z + 0.3), yaw: -Math.PI / 2 };
      case 5:
        return { pos: V(L.C.x + 0.3, N_HOLD - 3, L.C.z - 0.3), yaw: Math.PI / 4 };
      case 6:
        return { pos: V(0.4, Y20, -10.4), yaw: 0.35 };
      case 7:
        return { pos: V(14, Y21, -1.5), yaw: Math.PI };
      default:
        return this.level.start;
    }
  }

  /** Every lift's first state: where it is, what it's doing. Nothing that isn't his comes down to the yard. */
  private setupLifts(): void {
    const S = this.lifts;
    const put = (s: LiftState, y: number, mode: Mode, lo = s.L.min, hi = s.L.max, dir = 1, speed = LIFT_SPEED): void => {
      s.L.y = y;
      s.mode = mode;
      s.lo = lo;
      s.hi = hi;
      s.dir = dir;
      s.speed = speed;
      s.target = y;
    };
    put(S.SW, LIFT_MIN, 'hold');
    put(S.S, 30, 'hold');
    put(S.W, SW_STOP + 7, 'hold');
    put(S.NW, 55, 'hold');
    put(S.N, NW_TOP, 'hold');
    put(S.NE, 100, 'hold');
    put(S.C, 100, 'hold');
    put(S.E, 72, 'hold');
    put(S.SE, 34, 'cycle', 24, 52, -1, 1.8);
  }

  /** What a lift's buttons will do for him now: up to here, down to there (its button for it flashing). */
  private offer(s: LiftState, ways: { up?: number; down?: number } | null): void {
    s.ways = ways;
  }

/** The B wing's kit: his own guns, the Uzis, the alien arms, grenades, Deadbull. */
  private setupKit(): void {
    const { audio, bus } = this.ctx;
    this.uzis = new DualUziViewmodel(this.player.camera);
    this.scene.add(this.uzis.heat.smoke);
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
      // (the quad-barrel was destroyed coming through the receiver in Level 17; the shotgun came through)
      loadoutFor('hq'),
      'rifle'
    );
    const a = this.arsenal;
    a.grenades = 4;
    a.hasUzis = true;
    a.hasBlaster = true;
    a.startWithSide('uzis');
    this.uzis.shown = true;
    this.uzis.raise = 1;
    this.drink = new DrinkViewmodel(this.player.camera);
    this.drink.onEvent = (e, i) => {
      if (e === 'crack') audio.canCrack();
      else if (e === 'gulp') audio.gulp(i);
      else if (e === 'heal') this.player.healFull();
      else if (e === 'crush') audio.canCrush();
      else if (e === 'toss') this.dropCan(this.drink.tossPose());
    };
    this.acidArm = new AlienBlaster(this.player.camera, 'r', 'acid');
    this.acidShots = new GlowShots(KIND_GLOW.acid, 0.09, 11, 0.3, 30);
    this.scene.add(this.acidShots.group);
    this.grabArm = new AlienBlaster(this.player.camera, 'l', 'grabber');
    this.tongue = new GrabTongue(this.scene);
    this.drops = new Droplets(500);
    this.scene.add(this.drops.points);
    this.buildGrabber();
    for (let i = 0; i < 10; i++) {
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
    this.grenades.onExplode = (at) => this.explode(at, 3.2, 'A GRENADE');
    this.grenades.onBounce = (at) => audio.grenadeBounce(at.distanceTo(this.player.position));
    this.grenades.warm().forEach((o) => this.scene.add(o));
  }

  /** The disco on the east lift, the laser's beam, the gunner's gun on the north-east lift. */
  private setupSetPieces(): void {
    const L = this.level;
    // The crew's party
    this.disco = discoRig(rocketLauncher());
    // (on the north-east lift: turned a quarter so its ways on are clear, as they were built for the east one's)
    this.disco.group.rotation.y = Math.PI / 2;
    L.lifts.NE.model.group.add(this.disco.group);
    this.launcherRest.pos.copy(this.disco.launcher.position);
    this.launcherRest.quat.copy(this.disco.launcher.quaternion);
    // (the rocket man by the launcher, the DJ at the decks, three dancing: each his own moves, on the beat)
    this.disco.spots.forEach((spot, i) => {
      const local = V(spot.z, 0, -spot.x);
      const e = new Enemy(V(0, -50, 0), 0, 70 + i, { name: CREW_NAMES[i], civilian: true });
      e.restyleCrew({ cap: i % 2 === 0, glasses: i === 3 });
      e.wearCrewKit();
      e.setFurious();
      e.hideWeapon();
      this.scene.add(e.root);
      this.crew.push({ e, local, ph: [0, 0, 0.8, 2.1, 1.3][i] ?? 0, style: i, yaw: 0 });
      // (solid: he squeezes past them, not through them)
      const box = new THREE.Box3().setFromCenterAndSize(V(local.x, 0.9, local.z), V(0.42, 1.8, 0.42));
      const c = { box: box.clone().translate(V(L.lifts.NE.x, L.lifts.NE.y, L.lifts.NE.z)) };
      L.lifts.NE.colliders.push({ c, local: box });
      L.colliders.push(c);
    });
    // The machine gun on the east lift, in its far corner, clear of the ways on
    const G = L.gun;
    G.group.position.set(0.55, 0, 0.55);
    G.group.rotation.y = -Math.PI * 0.25;
    L.lifts.E.model.group.add(G.group);
    G.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.userData.surface = 'metal';
        o.userData.noDecal = true;
        L.shootables.push(o);
        this.losTargets.push(o);
      }
    });
    this.flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: L.laser.glow.material.map, color: 0xff9440, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    this.flare.position.set(0.14, 1.0, 0.05);
    // The laser's beam: a wide glow and a white core, along its own +Z, scaled to length
    const glowGeo = new THREE.CylinderGeometry(0.22, 0.22, 1, 14, 1, true);
    glowGeo.rotateX(Math.PI / 2);
    glowGeo.translate(0, 0, 0.5);
    this.beam = new THREE.Mesh(glowGeo, new THREE.MeshBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const coreGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 8);
    coreGeo.rotateX(Math.PI / 2);
    coreGeo.translate(0, 0, 0.5);
    this.beamCore = new THREE.Mesh(coreGeo, new THREE.MeshBasicMaterial({ color: 0xfff0e0, fog: false }));
    for (const b of [this.beam, this.beamCore]) {
      b.visible = false;
      b.frustumCulled = false;
      this.scene.add(b);
    }
    // Its sight: a red line down the barrel (a hairline in it, so it's whole from any distance), a dot where it lands
    const aimGeo = new THREE.CylinderGeometry(0.014, 0.014, 1, 6);
    aimGeo.rotateX(Math.PI / 2);
    aimGeo.translate(0, 0, 0.5);
    this.aimLine = new THREE.Mesh(aimGeo, new THREE.MeshBasicMaterial({ color: 0xff2a10, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    const hair = new THREE.Line(new THREE.BufferGeometry().setFromPoints([V(0, 0, 0), V(0, 0, 1)]), new THREE.LineBasicMaterial({ color: 0xff3a1a, transparent: true, opacity: 0.9, fog: false }));
    hair.frustumCulled = false;
    this.aimLine.add(hair);
    this.aimDot = new THREE.Sprite(new THREE.SpriteMaterial({ map: L.laser.glow.material.map, color: 0xff3018, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    for (const b of [this.aimLine, this.aimDot]) {
      b.visible = false;
      b.frustumCulled = false;
      this.scene.add(b);
    }
    this.setupRopes();
    this.setupVents();
  }

  /** Set the world up for where he's starting from. */
  private skipTo(cp: number): void {
    const S = this.lifts;
    if (cp === 0) {
      this.step = 'intro';
      this.beginIntro();
      return;
    }
    // Everything before the checkpoint has happened
    this.wreckNow(S.SW, true);
    S.S.L.y = LIFT_MIN;
    this.beats.add('sDown').add('barrel').add('barrelStop').add('barrelGo').add('barrelDone').add('wArrive');
    if (cp === 1) {
      S.W.L.y = HALL_Y;
      S.W.mode = 'dead';
      S.W.fault = true;
      this.door(EV.hall, 'w', 0, true);
      this.spawnHall();
      this.step = 'hall';
      this.rode = S.W;
      return;
    }
    this.wreckNow(S.W, true);
    this.door(EV.hall, 'n', -SH, true);
    this.beats.add('hallSpawned').add('wSnap').add('wShut').add('hallDone').add('nwOpen');
    if (cp === 2) {
      S.NW.L.y = HALL_Y;
      S.NW.mode = 'hold';
      this.offer(S.NW, { up: NW_TOP });
      this.step = 'nwait';
      this.rode = S.NW;
      return;
    }
    // The code's in: the north-west lift at the top of its run, the north lift beside it his
    S.NW.L.y = NW_TOP;
    S.NW.mode = 'hold';
    this.beats.add('mg').add('nwTop').add('codeSeen').add('codeOk');
    S.E.L.y = 30;
    S.N.jam = null;
    if (cp === 3) {
      this.offer(S.N, { up: N_TOP });
      this.step = 'code';
      this.rode = S.N;
      return;
    }
    // Past the swing room: its door gone, the ropes hanging empty, his lift brought up over the laser's line
    this.beats.add('swing').add('doorOut').add('swingDone');
    this.level.swing.door.removeFromParent();
    for (const sw of this.swingers) {
      sw.phase = 'loose';
      sw.L = sw.anchor.distanceTo(sw.grab.clone().add(V(0, 1.95, 0)));
      sw.th = 0;
      sw.w = 0;
    }
    S.N.L.y = N_HOLD;
    S.N.mode = 'hold';
    this.step = 'nride';
    this.rode = S.N;
    if (cp === 4) {
      this.laserBeat();
      return;
    }
    // Past the laser: on the middle lift where it came down past him, the crew's beside it; his own and the north-west one gone
    this.wreckNow(S.N, true);
    this.wreckNow(S.NW, true);
    this.beats.add('laser').add('laserDone').add('sink').add('cNear');
    this.lz.phase = 'spent';
    this.laserFire = 2;
    if (cp >= 6) {
      // Up under the bridge and off: the crew back at the top of their run, the last of Calamity Company's lifts down
      this.beats.add('cUp').add('se').add('rappel').add('span').add('northDoor');
      this.wreckNow(S.SE, true);
      S.NE.L.y = NE_TOP;
      S.NE.mode = 'hold';
      S.C.L.y = Y20;
      S.C.mode = 'hold';
      S.C.jam = 'STOP';
      this.door(EV.store, 'n', 0, true);
      this.step = 'store';
      this.rode = S.C;
      if (cp === 6) {
        this.setObjective('FIND A WAY ROUND THE BRIDGE');
        return;
      }
      this.beats.add('tried').add('grilleA').add('ducts').add('floated').add('fanGuards').add('grilleB');
      this.hoistSpan();
      for (const g of [this.level.annex.grilleA, this.level.annex.grilleB]) {
        g.collider.disabled = true;
        g.mesh.position.copy(g.at).addScaledVector(g.out, 0.9).setY(g.at.y - 0.66);
        g.mesh.rotation.set(-Math.PI / 2, 0, 0.3);
      }
      this.spawnFanRoom(1.2);
      this.step = 'fans';
      this.setObjective('GET TO THE EAST LIFT');
      return;
    }
    S.C.L.y = N_HOLD - 3;
    S.C.mode = 'hold';
    this.offer(S.C, { up: Y20 });
    S.NE.L.y = S.C.L.y - 0.25;
    S.NE.mode = 'hold';
    this.rode = S.C;
  }

  // ================================================================ the story

  /**
   * Straight on from the B wing's lobby: in through the tower's steel doors as
   * they stand open, out onto the yard, the doors run shut behind him; and
   * only then up, the whole height of it, and down again to the lift.
   */
  private beginIntro(): void {
    const p = this.player;
    p.cinematic = true;
    p.position.set(this.level.start.pos.x, 0, WALK_FROM);
    p.yaw = 0;
    p.pitch = 0;
    const d = this.level.door(0, 's', -2.2);
    d.k = d.want = 1;
    for (const at of [0.25, 0.8, 1.35, 1.9]) this.later(at, () => this.step === 'intro' && p.cinematic && this.ctx.audio.footstep(false, false));
    this.later(WALK_T + 0.1, () => this.shutYard());
    this.fadeIn(0.9);
  }

  /** The doors he came in by, run shut behind him (once). */
  private shutYard(): void {
    const d = this.level.door(0, 's', -2.2);
    if (!d.want) return;
    d.want = 0;
    this.ctx.audio.gateOpen();
    this.later(0.7, () => {
      this.ctx.audio.stairDoorBang();
      this.shake = Math.max(this.shake, 0.22);
    });
  }

  /** It's his: the first lift's green button, and where to find it. */
  private beginRide(): void {
    if (this.step !== 'intro') return;
    this.step = 'start';
    this.stepT = 0;
    this.offer(this.lifts.SW, { up: SW_STOP + 6 });
    this.setObjective('GET ON THE SOUTH-WEST LIFT — GREEN BUTTON');
  }

  /** Take his eyes to something for a moment: eased round onto it, held, then he has them back where they are. */
  private glance(at: () => THREE.Vector3, dur = 1.0): void {
    const p = this.player;
    if (!p.alive || this.step === 'end' || this.inTakedown) return;
    p.cinematic = true;
    this.look = { at, t: 0, dur, y0: p.yaw, p0: p.pitch };
  }

  private updateLook(dt: number): void {
    const l = this.look;
    if (!l) return;
    const p = this.player;
    l.t += dt;
    const eye = p.camera.position;
    const d = l.at().sub(eye);
    const wantYaw = Math.atan2(-d.x, -d.z);
    const wantPitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    let dy = wantYaw - l.y0;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const k = THREE.MathUtils.smoothstep(l.t, 0, 0.4);
    p.yaw = l.y0 + dy * k;
    p.pitch = l.p0 + (wantPitch - l.p0) * k;
    if (l.t >= l.dur || !p.alive) {
      this.look = null;
      if (this.step !== 'end') p.cinematic = false;
    }
  }

  private updateStory(dt: number): void {
    const S = this.lifts;
    const p = this.player;
    this.stepT += dt;
    if (this.step === 'intro') {
      // In off the lobby; up the shaft into the haze; then down to the lift
      const t = this.stepT;
      const w = Math.min(1, t / WALK_T);
      const start = this.level.start;
      if (p.cinematic) p.position.set(start.pos.x, p.position.y, WALK_FROM + (start.pos.z - WALK_FROM) * (w * (1.35 - 0.35 * w * w)));
      const up = THREE.MathUtils.smoothstep(t, WALK_T * 0.62, WALK_T + 1.5);
      const k = THREE.MathUtils.smoothstep(t, WALK_T + 2.4, WALK_T + 4.4);
      const stride = Math.sin(Math.min(t, WALK_T) * 5.8) * 0.014 * (1 - w);
      p.pitch = 1.05 * up * (1 - k) - 0.12 * k + stride;
      p.yaw = start.yaw * up + Math.sin(t * 0.25) * 0.12 * up * (1 - k) + 0.55 * k;
      if (t > WALK_T + 4.6) {
        p.cinematic = false;
        this.beginRide();
      }
      return;
    }
    // ---- 1. Up from the yard: two of them on the south lift, coming down past him
    if (!this.beats.has('sDown') && this.rode === S.SW && S.SW.L.y > 4) {
      this.beats.add('sDown');
      this.sDescent();
    }
    // ---- 2. They jam his lift under level 13's ledge; the west lift comes down alongside
    if (!this.beats.has('barrel') && this.rode === S.SW && S.SW.L.y > SW_STOP - 7 && S.SW.dir > 0) {
      this.beats.add('barrel');
      this.barrelBeat();
    }
    if (this.beats.has('barrel') && !this.beats.has('barrelStop') && Math.abs(S.SW.L.y - SW_STOP) < 0.01) {
      this.beats.add('barrelStop');
      this.barrelStopped();
    }
    // The west lift alongside; a moment later, the barrel comes over
    if (this.beats.has('barrelStop') && !this.beats.has('barrelGo') && S.W.mode === 'hold' && this.t > this.stopT + 0.9) {
      this.beats.add('barrelGo');
      this.later(1.6, () => this.pushBarrel());
    }
    // ---- 3. The west lift, hit, has ground to a stop at level 7: out through the corridor
    if (!this.beats.has('wArrive') && S.W.mode === 'dead') {
      this.beats.add('wArrive');
      this.door(EV.hall, 'w', 0, true);
      this.spawnHall();
      this.step = 'hall';
    }
    // In the corridor: behind him the west lift's wires let go, and the door shuts on the drop
    if (this.step === 'hall' && !this.beats.has('wSnap') && p.position.x < -A - 0.7 && Math.abs(p.position.y - HALL_Y) < 1) {
      this.beats.add('wSnap');
      this.later(0.7, () => this.wreck(S.W));
    }
    if (this.beats.has('wSnap') && !this.beats.has('wShut') && S.W.mode !== 'dead' && p.position.x < -A - 1.6) {
      this.beats.add('wShut');
      this.door(EV.hall, 'w', 0, false);
    }
    if (this.step === 'hall' && !this.beats.has('hallDone')) {
      const left = this.guards.filter((g) => g.kind === 'ai' && g.e.alive).length;
      const at = p.position;
      if (left === 0 || (at.z < -A - 0.2 && at.x > -A && Math.abs(at.y - HALL_Y) < 1)) {
        this.beats.add('hallDone');
        this.door(EV.hall, 'n', -SH, true);
        // (brought to the landing, not put there: he may be watching it through the door)
        S.NW.mode = 'script';
        S.NW.target = HALL_Y;
        S.NW.speed = 4;
      }
    }
    if (this.beats.has('hallDone') && !this.beats.has('nwOpen') && S.NW.mode === 'hold' && Math.abs(S.NW.L.y - HALL_Y) < 0.01) {
      this.beats.add('nwOpen');
      this.offer(S.NW, { up: NW_TOP });
    }
    // Stood on the stalled west lift or in the corridor: the first checkpoint
    if (this.step === 'hall' && p.alive && Math.abs(p.position.y - HALL_Y) < 0.4 && p.position.x < -3) this.reach(1);
    if (this.onLift === S.NW && this.beats.has('nwOpen') && !this.beats.has('nwTop') && this.step !== 'ride2') {
      if (this.step === 'hall') this.step = 'nwait';
      this.reach(2);
    }
    // ---- 4. The machine gun coming down past him on the north-east lift
    if (!this.beats.has('mg') && this.rode === S.NW && S.NW.L.y > HALL_Y + 2.5) {
      this.beats.add('mg');
      this.mgDescent();
    }
    // ---- 5. The top of the north-west lift's run: the north lift beside it, locked by a keypad. The code's below.
    if (!this.beats.has('nwTop') && this.rode === S.NW && S.NW.L.y >= NW_TOP - 0.01) {
      this.beats.add('nwTop');
      this.step = 'code';
      this.offer(S.NW, { down: CODE_Y });
      this.spawnOffice();
      this.later(1.5, () => {
        if (!this.beats.has('codeSeen')) this.setObjective('THE NORTH LIFT IS LOCKED — FIND ITS CODE');
      });
    }
    // In the site office: the code's on the board
    if (!this.beats.has('codeSeen') && this.beats.has('nwTop') && Math.abs(p.position.y - CODE_Y) < 0.8 && p.position.z < -A - 1.0) {
      this.beats.add('codeSeen');
      this.setObjective(`NORTH LIFT CODE: ${this.code}`);
    }
    // The north-west lift, from here on, goes between the top and the site office either way, from either end or partway
    if (this.beats.has('nwTop')) this.nwWays();
    if (this.onLift === S.N && this.beats.has('codeOk') && !this.beats.has('swing')) this.reach(3);
    // ---- 6. Up the north lift: they stop it short of level 14, and across the shaft they blow the swing room's door out and come over on ropes
    if (!this.beats.has('swing') && this.rode === S.N && S.N.mode === 'player' && S.N.L.y > SWING_Y - 6) {
      this.beats.add('swing');
      this.swingBeat();
    }
    if (this.beats.has('swing') && !this.beats.has('swingDone') && this.swingers.every((w) => w.g && !w.g.e.alive) && this.t > this.swingT + 3) {
      this.beats.add('swingDone');
      this.later(1.4, () => {
        if (S.N.mode === 'wreck' || S.N.mode === 'gone') return;
        S.N.mode = 'script';
        S.N.target = N_HOLD;
        S.N.speed = 1.2;
        S.N.jam = null;
        this.ctx.audio.electricCrackle(3);
        this.laserBeat();
      });
    }
    if (this.onLift === S.N && this.beats.has('swingDone') && S.N.mode === 'hold' && Math.abs(S.N.L.y - N_HOLD) < 0.01) this.reach(4);
    // ---- 7. The laser (updateLaser): at the crew's lift, them dodging it, over and over. After its first shot his own lift's
    // brake goes and it grinds down into its line; the middle lift's sent down past him, to get across onto and send back up
    if (this.beats.has('sink') && !this.beats.has('cUp') && S.C.mode === 'script') S.C.speed = S.C.L.y > S.N.L.y + 3 ? 5 : 1.0;
    if (this.beats.has('sink') && !this.beats.has('cNear') && S.C.L.y < S.N.L.y + 2.5) {
      this.beats.add('cNear');
      this.offer(S.C, { up: Y20 });
      this.setObjective('JUMP ONTO THE MIDDLE LIFT — SEND IT UP');
    }
    if (!this.beats.has('cUp') && !this.beats.has('viaCrew') && this.onLift === S.C && S.C.mode === 'player' && S.C.dir > 0) {
      // Away up: and the crew's lift comes up after him, alongside
      this.beats.add('cUp');
      this.setObjective('');
      this.reach(5);
      S.NE.mode = 'script';
      S.NE.escort = S.C;
    }
    // ---- 8. Up the middle lift with the crew alongside: two of them down ropes from the crown onto it; the last of them
    // coming up fast on the south-east lift, and the crew's answer to that
    if (this.beats.has('cUp')) {
      if (S.NE.escort && S.C.L.y - 0.25 >= NE_TOP) {
        S.NE.escort = null;
        S.NE.mode = 'hold';
      }
      if (!this.beats.has('se') && S.C.L.y > N_HOLD + 1) {
        this.beats.add('se');
        this.seClimb();
      }
      if (!this.beats.has('rappel') && S.C.L.y > N_HOLD + 5) {
        this.beats.add('rappel');
        this.rappelBeat(S.C);
      }
    }
    // (or he got himself onto the crew's lift instead: up with them to the top of its run, and the long way round)
    if (this.beats.has('viaCrew')) {
      if (this.onLift === S.NE && this.beats.has('laserDone')) this.reach(5);
      if (this.beats.has('laserDone') && !this.beats.has('eCall')) {
        this.beats.add('eCall');
        S.E.mode = 'script';
        S.E.target = E_PARK;
        S.E.speed = 7;
      }
      if (!this.beats.has('rappel') && this.beats.has('laserDone') && this.onLift === S.NE && S.NE.L.y > N_HOLD + 5) {
        this.beats.add('rappel');
        this.rappelBeat(S.NE);
      }
      if (this.beats.has('laserDone') && !this.beats.has('se') && S.NE.mode === 'hold' && Math.abs(S.NE.L.y - NE_TOP) < 0.01) {
        this.beats.add('se');
        this.seClimb();
      }
      if (this.beats.has('se') && !this.beats.has('eUp') && !this.bz && (S.SE.mode === 'wreck' || S.SE.mode === 'gone' || this.t > this.seT + 18)) {
        this.beats.add('eUp');
        S.E.mode = 'script';
        S.E.target = NE_TOP;
        S.E.speed = 4;
      }
      if (this.beats.has('eUp') && !this.beats.has('eHere') && S.E.mode === 'hold' && Math.abs(S.E.L.y - NE_TOP) < 0.01) {
        this.beats.add('eHere');
        this.offer(S.E, { up: E_TOP });
      }
      if (!this.beats.has('cCall') && this.beats.has('eHere') && this.onLift === S.E) {
        this.beats.add('cCall');
        S.C.mode = 'script';
        S.C.target = C_WAIT;
        S.C.speed = 8;
      }
      if (this.beats.has('cCall') && !this.beats.has('cOpen') && S.C.mode === 'hold' && Math.abs(S.C.L.y - C_WAIT) < 0.01 && Math.abs(S.E.L.y - E_TOP) < 0.05) {
        this.beats.add('cOpen');
        this.setObjective('ACROSS TO THE MIDDLE LIFT');
      }
    }
    this.updateBridge(dt);
    // ---- 10. The top: the cab's his to look round; the door's the way out
    if (this.step !== 'top' && this.step !== 'end' && this.onLift === S.C && S.C.L.y > ROOM_Y - 0.05 && p.alive) this.reachTop();
  }
  private stopT = 0;
  private seT = 0;

  // ================================================================ the bridge, and the way round it

  /** The motes in the shaft's light, the streaks of the updraft, the arrow over what's next; the span hung where they're working on it. */
  private setupVents(): void {
    const A0 = this.level.annex;
    A0.span.group.position.copy(SPAN_AT);
    this.gravity0 = this.player.gravity;
    this.placeSpan();
    {
      const n = 240;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n * 3; i++) pos[i] = (Math.random() - 0.5) * 18;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      this.motes = new THREE.Points(g, new THREE.PointsMaterial({ map: this.level.laser.glow.material.map, size: 0.05, color: 0xdfe8f0, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
      this.motes.frustumCulled = false;
      this.scene.add(this.motes);
    }
    {
      const n = 260;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3));
      this.streaks = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xcfe4f4, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      this.streaks.frustumCulled = false;
      this.streaks.visible = false;
      const seeds: number[] = [];
      for (let i = 0; i < n; i++) seeds.push(A0.air.x0 + 0.3 + Math.random() * (A0.air.x1 - A0.air.x0 - 0.6), Math.random() * 24, A0.air.z0 + 0.3 + Math.random() * (A0.air.z1 - A0.air.z0 - 0.6), 0.3 + Math.random() * 1.1, 7 + Math.random() * 9);
      this.streaks.userData.seeds = seeds;
      this.scene.add(this.streaks);
      const A = this.level.annex.air;
      this.fanLight = new FanLight({
        x0: A.x0, x1: A.x1, z0: A.z0, z1: A.z1, y0: 97, y1: 122, wallZ: A.wallZ, wallX: A.wallX,
        hung: [18.35, 113.4], stood: [19.95, 114.2], topY: A.topY - 0.2, botY: 98.4, r: 2.45
      });
      this.scene.add(this.fanLight.group);
    }
    {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (const [col, w] of [['rgba(0,0,0,0.75)', 26], ['#4dff8a', 15]] as const) {
        g.strokeStyle = col;
        g.lineWidth = w;
        for (const y of [26, 66]) {
          g.beginPath();
          g.moveTo(28, y);
          g.lineTo(64, y + 34);
          g.lineTo(100, y);
          g.stroke();
        }
      }
      this.marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTex(c), transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      this.marker.scale.setScalar(0.34);
      this.marker.renderOrder = 20;
      this.marker.visible = false;
      this.scene.add(this.marker);
    }
  }

  /** The span's cables down to it from the crown, its lamp under it. */
  private placeSpan(): void {
    const s = this.level.annex.span;
    const len = CROWN_Y - (s.group.position.y + 2.8);
    s.cables.scale.y = Math.max(0.01, len);
    s.cables.visible = len > 0.02;
    const lamp = this.lamps.lamps.find((l) => l.src === s.light);
    lamp?.pos.copy(s.group.position).add(V(0, -0.5, 0));
  }

  /** Hauled up under the crown, out of everything's way (while he's in the vents), and the lifts put where they'll be wanted. */
  private hoistSpan(): void {
    this.spanUp = true;
    this.level.annex.span.group.position.copy(SPAN_UP);
    this.placeSpan();
    const S = this.lifts;
    S.C.jam = null;
    S.C.ways = null;
    S.C.L.y = Y20;
    S.C.mode = 'hold';
    S.E.ways = null;
    S.E.L.y = Y21;
    S.E.mode = 'hold';
    S.E.escort = null;
  }

  private spawnFanRoom(wait: number): void {
    for (const h of this.level.annex.fanGuards) {
      const g = this.addGuard(this.spawnEnemy(h.pos, h.yaw), 'rider', 2);
      this.plant(g);
      g.fireT = wait + Math.random() * 0.6;
    }
  }

  private updateBridge(dt: number): void {
    const S = this.lifts;
    const p = this.player;
    const at = p.position;
    const N = this.level.annex;
    // ---- 9. As far up as it goes: the bridge across the way. Off, along the gangway, in at the north door
    if (!this.beats.has('span') && this.onLift === S.C && (S.C.mode === 'hold' || (S.C.mode === 'player' && S.C.dir === 0)) && Math.abs(S.C.L.y - Y20) < 0.02 && !this.spanUp) {
      this.beats.add('span');
      S.C.ways = null;
      S.C.jam = 'STOP';
      this.ctx.audio.stairDoorBang();
      this.shake = Math.max(this.shake, 0.5);
      this.particles.sparks(V(0, Y20 + 2.6, 0.3), V(0, -1, 0), 20, -1);
      this.glance(() => V(0, Y20 + 3.2, -0.4), 1.1);
      this.later(1.3, () => {
        if (!this.beats.has('northDoor')) this.setObjective('THE BRIDGE BLOCKS THE WAY — THE NORTH DOOR');
      });
    }
    const inStore = at.z < -A - 0.9 && at.z > -15 && Math.abs(at.x) < 3 && Math.abs(at.y - Y20) < 0.6;
    if (inStore && p.alive && p.grounded) {
      if (this.step === 'final' || this.step === 'nride') {
        this.step = 'store';
        this.setObjective('FIND A WAY ROUND THE BRIDGE');
      }
      this.reach(6);
    }
    // ---- In the duct: the bridge goes up out of the way behind his back
    if (!this.beats.has('ducts') && at.x > 4.2 && Math.abs(at.y - Y20) < 0.6 && at.z < -A) {
      this.beats.add('ducts');
      this.step = 'vents';
      this.setObjective('FOLLOW THE DUCT');
      this.hoistSpan();
    }
    if (this.beats.has('ducts') && !this.beats.has('floated') && this.air.on) {
      this.beats.add('floated');
      this.setObjective('THE AIR HOLDS YOU UP — KEEP MOVING OR IT TAKES YOU INTO THE FANS');
      this.later(7, () => {
        if (!this.beats.has('fanGuards')) this.setObjective('FLOAT ACROSS TO THE GREEN OPENING — DON\'T STOP');
      });
    }
    if (this.beats.has('ducts') && !this.beats.has('fanGuards') && at.y > Y21 - 0.4 && at.z > -7.2 && at.x > A + 1 && p.grounded) {
      this.beats.add('fanGuards');
      this.setObjective('OUT THROUGH THE VENT');
      this.spawnFanRoom(99);
    }
    if (this.beats.has('grilleB') && p.alive && at.x > A && at.z > -2.5 && Math.abs(at.y - Y21) < 0.6) {
      if (this.step === 'vents') {
        this.step = 'fans';
        this.setObjective('GET TO THE EAST LIFT');
      }
      this.reach(7);
    }
    // ---- 10. The east lift from the fan room's door, up past where the bridge was; the middle one brought up beside it
    if (this.beats.has('eastDoor') && this.onLift === S.E && this.step === 'fans') {
      this.step = 'last';
      this.setObjective('');
    }
    if (this.step === 'last' && !this.beats.has('cLast') && S.E.mode === 'player') {
      this.beats.add('cLast');
      S.C.mode = 'script';
      S.C.target = C_LAST;
      S.C.speed = 5.5;
    }
    if (this.beats.has('cLast') && !this.beats.has('cTop') && S.C.mode === 'hold' && Math.abs(S.C.L.y - C_LAST) < 0.01 && Math.abs(S.E.L.y - E_LAST) < 0.05) {
      this.beats.add('cTop');
      this.offer(S.C, { up: ROOM_Y });
      if (this.onLift === S.E) this.setObjective('THE MIDDLE LIFT — ALL THE WAY UP');
    }
    // ---- The store's door shaken in its frame; the vent covers coming down
    this.rattleT += dt;
    const k = Math.exp(-this.rattleT * 7) * (this.rattleT < 1.2 ? 1 : 0);
    N.stuck.leaf.position.x = -3 + 0.02 + Math.abs(Math.sin(this.rattleT * 38)) * 0.022 * k;
    N.stuck.leaf.rotation.y = Math.sin(this.rattleT * 38) * 0.018 * k;
    for (const f of [...this.flying]) {
      f.t += dt;
      f.v.y -= 14 * dt;
      f.m.position.addScaledVector(f.v, dt);
      f.m.rotateX(f.w * dt);
      if (f.m.position.y <= f.floor + 0.05 && f.v.y < 0) {
        f.m.position.y = f.floor + 0.04;
        f.m.rotation.set(-Math.PI / 2, 0, 0.3);
        this.ctx.audio.ventRattle(0);
        this.particles.dust(f.m.position.clone(), 0.5, 0.5);
        this.flying.splice(this.flying.indexOf(f), 1);
      }
    }
    // ---- Welding on it: seen from the bottom of the shaft, sparks coming down past him
    if (!this.spanUp) {
      this.weldT -= dt;
      const dist = Math.abs(SPAN_AT.y - at.y);
      if (this.weldT < 0 && dist < 60) {
        const burst = Math.sin(this.t * 0.7) > -0.35;
        this.weldT = burst ? 0.05 + Math.random() * 0.09 : 0.4;
        if (burst) {
          const w = N.span.welds[Math.sin(this.t * 0.31) > 0 ? 0 : 1].clone().add(N.span.group.position);
          this.particles.sparks(w, V(w.x > 0 ? -0.5 : 0.5, -0.6, 0), 5, -1);
          if (dist < 25 && Math.random() < 0.25) {
            this.flashPool.flash(w, 7);
          }
        }
      }
    }
  }

  /** One of the vent covers off its hinges, into the room. */
  private pullGrille(g: Grille, floor: number, hard: number): void {
    g.collider.disabled = true;
    this.flying.push({ m: g.mesh, v: g.out.clone().multiplyScalar(hard).add(V(0, 1.2, 0)), w: hard > 2 ? 9 : 4, floor, t: 0 });
    this.ctx.audio.ventRattle(0);
    if (hard > 2) this.ctx.audio.kickImpact();
    this.shake = Math.max(this.shake, hard * 0.1);
  }

  /** What E does here, on the way round: the doors, the vents' covers. */
  private bridgeAction(cam: THREE.Camera): { text: string; at: THREE.Vector3; act: (() => void) | null } | null {
    const N = this.level.annex;
    const list: { at: THREE.Vector3; text: string; act: (() => void) | null }[] = [];
    if (this.beats.has('span') && !this.beats.has('northDoor'))
      list.push({ at: N.northDoor, text: '[ E ]  OPEN', act: () => {
        this.beats.add('northDoor');
        this.door(EV.store, 'n', 0, true);
      } });
    if (this.step === 'store') {
      if (!this.beats.has('grilleA'))
        list.push({ at: N.grilleA.at, text: '[ E ]  PULL OFF THE COVER', act: () => {
          this.beats.add('grilleA');
          this.pullGrille(N.grilleA, Y20, 1.3);
          this.setObjective('THROUGH THE VENT — CROUCH');
        } });
      list.push({ at: N.stuck.at, text: this.beats.has('tried') ? 'IT WON\'T BUDGE' : '[ E ]  OPEN', act: () => {
        this.rattleT = 0;
        this.ctx.audio.ventRattle(0);
        this.shake = Math.max(this.shake, 0.25);
        if (this.beats.has('tried')) return;
        this.beats.add('tried');
        this.later(0.5, () => {
          if (!this.beats.has('grilleA')) this.setObjective('THE DOOR WON\'T BUDGE — FIND ANOTHER WAY OUT');
        });
      } });
    }
    if (this.beats.has('fanGuards') && !this.beats.has('grilleB'))
      list.push({ at: N.grilleB.at, text: '[ E ]  KICK IT OUT', act: () => {
        this.beats.add('grilleB');
        this.pullGrille(N.grilleB, Y21, 4.5);
        for (const g of this.guards) if (g.fireT > 20) g.fireT = 0.9 + Math.random() * 0.7;
      } });
    if (this.beats.has('grilleB') && !this.beats.has('eastDoor'))
      list.push({ at: N.eastDoor, text: '[ E ]  OPEN', act: () => {
        this.beats.add('eastDoor');
        this.door(EV.fans, 'e', 0, true);
        this.offer(this.lifts.E, { up: E_LAST });
      } });
    const dir = cam.getWorldDirection(new THREE.Vector3());
    for (const o of list) {
      const d = o.at.clone().sub(cam.position);
      if (d.length() < 2.3 && d.normalize().angleTo(dir) < 0.75) return o;
    }
    return null;
  }

  /**
   * The air shaft. The fans at the bottom push hard enough to carry him: off
   * the ledge he floats, and moving he can go where he likes in it. Hanging
   * about in one place it gets under him and takes him up, quicker the longer
   * he's there; moving on spills it and he sinks back to where it's holding
   * him. At the top are the exhaust fans.
   */
  private updateAir(dt: number): void {
    const p = this.player;
    const at = p.position;
    const S = this.level.annex.air;
    const a = this.air;
    a.near += ((at.x > 6 && at.z < -5 && at.y > 100 ? 1 : 0) - a.near) * Math.min(1, dt * 3);
    const inside = p.alive && at.x > S.x0 && at.x < S.x1 && at.z > S.z0 && at.z < S.z1 && at.y > 90;
    const onLedge = S.ledges.some((l) => at.x > l.x0 - 0.2 && at.x < l.x1 + 0.2 && at.z > l.z0 - 0.2 && at.z < l.z1 + 0.2 && at.y > l.y - 0.1);
    if (!inside || onLedge) {
      if (a.on) p.gravity = this.gravity0;
      a.on = false;
      a.still = 0;
      a.danger += (0 - a.danger) * Math.min(1, dt * 4);
    } else {
      if (!a.on) {
        a.on = true;
        a.h = at.y;
        a.at.copy(at);
        a.still = 0;
      }
      p.gravity = 0;
      // Where it's holding him: low under the first plate, higher the further round he gets
      const first = at.z < S.wallZ;
      const base = first && at.x < S.baffleX[0] + 0.6 ? 111 : first || at.x > S.wallX ? 112.4 : at.x > S.baffleX[1] ? 113.1 : 115.85;
      a.still += dt;
      if (Math.hypot(at.x - a.at.x, at.z - a.at.z) > 1.9) {
        a.at.copy(at);
        a.still = 0;
      }
      if (a.still > 1.1) a.h += Math.min(3.4, 0.9 + (a.still - 1.1) * 0.9) * dt;
      else a.h += THREE.MathUtils.clamp(base - a.h, -2.4 * dt, 2.2 * dt);
      // (held down by a plate over him, or up on one, it isn't getting further ahead of him than this)
      a.h = THREE.MathUtils.clamp(a.h, at.y - 1.6, at.y + 1.6);
      const want = THREE.MathUtils.clamp((a.h + Math.sin(this.t * 2.1) * 0.12 - at.y) * 3, -3.6, 3.6);
      p.velocity.y += (want - p.velocity.y) * Math.min(1, dt * 6);
      const drag = Math.exp(-dt * 0.9);
      p.velocity.x = p.velocity.x * drag + (Math.random() - 0.5) * dt * 2.5;
      p.velocity.z = p.velocity.z * drag + (Math.random() - 0.5) * dt * 2.5;
      this.airTop = at.y;
      const head = at.y + 1.75;
      const k = THREE.MathUtils.clamp((head - 116) / 4, 0, 1);
      a.danger += (k - a.danger) * Math.min(1, dt * 6);
      this.shake = Math.max(this.shake, 0.1 + k * 0.55);
      a.beep -= dt;
      if (k > 0.12 && a.beep <= 0) {
        a.beep = 0.42 - k * 0.28;
        this.ctx.audio.chargeBeep(k > 0.5);
      }
      if (head > S.topY - 0.45) {
        this.particles.bloodSpray(at.clone().add(V(0, 1.6, 0)), V(0, -1, 0), true, at.y - 8);
        this.ctx.audio.fleshHit();
        p.gravity = this.gravity0;
        p.kill('THE EXHAUST FAN');
      } else if (at.y < 99.5) p.kill('THE FAN');
    }
    // The fans, the alarm lamps, what's going round in the air, and the air itself
    const show = a.near > 0.02;
    this.streaks.visible = show && at.x > 9;
    if (show) {
      // (big ones, and slow: you can follow a blade, and the shadow it throws; they pick up as he's carried up to them)
      for (const [i, f] of S.intakes.entries()) f.rotation.y += dt * (2.2 + i * 0.17);
      for (const [i, f] of S.exhausts.entries()) f.rotation.y -= dt * (2.9 + i * 0.21 + a.danger * 5);
      const flash = 0.5 + 0.5 * Math.sin(this.t * (6 + a.danger * 10));
      S.alarmMat.emissiveIntensity = 0.25 + a.danger * 5 * flash;
      for (const l of S.alarms) l.intensity = a.danger * 34 * flash;
      for (const [i, o] of S.litter.entries()) {
        const h = o.userData.home as THREE.Vector3;
        const u = this.t * (0.5 + (i % 5) * 0.12) + i * 1.9;
        o.position.set(h.x + Math.sin(u) * 0.55, h.y + Math.sin(u * 1.7 + i) * 0.6, h.z + Math.cos(u * 0.8) * 0.55);
        o.rotation.set(u * 1.3 + i, u * 0.9, Math.sin(u * 2.3) * 1.2);
      }
      const seeds = this.streaks.userData.seeds as number[];
      const pos = this.streaks.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < pos.count / 2; i++) {
        const y = 98 + ((seeds[i * 5 + 1] + this.t * seeds[i * 5 + 4]) % 24);
        pos.setXYZ(i * 2, seeds[i * 5], y, seeds[i * 5 + 2]);
        pos.setXYZ(i * 2 + 1, seeds[i * 5], y + seeds[i * 5 + 3], seeds[i * 5 + 2]);
      }
      pos.needsUpdate = true;
    }
    this.fanLight.update(dt, S.exhausts, S.intakes, this.warmLeft > 0 ? 1 : a.near, a.danger);
  }

  /**
   * Leave out of the picture what can't be seen in it: whatever's further up or
   * down the shaft than the haze lets through, and the rooms behind its walls
   * up by the bridge while he's still far below them. (By layer, so it's
   * nothing to do with who's turned what on or off.) A few times a second.
   */
  private updateCull(): void {
    if (this.t < this.cullT) return;
    this.cullT = this.t + 0.15;
    const y = this.player.camera.position.y;
    const up = y > Y20 - 16;
    const show = (o: THREE.Object3D, on: boolean): void => {
      if (this.culled.has(o) === !on) return;
      if (on) this.culled.delete(o);
      else this.culled.add(o);
      o.traverse((c) => c.layers.set(on ? 0 : 1));
    };
    for (const c of this.level.cull) show(c.o, c.annex ? up : Math.abs(c.at.y - y) - c.r < HAZE_REACH);
    show(this.level.annex.span.group, up);
    for (const s of this.liftList) show(s.L.model.group, Math.abs(s.L.y - y) < HAZE_REACH);
  }
  private cullT = 0;
  private culled = new Set<THREE.Object3D>();

  /** The dust hanging in the shaft round him; steam off the pipes, in fits. */
  private updateHaze(dt: number): void {
    const eye = this.player.camera.position;
    const pos = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const wrap = (v: number, c: number): number => c + ((((v - c + 9) % 18) + 18) % 18) - 9;
    const rise = this.air.on ? 7 : -0.12;
    for (let i = 0; i < pos.count; i++) {
      const s = i * 1.37;
      pos.setXYZ(
        i,
        wrap(pos.getX(i) + Math.sin(this.t * 0.4 + s) * dt * 0.12, eye.x),
        wrap(pos.getY(i) + (rise + Math.sin(s) * 0.08) * dt, eye.y),
        wrap(pos.getZ(i) + Math.cos(this.t * 0.33 + s) * dt * 0.12, eye.z)
      );
    }
    pos.needsUpdate = true;
    this.steamT -= dt;
    if (this.steamT > 0) return;
    this.steamT = 0.11;
    for (const [i, j] of this.level.steam.entries()) {
      if (Math.sin(this.t * 0.9 + i * 2.1) < 0.1) continue;
      const d = j.at.distanceTo(eye);
      if (d > 24) continue;
      this.particles.vapour(j.at, j.dir, 0.7, 0.85, 0.22, 3.2, 0.9);
    }
  }

  /** The arrow: over the nearest lift that'll take him on, or the door or vent that's next. */
  private updateMarker(): void {
    const p = this.player;
    const N = this.level.annex;
    let at: THREE.Vector3 | null = null;
    const free = p.alive && !p.cinematic && !this.dead && this.step !== 'intro' && this.step !== 'end' && !this.kp.open;
    if (free) {
      if (this.beats.has('span') && !this.beats.has('northDoor')) at = N.northDoor.clone().add(V(0, 0.9, 0.4));
      else if (this.beats.has('tried') && !this.beats.has('grilleA')) at = N.grilleA.at.clone().add(V(-0.25, 0.95, 0));
      else if (this.beats.has('grilleA') && !this.beats.has('ducts')) at = N.grilleA.at.clone().add(V(-0.25, 0.95, 0));
      else if (this.beats.has('grilleB') && !this.beats.has('eastDoor')) at = N.eastDoor.clone().add(V(0.4, 0.9, 0));
      else if (this.step === 'top') at = this.level.wayOut.clone().add(V(0, 1.45, 0.5));
      else {
        let bd = 9.5;
        for (const s of this.liftList) {
          if (s === this.onLift || (s.ways?.up === undefined && s.ways?.down === undefined) || s.mode === 'wreck' || s.mode === 'gone' || s.mode === 'dead') continue;
          const d = Math.hypot(s.L.x - p.position.x, s.L.z - p.position.z);
          if (Math.abs(s.L.y - p.position.y) > 3.2 || d > bd || (this.onLift?.ways && s.mode !== 'script')) continue;
          bd = d;
          at = V(s.L.x, s.L.y + 1.9, s.L.z);
        }
      }
    }
    this.marker.visible = !!at;
    if (at) {
      this.marker.position.copy(at).add(V(0, 0.12 * Math.sin(this.t * 4), 0));
      this.marker.material.opacity = THREE.MathUtils.clamp((at.distanceTo(p.camera.position) - 1.0) / 1.2, 0, 0.9);
    }
  }

  /** Two of Calamity Company aboard the south lift, coming down past him. */
  private sDescent(): void {
    const S = this.lifts;
    S.S.L.y = Math.max(S.S.L.y, S.SW.L.y + 24);
    for (const local of [V(-0.6, 0, -0.5), V(0.6, 0, 0.3)]) {
      const e = this.spawnEnemy(V(S.S.L.x + local.x, S.S.L.y, S.S.L.z + local.z), -Math.PI / 2);
      this.board(this.addGuard(e, 'rider', 2), S.S);
    }
    S.S.mode = 'script';
    S.S.target = LIFT_MIN;
    S.S.speed = 1.7;
  }

  /** Coming up under level 13: his lift's slowing (they've jammed it), and the west lift's sent down to meet it. */
  private barrelBeat(): void {
    const S = this.lifts;
    S.SW.mode = 'script';
    S.SW.target = SW_STOP;
    S.SW.speed = 1.6;
    S.SW.fault = false;
    S.W.mode = 'script';
    S.W.target = SW_STOP - 0.2;
    S.W.speed = 3.2;
    this.ctx.audio.electricCrackle(4);
  }

  /** Jammed. High overhead the ledge's door opens, and two of them wheel a barrel out to its edge. */
  private barrelStopped(): void {
    const S = this.lifts;
    const B = this.level.barrelLedge;
    const y = B.from.y;
    this.stopT = this.t;
    S.SW.mode = 'dead';
    this.shake = Math.max(this.shake, 0.45);
    this.ctx.audio.bodyThud(0);
    this.particles.electricSparks(V(S.SW.L.x + 0.3, S.SW.L.y + RAIL_H + 0.3, S.SW.L.z), 14);
    this.door(EV.barrel, 'w', B.from.z, true);
    const bar = explosiveBarrel();
    bar.position.set(B.from.x + 0.4, y, B.from.z);
    bar.add(this.flare);
    this.scene.add(bar);
    this.barrelProp = bar;
    const e1 = this.spawnEnemy(V(B.from.x - 0.2, y, B.from.z - 0.7), -Math.PI / 2);
    const g1 = this.addGuard(e1, 'walk', 1);
    g1.path = [V(B.edge.x - 0.25, y, B.from.z - 0.55)];
    g1.speed = 2.4;
    g1.onArrive = () => this.plant(g1);
    const e2 = this.spawnEnemy(V(B.from.x - 0.4, y, B.from.z + 0.3), -Math.PI / 2);
    const g2 = this.addGuard(e2, 'walk', 1);
    g2.path = [V(B.edge.x - 1.25, y, B.from.z + 0.3)];
    g2.speed = 1.6;
    g2.onArrive = () => this.plant(g2);
    g2.fireT = 99;
    this.barrelMan = g2;
  }
  private barrelMan: Guard | null = null;

  /** A shout from up there, and over the edge it goes: his eyes go up to it for a moment. */
  private pushBarrel(): void {
    const S = this.lifts;
    if (!this.barrelProp) return;
    const from = this.barrelProp.position.clone();
    this.barrelProp.removeFromParent();
    this.barrelProp = null;
    const g = explosiveBarrel();
    g.add(this.flare);
    this.scene.add(g);
    this.barrel = { g, p: from.add(V(0.5, 0.35, 0)), v: V(3.0, 1.5, 0), spin: V(3, 0, 5), aim: S.SW, t: 0 };
    const m = this.barrelMan;
    if (m?.e.alive) {
      m.e.pose = { handR: V(0.2, 1.0, -0.5), handL: V(-0.2, 1.0, -0.5), lean: -0.3 };
      this.later(0.6, () => (m.e.pose = null));
    }
    this.glance(() => (this.barrel ? this.barrel.p.clone() : V(S.SW.L.x, S.SW.L.y, S.SW.L.z)), 0.9);
  }

  /** The barrel: wheeled to the edge, then its fall, steered onto the jammed lift's deck; up it goes where it lands. */
  private updateBarrel(dt: number): void {
    const b = this.barrel;
    if (this.barrelProp && this.barrelProp.parent) {
      const B = this.level.barrelLedge;
      const k = THREE.MathUtils.smoothstep(this.t - this.stopT, 0.3, 2.0);
      const want = THREE.MathUtils.lerp(B.from.x + 0.4, B.edge.x - 0.45, k);
      this.barrelProp.position.x += (want - this.barrelProp.position.x) * Math.min(1, dt * 4);
      this.barrelProp.rotation.y = Math.sin(this.t * 3) * 0.05;
      const m = this.barrelMan;
      if (m?.e.alive && m.kind === 'rider') {
        m.local.x = this.barrelProp.position.x - 0.75;
        m.fireT = 99;
        m.e.pose = { handR: V(0.2, 0.95, -0.45), handL: V(-0.2, 0.95, -0.45), lean: -0.25 };
      }
    }
    if (this.flare.parent) this.flare.scale.setScalar(2.0 + Math.random() * 0.9);
    if (!b) return;
    b.t += dt;
    b.v.y -= BARREL_G * dt;
    this.particles.rocketTrail(b.p.clone().add(V(0, 0.5, 0)), b.v, 0.5);
    if (Math.random() < dt * 12) this.particles.sparks(b.p.clone().add(V(0, 0.8, 0)), V(0, 1, 0), 3);
    const aim = b.aim;
    if (b.t > 0.2) {
      b.p.x += (aim.L.x - b.p.x) * Math.min(1, dt * 3);
      b.p.z += (aim.L.z - b.p.z) * Math.min(1, dt * 3);
    }
    b.p.addScaledVector(b.v, dt);
    b.g.position.copy(b.p);
    b.g.rotation.x += b.spin.x * dt;
    b.g.rotation.z += b.spin.z * dt;
    // Onto a deck, or the ground
    let land: LiftState | null = null;
    for (const s of this.liftList) {
      if (s.mode === 'wreck' || s.mode === 'gone') continue;
      if (Math.abs(b.p.x - s.L.x) < LIFT_W / 2 + 0.2 && Math.abs(b.p.z - s.L.z) < LIFT_W / 2 + 0.2 && b.p.y <= s.L.y + 0.4 && b.p.y > s.L.y - 1.5 && b.v.y < 0) land = s;
    }
    if (land || b.p.y < 0.3) {
      const at = b.p.clone().add(V(0, 0.45, 0));
      this.flare.removeFromParent();
      b.g.removeFromParent();
      this.barrel = null;
      this.explode(at, 3.6, 'THE BARREL');
      if (land) {
        this.wreck(land);
        if (land === this.lifts.SW) this.malfunction(this.lifts.W);
      }
      this.beats.add('barrelDone');
      const m = this.barrelMan;
      if (m?.e.alive) m.fireT = 0.8;
    }
  }

  /**
   * The west lift's taken a hit from the blast: it lurches, drops, sparks,
   * its gate slams, and it grinds down to level 7, where it dies.
   */
  private malfunction(s: LiftState): void {
    s.escort = null;
    s.ways = null;
    s.fault = true;
    s.L.y -= 0.5;
    s.mode = 'script';
    s.target = HALL_Y;
    s.speed = 0.8;
    this.shake = Math.max(this.shake, 0.8);
    this.ctx.audio.electrocute();
    this.particles.electricSparks(V(s.L.x + 0.3, s.L.y - 0.5, s.L.z - 0.2), 26);
    this.later(0.6, () => this.particles.electricSparks(V(s.L.x + 0.3, s.L.y - 0.5, s.L.z - 0.2), 18));
  }

  /** Level 7's corridor guards. */
  private spawnHall(): void {
    if (this.beats.has('hallSpawned')) return;
    this.beats.add('hallSpawned');
    for (const h of this.level.hallGuards) {
      const e = this.spawnEnemy(h.pos, h.yaw);
      const g = this.addGuard(e, 'ai', 2);
      g.ai = this.makeAI(e);
    }
  }

  /** The machine gun coming down on the north-east lift as he goes up the north-west one. */
  private mgDescent(): void {
    const S = this.lifts;
    S.E.mode = 'script';
    S.E.target = 30;
    S.E.speed = 1.8;
    const e = this.spawnEnemy(V(0, -50, 0), 0);
    e.setTurretGunner(true);
    const g = this.addGuard(e, 'gunner', 3);
    g.lift = S.E;
    this.gunner = g;
    this.gunT = 3.2;
  }

  /**
   * The laser: two of them out in its bay with it, and it wakes. The crew's
   * lift's brought down into its line, under his: it's them it's after first.
   */
  private laserBeat(): void {
    if (this.beats.has('laser')) return;
    this.beats.add('laser');
    for (const dz of [1.75, -1.75]) {
      const e = this.spawnEnemy(V(-A - 1.3, LASER_Y, -SH + dz), -Math.PI / 2);
      const g = this.addGuard(e, 'op', 2);
      g.local.copy(e.position);
      g.fireT = 2.8 + Math.random();
      this.laserOps.push(g);
    }
    const NE = this.lifts.NE;
    NE.mode = 'script';
    NE.target = CREW_LO;
    NE.speed = 6;
    this.lz.phase = 'warm';
    this.lz.t = 0;
    this.lz.settle = 0;
  }

  /** Where the laser would point to look at `at`, in its own frame (yaw within what the bay lets it turn). */
  private laserAngles(at: THREE.Vector3): [number, number] {
    const Lz = this.level.laser;
    Lz.group.updateMatrixWorld(true);
    const d = Lz.group.worldToLocal(at.clone()).sub(LASER_PIVOT);
    const yaw = THREE.MathUtils.clamp(Math.atan2(-d.x, -d.z), -LASER_YAW, LASER_YAW);
    const pitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -1.0, 0.8);
    return [yaw, pitch];
  }

  /** The laser turned toward a yaw and pitch, at a rate. */
  private aimLaser(yaw: number, pitch: number, rate: number, dt: number): void {
    const Lz = this.level.laser;
    const r = Math.min(1, dt * rate);
    Lz.yaw.rotation.y += (yaw - Lz.yaw.rotation.y) * r;
    Lz.pitch.rotation.x += (pitch - Lz.pitch.rotation.x) * r;
  }

  /** Down the barrel from the muzzle, to the first thing in the way (or no further east than `cutX`). */
  private laserRay(cutX: number | null): { from: THREE.Vector3; dir: THREE.Vector3; len: number; hit: boolean } {
    const Lz = this.level.laser;
    Lz.group.updateMatrixWorld(true);
    const from = Lz.muzzle.getWorldPosition(new THREE.Vector3());
    const dir = from.clone().sub(Lz.pitch.getWorldPosition(new THREE.Vector3())).normalize();
    this.raycaster.set(from, dir);
    this.raycaster.far = 70;
    // (through the crew's lift's own wires: they're never what it's after)
    const wires = this.lifts.NE.L.ropes;
    const h = this.raycaster.intersectObjects(this.losTargets, false).find((i) => {
      for (let o: THREE.Object3D | null = i.object; o; o = o.parent) if (o === wires) return false;
      return true;
    });
    let len = h ? h.distance : 70;
    let hit = !!h;
    if (cutX !== null && dir.x > 0.05) {
      const c = (cutX - from.x) / dir.x;
      if (c > 0 && c < len) {
        len = c;
        hit = true;
      }
    }
    return { from, dir, len, hit };
  }

  /** The sight: a red line down the barrel, a dot where it lands. */
  private drawSight(on: boolean, cutX: number | null): void {
    this.aimLine.visible = on;
    this.aimDot.visible = false;
    if (!on) return;
    const r = this.laserRay(cutX);
    const end = r.from.clone().addScaledVector(r.dir, r.len);
    this.aimLine.position.copy(r.from);
    this.aimLine.lookAt(end);
    this.aimLine.scale.set(1, 1, r.len);
    this.aimDot.visible = r.hit;
    this.aimDot.position.copy(end).addScaledVector(r.dir, -0.06);
    this.aimDot.scale.setScalar(0.4 + Math.random() * 0.12);
  }

  /** The beam, this frame: drawn, sparking where it ends, killing him if he's in it, bringing down any lift but the crew's whose wires or deck it's through. */
  private fireBeam(dt: number, cutX: number | null): void {
    const p = this.player;
    const S = this.lifts;
    const { from, dir, len, hit } = this.laserRay(cutX);
    const end = from.clone().addScaledVector(dir, len);
    for (const b of [this.beam, this.beamCore]) {
      b.visible = true;
      b.position.copy(from);
      b.lookAt(end);
      b.scale.set(1 + Math.random() * 0.3, 1 + Math.random() * 0.3, len);
    }
    (this.level.laser.glow.material as THREE.SpriteMaterial).opacity = 1;
    if (hit) {
      this.particles.sparks(end, dir.clone().negate(), 3);
      if (Math.random() < dt * 20) this.particles.electricSparks(end, 3);
    }
    const pe = p.position.clone().add(V(0, 1.0, 0));
    const along = THREE.MathUtils.clamp(pe.clone().sub(from).dot(dir), 0, len);
    if (p.alive && from.clone().addScaledVector(dir, along).distanceTo(pe) < 0.7) p.kill('THE LASER', from);
    for (const s of this.liftList) {
      if (s === S.NE || s.mode === 'wreck' || s.mode === 'gone') continue;
      for (let t = 0; t < len; t += 0.3) {
        const q = from.clone().addScaledVector(dir, t);
        if (Math.abs(q.x - s.L.x) < LIFT_W / 2 && Math.abs(q.z - s.L.z) < LIFT_W / 2 && q.y > s.L.y - 0.35 && q.y < CROWN_Y) {
          this.wreck(s);
          break;
        }
      }
    }
  }

  /**
   * His lift's brake gone after the laser's first shot (it's cut the north-west
   * lift's wires, and the jolt's had his): it grinds down, stop-start, into the
   * beam's line. The middle lift's sent down past it.
   */
  private sinkN(): void {
    if (this.beats.has('sink')) return;
    this.beats.add('sink');
    const S = this.lifts;
    const N = S.N;
    if (N.mode === 'wreck' || N.mode === 'gone') return;
    N.mode = 'script';
    N.target = N_SINK;
    N.speed = 0.45;
    N.fault = true;
    N.jam = 'FAULT';
    this.ctx.audio.electricCrackle(2);
    this.shake = Math.max(this.shake, 0.5);
    this.particles.electricSparks(V(N.L.x, N.L.y + RAIL_H + 0.3, N.L.z), 12);
    S.C.mode = 'script';
    S.C.target = C_DOWN;
    S.C.speed = 5;
    this.later(1.4, () => this.setObjective('YOUR LIFT IS SINKING INTO THE LASER'));
  }

  /** On to the next part of its round. */
  private laserPhase(ph: LaserPhase): void {
    const z = this.lz;
    const S = this.lifts;
    const was = z.phase;
    z.phase = ph;
    z.t = 0;
    const Lz = this.level.laser;
    const dist = this.player.position.distanceTo(Lz.group.position);
    if (was === 'fire' || was === 'ffire') {
      this.laserSound?.fire(false);
      this.beam.visible = this.beamCore.visible = false;
    }
    if (ph === 'charge') {
      z.juked = false;
      z.dir = z.c % 2 === 0 ? 1 : -1;
    }
    if (ph === 'fire' || ph === 'ffire') {
      this.laserSound?.fire(true);
      this.ctx.audio.explosion(dist * 0.5);
      this.shake = Math.max(this.shake, 0.45);
      this.drawSight(false, null);
    }
    if (ph === 'cool' && was === 'fire' && z.c === 0) this.sinkN();
    if (ph === 'final') {
      // he's off it: the sight goes onto his old lift, and that's the last of it
      if (S.N.mode === 'wreck' || S.N.mode === 'gone') {
        this.laserPhase('spent');
        return;
      }
    }
    if (ph === 'ffire') {
      z.lockY = Lz.yaw.rotation.y;
      z.lockP = Lz.pitch.rotation.x;
      z.dir = Math.random() < 0.5 ? 1 : -1;
    }
    if (ph === 'spent') {
      this.laserFire = 2;
      this.beats.add('laserDone');
      this.laserSound?.set(0);
      this.drawSight(false, null);
      this.setObjective('');
      if (S.NE.mode === 'script') S.NE.speed = 3;
      for (const g of this.laserOps) if (g.e.alive) g.fireT = 0.8;
    }
  }

  /**
   * The laser's round. Warmed, and on the crew's lift: three times over the
   * sight tracks them and locks, they jump their lift up (or drop it) out of
   * it, and it fires where they were and sweeps across, first one way then
   * the other; then it's at his lift, and his is crawling up into its line
   * while theirs comes up past it: he's to get across.
   */
  private updateLaser(dt: number): void {
    const Lz = this.level.laser;
    const S = this.lifts;
    const z = this.lz;
    const NE = S.NE;
    const N = S.N;
    this.laserSound?.setDistance(this.player.position.distanceTo(Lz.group.position));
    if (z.phase === 'off') return;
    z.t += dt;
    const crew = V(NE.L.x, NE.L.y + 1.0, NE.L.z);
    const his = V(N.L.x, N.L.y + 1.2, N.L.z);
    let charge = 0;
    let sight = false;
    let cut: number | null = null;
    // (on their lift before it's time: straight to the last of it)
    // (he's away on the middle lift, or got himself onto the crew's: one last shot, at the lift he's left)
    if (z.phase === 'warm' || z.phase === 'charge' || z.phase === 'cool') {
      if (this.beats.has('cUp')) this.laserPhase('final');
      else if (this.onLift === NE && !this.beats.has('viaCrew')) {
        this.beats.add('viaCrew');
        NE.escort = null;
        NE.mode = 'script';
        NE.target = NE_TOP;
        NE.speed = 3;
        this.laserPhase('final');
      }
    }
    switch (z.phase) {
      case 'warm': {
        const [y, pt] = this.laserAngles(crew);
        this.aimLaser(y, pt, 1.5, dt);
        z.k = Math.min(0.25, z.k + dt * 0.08);
        charge = z.k;
        // both lifts where they're going, a moment, and it starts
        const there = N.mode === 'hold' && NE.mode === 'hold' && Math.abs(NE.L.y - CREW_LO) < 0.05 && Math.abs(N.L.y - N_HOLD) < 0.05;
        z.settle = there ? z.settle + dt : 0;
        if (z.settle > 1.0) this.laserPhase('charge');
        break;
      }
      case 'charge': {
        if (z.t < LOCK_T) {
          const [y, pt] = this.laserAngles(crew);
          this.aimLaser(y, pt, 7, dt);
          z.lockY = Lz.yaw.rotation.y;
          z.lockP = Lz.pitch.rotation.x;
        } else this.aimLaser(z.lockY - z.dir * SWEEP, z.lockP, 6, dt);
        if (!z.juked && z.t >= JUKE_T) {
          // locked on: and they're gone out of it
          z.juked = true;
          NE.mode = 'script';
          NE.target = CREW_HI;
          NE.speed = 7;
          this.ctx.audio.electricCrackle(this.player.position.distanceTo(NE.L.model.group.position) * 0.6);
        }
        charge = 0.25 + 0.75 * Math.min(1, z.t / CHARGE_T);
        sight = true;
        if (z.t >= CHARGE_T) this.laserPhase('fire');
        break;
      }
      case 'fire': {
        // where they were, and across: one way, then the next time the other
        const k = THREE.MathUtils.smoothstep(z.t, 0, FIRE_T);
        Lz.yaw.rotation.y = z.lockY + z.dir * SWEEP * (2 * k - 1);
        Lz.pitch.rotation.x = z.lockP;
        this.fireBeam(dt, null);
        charge = 1;
        if (z.t >= FIRE_T) this.laserPhase('cool');
        break;
      }
      case 'cool':
        charge = Math.max(0.25, 1 - z.t / 0.5);
        // (and back down into its line, for the next go: they're the bait, keeping it off him)
        if (z.t >= 0.2 && NE.mode === 'hold' && NE.L.y > CREW_LO + 0.05) {
          NE.mode = 'script';
          NE.target = CREW_LO;
          NE.speed = 4;
        }
        if (z.t >= COOL_T) {
          z.c++;
          this.laserPhase('charge');
        }
        break;
      case 'final': {
        // the sight on the lift he's left, a moment, and it fires
        const [y, pt] = this.laserAngles(his);
        this.aimLaser(y, pt, 4, dt);
        charge = 0.4 + 0.6 * Math.min(1, z.t / 1.3);
        sight = true;
        cut = N.L.x + LIFT_W / 2;
        if (z.t >= 1.3) this.laserPhase('ffire');
        break;
      }
      case 'ffire': {
        const k = THREE.MathUtils.smoothstep(z.t, 0, 1.0);
        Lz.yaw.rotation.y = z.lockY + z.dir * 0.12 * (2 * k - 1);
        Lz.pitch.rotation.x = z.lockP;
        this.fireBeam(dt, N.L.x + LIFT_W / 2);
        charge = 1;
        if (z.t >= 1.0) this.laserPhase('spent');
        break;
      }
      default:
        break;
    }
    if (z.phase === 'spent') {
      // spent: smoking, the coils dull
      (Lz.coilMat as THREE.MeshStandardMaterial).emissiveIntensity *= 1 - Math.min(1, dt);
      (Lz.glow.material as THREE.SpriteMaterial).opacity *= 1 - Math.min(1, dt * 2);
      if (Math.random() < dt * 4) this.particles.smokeColumn(Lz.muzzle.getWorldPosition(new THREE.Vector3()), 0.4, 1);
      return;
    }
    if (z.phase !== 'fire' && z.phase !== 'ffire') this.drawSight(sight, cut);
    (Lz.coilMat as THREE.MeshStandardMaterial).emissiveIntensity = charge * 3 * (0.8 + Math.random() * 0.4);
    Lz.consoleMat.emissiveIntensity = 0.3 + charge * 1.5;
    if (z.phase !== 'fire' && z.phase !== 'ffire') {
      (Lz.glow.material as THREE.SpriteMaterial).opacity = Math.min(1, charge * 1.3);
      Lz.glow.scale.setScalar(0.2 + charge * 1.4 + Math.random() * 0.15 * charge);
    }
    if (Math.random() < dt * 10 * charge) this.particles.electricSparks(Lz.muzzle.getWorldPosition(new THREE.Vector3()), 3);
    this.laserSound?.set(charge);
  }

/** The south-east lift, coming up fast with the last of them aboard, firing; and the crew's answer. */
  private seClimb(): void {
    const S = this.lifts;
    S.SE.mode = 'script';
    S.SE.target = NE_TOP + 1;
    S.SE.speed = 9;
    for (const local of [V(-0.8, 0, -0.7), V(0.7, 0, -0.8), V(0.0, 0, 0.7)]) {
      const e = this.spawnEnemy(V(S.SE.L.x + local.x, S.SE.L.y, S.SE.L.z + local.z), 0);
      this.board(this.addGuard(e, 'rider', 2), S.SE);
    }
    this.rocketT = 0;
    this.seT = this.t;
  }

  private updateRocket(dt: number): void {
    const S = this.lifts;
    if (this.rocketT >= 0 && !this.bz && !this.rocket && S.SE.mode !== 'wreck' && S.SE.mode !== 'gone') {
      this.rocketT += dt;
      // (once they've caught up with the crew's lift)
      const ready = this.rocketT > 2 && Math.abs(S.SE.L.y - S.NE.L.y) < 6 && S.NE.mode !== 'wreck' && S.NE.mode !== 'gone';
      if (ready) {
        this.bz = { t: 0, fired: false, man: this.crew[0], back: false };
        this.rocketMan = this.crew[0];
      }
    }
    if (this.bz) this.updateBazooka(dt);
    const r = this.rocket;
    if (!r) return;
    r.t += dt;
    r.p.addScaledVector(r.v, dt);
    r.g.position.copy(r.p);
    this.particles.rocketTrail(r.p, r.v.clone().normalize().negate());
    const tgt = V(S.SE.L.x, S.SE.L.y + 1.0, S.SE.L.z);
    if (r.p.distanceTo(tgt) < 1.4 || r.t > 2) {
      r.g.removeFromParent();
      this.rocket = null;
      this.explode(tgt, 3.6, 'THE CREW\'S ROCKET');
      this.wreck(S.SE);
    }
  }

  /**
   * The rocket man: down for the launcher where it leans on the speaker, up
   * onto his shoulder, turned onto them and aimed, the shot (the kick, the
   * blast out of the back), down to his hip, a cheer, and back where it was.
   * The launcher's on him in his own frame; his hands are on its grips.
   */
  private updateBazooka(dt: number): void {
    const b = this.bz!;
    b.t += dt;
    const t = b.t;
    const e = b.man.e;
    const Lc = this.disco.launcher;
    const S = this.lifts;
    const tgt = V(S.SE.L.x, S.SE.L.y + 1.0, S.SE.L.z);
    const T_GRAB = 0.75;
    const T_UP = 1.5;
    const T_FIRE = 2.6;
    const T_DOWN = 3.7;
    const T_LOW = 4.3;
    const T_PUT = 6.0;
    const T_END = 6.9;
    const ss = THREE.MathUtils.smoothstep;
    if (t < T_GRAB || t >= T_PUT) {
      // Bending to it (or putting it back): the launcher where it rests, his hand to it
      if (t >= T_PUT && !b.back) {
        b.back = true;
        this.disco.group.add(Lc);
        Lc.position.copy(this.launcherRest.pos);
        Lc.quaternion.copy(this.launcherRest.quat);
      }
      const rest = this.disco.group.localToWorld(this.launcherRest.pos.clone());
      const k = t < T_GRAB ? ss(t, 0, T_GRAB * 0.8) : 1 - ss(t, T_PUT + 0.3, T_END);
      e.faceToward(rest, dt, 6);
      e.root.updateMatrixWorld(true);
      const hand = e.root.worldToLocal(rest.clone());
      e.pose = { crouch: 0.6 * k, lean: -0.5 * k, handR: hand.lerp(V(0.22, 0.95, -0.1), 1 - k), curl: 0.7, head: new THREE.Euler(0.3 * k, 0, 0) };
      if (t >= T_END) {
        e.pose = null;
        this.bz = null;
        this.rocketMan = null;
      }
      return;
    }
    if (Lc.parent !== e.root) {
      e.root.add(Lc);
      Lc.rotation.set(0, 0, 0);
    }
    // Hip carry, or on the shoulder (k), aimed at them
    const k = t < T_UP ? ss(t, T_GRAB, T_UP) : t < T_DOWN ? 1 : 1 - ss(t, T_DOWN, T_LOW);
    if (t < T_DOWN + 0.2) e.faceToward(tgt, dt, 5);
    else e.faceToward(this.player.position, dt, 3);
    e.root.updateMatrixWorld(true);
    const shoulder = V(0.19, 1.56, 0.05);
    const local = e.root.worldToLocal(tgt.clone()).sub(shoulder);
    const pitch = THREE.MathUtils.clamp(Math.atan2(local.y, Math.hypot(local.x, local.z)), -0.7, 0.7);
    const kick = t > T_FIRE ? Math.exp(-(t - T_FIRE) * 6) : 0;
    const carry = V(0.24, 1.0, -0.2);
    Lc.position.lerpVectors(carry, shoulder, k);
    Lc.position.z += 0.14 * kick;
    Lc.rotation.set(THREE.MathUtils.lerp(0.85, pitch, k) + 0.3 * kick, 0, 0);
    Lc.updateMatrix();
    const gripR = V(0, -0.17, -0.2).applyMatrix4(Lc.matrix);
    const gripL = V(0, -0.11, -0.4).applyMatrix4(Lc.matrix);
    const cheer = t > T_LOW ? Math.max(0, Math.sin((t - T_LOW) * 9)) : 0;
    const handL = t > T_LOW + 0.1 ? V(-0.22, 1.75 + cheer * 0.3, -0.1) : gripL;
    e.pose = {
      handR: gripR,
      handL,
      curl: 1,
      stance: 0.5 * k,
      crouch: 0.12 * k + 0.1 * kick,
      lean: 0.06 * k - 0.22 * kick,
      head: new THREE.Euler(-pitch * 0.6 * k + 0.1 * k, 0, 0)
    };
    if (!b.fired && t >= T_FIRE) {
      b.fired = true;
      Lc.updateMatrixWorld(true);
      const muzzle = Lc.localToWorld(V(0, 0, -0.5));
      const rear = Lc.localToWorld(V(0, 0, 0.5));
      this.fireRocket(muzzle, tgt.clone().sub(muzzle).normalize(), rear);
    }
  }

  /** The rocket away: the flash at the mouth, the blast and the smoke out of the back. */
  private fireRocket(from: THREE.Vector3, dir: THREE.Vector3, rear: THREE.Vector3): void {
    const v = dir.clone().multiplyScalar(28);
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 8), new THREE.MeshStandardMaterial({ color: 0x4e5534 }));
    body.rotation.x = Math.PI / 2;
    g.add(body);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffb040 }));
    flame.position.z = 0.3;
    g.add(flame);
    g.position.copy(from);
    g.lookAt(from.clone().sub(v));
    this.scene.add(g);
    this.rocket = { g, p: from.clone(), v, t: 0 };
    const back = dir.clone().negate();
    this.ctx.audio.rocketLaunch(from.distanceTo(this.player.position));
    this.particles.muzzleFlash(from, dir);
    this.particles.muzzleFlash(rear, back);
    this.flashPool.flash(rear, 22);
    this.particles.smokeColumn(rear.clone().addScaledVector(back, 0.4), 0.7, 4);
    this.particles.sparks(rear, back, 14);
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - from.distanceTo(this.player.position) / 12, 0, 0.5));
  }

  /** The cab: his. No one left to shoot at him; the door's the way out. */
  private reachTop(): void {
    this.step = 'top';
    this.setObjective('');
    for (const g of this.guards) {
      g.ai?.dispose();
      g.ai = null;
    }
  }

  /** His shoulder to the door and on through it: the end of the shaft, and the top floor's next. */
  private walkOut(): void {
    if (this.step === 'end') return;
    this.step = 'end';
    const p = this.player;
    p.cinematic = true;
    this.setPrompt(null);
    this.level.cabShut.disabled = true;
    this.outFrom = { at: p.position.clone(), yaw: p.yaw, pitch: p.pitch, t: 0 };
    this.ctx.audio.doorOpen();
    for (const at of [0.35, 0.8, 1.25, 1.7]) this.later(at, () => this.ctx.audio.footstep(false, false));
    this.fadeEl.style.background = '#000';
    this.later(1.05, () => {
      this.fadeEl.style.transition = 'opacity 0.85s';
      this.fadeEl.style.opacity = '1';
    });
    this.later(2.1, () => this.ctx.bus.emit(Events.Level18Top));
  }
  private outFrom: { at: THREE.Vector3; yaw: number; pitch: number; t: number } | null = null;

  /** That: the door swinging away in front of him, and him through it. */
  private stepOut(dt: number): void {
    const o = this.outFrom!;
    const p = this.player;
    const ease = (x: number): number => THREE.MathUtils.smoothstep(x, 0, 1);
    o.t += dt;
    this.level.cabDoor.rotation.y = -1.66 * ease(o.t / 0.6);
    const to = this.level.wayOut;
    // (in line with it first, then through)
    const k = ease(o.t / 0.55);
    p.position.x = THREE.MathUtils.lerp(o.at.x, to.x + 0.08, k);
    p.position.z = THREE.MathUtils.lerp(o.at.z, Math.min(o.at.z, to.z - 0.1), k) + 3.4 * Math.max(0, o.t - 0.3) * ease((o.t - 0.3) / 0.6) * 0.62;
    p.position.y = to.y;
    p.yaw = o.yaw + Math.atan2(Math.sin(Math.PI - o.yaw), Math.cos(Math.PI - o.yaw)) * k;
    p.pitch = o.pitch * (1 - k);
  }

  /** The two in the site office, waiting for whoever comes down for the code. */
  private spawnOffice(): void {
    for (const h of this.level.codeRoom.guards) {
      const e = this.spawnEnemy(h.pos, h.yaw);
      const g = this.addGuard(e, 'rider', 2);
      this.plant(g);
      g.fireT = 1.6 + Math.random();
    }
  }

  // ================================================================ the swing room

  /**
   * His lift stopped short of level 14. Across the shaft and above him, a
   * second later, they blow the swing room's door out; and out of it they
   * come for the ropes, one every half second, and swing the width of the
   * shaft onto his lift.
   */
  private swingBeat(): void {
    const S = this.lifts;
    const W = this.level.swing;
    S.N.mode = 'script';
    S.N.target = SWING_Y;
    S.N.speed = 1.4;
    S.N.jam = 'STOP';
    S.N.ways = null;
    this.ctx.audio.electricCrackle(4);
    this.swingT = this.t;
    this.swingHold = 0;
    W.ropes.forEach((r, i) => {
      const e = this.spawnEnemy(r.back.clone(), 0);
      const g = this.addGuard(e, 'swing', 1);
      g.fireT = 99;
      const sw = this.swingers.find((w) => w.i === i)!;
      sw.g = g;
      sw.phase = 'wait';
      sw.t = -(1.3 + i * 0.5);
    });
  }

  /** The swing room's door: blown off its frame a second after his lift's stopped, out into the shaft, tumbling down it. */
  private updateSwingRoom(dt: number): void {
    if (this.beats.has('swing') && !this.beats.has('doorOut')) {
      if (this.lifts.N.mode === 'hold') this.swingHold += dt;
      if (this.swingHold >= 1.0) this.blowDoor();
    }
    const d = this.slab;
    if (!d) return;
    d.t += dt;
    d.v.y -= 18 * dt;
    d.m.position.addScaledVector(d.v, dt);
    d.m.rotation.x += d.w.x * dt;
    d.m.rotation.y += d.w.y * dt;
    d.m.rotation.z += d.w.z * dt;
    if (d.m.position.y < 1.2 || d.t > 8) {
      if (d.m.position.y < 1.2) {
        this.particles.dust(d.m.position.clone().setY(0.4), 2.5, 2);
        this.ctx.audio.carCrash(d.m.position.distanceTo(this.player.position));
      }
      d.m.removeFromParent();
      this.slab = null;
    }
  }

  private blowDoor(): void {
    this.beats.add('doorOut');
    const m = this.level.swing.door;
    const at = m.position.clone();
    const dist = at.distanceTo(this.player.position);
    this.ctx.audio.explosion(dist);
    this.flashPool.flash(at, 24);
    this.particles.dust(at.clone().add(V(0, -1, -0.6)), 2.6, 3);
    this.particles.sparks(at, V(0, 0.4, -1), 30);
    this.particles.smokeColumn(at.clone().add(V(0, 0, -0.8)), 1.0, 3);
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - dist / 30, 0, 0.5));
    this.slab = { m, v: V(0.4, 2.6, -4.6), w: V(-2.4, 0.5, 0.8), t: 0 };
  }

  /** A rope: a thin cylinder from its root up its +Y, a hairline down it. */
  private makeRope(): THREE.Mesh {
    const rope = new THREE.Mesh(this.ropeGeo, this.ropeMat);
    rope.frustumCulled = false;
    const line = new THREE.Line(this.ropeLineGeo, this.ropeLineMat);
    line.frustumCulled = false;
    rope.add(line);
    this.scene.add(rope);
    return rope;
  }

  /** The swing room's ropes, off the beam across the shaft, tied off on their hooks over its door. */
  private setupRopes(): void {
    const W = this.level.swing;
    W.ropes.forEach((r, i) => {
      const rope = this.makeRope();
      const L = r.anchor.distanceTo(r.grab.clone().add(V(0, 1.95, 0)));
      this.swingers.push({ g: null as unknown as Guard, i, rope, anchor: r.anchor, grab: r.grab, phase: 'wait', t: -99, L, th: 0, w: 0, th0: 0, th1: 0, from: new THREE.Vector3(), hang: null });
      this.setRope(rope, r.anchor, r.hook);
    });
  }

  /** Where the hand on a rope is, at angle th off straight down (toward the north lift positive). */
  private ropeEnd(sw: Swinger, th = sw.th): THREE.Vector3 {
    return V(sw.anchor.x, sw.anchor.y - Math.cos(th) * sw.L, sw.anchor.z - Math.sin(th) * sw.L);
  }

  private updateSwinger(sw: Swinger, dt: number): void {
    const e = sw.g.e;
    const N = this.lifts.N;
    sw.t += dt;
    switch (sw.phase) {
      case 'wait':
        // (behind the door: his go counted from the lift's stop, half a second after the one before him)
        if (N.mode !== 'hold') sw.t -= dt;
        e.setWalk(0);
        e.faceToward(sw.grab, dt, 6);
        if (sw.t >= 0 && this.beats.has('doorOut')) {
          sw.phase = 'run';
          sw.t = 0;
        }
        break;
      case 'run': {
        const d = sw.grab.clone().sub(e.position).setY(0);
        const len = d.length();
        e.setWalk(1);
        e.setRun(true);
        e.faceToward(sw.grab, dt, 12);
        e.position.addScaledVector(d.divideScalar(Math.max(len, 1e-4)), Math.min(len, 5.5 * dt));
        if (len < 0.08) {
          e.setWalk(0);
          e.setRun(false);
          sw.phase = 'grab';
          sw.t = 0;
          // From the lip, right across: let go over the near rail of his lift
          const hand = sw.grab.clone().add(V(0, 1.95, 0));
          sw.L = hand.distanceTo(sw.anchor);
          sw.th0 = Math.atan2(sw.anchor.z - hand.z, sw.anchor.y - hand.y);
          sw.th = sw.th0;
          const over = N.L.z + LIFT_W / 2 - 0.3;
          sw.th1 = Math.asin(THREE.MathUtils.clamp((sw.anchor.z - over) / sw.L, -1, 1));
        }
        break;
      }
      case 'grab': {
        // up for the rope, and off the lip
        const k = THREE.MathUtils.smoothstep(sw.t, 0, 0.2);
        e.pose = { handR: V(0.06, 1.5 + 0.45 * k, -0.25 + 0.2 * k), handL: V(-0.06, 1.45 + 0.4 * k, -0.25 + 0.2 * k), curl: k, crouch: 0.35 * Math.sin(Math.min(1, sw.t / 0.25) * Math.PI) };
        e.root.rotation.y = 0;
        e.yaw = 0;
        if (sw.t > 0.25) {
          sw.phase = 'swing';
          sw.t = 0;
          sw.w = 0;
          this.ctx.audio.punchSwish();
        }
        break;
      }
      case 'swing': {
        // flung across: down through the bottom of it, fast, and up the far side to let go over the lift
        const u = Math.min(1, sw.t / SWING_SECS);
        const f = u - Math.sin(2 * Math.PI * u) / (2 * Math.PI);
        sw.th = sw.th0 + (sw.th1 - sw.th0) * f;
        sw.w = ((sw.th1 - sw.th0) * (1 - Math.cos(2 * Math.PI * u))) / SWING_SECS;
        const hand = this.ropeEnd(sw);
        e.position.copy(hand).addScaledVector(V(0, Math.cos(sw.th), Math.sin(sw.th)), -1.95);
        e.yaw = 0;
        e.pose = { handR: V(0.05, 2.0, -0.04), handL: V(-0.05, 1.9, -0.04), curl: 1, liftL: 0.6, liftR: 0.35 };
        if (u >= 1) {
          sw.phase = 'jump';
          sw.t = 0;
          sw.from.copy(e.position);
        }
        break;
      }
      case 'jump': {
        // off it, over the rail, down onto the deck
        const to = V(N.L.x + (sw.i - 1) * 0.8, N.L.y, N.L.z + 0.5 - (sw.i === 1 ? 0.55 : 0));
        const k = Math.min(1, sw.t / 0.35);
        e.position.lerpVectors(sw.from, to, k);
        e.position.y += Math.sin(k * Math.PI) * 0.3;
        e.pose = { crouch: 0.45 * k, handR: V(0.3, 1.3, -0.2), handL: V(-0.3, 1.3, -0.2), curl: 1 };
        if (k >= 1) {
          sw.phase = 'done';
          e.pose = null;
          e.root.rotation.x = 0;
          this.board(sw.g, N);
          sw.g.fireT = 0.5 + sw.i * 0.25;
          this.ctx.audio.bodyThud(this.player.position.distanceTo(e.position));
          return;
        }
        break;
      }
      default:
        break;
    }
    e.update(dt);
    // (along the rope while he's on it)
    e.root.rotation.x = sw.phase === 'swing' ? sw.th : sw.phase === 'jump' ? sw.th * (1 - Math.min(1, sw.t / 0.2)) : 0;
  }

  /**
   * Shot on the rope: he hangs off it by the wrist a moment, swinging on,
   * and then his grip goes (letGo) and he drops. Heavy in the air, so he
   * turns and sways rather than flailing; and the rope's pull is held under
   * what his joints take, so it can't tear him apart.
   */
  private hang(sw: Swinger): void {
    const e = sw.g.e;
    this.pooled.add(e);
    e.root.rotation.x = 0;
    const fore = e.ragdollPart('foreR');
    if (!fore) {
      sw.phase = 'loose';
      return;
    }
    for (const b of e.ragdollParts().values()) {
      b.linearDamping = 0.4;
      b.angularDamping = 0.6;
    }
    const a = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC });
    a.position.set(sw.anchor.x, sw.anchor.y, sw.anchor.z);
    this.world.addBody(a);
    const dist = Math.hypot(fore.position.x - sw.anchor.x, fore.position.y - sw.anchor.y, fore.position.z - sw.anchor.z);
    const c = new CANNON.DistanceConstraint(a, fore, dist, 6e3);
    this.world.addConstraint(c);
    sw.hang = { c, a };
    sw.phase = 'hang';
    this.later(0.35 + Math.random() * 0.35, () => this.letGo(sw));
    // (still going the way the swing had him going, though dead weight doesn't carry it the way he was)
    const v = sw.w * sw.L * 0.45;
    e.launch(V(0, Math.sin(sw.th) * v, -Math.cos(sw.th) * v));
  }

  /** The dead hand comes off the rope: down he goes, and the rope swings on without him. */
  private letGo(sw: Swinger): void {
    if (!sw.hang || sw.phase !== 'hang') return;
    this.world.removeConstraint(sw.hang.c);
    this.world.removeBody(sw.hang.a);
    sw.hang = null;
    sw.phase = 'loose';
    const e = sw.g.e;
    this.pooled.delete(e);
    const f = e.ragdollPart('foreR');
    if (f) {
      sw.th = Math.atan2(sw.anchor.z - f.position.z, sw.anchor.y - f.position.y);
      sw.w = 0;
    }
    for (const b of e.ragdollParts().values()) {
      b.linearDamping = 0.02;
      b.angularDamping = 0.35;
    }
    e.wakeCorpse();
  }

  /** The hand of a body hung by the forearm: down the forearm from its middle. */
  private handOf(fore: CANNON.Body): THREE.Vector3 {
    const q = new THREE.Quaternion(fore.quaternion.x, fore.quaternion.y, fore.quaternion.z, fore.quaternion.w);
    return V(fore.position.x, fore.position.y, fore.position.z).add(V(0, -0.13, 0).applyQuaternion(q));
  }

  /** Every swing rope drawn: tied off, in a hand, under a body, or swinging empty. */
  private updateRopes(dt: number): void {
    for (const sw of this.swingers) {
      if (sw.g && sw.phase !== 'hang' && sw.phase !== 'loose' && sw.phase !== 'wait' && sw.phase !== 'run' && (!sw.g.e.alive || sw.g.kind !== 'swing')) {
        // let go of (thrown off by the grabber, shot off it in the air, landed): the rope swings on, empty
        if (sw.phase === 'grab') sw.w = -0.3;
        sw.phase = 'loose';
      }
      switch (sw.phase) {
        case 'hang': {
          const f = sw.g.e.ragdollPart('foreR');
          if (f) this.setRope(sw.rope, sw.anchor, this.handOf(f));
          break;
        }
        case 'loose':
        case 'done':
        case 'jump':
          sw.w -= (9.8 / sw.L) * Math.sin(sw.th) * dt;
          sw.w *= 1 - Math.min(1, dt * 0.35);
          sw.th += sw.w * dt;
          this.setRope(sw.rope, sw.anchor, this.ropeEnd(sw));
          break;
        case 'grab':
        case 'swing':
          this.setRope(sw.rope, sw.anchor, sw.phase === 'swing' ? this.ropeEnd(sw) : sw.g.e.position.clone().add(V(0, 1.95, 0)));
          break;
        default:
          break;
      }
    }
    for (const r of this.rappellers) {
      r.lamp.visible = r.on && r.g.e.alive && r.g.kind === 'rappel';
      if (r.lamp.visible) r.lamp.position.copy(r.g.e.position).add(V(0, 1.75, 0));
      if (!r.on) continue;
      const top = V(r.lift.L.x + r.local.x, CROWN_Y - 0.4, r.lift.L.z + r.local.z);
      if (r.g.e.alive && r.g.kind === 'rappel') this.setRope(r.rope, top, r.g.e.position.clone().add(V(0, 2.0, 0)).setX(top.x).setZ(top.z));
    }
  }

  /** A rope from a to b. */
  private setRope(rope: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    const d = b.clone().sub(a);
    const len = Math.max(0.01, d.length());
    rope.position.copy(a);
    rope.quaternion.setFromUnitVectors(UP, d.divideScalar(len));
    rope.scale.set(1, len, 1);
  }

  // ================================================================ the north-west lift, after the top

  /** Its buttons: up to the top, down to the office, whichever it isn't at (both, stopped partway). */
  private nwWays(): void {
    const s = this.lifts.NW;
    if (s.mode !== 'hold' && s.mode !== 'player') return;
    if (this.t < this.nwPend) {
      s.ways = null;
      return;
    }
    const y = s.L.y;
    s.ways = { up: y < NW_TOP - 0.05 ? NW_TOP : undefined, down: y > CODE_Y + 0.05 ? CODE_Y : undefined };
    // (gone down without him and him stuck up on the locked lift: it comes back up for him)
    if (s.mode === 'hold' && y < NW_TOP - 0.05 && this.onLift === this.lifts.N && this.lifts.N.jam === 'CODE') {
      s.mode = 'script';
      s.target = NW_TOP;
      s.speed = LIFT_SPEED * 1.5;
      s.ways = null;
    }
  }

  /** The site office's call button: the north-west lift brought down to it. */
  private callNW(): void {
    const s = this.lifts.NW;
    this.ctx.audio.uiBeep(true);
    s.mode = 'script';
    s.target = CODE_Y;
    s.speed = LIFT_SPEED * 1.5;
    s.ways = null;
    s.escort = null;
  }

  // ================================================================ the men on ropes

  /** Two of them come down ropes from the crown, onto the lift he's riding up. */
  private rappelBeat(s: LiftState): void {
    const spots = s === this.lifts.NE ? [[-0.3, 0.95], [0.95, -1.0]] : [[0.85, 1.0], [-0.8, 1.02]];
    for (const [lx, lz] of spots) {
      const y = CROWN_Y - 2.4;
      const e = this.spawnEnemy(V(s.L.x + lx, y, s.L.z + lz), 0);
      const g = this.addGuard(e, 'rappel', 1);
      g.fireT = 2.2 + Math.random();
      const rope = this.makeRope();
      const lamp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.level.laser.glow.material.map, color: 0xfff0cc, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      lamp.scale.setScalar(0.9);
      this.scene.add(lamp);
      this.rappellers.push({ g, rope, local: V(lx, 0, lz), y, on: true, lamp, lift: s });
    }
  }

  private updateRappeller(r: Rappeller, dt: number): void {
    const e = r.g.e;
    const NE = r.lift;
    const p = this.player;
    // down the rope, braking as the deck comes up at him
    const gap = r.y - NE.L.y;
    // (and with the lift coming up at him, as fast as that too)
    r.y -= ((gap > 4 ? 6 : 2.5) + Math.max(0, NE.vy)) * dt;
    const at = V(NE.L.x + r.local.x, Math.max(r.y, NE.L.y), NE.L.z + r.local.z);
    e.position.copy(at);
    e.faceToward(V(NE.L.x, at.y, NE.L.z), dt, 8);
    e.setWalk(0);
    e.pose = { handR: V(0.05, 2.0, -0.18), handL: V(-0.04, 1.75, -0.2), curl: 1, liftL: 0.25 };
    // (a shot or two as he comes)
    r.g.fireT -= dt;
    if (r.g.fireT <= 0 && p.alive && gap < 12) {
      r.g.fireT = 1.4 + Math.random() * 1.0;
      if (this.hasSight(e.eyePosition(), p.eyePosition())) this.enemyFire(e);
    }
    if (r.y <= NE.L.y + 0.01) {
      // down: off the rope, and he's another on the deck with him
      r.on = false;
      r.rope.visible = false;
      e.pose = null;
      this.board(r.g, NE);
      r.g.fireT = 0.8;
      this.ctx.audio.bodyThud(p.position.distanceTo(e.position));
    }
    this.tick(e, dt);
  }

  // ================================================================ the keypad

  private openKeypad(): void {
    const k = this.kp;
    if (k.open) return;
    k.open = true;
    k.val = '';
    k.busy = false;
    k.hp = this.player.health;
    k.msg.textContent = '';
    k.msg.className = 'm';
    k.el.classList.add('on');
    this.player.cinematic = true;
    this.setPrompt(null);
    this.btnPrompt = false;
    this.drawKeypad();
    this.ctx.audio.uiBeep(false);
  }

  private closeKeypad(): void {
    const k = this.kp;
    if (!k.open) return;
    k.open = false;
    k.closeT = this.t;
    k.el.classList.remove('on');
    if (this.step !== 'end') this.player.cinematic = false;
  }

  private drawKeypad(): void {
    const k = this.kp;
    k.digits.textContent = (k.val + '____').slice(0, 4);
  }

  private keypadKey(e: KeyboardEvent): void {
    const k = this.kp;
    if (k.busy) return;
    if (e.code === 'KeyE' || e.code === 'Escape') {
      this.closeKeypad();
      return;
    }
    const m = /^(?:Digit|Numpad)(\d)$/.exec(e.code);
    if (m && k.val.length < 4) {
      k.val += m[1];
      this.ctx.audio.uiBeep(false);
      k.msg.textContent = '';
    } else if (e.code === 'Backspace') k.val = k.val.slice(0, -1);
    this.drawKeypad();
    if (k.val.length === 4 || ((e.code === 'Enter' || e.code === 'NumpadEnter') && k.val.length)) {
      k.busy = true;
      if (k.val === this.code) {
        k.msg.textContent = 'ACCEPTED';
        k.msg.className = 'm ok';
        this.ctx.audio.uiBeep(true);
        const N = this.lifts.N;
        N.jam = null;
        this.offer(N, { up: N_TOP });
        this.beats.add('codeOk');
        this.setObjective('');
        this.later(0.8, () => this.closeKeypad());
      } else {
        k.msg.textContent = 'WRONG CODE';
        k.msg.className = 'm no';
        this.ctx.audio.dryFire();
        this.later(0.7, () => {
          k.val = '';
          k.busy = false;
          this.drawKeypad();
        });
      }
    }
  }

  private reach(n: number): void {
    if (n > this.checkpoint) this.checkpoint = n;
  }

  // ================================================================ the lifts

  /** A lift's world solids from its deck's height. */
  private placeLift(s: LiftState): void {
    const L = s.L;
    const m = L.model;
    m.group.position.set(L.x, L.y, L.z);
    const off = s.mode === 'wreck' || s.mode === 'gone';
    for (const c of L.colliders) {
      c.c.box.copy(c.local).translate(V(L.x, L.y, L.z));
      c.c.disabled = off;
    }
    if (!off) {
      const top = L.y + L.model.wires[0].y;
      L.ropes.position.set(L.x, top, L.z);
      L.ropes.scale.set(1, Math.max(0.01, L.sheaveY - top), 1);
      s.body.position.set(L.x, L.y - 0.15, L.z);
      s.body.velocity.set(0, s.vy, 0);
    }
  }

  /** Move every lift for this frame (and remember how far, to carry whoever's on it). */
  private updateLifts(dt: number): void {
    const p = this.player;
    for (const s of this.liftList) {
      const L = s.L;
      const y0 = L.y;
      switch (s.mode) {
        case 'cycle': {
          if (s.pause > 0) {
            s.pause -= dt;
            break;
          }
          L.y += s.dir * s.speed * dt;
          if (L.y >= s.hi) {
            L.y = s.hi;
            s.dir = -1;
            s.pause = 1.4;
          } else if (L.y <= s.lo) {
            L.y = s.lo;
            s.dir = 1;
            s.pause = 1.4;
          }
          break;
        }
        case 'player': {
          if (s.dir !== 0) {
            L.y += s.dir * s.speed * dt;
            if (L.y >= s.hi) {
              L.y = s.hi;
              s.dir = 0;
              this.arrived(s);
            } else if (L.y <= s.lo) {
              L.y = s.lo;
              s.dir = 0;
              this.arrived(s);
            }
          }
          break;
        }
        case 'script': {
          if (s.escort) {
            const want = s.escort.L.y - 0.25;
            L.y += THREE.MathUtils.clamp(want - L.y, -4 * dt, 4 * dt);
            break;
          }
          const d = s.target - L.y;
          // a faulted lift grinds: stop-start; a healthy one eases in
          const ease = Math.min(1, 0.25 + Math.abs(d) / 1.5);
          const sp = s.fault ? s.speed * (0.5 + 0.5 * Math.max(0, Math.sin(this.t * 7))) : s.speed * ease;
          L.y += THREE.MathUtils.clamp(d, -sp * dt, sp * dt);
          if (Math.abs(d) < 1e-3) {
            L.y = s.target;
            if (s.fault) s.mode = 'dead';
            else s.mode = 'hold';
          }
          if (s.fault && Math.random() < dt * 3) this.particles.electricSparks(V(L.x + 0.3, L.y - 0.5, L.z - 0.2), 6);
          break;
        }
        case 'wreck':
          this.updateWreck(s, dt);
          break;
        default:
          break;
      }
      s.dy = L.y - y0;
      s.vy = s.dy / Math.max(dt, 1e-4);
      const m = L.model;
      this.placeLift(s);
      const lamp = this.liftLamps.get(L.id);
      if (lamp) {
        lamp.pos.set(L.x + m.lampAt.x, L.y + m.lampAt.y + 0.15, L.z + m.lampAt.z);
        const gone = s.mode === 'wreck' || s.mode === 'gone';
        // (the crew's lamp goes round the colours with the music)
        if (L.id === 'NE') lamp.src.color.setHSL((this.t * 0.12) % 1, 0.85, 0.62);
        lamp.src.intensity = gone ? 0 : L.id === 'NE' ? 9 : 7;
      }
      // Buttons (the one that'll take him on, flashing), screen
      const live = s.mode !== 'dead' && s.mode !== 'wreck' && s.mode !== 'gone';
      const flash = 0.6 + Math.max(0, Math.sin(this.t * 6)) * 2.2;
      m.upMat.emissiveIntensity = live ? (s.ways?.up !== undefined ? flash : 0.4) : 0.05;
      m.downMat.emissiveIntensity = live ? (s.ways?.down !== undefined ? flash : 0.4) : 0.05;
      s.screenT -= dt;
      if (s.screenT <= 0 && L.model.group.position.distanceTo(p.position) < 30) {
        s.screenT = 0.3;
        // (drawn again only when it says something else)
        const lit = Math.sin(this.t * 5) > 0;
        const dir = Math.sign(Math.round(s.vy * 10));
        const at = String(Math.max(0, Math.round(L.y / FH)));
        const bad = s.fault || s.mode === 'dead';
        const says = s.jam ? s.jam + lit : at + dir + bad;
        if (says !== s.says) {
          s.says = says;
          if (s.jam) drawScreenText(m.screen.c, s.jam, lit ? '#ffb020' : '#8a5a10');
          else drawLiftScreen(m.screen.c, dir, at, bad);
          m.screen.tex.needsUpdate = true;
        }
      }
    }
  }

  /** Which lift he's stood on (feet on its deck), if any. */
  private standingOn(pos: THREE.Vector3, slack = 0.15): LiftState | null {
    for (const s of this.liftList) {
      if (s.mode === 'wreck' || s.mode === 'gone') continue;
      const L = s.L;
      // (on the deck, or on something stood on it: a crate)
      if (Math.abs(pos.x - L.x) < LIFT_W / 2 - 0.02 && Math.abs(pos.z - L.z) < LIFT_W / 2 - 0.02 && pos.y > L.y - slack && pos.y < L.y + 1.25) return s;
    }
    return null;
  }

  /**
   * E at a lift's green or red button, or its keypad. A lift only goes where
   * the way is: up, or down for something he needs and then back up. At the
   * top, the cab's door.
   */
  private updateButtons(free: boolean): void {
    const p = this.player;
    const cam = p.camera;
    let best: { lift: LiftState; dir: number } | null = null;
    if (free) {
      const dir = cam.getWorldDirection(new THREE.Vector3());
      let bestA = 0.16;
      for (const b of this.buttons) {
        const s = b.lift;
        if (s.mode === 'wreck' || s.mode === 'gone' || this.onLift !== s) continue;
        const at = b.mesh.getWorldPosition(Level18Scene.tmp);
        const d = at.clone().sub(cam.position);
        const dist = d.length();
        if (dist > 2.4) continue;
        const ang = d.normalize().angleTo(dir);
        if (ang < bestA) {
          bestA = ang;
          best = { lift: s, dir: b.dir };
        }
      }
    }
    let text: string | null = null;
    let act: (() => void) | null = null;
    if (best) {
      const s = best.lift;
      const dir = best.dir;
      const w = s.ways;
      if (s.mode === 'dead') text = 'NO POWER';
      else if (dir === 0) {
        if (s.jam === 'CODE') {
          text = '[ E ]  ENTER CODE';
          act = () => this.openKeypad();
        }
      } else if (s.jam === 'CODE') text = 'LOCKED — ENTER CODE';
      else if (w && (dir > 0 ? w.up : w.down) !== undefined) {
        text = dir > 0 ? '[ E ]  UP' : '[ E ]  DOWN';
        act = () => this.press(s, dir);
      } else if (w?.up !== undefined) text = 'UP ONLY';
      else if (w?.down !== undefined) text = 'DOWN ONLY';
      else if (Math.abs(s.vy) < 0.05 && !(s === this.lifts.NW && this.t < this.nwPend)) text = 'LOCKED OUT';
    }
    // The site office's call button, inside its door: the north-west lift brought back down to it
    const NW = this.lifts.NW;
    const calling = NW.mode === 'script' && NW.target === CODE_Y;
    if (!text && free && this.beats.has('nwTop')) {
      const at = this.level.codeRoom.call.getWorldPosition(new THREE.Vector3());
      const d = at.sub(cam.position);
      if (d.length() < 2.2 && d.normalize().angleTo(cam.getWorldDirection(new THREE.Vector3())) < 0.4) {
        if (NW.mode === 'wreck' || NW.mode === 'gone' || NW.mode === 'dead') text = 'NO POWER';
        else if (calling) text = 'LIFT ON ITS WAY';
        else if (NW.mode === 'hold' && Math.abs(NW.L.y - CODE_Y) < 0.05) text = 'THE LIFT IS HERE';
        else {
          text = '[ E ]  CALL LIFT';
          act = () => this.callNW();
        }
      }
    }
    this.level.codeRoom.callMat.emissiveIntensity = calling ? 0.6 + Math.max(0, Math.sin(this.t * 8)) * 2.4 : 0.6;
    // The way round the bridge: doors, vent covers; and getting down to go in one
    if (!text && free) {
      const o = this.bridgeAction(cam);
      if (o) {
        text = o.text;
        act = o.act;
      } else if (!p.crouching && p.grounded && this.step === 'store' && this.beats.has('grilleA') && p.position.distanceTo(V(2.6, Y20, -13)) < 1.6) text = '[ C ]  CROUCH';
      else if (!p.crouching && p.grounded && this.beats.has('ducts') && !this.beats.has('grilleB') && p.position.y > Y21 - 0.3 && p.position.z > -6.9) text = '[ C ]  CROUCH';
    }
    // The cab's door
    if (!text && free && this.step === 'top') {
      const h = this.level.wayOut;
      if (Math.hypot(p.position.x - h.x, p.position.z - h.z) < 1.1 && Math.abs(p.position.y - h.y) < 0.5) {
        text = '[ E ]  OPEN DOOR';
        act = () => this.walkOut();
      }
    }
    if (act && this.ctx.input.wasPressed('KeyE') && this.t > this.kp.closeT + 0.25) act();
    if (text) {
      this.setPrompt(text);
      this.btnPrompt = true;
    } else if (this.btnPrompt) {
      this.btnPrompt = false;
      this.setPrompt(null);
    }
  }
  private btnPrompt = false;

  /** A button that goes somewhere pressed: a moment later off it goes, and the button's dead till it gets there. */
  private press(s: LiftState, dir: number): void {
    const S = this.lifts;
    const w = s.ways;
    const to = w ? (dir > 0 ? w.up : w.down) : undefined;
    if (to === undefined) return;
    this.ctx.audio.uiBeep(true);
    if (s === S.SW && this.step === 'start') this.step = 'ride1';
    if (s === S.NW && dir > 0 && !this.beats.has('nwTop')) this.step = 'ride2';
    if (s === S.N) {
      this.step = 'nride';
      this.setObjective('');
    }
    if (s === S.C) this.step = 'final';
    if (s === S.NW) this.nwPend = this.t + 0.8;
    s.ways = null;
    s.mode = 'hold';
    s.escort = null;
    s.idleT = 0;
    s.lo = Math.min(s.L.y, to);
    s.hi = Math.max(s.L.y, to);
    this.rode = s;
    this.later(0.75, () => {
      if (s.mode !== 'hold') return;
      s.mode = 'player';
      s.dir = dir;
      s.speed = s === S.C && s.L.y > C_LAST - 1 ? 1.8 : RIDE_SPEED;
    });
  }

  /** A lift he sent somewhere has got there. The north-west one goes on between the top and the site office. */
  private arrived(s: LiftState): void {
    const S = this.lifts;
    if (s === S.NW && this.beats.has('nwTop')) this.offer(S.NW, Math.abs(s.L.y - CODE_Y) < 0.1 ? { up: NW_TOP } : { down: CODE_Y });
  }

  /** A lift's ropes gone: it drops, turning over, to the courtyard. Anyone on it goes with it. */
  private wreck(s: LiftState): void {
    if (s.mode === 'wreck' || s.mode === 'gone') return;
    s.mode = 'wreck';
    s.ways = null;
    s.wreck = { vy: -1, rx: 0, rz: 0, vrx: (Math.random() - 0.5) * 1.4, vrz: (Math.random() - 0.5) * 1.8, landed: false };
    s.L.ropes.visible = false;
    this.particles.sparks(V(s.L.x, s.L.y + RAIL_H + 0.4, s.L.z), V(0, 1, 0), 24);
    this.ctx.audio.electricCrackle(s.L.model.group.position.distanceTo(this.player.position) * 0.5);
    for (const g of this.guards) {
      if (g.lift !== s || !g.e.alive) continue;
      const out = V(g.e.position.x - s.L.x, 0, g.e.position.z - s.L.z).normalize();
      this.killEnemy(g.e, g.e.position.clone().add(V(0, 1.1, 0)), out.clone().setY(0.4).normalize(), false, false, 'torso', 2);
      g.e.launch(out.multiplyScalar(4).add(V(0, 3, 0)));
    }
  }

  /** Straight to the bottom, for a checkpoint after it fell. */
  private wreckNow(s: LiftState, _quiet: boolean): void {
    s.mode = 'gone';
    s.L.ropes.visible = false;
    s.L.y = 0.55;
    const g = s.L.model.group;
    g.position.set(s.L.x, 0.55, s.L.z);
    g.rotation.set(0.35, 0.2, -0.28);
    s.body.position.set(s.L.x, 0.4, s.L.z);
    s.body.quaternion.setFromEuler(0.35, 0.2, -0.28);
    for (const c of s.L.colliders) c.c.disabled = true;
    this.level.colliders.push({ box: new THREE.Box3(V(s.L.x - 1.7, 0, s.L.z - 1.7), V(s.L.x + 1.7, 1.2, s.L.z + 1.7)) });
  }

  private updateWreck(s: LiftState, dt: number): void {
    const w = s.wreck!;
    const g = s.L.model.group;
    w.vy -= 19 * dt;
    s.L.y += w.vy * dt;
    w.rx += w.vrx * dt;
    w.rz += w.vrz * dt;
    if (s.L.y <= 0.55) {
      s.L.y = 0.55;
      const dist = g.position.distanceTo(this.player.position);
      this.ctx.audio.carCrash(dist);
      this.ctx.audio.explosion(dist * 1.5);
      this.particles.dust(V(s.L.x, 0.3, s.L.z), 3.2, 3);
      this.particles.sparks(V(s.L.x, 0.4, s.L.z), V(0, 1, 0), 30);
      this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - dist / 40, 0, 0.7));
      w.rx = THREE.MathUtils.clamp(w.rx, -0.4, 0.4);
      w.rz = THREE.MathUtils.clamp(w.rz, -0.4, 0.4);
      s.mode = 'gone';
      this.level.colliders.push({ box: new THREE.Box3(V(s.L.x - 1.7, 0, s.L.z - 1.7), V(s.L.x + 1.7, 1.2, s.L.z + 1.7)) });
    }
    g.rotation.set(w.rx, 0, w.rz);
    s.body.position.set(s.L.x, s.L.y - 0.15, s.L.z);
    s.body.quaternion.setFromEuler(w.rx, 0, w.rz);
    s.body.velocity.set(0, s.mode === 'gone' ? 0 : w.vy, 0);
    g.position.set(s.L.x, s.L.y, s.L.z);
  }

  // ================================================================ doors

  private door(floor: number, side: 'n' | 's' | 'e' | 'w', u: number, open: boolean): Door {
    const d = this.level.door(floor, side, u);
    d.want = open ? 1 : 0;
    if (open && d.k === 0) this.ctx.audio.elevatorDoors(1.2);
    return d;
  }

  private updateDoors(dt: number): void {
    for (const d of this.level.doors) {
      if (d.k === d.want && d.k === 0) continue;
      d.k += THREE.MathUtils.clamp(d.want - d.k, -dt * 1.4, dt * 1.4);
      for (const leaf of d.leaves) {
        const home = leaf.userData.home as THREE.Vector3;
        const s = leaf.userData.dir as number;
        leaf.position.copy(home);
        if (d.axis === 'x') leaf.position.x += s * d.k * 0.9;
        else leaf.position.z += s * d.k * 0.9;
      }
      d.collider.disabled = d.k > 0.7;
      d.lampMat.emissive.setHex(d.want ? 0x2aff55 : 0xff2a1a);
    }
  }

  // ================================================================ Calamity Company

  private spawnEnemy(pos: THREE.Vector3, yaw: number): Enemy {
    const e = new Enemy(pos, yaw, Math.floor(Math.random() * 1000), { name: 'CALAMITY SECURITY' });
    armWithAK(e);
    this.scene.add(e.root);
    for (const p of e.parts) this.level.shootables.push(p);
    return e;
  }

  private addGuard(e: Enemy, kind: Kind, hp: number): Guard {
    const g: Guard = { e, ai: null, hp, kind, lift: null, local: e.position.clone(), fireT: 1 + Math.random(), path: [], speed: 3, onArrive: null };
    this.guards.push(g);
    this.guardOf.set(e, g);
    return g;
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

  /** On a lift: rides it where he stands, and shoots from it. */
  private board(g: Guard, s: LiftState): void {
    g.kind = 'rider';
    g.lift = s;
    g.local.set(g.e.position.x - s.L.x, 0, g.e.position.z - s.L.z);
    g.fireT = 0.6 + Math.random() * 0.8;
  }

  /** Stood where he is and shooting from there. */
  private plant(g: Guard): void {
    g.kind = 'rider';
    g.lift = null;
    g.local.copy(g.e.position);
    g.fireT = 0.8 + Math.random();
  }

  /** Back on his feet after the grabber: on whatever's under him. */
  private settle(g: Guard): void {
    const s = this.standingOn(g.e.position, 0.4);
    if (s) this.board(g, s);
    else if (Math.abs(g.e.position.y - HALL_Y) < 0.6 && (g.e.position.x < -A || g.e.position.z < -A)) {
      g.kind = 'ai';
      g.ai = this.makeAI(g.e);
      g.ai.hunt(this.player.position.clone());
    } else this.plant(g);
  }

  private hasSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const d = to.clone().sub(from);
    const len = d.length();
    this.raycaster.set(from, d.divideScalar(len));
    this.raycaster.far = len - 0.3;
    return this.raycaster.intersectObjects(this.losTargets, false).length === 0;
  }

  private updateGuards(dt: number): void {
    const p = this.player;
    const eye = p.eyePosition();
    for (const g of this.guards) {
      const e = g.e;
      if (!e.alive) {
        this.tick(e, dt);
        if (!this.melting.has(e)) this.layDead(e, dt);
        continue;
      }
      if (this.melting.has(e)) {
        if (g.lift) e.position.set(g.lift.L.x + g.local.x, g.lift.L.y, g.lift.L.z + g.local.z);
        continue;
      }
      switch (g.kind) {
        case 'ai':
          g.ai?.update(dt);
          this.tick(e, dt);
          break;
        case 'walk': {
          const to = g.path[0];
          if (!to) {
            g.onArrive?.();
            break;
          }
          const d = to.clone().sub(e.position).setY(0);
          const L = d.length();
          e.setWalk(1);
          e.setRun(true);
          e.faceToward(to, dt, 8);
          if (L < 0.12) g.path.shift();
          else e.position.addScaledVector(d.divideScalar(L), Math.min(L, g.speed * dt));
          this.tick(e, dt);
          if (!g.path.length) {
            e.setWalk(0);
            e.setRun(false);
            const fn = g.onArrive;
            g.onArrive = null;
            fn?.();
          }
          break;
        }
        case 'rider':
        case 'op': {
          if (g.lift) e.position.set(g.lift.L.x + g.local.x, g.lift.L.y, g.lift.L.z + g.local.z);
          else e.position.copy(g.local);
          e.setWalk(0);
          e.faceToward(p.position, dt, 5);
          const d = eye.clone().sub(e.eyePosition());
          e.setAimPitch(Math.atan2(d.y, Math.hypot(d.x, d.z)));
          e.setAiming(true);
          g.fireT -= dt;
          if (g.fireT <= 0 && p.alive && this.step !== 'end' && this.step !== 'top') {
            g.fireT = 0.75 + Math.random() * 0.8;
            // (only near his level: a lift far below or above is out of it)
            if (d.length() < 48 && Math.abs(d.y) < 12 && this.hasSight(e.eyePosition(), eye)) this.enemyFire(e);
          }
          this.tick(e, dt);
          break;
        }
        case 'gunner':
          this.updateGunner(g, dt);
          this.tick(e, dt);
          break;
        case 'swing': {
          const sw = this.swingers.find((w) => w.g === g);
          if (sw) this.updateSwinger(sw, dt);
          break;
        }
        case 'rappel': {
          const r = this.rappellers.find((w) => w.g === g);
          if (r) this.updateRappeller(r, dt);
          break;
        }
        default:
          break;
      }
    }
    this.updateRopes(dt);
  }

  /**
   * The dead and the lifts. A body that's come to rest is asleep to the
   * physics, and stays wherever that was: on a lift it's moved with the deck
   * under it, and when that deck's cut loose, or whatever else he was lying
   * on is gone, he's let go to fall. Nobody's left hanging in the shaft.
   */
  private layDead(e: Enemy, dt: number): void {
    if (!e.ragdollParts().size) return;
    let r = this.lying.get(e);
    if (!e.settled) {
      if (r) r.on = null;
      // (down past the bottom of everything: gone)
      if ((e.ragdollPart('torso')?.position.y ?? 0) < -12) {
        this.lying.delete(e);
        e.removeCorpse();
      }
      return;
    }
    const at = e.corpseBase();
    if (!r) this.lying.set(e, (r = { on: null, t: 0, drops: 0 }));
    if (r.on) {
      const s = r.on;
      if (s.mode === 'wreck' || s.mode === 'gone') {
        r.on = null;
        e.wakeCorpse();
      } else if (s.dy) e.carryCorpse(s.dy);
      return;
    }
    r.t -= dt;
    if (r.t > 0) return;
    r.t = 0.35;
    at.y += 0.25;
    r.on = this.standingOn(at, 0.25);
    if (r.on || r.drops >= 4) return;
    const chest = e.ragdollPart('torso')!.position;
    const seat = e.ragdollPart('pelvis')!.position;
    for (const b of [chest, seat]) if (this.surfaceBelow(V(b.x, b.y + 0.15, b.z), 0.85)) return;
    r.drops++;
    e.wakeCorpse();
  }

  /** The gunner on the north-east lift: the gun traversed onto him, bursts, the rounds off the gun's own muzzle. */
  private updateGunner(g: Guard, dt: number): void {
    const G = this.level.gun;
    const p = this.player;
    const e = g.e;
    G.group.updateMatrixWorld(true);
    const local = G.group.worldToLocal(p.eyePosition());
    const d = local.sub(V(0, 1.18, 0));
    G.yaw.rotation.y += (Math.atan2(-d.x, -d.z) - G.yaw.rotation.y) * Math.min(1, dt * 3);
    G.pitch.rotation.x += (Math.atan2(d.y, Math.hypot(d.x, d.z)) - G.pitch.rotation.x) * Math.min(1, dt * 3);
    G.yaw.updateMatrixWorld(true);
    const feet = G.yaw.localToWorld(V(0, -1.1, 0.85));
    e.position.copy(feet);
    const fwd = G.yaw.localToWorld(V(0, -1.1, -1)).sub(feet);
    e.yaw = Math.atan2(-fwd.x, -fwd.z);
    e.root.rotation.y = e.yaw;
    e.pose = { handR: V(0.11, 1.12, -0.42), handL: V(-0.11, 1.12, -0.42), curl: 1, lean: 0.12 };
    this.gunT -= dt;
    if (this.gunT > 0 || !p.alive || this.step === 'end' || this.step === 'top') return;
    // (it opens up once it's near: from far overhead it's firing through decks)
    if (Math.abs(G.group.getWorldPosition(Level18Scene.tmp).y - p.position.y) > 14) {
      this.gunT = 0.3;
      return;
    }
    const muzzle = G.pitch.localToWorld(G.muzzle.clone());
    const eye = p.eyePosition();
    if (!this.hasSight(muzzle, eye) || muzzle.distanceTo(eye) > 50) {
      this.gunT = 0.3;
      return;
    }
    this.gunBurst++;
    this.gunT = this.gunBurst % 6 === 0 ? 1.6 : 0.09;
    const dist = muzzle.distanceTo(eye);
    this.ctx.audio.turretShot(dist);
    this.flashPool.flash(muzzle, 6);
    this.particles.muzzleFlash(muzzle, eye.clone().sub(muzzle).normalize());
    const speedF = Math.min(1, p.currentSpeed / 6.6);
    const chance = THREE.MathUtils.clamp(0.12 - dist * 0.003 - speedF * 0.06 - (p.crouching ? 0.07 : 0), 0.02, 0.12) * this.enemyAim;
    if (Math.random() < chance) {
      this.particles.tracer(muzzle, eye.clone().add(V(0, -0.3, 0)), 0xffe0b0);
      p.hit('THE MACHINE GUN', muzzle);
    } else {
      const off = 0.4 + Math.random() * 1.2;
      const tgt = eye.clone().add(V((Math.random() - 0.5) * off * 2, (Math.random() - 0.5) * off, (Math.random() - 0.5) * off * 2));
      const dir = tgt.sub(muzzle).normalize();
      const end = this.castBullet(muzzle, dir, e);
      this.particles.tracer(muzzle, end, 0xffe0b0);
      if (Math.random() < 0.3) this.ctx.audio.bulletWhiz();
    }
  }

  // ================================================================ the crew's party

  /**
   * The party on the east lift. Each of the crew has his own moves, on the
   * beat (122 to the minute): a fist pump, the DJ at his decks, a two-step,
   * head-banging, hands-up swaying; they face the decks, shuffling where they
   * stand. Over them the moving heads on the truss throw their beams about
   * the deck, the mirror ball turns, its glints with it.
   */
  private updateCrew(dt: number): void {
    const s = this.lifts.NE;
    const D = this.disco;
    const L = s.L;
    const beat = this.t * (122 / 60) * Math.PI * 2;
    // (forty-odd meshes a man: from further off than this they're specks in the haze)
    const near = this.player.camera.position.distanceTo(L.model.group.position) < 36 || this.bz !== null;
    const djAt = V(L.x + 1.6, L.y, L.z + 0.1);
    for (const c of this.crew) {
      const e = c.e;
      e.root.visible = near;
      if (!near) {
        e.position.set(L.x + c.local.x, L.y, L.z + c.local.z);
        continue;
      }
      if (c === this.bz?.man) {
        e.position.set(L.x + c.local.x, L.y, L.z + c.local.z);
        e.update(dt);
        continue;
      }
      const b = beat + c.ph;
      // (sharp on the beat, easing off after it)
      const on = Math.pow(Math.max(0, Math.sin(b)), 0.6);
      const half = Math.sin(b / 2);
      let side = 0;
      switch (c.style) {
        case 0:
          // the fist pump
          e.pose = { crouch: 0.12 * (1 - on), stance: 0.3, handR: V(0.2, 1.5 + on * 0.55, -0.22 + on * 0.05), handL: V(-0.24, 1.0, -0.05), curl: 1, head: new THREE.Euler(0.25 * (1 - on) - 0.1, 0, 0) };
          side = half * 0.04;
          break;
        case 1: {
          // the DJ: a hand on the decks, scratching, the other holding a headphone to his ear, nodding
          const sc = this.t * 6;
          e.pose = { lean: -0.18, crouch: 0.06 * on, handR: V(0.2 + 0.05 * Math.sin(sc), 1.0, -0.42 + 0.04 * Math.cos(sc)), handL: V(-0.13, 1.66, -0.02), curl: 0.3, head: new THREE.Euler(0.32 * on - 0.05, 0, 0) };
          break;
        }
        case 2:
          // the two-step: side to side, a foot up on each beat, arms going
          side = half * 0.12;
          e.pose = { stance: 0.3, crouch: 0.08 + 0.1 * on, liftL: Math.max(0, half) * 0.5, liftR: Math.max(0, -half) * 0.5, twist: half * 0.3, handR: V(0.3, 1.18 + 0.15 * Math.max(0, half), -0.25), handL: V(-0.3, 1.18 + 0.15 * Math.max(0, -half), -0.25), curl: 1 };
          break;
        case 3:
          // head-banging, air guitar
          e.pose = { stance: 0.7, crouch: 0.15, lean: -0.18 - 0.22 * on, head: new THREE.Euler(0.55 * on - 0.15, 0, 0), handR: V(0.16 + 0.05 * on, 1.05, -0.36), handL: V(-0.22, 1.28, -0.42), curl: 1 };
          break;
        default:
          // hands up, swaying
          side = half * 0.06;
          e.pose = { handR: V(0.26 + half * 0.1, 1.95, -0.05), handL: V(-0.24 + half * 0.1, 1.95, -0.05), curl: 0.1, twist: half * 0.25, crouch: 0.1 * on, head: new THREE.Euler(-0.2, half * 0.3, 0) };
      }
      // Stood where he dances (a shuffle sideways), facing the decks
      const look = c.style === 1 ? djAt : V(L.x + 0.98, L.y, L.z + 0.1);
      const fx = look.x - (L.x + c.local.x);
      const fz = look.z - (L.z + c.local.z);
      const f = Math.hypot(fx, fz) || 1;
      e.position.set(L.x + c.local.x + (-fz / f) * side, L.y, L.z + c.local.z + (fx / f) * side);
      e.faceToward(look, dt, 4);
      e.update(dt);
    }
    this.discoSound?.setDistance(this.player.position.distanceTo(L.model.group.position));
    if (!near) return;
    // The lights: each head after a point that wanders the deck, its beam down to it, a pool of colour where it lands
    D.ball.rotation.y += dt * 1.1;
    D.glints.rotation.y = D.ball.rotation.y;
    const pulse = Math.pow(Math.max(0, Math.sin(beat)), 2);
    D.heads.forEach((h, i) => {
      const tx = 0.85 * Math.sin(this.t * (0.5 + i * 0.07) + i * 1.9);
      const tz = 0.85 * Math.cos(this.t * (0.41 + i * 0.05) + i * 1.3);
      const px = h.pan.position.x;
      const py = h.pan.position.y - 0.22;
      const pz = h.pan.position.z;
      const dx = tx - px;
      const dy = 0.01 - py;
      const dz = tz - pz;
      h.pan.rotation.y = Math.atan2(-dx, -dz);
      h.tilt.rotation.x = Math.atan2(Math.hypot(dx, dz), -dy);
      const len = Math.hypot(dx, dy, dz) - 0.1;
      h.beam.scale.set(1, len, 1);
      (h.beam.material as THREE.MeshBasicMaterial).opacity = 0.32 + 0.22 * pulse;
      h.spot.position.set(tx, 0.012, tz);
      h.spot.scale.setScalar(0.55 + len * 0.06);
      h.lens.color.copy(h.color).multiplyScalar(0.7 + pulse * 0.6);
    });
    const pump = 1 + Math.max(0, Math.sin(beat)) * 0.25;
    for (const w of D.woofers) w.scale.set(pump, 1, pump);
    D.bulbs.forEach((m, i) => m.color.setHSL((this.t * 0.3 + i * 0.25) % 1, 1, Math.sin(beat / 2 + i) > 0 ? 0.6 : 0.3));
  }

  // ================================================================ the frame

  /** Skippable: the look up the shaft. */
  get cutscene(): boolean {
    return this.step === 'intro' && this.player.cinematic;
  }

  /** In the yard, the doors shut behind him, his eyes down on the lift, and it's his. */
  skipCutscene(): boolean {
    const p = this.player;
    p.pitch = -0.12;
    p.yaw = this.level.start.yaw + 0.55;
    p.position.copy(this.level.start.pos);
    p.cinematic = false;
    const d = this.level.door(0, 's', -2.2);
    d.want = 0;
    this.beginRide();
    return true;
  }

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    const p = this.player;
    const a = this.arsenal;
    if (this.warmLeft > 0) {
      input.endFrame();
      return;
    }
    this.t += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at > this.t) continue;
      const fn = this.timers[i].fn;
      this.timers.splice(i, 1);
      fn();
    }
    const cut = this.step === 'intro' && p.cinematic;
    const playable = p.alive && !this.dead && this.step !== 'end';
    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    this.letterbox.classList.toggle('open', !cut);
    const free = playable && !cut && input.pointerLocked && !this.kp.open;
    // (the keypad's put away if he's shot at it)
    if (this.kp.open && (p.health < this.kp.hp || !p.alive)) this.closeKeypad();

    // The knife (on floor 3's corridor), grenades, the Deadbull
    const grab = this.guards.filter((g) => g.e.alive && g.kind === 'ai').map((g) => g.e);
    this.stepTakedown(dt, grab, free && !a.reloading && this.uzis.reloadT < 0 && !this.nadeVm.busy, (on) => this.hud.setTakedownHint(on));
    if (input.wasPressed('KeyT') && free && !this.inTakedown && !this.nadeVm.busy && !a.reloading && this.uzis.reloadT < 0) {
      if (a.takeGrenade()) {
        this.nadeVm.start();
        this.hud.setGrenades(a.grenades);
      } else this.ctx.audio.dryFire();
    }
    if (input.wasPressed('KeyG') && free && !a.reloading && this.uzis.reloadT < 0 && !this.inTakedown && !this.nadeVm.busy) this.drink.start();
    if (!p.alive) this.drink.abort();
    const busy = cut || this.look !== null || this.inTakedown || this.nadeVm.busy || this.drink.engaged || this.kp.open;
    a.preUpdate(dt, input, { canSwitch: free, busy });
    const uzisOut = a.knifeActive && a.side === 'uzis';
    const blasterOut = a.knifeActive && a.side === 'blaster';
    const aiming = !busy && !uzisOut && !blasterOut && input.rightHeld && free && !a.reloading && !a.switching;
    p.aiming = aiming;

    // The lifts: buttons, then everything moves, and he goes with the one he's stood on
    const before = p.alive && p.grounded ? this.standingOn(p.position) : null;
    this.updateButtons(free && !busy);
    this.updateLifts(dt);
    if (before) p.position.y += before.dy;
    if (this.step === 'intro') this.updateStory(dt);
    this.updateLook(dt);
    this.updateAir(dt);
    const wasGrounded = p.grounded;
    if (this.outFrom) this.stepOut(dt);
    p.update(dt, this.level.colliders);
    this.holdTakedown();
    this.onLift = p.alive && p.grounded ? this.standingOn(p.position) : null;
    if (this.onLift) this.rode = this.onLift;
    this.updateFall(wasGrounded);
    if (this.step !== 'intro') this.updateStory(dt);
    this.updateDoors(dt);
    this.updateSwingRoom(dt);
    this.updateBarrel(dt);
    this.updateLaser(dt);
    this.updateRocket(dt);
    this.updateGuards(dt);
    this.updateCrew(dt);
    this.updateHaze(dt);
    this.updateCull();
    this.updateMarker();
    for (const c of this.corpses) if (!c.settled) c.update(dt);

    // Firing
    const canFire = free && !busy && this.step !== 'end';
    this.uzis.shown = uzisOut && a.knifeStow < 0.6 && !busy && p.alive;
    this.updateGuns(dt, canFire && uzisOut && a.knifeStow < 0.15);
    this.acidArm.stow = blasterOut && !busy && p.alive ? a.knifeStow : 1;
    this.grabArm.stow = this.acidArm.stow;
    this.updateAcid(dt, canFire && blasterOut && a.knifeStow < 0.15);
    this.grabber.update(dt, this.ctx.input.mouseHeld && canFire && blasterOut && a.knifeStow < 0.15);
    this.updateAlienReticle(dt, blasterOut && a.knifeStow < 0.5 && p.alive && !busy);
    this.grabber.updateThrown(dt);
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
    this.hud.setAmmoShown(!blasterOut && !this.drink.engaged);
    this.hud.setAiming(a.aimBlend > 0.5 || this.alienOn);
    // (the arsenal set the gun's own crosshair in preUpdate: only the Uzis, held outside it, change that)
    if (uzisOut) document.body.dataset.gun = 'uzi';
    this.nadeVm.update(dt);
    this.updateGrenades(dt);
    this.reticle.classList.toggle('on', uzisOut && this.uzis.raise > 0.5 && p.alive && !this.inTakedown);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.ring.classList.toggle('hit', this.hitFlash > 0);
    this.crosshairEl?.classList.toggle('hit', this.hitFlash > 0);

    // Camera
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
    // The rest of the place
    const ride = this.onLift ? Math.abs(this.onLift.vy) / LIFT_SPEED : 0;
    this.motor?.set(ride * 0.8);
    this.motor?.setDistance(0);
    const blown = this.air.on ? 1 : this.air.near;
    this.wind?.set(blown * (this.air.on ? 0.8 : 0.45));
    this.wind?.setRush(this.air.on ? 0.45 + this.air.danger * 0.55 : 0);
    this.lamps.update(dt, p.camera.getWorldPosition(Level18Scene.tmp), () => true);
    this.hud.setHealth(p.health, p.regenProgress);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    input.endFrame();
  }

  /** How far he's dropped since he left the ground: too far and that's it. */
  private updateFall(wasGrounded: boolean): void {
    const p = this.player;
    if (!p.alive) return;
    if (!p.grounded) {
      this.airTop = Math.max(this.airTop ?? p.position.y, p.position.y);
      return;
    }
    if (!wasGrounded && this.airTop !== null && this.airTop - p.position.y > FALL_KILL) {
      this.ctx.audio.bodyThud(0);
      p.kill('THE FALL');
    }
    this.airTop = null;
  }

  private tick(e: Enemy, dt: number): void {
    e.update(dt);
    if (!e.alive && e.settled && !this.pooled.has(e)) {
      this.pooled.add(e);
      this.poolUnder(e);
    }
  }

  // ================================================================ explosions, deaths

  /** A blast: everyone near it down, him too if he's close. */
  private explode(at: THREE.Vector3, r: number, what: string): void {
    const p = this.player;
    this.particles.explosion(at, r);
    this.particles.sparks(at, V(0, 1, 0), 18);
    const dist = at.distanceTo(p.camera.position);
    this.ctx.audio.explosion(dist);
    this.flashPool.flash(at, 30);
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp(1 - dist / 30, 0, 1));
    const torn: Enemy[] = [];
    for (const g of this.guards) {
      const e = g.e;
      if (!e.alive) continue;
      const d = e.position.clone().add(V(0, 1, 0)).distanceTo(at);
      if (d > r * 1.6) continue;
      if (d > r) {
        e.flinch(1);
        continue;
      }
      const away = e.position.clone().sub(at).setY(0);
      if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
      away.normalize();
      this.killEnemy(e, e.position.clone().add(V(0, 1, 0)), away.clone().setY(0.6).normalize(), true, false, 'torso', 4);
      e.launch(away.multiplyScalar(6 - Math.min(5, d)).add(V(0, 4, 0)));
      torn.push(e);
    }
    this.blowApart(at, r, torn);
    const pd = p.position.clone().add(V(0, 1, 0)).distanceTo(at);
    if (pd < r * 0.85 && p.alive) p.kill(what, at);
    else if (pd < r * 1.2 && p.alive) p.hit(what, at);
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

  protected absorbHit(enemy: Enemy, point: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null, part: string): boolean {
    const g = this.guardOf.get(enemy);
    if (!g || shooter !== null || part === 'head') return false;
    g.hp--;
    if (g.hp <= 0) return false;
    enemy.flinch(1);
    this.spatter(point, dir, false);
    this.ctx.bus.emit(Events.HitMarker, { lethal: false });
    if (g.ai) g.ai.hunt(this.player.position.clone());
    return true;
  }

  /** (not one on a rope) */
  protected canStagger(e: Enemy): boolean {
    if (!super.canStagger(e)) return false;
    if (this.swingers.some((w) => w.g?.e === e && w.phase !== 'wait' && w.phase !== 'run' && w.phase !== 'done')) return false;
    return !this.rappellers.some((r) => r.g.e === e && r.on);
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
    enemy.die(point, dir, this.world, hitPart === 'head' ? 'head' : 'torso', byPlayer ? impulseScale * 1.4 : impulseScale, opts);
    if (byPlayer) this.ctx.bus.emit(Events.HitMarker, { lethal: true });
    const g = this.guardOf.get(enemy);
    if (g) {
      g.ai?.dispose();
      g.ai = null;
      if (g === this.gunner) this.gunner = null;
      const sw = this.swingers.find((w) => w.g === g);
      if (sw && (sw.phase === 'swing' || sw.phase === 'grab')) this.hang(sw);
    }
    this.ctx.bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: 0, headshot, by: byPlayer ? 'RAVI' : 'THE CREW' });
  }

  // ================================================================ the Uzis

  private updateAmmoHud(): void {
    this.hud.setAmmoPair(this.ammo.l, this.ammo.r, UZI_MAG, this.uzis.reloadT >= 0, 'R RELOADS BOTH');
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
    if (this.reloadPending && this.uzis.reloadT < 0) this.finishReload();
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
    const sp = 0.01 + this.heat * 0.035 + Math.min(1, p.currentSpeed / 6.6) * 0.025;
    const dir = p.camera.getWorldDirection(new THREE.Vector3());
    dir.x += (Math.random() - 0.5) * sp * 2;
    dir.y += (Math.random() - 0.5) * sp * 2;
    dir.z += (Math.random() - 0.5) * sp * 2;
    dir.normalize();
    this.impactDust = true;
    const end = this.castBullet(p.eyePosition(), dir, null);
    this.impactDust = false;
    const muzzle = this.uzis.muzzleWorld(s);
    if (this.ammo[s] % 2 === 0) this.particles.tracer(muzzle, end, 0xffd9a0);
    this.flashPool.flash(muzzle, 4);
    audio.uziShot(s === 'l' ? -0.4 : 0.4);
    bus.emit(Events.Sound, { position: p.position.clone(), radius: 30, kind: 'gunshot' });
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

  // ================================================================ the alien arms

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
      this.flashPool.flash(from, 3);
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

  private acidHit(h: THREE.Intersection, dir: THREE.Vector3): void {
    const o = h.object;
    const at = h.point.clone();
    const normal = (h.face?.normal ?? V(0, 1, 0)).clone().transformDirection(o.matrixWorld);
    const e = o.userData.enemy as Enemy | undefined;
    this.drops.burst(at, normal, 16, 2.6, ACID);
    if (e) {
      if (e.alive) this.startMelt(e, 0.5);
      else {
        e.hitCorpse(at, dir);
        this.greenUp(e);
      }
    } else if (!o.userData.noDecal) this.decals.place('blood', at, normal, 0.6, undefined, 1, o);
    this.ctx.audio.gooSplat(at.distanceTo(this.player.position) * 0.5);
    const under = this.surfaceBelow(at.clone().add(V(0, 0.1, 0)), 3);
    if (under && !under.object.userData.noDecal) this.spawnPuddle(V(at.x, under.point.y, at.z), 1.25, 4.5);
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

  private startMelt(e: Enemy, head = 0): void {
    if (!e.alive || this.melting.has(e)) return;
    const g = this.guardOf.get(e);
    if (g) {
      this.grabber.release(e);
      g.ai?.dispose();
      g.ai = null;
      if (g === this.gunner) this.level.gun.yaw.rotation.y *= 0.5;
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
      e.pose = { crouch: Math.min(0.7, k * 0.8), lean: -Math.min(0.5, k * 0.5), handR: V(0.1, 1.25 - k * 0.3, -0.15), handL: V(-0.1, 1.2 - k * 0.3, -0.18), curl: 0.9 };
      if (Math.random() < dt * 7) this.particles.smokeColumn(e.position.clone().add(V(0, 0.6 + Math.random() * 0.8, 0)), 0.35, 1);
      if (Math.random() < dt * 6) this.drops.burst(c, V(0, 1, 0), 3, 1.2, ACID);
      if (this.hissT <= 0) {
        this.hissT = 0.45;
        this.ctx.audio.fireCrackle(c.distanceTo(pp));
      }
      e.update(dt);
      if (k >= 1) {
        this.melting.delete(e);
        this.killEnemy(e, c, V(Math.random() - 0.5, -0.6, Math.random() - 0.5).normalize(), true, false, 'torso', 0.25, { wound: false });
        this.ctx.audio.gooSplat(c.distanceTo(pp));
      }
    }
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
      if (b.t > 2.2) this.greening.splice(i, 1);
    }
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
      const r = pd.r * 0.85;
      for (const g of this.guards) {
        const e = g.e;
        if (!e.alive || this.melting.has(e) || this.grabber.aloft(e)) continue;
        const q = e.position;
        if (Math.hypot(q.x - pd.at.x, q.z - pd.at.z) < r + 0.25 && Math.abs(q.y - pd.at.y) < 0.6) this.startMelt(e);
      }
    }
  }

  /** The grabber (left mouse): see ManGrabber. What it needs of the shaft, and what the shaft makes of it. */
  private buildGrabber(): void {
    const guardOf = (e: Enemy): Guard => this.guardOf.get(e)!;
    this.grabber = new ManGrabber({
      player: this.player,
      audio: this.ctx.audio,
      arm: this.grabArm,
      tongue: this.tongue,
      drops: this.drops,
      particles: this.particles,
      shootables: () => this.level.shootables,
      people: () => this.guards.filter((g) => g.e.alive && !this.melting.has(g.e)).map((g) => g.e),
      wallAlong: (from, d, len) => this.wallAlong(from, d, len),
      boxes: () => this.level.colliders,
      taken: (e) => this.takeHold(guardOf(e)),
      thrown: (e) => (guardOf(e).kind = 'fly'),
      hurt: (e) => {
        const g = guardOf(e);
        g.hp = Math.max(1, g.hp - 1);
      },
      kill: (e, at, dir, impulse) => this.killEnemy(e, at, dir, true, false, 'torso', impulse),
      splat: (at, n, _d, big, obj) => {
        if (!obj?.userData.noDecal) this.decals.place('blood', at, n, big ? 1.3 : 0.6, undefined, big ? 1.7 : 1.3, obj);
      },
      spatter: (at, d, big) => this.spatter(at, d, big),
      shake: (k) => (this.shake = Math.max(this.shake, k)),
      anim: (e, dt) => e.update(dt),
      // A long way down: that's him
      landed: (e, at, fell) => {
        if (fell <= FALL_KILL) return false;
        this.killEnemy(e, at.clone().add(V(0, 0.2, 0)), V(0, -1, 0), true, false, 'torso', 2);
        return true;
      },
      lost: (e, at) => {
        if (at.y > -2) return false;
        this.killEnemy(e, at.clone(), V(0, -1, 0), true, false, 'torso', 1);
        return true;
      },
      // (on a moving deck, he rides it)
      ride: (at, floor) => this.standingOn(V(at.x, floor, at.z), 0.5)?.L.y ?? null,
      up: (e) => {
        e.setScared();
        this.settle(guardOf(e));
      }
    });
  }

  private wallAlong(from: THREE.Vector3, d: THREE.Vector3, len: number): THREE.Intersection | null {
    this.raycaster.set(from, d);
    this.raycaster.far = len;
    for (const h of this.raycaster.intersectObjects(this.level.shootables, false)) {
      if (h.object.userData.enemy) continue;
      return h;
    }
    return null;
  }

  /** The tongue has him: off his gun, off his lift, off the fight. */
  private takeHold(g: Guard): void {
    const e = g.e;
    g.ai?.dispose();
    g.ai = null;
    if (g === this.gunner) this.gunner = null;
    g.kind = 'held';
    g.lift = null;
    e.pose = null;
    e.setTurretGunner(false);
    e.setScared();
    if (this.beats.has('slamHint')) return;
    this.beats.add('slamHint');
    this.setPrompt('SWING HIM INTO A WALL — OR LET HIM DROP');
    this.later(4, () => this.setPrompt(null));
  }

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
      this.alienTarget = !!this.grabber.aimedAt();
    }
    this.alienRet.update(dt, {
      acid: this.acidArm.recoil,
      heat: this.acidHeat,
      spent: this.acidSpent > 0,
      grab: this.grabber.held ? 'hold' : this.tongue.state === 'out' ? 'out' : 'idle',
      target: this.alienTarget
    });
  }

  // ================================================================ UI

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
    if (!document.getElementById('l18-css')) {
      const s = document.createElement('style');
      s.id = 'l18-css';
      s.textContent = `
        body[data-level="18"] .hitmarker{display:none!important}
        body[data-level="18"] .crosshair.hit span{background:#ff3131;box-shadow:0 0 5px #ff3131}
        body[data-level="18"] .crosshair.hit .ch-ring{background:transparent;border-color:#ff3131}`;
      document.head.appendChild(s);
    }
    const r = document.createElement('div');
    r.className = 'uzi-ret';
    r.innerHTML = '<i></i>';
    this.ctx.uiRoot.appendChild(r);
    this.reticle = r;
    this.ring = r.querySelector('i')!;
    // The north lift's keypad, close up
    const kp = document.createElement('div');
    kp.className = 'l18-kp';
    kp.innerHTML = '<b>NORTH LIFT — ACCESS CODE</b><div class="d"></div><div class="m"></div><i>TYPE THE CODE &nbsp;·&nbsp; BACKSPACE &nbsp;·&nbsp; E TO STEP BACK</i>';
    el.appendChild(kp);
    this.kp = { el: kp, digits: kp.querySelector('.d')!, msg: kp.querySelector('.m')!, open: false, val: '', hp: 0, closeT: -9, busy: false };
    if (!document.getElementById('l18-kp-css')) {
      const s = document.createElement('style');
      s.id = 'l18-kp-css';
      s.textContent = `
        .l18-kp{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:330px;padding:18px 20px 14px;background:#24282c;border:3px solid #e8c23a;border-radius:6px;box-shadow:0 0 0 2px #000,0 10px 40px rgba(0,0,0,.7);color:#e8e8e0;font:700 13px Arial,sans-serif;letter-spacing:.12em;text-align:center;z-index:8;display:none}
        .l18-kp.on{display:block}
        .l18-kp b{display:block;background:#e8c23a;color:#111;margin:-18px -20px 14px;padding:7px 0}
        .l18-kp .d{font:700 46px/1.1 'Courier New',monospace;letter-spacing:.35em;background:#0c1a10;color:#5aff7a;padding:10px 0 8px 14px;border:2px solid #000;text-shadow:0 0 8px #2aff55}
        .l18-kp .m{height:20px;margin:8px 0 4px;font-size:14px}
        .l18-kp .m.ok{color:#5aff7a}
        .l18-kp .m.no{color:#ff4a3a}
        .l18-kp i{font-style:normal;font-size:10px;color:#9aa0a6}`;
      document.head.appendChild(s);
    }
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

  private onClick(): void {
    if (this.dead) {
      this.ctx.bus.emit(Events.RestartLevel18, { checkpoint: this.checkpoint });
      return;
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (this.kp?.open) {
      this.keypadKey(e);
      return;
    }
    if (this.dead) {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') this.ctx.bus.emit(Events.RestartLevel18, { checkpoint: this.checkpoint });
      return;
    }
  }

  exit(): void {
    for (const u of this.unsubs) u();
    for (const g of this.guards) g.ai?.dispose();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
    this.discoSound?.stop();
    this.laserSound?.stop();
    this.motor?.stop();
    this.wind?.stop();
    this.hum?.stop();
    this.hud.destroy();
    this.ui.remove();
    this.reticle.remove();
    this.alienRet?.dispose();
    this.lamps.dispose();
    hideInventory();
    delete document.body.dataset.gun;
    delete document.body.dataset.level;
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    if (this.warmLeft > 0) {
      this.parade(this.warmLeft--);
      return;
    }
    renderer.render(this.scene, this.player.camera);
  }

  /** Under the loading card: each of his weapons drawn out once, so the first time in play costs nothing. */
  private parade(left: number): void {
    const a = this.arsenal;
    const p = this.player;
    const R = this.ctx.engine.renderer;
    const step = this.warmFrames - left;
    const guns = ['pistol', 'shotgun', 'rifle'] as const;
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
      for (const v of a.all) v.stow = 1;
      a.held.stow = a.knifeActive ? 1 : 0;
      this.uzis.reloadT = -1;
      this.uzis.shown = true;
      this.uzis.raise = 1;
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
