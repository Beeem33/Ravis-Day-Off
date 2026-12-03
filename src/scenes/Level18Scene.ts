import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import {
  Level18Builder, FH, A, ROOM_Y, CROWN_Y, LIFT_MAX, LIFT_MIN, EV, type Level18Data, type Lift, type LiftId, type Door
} from '../environment/Level18Builder';
import { LIFT_W, LIFT_HEAD, CAGE_H, drawLiftScreen, explosiveBarrel, discoRig, type DiscoRig, type GateSide } from '../environment/Level18Props';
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
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { AlienBlaster } from '../entities/AlienBlaster';
import { GlowShots, KIND_GLOW, Droplets } from '../entities/AlienCreatures';
import { GrabTongue } from '../entities/GrabTongue';
import { puddleMaterial } from '../fx/AcidPuddle';
import { rocketLauncher } from '../entities/General';
import { FPSHUD } from '../ui/FPSHUD';
import { DialogueBox } from '../ui/DialogueBox';
import { AlienReticle } from '../ui/AlienReticle';

/**
 * Level 18 (part 1) — THE LIFT LOBBY. The boss has gone up the Collective's
 * tower, and the only way after him is its lift shaft: a concrete well
 * sixteen levels high, lost in its own haze, nine caged works lifts in a
 * grid. A cage's gates only open where the way is, their lamps green: he
 * goes where the shaft lets him. The Collective coming down past him on one;
 * his lift jammed under a ledge with a barrel being wheeled to its edge, and
 * seconds to get across to the next; that one hit and stalled at level 7,
 * the way on through its corridor; a machine gun coming down past him; a
 * laser in a doorway, charging on the ropes of the lift he's on; the crew
 * partying on their own lift, who put a rocket into the last of the
 * Collective's; and the middle lift, all the way up, into the control cab.
 *
 * Everything he had in the B wing he still has: his own three guns, the
 * Uzis, the alien arms, grenades, the knife, the Deadbull.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UZI_RATE = 20;
const UZI_MAG = 50;
const HOLD_OUT = 3.4;
const HELD_R = 0.42;
const SLAM_HURT = 4.5;
const SLAM_KILL = 14;
const CHEST = 1.15;
const ACID = KIND_GLOW.acid;
const ACID_GREEN = new THREE.Color(0x8cff2a);
const ACID_GLOW = new THREE.Color(0x2f8a08);
const LIFT_SPEED = 2.2;
/** A drop of more than this and he doesn't get up from it. */
const FALL_KILL = 6.5;
/** The top of the north lift's run (under the laser's level), and the middle lift waiting just below it. */
const N_TOP = EV.laser * FH - 3.5;
const C_WAIT = N_TOP - 0.3;
/** The hall level's floor. */
const HALL_Y = EV.hall * FH;
/** Where they jam his first lift: under the barrel's ledge. */
const SW_STOP = HALL_Y + 2.0;
/** Seconds he has to get across before the barrel goes over; the laser's charge once his lift's stopped. */
const BARREL_SECS = 6;
const LASER_SECS = 7.5;
const SIDES: GateSide[] = ['n', 's', 'e', 'w'];
const CREW_NAMES = ['MARCUS', 'OWEN', 'NIKHIL', 'TOMMY', 'RAJ', 'DEV', 'PRIYA', 'KEVIN'];

type Kind = 'rider' | 'ai' | 'walk' | 'held' | 'fly' | 'gunner' | 'op';
type Mode = 'cycle' | 'hold' | 'player' | 'script' | 'dead' | 'wreck' | 'gone';
type Step = 'intro' | 'start' | 'ride1' | 'hall' | 'nwait' | 'ride2' | 'cwait' | 'final' | 'end';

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
  /** Lamps flashing: this is the one he wants. */
  beckon: boolean;
  /** Since he last rode it (it goes back to its rounds after a while). */
  idleT: number;
  wreck: { vy: number; rx: number; rz: number; vrx: number; vrz: number; landed: boolean } | null;
  screenT: number;
  /** Following another lift a little below it ('script' with this set). */
  escort: LiftState | null;
  fault: boolean;
  /** Each gate: where it's going (1 open) and how far it's got. */
  gates: Record<GateSide, { want: number; k: number }>;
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

interface Flyer {
  g: Guard;
  phase: 'fly' | 'down' | 'up';
  t: number;
  at: THREE.Vector3;
  v: THREE.Vector3;
  tilt: number;
  spin: number;
  floor: number;
  yaw: number;
  top: number;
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
}

export class Level18Scene extends CombatScene<Level18Data> {
  private hud!: FPSHUD;
  private dialogue!: DialogueBox;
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
  private discoSound: { setDistance(m: number): void; stop(): void } | null = null;
  private laserSound: { set(k: number): void; fire(on: boolean): void; setDistance(m: number): void; stop(): void } | null = null;
  private motor: { set(k: number): void; setDistance(m: number): void; stop(): void } | null = null;
  private wind: { set(k: number): void; setRush(k: number): void; stop(): void } | null = null;
  private losTargets: THREE.Object3D[] = [];
  private buttons: { mesh: THREE.Mesh; lift: LiftState; dir: number }[] = [];
  private airTop: number | null = null;
  /** The one lift whose UP button does anything right now. */
  private next: LiftState | null = null;
  /** His eyes taken to something: the camera eased onto it, held, then his again. */
  private look: { at: () => THREE.Vector3; t: number; dur: number; y0: number; p0: number } | null = null;
  /** A countdown on screen, and what happens at nought. */
  private clock: { label: string; t: number; max: number; fn: () => void } | null = null;
  private countEl!: HTMLElement;
  private cageLamps = new Map<LiftId, Lamp>();
  // The set pieces
  private barrel: { g: THREE.Group; p: THREE.Vector3; v: THREE.Vector3; spin: THREE.Vector3; aim: LiftState; t: number } | null = null;
  private barrelProp: THREE.Group | null = null;
  private laserK = 0;
  private laserFire = 0;
  private laserOps: Guard[] = [];
  private beam!: THREE.Mesh;
  private beamCore!: THREE.Mesh;
  private gunner: Guard | null = null;
  private gunT = 0;
  private gunBurst = 0;
  private rocket: { g: THREE.Group; p: THREE.Vector3; v: THREE.Vector3; t: number } | null = null;
  private rocketMan: Crew | null = null;
  private rocketT = -1;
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
  private holding: Guard | null = null;
  private holdVel = new THREE.Vector3();
  private holdPrev = new THREE.Vector3();
  private slamAt = -9;
  private lmbWas = false;
  private flyers: Flyer[] = [];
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
  private card!: HTMLElement;
  private reticle!: HTMLElement;
  private ring!: HTMLElement;
  private crosshairEl: HTMLElement | null = null;
  private promptOn: string | null = null;
  private dlgAuto = false;
  private dlgHold = 0;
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
    this.scene.background = new THREE.Color(0x2b2926);
    this.scene.fog = new THREE.FogExp2(0x2b2926, 0.03);
    this.level = new Level18Builder().build();
    const L = this.level;
    this.scene.add(L.group);
    this.scene.add(new THREE.HemisphereLight(0xd8ccb8, 0x2e2a26, 0.95));
    this.scene.add(new THREE.AmbientLight(0xffd8b0, 0.28));
    // A work lamp in every cage, so whoever's riding it can be seen across the shaft
    for (const id of Object.keys(L.lifts) as LiftId[]) {
      const m = L.lifts[id].model;
      const l = new THREE.PointLight(0xffd8a8, 7, 7, 1.6);
      l.position.set(0, CAGE_H - 0.15, 0);
      l.userData.lift = id;
      l.userData.priority = 2;
      m.group.add(l);
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.08), new THREE.MeshBasicMaterial({ color: 0xd8c08c }));
      bulb.position.set(0, LIFT_HEAD - 0.13, 0);
      bulb.rotation.y = Math.PI / 4;
      m.group.add(bulb);
    }
    this.lamps = new LightBudget(this.scene, 11);
    this.lamps.adopt(L.group, () => 0);
    for (const lamp of this.lamps.lamps) if (lamp.src.userData.lift) this.cageLamps.set(lamp.src.userData.lift as LiftId, lamp);
    // Physics: the fixed world, and a moving body under every lift's deck
    this.world = this.createPhysicsWorld(L.colliders);
    for (const id of Object.keys(L.lifts) as LiftId[]) {
      const lift = L.lifts[id];
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(LIFT_W / 2, 0.15, LIFT_W / 2)) });
      body.position.set(lift.x, lift.y - 0.15, lift.z);
      this.world.addBody(body);
      for (const c of lift.colliders) L.colliders.push(c.c);
      const gates = {} as LiftState['gates'];
      for (const side of SIDES) {
        gates[side] = { want: 0, k: 0 };
        lift.model.gates[side].obj.userData.y0 = lift.model.gates[side].obj.position.y;
      }
      const s: LiftState = { L: lift, mode: 'cycle', dir: 1, speed: LIFT_SPEED, pause: 0, target: lift.y, lo: lift.min, hi: lift.max, vy: 0, dy: 0, body, beckon: false, idleT: 0, wreck: null, screenT: Math.random(), escort: null, fault: false, gates };
      this.lifts[id] = s;
      this.liftList.push(s);
      this.buttons.push({ mesh: lift.model.up, lift: s, dir: 1 }, { mesh: lift.model.down, lift: s, dir: -1 });
      lift.model.group.traverse((o) => {
        // (not the cage's mesh: you see through it, and so do bullets)
        if ((o as THREE.Mesh).isMesh && o !== lift.model.up && o !== lift.model.down && !o.userData.seeThrough) {
          L.shootables.push(o);
          this.losTargets.push(o);
        }
      });
    }
    this.losTargets.push(...L.occluders);
    this.setupLifts();

    const start = this.startPose();
    this.player = new FPSPlayer(start.pos, start.yaw, input, audio, bus);
    this.ragdollOnDeath(() => null);
    this.scene.add(this.player.camera);
    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene, { lit: true, max: 240 });
    this.setupTakedown();
    this.setupKit();
    this.setupSetPieces();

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
        this.uzis.shown = false;
        this.setObjective('CLICK TO TRY AGAIN');
      }),
      bus.on<{ lethal: boolean }>(Events.HitMarker, (h) => {
        this.hitFlash = Math.max(this.hitFlash, h?.lethal ? 0.28 : 0.08);
      })
    );
    // (shooting at a man in a moving cage, through its bars: they're not going to hit much)
    this.enemyAim = 0.6;
    document.body.dataset.level = '18';
    document.body.dataset.gun = 'uzi';
    this.crosshairEl = this.ctx.uiRoot.querySelector('.crosshair');
    document.addEventListener('click', this.clickHandler);
    document.addEventListener('keydown', this.keyHandler);
    input.requestPointerLock();
    this.wind = audio.windLoop();
    this.discoSound = audio.discoLoop();
    this.laserSound = audio.laserLoop();
    this.motor = audio.winchLoop();
    this.skipTo(this.checkpoint);
  }

  private startPose(): { pos: THREE.Vector3; yaw: number } {
    const L = this.level.lifts;
    switch (this.checkpoint) {
      case 1:
        return { pos: V(L.W.x - 0.3, HALL_Y, L.W.z + 0.3), yaw: Math.PI / 2 };
      case 2:
        return { pos: V(L.N.x + 0.4, HALL_Y, L.N.z + 0.5), yaw: 0.4 };
      case 3:
        return { pos: V(L.C.x + 0.3, C_WAIT, L.C.z + 0.4), yaw: 0.75 };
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
    put(S.NW, EV.nw * FH, 'hold');
    put(S.W, SW_STOP + 7, 'hold');
    put(S.N, 26, 'cycle', 20, 33, 1, 1.4);
    put(S.NE, 72, 'hold');
    put(S.E, 52, 'cycle', 42, 70, 1, 1.0);
    put(S.C, C_WAIT, 'hold');
    put(S.S, 30, 'cycle', 12, LIFT_MAX, 1, 2.0);
    put(S.SE, 34, 'cycle', 24, 52, -1, 1.8);
  }

  /** Open or shut a gate of a lift's cage. */
  private gate(s: LiftState, side: GateSide, open: boolean): void {
    const g = s.gates[side];
    const want = open ? 1 : 0;
    if (g.want === want) return;
    g.want = want;
    if (s.L.model.group.position.distanceTo(this.player?.position ?? s.L.model.group.position) < 25) this.ctx.audio.clink();
  }

  private shutAll(s: LiftState): void {
    for (const side of SIDES) this.gate(s, side, false);
  }

  /** The lift he's to take next: its UP lamp beckoning, its button the only live one. */
  private offer(s: LiftState | null): void {
    for (const l of this.liftList) l.beckon = false;
    this.next = s;
    if (s) s.beckon = true;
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
        addDebris: (m, b) => this.addDebris(m, b),
        dropMagazine: (p) => this.dropMagazine(p)
      },
      loadoutFor('hq'),
      'rifle'
    );
    const a = this.arsenal;
    a.shotgun.useQuad();
    a.shells = 6;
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
    L.lifts.E.model.group.add(this.disco.group);
    const spots = [V(-0.6, 0, -0.3), V(0.55, 0, -0.25), V(0.0, 0, 0.55), V(-0.75, 0, 0.75), V(0.8, 0, 0.6)];
    spots.forEach((local, i) => {
      const e = new Enemy(V(0, -50, 0), 0, 70 + i, { name: CREW_NAMES[i], civilian: true });
      e.restyleCrew({ cap: i % 2 === 0, glasses: i === 3 });
      e.wearCrewKit();
      e.setFurious();
      e.hideWeapon();
      this.scene.add(e.root);
      this.crew.push({ e, local, ph: i * 1.7, style: i % 3 });
    });
    // The machine gun on the north-east lift, turned toward the middle
    const G = L.gun;
    G.group.position.set(-0.4, 0, 0.4);
    G.group.rotation.y = -Math.PI * 0.75;
    L.lifts.NE.model.group.add(G.group);
    G.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.userData.surface = 'metal';
        o.userData.noDecal = true;
        L.shootables.push(o);
        this.losTargets.push(o);
      }
    });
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
    S.NW.L.y = LIFT_MIN;
    S.NW.mode = 'hold';
    this.beats.add('nw').add('nwLook').add('barrel').add('barrelStop').add('barrelGates').add('barrelDone').add('wArrive');
    S.W.L.y = HALL_Y;
    S.W.mode = 'dead';
    S.W.fault = true;
    this.gate(S.W, 'w', true);
    this.door(EV.hall, 'w', 0, true);
    if (cp === 1) {
      this.spawnHall();
      this.step = 'hall';
      this.setObjective(`THE LIFT'S DEAD — THROUGH LEVEL ${EV.hall}`);
      this.rode = S.W;
      return;
    }
    this.door(EV.hall, 'n', 0, true);
    this.beats.add('hallSpawned').add('hallDone');
    if (cp === 2) {
      S.N.L.y = HALL_Y;
      S.N.mode = 'hold';
      this.beats.add('nOpen');
      this.gate(S.N, 'n', true);
      this.offer(S.N);
      this.step = 'nwait';
      this.rode = S.N;
      this.setObjective('THE NORTH LIFT — GREEN TO GO UP');
    } else {
      this.wreckNow(S.N, true);
      this.beats.add('mg').add('mgLook').add('mgDone').add('laser').add('laserDone').add('nTop');
      this.laserFire = 2;
      S.NE.L.y = 30;
      S.NE.mode = 'hold';
      this.offer(S.C);
      this.step = 'cwait';
      this.rode = S.C;
      this.setObjective('UP — ALL THE WAY TO THE TOP');
    }
  }

  // ================================================================ the story

  private beginIntro(): void {
    const p = this.player;
    p.cinematic = true;
    p.pitch = 1.05;
    this.fadeIn(1.6);
    this.later(1.2, () => {
      this.ctx.audio.radioChirp(0);
      this.dlgAuto = true;
      this.dialogue.play(
        [
          { speaker: 'SANJAY (RADIO)', text: 'He went up the lift shaft, Ravi. Sixteen levels of it. The only way up is those cages.', pitch: 0.92 },
          { speaker: 'SANJAY (RADIO)', text: 'A green lamp over a gate means it\'s open. Green button, up. Go.', pitch: 0.92 }
        ],
        () => {
          this.dlgAuto = false;
          this.step = 'start';
          this.stepT = 0;
          this.gate(this.lifts.SW, 'e', true);
          this.offer(this.lifts.SW);
          this.setObjective('INTO THE OPEN LIFT — GREEN BUTTON TO GO UP');
        }
      );
    });
  }

  /** Take his eyes to something for a moment: eased round onto it, held, then he has them back. */
  private glance(at: () => THREE.Vector3, dur = 1.8): void {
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
    const k = THREE.MathUtils.smoothstep(l.t, 0, 0.55);
    p.yaw = l.y0 + dy * k;
    p.pitch = l.p0 + (wantPitch - l.p0) * k;
    if (l.t >= l.dur || !p.alive) {
      this.look = null;
      if (this.step !== 'end') p.cinematic = false;
    }
  }

  /** Start the clock on screen: at nought, `fn`. */
  private countdown(label: string, secs: number, fn: () => void): void {
    this.clock = { label, t: secs, max: secs, fn };
  }

  private updateClock(dt: number): void {
    const c = this.clock;
    let label: string | null = null;
    let t = 0;
    let frac = 0;
    if (c) {
      if (this.player.alive) c.t -= dt;
      label = c.label;
      t = c.t;
      frac = c.t / c.max;
      if (c.t <= 0) {
        this.clock = null;
        c.fn();
      }
    } else if (this.laserK > 0.001 && this.laserFire === 0 && this.laserOps.some((g) => g.e.alive) && this.lifts.N.L.y >= N_TOP - 0.05) {
      label = this.onLift === this.lifts.C ? 'THE LASER — GET THE MIDDLE LIFT GOING' : 'THE LASER — ACROSS TO THE MIDDLE LIFT';
      t = (1 - this.laserK) * LASER_SECS;
      frac = 1 - this.laserK;
    }
    const on = label !== null && this.player.alive && this.step !== 'end';
    this.countEl.classList.toggle('on', on);
    if (!on) return;
    const secs = Math.max(0, Math.ceil(t));
    (this.countEl.querySelector('span') as HTMLElement).textContent = label!;
    (this.countEl.querySelector('b') as HTMLElement).textContent = String(secs);
    (this.countEl.querySelector('em') as HTMLElement).style.width = `${(Math.max(0, frac) * 100).toFixed(1)}%`;
    this.countEl.classList.toggle('late', t < 2.5);
  }

  /** The script, beat by beat, keyed off where he is and what's happened. */
  private updateStory(dt: number): void {
    const S = this.lifts;
    const p = this.player;
    this.stepT += dt;
    if (this.step === 'intro') {
      // Looking up the shaft into the haze, then down to the lift
      const k = THREE.MathUtils.smoothstep(this.stepT, 1.5, 5.5);
      p.pitch = 1.05 * (1 - k) - 0.12 * k;
      p.yaw = this.level.start.yaw + Math.sin(this.stepT * 0.25) * 0.15 * (1 - k) + 0.55 * k;
      if (this.stepT > 6.2 && p.cinematic) p.cinematic = false;
      return;
    }
    // ---- 1. Up from the yard: two of the Collective out on level 4, on to the north-west lift, and down past him
    if (!this.beats.has('nw') && this.rode === S.SW && S.SW.L.y > 4) {
      this.beats.add('nw');
      this.nwDescent();
    }
    // (his eyes to them as they come level with him: from under a deck you'd see nothing but its floor)
    if (this.beats.has('nw') && !this.beats.has('nwLook') && S.NW.L.y - S.SW.L.y < 6.0 && S.NW.mode !== 'wreck') {
      this.beats.add('nwLook');
      this.glance(() => V(S.NW.L.x, S.NW.L.y + 1.2, S.NW.L.z), 1.9);
    }
    // ---- 2. They jam his lift under level 8's ledge, and wheel a barrel to its edge
    if (!this.beats.has('barrel') && this.rode === S.SW && S.SW.L.y > SW_STOP - 7 && S.SW.dir > 0) {
      this.beats.add('barrel');
      this.barrelBeat();
    }
    if (this.beats.has('barrel') && !this.beats.has('barrelStop') && Math.abs(S.SW.L.y - SW_STOP) < 0.01) {
      this.beats.add('barrelStop');
      this.barrelStopped();
    }
    // Across already: no sense making him wait for it
    if (this.clock && this.beats.has('barrelGates') && this.onLift === S.W && this.clock.t > 1.2) this.clock.t = 1.2;
    // ---- 3. The west lift, hit, has ground to a stop at level 7: out through the corridor
    if (!this.beats.has('wArrive') && S.W.mode === 'dead') {
      this.beats.add('wArrive');
      this.gate(S.W, 'w', true);
      this.door(EV.hall, 'w', 0, true);
      this.ctx.audio.elevatorDing();
      this.spawnHall();
      this.step = 'hall';
      this.setObjective(`THE LIFT'S DEAD — THROUGH LEVEL ${EV.hall}`);
      this.later(0.6, () => this.radio(`That lift's finished! Off it — level ${EV.hall}'s corridor goes round to the north lifts.`));
    }
    if (this.step === 'hall' && !this.beats.has('hallDone')) {
      const left = this.guards.filter((g) => g.kind === 'ai' && g.e.alive).length;
      const at = p.position;
      if (left === 0 || (at.z < -8.8 && Math.abs(at.y - HALL_Y) < 1)) {
        this.beats.add('hallDone');
        this.door(EV.hall, 'n', 0, true);
        // (brought to the landing, not put there: he may be watching it through the door)
        S.N.mode = 'script';
        S.N.target = HALL_Y;
        S.N.speed = 4;
        this.setObjective('THE NORTH LIFT IS COMING');
      }
    }
    if (this.beats.has('hallDone') && !this.beats.has('nOpen') && S.N.mode === 'hold' && Math.abs(S.N.L.y - HALL_Y) < 0.01) {
      this.beats.add('nOpen');
      this.gate(S.N, 'n', true);
      this.offer(S.N);
      this.ctx.audio.elevatorDing();
      this.setObjective('THE NORTH LIFT — GREEN TO GO UP');
    }
    // Stood on the stalled west lift or in the corridor: the first checkpoint
    if (this.step === 'hall' && p.alive && Math.abs(p.position.y - HALL_Y) < 0.4 && p.position.x < -3) this.reach(1);
    if (this.onLift === S.N && this.beats.has('nOpen') && this.step !== 'ride2') {
      if (this.step === 'hall') this.step = 'nwait';
      this.reach(2);
    }
    // ---- 4. The machine gun coming down past him on the north-east lift
    if (!this.beats.has('mg') && this.rode === S.N && S.N.L.y > HALL_Y + 2.5) {
      this.beats.add('mg');
      this.mgDescent();
    }
    if (this.beats.has('mg') && !this.beats.has('mgLook') && S.NE.L.y - S.N.L.y < 4.5) {
      this.beats.add('mgLook');
      this.glance(() => V(S.NE.L.x, S.NE.L.y + 1.3, S.NE.L.z), 1.6);
    }
    if (this.beats.has('mg') && !this.beats.has('mgDone') && (!this.gunner?.e.alive || S.NE.L.y < S.N.L.y - 12)) {
      this.beats.add('mgDone');
      if (this.objective.textContent === 'GET BEHIND THE CRATES') this.setObjective('');
    }
    // ---- 5. The laser on level 14: his lift stops under it, the middle lift's beside him, the laser charges
    if (!this.beats.has('laser') && this.rode === S.N && S.N.L.y > N_TOP - 8) {
      this.beats.add('laser');
      this.laserBeat();
    }
    if (this.beats.has('laser') && !this.beats.has('nTop') && S.N.L.y >= N_TOP - 0.01 && S.N.mode !== 'wreck' && S.N.mode !== 'gone') {
      this.beats.add('nTop');
      this.gate(S.N, 's', true);
      this.gate(S.C, 'n', true);
      this.offer(S.C);
      const Lz = this.level.laser;
      this.glance(() => Lz.muzzle.getWorldPosition(new THREE.Vector3()), 1.9);
      this.ctx.audio.elevatorDing();
      this.setObjective('');
    }
    if (this.onLift === S.C && this.step !== 'final' && this.step !== 'end') {
      this.step = 'cwait';
      this.reach(3);
    }
    // ---- 6. The last of them on the south-east lift, and the crew's rocket
    if (!this.beats.has('se') && this.rode === S.C && S.C.L.y > C_WAIT + 1.5) {
      this.beats.add('se');
      this.seClimb();
    }
    if (this.beats.has('se') && !this.beats.has('seLook') && S.SE.L.y > S.C.L.y - 5 && S.SE.mode === 'script') {
      this.beats.add('seLook');
      this.glance(() => V(S.SE.L.x, S.SE.L.y + 1.2, S.SE.L.z), 1.4);
    }
    // ---- 7. The top
    if (this.step !== 'end' && this.onLift === S.C && S.C.L.y > ROOM_Y - 0.05 && p.alive) this.finish();
    if (this.step === 'end' && this.endFrom) {
      const eye = p.camera.position;
      const d = V(0 - eye.x, ROOM_Y + 3.0 - eye.y, 2.4 - eye.z);
      const wantYaw = Math.atan2(-d.x, -d.z);
      let dy = wantYaw - this.endFrom.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      const k = THREE.MathUtils.smoothstep(this.stepT, 0.6, 3.0);
      p.yaw = this.endFrom.yaw + dy * k;
      p.pitch = this.endFrom.pitch + (Math.atan2(d.y, Math.hypot(d.x, d.z)) - this.endFrom.pitch) * k;
    }
  }

  /** Two of the Collective aboard the north-west lift, coming down past him: they'll shoot through the cage. */
  private nwDescent(): void {
    const S = this.lifts;
    for (const local of [V(-0.7, 0, -0.5), V(0.7, 0, 0.3)]) {
      const e = this.spawnEnemy(V(S.NW.L.x + local.x, S.NW.L.y, S.NW.L.z + local.z), Math.PI);
      this.board(this.addGuard(e, 'rider', 2), S.NW);
    }
    S.NW.mode = 'script';
    S.NW.target = LIFT_MIN;
    S.NW.speed = 1.7;
    this.ctx.audio.enemyShout(18);
    this.radio('A lift\'s coming down on your left — two of them in it. They\'ll shoot straight through the cage!');
  }

  /**
   * Coming up on level 8: his lift's slowing (they've jammed it), and the
   * west lift's sent down to meet it.
   */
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
    this.radio('Ravi, your lift\'s slowing down — they\'ve jammed it from up top!');
  }

  /** Jammed, right under level 8's ledge. The door up there opens, and out comes a barrel. */
  private barrelStopped(): void {
    const S = this.lifts;
    const B = this.level.barrelLedge;
    const y = B.from.y;
    S.SW.mode = 'dead';
    this.shake = Math.max(this.shake, 0.45);
    this.ctx.audio.bodyThud(0);
    this.particles.electricSparks(V(S.SW.L.x + 0.3, S.SW.L.y + LIFT_HEAD + 0.3, S.SW.L.z), 14);
    this.door(EV.barrel, 'w', B.from.z, true);
    // the barrel, wheeled out by one; the other covers him
    const bar = explosiveBarrel();
    bar.position.set(B.from.x + 0.4, y, B.from.z);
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
    g2.speed = 0.9;
    g2.onArrive = () => this.plant(g2);
    g2.fireT = 99;
    this.barrelMan = g2;
    this.ctx.audio.enemyShout(6);
    // He looks up: the ledge, the barrel coming out of the door
    this.glance(() => V(B.edge.x - 0.4, y + 0.9, B.edge.z), 2.4);
    this.later(0.5, () => {
      if (this.dialogue.isActive) this.dialogue.close();
      this.dlgAuto = true;
      this.dialogue.play([{ speaker: 'RAVI', text: 'Oh, you are kidding me. A barrel.', pitch: 1.0 }], () => (this.dlgAuto = false));
    });
    this.later(2.4, () => {
      this.beats.add('barrelGates');
      this.gate(S.SW, 'n', true);
      this.gate(S.W, 's', true);
      this.offer(null);
      S.W.beckon = true;
      this.glance(() => V(S.W.L.x, S.W.L.y + 1.1, S.W.L.z + 1.2), 1.1);
      this.ctx.audio.elevatorDing();
      this.radio('The lift beside you — its gate\'s open! JUMP ACROSS, NOW!');
      this.countdown('JUMP ACROSS TO THE NEXT LIFT', BARREL_SECS, () => this.pushBarrel());
    });
  }
  private barrelMan: Guard | null = null;

  /** Over the edge, toward his (old) lift. */
  private pushBarrel(): void {
    const S = this.lifts;
    if (!this.barrelProp) return;
    const from = this.barrelProp.position.clone();
    this.barrelProp.removeFromParent();
    this.barrelProp = null;
    const g = explosiveBarrel();
    this.scene.add(g);
    this.barrel = { g, p: from.add(V(0.5, 0.35, 0)), v: V(3.2, 1.6, 0), spin: V(3, 0, 5), aim: S.SW, t: 0 };
    const m = this.barrelMan;
    if (m?.e.alive) {
      m.e.pose = { handR: V(0.2, 1.0, -0.5), handL: V(-0.2, 1.0, -0.5), lean: 0.3 };
      this.later(0.6, () => {
        m.e.pose = null;
        m.fireT = 0.8;
      });
    }
    this.ctx.audio.enemyShout(8);
  }

  /** The barrel's fall: steered onto the jammed lift's deck, and up it goes where it lands. */
  private updateBarrel(dt: number): void {
    const b = this.barrel;
    if (this.barrelProp && this.barrelProp.parent) {
      // being wheeled to the edge, as the clock runs down
      const B = this.level.barrelLedge;
      const k = this.clock ? 1 - this.clock.t / this.clock.max : 0;
      const want = THREE.MathUtils.lerp(B.from.x + 0.4, B.edge.x - 0.45, this.beats.has('barrelGates') ? 0.35 + k * 0.65 : Math.min(0.35, this.stepT));
      this.barrelProp.position.x += (want - this.barrelProp.position.x) * Math.min(1, dt * 3);
      this.barrelProp.rotation.y = Math.sin(this.t * 3) * 0.05;
      const m = this.barrelMan;
      if (m?.e.alive && m.kind === 'rider') {
        m.local.x = this.barrelProp.position.x - 0.75;
        m.fireT = 99;
        m.e.pose = { handR: V(0.2, 0.95, -0.45), handL: V(-0.2, 0.95, -0.45), lean: 0.25 };
      }
    }
    if (!b) return;
    b.t += dt;
    b.v.y -= 19 * dt;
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
      b.g.removeFromParent();
      this.barrel = null;
      this.explode(at, 3.6, 'THE BARREL');
      if (land) {
        this.wreck(land);
        if (land === this.lifts.SW) this.malfunction(this.lifts.W);
      }
      this.beats.add('barrelDone');
    }
  }

  /**
   * The west lift's taken a hit from the blast: it lurches, drops, sparks,
   * its gate slams, and it grinds down to level 7, where it dies.
   */
  private malfunction(s: LiftState): void {
    s.escort = null;
    s.beckon = false;
    s.fault = true;
    s.L.y -= 0.5;
    s.mode = 'script';
    s.target = HALL_Y;
    s.speed = 0.8;
    this.gate(s, 's', false);
    this.shake = Math.max(this.shake, 0.8);
    this.ctx.audio.electrocute();
    this.particles.electricSparks(V(s.L.x + 0.3, s.L.y - 0.5, s.L.z - 0.2), 26);
    this.later(0.6, () => this.particles.electricSparks(V(s.L.x + 0.3, s.L.y - 0.5, s.L.z - 0.2), 18));
    this.setObjective('');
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

  /** The machine gun coming down on the north-east lift as he goes up the north one. */
  private mgDescent(): void {
    const S = this.lifts;
    S.NE.mode = 'script';
    S.NE.target = 30;
    S.NE.speed = 1.8;
    const e = this.spawnEnemy(V(0, -50, 0), 0);
    e.setTurretGunner(true);
    const g = this.addGuard(e, 'gunner', 3);
    g.lift = S.NE;
    this.gunner = g;
    this.gunT = 3.2;
    this.ctx.audio.enemyShout(12);
    this.later(0.3, () => this.radio('Machine gun, coming down on the next lift over! Get behind those crates!'));
    this.setObjective('GET BEHIND THE CRATES');
  }

  /** The laser: two of them out on it in its bay; it'll charge on the north lift's ropes once it's stopped. */
  private laserBeat(): void {
    for (const [x, z, yaw] of [[1.5, -10.0, Math.PI], [-1.5, -10.4, Math.PI]] as const) {
      const e = this.spawnEnemy(V(x, EV.laser * FH, z), yaw);
      const g = this.addGuard(e, 'op', 2);
      g.local.copy(e.position);
      g.fireT = 2.8 + Math.random();
      this.laserOps.push(g);
    }
    this.laserK = 0.001;
    this.ctx.audio.enemyShout(14);
    this.later(0.5, () => this.radio(`Level ${EV.laser} — that's a cutting laser, and it's on your lift's ropes! When you stop, get across to the middle lift!`));
  }

  private updateLaser(dt: number): void {
    const Lz = this.level.laser;
    const S = this.lifts;
    const p = this.player;
    const opsUp = this.laserOps.some((g) => g.e.alive);
    // Aim at the north lift's ropes, just over its crosshead
    const target = V(S.N.L.x, S.N.L.y + LIFT_HEAD + 1.2, S.N.L.z);
    if (this.laserK > 0 && this.laserFire === 0) {
      Lz.group.updateMatrixWorld(true);
      const local = Lz.group.worldToLocal(target.clone());
      const piv = V(0, 0.6 + 1.35, -0.2);
      const d = local.sub(piv);
      const wantYaw = Math.atan2(-d.x, -d.z);
      const wantPitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      Lz.yaw.rotation.y += (wantYaw - Lz.yaw.rotation.y) * Math.min(1, dt * 2);
      Lz.pitch.rotation.x += (wantPitch - Lz.pitch.rotation.x) * Math.min(1, dt * 2);
      // (it warms while he comes up; the real charge, the clock, once his lift's stopped)
      const stopped = S.N.L.y >= N_TOP - 0.05;
      if (opsUp) this.laserK = stopped ? Math.min(1, this.laserK + dt / LASER_SECS) : Math.min(0.06, this.laserK + dt * 0.02);
      else this.laserK = Math.max(0.001, this.laserK - dt * 0.6);
      const k = this.laserK;
      (Lz.coilMat as THREE.MeshStandardMaterial).emissiveIntensity = k * 3 * (0.8 + Math.random() * 0.4);
      Lz.consoleMat.emissiveIntensity = 0.3 + k * 1.5;
      (Lz.glow.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 1.3);
      Lz.glow.scale.setScalar(0.2 + k * 1.4 + Math.random() * 0.15 * k);
      if (Math.random() < dt * 10 * k) this.particles.electricSparks(Lz.muzzle.getWorldPosition(new THREE.Vector3()), 3);
      this.laserSound?.set(k);
      if (!opsUp && !this.beats.has('laserDown')) {
        this.beats.add('laserDown');
        this.radio('You got them both! The laser\'s dying — get on the middle lift anyway!');
      }
      if (k >= 1) {
        this.laserFire = 1;
        this.laserT = 0;
        this.laserSound?.fire(true);
        this.ctx.audio.explosion(this.player.position.distanceTo(target) * 0.5);
        this.shake = Math.max(this.shake, 0.6);
      }
    }
    if (this.laserFire === 1) {
      this.laserT += dt;
      const from = Lz.muzzle.getWorldPosition(new THREE.Vector3());
      const dir = target.clone().sub(from).normalize();
      // (to the ropes and no further: past them it would run on over the middle lift)
      const len = from.distanceTo(target) + 0.3;
      for (const b of [this.beam, this.beamCore]) {
        b.visible = true;
        b.position.copy(from);
        b.lookAt(from.clone().add(dir));
        b.scale.set(1 + Math.random() * 0.3, 1 + Math.random() * 0.3, len);
      }
      (Lz.glow.material as THREE.SpriteMaterial).opacity = 1;
      this.particles.sparks(target, dir.clone().negate(), 4);
      if (Math.random() < dt * 20) this.particles.electricSparks(target, 4);
      // His body across the beam: he's gone
      const pe = p.position.clone().add(V(0, 1.0, 0));
      const along = THREE.MathUtils.clamp(pe.clone().sub(from).dot(dir), 0, len);
      const near = from.clone().addScaledVector(dir, along);
      if (p.alive && near.distanceTo(pe) < 0.65) p.kill('THE LASER', from);
      // The ropes go: the north lift's down
      if (this.laserT > 0.35 && S.N.mode !== 'wreck' && S.N.mode !== 'gone') {
        this.wreck(S.N);
        // (nothing past that gate now but the drop)
        this.gate(S.C, 'n', false);
        if (this.onLift !== S.N) this.later(1.2, () => this.radio('...That was nearly you, Ravi. Go. Up.'));
      }
      if (this.laserT > 1.4) {
        this.laserFire = 2;
        this.laserSound?.fire(false);
        this.laserSound?.set(0);
        this.beam.visible = this.beamCore.visible = false;
        this.beats.add('laserDone');
        for (const g of this.laserOps) if (g.e.alive) g.fireT = 0.8;
      }
    }
    if (this.laserFire === 2) {
      // spent: smoking, the coils dull
      (Lz.coilMat as THREE.MeshStandardMaterial).emissiveIntensity *= 1 - Math.min(1, dt);
      (Lz.glow.material as THREE.SpriteMaterial).opacity *= 1 - Math.min(1, dt * 2);
      if (Math.random() < dt * 4) this.particles.smokeColumn(Lz.muzzle.getWorldPosition(new THREE.Vector3()), 0.4, 1);
    }
    this.laserSound?.setDistance(p.position.distanceTo(V(0, EV.laser * FH + 1, -A)));
  }
  private laserT = 0;
  private endFrom: { yaw: number; pitch: number } | null = null;

  /** The south-east lift, coming up fast with the last of them aboard, firing; and the crew's answer. */
  private seClimb(): void {
    const S = this.lifts;
    S.SE.mode = 'script';
    S.SE.target = 88;
    S.SE.speed = 6.5;
    for (const local of [V(-0.8, 0, -0.7), V(0.7, 0, -0.8), V(0.0, 0, 0.7)]) {
      const e = this.spawnEnemy(V(S.SE.L.x + local.x, S.SE.L.y, S.SE.L.z + local.z), 0);
      this.board(this.addGuard(e, 'rider', 2), S.SE);
    }
    // The crew's lift brought up to meet it, and held there
    S.E.mode = 'script';
    S.E.target = 84;
    S.E.speed = 3.5;
    this.ctx.audio.enemyShout(16);
    this.later(0.8, () => this.radio('Below you, south-east — three of them, coming up fast!'));
    this.rocketT = 0;
  }

  private updateRocket(dt: number): void {
    const S = this.lifts;
    if (this.rocketT >= 0 && S.SE.mode !== 'wreck' && S.SE.mode !== 'gone') {
      this.rocketT += dt;
      // (once they've caught him up, and the crew's level with them)
      const ready = this.rocketT > 3.2 && S.SE.L.y > S.C.L.y - 7 && Math.abs(S.SE.L.y - S.E.L.y) < 5 && S.E.mode !== 'wreck';
      if (ready && !this.rocketMan) {
        // One of the crew stops dancing and shoulders the launcher
        this.rocketMan = this.crew[0];
        const e = this.rocketMan.e;
        this.disco.launcher.removeFromParent();
        e.holdProp(this.disco.launcher, 0.03, 'R');
        this.disco.launcher.rotation.set(0, 0, 0);
        e.pose = { handR: V(0.18, 1.5, -0.1), handL: V(0.0, 1.45, -0.45), head: new THREE.Euler(0, 0.2, 0), lean: -0.05 };
        this.later(0.2, () => this.crewShout('EAT THIS!'));
        this.later(1.0, () => this.fireRocket());
      }
    }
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
      this.later(0.8, () => this.crewShout('WOOOO! GO GET HIM, RAVI!'));
      this.later(2.0, () => {
        if (this.rocketMan) this.rocketMan.e.pose = null;
      });
    }
  }

  private fireRocket(): void {
    const S = this.lifts;
    const man = this.rocketMan;
    if (!man) return;
    const from = man.e.position.clone().add(V(0, 1.55, 0));
    const tgt = V(S.SE.L.x, S.SE.L.y + 1.0, S.SE.L.z);
    const v = tgt.clone().sub(from).normalize().multiplyScalar(28);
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
    this.rocket = { g, p: from, v, t: 0 };
    this.ctx.audio.rocketLaunch(from.distanceTo(this.player.position));
    this.particles.smokeColumn(from.clone(), 0.6, 3);
  }

  private finish(): void {
    this.step = 'end';
    this.stepT = 0;
    this.setObjective('');
    this.clock = null;
    this.look = null;
    const p = this.player;
    // The cage opens on the cab; his eyes go up the ladder to the hatch
    p.cinematic = true;
    this.endFrom = { yaw: p.yaw, pitch: p.pitch };
    for (const side of SIDES) this.gate(this.lifts.C, side, true);
    for (const g of this.guards) {
      g.ai?.dispose();
      g.ai = null;
    }
    this.ctx.audio.elevatorDing();
    this.later(1.0, () => {
      this.ctx.audio.radioChirp(0);
      this.dlgAuto = true;
      this.dialogue.play(
        [
          { speaker: 'RAVI', text: 'Top of the shaft. The control cab. Nobody in it.', pitch: 1.0 },
          { speaker: 'SANJAY (RADIO)', text: 'You did it! That hatch over the ladder goes out on the roof.', pitch: 0.92 },
          { speaker: 'SANJAY (RADIO)', text: 'His chopper\'s still up there, Ravi. He hasn\'t gone yet.', pitch: 0.92 }
        ],
        () => {
          this.dlgAuto = false;
          this.fadeEl.style.transition = 'opacity 1.4s';
          this.fadeEl.style.background = '#000';
          this.fadeEl.style.opacity = '1';
          this.later(1.2, () => (this.card.style.opacity = '1'));
          window.setTimeout(() => this.ctx.bus.emit(Events.Level18Complete), 6500);
        }
      );
    });
  }

  private radio(text: string): void {
    if (this.dialogue.isActive) return;
    this.ctx.audio.radioChirp(0);
    this.dlgAuto = true;
    this.dialogue.play([{ speaker: 'SANJAY (RADIO)', text, pitch: 0.92 }], () => (this.dlgAuto = false));
  }

  private crewShout(text: string): void {
    if (this.dialogue.isActive) return;
    this.dlgAuto = true;
    this.dialogue.play([{ speaker: 'THE CREW', text, pitch: 1.1 }], () => (this.dlgAuto = false));
  }

  private reach(n: number): void {
    if (n > this.checkpoint) this.checkpoint = n;
  }

  // ================================================================ the lifts

  /** A lift's world solids from its deck's height (an open gate's not there). */
  private placeLift(s: LiftState): void {
    const L = s.L;
    const m = L.model;
    m.group.position.set(L.x, L.y, L.z);
    const off = s.mode === 'wreck' || s.mode === 'gone';
    for (const c of L.colliders) {
      c.c.box.copy(c.local).translate(V(L.x, L.y, L.z));
      c.c.disabled = off || (c.gate !== undefined && s.gates[c.gate].k > 0.85);
    }
    if (!off) {
      const top = L.y + L.model.shackle.y;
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
              this.ctx.audio.elevatorDing();
            } else if (L.y <= s.lo) {
              L.y = s.lo;
              s.dir = 0;
              this.ctx.audio.elevatorDing();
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
      // Gates: rolled up into the header to open, like a shutter (nothing above the cage: it'd go through a ceiling)
      const m = L.model;
      for (const side of SIDES) {
        const gs = s.gates[side];
        const gm = m.gates[side];
        if (gs.k !== gs.want) {
          gs.k += THREE.MathUtils.clamp(gs.want - gs.k, -dt * 1.8, dt * 1.8);
          const h = (gm.obj.geometry as THREE.PlaneGeometry).parameters.height;
          const sc = 1 - 0.93 * THREE.MathUtils.smoothstep(gs.k, 0, 1);
          gm.obj.scale.y = sc;
          gm.obj.position.y = (gm.obj.userData.y0 as number) + (h * (1 - sc)) / 2;
        }
        // (green over the way: flashing while it's the way he wants; a dull red shut)
        if (gs.want) {
          gm.lamp.emissive.setHex(0x2aff55);
          gm.lamp.emissiveIntensity = s.beckon || this.clock ? (Math.sin(this.t * 7) > 0 ? 3.2 : 0.6) : 2.2;
        } else {
          gm.lamp.emissive.setHex(0xff2a1a);
          gm.lamp.emissiveIntensity = 0.35;
        }
      }
      this.placeLift(s);
      const lamp = this.cageLamps.get(L.id);
      if (lamp) {
        lamp.pos.set(L.x, L.y + CAGE_H - 0.15, L.z);
        lamp.src.intensity = s.mode === 'wreck' || s.mode === 'gone' ? 0 : 7;
      }
      // Beacon, buttons, screen
      const moving = Math.abs(s.vy) > 0.05;
      m.beaconSpin.rotation.y += dt * (moving ? 7 : 0);
      m.beaconMat.emissiveIntensity = moving ? 1.4 + Math.sin(this.t * 14) * 0.6 : 0.3;
      const live = s.mode !== 'dead' && s.mode !== 'wreck' && s.mode !== 'gone';
      m.upMat.emissiveIntensity = live ? (s === this.next ? 0.6 + Math.max(0, Math.sin(this.t * 6)) * 2.2 : 0.4) : 0.05;
      m.downMat.emissiveIntensity = live ? 0.4 : 0.05;
      s.screenT -= dt;
      if (s.screenT <= 0 && L.model.group.position.distanceTo(p.position) < 30) {
        s.screenT = 0.3;
        drawLiftScreen(m.screen.c, Math.sign(Math.round(s.vy * 10)), String(Math.max(0, Math.round(L.y / FH))), s.fault || s.mode === 'dead');
        m.screen.tex.needsUpdate = true;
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

  /** E at a lift's green or red button. Only the lift he's meant to take next answers, and only going up. */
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
    if (best) {
      const s = best.lift;
      if (s.mode === 'dead') text = 'NO POWER';
      else if (s === this.next) text = best.dir > 0 ? '[ E ]  UP' : 'UP ONLY';
      else if (Math.abs(s.vy) < 0.05) text = 'LOCKED OUT';
      if (text === '[ E ]  UP' && this.ctx.input.wasPressed('KeyE')) this.press(s);
    }
    if (text) this.setPrompt(text);
    else if (this.promptOn && ['[ E ]  UP', 'UP ONLY', 'NO POWER', 'LOCKED OUT'].includes(this.promptOn)) this.setPrompt(null);
  }

  /** UP pressed on the lift that's his: the gates shut, and a moment later off it goes. */
  private press(s: LiftState): void {
    const S = this.lifts;
    this.ctx.audio.uiBeep(true);
    this.ctx.audio.clink();
    if (s === S.SW && this.step === 'start') this.step = 'ride1';
    if (s === S.N) this.step = 'ride2';
    if (s === S.C) this.step = 'final';
    this.setObjective('');
    this.offer(null);
    this.shutAll(s);
    // (and the gate he came over from, if it's still standing open on the other side)
    if (s === S.C) this.gate(S.N, 's', false);
    s.mode = 'hold';
    s.escort = null;
    s.idleT = 0;
    s.lo = s.L.y;
    s.hi = s === S.N ? N_TOP : s === S.SW ? SW_STOP + 6 : s.L.max;
    this.rode = s;
    this.later(0.75, () => {
      if (s.mode !== 'hold') return;
      s.mode = 'player';
      s.dir = 1;
      s.speed = s === S.C ? 1.6 : LIFT_SPEED;
      this.ctx.audio.elevatorDoors(0.6);
    });
  }

  /** A lift's ropes gone: it drops, turning over, to the courtyard. Anyone on it goes with it. */
  private wreck(s: LiftState): void {
    if (s.mode === 'wreck' || s.mode === 'gone') return;
    s.mode = 'wreck';
    s.beckon = false;
    s.wreck = { vy: -1, rx: 0, rz: 0, vrx: (Math.random() - 0.5) * 1.4, vrz: (Math.random() - 0.5) * 1.8, landed: false };
    s.L.ropes.visible = false;
    this.particles.sparks(V(s.L.x, s.L.y + LIFT_HEAD + 0.4, s.L.z), V(0, 1, 0), 24);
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

  // ================================================================ the Collective

  private spawnEnemy(pos: THREE.Vector3, yaw: number): Enemy {
    const e = new Enemy(pos, yaw, Math.floor(Math.random() * 1000), { name: 'EC SECURITY' });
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
        if (!e.settled) this.tick(e, dt);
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
          if (g.fireT <= 0 && p.alive && this.step !== 'end') {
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
        default:
          break;
      }
    }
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
    if (this.gunT > 0 || !p.alive || this.step === 'end') return;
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

  private updateCrew(dt: number): void {
    const s = this.lifts.E;
    const D = this.disco;
    const L = s.L;
    const beat = this.t * (122 / 60) * Math.PI * 2;
    // (forty-odd meshes a man: from further off than this they're specks in the haze)
    const near = this.player.camera.position.distanceTo(L.model.group.position) < 36 || this.rocketT >= 0;
    for (const c of this.crew) {
      const e = c.e;
      e.root.visible = near;
      e.position.set(L.x + c.local.x, L.y, L.z + c.local.z);
      if (!near) continue;
      if (c === this.rocketMan && e.pose && this.rocketT < 20) {
        e.faceToward(V(this.lifts.SE.L.x, this.lifts.SE.L.y, this.lifts.SE.L.z), dt, 6);
        e.update(dt);
        continue;
      }
      const b = beat + c.ph;
      const bob = 0.5 + 0.5 * Math.sin(b);
      if (c.style === 0)
        e.pose = { crouch: 0.15 + bob * 0.2, twist: Math.sin(b / 2) * 0.4, handR: V(0.25, 1.7 + bob * 0.25, -0.1), handL: V(-0.25, 1.65 + (1 - bob) * 0.25, -0.1), curl: 1, head: new THREE.Euler(Math.sin(b) * 0.25, 0, 0) };
      else if (c.style === 1)
        e.pose = { stance: 0.6, crouch: bob * 0.25, handR: V(0.35 + Math.sin(b / 2) * 0.15, 1.3, -0.3), handL: V(-0.35, 1.2 + bob * 0.3, -0.2), twist: Math.sin(b / 4) * 0.6, curl: 0.5, liftL: Math.max(0, Math.sin(b / 2)) * 0.6, liftR: Math.max(0, -Math.sin(b / 2)) * 0.6 };
      else
        e.pose = { lean: -0.15 + bob * 0.1, handR: V(0.2, 1.85, -0.05), handL: V(-0.2, 1.85, -0.05), curl: 0.2, crouch: bob * 0.3, head: new THREE.Euler(-0.3 + bob * 0.3, Math.sin(b / 2) * 0.4, 0) };
      e.yaw += dt * 0.6 * (c.style === 2 ? 1 : 0);
      e.root.rotation.y = e.yaw;
      e.update(dt);
    }
    D.ball.rotation.y += dt * 1.2;
    D.beams.forEach((b, i) => {
      const pv = b.parent!;
      pv.rotation.set(Math.sin(this.t * (0.9 + i * 0.3) + i) * 0.9, this.t * (0.6 + i * 0.2), Math.cos(this.t * (1.1 + i * 0.2)) * 0.5);
    });
    const pump = 1 + Math.max(0, Math.sin(beat)) * 0.25;
    for (const w of D.woofers) w.scale.set(pump, 1, pump);
    D.bulbs.forEach((m, i) => m.color.setHSL(((this.t * 0.3 + i * 0.25) % 1), 1, Math.sin(beat / 2 + i) > 0 ? 0.6 : 0.3));
    this.discoSound?.setDistance(this.player.position.distanceTo(L.model.group.position));
  }

  // ================================================================ the frame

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
    const free = playable && !cut && input.pointerLocked;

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
    const busy = cut || this.look !== null || this.inTakedown || this.nadeVm.busy || this.drink.engaged;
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
    const wasGrounded = p.grounded;
    p.update(dt, this.level.colliders);
    this.holdTakedown();
    this.onLift = p.alive && p.grounded ? this.standingOn(p.position) : null;
    if (this.onLift) this.rode = this.onLift;
    this.updateFall(wasGrounded);
    if (this.step !== 'intro') this.updateStory(dt);
    this.updateDoors(dt);
    this.updateBarrel(dt);
    this.updateLaser(dt);
    this.updateRocket(dt);
    this.updateGuards(dt);
    this.updateCrew(dt);
    for (const c of this.corpses) if (!c.settled) c.update(dt);

    // Firing
    const canFire = free && !busy && !this.dialogue.isActive && this.step !== 'end';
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
    this.hud.setAmmoShown(!blasterOut && !this.drink.engaged);
    this.hud.setAiming(a.aimBlend > 0.5 || this.alienOn);
    document.body.dataset.gun = uzisOut ? 'uzi' : 'gun';
    this.nadeVm.update(dt);
    this.updateGrenades(dt);
    this.reticle.classList.toggle('on', uzisOut && this.uzis.raise > 0.5 && p.alive && !this.inTakedown);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.ring.classList.toggle('hit', this.hitFlash > 0);
    this.crosshairEl?.classList.toggle('hit', this.hitFlash > 0);

    // Camera
    // (a glance narrows his eyes on the thing: in, held, back out)
    const l = this.look;
    const zoom = l ? THREE.MathUtils.smoothstep(l.t, 0.1, 0.7) * (1 - THREE.MathUtils.smoothstep(l.t, l.dur - 0.35, l.dur)) : 0;
    const targetFov = 74 - 10 * this.takedownCinema - a.zoomFov - 18 * zoom;
    this.hud.setCinematic(this.takedownCinema > 0.5);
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
    this.wind?.set(THREE.MathUtils.clamp(p.position.y / CROWN_Y, 0, 1) * 0.6);
    this.lamps.update(dt, p.camera.getWorldPosition(Level18Scene.tmp), () => true);
    this.updateClock(dt);
    this.dialogue.update(dt);
    if (this.dlgAuto && this.dialogue.isActive && !this.dialogue.typing) {
      this.dlgHold += dt;
      if (this.dlgHold > 1.3) {
        this.dlgHold = 0;
        this.dialogue.advance();
      }
    } else this.dlgHold = 0;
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
    }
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
    this.ctx.audio.fleshHit();
    this.ctx.bus.emit(Events.HitMarker, { lethal: false });
    if (g.ai) g.ai.hunt(this.player.position.clone());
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
    enemy.die(point, dir, this.world, hitPart === 'head' ? 'head' : 'torso', byPlayer ? impulseScale * 1.4 : impulseScale, opts);
    if (byPlayer) this.ctx.bus.emit(Events.HitMarker, { lethal: true });
    const g = this.guardOf.get(enemy);
    if (g) {
      g.ai?.dispose();
      g.ai = null;
      if (g === this.gunner) this.gunner = null;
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
      if (this.holding === g) this.dropHeld();
      this.flyers = this.flyers.filter((f) => f.g !== g);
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
      e.pose = { crouch: Math.min(0.7, k * 0.8), lean: Math.min(0.5, k * 0.5), handR: V(0.1, 1.25 - k * 0.3, -0.15), handL: V(-0.1, 1.2 - k * 0.3, -0.18), curl: 0.9 };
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
        if (!e.alive || this.melting.has(e) || this.holding === g || this.flyers.some((f) => f.g === g && f.phase === 'fly')) continue;
        const q = e.position;
        if (Math.hypot(q.x - pd.at.x, q.z - pd.at.z) < r + 0.25 && Math.abs(q.y - pd.at.y) < 0.6) this.startMelt(e);
      }
    }
  }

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
      if (!e.alive || !lmb) this.dropHeld();
      else {
        const dir = p.camera.getWorldDirection(new THREE.Vector3());
        const want = p.camera.position.clone().addScaledVector(dir, HOLD_OUT);
        want.y = THREE.MathUtils.clamp(want.y, p.position.y + 0.75, p.position.y + 1.95);
        const c = e.position.clone().add(V(0, CHEST, 0));
        this.holdPrev.copy(c);
        const vIn = this.holdVel.clone();
        const next = c.clone().lerp(want, Math.min(1, dt * 12));
        const mv = next.clone().sub(c);
        const len = mv.length();
        let hit: THREE.Intersection | null = null;
        if (len > 1e-4) {
          const d = mv.clone().divideScalar(len);
          hit = this.wallAlong(c, d, len + HELD_R);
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
          e.update(dt);
        }
      }
    } else this.grabArm.tremor = 0;
    if (T.state !== 'hold' && this.holding) this.dropHeld();
    this.grabArm.update(dt, p);
    T.update(dt);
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

  private takeHold(g: Guard): void {
    const e = g.e;
    const T = this.tongue;
    g.ai?.dispose();
    g.ai = null;
    if (g === this.gunner) this.gunner = null;
    g.kind = 'held';
    g.lift = null;
    e.pose = null;
    e.setTurretGunner(false);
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
      this.setPrompt('SWING HIM INTO A WALL — OR LET HIM DROP');
      this.later(4, () => this.setPrompt(null));
    }
    this.ctx.audio.squelchPop();
    this.ctx.audio.enemyScream(T.len);
    this.shake = Math.max(this.shake, 0.3);
  }

  private dropHeld(): void {
    const g = this.holding;
    this.holding = null;
    this.tongue.state = 'back';
    this.grabArm.tremor = 0;
    if (!g || !g.e.alive) return;
    const e = g.e;
    const v = this.holdVel.clone().multiplyScalar(1.15).add(V(0, 2.5, 0));
    if (v.length() > 20) v.setLength(20);
    const at = e.position.clone().add(V(0, CHEST - 0.25, 0));
    g.kind = 'fly';
    this.flyers.push({ g, phase: 'fly', t: 0, at, v, tilt: e.root.rotation.x, spin: -2 - Math.random() * 3 - v.length() * 0.25, floor: 0, yaw: e.root.rotation.y, top: at.y });
    if (v.length() > 6) this.ctx.audio.kickWhoosh();
  }

  private slamHeld(g: Guard, hit: THREE.Intersection, vIn: THREE.Vector3, d: THREE.Vector3): void {
    const n = (hit.face?.normal ?? V(0, 0, 1)).clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(d) > 0) n.negate();
    const speed = Math.max(-vIn.dot(n), vIn.dot(d) * 0.8);
    if (speed < SLAM_HURT || this.t - this.slamAt < 0.3) return;
    this.slamAt = this.t;
    const kill = speed >= SLAM_KILL;
    const at = hit.point.clone();
    const e = g.e;
    if (!hit.object.userData.noDecal) this.decals.place('blood', at, n, kill ? 1.3 : 0.6, undefined, kill ? 1.7 : 1.3, hit.object);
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
    }
  }

  /** Men off the grabber: flying, down, up again; off the edge of anything high, they don't get up. */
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
        f.top = Math.max(f.top, f.at.y);
        const stepV = f.v.clone().multiplyScalar(dt);
        const L = stepV.length();
        if (L > 1e-5) {
          const d = stepV.clone().divideScalar(L);
          const h = this.wallAlong(f.at, d, L + 0.35);
          const n = h ? (h.face?.normal ?? V(0, 1, 0)).clone().transformDirection(h.object.matrixWorld) : null;
          if (h && n && Math.abs(n.y) < 0.6) {
            if (n.dot(d) > 0) n.negate();
            if (f.v.length() > 5) {
              this.ctx.audio.bodyThud(h.point.distanceTo(pp));
              e.flinch(1);
            }
            f.at.copy(h.point).addScaledVector(n, 0.36);
            f.v.addScaledVector(n, -f.v.dot(n) * 1.25).multiplyScalar(0.3);
            f.spin *= 0.5;
          } else if (h && n) {
            if (n.dot(d) > 0) n.negate();
            f.at.copy(h.point).addScaledVector(n, 0.32);
            if (n.y < 0) f.v.y = -Math.abs(f.v.y) * 0.3;
            else f.v.y = Math.min(f.v.y, 0);
            f.v.x *= 0.6;
            f.v.z *= 0.6;
          } else f.at.add(stepV);
        }
        if (f.v.length() > 5)
          for (const o of this.guards) {
            if (o === g || !o.e.alive || this.melting.has(o.e)) continue;
            const oc = o.e.position.clone().add(V(0, 1.0, 0));
            if (oc.distanceTo(f.at) > 1.0) continue;
            const d = f.v.clone().setY(0.2).normalize();
            this.killEnemy(o.e, oc, d, true, false, 'torso', 1.5);
            this.spatter(oc, d, false);
            f.v.multiplyScalar(0.6);
          }
        f.tilt += f.spin * dt;
        const floor = this.surfaceBelow(f.at, 6);
        f.floor = floor ? Math.min(floor.point.y, f.at.y) : -99;
        if (f.v.y < 0 && f.at.y - f.floor < 0.3) {
          // A long way down: that's him
          if (f.top - f.floor > FALL_KILL) {
            this.killEnemy(e, f.at.clone(), V(0, -1, 0), true, false, 'torso', 2);
            this.ctx.audio.bodyThud(f.at.distanceTo(pp));
            this.flyers.splice(i, 1);
            continue;
          }
          f.phase = 'down';
          f.t = 0;
          f.at.y = f.floor + 0.18;
          e.setWalk(0);
          e.setRun(false);
          this.ctx.audio.bodyThud(f.at.distanceTo(pp));
          this.particles.dust(f.at.clone(), 0.6, 0.6);
        }
        if (f.at.y < -2) {
          this.killEnemy(e, f.at.clone(), V(0, -1, 0), true, false, 'torso', 1);
          this.flyers.splice(i, 1);
          continue;
        }
      } else if (f.phase === 'down') {
        // on a moving deck, he rides it
        const s = this.standingOn(V(f.at.x, f.floor, f.at.z), 0.5);
        if (s) {
          f.floor = s.L.y;
          f.at.y = f.floor + 0.18;
        }
        f.tilt += (-Math.PI / 2 - f.tilt) * Math.min(1, dt * 10);
        if (f.t > 1.5) {
          f.phase = 'up';
          f.t = 0;
          e.setScared();
        }
      } else {
        const s = this.standingOn(V(f.at.x, f.floor, f.at.z), 0.5);
        if (s) f.floor = s.L.y;
        const k = Math.min(1, f.t / 0.7);
        f.tilt = (-Math.PI / 2) * (1 - k * k * (3 - 2 * k));
        if (k >= 1) {
          e.root.rotation.set(0, f.yaw, 0, 'XYZ');
          e.position.set(f.at.x, f.floor, f.at.z);
          e.pose = null;
          this.settle(g);
          this.flyers.splice(i, 1);
          continue;
        }
      }
      e.root.rotation.set(f.tilt, f.yaw, 0, 'YXZ');
      if (f.phase === 'fly') e.position.copy(f.at).sub(V(0, 0.9, 0).applyEuler(e.root.rotation));
      else {
        const flat = V(0, 0.9, 0).applyEuler(e.root.rotation);
        e.position.set(f.at.x - flat.x, f.floor + Math.max(0, 0.12 * Math.sin(-f.tilt)), f.at.z - flat.z);
      }
      e.update(dt);
    }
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

  // ================================================================ UI

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
      <div class="l18-count"><span></span><b></b><i><em></em></i></div>`;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objective = el.querySelector('.intro-objective')!;
    this.countEl = el.querySelector('.l18-count')!;
    const fade = document.createElement('div');
    fade.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:9;transition:opacity 1.2s';
    el.appendChild(fade);
    this.fadeEl = fade;
    const card = document.createElement('div');
    card.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;flex-direction:column;color:#e8e8e0;font:700 34px/1.3 Arial,sans-serif;letter-spacing:.2em;opacity:0;transition:opacity 1.2s;pointer-events:none;z-index:10;text-shadow:0 0 12px #000';
    card.innerHTML = '<div>LEVEL 18 PART 1 COMPLETE</div><div style="font-size:15px;letter-spacing:.3em;color:#bfa874;margin-top:12px">THE ROOF — TO BE CONTINUED</div>';
    el.appendChild(card);
    this.card = card;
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
        body[data-level="18"] .crosshair.hit .ch-ring{background:transparent;border-color:#ff3131}
        .l18-count{position:absolute;left:50%;top:13%;transform:translateX(-50%);text-align:center;color:#f4ecd8;font:800 15px/1.2 Arial,sans-serif;letter-spacing:.22em;opacity:0;transition:opacity .25s;pointer-events:none;z-index:7;text-shadow:0 0 8px #000,0 0 2px #000}
        .l18-count.on{opacity:1}
        .l18-count b{display:block;font-size:72px;line-height:1;margin-top:6px;color:#ffcf3a;letter-spacing:0}
        .l18-count.late b{color:#ff4a2a;animation:l18pulse .5s infinite alternate}
        .l18-count i{display:block;margin:8px auto 0;width:280px;height:7px;background:#000a;border:1px solid #ffcf3a99}
        .l18-count em{display:block;height:100%;width:100%;background:#ffcf3a}
        .l18-count.late em{background:#ff4a2a}
        @keyframes l18pulse{from{transform:scale(1)}to{transform:scale(1.12)}}`;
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
    if (this.dialogue.isActive && !this.dlgAuto) this.dialogue.advance();
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dead) {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') this.ctx.bus.emit(Events.RestartLevel18, { checkpoint: this.checkpoint });
      return;
    }
    if (this.dialogue.isActive && !this.dlgAuto && (e.code === 'Space' || e.code === 'Enter')) this.dialogue.advance();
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
    this.hud.destroy();
    this.dialogue.destroy();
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
