import { farOff } from '../entities/FarBody';
import { Zone } from '../environment/Zone';
import { pistolReloadSound, rackSound } from '../core/ReloadSounds';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { CombatScene } from './CombatScene';
import { PrologueScene } from './PrologueScene';
import { IntroOfficeBuilder, type IntroLevelData } from '../environment/IntroOfficeBuilder';
import { PrologueBuilder, STAIR, type PrologueData, type Seat } from '../environment/PrologueBuilder';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { battleTank, troopTruck, type TankRig, type TruckRig } from '../environment/MilitaryProps';
import { scorchTexture } from '../environment/BalconyBuilder';
import { deadbullWrap, scatteredPaper } from '../environment/OfficeProps';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { LightBudget } from '../fx/LightBudget';
import { BlastDebris } from '../fx/BlastDebris';
import { FPSPlayer } from '../entities/FPSPlayer';
import { FloorPlanner } from '../entities/FloorPlanner';
import { DoorKickViewmodel } from '../entities/DoorKickViewmodel';
import { WeaponViewmodel } from '../entities/WeaponViewmodel';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { FloorHandsViewmodel } from '../entities/FloorHandsViewmodel';
import { WorldHandsViewmodel, HAND_HOOK, HAND_OPEN } from '../entities/WorldHandsViewmodel';
import { mixShape } from '../entities/RaviVisual';
import { Enemy } from '../entities/Enemy';
import { armWithAK } from '../entities/AkModel';
import { FPSHUD } from '../ui/FPSHUD';
import { QtePrompt } from '../ui/QtePrompt';
import { DialogueBox, type DialogueLine } from '../ui/DialogueBox';
import { SlowMo } from '../core/SlowMo';
import { InvasionSong } from '../core/InvasionSong';
import { CameraFX } from '../core/CameraFX';
import { Controls, keyName } from '../core/Controls';
import { flatTopMullet } from './OfficePhotos';
import { typingPose } from './PrologueScene';

const FIRE_COOLDOWN = 0.17;
const MAG_SIZE = 10;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** His eye on all fours, and lying on his back. */
const DOWN_EYE = 0.7;
const LIE_EYE = 0.26;
/** Where the shot comes in, where he's thrown to, and the stretch of corridor that comes down. */
/** Where the round lands: square on the shutter he's just let drop, a step in front of him. */
const IMPACT = V(61.12, 1.25, 0.15);
/** The shutter's x, where he stands to heave it, and how high it goes. */
const SHUTTER_X = 61;
const LIFT_AT = V(60.42, 0, 0);
const LIFT_TOP = 1.8;
const LAND_X = 47.7;
/** How far round its own axis the rolled can comes to rest (see rollCan). */
const CAN_REST_ROLL = -0.873 + Math.PI * 2;
const RUBBLE_X0 = 56.3;
const RUBBLE_X1 = 64.8;
/** Facing east, down the corridor. */
const EAST = -Math.PI / 2;
/** How far the round punches the shutter in, toward him; and how high its middle is lying flat, that side up. */
const DENT_DEPTH = 0.34;
const SHUTTER_LIE_Y = 0.075;
/** The hole it leaves in the middle of that. */
const HOLE_R = 0.24;

type Stage =
  | 'floor' | 'corridor' | 'lift' | 'spotted' | 'missile' | 'flight' | 'lying' | 'down' | 'drinkQte' | 'drinking' | 'rising'
  | 'free' | 'barge' | 'climb' | 'leaving';

/** Somebody on the call floor, and what they're doing about it. */
interface Staffer {
  e: Enemy;
  seat?: Seat;
  job: 'type' | 'call' | 'lead' | 'talk';
  phase: number;
  clatter: number;
  /** work: as they were. look: up at him. worry: up out of their chairs, talking it over. flee: off out the back. */
  mode: 'work' | 'look' | 'worry' | 'flee' | 'gone';
  /** Worrying: how long they've been at it, who they're talking to, which way the bang was, when they last spoke. */
  worryT?: number;
  partner?: Staffer;
  pairKey?: number;
  /**
   * What they do about it. up: on their feet and talking it over. half: half
   * out of the chair, hands on the desk, looking over the screens, and back
   * down. stay: rooted to the chair. under: up, and down behind the desk.
   * bolt: sits there till it sinks in, then runs for it.
   */
  react?: 'up' | 'half' | 'stay' | 'under' | 'bolt';
  /** How long they look round for first, how long they take getting up, and how far up they are (0 sat .. 1 stood). */
  lookFor?: number;
  riseIn?: number;
  up?: number;
  chairAt?: THREE.Vector3;
  chairYaw?: number;
  chairTurn?: number;
  scraped?: boolean;
  /** The one of a pair who speaks first. */
  first?: boolean;
  spoke?: number;
  /** Still in the chair. */
  sat: boolean;
  /** For the ones running: the way out, and how far along it. */
  route?: THREE.Vector3[];
  leg?: number;
  delay: number;
}

/** A piece of the ceiling on its way down. */
interface Fall {
  o: THREE.Object3D;
  from: THREE.Vector3;
  to: THREE.Vector3;
  q0: THREE.Quaternion;
  q1: THREE.Quaternion;
  delay: number;
  t: number;
  landed: boolean;
  heavy: boolean;
}

/**
 * ReturnScene — the way back out, the same floor Ravi walked in across that
 * morning. Out of the back office onto the call floor, where nobody knows yet:
 * they look up from their headsets at the man with the gun, and he tells them
 * to hide. Down the back corridor toward the lobby — full of them now, armour
 * parked on the pavement outside — and a tank puts a round through the glass
 * front and into the corridor. It throws him the length of it and brings the
 * ceiling down behind him: one hit point, on his hands and knees, a Deadbull
 * rolled out of the rubble. G, back up, through the fire door to the stairs,
 * and up to the gallery (BalconyScene).
 */
export class ReturnScene extends CombatScene<PrologueData> {
  static noQuickMelee = true;
  static noVending = true;

  private intro!: IntroLevelData;
  private colliders: Collider[] = [];
  private lamps!: LightBudget;
  private weapon!: WeaponViewmodel;
  private drink!: DrinkViewmodel;
  /** The rolled can's frame with its top along +Y. */
  private canTilt: THREE.Object3D | null = null;
  private hands!: FloorHandsViewmodel;
  /** His hands on the shutter's bottom bar. */
  private barHands!: WorldHandsViewmodel;
  /** How far up the shutter is (its bottom edge), and when he let it go (stage seconds, -1 while held). */
  private lifted = 0;
  private letGo = -1;
  private slammed = false;
  private hud!: FPSHUD;
  private prompt!: QtePrompt;
  private slow!: SlowMo;
  private dialogue!: DialogueBox;

  private stage: Stage = 'floor';
  private stageT = 0;
  private t = 0;
  private realDt = 1 / 60;
  private fireCooldown = 0;
  private ammo = MAG_SIZE;

  // The floor
  private staff: Staffer[] = [];
  private kavya!: Staffer;
  private lead!: Staffer;
  private talked = new Set<string>();
  private queue: { lines: DialogueLine[]; auto: number; then?: () => void }[] = [];
  private warned = false;
  private boomAt = -1;
  private room: { set(k: number): void; stop(): void } | null = null;
  /** All of them talking at once, low and worried. */
  private worry: { set(k: number): void; stop(): void } | null = null;
  private wreckage!: BlastDebris;
  private doorKick!: DoorKickViewmodel;
  private officeDoor: THREE.Group | null = null;
  private officeDoorOpen = 1;

  // What's behind a shut door: not drawn, nor kept moving, till it's opened
  /** The lobby and the street, past the shutter. */
  private lobbyZone!: Zone;
  private lobbyMen = new Set<Enemy>();
  /** Ravi's office. */
  private officeZone!: Zone;
  private floorLamps: THREE.PointLight[] = [];
  private corrLamps: THREE.PointLight[] = [];

  // The lobby and the street
  private agents: Enemy[] = [];
  private spotter!: Enemy;
  private hostages: Enemy[] = [];
  private people: Enemy[] = [];
  private pooled = new Set<Enemy>();
  private tank!: TankRig;
  private tank2!: TankRig;
  private trucks: TruckRig[] = [];
  private rumble: { set(k: number): void; stop(): void } | null = null;
  private ambientT = 3;
  private recoil = 0;

  // The round
  private missile: THREE.Group | null = null;
  private missileFrom = new THREE.Vector3();
  private missileT = 0;
  private missileLen = 1;
  /** Where the missile's own origin stops: its nose just touching the back of the shutter, never through it. */
  private missileEnd = new THREE.Vector3();
  /** Seconds since the blast tore the shutter loose. */
  private shutterT = 0;
  private shutterDown = false;
  private paneHit = false;
  private flash: THREE.PointLight | null = null;
  /**
   * The sequence's own lights — the round's tail, then the blast's flash, and
   * the two fires in the rubble — made with the level and never added or
   * taken away after: the number of lights is part of every material's
   * program, so one turning up mid-sequence recompiled the lot (two frames
   * of a stall as the gun went off, two more as the fires caught).
   * Unused, they sit dark under the floor.
   */
  private fxLights: THREE.PointLight[] = [];
  /** The scorch marks' texture, drawn once. */
  private scorchTex: THREE.CanvasTexture | null = null;
  private front = -1;
  private blastT = -1;

  // Him, thrown
  private flyFrom = new THREE.Vector3();
  private shutterSpin = new THREE.Vector3();
  private shutterFlying = false;
  private falls: Fall[] = [];
  private collapsing = -1;
  private rubbleCollider: Collider | null = null;
  private rubbleFires: { at: THREE.Vector3; light: THREE.PointLight }[] = [];
  private sparkAt: THREE.Vector3[] = [];

  // On the floor
  private can: THREE.Group | null = null;
  private canFrom = new THREE.Vector3();
  private canAt = new THREE.Vector3();
  private canT = -1;
  private canSpin: THREE.Group | null = null;
  private reach = -1;
  private heartT = 0;

  // The fire door and the stairs
  private barges = 0;
  private doorAng = 0;
  private doorVel = 0;
  private doorTarget = 0;
  private topOpen = 0;

  private ui!: HTMLElement;
  private objective!: HTMLElement;
  private fadeEl!: HTMLElement;
  private whiteEl!: HTMLElement;
  private fade = 1;
  private unsubs: (() => void)[] = [];

  constructor(ctx: GameContext) {
    super(ctx);
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0xb9c2c9);
    this.scene.fog = new THREE.Fog(0xa7aeb3, 60, 150);

    this.level = new PrologueBuilder(true).build();
    this.intro = new IntroOfficeBuilder().build();
    this.scene.add(this.level.group, this.intro.group);
    this.colliders = [...this.level.colliders, ...this.intro.colliders];
    this.world = this.createPhysicsWorld(this.colliders);
    // The lamps, the corridor's and the floor's picked out first so they can be cut
    this.level.group.updateMatrixWorld(true);
    this.level.group.traverse((o) => {
      const l = o as THREE.PointLight;
      if (!l.isPointLight) return;
      const p = l.getWorldPosition(new THREE.Vector3());
      if (p.x > 44 && p.x < 74 && Math.abs(p.z) < 2) this.corrLamps.push(l);
      else if (p.x > 14 && p.x < 44) this.floorLamps.push(l);
    });
    this.lamps = new LightBudget(this.scene, 12);
    this.prepShutter();
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 2);
      l.position.set(0, -80, 0);
      this.scene.add(l);
      this.fxLights.push(l);
    }
    this.lamps.adopt(this.level.group, () => 0);
    this.lamps.adopt(this.intro.group, () => 0);
    // The office's door out, on its hinge: he's just come through it
    {
      const [leaf, handle] = this.intro.exitDoor;
      const pivot = new THREE.Group();
      pivot.position.set(13.84, 0, -0.85);
      this.intro.group.add(pivot);
      pivot.attach(leaf);
      pivot.attach(handle);
      this.officeDoor = pivot;
    }

    this.player = new FPSPlayer(V(14.9, 0, -0.15), EAST, input, audio, bus);
    const stairs = this.level.stairs;
    this.player.ground = (x, z) => stairs.ground(x, z) ?? 0;
    this.scene.add(this.player.camera);

    this.weapon = new WeaponViewmodel(this.player.camera);
    this.weapon.onReloadEvent = (e) => {
      pistolReloadSound(audio, e);
      if (e === 'done') this.ammo = MAG_SIZE;
    };
    this.drink = new DrinkViewmodel(this.player.camera);
    this.drink.onEvent = (e, i) => {
      if (e === 'crack') audio.canCrack();
      else if (e === 'gulp') audio.gulp(i);
      else if (e === 'heal') this.healed();
      else if (e === 'crush') audio.canCrush();
      else if (e === 'toss') this.dropCan(this.drink.tossPose());
      else if (e === 'done') this.beginRising();
    };
    this.hands = new FloorHandsViewmodel(this.player.camera, this.scene);
    this.doorKick = new DoorKickViewmodel(this.player.camera, true);
    this.doorKick.onImpact = () => this.kickLands();
    this.wreckage = new BlastDebris(this.scene, new THREE.Box3(V(44, 0, -1.47), V(74, 2.97, 1.47)));
    this.barHands = new WorldHandsViewmodel(this.player.camera, this.scene);

    this.particles = new ParticleManager(this.scene, { smoke: 700 });
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    this.decals = new BloodDecalSystem(this.scene);

    this.buildStaff();
    const before = new Set(this.scene.children);
    const inside = this.people.length;
    this.buildLobby();
    this.buildStreet();
    for (const e of this.people.slice(inside)) this.lobbyMen.add(e);
    this.lobbyZone = new Zone([
      ...Zone.within(this.level.group, (b) => b.min.x > SHUTTER_X + 0.6),
      ...this.scene.children.filter((o) => !before.has(o) && !(o as THREE.Light).isLight)
    ]);
    this.officeZone = new Zone(Zone.within(this.intro.group, (b) => b.max.x < 13.8, this.officeDoor ? [this.officeDoor] : [])); // (all but the doorway: that's in the floor's wall)

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    const count = this.ctx.uiRoot.querySelector('.hud-topleft') as HTMLElement | null;
    if (count) count.style.display = 'none';
    this.hud.show();
    this.buildUI();
    this.prompt = new QtePrompt(this.ui);
    this.slow = new SlowMo(this.ctx.engine);
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.room = audio.officeRoom();
    this.room.set(0.8);
    this.worry = audio.worriedCrowd();
    this.rumble = audio.rumbleLoop();
    this.rumble.set(0.05);
    InvasionSong.start(audio);

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      })
    );
    input.requestPointerLock();
    this.setObjective('GET OUT — THROUGH THE LOBBY');
  }

  exit(): void {
    for (const u of this.unsubs) u();
    this.slow.reset();
    this.room?.stop();
    this.worry?.stop();
    this.rumble?.stop();
    this.ctx.audio.hushSfx(false, 0.1);
    this.ctx.audio.passTrackMusic();
    this.dialogue.destroy();
    this.hud.destroy();
    this.ui.remove();
    this.prompt.destroy();
    this.hands.dispose();
    this.barHands.dispose();
    this.lamps.dispose();
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <div class="intro-objective"></div>
      <div class="bal-white"></div>
      <div class="intro-fade" style="opacity:1"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.objective = el.querySelector('.intro-objective')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
    this.whiteEl = el.querySelector('.bal-white')!;
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    if (text) this.objective.classList.add('show');
  }

  private setStage(s: Stage): void {
    this.stage = s;
    this.stageT = 0;
  }

  protected killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    _headshot: boolean,
    hitPart = 'torso',
    impulseScale = 1,
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    enemy.die(point, dir, this.world, hitPart, impulseScale, opts);
    if (opts.wound !== false) {
      this.spatter(point, dir, true);
    }
    if (byPlayer && !enemy.civilian) {
      this.ctx.bus.emit(Events.HitMarker, { lethal: true });
    }
  }

  // ---------------------------------------------------------------- the floor

  private civilian(at: THREE.Vector3, yaw: number, seed: number, name = 'STAFF'): Enemy {
    const e = new Enemy(at.clone(), yaw, seed, { name, civilian: true });
    const shirts = [0x2f4a6b, 0xe8e6df, 0x6b2f3a, 0x3b5a3a, 0x5b5f66, 0x8a6a4a, 0x1f2a44, 0xb8c4d0, 0x4a3b5e];
    e.restyleCrew({ cap: false, shirt: shirts[seed % shirts.length], glasses: seed % 4 === 1 });
    e.hideWeapon();
    e.setCalm();
    e.naturalArms = true;
    this.scene.add(e.root);
    for (const p of e.parts) this.level.shootables.push(p);
    this.people.push(e);
    return e;
  }

  private agent(at: THREE.Vector3, yaw: number, seed: number): Enemy {
    const e = new Enemy(at.clone(), yaw, seed, { name: 'POLICE FORCE AGENT' });
    armWithAK(e, seed % 3 === 0);
    this.scene.add(e.root);
    for (const p of e.parts) this.level.shootables.push(p);
    this.people.push(e);
    return e;
  }

  /** Everyone at their desks, the same as this morning: nobody out here has heard a thing. */
  private buildStaff(): void {
    let seed = 300;
    const seats = this.level.seats.filter((s) => s.kind === 'desk');
    seats.forEach((s, i) => {
      const e = this.civilian(s.pos, s.yaw, seed++);
      e.setSitting(true, true);
      e.wear(PrologueScene.wornHeadset());
      this.staff.push({ e, seat: s, job: i % 3 === 1 ? 'call' : 'type', phase: Math.random() * 10, clatter: Math.random() * 2, mode: 'work', delay: 0.2 + Math.random() * 1.2, sat: true });
    });
    // Kavya: the desk nearest the aisle as he comes in, the first to see him
    const near = this.staff.reduce((a, b) => (a.e.position.distanceTo(V(19, 0, -2.4)) < b.e.position.distanceTo(V(19, 0, -2.4)) ? a : b));
    near.job = 'talk';
    this.kavya = near;
    // The team lead, up and about in the aisle with his tablet
    const lead = this.civilian(V(25.5, 0, 0.9), Math.PI / 2, 71, 'TEAM LEAD');
    lead.restyleCrew({ cap: false, shirt: 0xe8e6df, glasses: true });
    this.lead = { e: lead, job: 'lead', phase: 0, clatter: 99, mode: 'work', delay: 0, sat: false };
    this.staff.push(this.lead);
    // Two at the cooler, mid-chat
    const c = this.level.cooler;
    for (const [dx, dz, yaw, s] of [[-0.55, 1.0, -Math.PI / 2 + 0.6, 52], [0.6, 1.05, Math.PI / 2 - 0.6, 57]] as [number, number, number, number][]) {
      const e = this.civilian(V(c.x + dx, 0, c.z + dz), yaw, s);
      this.staff.push({ e, job: 'call', phase: s, clatter: 99, mode: 'work', delay: 0.5, sat: false });
    }
  }

  private say(key: string, lines: DialogueLine[], auto = 2.3, then?: () => void): void {
    if (this.talked.has(key)) return;
    this.talked.add(key);
    this.queue.push({ lines, auto, then });
    this.nextLines();
  }

  private nextLines(): void {
    if (this.dialogue.isActive) return;
    const q = this.queue.shift();
    if (!q) return;
    this.dialogue.play(q.lines, () => {
      q.then?.();
      setTimeout(() => this.nextLines(), 0);
    }, q.auto);
  }

  /** What he walks into, and what he tells them. */
  private updateFloorTalk(): void {
    const x = this.player.position.x;
    if (x > 16.4)
      this.say('ravi', [
        { speaker: 'TEAM LEAD', text: 'Ravi? Why have you got a gun?', pitch: 0.85 },
        { speaker: 'RAVI', text: 'They shot Priya. Run — not the lobby.', pitch: 1 }
      ], 1.1, () => this.warn());
    // Everyone near enough looks up once he's talking; the ones he's passing look at the gun
    if (this.talked.has('ravi') && !this.warned) {
      for (const s of this.staff) if (s.mode === 'work' && s.e.position.distanceTo(this.player.position) < 12) s.mode = 'look';
    }
    // If he's walked on before they've heard the end of it, they hear it anyway
    if (!this.warned && x > 40) this.warn();
  }

  /** The penny drops: a boom from the front of the building, the lights go, and they scatter. */
  private warn(): void {
    if (this.warned) return;
    this.warned = true;
    this.boomAt = this.t;
    const { audio } = this.ctx;
    audio.explosion(45);
    audio.enemyScream(0.4);
    CameraFX.kick('pistol');
    this.room?.set(0.25);
    const floor = new FloorPlanner(
      this.colliders.map((c) => c.box).filter((b) => b.min.y < 1 && b.max.y > 0.25 && b.max.x > 14 && b.min.x < 44),
      { x0: 14.3, x1: 43.7, z0: -9.7, z1: 9.7 },
      0
    );
    // (dealt out, not rolled for: some of each, and never the same way round twice)
    const deal: NonNullable<Staffer['react']>[] = [];
    while (deal.length < this.staff.length) {
      const hand: typeof deal = ['up', 'up', 'half', 'stay', 'under', 'up', 'bolt', 'stay', 'up'];
      while (hand.length) deal.push(hand.splice(Math.floor(Math.random() * hand.length), 1)[0]);
    }
    for (const s of this.staff) {
      s.e.setScared();
      // (the bang goes through all of them, but not all of them jump)
      this.later(Math.random() * 0.35, () => s.e.flinch(0.35 + Math.random() * 0.55));
      if (s.mode === 'gone') continue;
      s.e.setHeadLook(null);
      // The lead takes Kavya out the side door Ravi came in by, to find another way out; the rest
      // don't know what to do with it yet: up out of their chairs, talking it over
      const back = s === this.lead || s === this.kavya;
      if (back) {
        s.mode = 'flee';
        s.route = [V(Math.max(15.6, s.e.position.x), 0, 0.3), V(14.9, 0, -0.1), V(12.6, 0, -0.1), V(9.5, 0, -0.4)];
        s.leg = 0;
        s.delay = s === this.lead ? 0.6 : 0.3 + Math.random() * 1.3;
      } else {
        s.mode = 'worry';
        s.worryT = 0;
        s.spoke = 0;
        s.react = s.sat ? deal.pop() : 'up';
        s.delay = 0.1 + Math.random() * Math.random() * 1.6;
        // Some are out of the chair at once; most take a while, and one or two a good while
        s.lookFor = s.react === 'under' ? 0.3 + Math.random() * 1.4 : 0.7 + Math.random() * Math.random() * 7.5;
        s.riseIn = 0.75 + Math.random() * 0.9;
        s.up = s.sat ? 0 : 1;
        if (s.react === 'bolt') s.route = [...floor.route(s.e.position.clone().add(V(Math.sin(s.e.yaw), 0, Math.cos(s.e.yaw)).multiplyScalar(0.5)), V(16.2, 0, 0.2)), V(14.9, 0, -0.1), V(12.6, 0, -0.1), V(9.5, 0, -0.4)];
      }
    }
    // Pair them up with whoever's nearest, so they've somebody to turn to
    const left = this.staff.filter((s) => s.mode === 'worry');
    let key = 0;
    while (left.length) {
      const a = left.shift()!;
      let best = -1;
      let bd = 3.6;
      left.forEach((b, i) => {
        const d = a.e.position.distanceTo(b.e.position);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (best >= 0) {
        const b = left.splice(best, 1)[0];
        a.partner = b;
        b.partner = a;
        b.pairKey = key;
        a.first = true;
      } else {
        // Nobody near: the nearest of anybody's
        const others = this.staff.filter((s) => s !== a && s.mode === 'worry');
        a.partner = others.reduce<Staffer | undefined>((m, s) => (!m || s.e.position.distanceTo(a.e.position) < m.e.position.distanceTo(a.e.position) ? s : m), undefined);
      }
      a.pairKey = key++;
      a.first = true;
    }
    this.later(1.2, () => this.say('lead', [{ speaker: 'TEAM LEAD', text: "Okay. Okay — nobody panic. Kavya, with me. We'll find another way out.", pitch: 0.85 }], 2.4));
  }

  private timers: { at: number; fn: () => void }[] = [];
  private later(s: number, fn: () => void): void {
    this.timers.push({ at: this.t + s, fn });
  }

  private updateStaff(dt: number): void {
    const eye = this.player.eyePosition();
    const t = this.t;
    for (const s of this.staff) {
      const e = s.e;
      if (s.mode === 'gone') continue;
      const d = e.position.distanceTo(this.player.position);
      if (s.mode === 'work' || s.mode === 'look') {
        const look = s.mode === 'look' || d < 3.2;
        e.setHeadLook(look ? eye : null);
        if (s.job === 'talk' || s.job === 'lead') {
          // Up out of the chair (Kavya) or over (the lead) to him
          if (this.talked.has('ravi')) {
            if (s.job === 'talk' && s.sat) {
              s.sat = false;
              e.setSitting(false);
              e.setConcerned();
            }
            if (s.job === 'lead') {
              e.setConcerned();
              const to = this.player.position.clone().sub(e.position).setY(0);
              if (to.length() > 2.4) {
                e.position.addScaledVector(to.normalize(), 1.3 * dt);
                e.setWalk(0.6);
              } else e.setWalk(0);
              e.faceToward(this.player.position, dt, 5);
            }
            // Hands out, palms up: what's going on
            e.pose = { handR: V(0.28, 1.05, -0.3), handL: V(-0.28, 1.05, -0.3), curl: 0.1, palmR: V(0, 1, 0), thumbR: V(1, 0, 0), palmL: V(0, 1, 0), thumbL: V(-1, 0, 0) };
          } else if (s.job === 'lead') {
            e.pose = { handR: V(0.1, 1.15, -0.3), handL: V(-0.08, 1.12, -0.3), curl: 0.6, head: d < 6 ? undefined : new THREE.Euler(-0.3, 0, 0) };
          }
          continue;
        }
        if (s.mode === 'look') {
          // Hands off the keyboard, turned in the chair toward him
          e.pose = { handR: V(0.17, 0.8, -0.42), handL: V(-0.17, 0.8, -0.42), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.4 };
          if (!s.sat) e.faceToward(this.player.position, dt, 2);
          continue;
        }
        const ph = s.phase;
        if (s.job === 'type') {
          e.pose = typingPose(t, ph, 'desk');
          s.clatter -= dt;
          if (s.clatter <= 0) {
            s.clatter = 0.6 + Math.random() * 2.2;
            if (d < 4) this.ctx.audio.keyClatter(d);
          }
        } else {
          const g = Math.sin(t * 1.3 + ph);
          e.pose = { handR: V(0.2 + 0.06 * Math.sin(t * 2.2 + ph), 1.08 + 0.05 * g, -0.36), handL: V(-0.14, 0.8, -0.46), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.15 };
        }
        continue;
      }
      s.delay -= dt;
      if (s.delay > 0) continue;
      if (s.mode === 'worry') {
        this.updateWorry(s, dt, d);
        continue;
      }
      // Running for it
      if (s.sat) {
        s.sat = false;
        e.setSitting(false);
        s.delay = 0.35;
        const c = s.seat?.chair;
        if (c) {
          // (shoved back out from under them)
          c.position.x += Math.sin(e.yaw) * 0.6;
          c.position.z += Math.cos(e.yaw) * 0.6;
          c.rotation.y += 0.9 * Math.sin(s.phase * 5);
          this.ctx.audio.chairScrape(d);
        }
        continue;
      }
      e.pose = null;
      const goal = s.route![s.leg!];
      const to = goal.clone().sub(e.position).setY(0);
      const step = 4.2 * dt;
      e.setRun(true);
      e.setWalk(1);
      if (to.length() <= step) {
        e.position.x = goal.x;
        e.position.z = goal.z;
        s.leg!++;
        if (s.leg! >= s.route!.length) {
          s.mode = 'gone';
          e.root.visible = false;
          e.position.y = -50;
        }
      } else e.position.addScaledVector(to.normalize(), step);
      e.faceToward(goal, dt, 10);
    }
    // The noise of them: it swells as it goes round the room, and falls away behind him down the corridor
    if (this.warned) {
      const on = this.staff.filter((s) => s.mode === 'worry' && (s.worryT ?? 0) > s.lookFor!).length;
      this.worry?.set(Math.min(1, 0.25 + on / 12) * (1 - THREE.MathUtils.smoothstep(this.player.position.x, 41, 56) * 0.94) * (this.blastT >= 0 ? 0 : 1));
    }
    // The office door swings for whoever's going through it, and shuts behind him to start with
    const want = this.staff.some((s) => s.mode === 'flee' && s.delay <= 0 && s.e.position.x < 17) ? 1 : 0;
    const k = this.t < 0.5 ? 1 : want;
    this.officeDoorOpen += (k - this.officeDoorOpen) * Math.min(1, dt * (k ? 4 : 2.5));
    if (this.officeDoor) this.officeDoor.rotation.y = -1.45 * this.officeDoorOpen;
  }

  /**
   * Somebody who's just been told: a look round, the way the bang came from,
   * at each other; up out of the chair (it rolls back); then turned to whoever's
   * nearest, talking it over low, hands going, one talking while the other
   * nods, both glancing off toward the front now and then.
   */
  private updateWorry(s: Staffer, dt: number, d: number): void {
    const R = s.react!;
    const e = s.e;
    const w = (s.worryT = (s.worryT ?? 0) + dt);
    const ph = s.phase;
    const p = s.partner;
    const pHead = p ? p.e.position.clone().setY(1.55) : null;
    const front = V(70, 1.6, 0);
    const look = s.lookFor!;
    if (w < look) {
      // Still sat, hands up off the desk, looking round: the way it came from, the people either side
      const k = Math.floor(w / (0.55 + (ph % 1) * 0.7) + ph) % 3;
      const fwd = V(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
      const side = V(-fwd.z, 0, fwd.x).multiplyScalar(Math.sin(ph) > 0 ? 1 : -1);
      const at = k === 0 ? front : k === 1 && pHead ? pHead : e.position.clone().addScaledVector(side, 3).setY(1.4);
      e.setHeadLook(at);
      const how = Math.floor(ph * 3) % 4;
      e.pose = !s.sat
        ? { handR: V(0.2, 0.98, -0.18), handL: V(-0.2, 0.98, -0.18), curl: 0.3 }
        : how === 0
          ? { handR: V(0.2, 0.95, -0.3), handL: V(-0.2, 0.95, -0.3), curl: 0.35 }
          : how === 1 // the headset pulled off one ear, to hear
            ? { handR: V(0.14, 1.2, -0.02), palmR: V(-1, 0, 0), thumbR: V(0, 0.3, -1), handL: V(-0.18, 0.8, -0.42), curl: 0.45 }
            : how === 2 // gone still, both hands flat on the desk
              ? { handR: V(0.17, 0.795, -0.42), handL: V(-0.17, 0.795, -0.42), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.2, shift: V(0, 0.01, 0.03) }
              : { handR: V(0.05, 1.13, -0.13), palmR: V(-0.2, 0.2, 1), thumbR: V(-0.5, 1, 0), handL: V(-0.16, 0.8, -0.4), curl: 0.4 }; // a hand to the mouth
      return;
    }
    if (R === 'bolt' && w > look + 0.2) {
      // It's sunk in: up and off
      s.mode = 'flee';
      s.leg = 0;
      s.delay = 0;
      e.speaking = false;
      e.setHeadLook(null);
      return;
    }
    // Up, each at their own speed, or part way and down again, or not at all: the chair rolls back as they come up out of it
    const v = w - look;
    const half = 0.42 * THREE.MathUtils.smoothstep(v, 0, s.riseIn!) * (1 - THREE.MathUtils.smoothstep(v, s.riseIn! + 1.6 + (ph % 1) * 2, s.riseIn! * 2 + 1.9 + (ph % 1) * 2));
    const want = R === 'stay' ? 0 : R === 'half' ? half : THREE.MathUtils.smoothstep(v, 0, s.riseIn!);
    if (s.seat && (s.sat || s.up! < 1)) {
      s.up = want;
      s.sat = want < 0.999;
      e.setSitAmount(1 - want);
      const c = s.seat.chair;
      if (c && R !== 'stay') {
        s.chairAt ??= c.position.clone();
        s.chairYaw ??= c.rotation.y;
        s.chairTurn ??= (Math.random() - 0.5) * 1.1;
        const back = R === 'half' ? want * 0.5 : want * (0.45 + (ph % 1) * 0.3);
        c.position.set(s.chairAt.x + Math.sin(s.seat.yaw) * back, s.chairAt.y, s.chairAt.z + Math.cos(s.seat.yaw) * back);
        c.rotation.y = s.chairYaw + s.chairTurn * want;
        if (want > 0.12 && !s.scraped) {
          s.scraped = true;
          this.ctx.audio.chairScrape(d);
        }
      }
      if (s.sat && R !== 'stay' && R !== 'half') {
        // Pushing up off the desk
        e.setHeadLook(Math.sin(ph) > 0 && pHead ? pHead : front);
        e.pose = { handR: V(0.24, 0.8, -0.38), handL: V(-0.24, 0.8, -0.38), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.2, lean: -0.3 * Math.sin(want * Math.PI) };
        return;
      }
    }
    if (R === 'half' && want > 0.04) {
      // Neither up nor down, looking over the top of the screens for whatever it was
      e.setHeadLook(front);
      e.pose = { handR: V(0.26, 0.8, -0.4), handL: V(-0.26, 0.8, -0.4), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.2 };
      return;
    }
    if (R === 'under') {
      // Down behind the desk with their hands over their head
      const k = THREE.MathUtils.smoothstep(v, s.riseIn!, s.riseIn! + 0.55);
      e.setHeadLook(null);
      e.setKneeling(k > 0);
      e.pose = null;
      return;
    }
    if (s.sat) {
      // Still in the chair: swung round in it toward whoever they're talking to, as far as it goes
      const yaw0 = s.seat!.yaw;
      let turn = p ? Math.atan2(-(p.e.position.x - e.position.x), -(p.e.position.z - e.position.z)) - yaw0 : 0;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      const to = yaw0 + THREE.MathUtils.clamp(turn, -0.8, 0.8);
      e.yaw += (to - e.yaw) * Math.min(1, dt * 1.6);
      e.root.rotation.y = e.yaw;
      if (s.seat!.chair) s.seat!.chair.rotation.y += (to - s.seat!.chair.rotation.y) * Math.min(1, dt * 1.6);
    } else if (pHead) e.faceToward(p!.e.position, dt, 1.4 + (ph % 1) * 1.4);
    // Taking turns: one of each pair talks while the other listens
    const long = 2 + ((s.pairKey ?? 0) * 0.77) % 2.1;
    const turn = Math.floor((w + (s.pairKey ?? 0) * 1.7) / long);
    const talking = !p || p.partner !== s || (turn + (s.first ? 0 : 1)) % 2 === 0;
    e.speaking = talking;
    const glance = Math.sin(w * 0.7 + ph * 2) > 0.85;
    e.setHeadLook(glance ? front : pHead);
    const g = Math.sin(w * 3.1 + ph);
    const g2 = Math.sin(w * 2.3 + ph * 1.3);
    if (talking) {
      // Hands going: palms up, what do we do; one to the chest
      e.pose = s.sat
        ? { handR: V(0.2 + 0.05 * g, 1.0 + 0.06 * g2, -0.32), handL: V(-0.16, 0.8, -0.4), curl: 0.2 }
        : (Math.floor(w / long + ph) % 2 === 0)
        ? { handR: V(0.24 + 0.05 * g, 1.08 + 0.06 * g2, -0.3), handL: V(-0.24 - 0.04 * g2, 1.04 + 0.05 * g, -0.28), curl: 0.15, palmR: V(0, 1, 0), thumbR: V(1, 0, 0), palmL: V(0, 1, 0), thumbL: V(-1, 0, 0) }
        : { handR: V(0.22 + 0.06 * g, 1.12 + 0.05 * g2, -0.32), handL: V(-0.05, 1.28, -0.14), curl: 0.25 };
    } else {
      // Listening: arms folded or a hand to the mouth, nodding
      const nod = Math.sin(w * 4.2 + ph) * 0.08;
      e.pose = s.sat
        ? { handR: V(0.05, 1.13, -0.13), palmR: V(-0.2, 0.2, 1), thumbR: V(-0.5, 1, 0), handL: V(-0.16, 0.8, -0.4), curl: 0.4, head: new THREE.Euler(nod * 0.6, 0, 0) }
        : (Math.floor(ph * 7) % 2 === 0)
        ? { handR: V(0.07, 1.12, -0.2), handL: V(-0.07, 1.1, -0.2), curl: 0.5, head: new THREE.Euler(nod, 0, 0) }
        : { handR: V(0.04, 1.42, -0.12), handL: V(-0.08, 1.12, -0.2), curl: 0.45, head: new THREE.Euler(nod * 0.6, 0, 0) };
    }
  }

  // ---------------------------------------------------------------- the lobby

  /** The lobby, theirs now: men with rifles all over it, reception on its knees, the guard where he fell. */
  private buildLobby(): void {
    const posts: [number, number, number][] = [
      [77.4, 0.9, Math.PI / 2 + 0.3], [78.6, -2.4, Math.PI / 2 - 0.4], [81.8, 2.9, -Math.PI / 2 - 0.5], [83.5, -4.6, 0.2],
      [86.0, -3.2, 0], [88.4, -4.8, -0.3], [89.6, 1.6, -Math.PI / 2], [92.4, -2.8, Math.PI / 2], [87.8, 6.1, Math.PI],
      [80.6, 6.4, Math.PI - 0.6], [94.4, 2.2, -Math.PI / 2], [84.2, 0.4, Math.PI / 2]
    ];
    posts.forEach(([x, z, yaw], i) => {
      const e = this.agent(V(x, 0, z), yaw, 500 + i);
      if (i !== 3 && i !== 4 && i !== 5) e.setAiming(i % 2 === 0);
      this.agents.push(e);
    });
    this.spotter = this.agents[0];
    // Maheer and the two from reception, on their knees in front of the desk
    const knees: [number, number][] = [[85.0, -6.6], [86.4, -6.8], [87.8, -6.5]];
    knees.forEach(([x, z], i) => {
      const e = this.civilian(V(x, 0, z), Math.PI, 330 + i, i === 1 ? 'MAHEER' : 'RECEPTION');
      if (i === 1) {
        e.restyleCrew({ cap: false, shirt: 0x1f1f24, glasses: false });
        e.setHair('Buzz');
        e.wear(flatTopMullet());
      }
      e.setKneeling(true);
      e.setHandsUp(true);
      e.setScared();
      this.hostages.push(e);
    });
    // The guard, and one of the visitors, where it happened
    for (const [x, z, yaw, seed, name] of [[76.6, -2.6, 0.6, 41, 'SECURITY'], [90.6, 7.4, 2.2, 345, 'VISITOR']] as [number, number, number, number, string][]) {
      const e = this.civilian(V(x, 0, z), yaw, seed, name);
      if (name === 'SECURITY') e.restyleCrew({ cap: true, shirt: 0x1d2330, glasses: false });
      const fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw));
      e.die(e.position.clone().add(V(0, 1.25, 0)), fwd.clone().negate().setY(-0.2).normalize(), this.world, 'torso', 1.1);
    }
    for (let i = 0; i < 120; i++) {
      this.world.step(1 / 60);
      for (const e of this.people) if (!e.alive) e.update(1 / 60);
    }
    for (const e of this.people) if (!e.alive) this.poolCorpse(e, true);
    // Papers kicked across the stone, a sofa shoved, the planter over
    for (const [x, z] of [[80, -3], [84.5, 2.5], [90.5, -5.4], [78.6, 4.2], [92.8, 3.6]]) this.addProp(scatteredPaper(7, 1.2), x, 0.004, z, Math.random() * 6);
  }

  private addProp(o: THREE.Object3D, x: number, y: number, z: number, ry = 0): void {
    o.position.set(x, y, z);
    o.rotation.y = ry;
    this.scene.add(o);
  }

  /** Out on the street: the armour, nose-in to the building, the trucks they came in, the smoke. */
  private buildStreet(): void {
    this.tank = battleTank('214');
    this.tank.root.position.set(105.6, 0, -1.2);
    this.tank.root.rotation.y = 0.04;
    this.tank.turret.rotation.y = 0.6;
    this.scene.add(this.tank.root);
    this.tank2 = battleTank('231');
    this.tank2.root.position.set(113.5, -0.12, 5.4);
    this.tank2.root.rotation.y = -0.3;
    this.tank2.turret.rotation.y = 0.25;
    this.tank2.gun.rotation.z = 0.06;
    this.scene.add(this.tank2.root);
    for (const [x, z, ry] of [[104.6, 9.6, Math.PI / 2 + 0.15], [114.4, -5.6, -Math.PI / 2 + 0.2], [121.5, 2.8, Math.PI / 2], [104.5, -9.5, Math.PI / 2 - 0.2]] as [number, number, number][]) {
      const t = troopTruck();
      t.root.position.set(x, x > 110 ? -0.12 : 0, z);
      t.root.rotation.y = ry;
      this.scene.add(t.root);
      this.trucks.push(t);
    }
    // Men on the pavement by the glass, more by the trucks
    for (const [x, z, yaw] of [[97.8, -3.6, Math.PI / 2], [99.2, 3.4, Math.PI / 2 + 0.3], [102.5, 7.4, 2.2], [101.4, -6.4, 1.0], [108.5, 2.2, 1.6], [99.6, 1.2, 1.7]] as [number, number, number][]) {
      const e = this.agent(V(x, 0, z), yaw, 520 + Math.round(x * 10));
      e.setAiming(true);
      this.agents.push(e);
    }
    // Daylight off the street onto the armour's faces (the sun's behind it, over the road)
    const fill = new THREE.PointLight(0xdfe6ee, 26, 22, 1.2);
    fill.position.set(99.5, 5, 0.5);
    this.scene.add(fill);
    // Scorch on the pavement where something's already gone off, and the building opposite burning
    const scorch = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshBasicMaterial({ map: scorchTexture(), transparent: true, depthWrite: false }));
    scorch.rotation.x = -Math.PI / 2;
    scorch.position.set(101.5, 0.01, 4.5);
    this.scene.add(scorch);
    for (const [x, y, z] of [[127.6, 6.5, -6], [127.6, 9.5, 12], [110, 0.3, -4.5]]) {
      const l = new THREE.PointLight(0xff8a3a, 4, 14, 1.6);
      l.position.set(x - 1, y, z);
      this.scene.add(l);
      this.rubbleFires.push({ at: V(x, y, z), light: l });
    }
  }

  // ---------------------------------------------------------------- update

  /** Skippable: from being seen under the shutter to coming round on the floor. */
  get cutscene(): boolean {
    const s = this.stage;
    return s === 'spotted' || s === 'missile' || s === 'flight' || s === 'lying' || s === 'down';
  }

  update(dt: number, _time: number): void {
    const { input } = this.ctx;
    this.realDt = this.slow.update(dt);
    this.t += dt;
    this.stageT += this.realDt;
    for (const tm of this.timers.splice(0)) {
      if (this.t >= tm.at) tm.fn();
      else this.timers.push(tm);
    }

    if (this.stage !== 'leaving' && this.fade > 0) {
      this.fade = Math.max(0, this.fade - this.realDt * 1.2);
      this.fadeEl.style.opacity = String(this.fade);
    }
    if (!input.pointerLocked && input.mouseHeld && this.stage !== 'leaving') input.requestPointerLock();

    this.dialogue.update(this.realDt);
    this.updateStage(dt);
    this.updateStaff(dt);
    this.updateLobby(dt);

    // Movement and the gun
    const free = this.stage === 'floor' || this.stage === 'corridor' || this.stage === 'free' || this.stage === 'climb';
    const busy = this.drink.engaged || !free;
    this.player.cinematic = !free;
    const aiming = free && input.rightHeld && input.pointerLocked && !this.weapon.reloading && !busy;
    this.player.aiming = aiming;
    this.player.update(dt, this.colliders);
    this.applyBody();
    this.doorKick.update(this.realDt);
    this.doorKick.applyCamera(this.player);
    const stowed = this.stage === 'lift' || this.stage === 'spotted' || this.stage === 'missile' || this.stage === 'flight' || this.stage === 'lying' || this.stage === 'down' || this.stage === 'drinkQte' || this.stage === 'drinking' || (this.stage === 'rising' && this.stageT < 0.5) || this.stage === 'barge';
    this.weapon.stow = stowed ? Math.min(1, this.weapon.stow + this.realDt * 6) : Math.max(0, this.weapon.stow - this.realDt * 4);
    this.weapon.update(dt, this.player, this.player.lastMouseDX, this.player.lastMouseDY, aiming);
    this.drink.update(this.realDt, this.player);
    this.updateHands();
    this.updateBarHands();
    const targetFov = this.stage === 'spotted' || this.stage === 'missile' ? 66 : 74 - 22 * this.weapon.aimBlend;
    const fov = this.player.camera.fov + (targetFov - this.player.camera.fov) * Math.min(1, this.realDt * 5);
    if (Math.abs(this.player.camera.fov - fov) > 0.01) {
      this.player.camera.fov = fov;
      this.player.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.weapon.aimBlend > 0.5);

    // The gun: only once he's back on his feet (before that, there's nobody here to shoot)
    this.fireCooldown -= dt;
    const canFire = (this.stage === 'free' || this.stage === 'climb') && this.fireCooldown <= 0 && input.pointerLocked && !this.player.sprinting && !this.weapon.reloading && !busy;
    if (input.consumeClick() && canFire) {
      if (this.ammo > 0) {
        this.fireCooldown = FIRE_COOLDOWN;
        this.ammo--;
        this.playerShoot();
      } else {
        this.ctx.audio.dryFire();
        this.weapon.startReload();
      }
    }
    if (input.wasPressed('KeyR') && this.ammo < MAG_SIZE && !busy && free) this.weapon.startReload();
    this.hud.setAmmo(this.ammo, MAG_SIZE, this.weapon.reloading);
    this.hud.setHealth(this.player.health, 0);

    this.updateZones();
    for (const e of this.people) {
      if (this.lobbyZone.hidden && this.lobbyMen.has(e)) continue;
      e.update(dt);
      if (!e.alive) this.poolCorpse(e, false);
    }
    farOff(this.people, this.player.camera);
    this.updateWorld(dt);
    this.stepWorld(dt);
    input.endFrame();
  }

  /**
   * The lobby, the street and everybody in them are behind a steel shutter
   * till he gets his hands under it, and behind forty tons of ceiling after;
   * the office, behind its door. (Not before the first frame's been drawn:
   * that's the one that gets every shader ready.)
   */
  private updateZones(): void {
    const sealed = this.stage === 'floor' || this.stage === 'corridor' || this.collapsing > 6;
    this.lobbyZone.hide(this.t > 0.4 && sealed);
    this.officeZone.hide(this.t > 0.4 && this.officeDoorOpen < 0.004);
  }

  private updateStage(dt: number): void {
    const { input } = this.ctx;
    const p = this.player;
    switch (this.stage) {
      case 'floor':
        this.updateFloorTalk();
        if (p.position.x > 44.6) {
          this.setStage('corridor');
          this.room?.set(0.12);
        }
        break;
      case 'corridor': {
        // Boots on the far side of the shutter as he comes up to it, the engines louder
        this.rumble?.set(THREE.MathUtils.clamp((p.position.x - 44) / 22, 0.05, 0.5));
        const near = p.position.x > 58.9 && Math.abs(p.position.z) < 1.3;
        if (near && !this.prompt.showing) this.prompt.show(keyName(Controls.key('interact')), 'LIFT THE SHUTTER');
        else if (!near && this.prompt.showing) this.prompt.hide();
        if (near && input.wasPressed('KeyE')) this.beginLift();
        break;
      }
      case 'lift':
        this.updateLift();
        break;
      case 'spotted':
        this.updateSpotted();
        break;
      case 'missile':
        this.updateMissile(dt);
        break;
      case 'flight':
        this.updateFlight();
        break;
      case 'lying':
        this.updateLying();
        break;
      case 'down':
        this.updateDown();
        break;
      case 'drinkQte':
        this.heartbeat();
        if (input.wasPressed('KeyG')) this.pickUp();
        break;
      case 'drinking':
        // Eyes up a little off the floor to the can as he goes out after it
        if (this.reach >= 0) p.pitch += (-0.66 - p.pitch) * Math.min(1, this.realDt * 4);
        this.updatePickUp();
        break;
      case 'rising':
        p.pitch += (-0.08 - p.pitch) * Math.min(1, this.realDt * 3.5);
        if (this.stageT >= 0.9) {
          this.hands.visible = false;
          this.setStage('free');
          this.setObjective('THE STAIRS — KICK THE FIRE DOOR DOWN');
        }
        break;
      case 'free':
        this.updateDoorPrompt();
        break;
      case 'barge':
        this.updateBarge();
        break;
      case 'climb':
      case 'leaving':
        this.updateClimb();
        break;
    }
    this.updateCollapse(dt);
    this.updateHeldShutter();
    this.updateShutter(dt);
    this.updateDoor(dt);
  }

  private easeLook(at: THREE.Vector3, rate: number): void {
    const eye = this.player.eyePosition();
    const d = at.clone().sub(eye);
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    let dy = yaw - this.player.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const k = Math.min(1, this.realDt * rate);
    this.player.yaw += dy * k;
    this.player.pitch += (pitch - this.player.pitch) * k;
  }

  private heartbeat(): void {
    this.heartT -= this.realDt;
    if (this.heartT <= 0) {
      this.heartT = 1.0;
      this.ctx.audio.heartbeat();
    }
  }

  // ------------------------------------------------------------- the lobby, live

  private updateLobby(dt: number): void {
    const { audio } = this.ctx;
    const eye = this.player.eyePosition();
    const spotted = this.stage !== 'floor' && this.stage !== 'corridor' && (this.stage !== 'lift' || this.lifted > 1.2);
    for (const [i, e] of this.agents.entries()) {
      if (!e.alive) continue;
      if (spotted && this.blastT < 0 && e.position.x < 97) {
        // Everyone in the lobby round on the corridor
        e.setAiming(true);
        e.faceToward(this.player.position, dt, 3 + (i % 3));
      } else if (!spotted) {
        // Before: covering the hostages, the doors, the street; one of them pacing
        if (i === 6) {
          const k = Math.sin(this.t * 0.35);
          e.position.z = 1.6 + k * 2.2;
          e.setWalk(0.5);
          e.faceToward(V(e.position.x, 0, e.position.z + Math.sign(Math.cos(this.t * 0.35)) * 3), dt, 3);
        }
      }
    }
    // The spotter: hand up to his ear, then pointing at Ravi
    const s = this.spotter;
    if (s.alive && this.stage === 'spotted') {
      s.pose = this.stageT < 0.5 ? { handL: V(-0.12, 1.62, -0.05), curl: 0.6 } : { handL: V(-0.15, 1.45, -0.62), curl: 0.1 };
    } else if (s.alive && this.stage === 'corridor') s.pose = this.t % 9 < 2.5 ? { handL: V(-0.12, 1.62, -0.05), curl: 0.6 } : null;
    else if (s.alive) s.pose = null;
    for (const h of this.hostages) if (h.alive && Math.random() < dt * 0.4) h.flinch(0.5);
    // A shot into the ceiling in there, now and then
    if (this.stage === 'corridor' || this.stage === 'floor') {
      this.ambientT -= dt;
      if (this.ambientT <= 0) {
        this.ambientT = 8 + Math.random() * 9;
        const d = Math.max(4, 80 - this.player.position.x);
        audio.enemyGunshot(d + 8);
      }
    }
    if (this.lobbyZone.hidden) return;
    // Engines idling: the exhausts, the beacons
    if (Math.random() < dt * 4) this.particles.exhaust(this.tank.root.localToWorld(V(3.9, 1.3, 1.2)), V(0.6, 0.6, 0.3));
    if (Math.random() < dt * 3) this.particles.exhaust(this.tank2.root.localToWorld(V(3.9, 1.3, -1.2)), V(0.6, 0.6, -0.3));
    for (const [i, tr] of this.trucks.entries()) tr.beacon.color.setHex((this.t * 1.7 + i * 0.3) % 1 < 0.3 ? 0xff2a14 : 0x3a0a08);
    // The tank's recoil comes back
    this.recoil = Math.max(0, this.recoil - dt * 1.6);
    this.tank.barrel.position.x = this.recoil * 0.9;
    this.tank.root.rotation.z = -this.recoil * 0.05;
  }

  /** One of them by the gates turns, sees him, and calls it in. */
  private beginSpotted(): void {
    this.setStage('spotted');
    // (no music under the tank, the round or the ceiling: it's back when he's got the can in front of him)
    InvasionSong.quiet(this.ctx.audio, 1.4);
    this.setObjective('');
    const { audio } = this.ctx;
    this.slow.target = 0.55;
    this.slow.rate = 3;
    this.later(0.1, () => this.dialogue.play([{ speaker: 'AGENT', text: 'CORRIDOR! THERE — HE’S IN THE CORRIDOR!', pitch: 0.8 }], () => {}, 1.2));
    this.rumble?.set(0.9);
  }

  private updateSpotted(): void {
    const t = this.stageT;
    const { audio } = this.ctx;
    // His eyes go past them to the street: the turret swinging round onto him
    const tankAt = this.tank.root.position.clone().add(V(-1, 2.3, 0));
    const lobby = V(84, 1.5, 0.2);
    this.easeLook(t < 1.0 ? lobby : tankAt, t < 1.0 ? 3 : 2.2);
    // A burst or two his way while it turns: wide, into the walls
    if (t > 0.5 && t < 2.2 && Math.random() < this.realDt * 5) {
      const e = this.agents[1 + Math.floor(Math.random() * 4)];
      if (e.alive) {
        e.flashMuzzle();
        e.root.updateMatrixWorld(true);
        const m = e.muzzleWorld();
        const aim = this.player.eyePosition().add(V(0, 0.4 + Math.random(), (Math.random() < 0.5 ? -1 : 1) * (1.1 + Math.random() * 0.4)));
        const end = this.castBullet(m, aim.sub(m).normalize(), e);
        this.particles.tracer(m, end, 0xffe0b0);
        audio.enemyGunshot(m.distanceTo(this.player.position));
      }
    }
    // The turret comes round and the gun drops onto the corridor (the gun points down the turret's -X)
    this.tank.root.updateMatrixWorld(true);
    const muzzleWorld = this.tank.turret.localToWorld(V(-1.6, 0.45, 0));
    const aimYaw = Math.atan2(IMPACT.z - this.tank.root.position.z, -(IMPACT.x - this.tank.root.position.x)) - this.tank.root.rotation.y;
    const tr = this.tank.turret;
    tr.rotation.y += (aimYaw - tr.rotation.y) * Math.min(1, this.realDt * 1.6);
    const dist = Math.hypot(IMPACT.x - muzzleWorld.x, IMPACT.z - muzzleWorld.z);
    const elev = Math.atan2(IMPACT.y - muzzleWorld.y, dist);
    this.tank.gun.rotation.z += (-elev - this.tank.gun.rotation.z) * Math.min(1, this.realDt * 2);
    if (t > 0.9 && t < 1.0) audio.truckEngine(0.5);
    if (t > 2.4) this.fire();
  }

  /** The gun goes. */
  private fire(): void {
    const { audio } = this.ctx;
    this.setStage('missile');
    this.tank.root.updateMatrixWorld(true);
    const m = this.tank.muzzle.getWorldPosition(new THREE.Vector3());
    const dir = IMPACT.clone().sub(m).normalize();
    this.particles.explosion(m.clone().addScaledVector(dir, 0.6), 1.6);
    this.particles.muzzleFlash(m, dir);
    for (let i = 0; i < 6; i++) this.particles.smokeColumn(m.clone().add(V(Math.random() * 2, -0.5, (Math.random() - 0.5) * 3)), 1.4, 1);
    this.particles.dust(this.tank.root.position.clone().add(V(-2, 0.2, 0)), 5, 2);
    this.recoil = 1;
    audio.explosion(m.distanceTo(this.player.position) * 0.4);
    audio.rocketLaunch(m.distanceTo(this.player.position) * 0.5);
    CameraFX.kick('shotgun');
    // The round itself: a dart with fins and a burning tail
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.9, 10), new THREE.MeshStandardMaterial({ color: 0x3a3d33, roughness: 0.5, metalness: 0.6 }));
    body.rotation.z = Math.PI / 2;
    g.add(body);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.28, 10), new THREE.MeshStandardMaterial({ color: 0x8a6d2a, metalness: 0.7, roughness: 0.4 }));
    nose.rotation.z = Math.PI / 2;
    nose.position.x = -0.58;
    g.add(nose);
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.01, 0.12), body.material);
      fin.position.x = 0.38;
      fin.rotation.x = (i * Math.PI) / 2;
      fin.translateZ(0.09);
      g.add(fin);
    }
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffd08a }));
    tail.position.x = 0.5;
    tail.scale.set(2.2, 1, 1);
    g.add(tail);
    const light = this.fxLights[0];
    light.color.setHex(0xffb060);
    light.intensity = 14;
    light.distance = 12;
    light.decay = 1.6;
    g.position.copy(m);
    g.scale.setScalar(1.5);
    g.quaternion.setFromUnitVectors(V(-1, 0, 0), dir);
    this.scene.add(g);
    this.missile = g;
    this.missileFrom.copy(m);
    // The nose is 0.72 ahead of the origin, times the 1.5 scale: stop with its tip on the shutter's far face
    this.missileEnd.copy(IMPACT).addScaledVector(dir, -(0.72 * 1.5 + 0.1));
    this.missileLen = m.distanceTo(this.missileEnd);
    this.missileT = 0;
    // The world all but stops to watch it come
    this.slow.target = 0.16;
    this.slow.rate = 10;
    audio.timeSlow();
  }

  private updateMissile(dt: number): void {
    const g = this.missile;
    if (!g) return;
    const prev = g.position.clone();
    this.missileT += dt * 95;
    const k = Math.min(1, this.missileT / this.missileLen);
    g.position.lerpVectors(this.missileFrom, this.missileEnd, k);
    const dir = this.missileEnd.clone().sub(this.missileFrom).normalize();
    this.particles.rocketTrail(g.position.clone().addScaledVector(dir, -0.5), dir, 0.35);
    // Its light rides its tail (0.6 behind its middle, at its 1.5 scale)
    this.fxLights[0].position.copy(g.position).addScaledVector(dir, -0.9);
    this.easeLook(g.position, 6);
    // Through the glass front
    if (!this.paneHit && g.position.x < 96.2 && prev.x >= 96.2) {
      this.paneHit = true;
      const z = g.position.z;
      for (const pane of this.level.frontPanes) {
        if (Math.abs((pane.userData.z as number) - z) < 2.2) {
          pane.visible = false;
          this.particles.glassShards(V(96, 1 + Math.random() * 3, pane.userData.z as number), V(-1, 0.1, 0), 0);
          this.particles.glassShards(V(96, 2.5, pane.userData.z as number), V(-1, -0.2, 0.3), 0);
        }
      }
      this.ctx.audio.glassShatter(this.player.position.distanceTo(g.position) * 0.3);
      // The ones it passes over hit the deck
      for (const e of this.agents) if (e.alive && Math.abs(e.position.z - z) < 4 && e.position.x < 96) e.pose = { crouch: 0.9, lean: -0.5 };
    }
    // Through the security gates' glass on the way in
    if (g.position.x < 73.8 && prev.x >= 73.8) {
      for (const gt of [this.level.gates.a, this.level.gates.b]) for (const f of gt.flaps) f.visible = false;
      this.particles.glassShards(V(73.6, 1.0, 0.2), V(-1, 0.1, 0), 0);
      this.ctx.audio.glassShatter(12);
    }
    // He sees it coming down the corridor at him, and lets go
    if (this.letGo < 0 && g.position.x < 72.5) this.release();
    if (k >= 1) this.explode();
  }

  // ---------------------------------------------------------------- the shutter

  /** Hands on the bottom bar: down for it, and heave. */
  private beginLift(): void {
    this.prompt.hit();
    this.setStage('lift');
    this.setObjective('');
    this.player.aiming = false;
    this.lifted = 0;
    this.barHands.visible = true;
  }

  /** Crouch, hook the bar, heave it to the waist, then push it on up overhead. */
  private liftHeight(t: number): number {
    const s = (a: number, b: number): number => {
      const u = THREE.MathUtils.clamp((t - a) / (b - a), 0, 1);
      return u * u * (3 - 2 * u);
    };
    return 1.0 * s(0.62, 1.4) + 0.12 * s(1.4, 1.7) + (LIFT_TOP - 1.12) * s(1.75, 2.35);
  }

  /** How far down he is, 0..1: right down to the bar, then up with it. */
  private liftCrouch(t: number): number {
    if (t < 0.6) {
      const u = t / 0.6;
      return u * u * (3 - 2 * u);
    }
    const u = THREE.MathUtils.clamp((t - 0.62) / 0.85, 0, 1);
    return 1 - u * u * (3 - 2 * u);
  }

  private updateLift(): void {
    const p = this.player;
    const t = this.stageT;
    const { audio } = this.ctx;
    // Square on to it, where he can get both hands on the bar
    p.position.lerp(LIFT_AT, Math.min(1, this.realDt * 8));
    let dy = EAST - p.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    p.yaw += dy * Math.min(1, this.realDt * 8);
    const prevH = this.lifted;
    this.lifted = this.liftHeight(t);
    // Eyes on the bar going down to it; through the gap as it goes up
    // (while he heaves, his eyes on his hands on the bar, the bar a little below the middle of the picture)
    const eyeY = this.player.camera.getWorldPosition(new THREE.Vector3()).y;
    const onBar = Math.atan2(this.lifted + 0.05 - eyeY, SHUTTER_X - 0.2 - p.position.x) + 0.32;
    const look = t < 0.62 ? -0.72 * this.liftCrouch(t) - 0.08 : t < 1.75 ? Math.max(-0.75, Math.min(0.02, onBar)) : 0.02;
    p.pitch += (look - p.pitch) * Math.min(1, this.realDt * 6);
    // The noise of it
    if (prevH === 0 && this.lifted > 0) {
      audio.effortGrunt(1);
      audio.shutterRattle(0.8);
    }
    if (prevH < 1.12 && this.lifted >= 1.12 && t > 1.75) {
      audio.effortGrunt(1.2);
      audio.shutterRattle(0.6);
    }
    if (t > 1.62 && t - this.realDt <= 1.62) audio.scuff();
    // Light from the lobby under it, and what's out there
    if (t >= 2.5) this.beginSpotted();
  }

  /** The shutter where he's holding it (and, let go, dropping). */
  private updateHeldShutter(): void {
    const s = this.level.shutter;
    if (this.shutterFlying || this.blastT >= 0) return;
    if (this.letGo >= 0) {
      // Dropped: it comes down its channels faster and faster and hits the floor
      const u = this.stageT - this.letGo;
      const h = Math.max(0, LIFT_TOP - 0.5 * 7 * u * u);
      this.lifted = h;
      if (h === 0 && !this.slammed) {
        this.slammed = true;
        this.particles.dust(V(SHUTTER_X - 0.3, 0.05, 0), 1.2, 0.8);
        CameraFX.kick('pistol');
      }
    } else if (this.stage === 'spotted' || this.stage === 'missile') {
      // Held up overhead, trembling with it
      this.lifted = LIFT_TOP + Math.sin(this.t * 31) * 0.006;
    }
    s.position.y = this.lifted;
    // Up, it's not in his way; down, it is
    const box = this.level.shutterCollider.box;
    if (!box.isEmpty()) box.min.y = this.lifted;
  }

  /** Lets go: it drops, and he's a step back off it with his arms up over his face. */
  private release(): void {
    this.letGo = this.stageT;
    this.ctx.audio.shutterRattle(0.74, true);
  }

  /** Both hands on the bottom bar of the shutter, from the moment he goes down for it till he lets go. */
  private updateBarHands(): void {
    const h = this.barHands;
    const held = this.stage === 'lift' || ((this.stage === 'spotted' || this.stage === 'missile') && this.letGo < 0);
    const dropping = this.stage === 'missile' && this.letGo >= 0 && this.stageT - this.letGo < 0.2;
    if (!held && !dropping) {
      if (this.stage === 'flight') {
        this.updateFlailHands();
        return;
      }
      if (h.visible) h.visible = false;
      return;
    }
    if (!h.visible) h.visible = true;
    const barY = this.lifted + 0.04;
    const reach = this.stage === 'lift' ? THREE.MathUtils.clamp((this.stageT - 0.1) / 0.5, 0, 1) : 1;
    const k = reach * reach * (3 - 2 * reach);
    const off = dropping ? Math.min(1, (this.stageT - this.letGo) / 0.2) : 0;
    // Let go, his hands fall away from it, down out of the picture, and he flinches back
    const eye = this.player.eyePosition();
    // Low down: overhand on the D-handles, knuckles up, fingers round the grips.
    // Once it's past his chest the hands go under the bar and push, palms up.
    const up = THREE.MathUtils.clamp((barY - 1.15) / 0.5, 0, 1);
    const hy = this.lifted + 0.05;
    for (const side of ['l', 'r'] as const) {
      const s = side === 'r' ? 1 : -1;
      const z = 0.38 * s;
      const onHandle = V(SHUTTER_X - 0.115 - 0.085, hy + 0.035, z + 0.01 * s);
      const underBar = V(SHUTTER_X - 0.12, this.lifted - 0.03, 0.24 * s);
      const onBar = onHandle.lerp(underBar, up);
      // From where his hands hang, to the bar
      const from = this.barHands.shoulderAt(side).add(V(0.25, -0.55, 0));
      const wrist = from.lerp(onBar, k);
      const brace = eye.clone().add(V(0.3, -0.85, 0.2 * s));
      if (off > 0) wrist.lerp(brace, off * off * (3 - 2 * off));
      const along = V(1, -0.35, 0).lerp(V(1, 0.45, 0), up).lerp(V(0.5, -1, 0.1 * s), off).normalize();
      const palm = V(0.25, -1, 0).lerp(V(-0.3, 1, 0), up).lerp(V(-1, -0.3, 0), off).normalize();
      const grip = HAND_HOOK;
      h.hand(side, { wrist, along, palm, shape: mixShape(HAND_OPEN, grip, Math.min(1, k * 1.4) * (1 - off)), lean: (0.1 * up + 0.2 * (1 - up)) * (1 - off) });
    }
    h.update();
  }

  /**
   * Thrown down the corridor: the blast flings his arms up in front of him and
   * they go loose, swaying, open-handed, low in the frame so the fire and the
   * ceiling stay in view. Coming down, they go back and down out of the
   * picture to break the fall. Shoulders under and behind the eyes, each one
   * leaning only as far as keeps the arm from straightening, so the elbows
   * always bend and the sleeves run off the bottom of the frame.
   */
  private updateFlailHands(): void {
    const h = this.barHands;
    if (!h.visible) h.visible = true;
    const u = Math.min(1, this.stageT / 1.65);
    const cam = this.player.camera;
    cam.updateMatrixWorld(true);
    const q = cam.getWorldQuaternion(new THREE.Quaternion());
    const toWorld = (x: number, y: number, z: number): THREE.Vector3 => V(x, y, z).applyMatrix4(cam.matrixWorld);
    const dirWorld = (x: number, y: number, z: number): THREE.Vector3 => V(x, y, z).normalize().applyQuaternion(q);
    const ease = (x: number): number => x * x * (3 - 2 * x);
    // Up off his sides into the picture, then (from 80% of the way) away down out of it
    const up = ease(THREE.MathUtils.clamp(u / 0.16, 0, 1));
    const down = ease(THREE.MathUtils.clamp((u - 0.8) / 0.2, 0, 1));
    const t = this.stageT;
    for (const side of ['l', 'r'] as const) {
      const s = side === 'r' ? 1 : -1;
      const ph = s > 0 ? 0 : 1.9;
      // Loose: a slow sway of each, out of step with the other
      const sx = Math.sin(t * 4.2 + ph) * 0.045;
      const sy = Math.sin(t * 3.1 + ph * 1.4) * 0.04;
      const sz = Math.sin(t * 2.6 + ph * 0.7) * 0.03;
      const flail = V(s * (0.24 + sx), -0.2 + sy, -0.34 + sz);
      const hang = V(s * 0.3, -0.62, -0.12);
      const p = hang.clone().lerp(flail, up).lerp(V(s * 0.34, -0.66, 0.0), down);
      const wrist = toWorld(p.x, p.y, p.z);
      const sh = h.shoulderAt(side, 0);
      // Loose at the wrist: the hand carries on from the forearm, tipped up a little and
      // flopping as the arm sways, palm in and down, fingers trailing. Never bent back.
      const fore = wrist.clone().sub(sh).normalize();
      const camUp = dirWorld(0, 1, 0);
      const inward = dirWorld(-s, 0, 0);
      const along = fore.clone().addScaledVector(camUp, 0.3 + sy * 4).addScaledVector(inward, 0.12 + sx * 2).normalize();
      const palm = inward.clone().multiplyScalar(0.7).addScaledVector(camUp, -0.7);
      palm.addScaledVector(along, -palm.dot(along)).normalize();
      const lean = THREE.MathUtils.clamp(wrist.distanceTo(sh) - 0.47, 0, 0.3);
      h.hand(side, { wrist, along, palm, shape: HAND_OPEN, lean });
    }
    h.update();
  }

  // ------------------------------------------------------------------ the blast

  private explode(): void {
    const { audio, bus } = this.ctx;
    const at = IMPACT.clone();
    if (this.missile) this.scene.remove(this.missile);
    this.missile = null;
    // Against the far side of the steel: through the middle of it, round every edge of it, and down the corridor at him
    this.particles.blast(at.clone().add(V(0.7, 0.1, 0)), V(-1, 0, 0), 3.2, 0, 2.95);
    for (const [y, z] of [[2.75, 0], [2.6, -1.3], [2.6, 1.3], [1.4, -1.42], [1.4, 1.42], [0.2, -0.8], [0.2, 0.8]]) this.particles.fireRoll(V(SHUTTER_X - 0.1, y, z), V(-1, 0, 0), 0.7, 0);
    this.particles.sparks(V(SHUTTER_X - 0.2, at.y, at.z), V(-1, 0.25, 0), 26, 0);
    this.wreckage.burst(V(SHUTTER_X - 0.25, 1.35, 0), V(-1, 0.12, 0), 12);
    audio.explosion(0);
    audio.glassShatter(2);
    audio.wallCollapse();
    CameraFX.kick('shotgun');
    CameraFX.kick('shotgun');
    // (the round's own light, turned into the flash)
    this.flash = this.fxLights[0];
    this.flash.color.setHex(0xffc890);
    this.flash.intensity = 95;
    this.flash.distance = 30;
    this.flash.decay = 1.25;
    this.flash.position.copy(at).add(V(-1.6, 0.3, 0));
    // And the fire's own light, that comes down the corridor with it
    const glow = this.fxLights[1];
    glow.color.setHex(0xff7a2c);
    glow.intensity = 34;
    glow.distance = 15;
    glow.decay = 1.5;
    glow.position.copy(at).add(V(-0.8, 0.5, 0));
    this.fireGlow = 1;
    // The corridor blackened where the shutter was
    this.scorch(V(61.6, 0.01, 0), 3.2, 'floor');
    this.scorch(V(61.8, 1.5, -1.48), 2.4, 'north');
    this.scorch(V(61.8, 1.5, 1.48), 2.4, 'south');
    // Him: one hit point, deaf, and off his feet
    this.player.health = 1;
    bus.emit(Events.PlayerDamaged, { health: 1, maxHealth: this.player.maxHealth });
    audio.hushSfx(true, 0.15);
    audio.wakeRing(6);
    this.whiteEl.style.transition = 'none';
    this.whiteEl.style.opacity = '0.75';
    void this.whiteEl.offsetWidth;
    this.whiteEl.style.transition = 'opacity 0.7s ease-out';
    this.whiteEl.style.opacity = '0';
    this.rumble?.set(0.2);
    // The round's left its mark in the middle of the shutter
    this.dentShutter();
    // The shutter's torn out of its channels and goes down the corridor ahead of him
    this.level.shutterCollider.box.makeEmpty();
    this.shutterFlying = true;
    this.shutterT = 0;
    const sh = this.level.shutter;
    // (recentred on the middle of the curtain, so it can tumble about that)
    sh.position.set(0, 0, 0);
    for (const c of sh.children) c.position.add(V(-SHUTTER_X, -1.35, 0));
    sh.position.set(SHUTTER_X, 1.35, 0);
    sh.rotation.set(0, 0, 0);
    // Ceiling tiles come down the length of it
    const tileGeo = new THREE.BoxGeometry(0.6, 0.02, 0.6);
    const tileMat = new THREE.MeshLambertMaterial({ color: 0xd8d6d0 });
    for (let i = 0; i < 12; i++) {
      const x = 58 + Math.random() * 15;
      const tile = new THREE.Mesh(tileGeo, tileMat);
      tile.position.set(x, 2.9, (Math.random() - 0.5) * 2.4);
      const body = new CANNON.Body({ mass: 0.6, shape: new CANNON.Box(new CANNON.Vec3(0.3, 0.01, 0.3)), position: new CANNON.Vec3(tile.position.x, tile.position.y, tile.position.z) });
      body.velocity.set(-6 - Math.random() * 6, 0, 0);
      body.angularVelocity.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
      this.addDebris(tile, body);
    }
    // The corridor's lights: the one at the lobby end gone; the rest stutter (and go when the ceiling does)
    for (const l of this.corrLamps) if (Math.abs(l.position.x - SHUTTER_X) < 3) l.intensity = 0;
    this.blastT = 0;
    this.front = IMPACT.x;
    this.beginFlight();
  }

  /**
   * The round came from the lobby and hit the far side of the shutter, right
   * in the middle: the steel's punched through toward him, a deep bulge out
   * of its face on his side with a ragged hole in the top of it, the edges
   * peeled back his way, the slats crumpled round it and blackened. Done to
   * the curtain itself, finer-cut so it can bend: it goes with it down the
   * corridor, and lands with this side up, hole and all.
   */
  private dentShutter(): void {
    const curtain = this.curtain;
    if (!curtain) return;
    const geo = curtain.geometry as THREE.BoxGeometry;
    const depth = geo.parameters.depth;
    this.level.shutter.updateMatrixWorld(true);
    // Where it hit, in the curtain's own frame (the round came in through the middle)
    const hit = curtain.worldToLocal(IMPACT.clone());
    hit.z = THREE.MathUtils.clamp(hit.z, -depth / 2 + 0.5, depth / 2 - 0.5);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const col = geo.getAttribute('color') as THREE.BufferAttribute;
    const DEPTH = DENT_DEPTH;
    const R = 0.5;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const r = Math.hypot(y - hit.y, z - hit.z);
      // A round-bottomed crater, a crumpled rim of ridges round it, nothing past that
      const bowl = Math.exp(-(r * r) / (2 * R * R * 0.45));
      const ridge = Math.sin(Math.atan2(y - hit.y, z - hit.z) * 7 + r * 9) * 0.03 * Math.exp(-((r - R) * (r - R)) / 0.05);
      // Pushed out toward his side (−x), the way it was going: both faces, so the steel keeps its thickness
      pos.setX(i, pos.getX(i) - DEPTH * bowl + ridge);
      // Sooted where it went off, worst in the middle
      const v = 1 - THREE.MathUtils.clamp(Math.exp(-(r * r) / (2 * 0.55 * 0.55)) * 1.1, 0, 0.88);
      col.setXYZ(i, v, v * 0.97, v * 0.94);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    // The hole: whatever of it was inside a ragged ring, gone
    const idx = geo.getIndex()!;
    const kept: number[] = [];
    const inHole = (i: number): boolean => {
      const y = pos.getY(i) - hit.y;
      const z = pos.getZ(i) - hit.z;
      const a = Math.atan2(y, z);
      return Math.hypot(y, z) < HOLE_R * (1 + 0.2 * Math.sin(a * 5) + 0.12 * Math.sin(a * 11 + 1));
    };
    for (let i = 0; i < idx.count; i += 3) {
      const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      if (!t.every(inHole)) kept.push(...t);
    }
    geo.setIndex(kept);
    geo.clearGroups();
    if (this.petals) {
      this.petals.position.copy(curtain.position).add(V(hit.x - DEPTH * 0.86, hit.y, hit.z));
      this.petals.scale.setScalar(1);
    }
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  }

  /**
   * The shutter's curtain, cut fine enough to dent and carrying (white)
   * vertex colours for the soot, from the start: changing either the shape
   * of its material's program or the buffers' layout at the moment of the
   * blast would cost a stall right then.
   */
  private curtain: THREE.Mesh | null = null;
  /** The steel peeled back round the hole: nothing till there's a hole. */
  private petals: THREE.Mesh | null = null;
  /** How bright the fire coming down the corridor is, 0..1. */
  private fireGlow = 0;
  private prepShutter(): void {
    for (const c of this.level.shutter.children) {
      const g = (c as THREE.Mesh).geometry as THREE.BoxGeometry | undefined;
      if (g?.type === 'BoxGeometry' && g.parameters.width === 0.06 && g.parameters.height > 1.5) this.curtain = c as THREE.Mesh;
    }
    const curtain = this.curtain;
    if (!curtain) return;
    const old = curtain.geometry as THREE.BoxGeometry;
    const { width, height, depth } = old.parameters;
    const geo = new THREE.BoxGeometry(width, height, depth, 1, 40, 40);
    const n = geo.getAttribute('position').count;
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
    curtain.geometry = geo;
    old.dispose();
    (curtain.material as THREE.MeshStandardMaterial).vertexColors = true;
    // Eleven torn tongues of it, curling out toward him (−x), charred
    const tongues: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2 + (i % 3) * 0.12;
      const len = 0.17 + ((i * 7) % 5) * 0.035;
      const g = new THREE.BoxGeometry(0.012, len, 0.13, 1, 5, 2);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < p.count; k++) {
        const u = p.getY(k) / len + 0.5; // 0 at the rim .. 1 at the tip
        p.setXYZ(k, p.getX(k) - Math.sin(u * 1.5) * len * 0.75, -HOLE_R * 0.95 + (1 - Math.cos(u * 1.5)) * -len * 0.55 + u * 0.05, p.getZ(k) * (1 - u * 0.9));
      }
      g.rotateX(a);
      g.computeVertexNormals();
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(0.16), 3));
      tongues.push(g);
    }
    this.petals = new THREE.Mesh(mergeGeometries(tongues)!, curtain.material);
    this.petals.scale.setScalar(1e-4);
    this.petals.frustumCulled = false;
    this.level.shutter.add(this.petals);
  }

  private scorch(at: THREE.Vector3, size: number, face: 'floor' | 'north' | 'south'): void {
    this.scorchTex ??= scorchTexture();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: this.scorchTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
    if (face === 'floor') m.rotation.x = -Math.PI / 2;
    else if (face === 'south') m.rotation.y = Math.PI;
    m.position.copy(at);
    this.scene.add(m);
  }

  // ------------------------------------------------------------------ the flight

  private beginFlight(): void {
    this.setStage('flight');
    this.flyFrom.copy(this.player.position);
    this.player.yaw = EAST;
    this.slow.target = 0.4;
    this.slow.rate = 4;
  }

  /** Thrown the length of the corridor, backwards, watching the fire come after him. */
  private updateFlight(): void {
    const p = this.player;
    const T = 1.65;
    const u = Math.min(1, this.stageT / T);
    const e = 1 - Math.pow(1 - u, 2.1);
    p.position.x = this.flyFrom.x + (LAND_X - this.flyFrom.x) * e;
    p.position.z = this.flyFrom.z + (0.1 - this.flyFrom.z) * e;
    p.position.y = Math.sin(u * Math.PI) * 0.85;
    // Head snapped back a little going over, eyes on the fire coming after him; then onto his back
    p.pitch = Math.sin(u * Math.PI) * 0.32 + Math.max(0, (u - 0.82) / 0.18) * 0.8;
    p.yaw = EAST + Math.sin(u * 5) * 0.12;
    // The lamps he goes under stutter
    for (const l of this.corrLamps) if (Math.abs(l.position.x - SHUTTER_X) >= 3) l.intensity = Math.random() < 0.3 ? 0.3 : 6;
    // The fire chasing him up the corridor, falling behind
    if (this.front > 0) {
      this.front -= this.realDt * 9;
      // Filling the corridor: low and hot, higher up rolling along under the ceiling, black smoke in among it
      if (Math.random() < 0.8) this.particles.fireRoll(V(this.front + 0.5, 0.5 + Math.random() * 1.1, (Math.random() - 0.5) * 1.8), V(-1, 0, 0), 1.15, 0);
      if (Math.random() < 0.6) this.particles.fireRoll(V(this.front + 1.0, 2.35, (Math.random() - 0.5) * 1.8), V(-1, -0.1, 0), 1.35, 0);
      if (Math.random() < 0.35) this.particles.smokeColumn(V(this.front + 1.4, 1.8, (Math.random() - 0.5) * 2), 1.5, 0.5);
      if (Math.random() < 0.12) this.particles.sparks(V(this.front + 0.6, 1.2, (Math.random() - 0.5) * 2), V(-1, 0.4, 0), 5, 0);
      this.front = Math.max(this.front, p.position.x + 2.2);
      if (u > 0.75) this.front = -1;
    }
    if (u >= 1) {
      p.position.set(LAND_X, 0, 0.1);
      this.landed();
    }
  }

  private landed(): void {
    const { audio } = this.ctx;
    this.setStage('lying');
    audio.bodyThud(0);
    audio.backLanding();
    audio.groan(1);
    CameraFX.kick('shotgun');
    this.slow.target = 1;
    this.slow.rate = 3;
    this.player.pitch = 1.1;
    this.heartT = 0.2;
  }

  /** On his back. The ceiling over where he was standing lets go. */
  private updateLying(): void {
    const t = this.stageT;
    const p = this.player;
    this.heartbeat();
    // Staring up, then his head comes up off the floor to look down the corridor
    const look = t < 0.7 ? 1.15 : t < 1.5 ? 1.15 - (t - 0.7) * 1.45 : 0.02;
    p.pitch += (look - p.pitch) * Math.min(1, this.realDt * 4);
    p.yaw += (EAST - p.yaw) * Math.min(1, this.realDt * 3);
    if (t > 1.35 && this.collapsing < 0) this.beginCollapse();
    if (t > 5.8) this.beginDown();
  }

  // ------------------------------------------------------------------ the collapse

  private concrete = new THREE.MeshLambertMaterial({ color: 0x8e8b84 });
  private concreteDark = new THREE.MeshLambertMaterial({ color: 0x5f5d59 });
  private rebar = new THREE.MeshStandardMaterial({ color: 0x5a3b28, roughness: 0.8, metalness: 0.5 });

  private slab(w: number, h: number, d: number, dark = false): THREE.Group {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), dark ? this.concreteDark : this.concrete);
    g.add(m);
    // Ceiling tile still stuck to the underside of some, rebar out of the broken edges
    if (!dark) {
      const under = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.02, d * 0.85), new THREE.MeshLambertMaterial({ color: 0xd8d6d0 }));
      under.position.y = -h / 2 - 0.01;
      g.add(under);
    }
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5 + Math.random() * 0.5, 5), this.rebar);
      r.position.set((Math.random() < 0.5 ? -1 : 1) * w / 2, 0, (Math.random() - 0.5) * d);
      r.rotation.z = Math.PI / 2 + (Math.random() - 0.5) * 0.8;
      r.rotation.y = (Math.random() - 0.5) * 0.8;
      g.add(r);
    }
    return g;
  }

  private beginCollapse(): void {
    const { audio } = this.ctx;
    this.collapsing = 0;
    audio.wallCollapse();
    this.later(0.35, () => audio.towerCollapse(12));
    // The hole it leaves: dark, ducts and cable hanging out of it
    const hole = new THREE.Mesh(new THREE.BoxGeometry(RUBBLE_X1 - RUBBLE_X0 + 0.4, 0.02, 3.2), new THREE.MeshBasicMaterial({ color: 0x0b0a09 }));
    hole.position.set((RUBBLE_X0 + RUBBLE_X1) / 2, 2.985, 0);
    this.scene.add(hole);
    const cable = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.7 });
    for (let i = 0; i < 7; i++) {
      const len = 0.6 + Math.random() * 1.3;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 5), i % 3 === 0 ? new THREE.MeshStandardMaterial({ color: 0xb4281e }) : cable);
      const x = RUBBLE_X0 - 0.2 + Math.random() * 1.2;
      c.position.set(x, 3 - len / 2, (Math.random() - 0.5) * 2.6);
      c.rotation.z = (Math.random() - 0.5) * 0.5;
      this.scene.add(c);
      if (i < 3) this.sparkAt.push(V(x, 3 - len, c.position.z));
    }
    const duct = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.4, 14, 1, false), new THREE.MeshStandardMaterial({ color: 0xb9bec4, metalness: 0.8, roughness: 0.35 }));
    // The pieces: what falls, and where it ends up. A mound that fills the corridor, wall to wall, floor to ceiling.
    const add = (o: THREE.Object3D, to: THREE.Vector3, rot: THREE.Euler, delay: number, heavy = true): void => {
      const from = V(to.x + (Math.random() - 0.5) * 0.6, 2.95 + Math.random() * 0.4, to.z * 0.6);
      o.position.copy(from);
      this.scene.add(o);
      this.falls.push({ o, from, to, q0: new THREE.Quaternion().setFromEuler(new THREE.Euler((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3)), q1: new THREE.Quaternion().setFromEuler(rot), delay, t: 0, landed: false, heavy });
    };
    const xs = (k: number): number => RUBBLE_X0 + (RUBBLE_X1 - RUBBLE_X0) * k;
    // The big slabs first, from the middle out toward him
    add(this.slab(2.6, 0.28, 1.7), V(xs(0.55), 0.9, -0.5), new THREE.Euler(0.5, 0.2, -0.45), 0.0);
    add(this.slab(2.4, 0.28, 1.6), V(xs(0.7), 1.0, 0.6), new THREE.Euler(-0.55, -0.1, 0.38), 0.12);
    add(this.slab(2.8, 0.3, 1.5), V(xs(0.35), 0.85, 0.3), new THREE.Euler(0.2, 0.5, 0.62), 0.28);
    add(this.slab(2.2, 0.26, 1.4), V(xs(0.85), 1.7, -0.2), new THREE.Euler(0.4, -0.3, -0.8), 0.4);
    add(this.slab(2.0, 0.3, 1.7, true), V(xs(0.45), 2.0, 0), new THREE.Euler(-0.3, 0.1, 0.25), 0.55);
    add(this.slab(2.4, 0.28, 1.6), V(xs(0.18), 0.7, -0.6), new THREE.Euler(0.6, -0.4, 1.0), 0.7);
    add(this.slab(1.8, 0.24, 1.3, true), V(xs(0.65), 2.35, 0.5), new THREE.Euler(0.2, 0.6, -0.35), 0.82);
    add(this.slab(1.6, 0.24, 1.2), V(xs(0.1), 1.4, 0.65), new THREE.Euler(-0.7, 0.2, 0.9), 0.95);
    add(this.slab(2.2, 0.26, 1.4, true), V(xs(0.3), 2.2, -0.5), new THREE.Euler(0.15, -0.2, -0.3), 1.05);
    // A steel beam come down across it at an angle, one end still up in the hole
    {
      const beam = new THREE.Group();
      const steel = new THREE.MeshStandardMaterial({ color: 0x4a4038, roughness: 0.6, metalness: 0.6 });
      for (const [w, h, d, y] of [[4.2, 0.03, 0.2, 0.14], [4.2, 0.03, 0.2, -0.14], [4.2, 0.28, 0.02, 0]] as [number, number, number, number][]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), steel);
        m.position.y = y;
        beam.add(m);
      }
      add(beam, V(xs(0.22), 1.6, 0.9), new THREE.Euler(0.05, 0.25, 0.62), 0.6);
    }
    add(duct, V(xs(0.05), 1.8, -0.75), new THREE.Euler(0.3, 0.4, 1.1), 0.75, false);
    // Rubble filling it in round them, and broken tile
    for (let i = 0; i < 26; i++) {
      const s = 0.25 + Math.random() * 0.5;
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), Math.random() < 0.5 ? this.concrete : this.concreteDark);
      chunk.scale.set(1, 0.6 + Math.random() * 0.5, 1);
      const k = Math.random();
      const h = Math.max(0.15, (1 - Math.abs(k - 0.5) * 1.6) * 2.4 * Math.random());
      add(chunk, V(xs(k), h, (Math.random() - 0.5) * 2.8), new THREE.Euler(Math.random() * 3, Math.random() * 3, Math.random() * 3), 0.2 + Math.random() * 1.1, false);
    }
    // The rest of the hole's edge: hanging tiles at angles
    for (let i = 0; i < 6; i++) {
      const tile = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.6), new THREE.MeshLambertMaterial({ color: 0xd2d0ca }));
      tile.position.set(RUBBLE_X0 - 0.3 - Math.random() * 0.4, 2.7, -1.2 + i * 0.5);
      tile.rotation.set(0.2, 0, 0.9 + Math.random() * 0.4);
      this.scene.add(tile);
    }
    // Fires in it, once it's down
    this.later(1.4, () => {
      [[RUBBLE_X0 + 0.6, -0.9], [RUBBLE_X0 + 1.4, 1.0]].forEach(([x, z], i) => {
        const l = this.fxLights[1 + i];
        l.color.setHex(0xff8a3a);
        l.intensity = 3;
        l.distance = 7;
        l.decay = 1.6;
        l.position.set(x - 0.6, 0.9, z);
        this.rubbleFires.push({ at: V(x, 0.45, z), light: l });
      });
    });
    // He can't go that way now
    this.rubbleCollider = { box: new THREE.Box3(V(RUBBLE_X0 - 0.2, 0, -1.7), V(RUBBLE_X1, 3, 1.7)) };
    this.colliders.push(this.rubbleCollider);
  }

  private updateCollapse(dt: number): void {
    if (this.collapsing < 0) return;
    this.collapsing += dt;
    const { audio } = this.ctx;
    let landing = false;
    for (const f of this.falls) {
      if (f.landed) continue;
      f.t = Math.max(0, this.collapsing - f.delay);
      if (f.t <= 0) continue;
      const drop = 0.5 * 11 * f.t * f.t;
      const span = f.from.y - f.to.y;
      const k = Math.min(1, drop / Math.max(0.01, span));
      f.o.position.lerpVectors(f.from, f.to, k);
      f.o.position.y = f.from.y - Math.min(span, drop);
      f.o.quaternion.copy(f.q0).slerp(f.q1, Math.min(1, k * 1.2));
      if (k >= 1) {
        f.landed = true;
        if (f.heavy) {
          landing = true;
          this.particles.dust(f.to.clone().setY(0.2), 1.8, 1.6);
          this.particles.concreteChips(f.to, V(-1, 1, 0).normalize());
        }
      }
    }
    if (landing) {
      audio.bodyThud(4);
      CameraFX.kick('shotgun');
    }
    // (the dust stays where it came down, at the shutter: none of it rolls on up the corridor at him)
    // The last lamps by it flicker and go
    for (const l of this.corrLamps) {
      if (l.position.x > 66) continue;
      if (l.position.x > 52) l.intensity = this.collapsing > 0.6 ? 0 : Math.random() < 0.5 ? 0 : 6;
      else l.intensity = this.collapsing > 2.4 ? 3.5 : Math.random() < 0.5 ? 0.5 : 6;
    }
  }

  /**
   * The shutter, torn out of its channels by the blast: it slams into him and
   * is thrown after him a good way down the corridor, but it's far heavier
   * than he is, so it drops out of the air fast, tipping over onto its face,
   * and skids to a stop flat on the floor, short of where he lands and clear
   * of where the ceiling comes down. Low and behind him the whole way:
   * nothing in front of his eyes but the corridor, the fire and the ceiling.
   */
  private updateShutter(dt: number): void {
    if (!this.shutterFlying) return;
    const s = this.level.shutter;
    const t = (this.shutterT += dt);
    const FALL = 0.7; // in the air
    const SKID = 0.6; // sliding to a stop on its face
    const HIT_X = SHUTTER_X - 4.5;
    const LIE_X = SHUTTER_X - 6.2;
    if (t < FALL) {
      const u = t / FALL;
      // Out of the frame and down: most of its run in the first part, the drop accelerating
      s.position.set(SHUTTER_X - (SHUTTER_X - HIT_X) * (1 - Math.pow(1 - u, 1.8)), 1.35 + 0.3 * u - (1.65 - SHUTTER_LIE_Y) * u * u, 0.15 * u);
      // Over backwards, top toward the blast, buckling as it goes; landing with his side of it up
      s.rotation.set(Math.sin(u * 11) * 0.1 * (1 - u), 0.18 * u, -(Math.PI / 2) * Math.pow(u, 1.3));
      return;
    }
    if (!this.shutterDown) {
      this.shutterDown = true;
      this.ctx.audio.shutterRattle(0.25, true);
      this.ctx.audio.bodyThud(this.player.position.distanceTo(s.position));
      this.particles.dust(V(HIT_X, 0.1, 0.15), 2.2, 1.4);
      CameraFX.kick('pistol');
    }
    const v = Math.min(1, (t - FALL) / SKID);
    const e = 1 - Math.pow(1 - v, 2);
    // A last little bounce off its edge, then down dead flat
    s.position.set(HIT_X + (LIE_X - HIT_X) * e, SHUTTER_LIE_Y + 0.1 * Math.sin(v * Math.PI) * (1 - v), 0.15 + 0.1 * e);
    s.rotation.set(0.03 * (1 - v), 0.18 + 0.1 * e, -(Math.PI / 2) - 0.05 * Math.sin(v * Math.PI) * (1 - v));
    if (v >= 1) this.shutterFlying = false;
  }

  // ------------------------------------------------------------------ on the floor

  private beginDown(): void {
    this.setStage('down');
    this.ctx.audio.effortGrunt?.();
  }

  private updateDown(): void {
    const p = this.player;
    const t = this.stageT;
    p.yaw += (EAST - p.yaw) * Math.min(1, this.realDt * 3);
    p.pitch += (-0.86 - p.pitch) * Math.min(1, this.realDt * 3);
    if (t > 0.75 && !this.hands.visible) {
      this.hands.visible = true;
      this.ctx.audio.scuff();
    }
    // The can: out of the rubble, along the floor to him
    if (t > 1.5 && !this.can) this.rollCan();
    if (this.can && this.canT >= 0) {
      this.canT = Math.min(1, this.canT + this.realDt / 1.6);
      const k = 1 - Math.pow(1 - this.canT, 3);
      this.can.position.lerpVectors(this.canFrom, this.canAt, k);
      // (two whole turns and then some: it comes to rest top to his left, rolled so his hand
      // closes round it from above with the forearm coming back up to him)
      if (this.canSpin) this.canSpin.rotation.x = k * (Math.PI * 4 + CAN_REST_ROLL);
      if (this.canT >= 1 && this.stage === 'down') {
        this.setStage('drinkQte');
        InvasionSong.hold(this.ctx.audio);
        this.prompt.show(keyName(Controls.key('drink') ?? 'KeyG'), 'DRINK DEADBULL TO HEAL');
        this.heartT = 0;
      }
    }
  }

  /** The camera on the floor: lying, or on all fours, on top of where the player put it. */
  private applyBody(): void {
    const s = this.stage;
    const cam = this.player.camera;
    const stand = this.player.eyeHeight;
    let drop = 0;
    let fwdBy = 0;
    let roll = 0;
    const breathe = Math.sin((this.t * 2.6) / Math.max(0.05, this.slow.scale)) * 0.012;
    if (s === 'lift') {
      drop = this.liftCrouch(this.stageT) * 0.72;
      fwdBy = this.liftCrouch(this.stageT) * 0.1;
    } else if ((s === 'spotted' || s === 'missile') && this.letGo < 0) {
      roll = Math.sin(this.t * 23) * 0.004;
      drop = 0.03;
    } else if (s === 'missile') {
      const u = Math.min(1, (this.stageT - this.letGo) / 0.3);
      fwdBy = -0.35 * (u * u * (3 - 2 * u));
      drop = 0.12 * u;
      roll = -0.05 * u;
    } else if (s === 'flight') {
      const u = Math.min(1, this.stageT / 1.65);
      roll = Math.sin(u * Math.PI * 1.5) * 0.35;
      drop = u > 0.8 ? (stand - LIE_EYE) * ((u - 0.8) / 0.2) : 0;
    } else if (s === 'lying') {
      drop = stand - LIE_EYE - breathe;
      roll = 0.18 * Math.max(0, 1 - this.stageT / 2);
    } else if (s === 'down' || s === 'drinkQte' || s === 'drinking' || s === 'rising') {
      // Up from flat onto his hands and knees, then (rising) back up to his feet
      let k = 1;
      if (s === 'down') {
        const u = Math.min(1, this.stageT / 0.9);
        const lie = stand - LIE_EYE;
        const four = stand - DOWN_EYE;
        drop = lie + (four - lie) * (u * u * (3 - 2 * u));
        roll = Math.sin(u * Math.PI) * 0.22;
      } else if (s === 'rising') {
        const u = Math.min(1, this.stageT / 0.9);
        k = 1 - u * u * (3 - 2 * u);
        drop = (stand - DOWN_EYE) * k;
      } else drop = stand - DOWN_EYE;
      drop -= breathe * k;
      // Leaning out after the can
      fwdBy = 0.16 * k + (this.reach > 0 ? Math.sin(Math.min(1, this.reach) * Math.PI * 0.5) * 0.12 : 0);
    } else return;
    cam.position.y -= drop;
    const fwd = V(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    cam.position.addScaledVector(fwd, fwdBy);
    cam.rotation.z += roll;
    cam.updateMatrixWorld(true);
  }

  private rollCan(): void {
    const p = this.player.position;
    const yaw = this.player.yaw;
    const fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = V(Math.cos(yaw), 0, -Math.sin(yaw));
    const g = new THREE.Group();
    const label = new THREE.MeshStandardMaterial({ map: deadbullWrap(2), roughness: 0.45, metalness: 0.35 });
    const alu = new THREE.MeshStandardMaterial({ color: 0xc9ced7, roughness: 0.28, metalness: 0.85 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.19, 22), [label, alu, alu]);
    body.rotation.y = -Math.PI / 2;
    // On its side, across the way it's rolling: its own axis along his right, the roll about that
    const tilt = new THREE.Group();
    tilt.add(body);
    tilt.rotation.z = Math.PI / 2;
    const spin = new THREE.Group();
    spin.add(tilt);
    g.add(spin);
    this.canSpin = spin;
    this.canTilt = tilt;
    this.canAt.copy(p).addScaledVector(fwd, 0.62).addScaledVector(right, 0.12).setY(0.042);
    this.canFrom.copy(this.canAt).addScaledVector(fwd, 6.5).addScaledVector(right, -0.4);
    g.position.copy(this.canFrom);
    g.rotation.y = yaw;
    this.scene.add(g);
    this.can = g;
    this.canT = 0;
    this.ctx.audio.canClatter(4);
  }

  private palms(): { l: THREE.Vector3; r: THREE.Vector3 } {
    const p = this.player.position;
    const yaw = this.player.yaw;
    const fwd = V(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = V(Math.cos(yaw), 0, -Math.sin(yaw));
    const base = p.clone().addScaledVector(fwd, 0.36).setY(0.005);
    return { l: base.clone().addScaledVector(right, -0.2), r: base.clone().addScaledVector(right, 0.2) };
  }

  private updateHands(): void {
    if (!this.hands.visible) return;
    const { l, r } = this.palms();
    if (this.stage === 'rising') {
      const k = Math.min(1, this.stageT / 0.5);
      l.y += k * 0.5;
      r.y += k * 0.5;
      if (k >= 1) this.hands.visible = false;
    }
    const reachTo = this.reach >= 0 && this.can ? this.can.position.clone() : null;
    const frame = reachTo && this.canTilt ? this.canTilt.getWorldQuaternion(new THREE.Quaternion()) : null;
    this.hands.update(l, r, this.player.yaw, reachTo, Math.max(0, Math.min(1, this.reach)), frame);
  }

  private pickUp(): void {
    this.prompt.hit();
    this.setStage('drinking');
    this.reach = 0;
  }

  private updatePickUp(): void {
    if (this.reach < 0) return;
    this.reach += this.realDt / 0.5;
    if (this.reach >= 1.05 && this.can) {
      // In his fist where it lay: the drink picks it up from exactly there
      const frame = this.canTilt!.getWorldQuaternion(new THREE.Quaternion());
      const rim = this.can.position.clone().add(V(0, 1, 0).applyQuaternion(frame).multiplyScalar(0.115));
      this.scene.remove(this.can);
      this.can = null;
      this.canTilt = null;
      this.reach = -1;
      this.hands.freeRight(true);
      this.drink.startFrom(rim, frame, this.hands.rightShoulder);
      this.ctx.audio.scuff();
    }
  }

  private healed(): void {
    this.player.healFull();
    this.ctx.audio.hushSfx(false, 1.2);
  }

  private beginRising(): void {
    this.hands.freeRight(false);
    this.setStage('rising');
    InvasionSong.go(this.ctx.audio);
    this.ctx.audio.effortGrunt?.();
    rackSound(this.ctx.audio, 'pistol');
  }

  // ------------------------------------------------------------------ the fire door

  private get doorFront(): THREE.Vector3 {
    return this.level.stairs.door;
  }

  private updateDoorPrompt(): void {
    const p = this.player.position;
    const d = this.doorFront;
    const near = Math.abs(p.x - d.x) < 1.0 && p.z < d.z + 0.9 && this.doorTarget === 0;
    if (near && !this.prompt.showing) this.prompt.show(keyName(Controls.key('interact')), this.barges === 0 ? 'KICK THE DOOR DOWN' : 'KICK IT AGAIN');
    else if (!near && this.prompt.showing) this.prompt.hide();
    if (near && this.ctx.input.wasPressed('KeyE')) this.barge();
  }

  /** A boot flat into it. */
  private barge(): void {
    this.prompt.hit();
    this.setStage('barge');
    this.barges++;
    this.player.aiming = false;
    this.doorKick.start();
    this.ctx.audio.effortGrunt?.(1);
  }

  private updateBarge(): void {
    const p = this.player;
    // Square on to it
    let dy = 0 - p.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    p.yaw += dy * Math.min(1, this.realDt * 10);
    p.pitch += (-0.12 - p.pitch) * Math.min(1, this.realDt * 8);
    // A leg's length off it, in the middle of it
    const at = V(this.doorFront.x - 0.05, p.position.y, this.doorFront.z + 0.72);
    p.position.lerp(at, Math.min(1, this.realDt * 9));
    if (!this.doorKick.engaged) {
      this.setStage(this.doorTarget > 0 ? 'climb' : 'free');
      if (this.doorTarget > 0) this.setObjective('UP THE STAIRS');
      else this.prompt.hide();
    }
  }

  /** The boot on the steel. */
  private kickLands(): void {
      const { audio } = this.ctx;
      audio.kickImpact();
      CameraFX.kick('shotgun');
      const frame = V(this.doorFront.x, 2.15, -1.55);
      if (this.barges === 1) {
        // It holds: the frame shakes, dust comes down off the top of it
        audio.stairDoorBang();
        this.doorVel = 1.6;
        this.particles.dust(frame, 0.6, 0.6);
      } else {
        // It goes
        audio.doorBreach();
        audio.stairDoorBang();
        this.doorTarget = 1.85;
        this.doorVel = 9;
        this.level.stairs.collider.box.makeEmpty();
        this.particles.concreteChips(V(STAIR.doorX1 - 0.05, 1.05, -1.55), V(0, 0.2, 1));
        this.particles.dust(frame, 0.9, 1);
        this.particles.dust(V(this.doorFront.x, 0.3, -2.2), 1.2, 0.8);
      }
  }

  /** A sprung leaf: it rattles back shut after the first hit, swings wide and bangs off the wall after the second. */
  private updateDoor(dt: number): void {
    const acc = (this.doorTarget - this.doorAng) * 60 - this.doorVel * (this.doorTarget > 0 ? 4 : 9);
    this.doorVel += acc * dt;
    this.doorAng += this.doorVel * dt;
    if (this.doorTarget > 0 && this.doorAng > 1.95) {
      this.doorAng = 1.95;
      this.doorVel = -Math.abs(this.doorVel) * 0.3;
    }
    if (this.doorTarget === 0 && this.doorAng < 0) {
      this.doorAng = 0;
      this.doorVel = Math.abs(this.doorVel) * 0.25;
    }
    this.level.stairs.pivot.rotation.y = this.doorAng;
  }

  private updateClimb(): void {
    const p = this.player.position;
    const top = this.level.stairs.top;
    const near = p.y > STAIR.rise - 0.4 && p.z < top.z + 1.6;
    if (near && this.topOpen === 0) this.ctx.audio.doorOpen?.();
    if (near) this.topOpen = Math.min(1, this.topOpen + this.realDt * 2);
    const k = this.topOpen * this.topOpen * (3 - 2 * this.topOpen);
    this.level.stairs.topPivot.rotation.y = 1.4 * k;
    if (this.stage === 'climb' && near && p.z < top.z + 0.9) {
      this.setStage('leaving');
      this.setObjective('');
      this.ctx.input.exitPointerLock();
    }
    if (this.stage === 'leaving') {
      this.fade = Math.min(1, this.fade + this.realDt * 1.4);
      this.fadeEl.style.opacity = String(this.fade);
      if (this.fade >= 1 && this.stageT > 0.5) {
        this.stageT = -1000;
        this.ctx.bus.emit(Events.ReturnComplete);
      }
    }
  }

  // ------------------------------------------------------------------ world

  private updateWorld(dt: number): void {
    // The flash dies away
    if (this.flash) {
      this.flash.intensity *= Math.max(0, 1 - this.realDt * 6.5);
      if (this.flash.intensity < 0.3) {
        this.flash.intensity = 0;
        this.flash.position.set(0, -80, 0);
        this.flash = null;
      }
    }
    // Fires: out on the street, and in the rubble once it's down
    for (const f of this.rubbleFires) {
      if (this.lobbyZone.hidden && f.at.x > SHUTTER_X) continue;
      this.particles.fire(f.at, f.at.y > 1 ? 1.2 : 0.6, 1);
      if (Math.random() < dt * 1.2) this.particles.smokeColumn(f.at.clone().setY(f.at.y + 0.8), 1, 0.6);
      f.light.intensity = 3.5 * (0.8 + 0.25 * Math.sin(this.t * 13 + f.at.x) + 0.15 * Math.random());
    }
    // The fire's light, down the corridor with the front of it, guttering out once he's landed
    if (this.fireGlow > 0) {
      const g = this.fxLights[1];
      if (this.front > 0) g.position.x += (this.front - 0.4 - g.position.x) * Math.min(1, this.realDt * 12);
      else this.fireGlow = Math.max(0, this.fireGlow - this.realDt * 1.1);
      if (!this.rubbleFires.some((f) => f.light === g)) g.intensity = 34 * this.fireGlow * (0.72 + 0.2 * Math.sin(this.t * 47) + 0.18 * Math.random());
      else this.fireGlow = 0;
    }
    // Smoke where the round hit, for a good while
    if (this.blastT >= 0) {
      this.blastT += dt;
      if (this.blastT < 20 && Math.random() < dt * 2.5) this.particles.smokeColumn(V(RUBBLE_X0 - 0.4, 1.2, (Math.random() - 0.5) * 2), 0.9, 0.6);
    }
    // Cut cable spitting in the hole
    for (const s of this.sparkAt) if (Math.random() < dt * 0.9) this.particles.electricSparks(s, 8);
    // The call floor's lights stutter when the boom comes through
    if (this.boomAt >= 0) {
      const u = this.t - this.boomAt;
      const on = u > 0.9 || (u > 0.25 && u < 0.4) || (u > 0.6 && u < 0.7);
      for (const l of this.floorLamps) l.intensity = on ? 7 : 0.4;
      if (u > 1) this.boomAt = -1;
    }
  }

  private stepWorld(dt: number): void {
    this.updateDebris(dt);
    this.wreckage.update(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    this.lamps.update(dt, this.player.camera.getWorldPosition(new THREE.Vector3()), () => true);
  }

  private poolCorpse(e: Enemy, quiet: boolean): void {
    if (e.alive || !e.settled || this.pooled.has(e) || !e.root.visible) return;
    this.pooled.add(e);
    const base = e.corpseBase();
    const under = this.surfaceBelow(base, 3);
    if (under) this.decals.place('pool', under.point, under.normal, undefined, undefined, 1, under.object);
    if (!quiet) this.ctx.audio.bodyThud(this.player.position.distanceTo(base));
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    renderer.render(this.scene, this.player.camera);
  }

  private playerShoot(): void {
    const { audio, bus } = this.ctx;
    audio.playerGunshot();
    this.weapon.fire();
    bus.emit(Events.Sound, { position: this.player.position.clone(), radius: 30, kind: 'gunshot' });
    const speedFactor = this.player.currentSpeed / 6.6;
    let spread = 0.0045 + speedFactor * 0.028;
    spread *= 1 - 0.8 * this.weapon.aimBlend;
    const eye = this.player.eyePosition();
    const dir = new THREE.Vector3();
    this.player.camera.getWorldDirection(dir);
    dir.x += (Math.random() - 0.5) * spread * 2;
    dir.y += (Math.random() - 0.5) * spread * 2;
    dir.z += (Math.random() - 0.5) * spread * 2;
    dir.normalize();
    const end = this.castBullet(eye, dir, null);
    this.particles.tracer(this.weapon.muzzleWorld(), end);
  }
}
