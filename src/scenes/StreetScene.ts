import * as THREE from 'three';
import { Colognes } from '../entities/Colognes';
import * as CANNON from 'cannon-es';
import type { GameScene } from '../core/GameEngine';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { StreetBuilder, STREET, STREET_ATMOSPHERE } from '../environment/StreetBuilder';
import type { StreetData, RoadPos, RoadId, DriveInput, CopRig, JetRig, PoliceRig } from './StreetContracts';
import type { CarRig } from './Level8Contracts';
import { civic, bossCar, WHEEL_RIM } from '../environment/VehicleProps';
import { policeCruiser, copRig, privateJet } from '../environment/StreetProps';
import { RoadNet } from '../entities/RoadNet';
import { DriveCar, CIVIC_TUNE, COP_TUNE, resolveCollisions } from '../entities/DriveCar';
import { Traffic } from '../entities/Traffic';
import { BossDriver, CopDriver } from '../entities/Chasers';
import { Enemy } from '../entities/Enemy';
import { Backdrop } from '../environment/StreetBackdrop';
import { armWithAK } from '../entities/AkModel';
import { buildAirside } from '../environment/AirsideProps';
import { RaviVisual, elbowToward, HAND, type RaviRig, type HandShape, type SeatPose, type Side } from '../entities/RaviVisual';
import { ParticleManager } from '../fx/ParticleManager';
import { Helicopter, HELI_HP } from '../entities/Helicopter';
import { StreetMissiles, type MissileHit } from '../entities/StreetMissiles';
import { RifleViewmodel } from '../entities/RifleViewmodel';
import { WheelGrip, WHEEL_TURN, wheelInModel } from '../entities/WheelGrip';
import { Debris } from '../fx/Debris';
import { HighwayCollapse, type HolePlan } from '../fx/HighwayCollapse';
import { cutDeck } from '../fx/DeckCut';
import { rocketLauncher } from '../entities/General';
import { withGlock } from '../entities/GunModels';
import { CarMirrors } from '../fx/CarMirrors';
import { CivicInterior } from '../environment/CivicInterior';
import { Controls } from '../core/Controls';
import { CabinJunk } from '../fx/CabinJunk';
import { RaviRagdoll } from '../entities/RaviRagdoll';
import { AimSway } from '../entities/AimSway';
import { highwayRamp, type Ramp } from '../environment/HighwayRamp';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { track, smooth, clamp01, alongPath, pathLength, wrapAngle } from './cutscene';
import { FireClouds, CarHail } from '../fx/FireCloud';
import { OilSlicks } from '../fx/OilSlicks';
import { TrunkMan } from '../entities/TrunkMan';
import { KICK, KickMan, WindowSlump } from '../entities/WindowSlump';
import { Roadblock, type Officer } from '../fx/Roadblock';
import { DustBlow } from '../fx/DustBlow';

/** m/s → mph, for the speedo and the radar. */
const MPH = 2.237;
/** Past this far ahead of Ravi (route metres) the boss is getting away; held there this long, he's gone. */
const LOSING_GAP = 200;
const LOST_GAP = 280;
const LOST_TIME = 4;
/** The cop cutscene starts with the boss this far short of the cop (route metres). */
const COP_LEAD = 170;
/** And Ravi this far behind the boss, both flat out. */
const COP_RAVI_GAP = 45;
const COP_BOSS_SPEED = 49.5;
const COP_RAVI_SPEED = 47;
/** Highway route metres past the cop where a retry from the checkpoint puts Ravi. */
const CHECKPOINT_AHEAD = 140;
/** The airport cutscene takes over with the boss this far short of the gate (the end of the airport road). */
const AIRPORT_CUT = 130;
/** The passenger's missiles: seconds from the tube to the ring; seconds between volleys, and between missiles in one. */
const MISSILE_T = 1.45;
const VOLLEY_EVERY: [number, number] = [2.2, 3.6];
const VOLLEY_GAP = 0.8;
/** A missile going off this near the middle of the Civic is the end of it: the ring's own radius. */
const BLAST_KILL = 2.3;
/** Ravi's own blood (the helicopter's gunner): what he has, and what a round that finds him costs. */
const RAVI_HP = 100;
const HELI_ROUND = 2.9;
/** Where on the highway each helicopter comes in (the run is 5.7 km now: a third one out on the long middle stretch). */
const HELI_AT = [720, 2500, 4150];
/** Highway checkpoints past the helicopters (1, past the cop, is set by the level). */
const CP_HELI = [1600, 3350, 4950];
/** How far round he can turn his head in the seat (radians each way), and up and down. */
const LOOK_YAW = 2.35;
const LOOK_UP = 0.9;
const LOOK_DOWN = -0.65;
/** The pistol out of the window: a magazine of it; and how many rounds put into a traffic car spin it out. */
const PISTOL_MAG = 17;
const SPINOUT_HITS = 3;
/** Threading through traffic: how long the world slows for it (s), and how long before it can again. */
const NEAR_T = 1.1;
const NEAR_CD = 6;
/** The finger: up, held, back on the wheel (seconds). */
const FLIP_T = 2.1;
/** Off the ramp: how long the world goes slow (real seconds), and how slow. */
const SLOWMO = 3;
const SLOWMO_SCALE = 0.3;
/**
 * The street's song (Fuzzeke, "Extra Cash"): from the top once, then round
 * the main part for good, never into the breakdown and fade at its end.
 * 102.8 BPM; 16.536 s is the crash the beat comes in on, 65.571 s is
 * exactly 21 bars on, the last beat before it drops out.
 */
/** The drive's song: in 23 s, and round from there to the end (public/audio). */
const STREET_SONG = { url: 'audio/street-camaro.mp3', loopStart: 23, loopEnd: 0, startAt: 23 };
/**
 * The Civic's radio: what's on it, in order (each a file in public/audio, looped like
 * the drive's song). Look at it and E goes to the next one, and on past the last one,
 * off; with just the one song, that's off and back on again. A song added here is on
 * the radio; `name` shows under the station on its display.
 */
const RADIO: { url: string; loopStart: number; loopEnd: number; startAt: number; station: string; name?: string }[] = [{ ...STREET_SONG, station: 'FM 101.9' }];
/** How close to the middle of his view the radio has to be for E to reach it (radians), and how near. */
const RADIO_LOOK = 0.17;
const RADIO_REACH = 1.3;
/** Out of the window: how far round to his left he can turn to aim (back along the car), past the usual look. */
const LEAN_LOOK_BACK = 0.75;
/** The window pistol up on his sights: how far out from his eye, and how far its sight line sits above its grip (the group's origin). */
const GUN_OUT = 0.46;
const SIGHT_H = 0.133;
/** A helicopter shot in the tail: how long it spins before it hits the road. */
const SPIN_T = 4.2;
/**
 * The boss's man giving Ravi the finger (seconds in): his window comes down
 * (0–0.9); he leans out to look back at Ravi (0.5–1.6); his arms come up
 * (1.3–1.75) and he gives him both for four seconds; arms down (5.75–6.15),
 * back in (6.0–7.0), window up (6.9 on). He does it every so often — far
 * more often with Ravi right on his bumper (MAN_FLIP_CLOSE).
 */
const MAN_FLIP = { down: 0.9, outA: 0.5, outB: 1.6, armsA: 1.3, armsB: 1.75, hold: 5.75, armsDown: 6.15, inA: 6.0, inB: 7.0, winUp: 6.9, end: 7.8 };
const MAN_FLIP_CLOSE = 35;
/** How many of the boss's men there are for the passenger seat, one after another; and how long before the next climbs into it. */
const PASSENGERS = 3;
/**
 * The changeover (seconds after the shot): the dead man folds over the sill
 * and hangs there; the next one comes over from the back seat behind him
 * (arrive), gets his back against the driver and his boot in him, once to
 * shift him and once to send him out of the window; then round onto his
 * knees in the seat (settle), and straight back at the window giving Ravi
 * the finger (end). His timings from arrive on are KICK's.
 */
const SWAP = { arrive: 1.5, one: 1.5 + KICK.one, push: 1.5 + KICK.two, settle: 1.5 + KICK.done, end: 1.5 + KICK.done + 0.5 };
/** Into another car faster than this (m/s) and he goes out through the windscreen; slower, his head into the wheel. */
const EJECT_SPEED = 20;
/** The storm's bearing, turned this far from straight off the highway's left (+: round toward its start). */
const STORM_TURN = 0.0;
/** Closing speed (m/s) into another car that kills him; under it, it's a knock — damage, not death. */
const SLAM_SPEED = 11;
/** Into a roadblock cruiser this fast (m/s) and it's knocked out of the way, not a wall. */
const SMASH_SPEED = 12;
/** Half a hole's length along the road (HighwayCollapse's HALF). */
const HOLE_HALF = 18;
/** Round the rim (WheelGrip's grip), the finger, and a pistol's grip: what his hands go between. */
const WHEEL_HAND: HandShape = { fingers: [[78, 88, 52], [80, 90, 52], [82, 92, 54], [84, 94, 56]], thumb: [0.5, 0.45, 0.35] };
const FLIP_HAND: HandShape = { fingers: [[88, 100, 60], [0, 3, 2], [88, 100, 60], [90, 100, 60]], thumb: [0.55, 0.9, 0.8] };
const PISTOL_HAND: HandShape = { fingers: [[28, 38, 18], [80, 92, 55], [82, 94, 56], [84, 96, 58]], thumb: [0.4, 0.5, 0.4] };

/** Part way from one hand shape to another. */
function blendHand(a: HandShape, b: HandShape, k: number): HandShape {
  const L = (x: number, y: number): number => x + (y - x) * k;
  return {
    fingers: a.fingers.map((f, i) => f.map((d, j) => L(d, b.fingers[i][j]))) as HandShape['fingers'],
    thumb: a.thumb.map((d, j) => L(d, b.thumb[j])) as HandShape['thumb']
  };
}

type Phase = 'intro' | 'drive' | 'cop' | 'airport' | 'failed' | 'done';
type Shot = 'chase' | 'roadside' | 'cabin' | 'radar' | 'behindCop' | 'launch' | 'gate' | 'jetside' | 'pov' | 'eject';

/**
 * Level 10 — the street. Ravi in the Civic after the boss: the avenue, the
 * on-ramp, the elevated highway, the cop who joins in, the airport exit, and
 * the boss running for his jet. Third-person behind the car.
 *
 * `checkpoint` 1 starts on the highway just past the cop, him already after
 * them (a retry once that far).
 */
export class StreetScene implements GameScene {
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.1, STREET_ATMOSPHERE.cameraFar);
  private level!: StreetData;
  private net!: RoadNet;
  /** Out on the horizon: the mountains, and the dust storm rolling along to the highway's left. */
  private backdrop = new Backdrop();
  /**
   * The storm's front: how far off the highway it is, on the left (metres; below 0, it's crossed it).
   * It creeps in all the time and comes on faster the further he gets, so it's on the highway two
   * thirds of the way along and over everything after.
   */
  private stormL = 1000;
  /** Which way the storm lies from the highway (world, flat), and whether its front's been put where he is yet. */
  private stormDir = new THREE.Vector3();
  private stormSet = false;
  private frontFeet: THREE.Vector3[] = [];
  private frontAlong: number[] = [];
  private frontOut = new THREE.Vector3();
  /** The dust blowing across the road as it comes over, and on inside it. */
  private dust = new DustBlow();
  private stormRefs: { sky: THREE.Mesh | null; sun: THREE.Object3D | null; lights: [THREE.Light, number][]; fog0: THREE.Color; bg0: THREE.Color; near0: number; far0: number } | null = null;
  private traffic!: Traffic;
  private player!: DriveCar;
  private boss!: BossDriver;
  private cop!: CopDriver;
  private particles!: ParticleManager;

  private civicRig!: CarRig;
  private bossRig!: CarRig;
  private police!: PoliceRig;
  private copMan!: CopRig;
  private jet!: JetRig;
  private bossMan!: Enemy;
  private driver: THREE.Object3D | null = null;
  private driverRig: RaviRig | null = null;
  /** His hands round the wheel, turning with it. */
  private wheelGrip: WheelGrip | null = null;
  /** The bullet cracks on the windscreen, drawn over the closing shot. */
  /** The windscreen's bullet holes: drawn into a texture on a sheet just inside the glass, so they're on the glass, not on the screen. */
  private glassCanvas: HTMLCanvasElement | null = null;
  private glassTex: THREE.CanvasTexture | null = null;
  private glassSheet: THREE.Mesh | null = null;
  private readonly glassRay = new THREE.Raycaster();
  private readonly glassNdc = new THREE.Vector2();

  private phase: Phase = 'intro';
  private phaseT = 0;
  private shot: Shot = 'chase';
  private copDone = false;
  private copChasing = false;
  private damage = 0;
  private lostT = 0;
  private bustT = 0;
  private failT = 0;
  private failWhy = '';
  private exitTold = false;
  private shake = 0;
  private hornCd = 0;
  private scrapeCd = 0;
  private crashCd = 0;
  private lightT = 0;

  // ---- The boss's man with the launcher, and his missiles
  private passenger!: Enemy;
  private launcher!: THREE.Object3D;
  private lean = 0;
  private volleyCd = 3;
  private volleyLeft = 0;
  private volleyGap = 0;
  private missiles!: StreetMissiles;
  // ---- The helicopters, and Ravi's AK for them
  private heliCraft!: Helicopter;
  // ---- When one goes down: its pieces, and the side of the highway it brings down with it
  private debris!: Debris;
  private collapse!: HighwayCollapse;
  /** The wreck on its way down: seconds since, how long it'll be in the air, where it lands, the hole it'll open. */
  private crash: { t: number; tau: number; at: THREE.Vector3; plan: HolePlan | null; down: boolean } | null = null;
  /** Ravi's car going down through the hole. */
  private fall: { t: number; vel: THREE.Vector3; pitch: number; down: boolean } | null = null;
  private heli: Helicopter | null = null;
  private heliIndex = 0;
  private heliT = 0;
  private heliFireCd = 0;
  private heliBurst = 0;
  private heliSound: { setDistance(m: number): void; stop(): void } | null = null;
  private combat = false;
  private rifle!: RifleViewmodel;
  private ammo = 30;
  private rifleCd = 0;
  /** Where Ravi is looking in the car (the mouse, only while a helicopter is up). */
  private headYaw = 0;
  private headPitch = 0;
  /** His head held on the road against the car's swerves (relative to the car, + left). */
  private headSteady = 0;
  /** Seconds since the mouse last moved: after a while, not fighting, his eyes drift back to the road. */
  private lookIdle = 0;
  // ---- Out of the window with the pistol (right button held), and the finger (T)
  /** How he was sat at the wheel: the lean is laid over it. */
  private seatPose: SeatPose | null = null;
  /** 0 at the wheel .. 1 out of the window, pistol up; and whether the body's been re-posed for it. */
  private leanK = 0;
  private leanPosed = false;
  /** Seconds into the finger (−1: not doing it). */
  private flipT = -1;
  /** The finger out of the window too, beside the pistol (T while leant out, or leaning out mid-finger), until he's back in; and how far out it is (0..1). */
  private flipOut = false;
  private flipOutK = 0;
  private readonly pistol = new THREE.Group();
  private pistolAmmo = PISTOL_MAG;
  private pistolCd = 0;
  private pistolKick = 0;
  private pistolReload = 0;
  /** Rounds into each traffic car (by id): enough and it spins out. */
  private trafficHits = new Map<number, number>();
  private mirrors: CarMirrors | null = null;
  private mirrorFrame = 0;
  /** The drift and the odd twitch while he's got a gun up (out of the window, or the rifle). */
  private readonly sway = new AimSway();
  /** The inside of the Civic: the dash and its live dials, the doors, the roof, the seats. */
  private interior: CivicInterior | null = null;
  // ---- The ramp short of a hole, and the jump off it
  private ramp: (Ramp & { origin: THREE.Vector3; fwd: THREE.Vector3; right: THREE.Vector3; pop: number; s: number }) | null = null;
  /** How far up the ramp he is (0..1, 0 off it). */
  private onRamp = 0;
  private jump: { vel: THREE.Vector3; pitch: number; t: number } | null = null;
  /** Real seconds of slow motion left, and whether its look is on. */
  private slowmo = 0;
  private slowFx = false;
  /**
   * The suspension taking the landing: a damped spring each on the body's
   * height (m), pitch (rad, + nose up) and roll, kicked on touchdown; the
   * camera rides some of it.
   */
  private susp = { on: false, t: 0, y: 0, vy: 0, p: 0, vp: 0, r: 0, vr: 0 };
  // ---- Blown off the road by a missile: up, over and over, down on its roof, sliding
  private wreck: { t: number; vel: THREE.Vector3; yaw0: number; yaw1: number; roll: number; deckY: number; down: boolean; stillT: number; dead: boolean } | null = null;
  /** Into a car at speed: his head into the wheel (seconds since, and whether it's landed yet). */
  private smash: { t: number; hit: boolean } | null = null;
  /** The rubbish in the car, loose when it's thrown about. */
  private junk: CabinJunk | null = null;
  /** His arms gone limp (a wreck, a crash): each one's hang from its shoulder, model space, and how it's swinging. */
  private limp: Record<Side, { d: THREE.Vector3; v: THREE.Vector3 } | null> = { l: null, r: null };
  /** This frame's step, and the car's velocity last frame and the acceleration from it (world): what the loose things in it feel. */
  private frameDt = 0;
  private carVelPrev = new THREE.Vector3();
  private readonly carAcc = new THREE.Vector3();
  /** Out of the window (1) or back in his seat aiming across the car out of the passenger side (0): which way he's looking decides. */
  private outK = 1;
  // ---- The boss's man at his window
  /** His window: 0 up .. 1 right down. */
  private winK = 0;
  /** The finger: seconds into it (−1, not doing it), and seconds till he next thinks of it. */
  private manFlipT = -1;
  private manFlipCd = 12;
  /** How far out of the window he is for the finger (or hanging dead out of it), and how far up his arms are. */
  private manLean = 0;
  private manArms = 0;
  /** The boss's men shot dead at the window: each thrown out and down the road, a ragdoll in a little world of its own (the road as a floor). */
  private corpses: { e: Enemy; step(dt: number): void; t: number }[] = [];
  /** How many more are left to climb into the seat, when the next one does, and how far through climbing in he is (1, in). */
  private spareMen = PASSENGERS - 1;
  /** Where he kneels in the seat: his hips in the car's body's frame, and turned back at Ravi. */
  private readonly seatEnd = { hips: new THREE.Vector3(), turn: new THREE.Quaternion() };
  /** The dead one, hanging limp out of the window till he's shoved out; and the changeover's clock (−1, none going). */
  private hanging: WindowSlump | null = null;
  private readonly kicker = new KickMan();
  private swapT = -1;
  /** Seconds till the cop next goes for Ravi's bumper. */
  private copRamT = 8;
  /** How long he's been sat in front of Ravi this time, and when (into it) he stands on the brakes (-1: not this time). */
  private copFrontT = 0;
  private copBrakeAt = -1;
  /** He's just been going for Ravi (a ram, a swipe): a touch now throws Ravi off his line. */
  private copAttackT = 0;
  private copPose: 'driving' | 'flip' = 'driving';
  private copShoveCd = 0;
  /** How long Ravi's been past him while he was out to hold him up. */
  private copPassedT = 0;
  private copWasAhead = false;
  // ---- Tankers, the boss's oil, the roadblock, near misses
  private fireClouds!: FireClouds;
  private hail: CarHail | null = null;
  private hailK = 0;
  private oil!: OilSlicks;
  private fireEl!: HTMLElement;
  private nearEl!: HTMLElement;
  /** Tankers gone up: their burning wrecks (pool id), and how long they've burned. */
  private tankerFires: { id: number; t: number }[] = [];
  private debrisMats: THREE.Material[] = [];
  private nearMissT = 0;
  private nearMissCd = 0;
  private lastNear = -10;
  /** Each traffic car alongside: ahead of him (+1) or behind (−1) last frame, for spotting him going by. */
  private readonly passSide = new Map<number, number>();
  /** The man in his boot with the oil, and how long till he's next up. */
  private trunkMan!: TrunkMan;
  private oilCd = 9;
  private slickT = 0;
  private clinkCd = 0;
  private roadblock: Roadblock | null = null;
  private roadblockDone = false;
  private rbPassed = false;
  /** Where the officers he runs down go: the road, and his car as a box they land on and come off. */
  private runWorld: CANNON.World | null = null;
  private runCar: CANNON.Body | null = null;
  private runOvers: { e: Enemy; t: number; cracked: boolean; ravi: boolean }[] = [];
  /** Ravi out through the windscreen: his ragdoll (the same as on foot) and its little world with the road for a floor. DeathFx finds it here. */
  private raviRagdoll: RaviRagdoll | null = null;
  private ejectWorld: CANNON.World | null = null;
  private ejectRoad: CANNON.Body | null = null;
  private readonly ejectAs = {
    camera: this.camera,
    crouching: false,
    yaw: 0,
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    eyeHeight: 1.6,
    forwardDir: (): THREE.Vector3 => new THREE.Vector3(-Math.sin(this.ejectAs.yaw), 0, -Math.cos(this.ejectAs.yaw))
  };
  private ejected = false;
  private readonly ejectLook = new THREE.Vector3();
  /** Since he went through the glass, and the way he went (forward, a little down: where his arms go). */
  private ejectT = 0;
  private readonly ejectDir = new THREE.Vector3();
  /** The cars round him when he went through the glass, as boxes in his ragdoll's world (he goes over them, not through them). */
  private ejectCars: { car: { position: THREE.Vector3; yaw: number }; body: CANNON.Body }[] = [];
  /** On its roof and come to rest: how far round his eyes have come onto the boss going away (0..1). */
  private wreckLookK = 0;
  // ---- The cop's chase: mostly on Ravi's tail, now and then up alongside
  private copSurgeT = 18;
  private copSurging = 0;
  /** The speed Ravi's held at while the cop's cutscene has the wheel. */
  private copRaviSpeed = COP_RAVI_SPEED;
  private manDead = false;
  /** The passenger window's glass: its top corners, where they were, and the sill they roll down to. */
  private bossWindow: { attr: THREE.BufferAttribute; tops: { i: number; x: number; y: number }[]; sillX: number; sillY: number } | null = null;
  private launcherPose: Enemy['pose'] = null;
  private readonly flipPose = {
    handL: new THREE.Vector3(-0.22, 1.3, -0.3),
    handR: new THREE.Vector3(0.22, 1.3, -0.3),
    palmL: new THREE.Vector3(0, 0.2, 1).normalize(),
    thumbL: new THREE.Vector3(-1, 0, 0),
    palmR: new THREE.Vector3(0, 0.2, 1).normalize(),
    thumbR: new THREE.Vector3(1, 0, 0),
    elbow: new THREE.Vector3(0.7, -0.55, 0.2),
    curl: 1,
    lean: -0.05
  };
  private introClear = false;
  private armsAway = false;
  private hp = RAVI_HP;
  private hurt = 0;
  private hitMark = 0;
  /** The Civic on fire (a missile, or a crash). */
  private burning = false;
  /** The furthest checkpoint reached, for a retry. */
  private reached = 0;
  private crossEl!: HTMLElement;
  private combatHint!: HTMLElement;
  private heliBar!: HTMLElement;
  private hpEl!: HTMLElement;
  private ammoEl!: HTMLElement;
  private hurtEl!: HTMLElement;
  private hitEl!: HTMLElement;
  private warnEl!: HTMLElement;

  // ---- The chase camera: a yaw that trails the car's, and the lens
  private camYaw = 0;
  private camY = 0;
  private camReady = false;
  private readonly lookAt = new THREE.Vector3();

  // ---- Sound
  private engine: { setSpeed(mps: number, throttle: number): void; setGain(g: number): void; stop(): void } | null = null;
  private tyres: { set(slide: number): void; stop(): void } | null = null;
  private siren: { setDistance(m: number): void; stop(): void } | null = null;
  /** Which traffic cars were ahead of Ravi last frame and how far, for the fly-by whooshes. */
  private passing = new Map<number, number>();

  // ---- The cop cutscene
  private doughnutVel = new THREE.Vector3();
  private doughnutFlying = false;
  private radarBossShown = false;
  private radarRaviShown = false;

  // ---- The airport
  private bossPath: THREE.Vector3[] = [];
  private bossPathLen = 0;
  private bossPathS = 0;
  private bossV = 0;
  private civicPath: THREE.Vector3[] = [];
  private civicPathLen = 0;
  private civicPathS = 0;
  private civicV = 0;
  private copPathS = 0;
  private copV = 0;
  private gateHit = false;
  private bossStoppedAt = -1;
  private bossOnFoot = -1;
  private civicStoppedAt = -1;
  private readonly runPts: THREE.Vector3[] = [];
  private runLen = 0;
  private endT = -1;
  private completed = false;

  // ---- UI
  private ui!: HTMLElement;
  private letterbox!: HTMLElement;
  private fadeEl!: HTMLElement;
  private objective!: HTMLElement;
  private hud!: HTMLElement;
  private speedEl!: HTMLElement;
  private dmgEl!: HTMLElement;
  private bossEl!: HTMLElement;
  private copEl!: HTMLElement;
  private hintEl!: HTMLElement;
  private failEl!: HTMLElement;
  private warmedUp = false;
  private unsubs: (() => void)[] = [];
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private clickHandler = (): void => this.onClick();

  private static tmpA = new THREE.Vector3();
  private static tmpB = new THREE.Vector3();
  private static tmpC = new THREE.Vector3();
  private static tmpPos: RoadPos = { road: 'city', s: 0, d: 0 };

  constructor(
    private ctx: GameContext,
    private checkpoint = 0
  ) {}

  /** For a save: 1 past the cop, then one for each helicopter. */
  get savePoint(): number {
    return Math.max(this.reached, this.copDone ? 1 : 0);
  }

  // ------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, audio } = this.ctx;
    const A = STREET_ATMOSPHERE;
    this.scene.background = new THREE.Color(A.background);
    this.scene.fog = new THREE.Fog(A.fog.color, A.fog.near, A.fog.far);
    this.ctx.engine.renderer.toneMappingExposure = A.exposure;
    this.scene.add(this.camera);

    this.level = new StreetBuilder().build();
    this.scene.add(this.level.group);
    this.net = new RoadNet(this.level.roads);
    {
      // The storm: off to the highway's left, the whole way along it (and ahead of him on the avenue, coming up to it)
      const hw = this.level.roads.highway;
      const a = this.net.sample('highway', 0).pos;
      const b = this.net.sample('highway', hw.length).pos;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const bearing = Math.atan2(dz, -dx) + STORM_TURN;
      const haze = new THREE.Color(A.fog.color);
      this.backdrop.mountains(-0.25, haze);
      this.backdrop.dustStorm(bearing, 1.35, -0.25, haze);
      this.backdrop.stormFront(haze);
      this.stormDir.set(Math.sin(bearing), 0, Math.cos(bearing));
      this.dust.setWind(this.stormDir.clone().negate());
      this.scene.add(this.dust.group);
      this.scene.add(this.backdrop.group);
      const lights: [THREE.Light, number][] = [];
      this.level.group.traverse((o) => {
        if ((o as THREE.Light).isLight) lights.push([o as THREE.Light, (o as THREE.Light).intensity]);
      });
      this.stormRefs = {
        sky: (this.level.group.getObjectByName('street-sky') as THREE.Mesh) ?? null,
        sun: this.level.group.getObjectByName('street-sun') ?? null,
        lights,
        fog0: new THREE.Color(A.fog.color),
        bg0: new THREE.Color(A.background),
        near0: A.fog.near,
        far0: A.fog.far
      };
    }
    // Cologne: on top of the highway's median barrier, between two lamp posts:
    // only a driver scraping right along the median gets it
    {
      const f = this.net.sample('highway', 345);
      const at = f.pos.clone().addScaledVector(f.right, -10.4);
      at.y += 0.85;
      Colognes.place(this.scene, 'curry', at, Math.atan2(f.right.x, f.right.z), () => (this.phase === 'drive' && this.shot === 'chase' ? this.camera : null), { radius: 2.0, auto: true });
    }
    // Light: a car to get round now and then, not a jam to thread
    this.traffic = new Traffic(this.net, {
      seed: (Math.random() * 1e6) | 0,
      density: { city: 0.3, onramp: 0.24, highway: 0.36, exit: 0, airport: 0 },
      maxCars: 110
    });
    this.scene.add(this.traffic.object);

    this.player = new DriveCar(this.net, CIVIC_TUNE, 'player');
    this.boss = new BossDriver(this.net);
    this.cop = new CopDriver(this.net);
    for (const c of [this.player, this.boss.car, this.cop.car]) c.blockers = this.level.blockers;
    this.player.onImpact = (speed, point, other) => this.onPlayerImpact(speed, point, other);
    this.traffic.onHorn = (pos) => {
      if (this.hornCd > 0 || this.phase === 'airport') return;
      this.hornCd = 0.5;
      audio.horn(pos.distanceTo(this.player.position));
    };

    this.civicRig = civic();
    this.bossRig = bossCar();
    this.police = policeCruiser();
    this.copMan = copRig();
    this.police.group.add(this.copMan.root);
    this.jet = privateJet();
    for (const r of [this.civicRig, this.bossRig, this.police]) this.scene.add(r.group);
    // The hubcap came off in the parking lot
    (this.civicRig as { hubcap?: THREE.Object3D }).hubcap?.removeFromParent();
    this.scene.add(this.jet.group);
    this.placeJet();
    this.buildAirside();
    this.buildDriver();
    this.buildGuards();
    this.cockpitGlass();
    // His mirrors, turned to his eyes in the seat
    const hip = this.civicRig.seat.hip;
    this.interior = new CivicInterior(this.civicRig);
    this.junk = new CabinJunk(this.civicRig);
    this.hail = new CarHail(this.civicRig);
    this.hail.onClink = () => {
      if (this.clinkCd > 0) return;
      this.clinkCd = 0.06;
      this.ctx.audio.clink();
    };
    this.buildGlassCracks();
    // Whatever flies about, out of his face (the cabin's frame: where his eyes are in the seat)
    this.junk.keepClear(new THREE.Vector3(hip.x, hip.y + 0.68, hip.z + 0.06), 0.34);
    this.buildEject();
    this.mirrors = new CarMirrors(this.civicRig, { x: hip.x, y: hip.y + 0.68, z: hip.z + 0.06 }, CivicInterior.MIRROR_AT);
    this.buildPistol();
    this.bossMan = new Enemy(new THREE.Vector3(0, -60, 0), 0, 7, { name: 'THE BOSS', boss: true });
    this.bossMan.root.visible = false;
    this.scene.add(this.bossMan.root);

    this.particles = new ParticleManager(this.scene, { smoke: 1600 });
    // The highway can give way: the deck's own materials cut where it does, the falling pieces made of the same
    const deckMat = (name: string): THREE.Material => (this.level.group.getObjectByName(`street-${name}`) as THREE.Mesh).material as THREE.Material;
    this.collapse = new HighwayCollapse(this.scene, this.net, this.particles, { conc: deckMat('concrete'), asphalt: deckMat('asphalt') });
    for (const name of ['asphalt', 'concrete', 'paint']) cutDeck(deckMat(name));
    let thudCd = 0;
    this.collapse.onThud = (pos) => {
      if (this.lightT < thudCd) return;
      thudCd = this.lightT + 0.12;
      this.ctx.audio.stomp(this.camera.position.distanceTo(pos));
    };
    this.debris = new Debris(this.particles, (x, z) => this.floorAt(x, z));
    this.missiles = new StreetMissiles(this.scene, this.particles);
    this.missiles.onBurst = (pos, hit) => this.onMissileBurst(pos, hit);
    this.fireClouds = new FireClouds(this.particles);
    this.oil = new OilSlicks(this.scene, (x, z) => this.floorAt(x, z));
    this.oil.onClank = (at, hard) => this.ctx.audio.bucketClank(this.camera.position.distanceTo(at), hard);
    this.trunkMan = new TrunkMan(this.bossRig, this.oil, () => this.boss.car.position.y);
    this.trunkMan.onLid = (open) => this.ctx.audio.carDoor(open, this.camera.position.distanceTo(this.boss.car.position));
    this.trunkMan.onPour = () => this.ctx.audio.oilPour(1.9, this.camera.position.distanceTo(this.boss.car.position));
    this.trunkMan.onShove = () => this.ctx.audio.bucketClank(this.camera.position.distanceTo(this.boss.car.position), 0.5);
    this.buildPassenger();
    this.findBossWindow();
    // The helicopter, built now and kept hidden: the warm-up compiles it
    this.heliCraft = new Helicopter(this.scene, new THREE.Vector3(0, -500, 0));
    this.heliCraft.hide();
    // Ravi's AK, out of frame until a helicopter is up
    this.rifle = new RifleViewmodel(this.camera);
    this.rifle.stow = 1;
    this.rifle.onReloadEvent = (e) => {
      const a = this.ctx.audio;
      if (e === 'magIn') a.magIn();
      else if (e === 'rackBack') a.boltBack();
      else if (e === 'rack') a.boltForward();
      else if (e === 'done') this.ammo = 30;
    };

    this.buildUI();
    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
      })
    );
    document.addEventListener('keydown', this.keyHandler);
    document.addEventListener('click', this.clickHandler);

    this.engine = audio.engineLoop();
    this.tyres = audio.tyreSlideLoop();
    // The song, on the radio from the moment he pulls out
    this.radioTo(0);

    this.placeCast();
    if (this.checkpoint >= 1) this.startDrive(true);
    else this.startIntro();
  }

  exit(): void {
    for (const u of this.unsubs) u();
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('click', this.clickHandler);
    this.engine?.stop();
    this.tyres?.stop();
    this.siren?.stop();
    this.heliSound?.stop();
    this.missiles.dispose();
    this.heliCraft.dispose(this.scene);
    this.collapse.dispose();
    this.jetSound?.stop();
    this.ctx.audio.stopTrackMusic(1);
    this.traffic.dispose();
    this.ui.remove();
    this.mirrors?.dispose();
    this.interior?.dispose();
    this.junk?.dispose();
    this.clearRamp();
    const canvas = this.ctx.engine.renderer.domElement;
    canvas.style.filter = '';
    canvas.style.cursor = '';
    this.ctx.engine.renderer.toneMappingExposure = 1;
  }

  /** Everyone where the run (or the checkpoint) starts them. */
  private placeCast(): void {
    const L = this.level;
    this.cop.park(L.cop.pos, L.cop.yaw);
    if (this.checkpoint >= 1) {
      const hw = L.roads.highway;
      const lane = hw.lanes.filter((l) => l.dir === 1)[1] ?? hw.lanes[0];
      // Past the cop; or past the first helicopter, or the second
      const s = this.checkpoint >= 2 ? CP_HELI[Math.min(CP_HELI.length - 1, this.checkpoint - 2)] : L.cop.s + CHECKPOINT_AHEAD;
      this.heliIndex = Math.max(0, this.checkpoint - 1);
      this.reached = this.checkpoint;
      this.player.place({ road: 'highway', s, d: lane.offset }, 40);
      this.boss.place({ road: 'highway', s: s + 55, d: lane.offset }, 42);
      this.cop.car.place({ road: 'highway', s: s - 50, d: lane.offset }, 42);
      this.cop.mode = 'chase';
      this.copDone = true;
      this.copChasing = true;
      this.copMan.pose('driving');
      this.traffic.clear('highway', s - 80, s + 120);
    } else {
      this.player.place(L.start.civic, 22);
      this.boss.place(L.start.boss, 26);
      this.copMan.pose('feetUp');
    }
    this.traffic.update(0.001, this.player.at, [this.player, this.boss.car, this.cop.car]);
  }

  /**
   * The Civic's wheel turned as he steers, his hands round it — or one of
   * them off it: the right giving the finger, or the left out of the window
   * with the pistol (him leaning out after it).
   */
  private steerWheel(): void {
    const a = -this.player.steerNow * WHEEL_TURN;
    if (this.civicRig.steeringWheel) this.civicRig.steeringWheel.rotation.z = a;
    const grip = this.wheelGrip;
    const r = this.driverRig;
    if (!grip || !r) return;
    if (this.wreck || this.smash) {
      this.limpArms(a);
      return;
    }
    // The arm's off the wheel whenever the pistol's out; he's only out of the window when he's looking that way
    const lean = smooth(this.leanK);
    const out = lean * smooth(this.outK);
    // Leaning out: the top half of him over to the window (his left), shoulders and all
    if (this.seatPose && (out > 0.001 || this.leanPosed)) {
      const base = this.seatPose;
      // Up off the seat onto the sill, over toward the door: his shoulders come out over it, his head out of the window
      r.seat({
        ...base,
        hips: base.hips.clone().add(StreetScene.tmpA.set(0.3 * out, 0.2 * out, 0)),
        lean: base.lean.map((d, i) => d + [0, 8, 8, 6, -4, -6][i] * out),
        roll: [0, -3, -4, -4, 3, 4].map((d) => d * out),
        twist: [0, 4, 6, 8, 0, 0].map((d) => d * out)
      });
      r.apply();
      grip.refreshShoulders();
      this.leanPosed = out > 0.001;
    }
    const flip = this.flipK();
    const fo = smooth(this.flipOutK);
    grip.free.l = lean > 0.001;
    const radio = flip > 0.001 ? 0 : smooth(this.radioArmK);
    grip.free.r = flip > 0.001 || radio > 0.001;
    grip.update(a);
    if (lean > 0.001) this.layPistolArm(lean);
    if (flip > 0.001) this.layFlipArm(flip, fo);
    else if (radio > 0.001) this.layRadioArm(radio);
    if (lean > 0.001 || flip > 0.001 || radio > 0.001) r.apply();
    // (the pistol itself is placed once the camera's set for the frame: see updateCamera)
  }

  /**
   * Both arms gone limp: off the wheel, each hanging from its shoulder the
   * way gravity and the car's lurching take it, swinging as the car rolls,
   * hanging down past his head when it's on its roof. Into the wheel, his
   * top half slumps forward over it too.
   */
  private limpArms(wheelAngle: number): void {
    const r = this.driverRig!;
    const grip = this.wheelGrip!;
    const dt = Math.min(0.05, this.frameDt);
    if (this.smash && this.seatPose) {
      const t = this.smash.t;
      const k = t < 0.11 ? smooth(t / 0.11) : 1;
      const base = this.seatPose;
      r.seat({ ...base, lean: base.lean.map((d, i) => d + [4, 10, 16, 14, 10, 6][i] * k) });
      r.apply();
      grip.refreshShoulders();
      this.leanPosed = true;
    }
    grip.free.l = true;
    grip.free.r = true;
    grip.update(wheelAngle);
    r.root.updateWorldMatrix(true, false);
    const inv = r.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    // Down, as his arms feel it: gravity, less what the car's doing (thrown forward as it stops dead, and so on)
    const down = new THREE.Vector3(0, -9.8, 0).sub(this.carAcc).applyQuaternion(inv);
    if (down.lengthSq() < 1e-6) down.set(0, -1, 0);
    down.normalize();
    for (const side of ['l', 'r'] as Side[]) {
      const hold = grip.hold(side);
      if (!hold) continue;
      const S = hold.shoulder;
      let st = this.limp[side];
      if (!st) {
        st = { d: r.at(`hand_${side}`).sub(S).normalize(), v: new THREE.Vector3() };
        this.limp[side] = st;
      }
      // A loose pendulum: pulled toward hanging straight, with a little drag. In the wreck his
      // window arm falls a little back of straight down (the seat back's there), out of the window he's looking through
      const want = StreetScene.tmpB.copy(down);
      if (this.wreck && side === 'l') want.add(StreetScene.tmpC.set(0, 0, -1.1)).normalize();
      // Going over (in the air, weightless, and tumbling down the road on the roof): flung about
      // in front of him, up past his face and out to the sides, the two of them never together
      const fl = this.wreckFlail();
      if (fl > 0) {
        const t = this.wreck!.t;
        const sg = side === 'l' ? 1 : -1;
        const ph = side === 'l' ? 0 : 2.1;
        const fling = StreetScene.tmpC.set(sg * (0.3 + 0.5 * Math.sin(t * 9.3 + ph)), 0.3 + 0.75 * Math.sin(t * 7.1 + ph * 1.7), 0.6 + 0.4 * Math.sin(t * 11.3 + ph * 0.6)).normalize();
        want.lerp(fling, fl).normalize();
      }
      st.v.addScaledVector(StreetScene.tmpA.copy(want).sub(st.d), (34 + 60 * fl) * dt).multiplyScalar(Math.exp(-dt * (2.6 + 3 * fl)));
      st.d.addScaledVector(st.v, dt).normalize();
      const wrist = S.clone().addScaledVector(st.d, 0.54);
      const along = st.d.clone();
      const palm = new THREE.Vector3(side === 'l' ? 1 : -1, 0, 0);
      palm.addScaledVector(along, -palm.dot(along));
      if (palm.lengthSq() < 1e-4) palm.set(0, 0, 1).addScaledVector(along, -along.z);
      palm.normalize();
      const toward = elbowToward(wrist, S, new THREE.Vector3(side === 'l' ? 0.4 : -0.4, -0.2, -0.6));
      r.reach(side, wrist, along, palm, toward, S, 0.5, false).hand(side, HAND.relaxed);
    }
    r.apply();
  }

  /** How hard his arms are being thrown about in the wreck: all the way through the air, easing off as it slides to a stop. */
  private wreckFlail(): number {
    const w = this.wreck;
    if (!w) return 0;
    if (!w.down) return 1;
    return clamp01((Math.hypot(w.vel.x, w.vel.z) - 3) / 5);
  }

  // ---------------------------------------------------- the radio

  /** Which of RADIO is on (−1: off), and how lit its edge is (he's looking at it). */
  private radioIdx = -1;
  private radioHover = 0;
  private radioPrompt: HTMLElement | null = null;
  /** His right hand off the wheel to the radio's knob (0..1), and the turn of it on E (seconds, −1 none). */
  private radioArmK = 0;
  private radioTwistT = -1;

  /** Put the radio on song `i` (−1 for off). */
  private radioTo(i: number): void {
    const { audio } = this.ctx;
    this.radioIdx = i;
    const r = RADIO[i];
    if (r) {
      audio.startTrackMusic(r.url, r.loopStart, r.loopEnd, 0.6, 0.15, r.startAt);
      this.interior?.setRadio(r.station, r.name ?? null);
    } else {
      audio.stopTrackMusic(0.2);
      this.interior?.setRadio(null);
    }
  }

  /**
   * His right hand off the rim to the radio while he's looking at it (out of the way of the display,
   * which it hides on the wheel from his seat): fingers on its knob, a twist of it when he changes it.
   */
  private layRadioArm(k: number): void {
    const r = this.driverRig!;
    const hold = this.wheelGrip!.hold('r');
    if (!hold || !this.interior) return;
    const S = hold.shoulder;
    r.root.updateWorldMatrix(true, false);
    this.civicRig.group.updateWorldMatrix(true, false);
    const toModel = r.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(this.civicRig.group.getWorldQuaternion(new THREE.Quaternion()));
    const knob = r.root.worldToLocal(this.interior.radioKnobWorld(new THREE.Vector3()));
    // In at the knob, along the car (forward, a little down), palm down; turned on E
    const along = new THREE.Vector3(0, -0.25, -1).applyQuaternion(toModel).normalize();
    const tw = this.radioTwistT >= 0 ? Math.sin(Math.min(1, this.radioTwistT / 0.3) * Math.PI) * 0.8 : 0;
    const palm = new THREE.Vector3(0, -1, -0.25).applyQuaternion(toModel).applyAxisAngle(along, tw);
    const wrist = hold.grip.wrist.clone().lerp(knob.addScaledVector(along, -0.15), k);
    const al = hold.grip.along.clone().lerp(along, k).normalize();
    const pa = hold.grip.palm.clone().lerp(palm, k);
    pa.addScaledVector(al, -pa.dot(al)).normalize();
    // (the elbow down and out to his right, under the line from his eyes to the display)
    const toward = elbowToward(wrist, S, new THREE.Vector3(-0.5, -1, 0));
    r.reach('r', wrist, al, pa, toward, S, 0.5, false).hand('r', blendHand(WHEEL_HAND, HAND.relaxed, k));
  }

  /** Looking at the radio while he drives: lit up, a prompt, and E on it changes the song or turns it off. */
  private updateRadio(dt: number): void {
    const { input, audio } = this.ctx;
    let looking = false;
    if (this.interior && this.phase === 'drive' && !this.fall && !this.wreck && !this.smash && !this.armsAway && this.leanK < 0.05 && this.flipT < 0) {
      const at = this.interior.radioWorld(StreetScene.tmpA);
      const eye = this.camera.getWorldPosition(StreetScene.tmpB);
      const dir = this.camera.getWorldDirection(StreetScene.tmpC);
      const to = at.sub(eye);
      const d = to.length();
      looking = d < RADIO_REACH && dir.angleTo(to) < RADIO_LOOK;
    }
    this.radioHover = THREE.MathUtils.clamp(this.radioHover + (looking ? dt : -dt) / 0.15, 0, 1);
    this.interior?.setRadioHover(this.radioHover);
    this.radioArmK = THREE.MathUtils.clamp(this.radioArmK + (looking ? dt / 0.3 : -dt / 0.3), 0, 1);
    if (this.radioTwistT >= 0) {
      this.radioTwistT += dt;
      if (this.radioTwistT > 0.3) this.radioTwistT = -1;
    }
    if (looking && input.wasPressed('KeyE')) {
      audio.knobClick();
      this.radioTwistT = 0;
      this.radioTo(this.radioIdx + 1 >= RADIO.length ? -1 : this.radioIdx + 1);
    }
    // The prompt, in the game's own style, under his view
    if (!this.radioPrompt) {
      const el = document.createElement('div');
      el.className = 'hud-prompt';
      this.ui.appendChild(el);
      this.radioPrompt = el;
    }
    const el = this.radioPrompt;
    if (looking) {
      const what = this.radioIdx < 0 ? 'RADIO ON' : RADIO.length > 1 && this.radioIdx < RADIO.length - 1 ? 'NEXT SONG' : 'RADIO OFF';
      const html = `<span class="key">${Controls.label('E')}</span>${what}`;
      if (el.innerHTML !== html) el.innerHTML = html;
    }
    el.classList.toggle('show', looking);
  }

  /** How far up the finger is (0 on the wheel, 1 up). */
  private flipK(): number {
    const t = this.flipT;
    if (t < 0) return 0;
    if (t < 0.28) return smooth(t / 0.28);
    if (t < FLIP_T - 0.35) return 1;
    return smooth((FLIP_T - t) / 0.35);
  }

  /**
   * The finger: the right hand up off the rim in front of his face, back of
   * the hand to the road, a jab or two. `out` (0..1): leant out of the
   * window with the pistol, it's out there with him — up beside the gun, in
   * his view, the finger up his view at whatever he's aiming at.
   */
  private layFlipArm(k: number, out = 0): void {
    const r = this.driverRig!;
    const hold = this.wheelGrip!.hold('r');
    if (!hold) return;
    const S = hold.shoulder;
    const t = this.flipT;
    const jab = out > 0 ? Math.max(0, Math.sin(this.lightT * 9)) * 0.04 * out : t > 0.3 && t < FLIP_T - 0.4 ? Math.max(0, Math.sin((t - 0.3) * 9)) * 0.05 : 0;
    // Model space: he faces +Z, his left is +X. The hand goes where he's looking: up in front of his
    // eyes a little right of the middle, back of the hand to whatever he's looking at, the finger up his
    // view; within what his arm reaches, and never round behind him. Leant out of the window with the
    // pistol, it's out there with him, up beside the gun to the right of his sights.
    const g = this.civicRig.group;
    g.updateMatrixWorld();
    const m = StreetScene.tmpM.multiplyMatrices(g.matrixWorld, this.camInCar);
    r.root.updateWorldMatrix(true, false);
    const camQ = new THREE.Quaternion();
    m.decompose(StreetScene.tmpA, camQ, StreetScene.tmpC);
    camQ.premultiply(r.root.getWorldQuaternion(new THREE.Quaternion()).invert());
    const camUp = new THREE.Vector3(0.12, 1, 0).applyQuaternion(camQ).normalize();
    const camBack = new THREE.Vector3(0, 0, 1).applyQuaternion(camQ);
    const camFwd = camBack.clone().negate();
    const inCar = r.root.worldToLocal(new THREE.Vector3(0.15, -0.11 + jab * 0.4, -0.4 - jab).applyMatrix4(m));
    {
      const d = inCar.clone().sub(S);
      if (d.length() > 0.6) inCar.copy(S).addScaledVector(d.normalize(), 0.6);
      inCar.z = Math.max(inCar.z, S.z + 0.16);
      inCar.y = Math.max(inCar.y, S.y - 0.28);
    }
    // Looking well round (over a shoulder, out of a side window) the hand turns only so far with him
    const facing = smooth(clamp01((camFwd.z + 0.25) / 0.75));
    const up = inCar;
    const upAlong = new THREE.Vector3(0.05, 1, 0.22).normalize().lerp(camUp, facing).normalize();
    const upPalm = new THREE.Vector3(0, 0.1, -1).normalize().lerp(camBack, facing).normalize();
    let pole = new THREE.Vector3(-0.7, -0.7, -0.1);
    if (out > 0) {
      const there = r.root.worldToLocal(new THREE.Vector3(0.21, -0.1 + jab, -0.44 - jab).applyMatrix4(m));
      up.lerp(there, out);
      upAlong.lerp(camUp, out).normalize();
      upPalm.lerp(camBack, out).normalize();
      pole = pole.lerp(new THREE.Vector3(-0.3, -1, 0.1), out);
    }
    const wrist = hold.grip.wrist.clone().lerp(up, k);
    const along = hold.grip.along.clone().lerp(upAlong, k).normalize();
    const palm = hold.grip.palm.clone().lerp(upPalm, k);
    palm.addScaledVector(along, -palm.dot(along)).normalize();
    const toward = elbowToward(wrist, S, pole);
    r.reach('r', wrist, along, palm, toward, S, 0.5, false).hand('r', blendHand(WHEEL_HAND, FLIP_HAND, k));
  }

  /** Where he aims, in his model space: down the middle of his view. */
  private aimInModel(out: THREE.Vector3): THREE.Vector3 {
    const r = this.driverRig!;
    r.root.updateWorldMatrix(true, false);
    this.camera.getWorldDirection(out);
    const q = r.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    return out.applyQuaternion(q).normalize();
  }

  /** The pistol arm's pose this frame: wrist, back of the hand, palm (model space). */
  private pistolPose = { wrist: new THREE.Vector3(), along: new THREE.Vector3(), palm: new THREE.Vector3() };

  /**
   * The left hand off the rim, down to the door pocket for the pistol, then
   * up and out of the window with it, the arm out straight along his aim and
   * the gun canted over; a kick up on each shot, a dip for a new magazine.
   */
  private layPistolArm(k: number): void {
    const r = this.driverRig!;
    const hold = this.wheelGrip!.hold('l');
    if (!hold) return;
    const S = hold.shoulder;
    const pocket = new THREE.Vector3(0.36, 0.62, 0.22);
    // Up on the sights the gun's fixed to his view (pistolAim); the hand goes where its grip is:
    // the back of the hand along the gun, the palm against the grip's left side
    const gunPos = new THREE.Vector3();
    const gunQ = new THREE.Quaternion();
    this.pistolAim(gunPos, gunQ, false);
    r.root.updateWorldMatrix(true, false);
    const rootQ = r.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const gq = gunQ.premultiply(rootQ);
    const gFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(gq);
    const gUp = new THREE.Vector3(0, 1, 0).applyQuaternion(gq);
    const aimPalm = new THREE.Vector3(1, 0, 0).applyQuaternion(gq);
    const aimAlong = gFwd.clone().addScaledVector(gUp, 0.2).normalize();
    const out = r.root.worldToLocal(gunPos).addScaledVector(aimAlong, -0.07).addScaledVector(aimPalm, -0.035);
    let wrist: THREE.Vector3;
    let along: THREE.Vector3;
    let palm: THREE.Vector3;
    if (k < 0.4) {
      // Off the wheel and down for it
      const u = smooth(k / 0.4);
      wrist = hold.grip.wrist.clone().lerp(pocket, u);
      along = hold.grip.along.clone().lerp(new THREE.Vector3(0, -0.4, 1).normalize(), u).normalize();
      palm = hold.grip.palm.clone().lerp(new THREE.Vector3(-1, 0, 0), u);
    } else {
      // Up and out with it
      const u = smooth((k - 0.4) / 0.6);
      wrist = pocket.clone().lerp(out, u);
      along = new THREE.Vector3(0, -0.4, 1).normalize().lerp(aimAlong, u).normalize();
      palm = new THREE.Vector3(-1, 0, 0).lerp(aimPalm, u);
    }
    palm.addScaledVector(along, -palm.dot(along)).normalize();
    const toward = elbowToward(wrist, S, new THREE.Vector3(0.5, -0.8, -0.25));
    const shape = k < 0.4 ? blendHand(WHEEL_HAND, PISTOL_HAND, smooth(k / 0.4)) : PISTOL_HAND;
    r.reach('l', wrist, along, palm, toward, S, 0.5, false).hand('l', shape);
    this.pistolPose.wrist.copy(wrist);
    this.pistolPose.along.copy(along);
    this.pistolPose.palm.copy(palm);
  }

  /**
   * Where the window pistol is up on his sights: square to his view, out at
   * arm's length, the sight line dead on the middle of the screen — no
   * crosshair, the sights are the aim. A shot kicks it up and back; a new
   * magazine dips it.
   */
  private pistolAim(pos: THREE.Vector3, q: THREE.Quaternion, live = true): void {
    const cam = this.camera;
    // Live: the camera as it's just been set. Otherwise (laying the arm, before the camera's
    // caught up with the car this frame) where it sat in the car last frame, on the car as it is now
    // — at ninety a frame is most of a metre, and the hand went for where the gun had been
    const g = this.civicRig.group;
    g.updateMatrixWorld();
    cam.updateMatrixWorld();
    const m = live ? cam.matrixWorld : StreetScene.tmpM.multiplyMatrices(g.matrixWorld, this.camInCar);
    const camPos = StreetScene.tmpA;
    m.decompose(camPos, q, StreetScene.tmpC);
    const kick = this.pistolKick;
    const rl = this.pistolReload > 0 ? Math.sin(Math.min(1, (1.15 - this.pistolReload) / 1.15) * Math.PI) : 0;
    pos.set(0, -SIGHT_H - kick * 0.012 - rl * 0.16, -GUN_OUT + kick * 0.05 + rl * 0.08).applyQuaternion(q).add(camPos);
    const tilt = kick * 0.32 - rl * 0.7;
    if (tilt) q.multiply(StreetScene.tmpQ.setFromAxisAngle(StreetScene.tmpB.set(1, 0, 0), tilt));
  }

  private static tmpQ = new THREE.Quaternion();
  private static tmpE = new THREE.Euler();
  private static tmpM = new THREE.Matrix4();
  /** The camera in the car's frame, as last set: for laying the pistol arm ahead of this frame's camera. */
  private readonly camInCar = new THREE.Matrix4();

  /** The pistol: in his hand coming up out of the door pocket, then locked onto his sights. */
  private placePistol(k: number): void {
    const r = this.driverRig;
    const P = this.pistol;
    P.visible = !!r && k >= 0.4;
    if (!r || !P.visible) return;
    const { wrist, along, palm } = this.pistolPose;
    // In the hand: the grip in its hollow, pointing down the footwell
    const grip = wrist.clone().addScaledVector(along, 0.07).addScaledVector(palm, 0.035);
    r.root.updateWorldMatrix(true, false);
    r.root.localToWorld(grip);
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    const low = grip.clone().add(StreetScene.tmpA.copy(dir).setY(dir.y - 1.4));
    const lowQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(grip, low, StreetScene.tmpB.set(0, 1, 0)));
    // On the sights
    const aimPos = new THREE.Vector3();
    const aimQ = new THREE.Quaternion();
    this.pistolAim(aimPos, aimQ);
    const u = smooth((k - 0.4) / 0.6);
    P.position.lerpVectors(grip, aimPos, u);
    P.quaternion.slerpQuaternions(lowQ, aimQ, u);
  }

  /** The Glock from the office, for the window. The model points down its local −Z, like the viewmodel's. */
  private buildPistol(): void {
    const inner = new THREE.Group();
    inner.rotation.y = Math.PI / 2;
    // Its origin is mid-slide: up and forward of that is where the hand closes on the grip
    inner.position.set(0.0, 0.06, -0.085);
    this.pistol.add(inner);
    this.pistol.visible = false;
    this.scene.add(this.pistol);
    withGlock((glb) => {
      glb.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = false;
          m.frustumCulled = false;
        }
      });
      inner.add(glb);
    });
  }

  /** The muzzle, in the world. */
  private pistolMuzzle(out: THREE.Vector3): THREE.Vector3 {
    this.pistol.updateWorldMatrix(true, false);
    return this.pistol.localToWorld(out.set(0, 0.085, -0.225));
  }

  /** Ravi at the wheel, seen through the glass: the whole modelled man, as Level 8's getaway sat him. */
  private buildDriver(): void {
    const rig = this.civicRig;
    RaviVisual.whenReady(() => {
      const r = RaviVisual.rig('body');
      r.root.rotation.y = Math.PI;
      const axle = rig.body.position.y;
      r.root.position.set(rig.seat.hip.x, -axle, rig.seat.hip.z);
      rig.body.add(r.root);
      const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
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
      this.seatPose = pose;
      this.driver = r.root;
      this.driverRig = r;
      this.wheelGrip = new WheelGrip(r, { ...wheelInModel(rig.seat, 0), radius: WHEEL_RIM });
    });
  }

  // ------------------------------------------------------------------- UI

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'intro-ui';
    el.innerHTML = `
      <style>
        .st-hud { position:absolute; inset:0; pointer-events:none; font-family:'Courier New',monospace; color:#e8f4ec;
          text-shadow:0 1px 3px rgba(0,0,0,0.9); transition:opacity 0.4s; }
        .st-hud.off { opacity:0; }
        .st-speed { position:absolute; right:34px; bottom:30px; text-align:right; }
        .st-speed b { font-size:54px; letter-spacing:2px; }
        .st-speed span { font-size:13px; letter-spacing:4px; margin-left:8px; color:#c9d6cf; }
        .st-dmg { position:absolute; right:34px; bottom:104px; display:flex; align-items:center; gap:10px; font-size:11px; letter-spacing:3px; }
        .st-dmg i { display:block; width:150px; height:7px; border:1px solid rgba(232,244,236,0.6); }
        .st-dmg i b { display:block; height:100%; width:100%; background:#52e07a; transition:width 0.25s, background 0.25s; }
        .st-boss { position:absolute; left:50%; top:24px; transform:translateX(-50%); font-size:14px; letter-spacing:4px; }
        .st-boss.far { color:#ff6a50; animation:st-blink 0.5s steps(2,jump-none) infinite; }
        .st-cop { position:absolute; left:34px; bottom:34px; font-size:13px; letter-spacing:4px; opacity:0; transition:opacity 0.4s; }
        .st-cop.on { opacity:1; animation:st-cop 0.5s steps(2,jump-none) infinite; }
        @keyframes st-cop { 0% { color:#ff4646; } 100% { color:#4f8bff; } }
        @keyframes st-blink { 0% { opacity:1; } 100% { opacity:0.35; } }
        .st-hint { position:absolute; left:50%; bottom:13vh; transform:translateX(-50%); font-size:13px; letter-spacing:3px;
          white-space:nowrap; opacity:0; transition:opacity 0.6s; }
        .st-hint.show { opacity:1; }
        .st-hint .k { display:inline-block; padding:2px 6px; margin:0 4px 0 14px; color:#050608; background:#f0efe9; border-radius:3px; text-shadow:none; }
        .st-fail { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:18px;
          background:rgba(0,0,0,0.55); opacity:0; transition:opacity 0.6s; font-family:'Courier New',monospace; }
        .st-fail.show { opacity:1; pointer-events:all; }
        .st-fail .t { font-size:40px; letter-spacing:10px; color:#ff6a50; font-weight:bold; }
        .st-fail .s { font-size:13px; letter-spacing:4px; color:#c9d6cf; }
        .st-hp { position:absolute; right:34px; bottom:128px; display:flex; align-items:center; gap:10px; font-size:11px; letter-spacing:3px; }
        .st-hp i { display:block; width:150px; height:7px; border:1px solid rgba(232,244,236,0.6); }
        .st-hp i b { display:block; height:100%; width:100%; background:#e8f4ec; transition:width 0.2s; }
        .st-heli { position:absolute; left:50%; top:52px; transform:translateX(-50%); display:flex; align-items:center; gap:10px; font-size:12px;
          letter-spacing:4px; color:#ff7a5a; opacity:0; transition:opacity 0.4s; }
        .st-heli.on { opacity:1; }
        .st-heli i { display:block; width:260px; height:8px; border:1px solid rgba(255,122,90,0.8); }
        .st-heli i b { display:block; height:100%; width:100%; background:#ff5a3a; transition:width 0.15s; }
        .st-cross { position:absolute; left:50%; top:50%; width:22px; height:22px; margin:-11px 0 0 -11px; opacity:0; transition:opacity 0.2s; }
        .st-cross.on { opacity:0.9; }
        .st-cross:before, .st-cross:after { content:''; position:absolute; background:#e8f4ec; box-shadow:0 0 3px rgba(0,0,0,0.9); }
        .st-cross:before { left:10px; top:0; width:2px; height:22px; }
        .st-cross:after { top:10px; left:0; height:2px; width:22px; }
        .st-hit { position:absolute; left:50%; top:50%; width:34px; height:34px; margin:-17px 0 0 -17px; border:3px solid #ff5a3a;
          border-radius:50%; opacity:0; }
        .st-ammo { position:absolute; right:34px; bottom:150px; font-size:12px; letter-spacing:3px; opacity:0; transition:opacity 0.3s; }
        .st-ammo.on { opacity:1; }
        .st-aimhint { position:absolute; left:50%; top:60%; transform:translateX(-50%); font-size:13px; letter-spacing:4px; opacity:0; transition:opacity 0.3s; }
        .st-aimhint.show { opacity:1; }
        .st-warn { position:absolute; left:50%; top:84px; transform:translateX(-50%); font-size:16px; letter-spacing:6px; color:#ff4a36;
          font-weight:bold; opacity:0; }
        .st-warn.on { animation:st-blink 0.25s steps(2,jump-none) infinite; opacity:1; }
        .st-hurt { position:absolute; inset:0; pointer-events:none; opacity:0;
          background:radial-gradient(ellipse at center, rgba(160,0,0,0) 50%, rgba(170,0,0,0.6) 100%); }
      </style>
      <div class="st-hurt"></div>
      <div class="st-fire" style="position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 50% 60%, rgba(255,190,70,0.97) 0%, rgba(240,96,18,0.97) 38%, rgba(70,22,8,0.98) 78%, rgba(12,8,6,1) 100%)"></div>
      <div class="st-near" style="position:absolute;left:50%;top:30%;transform:translateX(-50%);font-size:30px;font-weight:bold;letter-spacing:10px;color:#fff;text-shadow:0 0 14px rgba(255,255,255,0.8);opacity:0;pointer-events:none;transition:opacity 0.25s">NEAR MISS</div>
      <div class="intro-letterbox"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
      <div class="st-hud off">
        <div class="st-boss">BOSS <b>—</b></div>
        <div class="st-dmg">CAR <i><b></b></i></div>
        <div class="st-speed"><b>0</b><span>MPH</span></div>
        <div class="st-cop">◆ POLICE PURSUIT ◆</div>
        <div class="st-hp">RAVI <i><b></b></i></div>
        <div class="st-ammo">30 / 30</div>
        <div class="st-heli">HELICOPTER <i><b></b></i></div>
        <div class="st-cross"></div>
        <div class="st-hit"></div>
        <div class="st-warn">◆ INCOMING ◆</div>
        <div class="st-aimhint">CLICK TO AIM — MOUSE TO LOOK — HOLD CLICK TO FIRE</div>
        <div class="st-hint"><span class="k">W</span>GAS<span class="k">S</span>BRAKE<span class="k">A</span><span class="k" style="margin-left:0">D</span>STEER<span class="k">SPACE</span>HANDBRAKE<span class="k">MOUSE</span>LOOK<span class="k">RMB</span>LEAN OUT &amp; SHOOT (USE THE SIGHTS)<span class="k">T</span>THE FINGER</div>
      </div>
      <div class="intro-fade" style="opacity:1;transition:opacity 0.8s"></div>
      <div class="st-fail"><div class="t"></div><div class="s">[ R ] TRY AGAIN &nbsp;&nbsp; [ ESC ] MENU</div></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.letterbox = el.querySelector('.intro-letterbox')!;
    this.objective = el.querySelector('.intro-objective')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
    this.hud = el.querySelector('.st-hud')!;
    this.speedEl = el.querySelector('.st-speed b')!;
    this.dmgEl = el.querySelector('.st-dmg i b')!;
    this.bossEl = el.querySelector('.st-boss')!;
    this.copEl = el.querySelector('.st-cop')!;
    this.hintEl = el.querySelector('.st-hint')!;
    this.failEl = el.querySelector('.st-fail')!;
    this.crossEl = el.querySelector('.st-cross')!;
    this.combatHint = el.querySelector('.st-aimhint')!;
    this.heliBar = el.querySelector('.st-heli')!;
    this.hpEl = el.querySelector('.st-hp i b')!;
    this.ammoEl = el.querySelector('.st-ammo')!;
    this.hurtEl = el.querySelector('.st-hurt')!;
    this.fireEl = el.querySelector('.st-fire')!;
    this.nearEl = el.querySelector('.st-near')!;
    this.hitEl = el.querySelector('.st-hit')!;
    this.warnEl = el.querySelector('.st-warn')!;
  }

  /**
   * The sheet the bullet holes go on: the windscreen's own shape and slope
   * (CivicInterior: its foot at y 0.89, z -0.60, its top at y 1.42, z 0.24),
   * a couple of centimetres inside it, riding the body with the glass.
   */
  private buildGlassCracks(): void {
    const foot = new THREE.Vector3(0, 0.89, -0.6);
    const top = new THREE.Vector3(0, 1.42, 0.24);
    const W = 1.5;
    const H = foot.distanceTo(top);
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = Math.round((1024 * H) / W);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    // Up the plane is up the glass; its face toward the cabin, and just off the glass that way
    sheet.rotation.x = Math.atan2(top.z - foot.z, top.y - foot.y);
    sheet.position.copy(foot).add(top).multiplyScalar(0.5).add(new THREE.Vector3(0, -0.017, 0.011));
    sheet.renderOrder = 2;
    const holder = new THREE.Group();
    holder.position.y = -this.civicRig.body.position.y;
    holder.add(sheet);
    this.civicRig.body.add(holder);
    this.glassCanvas = c;
    this.glassTex = tex;
    this.glassSheet = sheet;
  }

  /**
   * Seen from the driver's seat the Civic has to be a closed box: its
   * panels are drawn from both sides (single-sided, the roof and pillars
   * vanish from inside), and the glass is clearer, so the road reads
   * through it.
   */
  private cockpitGlass(): void {
    const done = new Map<THREE.Material, THREE.Material>();
    for (const m of this.civicRig.meshes) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const out = mats.map((mat) => {
        let c = done.get(mat);
        if (!c) {
          c = mat.clone();
          c.side = THREE.DoubleSide;
          // Glass you can see is there: a faint green-grey tint
          if (c.transparent) {
            c.opacity = Math.min(c.opacity, 0.2);
            if ((c as THREE.MeshStandardMaterial).color) (c as THREE.MeshStandardMaterial).color.lerp(new THREE.Color(0x4d6b66), 0.5);
          }
          done.set(mat, c);
        }
        return c;
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    }
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    if (text) this.objective.classList.add('show');
  }

  private cinematic(on: boolean): void {
    this.letterbox.classList.toggle('open', !on);
    this.hud.classList.toggle('off', on);
  }

  // ---------------------------------------------------------------- input

  private onKey(e: KeyboardEvent): void {
    if (this.phase === 'failed' && this.failT > 1) {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'KeyR' || e.code === 'Space' || e.code === 'Enter') this.retry();
    }
  }

  private onClick(): void {
    if (this.phase === 'failed' && this.failT > 1) this.retry();
  }

  private retry(): void {
    this.ctx.bus.emit(Events.RestartStreet, { checkpoint: this.savePoint });
  }

  /** The keyboard, as the car's controls. */
  private readInput(): DriveInput {
    const i = this.ctx.input;
    const down = (...k: string[]): boolean => k.some((c) => i.isDown(c));
    const gas = down('KeyW', 'ArrowUp') ? 1 : 0;
    const brake = down('KeyS', 'ArrowDown') ? 1 : 0;
    const left = down('KeyA', 'ArrowLeft') ? 1 : 0;
    const right = down('KeyD', 'ArrowRight') ? 1 : 0;
    return { throttle: gas - brake, steer: right - left, handbrake: down('Space') };
  }

  private readonly autoIn: DriveInput = { throttle: 0, steer: 0, handbrake: false };

  /**
   * Ravi's hands while a cutscene has the camera: hold the nearest lane
   * going his way at about `speed`.
   */
  private autopilot(speed: number): DriveInput {
    const p = this.player;
    const exit = this.boss.car.at.road === 'exit' || this.boss.car.at.road === 'airport';
    const ahead = this.net.advance(p.at, Math.max(14, p.speed * 0.55), exit, StreetScene.tmpPos);
    // The lane on the road ahead nearest where he is (a road with no lanes: down the middle)
    const road = this.net.roads[ahead.road];
    let d = 0;
    let best = Infinity;
    for (const l of road.lanes) {
      if (l.dir !== 1) continue;
      const dd = Math.abs(l.offset - p.at.d);
      if (dd < best) {
        best = dd;
        d = l.offset;
      }
    }
    ahead.d = d;
    const tgt = this.net.point(ahead, StreetScene.tmpA);
    const want = Math.atan2(-(tgt.x - p.position.x), -(tgt.z - p.position.z));
    const err = wrapAngle(want - p.yaw);
    const o = this.autoIn;
    o.steer = THREE.MathUtils.clamp(-err * 3, -1, 1);
    o.throttle = p.speed < speed - 0.5 ? 1 : p.speed > speed + 2 ? -0.4 : 0.15;
    o.handbrake = false;
    return o;
  }

  // ----------------------------------------------------------------- update

  /** Skippable: the airport. (The other two are over before the button could be held long enough.) */
  get cutscene(): boolean {
    return this.phase === 'airport';
  }

  update(dt: number, _time: number): void {
    dt = Math.min(dt, 0.05);
    this.backdrop.update(dt);
    this.updateStorm(dt);
    // Through a gap between two cars at speed: the world holds its breath a moment
    if (this.nearMissT > 0) {
      this.nearMissT = Math.max(0, this.nearMissT - dt);
      dt *= 1 - 0.72 * Math.sin((this.nearMissT / NEAR_T) * Math.PI);
    }
    this.clinkCd -= dt;
    // Off the ramp: the world slows right down, then comes back up to speed
    if (this.slowmo > 0) {
      this.slowmo = Math.max(0, this.slowmo - dt);
      dt *= this.slowmo > 0.6 ? SLOWMO_SCALE : THREE.MathUtils.lerp(1, SLOWMO_SCALE, this.slowmo / 0.6);
    }
    this.slowLook(this.slowmo > 0.05);
    this.frameDt = dt;
    this.phaseT += dt;
    this.hornCd -= dt;
    this.scrapeCd -= dt;
    this.crashCd -= dt;
    this.lightT += dt;

    // ---- Who drives
    let input: DriveInput | null;
    switch (this.phase) {
      case 'intro':
        input = this.autopilot(26);
        break;
      case 'drive':
        input = this.readInput();
        break;
      case 'cop':
        input = this.autopilot(this.copRaviSpeed);
        break;
      case 'failed':
        input = { throttle: this.failWhy === 'BUSTED' || this.damage >= 100 || this.burning ? -1 : 0, steer: 0, handbrake: false };
        break;
      default:
        input = null;
    }

    if (this.phase !== 'airport' && this.phase !== 'done') {
      this.smashRoadblock(dt);
      this.boss.update(dt, this.player, this.traffic, this.cop.car);
      this.cop.update(dt, this.player, this.traffic, this.boss.car);
      if (this.fall) this.updateFall(dt);
      else if (this.wreck) this.updateWreck(dt);
      else if (this.jump) this.updateJump(dt, input);
      else this.player.update(dt, input);
      const hz = this.roadblock && !this.roadblockDone ? [...this.collapse.laneHazards, ...this.roadblock.hazards] : this.collapse.laneHazards;
      this.traffic.update(dt, this.player.at, hz.length ? [this.player, this.boss.car, this.cop.car, ...hz] : [this.player, this.boss.car, this.cop.car]);
      // (in the air he's over them, not into them)
      resolveCollisions(this.jump || this.wreck ? [this.boss.car, this.cop.car] : [this.player, this.boss.car, this.cop.car], this.traffic);
      if (this.cop.mode === 'launch' && this.cop.merged) this.cop.mode = 'chase';
    } else {
      this.updateAirport(dt);
    }

    // The fights: a helicopter when he gets to one, the missiles between
    if (this.phase === 'drive' && !this.heli && this.heliIndex < HELI_AT.length && this.player.at.road === 'highway' && this.player.at.s > HELI_AT[this.heliIndex]) {
      this.startHeli();
    }
    this.updateHeli(dt);
    this.updateCrash(dt);
    this.debris.update(dt);
    // Tankers that have gone up, their fire hanging over the road, the wrecks burning
    for (const id of this.traffic.blasts.splice(0)) this.tankerBlast(id);
    this.fireClouds.update(dt);
    this.updateTankerFires(dt);
    this.updateRunOvers(dt);
    this.collapse.update(dt);
    this.updateMissiles(dt);
    this.updateRifle(dt);
    this.updateHands(dt);
    this.updateRadio(dt);
    this.updateRamp(dt);
    // Up a ramp, his wheels are off the road: the cars beside it only stand as high as their roofs
    this.player.lift = this.ramp && this.onRamp > 0 ? this.onRamp * this.ramp.height : 0;
    this.checkNearMisses(dt);
    this.updateOil(dt);
    this.updateRoadblock(dt);
    this.interior?.update(dt, this.player.speed, this.player.throttleNow, this.player.yawRate * this.player.speed, this.civicRig.group.quaternion, this.carAcc);
    if (this.burning) {
      const g = this.civicRig.group;
      const at = StreetScene.tmpA.set(0, 0.9, -1.2).applyQuaternion(g.quaternion).add(g.position);
      this.particles.fire(at, 1.1, 1);
    }

    if (this.phase === 'intro') this.updateIntro();
    else if (this.phase === 'drive') this.updateDrive(dt);
    else if (this.phase === 'cop') this.updateCop(dt);
    else if (this.phase === 'failed') this.failT += dt;

    // ---- The cars onto their rigs
    if (this.phase !== 'airport' && this.phase !== 'done') {
      this.player.applyTo(this.civicRig, dt);
      this.boss.car.applyTo(this.bossRig, dt);
      // (the car where it is this frame: what's poured out of it comes down under it)
      const T = this.trunkMan;
      T.lastVel.copy(this.boss.car.velocity);
      T.update(dt, this.boss.car.velocity);
      if (this.oil.update(dt, this.phase === 'drive' ? this.player : undefined)) {
        this.ctx.audio.bucketClank(0, 1);
        this.shake = Math.min(1.2, this.shake + 0.18);
      }
      if (T.landing > 0.02 && dt > 0) this.particles.oilSplash(T.landAt, this.boss.car.velocity, T.landing);
      this.cop.car.applyTo(this.police, dt);
      // What everything loose in the car feels: how hard the car's speeding up, slowing, falling
      const vNow = StreetScene.tmpA.copy(this.player.velocity);
      if (this.wreck && !this.wreck.down) vNow.y = this.wreck.vel.y;
      if (dt > 0) this.carAcc.subVectors(vNow, this.carVelPrev).divideScalar(dt).clampLength(0, 80);
      this.carVelPrev.copy(vNow);
      if (this.smash) this.smash.t += dt;
      if (this.fall) this.fallPose();
      else if (this.wreck) {
        this.civicRig.group.rotation.set(0, this.player.yaw, this.wreck.roll, 'YXZ');
        this.junk?.update(dt, this.civicRig.group.quaternion, vNow);
      }
      else if (this.jump) this.civicRig.group.rotation.x = this.jump.pitch;
      else if (this.onRamp > 0 && this.ramp) {
        // Up the ramp: lifted, nose up
        const R = this.ramp;
        this.civicRig.group.position.y += this.onRamp * R.height;
        this.civicRig.group.rotation.x += Math.atan2(R.height, R.length) * Math.min(1, (this.onRamp * R.length) / 1.2);
      }
      // The suspension taking the landing: down hard on the springs, nose first, back up
      // past level, down again, settling, rocking a little side to side
      const S = this.susp;
      if (S.on) {
        S.t += dt;
        const spring = (x: number, v: number, k: number, c: number): number => v + (-k * x - c * v) * dt;
        S.vy = spring(S.y, S.vy, 165, 7.5);
        S.y += S.vy * dt;
        S.vp = spring(S.p, S.vp, 130, 6);
        S.p += S.vp * dt;
        S.vr = spring(S.r, S.vr, 150, 7);
        S.r += S.vr * dt;
        // The bump stops: it only goes down so far
        if (S.y < -0.17) {
          S.y = -0.17;
          S.vy = Math.abs(S.vy) * 0.35;
        }
        if (S.t > 3.5) S.on = false;
        this.civicRig.body.position.y = 0.3 + Math.min(0.07, S.y);
        this.civicRig.body.rotation.x += S.p;
        this.civicRig.body.rotation.z += S.r;
      } else this.civicRig.body.position.y = 0.3;
      this.steerWheel();
      // Out of a fire cloud: ash, embers and bits of tanker coming at the glass
      // (and still coming a second or two after he's out of it: what it threw up, coming down on him)
      this.hailK = Math.max(this.fireClouds.inside(this.player.position), this.hailK - dt * 0.55);
      this.hail?.update(dt, this.hailK, Math.max(0, this.player.speed));
    }
    // Out through the windscreen: his body down the road, the death camera with it
    if (this.ejected && this.ejectWorld && this.raviRagdoll) {
      // Where he'll end up looking, lying there: the boss, going
      const b = this.boss.car.position;
      this.ejectLook.set(b.x, b.y + 0.7, b.z);
      this.raviRagdoll.eyeTarget = this.ejectLook;
      for (const { car, body } of this.ejectCars) {
        body.position.set(car.position.x, car.position.y + 0.72, car.position.z);
        body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), car.yaw);
      }
      // Through the air his arms go out in front of him, as anyone's would; letting go as he hits the road
      this.ejectT += dt;
      const out = this.ejectT < 0.9 ? 1 : Math.max(0, 1 - (this.ejectT - 0.9) / 0.5);
      if (out > 0) this.raviRagdoll.armsOut(this.ejectDir, dt, out);
      this.raviRagdoll.eyeLead = this.ejectDir;
      this.raviRagdoll.eyeLeadK = 0.75 * out;
      this.ejectWorld.step(1 / 60, dt, 4);
      this.raviRagdoll.update(dt);
    }
    this.lamps();
    this.copMan.update(dt);
    this.bossMan.update(dt);
    this.effects(dt);
    this.sound();
    this.updateCamera(dt);
    this.updateHud();
    this.particles.update(dt);
    this.ctx.input.endFrame();
  }

  // ----------------------------------------------------------------- intro

  /**
   * Out of the parking lot and onto the avenue: the boss's saloon goes past
   * the camera on the kerb with the Civic in its slipstream, and the title
   * comes up behind the car. Then he's Ravi's to drive.
   */
  private startIntro(): void {
    this.phase = 'intro';
    this.phaseT = 0;
    this.cinematic(true);
    this.fadeEl.style.opacity = '0';
    this.shot = 'roadside';
    this.ctx.audio.tyreSqueal(1.2);
  }

  private updateIntro(): void {
    const t = this.phaseT;
    // The autopilot doesn't drive round traffic: nothing in the way while it has the wheel
    if (!this.introClear) {
      this.introClear = true;
      this.traffic.clear(this.player.at.road, this.player.at.s - 20, this.player.at.s + 280);
    }
    this.shot = t < 2.6 ? 'roadside' : 'chase';
    if (t > 5.0) this.startDrive(false);
  }

  /** The road ahead given back its traffic after a cutscene cleared it (well up the road, while he wasn't looking). */
  private refillAhead(from = 150): void {
    this.traffic.refill(this.net.routeS(this.player.at), from, 450, [this.player, this.boss.car, this.cop.car]);
  }

  /** Hands on the wheel. */
  private startDrive(fromCheckpoint: boolean): void {
    this.refillAhead();
    this.phase = 'drive';
    this.phaseT = 0;
    this.shot = 'chase';
    this.cinematic(false);
    // The mouse is his eyes from here: captured, and no pointer over the road
    this.ctx.engine.renderer.domElement.style.cursor = 'none';
    this.ctx.input.requestPointerLock();
    this.fadeEl.style.opacity = '0';
    if (fromCheckpoint) {
      this.siren ??= this.ctx.audio.sirenLoop();
      this.setObjective('LOSE THE COP — STAY ON THE BOSS');
    } else {
      this.setObjective('CHASE THE BOSS');
      this.hintEl.classList.add('show');
      setTimeout(() => this.hintEl.classList.remove('show'), 6000);
    }
  }

  // ---------------------------------------------------------------- driving

  private updateDrive(dt: number): void {
    const L = this.level;
    const p = this.player;
    const gap = this.net.routeS(this.boss.car.at) - this.net.routeS(p.at);

    // ---- The cop, sat on the shoulder with his feet up and a doughnut: the boss goes by
    // (his radar goes off), and once Ravi's gone by too, he's after them
    if (!this.copDone) {
      this.copMan.pose('bite', Math.max(0, Math.sin(this.lightT * 0.8)) ** 2);
      if (!this.radarBossShown && this.boss.car.at.road === 'highway' && this.boss.car.at.s > L.cop.s - 12) {
        this.radarBossShown = true;
        this.police.radar.show(Math.round(this.boss.car.speed * MPH), true);
        this.ctx.audio.radarBeep();
      }
      if (p.at.road === 'highway' && p.at.s > L.cop.s + 4) {
        this.startCop();
        return;
      }
    }
    // ---- The cop in the chase: in front of Ravi most of the time, in his lane, holding him up (the finger out of
    // the window, the brakes now and then), and the moment Ravi gets by him, into his bumper or his side.
    // He's got the legs for it: well behind (off the shoulder from a standstill, or held back by
    // traffic) he's flat out and then some
    // Off the highway at the exit: the cop doesn't follow — on he goes down the highway, and that's the last of him
    if (this.copChasing && this.cop.mode === 'chase' && p.at.road !== 'highway' && p.at.road !== 'city' && p.at.road !== 'onramp' && this.cop.car.at.road === 'highway') {
      this.cop.mode = 'cruise';
      this.cop.cutIn(0);
    }
    if (this.copChasing && this.cop.mode === 'chase') {
      const behind = this.net.routeS(p.at) - this.net.routeS(this.cop.car.at);
      const t = this.cop.car.tune;
      // (well beyond anything the Civic can do: Ravi can't simply outrun him)
      t.topSpeed = behind > 80 ? 92 : behind > 40 ? 80 : 72;
      t.accel = behind > 80 ? 20 : behind > 40 ? 16 : 13;
      // ...and pursuit brakes to match, so he can thread traffic at that speed
      t.brake = 21;
      if (this.cop.ramming || this.cop.swiping) this.copAttackT = 0.7;
      this.copAttackT = Math.max(0, this.copAttackT - dt);
      this.copShoveCd = Math.max(0, this.copShoveCd - dt);
      const pose = this.cop.inFront && !this.cop.braking ? 'flip' : 'driving';
      if (pose !== this.copPose) {
        this.copPose = pose;
        this.copMan.pose(pose);
      }
    }
    if (this.copChasing && this.cop.mode === 'chase') {
      this.copSurging = 0;
      // Hardly a moment between one thing and the next: mostly out in front of him holding him up,
      // otherwise up his tail into his bumper, or alongside and into his side
      if (!this.cop.busy) this.copRamT -= dt;
      if (this.copRamT <= 0 && !this.cop.busy) {
        const r = Math.random();
        if (r < 0.62) {
          this.cop.cutIn(16 + Math.random() * 8);
          this.copFrontT = 0;
          this.copWasAhead = false;
          this.copBrakeAt = 1.2 + Math.random() * 2.5;
        } else if (r < 0.85) this.cop.ram(6);
        else this.cop.swipe(7);
        this.copRamT = 0.6 + Math.random() * 1.6;
      }
      // In front of him: the finger out of the window, and every few seconds the brakes
      if (this.cop.inFront && !this.cop.braking) {
        this.copFrontT += dt;
        if (this.copFrontT > this.copBrakeAt && this.cop.brakeCheck()) {
          this.copBrakeAt = this.copFrontT + 2.5 + Math.random() * 3.5;
          this.ctx.audio.tyreSqueal(1.1, this.cop.car.position.distanceTo(p.position));
        }
      }
      // Ravi's got by him while he was holding him up: he goes for him (his bumper, or his side)
      if (this.cop.inFront) this.copWasAhead = true;
      const cutting = this.cop.blocking && this.copWasAhead;
      const behind = this.net.routeS(p.at) - this.net.routeS(this.cop.car.at);
      this.copPassedT = cutting && behind > 3 ? this.copPassedT + dt : 0;
      // Lost him going for his side (traffic in the way): back to getting out in front of him
      if ((this.cop.swiping || this.cop.ramming) && behind > 40) {
        this.cop.cutIn(16 + Math.random() * 8);
        this.copFrontT = 0;
        this.copWasAhead = false;
      }
      if (this.copPassedT > 1.2) {
        this.copPassedT = 0;
        this.cop.cutIn(0);
        if (Math.random() < 0.6) this.cop.ram(6);
        else this.cop.swipe(7);
      }
      this.cop.gapMin = 4;
      this.cop.gapMax = 12;
    }
    // ---- The exit
    if (!this.exitTold && this.boss.car.at.road === 'highway' && this.boss.car.at.s > L.exitS - 260) {
      this.exitTold = true;
      this.setObjective('HE\'S GOING FOR THE AIRPORT EXIT — STAY ON HIM');
    }
    // The last stretch to the gate: from here it's the cutscene's
    const ap = L.roads.airport;
    if (this.boss.car.at.road === 'airport' && this.boss.car.at.s > ap.length - AIRPORT_CUT && (p.at.road === 'exit' || p.at.road === 'airport')) {
      this.startAirport();
      return;
    }

    // ---- He's always out in front. Closing on his bumper, the Civic's
    // flat out drops to just under his — it can't get past him on pace —
    // and if he's been boxed in and Ravi gets by, it's held right down
    // until he's back in front
    const bv = Math.max(0, this.boss.car.speed);
    let top = CIVIC_TUNE.topSpeed;
    if (gap < 0) top = Math.min(top, Math.max(14, bv * 0.75));
    else if (gap < 30) top = Math.min(top, Math.max(18, bv - 2.5 + gap * 0.3));
    this.player.tune.topSpeed += (top - this.player.tune.topSpeed) * Math.min(1, dt * 3);

    // ---- Checkpoints: past the cop, and past each helicopter once it's down
    if (this.copDone) this.reached = Math.max(this.reached, 1);
    for (let k = 0; k < CP_HELI.length; k++) {
      if (this.reached < k + 2 && this.heliIndex > k && p.at.road === 'highway' && p.at.s > CP_HELI[k]) {
        this.reached = k + 2;
        this.setObjective('CHECKPOINT');
      }
    }
    // ---- Losing him
    if (p.at.road === 'highway' && p.at.s > L.missedExitS && (this.boss.car.at.road === 'exit' || this.boss.car.at.road === 'airport')) {
      this.fail('YOU MISSED THE EXIT');
      return;
    }
    if (gap > LOST_GAP) this.lostT += dt;
    else this.lostT = Math.max(0, this.lostT - dt);
    if (this.lostT > LOST_TIME) {
      this.fail('YOU LOST HIM');
      return;
    }
    // ---- Pulled over
    if (this.copChasing && this.cop.mode === 'chase' && Math.abs(p.speed) < 2.5 && p.position.distanceTo(this.cop.car.position) < 9) this.bustT += dt;
    else this.bustT = Math.max(0, this.bustT - dt * 2);
    if (this.bustT > 2.5) {
      this.fail('BUSTED');
      return;
    }
    if (this.damage >= 100) this.fail('WRECKED');
  }

  private onPlayerImpact(speed: number, point: THREE.Vector3, other: 'wall' | 'traffic' | 'boss' | 'cop' | 'player'): void {
    const { audio } = this.ctx;
    if (this.phase === 'done') return;
    // Another car, slammed into: that's it (a tap or a nudge just costs the Civic). The boss's car
    // isn't: ram it all he likes (it costs the Civic, not his life, for now)
    const lethal = other === 'traffic' && speed > SLAM_SPEED;
    if (other === 'boss' && speed > 5 && this.phase === 'drive' && this.crashCd <= 0) {
      // A proper shunt: his tail lights in pieces, sparks off both bumpers, the saloon twitched off line
      this.particles.glassShards(point, StreetScene.tmpA.set(0, 0.6, 0), point.y - 1);
      this.particles.sparks(point, StreetScene.tmpA.set(0, 0.9, 0), Math.min(40, speed * 2.4));
      this.particles.dust(point, 1.2, 0.8);
      this.boss.car.yawRate += (Math.random() < 0.5 ? -1 : 1) * Math.min(1.1, speed * 0.06);
      audio.glassShatter(2);
      this.hitMark = 0.6;
    }
    if (this.phase === 'drive' && this.phaseT > 1.2 && lethal) {
      this.particles.sparks(point, StreetScene.tmpA.set(0, 0.8, 0), 30);
      this.particles.glassShards(point, StreetScene.tmpA.set(0, 0.6, 0), point.y - 1);
      if (speed > EJECT_SPEED) this.eject(speed);
      else this.crashHead();
      return;
    }
    let dmg = 0;
    if (other === 'wall') {
      dmg = Math.max(0, speed - 5) * 1.1;
      if (speed > 7 && this.crashCd <= 0) {
        this.crashCd = 0.25;
        audio.carCrash(0, speed > 14);
      } else if (this.scrapeCd <= 0) {
        this.scrapeCd = 0.35;
        audio.carScrape(0);
      }
      this.particles.sparks(point, StreetScene.tmpA.set(0, 0.6, 0), Math.min(26, 6 + speed * 1.2));
    } else {
      dmg = Math.max(0, speed - 3) * (other === 'traffic' ? 1.7 : other === 'boss' ? 0.75 : other === 'cop' ? 0.55 : 1.2);
      if (this.crashCd <= 0) {
        this.crashCd = 0.2;
        audio.carCrash(0, speed > 10);
      }
      if (speed > 6) this.particles.sparks(point, StreetScene.tmpA.set(0, 0.8, 0), Math.min(30, speed * 1.5));
    }
    // The cop meaning it (a ram, a swipe into his side): Ravi's knocked off his line, sliding, his tail kicked round
    if (other === 'cop' && this.phase === 'drive' && this.copAttackT > 0 && this.copShoveCd <= 0) {
      this.copShoveCd = 1.2;
      this.copAttackT = 0;
      this.cop.bumped();
      const p = this.player;
      const away = StreetScene.tmpB.subVectors(p.position, this.cop.car.position).setY(0);
      if (away.lengthSq() > 1e-4) away.normalize();
      p.velocity.addScaledVector(away, 5.5);
      // Which way it turns him: hit on his right, his nose goes left, and the other way about
      const rightX = Math.cos(p.yaw);
      const rightZ = -Math.sin(p.yaw);
      const fromRight = -(away.x * rightX + away.z * rightZ);
      p.yawRate += (fromRight > 0 ? 1 : -1) * 1.5;
      this.shake = Math.min(1.4, this.shake + 0.7);
      this.hurt = Math.max(this.hurt, 0.5);
      audio.carCrash(0, true);
      this.particles.sparks(point, StreetScene.tmpA.set(0, 0.9, 0), 30);
    }
    // Cutscenes are on autopilot: no damage while Ravi isn't driving
    if (this.phase !== 'drive') dmg = 0;
    this.damage = Math.min(100, this.damage + Math.min(35, dmg));
    this.shake = Math.min(1.2, this.shake + speed * (other === 'boss' ? 0.07 : 0.045));
  }

  /**
   * The run's over. If it killed him (`death`: now, or later, when the
   * scene says so — a wreck still rolling, a fall still falling), it's the
   * game's death: grey, the HUD gone, everything quiet but the song, the
   * try-again card fading in late. Lost him, busted, missed the exit: just
   * the card.
   */
  private fail(why: string, death: 'now' | 'later' | 'none' = 'none'): void {
    this.phase = 'failed';
    this.combat = false;
    this.ctx.input.exitPointerLock();
    this.failT = 0;
    this.failWhy = why;
    (this.failEl.querySelector('.t') as HTMLElement).textContent = why;
    this.setObjective('');
    if (death === 'none') {
      setTimeout(() => this.failEl.classList.add('show'), 900);
      this.ctx.audio.stopTrackMusic(2);
    } else if (death === 'now') this.die();
  }

  /**
   * Into another car at speed: the Civic stops dead and he doesn't — his
   * head goes into the wheel, bounces off it and drops back onto it, his
   * arms gone loose. And that's him.
   */
  private crashHead(why = 'YOU CRASHED'): void {
    if (this.phase !== 'drive') return;
    this.smash = { t: 0, hit: false };
    // Stopped dead against it
    this.player.velocity.multiplyScalar(0.08);
    this.leanK = 0;
    this.flipT = -1;
    this.ctx.audio.carCrash(0, true);
    this.shake = 1.2;
    this.fail(why, 'now');
  }

  /** Ravi's ragdoll, ready for being thrown out of the car (built now so its model is warm), in a world whose floor is the road. */
  private buildEject(): void {
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -16, 0) });
    world.allowSleep = true;
    // Slick enough that he bounces and tumbles on down the road rather than stopping where he lands
    world.defaultContactMaterial.friction = 0.32;
    world.defaultContactMaterial.restitution = 0.22;
    const road = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    road.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(road);
    this.ejectWorld = world;
    this.ejectRoad = road;
    this.raviRagdoll = new RaviRagdoll({
      scene: this.scene,
      world,
      player: this.ejectAs as unknown as FPSPlayer,
      audio: this.ctx.audio,
      gunInHand: () => null,
      blockers: () => ({ colliders: [], meshes: [] })
    });
  }

  /**
   * Into another car hard: the Civic stops, he doesn't. Out through the
   * windscreen head first, in a burst of glass, and down the road on it,
   * the death camera coming up out of his eyes to look down on where he lands.
   */
  private eject(speed: number, why = 'YOU CRASHED'): void {
    if (this.phase !== 'drive' || !this.raviRagdoll || !this.ejectRoad) {
      this.crashHead(why);
      return;
    }
    const p = this.player;
    const g = this.civicRig.group;
    g.updateMatrixWorld(true);
    const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
    // Out of his seat and through the glass: started just ahead of the windscreen, head first
    const start = new THREE.Vector3(-0.3, 0.55, -1.0).applyMatrix4(g.matrixWorld);
    this.ejectRoad.position.set(0, p.position.y, 0);
    const A = this.ejectAs;
    A.yaw = p.yaw;
    A.position.copy(start);
    A.velocity.copy(fwd).multiplyScalar(Math.max(16, Math.min(30, speed * 0.7))).setY(4.5);
    // The cars about him, solid to him: the one he hit, and anything he comes down on
    type Boxy = { position: THREE.Vector3; yaw: number; halfLength?: number; halfWidth?: number };
    const near: Boxy[] = [this.boss.car, this.cop.car, ...this.traffic.cars].filter((c) => c.position.distanceToSquared(p.position) < 90 * 90);
    for (const c of near as Boxy[]) {
      const body = new CANNON.Body({ type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(c.halfWidth ?? 0.9, 0.72, c.halfLength ?? 2.3)) });
      body.position.set(c.position.x, c.position.y + 0.72, c.position.z);
      body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), c.yaw);
      this.ejectWorld!.addBody(body);
      this.ejectCars.push({ car: c, body });
    }
    // Everyone on the brakes
    this.traffic.halt = true;
    this.traffic.enabled = false;
    this.ejectT = 0;
    this.ejectDir.copy(fwd).setY(-0.25).normalize();
    // Still behind his own eyes, all the way out and down the road
    this.raviRagdoll.firstPerson = true;
    this.raviRagdoll.begin(null);
    // (pitched over far enough to go out head first, his face still to the road ahead; turning over slowly enough to see it)
    this.raviRagdoll.fling(new THREE.Quaternion().setFromAxisAngle(right, -0.75), start.clone().setY(start.y + 0.9), A.velocity, right.clone().multiplyScalar(-3.5));
    this.ejected = true;
    if (this.driverRig) this.driverRig.root.visible = false;
    this.shot = 'eject';
    // (the glass is gone, and its holes with it)
    if (this.glassSheet) this.glassSheet.visible = false;
    const glass = new THREE.Vector3(-0.2, 1.15, -0.25).applyMatrix4(g.matrixWorld);
    this.particles.glassShards(glass, fwd.clone().setY(0.4), p.position.y);
    this.particles.glassShards(glass.clone().addScaledVector(right, 0.4), fwd.clone().setY(0.6), p.position.y);
    this.ctx.audio.glassShatter(0);
    this.ctx.audio.carCrash(0, true);
    this.leanK = 0;
    this.flipT = -1;
    this.player.velocity.multiplyScalar(0.08);
    this.fail(why, 'now');
  }

  /** He's dead: the game's death, the try-again card the one thing left on screen. */
  private die(o: { slow?: number; slowFor?: number } = {}): void {
    this.failEl.classList.add('show');
    this.ctx.death.start(this.failEl, o);
  }

  // ------------------------------------------------------------ the cop

  /**
   * Flat out past the cop on his shoulder, feet up on the dash with a
   * doughnut. The boss goes by and the radar screams; Ravi goes by; the
   * doughnut goes flying, and the cruiser comes off the shoulder after
   * them, lights and siren.
   */
  /**
   * Ravi's just gone by him: in the cruiser, the radar going off a second
   * time, the doughnut in the air; then out on the road ahead of it as it
   * comes off the shoulder after them, lights and siren. Ravi holds his
   * speed through it.
   */
  private startCop(): void {
    const L = this.level;
    this.phase = 'cop';
    this.phaseT = 0;
    this.copDone = true;
    this.cinematic(true);
    this.hintEl.classList.remove('show');
    this.copRaviSpeed = THREE.MathUtils.clamp(this.player.speed, 30, COP_RAVI_SPEED);
    // Room for him to pull out
    this.traffic.clear('highway', L.cop.s - 30, L.cop.s + 300);
    this.police.radar.show(Math.round(this.player.speed * MPH), true);
    this.radarRaviShown = true;
    this.ctx.audio.radarBeep();
    this.ctx.audio.carWhoosh(3);
    this.engine?.setGain(0.3);
  }

  private nearestLane(road: 'highway', d: number): number {
    let best = d;
    let bd = Infinity;
    for (const l of this.net.roads[road].lanes) {
      if (l.dir !== 1) continue;
      const dd = Math.abs(l.offset - d);
      if (dd < bd) {
        bd = dd;
        best = l.offset;
      }
    }
    return best;
  }

  private updateCop(dt: number): void {
    const t = this.phaseT;
    const { audio } = this.ctx;
    const L = this.level;
    void L;
    // Shots: the radar with Ravi's speed on it; in the cruiser with him as he jumps; out front as it comes off the shoulder
    if (t < 0.7) this.shot = 'radar';
    else if (t < 1.45) this.shot = 'cabin';
    else this.shot = 'launch';
    const SEES = 0.75;
    const GOES = 1.4;
    // He sees it
    if (t >= SEES && !this.doughnutFlying && t < SEES + 0.15) {
      this.copMan.pose('startled');
      const d = this.copMan.doughnut;
      this.scene.attach(d);
      const f = Math.sin(this.police.group.rotation.y);
      const g = Math.cos(this.police.group.rotation.y);
      this.doughnutVel.set(-f * 1.2 + (Math.random() - 0.5), 3.2, -g * 1.2);
      this.doughnutFlying = true;
    }
    if (this.doughnutFlying) {
      const d = this.copMan.doughnut;
      this.doughnutVel.y -= 9.8 * dt;
      d.position.addScaledVector(this.doughnutVel, dt);
      d.rotation.x += dt * 9;
      d.rotation.z += dt * 5;
      if (t > SEES + 1.9) {
        d.visible = false;
        this.doughnutFlying = false;
      }
    }
    // After them
    if (t >= GOES && this.cop.mode === 'parked') {
      this.copMan.pose('driving');
      this.cop.mode = 'launch';
      this.copChasing = true;
      this.siren ??= audio.sirenLoop();
      audio.tyreSqueal(1.6, 8);
      this.police.radar.show(null, false);
    }
    if (t > GOES + 2.3) {
      // (the stretch cleared for him to pull out: its traffic back, up the road)
      this.refillAhead(140);
      this.phase = 'drive';
      this.phaseT = 0;
      this.shot = 'chase';
      this.cinematic(false);
      this.engine?.setGain(1);
      this.setObjective('THE COPS ARE ON YOU — STAY ON THE BOSS');
    }
  }

  // ------------------------------------------------------------ the airport

  /**
   * The airport in the gate's own frame: `a` metres on past the gate (the
   * airport road's end), `b` to the right of its line. The builder lays the
   * airfield out in the same frame: the apron to a 240, the taxiway out at
   * b 60 to the runway, whose centreline is at a 430.5, running along b.
   */
  private apt(a: number, b: number, out = new THREE.Vector3()): THREE.Vector3 {
    const ap = this.net.roads.airport;
    const end = ap.samples[ap.samples.length - 1];
    const l = Math.hypot(end.tangent.x, end.tangent.z) || 1;
    const fx = end.tangent.x / l;
    const fz = end.tangent.z / l;
    return out.set(end.pos.x + fx * a - fz * b, 0, end.pos.z + fz * a + fx * b);
  }

  /** The jet on the runway, lined up down it (toward −b) with the door open, waiting for him. */
  private placeJet(): void {
    const ap = this.net.roads.airport;
    const end = ap.samples[ap.samples.length - 1];
    const l = Math.hypot(end.tangent.x, end.tangent.z) || 1;
    const fx = end.tangent.x / l;
    const fz = end.tangent.z / l;
    // Heading −R: R = (−fz, fx), so −R = (fz, −fx)
    const yaw = Math.atan2(-fz, fx);
    this.jetStart.copy(this.apt(430.5, 30));
    this.jetYaw = yaw;
    const g = this.jet.group;
    g.position.copy(this.jetStart);
    g.rotation.order = 'YXZ';
    g.rotation.set(0, yaw, 0);
    g.updateMatrixWorld(true);
    this.jet.setDoor(1);
    this.jet.setEngines(0.2);
  }

  private readonly jetStart = new THREE.Vector3();
  private jetYaw = 0;
  /** The jet's take-off run: metres rolled, speed, how far the nose is up, how high. */
  private jetS = 0;
  private jetV = 0;
  private jetPitch = 0;
  private jetUp = 0;
  private jetRollAt = -1;
  private jetSound: { setThrust(k: number): void; setDistance(m: number): void; stop(): void } | null = null;
  /** The boss's men: [the one who walks him to the jet, the two who stay with the car]. */
  private guards: Enemy[] = [];
  private readonly escortPts: THREE.Vector3[] = [];
  private escortLen = 0;
  private escortS = 0;
  private escortGone = false;
  private bossGone = false;
  private readonly coverAt: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly coverFrom: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()];
  private fireCd = [0.4, 0.9];
  private burstLeft = [0, 0];
  private povAt = -1;
  /** How many have come through the windscreen. */
  private cracks = 0;
  /** Where Ravi's eyes go in the closing shot, smoothed. */
  private readonly povLook = new THREE.Vector3();

  /** The airside security fence and gate across the taxiway, and the security team on it. */
  private officers: Enemy[] = [];
  private buildAirside(): void {
    const ap = this.net.roads.airport;
    const end = ap.samples[ap.samples.length - 1];
    const f = new THREE.Vector3(end.tangent.x, 0, end.tangent.z).normalize();
    const side = buildAirside({ origin: end.pos.clone().setY(0), f, r: new THREE.Vector3(-f.z, 0, f.x) });
    this.scene.add(side.group);
    for (let i = 0; i < 4; i++) {
      const e = new Enemy(this.apt(394.5 + (i % 2) * 0.8, 49 + i * 6.2), 0, 20 + i, { name: 'AIRPORT SECURITY', security: true });
      e.faceToward(this.apt(300, 60), 1, 100);
      armWithAK(e);
      e.setAiming(true);
      this.scene.add(e.root);
      this.officers.push(e);
    }
  }

  /** The men in the boss's car: built now (hidden) so the warm-up compiles them. */
  private buildGuards(): void {
    for (let i = 0; i < 3; i++) {
      const e = new Enemy(new THREE.Vector3(0, -60, 0), 0, 11 + i, { name: 'POLICE FORCE AGENT' });
      armWithAK(e);
      e.root.visible = false;
      this.scene.add(e.root);
      this.guards.push(e);
    }
  }

  /**
   * He's off the exit and onto the airport road: from here it's scripted.
   * Through the gate (the arm goes flying), across the apron and down the
   * taxiway to the jet waiting on the runway; out of the car, he and one of
   * his men up the airstair, the door up and the jet away down the runway —
   * and his other two men stay with the car and open up on the Civic.
   */
  private startAirport(): void {
    if (this.heli) {
      this.heli.hide();
      this.heli = null;
      this.heliSound?.stop();
      this.heliSound = null;
      this.heliBar.classList.remove('on');
    }
    this.combat = false;
    this.ctx.input.exitPointerLock();
    this.missiles.clear();
    this.phase = 'airport';
    this.phaseT = 0;
    this.shot = 'gate';
    this.cinematic(true);
    this.traffic.enabled = false;
    this.ctx.audio.stopTrackMusic(4);
    this.setObjective('');
    const ap = this.net.roads.airport;
    const A = (a: number, b: number): THREE.Vector3 => this.apt(a, b);
    const pathOn = (from: THREE.Vector3, s0: number, tail: THREE.Vector3[]): THREE.Vector3[] => {
      const pts = [from.clone().setY(0)];
      for (let s = s0 + 10; s < ap.length; s += 10) pts.push(this.net.sample('airport', s).pos.clone().setY(0));
      for (const q of tail) pts.push(q.clone().setY(0));
      return pts;
    };
    // Through the gate, across the apron, down the taxiway, and round onto
    // the runway beside the jet's stair (his car ends up parallel to it)
    // Out past the left wingtip (the span is 19 m), level with the stair
    const stop = this.jetLocal(-11, 0, -6.5);
    const across = [A(30, 0), A(110, 28), A(200, 55), A(240, 60), A(398, 60), A(414, 55)];
    const bTurn = this.jetLocal(-11.5, 0, 10);
    this.bossPath = pathOn(this.boss.car.position, this.boss.car.at.s, [...across, bTurn, stop]);
    this.bossPathLen = pathLength(this.bossPath);
    this.bossPathS = 0;
    this.bossV = Math.max(26, this.boss.car.speed);
    const ravi = this.player;
    // Ravi has to be behind him for this: if he's alongside or past (the
    // boss boxed in somewhere), the cut to the gate puts him back on his tail
    if (this.net.routeS(ravi.at) > this.net.routeS(this.boss.car.at) - 25) {
      const back = this.net.advance(this.boss.car.at, -35, true, StreetScene.tmpPos);
      back.d = 0;
      ravi.place(back, Math.max(20, this.boss.car.speed));
    }
    const rs = ravi.at.road === 'airport' ? ravi.at.s : 0;
    const head = ravi.at.road === 'exit' ? [ravi.position.clone(), this.net.sample('airport', 0).pos.clone()] : [ravi.position.clone()];
    // The Civic pulls up at the end of the taxiway, skidding round to face them
    // ...and pulls up at the airside gate, the security team in front of it
    const civicTail = [A(30, 0), A(110, 28), A(200, 55), A(240, 60), A(368, 60), A(384, 60)];
    this.civicPath = [...head.map((v) => v.setY(0)), ...pathOn(this.net.sample('airport', rs).pos, rs, civicTail).slice(1)];
    this.civicPathLen = pathLength(this.civicPath);
    this.civicPathS = 0;
    this.civicV = Math.max(16, ravi.speed);
    const face = StreetScene.tmpA.copy(stop).sub(A(384, 60));
    this.civicEndYaw = Math.atan2(-face.x, -face.z);
    // The cop isn't in this: he carried on down the highway when Ravi came off it
    this.police.group.visible = false;
    this.copChasing = false;
    this.siren?.stop();
    this.siren = null;
    this.jetSound = this.ctx.audio.jetEngine();
  }

  private civicEndYaw = 0;

  /** A point in the jet's frame (nose −Z, its left −X), in the world, on the ground. */
  private jetLocal(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const c = Math.cos(this.jetYaw);
    const sn = Math.sin(this.jetYaw);
    return out.set(this.jetStart.x + c * x + sn * z, y, this.jetStart.z - sn * x + c * z);
  }

  private updateAirport(dt: number): void {
    const t = this.phaseT;
    const { audio } = this.ctx;
    const L = this.level;
    // ---- His car: hard all the way, then on the brakes beside the jet
    const bossLeft = this.bossPathLen - this.bossPathS;
    if (this.bossStoppedAt < 0) {
      const vStop = Math.sqrt(2 * 9 * Math.max(0, bossLeft));
      this.bossV = Math.min(Math.min(34, this.bossV + 6 * dt), vStop);
      this.bossPathS = Math.min(this.bossPathLen, this.bossPathS + this.bossV * dt);
      if (bossLeft < 0.15) {
        this.bossStoppedAt = t;
        audio.tyreSqueal(0.6, this.camera.position.distanceTo(this.bossRig.group.position));
      }
    }
    this.carOnPath(this.bossRig, this.bossPath, this.bossPathS, this.bossStoppedAt < 0 ? this.bossV : 0, dt, bossLeft < 25 && this.bossStoppedAt < 0);

    // ---- The gate
    if (!this.gateHit && this.bossRig.group.position.distanceTo(L.airport.gate.pos) < 5) {
      this.gateHit = true;
      audio.carCrash(this.camera.position.distanceTo(L.airport.gate.pos), true);
      this.particles.sparks(L.airport.gate.pos.clone().setY(1), StreetScene.tmpA.set(0, 1, 0), 30);
    }
    if (this.gateHit) {
      const arm = L.airport.gateArm;
      arm.rotation.z = Math.min(1.45, arm.rotation.z + dt * 9);
    }
    // The cut from the gate to the jet: the car's most of the way there
    if (this.shot === 'gate' && this.gateHit && this.bossRig.group.position.distanceTo(L.airport.gate.pos) > 14) {
      this.shot = 'jetside';
      this.jetsideAt = t;
      this.bossPathS = Math.max(this.bossPathS, this.bossPathLen - 70);
      this.bossV = 26;
      // Ravi a good way behind: he gets there as the door shuts
      this.civicPathS = Math.max(this.civicPathS, this.civicPathLen - 230);
      this.civicV = 27;
      this.copPathS = this.civicPathS - 30;
    }

    // ---- The Civic (the cop's long gone: on down the highway)
    const civicLeft = this.civicPathLen - this.civicPathS;
    if (this.civicStoppedAt < 0) {
      const vStop = Math.sqrt(2 * 8 * Math.max(0, civicLeft));
      this.civicV = Math.min(Math.max(this.civicV, 20), vStop);
      this.civicPathS = Math.min(this.civicPathLen, this.civicPathS + this.civicV * dt);
      if (civicLeft < 0.15) {
        this.civicStoppedAt = t;
        audio.tyreSqueal(0.9, 2);
      }
    }
    this.carOnPath(this.civicRig, this.civicPath, this.civicPathS, this.civicStoppedAt < 0 ? this.civicV : 0, dt, civicLeft < 22 && this.civicStoppedAt < 0, 0, this.civicEndYaw, 14);

    // ---- Out of the car and up the stair
    if (this.bossStoppedAt >= 0 && this.bossOnFoot < 0 && t - this.bossStoppedAt > 0.45) this.leaveCar();
    if (this.bossOnFoot >= 0) this.runForIt(dt);

    // ---- The door, then away down the runway
    if (this.endT >= 0) {
      const e = t - this.endT;
      this.jet.setDoor(1 - smooth(e / 1.4));
      // Away once the door's up — and Ravi's there to see it go
      if (this.jetRollAt < 0 && e > 1.6 && this.shot === 'pov' && t - this.povAt > 1.5) this.jetRollAt = t;
    }
    const thrust = this.jetRollAt >= 0 ? 1 : this.bossOnFoot >= 0 ? 0.45 : 0.25;
    this.jet.setEngines(thrust);
    this.jetSound?.setThrust(thrust);
    this.jetSound?.setDistance(this.camera.position.distanceTo(this.jet.group.position));
    if (this.jetRollAt >= 0) this.takeOff(dt);

    // ---- Shots: the gate; by the jet as he gets there and goes up the
    // stair; then Ravi's own eyes as he pulls up under fire and the jet goes
    if (this.shot === 'jetside' && this.endT >= 0 && t - this.endT > 0.6) {
      this.shot = 'pov';
      this.povAt = t;
      if (this.civicPathLen - this.civicPathS > 45) this.civicPathS = this.civicPathLen - 45;
      this.civicV = Math.min(this.civicV, 22);
    }
    this.updateGuards(dt);
    for (const o of this.officers) {
      o.faceToward(this.civicRig.group.position, dt, 4);
      o.update(dt);
    }

    // ---- The end: the jet's up and away; to black under the gunfire, the card, and on
    if (this.jetRollAt >= 0 && !this.completed) {
      const e = t - this.jetRollAt;
      // To black as it starts its run: the jet down the runway and away is Level 11's
      if (e > 3.2 && this.phase === 'airport') {
        this.phase = 'done';
        this.fadeEl.style.opacity = '1';
      }
      if (e > 4.6) {
        this.completed = true;
        this.ctx.bus.emit(Events.StreetComplete);
      }
    }
  }

  /** The take-off run: power up, down the runway, rotate, unstick, and climb away. */
  private takeOff(dt: number): void {
    this.jetV += (this.jetV < 30 ? 9.5 : 8) * dt;
    this.jetS += this.jetV * dt;
    // Rotate at 46 m/s, unstick at 54
    const pitchT = this.jetV > 46 ? 0.17 : 0;
    this.jetPitch += (pitchT - this.jetPitch) * Math.min(1, dt * 1.4);
    if (this.jetV > 54) this.jetUp += (this.jetV - 54) * 0.35 * dt + this.jetPitch * this.jetV * 0.25 * dt;
    const g = this.jet.group;
    const H = StreetScene.tmpA.set(-Math.sin(this.jetYaw), 0, -Math.cos(this.jetYaw));
    g.position.copy(this.jetStart).addScaledVector(H, this.jetS);
    // Nose up about the main gear (a few metres behind the middle): lift the middle as it rotates
    g.position.y = this.jetUp + Math.sin(this.jetPitch) * 3;
    g.rotation.x = this.jetPitch;
  }

  /** A rig driven along a ground path at distance `s`, nose along it, wheels turning, a little squat under braking. */
  private carOnPath(
    rig: CarRig,
    path: THREE.Vector3[],
    s: number,
    v: number,
    dt: number,
    braking: boolean,
    back = 0,
    /** Turned round to this heading over the last `endSpan` metres: a skid to a stop. */
    endYaw?: number,
    endSpan = 0
  ): void {
    const dir = StreetScene.tmpB;
    const len = pathLength(path);
    alongPath(path, Math.max(0, s - back), rig.group.position, dir);
    let yaw = Math.atan2(-dir.x, -dir.z);
    if (endYaw !== undefined && endSpan > 0) {
      const k = smooth(1 - (len - s) / endSpan);
      yaw += wrapAngle(endYaw - yaw) * k;
    }
    const cur = rig.group.rotation.y;
    rig.group.rotation.y = cur + wrapAngle(yaw - cur) * Math.min(1, dt * 8);
    rig.group.rotation.x = 0;
    rig.group.rotation.z = 0;
    const spin = (v * dt) / 0.32;
    for (const w of [rig.wheels.fl, rig.wheels.fr, rig.wheels.rl, rig.wheels.rr]) w.rotation.x -= spin;
    rig.body.rotation.x = THREE.MathUtils.lerp(rig.body.rotation.x, braking ? -0.05 : 0, Math.min(1, dt * 6));
    rig.body.rotation.z = 0;
    rig.brakelights.emissiveIntensity = braking ? 2.2 : 0.2;
    if (braking && v > 6) {
      const back2 = StreetScene.tmpC.copy(rig.group.position).addScaledVector(dir, -1.4).setY(0.3);
      this.particles.tyreSmoke(back2, StreetScene.tmpA.copy(dir).negate(), 0.8);
    }
  }

  /** A point beside his car, car-local (its left −X, nose −Z), in the world on the ground. */
  private carLocal(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const g = this.bossRig.group;
    const c = Math.cos(g.rotation.y);
    const sn = Math.sin(g.rotation.y);
    return out.set(g.position.x + c * x + sn * z, 0, g.position.z - sn * x + c * z);
  }

  /**
   * Out they get: the boss from the back on the jet's side, one of his men
   * out of the front with him; the driver and the other one out of the far
   * side, to the car's corners, rifles up at the Civic coming down the taxiway.
   */
  private leaveCar(): void {
    const { audio } = this.ctx;
    this.bossOnFoot = this.phaseT;
    audio.carDoor(true, this.camera.position.distanceTo(this.bossRig.group.position));
    const jet = this.jet.group;
    jet.updateMatrixWorld(true);
    const foot = this.jet.stairFoot.clone().applyMatrix4(jet.matrixWorld).setY(0);
    const top = this.jet.doorTop.clone().applyMatrix4(jet.matrixWorld);
    const bossOut = this.carLocal(1.3, 0.75);
    this.runPts.length = 0;
    this.runPts.push(bossOut, foot, top);
    this.runLen = pathLength(this.runPts);
    this.bossMan.position.copy(bossOut);
    this.bossMan.root.visible = true;
    // His man, a step behind him all the way
    const esc = this.guards[0];
    const escOut = this.carLocal(1.3, -0.55);
    this.escortPts.length = 0;
    this.escortPts.push(escOut, foot.clone(), top.clone());
    this.escortLen = pathLength(this.escortPts);
    esc.position.copy(escOut);
    esc.root.visible = true;
    esc.setAiming(false);
    // And the two who stay
    for (let i = 0; i < 2; i++) {
      const g = this.guards[1 + i];
      // Round to the back of the car, facing up the runway at the Civic
      this.coverFrom[i].copy(this.carLocal(-1.3, i === 0 ? -0.55 : 0.75));
      this.coverAt[i].copy(this.carLocal(i === 0 ? -1.5 : 1.1, i === 0 ? 3.3 : 3.6));
      g.position.copy(this.coverFrom[i]);
      g.root.visible = true;
    }
    this.bossRig.setDoor(1);
  }

  private runS = 0;

  private runForIt(dt: number): void {
    const t = this.phaseT - this.bossOnFoot;
    if (t > 0.7) this.bossRig.setDoor(Math.max(0, 1 - (t - 0.7) * 3));
    const climbLen = this.runPts[1].distanceTo(this.runPts[2]);
    // The boss
    if (!this.bossGone && t > 0.25) {
      const b = this.bossMan;
      const climbing = this.runS > this.runLen - climbLen;
      this.runS = Math.min(this.runLen, this.runS + (climbing ? 2.6 : 5.2) * dt);
      const dir = StreetScene.tmpB;
      alongPath(this.runPts, this.runS, b.position, dir);
      b.faceToward(StreetScene.tmpC.copy(b.position).add(dir.setY(0)), dt, 14);
      b.cadence = climbing ? 1.2 : 1.55;
      b.setWalk(this.runS < this.runLen ? (climbing ? 0.8 : 1.35) : 0);
      if (this.runS >= this.runLen) {
        b.root.visible = false;
        this.bossGone = true;
      }
    }
    // His man, half a second behind
    if (!this.escortGone && t > 0.75) {
      const e = this.guards[0];
      const climbing = this.escortS > this.escortLen - climbLen;
      this.escortS = Math.min(this.escortLen, this.escortS + (climbing ? 2.6 : 5.0) * dt);
      const dir = StreetScene.tmpB;
      alongPath(this.escortPts, this.escortS, e.position, dir);
      e.faceToward(StreetScene.tmpC.copy(e.position).add(dir.setY(0)), dt, 14);
      e.cadence = climbing ? 1.2 : 1.5;
      e.setWalk(this.escortS < this.escortLen ? (climbing ? 0.8 : 1.3) : 0);
      if (this.escortS >= this.escortLen) {
        e.root.visible = false;
        this.escortGone = true;
      }
    }
    // Both in: the door comes up
    if (this.bossGone && this.escortGone && this.endT < 0) this.endT = this.phaseT;
  }

  /**
   * The two by the car: out to its corners, rifles on the Civic, and once
   * Ravi's in their sights, bursts into it — through the windscreen in his
   * own eyes, cracks spidering across the glass where they hit.
   */
  private updateGuards(dt: number): void {
    if (this.bossOnFoot < 0) return;
    const t = this.phaseT - this.bossOnFoot;
    const civic = this.civicRig.group.position;
    const aimAt = StreetScene.tmpC.copy(civic).setY(1.1);
    for (let i = 0; i < 2; i++) {
      const g = this.guards[1 + i];
      const k = clamp01((t - 0.4 - i * 0.2) / 0.9);
      g.position.lerpVectors(this.coverFrom[i], this.coverAt[i], smooth(k));
      g.setWalk(k > 0 && k < 1 ? 1 : 0);
      g.faceToward(k < 1 ? StreetScene.tmpA.copy(this.coverAt[i]).add(this.coverAt[i]).sub(this.coverFrom[i]) : aimAt, dt, 8);
      if (k >= 1) g.setAiming(true);
      g.update(dt);
      // Firing once the Civic is close and they're set
      if (k < 1 || civic.distanceTo(g.position) > 110 || this.shot !== 'pov') continue;
      this.fireCd[i] -= dt;
      if (this.fireCd[i] > 0) continue;
      if (this.burstLeft[i] <= 0) this.burstLeft[i] = 3 + Math.floor(Math.random() * 4);
      this.burstLeft[i]--;
      this.fireCd[i] = this.burstLeft[i] > 0 ? 0.11 : 0.45 + Math.random() * 0.6;
      this.guardShot(g);
    }
    this.guards[0].update(dt);
  }

  private guardShot(g: Enemy): void {
    const { audio } = this.ctx;
    const muzzle = g.muzzleWorld(new THREE.Vector3());
    g.flashMuzzle();
    audio.enemyGunshot(this.camera.position.distanceTo(muzzle));
    this.particles.muzzleFlash(muzzle, StreetScene.tmpA.copy(this.camera.position).sub(muzzle).normalize());
    // Where it hits, as Ravi sees it: the glass in front of him, or the bonnet
    // Most go past or into the bodywork; now and then one comes through the glass
    const glass = this.cracks < 7 && (this.cracks === 0 || Math.random() < 0.13);
    const sx = glass ? 0.32 + Math.random() * 0.5 : 0.22 + Math.random() * 0.56;
    const sy = glass ? 0.3 + Math.random() * 0.24 : 0.72 + Math.random() * 0.16;
    const ndc = StreetScene.tmpB.set(sx * 2 - 1, -(sy * 2 - 1), 0.5).unproject(this.camera);
    const ray = ndc.sub(this.camera.position).normalize();
    const hit = StreetScene.tmpC.copy(this.camera.position).addScaledVector(ray, glass ? 0.9 : 1.7);
    this.particles.tracer(muzzle, hit, 0xffe0b0);
    if (glass) {
      this.cracks++;
      this.crack(sx, sy);
      audio.ricochet(1);
    } else {
      this.particles.sparks(hit, StreetScene.tmpA.set(0, 0.5, 0), 5);
      audio.ricochet(2);
    }
    this.shake = Math.min(1, this.shake + 0.12);
  }

  /**
   * A bullet through the windscreen: a hole and the cracks running out from
   * it, on the glass itself — where his line of sight through screen point
   * (sx, sy) meets it, or (looking out of a side window, say) somewhere on it.
   * It stays there: look away and it's on the glass behind you, not on your eyes.
   */
  private crack(sx: number, sy: number): void {
    const c = this.glassCanvas;
    const sheet = this.glassSheet;
    if (!c || !sheet || !this.glassTex) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    let u = 0.16 + Math.random() * 0.68;
    let v = 0.22 + Math.random() * 0.56;
    if (this.shot === 'chase' || this.shot === 'pov') {
      this.civicRig.group.updateMatrixWorld(true);
      this.camera.updateMatrixWorld();
      this.glassRay.setFromCamera(this.glassNdc.set(sx * 2 - 1, -(sy * 2 - 1)), this.camera);
      const hit = this.glassRay.intersectObject(sheet, false)[0];
      if (hit?.uv && hit.uv.x > 0.08 && hit.uv.x < 0.92 && hit.uv.y > 0.1 && hit.uv.y < 0.9) {
        u = hit.uv.x;
        v = hit.uv.y;
      }
    }
    this.glassTex.needsUpdate = true;
    const x = u * c.width;
    const y = (1 - v) * c.height;
    const r = c.height * (0.07 + Math.random() * 0.07);
    // Only on the glass: the windscreen's outline (narrower at the top, under the header)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0.01 * c.width, c.height);
    ctx.lineTo(0.99 * c.width, c.height);
    ctx.lineTo(0.94 * c.width, 0.07 * c.height);
    ctx.lineTo(0.06 * c.width, 0.07 * c.height);
    ctx.closePath();
    ctx.clip();
    ctx.strokeStyle = 'rgba(235,240,245,0.8)';
    ctx.lineWidth = Math.max(1.5, c.height / 320);
    const n = 7 + Math.floor(Math.random() * 5);
    for (let i = 0; i < n; i++) {
      let a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      let px = x;
      let py = y;
      ctx.beginPath();
      ctx.moveTo(px, py);
      const len = r * (0.6 + Math.random() * 0.9);
      for (let d = 0; d < len; d += r * 0.18) {
        a += (Math.random() - 0.5) * 0.5;
        px += Math.cos(a) * r * 0.18;
        py += Math.sin(a) * r * 0.18;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // A ring or two round the hole
    for (const k of [0.3, 0.55]) {
      ctx.beginPath();
      ctx.arc(x, y, r * k * (0.8 + Math.random() * 0.4), Math.random() * 6, Math.random() * 6 + 3.5);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(20,22,24,0.9)';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(2, c.height / 120), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,244,248,0.35)';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(4, c.height / 60), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }


  // ------------------------------------------------------------ the fights

  /** His hands on the tube, up on his shoulder; and how far down it's held in his lap, in his seat. */
  private static readonly GRIP_L = new THREE.Vector3(-0.2, 0.95, -0.24);
  private static readonly GRIP_R = new THREE.Vector3(-0.06, 1.0, -0.5);
  private static readonly TUBE = new THREE.Vector3(-0.17, 0.27, 0.05);
  private static readonly LAP = new THREE.Vector3(0.05, -0.42, -0.16);

  /** The man in the boss's passenger seat, and his launcher: built hidden, shown leaning out of the window. */
  private buildPassenger(): void {
    const e = new Enemy(new THREE.Vector3(), Math.PI, 13 + (PASSENGERS - 1 - this.spareMen) * 7, { name: 'POLICE FORCE AGENT' });
    e.root.rotation.order = 'YXZ';
    // Knelt up on the seat facing the back of the car
    e.setKneeling(true);
    // He's the launcher's man: no rifle in his hand (it showed the moment his hands went up)
    e.hideWeapon();
    const L = rocketLauncher();
    L.scale.setScalar(0.9);
    // On his left shoulder — the outside one, as he faces back — its muzzle the way he faces
    L.position.copy(StreetScene.TUBE);
    e.chest.add(L);
    this.launcher = L;
    this.bossRig.body.add(e.root);
    e.root.visible = false;
    // Hands on its grips (the kneel takes 0.38 off his shoulders)
    e.pose = {
      handL: StreetScene.GRIP_L.clone(),
      handR: StreetScene.GRIP_R.clone(),
      elbow: new THREE.Vector3(0.8, -0.3, 0.4),
      lean: 0.05
    };
    e.poseCurl = 1;
    this.passenger = e;
  }

  /**
   * The boss's car's passenger window: its two top corners slid down onto
   * the sill to roll it down. It's one piece of the car's glass with the
   * rest, so the corners are found by where they are (the front right
   * window, above the sill), once.
   */
  private findBossWindow(): void {
    let glass: THREE.Mesh | null = null;
    let most = 0;
    this.bossRig.body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.surface !== 'glass') return;
      const n = m.geometry.attributes.position.count;
      if (n > most) {
        most = n;
        glass = m;
      }
    });
    if (!glass) return;
    const g = glass as THREE.Mesh;
    // Its own copy: the corners move
    g.geometry = g.geometry.clone();
    const attr = g.geometry.attributes.position as THREE.BufferAttribute;
    const win: number[] = [];
    for (let i = 0; i < attr.count; i++) if (attr.getX(i) > 0.6 && attr.getZ(i) > -0.62 && attr.getZ(i) < 0.36) win.push(i);
    if (!win.length) return;
    const sillY = Math.min(...win.map((i) => attr.getY(i)));
    const sillX = Math.max(...win.map((i) => attr.getX(i)));
    const tops = win.filter((i) => attr.getY(i) > sillY + 0.15).map((i) => ({ i, x: attr.getX(i), y: attr.getY(i) }));
    this.bossWindow = { attr, tops, sillX, sillY };
  }

  /** Roll it down (1) or up (0). */
  private setBossWindow(k: number): void {
    const w = this.bossWindow;
    if (!w) return;
    for (const t of w.tops) w.attr.setXY(t.i, THREE.MathUtils.lerp(t.x, w.sillX, k), THREE.MathUtils.lerp(t.y, w.sillY, k));
    w.attr.needsUpdate = true;
  }

  /**
   * The boss's man: now and then, between his missiles, he winds his window
   * down, leans out, gives Ravi the finger with both hands for four seconds,
   * and winds it back up. The window's down whenever he's out of it, the
   * launcher too. Dead, he hangs out of it.
   */
  private updateBossMan(dt: number, gap: number, missileSoon: boolean): void {
    // The changeover: the next man over from the back seat behind the dead one, the body kicked out
    // of the window, him into the seat — and the tube, the window, the finger, all his now
    if (this.swapT >= 0) {
      const t0 = this.swapT;
      this.swapT += dt;
      const t = this.swapT;
      if (t0 < SWAP.arrive && t >= SWAP.arrive && this.spareMen > 0) {
        this.spareMen--;
        this.buildPassenger();
        this.manDead = false;
        this.launcherPose = null;
        this.manFlipT = -1;
        this.volleyCd = 7;
        this.volleyLeft = 0;
        this.lean = 0;
      }
      if (t0 < SWAP.one && t >= SWAP.one && this.hanging) {
        this.hanging.jolt(0.1);
        this.ctx.audio.bodyThud(this.camera.position.distanceTo(this.boss.car.position));
      }
      if (t0 < SWAP.push && t >= SWAP.push && this.hanging) {
        this.kickOut(this.hanging);
        this.hanging = null;
      }
      if (t >= SWAP.end) {
        this.swapT = -1;
        // Straight back at the window to give Ravi the finger: there's no missing him
        this.manFlipT = 0;
        this.manFlipCd = 12 + Math.random() * 10;
      }
    }
    if (!this.manDead) {
      if (this.manFlipT < 0) {
        // Ravi right on his bumper winds him up a lot faster
        const close = gap > 6 && gap < MAN_FLIP_CLOSE;
        this.manFlipCd -= dt * (close ? 4 : 1);
        const quiet = this.phase === 'drive' && this.swapT < 0 && !this.heliUp && this.volleyLeft === 0 && this.lean < 0.05 && this.volleyCd > 3 && gap > 6 && gap < 140;
        if (this.manFlipCd <= 0 && quiet) {
          this.manFlipT = 0;
          this.manFlipCd = 12 + Math.random() * 10;
          this.volleyCd = Math.max(this.volleyCd, MAN_FLIP.end + 0.8);
        }
      } else {
        this.manFlipT += dt;
        if (this.manFlipT > MAN_FLIP.end) this.manFlipT = -1;
      }
    }
    const f = this.manFlipT;
    const winWant = this.manDead || this.hanging !== null || this.swapT >= 0 || this.lean > 0.02 || missileSoon || (f >= 0 && f < MAN_FLIP.winUp) ? 1 : 0;
    this.winK = THREE.MathUtils.clamp(this.winK + (winWant ? 1 : -1) * (dt / MAN_FLIP.down), 0, 1);
    this.setBossWindow(smooth(this.winK));
    if (this.manDead) {
      this.manLean = 0.5;
      this.manArms = 0;
      return;
    }
    if (f < 0) {
      this.manLean = 0;
      this.manArms = 0;
      return;
    }
    const c01 = (x: number): number => Math.min(1, Math.max(0, x));
    // Out with a little overshoot, as if he's pulled himself up on the sill to get a good look; back in easy
    const backOut = (x: number): number => {
      const c = 1.5;
      return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
    };
    const outU = c01((f - MAN_FLIP.outA) / (MAN_FLIP.outB - MAN_FLIP.outA));
    const inU = c01((f - MAN_FLIP.inA) / (MAN_FLIP.inB - MAN_FLIP.inA));
    this.manLean = 0.42 * (f < MAN_FLIP.inA ? backOut(outU) : 1 - smooth(inU));
    const upU = c01((f - MAN_FLIP.armsA) / (MAN_FLIP.armsB - MAN_FLIP.armsA));
    const downU = c01((f - MAN_FLIP.hold) / (MAN_FLIP.armsDown - MAN_FLIP.hold));
    this.manArms = smooth(upU) * (1 - smooth(downU));
  }

  /** Ravi's round finds the boss's man at his open window: dead, the boss thrown off line and then across in front of Ravi. */
  private killBossMan(at: THREE.Vector3, dir: THREE.Vector3): void {
    const { audio } = this.ctx;
    const man = this.passenger;
    this.manDead = true;
    this.manFlipT = -1;
    this.volleyLeft = 0;
    this.volleyCd = Infinity;
    this.particles.bloodSpray(at, dir, true, at.y - 1.5);
    man.setMiddleFingers(false, false);
    man.setHeadLook(null);
    this.launcher.visible = false;
    // Limp, over the sill and hanging out of the window; the next of them, if there's one left, gets rid of him
    this.hanging = new WindowSlump(this.bossRig, man, at, dir);
    if (this.spareMen > 0) this.swapT = 0;
    this.hitMark = 1;
    audio.killConfirm();
    audio.tyreSqueal(1.1, this.camera.position.distanceTo(this.boss.car.position));
    this.boss.swerve(Math.random() < 0.5 ? -1 : 1);
    this.setObjective(this.spareMen > 0 ? "HIS MAN'S DOWN — ANOTHER'S CLIMBING INTO THE SEAT" : "THAT'S THE LAST OF HIS MEN — NO MORE MISSILES");
  }

  /** Where along the highway the last one kicked out has got to. */
  private barrierS = 0;

  /** Booted out of the window, dead: over the sill and down the road behind the car at its speed. */
  private kickOut(slump: WindowSlump): void {
    const car = this.boss.car;
    const at = this.bossRig.body.localToWorld(slump.seat(StreetScene.tmpA).setY(StreetScene.tmpA.y - this.bossRig.body.position.y)).clone();
    this.barrierS = car.at.road === 'highway' ? car.at.s : 0;
    const out = slump.kickOut(this.scene, car.velocity, car.position.y, (p, wall) => {
      // The deck's outer barrier: a wall, square to the road where he is
      const road = this.net.roads.highway;
      let s = this.barrierS;
      let f = this.net.sample('highway', s);
      for (let i = 0; i < 2; i++) {
        s = THREE.MathUtils.clamp(s + (p.x - f.pos.x) * f.tangent.x + (p.z - f.pos.z) * f.tangent.z, 0, road.length);
        f = this.net.sample('highway', s);
      }
      this.barrierS = s;
      const x = car.at.road === 'highway' ? STREET.deck.edge + 0.12 : 60;
      wall.position.set(f.pos.x + f.right.x * x, 0, f.pos.z + f.right.z * x);
      wall.quaternion.setFromVectors(new CANNON.Vec3(0, 0, 1), new CANNON.Vec3(-f.right.x, 0, -f.right.z));
    });
    this.corpses.push({ e: slump.man, step: out.step, t: 0 });
    const d = this.camera.position.distanceTo(at);
    if (d < 60) this.ctx.audio.kickImpact();
    this.ctx.audio.bodyThud(d);
  }

  /** One of the boss's men on the passenger seat: knelt facing back at Ravi, out of the window by `k`. */
  private seatMan(e: Enemy, k: number, dt: number): void {
    const seat = this.bossRig.seat.hip;
    const axle = this.bossRig.body.position.y;
    e.yaw = Math.PI;
    e.update(dt);
    e.position.set(-seat.x + 0.28 * k, seat.y + 0.28 * k - axle, seat.z - 0.3);
    e.root.rotation.set(0, Math.PI, 0.12 + 0.68 * k, 'YXZ');
    // Right in, he's down under the roof, bent over the back of the seat; up off it as he goes out
    const down = 1 - smooth(clamp01(k / 0.34));
    if (down > 0) {
      const E = this.seatDown();
      e.root.quaternion.slerp(E.turn, down);
      e.position.lerp(StreetScene.tmpA.set(0, -Enemy.KNELT_HIPS, 0).applyQuaternion(E.turn).add(E.hips), down);
    }
  }

  /** Him in his seat with the window up: knelt low on it, bent forward so as to be under the roof. */
  private seatDown(): { hips: THREE.Vector3; turn: THREE.Quaternion } {
    const E = this.seatEnd;
    const seat = this.bossRig.seat.hip;
    E.turn.setFromEuler(new THREE.Euler(-0.66, -Math.PI, 0.1, 'YXZ'));
    E.hips.set(-seat.x - 0.04, 0.76 - this.bossRig.body.position.y, seat.z - 0.36);
    return E;
  }

  /** Where the passenger leans out of the window: in (0) or right out (1), placed on the car. */
  private placePassenger(dt: number): void {
    const e = this.passenger;
    // The ones thrown out dead: each one's little world stepped, him going down the road in it, gone once he's well behind
    for (const c of this.corpses) {
      c.t += dt;
      if (c.t < 12) {
        c.step(dt);
        c.e.update(dt);
      } else if (c.e.root.visible) {
        c.e.removeCorpse();
        c.e.root.visible = false;
      }
    }
    // The dead one, hanging limp out of the window until he's kicked out of it
    // (at the airport the car's on its path, not its wheels)
    const g = this.bossRig.group;
    this.hanging?.update(dt, this.phase === 'airport' ? StreetScene.tmpA.set(-Math.sin(g.rotation.y), 0, -Math.cos(g.rotation.y)).multiplyScalar(this.bossV) : this.boss.car.velocity);
    // Nobody alive in the seat yet
    if (this.manDead) return;
    // The next one, over from the back, getting rid of him and into his seat
    if (this.swapT >= SWAP.arrive && this.swapT < SWAP.settle) {
      this.launcherPose ??= e.pose;
      this.seatDown();
      this.launcher.visible = false;
      e.root.visible = true;
      this.kicker.place(e, this.swapT - SWAP.arrive, dt, this.hanging, this.seatEnd);
      return;
    }
    if (e.animator) {
      e.animator = null;
      e.root.rotation.order = 'YXZ';
      e.pose = this.launcherPose;
    }
    const f = this.manFlipT;
    const flipping = !this.manDead && f >= 0;
    // The launcher's pose, the finger, or dead: hands where they go, the tube with him or not
    if (this.launcherPose === null && e.pose && !this.manDead && !flipping) this.launcherPose = e.pose;
    if (flipping) {
      // His hands come up off his knees to either side of his head and give it him, pumping,
      // his shoulders rocking with it
      const a = this.manArms;
      const pump = Math.sin(f * 10) * 0.045 * a;
      const P = this.flipPose;
      P.handL.set(-0.16, 0.72, -0.2).lerp(StreetScene.tmpA.set(-0.22, 1.3 + pump, -0.3), a);
      P.handR.set(0.16, 0.72, -0.2).lerp(StreetScene.tmpA.set(0.22, 1.3 - pump, -0.3), a);
      P.lean = -0.05 + 0.05 * Math.sin(f * 5) * a;
      e.pose = P;
    } else if (this.launcherPose) e.pose = this.launcherPose;
    const up = flipping && this.manArms > 0.6;
    e.setMiddleFingers(up, up);
    // Looking back at Ravi the whole time he's out
    e.setHeadLook(flipping && this.manLean > 0.05 ? this.camera.position : null);
    this.launcher.visible = !this.manDead && !flipping;
    const k = Math.max(this.lean, this.manLean);
    // The tube down in his lap while he's in his seat (the roof's right over him), up onto his shoulder as he comes out
    if (!flipping && this.launcherPose) {
      const lap = 1 - smooth(clamp01((k - 0.05) / 0.4));
      this.launcher.position.copy(StreetScene.TUBE).addScaledVector(StreetScene.LAP, lap);
      this.launcherPose.handL!.copy(StreetScene.GRIP_L).addScaledVector(StreetScene.LAP, lap);
      this.launcherPose.handR!.copy(StreetScene.GRIP_R).addScaledVector(StreetScene.LAP, lap);
    }
    // In his seat, he's there to be seen whenever his window's open: he doesn't appear out of nowhere
    e.root.visible = k > 0.03 || this.winK > 0.04;
    if (!e.root.visible) return;
    // Knees on the passenger seat, facing back down the road at Ravi; he
    // gets up on them and leans out from there, hips in the window, until
    // his whole top half is out past the roof and his launcher is out over the road
    this.seatMan(e, k, dt);
  }

  /**
   * The storm coming in. Where he's got to says where its front should be
   * by now (a long way off on the avenue; on the highway a bit under halfway
   * along; well past it after); it creeps toward there and never back (but
   * starting from a checkpoint, it's already where it would be by then).
   * Close to, its front is a wall of dust out in the world, coming across
   * the fields at the road and over it, the dust blowing across in clouds.
   * Coming in, it stands nearer and taller; over him the air goes thick and
   * brown, the sky with it, the sun goes, and he can see a couple of hundred
   * metres.
   */
  private updateStorm(dt: number): void {
    const at = this.player.at;
    const over = this.level.exitS * 0.45;
    const u = at.road === 'highway' ? at.s : at.road === 'exit' || at.road === 'airport' ? this.level.exitS + 200 : -300;
    const target = u < 0 ? 900 : u < over ? 900 * (1 - u / over) : Math.max(-900, -(u - over) * 0.5);
    if (!this.stormSet) {
      this.stormSet = true;
      this.stormL = Math.min(this.stormL, target);
    }
    this.stormL -= Math.min(30 * dt, Math.max(0, this.stormL - target)) + 0.8 * dt;
    this.stormL = Math.max(-900, this.stormL);
    const D = this.stormL;
    this.backdrop.setStorm(D);
    const smo = (a: number, b: number, x: number): number => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    // The front, out in the world: on his side of the road's left, D off it, facing it, until it's gone over
    const fade = at.road === 'highway' ? smo(800, 550, D) * (1 - smo(15, -25, D)) : 0;
    if (fade > 0) {
      // Laid along the highway, the road's own bends in it, D off its left (its storm side) edge
      const n = Backdrop.FRONT_COLS;
      const f0 = this.net.sample('highway', at.s);
      const side = Math.sign(this.stormDir.x * f0.right.x + this.stormDir.z * f0.right.z) || -1;
      const len = this.level.roads.highway.length;
      for (let i = 0; i < n; i++) {
        const along = at.s + (i / (n - 1) - 0.5) * 2600;
        const f = this.net.sample('highway', Math.min(len, Math.max(0, along)));
        // (past either end of the road, on straight along the way it was going)
        const over = along < 0 ? along : along > len ? along - len : 0;
        const p = (this.frontFeet[i] ??= new THREE.Vector3()).copy(f.pos).addScaledVector(f.tangent, over).addScaledVector(f.right, side * (D + 10));
        p.y = f0.pos.y - 3;
        this.frontAlong[i] = along;
      }
      this.frontOut.copy(f0.right).multiplyScalar(side).setY(0).normalize();
      this.backdrop.placeFront(this.frontFeet, this.frontAlong, at.s, fade, this.frontOut, this.camera.position);
    } else this.backdrop.placeFront(null, null, 0, 0);
    // The dust across the road: from as the front comes up to it, and on inside it
    const dustK = at.road === 'highway' || at.road === 'exit' || at.road === 'airport' ? smo(90, -15, D) * 0.9 : 0;
    this.dust.update(dt, this.camera.position, this.player.position.y - 0.5, 18, dustK);
    const R = this.stormRefs;
    if (!R) return;
    const sm = (a: number, b: number, x: number): number => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const inK = sm(220, -60, D);
    const nearK = sm(900, 100, D);
    const dust = StreetScene.stormDust;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(R.fog0).lerp(dust, inK);
    fog.near = R.near0 + (12 - R.near0) * inK;
    fog.far = R.far0 + (300 - R.far0) * inK;
    (this.scene.background as THREE.Color).copy(R.bg0).lerp(dust, inK);
    if (R.sky) (R.sky.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 1).lerp(StreetScene.stormSky, Math.max(nearK * 0.35, inK * 0.95));
    if (R.sun) R.sun.visible = inK < 0.6;
    this.oil.sky.value.setRGB(0.5, 0.57, 0.64).lerp(dust, inK);
    for (const [l, i0] of R.lights) l.intensity = i0 * (1 - 0.4 * inK);
  }
  private static readonly stormDust = new THREE.Color(0x8c6c4a);
  private static readonly stormSky = new THREE.Color(0.8, 0.62, 0.44);

  /** Is this where the missiles fly? Ravi on the avenue, or on the highway between the helicopters. */
  private missileZone(): boolean {
    const p = this.player.at;
    if (p.road === 'city') return p.s > 160;
    if (p.road !== 'highway') return false;
    return p.s >= 60 && p.s <= this.level.exitS - 150;
  }

  private get heliUp(): boolean {
    return !!this.heli && (this.heli.state === 'in' || this.heli.state === 'fight');
  }

  /**
   * The passenger's missiles: he leans out, the lock beeps, two or three
   * go in quick succession, each with its ring on the road where Ravi will
   * be; then back in, and a few seconds' peace.
   */
  private updateMissiles(dt: number): void {
    const p = this.player;
    const gap = this.net.routeS(this.boss.car.at) - this.net.routeS(p.at);
    // (not at a man in the air off the ramp: he couldn't do a thing about it)
    // (a helicopter up or not: the boss's man keeps on at him either way)
    const can = this.phase === 'drive' && !this.manDead && this.swapT < 0 && !this.jump && this.slowmo <= 0 && this.missileZone() && gap > 16 && gap < 190;
    if (can) {
      this.volleyCd -= dt;
      if (this.volleyCd <= 0 && this.volleyLeft === 0 && this.lean > 0.92) {
        this.volleyLeft = this.heliIndex >= 2 ? 4 : 3;
        this.volleyGap = 0.25;
        this.ctx.audio.lockBeep();
      }
      if (this.volleyLeft > 0) {
        this.volleyGap -= dt;
        // Only a shot he can get out of the way of; otherwise hold it a moment
        if (this.volleyGap <= 0 && !this.fairShot()) this.volleyGap = 0.15;
        else if (this.volleyGap <= 0) {
          this.fireMissile();
          this.volleyLeft--;
          this.volleyGap = VOLLEY_GAP;
          if (this.volleyLeft === 0) this.volleyCd = VOLLEY_EVERY[0] + Math.random() * (VOLLEY_EVERY[1] - VOLLEY_EVERY[0]);
        }
      }
    } else {
      this.volleyLeft = 0;
      this.volleyCd = Math.max(this.volleyCd, 1.4);
    }
    const out = can && (this.volleyLeft > 0 || this.volleyCd < 0.9);
    this.lean += ((out ? 1 : 0) - this.lean) * Math.min(1, dt * (out ? 5 : 3));
    this.updateBossMan(dt, gap, can && this.volleyCd < 1.8);
    this.placePassenger(dt);
    const v = StreetScene.tmpC.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)).multiplyScalar(p.speed);
    this.missiles.update(dt, v, (q) => this.missileHit(q));
  }

  private fireMissile(): void {
    const p = this.player;
    this.launcher.updateWorldMatrix(true, false);
    const from = this.launcher.localToWorld(new THREE.Vector3(0, 0, -0.55));
    // Where he will be: up the road at his speed, in the lane he is in
    const T = MISSILE_T;
    const exit = this.boss.car.at.road === 'exit' || this.boss.car.at.road === 'airport';
    const ahead = this.net.advance(p.at, Math.max(0, p.speed) * T, exit, { road: p.at.road, s: 0, d: 0 });
    // Square in the lane he's in (or most of the way into): the dodge is always one lane over
    ahead.d = this.laneNear(ahead.road, p.at.d);
    const aim = this.net.point(ahead, new THREE.Vector3());
    aim.y += 0.5;
    this.missiles.fire(from, aim, T);
    this.ctx.audio.rocketLaunch(this.camera.position.distanceTo(from));
    this.particles.muzzleFlash(from, StreetScene.tmpA.copy(aim).sub(from).normalize());
  }

  /** The middle of the lane (his way) on `road` nearest `d`. */
  private laneNear(road: RoadId, d: number): number {
    let best = d;
    let bd = Infinity;
    for (const l of this.net.roads[road].lanes) {
      if (l.dir !== 1 || Math.abs(l.offset - d) >= bd) continue;
      bd = Math.abs(l.offset - d);
      best = l.offset;
    }
    return best;
  }

  /**
   * Can he get out of the way of one fired now? The ring lands on this
   * road, on a stretch straight enough to swerve on, and the lane next to
   * his is clear of traffic all the way up to it.
   */
  private fairShot(): boolean {
    const p = this.player;
    const road = this.net.roads[p.at.road];
    const reach = Math.max(0, p.speed) * MISSILE_T;
    if (p.at.s + reach + 12 > road.length) return false;
    const a = this.net.sample(p.at.road, p.at.s).tangent;
    const ax = a.x;
    const az = a.z;
    const b = this.net.sample(p.at.road, p.at.s + reach).tangent;
    if (ax * b.x + az * b.z < Math.cos(0.22) * Math.hypot(ax, az) * Math.hypot(b.x, b.z)) return false;
    const mine = this.laneNear(p.at.road, p.at.d);
    for (const l of road.lanes) {
      const dd = Math.abs(l.offset - mine);
      if (l.dir !== 1 || dd < 2.5 || dd > 4.5) continue;
      let clear = true;
      for (const c of this.traffic.cars) {
        if (c.at.road !== p.at.road) continue;
        const ds = c.at.s - p.at.s;
        if (ds > -8 && ds < reach + 15 && Math.abs(c.at.d - l.offset) < 2.4) {
          clear = false;
          break;
        }
      }
      if (clear) return true;
    }
    return false;
  }

  /** What a missile at `q` is touching: Ravi's car, a traffic car, or nothing. */
  private missileHit(q: THREE.Vector3): MissileHit {
    const p = this.player;
    const inBox = (cx: number, cy: number, cz: number, yaw: number, hl: number, hw: number): boolean => {
      if (q.y < cy - 0.2 || q.y > cy + 1.7) return false;
      const dx = q.x - cx;
      const dz = q.z - cz;
      const along = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
      const lat = dx * Math.cos(yaw) - dz * Math.sin(yaw);
      return Math.abs(along) < hl && Math.abs(lat) < hw;
    };
    if (inBox(p.position.x, p.position.y, p.position.z, p.yaw, 2.3, 1.0)) return { kind: 'ravi' };
    for (const c of this.traffic.cars) {
      if (inBox(c.position.x, c.position.y, c.position.z, c.yaw, c.halfLength + 0.2, c.halfWidth + 0.2)) return { kind: 'car', id: c.id };
    }
    return null;
  }

  private onMissileBurst(pos: THREE.Vector3, hit: MissileHit): void {
    const { audio } = this.ctx;
    const d = this.camera.position.distanceTo(pos);
    this.particles.explosion(pos, 2.3);
    audio.explosion(d);
    this.shake = Math.min(1.4, this.shake + Math.max(0, 1.2 - d / 40));
    // Anywhere near a tanker: that's the tanker too
    for (const c of this.traffic.cars) {
      if (c.kind === 'tanker' && !c.wrecked && c.position.distanceTo(pos) < c.halfLength + 4) this.traffic.hit(c.id, new THREE.Vector3(0, 0, 4), 0);
    }
    if (hit && hit.kind === 'car') {
      const c = this.traffic.cars.find((x) => x.id === hit.id);
      if (c) {
        const away = StreetScene.tmpA.set(c.position.x - pos.x, 0, c.position.z - pos.z);
        if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
        away.normalize().multiplyScalar(7);
        this.traffic.hit(c.id, away, (Math.random() - 0.5) * 6);
      }
    }
    const car = this.player.position;
    const near = Math.hypot(pos.x - car.x, pos.z - car.z) < BLAST_KILL && Math.abs(pos.y - car.y) < 3;
    if (this.phase === 'drive' && (hit?.kind === 'ravi' || near)) this.blowUp('HIT BY A MISSILE');
  }

  /** The end of the Civic: a fireball on it, the screen goes. */
  private blowUp(why: string): void {
    if (this.phase !== 'drive') return;
    const at = this.player.position.clone();
    at.y += 0.8;
    this.particles.explosion(at, 3.2);
    this.ctx.audio.explosion(0);
    this.ctx.audio.carCrash(0, true);
    this.shake = 1.6;
    this.burning = true;
    // A missile throws the car over and over — the grey, the song and the slow-motion from the
    // moment it hits, a little slow, so the roll can be watched; anything else, it's all over where it is
    if (why === 'HIT BY A MISSILE' || why === 'CAUGHT IN THE BLAST') {
      this.startWreck();
      this.fail(why, 'later');
      this.die({ slow: 0.35, slowFor: 4.6 });
    } else this.fail(why, 'now');
  }

  /**
   * Blown off its wheels: up into the air, rolling one and a half times
   * over as it turns side-on, down on its roof, and sliding to a stop in a
   * shower of sparks, with its driver's side to the road ahead — so from
   * where Ravi hangs upside down in his belt, out of his window, the boss's
   * car is going away down the highway. Then he's dead.
   */
  private startWreck(): void {
    const p = this.player;
    const f = this.net.sample(p.at.road, p.at.s);
    const roadYaw = Math.atan2(-f.tangent.x, -f.tangent.z);
    // On its roof (rolled over) its driver's side is on its own right: turned a quarter right of the road, that's ahead
    let yaw1 = roadYaw + Math.PI / 2;
    while (yaw1 - p.yaw > Math.PI) yaw1 -= Math.PI * 2;
    while (yaw1 - p.yaw < -Math.PI) yaw1 += Math.PI * 2;
    this.wreck = { t: 0, vel: new THREE.Vector3(p.velocity.x * 0.7, 8.1, p.velocity.z * 0.7), yaw0: p.yaw, yaw1, roll: 0, deckY: p.position.y, down: false, stillT: 0, dead: false };
    this.leanK = 0;
    this.flipT = -1;
    this.wreckLookK = 0;
    // Everything in the car comes loose, his arms with it
    this.junk?.loosen();
    // And the road stops: everyone round him on the brakes, and no one else coming
    this.traffic.halt = true;
    this.traffic.enabled = false;
    // The boss lifts off: in close enough to watch from where Ravi ends up, and away down the road at his leisure
    const b = this.boss;
    const gap = this.net.routeS(b.car.at) - this.net.routeS(p.at);
    if (b.car.at.road === p.at.road && gap > 26) b.place({ road: p.at.road, s: p.at.s + 22, d: b.car.at.d }, 14);
    b.crawl(14);
  }

  /** The car through the air and on its roof down the road; and, once it's still, the death. */
  private updateWreck(dt: number): void {
    const w = this.wreck!;
    const p = this.player;
    w.t += dt;
    // On its roof, the roof's a car's height above where the wheels were
    const ROOF = 1.42;
    if (!w.down) {
      w.vel.y -= 9.8 * dt;
      p.position.addScaledVector(w.vel, dt);
      const u = Math.min(1, w.t / 1.45);
      const e = u * u * (3 - 2 * u);
      w.roll = e * Math.PI * 3;
      p.yaw = w.yaw0 + (w.yaw1 - w.yaw0) * e;
      if (w.t > 0.6 && w.vel.y < 0 && p.position.y <= w.deckY + ROOF) {
        // Down on the roof
        w.down = true;
        w.roll = Math.PI * 3;
        p.yaw = w.yaw1;
        p.position.y = w.deckY + ROOF;
        w.vel.y = 0;
        this.shake = 1.5;
        this.hurt = 1;
        this.junk?.jolt(1.3);
        this.ctx.audio.carCrash(0, true);
        this.particles.sparks(p.position, StreetScene.tmpA.set(0, 1, 0), 40, w.deckY);
        this.particles.dust(StreetScene.tmpA.copy(p.position).setY(w.deckY), 4, 1.5);
        for (let i = 0; i < 2 && this.cracks < 7; i++) {
          this.cracks++;
          this.crack(0.2 + Math.random() * 0.6, 0.2 + Math.random() * 0.5);
        }
      }
    } else {
      // Sliding along on the roof, sparks off it, slowing to a stop
      const k = Math.exp(-dt * 1.4);
      w.vel.x *= k;
      w.vel.z *= k;
      p.position.addScaledVector(w.vel, dt);
      const sp = Math.hypot(w.vel.x, w.vel.z);
      if (sp > 2 && Math.random() < 0.7) this.particles.sparks(StreetScene.tmpA.copy(p.position).setY(w.deckY + 0.1), StreetScene.tmpB.set(-w.vel.x, 2, -w.vel.z).normalize(), 4, w.deckY);
      if (sp < 1.2) w.stillT += dt;
      // He's seen what he came to see: off at a crawl
      if (w.t > 3) this.boss.crawl(7);
      if (w.stillT > 0.9 && !w.dead) {
        w.dead = true;
        this.die();
      }
    }
    p.velocity.set(w.vel.x, 0, w.vel.z);
    // Where that is on the road
    const f = this.net.sample(p.at.road, p.at.s);
    p.at.s += (p.position.x - f.pos.x) * f.tangent.x + (p.position.z - f.pos.z) * f.tangent.z;
  }

  // ----------------------------------------------- tankers, oil, the roadblock

  /**
   * A tanker going up: a ball of fire, the shock, the tank in pieces across
   * the road and the cars round it thrown aside, the burnt-out wreck flung to
   * the edge, and a wall of fire left hanging over the road for a good few
   * seconds. Close to it, that's Ravi too.
   */
  private tankerBlast(id: number): void {
    const c = this.traffic.cars.find((x) => x.id === id);
    if (!c) return;
    const { audio } = this.ctx;
    const p = this.player;
    const at = c.position.clone().setY(c.position.y + 1.8);
    const d = this.camera.position.distanceTo(at);
    const fwd = StreetScene.tmpA.set(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
    this.particles.explosion(at, 9);
    this.particles.explosion(at.clone().addScaledVector(fwd, 3.5), 7);
    this.particles.explosion(at.clone().addScaledVector(fwd, -3.5).setY(at.y + 1.2), 7);
    audio.explosion(d);
    audio.explosion(d + 6);
    audio.carCrash(d, true);
    this.shake = Math.min(1.8, this.shake + Math.max(0.35, 2.2 - d / 30));
    // The wreck thrown over toward the nearer edge of the road
    const f = this.net.sample(c.at.road, c.at.s);
    const side = c.at.d > (f.halfRight - f.halfLeft) / 2 ? 1 : -1;
    this.traffic.hit(id, new THREE.Vector3(f.right.x * side * 7, 0, f.right.z * side * 7), side * 0.6);
    // (torn open, it doesn't roll on: it stops more or less where it went up, the fire on it)
    c.vel.x = c.vel.x * 0.2 + f.right.x * side * 6;
    c.vel.z = c.vel.z * 0.2 + f.right.z * side * 6;
    // Everything round it blown away from it (another tanker close by goes up too)
    for (const o of this.traffic.cars) {
      if (o.id === id) continue;
      const dd = o.position.distanceTo(c.position);
      if (dd > 18) continue;
      const away = new THREE.Vector3(o.position.x - c.position.x, 0, o.position.z - c.position.z);
      if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
      away.normalize().multiplyScalar(16 - dd * 0.6);
      this.traffic.hit(o.id, away, (Math.random() - 0.5) * 5);
    }
    for (const car of [this.boss.car, this.cop.car]) {
      const dd = car.position.distanceTo(c.position);
      if (dd < 16) car.velocity.add(new THREE.Vector3(car.position.x - c.position.x, 0, car.position.z - c.position.z).normalize().multiplyScalar((16 - dd) * 0.5));
    }
    // The tank in pieces
    this.tankerDebris(at);
    // The fire it leaves hanging over the road, and the wreck burning
    this.fireClouds.add(c.position.clone(), 11, 11);
    this.tankerFires.push({ id, t: 0 });
    // Him
    if (this.phase === 'drive') {
      const rd = Math.hypot(p.position.x - c.position.x, p.position.z - c.position.z);
      if (rd < 9) this.blowUp('CAUGHT IN THE BLAST');
      else if (rd < 24) {
        this.damage = Math.min(100, this.damage + (24 - rd) * 1.5);
        this.hurt = 1;
      }
    }
  }

  /** Bits of tank and trailer, flung every way, some of them burning. */
  private tankerDebris(at: THREE.Vector3): void {
    if (!this.debrisMats.length) {
      this.debrisMats = [
        new THREE.MeshStandardMaterial({ color: 0xc9cdd1, roughness: 0.35, metalness: 0.8, side: THREE.DoubleSide }),
        new THREE.MeshStandardMaterial({ color: 0x2a2826, roughness: 0.9, side: THREE.DoubleSide }),
        new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 })
      ];
    }
    for (let i = 0; i < 18; i++) {
      let obj: THREE.Object3D;
      let size: number;
      if (i < 8) {
        // A curl of the tank's skin
        const w = 0.8 + Math.random() * 1.6;
        obj = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, w, 8, 1, true, 0, 0.6 + Math.random() * 0.9), this.debrisMats[i % 3 === 0 ? 1 : 0]);
        size = w * 0.5;
      } else if (i < 12) {
        obj = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 12), this.debrisMats[2]);
        size = 0.5;
      } else {
        const s = 0.2 + Math.random() * 0.5;
        obj = new THREE.Mesh(new THREE.BoxGeometry(s, 0.05, s * 1.6), this.debrisMats[Math.random() < 0.5 ? 0 : 1]);
        size = s * 0.5;
      }
      obj.position.copy(at).add(new THREE.Vector3((Math.random() - 0.5) * 3, Math.random() * 1.5, (Math.random() - 0.5) * 6));
      obj.castShadow = true;
      this.scene.add(obj);
      const dir = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      this.debris.add({
        obj,
        vel: dir.multiplyScalar(6 + Math.random() * 16).setY(6 + Math.random() * 12),
        spin: new THREE.Vector3((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12),
        size,
        fire: i < 6 ? 5 + Math.random() * 6 : 0,
        smoke: i < 10 ? 4 + Math.random() * 4 : 0
      });
    }
  }

  /** The burnt-out tankers burning on at the side of the road. */
  private updateTankerFires(dt: number): void {
    for (let i = this.tankerFires.length - 1; i >= 0; i--) {
      const f = this.tankerFires[i];
      f.t += dt;
      const c = this.traffic.cars.find((x) => x.id === f.id);
      // (gone: recycled once it's well behind, and the id's someone else's now)
      if (!c || !c.wrecked || c.kind !== 'tanker' || f.t > 45) {
        this.tankerFires.splice(i, 1);
        continue;
      }
      const k = f.t < 30 ? 1 : 1 - (f.t - 30) / 15;
      const fwd = StreetScene.tmpB.set(-Math.sin(c.yaw), 0, -Math.cos(c.yaw));
      for (const o of [-3, 0, 3]) this.particles.fire(StreetScene.tmpA.copy(c.position).addScaledVector(fwd, o).setY(c.position.y + 2.2), 2.2, k);
      this.particles.smokeColumn(StreetScene.tmpA.copy(c.position).setY(c.position.y + 3.5), 2.2, k);
    }
    // The screen given over to the fire, from his seat, as he drives into it
    const p = this.player;
    const cover = this.shot === 'chase' ? this.fireClouds.cover(this.camera.position, StreetScene.tmpC.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw))) : 0;
    this.fireEl.style.opacity = cover > 0.01 ? (cover * (0.93 + 0.07 * Math.sin(this.lightT * 27))).toFixed(3) : '0';
  }

  /**
   * Threading through: a car he's just gone by with next to nothing between
   * them. Two in quick succession (a gap between two of them), or one
   * really close, and the world slows a beat.
   */
  private checkNearMisses(dt: number): void {
    const p = this.player;
    this.nearMissCd -= dt;
    if (this.phase !== 'drive' || p.speed < 24) {
      this.passSide.clear();
      return;
    }
    for (const c of this.traffic.cars) {
      if (c.wrecked || c.at.road !== p.at.road) continue;
      const ds = c.at.s - p.at.s;
      if (Math.abs(ds) > c.halfLength + 6) {
        this.passSide.delete(c.id);
        continue;
      }
      const sign = ds > 0 ? 1 : -1;
      if (this.passSide.get(c.id) === 1 && sign === -1) {
        const gap = Math.abs(c.at.d - p.at.d) - c.halfWidth - p.halfWidth;
        if (gap < 0.9 && gap > -0.3) this.nearMiss(gap);
      }
      this.passSide.set(c.id, sign);
    }
  }

  private nearMiss(gap: number): void {
    const pair = this.lightT - this.lastNear < 0.9;
    this.lastNear = this.lightT;
    this.ctx.audio.carWhoosh(gap < 0.5 ? 0 : 2);
    if ((pair || gap < 0.4) && this.nearMissCd <= 0) {
      this.nearMissT = NEAR_T;
      this.nearMissCd = NEAR_CD;
      this.nearEl.style.opacity = '1';
      window.setTimeout(() => (this.nearEl.style.opacity = '0'), 900);
    }
  }

  /**
   * The boss's oil: every so often along the highway the boot comes up and
   * the man in it pours a bucket down on the road behind them, and sends the
   * empty after it; and Ravi on the oil, the car gone light, sliding a second.
   */
  private updateOil(dt: number): void {
    const p = this.player;
    const b = this.boss.car;
    const T = this.trunkMan;
    if (this.phase === 'drive' && !this.jump && b.at.road === 'highway' && p.at.road === 'highway') {
      const gap = this.net.routeS(b.at) - this.net.routeS(p.at);
      if (!T.busy) this.oilCd -= dt;
      if (this.oilCd <= 0 && gap > 8 && gap < 130 && this.swapT < 0 && b.at.s < this.level.exitS - 260) {
        this.oilCd = 7 + Math.random() * 11;
        T.start();
      }
    } else if (this.phase === 'airport' && T.busy) T.shut();
    // On it
    if (this.phase === 'drive' && this.oil.slickAt(p.position.x, p.position.z)) {
      if (this.slickT < 0.5) {
        // The back end lets go as he hits it
        p.yawRate += (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.min(0.8, Math.abs(p.speed) * 0.015));
        this.ctx.audio.tyreSqueal(1.0, 0);
      }
      this.slickT = 1.0;
    }
    this.slickT = Math.max(0, this.slickT - dt);
    p.slick = this.slickT > 0 ? Math.min(1, this.slickT / 0.3) : 0;
    if (p.slick > 0.3 && Math.abs(p.speed) > 6) this.particles.tyreSmoke(StreetScene.tmpA.copy(p.position).setY(p.position.y + 0.2), StreetScene.tmpB.set(0, 1, 0), 0.4);
  }

  /**
   * The roadblock: put across the highway a good way ahead of him once he's
   * well along it (not on a helicopter, if it can be helped), on a stretch
   * with no hole in it; then its officers, and the open lane kept clear.
   */
  private updateRoadblock(dt: number): void {
    const p = this.player;
    const L = this.level;
    if (!this.roadblock && !this.roadblockDone && this.phase === 'drive' && p.at.road === 'highway' && p.at.s > 1150 && (!this.heliUp || p.at.s > 1700)) {
      let s = Math.min(p.at.s + 420, L.exitS - 260);
      for (let k = 0; k < 6 && this.collapse.holeAt(this.net.point({ road: 'highway', s, d: -3.6 }, StreetScene.tmpA)); k++) s += 45;
      const lanes = this.net.roads.highway.lanes.filter((l) => l.dir === 1).map((l) => l.offset).sort((a, b) => b - a);
      const rb = new Roadblock(this.net, s, lanes, Math.floor(Math.random() * lanes.length));
      this.scene.add(rb.group);
      for (const o of rb.officers) this.scene.add(o.e.root);
      for (const car of [this.player, this.boss.car, this.cop.car]) car.blockers = [...this.level.blockers, ...rb.blockers];
      this.boss.hazards = rb.hazards;
      this.cop.hazards = rb.hazards;
      this.traffic.laneLock = { road: 'highway', s0: s - 260, s1: s + 5 };
      this.roadblock = rb;
    }
    const rb = this.roadblock;
    if (!rb) return;
    rb.update(dt);
    // The way up to it, every lane his way: nobody else between him and the block (waved through, or
    // held back) — so the gap is his to take, or a cruiser to put his foot down into
    if (p.at.road === 'highway' && p.at.s < rb.s + 20) {
      for (const c of this.traffic.cars) {
        if (c.wrecked || c.at.road !== 'highway' || c.at.d < -9) continue;
        if (c.at.s > p.at.s + 90 && c.at.s < p.at.s + 250 && c.at.s < rb.s + 14) this.traffic.clear('highway', c.at.s - 0.05, c.at.s + 0.05);
      }
    }
    // Through it: the road on from it given its traffic back (the queues behind it hold everything up)
    if (!this.rbPassed && p.at.road === 'highway' && p.at.s > rb.s + 15) {
      this.rbPassed = true;
      this.refillAhead(170);
    }
    // Well past it: it's behind him for good
    if (!this.roadblockDone && (p.at.road !== 'highway' || p.at.s > rb.s + 260)) {
      this.roadblockDone = true;
      this.traffic.laneLock = null;
      this.refillAhead(200);
      this.boss.hazards = [];
      this.cop.hazards = [];
    }
    // The officers: facing him, firing as he comes, and in the way of anything coming through
    for (const o of rb.officers) {
      if (o.down) continue;
      const e = o.e;
      e.faceToward(p.position, dt, 6);
      e.update(dt);
      const cars: [typeof p, boolean][] = [[p, true], [this.boss.car as typeof p, false], [this.cop.car as typeof p, false]];
      for (const [car, ravi] of cars) {
        if (ravi && this.phase !== 'drive') continue;
        const dx = e.position.x - car.position.x;
        const dz = e.position.z - car.position.z;
        const along = -dx * Math.sin(car.yaw) - dz * Math.cos(car.yaw);
        const lat = dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw);
        if (Math.abs(lat) < car.halfWidth + 0.3 && along > -car.halfLength && along < car.halfLength + 0.45 && Math.abs(car.speed) > 3) {
          this.runOver(o, car, ravi);
          break;
        }
      }
      if (o.down) continue;
      const ahead = rb.s - p.at.s;
      if (this.phase === 'drive' && p.at.road === 'highway' && ahead > 4 && ahead < 140) {
        o.fireCd -= dt;
        if (o.fireCd <= 0) {
          if (o.burst <= 0) o.burst = 3;
          o.burst--;
          o.fireCd = o.burst > 0 ? 0.13 : 1.2 + Math.random() * 1.6;
          this.guardShot(e);
        }
      }
    }
  }

  /**
   * Through the roadblock the hard way: any car (his, the boss's, the cop's)
   * about to run into one of the cruisers fast enough knocks it flying —
   * it's gone from everyone's way — for some of its speed and, his, some of
   * the Civic. Slower than that, it's a wall.
   */
  private smashRoadblock(dt: number): void {
    const rb = this.roadblock;
    if (!rb || this.roadblockDone) return;
    const { audio } = this.ctx;
    const cars: [DriveCar, boolean][] = [
      [this.player, true],
      [this.boss.car, false],
      [this.cop.car, false]
    ];
    for (const [car, ravi] of cars) {
      if (ravi && (this.phase !== 'drive' || this.fall || this.wreck || this.jump)) continue;
      if (Math.abs(car.speed) < SMASH_SPEED) continue;
      // Where it'll be in a moment: so it's knocked aside before the collisions ever stop him
      const ahead = dt * 2.5;
      const i = rb.hitBy(car.position.x + car.velocity.x * ahead, car.position.z + car.velocity.z * ahead, car.yaw, car.halfWidth + 0.1, car.halfLength + 0.2, car.position.y);
      if (i < 0) continue;
      const hit = rb.cars[i].group.position.clone().lerp(car.position, 0.45).setY(car.position.y + 0.8);
      rb.knock(i, car.velocity, car.position);
      for (const c of [this.player, this.boss.car, this.cop.car]) c.blockers = [...this.level.blockers, ...rb.blockers];
      car.velocity.multiplyScalar(0.85);
      const d = this.camera.position.distanceTo(hit);
      audio.carCrash(d, true);
      this.particles.sparks(hit, StreetScene.tmpA.set(0, 0.9, 0), 36);
      this.particles.glassShards(hit, StreetScene.tmpA.set(0, 0.7, 0), car.position.y);
      this.particles.dust(hit, 1.4, 1);
      if (ravi) {
        audio.glassShatter(0);
        this.shake = Math.min(1.4, this.shake + 0.8);
        this.damage = Math.min(100, this.damage + 6);
        this.crashCd = 0.4;
        this.hitMark = 0.6;
      }
    }
  }

  /**
   * The officers a round from his eye down `dir` could hit before `far`:
   * the first one, where, and which part of him; or null.
   */
  private rayOfficer(o: THREE.Vector3, dir: THREE.Vector3, far: number): { off: Officer; at: THREE.Vector3; part: string; d: number } | null {
    const rb = this.roadblock;
    if (!rb) return null;
    const parts: THREE.Object3D[] = [];
    for (const off of rb.officers) {
      if (off.down || off.e.position.distanceTo(o) > far + 3) continue;
      off.e.root.updateMatrixWorld(true);
      parts.push(...off.e.parts);
    }
    if (!parts.length) return null;
    const hit = new THREE.Raycaster(o, dir, 0.3, far).intersectObjects(parts, false)[0];
    if (!hit) return null;
    const off = rb.officers.find((x) => x.e === hit.object.userData.enemy);
    if (!off) return null;
    return { off, at: hit.point.clone(), part: (hit.object.userData.part as string) ?? 'torso', d: hit.distance };
  }

  /** An officer shot: down he goes, his ragdoll going, where it hit him. */
  private shootOfficer(off: Officer, at: THREE.Vector3, dir: THREE.Vector3, part: string): void {
    off.down = true;
    const e = off.e;
    e.die(at, dir, this.ensureRunWorld(), part, 1.3);
    this.runOvers.push({ e, t: 0, cracked: true, ravi: false });
    this.particles.bloodSpray(at, StreetScene.tmpC.copy(dir), true, off.at.y);
    this.ctx.audio.fleshHit();
    this.hitMark = 1;
  }

  /**
   * An officer under the front of a car: his legs taken, he folds over the
   * bonnet — up it, into the glass if it's Ravi's, over the roof and off
   * the back — or (anyone else's car) thrown up and over it.
   */
  private runOver(o: Officer, car: DriveCar, ravi: boolean): void {
    o.down = true;
    const e = o.e;
    const world = this.ensureRunWorld();
    const fwd = new THREE.Vector3(-Math.sin(car.yaw), 0, -Math.cos(car.yaw));
    e.die(e.position.clone().setY(e.position.y + 0.9), fwd, world, 'torso', 0.2, { wound: false });
    const sp = Math.abs(car.speed);
    if (ravi) e.runOver(car.velocity, 2.4 + sp * 0.05);
    else e.runOver(car.velocity.clone().multiplyScalar(0.95), 4 + sp * 0.09);
    this.runOvers.push({ e, t: 0, cracked: false, ravi });
    const d = this.camera.position.distanceTo(e.position);
    this.ctx.audio.bodyThud(d);
    this.ctx.audio.punchImpact(false);
    if (ravi) {
      this.shake = Math.min(1.2, this.shake + 0.55);
      this.damage = Math.min(100, this.damage + 2);
    }
  }

  /** The world the run-down officers come down in: the road, and Ravi's car as a box riding on it. */
  private ensureRunWorld(): CANNON.World {
    if (this.runWorld) return this.runWorld;
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -14, 0) });
    world.allowSleep = true;
    world.defaultContactMaterial.friction = 0.35;
    world.defaultContactMaterial.restitution = 0.12;
    const road = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    road.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    road.position.set(0, this.player.position.y, 0);
    world.addBody(road);
    // The Civic: the body up to the bonnet, and the cabin on it from the windscreen's foot back (car-local, forward −Z)
    const car = new CANNON.Body({ type: CANNON.Body.KINEMATIC });
    car.addShape(new CANNON.Box(new CANNON.Vec3(0.86, 0.46, 2.07)), new CANNON.Vec3(0, 0.46, 0));
    car.addShape(new CANNON.Box(new CANNON.Vec3(0.72, 0.3, 1.05)), new CANNON.Vec3(0, 1.2, 0.4));
    world.addBody(car);
    this.runWorld = world;
    this.runCar = car;
    return world;
  }

  /** The officers he's run down, their bodies going: over his bonnet and off it, along the road. */
  private updateRunOvers(dt: number): void {
    if (!this.runOvers.length || !this.runWorld || !this.runCar) return;
    const p = this.player;
    const car = this.runCar;
    car.position.set(p.position.x, p.position.y, p.position.z);
    car.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), p.yaw);
    car.velocity.set(p.velocity.x, 0, p.velocity.z);
    car.angularVelocity.set(0, p.yawRate, 0);
    this.runWorld.step(1 / 240, dt, 14);
    for (let i = this.runOvers.length - 1; i >= 0; i--) {
      const r = this.runOvers[i];
      r.t += dt;
      r.e.update(dt);
      // Into his windscreen: a crack in it where he hit, and the thump
      if (r.ravi && !r.cracked && r.t < 2) {
        const head = r.e.ragdollPart('head') ?? r.e.ragdollPart('torso');
        if (head) {
          const dx = head.position.x - p.position.x;
          const dz = head.position.z - p.position.z;
          const along = -dx * Math.sin(p.yaw) - dz * Math.cos(p.yaw);
          const lat = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
          const up = head.position.y - p.position.y;
          if (along > -0.4 && along < 0.75 && Math.abs(lat) < 0.8 && up > 0.85 && up < 1.7) {
            r.cracked = true;
            const ndc = StreetScene.tmpA.set(head.position.x, head.position.y, head.position.z).project(this.camera);
            this.cracks++;
            this.crack((ndc.x + 1) / 2, (1 - ndc.y) / 2);
            this.ctx.audio.glassShatter(0);
            this.ctx.audio.bodyThud(0);
            this.shake = Math.min(1.3, this.shake + 0.4);
          }
        }
      }
      if (r.t > 16) {
        r.e.removeCorpse();
        r.e.root.visible = false;
        this.runOvers.splice(i, 1);
      }
    }
  }

  // ------------------------------------------------------------ helicopters

  private startHeli(): void {
    const p = this.player;
    // From behind, low over the road: it's been after him all along and has just caught him up (it goes over
    // him and round to its station in front)
    const back = { road: p.at.road, s: Math.max(0, p.at.s - 170), d: p.at.d - 6 };
    const at = this.net.point(back, new THREE.Vector3());
    at.y += 22;
    // The same machine as last time, put back together: let go of its old wreckage
    this.debris.clear();
    this.crash = null;
    this.heliCraft.reset(at);
    // Already going faster than him
    this.heliCraft.velocity.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)).multiplyScalar(Math.max(20, p.speed) * 1.45);
    this.heli = this.heliCraft;
    this.heliT = 0;
    this.heliFireCd = 3.2;
    this.heliBurst = 0;
    this.heliSound = this.ctx.audio.heliLoop();
    this.combat = true;
    this.missiles.clear();
    this.setObjective('HELICOPTER — LEAN OUT AND SHOOT IT DOWN');
    this.combatHint.classList.add('show');
    this.heliBar.classList.add('on');
    // (back a little while the helicopter's up, out of its line of fire)
    this.cop.gapMin = 30;
    this.cop.gapMax = 55;
  }

  /**
   * The helicopter: out ahead of him over the road, drifting, the door
   * gunner's bursts into the car; and once it has taken its ten, down it
   * goes off the side of the road.
   */
  private updateHeli(dt: number): void {
    const h = this.heli;
    if (!h) return;
    const p = this.player;
    this.heliT += dt;
    const t = this.heliT;
    if (h.state === 'in' || h.state === 'fight') {
      // Station: forty-odd metres up the road, swinging across it and up and down
      const ahead = this.net.advance(p.at, 36 + 9 * Math.sin(t * 0.45), false, { road: p.at.road, s: 0, d: 0 });
      ahead.d = p.at.d + 8 * Math.sin(t * 0.37 + 0.6);
      this.net.point(ahead, h.want);
      h.want.y += 12 + 3 * Math.sin(t * 0.6);
    }
    h.update(dt, p.position);
    this.heliSound?.setDistance(this.camera.position.distanceTo(h.group.position));
    const hb = this.heliBar.querySelector('b') as HTMLElement;
    hb.style.width = `${(Math.max(0, h.hp) / HELI_HP) * 100}%`;

    // The door gunner
    if (h.state === 'fight' && this.phase === 'drive') {
      this.heliFireCd -= dt;
      if (this.heliFireCd <= 0) {
        if (this.heliBurst <= 0) this.heliBurst = 5;
        this.heliBurst--;
        this.heliFireCd = this.heliBurst > 0 ? 0.11 : 1.0 + Math.random() * 0.7;
        this.heliShot();
      }
    }
    // Shot in the tail: smoke pouring off the end of the boom, fire in it, and it hits the road when it's done spinning
    if (h.state === 'spin') {
      const tail = h.tailPoint(StreetScene.tmpA);
      this.particles.exhaust(tail, StreetScene.tmpB.set(0, 1, 0));
      this.particles.exhaust(tail, StreetScene.tmpB.set(0.3, 1, 0));
      this.particles.fire(tail, 0.7, 1);
      if (h.spinDone) this.crashImpact();
      return;
    }
    // Smoking, and burning, as it is hurt
    if (h.hp < HELI_HP * 0.6 || h.state === 'down') {
      const c = h.centre(StreetScene.tmpA);
      this.particles.exhaust(c, StreetScene.tmpB.set(0, 1, 0));
      if (h.hp < HELI_HP * 0.3 || h.state === 'down') this.particles.fire(c.setY(c.y + 0.4), 0.9, 1);
    }
  }

  /**
   * Shot down: it goes up in the air — rotor blades, tail and skids flying
   * off every way, the cabin burning — and the cabin, still carried on up
   * the road, comes down on that side of the highway a couple of hundred
   * metres on, where the deck gives way under it. Long enough in the air,
   * and far enough on, for him to see where it's going and get over.
   */
  private shootDown(h: Helicopter, side: 1 | -1): void {
    const { audio } = this.ctx;
    const p = this.player;
    // Hit in the tail: a bang off the end of the boom, and round it goes
    const tail = h.tailPoint(new THREE.Vector3());
    this.particles.explosion(tail, 2.4);
    this.particles.fire(tail, 1.2, 1);
    audio.explosion(this.camera.position.distanceTo(tail));
    this.shake = Math.min(1.2, this.shake + 0.4);
    // Where it comes down, and the hole it makes: the boss isn't to be under it
    const tau = SPIN_T;
    const v = Math.max(18, p.speed);
    const sWant = p.at.s + v * (tau + 2.6) + 20;
    const boss = this.boss.car;
    const bossThere = (s0: number, s1: number): boolean => {
      if (boss.at.road !== 'highway') return false;
      const b = boss.at.s + boss.speed * tau;
      return b > s0 && b < s1;
    };
    const plan = p.at.road === 'highway' ? this.collapse.plan(sWant, side, bossThere) : null;
    if (plan) {
      this.boss.hazards = this.collapse.driverHazards;
      this.cop.hazards = this.collapse.driverHazards;
      this.spawnRamp(plan);
    }
    const at = plan ? plan.aim.clone() : this.net.point({ road: p.at.road, s: sWant, d: side > 0 ? 3.5 : -8 }, new THREE.Vector3());
    this.crash = { t: 0, tau, at, plan, down: false };
    // Spinning down onto it, the pilot fighting it all the way (updateHeli smokes it, and calls the crash when it gets there)
    h.spinOut(at, tau);
  }

  /** The cabin hits the road: up it goes, and — if there's a hole planned there — down goes the deck, and whatever's on it. */
  private crashImpact(): void {
    const c = this.crash;
    if (!c || c.down) return;
    c.down = true;
    const { audio } = this.ctx;
    this.particles.explosion(c.at, 7);
    this.particles.fire(c.at, 2.4, 1);
    audio.explosion(this.camera.position.distanceTo(c.at));
    this.shake = Math.min(1.6, this.shake + 0.9);
    // The helicopter goes to pieces on the road: the cabin burning where it hit, the rest flung on
    const h = this.heli;
    if (h && h.state === 'spin') {
      for (const piece of h.shatter()) {
        const cabin = piece.kind === 'cabin';
        if (cabin) piece.vel.multiplyScalar(0.15).setY(1.5);
        this.debris.add({
          obj: piece.obj,
          vel: piece.vel,
          spin: cabin ? piece.spin.multiplyScalar(0.3) : piece.spin,
          size: piece.size,
          fire: cabin ? 40 : piece.kind === 'tail' ? 6 : 0,
          smoke: cabin ? 40 : piece.kind === 'tail' ? 12 : 2
        });
      }
      this.heli = null;
      this.heliSound?.stop();
      this.heliSound = null;
    }
    if (!c.plan) return;
    this.collapse.open(c.plan, c.at);
    audio.giantFall();
  }

  /** The wreck's flight, and the road it brings down: if Ravi drives into the gap, down he goes too. */
  private updateCrash(dt: number): void {
    const c = this.crash;
    if (c) {
      c.t += dt;
      if (!c.down && c.t > c.tau + 0.5) this.crashImpact();
    }
    const p = this.player;
    if (this.phase === 'drive' && !this.fall && !this.jump && p.at.road === 'highway' && this.collapse.holeAt(p.position)) this.startFall();
    // Whoever's on it when it goes — or can't stop in time after — goes down with it
    if (this.collapse.anyOpen) {
      for (const car of this.traffic.take((t) => this.collapse.holeAt(t.position))) this.collapse.dropCar(car.kind === 'tanker' ? 'pickup' : car.kind, car.colour, car.position, car.yaw, car.vel);
    }
  }

  /** Over the edge of the hole: no road under him. */
  private startFall(): void {
    this.fall = { t: 0, vel: this.player.velocity.clone(), pitch: 0, down: false };
    this.ctx.audio.tyreSqueal(0.5);
    this.fail("THE ROAD WASN'T THERE", 'later');
  }

  /** Through the air with the speed he had, the nose going down, and into the ground eight metres under. */
  private updateFall(dt: number): void {
    const f = this.fall!;
    const p = this.player;
    f.t += dt;
    if (f.down) return;
    f.vel.y -= 9.8 * dt;
    f.vel.x *= 1 - dt * 0.3;
    f.vel.z *= 1 - dt * 0.3;
    p.position.addScaledVector(f.vel, dt);
    f.pitch = Math.min(0.9, f.pitch + dt * 1.1);
    if (p.position.y > 0.05) return;
    p.position.y = 0.05;
    f.down = true;
    f.vel.set(0, 0, 0);
    // Into the ground under the highway: that's him
    this.die();
    this.ctx.audio.carCrash(0, true);
    this.particles.dust(p.position, 4, 1.6);
    this.particles.sparks(p.position, StreetScene.tmpA.set(0, 1, 0), 24, 0);
    this.shake = 1.6;
    this.hurt = 1;
    for (let i = 0; i < 3 && this.cracks < 7; i++) {
      this.cracks++;
      this.crack(0.25 + Math.random() * 0.5, 0.2 + Math.random() * 0.4);
    }
  }

  /** The Civic as it falls: nose down, on top of where it was put. */
  private fallPose(): void {
    const f = this.fall!;
    this.civicRig.group.rotation.x -= f.pitch;
    this.headPitch = -0.35 * Math.min(1, f.t * 1.5);
  }

  /** How high what's under (x, z) is near the highway: the deck where it's still there, else the ground. */
  private floorAt(x: number, z: number): number {
    const p = this.player;
    const road = 'highway';
    const len = this.net.roads[road].length;
    let s = p.at.road === road ? p.at.s : 0;
    let f = this.net.sample(road, s);
    for (let i = 0; i < 2; i++) {
      s = THREE.MathUtils.clamp(s + (x - f.pos.x) * f.tangent.x + (z - f.pos.z) * f.tangent.z, 0, len);
      f = this.net.sample(road, s);
    }
    const la = (x - f.pos.x) * f.right.x + (z - f.pos.z) * f.right.z;
    if (la < STREET.deck.far || la > STREET.deck.outer) return 0;
    if (this.collapse.holeAt(StreetScene.tmpC.set(x, f.pos.y, z))) return 0;
    return f.pos.y;
  }

  /** One of the gunner's rounds: into the car, past it, or through the glass in front of Ravi. */
  private heliShot(): void {
    const h = this.heli!;
    const { audio } = this.ctx;
    const muzzle = h.muzzle(new THREE.Vector3());
    h.gunner.flashMuzzle();
    audio.enemyGunshot(this.camera.position.distanceTo(muzzle));
    this.particles.muzzleFlash(muzzle, StreetScene.tmpA.copy(this.camera.position).sub(muzzle).normalize());
    const hit = Math.random() < 0.7;
    const at = StreetScene.tmpB.copy(this.camera.position);
    if (hit) {
      at.x += (Math.random() - 0.5) * 1.4;
      at.y -= 0.2 + Math.random() * 0.5;
      at.z += (Math.random() - 0.5) * 1.4;
      this.hp = Math.max(0, this.hp - HELI_ROUND);
      this.hurt = 1;
      this.shake = Math.min(1, this.shake + 0.15);
      if (this.cracks < 6 && Math.random() < 0.18) {
        this.cracks++;
        this.crack(0.25 + Math.random() * 0.5, 0.25 + Math.random() * 0.35);
      }
      audio.ricochet(1.5);
      if (this.hp <= 0) {
        // Hit, and the car's out of control: he dies the way he would going into a car — out through the windscreen
        this.eject(Math.max(22, this.player.speed), 'THE HELICOPTER GOT YOU');
        return;
      }
    } else {
      at.x += (Math.random() - 0.5) * 7;
      at.y -= Math.random() * 2;
      at.z += (Math.random() - 0.5) * 7;
      audio.bulletWhiz();
    }
    this.particles.tracer(muzzle, at, 0xffe0b0);
  }

  /**
   * Ravi's AK, while a helicopter is up: the mouse turns his head, the
   * trigger fires, thirty to a magazine. Rounds into the cabin count; ten
   * and it goes down.
   */
  private updateRifle(dt: number): void {
    const { input, audio } = this.ctx;
    const r = this.rifle;
    // The rifle's retired: a helicopter's the pistol's, out of the window, on the sights
    const armed = false as boolean;
    r.stow += ((armed ? 0 : 1) - r.stow) * Math.min(1, dt * (armed ? 6 : 4));
    if (r.stow > 0.995) r.stow = 1;
    // His own arms off the wheel while the rifle's up: the viewmodel's are his
    // arms then — the right on the rifle, the left keeping his hold on the
    // wheel from his own shoulder, until it comes over to reload
    const away = r.stow < 0.6;
    if (this.driverRig && away !== this.armsAway) {
      this.armsAway = away;
      for (const side of ['l', 'r']) this.driverRig.bones.get(`upperarm_${side}`)?.scale.setScalar(away ? 0.001 : 1);
    }
    const hold = this.wheelGrip?.hold('l');
    if (this.driverRig && hold) {
      const root = this.driverRig.root;
      root.updateWorldMatrix(true, false);
      r.restLeftHand(root, hold.grip, hold.shoulder.clone().applyMatrix4(root.matrixWorld));
    }
    const { dx, dy } = input.consumeMouseDelta();
    if (this.phase === 'drive') {
      // The mouse is his head, the whole drive: look round the car, out of the windows, behind
      if (!input.pointerLocked && (input.mouseHeld || input.rightHeld)) input.requestPointerLock();
      this.lookIdle = Math.abs(dx) + Math.abs(dy) > 0.5 ? 0 : this.lookIdle + dt;
      // (leaning out, round to his left he can turn right back along the car)
      this.headYaw = THREE.MathUtils.clamp(this.headYaw - dx * 0.0021, -LOOK_YAW, LOOK_YAW + LEAN_LOOK_BACK * smooth(this.leanK));
      this.headPitch = THREE.MathUtils.clamp(this.headPitch - dy * 0.0021, LOOK_DOWN, LOOK_UP);
      // Not fighting, and the mouse left alone a while: his eyes drift back to the road
      if (!armed && this.leanK < 0.02 && this.lookIdle > 1.8) {
        this.headYaw *= Math.max(0, 1 - dt * 1.6);
        this.headPitch *= Math.max(0, 1 - dt * 1.6);
      }
    } else if (this.wreck) {
      // Going over: eyes front (his arms and everything in the car flying round him), his head knocked
      // about; down on the roof and slowing, it comes round to his window, the road ahead and the boss going away down it
      const w = this.wreck;
      const rolling = !w.down || Math.hypot(w.vel.x, w.vel.z) > 7;
      const knock = rolling ? 1 : Math.max(0, 1 - w.stillT * 1.5);
      const t = w.t;
      const nYaw = (Math.sin(t * 13.1) * 0.13 + Math.sin(t * 7.3 + 1) * 0.08) * knock;
      const nPitch = (Math.sin(t * 11.7 + 2) * 0.1 + Math.sin(t * 5.1) * 0.07) * knock;
      // (eyes a little down while it rolls: the cabin, his arms, everything in it going round)
      const rate = rolling ? 7 : 1.6;
      this.headYaw += (nYaw - this.headYaw) * Math.min(1, dt * rate);
      this.headPitch += ((rolling ? -0.3 : -0.08) + nPitch - this.headPitch) * Math.min(1, dt * rate);
      // Then round onto the boss (the camera puts his eyes on him: see updateCamera)
      this.wreckLookK = rolling ? 0 : Math.min(1, this.wreckLookK + dt * 0.8);
    } else {
      this.headYaw *= Math.max(0, 1 - dt * 3);
      this.headPitch *= Math.max(0, 1 - dt * 3);
    }
    // No crosshair: out of the window it's the pistol's sights. With a helicopter up, a reminder how
    const heliHint = this.heliUp && this.leanK < 0.5;
    const hint = !input.pointerLocked ? 'CLICK — MOUSE TO LOOK AROUND' : 'HOLD RIGHT MOUSE — LEAN OUT — SHOOT IT DOWN ON THE SIGHTS';
    if (this.combatHint.textContent !== hint) this.combatHint.textContent = hint;
    this.combatHint.classList.toggle('show', this.phase === 'drive' && (!input.pointerLocked || heliHint));
    this.crossEl.classList.toggle('on', false);
    const fake = { sprinting: false, currentSpeed: 0, crouching: false, bob: { phase: 0, amount: 0 } } as unknown as FPSPlayer;
    r.update(dt, fake, dx, dy, false);
    this.rifleCd -= dt;
    if (!armed || r.stow > 0.2 || r.reloading) {
      input.consumeClick();
      return;
    }
    if (this.ammo <= 0) {
      if (r.startReload()) audio.magOut();
      return;
    }
    if (!input.mouseHeld || !input.pointerLocked || this.rifleCd > 0) return;
    this.rifleCd = 0.1;
    this.ammo--;
    r.fire();
    audio.playerRifleShot();
    this.shake = Math.min(0.5, this.shake + 0.04);
    // Down the middle of his view, give or take what one hand can hold on a rifle
    const cam = this.camera;
    cam.updateMatrixWorld(true);
    const o = StreetScene.tmpA.setFromMatrixPosition(cam.matrixWorld);
    const dir = StreetScene.tmpB.set(0, 0, -1).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    dir.x += (Math.random() - 0.5) * 0.02;
    dir.y += (Math.random() - 0.5) * 0.02;
    dir.normalize();
    let end = o.clone().addScaledVector(dir, 160);
    const cop = this.rayOfficer(o, dir, 160);
    if (cop) {
      end = cop.at;
      this.shootOfficer(cop.off, cop.at, dir, cop.part);
    }
    const h = this.heli;
    if (h && (h.state === 'in' || h.state === 'fight')) {
      const c = h.centre(StreetScene.tmpC);
      const ray = new THREE.Ray(o, dir);
      const hitP = new THREE.Vector3();
      if (!cop && ray.intersectSphere(new THREE.Sphere(c, 2.5), hitP)) {
        end = hitP;
        this.hitHeli(h, hitP, dir, o);
      }
    }
    this.particles.tracer(r.muzzleWorld(new THREE.Vector3()), end, 0xffe6b0);
  }

  /** A round into the helicopter's cabin, the rifle's or the pistol's: ten and it goes down. */
  private hitHeli(h: Helicopter, at: THREE.Vector3, dir: THREE.Vector3, from: THREE.Vector3): void {
    h.hp--;
    this.particles.sparks(at, StreetScene.tmpC.copy(dir).negate(), 9);
    this.ctx.audio.armourHit(from.distanceTo(at));
    this.hitMark = 1;
    if (h.hp <= 0) {
      const right = this.net.sample(this.player.at.road, this.player.at.s).right;
      const side = Math.sign((h.group.position.x - this.player.position.x) * right.x + (h.group.position.z - this.player.position.z) * right.z) || 1;
      this.shootDown(h, side > 0 ? 1 : -1);
      this.heliDown();
    }
  }

  // ---------------------------------------------------- the finger, the window

  /**
   * T: the finger, the left hand still on the wheel. Right button held: the
   * left hand off the wheel for the pistol, him leaning out of the window
   * with it, the right hand driving; left button fires it.
   */
  private updateHands(dt: number): void {
    const { input, audio } = this.ctx;
    const drive = this.phase === 'drive' && !this.fall;
    // Looking right, across the car: back in his seat to aim out of the passenger side (leant out of
    // his own window he'd be twisted round with his arm behind his head); looking ahead or left, out he goes
    const outWant = this.headYaw > -0.3 ? 1 : this.headYaw < -0.6 ? 0 : this.outK > 0.5 ? 1 : 0;
    this.outK = THREE.MathUtils.clamp(this.outK + (outWant ? 1 : -1) * (dt / 0.35), 0, 1);
    this.sway.update(dt, drive && (this.leanK > 0.9 || (this.combat && this.rifle.stow < 0.3)));
    // The rifle's arms have to be his again before he can lean out (they're hidden while it's up)
    const want = drive && input.rightHeld && input.pointerLocked && !this.armsAway;
    this.leanK = THREE.MathUtils.clamp(this.leanK + (want ? dt / 0.5 : -dt / 0.4), 0, 1);
    if (!this.driverRig) this.leanK = 0;
    if (this.leanK < 0.001) this.pistol.visible = false;
    // The finger. Leant out of his window with the pistol (or leaning out with the finger already up), it goes out
    // of the window too, beside the gun, and stays there until he's back in: then down onto the wheel
    const leantOut = drive && this.leanK > 0.5 && this.outK > 0.5;
    if (input.wasPressed('KeyT') && drive && !this.armsAway) {
      if (leantOut) this.flipOut = true;
      else if (this.leanK < 0.05) this.flipT = 0;
    }
    if (leantOut && this.flipT >= 0 && this.flipT < FLIP_T - 0.35) this.flipOut = true;
    if (this.flipOut && (!leantOut || this.armsAway)) {
      this.flipOut = false;
      // Back in: the hand comes in off the sill and down onto the wheel together
      this.flipT = FLIP_T - 0.35;
    }
    if (this.flipOut) this.flipT = this.flipT < 0 ? 0 : Math.min(this.flipT, 1.0);
    this.flipOutK = THREE.MathUtils.clamp(this.flipOutK + (this.flipOut ? dt / 0.3 : -dt / 0.35), 0, 1);
    if (this.flipT >= 0) {
      this.flipT += dt;
      if (this.flipT >= FLIP_T || this.armsAway) this.flipT = -1;
    }
    // ---- The pistol
    this.pistolKick = Math.max(0, this.pistolKick - dt * 8);
    this.pistolCd -= dt;
    if (this.pistolReload > 0) {
      this.pistolReload -= dt;
      if (this.pistolReload <= 0) {
        this.pistolAmmo = PISTOL_MAG;
        audio.magIn();
      }
    }
    if (this.leanK < 0.97 || this.pistolReload > 0 || !input.mouseHeld || !input.pointerLocked || this.pistolCd > 0) return;
    if (this.pistolAmmo <= 0) {
      this.pistolReload = 1.15;
      audio.magOut();
      return;
    }
    this.pistolCd = 0.14;
    this.pistolAmmo--;
    this.pistolKick = 1;
    audio.playerGunshot();
    this.shake = Math.min(0.7, this.shake + 0.1);
    const cam = this.camera;
    const o = cam.getWorldPosition(new THREE.Vector3());
    const dir = cam.getWorldDirection(new THREE.Vector3());
    // One arm, out of a car doing ninety: it wanders a little
    dir.x += (Math.random() - 0.5) * 0.016;
    dir.y += (Math.random() - 0.5) * 0.016;
    dir.z += (Math.random() - 0.5) * 0.016;
    dir.normalize();
    const muzzle = this.pistolMuzzle(new THREE.Vector3());
    this.particles.muzzleFlash(muzzle, dir);
    const end = this.pistolHit(o, dir);
    this.particles.tracer(muzzle, end, 0xffe6b0);
    if (this.pistolAmmo <= 0) {
      this.pistolReload = 1.15;
      audio.magOut();
    }
  }

  /** Where a ray first meets a car's box (its pose, half width, half length): the distance, or null. */
  private rayCar(o: THREE.Vector3, dir: THREE.Vector3, pos: THREE.Vector3, yaw: number, hw: number, hl: number): number | null {
    const c = Math.cos(-yaw);
    const sn = Math.sin(-yaw);
    const ox = o.x - pos.x;
    const oz = o.z - pos.z;
    const lo = StreetScene.tmpA.set(ox * c + oz * sn, o.y - pos.y, -ox * sn + oz * c);
    const ld = StreetScene.tmpB.set(dir.x * c + dir.z * sn, dir.y, -dir.x * sn + dir.z * c);
    const ray = new THREE.Ray(lo, ld);
    const hit = ray.intersectBox(new THREE.Box3(new THREE.Vector3(-hw, 0, -hl), new THREE.Vector3(hw, 1.45, hl)), StreetScene.tmpC);
    return hit ? hit.distanceTo(lo) : null;
  }

  /**
   * One of his pistol rounds, from his eye down `dir`: the helicopter, the
   * boss's man at his window (back in he goes, his volley with him), the
   * boss's car, the cop's, or the traffic (a few in one and it spins out).
   * Returns where it ended up.
   */
  private pistolHit(o: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
    const { audio } = this.ctx;
    const FAR = 170;
    let best = FAR;
    let what: 'heli' | 'man' | 'trunk' | 'dead' | 'boss' | 'cop' | 'traffic' | null = null;
    let carId = -1;
    const ray = new THREE.Ray(o, dir);
    const tmp = new THREE.Vector3();
    const h = this.heli;
    if (h && (h.state === 'in' || h.state === 'fight')) {
      if (ray.intersectSphere(new THREE.Sphere(h.centre(new THREE.Vector3()), 2.5), tmp)) {
        best = tmp.distanceTo(o);
        what = 'heli';
      }
    }
    const man = this.passenger;
    let manT: number | null = null;
    // (only with his window down: it's armoured glass)
    if (!this.manDead && this.swapT < 0 && man.root.visible && this.winK > 0.5) {
      const chest = man.chest.getWorldPosition(new THREE.Vector3());
      if (ray.intersectSphere(new THREE.Sphere(chest, 0.55), tmp) && tmp.distanceTo(o) < best) {
        best = tmp.distanceTo(o);
        what = 'man';
        manT = best;
      }
    }
    // The one in the boot with his bucket; the dead one hung out of the window
    const at = (e: Enemy, r: number, as: 'trunk' | 'dead'): void => {
      const chest = e.chest.getWorldPosition(new THREE.Vector3());
      if (ray.intersectSphere(new THREE.Sphere(chest, r), tmp) && tmp.distanceTo(o) < best) {
        best = tmp.distanceTo(o);
        what = as;
        manT = best;
      }
    };
    if (this.trunkMan.exposed) at(this.trunkMan.man, 0.42, 'trunk');
    if (this.hanging) at(this.hanging.man, 0.42, 'dead');
    const him = what;
    const tryCar = (pos: THREE.Vector3, yaw: number, hw: number, hl: number, kind: 'boss' | 'cop' | 'traffic', id = -1): void => {
      if (pos.distanceTo(o) > FAR + 5) return;
      const d = this.rayCar(o, dir, pos, yaw, hw, hl);
      if (d !== null && d < best && d > 0.5) {
        best = d;
        what = kind;
        carId = id;
      }
    };
    tryCar(this.boss.car.position, this.boss.car.yaw, this.boss.car.halfWidth, this.boss.car.halfLength, 'boss');
    tryCar(this.cop.car.position, this.cop.car.yaw, this.cop.car.halfWidth, this.cop.car.halfLength, 'cop');
    for (const c of this.traffic.cars) tryCar(c.position, c.yaw, c.halfWidth, c.halfLength, 'traffic', c.id);
    // He's leaning out of the boss's car, so a round that finds him has usually clipped the car's
    // box on the way (it's only a box): him, if he's no further in than the car is long
    if (manT !== null && (what as string | null) === 'boss' && manT - best < 2.5) {
      best = manT;
      what = him;
    }
    // An officer at the roadblock, nearer than anything else it'd hit
    const cop = this.rayOfficer(o, dir, best);
    if (cop) {
      this.shootOfficer(cop.off, cop.at, dir, cop.part);
      return cop.at;
    }
    const end = o.clone().addScaledVector(dir, best);
    if (!what) return end;
    const back = StreetScene.tmpC.copy(dir).negate();
    const dist = o.distanceTo(end);
    switch (what as string) {
      case 'heli':
        this.hitHeli(h!, end, dir, o);
        break;
      case 'man':
        this.killBossMan(end, dir);
        break;
      case 'trunk':
        // Down he goes, the lid with him, and what's left in the bucket over the road
        this.particles.bloodSpray(end, dir, true, end.y - 1.2);
        this.trunkMan.hit();
        this.oilCd = 16 + Math.random() * 12;
        this.hitMark = 1;
        audio.killConfirm();
        break;
      case 'dead':
        this.particles.bloodSpray(end, dir, false, end.y - 1);
        this.hitMark = 0.6;
        break;
      default: {
        // Into a car: sparks off the body, now and then the glass
        this.particles.sparks(end, back, 10);
        if (Math.random() < 0.35) {
          this.particles.glassShards(end, dir, end.y - 1.2);
          audio.glassShatter(dist);
        } else audio.ricochet(dist);
        this.hitMark = 0.6;
        if (carId >= 0) {
          const n = (this.trafficHits.get(carId) ?? 0) + 1;
          this.trafficHits.set(carId, n);
          if (n === SPINOUT_HITS) {
            // A tyre, or the driver's nerve: it spins out across the lanes
            const side = Math.random() < 0.5 ? -1 : 1;
            const c = this.traffic.cars.find((q) => q.id === carId);
            if (c) {
              const imp = new THREE.Vector3(Math.cos(c.yaw) * side * 6, 0, -Math.sin(c.yaw) * side * 6);
              this.traffic.hit(carId, imp, side * 3.2);
              this.particles.tyreSmoke(c.position, StreetScene.tmpA.set(0, 1, 0), 2);
              audio.tyreSqueal(1.2, dist);
            }
          }
        }
      }
    }
    return end;
  }

  // ------------------------------------------------------- the ramp, the jump

  /** A ramp dropped in one of the lanes running into the hole, its lip a few metres short of the broken edge. */
  private spawnRamp(plan: HolePlan): void {
    this.clearRamp();
    const lanes = this.net.roads.highway.lanes.filter((l) => l.dir === 1 && l.offset - 1.0 > plan.lo && l.offset + 1.0 < Math.min(plan.hi, STREET.deck.edge));
    if (!lanes.length) return;
    const lane = lanes[Math.floor(Math.random() * lanes.length)];
    const R = highwayRamp();
    const s = plan.s - HOLE_HALF - 5 - R.length;
    const f = this.net.sample('highway', s);
    const origin = f.pos.clone().addScaledVector(f.right, lane.offset);
    const fwd = new THREE.Vector3(f.tangent.x, 0, f.tangent.z).normalize();
    const right = new THREE.Vector3(f.right.x, 0, f.right.z).normalize();
    R.group.position.copy(origin);
    R.group.rotation.y = Math.atan2(-fwd.x, -fwd.z);
    R.group.scale.setScalar(0.001);
    this.scene.add(R.group);
    this.ramp = { ...R, origin, fwd, right, pop: 0, s };
    this.onRamp = 0;
    // The traffic in its lane: short of it until the road goes, then up it and off
    this.traffic.ramp = { road: 'highway', s0: s, len: R.length, height: R.height, d: lane.offset, open: false };
    // Nobody stopped on it, or queued in front of it
    this.traffic.clear('highway', s - 40, plan.s + HOLE_HALF);
  }

  private clearRamp(): void {
    if (!this.ramp) return;
    this.ramp.group.removeFromParent();
    this.ramp = null;
    this.traffic.ramp = null;
    this.onRamp = 0;
  }

  /** The ramp popping up out of the road, riding up it, off the lip, and gone once he's well past. */
  private updateRamp(dt: number): void {
    // The cars that went off the end: up, over, and all the way down
    for (const l of this.traffic.launches.splice(0)) {
      this.collapse.launchCar(l.kind === 'tanker' ? 'pickup' : l.kind, l.colour, l.position, l.yaw, l.pitch, l.vel);
      const d = this.camera.position.distanceTo(l.position);
      this.ctx.audio.carWhoosh(d);
      this.ctx.audio.carScrape(d);
      this.particles.sparks(l.position, StreetScene.tmpA.set(0, 1, 0), 16);
    }
    const R = this.ramp;
    if (!R) return;
    if (this.traffic.ramp) this.traffic.ramp.open = this.collapse.anyOpen;
    if (R.pop < 1) {
      if (R.pop === 0) {
        const mid = R.origin.clone().addScaledVector(R.fwd, R.length * 0.5);
        this.particles.dust(mid, 3, 1.2);
        this.particles.sparks(mid, StreetScene.tmpA.set(0, 1, 0), 20);
        this.ctx.audio.stomp(this.camera.position.distanceTo(mid));
      }
      R.pop = Math.min(1, R.pop + dt * 2.8);
      // Up with a little overshoot
      const t = R.pop;
      const k = 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
      R.group.scale.set(1, Math.max(0.001, k), 1);
    }
    const p = this.player;
    if (p.at.road === 'highway' && p.at.s > R.s + 260) {
      this.clearRamp();
      return;
    }
    if (this.jump || this.fall || this.phase !== 'drive') {
      this.onRamp = 0;
      return;
    }
    // Where he is against it: along it from its low edge, across it from its middle
    const rx = p.position.x - R.origin.x;
    const rz = p.position.z - R.origin.z;
    const al = rx * R.fwd.x + rz * R.fwd.z;
    const la = rx * R.right.x + rz * R.right.z;
    const across = Math.abs(la) < R.halfWidth + 0.35 && Math.abs(p.position.y - R.origin.y) < 2;
    if (across && al > -0.2 && al < R.length && p.speed > 3) {
      this.onRamp = Math.max(0, al) / R.length;
      return;
    }
    // Off the lip
    if (this.onRamp > 0.6 && across && al >= R.length) this.launch();
    this.onRamp = 0;
  }

  /** Off the lip at the speed he had, up at the ramp's angle — and the world goes slow. */
  private launch(): void {
    const p = this.player;
    const R = this.ramp!;
    const ang = Math.atan2(R.height, R.length);
    const v = Math.max(8, p.speed);
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    p.position.y += R.height;
    this.jump = { vel: new THREE.Vector3(fx * v * Math.cos(ang), v * Math.sin(ang), fz * v * Math.cos(ang)), pitch: ang, t: 0 };
    this.onRamp = 0;
    this.slowmo = SLOWMO;
    this.shake = Math.max(this.shake, 0.5);
    const lip = R.origin.clone().addScaledVector(R.fwd, R.length).setY(R.origin.y + R.height);
    this.particles.sparks(lip, StreetScene.tmpA.set(0, 1, 0), 40);
    this.ctx.audio.carWhoosh(0);
    this.ctx.audio.carScrape(0);
  }

  /** In the air: gravity, the nose following the arc, a touch of steer, and down — on the far side, or into the hole. */
  private updateJump(dt: number, input: DriveInput | null): void {
    const j = this.jump!;
    const p = this.player;
    j.t += dt;
    // He's still got the wheel: a little turn in the air
    const turn = -(input?.steer ?? 0) * 0.3 * dt;
    p.yaw += turn;
    const c = Math.cos(turn);
    const sn = Math.sin(turn);
    const vx = j.vel.x;
    j.vel.x = vx * c + j.vel.z * sn;
    j.vel.z = -vx * sn + j.vel.z * c;
    j.vel.y -= 9.8 * dt;
    p.position.addScaledVector(j.vel, dt);
    p.velocity.set(j.vel.x, 0, j.vel.z);
    const horiz = Math.hypot(j.vel.x, j.vel.z);
    j.pitch += (Math.atan2(j.vel.y, horiz) * 0.7 - j.pitch) * Math.min(1, dt * 2.5);
    // Where that is on the highway
    const f = this.net.sample('highway', p.at.s);
    p.at.s += (p.position.x - f.pos.x) * f.tangent.x + (p.position.z - f.pos.z) * f.tangent.z;
    const f2 = this.net.sample('highway', p.at.s);
    p.at.d = (p.position.x - f2.pos.x) * f2.right.x + (p.position.z - f2.pos.z) * f2.right.z;
    if (j.vel.y > 0) return;
    const deck = f2.pos.y;
    const floor = this.floorAt(p.position.x, p.position.z);
    if (floor > 0.5 && p.position.y <= floor) {
      this.land(horiz);
      return;
    }
    // Short of the far side: down past the broken edge, and all the way down
    if (p.position.y < deck - 0.5 || p.position.y < 0.1) {
      this.jump = null;
      this.fall = { t: 0, vel: j.vel.clone(), pitch: 0, down: false };
      this.ctx.audio.tyreSqueal(0.5);
      this.fail("SO CLOSE — THE ROAD WASN'T THERE", 'later');
    }
  }

  /** Down on the far side: a hard landing, sparks off the sump, and on he drives. */
  private land(speed: number): void {
    const p = this.player;
    const yaw = p.yaw;
    const vy = this.jump?.vel.y ?? -8;
    const pitch = this.jump?.pitch ?? 0;
    this.jump = null;
    // The suspension: slammed down by how fast it came down, the nose first if it was nose-down
    const S = this.susp;
    S.on = true;
    S.t = 0;
    S.y = 0;
    S.vy = -Math.min(3.2, Math.abs(vy) * 0.32);
    S.p = Math.min(0, pitch) * 0.5;
    S.vp = -1.6 - Math.max(0, -pitch) * 2.5;
    S.r = 0;
    S.vr = (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.5);
    p.place({ road: 'highway', s: p.at.s, d: p.at.d }, speed);
    p.yaw = yaw;
    p.velocity.set(-Math.sin(yaw) * speed, 0, -Math.cos(yaw) * speed);
    this.slowmo = Math.min(this.slowmo, 0.35);
    this.shake = Math.max(this.shake, 1.3);
    this.damage = Math.min(99, this.damage + 6);
    this.ctx.audio.carCrash(0, false);
    const at = p.position;
    this.particles.sparks(at, StreetScene.tmpA.set(0, 1, 0), 36, at.y);
    this.particles.dust(at, 3, 1.4);
    this.particles.tyreSmoke(at, StreetScene.tmpA.set(0, 1, 0), 2);
  }

  /** The slow motion's look: the colour drained a little, bars top and bottom. */
  private slowLook(on: boolean): void {
    if (on === this.slowFx) return;
    this.slowFx = on;
    const canvas = this.ctx.engine.renderer.domElement;
    canvas.style.transition = 'filter 0.35s';
    canvas.style.filter = on ? 'saturate(0.55) contrast(1.15) brightness(1.06)' : '';
    if (this.phase === 'drive') this.letterbox.classList.toggle('open', !on);
  }

  /** It's going down: the fight is over. */
  private heliDown(): void {
    this.heliIndex++;
    this.combat = false;
    this.hp = Math.min(RAVI_HP, this.hp + 35);
    // A breather before the passenger's back at the window
    this.volleyCd = 6;
    const plan = this.crash?.plan;
    if (plan) {
      // Where it's coming down, the road goes: get over
      const dodge = plan.side > 0 ? 'KEEP LEFT' : 'KEEP RIGHT';
      this.setObjective(this.ramp ? `HELICOPTER DOWN — THE ROAD'S GOING! ${dodge}, OR HIT THE RAMP!` : `HELICOPTER DOWN — THE ROAD'S GOING, ${dodge}!`);
      setTimeout(() => {
        if (this.phase === 'drive') this.setObjective('STAY ON THE BOSS');
      }, 7000);
    } else this.setObjective('HELICOPTER DOWN — STAY ON THE BOSS');
    this.heliBar.classList.remove('on');
    // (back on Ravi's tail: updateDrive keeps his gap from here)
    this.ctx.audio.killConfirm();
  }

  // ------------------------------------------------------------- the world

  /** Brake lights, the cop's light bar, the boss's lamps. */
  private lamps(): void {
    const p = this.player;
    if (this.phase !== 'airport' && this.phase !== 'done') {
      this.civicRig.brakelights.emissiveIntensity = p.braking ? 2.4 : 0.25;
      this.bossRig.brakelights.emissiveIntensity = this.boss.car.braking ? 2.4 : 0.25;
      this.police.brakelights.emissiveIntensity = this.cop.car.braking ? 2.4 : 0.25;
    }
    // Red, blue, red, blue — a double flash each side
    if (this.copChasing) {
      const ph = (this.lightT * 2.2) % 1;
      const flash = (a: number): number => (Math.sin(ph * 2 * Math.PI * 4) > 0 && ((ph - a + 1) % 1) < 0.5 ? 3 : 0);
      this.police.lightRed.emissiveIntensity = flash(0);
      this.police.lightBlue.emissiveIntensity = flash(0.5);
    } else {
      this.police.lightRed.emissiveIntensity = 0;
      this.police.lightBlue.emissiveIntensity = 0;
    }
  }

  /** Tyre smoke, a smoking engine once he's hurt the car, the fly-by whooshes. */
  private effects(dt: number): void {
    const p = this.player;
    const dir = StreetScene.tmpA.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
    if (p.slide > 0.35 && Math.abs(p.speed) > 6 && this.phase !== 'airport') {
      const back = StreetScene.tmpB.copy(p.position).addScaledVector(dir, -1.4).setY(p.position.y + 0.3);
      this.particles.tyreSmoke(back, StreetScene.tmpC.copy(dir).negate(), p.slide);
    }
    for (const car of [this.boss.car, this.cop.car]) {
      if (car.slide > 0.45 && Math.abs(car.speed) > 6) {
        const f = StreetScene.tmpB.set(-Math.sin(car.yaw), 0, -Math.cos(car.yaw));
        const back = StreetScene.tmpC.copy(car.position).addScaledVector(f, -1.5).setY(car.position.y + 0.3);
        this.particles.tyreSmoke(back, f.negate(), car.slide * 0.8);
      }
    }
    if (this.damage > 55 && Math.random() < dt * (4 + this.damage * 0.1)) {
      const g = this.civicRig.group;
      const bonnet = StreetScene.tmpB.set(0, 1.05, -1.4).applyQuaternion(g.quaternion).add(g.position);
      this.particles.exhaust(bonnet, StreetScene.tmpC.set(0, 1, 0));
    }
    // Fly-bys: a car going past within a lane's width, quickly
    if (this.phase === 'drive' || this.phase === 'intro') {
      for (const c of this.traffic.cars) {
        const rx = c.position.x - p.position.x;
        const rz = c.position.z - p.position.z;
        const along = rx * dir.x + rz * dir.z;
        const lat = Math.abs(rx * dir.z - rz * dir.x);
        const prev = this.passing.get(c.id);
        if (Math.abs(along) < 30 && lat < 4) {
          if (prev !== undefined && prev > 0 && along <= 0 && Math.abs(p.speed - c.speed) > 12) this.ctx.audio.carWhoosh(lat);
          this.passing.set(c.id, along);
        } else this.passing.delete(c.id);
      }
    }
  }

  private sound(): void {
    const p = this.player;
    const driving = this.phase !== 'airport' && this.phase !== 'done';
    this.engine?.setSpeed(driving ? Math.abs(p.speed) : this.civicStoppedAt < 0 ? this.civicV : 0, driving ? Math.max(0, p.throttleNow) : 0.3);
    this.tyres?.set(driving && this.shot === 'chase' ? p.slide : 0);
    if (this.siren) {
      const copPos = this.police.group.position;
      this.siren.setDistance(this.camera.position.distanceTo(copPos));
    }
  }

  // ---------------------------------------------------------------- camera

  private updateCamera(dt: number): void {
    const cam = this.camera;
    // Thrown out of the car: the ragdoll's death camera has the shot
    if (this.shot === 'eject') return;
    const p = this.player;
    let fov = 68;
    switch (this.shot) {
      case 'chase': {
        // Ravi's own eyes, in the driver's seat — steady: the car leans and
        // lurches round him, his head doesn't. He looks where the car's going,
        // holding his gaze down the road against the first fifth of a swerve
        // (and, with a helicopter up, where the mouse puts his eyes)
        this.eyeSteady(cam.position);
        const k = clamp01(Math.abs(p.speed) / 50);
        const fr = this.net.sample(p.at.road, p.at.s + 10);
        const off = wrapAngle(p.yaw - Math.atan2(-fr.tangent.x, -fr.tangent.z));
        // Steering turns the view with the car; spun right round, he goes with it entirely
        const want = THREE.MathUtils.clamp(-off * 0.2 * clamp01((1.1 - Math.abs(off)) / 0.4), -0.15, 0.15);
        this.headSteady += (want - this.headSteady) * Math.min(1, dt * 10);
        this.lookSteady(this.headSteady + this.headYaw + this.sway.yaw, this.headPitch + this.sway.pitch, this.lookAt);
        // Leaning out with the pistol: his eyes go where his head's gone, out of the window, looking the same way
        const lean = smooth(this.leanK) * smooth(this.outK);
        const head = this.driverRig?.bones.get('head');
        if (lean > 0 && head) {
          const at = head.getWorldPosition(StreetScene.tmpA).add(StreetScene.tmpB.set(-0.16, 0.07, 0.02).applyQuaternion(this.civicRig.group.quaternion));
          const off = at.sub(cam.position).multiplyScalar(lean);
          cam.position.add(off);
          this.lookAt.add(off);
        }
        // Into the wheel: there in a tenth of a second, back off it a little, and down on it again
        if (this.smash) {
          const t = this.smash.t;
          const k = t < 0.11 ? smooth(t / 0.11) : t < 0.42 ? 1 - 0.3 * Math.sin(((t - 0.11) / 0.31) * Math.PI) : Math.min(1, 0.94 + (t - 0.42) * 0.06);
          if (!this.smash.hit && t >= 0.11) {
            this.smash.hit = true;
            this.ctx.audio.punchImpact(true);
            this.hurt = 1;
            this.shake = Math.max(this.shake, 1.4);
          }
          const off = StreetScene.tmpA.set(0, -0.2 * k, -0.33 * k).applyQuaternion(this.civicRig.group.quaternion);
          cam.position.add(off);
          this.lookAt.add(off);
          this.lookAt.y -= 4.5 * k;
        }
        // The landing's jolt through the seat: he goes down with the car and comes up with it, the view nodding with the nose
        if (this.susp.on) {
          // Where the bounce takes his eyes: the body's pitched and rolled about the axles and dropped,
          // and he goes with it (sat 0.4 m back of the pivot, nose-down throws him forward, not just down)
          const S = this.susp;
          const seat = this.civicRig.seat;
          const pivotY = this.civicRig.body.position.y - Math.min(0.07, S.y);
          const eye = StreetScene.tmpB.set(seat.hip.x, seat.hip.y + 0.68 - pivotY, seat.hip.z + 0.06);
          const moved = StreetScene.tmpC.copy(eye).applyEuler(StreetScene.tmpE.set(S.p, 0, S.r)).add(StreetScene.tmpA.set(0, Math.min(0.07, S.y), 0));
          const delta = moved.sub(eye).applyQuaternion(this.civicRig.group.quaternion);
          cam.position.add(delta);
          this.lookAt.add(delta);
          this.lookAt.y += S.p * 7;
        }
        fov = 74 + 8 * k + (this.jump ? 12 : 0);
        // On its roof and still: his eyes settle on the boss going away, the view closing in on him,
        // his head lolled toward the window
        // His head thrown about with the car going over
        if (this.wreck && (!this.wreck.down || this.wreck.stillT < 0.6)) {
          const t = this.wreck.t;
          const a = this.wreck.down ? 0.02 : 0.05;
          cam.position.add(StreetScene.tmpA.set(Math.sin(t * 17.3) * a, Math.sin(t * 13.9 + 1) * a, Math.sin(t * 11.1 + 2) * a * 0.6));
        }
        if (this.wreck) {
          // Wide while it rolls, the whole cabin in view; then his eyes come round onto the boss going away, the view closing in on him
          const lk = smooth(this.wreckLookK);
          fov = 92 - 40 * lk;
          if (lk > 0) {
            const b = this.boss.car.position;
            this.lookAt.lerp(StreetScene.tmpB.set(b.x, b.y + 0.8, b.z), lk);
          }
        }
        if (this.wreck?.down) {
          const settle = Math.min(1, this.wreck.stillT / 1.2);
          const off = StreetScene.tmpA.set(-0.12 * settle, 0, 0).applyQuaternion(this.civicRig.group.quaternion);
          cam.position.add(off);
          this.lookAt.add(off);
        }
        break;
      }
      case 'roadside': {
        // On the kerb, watching them come and go by
        const L = this.level;
        const at = this.net.point({ road: 'city', s: L.start.civic.s + 70, d: L.roads.city.samples[0].halfRight - 0.6 }, StreetScene.tmpA);
        cam.position.set(at.x, at.y + 0.9, at.z);
        const tgt = this.phaseT < 1.2 ? this.boss.car.position : p.position;
        this.lookAt.lerp(StreetScene.tmpB.copy(tgt).setY(tgt.y + 0.9), this.phaseT < 0.05 ? 1 : Math.min(1, dt * 6));
        fov = 55;
        break;
      }
      case 'cabin': {
        // The passenger seat, on him
        const g = this.police.group;
        g.updateMatrixWorld(true);
        cam.position.set(0.62, 1.2, 0.3).applyMatrix4(g.matrixWorld);
        this.lookAt.set(-0.36, 1.03, -0.32).applyMatrix4(g.matrixWorld);
        fov = 64;
        break;
      }
      case 'radar': {
        const g = this.police.group;
        g.updateMatrixWorld(true);
        const r = this.police.radar.object;
        r.updateMatrixWorld(true);
        const face = r.getWorldPosition(StreetScene.tmpB);
        cam.position.set(-0.15, 1.2, 0.05).applyMatrix4(g.matrixWorld);
        this.lookAt.copy(face);
        fov = 34;
        break;
      }
      case 'behindCop': {
        // Out in front of the parked cruiser, by the barrier, looking back
        // past it up the road: the Civic comes out of the distance and
        // goes by him
        const g = this.police.group;
        const yaw = this.level.cop.yaw;
        const f = StreetScene.tmpB.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        cam.position.copy(this.level.cop.pos).addScaledVector(f, 8).add(StreetScene.tmpC.set(Math.cos(yaw) * 1.4, 1.15, -Math.sin(yaw) * 1.4));
        // From the cruiser, onto Ravi as he comes up on it
        const k = smooth((this.phaseT - 4.05) / 0.5);
        const at = StreetScene.tmpC.copy(g.position).setY(g.position.y + 0.9).lerp(StreetScene.tmpA.copy(p.position).setY(p.position.y + 0.8), k);
        if (this.phaseT - 3.95 < 0.05) this.lookAt.copy(at);
        this.lookAt.lerp(at, Math.min(1, dt * 9));
        fov = 60;
        break;
      }
      case 'launch': {
        // Out front of the cruiser, as it comes off the shoulder
        const L = this.level;
        const yaw = L.cop.yaw;
        const f = StreetScene.tmpB.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        cam.position.copy(L.cop.pos).addScaledVector(f, 16).add(StreetScene.tmpC.set(-f.z * 2.5, 1.1, f.x * 2.5));
        this.lookAt.lerp(StreetScene.tmpC.copy(this.police.group.position).setY(this.police.group.position.y + 0.9), Math.min(1, dt * 8));
        fov = 52;
        break;
      }
      case 'gate': {
        // Just inside the gate by the booth, low, a long lens down the road:
        // the saloon comes at the barrier flat out and through it
        const g = this.level.airport.gate;
        const f = StreetScene.tmpB.set(-Math.sin(g.yaw), 0, -Math.cos(g.yaw));
        cam.position.copy(g.pos).addScaledVector(f, 5).add(StreetScene.tmpC.set(f.z * 4.5, 1.0, -f.x * 4.5));
        const tgt = this.bossRig.group.position;
        this.lookAt.lerp(StreetScene.tmpC.copy(tgt).setY(1), this.phaseT < 0.05 ? 1 : Math.min(1, dt * 7));
        fov = 38;
        break;
      }
      case 'jetside': {
        // Out ahead of the jet's left wingtip, low: his car pulls up beside
        // it, and he and his man run for the stair and up it
        this.jetLocal(-19, 1.7, -24, cam.position);
        const tgt = this.bossOnFoot >= 0 && !this.bossGone ? this.bossMan.position : this.bossOnFoot >= 0 ? this.jetLocal(-2, 1.6, -5.6, StreetScene.tmpA) : this.bossRig.group.position;
        if (this.phaseT - this.jetsideAt < 0.05) this.lookAt.copy(tgt).setY(1.2);
        this.lookAt.lerp(StreetScene.tmpC.copy(tgt).setY(tgt.y + 1.2), Math.min(1, dt * 4));
        fov = 48;
        break;
      }
      case 'pov': {
        // Back in his seat as the Civic slides in: eyes on the men by the
        // car shooting at him, and past them, the jet going
        this.eyeInCar(cam.position);
        const e = this.phaseT - this.povAt;
        if (e < 0.05) this.lookFromCar(0, this.povLook);
        const roll = this.jetRollAt >= 0 ? clamp01((this.phaseT - this.jetRollAt) / 7) : 0;
        const want = StreetScene.tmpA.copy(this.bossRig.group.position).setY(1.4).lerp(StreetScene.tmpB.copy(this.jet.group.position).setY(this.jet.group.position.y + 2.5), 0.3 + 0.35 * roll);
        if (e > 1.2 || this.civicStoppedAt >= 0) this.povLook.lerp(want, Math.min(1, dt * 2.2));
        else this.lookFromCar(0, this.povLook);
        this.lookAt.copy(this.povLook);
        // His eyes on it as it goes: the view closes in as the jet gets away
        fov = 64 - 26 * smooth(roll * 1.3);
        break;
      }
    }
    // Knocks (a hand's breadth at most from the driver's seat)
    const inCar = this.shot === 'chase' || this.shot === 'pov';
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.2);
      const s = this.shake * (inCar ? 0.05 : 0.12);
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
      cam.position.z += (Math.random() - 0.5) * s;
    }
    if (this.wreck && this.shot === 'chase') cam.up.set(0, 1, 0).applyQuaternion(this.civicRig.group.quaternion);
    else cam.up.set(0, 1, 0);
    cam.lookAt(this.lookAt);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * (this.shot === 'chase' ? Math.min(1, dt * 3) : 1);
      cam.updateProjectionMatrix();
    }
    // Where the camera sits in the car, for next frame's pistol arm
    cam.updateMatrixWorld();
    this.civicRig.group.updateMatrixWorld();
    this.camInCar.copy(this.civicRig.group.matrixWorld).invert().multiply(cam.matrixWorld);
    // The window pistol onto his sights, now his view's set for the frame (a frame late, it swam on a fast turn)
    if (this.shot === 'chase') this.placePistol(smooth(this.leanK));
    else this.pistol.visible = false;
    // From his own eyes his head is out of the way; from outside, he's whole
    const head = this.driverRig?.bones.get('head');
    if (head) head.scale.setScalar(inCar ? 0.001 : 1);
  }

  /** Ravi's eyes in the seat, carried by the car's heading and the road's slope only — not its lean or lurch. */
  private eyeSteady(out: THREE.Vector3): THREE.Vector3 {
    const rig = this.civicRig;
    const seat = rig.seat;
    rig.group.updateMatrixWorld(true);
    const b = rig.body.position;
    return out.set(seat.hip.x + b.x, seat.hip.y + 0.68, seat.hip.z + 0.06 + b.z).applyMatrix4(rig.group.matrixWorld);
  }

  /** Ten metres out from his steady eyes, turned `yaw` (+ left) and `pitch` (+ up), a touch down toward the road. */
  private lookSteady(yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
    const rig = this.civicRig;
    const seat = rig.seat;
    const b = rig.body.position;
    const cp = Math.cos(pitch);
    return out
      .set(seat.hip.x + b.x - Math.sin(yaw) * cp * 10, seat.hip.y + 0.68 + (Math.sin(pitch) - 0.055) * 10, seat.hip.z + 0.06 + b.z - Math.cos(yaw) * cp * 10)
      .applyMatrix4(rig.group.matrixWorld);
  }

  /** Where Ravi's eyes are, sat at the wheel, in the world. */
  private eyeInCar(out: THREE.Vector3): THREE.Vector3 {
    const rig = this.civicRig;
    const seat = rig.seat;
    // This frame's pose, not the last render's: at speed a frame is most of a metre
    rig.group.updateMatrixWorld(true);
    return out.set(seat.hip.x, seat.hip.y + 0.68 - rig.body.position.y, seat.hip.z + 0.06).applyMatrix4(rig.body.matrixWorld);
  }

  /** A point ten metres out ahead of his eyes, turned `yaw` (+ left), dipped a little toward the road. */
  private lookFromCar(yaw: number, out: THREE.Vector3): THREE.Vector3 {
    const rig = this.civicRig;
    const seat = rig.seat;
    return out
      .set(seat.hip.x - Math.sin(yaw) * 10, seat.hip.y + 0.68 - rig.body.position.y - 0.55, seat.hip.z + 0.06 - Math.cos(yaw) * 10)
      .applyMatrix4(rig.body.matrixWorld);
  }

  private jetsideAt = -1;

  // ------------------------------------------------------------------- HUD

  private updateHud(): void {
    const p = this.player;
    const mph = Math.round(Math.abs(p.speed) * MPH);
    if (this.speedEl.textContent !== String(mph)) this.speedEl.textContent = String(mph);
    const left = 100 - this.damage;
    this.dmgEl.style.width = `${left}%`;
    this.dmgEl.style.background = left > 55 ? '#52e07a' : left > 25 ? '#e0c452' : '#ff5a46';
    const gap = Math.round(this.net.routeS(this.boss.car.at) - this.net.routeS(p.at));
    const txt = gap > 0 ? `▲ ${gap} m` : '▼';
    const b = this.bossEl.querySelector('b')!;
    if (b.textContent !== txt) b.textContent = txt;
    this.bossEl.classList.toggle('far', gap > LOSING_GAP);
    this.copEl.classList.toggle('on', this.copChasing && this.phase === 'drive');
    this.hpEl.style.width = `${this.hp}%`;
    this.hpEl.style.background = this.hp > 50 ? '#e8f4ec' : this.hp > 25 ? '#e0c452' : '#ff5a46';
    const pistol = this.leanK > 0.5;
    const ammo = pistol
      ? this.pistolReload > 0
        ? 'RELOADING'
        : `PISTOL ${this.pistolAmmo} / ${PISTOL_MAG}`
      : this.rifle.reloading
        ? 'RELOADING'
        : `${this.ammo} / 30`;
    if (this.ammoEl.textContent !== ammo) this.ammoEl.textContent = ammo;
    this.ammoEl.classList.toggle('on', pistol && this.phase === 'drive');
    this.hurt = Math.max(0, this.hurt - 0.05);
    this.hurtEl.style.opacity = (this.hurt * 0.9 + (this.combat ? Math.max(0, (60 - this.hp) / 100) : 0)).toFixed(3);
    // The lock tone's on, or one's in the air
    this.warnEl.classList.toggle('on', this.phase === 'drive' && (this.missiles.flying > 0 || this.volleyLeft > 0));
    this.hitMark = Math.max(0, this.hitMark - 0.08);
    this.hitEl.style.opacity = this.hitMark.toFixed(3);
  }

  // ---------------------------------------------------------------- render

  render(renderer: THREE.WebGLRenderer): void {
    if (!this.warmedUp) this.warmUp(renderer);
    // What's behind him, into the mirrors (only worth it from his seat)
    // (every other frame: thirty a second is plenty for a mirror, and it halves what they cost)
    if (this.mirrors && this.shot === 'chase' && (this.mirrorFrame++ & 1) === 0) this.mirrors.render(renderer, this.scene);
    renderer.render(this.scene, this.camera);
  }

  /**
   * Everything's shaders, and the GPU copies of every mesh, behind the
   * loading card: whatever is hidden (the boss on foot, Ravi's model, the
   * doughnut) is shown for one throwaway frame with nothing culled.
   */
  private warmUp(renderer: THREE.WebGLRenderer): void {
    this.warmedUp = true;
    const far = new THREE.Vector3(0, -60, 0);
    this.particles.tyreSmoke(far, new THREE.Vector3(0, 1, 0), 1);
    this.particles.sparks(far, new THREE.Vector3(0, 1, 0), 4);
    this.particles.exhaust(far, new THREE.Vector3(0, 1, 0));
    this.particles.dust(far, 1, 1);
    this.particles.muzzleFlash(far, new THREE.Vector3(0, 1, 0));
    this.particles.tracer(far, far.clone().add(new THREE.Vector3(0, 0, 3)), 0xffe0b0);
    this.particles.explosion(far, 2);
    this.particles.fire(far, 1, 1);
    this.particles.rocketTrail(far, new THREE.Vector3(0, 0, 1), 0.7);
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
      if (!o.visible && !(o as THREE.Light).isLight) {
        hidden.push(o);
        o.visible = true;
      }
    });
    renderer.compile(this.scene, this.camera);
    renderer.render(this.scene, this.camera);
    // The mirrors draw into a texture, and drawing into a texture takes its
    // own build of every shader (no tone mapping, linear colour): done here
    // too, or the first frame of the chase compiled thirty-odd of them at once
    if (this.mirrors) this.mirrors.render(renderer, this.scene);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }
}
