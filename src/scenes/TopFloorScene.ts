import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { CameraFX } from '../core/CameraFX';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { DUE, FLY, GONE, REST, STILL, kitLight, scorch, type Part } from '../environment/BreakKit';
import { BAY, BAYS, CEIL, DEEP, END_Z, ROOF_UNDER, SECTIONS, STAIR, SUN2, TOP_DOOR_Z, TopFloorBuilder, WALL_X, type HallDoor, type Lane, type Section, type TopFloorData } from '../environment/TopFloorBuilder';
import { DAWN_HAZE } from '../environment/Level18Roof';
import { Beams, Embers, Haze, Motes, Scraps, Sprinklers, pageMaterial } from '../fx/GalleryBits';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import { Flames } from '../fx/Flames';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { ParticleManager } from '../fx/ParticleManager';
import { armWithAK } from '../entities/AkModel';
import { BodyActor, coverHead, posed } from '../entities/BodyActor';
import { DualUziViewmodel, type UziSide } from '../entities/DualUzis';
import { Enemy } from '../entities/Enemy';
import { FPSPlayer } from '../entities/FPSPlayer';
import { rocketLauncher } from '../entities/General';
import { Gunship } from '../entities/Gunship';
import { Rockets } from '../entities/Rockets';
import { Caption } from '../ui/Caption';
import { FPSHUD } from '../ui/FPSHUD';
import { CombatScene } from './CombatScene';

/**
 * TopFloorScene — a level of its own to try out (the menu's level select
 * only): out of Level 18's lifts there's one more floor before the roof, a
 * corridor of glass down the whole side of the tower with the sun coming up
 * through it.
 *
 * Then the helicopter comes up alongside. It shoots the place to pieces, its
 * own men with it; its rockets take the floor out behind him, and the end of
 * the building starts coming after him along the corridor. From there he
 * runs: whichever way is still there, over what's fallen, under what
 * hasn't yet, to the stairs at the far end.
 *
 * Nothing's written up on the screen to tell him what to do. What happens
 * does that: it happens well ahead of him, where he can see it and see what
 * it's left him (a way that's shut, a hole, the one opening with light in
 * it), with the time to do something about it.
 *
 * Everything's measured along the corridor in metres from the lifts (`s`,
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
const _v = new THREE.Vector3();
const HEAVY = /^(stack|heap|slab|girder|plant)/;
const sec = (i: number): number => SECTIONS[i].at * BAY;
/** The sections, by what happens in them. */
const S = { hallA: 1, rocket: 2, hallB: 3, fire: 4, openA: 5, plant: 6, hallC: 7, strafe: 8, openB: 9, beams: 10, hallD: 11, rotor: 12, end: 13 };
/** Where he starts from, by checkpoint; and where the helicopter comes down across the end of it. */
const FROM = [0, 35, sec(S.hallC) + 1, sec(S.hallD) + 1];
const CRASH = sec(S.end) + 18;

type Mode = 'off' | 'stand' | 'walk' | 'run' | 'cower' | 'sit' | 'aim' | 'rocket' | 'drop' | 'dead';
interface Man {
  e: Enemy;
  guard: boolean;
  mode: Mode;
  t: number;
  path: THREE.Vector3[];
  speed: number;
  then: Mode;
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
  w: number;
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
}

export class TopFloorScene extends CombatScene<TopFloorData> {
  checkpoint: number;
  private t = 0;
  private timers: { at: number; fn: () => void }[] = [];
  private hud!: FPSHUD;
  private caption!: Caption;
  private dead = false;
  private phase: 'lift' | 'calm' | 'run' | 'blown' | 'stairs' | 'roof' | 'done' = 'lift';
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
  private shipMode: 'off' | 'rise' | 'pace' | 'station' | 'rotor' | 'off2' | 'dive' | 'wreck' = 'off';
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
  private launcher: THREE.Group | null = null;
  private readonly rotorFrom = V();
  private rotorOn = false;
  private shredT = 0;

  // Everybody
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
  private endEl!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private exposure0 = 1.05;
  private clip0 = false;
  private clickHandler = (): void => this.again();
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private readonly doorNow = { stair: 0, top: 0, stairTo: 0, topTo: 0 };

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
    slab(0, DEEP, 0, 0, 3);
    slab(STAIR.x0, STAIR.x1, 0, END_Z, STAIR.foot);

    // ---- Every loose part, in the order the end of the building gets to it
    this.bays = Array.from({ length: BAYS }, () => []);
    for (const k of L.kit.kinds.values()) {
      if (k.o.fall === 'stays') continue;
      for (const p of k.parts) {
        if (p.state === GONE) continue;
        const s = -p.p.z;
        this.bays[clamp(Math.floor(s / BAY), 0, BAYS - 1)].push(p);
        const f = k.o.fall;
        const lead = f === 'floor' ? 2.4 + R() * 1.7 : f === 'ceiling' ? 2 + R() * R() * 7 : f === 'glass' ? 2.5 + R() * 4 : 1.6 + R() * 1.4;
        this.queue.push({ p, at: s - lead });
      }
    }
    this.queue.sort((a, b) => a.at - b.at);
    L.floors.forEach((l, b) => l.forEach((p) => this.bayOf.set(p, b)));
    L.kit.roof = ROOF_UNDER - 0.1;
    L.kit.solidAt = (z) => this.boxesAt(-z);
    L.kit.onGo = (p) => {
      const c = L.walls.get(p);
      if (c) {
        this.unblock(c);
        this.stirNear(p.p.x, p.p.z, 1.8);
      }
      if (p.kind.o.fall === 'floor') {
        const b = this.bayOf.get(p) ?? 0;
        for (let i = b - 1; i <= b + 1; i++) this.split(i, p.kind.name.startsWith('floor0') ? 0 : 1);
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
    this.player = new FPSPlayer(this.checkpoint ? V(2.1, 0, -from) : V(5, 0, 1.45), 0, input, audio, bus);
    const p = this.player;
    p.ground = L.ground;
    p.noLift = 0.6;
    this.ragdollOnDeath(() => null);
    const cam = p.camera;
    cam.near = 0.06;
    cam.far = 12000;
    cam.updateProjectionMatrix();
    this.scene.add(cam);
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

    // ---- What flies about in it
    const under = (q: THREE.Vector3): number => (q.x < -0.05 || q.x > DEEP + 0.3 ? -400 : L.ground(q.x, q.z));
    this.paper = new Scraps(new THREE.PlaneGeometry(0.21, 0.29), pageMaterial(), 420, 1.15, under);
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.09, 0, -0.06, -0.05, 0, 0.05, -0.06, 0], 3));
    tri.computeVertexNormals();
    this.shards = new Scraps(tri, new THREE.MeshStandardMaterial({ color: 0xd4ecf4, roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.72, side: THREE.DoubleSide }), 520, 0, under);
    this.embers = new Embers(220);
    this.motes = new Motes(new THREE.Box3(V(-0.5, 0, -14), V(10, 3.1, 14)), 900);
    this.flames = new Flames(280);
    this.scene.add(this.flames.mesh);
    this.beams = new Beams(BAYS * 2 + 12);
    this.scene.add(this.paper.mesh, this.shards.mesh, this.embers.points, this.motes.points, this.beams.mesh);
    // Smoke, along under the ceiling; and the sprinklers, where the pipes still have anything in them
    this.haze = new Haze(-0.1, DEEP, END_Z, 0, [2.3, 2.62, 2.92]);
    this.haze.u.uK.value = 0;
    this.scene.add(this.haze.mesh);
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
    wet(c0 + 1, c0 + 19, 0.3, 3.8, [[2, c0 + 2.5], [2, c0 + 6.5], [2, c0 + 10.5], [2, c0 + 14.5], [2, c0 + 18]], true);
    const g0 = sec(S.strafe);
    wet(g0 + 1, g0 + 12.5, 4.2, 9.8, [[6, g0 + 3], [8.4, g0 + 6], [6, g0 + 8.6], [8, g0 + 11.4]], true);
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
    this.rockets = new Rockets(this.scene, this.particles, (a, b) => this.rocketHit(a, b));
    this.rockets.onBurst = (at, dir) => {
      const r0 = this.rocketAt.shift();
      if (r0) r0.fn(at.clone(), dir.clone());
      else this.boom(at.clone(), 2.6, dir.clone());
    };

    // ---- Everybody who's up here: made now, put where they're wanted as he gets to them
    for (let i = 0; i < 21; i++) this.staff.push(this.make(false, i));
    for (let i = 0; i < 9; i++) this.guards.push(this.make(true, i));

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
    this.script();
    this.start();
  }

  exit(): void {
    for (const u of this.unsubs) u();
    document.removeEventListener('click', this.clickHandler);
    document.removeEventListener('keydown', this.keyHandler);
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
    delete document.body.dataset.gun;
    delete document.body.dataset.level;
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  private make(guard: boolean, i: number): Man {
    const e = new Enemy(V(0, -80, 0), 0, guard ? 300 + i * 7 : 40 + i * 13, guard ? { name: 'CAMO SECURITY' } : { name: 'STAFF', civilian: true });
    if (guard) {
      if (i === 8) {
        // The one with the launcher
        const l = rocketLauncher();
        e.equipWeapon(l, V(0, -0.17, -0.2), V(-0.02, -0.16, -0.32), V(0, 0, -0.5));
        this.launcher = l;
      } else armWithAK(e);
      for (const q of e.parts) this.level.shootables.push(q);
    } else e.hideWeapon();
    e.root.visible = false;
    e.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    this.scene.add(e.root);
    const m: Man = { e, guard, mode: 'off', t: 0, path: [], speed: 1.2, then: 'stand', fireT: 1, hp: 2, yaw: 0, actor: new BodyActor(e), seed: i * 1.7, pooled: false, stuck: 0, clear: V() };
    this.manOf.set(e, m);
    return m;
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
      <div class="tf-end" style="position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;font-family:'Segoe UI',Arial,sans-serif;color:#2a1d12;text-align:center">
        <div style="font-size:52px;font-weight:800;letter-spacing:.14em">THE ROOF</div>
        <div style="font-size:16px;letter-spacing:.2em;opacity:.75">WHAT WAS THE TOP FLOOR IS NOW THE GROUND FLOOR</div>
      </div>
      <div class="intro-fade" style="opacity:1"></div>`;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.edgeEl = el.querySelector('.tf-edge')!;
    this.flashEl = el.querySelector('.tf-flash')!;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objectiveEl = el.querySelector('.intro-objective')!;
    this.endEl = el.querySelector('.tf-end')!;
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

  private again(): void {
    if (this.dead) this.ctx.bus.emit(Events.RestartTopfloor, { checkpoint: this.checkpoint });
    else if (this.phase === 'done' && this.phaseT > 2.5) this.ctx.bus.emit(Events.ReturnToMenu);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dead && e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
    else if ((this.dead || this.phase === 'done') && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR')) this.again();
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
      this.go('lift');
      p.cinematic = true;
      this.cinema(true);
      this.room = audio.officeRoom();
      this.room.set(0.5);
      this.populate(0);
      this.later(0.9, () => audio.elevatorDing());
      this.later(1.2, () => audio.elevatorDoors(1.3));
      this.later(2.3, () => this.say('RAVI', 'Top floor. One set of stairs, then the roof.', 1.5));
      this.later(2.9, () => {
        p.cinematic = false;
        this.cinema(false);
        this.go('calm');
        this.uzis.shown = true;
      });
      return;
    }
    // Already going: everything behind him's gone, the lights with it
    this.level.lift.l.p.x -= 1.15;
    this.level.lift.r.p.x += 1.15;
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
    if (cp === 1) this.later(0.35, () => this.theBlast());
    else {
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
      at(7, () => this.say('STAFF', 'Morning! …Are those guns?', 1.3));
      at(12, () => this.shipRises());
      at(19, () => this.guardsOut());
      // (he hasn't stopped for any of it)
      at(37, () => this.theBlast());
    }
    const rocket = sec(S.rocket);
    at(rocket + 0.5, () => this.roomGoes(S.rocket));
    at(rocket + 6.9, () => this.catchUp(11.5));
    at(sec(S.hallB) - 12.5, () => this.ambush());
    const fire = sec(S.fire);
    at(fire - 30, () => this.populate(S.fire));
    at(fire - 20, () => this.forkFire());
    at(fire - 13, () => this.lurch());
    at(fire + 18.5, () => this.catchUp(12));
    const openA = sec(S.openA);
    at(openA - 24, () => this.populate(S.openA));
    at(openA - 5, () => this.openFloor(S.openA));
    const plant = sec(S.plant);
    at(plant - 26, () => this.populate(S.plant));
    at(plant - 17, () => this.forkPlant());
    at(plant + 0.5, () => {
      this.roomGoes(S.plant);
      this.later(0.55, () => this.jam(plant + 19.5));
    });
    at(sec(S.hallC) - 14, () => this.frontsBlow());
    at(sec(S.hallC) + 1, () => this.keep(2));
    const strafe = sec(S.strafe);
    at(strafe - 32, () => this.populate(S.strafe));
    at(strafe - 24, () => this.forkStrafe());
    at(strafe - 8, () => this.lurch());
    at(strafe + 1.5, () => this.roomGoes(S.strafe));
    at(strafe + 7, () => this.catchUp(12.5));
    const openB = sec(S.openB);
    at(openB - 24, () => this.populate(S.openB));
    at(openB - 5, () => this.openFloor(S.openB));
    const beams = sec(S.beams);
    at(beams - 26, () => this.populate(S.beams));
    at(beams - 18, () => this.forkBeams());
    at(beams + 0.5, () => this.roomGoes(S.beams));
    const hallD = sec(S.hallD);
    at(hallD - 13, () => this.launcherOut());
    at(hallD + 1, () => this.keep(3));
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
    for (const m of this.staff) if (m.mode === 'walk') m.mode = 'stand';
    this.later(1.7, () => this.say('RAVI', 'That\'s not the window cleaner.', 1.3));
  }

  private guardsOut(): void {
    const door = this.doorsFrom(this.ps + 7);
    // (slow to it, these: the helicopter gets there first, and nobody's shot for doing as everybody else does and getting down)
    if (door[0]) this.burst(door[0], 2, 'aim', 2.9);
    if (door[1]) this.later(0.35, () => this.burst(door[1], 1, 'aim', 2.6));
    this.later(0.5, () => this.say('GUARD', 'There he is! He\'s got nowhere to—', 0.7));
    this.later(1.5, () => {
      if (this.begun) return;
      this.ship.firing = true;
      this.ship.aim.set(2, 1.2, -(this.ps + 26));
      this.say('PILOT', 'Got him. Lighting him up.', 0.6);
      // Everybody who can see it down on the floor
      for (const m of this.staff) if ((m.mode === 'stand' || m.mode === 'walk') && m.e.alive) this.later(0.15 + R() * 0.7, () => {
        if (!m.e.alive || m.mode === 'off') return;
        m.e.setHeadLook(null);
        m.e.setScared();
        m.yaw = m.e.yaw;
        m.path = [];
        m.mode = 'cower';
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
          for (const m of this.staff) if ((m.mode === 'stand' || m.mode === 'walk' || m.mode === 'cower') && m.e.alive) this.flee(m);
          this.later(0.4, () => this.say('PILOT', 'He ducked. Use the rockets.', 0.6));
          this.later(1.2, () => this.theBlast());
        }
      };
    });
  }

  /** Two rockets, into the floor behind him; and it starts. */
  private theBlast(): void {
    if (this.begun || this.running || !this.player.alive) return;
    this.begun = true;
    this.run = null;
    this.ship.firing = false;
    const { audio } = this.ctx;
    const s = Math.max(5, this.ps - 13);
    this.checkpoint = Math.max(this.checkpoint, 1);
    this.fireRocket(V(3.2, 0.2, -s), (at, dir) => {
      this.boom(at, 5.6, dir.setY(0.2), { power: 12, floor: 3.4 });
      this.power = 0;
      this.alarm = 1;
      audio.powerDown();
      this.room?.stop();
      this.room = null;
    }, 1);
    this.later(0.28, () => this.fireRocket(V(6.5, 0.4, -(s + 1.5)), (at, dir) => {
      this.boom(at, 5.6, dir.setY(0.2), { power: 12, floor: 3.4 });
      this.player.boost.z -= 3.2;
    }, -1));
    this.populate(S.rocket);
    // Everybody else who can still run is running, and the same way
    for (const m of this.staff) if ((m.mode === 'stand' || m.mode === 'walk' || m.mode === 'cower') && m.e.alive && -m.e.position.z < sec(S.rocket) - 4) this.flee(m);
    this.forkRocket();
    this.later(1.15, () => {
      this.running = true;
      this.front = Math.max(this.front, this.ps - 19);
      this.go('run');
      audio.towerCollapse(26);
      this.shipMode = 'pace';
      this.heave = 1;
    });
    this.later(2.2, () => this.say('RAVI', 'The floor! The FLOOR!', 0.9));
  }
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
  private holeIn(lane: Lane, s0: number, s1: number, push = 0): void {
    const kit = this.level.kit;
    const kind = lane === 'glass' ? 'floor0' : 'floor1';
    for (let b = Math.floor(s0 / BAY) - 1; b <= Math.floor(s1 / BAY) + 1; b++) for (const p of this.bays[b] ?? []) {
      const s = -p.p.z;
      if (s <= s0 || s >= s1) continue;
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
        if (m.mode === 'off' || m.mode === 'dead' || !m.e.alive || m.e.position.x > 4 || s < s0 - 16 || s > s0 + 2.4) continue;
        const i = m.seed % 2 < 1 ? 0 : 1;
        m.e.setScared();
        m.mode = 'run';
        m.speed = 5.6;
        m.then = 'cower';
        m.path = [V(2.6 + i * 0.5, 0, -(s0 + 0.6 + i * 0.5)), V(4.9, 0, -(s0 + 1.4 + i * 0.5)), V(8.3 + i * 0.8, 0, -(s0 + 1.2 + i * 1.3))];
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
        this.put(m, 6.2, -(s0 + 1.5), HP, 'stand');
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

  /** The desks out of that room, blown through the wall and jammed across the corridor: only the way under them. */
  private jam(s: number): void {
    const P = this.level.spare;
    const kit = this.level.kit;
    if (this.ps > s - 4) return;
    for (const p of [...this.bays[Math.floor(s / BAY)], ...this.bays[Math.floor(s / BAY) + 1], ...this.bays[Math.floor(s / BAY) - 1]]) if ((p.kind.name === 'walnut' || p.kind.name === 'slats' || p.kind.name.startsWith('art')) && p.state === STILL && Math.abs(-p.p.z - s) < 2.4) kit.throw(p, V(-5 - R() * 4, 2 + R() * 2, (R() - 0.5) * 3), 5);
    // (what's by the wall there: out of its way)
    for (const p of this.bays[Math.floor(s / BAY)]) if (p.kind.o.fall === 'thing' && p.state === STILL && p.p.y < 0.5) kit.throw(p, V(-3, 2, (R() - 0.5) * 5), 5);
    const mid = 2.62;
    this.fall(P.stackT[0], mid, s, 0, 0.7, 0, { v: 0, ry: 0.03, fx: 5, land: () => {
      this.ctx.audio.carCrash(Math.max(5, s - this.ps), true);
      this.shake = 1;
      this.particles.dust(V(2, 0, -s), 2.4, 1);
      this.papers(V(2, 1.4, -s), 30, V(-3, 2, 2));
      this.addBlock({ box: new THREE.Box3(V(-0.2, 0, -(s + 0.95)), V(mid - 0.925, CEIL, -(s - 0.95))) }, s, true);
      this.addBlock({ box: new THREE.Box3(V(mid + 0.925, 0, -(s + 0.95)), V(WALL_X + 0.1, CEIL, -(s - 0.95))) }, s, true);
      this.addBlock({ box: new THREE.Box3(V(mid - 0.925, 1.13, -(s + 0.95)), V(mid + 0.925, CEIL, -(s - 0.95))) }, s);
      this.burn(V(3.2, 0.05, -(s + 2.6)), 0.55, 14);
    } });
    this.fall(P.stackA[0], 0.68, s, 0, 0.9, 0, { v: 0, ry: -0.05, fx: 6.4 });
  }

  /** The gun, laid along the glass and held there: it's a wall. */
  private forkStrafe(): void {
    const s0 = sec(S.strafe);
    this.shipMode = 'station';
    this.station.set(-11, 2.4, -(s0 + 7));
    this.ship.hurry = 2.6;
    this.ship.firing = true;
    this.say('PILOT', 'Hold still!', 0.8);
    const back = (): void => {
      if (!this.player.alive || this.ps > s0 + 8.6 || !this.ship.firing) {
        this.ship.firing = false;
        this.run = null;
        this.shipMode = 'pace';
        return;
      }
      // Up and down it, for as long as he's this side of the gap
      this.run = { s: s0 + 3.6, to: s0 + 11.6, v: 17, x: 2, y: 0.9, done: () => (this.run = { s: s0 + 11.6, to: s0 + 3.6, v: 17, x: 2, y: 1.1, done: back }) };
    };
    this.later(0.45, back);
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
    if (d[0]) this.burst(d[0], 2, 'aim', 0.9);
    if (d[1]) this.later(0.2, () => this.burst(d[1], 1, 'aim', 0.9));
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
    const doors = this.doorsFrom(sec(S.hallC));
    for (const [i, d] of doors.slice(0, 2).entries()) {
      const s = -d.z;
      const m = this.take(false);
      if (m) this.put(m, 6.4, -s, HP, 'stand');
      const n = this.take(false);
      if (n) this.put(n, 2.4 - i, -(s + 0.4), HP, 'cower');
      this.when(s - 17, () => {
        this.boom(V(5.2, 1.2, -s), 4.4, V(-1, 0.15, -0.1), { power: 14, bias: V(-9, 1.5, 0) });
        this.unblockDoor(d);
        for (const q of this.bays[Math.floor(s / BAY)]) if (q.kind.name === 'desk' || q.kind.name === 'chair' || q.kind.name === 'shelf') this.level.kit.throw(q, V(-9 - R() * 4, 3 + R() * 2, (R() - 0.5) * 3), 6);
        for (const w of [m, n]) if (w && w.e.alive) this.fling(w, V(-8.5 - R() * 2, 3.2 + R() * 1.2, (R() - 0.5) * 2), 4);
        this.papers(V(4.6, 1.5, -s), 46, V(-7, 2, 0));
        this.burn(V(4.7, 0.05, -s), 1.1, 12);
        this.burn(V(0.8, 0.05, -(s + 1.4)), 0.5, 12);
        for (let j = -3; j < 4; j++) this.breakPane(Math.floor(s / 1.5) + j, V(-1, 0, 0));
      });
    }
  }

  /** Open floor: lumps of the roof coming down on it, and a split right across, hit while he's still the far side of it. */
  private openFloor(k: number): void {
    const s0 = sec(k);
    const gap = s0 + 15.4;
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
        this.holeIn(l, gap - 1.05, gap + 1.05, 5);
        this.dropLane(l, gap - 3, gap + 3, 0.5);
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
        for (let q = 0; q < 9; q++) this.burn(V(0.7 + q * 1.1, -0.35, -(gap + (q % 2 ? 0.75 : -0.7))), 0.62 + R() * 0.25, 16);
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

  /** The last of them, with a launcher; and where that goes. */
  private launcherOut(): void {
    const m = this.guards[8];
    const d = this.doorsFrom(sec(S.hallD) + 9)[0];
    if (!m || !d || !m.e.alive) return;
    const s = -d.z;
    this.shipMode = 'station';
    this.ship.hurry = 2.2;
    this.station.set(-10.5, 2.2, -(s - 1));
    this.openDoor(d);
    this.put(m, 5.4, -s, HP, 'run');
    m.path = [V(3.6, 0, -s), V(2.5, 0, -(s + 1.2))];
    m.speed = 3.4;
    m.then = 'rocket';
    m.t = 0;
    this.later(0.3, () => this.say('GUARD', 'This one\'s mine!', 0.7));
    const fire = (): void => {
      if (!m.e.alive || m.mode === 'off') {
        // (dropped first: his finger goes, all the same)
        this.shipHit(m.e.corpseBase().setY(1));
        return;
      }
      if (this.ps < s - 17) {
        this.later(0.08, fire);
        return;
      }
      this.shipHit(m.e.muzzleWorld(V()));
      m.e.flinch(0.8);
      this.later(0.5, () => {
        this.say('GUARD', '…Oh.', 0.7);
        if (m.e.alive) m.mode = 'stand';
      });
    };
    this.later(1.15, fire);
  }

  /** Past Ravi, out through the glass, and into his own side's engine. */
  private shipHit(from: THREE.Vector3): void {
    const { audio } = this.ctx;
    audio.rocketLaunch(from.distanceTo(this.player.position));
    this.particles.smokeColumn(from, 0.4, 3);
    const to = this.ship.pos.clone().add(V(0.8, 0.9, 0.6));
    const dir = to.sub(from).normalize();
    // (it only looks aimed at him)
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
    this.rockets.fire(from, dir, 30);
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
      this.shake = 0.9;
    });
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
      this.later(0.4, () => this.say('RAVI', 'I am never… taking the lift… again.', 1.5));
    }
  }

  /** The door at the top: his shoulder to it, and the morning. */
  private outOnTheRoof(): void {
    const p = this.player;
    this.go('roof');
    this.level.roof.visible = true;
    this.power = 1;
    this.doorNow.topTo = 1;
    p.cinematic = true;
    this.cinema(true);
    this.uzis.shown = false;
    this.ctx.audio.stairDoorBang();
    this.shake = 0.5;
    this.blownFrom.copy(p.position);
    this.blownYaw = p.yaw;
    this.air?.set(0.5);
    this.later(1.5, () => this.say('RAVI', 'There you are.', 1.4));
    this.later(4.4, () => this.fade(1, 1.8, '#fff6e6'));
    this.later(6.4, () => {
      this.go('done');
      this.endEl.style.display = 'flex';
      this.endEl.style.zIndex = '3';
      this.caption.hush();
    });
    this.later(11, () => this.ctx.bus.emit(Events.ReturnToMenu));
  }

  private stepRoof(dt: number): void {
    const p = this.player;
    const t = this.phaseT;
    const k = smooth((t - 0.25) / 3.2);
    p.position.lerpVectors(this.blownFrom, V(1.85, STAIR.rise, TOP_DOOR_Z - 4.4), k);
    p.position.y = STAIR.rise;
    const to = 0.42 * smooth((t - 0.8) / 2.6);
    p.yaw += (Math.atan2(Math.sin(to - p.yaw), Math.cos(to - p.yaw))) * Math.min(1, dt * 3.5);
    p.pitch += (0.02 - p.pitch) * Math.min(1, dt * 3);
    p.update(dt, []);
    p.camera.position.y += Math.sin(t * 8.5) * 0.02 * (k > 0 && k < 1 ? 1 : 0);
    // What's left of the floor below, going up past the edge of the roof
    if (R() < dt * 9) this.particles.smokeColumn(V(-11.5 - R() * 2, STAIR.rise - 2, TOP_DOOR_Z - 1 - R() * 9), 1.5 + R() * 1.4, 3);
    if (R() < dt * 5) this.embers.spawn(-10.5, STAIR.rise - 1, TOP_DOOR_Z - 6 - R() * 18, 1.6, 3);
  }

  // ================================================================ things going off

  /** Something going off: what it does to the place, and to whoever's in it. */
  private boom(at: THREE.Vector3, r: number, dir: THREE.Vector3, o: { power?: number; floor?: number; quiet?: boolean; frame?: boolean; bias?: THREE.Vector3; spare?: boolean } = {}): void {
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
    this.falls.push({ p, x, z: -s, wait, vy: o.v ?? 3, from, to, r: new THREE.Euler(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ'), fx: o.fx ?? 0, fz: 0, land: o.land ?? null, w: (R() - 0.5) * 1.2 });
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
      let over = 0;
      if (f.fx) {
        // Thrown across: up off the floor and over, and in against whatever stops it
        f.fz = Math.min(1, f.fz + dt / 0.46);
        const k = f.fz;
        p.p.x = f.x + f.fx * (1 - k) ** 1.5;
        p.p.y = f.to + Math.sin(k * Math.PI) * 0.3 + (f.from - f.to) * (1 - k);
        over = Math.sin(k * Math.PI) * 0.4;
        if (k >= 1) p.p.y = f.to - 1e-4;
      } else {
        f.vy += 22 * dt;
        p.p.y -= f.vy * dt;
        over = clamp(p.p.y - f.to, 0, 1.4) * 0.55;
      }
      p.q.setFromEuler(f.r).premultiply(q.setFromAxisAngle(_v.set(f.w > 0 ? 0.7 : -0.7, 0, 0.7), Math.abs(f.w) * over));
      if (p.p.y <= f.to) {
        p.p.y = f.to;
        p.q.setFromEuler(f.r);
        this.falls.splice(i, 1);
        f.land?.();
        // (it goes when the floor under it does)
        const at = -f.z;
        let k = this.queued;
        while (k < this.queue.length && this.queue[k].at < at - 1.4) k++;
        this.queue.splice(k, 0, { p, at: at - 1.4 });
        this.bays[clamp(Math.floor(at / BAY), 0, BAYS - 1)].push(p);
      }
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
      this.decks.set(b * 2, this.still(V((WALL_X + 0.1) / 2, 0.15, BAY / 2), V((WALL_X - 0.1) / 2, -0.15, zc)));
      this.decks.set(b * 2 + 1, this.still(V((DEEP + 0.1 - WALL_X) / 2, 0.15, BAY / 2), V((DEEP + 0.1 + WALL_X) / 2, -0.15, zc)));
      for (let k = b - 1; k <= b + 1; k++) for (const [i, p] of (this.level.floors[k] ?? []).entries()) if (p.state !== STILL && p.state !== DUE) this.split(b, i < 6 ? 0 : 1);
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
    for (const k of [b * 2, b * 2 + 1, -1 - b]) {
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
  private split(b: number, lane: 0 | 1): void {
    const d = this.decks.get(b * 2 + lane);
    if (!d) return;
    this.world.removeBody(d);
    this.decks.delete(b * 2 + lane);
    for (const p of this.level.floors[b]) {
      if ((p.state !== STILL && p.state !== DUE) || p.kind.name.startsWith('floor0') !== (lane === 0)) continue;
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
    if (this.running) {
      const gap = this.ps - this.front;
      // It's always coming; the further ahead he gets the faster, and it hangs back a little when it's on his heels
      let v = gap > 22 ? 9 : gap > 15 ? 6.6 : gap > 9 ? 5.4 : 4.6;
      // (what's left of a room he's in, coming down on him: it's right behind him all of a sudden)
      if (this.surge > 0) {
        if (gap > this.surge) v = 17;
        else {
          this.surge = 0;
          this.frontV = v = 4.6;
        }
      }
      if (this.phase === 'blown') v = 9;
      this.frontV += (v - this.frontV) * Math.min(1, dt * 2);
      if (this.front < Math.min(this.hold, END + 6)) this.front += this.frontV * dt;
      while (this.queued < this.queue.length && this.queue[this.queued].at <= this.front) {
        const p = this.queue[this.queued++].p;
        const floor = p.kind.o.fall === 'floor';
        kit.due(p, floor ? 0.35 + R() * 0.25 : R() * 0.35, null, floor ? 0.05 + R() * 0.08 : 0);
      }
      this.dropBays();
      // The dust off it, rolling up the corridor ahead of it
      this.dustAcc += dt * 9;
      while (this.dustAcc > 1) {
        this.dustAcc--;
        const x = R() * 10;
        this.particles.dust(V(x, 0.05 + R() * 0.6, -(this.front + 0.4)), 1.5 + R(), 0.7);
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
      } else if (this.level.ground(p.p.x, p.p.z) < -50) {
        kit.due(p, 0);
        rest[i] = rest[rest.length - 1];
        rest.pop();
      }
    }
  }
  private dustAcc = 0;
  private surge = 0;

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
    this.later(1.0, () => this.fade(1, 0.45));
    this.later(1.75, () => {
      p.kill('THE DROP');
      this.fade(0.8, 0.8);
    });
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
      sh.want.set(-11.5 + Math.sin(this.t * 0.6) * 1.2, 2.3 + Math.sin(this.t * 0.9) * 0.8, -(ps + 18));
      sh.face.copy(eye).add(V(0, 0, -4));
      sh.hurry = Math.max(1.6, sh.hurry - dt * 0.4);
      sh.aim.copy(eye);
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
    this.heli?.setDistance(this.shipMode === 'wreck' ? 400 : this.phase === 'stairs' || this.phase === 'roof' ? 400 : d * 1.6);
    // The wind off its blades, in through whatever glass there isn't
    const wash = clamp(1.2 - Math.abs(sh.pos.y - 2.4) / 16, 0, 1) * (this.shipMode === 'wreck' ? 0 : 1);
    this.wash += (wash - this.wash) * Math.min(1, dt);
    if (this.level.panes[Math.floor(-sh.pos.z / 1.5)]?.state === GONE && R() < dt * 5 * wash) this.paper.gust(V(1.5, 0, sh.pos.z + (R() - 0.5) * 8), 4, 2.4);
  }
  private wash = 0;

  /**
   * In over the edge of the building, nose to him and nose down, so the
   * blades are a wall of themselves from the floor to the ceiling right
   * across the corridor: and holding there, grinding back along it towards
   * him, till he's gone round by the desks.
   */
  private stepRotor(dt: number): void {
    const sh = this.ship;
    const s0 = sec(S.rotor);
    this.rotorT += dt;
    const t = this.rotorT;
    const IN = 1.2;
    const k = smooth(t / IN);
    const c = Math.max(0, t - IN);
    const hub = V(
      THREE.MathUtils.lerp(this.rotorFrom.x, -2.35, k) + Math.sin(t * 6.1) * 0.16 * k,
      THREE.MathUtils.lerp(this.rotorFrom.y, 1.5, k) + Math.sin(t * 9.3) * 0.07 * k,
      THREE.MathUtils.lerp(this.rotorFrom.z, -(s0 + 10 - Math.min(1.6, c * 0.7)), k) + Math.sin(t * 4.7) * 0.2 * k
    );
    let turn = Math.PI - this.rotorYaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const yaw = this.rotorYaw + turn * k + Math.sin(t * 3.7) * 0.07 * k;
    const pitch = -0.37 * k + Math.sin(t * 7.7) * 0.03 * k;
    const roll = Math.sin(t * 5.1) * 0.06 * k;
    // (put by its hub: that's what has to be in the right place)
    sh.hold(hub, yaw, pitch, roll);
    const at = V();
    const up = V();
    sh.hub(at, up);
    sh.hold(hub.clone().multiplyScalar(2).sub(at), yaw, pitch, roll);
    sh.hub(at, up);
    sh.revs = THREE.MathUtils.lerp(31, 10.5, k);
    sh.bite = clamp((at.x + 7.5) / 3.5, 0, 1);
    this.blades_(dt, at, up);
    if (this.ps > s0 + 9.2 || t > 9 || !this.player.alive) {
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
      if (p.state !== STILL || p.kind.o.fall === 'floor' || p.kind.name === 'rails') continue;
      const c = kit.middle(p);
      const f = p.kind.o.fall;
      const h = f === 'wall' ? 1.45 : f === 'glass' ? 1.3 : 0.4;
      if (!cut(c.x, c.z, c.y - h, c.y + h)) continue;
      bit++;
      if (f === 'glass' && this.level.panes.includes(p)) {
        this.breakPane(this.level.panes.indexOf(p), V(1, 0, 0));
        continue;
      }
      // Off the way they're going round
      const dx = c.x - mast.x;
      const dz = c.z - mast.z;
      const d = Math.hypot(dx, dz) || 1;
      kit.throw(p, V((dz / d) * 13 + 2, 2 + R() * 4, (-dx / d) * 13 + (R() - 0.3) * 8), 9);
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
    // And the end wall of it, where it's gone in through the front of the offices
    if (R() < dt * 14) this.particles.sparks(V(3.95, 0.8 + R() * 1.4, mast.z + (R() - 0.3) * 2.4), V(-0.5, 0.4, 0.8), 9);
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
    for (const m of this.manOf.values()) if (m.e.alive && m.mode !== 'off' && m.mode !== 'drop' && cut(m.e.position.x, m.e.position.z, 0, m.mode === 'cower' ? 0.8 : 1.7)) {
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
    this.roundAcc += dt * 26;
    let last: THREE.Vector3 | null = null;
    while (this.roundAcc >= 1) {
      this.roundAcc--;
      const to = V(g.x + (R() - 0.5) * 2.2, Math.max(0.03, g.y + (R() - 0.5) * 1.1), -g.s + (R() - 0.5) * 1.3);
      // Through the glass on its way, if there's any left there; on into what's behind
      const dir = to.clone().sub(from).normalize();
      const u = -from.x / Math.max(0.05, to.x - from.x);
      const zAt = THREE.MathUtils.lerp(from.z, to.z, u);
      this.breakPane(Math.floor(-zAt / 1.5), dir);
      const wall = Math.floor(g.s / BAY);
      const mid = SECTIONS.find((q) => wall >= q.at && wall < q.at + q.n);
      const deep = mid && this.wallAt(mid, wall);
      const far = deep ? WALL_X - 0.12 : DEEP - 0.1;
      const k = (far - from.x) / Math.max(0.05, dir.x);
      const end = from.clone().addScaledVector(dir, k);
      if (end.y < 0.02) end.copy(from).addScaledVector(dir, -from.y / Math.min(-0.01, dir.y));
      this.particles.tracer(from, end, 0xffb050, 3.4);
      const up = end.y < 0.1;
      this.particles.bulletDust(end, up ? V(0, 1, 0) : V(-1, 0, 0), up ? 0x9a9284 : 0xc8b498);
      if (R() < 0.5) this.particles.sparks(end, up ? V(0, 1, 0.3) : V(-1, 0.2, 0.2), 6);
      if (R() < 0.35) this.particles.dustPuff(end.clone().add(V(up ? 0 : -0.2, up ? 0.1 : 0, 0)), up ? V(0, 1, 0.3) : V(-1, 0.1, 0.4), 0.8, 0);
      if (R() < 0.12) this.particles.concreteChips(end, up ? V(0, 1, 0) : V(-1, 0.3, 0));
      if (R() < 0.3) this.level.kit.blast(end, 0.95, 5.5, (q) => q.kind.o.fall === 'thing' || (q.kind.o.fall === 'wall' && !['fin', 'rails', 'jag'].includes(q.kind.name) && R() < 0.4), V(3, 1, 0));
      last = end;
      for (const m of this.manOf.values()) {
        if (!m.e.alive || m.mode === 'off' || m.mode === 'cower') continue;
        if (Math.abs(-m.e.position.z - g.s) > 0.75 || Math.abs(m.e.position.x - g.x) > 2.3) continue;
        const hit = m.e.position.clone().add(V(0, 1.25, 0));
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
      this.flashPool.flash(last.clone().add(V(-0.7, 0.4, 0)), 15);
      this.shake = Math.max(this.shake, clamp(0.5 - Math.abs(this.ps - g.s) * 0.03, 0, 0.5));
    }
    // Him: in the way of it, and not down
    this.hitT -= dt;
    if (p.alive && !p.cinematic && this.fallT < 0 && this.hitT <= 0 && Math.abs(this.ps - g.s) < 0.95 && Math.abs(p.position.x - g.x) < 2.2 && !(p.crouching && g.y > 1.2)) {
      this.hitT = 0.9;
      p.hit('THE GUNSHIP', from, 1.5);
      CameraFX.jolt(0.8);
    }
  }
  private gunAt = 0;

  /** Whether the corridor's own wall runs along there. */
  private wallAt(s: Section, b: number): boolean {
    if (s.type === 'hall' || s.type === 'end') return true;
    if (s.type !== 'fork') return false;
    const i = b - s.at;
    return i !== 0 && i !== 4 && i !== s.n - 1;
  }

  private fireRocket(to: THREE.Vector3, fn: (at: THREE.Vector3, dir: THREE.Vector3) => void, side: number): void {
    const from = this.ship.pod(side);
    this.ctx.audio.rocketLaunch(from.distanceTo(this.player.position));
    this.particles.smokeColumn(from, 0.5, 3);
    this.flashPool.flash(from, 16);
    this.rocketAt.push({ to, fn });
    const dir = to.clone().sub(from);
    this.rockets.fire(from, dir.normalize(), 34);
    // The glass, on its way in
    const u = -from.x / Math.max(0.05, dir.x);
    if (u > 0) this.later(u / 34, () => this.breakPane(Math.floor(-(from.z + dir.z * u) / 1.5), V(1, 0, 0)));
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

  private take(guard: boolean): Man | null {
    const list = guard ? this.guards.slice(0, 8) : this.staff;
    return list.find((m) => m.mode === 'off' && m.e.alive) ?? null;
  }

  private put(m: Man, x: number, z: number, yaw: number, mode: Mode): Man {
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
    e.setWalk(0);
    e.setRun(false);
    if (!m.guard) {
      e.setSitting(mode === 'sit', true);
      if (mode === 'cower' || mode === 'run') e.setScared();
    }
    return m;
  }

  private away(m: Man): void {
    m.mode = 'off';
    m.stuck = 0;
    m.e.root.visible = false;
    m.e.position.set(0, -80, 0);
    if (!m.e.alive) m.e.removeCorpse();
  }

  /** Who's where, at the start of each stretch. */
  private populate(k: number): void {
    const add = (x: number, s: number, yaw: number, mode: Mode, path: THREE.Vector3[] = [], speed = 1.25): void => {
      const m = this.take(false);
      if (!m) return;
      this.put(m, x, -s, yaw, mode);
      // (beside the furniture, not in it)
      if (mode === 'cower' || mode === 'run') for (let i = 0; i < 3; i++) {
        this.clearOf(m.e.position, mode === 'cower' ? 0.42 : 0.28);
        m.e.position.x = clamp(m.e.position.x, 0.6, DEEP - 0.5);
      }
      m.path = path;
      m.speed = speed;
      m.then = mode === 'run' ? 'cower' : 'stand';
    };
    const s = sec(k);
    if (k === 0) {
      // Nothing's happened yet: a morning at work
      add(1.0, 4.6, HP * 0.9, 'stand');
      add(1.05, 5.9, HP * 1.15, 'stand');
      add(8.75, 4.2, HP, 'sit');
      add(3.0, 26, 0, 'walk', [V(2.9, 0, -58)], 1.3);
      add(0.95, 25.2, HP, 'stand');
      add(0.95, 38.2, HP * 0.8, 'stand');
      add(1.0, 39.6, HP * 1.2, 'stand');
      add(2.6, 52, Math.PI, 'walk', [V(2.7, 0, -20)], 1.35);
      return;
    }
    if (k === 1) return;
    const kind = SECTIONS[k].type;
    if (k === S.rocket || k === S.fire) {
      // (nobody through the wall of desks: they're either side of it)
      const far = k === S.rocket;
      add(5.0, s + (far ? 10.6 : 13.6), HP * (R() < 0.5 ? 1 : -1), 'cower');
      add(8.8, s + (far ? 11.8 : 22.4), R() * 6, 'cower');
      add(2.4, s + (far ? 1.5 : 13), 0, 'run', far ? [V(4.8, 0, -(s + 1.6)), V(8.8, 0, -(s + 3.4))] : [V(4.9, 0, -(s + 13.6)), V(8.6, 0, -(s + 16.4))], 5.2);
    } else if (kind === 'fork') {
      add(5.0, s + (k === S.beams ? 10 : 7.4), HP * (R() < 0.5 ? 1 : -1), 'cower');
      add(8.0, s + 18.6, R() * 6, 'cower');
      add(6.2, s + 3, 0, 'run', [V(6.0, 0, -(s + 12)), V(3, 0, -(s + 15)), V(2.4, 0, -(s + 40))], 5.4);
    } else if (kind === 'open') {
      add(3.2, s + 4.5, R() * 6, 'cower');
      add(7.4, s + 2, 0, 'run', [V(7.0, 0, -(s + 14)), V(6, 0, -(s + 40))], 5.6);
      add(2.2, s + 6, 0, 'run', [V(2.4, 0, -(s + 14)), V(2.2, 0, -(s + 40))], 5.0);
    }
  }

  private flee(m: Man): void {
    m.e.setSitting(false);
    m.e.setHeadLook(null);
    m.e.setScared();
    m.e.setCoveringEars(R() < 0.5);
    m.mode = 'run';
    m.speed = 6.2 + R() * 0.9;
    m.then = 'cower';
    m.path = [V(1.6 + R() * 1.8, 0, -(this.ps + 30)), V(2, 0, -(this.ps + 60))];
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
    if (was) was.clear.copy(enemy.position).setY(enemy.position.y + (was.mode === 'cower' ? 0.55 : 1.1));
    if (was?.mode === 'cower') {
      // (from down there, the way he was: not stood up first)
      enemy.ragdollFromPose = enemy.ragdollKeepBends = true;
      enemy.root.updateMatrixWorld(true);
    } else {
      enemy.pose = null;
      enemy.setSitting(false, true);
    }
    enemy.die(point, dir, this.world, hitPart === 'head' ? 'head' : 'torso', byPlayer ? impulseScale * 1.4 : impulseScale, opts);
    const m = this.manOf.get(enemy);
    if (m) m.mode = 'dead';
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
  private burst(d: HallDoor, n: number, then: Mode, draw = 0.35): void {
    this.openDoor(d);
    for (let i = 0; i < n; i++) {
      const m = this.take(true);
      if (!m) return;
      this.put(m, 5.2 + i * 0.9, d.z, HP, 'run');
      m.path = [V(3.7, 0, d.z), V(2.7 - i * 1.2, 0, d.z - 0.9 + i * 1.1)];
      m.speed = 4.6;
      m.then = then;
      m.t = -i * 0.28;
      m.hp = 2;
      m.fireT = draw + R() * 0.4;
    }
  }

  private stepMen(dt: number): void {
    const p = this.player;
    const eye = p.eyePosition();
    for (const m of this.manOf.values()) {
      if (m.mode === 'off') continue;
      const e = m.e;
      m.t += dt;
      if (m.mode === 'dead') {
        const c = e.corpseBase();
        if (c.y < -45 || -c.z < this.ps - 40) {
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
      if (m.mode !== 'drop' && this.running && this.level.ground(e.position.x, e.position.z) < -50 && e.position.x > 0) {
        m.mode = 'drop';
        m.t = 0;
        e.pose = null;
        e.setSitting(false, true);
        e.setHandsUp(true);
      }
      if (m.mode === 'drop') {
        e.position.y -= Math.min(30, 2 + m.t * 17) * dt;
        e.root.rotation.x += dt * (1 + (m.seed % 1) * 2);
        e.root.rotation.z += dt * (0.5 - (m.seed % 1));
        e.update(dt);
        if (e.position.y < -40) {
          e.setHandsUp(false);
          e.setCoveringEars(false);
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
      switch (m.mode) {
        case 'stand': {
          const sh = this.ship;
          if (this.shipMode !== 'off' && sh.pos.y > -12 && this.phase === 'calm') {
            e.faceToward(sh.pos, dt, 4);
            e.setHeadLook(sh.pos);
            if (m.t > 3 && sh.pos.y > 0) e.setConcerned();
          }
          break;
        }
        case 'sit':
          break;
        case 'cower': {
          const tremble = Math.sin(this.t * 23 + m.seed) * 0.03;
          m.actor.set(posed(coverHead(Math.sin(this.t * 2.2 + m.seed) * 0.05, tremble), e.position, m.yaw), dt);
          continue;
        }
        case 'walk':
        case 'run': {
          if (m.t < 0) {
            e.root.visible = false;
            continue;
          }
          const to = m.path[0];
          if (!to) {
            e.setWalk(0);
            e.setRun(false);
            m.mode = m.then;
            m.t = 0;
            break;
          }
          const d = to.clone().sub(e.position).setY(0);
          const L = d.length();
          e.setWalk(1);
          e.setRun(m.mode === 'run');
          e.faceToward(to, dt, 9);
          if (L < 0.2) m.path.shift();
          else this.walkOn(m, d.divideScalar(L), Math.min(L, m.speed * dt), dt);
          break;
        }
        case 'aim':
        case 'rocket': {
          e.setWalk(0);
          e.setRun(false);
          e.faceToward(p.position, dt, 9);
          const d = eye.clone().sub(e.eyePosition());
          e.setAimPitch(Math.atan2(d.y, Math.hypot(d.x, d.z)));
          e.setAiming(true);
          if (m.mode === 'aim' && (m.fireT -= dt) <= 0 && p.alive && this.fallT < 0 && d.length() < 34) {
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
    m.yaw = m.e.yaw;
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
    if (this.phase === 'stairs' || this.phase === 'roof' || (this.phase === 'blown' && this.phaseT > 1)) {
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
    const near = this.fires.filter((f) => -f.at.z > ps - 6).sort((a, b) => a.at.distanceToSquared(p.position) - b.at.distanceToSquared(p.position));
    this.fireLights.forEach((l, i) => {
      const f = near[i * 3] ?? near[i];
      const k = f ? 9 * (0.6 + f.size * 0.6) * (0.75 + 0.25 * Math.sin(this.t * 17 + i * 2) * Math.sin(this.t * 11.3 + i)) : 0;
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
    const indoors = this.phase === 'stairs' || this.phase === 'blown';
    const sky = this.phase === 'roof' || this.phase === 'done' ? 1 : indoors && this.ps > END ? 0.34 : 1;
    kitLight.uSky.value += (sky - kitLight.uSky.value) * Math.min(1, dt * 2.4);
    L.hemi.intensity = 2.3 * (0.5 + 0.5 * kitLight.uSky.value);
    this.flashV *= Math.exp(-dt * 9);
    kitLight.uFlash.value = this.flashV;
    kitLight.uTime.value = this.t;
    // The sun, and the shadows of whatever's round him, held to the grain of the shadow map so they don't crawl
    const dir = SUN2;
    const right = V(0, 1, 0).cross(dir).normalize();
    const up = dir.clone().cross(right);
    const c = V(3.4, this.phase === 'roof' ? 5 : 1.9, p.position.z - 13);
    const px = 34 / 2048;
    const cx = Math.round(c.dot(right) / px) * px;
    const cy = Math.round(c.dot(up) / (18 / 1024)) * (18 / 1024);
    const t = right.multiplyScalar(cx).addScaledVector(up, cy).addScaledVector(dir, c.dot(dir));
    L.sun.target.position.copy(t);
    L.sun.position.copy(t).addScaledVector(dir, 90);
    L.sun.target.updateMatrixWorld();
    // Dust in the air round him
    this.motes.u.uT.value += dt;
    this.motes.u.uLo.value.set(-0.5, 0, p.position.z - 20);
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
        for (const g of this.glows) for (const x of [1.4, 3.8, 6.2, 8.6]) this.beams.add(V(x, -0.7, -g.s), V(x + 0.1, 2.1, -g.s), 1.3, 1.6, 0xff7a2a, 0.5 * clamp(g.t, 0, 1));
      }
    }
    this.beams.update(dt);
    L.sky.position.set(0, 0, 0);
  }
  private readonly beamK = { t: 0 };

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
      if (y > 0.1 && y < 2.8) this.breakPane(Math.floor(-(eye.z + dir.z * u) / 1.5), dir);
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
      if (!this.dead || this.phase === 'done') fn();
    }
    const playable = p.alive && !this.dead && !p.cinematic;
    if (playable && !input.pointerLocked && input.mouseHeld) input.requestPointerLock();
    while (this.beats.length && this.beats[0].s <= this.ps && p.alive && this.fallT < 0) this.beats.shift()!.fn();

    // ---- The doors he came up in, and the others
    if (this.checkpoint === 0 || this.phase === 'lift' || this.phase === 'calm') {
      const k = smooth((this.t - 1.25) / 1.3);
      if (k > 0 && this.liftK < 1) {
        this.liftK = k;
        L.lift.l.p.x = 3.8 - 1.17 * k;
        L.lift.r.p.x = 6.2 + 1.17 * k;
        L.kit.redraw(L.lift.l);
        L.kit.redraw(L.lift.r);
      }
    }
    for (const d of L.doors) {
      if (d.open >= d.want || d.leaf.state !== STILL) continue;
      d.open = Math.min(1, d.open + dt * 5.5);
      d.leaf.q.setFromEuler(new THREE.Euler(0, -HP - (1 - (1 - d.open) ** 2) * 1.75, 0));
      L.kit.redraw(d.leaf);
    }
    const D = this.doorNow;
    D.stair += clamp(D.stairTo - D.stair, -dt * 3.4, dt * 9);
    D.top += clamp(D.topTo - D.top, -dt * 4, dt * 4);
    L.stairDoor.rotation.y = -1.75 * smooth(D.stair);
    L.topDoor.rotation.y = 1.9 * smooth(D.top);

    // ---- Him
    if (this.phase === 'blown') this.stepBlown(dt);
    else if (this.phase === 'roof' || this.phase === 'done') this.stepRoof(dt);
    else if (this.fallT >= 0 && p.alive) this.stepDrop(dt);
    else {
      if (this.phase === 'lift') {
        // Two steps out, as they open
        p.position.z = THREE.MathUtils.lerp(1.45, -0.7, smooth((this.t - 1.9) / 1.1));
      }
      p.update(dt, this.around());
      if (p.alive && p.position.y < -1.1 && this.ps < END) this.goesDown();
      if (this.phase === 'stairs' && p.alive && p.position.z < TOP_DOOR_Z + 0.95) this.outOnTheRoof();
    }

    // ---- It
    this.stepFront(dt);
    this.stepAmbient(dt);
    this.stepShip(dt);
    this.rockets.update(dt);
    this.stepFalls(dt);
    this.stepBits();
    this.stepMen(dt);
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
    L.kit.look(p.position.z, this.running || this.checkpoint > 1 ? -this.front : 1e9, p.camera.position);
    this.stepLight(dt);
    const close = this.running && this.phase === 'run' ? clamp(1 - (this.ps - this.front - 3) / 14, 0, 1) : 0;
    this.rumble?.set(this.phase === 'run' && this.running ? 0.5 + close * 0.7 : this.phase === 'blown' ? 1 : 0);
    this.air?.set(this.fallT >= 0 ? 1 : this.phase === 'roof' || this.phase === 'done' ? 0.4 : this.running && this.phase === 'run' ? 0.35 : this.wash * 0.15);
    this.shake = Math.max(this.shake - dt * 2.6, close * 0.35);
    this.edgeEl.style.opacity = (close * close * 0.8).toFixed(3);
    this.flashK = Math.max(0, this.flashK - dt * 3.4);
    this.flashEl.style.opacity = this.flashK.toFixed(3);
    this.caption.update(dt);
    const cam = p.camera;
    if (Math.abs(cam.fov - 74) > 0.01) {
      cam.fov = 74;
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
  private liftK = 0;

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
        this.warmUp(renderer, this.player.camera);
      } else {
        kit.look(this.player.position.z, -this.front);
        kit.flush();
        renderer.render(this.scene, this.player.camera);
      }
      if (!this.warmLeft) {
        this.uzis.reloadT = -1;
        this.uzis.shown = this.phase !== 'lift';
        if (!this.uzis.shown) this.uzis.raise = 0;
        this.uzis.update(0, { dx: 0, dy: 0 }, 0, 0);
      }
      return;
    }
    renderer.render(this.scene, this.player.camera);
  }
}
