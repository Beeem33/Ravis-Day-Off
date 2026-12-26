import * as THREE from 'three';
import type { GameScene } from '../core/GameEngine';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { civic, bossCar, WHEEL_RIM } from '../environment/VehicleProps';
import { fleetMats, wellBike, wellCar, type FleetMats } from '../environment/WellFleet';
import type { CarRig } from './Level8Contracts';
import { CivicInterior } from '../environment/CivicInterior';
import { RaviVisual, type RaviRig, type SeatPose } from '../entities/RaviVisual';
import { WheelGrip, WHEEL_TURN, wheelInModel } from '../entities/WheelGrip';
import { ParticleManager } from '../fx/ParticleManager';
import { buildWell, frame, makeFrame, prof, H, R, RF, V_MIN, V_TOP, VF, type Well } from '../environment/WellBuilder';
import { smooth, clamp01, wrapAngle } from './cutscene';
import { Enemy } from '../entities/Enemy';

/**
 * WellScene — Level 9, part two: out of the parking lot after the boss, and
 * straight into a Maut ka Kuan at the mela, in the middle of a race.
 *
 *  1. In (a cutscene): the drum from over the rail — cars and bikes going
 *     round its wall, the crowd going mad — and the gate at its foot banging
 *     open: the boss's car through it, onto the floor and up the wall. Then
 *     Ravi's, out of his own eyes, through the other gate, across the drum.
 *  2. The chase, on the wall, till he catches him: a tap on the boss's car. The car holds to it as long as
 *     it's going fast enough (the wall pushes back on the tyres as hard as
 *     the car's swinging round; below about thirty it can't hold the weight
 *     and he slides down it). Racers everywhere at every height to get round,
 *     and the boss ahead, keeping his distance, and throwing his car up or
 *     down the wall whenever Ravi gets in behind him.
 *  3. The tap again (a replay, three seconds), through Ravi's windscreen: up
 *     to the boss's bumper, into it, and the boss out of his window looking
 *     back at who that was.
 *  4. Caught (a cutscene): the boss bolts — down off the wall, round the
 *     floor and out through his gate, Ravi right on his bumper the whole way
 *     (along the line the boss takes, half a second behind him), through the
 *     tunnel after him and out — on to the street.
 *
 * The song plays the whole time. Physics on the wall: the car's state is
 * where it is on the surface (θ round the axis, v up the profile), its
 * heading there (ψ: 0 round the way θ grows, + up the wall), and its
 * velocity in the surface (vt round, vw up). Gravity pulls down the profile;
 * the tyres can push across the car as hard as the wall presses on them
 * (μ·N, N from gravity on the floor, and from swinging round the drum on the
 * wall); what's left over, it slides.
 */

type Phase = 'intro' | 'chase' | 'replay' | 'caught' | 'failed' | 'done';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

const G = 9.81;
const MU = 1.1;
const ENGINE = 8.5;
const TOP = 43;
const BRAKE = 13;
const WHEELBASE = 2.6;
/** On his tail out of the drum: how far behind the boss he follows his line (s). */
const TRAIL_LAG = 0.42;
/** The replay of the tap: when he hits him, when the boss is out of his window and when he's back in it, and the end of it (s). */
const RP = { hit: 0.95, out: 1.12, look: 1.55, back: 2.45, end: 3 } as const;
/** Bumper to bumper, middle to middle (m), and as close as they can be side by side. */
const TOUCH_L = 4.7;
const TOUCH_W = 2.05;
const SONG = 'audio/big-dawgs.mp3';
/** Where the tunnel brings a car out onto the floor (θ, v). */
const IN_TH = 0.55;
const IN_V = -2;

/** A car (or bike) in the race, or the boss: driven along the surface, not simulated. */
interface Runner {
  g: THREE.Object3D;
  th: number;
  v: number;
  vv: number;
  speed: number;
  base: number;
  amp: number;
  w: number;
  ph: number;
  cruise: number;
  /** How close another car can get (m). */
  rad: number;
  bike: boolean;
  wheels: THREE.Object3D[];
  wheelR: number;
  steer: THREE.Object3D[];
  /** Where he's drawn, off from where he is: a shove goes in here and dies away, so nobody jumps. */
  oth: number;
  ov: number;
}

/** How long and how wide a shadow lies under each (m, half). */
const SHADOW = { car: [2.15, 1.0], bike: [1.15, 0.36], sedan: [2.6, 1.15] } as const;

export class WellScene implements GameScene {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.05, 600);
  private phase: Phase = 'intro';
  private t = 0;
  private chaseT = 0;
  private failT = 0;
  private well!: Well;
  private particles!: ParticleManager;

  // ---- his car
  private rig!: CarRig;
  private interior: CivicInterior | null = null;
  private driverRig: RaviRig | null = null;
  private wheelGrip: WheelGrip | null = null;
  private th = IN_TH;
  private v = IN_V;
  private psi = 0;
  private vt = 0;
  private vw = 0;
  private steerNow = 0;
  private throttleNow = 0;
  private slide = 0;
  private damage = 0;
  private hitCd = 0;
  private shake = 0;
  private headYaw = 0;
  private headPitch = 0;
  private lookIdle = 0;
  private lastPos = new THREE.Vector3();
  private lastVel = new THREE.Vector3();
  private carAcc = new THREE.Vector3();
  /** On the path in through the tunnel (world), or on the surface. */
  private scripted = true;

  // ---- the boss and the race
  private bossRig!: CarRig;
  private boss!: Runner;
  private bossOut: { pts: THREE.Vector3[]; s: number } | null = null;
  private bossIn: { s: number; on: boolean } = { s: 0, on: false };
  private bossGone = false;
  private goneT = 0;
  private racers: Runner[] = [];
  private everyone: Runner[] = [];
  private fleet: FleetMats = fleetMats();
  private envRT: THREE.WebGLRenderTarget | null = null;
  private shadows!: THREE.Mesh;
  private roar: { set(k: number): void; stop(): void } | null = null;
  private hype = 0;
  /** His own shoves, dying away (see Runner.oth); and what was left over when the car was handed to him. */
  oth = 0;
  ov = 0;
  private handP = new THREE.Vector3();
  private handQ = new THREE.Quaternion();
  private handK = 0;
  private size = { w: 1, h: 1 };
  private bossText = '';
  /** Where the boss has been (the last few seconds): the line Ravi follows him out on. */
  private trail: { t: number; p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  private caughtT = 0;
  private caughtFrom = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private caughtTh = 0;
  private autoSpeed = 0;
  private camAcross = 0;
  /** Throwing his car out of Ravi's way: where to on the wall, for how much longer, and how long till he can again. */
  private dodge = { v: 0, t: 0, cd: 2 };
  /** The tap, played again: how far in, how high on the wall, how far to one side Ravi was. */
  private replay = { t: 0, th: 0, v: 0, off: 0, speed: 0 };
  /** The boss himself, at his wheel: only seen when his window's down. */
  private bossMan!: Enemy;
  private bossWindow: { attr: THREE.BufferAttribute; tops: { i: number; x: number; y: number }[]; sillX: number; sillY: number } | null = null;
  private replayEl!: HTMLElement;

  // ---- sound
  private engine: { setSpeed(mps: number, throttle: number): void; setGain(g: number): void; stop(): void } | null = null;
  private tyres: { set(slide: number): void; stop(): void } | null = null;

  // ---- UI
  private ui!: HTMLElement;
  private speedEl!: HTMLElement;
  private dmgEl!: HTMLElement;
  private objEl!: HTMLElement;
  private warnEl!: HTMLElement;
  private bossEl!: HTMLElement;
  private failEl!: HTMLElement;
  private fadeEl!: HTMLElement;
  private barsEl!: HTMLElement;
  private handedOff = false;
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private clickHandler = (): void => this.onClick();
  private unsubs: (() => void)[] = [];

  private static readonly F = makeFrame();
  private static readonly F2 = makeFrame();
  private static readonly UP = new THREE.Vector3(0, 1, 0);
  private static readonly OUT = new THREE.Vector3(0, 0, 1);
  private static readonly m4 = new THREE.Matrix4();
  private static readonly tA = new THREE.Vector3();
  private static readonly tB = new THREE.Vector3();
  private static readonly tC = new THREE.Vector3();

  /** The tunnel in: from out under the gallery, in through the gate and round onto the floor. */
  private static readonly IN_PATH: THREE.Vector3[] = (() => {
    const out: THREE.Vector3[] = [];
    for (let z = R + 16; z > R - RF + 0.5; z -= 1) out.push(V(0, 0, z));
    const P1 = V(0, 0, R - RF + 0.5);
    const C = V(0, 0, R - RF - 3.2);
    const end = R - RF + IN_V;
    const P2 = V(Math.sin(IN_TH) * end, 0, Math.cos(IN_TH) * end);
    for (let i = 1; i <= 16; i++) {
      const u = i / 16;
      out.push(P1.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(C, 2 * u * (1 - u)).addScaledVector(P2, u * u));
    }
    return out;
  })();

  /** How long that is: what's left of a step past the end of it is driven on the floor. */
  private static readonly IN_LEN = WellScene.IN_PATH.reduce((l, p, i, a) => (i ? l + p.distanceTo(a[i - 1]) : 0), 0);

  /** Ravi's way in: the same, through the gate across the drum from the boss's. */
  private static readonly RAVI_PATH: THREE.Vector3[] = WellScene.IN_PATH.map((p) => V(-p.x, p.y, -p.z));

  constructor(private ctx: GameContext) {}

  enter(): void {
    const { audio, bus } = this.ctx;
    this.well = buildWell(this.scene, this.fleet);
    this.particles = new ParticleManager(this.scene, {});
    this.scene.add(this.camera);

    // His Civic, the hubcap long gone; the boss's car
    this.rig = civic();
    (this.rig as { hubcap?: THREE.Object3D }).hubcap?.removeFromParent();
    this.scene.add(this.rig.group);
    this.interior = new CivicInterior(this.rig);
    this.rig.headlights.emissiveIntensity = 2;
    this.buildDriver();
    this.bossRig = bossCar();
    this.bossRig.headlights.emissiveIntensity = 2;
    this.scene.add(this.bossRig.group);
    this.buildBossMan();
    this.boss = { g: this.bossRig.group, th: IN_TH, v: IN_V, vv: 0, speed: 16, base: 8, amp: 2.4, w: 0.33, ph: 0, cruise: 26, rad: 2.6, bike: false, wheels: [], wheelR: 0.33, steer: [], oth: 0, ov: 0 };
    this.bossRig.group.visible = false;
    this.buildRace();
    this.buildShadows();

    this.buildUI();
    this.engine = audio.engineLoop();
    this.tyres = audio.tyreSlideLoop();
    this.roar = audio.crowdRoar();
    audio.startTrackMusic(SONG, 0, 0, 0.62, 0.4);
    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.measure();
      })
    );
    document.addEventListener('keydown', this.keyHandler);
    document.addEventListener('click', this.clickHandler);
    this.placeOnPath(this.rig.group, 0, WellScene.RAVI_PATH);
    this.rig.group.visible = false;
  }

  exit(): void {
    for (const u of this.unsubs) u();
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('click', this.clickHandler);
    this.engine?.stop();
    this.tyres?.stop();
    this.roar?.stop();
    this.envRT?.dispose();
    this.interior?.dispose();
    this.ui.remove();
    this.ctx.audio.stopTrackMusic(0.8);
  }

  // ------------------------------------------------------------- building

  /** Ravi at the wheel, as the street has him. */
  private buildDriver(): void {
    const rig = this.rig;
    RaviVisual.whenReady(() => {
      const r = RaviVisual.rig('body');
      r.root.rotation.y = Math.PI;
      const axle = rig.body.position.y;
      r.root.position.set(rig.seat.hip.x, -axle, rig.seat.hip.z);
      rig.body.add(r.root);
      const fwd = rig.seat.hip.z - rig.seat.wheel.z;
      const wy = rig.seat.wheel.y;
      const grip = { fingers: [[70, 80, 40], [72, 82, 40], [74, 84, 42], [76, 86, 44]], thumb: [0.45, 0.5, 0.3] } as const;
      const shape = (): never => ({ fingers: grip.fingers.map((f) => [...f]), thumb: [...grip.thumb] }) as never;
      const pose: SeatPose = {
        hips: V(0, rig.seat.hip.y, 0),
        lean: [-10, 3, 3, 2, 2, -2],
        legs: {
          l: { ankle: V(0.16, 0.14, fwd + 0.42), knee: V(0.12, 0.8, 1) },
          r: { ankle: V(-0.14, 0.14, fwd + 0.42), knee: V(-0.12, 0.8, 1) }
        },
        arms: {
          l: { wrist: V(0.17, wy + 0.04, fwd - 0.06), along: V(-0.25, 0.55, 0.8), palm: V(-0.75, -0.1, 0.6), elbow: V(0.6, -0.6, -0.4), shape: shape() },
          r: { wrist: V(-0.17, wy + 0.04, fwd - 0.06), along: V(0.25, 0.55, 0.8), palm: V(0.75, -0.1, 0.6), elbow: V(-0.6, -0.6, -0.4), shape: shape() }
        }
      };
      r.seat(pose);
      this.driverRig = r;
      this.wheelGrip = new WheelGrip(r, { ...wheelInModel(rig.seat, 0), radius: WHEEL_RIM });
    });
  }

  /** The boss in his seat, and his window: one piece of the car's glass with the rest, so its corners are found by where they are. */
  private buildBossMan(): void {
    const e = (this.bossMan = new Enemy(new THREE.Vector3(), 0, 7, { name: 'THE BOSS', boss: true }));
    e.root.rotation.order = 'YXZ';
    e.setSitting(true, true);
    e.setFurious();
    e.freeHands = true;
    e.root.visible = false;
    this.bossRig.body.add(e.root);
    const panes: THREE.Mesh[] = [];
    this.bossRig.body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.surface === 'glass') panes.push(m);
    });
    const g = panes.sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count)[0];
    if (!g) return;
    g.geometry = g.geometry.clone();
    const attr = g.geometry.attributes.position as THREE.BufferAttribute;
    const win: number[] = [];
    for (let i = 0; i < attr.count; i++) if (attr.getX(i) < -0.6 && attr.getZ(i) > -0.62 && attr.getZ(i) < 0.36) win.push(i);
    if (!win.length) return;
    const sillY = Math.min(...win.map((i) => attr.getY(i)));
    const sillX = Math.min(...win.map((i) => attr.getX(i)));
    this.bossWindow = { attr, sillX, sillY, tops: win.filter((i) => attr.getY(i) > sillY + 0.15).map((i) => ({ i, x: attr.getX(i), y: attr.getY(i) })) };
  }

  /** His window down (1) or up (0). */
  private setBossWindow(k: number): void {
    const w = this.bossWindow;
    if (!w) return;
    for (const t of w.tops) w.attr.setXY(t.i, THREE.MathUtils.lerp(t.x, w.sillX, k), THREE.MathUtils.lerp(t.y, w.sillY, k));
    w.attr.needsUpdate = true;
  }

  /**
   * The boss at his wheel, `k` of the way out of his window and round to look
   * back over his shoulder; `jolt` thrown back in his seat by the bump.
   */
  private poseBossMan(k: number, jolt: number, dt: number): void {
    const e = this.bossMan;
    const seat = this.bossRig.seat;
    const axle = this.bossRig.body.position.y;
    e.position.set(seat.hip.x - 0.2 * k, seat.hip.y - axle - 0.5 + 0.16 * k, seat.hip.z - 0.02 - 0.12 * k);
    e.yaw = 0;
    const t = this.replay.t;
    e.pose = {
      // (off the wheel, and his right fist up at whoever that was)
      handR: V(0.12, 1.02, -0.42).lerp(V(0.36, 1.42 + 0.05 * Math.sin(t * 21), -0.34), k),
      handL: V(-0.2, 1.02, -0.42).lerp(V(-0.24, 0.92, -0.34), k),
      lean: 0.06 + 0.22 * jolt - 0.1 * k,
      twist: 0.25 * k,
      head: new THREE.Euler(0.02 * k + 0.35 * jolt, (0.62 + 0.05 * Math.sin(t * 7)) * k, 0.12 * k)
    };
    e.poseCurl = 1;
    e.update(dt);
    // (up on one hip and round in his seat, leaning out over the door)
    e.root.quaternion.setFromAxisAngle(WellScene.OUT, 0.62 * k).multiply(WellScene.qB.setFromAxisAngle(WellScene.UP, 2.55 * k));
  }

  /** The race: four cars and four bikes, round and round at every height, and what they're doing up there. */
  private buildRace(): void {
    const m = this.fleet;
    const cars = [
      wellCar({ color: 0xe9e4d6, second: 0xb8281e, num: '7', name: 'RAJA', out: ['r'], shirt: 0xc23b2a }, m),
      wellCar({ color: 0xa8261c, second: 0xe8d9b0, num: '3', name: 'TOOFAN', out: ['l'], shirt: 0xe0b040 }, m),
      wellCar({ color: 0x2d6290, second: 0xe9e4d6, num: '11', name: 'BIJLI', out: ['r', 'l'], shirt: 0xd8d2c4 }, m),
      wellCar({ color: 0xd39a26, second: 0x23262e, num: '9', name: 'SHER', out: ['r'], shirt: 0x2e5e8c }, m)
    ];
    cars.forEach((p, i) => {
      this.scene.add(p.g);
      this.racers.push({ g: p.g, th: i * 1.6 + 2.2, v: 7 + (i % 2) * 3, vv: 0, speed: 0, base: 6.8 + i * 1.8, amp: 1.2 + (i % 2), w: 0.25 + i * 0.06, ph: i * 1.7, cruise: 21 + i * 1.6, rad: 2.3, bike: false, wheels: p.wheels, wheelR: p.wheelR, steer: p.steer, oth: 0, ov: 0 });
    });
    const bikes = [
      wellBike({ color: 0x20242c, shirt: 0xd8d2c4, hair: 'SidePart', act: 'spread' }, m),
      wellBike({ color: 0x8c1f1a, shirt: 0x2e5e8c, hair: 'SidePart', act: 'ride' }, m),
      wellBike({ color: 0x2f5a3c, shirt: 0xc9693a, hair: null, act: 'fist' }, m),
      wellBike({ color: 0x23354f, shirt: 0xa8322a, hair: 'SidePart', act: 'low' }, m)
    ];
    bikes.forEach((p, i) => {
      this.scene.add(p.g);
      this.racers.push({ g: p.g, th: i * 1.55 + 0.9, v: 9 + i, vv: 0, speed: 0, base: 9 + (i % 2) * 3, amp: 2.4, w: 0.4 + i * 0.05, ph: i * 2.3, cruise: 23 + i * 1.3, rad: 1.7, bike: true, wheels: p.wheels, wheelR: p.wheelR, steer: p.steer, oth: 0, ov: 0 });
    });
    for (const r of this.racers) r.speed = r.cruise;
    this.everyone = [...this.racers, this.boss];
  }

  // ---- a soft shadow under each of them, bent to whatever they're on

  private static readonly SX = 6;
  private static readonly SY = 4;

  private buildShadows(): void {
    const n = this.racers.length + 2;
    const { SX, SY } = WellScene;
    const per = (SX + 1) * (SY + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * per * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const uv = new Float32Array(n * per * 2);
    const idx: number[] = [];
    for (let k = 0; k < n; k++) {
      for (let j = 0; j <= SY; j++) for (let i = 0; i <= SX; i++) uv.set([(i / SX) * 2 - 1, (j / SY) * 2 - 1], (k * per + j * (SX + 1) + i) * 2);
      for (let j = 0; j < SY; j++) {
        for (let i = 0; i < SX; i++) {
          const a = k * per + j * (SX + 1) + i;
          idx.push(a, a + 1, a + SX + 1, a + 1, a + SX + 2, a + SX + 1);
        }
      }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.shadows = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        // (a box with its corners round, soft at the edge)
        fragmentShader: 'varying vec2 vU; void main(){ vec2 q = max(abs(vU) - vec2(0.5, 0.35), 0.0) / vec2(0.5, 0.65); float a = 1.0 - smoothstep(0.0, 1.0, length(q)); gl_FragColor = vec4(0.035, 0.018, 0.01, 0.72 * a * a); }'
      })
    );
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.scene.add(this.shadows);
  }

  private setShadows(): void {
    const P = this.shadows.geometry.attributes.position as THREE.BufferAttribute;
    let k = 0;
    const one = (g: THREE.Object3D, half: readonly [number, number]): void => {
      const { SX, SY } = WellScene;
      let o = k++ * (SX + 1) * (SY + 1);
      const p = g.position;
      const rho = Math.hypot(p.x, p.z);
      // (off the drum's own surface — out in the tunnel — there's none)
      const on = g.visible && (p.y > 0.2 || rho < R - RF + 0.1);
      const th = Math.atan2(p.x, p.z);
      const v = p.y > RF ? VF + p.y - RF : rho < R - RF ? rho - (R - RF) : RF * Math.atan2(rho - (R - RF), RF - p.y);
      const f = frame(th, v, WellScene.F2);
      const r = Math.max(4, f.r);
      const d = WellScene.tA.set(0, 0, -1).applyQuaternion(g.quaternion);
      const ct = d.dot(f.t);
      const cw = d.dot(f.w);
      for (let j = 0; j <= SY; j++) {
        for (let i = 0; i <= SX; i++) {
          if (!on) {
            P.setXYZ(o++, 0, -5, 0);
            continue;
          }
          const a = ((i / SX) * 2 - 1) * half[0];
          const b = ((j / SY) * 2 - 1) * half[1];
          const q = frame(th + (a * ct - b * cw) / r, v + a * cw + b * ct, WellScene.F2);
          P.setXYZ(o++, q.p.x + q.n.x * 0.012, q.p.y + q.n.y * 0.012, q.p.z + q.n.z * 0.012);
        }
      }
    };
    for (const r of this.racers) one(r.g, r.bike ? SHADOW.bike : SHADOW.car);
    one(this.boss.g, SHADOW.sedan);
    one(this.rig.group, SHADOW.sedan);
    P.needsUpdate = true;
  }

  // ------------------------------------------------------------- UI

  private buildUI(): void {
    const el = document.createElement('div');
    el.innerHTML = `
      <style>
        .wl { position:absolute; inset:0; pointer-events:none; font-family:'Courier New',monospace; color:#fff3dc; text-shadow:0 1px 3px rgba(0,0,0,0.9); }
        .wl-speed { position:absolute; right:34px; bottom:30px; text-align:right; }
        .wl-speed b { font-size:54px; letter-spacing:2px; }
        .wl-speed span { font-size:13px; letter-spacing:4px; margin-left:8px; color:#e6d3b3; }
        .wl-dmg { position:absolute; right:34px; bottom:104px; display:flex; align-items:center; gap:10px; font-size:11px; letter-spacing:3px; }
        .wl-dmg i { display:block; width:150px; height:7px; border:1px solid rgba(255,243,220,0.6); }
        .wl-dmg i b { display:block; height:100%; width:100%; background:#52e07a; transition:width 0.25s, background 0.25s; }
        .wl-obj { position:absolute; left:50%; top:62px; transform:translateX(-50%); font-size:15px; letter-spacing:5px; white-space:nowrap; transition:opacity .4s; }
        .wl-warn { position:absolute; left:50%; top:40%; transform:translate(-50%,-50%); font-size:20px; letter-spacing:5px; color:#ff6a50; opacity:0; font-weight:bold; }
        .wl-vig { position:absolute; inset:0; background:radial-gradient(ellipse at 50% 46%, rgba(40,16,4,0) 55%, rgba(40,16,4,0.42) 100%); }
        .wl-boss { position:absolute; left:0; top:0; will-change:transform; font-size:12px; letter-spacing:3px; color:#ff6a50; white-space:nowrap; transform:translate(-50%,-50%); display:none; }
        .wl-boss:before { content:''; display:block; width:16px; height:16px; margin:0 auto 4px; border:2px solid #ff6a50; transform:rotate(45deg); }
        .wl-fail { position:absolute; left:50%; top:45%; transform:translate(-50%,-50%); text-align:center; opacity:0; transition:opacity .5s; }
        .wl-fail b { display:block; font-size:44px; letter-spacing:8px; color:#ff5a3c; }
        .wl-fail span { font-size:14px; letter-spacing:4px; }
        .wl-fail.on { opacity:1; }
        .wl-fade { position:absolute; inset:0; background:#000; opacity:0; }
        .wl-bars:before, .wl-bars:after { content:''; position:absolute; left:0; right:0; height:11vh; background:#000; transition:transform .6s; }
        .wl-bars:before { top:0; } .wl-bars:after { bottom:0; }
        .wl-bars.off:before { transform:translateY(-100%); } .wl-bars.off:after { transform:translateY(100%); }
        .wl-replay { position:absolute; left:4vw; top:calc(11vh + 16px); font-size:17px; letter-spacing:6px; font-weight:bold; opacity:0; }
        .wl-replay:before { content:''; display:inline-block; width:11px; height:11px; margin-right:12px; border-radius:50%; background:#ff3b2a; }
        .wl-replay.on { opacity:1; }
        .wl-hud { transition:opacity .5s; }
        .wl-hud.off { opacity:0; }
      </style>
      <div class="wl">
        <div class="wl-vig"></div>
        <div class="wl-bars"></div>
        <div class="wl-hud off">
          <div class="wl-speed"><b>0</b><span>MPH</span></div>
          <div class="wl-dmg">CAR <i><b></b></i></div>
          <div class="wl-boss">BOSS</div>
        </div>
        <div class="wl-obj"></div>
        <div class="wl-warn">TOO SLOW — YOU'RE SLIDING OFF</div>
        <div class="wl-fail"><b>WRECKED</b><span>CLICK OR PRESS R TO TRY AGAIN</span></div>
        <div class="wl-replay">REPLAY</div>
        <div class="wl-fade"></div>
      </div>`;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    const q = (s: string): HTMLElement => el.querySelector(s) as HTMLElement;
    this.speedEl = q('.wl-speed b');
    this.dmgEl = q('.wl-dmg i b');
    this.objEl = q('.wl-obj');
    this.warnEl = q('.wl-warn');
    this.bossEl = q('.wl-boss');
    this.failEl = q('.wl-fail');
    this.fadeEl = q('.wl-fade');
    this.barsEl = q('.wl-bars');
    this.replayEl = q('.wl-replay');
    this.measure();
  }

  private measure(): void {
    this.size.w = this.ctx.uiRoot.clientWidth || window.innerWidth;
    this.size.h = this.ctx.uiRoot.clientHeight || window.innerHeight;
  }

  private setObjective(s: string): void {
    this.objEl.textContent = s;
  }

  private onKey(e: KeyboardEvent): void {
    if (this.phase === 'failed' && this.failT > 1 && (e.code === 'KeyR' || e.code === 'Space' || e.code === 'Enter')) this.ctx.bus.emit(Events.RestartWell);
    if (this.phase === 'failed' && e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
  }

  private onClick(): void {
    if (this.phase === 'failed' && this.failT > 1) {
      this.ctx.bus.emit(Events.RestartWell);
      return;
    }
    if (!this.ctx.input.pointerLocked) this.ctx.input.requestPointerLock();
  }

  // ------------------------------------------------------------- placing

  /** A car on the surface at (θ, v), heading ψ. */
  private place(g: THREE.Object3D, th: number, v: number, psi: number): void {
    const f = frame(th, v, WellScene.F);
    const fwd = WellScene.tA.copy(f.t).multiplyScalar(Math.cos(psi)).addScaledVector(f.w, Math.sin(psi));
    const right = WellScene.tB.crossVectors(fwd, f.n);
    const back = WellScene.tC.copy(fwd).negate();
    WellScene.m4.makeBasis(right, f.n, back);
    g.quaternion.setFromRotationMatrix(WellScene.m4);
    // (four wheels on the inside of a curve: it sits a touch proud of it, more so through the bend at the foot)
    const bend = v > -0.8 && v < VF + 0.8 ? Math.sin(((v + 0.8) / (VF + 1.6)) * Math.PI) : 0;
    g.position.copy(f.p).addScaledVector(f.n, 0.04 * f.dy + 0.07 * bend);
  }

  /** On the path in, `s` metres along it: level, on the ground, facing along it. */
  private placeOnPath(g: THREE.Object3D, s: number, pts: THREE.Vector3[] = WellScene.IN_PATH): boolean {
    let acc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const seg = pts[i].distanceTo(pts[i + 1]);
      if (acc + seg >= s) {
        const u = (s - acc) / seg;
        g.position.lerpVectors(pts[i], pts[i + 1], u);
        const d = WellScene.tA.subVectors(pts[i + 1], pts[i]);
        g.rotation.set(0, Math.atan2(-d.x, -d.z), 0);
        return false;
      }
      acc += seg;
    }
    g.position.copy(pts[pts.length - 1]);
    return true;
  }

  /** The heading on the surface at (θ, v) of a world direction (on the floor). */
  private headingOf(th: number, v: number, dir: THREE.Vector3): number {
    const f = frame(th, v, WellScene.F2);
    return Math.atan2(dir.dot(f.w), dir.dot(f.t));
  }

  // ------------------------------------------------------------- the loop

  /** Skippable: in through the gates; and the tap again, and him bolting. */
  get cutscene(): boolean {
    return this.phase === 'intro' || this.phase === 'replay' || this.phase === 'caught';
  }

  update(dt: number): void {
    dt = Math.min(dt, 1 / 20);
    this.t += dt;
    this.particles.update(dt);
    this.hitCd = Math.max(0, this.hitCd - dt);
    this.shake = Math.max(0, this.shake - dt * 2);
    const slow = this.phase === 'replay' ? this.replaySlow() : 1;
    for (const r of this.racers) this.runRacer(r, dt * slow);
    switch (this.phase) {
      case 'intro':
        this.updateIntro(dt);
        break;
      case 'chase':
        this.updateChase(dt);
        break;
      case 'replay':
        this.updateReplay(dt);
        break;
      case 'caught':
        this.updateCaught(dt);
        break;
      case 'failed':
        this.failT += dt;
        this.coast(dt);
        break;
      case 'done':
        break;
    }
    // They're all watching whoever's nearest the trouble, and louder the higher he is under them
    const eye = this.phase === 'intro' ? (this.boss.g.visible ? this.boss.g : this.racers[0].g) : this.rig.group;
    const want = this.phase === 'failed' ? 0.2 : 0.35 + 0.65 * clamp01(eye.position.y / H);
    this.hype += (want - this.hype) * Math.min(1, dt * 1.5);
    this.well.update(dt, Math.atan2(eye.position.x, eye.position.z), this.hype);
    this.roar?.set(0.16 + 0.34 * this.hype);
    // Where the boss has been, for following him out
    if (this.boss.g.visible && !this.bossGone) {
      const old = this.trail.length > 2 && this.trail[0].t < this.t - 4 ? this.trail.shift()! : { t: 0, p: new THREE.Vector3(), q: new THREE.Quaternion() };
      old.t = this.t;
      old.p.copy(this.boss.g.position);
      old.q.copy(this.boss.g.quaternion);
      this.trail.push(old);
    }
    this.updateCar(dt);
    this.setShadows();
    this.updateCamera(dt);
    this.updateHud();
    this.ctx.input.endFrame();
  }

  // ---- in

  private updateIntro(dt: number): void {
    const t = this.t;
    // The boss's gate bangs open, and shuts behind him; then Ravi's, across the drum, the same
    this.well.setGate(0, smooth(clamp01((t - 0.4) / 0.6)) * (1 - smooth(clamp01((t - 3.6) / 0.6))));
    this.well.setGate(1, smooth(clamp01((t - 2.4) / 0.5)) * (1 - smooth(clamp01((t - 6.4) / 0.6))));
    if (t > 2.45 && t - dt <= 2.45) this.ctx.audio.carCrash(16, true);
    if (t > 0.45 && t - dt <= 0.45) this.ctx.audio.carCrash(18, true);
    // The boss through it and onto the floor, then up the wall on his own
    if (t > 1.0 && !this.bossIn.on && this.boss.th === IN_TH && this.bossIn.s === 0) {
      this.bossIn.on = true;
      this.bossRig.group.visible = true;
    }
    if (this.bossIn.on) {
      this.bossIn.s += 19 * dt;
      if (this.placeOnPath(this.boss.g, this.bossIn.s)) {
        this.bossIn.on = false;
        this.boss.th = IN_TH + (this.bossIn.s - WellScene.IN_LEN) / (R - RF + IN_V);
        this.boss.v = IN_V;
        // (as he was going: round, and out toward the wall)
        this.boss.speed = 17.5;
        this.boss.vv = 7.4;
        this.bossIn.s = -1;
        this.place(this.boss.g, this.boss.th, this.boss.v, 0.4);
      }
      this.spinWheels(this.bossRig, 19, dt);
    } else if (this.bossIn.s < 0) this.runBoss(dt);
    // Ravi after him: through the tunnel, out of his own eyes
    if (t > 3.0) {
      this.rig.group.visible = true;
      const s = (t - 3.0) * 13;
      if (this.placeOnPath(this.rig.group, s, WellScene.RAVI_PATH)) {
        // On the floor, across the drum from him: his
        this.scripted = false;
        this.th = wrapAngle(Math.PI + IN_TH + (s - WellScene.IN_LEN) / (R - RF + IN_V));
        this.v = IN_V;
        const dir = V(0, 0, -1).applyQuaternion(this.rig.group.quaternion);
        // (round the floor, a touch toward the wall: his to take up it)
        this.psi = Math.min(0.3, this.headingOf(this.th, IN_V, dir));
        this.vt = Math.cos(this.psi) * 15;
        this.vw = Math.sin(this.psi) * 15;
        // (whatever's between the way in and where the car now is, let go of over the next half second)
        this.handP.copy(this.rig.group.position);
        this.handQ.copy(this.rig.group.quaternion);
        this.place(this.rig.group, this.th, this.v, this.psi);
        // (the bit of floor he's gone on by isn't left over: that's him driving)
        this.handP.addScaledVector(dir, s - WellScene.IN_LEN).sub(this.rig.group.position);
        this.handQ.multiply(this.rig.group.quaternion.clone().invert());
        this.handK = 1;
        this.startChase();
      }
    }
    // The crowd going up as they come in
    if (t > 1.1 && t - dt <= 1.1) this.ctx.audio.carWhoosh(2);
  }

  private startChase(): void {
    this.phase = 'chase';
    this.chaseT = 0;
    this.barsEl.classList.add('off');
    (this.ui.querySelector('.wl-hud') as HTMLElement).classList.remove('off');
    this.setObjective('CATCH HIM — TAP HIS CAR · KEEP YOUR SPEED UP ON THE WALL');
    this.ctx.input.requestPointerLock();
  }

  // ---- the chase

  private updateChase(dt: number): void {
    this.chaseT += dt;
    if (this.chaseT > 7 && this.chaseT - dt <= 7) this.setObjective('CATCH HIM — TAP HIS CAR');
    this.runBoss(dt);
    this.drive(dt, this.readInput());
    this.collide();
    if (this.phase === 'chase' && this.damage >= 100) this.fail();
  }

  /**
   * Got him — a tap on his bumper. First, that again, through Ravi's
   * windscreen (updateReplay); then he bolts (bolt).
   * (The mouse is kept hold of all the way through: let go of, the game takes
   * it for him pausing, and puts the menu up.)
   */
  private catchBoss(): void {
    const b = this.boss;
    this.phase = 'replay';
    this.scripted = true;
    this.replay = {
      t: 0,
      th: b.th,
      v: THREE.MathUtils.clamp(b.v, VF + 2.4, V_TOP - 2.4),
      off: THREE.MathUtils.clamp(this.v - b.v, -0.7, 0.7),
      speed: THREE.MathUtils.clamp(b.speed, 24, 30)
    };
    this.oth = this.ov = b.oth = b.ov = 0;
    this.trail.length = 0;
    this.headYaw = this.headPitch = 0;
    this.shake = 0;
    // (nobody between the two of them, or on top of them: anyone who was is round the other side)
    for (const r of this.racers) {
      const along = wrapAngle(r.th - b.th) * R;
      if (along > -26 && along < 18) r.th = wrapAngle(r.th + Math.PI);
    }
    this.bossMan.root.visible = true;
    this.setBossWindow(1);
    this.setObjective('');
    this.replayEl.classList.add('on');
    this.warnEl.style.opacity = '0';
    this.barsEl.classList.remove('off');
    (this.ui.querySelector('.wl-hud') as HTMLElement).classList.add('off');
    this.updateReplay(0);
  }

  /** How fast the replay's running: slowed right down for the hit and the look. */
  private replaySlow(): number {
    const t = this.replay.t;
    return 1 - 0.62 * smooth(clamp01((t - RP.hit + 0.22) / 0.2)) * (1 - smooth(clamp01((t - RP.back + 0.1) / 0.45)));
  }

  /** The tap again: Ravi up behind him, into his bumper, the boss's car thrown forward and wriggling, and the boss out of his window looking back. */
  private updateReplay(dt: number): void {
    const p = this.replay;
    const b = this.boss;
    const was = p.t;
    p.t += dt;
    const t = p.t;
    const slow = this.replaySlow();
    p.th = wrapAngle(p.th + ((p.speed * slow) / R) * dt);
    // How far apart they are, middle to middle: closing, touching, the boss knocked on ahead, and then away
    const since = Math.max(0, t - RP.hit);
    const gap =
      t < RP.hit
        ? TOUCH_L - 0.12 + 4.6 * Math.pow(1 - t / RP.hit, 1.25)
        : TOUCH_L - 0.12 + 1.5 * (1 - Math.exp(-since * 3.2)) + 2.6 * smooth(clamp01((t - RP.back) / 0.6));
    const hit = Math.exp(-since * 2.6) * (since > 0 ? 1 : 0);
    // The boss: his back end kicked out, and caught
    const wag = 0.15 * Math.sin(since * 8.5) * hit;
    const lead = 0.55 * smooth(clamp01((t - 0.3) / 0.6));
    b.th = wrapAngle(p.th + (gap - TOUCH_L) * lead / R);
    b.v = p.v + 0.25 * Math.sin(since * 4) * hit;
    b.speed = p.speed;
    b.vv = 0;
    this.place(b.g, b.th, b.v, wag);
    this.bossRig.body.rotation.z = -wag * 0.35;
    this.bossRig.body.rotation.x = 0.045 * Math.sin(since * 13) * hit;
    this.bossRig.brakelights.emissiveIntensity = since > 0 && t < RP.look ? 2.6 : 0.25;
    this.spinWheels(this.bossRig, p.speed * slow, dt);
    // Ravi, straight up behind him
    this.th = wrapAngle(b.th - gap / R);
    this.v = p.v + p.off * (1 - 0.75 * smooth(clamp01(t / RP.hit))) - 0.1 * hit;
    this.psi = -0.03 * hit * Math.sin(since * 9);
    this.vt = p.speed;
    this.vw = 0;
    this.place(this.rig.group, this.th, this.v, this.psi);
    this.steerNow += (0.25 * Math.sin(since * 6) * hit - this.steerNow) * Math.min(1, dt * 8);
    this.throttleNow += ((t < RP.hit ? 1 : 0.2) - this.throttleNow) * Math.min(1, dt * 8);
    this.autoSpeed = p.speed * slow;
    // The bang
    if (was < RP.hit && t >= RP.hit) {
      const { audio } = this.ctx;
      audio.carCrash(0, false);
      audio.tyreSqueal(1.1, 4);
      this.shake = 1.1;
      const at = this.bossRig.group.localToWorld(WellScene.tA.set(0, 0.5, 2.6));
      this.particles.sparks(at, WellScene.tB.set(0, 1, 0).applyQuaternion(b.g.quaternion), 34);
    }
    // The boss: thrown back in his seat, then out of the window and round
    const out = smooth(clamp01((t - RP.out) / (RP.look - RP.out))) * (1 - smooth(clamp01((t - RP.back) / 0.4)));
    this.poseBossMan(out, Math.sin(clamp01(since / 0.32) * Math.PI) * (since > 0 ? 1 : 0), dt);
    // Cut in, and cut out
    this.fadeEl.style.opacity = String(Math.max(1 - clamp01(t / 0.12), clamp01((t - RP.end + 0.1) / 0.1)));
    if (t >= RP.end) this.bolt();
  }

  /**
   * And he bolts: down off the wall, round the floor and out of his gate.
   * Ravi's car goes with him, along the line he takes, half a second behind;
   * seen from over the rail as they come down, then from Ravi's seat, through
   * the tunnel after him. And on.
   */
  private bolt(): void {
    this.phase = 'caught';
    this.caughtT = 0;
    this.fadeEl.style.opacity = '0';
    this.replayEl.classList.remove('on');
    this.bossMan.root.visible = false;
    this.setBossWindow(0);
    this.bossRig.body.rotation.set(0, 0, 0);
    this.bossRig.brakelights.emissiveIntensity = 0.25;
    this.shake = 0;
    this.autoSpeed = Math.max(18, Math.hypot(this.vt, this.vw));
    this.camAcross = wrapAngle(this.boss.th + Math.PI);
    this.place(this.rig.group, this.th + this.oth, Math.min(V_TOP, this.v + this.ov), this.psi);
    // (how far off the boss's line he is: that closes up, while he goes on along it)
    const at = this.trailAt(this.t - TRAIL_LAG, WellScene.tA, WellScene.qB);
    if (!at) {
      WellScene.tA.copy(this.rig.group.position);
      WellScene.qB.copy(this.rig.group.quaternion);
    }
    // (round the drum first, and then what's left)
    const me = this.rig.group;
    const up = V(0, 1, 0);
    this.caughtTh = at ? wrapAngle(Math.atan2(me.position.x, me.position.z) - Math.atan2(WellScene.tA.x, WellScene.tA.z)) : 0;
    this.caughtFrom.p.copy(me.position).applyAxisAngle(up, -this.caughtTh).sub(WellScene.tA);
    this.caughtFrom.q.setFromAxisAngle(up, -this.caughtTh).multiply(me.quaternion).multiply(WellScene.qB.clone().invert());
    this.boss.speed = Math.max(this.boss.speed, 26);
    this.setObjective('GOT HIM — HE\'S BOLTING FOR THE GATE');
    this.ctx.audio.tyreSqueal(1.2, 8);
  }

  /** The boss's line, `ago` seconds back: where he was and how he sat. */
  private trailAt(time: number, outP: THREE.Vector3, outQ: THREE.Quaternion): boolean {
    const tr = this.trail;
    if (!tr.length) return false;
    if (time <= tr[0].t) {
      outP.copy(tr[0].p);
      outQ.copy(tr[0].q);
      return true;
    }
    for (let i = tr.length - 1; i > 0; i--) {
      const a = tr[i - 1];
      const b = tr[i];
      if (time >= a.t) {
        const u = clamp01((time - a.t) / Math.max(1e-4, b.t - a.t));
        outP.lerpVectors(a.p, b.p, u);
        outQ.slerpQuaternions(a.q, b.q, u);
        return true;
      }
    }
    return false;
  }

  private updateCaught(dt: number): void {
    this.caughtT += dt;
    const ct = this.caughtT;
    // His gate, open for him
    this.well.setGate(0, smooth(clamp01(ct / 0.5)));
    if (!this.bossGone) this.runBoss(dt);
    // Ravi on his tail: his line, half a second behind, eased onto it from where he was when he caught him
    const rig = this.rig.group;
    const was = WellScene.tC.copy(rig.position);
    const p = WellScene.tA;
    const q = WellScene.qB;
    this.trailAt(this.t - TRAIL_LAG, p, q);
    // (and once the boss is out of sight, on down the tunnel after him)
    const last = this.trail[this.trail.length - 1];
    if (this.bossGone && last && this.t - TRAIL_LAG > last.t) p.z += (this.t - TRAIL_LAG - last.t) * 20;
    const k = 1 - smooth(clamp01(ct / 1.8));
    const turn = WellScene.qA.setFromAxisAngle(WellScene.UP, this.caughtTh * k);
    rig.position.copy(p).addScaledVector(this.caughtFrom.p, k).applyQuaternion(turn);
    rig.quaternion.identity().slerp(this.caughtFrom.q, k).multiply(q).premultiply(turn);
    this.autoSpeed = was.distanceTo(rig.position) / Math.max(dt, 1e-3);
    this.throttleNow += (1 - this.throttleNow) * Math.min(1, dt * 6);
    this.steerNow *= Math.max(0, 1 - dt * 4);
    // Out after him: to black, and on to the street
    if (this.bossGone) {
      this.goneT += dt;
      this.fadeEl.style.opacity = String(clamp01((this.goneT - 0.1) / 0.6));
      if (this.goneT > 1.0 && !this.handedOff) {
        this.handedOff = true;
        this.phase = 'done';
        this.ctx.bus.emit(Events.WellComplete);
      }
    }
  }

  private readInput(): { throttle: number; steer: number; handbrake: boolean } {
    const i = this.ctx.input;
    const down = (...k: string[]): boolean => k.some((c) => i.isDown(c));
    const gas = down('KeyW', 'ArrowUp') ? 1 : 0;
    const brake = down('KeyS', 'ArrowDown') ? 1 : 0;
    const left = down('KeyA', 'ArrowLeft') ? 1 : 0;
    const right = down('KeyD', 'ArrowRight') ? 1 : 0;
    return { throttle: gas - brake, steer: right - left, handbrake: down('Space') };
  }

  /** Wrecked: let go of everything and let the wall have it. */
  private coast(dt: number): void {
    this.drive(dt, { throttle: 0, steer: 0, handbrake: false });
    this.runBoss(dt);
  }

  private fail(): void {
    this.phase = 'failed';
    this.failT = 0;
    this.failEl.classList.add('on');
    this.setObjective('');
    this.ctx.audio.carCrash(0, true);
    this.shake = 1.5;
    this.ctx.input.exitPointerLock();
  }

  /**
   * One step of his car on the surface: the engine and the brakes along it,
   * the tyres across it as far as the wall lets them, gravity down it.
   */
  private drive(dt: number, input: { throttle: number; steer: number; handbrake: boolean }): void {
    if (this.scripted) return;
    const f = frame(this.th, this.v, WellScene.F);
    const c = Math.cos(this.psi);
    const s = Math.sin(this.psi);
    // Along the car and across it (+ to its right: up the profile when going round)
    let vf = this.vt * c + this.vw * s;
    let vl = -this.vt * s + this.vw * c;
    // How hard the surface presses on the tyres: gravity where it's flat, the swing round the drum where it's a wall
    const N = Math.max(0, G * f.dr + ((this.vt * this.vt) / f.r) * f.dy);
    const grip = MU * N * (input.handbrake ? 0.45 : 1);
    const gw = -G * f.dy;
    // ---- along: engine, brakes, drag, and the slope
    this.throttleNow += (input.throttle - this.throttleNow) * Math.min(1, dt * 6);
    let a = 0;
    if (input.throttle > 0) a = input.throttle * ENGINE * Math.max(0, 1 - vf / TOP);
    else if (input.throttle < 0) a = vf > 0.5 ? -BRAKE : -4;
    // (no more out of the tyres than the wall's pressing on them)
    a = THREE.MathUtils.clamp(a, -grip - 1, grip + 1);
    a -= 0.0016 * vf * Math.abs(vf) + 0.25 * Math.sign(vf);
    vf += (a + gw * s) * dt;
    // ---- across: the tyres hold it against sliding and the slope, as far as they can
    const gl = gw * c;
    const want = -vl / dt - gl;
    const tyre = THREE.MathUtils.clamp(want, -grip, grip);
    vl += (gl + tyre) * dt;
    this.slide = clamp01(Math.abs(want - tyre) / 8 + (input.handbrake ? Math.min(1, Math.abs(vl) / 6) : 0));
    // ---- steering: a bicycle, less lock the faster it goes; it only turns as hard as the tyres can hold
    this.steerNow += (input.steer - this.steerNow) * Math.min(1, dt * 7);
    const lock = THREE.MathUtils.lerp(0.55, 0.13, clamp01(Math.abs(vf) / 34));
    const held = clamp01(grip / 6);
    this.psi += ((vf * Math.tan(this.steerNow * lock)) / WHEELBASE) * dt * (0.35 + 0.65 * held);
    // (hands off it, going round, she comes back level on her own)
    if (Math.abs(input.steer) < 0.1 && vf > 8 && Math.abs(this.psi) < 1.2) this.psi -= Math.sin(this.psi) * Math.min(1, dt * 0.9);
    this.psi = wrapAngle(this.psi);
    const c2 = Math.cos(this.psi);
    const s2 = Math.sin(this.psi);
    this.vt = vf * c2 - vl * s2;
    this.vw = vf * s2 + vl * c2;
    // ---- where that takes it
    this.th = wrapAngle(this.th + (this.vt / f.r) * dt);
    this.v += this.vw * dt;
    // The platform in the middle, and the cable under the gallery
    // (both turn his nose back along them: he grinds along them, he isn't pinned to them)
    if (this.v < V_MIN) {
      this.v = V_MIN;
      if (this.vw < 0) {
        this.hit(-this.vw, false);
        this.vw = -this.vw * 0.25;
      }
      if (this.psi < 0 && Math.abs(this.psi) < Math.PI / 2) this.psi *= Math.max(0, 1 - dt * 6);
    }
    if (this.v > V_TOP) {
      this.v = V_TOP;
      if (this.vw > 0) {
        this.hit(this.vw, true);
        this.vw = -Math.min(this.vw * 0.25, 2);
      }
      if (this.psi > 0 && this.psi < Math.PI / 2) this.psi *= Math.max(0, 1 - dt * 6);
      this.vt *= 1 - dt * 0.5;
    }
  }

  /** Into something: the bang, the shake, the cost. */
  private hit(speed: number, scrape: boolean): void {
    // (one knock per contact, not one a frame while it lasts)
    if (this.hitCd > 0) return;
    this.hitCd = 0.35;
    if (speed > 2.5) {
      this.damage = Math.min(100, this.damage + Math.max(0, speed - 2.5) * (scrape ? 0.6 : 1.5));
      this.shake = Math.min(1.5, this.shake + speed * 0.06);
    }
    if (scrape || speed < 5) this.ctx.audio.carScrape(0);
    else this.ctx.audio.carCrash(0, speed > 10);
    const at = this.rig.group.localToWorld(WellScene.tA.set(0, 0.6, -2.0));
    this.particles.sparks(at, WellScene.tB.set(0, 1, 0).applyQuaternion(this.rig.group.quaternion), Math.min(30, 6 + speed * 2));
  }

  /** Him against the racers and the boss: shoved apart, the speed shared out. */
  private collide(): void {
    if (this.scripted) return;
    const r = prof(this.v).r;
    const others = this.bossGone || this.bossOut ? this.racers : this.everyone;
    for (const o of others) {
      const du = wrapAngle(o.th - this.th) * r;
      const dv = o.v - this.v;
      const d = Math.hypot(du, dv);
      const min = o.rad + 1.3;
      // (the boss: bumper to bumper, or door to door)
      // (and it's got to be Ravi who's caught him up: the boss coming round into the back of Ravi is only a shove)
      const caught = o === this.boss && du > 0 && this.phase === 'chase';
      if (caught ? (du / TOUCH_L) ** 2 + (dv / TOUCH_W) ** 2 >= 1 : d >= min) continue;
      if (d < 1e-4) continue;
      // The boss: touched — that's him caught
      if (caught) {
        this.catchBoss();
        return;
      }
      const nx = du / d;
      const ny = dv / d;
      // Shoved apart
      const push = min - d;
      this.th = wrapAngle(this.th - (nx * push * 0.6) / r);
      this.v -= ny * push * 0.6;
      this.oth += (nx * push * 0.6) / r;
      this.ov += ny * push * 0.6;
      o.th = wrapAngle(o.th + (nx * push * 0.4) / r);
      o.v += ny * push * 0.4;
      o.oth -= (nx * push * 0.4) / r;
      o.ov -= ny * push * 0.4;
      // Closing speed
      const ot = o.speed;
      const ow = o.vv;
      const rel = (this.vt - ot) * nx + (this.vw - ow) * ny;
      if (rel <= 0) continue;
      const j = rel * (o.bike ? 0.55 : 0.75);
      this.vt -= nx * j;
      this.vw -= ny * j;
      o.speed += nx * rel * (o.bike ? 0.9 : 0.5);
      o.vv += ny * rel * (o.bike ? 1.2 : 0.6);
      this.hit(rel, rel < 4);
      if (o === this.boss && rel > 3) this.ctx.audio.tyreSqueal(0.5, 3);
    }
  }

  // ---- the others

  /** A racer: round at its own speed, up and down the wall in its own long weave. */
  private runRacer(r: Runner, dt: number): void {
    const T = this.t + r.ph * 10;
    let target = THREE.MathUtils.clamp(r.base + r.amp * Math.sin(T * r.w), VF + 1.2, V_TOP - 0.4);
    // The boss bolting for his gate: everyone up out of the bottom of the wall, out of his way
    if (this.phase === 'caught' || this.phase === 'replay') target = Math.max(target, V_TOP - 3.2 + (r.ph % 1) * 2.6);
    // The boss coming up behind: they know whose race it is, and get up or down out of his lane
    if (this.phase === 'chase' && !this.scripted) {
      const back = wrapAngle(r.th - this.boss.th) * R;
      const room = r.bike ? 2.9 : 3.5;
      if (back > -2 && back < 34 && Math.abs(r.v - this.boss.v) < room) {
        const up = r.v > this.boss.v ? this.boss.v + room < V_TOP - 0.4 : this.boss.v - room < VF + 1.2;
        target = this.boss.v + (up ? room : -room);
      }
    }
    // Nobody rides through anybody: whoever's alongside, he keeps his own bit of wall, over or under them
    for (const o of this.racers) {
      if (o === r) continue;
      const along = Math.abs(wrapAngle(o.th - r.th)) * R;
      const room = r.bike && o.bike ? 2.0 : r.bike || o.bike ? 2.5 : 3.0;
      const off = r.v - o.v;
      if (along > 8 || Math.abs(off) >= room) continue;
      const over = off !== 0 ? off > 0 : r.ph > o.ph;
      // (nearly out of wall: the other one makes the room)
      const want = over ? o.v + room : o.v - room;
      if (want > V_TOP - 0.2 || want < VF + 0.9) continue;
      target += (want - target) * (1 - THREE.MathUtils.smoothstep(along, 4.5, 8));
    }
    r.vv += ((target - r.v) * 1.1 - r.vv) * Math.min(1, dt * 1.8);
    // Coming up on the boss in his lane: they sit behind him, not into him
    let cruise = r.cruise;
    const b = this.boss;
    if (b && b.g.visible && !this.bossGone && !this.bossOut) {
      const ahead = wrapAngle(b.th - r.th) * prof(r.v).r;
      if (ahead > 0 && ahead < 14 && Math.abs(b.v - r.v) < (r.bike ? 2.4 : 2.9)) cruise = Math.min(cruise, b.speed - 0.5);
      // (and him on their bumper: they get a move on while they're getting out of his way)
      else if (this.phase === 'chase' && ahead < 0 && ahead > -16 && Math.abs(b.v - r.v) < (r.bike ? 2.8 : 3.4)) cruise = Math.max(cruise, b.speed + 1);
    }
    r.speed += (cruise - r.speed) * Math.min(1, dt * (cruise < r.cruise ? 2.5 : 0.8));
    r.v += r.vv * dt;
    r.v = THREE.MathUtils.clamp(r.v, VF + 0.4, V_TOP);
    r.th = wrapAngle(r.th + (r.speed / prof(r.v).r) * dt);
    this.settle(r, dt);
    this.place(r.g, r.th + r.oth, r.v + r.ov, Math.atan2(r.vv, r.speed));
    for (const w of r.wheels) w.rotation.x -= (r.speed / r.wheelR) * dt;
    const lean = THREE.MathUtils.clamp((target - r.v) * 0.03, -0.12, 0.12);
    for (const s of r.steer) s.rotation.y = lean;
  }

  /** What's left of the last shove, dying away. */
  private settle(r: { oth: number; ov: number }, dt: number): void {
    const k = Math.exp(-dt * 7);
    r.oth = THREE.MathUtils.clamp(r.oth * k, -0.2, 0.2);
    r.ov = THREE.MathUtils.clamp(r.ov * k, -2.5, 2.5);
  }

  /**
   * The boss: ahead of him by a good quarter of a lap if he can help it — faster
   * when Ravi's closing, easing off when he's dropped back — weaving up and
   * down, round whoever's in his way, and away up or down the wall when Ravi
   * gets in behind him. Then, at the end, down off the wall and
   * out of the gate.
   */
  private runBoss(dt: number): void {
    const b = this.boss;
    if (this.bossOut) {
      b.speed += (20 - b.speed) * Math.min(1, dt * 1.5);
      this.bossOut.s += b.speed * dt;
      const pts = this.bossOut.pts;
      const i = Math.min(pts.length - 2, Math.floor(this.bossOut.s));
      const u = clamp01(this.bossOut.s - i);
      b.g.position.lerpVectors(pts[i], pts[i + 1], u);
      const d = WellScene.tA.subVectors(pts[i + 1], pts[i]);
      b.g.quaternion.setFromEuler(new THREE.Euler(0, Math.atan2(-d.x, -d.z), 0));
      this.spinWheels(this.bossRig, 20, dt);
      if (this.bossOut.s >= pts.length - 1) {
        this.bossGone = true;
        b.g.visible = false;
        this.goneT = 0;
        this.well.setGate(0, 1);
      }
      return;
    }
    const leaving = this.phase === 'caught';
    const r = prof(b.v).r;
    // How far ahead of him (metres round)
    const lead = this.scripted ? 30 : wrapAngle(b.th - this.th) * r;
    // (never quite as quick as a Civic flat out: he can be caught, by someone who keeps his foot down
    // and stays on his line; and the longer it goes on, the less he's got left)
    const tired = clamp01((this.chaseT - 25) / 50);
    let want = leaving ? 27 : 25 + THREE.MathUtils.clamp((32 - lead) * 0.32, -5, 7.2 - 2.4 * tired);
    if (b.v < VF) want = Math.max(want, 17);
    // Leaving: down off the wall when the gate's the right way ahead to come down onto the
    // floor just short of it (about a third of a lap); till then he holds his height
    const toGate = (((0 - b.th) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const goDown = leaving && (b.v < VF || toGate < 3.3);
    // Up and down (or down to the gate); round anyone in his way, never through them
    let target = leaving ? (goDown ? IN_V - 0.5 : b.v) : THREE.MathUtils.clamp(b.base + b.amp * Math.sin(this.t * b.w), VF + 1.6, V_TOP - 0.6);
    // Ravi in behind him, on his line: out from in front of him, up the wall or down it, whichever there's room for
    const dg = this.dodge;
    dg.t = Math.max(0, dg.t - dt);
    dg.cd = Math.max(0, dg.cd - dt);
    if (this.phase === 'chase' && !this.scripted) {
      if (dg.cd <= 0 && lead > 0 && lead < 15 && Math.abs(this.v - b.v) < 2.4) {
        const far = 3.4 + Math.random() * 1.8;
        const up = this.v < b.v ? 1 : -1;
        // (room on the wall for it, and nobody else in it)
        const fits = (s: number): boolean => {
          const to = b.v + s * far;
          if (to > V_TOP - 0.6 || to < VF + 1.6) return false;
          return !this.racers.some((o) => {
            const ahead = wrapAngle(o.th - b.th) * r;
            return ahead > -6 && ahead < 22 && (o.v - b.v) * s > 0 && Math.abs(o.v - b.v) < far + 2.6;
          });
        };
        const side = fits(up) ? up : fits(-up) ? -up : 0;
        if (side) {
          dg.v = b.v + side * far;
          dg.t = 1.3 + Math.random() * 0.5;
          dg.cd = dg.t + 1.0 + Math.random() * 0.8 + 1.0 * tired;
          this.ctx.audio.tyreSqueal(0.6, Math.max(3, lead));
        }
      }
      if (dg.t > 0) target = THREE.MathUtils.clamp(dg.v, VF + 1.6, V_TOP - 0.6);
    }
    const LO = leaving ? V_MIN : VF + 1.2;
    const HI = V_TOP - 0.4;
    // Anyone alongside or close ahead fences him into the lane he's in; anyone
    // further up the track just keeps him out of their lane
    let lo = LO;
    let hi = HI;
    const lanes: [number, number][] = [];
    let blocker: Runner | null = null;
    let avoiding = false;
    // (Ravi too, when it's Ravi he's coming up on)
    const inWay: Runner[] = !leaving && !this.scripted && lead < 0 ? [...this.racers, { ...b, th: this.th, v: this.v, speed: this.vt, bike: false }] : this.racers;
    for (const o of inWay) {
      // (bolting, he goes where he likes; they're climbing out of his way, and keepClear has the rest)
      if (leaving) break;
      if (o.v < VF - 0.5 && b.v >= VF) continue;
      const ahead = wrapAngle(o.th - b.th) * r;
      if (ahead < -5 || ahead > 24) continue;
      const clr = o.bike ? 2.0 : 2.6;
      const closing = b.speed - o.speed;
      if (ahead < 10 || (closing > 0 && ahead / closing < 1.6)) {
        if (o.v >= b.v) hi = Math.min(hi, o.v - clr);
        else lo = Math.max(lo, o.v + clr);
        if (ahead > 0 && Math.abs(o.v - b.v) < clr + 0.4) {
          avoiding = true;
          if (!blocker || ahead < wrapAngle(blocker.th - b.th) * r) blocker = o;
        }
      } else lanes.push([o.v - clr, o.v + clr]);
    }
    if (lo > hi) {
      // Boxed in: hang back behind whoever's in front till a gap opens
      target = b.v;
      if (blocker) want = Math.min(want, blocker.speed - 2);
    } else {
      target = THREE.MathUtils.clamp(target, lo, hi);
      for (const [a, z] of lanes) {
        if (target <= a || target >= z) continue;
        avoiding = true;
        const up = z <= hi ? z : Infinity;
        const dn = a >= lo ? a : -Infinity;
        target = Math.abs(up - b.v) < Math.abs(b.v - dn) ? up : dn;
        if (!isFinite(target)) target = b.v;
      }
      // Not out of his way yet, and close: ease off till he is
      if (blocker && Math.abs(blocker.v - b.v) < (blocker.bike ? 2.0 : 2.6)) want = Math.min(want, blocker.speed - 1);
    }
    b.speed += (want - b.speed) * Math.min(1, dt * (blocker ? 2.4 : 1.2));
    const quick = avoiding || dg.t > 0;
    const gain = quick ? 2.2 : leaving ? 1.6 : 1.2;
    b.vv += ((target - b.v) * gain - b.vv) * Math.min(1, dt * (quick ? 3 : 2));
    b.v += b.vv * dt;
    b.v = THREE.MathUtils.clamp(b.v, V_MIN, V_TOP);
    b.th = wrapAngle(b.th + (b.speed / prof(b.v).r) * dt);
    const [th0, v0] = [b.th, b.v];
    this.keepClear(b);
    b.oth += wrapAngle(th0 - b.th);
    b.ov += v0 - b.v;
    this.settle(b, dt);
    this.place(b.g, b.th + b.oth, b.v + b.ov, Math.atan2(b.vv, b.speed));
    this.spinWheels(this.bossRig, b.speed, dt);
    // Down on the floor and the gate coming up: out through it
    // (anywhere from just short of it to well back: the line out swings wide of the middle)
    if (leaving && b.v < IN_V + 0.6 && toGate > 0.3 && toGate < 1.35) this.startBossOut();
  }

  /**
   * However the steering worked out: never inside another car. If he's
   * overlapping one he's put back out of it — above or below if there's
   * room, else back behind it at its speed.
   */
  private keepClear(b: Runner): void {
    for (const o of this.racers) {
      const r = prof(b.v).r;
      const du = wrapAngle(o.th - b.th) * r;
      const dv = o.v - b.v;
      const Lu = o.bike ? 3.6 : 4.5;
      const Lv = o.bike ? 1.7 : 2.2;
      const e = (du / Lu) ** 2 + (dv / Lv) ** 2;
      if (e >= 1) continue;
      const need = Lv * Math.sqrt(Math.max(0, 1 - (du / Lu) ** 2)) + 0.02;
      const v = dv > 0 ? o.v - need : o.v + need;
      if (v >= V_MIN && v <= V_TOP && Math.abs(v - b.v) < 0.6) {
        b.v = v;
        if (Math.sign(b.vv) === Math.sign(dv)) b.vv = 0;
      } else {
        // Back out behind (or ahead, if he's nearly past)
        const back = Lu * Math.sqrt(Math.max(0, 1 - (dv / Lv) ** 2)) + 0.02;
        b.th = wrapAngle(o.th - (du >= 0 ? back : -back) / r);
        if (du >= 0) b.speed = Math.min(b.speed, o.speed);
      }
    }
  }

  private startBossOut(): void {
    const b = this.boss;
    const P0 = b.g.position.clone();
    const d0 = V(0, 0, -1).applyQuaternion(b.g.quaternion).setY(0).normalize();
    const P1 = V(0, 0, R - RF + 0.5);
    const C = P0.clone().addScaledVector(d0, P0.distanceTo(P1) * 0.6);
    const pts: THREE.Vector3[] = [];
    // (sampled a metre apart, near enough)
    const n = Math.max(6, Math.round(P0.distanceTo(P1) * 1.3));
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      pts.push(P0.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(C, 2 * u * (1 - u)).addScaledVector(P1, u * u));
    }
    for (let z = R - RF + 1.5; z < R + 18; z += 1) pts.push(V(0, 0, z));
    // Re-space to a metre a step
    const even: THREE.Vector3[] = [pts[0]];
    let carry = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const bb = pts[i];
      let seg = a.distanceTo(bb);
      let from = a.clone();
      while (carry + seg >= 1) {
        const k = (1 - carry) / seg;
        from = from.clone().lerp(bb, k);
        even.push(from);
        seg = from.distanceTo(bb);
        carry = 0;
      }
      carry += seg;
    }
    this.bossOut = { pts: even, s: 0 };
    this.ctx.audio.tyreSqueal(0.9, b.g.position.distanceTo(this.camera.position));
  }

  private spinWheels(rig: CarRig, speed: number, dt: number): void {
    const spin = (speed * dt) / 0.33;
    for (const w of [rig.wheels.fl, rig.wheels.fr, rig.wheels.rl, rig.wheels.rr]) w.rotation.x += spin;
  }

  // ---- his car, drawn

  private updateCar(dt: number): void {
    const rig = this.rig;
    if (!this.scripted) {
      this.settle(this, dt);
      this.place(rig.group, this.th + this.oth, Math.min(V_TOP, this.v + this.ov), this.psi);
      if (this.handK > 0) {
        this.handK = Math.max(0, this.handK - dt / 0.6);
        const k = smooth(this.handK);
        rig.group.position.addScaledVector(this.handP, k);
        rig.group.quaternion.premultiply(WellScene.qA.identity().slerp(this.handQ, k));
      }
    }
    rig.group.updateMatrixWorld(true);
    const speed = Math.hypot(this.vt, this.vw);
    const vf = this.phase === 'caught' || this.phase === 'replay' ? this.autoSpeed : this.scripted ? 13 : this.vt * Math.cos(this.psi) + this.vw * Math.sin(this.psi);
    this.spinWheels(rig, vf, dt);
    rig.steer.l.rotation.y = rig.steer.r.rotation.y = -this.steerNow * 0.45;
    const a = -this.steerNow * WHEEL_TURN;
    if (rig.steeringWheel) rig.steeringWheel.rotation.z = a;
    this.wheelGrip?.update(a);
    // A little body roll and squat
    rig.body.rotation.z = -this.steerNow * 0.04 * clamp01(speed / 20);
    rig.body.rotation.x = -this.throttleNow * 0.02;
    rig.brakelights.emissiveIntensity = this.throttleNow < -0.1 ? 2.4 : 0.25;
    // What the cabin feels: the car's acceleration
    const p = rig.group.position;
    const vel = WellScene.tB.subVectors(p, this.lastPos).divideScalar(Math.max(dt, 1e-3));
    if (this.lastPos.lengthSq() > 0) this.carAcc.subVectors(vel, this.lastVel).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 40);
    this.lastVel.copy(vel);
    this.lastPos.copy(p);
    this.interior?.update(dt, vf, Math.max(0, this.throttleNow), this.steerNow * vf * 0.3, rig.group.quaternion, this.carAcc);
    this.engine?.setSpeed(Math.abs(vf), Math.max(0.15, this.throttleNow));
    this.tyres?.set(this.phase === 'chase' ? this.slide : 0);
  }

  // ---- the camera

  private updateCamera(dt: number): void {
    const cam = this.camera;
    const t = this.t;
    if (this.phase === 'intro' && t < 3.0) {
      // Over the rail, looking down across the drum at the gate: the race going round under it
      cam.position.set(Math.sin(Math.PI + 0.25) * (R - 1.2), H + 1.5, Math.cos(Math.PI + 0.25) * (R - 1.2));
      const look = WellScene.tA.set(0, 1.5, R * 0.75);
      if (this.bossRig.group.visible) look.lerp(this.bossRig.group.position, 0.5);
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      this.driverRig?.bones.get('head')?.scale.setScalar(1);
      this.setFov(52);
      this.applyShake();
      return;
    }
    // The tap again: through the windscreen, over the bonnet, at the boss
    if (this.phase === 'replay') {
      const rig = this.rig;
      this.driverRig?.bones.get('head')?.scale.setScalar(0.001);
      const rt = this.replay.t;
      const k = smooth(clamp01((rt - RP.hit - 0.05) / 0.6)) * (1 - 0.75 * smooth(clamp01((rt - RP.back) / 0.45)));
      cam.position.copy(rig.body.localToWorld(WellScene.tA.set(-0.06, 1.2 - rig.body.position.y, -0.42)));
      const up = WellScene.tB.set(0, 1, 0).applyQuaternion(rig.group.quaternion);
      // (his bumper first, then him)
      const at = this.bossRig.body.localToWorld(WellScene.tC.set(-0.86 * k, 0.32 + 0.46 * k, 1.2 - 1.0 * k));
      cam.up.copy(up);
      cam.lookAt(at);
      this.setFov(58 - 34 * k);
      this.applyShake();
      cam.up.set(0, 1, 0);
      return;
    }
    // Caught: from over the rail by his gate, the two of them coming down off the wall and round to it —
    // then from Ravi's seat, on his tail into the tunnel
    if (this.phase === 'caught' && !(this.bossOut && this.bossOut.s > 7) && !this.bossGone) {
      // (over the rail across the drum from where he caught him: the whole of it in front of the camera)
      const a = this.camAcross;
      cam.position.set(Math.sin(a) * (R - 2.6), H + 2.4, Math.cos(a) * (R - 2.6));
      const look = WellScene.tA.copy(this.bossRig.group.position).lerp(this.rig.group.position, 0.5);
      look.y += 0.4;
      cam.up.set(0, 1, 0);
      cam.lookAt(look);
      this.driverRig?.bones.get('head')?.scale.setScalar(1);
      this.setFov(50);
      this.applyShake();
      return;
    }
    // His eyes, in his seat, in the car — whichever way up the car is (and from inside it, his own head out of the way)
    const rig = this.rig;
    this.driverRig?.bones.get('head')?.scale.setScalar(0.001);
    const hip = rig.seat.hip;
    const b = rig.body.position;
    cam.position.copy(rig.group.localToWorld(WellScene.tA.set(hip.x + b.x, hip.y + 0.68, hip.z + 0.06 + b.z)));
    // The mouse turns his head; it comes back to the road on its own
    const input = this.ctx.input;
    const md = input.consumeMouseDelta();
    if (input.pointerLocked && this.phase === 'chase') {
      this.headYaw = THREE.MathUtils.clamp(this.headYaw - md.dx * 0.0021, -1.35, 1.35);
      this.headPitch = THREE.MathUtils.clamp(this.headPitch - md.dy * 0.0021, -0.5, 0.7);
      if (Math.abs(md.dx) + Math.abs(md.dy) > 0.5) this.lookIdle = 0;
    }
    this.lookIdle += dt;
    if (this.lookIdle > 1.4) {
      this.headYaw *= Math.max(0, 1 - dt * 2);
      this.headPitch *= Math.max(0, 1 - dt * 2);
    }
    const q = WellScene.qA.setFromEuler(WellScene.eA.set(this.headPitch - 0.06, this.headYaw, 0, 'YXZ'));
    cam.quaternion.copy(rig.group.quaternion).multiply(q);
    const speed = Math.hypot(this.vt, this.vw);
    this.setFov(74 + 10 * clamp01(speed / 40));
    // The rumble of the planks under the wheels, faster the faster he goes
    const k = (0.0018 + 0.004 * clamp01(speed / 40)) * (this.scripted ? 0.5 : 1);
    cam.rotateX(Math.sin(t * 37) * k);
    cam.rotateZ(Math.sin(t * 29.3 + 1) * k * 0.6);
    this.applyShake();
  }

  private static readonly qA = new THREE.Quaternion();
  private static readonly qB = new THREE.Quaternion();
  private static readonly eA = new THREE.Euler();

  private setFov(f: number): void {
    if (Math.abs(this.camera.fov - f) > 0.01) {
      this.camera.fov = f;
      this.camera.updateProjectionMatrix();
    }
  }

  private applyShake(): void {
    const s = this.shake * this.shake * 0.03;
    if (s <= 0) return;
    this.camera.rotateX((Math.random() - 0.5) * s);
    this.camera.rotateY((Math.random() - 0.5) * s);
  }

  // ---- the HUD

  private updateHud(): void {
    const speed = Math.hypot(this.vt, this.vw);
    this.speedEl.textContent = String(Math.round(speed * 2.237));
    const left = 100 - this.damage;
    this.dmgEl.style.width = `${left}%`;
    this.dmgEl.style.background = left > 55 ? '#52e07a' : left > 25 ? '#f2c419' : '#ff5a3c';
    // Sliding off: on the wall and not going fast enough round to hold it
    const f = frame(this.th, this.v, WellScene.F);
    const sliding = !this.scripted && this.phase === 'chase' && f.dy > 0.5 && (this.vt * this.vt) / f.r < G / MU * 1.05;
    this.warnEl.style.opacity = sliding ? String(0.55 + 0.45 * Math.abs(Math.sin(this.t * 8))) : '0';
    // The boss: a marker on him, wherever he is
    const b = this.boss.g;
    const on = this.phase === 'chase' && b.visible && !this.bossGone;
    if (!on) {
      this.bossEl.style.display = 'none';
      return;
    }
    const at = WellScene.tA.copy(b.position).add(WellScene.tB.set(0, 1.6, 0).applyQuaternion(b.quaternion));
    const v = WellScene.tB.copy(at).applyMatrix4(this.camera.matrixWorldInverse);
    const p = at.project(this.camera);
    let x = p.x;
    let y = p.y;
    if (v.z > 0) {
      x = -x;
      y = -y;
    }
    const m = Math.max(Math.abs(x), Math.abs(y));
    if (v.z > 0 || m > 0.92) {
      x = (x / m) * 0.9;
      y = (y / m) * 0.9;
    }
    this.bossEl.style.display = 'block';
    this.bossEl.style.transform = `translate(${(((x + 1) / 2) * this.size.w).toFixed(1)}px,${(((1 - y) / 2) * this.size.h).toFixed(1)}px) translate(-50%,-50%)`;
    const text = `BOSS  ${Math.round(b.position.distanceTo(this.rig.group.position))} M`;
    if (text !== this.bossText) this.bossEl.textContent = this.bossText = text;
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (!this.warmedUp) this.warmUp(renderer);
    renderer.render(this.scene, this.camera);
  }

  private warmedUp = false;

  /** The drum, as paint and chrome and glass see it: taken once, from the middle of it, with nobody racing. */
  private reflect(renderer: THREE.WebGLRenderer): void {
    const cars = [...this.racers.map((r) => r.g), this.bossRig.group, this.rig.group, this.shadows];
    const vis = cars.map((c) => c.visible);
    for (const c of cars) c.visible = false;
    this.well.group.position.y = -5;
    const gen = new THREE.PMREMGenerator(renderer);
    this.envRT = gen.fromScene(this.scene, 0.02, 0.1, 600);
    gen.dispose();
    this.well.group.position.y = 0;
    cars.forEach((c, i) => (c.visible = vis[i]));
    const env = this.envRT.texture;
    for (const [m, k] of [[this.fleet.chrome, 1.1], [this.fleet.glass, 1], ...this.fleet.paints.map((p) => [p, 0.6] as const)] as [THREE.MeshStandardMaterial, number][]) {
      m.envMap = env;
      m.envMapIntensity = k;
      m.needsUpdate = true;
    }
    // The boss's car and his own: their paint and their brightwork (copies: the originals are every level's)
    const own = new Map<THREE.Material, THREE.Material>();
    for (const rig of [this.bossRig, this.rig]) {
      rig.group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const m = mesh.material as THREE.MeshStandardMaterial;
        if (!mesh.isMesh || Array.isArray(m) || !m.isMeshStandardMaterial || (mesh as THREE.Object3D as THREE.SkinnedMesh).isSkinnedMesh) return;
        if (m === rig.headlights || m === rig.brakelights || m.envMap || m.map || m.metalness < 0.2) return;
        let c = own.get(m) as THREE.MeshStandardMaterial | undefined;
        if (!c) {
          c = m.clone();
          c.envMap = env;
          c.envMapIntensity = 0.7;
          own.set(m, c);
        }
        mesh.material = c;
      });
    }
  }

  /**
   * Every shader, and the GPU copy of every mesh, behind the loading card:
   * whatever starts hidden (the boss and his car, till they come into the
   * shaft) is shown for one throwaway frame with nothing culled. Without it
   * they compiled on the frame they first came into view.
   */
  private warmUp(renderer: THREE.WebGLRenderer): void {
    this.warmedUp = true;
    this.reflect(renderer);
    const far = new THREE.Vector3(0, -60, 0);
    const up = new THREE.Vector3(0, 1, 0);
    this.particles.sparks(far, up, 4);
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
      // (lights left as they are: their count is part of every shader)
      if (!o.visible && !(o as THREE.Light).isLight) {
        hidden.push(o);
        o.visible = true;
      }
    });
    renderer.compile(this.scene, this.camera);
    renderer.render(this.scene, this.camera);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }
}
