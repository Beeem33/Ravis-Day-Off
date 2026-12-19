import * as THREE from 'three';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { CameraFX } from '../core/CameraFX';
import { Supplies } from '../core/Supplies';
import { Vending } from '../core/Vending';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { CombatScene, type CombatLevel } from './CombatScene';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { ParticleManager } from '../fx/ParticleManager';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Arsenal } from '../entities/Arsenal';
import { DrinkViewmodel } from '../entities/DrinkViewmodel';
import { DropKickViewmodel } from '../entities/DropKickViewmodel';
import { DropKickV2 } from '../entities/DropKickV2';
import { QuickMeleeV2Arms, CUTS, CUT_IMPACT_T, type CutDef } from '../entities/QuickMeleeV2Arms';
import { RangeMeleeReact } from './RangeMeleeReact';
import { RangeMeleeV3 } from './RangeMeleeV3';
import { GrenadeThrow, Grenades } from '../entities/Grenades';
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { LauncherViewmodel } from '../entities/LauncherViewmodel';
import { Rockets } from '../entities/Rockets';
import { Enemy } from '../entities/Enemy';
import { FPSHUD } from '../ui/FPSHUD';
import { RangeTouchControls } from '../ui/RangeTouchControls';
import { TOUCH } from '../core/Touch';
import { RangeBlaster } from './RangeBlaster';
import { RangeGore } from './RangeGore';
import { RangeDeaths } from './RangeDeaths';
import { RangeBlood } from './RangeBlood';
import { ShotgunV2Viewmodel } from '../entities/ShotgunV2Viewmodel';
import { ParenCrosshair } from '../ui/ParenCrosshair';
import { Volley } from './Volley';
import { ImpactFrame } from '../fx/ImpactFrame';
import * as CANNON from 'cannon-es';

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The Uzis, as in Level 17: rounds a second each, and a magazine. */
const UZI_RATE = 20;
const UZI_MAG = 50;
/** Blast radii: dead inside, flinching out to 1.6×. */
const ROCKET_KILL = 5;
const NADE_KILL = 4;
/** No more bodies on the floor than this: the oldest is taken away. */
const MAX_CORPSES = 24;
/** The hall: x ±HALF_W, z from BACK to FRONT, walls WALL_H high. */
const HALF_W = 18;
const BACK = -46;
const FRONT = 12;
const WALL_H = 7;

type Gun = 'pistol' | 'shotgun' | 'rifle';

/** Shotgun Prototype V2 (7): its tube, its pellets, its pattern and its punch. */
const V2_TUBE = 8;
const V2_PELLETS = 14;
/** The pattern's radius (rad): at rest, and the extra a shot throws it out to. */
const V2_SPREAD = 0.058;
const V2_BLOOM = 0.03;
/** Between shots, over and above the pump. */
const V2_COOLDOWN = 0.12;
/** A pellet's damage by where it lands, before range falls it off. */
const V2_DAMAGE: Record<string, number> = { head: 60, torso: 22, arm: 16, leg: 16 };
/** On armour it does more, not less: the plates don't stop it. */
const V2_VS_ARMOUR = 2;
/** Armoured dummies (U): their hit points, and what the other guns do to them (as in the HQ). */
const ARMOURED_HP = 120;
const GUN_DAMAGE: Record<string, number> = { torso: 25, arm: 18, leg: 18, head: 100 };
const GUN_SCALE: Record<string, number> = { rifle: 1, pistol: 1.2, shotgun: 0.45, uzi: 0.6 };
const ARMOUR_LETS = { torso: 0.6, head: 0.5 };

/**
 * The testing range, from the admin panel: a long concrete hall with
 * dummies that stand where they're put and face Ravi, and everything he can
 * carry: all three guns (the quad-barrel too), the launcher, the Uzis,
 * grenades that never run out, Deadbull and both vending drinks without
 * limit — Amped's dust clap included. Nothing here shoots back.
 */
export class TestRangeScene extends CombatScene<CombatLevel> {
  /** The vending drinks, the Deadbull, the quick melee and Frenzy all read these by name. */
  private arsenal!: Arsenal;
  private ammo: Record<UziSide, number> = { l: UZI_MAG, r: UZI_MAG };
  private hud!: FPSHUD;
  private drink!: DrinkViewmodel;
  private dropKick!: DropKickViewmodel;
  private kickVictim: Enemy | null = null;
  /** Z: the drop kick seen from outside, tucked and fired out with both legs (DropKickV2). */
  private kickV2Mode = false;
  private kickV2!: DropKickV2;
  /** O: the quick melee's knife-only cuts, each with its own way of going down (RangeMeleeReact). */
  private meleeV2Mode = false;
  private cutArms!: QuickMeleeV2Arms;
  private cut: CutDef | null = null;
  private cutT = -1;
  private cutStruck = false;
  private cutLast = -1;
  private reacts!: RangeMeleeReact;
  /** V: melee V3 — uppercut (or side-punch him into a tucked flip) off his feet, he hangs there going along with Ravi, then a side punch, backfist, uppercut or front kick sends him off (RangeMeleeV3). */
  private meleeV3Mode = false;
  private v3!: RangeMeleeV3;
  /** A hit-stop's end (performance.now ms), and the speed it set. */
  private stopUntil = 0;
  private stopScale = 1;
  private hiddenForDraw: THREE.Object3D[] = [];
  /** Melee V3's impact frames: the stark flash and the focus lines. */
  private impactFx!: ImpactFrame;
  private nadeVm!: GrenadeThrow;
  private grenades!: Grenades;
  private uzis!: DualUziViewmodel;
  private launcher!: LauncherViewmodel;
  private rockets!: Rockets;
  private launcherUp = false;
  /** The alien arms (6): the grabber on LMB, the acid on RMB. */
  private blaster!: RangeBlaster;
  /** Shotgun Prototype V2 (7), the range's own: held like the launcher, outside the arsenal. */
  private v2!: ShotgunV2Viewmodel;
  private v2Up = false;
  private v2Shells = V2_TUBE;
  private v2Cd = 0;
  /** 0..1: how far the last shots have thrown the pattern (and the brackets) open. */
  private v2Bloom = 0;
  private v2Ret!: ParenCrosshair;
  /** While V2's pellets are in the air: who they hit, where. */
  private v2Shot: { e: Enemy; part: string; point: THREE.Vector3; cut: string | null }[] | null = null;
  private v2Corpse: { e: Enemy; point: THREE.Vector3; cut: string | null }[] = [];
  private gore!: RangeGore;
  /** U: new dummies come in plate carriers and helmets. */
  private armourMode = false;
  /** Y: a killing round has him clutch it and stagger before he goes down. On from the start; Y turns it off. */
  private slowDeaths = true;
  private deaths!: RangeDeaths;
  private blood!: RangeBlood;
  /**
   * Which of the next legs shot off leave a man crawling: dealt from a
   * shuffled five, two of them crawls, so it's two in five as it's played —
   * not a coin that can come up crawl eight times running.
   */
  private crawlDeck: boolean[] = [];
  private crawlNext(): boolean {
    if (!this.crawlDeck.length) {
      this.crawlDeck = [true, true, false, false, false];
      for (let i = this.crawlDeck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.crawlDeck[i], this.crawlDeck[j]] = [this.crawlDeck[j], this.crawlDeck[i]];
      }
    }
    return this.crawlDeck.pop()!;
  }
  /**
   * Which of the next killing rounds he walks a little way with — clutching it, staggering — and
   * which drop him there and then: from a shuffled five, two of them slow (40/60 as it's played).
   */
  private slowDeck: boolean[] = [];
  private slowNext(): boolean {
    if (!this.slowDeck.length) {
      this.slowDeck = [true, true, false, false, false];
      for (let i = this.slowDeck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.slowDeck[i], this.slowDeck[j]] = [this.slowDeck[j], this.slowDeck[i]];
      }
    }
    return this.slowDeck.pop()!;
  }
  private hp = new Map<Enemy, number>();
  private uziFiring = false;
  /** Phones: the range's own buttons over the game's. */
  private touch: RangeTouchControls | null = null;
  private enemies: Enemy[] = [];
  private corpses: Enemy[] = [];
  private pooled = new Set<Enemy>();
  private kills = 0;
  private dummyN = 0;
  private dead = false;
  private shake = 0;
  private t = 0;
  // The Uzis' triggers and sight
  private cd: Record<UziSide, number> = { l: 0, r: 0 };
  private held: Record<UziSide, boolean> = { l: false, r: false };
  private retFlash: Record<UziSide, number> = { l: 0, r: 0 };
  private heat = 0;
  private reloadPending = false;
  private timers: { at: number; fn: () => void }[] = [];
  private reticle!: HTMLElement;
  private ring!: HTMLElement;
  private help!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => {
    if (this.dead) this.ctx.bus.emit(Events.TestRange);
  };

  constructor(ctx: GameContext) {
    super(ctx);
    // (the range's slow deaths are its own, on Y, for every round: not the levels' one in five)
    this.staggerChance = 0;
  }

  /** Either drop kick under way. */
  private get kicking(): boolean {
    return this.dropKick.engaged || this.kickV2.engaged;
  }

  /** QuickMelee stands down while MELEE V2 or V3 is on: H is the range's then. */
  get ownQuickMelee(): boolean {
    return this.meleeV2Mode || this.cutT >= 0 || this.meleeV3Mode || !!this.v3?.busy;
  }

  // -------------------------------------------------------------- the hall

  private buildLevel(): CombatLevel {
    const group = new THREE.Group();
    const colliders: Collider[] = [];
    const shootables: THREE.Object3D[] = [];
    const solid = (min: THREE.Vector3, max: THREE.Vector3, mat: THREE.Material, surface = 'concrete', shoot = true): THREE.Mesh => {
      const size = max.clone().sub(min);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), mat);
      mesh.position.copy(min).add(max).multiplyScalar(0.5);
      mesh.userData.surface = surface;
      group.add(mesh);
      colliders.push({ box: new THREE.Box3(min.clone(), max.clone()) });
      if (shoot) shootables.push(mesh);
      return mesh;
    };

    // The floor: poured concrete with a metre grid, a line and a number every 10 m
    const fc = document.createElement('canvas');
    fc.width = fc.height = 512;
    const g = fc.getContext('2d')!;
    g.fillStyle = '#6d6a64';
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2600; i++) {
      const v = 90 + Math.random() * 40;
      g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.35)`;
      g.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 3, 2 + Math.random() * 3);
    }
    g.strokeStyle = 'rgba(40,38,34,0.55)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, 512, 512);
    const floorTex = new THREE.CanvasTexture(fc);
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(HALF_W * 2 / 2, (FRONT - BACK) / 2);
    floorTex.colorSpace = THREE.SRGBColorSpace;
    floorTex.anisotropy = 4;
    const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92 });
    const floor = solid(V(-HALF_W, -1, BACK), V(HALF_W, 0, FRONT), floorMat);
    floor.receiveShadow = true;

    // Walls and a roof over it all
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x8c8a84, roughness: 0.95 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.7 });
    solid(V(-HALF_W - 1, 0, BACK - 1), V(-HALF_W, WALL_H, FRONT + 1), wallMat);
    solid(V(HALF_W, 0, BACK - 1), V(HALF_W + 1, WALL_H, FRONT + 1), wallMat);
    solid(V(-HALF_W, 0, BACK - 1), V(HALF_W, WALL_H, BACK), new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 0.98 }), 'wood');
    solid(V(-HALF_W, 0, FRONT), V(HALF_W, WALL_H, FRONT + 1), wallMat);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, FRONT - BACK), new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 1, side: THREE.DoubleSide }));
    roof.rotation.x = Math.PI / 2;
    roof.position.set(0, WALL_H, (FRONT + BACK) / 2);
    group.add(roof);
    // A yellow stripe along the foot of each wall
    for (const sx of [-1, 1]) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, FRONT - BACK), trimMat);
      s.position.set(sx * (HALF_W - 0.02), 0.15, (FRONT + BACK) / 2);
      group.add(s);
    }

    // The firing line, and painted distance bands downrange
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xd8b23a });
    const band = (z: number, w = 0.12): void => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2 - 0.4, w), lineMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(0, 0.006, z);
      group.add(m);
    };
    band(4, 0.25);
    for (const d of [10, 20, 30, 40]) {
      const z = 4 - d;
      band(z);
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const cg = c.getContext('2d')!;
      cg.fillStyle = '#d8b23a';
      cg.font = 'bold 96px sans-serif';
      cg.textAlign = 'center';
      cg.textBaseline = 'middle';
      cg.fillText(`${d}m`, 128, 68);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      for (const sx of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
        m.rotation.x = -Math.PI / 2;
        m.position.set(sx * (HALF_W - 2.5), 0.008, z + 0.8);
        group.add(m);
        // and on the wall, to be read from the line
        const w = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
        w.position.set(sx * (HALF_W - 0.03), 2.4, z);
        w.rotation.y = -sx * Math.PI / 2;
        group.add(w);
      }
    }

    // Cover downrange: crates (bullets go through) and concrete blocks (they don't)
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.85 });
    const blockMat = new THREE.MeshStandardMaterial({ color: 0x9d9a92, roughness: 0.95 });
    const crate = (x: number, z: number, s = 1.1, h = s): void => {
      const m = solid(V(x - s / 2, 0, z - s / 2), V(x + s / 2, h, z + s / 2), crateMat, 'wood');
      m.userData.pierce = true;
      colliders[colliders.length - 1].pierceable = true;
    };
    const block = (x: number, z: number, w = 2.4, h = 1.05, d = 0.6): void => {
      solid(V(x - w / 2, 0, z - d / 2), V(x + w / 2, h, z + d / 2), blockMat);
    };
    crate(-9, -8);
    crate(-9, -8, 0.8, 1.9);
    crate(8.5, -14);
    crate(9.6, -14.2, 1.1);
    block(-3.5, -17);
    block(4, -24);
    block(-10, -28);
    crate(11, -32, 1.3);
    crate(-4, -36, 1.2);
    block(0, -40, 4, 1.4);

    // Light: a cool fill, and a high warm key down the hall
    const hemi = new THREE.HemisphereLight(0xdfe6ef, 0x3a3630, 1.2);
    group.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff1dc, 1.6);
    sun.position.set(6, 14, 8);
    sun.target.position.set(0, 0, -16);
    group.add(sun, sun.target);
    // Strip lights along the roof, for the look of it
    const stripMat = new THREE.MeshBasicMaterial({ color: 0xfff6e2 });
    for (let z = FRONT - 4; z > BACK; z -= 8) {
      for (const x of [-8, 0, 8]) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.06, 3), stripMat);
        s.position.set(x, WALL_H - 0.05, z);
        group.add(s);
      }
    }
    return { group, colliders, shootables, glassPanes: [] };
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0x15171b);
    this.scene.fog = new THREE.Fog(0x15171b, 40, 90);
    this.level = this.buildLevel();
    this.scene.add(this.level.group);
    this.world = this.createPhysicsWorld(this.level.colliders);

    this.player = new FPSPlayer(V(0, 0, 7), 0, input, audio, bus);
    this.ragdollOnDeath(() => (this.launcherUp || this.v2Up || this.uzisOut || this.blasterOut ? null : this.arsenal.held.stow < 0.5 ? this.arsenal.active : null));
    this.scene.add(this.player.camera);
    this.particles = new ParticleManager(this.scene);
    this.flashPool = new MuzzleFlashPool(this.scene);
    Enemy.flashPool = this.flashPool;
    // (room for the slow deaths' blood: a man bleeding out across the floor leaves a hundred splashes)
    this.decals = new BloodDecalSystem(this.scene, { lit: true, max: 700 });
    this.setupTakedown();

    // All three guns, the quad-barrel on L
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
      ['pistol', 'shotgun', 'rifle'],
      'rifle'
    );
    this.arsenal.hasUzis = true;
    this.arsenal.hasBlaster = true;
    this.arsenal.grenades = Arsenal.MAX_GRENADES;

    // Deadbull (G)
    this.drink = new DrinkViewmodel(this.player.camera);
    this.drink.onEvent = (e, i) => {
      if (e === 'crack') audio.canCrack();
      else if (e === 'gulp') audio.gulp(i);
      else if (e === 'heal') this.player.healFull();
      else if (e === 'crush') audio.canCrush();
      else if (e === 'toss') this.dropCan(this.drink.tossPose());
    };
    // Drop kick (Q)
    this.dropKick = new DropKickViewmodel(this.player.camera);
    this.dropKick.onEvent = (e) => {
      if (e === 'launch') audio.kickWhoosh();
      else if (e === 'impact') {
        const victim = this.kickVictim?.alive ? this.kickVictim : this.kickTargetFrom(this.free());
        this.kickVictim = null;
        if (!victim) return;
        this.dropKick.hit = true;
        this.dropKickEnemy(victim);
      } else if (e === 'land') audio.backLanding();
      else if (e === 'up') audio.scuff();
      else if (e === 'done') {
        this.player.cinematic = false;
        this.endKickRun();
      }
    };

    // Drop kick V2 (Q, with Z on): the same contact, seen from outside, and a far bigger throw
    this.kickV2 = new DropKickV2(this.scene);
    this.kickV2.clampCam = (c) => {
      c.x = THREE.MathUtils.clamp(c.x, -HALF_W + 0.4, HALF_W - 0.4);
      c.z = THREE.MathUtils.clamp(c.z, BACK + 0.4, FRONT - 0.4);
      c.y = Math.min(c.y, WALL_H - 0.4);
    };
    this.kickV2.onEvent = (e) => {
      if (e === 'launch') audio.kickWhoosh();
      else if (e === 'impact') {
        const victim = this.kickVictim?.alive ? this.kickVictim : this.kickTargetFrom(this.free());
        this.kickVictim = null;
        if (!victim) return;
        this.kickV2.hit = true;
        this.dropKickV2Enemy(victim);
      } else if (e === 'land') audio.backLanding();
      else if (e === 'up') audio.scuff();
      else if (e === 'done') {
        this.player.cinematic = false;
        this.endKickRun();
      }
    };
    // Melee V2 (H, with O on)
    this.cutArms = new QuickMeleeV2Arms(this.player.camera);
    this.reacts = new RangeMeleeReact({
      world: this.world,
      halfW: HALF_W,
      back: BACK,
      front: FRONT,
      owned: (e) => this.blaster.owns(e),
      groan: (k) => audio.groan(k)
    });
    // Melee V3 (H, with V on)
    this.v3 = new RangeMeleeV3({
      player: this.player,
      audio,
      particles: this.particles,
      decals: this.decals,
      colliders: () => this.level.colliders,
      free: () => this.free(),
      kill: (e, point, dir, part, impulse) => {
        this.hp.delete(e);
        this.killEnemy(e, point, dir, true, part === 'head', part, impulse, { wound: false });
      },
      spatter: (point, dir, big) => this.spatter(point, dir, big),
      hitStop: (k, ms) => this.hitStop(k, ms),
      shake: (k) => (this.shake = Math.max(this.shake, k)),
      impact: (at, big) => {
        const s = at.clone().project(this.player.camera);
        this.impactFx.fire((s.x + 1) / 2, (1 - s.y) / 2, big);
      },
      bounds: { halfW: HALF_W, back: BACK, front: FRONT }
    });

    // The Uzis (5)
    this.uzis = new DualUziViewmodel(this.player.camera);
    this.scene.add(this.uzis.heat.smoke);

    // The launcher (4)
    this.launcher = new LauncherViewmodel(this.player.camera);
    this.launcher.onEvent = (e) => {
      if (e === 'reloadStart') audio.launcherReload(0.2);
    };
    this.launcher.refill();
    this.rockets = new Rockets(this.scene, this.particles, (a, b) => this.rocketHit(a, b));
    this.rockets.onBurst = (pos) => this.explode(pos, true);

    // Grenades (T)
    this.nadeVm = new GrenadeThrow(this.player.camera);
    this.nadeVm.onPin = () => audio.grenadePin();
    this.nadeVm.onRelease = (from) => {
      const v = this.player.camera.getWorldDirection(V()).multiplyScalar(14).add(V(0, 3.4, 0)).add(this.player.velocity);
      this.grenades.throw(from, v);
      audio.punchSwish();
    };
    this.grenades = new Grenades(this.scene, () => this.level.colliders);
    this.grenades.onExplode = (at) => this.explode(at, false);
    this.grenades.onBounce = (at) => audio.grenadeBounce(at.distanceTo(this.player.position));
    this.grenades.warm().forEach((o) => this.scene.add(o));

    // Shotgun Prototype V2 (7)
    this.v2 = new ShotgunV2Viewmodel(this.player.camera);
    this.v2.onPumpEvent = (e) => {
      if (e === 'back') audio.pumpBack();
      else if (e === 'eject') this.dropV2Shell();
      else if (e === 'forward') audio.pumpForward();
    };
    this.v2.onReloadEvent = (e) => {
      if (e === 'shellIn') {
        audio.shellIn();
        this.v2Shells = Math.min(V2_TUBE, this.v2Shells + 1);
      }
    };
    this.gore = new RangeGore({
      scene: this.scene,
      world: () => this.world,
      particles: () => this.particles,
      decals: () => this.decals,
      audio,
      spatter: (point, dir, big) => this.spatter(point, dir, big),
      floorAt: (p) => this.surfaceBelow(p, 6)?.point.y ?? 0,
      addDebris: (m, b) => this.addDebris(m, b)
    });

    this.blood = new RangeBlood({
      particles: () => this.particles,
      decals: () => this.decals,
      floorAt: (p) => this.surfaceBelow(p, 3)?.point.y ?? 0
    });
    this.deaths = new RangeDeaths({
      world: this.world,
      drunk: true,
      limbsLinger: true,
      halfW: HALF_W,
      back: BACK,
      front: FRONT,
      owned: (e) => this.blaster.owns(e),
      fall: (e, at, dir, part, impulse) => {
        e.die(at, dir, this.world, part, impulse, { wound: false });
        this.gore.afterDeath(e);
      },
      // (as loud as he is near: a man screaming across the hall is still a man screaming, just further off)
      voice: (e, kind, k) => {
        const near = THREE.MathUtils.clamp(1.25 - e.position.distanceTo(this.player.position) / 28, 0.15, 1);
        if (kind === 'scream') audio.enemyScream(k * near);
        else audio.groan(k * near);
      },
      wounded: (e, kind, box, local, out, hands) => this.blood.start(e, kind, box, local, out, hands),
      bleed: (at) => {
        const y = this.surfaceBelow(at, 3)?.point.y ?? 0;
        this.decals.place('blood', V(at.x, y + 0.012, at.z), V(0, 1, 0), 0.3 + Math.random() * 0.25);
      }
    });

    // The alien arms (6)
    this.blaster = new RangeBlaster({
      scene: this.scene,
      player: this.player,
      audio,
      particles: this.particles,
      decals: this.decals,
      uiRoot: this.ctx.uiRoot,
      shootables: () => this.level.shootables,
      dummies: () => this.enemies,
      kill: (e, point, dir, impulse, opts) => this.killEnemy(e, point, dir, true, false, 'torso', impulse, opts),
      spatter: (point, dir, big) => this.spatter(point, dir, big),
      surfaceBelow: (from, range) => this.surfaceBelow(from, range),
      hitMarker: () => bus.emit(Events.HitMarker, { lethal: false }),
      shake: (k) => (this.shake = Math.max(this.shake, k)),
      flash: (at, k) => this.flashPool.flash(at, k)
    });

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, this.player.maxHealth);
    this.hud.show();
    this.hud.setGrenades(this.arsenal.grenades);
    this.hud.setCounter('DUMMIES DOWN', 0);
    this.buildUi();
    if (TOUCH) {
      // The help starts folded on a phone (RANGE → HELP opens it): the screen's busy enough
      this.help.classList.add('min');
      const a = this.arsenal;
      const inHand = (k: string): boolean =>
        this.v2Up ? k === 'v2' : this.launcherUp ? k === 'rocket' : a.knifeWanted ? k === a.sideWant : k === a.wanted;
      this.touch = new RangeTouchControls(
        this.ctx.uiRoot,
        [
          {
            id: 'weapons',
            label: 'WEAPONS',
            items: [
              { label: 'PISTOL', code: 'Digit1', on: () => inHand('pistol') },
              { label: 'SHOTGUN V2', code: 'Digit2', on: () => inHand('shotgun') || inHand('quad') },
              { label: 'AK-47', code: 'Digit3', on: () => inHand('rifle') },
              { label: 'ROCKET', code: 'Digit4', on: () => inHand('rocket') },
              { label: 'UZIS', code: 'Digit5', on: () => inHand('uzis') },
              { label: 'ALIEN', code: 'Digit6', on: () => inHand('blaster') },
              { label: 'V2 (TEST)', code: 'Digit7', on: () => inHand('v2') },
              { label: 'QUAD ✚', code: 'KeyL', on: () => a.owns('quad') }
            ]
          },
          {
            id: 'drinks',
            label: 'DRINKS',
            items: [
              { label: 'FRENZY', act: () => Vending.quickDrink('frenzy') },
              { label: 'AMPED', act: () => Vending.quickDrink('amped') },
              { label: 'DEADBULL', code: 'KeyG' }
            ]
          },
          {
            id: 'range',
            label: 'RANGE',
            items: [
              { label: '+ DUMMY', code: 'KeyN', keep: true },
              { label: '+ ROW', code: 'KeyB', keep: true },
              { label: 'ARMOUR', code: 'KeyU', keep: true, on: () => this.armourMode },
              { label: 'SLOW DEATH', code: 'KeyY', keep: true, on: () => this.slowDeaths },
              { label: 'KICK V2', code: 'KeyZ', keep: true, on: () => this.kickV2Mode },
              { label: 'MELEE V2', code: 'KeyO', keep: true, on: () => this.meleeV2Mode },
              { label: 'MELEE V3', code: 'KeyV', keep: true, on: () => this.meleeV3Mode },
              { label: 'CLEAR', code: 'KeyK' },
              { label: 'RESET', code: 'KeyP' },
              { label: 'HELP', code: 'KeyI', on: () => !this.help.classList.contains('min') }
            ]
          }
        ],
        () => !this.ctx.engine.paused && !this.ctx.engine.loading && this.ctx.input.pointerLocked && this.player.alive && !this.player.cinematic,
        () => this.blasterOut && !this.launcherUp,
        () => this.help.classList.add('min')
      );
    }

    // A first lot to shoot at: a row at 15 m and three further back
    for (let i = 0; i < 5; i++) this.spawnDummy(V(-6 + i * 3, 0, -11));
    for (let i = 0; i < 3; i++) this.spawnDummy(V(-5 + i * 5, 0, -22));
    this.updateHelp();
    this.topUp();

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      }),
      bus.on(Events.PlayerDied, () => {
        this.dead = true;
      })
    );
    document.addEventListener('click', this.clickHandler);
    input.requestPointerLock();
  }

  exit(): void {
    for (const u of this.unsubs) u();
    document.removeEventListener('click', this.clickHandler);
    delete document.body.dataset.gun;
    this.hud.destroy();
    this.reticle.remove();
    this.v2Ret.destroy();
    this.impactFx.destroy();
    this.gore.reset();
    this.help.remove();
    this.rockets.dispose();
    this.blaster.dispose();
    this.touch?.destroy();
    this.grenades.clear();
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
  }

  private buildUi(): void {
    if (!document.getElementById('uzi-ret-css')) {
      const s = document.createElement('style');
      s.id = 'uzi-ret-css';
      s.textContent = `
        .uzi-ret{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:6;display:none}
        .uzi-ret.on{display:block}
        .uzi-ret i{position:absolute;border-radius:50%;border:2px solid rgba(255,255,255,.92);box-shadow:0 0 2px rgba(0,0,0,.9),inset 0 0 2px rgba(0,0,0,.9);transition:border-color .06s}
        .uzi-ret i.hot{border-color:#ffc878}
        .uzi-ret i.hit{border-color:#ff3131;box-shadow:0 0 6px #ff3131,inset 0 0 3px rgba(255,49,49,.6)}
        body[data-gun="uzi"] .crosshair{display:none}`;
      document.head.appendChild(s);
    }
    if (!document.getElementById('range-css')) {
      const s = document.createElement('style');
      s.id = 'range-css';
      s.textContent = `
        .range-help{position:absolute;right:18px;top:18px;z-index:6;pointer-events:none;
          font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#e9e4d6;background:rgba(10,11,14,.62);
          border:1px solid rgba(216,178,58,.5);border-radius:6px;padding:10px 14px;letter-spacing:.04em;white-space:pre}
        .range-help b{color:#d8b23a;font-weight:700}
        body[data-gun="alien"] .crosshair{display:none}
        body.touch .range-help{top:10px;right:auto;left:calc(150px + env(safe-area-inset-left));max-width:min(340px, calc(100vw - 470px));white-space:pre-wrap;font-size:10px;line-height:1.35;padding:6px 10px}
        @media (max-height:620px){.range-help{font-size:10px;line-height:1.3;padding:6px 10px}}
        .range-help.min .rh-body{display:none}`;
      document.head.appendChild(s);
    }
    const r = document.createElement('div');
    r.className = 'uzi-ret';
    r.innerHTML = '<i></i>';
    this.ctx.uiRoot.appendChild(r);
    this.reticle = r;
    this.ring = r.querySelector('i')!;
    this.v2Ret = new ParenCrosshair(this.ctx.uiRoot);
    this.impactFx = new ImpactFrame(this.ctx.uiRoot);
    const h = document.createElement('div');
    h.className = 'range-help';
    this.ctx.uiRoot.appendChild(h);
    this.help = h;
    this.updateHelp();
  }

  private updateHelp(): void {
    const quad = this.arsenal.owns('quad') ? 'QUAD-BARREL on 2 as well (2 again swaps; P takes it back)' : 'SHOTGUN V2';
    const count = `KILLS  ${this.kills}   STANDING  ${this.enemies.filter((e) => e.alive).length}`;
    if (TOUCH) {
      // (the buttons say what they do: this is just what isn't on them)
      this.help.innerHTML =
        `<b>TESTING RANGE</b>\n<span class="rh-body">` +
        `WEAPONS · DRINKS · RANGE: trays on the left\n` +
        `Uzis: FIRE shoots both\nAlien arms: FIRE grabs (hold, swing),\n  ACID spits\n` +
        `PROTO V2: shotgun prototype, limbs come off\nARMOUR: new dummies plated (${this.armourMode ? 'ON' : 'OFF'})\n` +
        `SLOW DEATH: shot, 2 in 5 clutch it and stagger (arm/leg: all, longer); V2 leg off, they crawl (${this.slowDeaths ? 'ON' : 'OFF'})\n` +
        `KICK V2: full-body tuck-and-fire drop kick (${this.kickV2Mode ? 'ON' : 'OFF'})\n` +
        `MELEE V2: knife cuts, a fall for each (${this.meleeV2Mode ? 'ON' : 'OFF'})\n` +
        `MELEE V3: uppercut him up or side-punch him into a flip, then punch or kick him away (${this.meleeV3Mode ? 'ON' : 'OFF'})\n` +
        `Shotgun now: ${quad}\n\n${count}</span>`;
      return;
    }
    this.help.innerHTML =
      `<b>TESTING RANGE</b>   [I] hide\n` +
      `<span class="rh-body">` +
      `<b>N</b>  dummy at crosshair\n<b>B</b>  row of 5 at crosshair\n<b>K</b>  clear the range\n` +
      `<b>L</b>  quad-barrel shotgun (now: ${quad})\n<b>P</b>  reset the range\n\n` +
      `<b>1-3</b> pistol · shotgun V2 (and the quad, L) · AK\n<b>4</b>  rocket launcher\n<b>5</b>  dual Uzis\n` +
      `<b>6</b>  alien arms: LMB grab · RMB acid\n` +
      `<b>7</b>  SHOTGUN PROTOTYPE V2\n<b>U</b>  armoured dummies (now: ${this.armourMode ? 'ON' : 'OFF'})\n` +
      `<b>Y</b>  slow deaths: 2 in 5 clutch the wound, stagger, drop (an arm or leg: every one, slower); V2 leg off: crawl (now: ${this.slowDeaths ? 'ON' : 'OFF'})\n` +
      `<b>T</b>  grenade (unlimited)\n<b>G</b>  Deadbull (unlimited)\n<b>J</b>  drink wheel: Frenzy / Amped\n` +
      `<b>Q</b>  drop kick   <b>F</b> takedown\n<b>H</b>  quick melee\n` +
      `<b>Z</b>  drop kick V2: full body, tuck and fire (now: ${this.kickV2Mode ? 'ON' : 'OFF'})\n` +
      `<b>O</b>  quick melee V2: knife cuts, a fall for each (now: ${this.meleeV2Mode ? 'ON' : 'OFF'})\n` +
      `<b>V</b>  melee V3: H uppercuts him into the air, or side-punches him into a tucked flip (he comes along with you), then a side punch, backfist, uppercut or front kick sends him off (now: ${this.meleeV3Mode ? 'ON' : 'OFF'})\n\n` +
      `${count}</span>`;
  }


  // -------------------------------------------------------------- dummies

  private spawnDummy(at: THREE.Vector3): Enemy | null {
    // Keep them on the floor and off the walls
    at.x = THREE.MathUtils.clamp(at.x, -HALF_W + 0.8, HALF_W - 0.8);
    at.z = THREE.MathUtils.clamp(at.z, BACK + 0.8, FRONT - 0.8);
    at.y = 0;
    const to = (this.player?.position ?? V(0, 0, 7)).clone().sub(at);
    const yaw = Math.atan2(to.x, to.z);
    const e = new Enemy(at, yaw, this.dummyN++, { name: `DUMMY ${this.dummyN}` });
    if (this.armourMode) {
      e.wearArmour();
      this.hp.set(e, ARMOURED_HP);
    }
    this.scene.add(e.root);
    this.enemies.push(e);
    for (const part of e.parts) this.level.shootables.push(part);
    return e;
  }

  /** Where the crosshair meets the floor (or something on it), within 60 m. */
  private aimPoint(): THREE.Vector3 | null {
    const cam = this.player.camera;
    const dir = cam.getWorldDirection(V());
    const from = cam.getWorldPosition(V());
    this.raycaster.set(from, dir);
    this.raycaster.far = 60;
    const hit = this.raycaster.intersectObjects(this.level.shootables, false).find((h) => h.distance > 1);
    let p: THREE.Vector3;
    if (hit) p = hit.point.clone().addScaledVector(dir, -0.6);
    else if (dir.y < -0.01) p = from.clone().addScaledVector(dir, -from.y / dir.y);
    else p = from.clone().addScaledVector(dir.setY(0).normalize(), 15);
    if (p.distanceTo(this.player.position) < 2) return null;
    return p;
  }

  private dropBody(e: Enemy): void {
    this.gore.dropFor(e);
    this.hp.delete(e);
    e.removeCorpse();
    const parts = new Set<THREE.Object3D>(e.parts);
    this.level.shootables = this.level.shootables.filter((o) => !parts.has(o));
    this.pooled.delete(e);
  }

  private clearRange(): void {
    if (this.inTakedown || this.kicking) return;
    this.blaster.reset();
    this.deaths.reset();
    this.blood.reset();
    this.reacts.reset();
    this.v3.reset();
    for (const e of [...this.enemies, ...this.corpses]) this.dropBody(e);
    this.gore.reset();
    this.enemies = [];
    this.corpses = [];
    this.ctx.audio.uiBeep(false);
  }

  /** The dummies nothing else has hold of: the knife's and the boot's to take. */
  private free(): Enemy[] {
    return this.enemies.filter((e) => !this.blaster.owns(e) && !this.deaths.has(e) && !this.reacts.has(e) && !this.v3.owns(e));
  }

  private updateDummies(dt: number): void {
    for (const e of this.enemies) {
      if (e.alive && !e.beingExecuted && !this.blaster.owns(e) && !this.deaths.has(e) && !this.reacts.has(e) && !this.v3.owns(e)) e.faceToward(this.player.position, dt, 3);
      e.update(dt);
    }
    // The dead moved on to the corpse list; settled ones get their pool
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.alive) continue;
      this.enemies.splice(i, 1);
      this.corpses.push(e);
    }
    for (const c of this.corpses) {
      if (!c.settled) c.update(dt);
      else if (!this.pooled.has(c)) {
        this.pooled.add(c);
        this.poolUnder(c);
      }
    }
    while (this.corpses.length > MAX_CORPSES) this.dropBody(this.corpses.shift()!);
  }

  protected killEnemy(
    enemy: Enemy,
    point: THREE.Vector3,
    dir: THREE.Vector3,
    byPlayer: boolean,
    headshot: boolean,
    hitPart = 'torso',
    impulseScale = 1,
    opts: { wound?: boolean; keepWeapon?: boolean } = {}
  ): void {
    if (!enemy.alive) return;
    const { audio, bus } = this.ctx;
    // Already dying on his feet (a slow death, or going down off the knife): this finishes him where he is
    if (this.deaths.has(enemy) || this.reacts.has(enemy)) {
      this.deaths.forget(enemy);
      this.reacts.forget(enemy);
      enemy.ragdollFromPose = true;
      enemy.ragdollKeepBends = true;
      enemy.die(point, dir, this.world, hitPart, impulseScale, opts);
      this.gore.afterDeath(enemy);
      if (opts.wound !== false) {
        audio.fleshHit();
        this.spatter(point, dir, true);
      }
      if (byPlayer) bus.emit(Events.HitMarker, { lethal: true });
      return;
    }
    // Slow deaths: a round (nothing heavier, nothing the arms have hold of, not the knife), and two in five he walks a
    // little way with it — every time, if it's only an arm or a leg it's gone into
    const limb = hitPart === 'arm' || hitPart === 'leg';
    const slow =
      this.slowDeaths &&
      opts.wound !== false &&
      !headshot &&
      impulseScale <= 1.3 &&
      !this.v2Shot &&
      !Volley.hits &&
      !this.blaster.owns(enemy) &&
      !enemy.beingExecuted &&
      !this.inTakedown &&
      (limb || this.slowNext()) &&
      this.deaths.start(enemy, point, dir, hitPart);
    if (!slow) enemy.die(point, dir, this.world, hitPart, impulseScale, opts);
    this.scoreKill(enemy, point, dir, byPlayer, headshot, opts.wound !== false);
  }

  /** A dummy down (or as good as): the blood and the sound of it, the count, the marker. */
  private scoreKill(enemy: Enemy, point: THREE.Vector3, dir: THREE.Vector3, byPlayer: boolean, headshot: boolean, wound: boolean): void {
    const { audio, bus } = this.ctx;
    if (wound) {
      audio.fleshHit();
      this.spatter(point, dir, true);
    }
    this.kills++;
    if (byPlayer) {
      audio.killConfirm();
      bus.emit(Events.HitMarker, { lethal: true });
    }
    bus.emit(Events.EnemyKilled, { name: enemy.name, remaining: 0, headshot, by: 'RAVI' });
    this.hud.setCounter('DUMMIES DOWN', this.kills);
    this.updateHelp();
  }

  /**
   * A round into a living dummy. Plain ones go down to anything, as they
   * always have here. An armoured one (U) has hit points, and plates over
   * his chest and head that take some of each round — as in the HQ.
   * Prototype V2's pellets are only counted here: the shot is settled once
   * they've all landed (v2Settle).
   */
  protected absorbHit(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, shooter: Enemy | null, part: string): boolean {
    if (shooter !== null) return false;
    if (this.v2Shot) {
      this.v2Shot.push({ e, part, point: point.clone(), cut: this.gore.cutAt(e, point, part) });
      return true;
    }
    const hp = this.hp.get(e);
    if (hp === undefined || this.reacts.has(e)) return false;
    const head = part === 'head';
    const plated = head || part === 'torso';
    const gun = this.uziFiring ? 'uzi' : this.arsenal.firing;
    let dmg = (GUN_DAMAGE[part] ?? GUN_DAMAGE.torso) * (GUN_SCALE[gun] ?? 1);
    if (plated) dmg *= head ? ARMOUR_LETS.head : ARMOUR_LETS.torso;
    const left = hp - dmg;
    this.hp.set(e, left);
    if (left <= 0) return false;
    this.armourHitFx(e, point, dir, plated);
    return true;
  }

  private armourHitFx(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, plated: boolean): void {
    const { audio, bus } = this.ctx;
    if (plated) {
      this.particles.concreteChips(point, dir.clone().negate(), 0x6e747c);
      this.particles.electricSparks(point, 3);
      audio.armourHit(point.distanceTo(this.player.position));
    } else {
      this.particles.bloodSpray(point, dir, false, -1);
      audio.fleshHit();
    }
    bus.emit(Events.HitMarker, { lethal: false });
    e.flinch(1);
  }

  // -------------------------------------------------------------- drop kick V2 and melee V2

  /**
   * Drop kick V2's contact: the boots on his chest as the first kick's, but
   * the ragdoll let off its leash and thrown about twice as far and higher —
   * he goes most of the way down the hall.
   */
  private dropKickV2Enemy(enemy: Enemy): void {
    const { audio, bus } = this.ctx;
    const chest = enemy.position.clone();
    chest.y += 1.27;
    const fwd = this.player.forwardDir();
    const boot = fwd.clone().multiplyScalar(0.547);
    boot.y = 0.837;
    this.killEnemy(enemy, chest, boot, true, false, 'torso', 1.6, { wound: false });
    enemy.unleash(1.4, 22);
    enemy.launch(V(fwd.x * 13.5, 6.8, fwd.z * 13.5));
    audio.kickImpact();
    audio.punchImpact(true);
    bus.emit(Events.Sound, { position: enemy.position.clone(), radius: 12, kind: 'impact' });
    this.particles.concreteChips(chest, fwd.clone().negate(), 0x8a8478);
    this.hitStop(0.05, 110);
  }

  /** The world near enough still for a moment, on the wall clock. */
  private hitStop(scale: number, ms: number): void {
    const eng = this.ctx.engine;
    if (eng.timeScale !== 1) return;
    this.stopScale = scale;
    eng.timeScale = scale;
    this.stopUntil = performance.now() + ms;
  }

  private endHitStop(): void {
    if (!this.stopUntil || performance.now() < this.stopUntil) return;
    const eng = this.ctx.engine;
    if (eng.timeScale === this.stopScale) eng.timeScale = 1;
    this.stopUntil = 0;
  }

  private startCut(): void {
    let i = Math.floor(Math.random() * CUTS.length);
    if (i === this.cutLast) i = (i + 1 + Math.floor(Math.random() * (CUTS.length - 1))) % CUTS.length;
    this.cutLast = i;
    this.cut = CUTS[i];
    this.cutArms.play(this.cut);
    this.cutT = 0;
    this.cutStruck = false;
    this.ctx.audio.knifeSlash();
  }

  private updateCut(dt: number): void {
    this.cutT += dt;
    if (!this.cutStruck && this.cutT >= CUT_IMPACT_T) {
      this.cutStruck = true;
      this.strikeCut();
    }
    this.cutArms.update(dt);
    if (!this.cutArms.busy) {
      this.cutT = -1;
      this.cut = null;
    }
  }

  /** Whoever's in front of him within an arm and a blade (two at most, nearest first) goes down the cut's way. */
  private strikeCut(): void {
    const c = this.cut;
    if (!c) return;
    const { audio } = this.ctx;
    const p = this.player;
    const fwd = p.forwardDir();
    const cone = Math.cos(THREE.MathUtils.degToRad(52));
    const hits: { e: Enemy; d: number }[] = [];
    for (const e of this.free()) {
      if (!e.alive || e.beingExecuted || !e.root.visible) continue;
      const to = e.position.clone().sub(p.position);
      if (Math.abs(to.y) > 1.4) continue;
      to.y = 0;
      const d = to.length();
      if (d > 2.5) continue;
      if (d > 0.25 && to.normalize().dot(fwd) < cone) continue;
      hits.push({ e, d });
    }
    hits.sort((a, b) => a.d - b.d);
    if (!hits.length) return;
    const yaw = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), p.yaw);
    const push = c.push.clone().applyQuaternion(yaw).normalize();
    for (const { e } of hits.slice(0, 2)) {
      const at = e.position.clone();
      at.y += c.part === 'head' ? 1.55 : c.react === 'gut' ? 1.05 : 1.28;
      if (this.reacts.start(e, c.react, push, p.position)) {
        this.hp.delete(e);
        this.countKill(e, c.part === 'head');
      } else this.killEnemy(e, at, push.clone(), true, c.part === 'head', c.part, 1.5, { wound: false });
      // Blood along the cut (not a cloud of it: you want to see him go down)
      this.spatter(at, push.clone(), false);
    }
    audio.bladeHit();
    CameraFX.kick('shotgun');
    this.hitStop(0.08, 70);
  }

  /** The score for a man going down off the knife (he's still on his feet: die() comes at the end of his fall). */
  private countKill(e: Enemy, headshot: boolean): void {
    const { audio, bus } = this.ctx;
    this.kills++;
    audio.killConfirm();
    bus.emit(Events.HitMarker, { lethal: true });
    bus.emit(Events.EnemyKilled, { name: e.name, remaining: 0, headshot, by: 'RAVI' });
    this.hud.setCounter('DUMMIES DOWN', this.kills);
    this.updateHelp();
  }

  // -------------------------------------------------------------- Prototype V2

  /** The pattern's radius right now (rad): what the brackets frame and the pellets fill. */
  private get v2Spread(): number {
    const p = this.player;
    const move = Math.min(1, p.currentSpeed / 6.6) * 0.008;
    return (V2_SPREAD + V2_BLOOM * this.v2Bloom + move) * (1 - 0.3 * this.v2.aimBlend);
  }

  private fireV2(): void {
    const { audio, bus } = this.ctx;
    const p = this.player;
    this.v2.fire();
    this.v2Shells--;
    this.v2Cd = V2_COOLDOWN;
    audio.shotgunBlast();
    audio.shotgunBlast();
    bus.emit(Events.ShotFired, { gun: 'shotgun' });
    const cam = p.camera;
    cam.updateMatrixWorld(true);
    const fwd = cam.getWorldDirection(V());
    const right = V().setFromMatrixColumn(cam.matrixWorld, 0).normalize();
    const up = V().setFromMatrixColumn(cam.matrixWorld, 1).normalize();
    const eye = p.eyePosition();
    const muzzle = this.v2.muzzleWorld(V());
    this.particles.barrelSmoke(muzzle, fwd);
    this.particles.muzzleFlash(muzzle, fwd);
    this.flashPool.flash(muzzle, 9);
    const R = this.v2Spread;
    this.v2Shot = [];
    this.v2Corpse = [];
    for (let i = 0; i < V2_PELLETS; i++) {
      // Evenly over the disc the brackets frame: a ring of them and the rest scattered inside
      const a = (i / V2_PELLETS) * Math.PI * 2 + Math.random() * 0.45;
      const r = R * (i % 2 === 0 ? 0.78 + Math.random() * 0.22 : Math.sqrt(Math.random()) * 0.85);
      const dir = fwd
        .clone()
        .addScaledVector(right, Math.tan(r) * Math.cos(a))
        .addScaledVector(up, Math.tan(r) * Math.sin(a))
        .normalize();
      // A pellet into a body already down: noted, so it can take a limb off him too
      this.raycaster.set(eye, dir);
      this.raycaster.far = 40;
      const first = this.raycaster.intersectObjects(this.level.shootables, false).find((h) => h.distance > 0.02);
      const dead = first?.object.userData.enemy as Enemy | undefined;
      if (first && dead && !dead.alive) {
        const part = (first.object.userData.part as string) ?? 'torso';
        this.v2Corpse.push({ e: dead, point: first.point.clone(), cut: this.gore.cutAt(dead, first.point, part) });
      }
      const end = this.castBullet(eye, dir, null);
      if (i % 2 === 0) this.particles.tracer(muzzle, end);
    }
    this.v2Settle(eye, fwd);
    // Felt: the camera thrown about hard, the view kicked up
    CameraFX.kick('quad');
    CameraFX.kick('quad');
    this.shake = Math.max(this.shake, 0.95);
    p.pitch += 0.014 + Math.random() * 0.006;
    p.yaw += (Math.random() - 0.5) * 0.008;
    this.v2Bloom = 1;
  }

  /** Every pellet has landed: who that killed, what came off, how far they went. */
  private v2Settle(eye: THREE.Vector3, fwd: THREE.Vector3): void {
    const hits = this.v2Shot ?? [];
    this.v2Shot = null;
    const anyHit = hits.length > 0 || this.v2Corpse.length > 0;
    let anyKill = false;
    const byEnemy = new Map<Enemy, typeof hits>();
    for (const h of hits) {
      const l = byEnemy.get(h.e) ?? [];
      l.push(h);
      byEnemy.set(h.e, l);
    }
    for (const [e, list] of byEnemy) {
      if (!e.alive) continue;
      const dist = e.position.distanceTo(eye);
      const fall = THREE.MathUtils.clamp(1.3 - dist / 40, 0.5, 1);
      const armoured = this.hp.has(e);
      let dmg = 0;
      for (const h of list) dmg += (V2_DAMAGE[h.part] ?? V2_DAMAGE.torso) * fall * (armoured ? V2_VS_ARMOUR : 1);
      const hp = this.hp.get(e);
      const dir = list.reduce((d, h) => d.add(h.point.clone().sub(eye).normalize()), V()).normalize();
      const n = list.length;
      if (hp === undefined || dmg >= hp) {
        // Down, and thrown: the pellet that found the head if one did, else the one nearest his middle
        const main = list.find((h) => h.part === 'head') ?? list.find((h) => h.part === 'torso') ?? list[0];
        // Slow deaths: a leg taken clean off him (and nothing in his head) — two in five, he's down on his face, crawling (else it's the end of him)
        if (this.slowDeaths && !this.deaths.has(e) && !this.reacts.has(e) && !this.blaster.owns(e) && !list.some((h) => h.part === 'head')) {
          const legs = new Map<string, { n: number; point: THREE.Vector3 }>();
          for (const h of list) {
            if (!h.cut || !h.cut.includes('Leg_')) continue;
            const c = legs.get(h.cut) ?? { n: 0, point: h.point };
            c.n++;
            legs.set(h.cut, c);
          }
          const off = [...legs].sort((a, b) => b[1].n - a[1].n).find(([, c]) => c.n >= 2 || dist < 8);
          if (off && this.crawlNext() && this.gore.severAlive(e, off[0], off[1].point, dir, 0.8 + 0.2 * off[1].n * fall) && this.deaths.crawl(e, dir)) {
            this.scoreKill(e, off[1].point, dir, true, false, true);
            anyKill = true;
            continue;
          }
        }
        this.killEnemy(e, main.point, dir, true, main.part === 'head', main.part, 1.8 + 0.12 * n * fall);
        const flat = V(dir.x, 0, dir.z).normalize();
        const k = (2 + n * 0.45) * fall;
        e.launch(V(flat.x * k, 1 + k * 0.25, flat.z * k));
        e.unleash(0.8, 12);
        anyKill = true;
        // What came off him: a limb two pellets found, or one close in
        const cuts = new Map<string, { n: number; point: THREE.Vector3 }>();
        for (const h of list) {
          if (!h.cut) continue;
          const c = cuts.get(h.cut) ?? { n: 0, point: h.point };
          c.n++;
          cuts.set(h.cut, c);
        }
        for (const [cut, c] of cuts) {
          if (c.n >= 2 || dist < 8) this.gore.sever(e, cut, c.point, dir, 0.8 + 0.2 * c.n * fall);
        }
        if (cuts.size === 0 && n >= 5 && dist < 10) {
          // A torso full of it at close range: a mist and a big spray out of the back
          this.particles.bloodMist(main.point, dir, true, this.surfaceBelow(main.point, 6)?.point.y ?? 0);
          this.spatter(main.point.clone().addScaledVector(dir, 0.2), dir, true);
        }
      } else {
        this.hp.set(e, hp - dmg);
        const plated = list.some((h) => h.part === 'torso' || h.part === 'head');
        this.armourHitFx(e, list[0].point, dir, plated);
        if (list.some((h) => h.part !== 'torso' && h.part !== 'head')) this.spatter(list[0].point, dir, false);
        // Shoved back a step by it
        const flat = V(dir.x, 0, dir.z).normalize().multiplyScalar(Math.min(0.6, 0.05 * n * fall + 0.1));
        const at = e.root.position.add(flat);
        at.x = THREE.MathUtils.clamp(at.x, -HALF_W + 0.8, HALF_W - 0.8);
        at.z = THREE.MathUtils.clamp(at.z, BACK + 0.8, FRONT - 0.8);
        e.flinch(1);
      }
    }
    // Bodies already down: a limb two pellets found comes off
    const corpseCuts = new Map<string, { e: Enemy; n: number; point: THREE.Vector3 }>();
    for (const h of this.v2Corpse) {
      if (!h.cut) continue;
      const key = `${h.e.name}|${h.cut}`;
      const c = corpseCuts.get(key) ?? { e: h.e, n: 0, point: h.point };
      c.n++;
      corpseCuts.set(key, c);
    }
    for (const [key, c] of corpseCuts) {
      const dist = c.point.distanceTo(eye);
      if (c.n >= 2 || dist < 6) this.gore.sever(c.e, key.split('|')[1], c.point, fwd, 0.7);
    }
    this.v2Corpse = [];
    if (anyKill) this.v2Ret.flash('kill');
    else if (anyHit) this.v2Ret.flash('hit');
  }

  /** The spent hull out of the port, as the pump gun throws its own. */
  private dropV2Shell(): void {
    const { position, direction } = this.v2.ejectedShellPose();
    const hull = new THREE.Group();
    hull.add(new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.0105, 0.05, 8), new THREE.MeshStandardMaterial({ color: 0xb32222, roughness: 0.6 })));
    const brass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0115, 0.0115, 0.013, 8),
      new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35 })
    );
    brass.position.y = -0.028;
    hull.add(brass);
    hull.position.copy(position);
    const body = new CANNON.Body({
      mass: 0.04,
      shape: new CANNON.Box(new CANNON.Vec3(0.011, 0.032, 0.011)),
      position: new CANNON.Vec3(position.x, position.y, position.z),
      linearDamping: 0.05,
      collisionFilterGroup: 4,
      collisionFilterMask: 1
    });
    const sp = 2.6 + Math.random() * 0.8;
    body.velocity.set(direction.x * sp, direction.y * sp, direction.z * sp);
    body.angularVelocity.set((Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
    this.addDebris(hull, body);
  }

  private v2Reload(): void {
    if (this.v2Shells < V2_TUBE && !this.v2.pumping && !this.player.sprinting && this.v2.startReload(V2_TUBE - this.v2Shells)) this.player.aiming = false;
  }

  /** The trigger and R, with V2 up. */
  private updateV2Fire(dt: number, can: boolean): void {
    const { input, audio } = this.ctx;
    this.v2Cd -= dt;
    const clicked = input.consumeClick();
    if (!can) return;
    if (clicked && this.v2.reloading && this.v2Shells > 0) this.v2.cancelReload();
    else if (clicked && !this.v2.reloading && !this.v2.pumping && this.v2Cd <= 0 && !this.player.sprinting) {
      if (this.v2Shells > 0) this.fireV2();
      else {
        audio.dryFire();
        this.v2Reload();
      }
    }
    if (input.wasPressed('KeyR')) this.v2Reload();
    // Dry after the pump's come home: straight into the shells
    if (this.v2Shells === 0 && !this.v2.pumping && !this.v2.reloading) this.v2Reload();
  }

  // -------------------------------------------------------------- explosions

  /** A rocket's flight a→b: the first thing it meets — a wall, a crate, a dummy. */
  private rocketHit(a: THREE.Vector3, b: THREE.Vector3): { t: number; direct: boolean } | null {
    let best = 2;
    const d = b.clone().sub(a);
    const len = d.length();
    if (len < 1e-6) return null;
    const ray = new THREE.Ray(a, d.divideScalar(len));
    const p = V();
    const test = (box: THREE.Box3): void => {
      if (box.containsPoint(a)) return;
      if (ray.intersectBox(box, p)) {
        const t = p.distanceTo(a) / len;
        if (t < best) best = t;
      }
    };
    for (const c of this.level.colliders) if (!c.disabled && c.box.max.y > 0.05) test(c.box);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const c = e.position;
      test(new THREE.Box3(V(c.x - 0.35, c.y, c.z - 0.35), V(c.x + 0.35, c.y + 1.8, c.z + 0.35)));
    }
    return best <= 1 ? { t: best, direct: false } : null;
  }

  /** A rocket or a grenade going off: the dummies near it thrown, those further out flinching. Ravi is never hurt here. */
  private explode(pos: THREE.Vector3, big: boolean): void {
    const at = pos.clone();
    if (at.y < 0.3) at.y = 0.3;
    this.particles.explosion(at, big ? 4 : 3.2);
    this.particles.sparks(at, V(0, 1, 0), big ? 30 : 18);
    const dist = at.distanceTo(this.player.camera.position);
    this.ctx.audio.explosion(dist);
    this.shake = Math.max(this.shake, THREE.MathUtils.clamp((big ? 1.3 : 1) - dist / 40, 0, 1));
    this.decals.place('pool', V(at.x, 0.01, at.z), V(0, 1, 0), big ? 2 : 1.6);
    const kill = big ? ROCKET_KILL : NADE_KILL;
    for (const e of [...this.enemies]) {
      if (!e.alive || e.beingExecuted) continue;
      const d = Math.hypot(e.position.x - at.x, e.position.z - at.z);
      if (d > kill * 1.6) continue;
      if (d > kill) {
        e.flinch(1);
        continue;
      }
      const away = V(e.position.x - at.x, 0, e.position.z - at.z);
      if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
      away.normalize();
      const chest = e.position.clone().setY(e.position.y + 1.2);
      this.killEnemy(e, chest, away.clone().setY(0.6).normalize(), true, false, 'torso', 2.4, { wound: false });
      const k = (1 - d / kill) * (big ? 9 : 7) + 2;
      e.launch(V(away.x * k, 3 + k * 0.5, away.z * k));
    }
  }

  private fireRocket(): void {
    if (!this.launcher.fire()) return;
    const from = this.launcher.muzzleWorld(V());
    const cam = this.player.camera;
    const fwd = cam.getWorldDirection(V());
    this.raycaster.set(cam.getWorldPosition(V()), fwd);
    this.raycaster.far = 200;
    const hit = this.raycaster.intersectObjects(this.level.shootables, false).find((h) => h.distance > 1.5);
    const target = hit ? hit.point : cam.getWorldPosition(V()).addScaledVector(fwd, 150);
    const dir = target.clone().sub(from).normalize();
    this.rockets.fire(from.clone().addScaledVector(dir, 0.3), dir, 68);
    this.ctx.audio.rocketLaunch(0);
    this.flashPool.flash(from, 25);
    this.particles.muzzleFlash(from, dir);
    const rear = this.launcher.rearWorld(V());
    const back = dir.clone().negate();
    for (let i = 0; i < 3; i++) this.particles.tyreSmoke(rear, back, 1.2);
    this.particles.sparks(rear, back, 10);
    this.shake = Math.max(this.shake, 0.35);
  }

  // -------------------------------------------------------------- the Uzis

  private get blasterOut(): boolean {
    return !this.launcherUp && this.arsenal.knifeActive && this.arsenal.side === 'blaster';
  }

  private get uzisOut(): boolean {
    return !this.launcherUp && this.arsenal.knifeActive && this.arsenal.side === 'uzis';
  }

  private later(s: number, fn: () => void): void {
    this.timers.push({ at: this.t + s, fn });
  }

  private updateAmmoHud(): void {
    this.hud.setAmmoPair(this.ammo.l, this.ammo.r, UZI_MAG, this.uzis.reloadT >= 0, 'R RELOADS BOTH');
  }

  private dryClick(s: UziSide): void {
    this.ctx.audio.dryFire();
    this.uzis.dry(s);
    this.cd[s] = Math.max(this.cd[s], 0.2);
  }

  /** LMB the left Uzi, RMB the right: as in Level 17. */
  private updateUzis(dt: number, canFire: boolean): void {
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
    // (a phone has one FIRE button, and AIM is a toggle there: FIRE is both guns)
    const want: Record<UziSide, boolean> = { l: canFire && input.mouseHeld, r: canFire && (TOUCH ? input.mouseHeld : input.rightHeld) };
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
        this.fireUzi(s);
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

  private fireUzi(s: UziSide): void {
    const p = this.player;
    const { audio } = this.ctx;
    this.uzis.fire(s);
    CameraFX.kick('uzi');
    this.retFlash[s] = 1;
    this.ammo[s]--;
    const sp = 0.01 + this.heat * 0.035 + Math.min(1, p.currentSpeed / 6.6) * 0.025;
    const dir = p.camera.getWorldDirection(V());
    dir.x += (Math.random() - 0.5) * sp * 2;
    dir.y += (Math.random() - 0.5) * sp * 2;
    dir.z += (Math.random() - 0.5) * sp * 2;
    dir.normalize();
    this.impactDust = true;
    this.uziFiring = true;
    const end = this.castBullet(p.eyePosition(), dir, null);
    this.uziFiring = false;
    this.impactDust = false;
    const muzzle = this.uzis.muzzleWorld(s);
    if (this.ammo[s] % 2 === 0) this.particles.tracer(muzzle, end, 0xffd9a0);
    this.flashPool.flash(muzzle, 4);
    audio.uziShot(s === 'l' ? -0.4 : 0.4);
    p.pitch += 0.0022 + Math.random() * 0.0012;
    p.yaw += (s === 'l' ? 1 : -1) * 0.0007 + (Math.random() - 0.5) * 0.0012;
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

  // -------------------------------------------------------------- the frame

  /** Never runs out: grenades, Deadbull, the vending drinks and the money for more. */
  private topUp(): void {
    const a = this.arsenal;
    if (a.grenades < Arsenal.MAX_GRENADES) {
      a.grenades = Arsenal.MAX_GRENADES;
      this.hud.setGrenades(a.grenades);
    }
    if (Supplies.deadbull < 9) Supplies.deadbull = 9;
    if (Vending.drinks.frenzy < 9) Vending.drinks.frenzy = 9;
    if (Vending.drinks.amped < 9) Vending.drinks.amped = 9;
    if (Vending.credits < 99) Vending.credits = 99;
  }

  update(dt: number, _time: number): void {
    const { input, audio } = this.ctx;
    const p = this.player;
    const a = this.arsenal;
    this.t += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      if (this.timers[i].at > this.t) continue;
      const fn = this.timers[i].fn;
      this.timers.splice(i, 1);
      fn();
    }
    if (p.alive && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    const free = p.alive && input.pointerLocked;
    this.topUp();

    // ---- The range's own keys
    if (free && !this.inTakedown && !this.kicking && !this.v3.busy) {
      if (input.wasPressed('KeyN')) {
        const at = this.aimPoint();
        if (at && this.spawnDummy(at)) audio.uiBeep(true);
        this.updateHelp();
      }
      if (input.wasPressed('KeyB')) {
        const at = this.aimPoint();
        if (at) {
          const side = V(-Math.cos(p.yaw), 0, Math.sin(p.yaw));
          for (let i = -2; i <= 2; i++) this.spawnDummy(at.clone().addScaledVector(side, i * 1.8));
          audio.uiBeep(true);
        }
        this.updateHelp();
      }
      if (input.wasPressed('KeyK')) {
        this.clearRange();
        this.updateHelp();
      }
      if (input.wasPressed('KeyU')) {
        this.armourMode = !this.armourMode;
        audio.uiBeep(this.armourMode);
        this.updateHelp();
      }
      if (input.wasPressed('KeyY')) {
        this.slowDeaths = !this.slowDeaths;
        audio.uiBeep(this.slowDeaths);
        this.updateHelp();
      }
      if (input.wasPressed('KeyZ')) {
        this.kickV2Mode = !this.kickV2Mode;
        audio.uiBeep(this.kickV2Mode);
        this.updateHelp();
      }
      if (input.wasPressed('KeyO') && this.cutT < 0) {
        this.meleeV2Mode = !this.meleeV2Mode;
        if (this.meleeV2Mode) this.meleeV3Mode = false;
        audio.uiBeep(this.meleeV2Mode);
        this.updateHelp();
      }
      if (input.wasPressed('KeyV') && this.cutT < 0) {
        this.meleeV3Mode = !this.meleeV3Mode;
        if (this.meleeV3Mode) this.meleeV2Mode = false;
        audio.uiBeep(this.meleeV3Mode);
        this.updateHelp();
      }
      if (input.wasPressed('KeyL') && !a.reloading && !a.owns('quad')) {
        // (one way, as in Level 13: P puts the range back; it shares slot 2 with the shotgun)
        a.give('quad');
        a.wanted = 'quad';
        a.pressureOn = true;
        a.pressure = Arsenal.PRESSURE_MAX;
        audio.itemGet();
        a.showInventory();
        this.updateHelp();
      }
      if (input.wasPressed('KeyP')) {
        this.ctx.bus.emit(Events.TestRange);
        input.endFrame();
        return;
      }
    }
    if (input.wasPressed('KeyI')) this.help.classList.toggle('min');
    // The quad's charge kept full
    if (a.pressureOn) a.pressure = Arsenal.PRESSURE_MAX;

    // ---- The knife takedown (F)
    const busyHands = this.drink.engaged || this.kicking || this.nadeVm.busy || this.cutT >= 0 || this.v3.busy;
    this.stepTakedown(dt, this.free(), free && !a.reloading && this.uzis.reloadT < 0 && !busyHands && !this.launcherUp, (on) => this.hud.setTakedownHint(on));

    // ---- A grenade (T)
    if (input.wasPressed('KeyT') && free && !this.inTakedown && !busyHands && !a.reloading && this.uzis.reloadT < 0) {
      if (a.takeGrenade()) {
        this.nadeVm.start();
        this.hud.setGrenades(a.grenades);
      }
    }
    // ---- Deadbull (G)
    if (input.wasPressed('KeyG') && free && !this.inTakedown && !busyHands && !a.reloading && this.uzis.reloadT < 0) this.drink.start();
    if (!p.alive || this.inTakedown) this.drink.abort();
    // ---- The drop kick (Q)
    if (input.wasPressed('KeyQ') && free && !this.inTakedown && !this.drink.engaged && !this.nadeVm.busy && !a.reloading && p.grounded && !this.kicking && this.cutT < 0 && !this.v3.busy) {
      if (this.kickV2Mode ? this.kickV2.start(p.yaw) : this.dropKick.start()) {
        p.cinematic = true;
        p.aiming = false;
        this.kickVictim = this.kickTargetFrom(this.free());
        this.beginKickRun(this.kickVictim);
      }
    }
    if (this.kicking && !p.alive) {
      this.dropKick.abort();
      this.kickV2.abort();
      p.cinematic = false;
      this.kickVictim = null;
      this.endKickRun();
    }
    this.runKick(this.kickV2.engaged ? (this.kickV2 as unknown as DropKickViewmodel) : this.dropKick, dt);
    this.dropKick.update(dt);
    this.kickV2.update(dt);

    // ---- Melee V2 (H, with O on): the range's own, QuickMelee standing down for it
    if (this.meleeV2Mode && this.cutT < 0 && input.wasPressed('KeyH') && free && !input.weaponsBlocked && !input.vendBlock && !this.inTakedown && !busyHands) this.startCut();
    if (this.cutT >= 0) this.updateCut(dt);
    if (this.meleeV2Mode) input.meleeBlock = this.cutT >= 0;
    // ---- Melee V3 (H, with V on): hold him up, carry him, swipe him off
    if (this.meleeV3Mode && !this.v3.busy && input.wasPressed('KeyH') && free && !input.weaponsBlocked && !input.vendBlock && !this.inTakedown && !busyHands) this.v3.start();
    if (!p.alive && this.v3.busy) this.v3.abort();
    this.v3.step(dt);
    if (this.meleeV3Mode || this.v3.busy) input.meleeBlock = this.v3.busy;
    this.endHitStop();

    // ---- The launcher (4) and Prototype V2 (7), and back off them to a gun (1-3), the Uzis (5) or the arms (6)
    const handsBlocked = input.vendBlock || input.meleeBlock || input.weaponsBlocked;
    if (free && !this.inTakedown) {
      if (input.wasPressed('Digit4') && !this.launcherUp && !a.reloading && this.uzis.reloadT < 0) {
        this.launcherUp = true;
        this.v2Up = false;
        this.v2.cancelReload();
        a.showInventory();
      }
      if (input.wasPressed('Digit7') && !handsBlocked && !this.v2Up && !a.reloading && this.uzis.reloadT < 0) {
        this.v2Up = true;
        this.launcherUp = false;
      }
      if (this.launcherUp || this.v2Up) {
        for (const [key, g] of [['Digit1', 'pistol'], ['Digit2', 'shotgun'], ['Digit3', 'rifle']] as [string, Gun][]) {
          if (input.wasPressed(key)) {
            this.launcherUp = false;
            this.v2Up = false;
            a.knifeWanted = false;
            a.wanted = g;
          }
        }
        for (const [key, side] of [['Digit5', 'uzis'], ['Digit6', 'blaster']] as [string, 'uzis' | 'blaster'][]) {
          if (input.wasPressed(key)) {
            this.launcherUp = false;
            this.v2Up = false;
            a.knifeWanted = true;
            a.sideWant = side;
          }
        }
        // (the wheel off it too: back to whatever was in his hands before)
        if (input.consumeWheel()) {
          this.launcherUp = false;
          this.v2Up = false;
        }
      }
    }
    // (put down mid-reload, it keeps the shells already in)
    if (!this.v2Up && this.v2.reloading && this.v2.stow > 0.9) this.v2.cancelReload();
    const busy = this.drink.engaged || this.kicking || this.inTakedown || this.nadeVm.busy || this.launcherUp || this.v2Up;
    a.preUpdate(dt, input, { canSwitch: free && this.uzis.reloadT < 0, busy });
    const uzisOut = this.uzisOut;
    const blasterOut = this.blasterOut;
    const v2Out = this.v2Up && this.v2.stow < 0.5;
    // The crosshair's shape: the arsenal has just set its own (the pump gun's wide ring, the AK's small one, the
    // pistol's dot); only what the range holds outside it changes that
    if (v2Out) document.body.dataset.gun = 'v2';
    else if (uzisOut) document.body.dataset.gun = 'uzi';
    else if (blasterOut) document.body.dataset.gun = 'alien';
    else if (this.launcherUp) document.body.dataset.gun = 'launcher';
    const handsFree = !this.nadeVm.busy && !this.drink.engaged && !this.kicking && !this.inTakedown;
    const launcherWant = this.launcherUp && handsFree;
    const v2Want = this.v2Up && handsFree && !handsBlocked;
    const gunsDown = a.held.stow > 0.9 && (!a.knifeActive || a.knifeStow > 0.9);
    if (v2Want && gunsDown && this.launcher.stow > 0.9) this.v2.stow = Math.max(0, this.v2.stow - dt * 4.5);
    else if (!v2Want) this.v2.stow = Math.min(1, this.v2.stow + dt * 6);
    if (launcherWant && gunsDown && this.v2.stow > 0.9) this.launcher.stow = Math.max(0, this.launcher.stow - dt * 3.2);
    else if (!launcherWant) this.launcher.stow = Math.min(1, this.launcher.stow + dt * 5);
    // Put away empty or mid-reload: it comes back loaded (rockets don't run out here)
    if (this.launcher.stow >= 1 && (this.launcher.loaded === 0 || this.launcher.reloading)) this.launcher.refill();

    const aiming = !busy && !uzisOut && !blasterOut && input.rightHeld && free && !a.reloading && !a.switching;
    const launcherAim = this.launcherUp && input.rightHeld && free && this.launcher.stow < 0.05 && !this.launcher.reloading;
    const v2Aim = this.v2Up && input.rightHeld && free && this.v2.stow < 0.05 && !this.v2.reloading && handsFree;
    p.aiming = aiming || launcherAim || v2Aim;
    p.update(dt, this.level.colliders);
    this.dropKick.applyCamera(p);
    this.kickV2.place(p);
    this.kickV2.applyCamera(p);
    this.holdTakedown();

    // ---- Firing
    const canFire = free && !busy;
    a.updateViewmodels(dt, aiming);
    if (this.launcherUp && free && this.launcher.ready && input.consumeClick()) this.fireRocket();
    if (this.v2Up) this.updateV2Fire(dt, free && handsFree && !handsBlocked && this.v2.stow < 0.1);
    this.v2.update(dt, p, p.lastMouseDX, p.lastMouseDY, v2Aim);
    this.v2Bloom = Math.max(0, this.v2Bloom - dt * 2.4);
    this.uzis.shown = uzisOut && a.knifeStow < 0.6 && !busy && p.alive;
    this.updateUzis(dt, canFire && uzisOut && a.knifeStow < 0.15);
    // The alien arms: on a phone FIRE is the grabber and the range's ACID button the acid (AIM is a toggle there)
    const acid = TOUCH ? !!this.touch?.acid : input.rightHeld;
    this.blaster.update(dt, blasterOut && !busy && p.alive ? a.knifeStow : 1, canFire && blasterOut && a.knifeStow < 0.15, input.mouseHeld, acid);
    const speed = p.currentSpeed;
    this.uzis.update(dt, { dx: 0, dy: 0 }, this.t * (5 + speed * 1.4), speed);
    if (!uzisOut && !a.knifeWanted && !this.launcherUp && !this.v2Up) {
      a.updateFire(dt, input, canFire, (r, m, re) => this.hud.setAmmo(r, m, re));
      if (!a.switching) this.hud.setAmmo(...a.ammoReadout());
    } else if (uzisOut) this.updateAmmoHud();
    this.launcher.update(dt, p, launcherAim);
    if (this.launcherUp) this.hud.setAmmo(this.launcher.loaded, 1, this.launcher.reloading, 'ROCKET · 1-3 GUNS');
    if (this.v2Up) this.hud.setAmmo(this.v2Shells, V2_TUBE, this.v2.reloading, 'SHOTGUN PROTOTYPE V2');
    this.hud.setPressure(a.pressureArmed ? a.pressure : null);
    this.hud.setAmmoShown(!this.drink.engaged && !blasterOut);
    this.nadeVm.update(dt);
    this.grenades.update(dt);
    this.drink.update(dt, p);
    this.reticle.classList.toggle('on', uzisOut && this.uzis.raise > 0.5 && p.alive && !this.inTakedown);
    // V2's brackets: the gap is the pattern, in pixels at this field of view
    this.v2Ret.shown = v2Out && p.alive && !this.inTakedown && !handsBlocked;
    if (v2Out) {
      const half = (Math.tan(this.v2Spread) / Math.tan(THREE.MathUtils.degToRad(p.camera.fov) / 2)) * (window.innerHeight / 2);
      this.v2Ret.update(dt, half, this.v2Bloom);
    }

    // ---- The lens: the sights, the launcher's, the takedown's; and the shake
    const zoom = this.launcherUp ? 14 * this.launcher.aimBlend : this.v2Up ? 8 * this.v2.aimBlend : a.zoomFov;
    // (melee V3 throws the view wide as its blows land)
    const targetFov = 74 - zoom - 10 * this.takedownCinema + this.v3.widen;
    this.hud.setCinematic(this.takedownCinema > 0.5 || this.kickV2.outside > 0.2, false);
    if (Math.abs(p.camera.fov - targetFov) > 0.01) {
      p.camera.fov = targetFov;
      p.camera.updateProjectionMatrix();
    }
    this.hud.setAiming(this.launcherUp ? this.launcher.aimBlend > 0.5 : this.v2Up ? false : a.aimBlend > 0.5);
    if (this.shake > 0) {
      p.camera.position.x += (Math.random() - 0.5) * this.shake * 0.06;
      p.camera.position.y += (Math.random() - 0.5) * this.shake * 0.06;
      this.shake = Math.max(0, this.shake - dt * 3);
    }
    // (melee V3 turns the view with the body, and lays its arms and the man in them, once the camera's set)
    this.v3.pose(dt);

    // ---- The dummies and the world
    this.deaths.update(dt);
    this.blood.update(dt);
    this.reacts.update(dt);
    this.updateDummies(dt);
    this.gore.update(dt);
    this.hud.setHealth(p.health, p.regenProgress);
    this.rockets.update(dt);
    this.updateDebris(dt);
    this.decals.update(dt);
    this.particles.update(dt);
    this.flashPool.update(dt);
    this.world.step(1 / 60, dt, 3);
    input.endFrame();
  }

  render(renderer: THREE.WebGLRenderer): void {
    this.warmUp(renderer, this.player.camera);
    // Out of his eyes for drop kick V2: nothing he holds rides the camera; a V2 cut: only the knife arm
    const cam = this.player.camera;
    const out = this.kickV2.outside > 0.05;
    const cutting = this.cutT >= 0;
    const grabbing = this.v3.busy;
    if (out || cutting || grabbing) {
      for (const c of cam.children) {
        if (!c.visible || (c as THREE.Light).isLight || (cutting && !out && c === this.cutArms.root) || (grabbing && !out && c === this.v3.arms.root)) continue;
        c.visible = false;
        this.hiddenForDraw.push(c);
      }
    }
    // (an impact frame: only the men and Ravi left, what's near drawn flat in black or white)
    this.impactFx.frame();
    let stark = false;
    if (this.impactFx.stage === 'ink' || this.impactFx.stage === 'chalk') {
      const keep = new Set<THREE.Object3D>([cam]);
      // (the one just hit is dead: on the corpse list by now, his limbs out from under his root)
      const parts: THREE.Object3D[] = [];
      for (const e of this.enemies) e.sceneParts(parts);
      for (const e of this.corpses) e.sceneParts(parts);
      for (const o of parts) keep.add(o);
      stark = this.impactFx.begin(this.scene, keep);
    }
    renderer.render(this.scene, cam);
    if (stark) this.impactFx.end(this.scene);
    for (const c of this.hiddenForDraw) c.visible = true;
    this.hiddenForDraw.length = 0;
  }
}
