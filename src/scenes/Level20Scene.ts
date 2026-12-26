import * as THREE from 'three';
import type { GameScene } from '../core/GameEngine';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Enemy } from '../entities/Enemy';
import type { HitmanVisual } from '../entities/HitmanVisual';
import { RaviVisual, HAND, mixShape, type RaviRig, type SeatPose, type HandShape } from '../entities/RaviVisual';
import * as CANNON from 'cannon-es';
import { FightArms, type BatKey } from '../entities/FightArms';
import { DropKickViewmodel } from '../entities/DropKickViewmodel';
import { PoseRagdoll, groundBody, captureLimbs, applyLimbs, blendLimbs, layoutPose, type LimbPose, type Layout } from '../entities/PoseRagdoll';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { EyeBlood } from '../fx/EyeBlood';
import { Slobber, LensWet, type Rope } from '../fx/Slobber';
import { Debris } from '../fx/Debris';
import { BrokenMouth } from '../fx/BrokenMouth';
import { ShallowFocus } from '../fx/ShallowFocus';
import { CrowdLod } from '../fx/CrowdLod';
import { HurtBlur } from '../fx/HurtBlur';
import { foldRig } from '../environment/mergeStatic';
import { ParticleManager } from '../fx/ParticleManager';
import { FPSHUD } from '../ui/FPSHUD';
import { buildBeach, sandY, type Beach } from '../environment/Level19Beach';
import { lucilleBat, bloodyBat, rollableSleeves, sleeveEdge, beatenFace, type Sleeves, type BeatenFace } from '../environment/Level20Props';
import { SoakSand } from '../fx/SoakSand';
import { Level20Ring, handFlare, handSign, oilDrum } from '../environment/Level20Ring';
import { smooth, clamp01, wrapAngle, yawPitchTo } from './cutscene';

/**
 * Level 20 — The Boss. The same beach Level 19 left him on.
 *
 *  1. The ring (a cutscene): every coworker he has, packed round in a circle
 *     on the sand chanting "RA-VI! RA-VI!" like a mosh pit gone mad, the two
 *     of them in the middle. Ravi rolls up his sleeves; the boss cracks his
 *     knuckles and his neck. FIGHT.
 *  2. The fight, first person, bare hands: the mouse looks, WASD moves, Q
 *     throws the left, E the right, the right mouse button covers up. No
 *     guns, no drop kick, no Deadbull. The boss circles, steps in, throws
 *     combinations, covers up, gets rocked.
 *  3. The finish (a cutscene): his last legs go and he's on his knees, out
 *     on his feet. "RAVI!" from behind — Sanjay, with a bat. LUCILLE, dug in
 *     down the side of it. Two seconds looking at her; then back over his
 *     shoulder, and round. In close and all but stopped as she gets there:
 *     flat into the side of his jaw. It goes right off its hinge, his face
 *     rippling after it, his teeth out of him in a spray; then on past the
 *     lens, and he's spun off his knees into the sand, his mouth hanging, and
 *     it soaks red round him, a gold one lying in front of his nose.
 *  4. They come in round Ravi cheering, pick him up and throw him in the air
 *     — RA-VI! RA-VI! — black, and the ride home (Level 21).
 *
 * Frame: the beach's (the sea toward +Z); the ring's middle is C, Ravi starts
 * on its +X side looking −X at the boss.
 */

type Phase = 'intro' | 'fight' | 'sand' | 'finish' | 'dead';
type Attack = 'jab' | 'cross' | 'hook';
type BState = 'circle' | 'step' | 'windup' | 'strike' | 'recover' | 'block' | 'dodge' | 'stagger' | 'wipe';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

const C = V(-21, 0, -2.5);
/** Neither of them gets further than this from the middle: the crowd's in the way. */
const RING = 3.6;
const EYE = 1.62;
/** Ravi's view, up and down, degrees. */
const FOV = 72;
const MAX_HP = 100;
const BOSS_HP = 150;
/** Seconds the bat's up in the air, thrown from the crowd. */
const BAT_AIR = 1.55;
/** One RA-VI every. */
const BEAT = 0.92;
/**
 * The swing: her barrel's radius, how far up her from the knob she lands on him, and where on him
 * (his face's rest frame: the left side of his jaw); how far back round she starts (rad) and how
 * long she takes to get there (s, at full speed).
 */
const BARREL_R = 0.034;
const SWEET = 0.76;
const JAW_AT = V(-0.064, 1.546, -0.036);
const WIND = 2.15;
const SWING = 0.2;
/** Where her knob is as she lands: ahead of Ravi's eyes, to his right, below them. */
const KNOB = V(0.16, -0.36, 0.27);
/** How far back from the middle of his head Ravi stands to swing (horizontally). */
const REACH = 1.02;
/** Her nearly there: how long before she lands the picture cuts in close (s, at full speed). */
const CUT_IN = 0.034;
/** The end of the swing, back in his own eyes: her round over his left shoulder. */
const THROUGH: BatKey = { p: V(-0.36, -0.36, -0.34), axis: V(-0.62, 0.7, 0.3), face: V(0.5, 0.6, 0.6) };
/** How long he's watched going round and down, before it's back to Ravi's eyes (s, his own time). */
const SPIN_SHOT = 1.3;
/** After it: in on his face, then from the side with it all coming past, till he goes over (s, real). */
const SHOT_FACE = 2.9;
const SHOT_TEETH = 4.9;
/** How slow each is. */
const SLOW_IN = 0.045;
const SLOW_FACE = 0.043;
const SLOW_TEETH = 0.075;
/** How long he's been going over when it's cut to him in the sand, and how long that's held. */
const DOWN_AT = 2.9;
const DOWN_HOLD = 3.1;
/** Thrown three times, they set him down: from when (s into the celebration), and how long it takes. */
const DOWN_FROM = 8.65;
const DOWN_IN = 0.95;
/** What's said then: who's in the picture, and what the two of them do with themselves. */
interface HomeLine {
  who: 'SANJAY' | 'RAVI';
  text: string;
  secs: number;
  cut: 'two' | 'sanjay' | 'ravi';
  sanjay?: 'cheer' | 'shoulder' | 'shirt' | 'away' | 'open';
  ravi?: 'open' | 'down';
}
const HOME: HomeLine[] = [
  { who: 'SANJAY', text: 'We did it! We can finally go home now!', secs: 3.2, cut: 'two', sanjay: 'cheer' },
  { who: 'RAVI', text: 'Home. I like the sound of that.', secs: 2.6, cut: 'ravi' },
  { who: 'SANJAY', text: 'Nobody ever stood up to him, Ravi. Not once. Then you did.', secs: 3.8, cut: 'sanjay', sanjay: 'shoulder' },
  { who: 'RAVI', text: 'We did. I could not have done it without you guys.', secs: 3.3, cut: 'ravi', ravi: 'open' },
  { who: 'SANJAY', text: 'And all you wanted was one day off.', secs: 2.8, cut: 'sanjay', sanjay: 'open' },
  { who: 'RAVI', text: '...Is that STILL the ketchup?', secs: 2.6, cut: 'ravi', ravi: 'down' },
  { who: 'SANJAY', text: 'It does not come out. I have tried everything.', secs: 3.2, cut: 'sanjay', sanjay: 'shirt' },
  { who: 'RAVI', text: 'Keep it. It suits you.', secs: 2.3, cut: 'two', sanjay: 'shirt' },
  { who: 'SANJAY', text: 'Come on. The van is running, and Dev found you a cigar.', secs: 3.7, cut: 'sanjay', sanjay: 'away' },
  { who: 'RAVI', text: 'Then let us go home, my friend.', secs: 2.8, cut: 'two', sanjay: 'shoulder', ravi: 'open' }
];
const MOUTH = V(0, 1.541, -0.082);
/** Who in the crowd has what: the ones along the front, and the row behind them, by their place round it. */
const SIGNS: [number, string[], string][] = [
  [8, ['DAY', 'OFF!'], '#14110f'],
  [10, ['RAVI', '#1'], '#b0151b'],
  [13, ['NO MORE', 'OVERTIME'], '#14110f'],
  [17, ['KNOCK HIM', 'OUT!'], '#1a3f9c'],
  [2, ["BOSS, YOU'RE", 'FIRED'], '#b0151b'],
  [20, ['WE WANT', 'WEEKENDS'], '#14110f']
];
const DRUMMERS = [7, 14];
const FLARES: [number, number][] = [
  [30, 0xff3c08],
  [33, 0x1450ff],
  [35, 0xff3c08]
];
const RAVI_AT = C.clone().add(V(1.5, 0, 0));
const BOSS_AT = C.clone().add(V(-1.5, 0, 0));

/** The walk-out, shot by shot (s). */
const SHOT_B = 5.2;
const SHOT_C = 10.4;
const SHOT_D = 15.0;
const FIGHT_AT = 17.4;

/** The boss's blows: how long each is drawn back, how long it takes to land, what it takes off. */
const BLOW: Record<Attack, { wind: number; strike: number; dmg: number }> = {
  jab: { wind: 0.28, strike: 0.1, dmg: 2.8 },
  cross: { wind: 0.36, strike: 0.13, dmg: 4.4 },
  hook: { wind: 0.42, strike: 0.16, dmg: 6 }
};
/**
 * Covering up costs him: stamina a second for holding it, and for every blow
 * taken on it; `wait` seconds after his arms come down it starts back, at
 * `regain` a second. Out of it, he can't till it's back to `back`.
 */
const BLOCK = { hold: 0.24, hit: 0.13, wait: 0.5, regain: 0.38, back: 0.4 };
/** Ravi dead: how long the boss just looks at him, nose to nose, before the finger. */
const FACE_HOLD = 3.2;
/**
 * Him bent down over Ravi: where his head comes to (`at` off straight up, toward Ravi's feet, so it's
 * his own chest behind it; `far` from Ravi's eyes, drawing `back` for the finger, so the whole hand's seen), how much
 * Ravi's view closes in, how far down his face it looks, where the finger goes in that view, and how
 * he's folded to get there.
 */
const FACE = { at: 0.85, far: 0.245, back: 0.15, fov: 44, aim: -0.013, lean: -1.1, hand: new THREE.Vector3(-0.098, -0.045, 0.25), shift: new THREE.Vector3(0, -0.24, -0.42), tip: 0.8 };
/** Ravi's: [to the body, to the head]. */
const RAVI_DMG = { l: [1.6, 2.6], r: [2.6, 4.2] } as const;

const ground = (x: number, z: number): number => sandY(x, z);

/** How she sends him: round (rad/s), over sideways, along the way she was going, and up off his knees (m/s). */
const SPIN = { turn: 12, tip: 2.6, away: 1.2, up: 2.8 };
/** Where he bleeds from once she's landed: a name for it, the bone or the spot on his face, how much of it (drops a second), and how far it creeps out in the sand he's lying in. */
const BLEEDS: [string, string, THREE.Vector3 | null, number, number][] = [
  ['mouth', 'Head', V(0.01, 1.536, -0.082), 17, 0.13],
  ['chin', 'Head', V(0.022, 1.5, -0.07), 12, 0.13],
  ['nose', 'Head', V(0, 1.572, -0.1), 8, 0.05],
  ['ear', 'Head', V(-0.085, 1.58, 0), 6, 0.08],
  ['brow', 'Head', V(0.035, 1.635, -0.08), 4, 0.05],
  ['chest', 'Chest', null, 6, 0.17],
  ['belly', 'Spine', null, 4, 0.07],
  ['handR', 'Hand_R', null, 7, 0.05],
  ['handL', 'Hand_L', null, 6, 0.045],
  ['elbow', 'LowerArm_R', null, 4, 0.05],
  ['knee', 'LowerLeg_L', null, 2, 0.04]
];
/** What of him's in the sand: spots along each limb (its own frame) and how thick it is there. */
const LIMBS_IN_SAND: [string, [number, number][], number][] = [
  ['torso', [[0, 0.12], [-0.12, 0.08], [0.12, 0.08], [0, -0.1]], 0.125],
  ['pelvis', [[-0.08, 0], [0.08, 0]], 0.125],
  ['head', [[0, 0.02]], 0.105],
  ['armL', [[0, -0.05]], 0.06],
  ['armR', [[0, -0.05]], 0.06],
  ['foreL', [[0, 0.05], [0, -0.13]], 0.05],
  ['foreR', [[0, 0.05], [0, -0.13]], 0.05],
  ['legL', [[0, 0.1], [0, -0.12]], 0.08],
  ['legR', [[0, 0.1], [0, -0.12]], 0.08],
  ['shinL', [[0, 0.1], [0, -0.16]], 0.065],
  ['shinR', [[0, 0.1], [0, -0.16]], 0.065]
];
const SAND_Q = new THREE.Quaternion();

interface Fan {
  e: Enemy;
  hv: HitmanVisual | null;
  home: THREE.Vector3;
  ph: number;
  mode: 'pump' | 'both' | 'shove' | 'jump' | 'sign' | 'flare' | 'drum';
  named: boolean;
  /** What he's got with him (a sign, a flare: held up in front of him, moving with his hands). */
  prop?: THREE.Object3D;
  /** Where he's running to at the end (null: in his place in the ring). */
  run: THREE.Vector3 | null;
  pos: THREE.Vector3;
}

const hv = (e: Enemy): HitmanVisual | null => (e as unknown as { hitman: HitmanVisual | null }).hitman;

/** How far side-on he stands in his guard. */
const GUARD_TWIST = -0.35;

/** Which way a hand's palm and thumb go for its knuckles to point along `f` with its palm to `palm` (body frame). */
function turned(side: 'L' | 'R', f: THREE.Vector3, palm: THREE.Vector3): { palm: THREE.Vector3; thumb: THREE.Vector3 } {
  const F = f.clone().normalize();
  const P = palm.clone().addScaledVector(F, -palm.dot(F)).normalize();
  return { palm: P, thumb: side === 'R' ? F.cross(P) : P.clone().cross(F) };
}

type BossPose = NonNullable<Enemy['pose']>;

/** His arms let hang, fists shut. */
function hanging(): BossPose {
  const L = turned('L', V(0.05, -1, -0.22), V(1, 0, 0.3));
  const R = turned('R', V(-0.05, -1, -0.22), V(-1, 0, 0.3));
  return {
    handL: V(-0.33, 0.86, -0.12),
    handR: V(0.33, 0.86, -0.12),
    palmL: L.palm,
    thumbL: L.thumb,
    palmR: R.palm,
    thumbR: R.thumb,
    elbowL: V(0.5, -0.2, 1),
    elbowR: V(0.5, -0.2, 1),
    curlL: 1.5,
    curlR: 1.5
  };
}

/** The one fist shut in the other hand in front of his chest: `press` is how hard it's being pushed in, `roll` how far it's been turned over. */
function fistInPalm(fist: 'L' | 'R', press: number, roll: number): BossPose {
  const s = fist === 'R' ? 1 : -1;
  const other = fist === 'R' ? 'L' : 'R';
  const c = V(-0.015 * s, 1.35 - 0.012 * press, -0.37 + 0.015 * press);
  const into = V(-0.78 * s, 0.06 - 0.3 * roll, -0.6).normalize();
  const f = turned(fist, into, V(-0.2 * s, -1, 0.1));
  const o = turned(other, V(0.5 * s, 0.75, -0.62), into.clone().negate());
  const p: BossPose = {};
  p[`hand${fist}`] = c.clone().addScaledVector(into, -0.03 + 0.012 * press);
  p[`palm${fist}`] = f.palm;
  p[`thumb${fist}`] = f.thumb;
  p[`curl${fist}`] = 2;
  p[`elbow${fist}`] = V(1, -0.45 + 0.15 * press, 0.25);
  // (well over it: the knuckles in the middle of the palm, the fingers wrapped round the back)
  p[`hand${other}`] = c.clone().addScaledVector(into, 0.012 - 0.008 * press).addScaledVector(V(0.5 * s, 0.75, -0.62).normalize(), 0.03);
  p[`palm${other}`] = o.palm;
  p[`thumb${other}`] = o.thumb;
  p[`curl${other}`] = 0.6 + 0.25 * press;
  p[`elbow${other}`] = V(1, -0.6 + 0.15 * press, 0.25);
  return p;
}

/** Part of the way from one placing of his arms to another. */
function blend(a: BossPose, b: BossPose, k: number): BossPose {
  const o: BossPose = {};
  for (const sd of ['L', 'R'] as const) {
    o[`hand${sd}`] = a[`hand${sd}`]!.clone().lerp(b[`hand${sd}`]!, k);
    for (const w of ['palm', 'thumb', 'elbow'] as const) o[`${w}${sd}`] = a[`${w}${sd}`]!.clone().normalize().lerp(b[`${w}${sd}`]!.clone().normalize(), k).normalize();
    o[`curl${sd}`] = THREE.MathUtils.lerp(a[`curl${sd}`]!, b[`curl${sd}`]!, k);
  }
  return o;
}

export class Level20Scene implements GameScene {
  readonly warmFrames = 3;
  private scene!: THREE.Scene;
  private beach!: Beach;
  private cam = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.03, 4000);
  private cine = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.03, 4000);
  private view: THREE.PerspectiveCamera = this.cine;
  private particles!: ParticleManager;
  private hud!: FPSHUD;
  private phase: Phase = 'intro';
  private t = 0;
  private time = 0;
  private handedOff = false;
  private unsubs: (() => void)[] = [];
  private keyHandler = (e: KeyboardEvent): void => this.onKey(e);
  private clickHandler = (): void => {
    if (this.phase === 'dead') return this.retry();
    if (this.phase === 'fight' && !this.ctx.input.pointerLocked) this.ctx.input.requestPointerLock();
  };
  private warmed = false;
  private prevDress: ((rig: RaviRig) => void) | null = null;

  // ---- UI
  private ui!: HTMLElement;
  private letterbox!: HTMLElement;
  private bigEl!: HTMLElement;
  private subEl!: HTMLElement;
  private fadeEl!: HTMLElement;

  // ---- Ravi
  private rig: RaviRig | null = null;
  private sleeves: Sleeves | null = null;
  private arms!: FightArms;
  private pos = RAVI_AT.clone();
  private vel = new THREE.Vector3();
  private yaw = Math.PI / 2;
  private pitch = 0;
  private hp = MAX_HP;
  /** What he's got left in his arms for covering up (0..1): goes as he holds them up and with every blow on them; back once they're down. */
  private stamina = 1;
  /** Run right out: his guard's gone till he's got some of it back. */
  private spent = false;
  private sinceBlock = 9;
  private stamEl!: HTMLElement;
  private stamFill!: HTMLElement;
  private stepAcc = 0;
  private bobT = 0;
  /** A blow taken: the head knocked (camera offset and its spring). */
  private knock = new THREE.Vector3();
  private knockV = new THREE.Vector3();
  private roll = 0;
  private rollV = 0;
  private checked = { l: false, r: false };
  private shoveCd = 0;
  private deadT = 0;
  private deadAt = 0;

  // ---- the boss
  private boss!: Enemy;
  private bossHV: HitmanVisual | null = null;
  private beaten: BeatenFace | null = null;
  private bp = BOSS_AT.clone();
  private bVel = new THREE.Vector3();
  private bYaw = -Math.PI / 2;
  private bState: BState = 'circle';
  private bT = 0;
  private bAttack: Attack = 'jab';
  private bCombo = 0;
  private bCool = 1.6;
  private bStrafe = 1;
  private bStrafeT = 2;
  private bHp = BOSS_HP;
  private bSnap = new THREE.Vector3();
  private bSnapV = new THREE.Vector3();
  private bRock = 0;
  private bHitCd = 0;
  private lastHitT = -9;
  /** How hard he's being pressed (hits in the last couple of seconds, decaying). */
  private heat = 0;
  /** Punches he's caught on his arms this time covering up. */
  private absorbed = 0;
  /** Can't be rocked off his feet again till this runs out. */
  private staggerImmune = 0;
  /** Ravi swinging himself out: punches thrown close together. */
  private flurry = 0;
  // ---- the dirty trick: sand in his eyes, and both boots
  private sandUsed = false;
  private sandT = 0;
  private sandStep = 0;
  private kick!: DropKickViewmodel;
  private grains!: THREE.InstancedMesh;
  private grain: { p: THREE.Vector3; v: THREE.Vector3; life: number }[] = [];
  /** The boss flat on his back off the kick: how long, and which way he went. */
  private downT = -1;
  private downDir = new THREE.Vector3();
  /** Kicked off his feet: him in the sand as physics, then the getting up out of it. */
  private rag: PoseRagdoll | null = null;
  private ragThud = false;
  private getUp: { t: number; from: LimbPose; k0: LimbPose; k1: LimbPose; k2: LimbPose } | null = null;
  private gPose: LimbPose | undefined;
  /** Blood off his chin, and what it's done to his shirt (0..1). */
  private drops!: THREE.InstancedMesh;
  private drop: { p: THREE.Vector3; v: THREE.Vector3; life: number; stopY: number; shirt: boolean; onEye?: { x: number; y: number; size: number } }[] = [];
  private dripT = 1;
  private stainK = 0;
  private wipeCd = 3;
  /** Ravi's knuckles, split on his face (0..1). */
  private knuckK = 0;
  /** Where Ravi stands to bring Lucille down (fixed once he goes to it). */
  private fWant: THREE.Vector3 | null = null;
  /** The clock his daze sways to (slowed with everything else). */
  private dazeW = 0;
  private promptEl!: HTMLElement;
  // ---- how Ravi's doing: blur and the world swimming
  private dizzyEl!: HTMLElement;
  private hitBlur = 0;
  private soft = new HurtBlur();
  /** The boss's face, how far gone (0..1). */
  private beatK = 0;
  private tauntDone = false;
  /** Slipping one: which way he leans (+ his right), and not again till this runs out. */
  private dodgeSide = 1;
  private dodgeCd = 0;

  // ---- the crowd
  private fans: Fan[] = [];
  /** The ring, each of them drawn as finely as he can be seen. */
  private lod = new CrowdLod();
  private sanjay!: Fan;
  private ring!: Level20Ring;
  private flareTips: { tip: THREE.Object3D; at: THREE.Vector3 }[] = [];
  /** The crowd's clock: slowed with everything else. */
  private crowdT = 0;
  private roar: { set(k: number): void; stop(): void } | null = null;
  private beatT = 0;
  private beatN = 0;
  private chantOn = true;
  private chantLevel = 0.5;
  private pulse = 0;

  // ---- the finish
  private fT = 0;
  private fStep = 0;
  private worldBat: THREE.Group | null = null;
  private batFly: { from: THREE.Vector3; to: THREE.Vector3; t: number; q0: THREE.Quaternion; caught: boolean } | null = null;
  private impactT = -1;
  /** Story time since the bat landed (slowed). */
  private sT = 0;
  private slow = 1;
  /** The jaw: how broken, the blood that's come of it, and it swinging (and how fast). */
  private jawK = 0;
  private jawBlood = 0;
  private jawX = 0;
  private jawV = 0;
  private mouth: BrokenMouth | null = null;
  /** Teeth, spit and blood, in the air and on the glass. */
  private mess = new THREE.Group();
  private bits!: Debris;
  private wet!: Slobber;
  private lens = new LensWet();
  private strings: Rope[] = [];
  private focus = new ShallowFocus();
  /** What the particles are drawn with (in focus with the rest of it, in close). */
  private motes: THREE.Object3D[] = [];
  /** The swing, from when it starts: Ravi's eyes, the way he's facing, and where she's going to land; the clock's 0 as she does. */
  private swing: { eye: THREE.Vector3; fw: THREE.Vector3; rt: THREE.Vector3; hit: THREE.Vector3; t: number } | null = null;
  /** The close shots are set up round where his head was: its middle, the way his face looked, and his right. */
  private shot: { c: THREE.Vector3; fw: THREE.Vector3; r: THREE.Vector3 } | null = null;
  private downShot: { from: THREE.Vector3; at: THREE.Vector3 } | null = null;
  /** The sand he goes down in. */
  private bed: SoakSand | null = null;
  /** His cap, off his head with the jerk of it. */
  private cap: { o: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; down: boolean } | null = null;
  private tossBase = 0;
  // ---- set down again: Sanjay comes over
  /** Sanjay with the vest and the helmet off him, and what never came out of his shirt. */
  private sanjayHome!: Enemy;
  /** Seconds since the cut to him coming over (-1: not yet), which line's on, and how long for. */
  private homeT = -1;
  private line = -1;
  private lineT = 0;
  /** Where it's all set: the way out in front of Ravi (toward the camera), and to Sanjay; how far off he's stood. */
  private stage: { f: THREE.Vector3; s: THREE.Vector3; gap: number } | null = null;
  /** The last of it: from when the fade starts. */
  private outT = -1;

  private static _a = new THREE.Vector3();
  private static _b = new THREE.Vector3();

  constructor(private ctx: GameContext, private checkpoint = 0) {}

  /** For a save: 1 from the bell. */
  get savePoint(): number {
    return this.phase === 'intro' ? 0 : 1;
  }

  // ================================================================ lifecycle

  enter(): void {
    const { bus, audio } = this.ctx;
    // His shirt sleeves, rolled up for the fight (the first-person arms are built with them)
    this.prevDress = RaviVisual.dressArms;
    RaviVisual.dressArms = (rig: RaviRig) => {
      rollableSleeves(rig).set(1, 1);
      wetten(rig, true);
    };
    this.beach = buildBeach();
    this.scene = this.beach.scene;
    // (where he dragged himself up the beach: long since trodden out by the lot of them)
    this.beach.drag.removeFromParent();
    // (it isn't going anywhere this level: four hundred and forty pieces of it, drawn as a couple of dozen)
    foldRig([this.beach.van]);
    // The sun throws shadows here
    const renderer = this.ctx.engine.renderer;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    Level20Ring.shine(this.beach.sun, V(C.x, ground(C.x, C.z), C.z), this.scene);
    for (const o of this.scene.children) if ((o as THREE.Mesh).isMesh) o.receiveShadow = true;
    this.scene.add(this.cam, this.cine);
    const before = new Set(this.scene.children);
    this.particles = new ParticleManager(this.scene, { lit: true });
    this.motes = this.scene.children.filter((o) => !before.has(o));
    this.arms = new FightArms(this.cam);
    this.buildSand();
    this.arms.root.visible = false;
    this.buildRavi();
    this.buildBoss();
    this.buildCrowd();
    this.buildGore();
    this.buildUI();

    this.hud = new FPSHUD(this.ctx.uiRoot, bus, 0, MAX_HP);
    this.hud.setCounter(null);
    this.hud.setAmmoShown(false);
    const hint = document.querySelector<HTMLElement>('#hud .hud-bottom');
    if (hint) hint.innerHTML = 'WASD move &nbsp;·&nbsp; MOUSE look &nbsp;·&nbsp; Q left hand &nbsp;·&nbsp; E right hand &nbsp;·&nbsp; RMB cover up';
    this.hud.hide();

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        for (const c of [this.cam, this.cine]) {
          c.aspect = window.innerWidth / window.innerHeight;
          c.updateProjectionMatrix();
        }
      })
    );
    document.addEventListener('keydown', this.keyHandler);
    document.addEventListener('click', this.clickHandler);
    audio.prepareFilmSong(); // the ride home's, ready for when he's won
    this.roar = audio.crowdRoar();
    this.roar.set(0.45);
    if (this.checkpoint >= 1) this.startFight(true);
    else this.letterbox.classList.add('open');
  }

  exit(): void {
    this.eyeBlood?.dispose();
    this.focus.dispose();
    this.wet.dispose();
    this.bed?.dispose();
    this.lens.dispose();
    this.mouth?.dispose();
    for (const u of this.unsubs) u();
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('click', this.clickHandler);
    RaviVisual.dressArms = this.prevDress;
    this.hud.destroy();
    this.ui.remove();
    this.roar?.stop();
    this.ring.dispose();
    this.ctx.engine.renderer.shadowMap.enabled = false;
    this.ctx.audio.stopBossMusic();
    this.ctx.audio.hushSfx(false, 0.2);
    this.ctx.engine.timeScale = 1;
    this.soft.dispose();
  }

  // ================================================================ building

  private buildRavi(): void {
    RaviVisual.whenReady(() => {
      const rig = RaviVisual.rig('body');
      this.rig = rig;
      this.sleeves = rollableSleeves(rig);
      wetten(rig, false);
      // (down to his wrists, till he rolls them up)
      this.sleeves.set(0, 0);
      for (const m of rig.meshes) {
        m.frustumCulled = false;
        m.castShadow = m.receiveShadow = true;
      }
      rig.root.position.copy(RAVI_AT).setY(ground(RAVI_AT.x, RAVI_AT.z));
      rig.root.rotation.y = -Math.PI / 2;
      this.scene.add(rig.root);
      this.poseRavi('idle', 0);
    });
  }

  private buildBoss(): void {
    const at = BOSS_AT.clone().setY(ground(BOSS_AT.x, BOSS_AT.z));
    const b = new Enemy(at, this.bYaw, 7, { name: 'THE BOSS', boss: true });
    b.setFurious();
    // (his hands go where the fight puts them, not to his chin)
    b.freeHands = true;
    this.boss = b;
    this.bossHV = hv(b);
    // Soaked and sandy: the sea's had him, and the beach
    const h = this.bossHV;
    if (h) {
      const sand = new THREE.Color(0xcdb58a);
      h.addStain(0.05, 1.18, 0.16, 0.12, sand);
      h.addStain(-0.09, 1.02, 0.12, 0.1, sand);
      h.model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = m.receiveShadow = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mm, i) => {
          const s = mm as THREE.MeshStandardMaterial;
          if (!/Suit|Shirt|Tie/.test(s.name)) return;
          const c = s.clone();
          // (a copy leaves behind what's painted into the cloth: the sand on him, the blood that'll soak it)
          c.onBeforeCompile = s.onBeforeCompile;
          c.customProgramCacheKey = s.customProgramCacheKey;
          c.color.multiplyScalar(0.72);
          c.roughness = Math.min(c.roughness, 0.5);
          if (Array.isArray(m.material)) m.material[i] = c;
          else m.material = c;
        });
      });
      b.mashable(true);
      this.mouth = new BrokenMouth(h);
      this.beaten = beatenFace(
        h.model,
        () => this.headFrame(),
        (o) => o.name === 'HitmanCap',
        () => {
          const q = this.rigPart('torso').getWorldQuaternion(new THREE.Quaternion());
          return { c: h.boneWorld('Neck', new THREE.Vector3()), up: V(0, 1, 0).applyQuaternion(q), fw: V(0, 0, -1).applyQuaternion(q) };
        }
      );
    }
    this.scene.add(b.root);
  }

  /** One of the boss's rig groups (the parts his model is driven from). */
  private rigPart(n: 'head' | 'torso'): THREE.Object3D {
    return (this.boss as unknown as { drive: Record<string, THREE.Object3D> }).drive[n];
  }

  /** The boss's head: its middle, which way is up out of the top of it, and which way his face looks. */
  private headFrame(): { c: THREE.Vector3; up: THREE.Vector3; fw: THREE.Vector3 } {
    const h = this.bossHV!;
    const head = h.boneWorld('Head', new THREE.Vector3());
    const neck = h.boneWorld('Neck', new THREE.Vector3());
    const up = head.clone().sub(neck).normalize();
    // (bent over Ravi, his head's tipped right back on his neck: the neck's no guide to it either)
    const own = this.headIn && this.headQuat();
    if (own) {
      const crown = this.headIn!.up.clone().applyQuaternion(own);
      return { c: head.clone().addScaledVector(crown, 0.085), up: crown, fw: this.headIn!.fw.clone().applyQuaternion(own) };
    }
    const qh = this.faceInHead ? this.headQuat() : null;
    if (qh) return { c: head.clone().addScaledVector(up, 0.085), up, fw: this.faceInHead!.clone().applyQuaternion(qh) };
    // (in the sand, getting up: his root's no guide to where his face is; his head is)
    if (this.rag || this.getUp) return { c: head.clone().addScaledVector(up, 0.085), up, fw: V(0, 0, -1).applyQuaternion(this.rigPart('head').getWorldQuaternion(new THREE.Quaternion())) };
    const fw = new THREE.Vector3(0, 0, -1).applyQuaternion(this.boss.root.getWorldQuaternion(new THREE.Quaternion()));
    const pitch = this.boss.pose?.head?.x ?? 0;
    fw.applyAxisAngle(new THREE.Vector3().crossVectors(up, fw).normalize(), -pitch * 0.5);
    return { c: head.clone().addScaledVector(up, 0.085), up, fw };
  }

  private buildCrowd(): void {
    const named: [string, number, { cap?: boolean; glasses?: boolean }][] = [
      ['SANJAY', 6, {}],
      ['DEV', 4, { cap: false, glasses: true }],
      ['MARCUS', 9, {}],
      ['OWEN', 7, { cap: false }],
      ['NIKHIL', 3, {}],
      ['TOMMY', 5, { cap: false }],
      ['RAJ', 2, { cap: false }]
    ];
    const shirts = [0x6f8fb8, 0xd9d4c8, 0x9c3d3d, 0x3d6b4a, 0x2b2b30, 0xc9b27a, 0x7a5c8e, 0xe0e0e0, 0x41618a, 0xb5654a];
    // Packed in, shoulder to shoulder, three deep in places
    const ROWS: [number, number, number][] = [
      // count, radius, angle offset
      [22, 4.45, 0],
      [18, 5.15, 0.09],
      [8, 5.85, 0.2]
    ];
    const modes: Fan['mode'][] = ['pump', 'both', 'shove', 'jump'];
    let n = 0;
    const add = (ang: number, r: number, i: number, nm?: [string, number, { cap?: boolean; glasses?: boolean }]): Fan => {
      const p = C.clone().add(V(Math.cos(ang) * r, 0, Math.sin(ang) * r));
      p.y = ground(p.x, p.z);
      const e = nm
        ? new Enemy(p, 0, nm[1], { name: nm[0], civilian: true })
        : new Enemy(p, 0, (i * 3 + 1) % 10, { name: `COWORKER ${i}`, civilian: true });
      if (nm) {
        e.restyleCrew(nm[2]);
        e.wearCrewKit();
      } else e.restyleCrew({ cap: i % 4 === 0, glasses: i % 3 === 0, shirt: shirts[i % shirts.length] });
      e.setSerious();
      this.scene.add(e.root);
      const f: Fan = { e, hv: hv(e), home: p.clone(), ph: i * 1.37, mode: modes[(i * 7 + 3) % 4], named: !!nm, run: null, pos: p.clone() };
      this.fans.push(f);
      return f;
    };
    ROWS.forEach(([count, r0, off], row) => {
      for (let i = 0; i < count; i++) {
        // The outer few bunched behind Ravi's side and the boss's
        const span = row === 2 ? (i < count / 2 ? 0 : Math.PI) + ((i % (count / 2)) / (count / 2) - 0.5) * 1.6 : (i / count) * Math.PI * 2;
        const ang = span + off + (row === 0 && i === 0 ? 0 : Math.sin(i * 3.1 + row) * 0.05);
        // Sanjay right behind where Ravi starts; the rest of the crew spread round the front row
        const nm = row === 0 && i % 3 === 0 && i / 3 < named.length ? named[i / 3] : undefined;
        const f = add(ang, r0 + Math.sin(i * 1.7 + row) * 0.15, n++, nm);
        if (row === 0 && i === 0) this.sanjay = f;
      }
    });
    this.sanjay.mode = 'pump';
    // (as he comes over at the end; till then he's not there)
    const home = (this.sanjayHome = new Enemy(this.sanjay.home.clone(), 0, 6, { name: 'SANJAY', civilian: true }));
    const ketchup = new THREE.MeshStandardMaterial({ color: 0xa8241a, roughness: 0.5 });
    for (const [x, y, w, h] of [[-0.02, -0.06, 0.25, 0.2], [-0.085, -0.19, 0.06, 0.13], [0.06, -0.165, 0.05, 0.1]] as const) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.012), ketchup);
      m.position.set(x, y, -0.141);
      home.addChestPatch(m);
    }
    home.setCalm();
    home.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
    home.root.visible = false;
    this.scene.add(home.root);
    // Some of them came prepared
    this.ring = new Level20Ring(C, ground, this.fans.length + 1, FLARES.map((f) => f[1]));
    this.scene.add(this.ring.group);
    for (const [i, words, ink] of SIGNS) {
      const f = this.fans[i];
      f.mode = 'sign';
      f.prop = handSign(words, ink, Math.sin(i * 5) * 0.09);
      f.e.root.add(f.prop);
    }
    for (const i of DRUMMERS) {
      const f = this.fans[i];
      f.mode = 'drum';
      const out = f.home.clone().sub(C).setY(0).normalize();
      f.home.copy(C).addScaledVector(out, 4.72);
      const d = oilDrum(i === 7 ? 0x2f5f8f : 0xb5532a);
      d.position.copy(C).addScaledVector(out, 4.2);
      d.position.y = ground(d.position.x, d.position.z) - 0.02;
      d.rotation.y = i;
      this.scene.add(d);
    }
    for (const [i, color] of FLARES) {
      const f = this.fans[i];
      f.mode = 'flare';
      const fl = handFlare(color);
      f.prop = fl.group;
      f.e.root.add(fl.group);
      this.flareTips.push({ tip: fl.tip, at: V(0, -50, 0) });
    }
    for (const f of this.fans) this.lod.add(f.e.root, !!f.prop);
    this.lod.add(home.root, true);
  }

  private buildGore(): void {
    this.bits = new Debris(this.particles, ground);
    this.wet = new Slobber(this.cine, ground(C.x, C.z));
    this.wet.onLens = (x, y, size, kind) => {
      if (this.view === this.cine) this.lens.hit(x, y, size, kind);
    };
    this.mess.add(this.wet.group, this.lens.mesh);
    this.scene.add(this.mess);
    const sand = this.beach.scene.children.find((o) => (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).geometry as THREE.PlaneGeometry).parameters?.width > 200 && (o as THREE.Mesh).geometry.attributes.color) as THREE.Mesh | undefined;
    if (sand) {
      // (the footprints all over the ring, laid on it)
      const tracks = this.scene.children.find((o) => ((o as THREE.Mesh).geometry as THREE.PlaneGeometry)?.parameters?.widthSegments === 56) as THREE.Mesh | undefined;
      const bed = (this.bed = new SoakSand(sand, tracks));
      bed.place(this.bp.x, this.bp.z);
      // (made ready here, laid when he goes down: till then the beach is whole)
      bed.lift();
      this.scene.add(bed.group);
      this.wet.floorAt = (x, z) => (bed.on ? bed.top(x, z) : ground(x, z));
      this.wet.soaks = true;
      this.wet.onFloor = (at, r, kind, v) => {
        if (kind === 'blood' || kind === 'pink') bed.drop(at.x, at.z, r, v, kind === 'pink' ? 0.4 : 0.85);
      };
    }
  }

  private buildUI(): void {
    const el = document.createElement('div');
    el.className = 'l20-ui';
    el.innerHTML = `
      <style>
        .l20-ui { position:absolute; inset:0; pointer-events:none; font-family: Impact, 'Arial Black', sans-serif; z-index: 30; }
        .l20-lb:before, .l20-lb:after { content:''; position:absolute; left:0; right:0; height:0; background:#000; transition:height .8s ease; }
        .l20-lb:before { top:0; } .l20-lb:after { bottom:0; }
        .l20-lb.open:before, .l20-lb.open:after { height: 11vh; }
        .l20-big { position:absolute; left:50%; top:20%; transform:translate(-50%,-50%) scale(1); color:#fff; font-size:min(15vw,150px); letter-spacing:6px;
          text-shadow: 0 0 2px #000, 0 6px 0 #b0151b, 0 10px 30px rgba(0,0,0,.6); opacity:0; white-space:nowrap; }
        .l20-sub { position:absolute; left:50%; bottom:15%; transform:translateX(-50%); color:#fff; font-family: 'Courier New', monospace; font-weight:bold;
          font-size:22px; letter-spacing:1px; text-shadow:0 2px 4px #000; opacity:0; transition:opacity .2s; white-space:nowrap; }
        .l20-sub b { color:#ffd54a; }
        .l20-fade { position:absolute; inset:0; background:#000; opacity:0; }
        .l20-dizzy { position:absolute; inset:0; opacity:0; background: radial-gradient(ellipse at center, rgba(0,0,0,0) 45%, rgba(40,0,0,.55) 82%, rgba(10,0,0,.85) 100%); }
        .l20-prompt { position:absolute; left:50%; bottom:24%; transform:translateX(-50%); color:#fff; font-size:26px; letter-spacing:3px; text-shadow:0 2px 6px #000, 0 0 2px #000;
          opacity:0; transition:opacity .25s; white-space:nowrap; }
        .l20-prompt b { display:inline-block; min-width:30px; padding:2px 8px; margin-right:10px; border:2px solid #ffd54a; border-radius:5px; color:#ffd54a; }
        .l20-stam { position:absolute; left:50%; bottom:31%; width:230px; margin-left:-115px; opacity:0; transition:opacity .18s; }
        .l20-stam span { display:block; margin-bottom:5px; text-align:center; color:#fff; font-size:13px; letter-spacing:4px; text-shadow:0 1px 4px #000, 0 0 2px #000; }
        .l20-stam div { height:9px; background:rgba(8,10,14,.62); border:1px solid rgba(255,255,255,.55); border-radius:2px; overflow:hidden; box-shadow:0 2px 8px rgba(0,0,0,.45); }
        .l20-stam i { display:block; height:100%; width:100%; background:#ffc93c; transform-origin:0 50%; }
        .l20-stam.low i { background:#ff7a2e; }
        .l20-stam.spent i { background:#d8302a; }
        .l20-stam.spent span { color:#ff6a5e; }
      </style>
      <div class="l20-lb"></div>
      <div class="l20-dizzy"></div>
      <div class="l20-big"></div>
      <div class="l20-prompt"><b>F</b>SAND IN HIS EYES</div>
      <div class="l20-stam"><span>STAMINA</span><div><i></i></div></div>
      <div class="l20-sub"></div>
      <div class="l20-fade"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    const q = (s: string): HTMLElement => el.querySelector<HTMLElement>(s)!;
    this.letterbox = q('.l20-lb');
    this.bigEl = q('.l20-big');
    this.subEl = q('.l20-sub');
    this.fadeEl = q('.l20-fade');
    this.dizzyEl = q('.l20-dizzy');
    this.promptEl = q('.l20-prompt');
    this.stamEl = q('.l20-stam');
    this.stamFill = q('.l20-stam i');
  }

  private bigT = 0;
  private big(text: string): void {
    this.bigEl.textContent = text;
    this.bigT = 0.0001;
  }

  private subT = 0;
  private sub(who: string, text: string, secs = 2.4): void {
    this.subEl.innerHTML = who ? `<b>${who}:</b> ${text}` : text;
    this.subEl.style.opacity = '1';
    this.subT = secs;
  }

  // ================================================================ Ravi, from outside

  /** His whole body, standing, posed for a beat of the walk-out (model space: facing +Z, his left +X). */
  private poseRavi(kind: 'idle' | 'roll' | 'guard' | 'bat' | 'cheer' | 'talk', k: number, side: 'l' | 'r' = 'l'): void {
    const rig = this.rig;
    if (!rig) return;
    const t = this.time;
    const breath = Math.sin(t * 1.6) * 1.2;
    const legs: SeatPose['legs'] = {
      l: { ankle: V(0.15, 0.078, 0.02), knee: V(0.15, 0, 1), turn: 10 },
      r: { ankle: V(-0.15, 0.078, -0.04), knee: V(-0.15, 0, 1), turn: -10 }
    };
    const relaxed: HandShape = HAND.relaxed;
    const fist: HandShape = HAND.fist;
    let lean = [0, 2, 2 + breath, 1, 0, -2];
    let twist: number[] | undefined;
    let hips = V(0, 0.89, 0);
    let arms: SeatPose['arms'] = {
      l: { wrist: V(0.22, 0.87, 0.04), along: V(0.03, -1, 0.12).normalize(), palm: V(-1, 0, 0), elbow: V(0.2, 0, -1).normalize(), shape: relaxed },
      r: { wrist: V(-0.22, 0.87, 0.04), along: V(-0.03, -1, 0.12).normalize(), palm: V(1, 0, 0), elbow: V(-0.2, 0, -1).normalize(), shape: relaxed }
    };
    if (kind === 'guard') {
      hips = V(0, 0.84, -0.02);
      lean = [6, 4, 4 + breath, 2, -4, -6];
      legs.l.ankle.set(0.17, 0.078, 0.16);
      legs.r.ankle.set(-0.16, 0.078, -0.18);
      const bob = Math.sin(t * 4.2) * 0.012;
      arms = {
        l: { wrist: V(0.13, 1.36 + bob, 0.3), along: V(-0.15, 0.55, 0.8).normalize(), palm: V(-1, 0, 0), elbow: V(0.4, -1, -0.2).normalize(), shape: fist },
        r: { wrist: V(-0.14, 1.32 + bob, 0.22), along: V(0.15, 0.55, 0.8).normalize(), palm: V(1, 0, 0), elbow: V(-0.4, -1, -0.2).normalize(), shape: fist }
      };
    } else if (kind === 'bat') {
      // The bat hanging from his right hand, its end in the sand
      arms.r = { wrist: V(-0.24, 0.86, 0.1), along: V(-0.05, -0.6, 0.8).normalize(), palm: V(1, 0, 0), elbow: V(-0.2, 0, -1).normalize(), shape: mixShape(fist, relaxed, 0.15) };
    } else if (kind === 'cheer') {
      // Both fists up over his head, legs hanging loose over their hands
      const w = Math.sin(t * 5) * 0.04;
      // (`k`: put down, his arms coming down with it)
      const mix = (a: number[], b: number[]): number[] => a.map((x, i) => THREE.MathUtils.lerp(x, b[i], k));
      const down = arms as Required<typeof arms>;
      if (this.outT < 0) {
        lean = mix([-4, -3, -2 + breath, -2, -6, -10], lean);
        legs.l.ankle.lerp(V(0.13, 0.12, 0.12), 1 - k);
        legs.r.ankle.lerp(V(-0.13, 0.1, 0.06), 1 - k);
      }
      const up: Required<typeof arms> = {
        l: { wrist: V(0.4, 1.86 + w, 0.08), along: V(0.18, 1, 0.05).normalize(), palm: V(0, 0, 1), elbow: V(1, 0, -0.3).normalize(), shape: fist },
        r: { wrist: V(-0.4, 1.86 - w, 0.08), along: V(-0.18, 1, 0.05).normalize(), palm: V(0, 0, 1), elbow: V(-1, 0, -0.3).normalize(), shape: fist }
      };
      const arm = (sd: 'l' | 'r'): (typeof up)['l'] => {
        const a = up[sd];
        const b = down[sd];
        const x = sd === 'l' ? 1 : -1;
        // (round by the front of him, not through his shoulder)
        const wrist = a.wrist.clone().lerp(b.wrist, k).add(V(0.12 * x, 0, 0.3).multiplyScalar(Math.sin(Math.PI * k)));
        return { wrist, along: a.along.clone().lerp(b.along, k).add(V(0, 0, 0.8 * Math.sin(Math.PI * k))).normalize(), palm: a.palm.clone().lerp(b.palm, k).normalize(), elbow: a.elbow.clone().lerp(b.elbow, k).normalize(), shape: mixShape(a.shape, b.shape, k) };
      };
      arms = k <= 0 ? up : k >= 1 ? down : { l: arm('l'), r: arm('r') };
    } else if (kind === 'talk') {
      // Stood talking: his weight on one leg, his head on whoever it is, a hand out when he's making a point
      const m = this.manner;
      hips = V(0.018, 0.885, 0);
      lean = [0, 1, 2 + breath, 1, m.nod * 8, -3 + m.nod * 16];
      twist = [0, 0, 2, 3, 0.45 * m.look, 0.55 * m.look];
      const r = arms.r!;
      const out = { wrist: V(-0.2, 1.14 + 0.012 * Math.sin(t * 7), 0.34), along: V(0.16, 0.25, 1).normalize(), palm: V(0.45, 0.9, 0).normalize(), elbow: V(-0.35, -0.8, -0.5).normalize(), shape: HAND.open };
      const q = m.open;
      arms.r = q <= 0 ? r : { wrist: r.wrist.clone().lerp(out.wrist, q), along: r.along.clone().lerp(out.along, q).normalize(), palm: r.palm.clone().lerp(out.palm, q).normalize(), elbow: r.elbow.clone().lerp(out.elbow, q).normalize(), shape: mixShape(r.shape, out.shape, q) };
    } else if (kind === 'roll') {
      // One forearm held across in front of him; the other hand rolling its sleeve up it, a turn at a time
      const s = side === 'l' ? 1 : -1;
      const held = side;
      const roller = side === 'l' ? 'r' : 'l';
      lean = [2, 4, 6 + breath, 6, 14, 18];
      const heldArm = {
        wrist: V(-0.04 * s, 1.12, 0.34),
        along: V(-0.95 * s, 0.06, 0.3).normalize(),
        palm: V(0, -1, 0),
        elbow: V(1 * s, -0.4, -0.2).normalize(),
        shape: relaxed
      };
      const pre: SeatPose = { hips, lean, legs, arms: { [held]: heldArm, [roller]: arms[roller] } };
      rig.seat(pre);
      // Where his forearm is now, elbow to wrist
      const el = rig.at(`lowerarm_${held}`);
      const wr = rig.at(`hand_${held}`);
      const cut = sleeveEdge(k);
      const turn = Math.sin(k * Math.PI * 6) * 0.5 + 0.5;
      const P = el.clone().lerp(wr, Math.min(0.96, cut + 0.04));
      P.y += 0.045 + turn * 0.015;
      P.z += 0.012 - turn * 0.02;
      arms = {
        [held]: heldArm,
        [roller]: {
          wrist: P.add(V(0.03 * s, 0, 0.0)),
          along: V(0.3 * s, -0.35, 0.88).normalize(),
          palm: V(-0.1 * s, -1, -0.25 * turn).normalize(),
          elbow: V(-1 * s, -0.5, -0.3).normalize(),
          shape: mixShape(relaxed, fist, 0.45 + turn * 0.35)
        }
      };
    }
    rig.seat({ hips, lean, twist, legs, arms });
  }
  /** Ravi, talking: a nod (0..1, down), his head turned to his left (degrees), his right hand held out (0..1). */
  private manner = { nod: 0, look: 0, open: 0 };

  // ================================================================ the walk-out

  private updateIntro(dt: number): void {
    const t = this.t;
    const rig = this.rig;
    const lookAt = (from: THREE.Vector3, at: THREE.Vector3, fov: number): void => {
      this.cine.position.copy(from);
      this.cine.lookAt(at);
      if (Math.abs(this.cine.fov - fov) > 0.01) {
        this.cine.fov = fov;
        this.cine.updateProjectionMatrix();
      }
    };
    this.view = this.cine;
    const gy = ground(C.x, C.z);
    if (t < SHOT_B) {
      // The ring from above, coming round and down: all of them, and the two in the middle
      const k = smooth(t / SHOT_B);
      const a = 0.9 + k * 1.1;
      const r = 11 - k * 3.2;
      lookAt(V(C.x + Math.cos(a) * r, gy + 5.6 - k * 3.0, C.z + Math.sin(a) * r), V(C.x, gy + 1.1, C.z), 50);
      this.poseRavi('idle', 0);
      if (t > 0.6 && t - dt <= 0.6) this.big('RA-VI!');
    } else if (t < SHOT_C) {
      // Ravi: the sleeves, one then the other
      const c = t - SHOT_B;
      const fwd = V(-1, 0, 0);
      const left = V(0, 0, 1);
      const base = RAVI_AT.clone().setY(ground(RAVI_AT.x, RAVI_AT.z));
      const drift = c * 0.02;
      lookAt(base.clone().addScaledVector(fwd, 1.0 - drift).addScaledVector(left, -0.32).add(V(0, 1.36, 0)), base.clone().addScaledVector(fwd, 0.24).add(V(0, 1.1, 0)), 42);
      const kl = clamp01((c - 0.4) / 2.0);
      const kr = clamp01((c - 2.8) / 2.0);
      if (c < 2.6) this.poseRavi('roll', smooth(kl), 'l');
      else this.poseRavi('roll', smooth(kr), 'r');
      this.sleeves?.set(smooth(kl), smooth(kr));
    } else if (t < SHOT_D) {
      // The boss: the knuckles, then the neck
      const c = t - SHOT_C;
      const bAt = this.bp.clone().setY(ground(this.bp.x, this.bp.z));
      lookAt(bAt.clone().add(V(1.3, 1.5, -0.35 + c * 0.03)), bAt.clone().add(V(0, 1.42, 0)), 38);
      this.poseRavi('idle', 0);
      this.sleeves?.set(1, 1);
      this.bossCrack(c);
      // Over his knuckles, at Ravi
      if (c > 0.2 && !this.tauntDone) {
        this.tauntDone = true;
        this.sub('THE BOSS', 'This will be your last day off, Ravi!!', 2.9);
        this.ctx.audio.enemyShout(1.2);
      }
      const talking = c > 0.2 && c < 2.5;
      this.boss.speaking = talking;
      if (talking && Math.floor(c / 0.09) !== Math.floor((c - dt) / 0.09)) this.ctx.audio.dialogueBlip(0.62);
    } else {
      // Over his shoulder at the boss, the guards come up — FIGHT — and into his eyes
      const c = t - SHOT_D;
      this.poseRavi('guard', 0);
      this.boss.pose = this.guardPose(0);
      const eye = RAVI_AT.clone().setY(ground(RAVI_AT.x, RAVI_AT.z) + EYE);
      const over = RAVI_AT.clone().add(V(1.05, ground(RAVI_AT.x, RAVI_AT.z) + 1.78, 0.62));
      const headAt = this.boss.headWorld(Level20Scene._a);
      const k = smooth((c - 1.6) / 0.8);
      const from = over.clone().lerp(eye, k);
      const at = headAt.clone().lerp(eye.clone().add(V(-3, 0, 0)), k * 0.6);
      lookAt(from, at, THREE.MathUtils.lerp(45, 72, k));
      if (c > 0.9 && c - dt <= 0.9) {
        this.big('FIGHT!');
        this.ctx.audio.knockoutHit(3);
      }
      if (rig) rig.root.visible = k < 0.6;
      if (t >= FIGHT_AT) this.startFight(false);
    }
  }

  /**
   * The boss, cracking his knuckles and his neck at him (c: seconds into the shot): one fist
   * pushed into the other palm and rolled till it pops, then the other, his arms let down, and
   * the neck. Every bit of it is a blend from the one before.
   */
  private bossCrack(c: number): void {
    const b = this.boss;
    const { audio } = this.ctx;
    const push = (from: number, to: number): number => smooth((c - from) / 0.16) * (1 - smooth((c - to) / 0.2));
    const bump = push(0.72, 0.94) + push(1.18, 1.36) + push(2.1, 2.34);
    const roll = smooth((c - 1.1) / 0.26);
    // Up into it; over to the other hand; and down
    const up = smooth(c / 0.62);
    const swap = smooth((c - 1.5) / 0.48);
    const down = smooth((c - 2.42) / 0.55);
    let p = blend(hanging(), fistInPalm('R', bump, roll), up);
    // (the hands part to change over)
    if (swap > 0) p = blend(p, fistInPalm('L', bump, 0.4), swap);
    const part = Math.sin(Math.PI * swap) * 0.075;
    p.handL!.x -= part;
    p.handR!.x += part;
    if (down > 0) p = blend(p, hanging(), down);
    // The neck, one way and the other; then the stare
    const tiltL = smooth((c - 2.72) / 0.34) * (1 - smooth((c - 3.12) / 0.34));
    const tiltR = smooth((c - 3.28) / 0.34) * (1 - smooth((c - 3.7) / 0.36));
    const breath = Math.sin(c * 2.6) * 0.004;
    b.pose = {
      ...p,
      stance: 0.45,
      // (his weight goes into each one, and off the side his head's going to)
      lean: -0.03 - 0.05 * bump - 0.06 * smooth((c - 3.75) / 0.5),
      shift: V((tiltR - tiltL) * 0.02, breath + 0.012 * bump, 0),
      head: new THREE.Euler(-0.1 * up * (1 - down) - 0.05 * bump, (tiltL - tiltR) * 0.12, (tiltL - tiltR) * 0.42)
    };
    const pops = [0.86, 1.32, 2.24, 3.0, 3.58];
    for (let i = 0; i < pops.length; i++) {
      if (c < pops[i] || this.crackDone[i]) continue;
      this.crackDone[i] = true;
      if (i < 3) audio.knuckleCrack([6, 3, 5][i]);
      else audio.neckCrack();
    }
    this.bossHV?.setMouth(c > 3.8 ? 0.35 : 0.12 * bump, 0.3);
  }
  private crackDone = [false, false, false, false, false];

  private startFight(fromCheckpoint: boolean): void {
    this.phase = 'fight';
    this.t = 0;
    this.stamina = 1;
    this.spent = false;
    this.letterbox.classList.remove('open');
    this.view = this.cam;
    if (this.rig) this.rig.root.visible = false;
    this.arms.root.visible = true;
    this.sleeves?.set(1, 1);
    this.pos.copy(RAVI_AT);
    this.yaw = Math.PI / 2;
    this.pitch = -0.04;
    this.bp.copy(BOSS_AT);
    this.bYaw = -Math.PI / 2;
    this.bState = 'circle';
    this.bCool = fromCheckpoint ? 1.8 : 1.2;
    this.hud.show();
    this.hud.setHealth(Math.ceil(this.hp));
    this.hud.setBoss('THE BOSS', 1);
    this.ctx.audio.startBossMusic();
    this.chantLevel = 0.32;
    this.roar?.set(0.55);
    if (fromCheckpoint) {
      this.big('FIGHT!');
      this.ctx.audio.knockoutHit(3);
    }
    if (!this.ctx.input.pointerLocked) this.ctx.input.requestPointerLock();
  }

  // ================================================================ the fight

  private updateFight(dt: number): void {
    const { input, audio } = this.ctx;
    // Look
    const md = input.consumeMouseDelta();
    this.yaw -= md.dx * 0.0022;
    this.pitch = THREE.MathUtils.clamp(this.pitch - md.dy * 0.0022, -1.1, 1.0);
    // Move: light on his feet, round the ring
    const f = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const s = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    const fw = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rt = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const want = fw.multiplyScalar(f).addScaledVector(rt, s);
    if (want.lengthSq() > 1) want.normalize();
    const blocking = this.updateStamina(dt, input.rightHeld);
    want.multiplyScalar((f < 0 ? 2.8 : 3.4) * (blocking ? 0.55 : 1));
    this.vel.lerp(want, Math.min(1, dt * 12));
    this.pos.addScaledVector(this.vel, dt);
    this.keepApart();
    this.keepInRing(this.pos, true);
    const speed = this.vel.length();
    this.stepAcc += speed * dt;
    if (this.stepAcc > 0.62) {
      this.stepAcc = 0;
      audio.footstep(false, false);
      this.particles.dust(V(this.pos.x, ground(this.pos.x, this.pos.z) + 0.05, this.pos.z), 0.25, 0.25);
    }
    // Hands
    this.arms.blocking = blocking;
    this.arms.move = Math.min(1, speed / 3);
    if (input.wasPressed('KeyQ')) this.throwPunch('l');
    if (input.wasPressed('KeyE')) this.throwPunch('r');
    for (const sd of ['l', 'r'] as const) {
      // Landed (or not) as the arm reaches full stretch
      const e = this.arms.extension(sd);
      if (e >= 0.98 && !this.checked[sd]) {
        this.checked[sd] = true;
        this.landPunch(sd);
      }
    }
    // Under 60% he's there for the taking: a fistful of beach in his face
    const canSand = !this.sandUsed && this.bHp <= BOSS_HP * 0.6 && this.bState !== 'stagger';
    this.promptEl.style.opacity = canSand ? '1' : '0';
    if (canSand && input.wasPressed('KeyF')) {
      this.startSand();
      return;
    }
    this.updateBoss(dt);
    this.placeCamera(dt);
    this.hud.setHealth(Math.ceil(this.hp));
    this.hud.setBoss('THE BOSS', this.bHp / BOSS_HP);
    if (!input.pointerLocked && input.mouseHeld) input.requestPointerLock();
  }

  /** Only for covering up: whether he can (he's asking to if `held`), and the bar for it, there only while it matters. */
  private updateStamina(dt: number, held: boolean): boolean {
    if (this.spent && this.stamina >= BLOCK.back) this.spent = false;
    const blocking = held && !this.spent;
    if (blocking) {
      this.sinceBlock = 0;
      this.stamina = Math.max(0, this.stamina - BLOCK.hold * dt);
      if (this.stamina <= 0) this.guardGone();
    } else {
      this.sinceBlock += dt;
      if (this.sinceBlock > BLOCK.wait) this.stamina = Math.min(1, this.stamina + BLOCK.regain * dt);
    }
    const el = this.stamEl;
    el.style.opacity = blocking || this.stamina < 1 ? '1' : '0';
    el.classList.toggle('spent', this.spent);
    el.classList.toggle('low', !this.spent && this.stamina < 0.3);
    this.stamFill.style.transform = `scaleX(${this.stamina.toFixed(3)})`;
    return blocking && !this.spent;
  }

  /** Nothing left to hold them up with: his arms drop. */
  private guardGone(): void {
    this.stamina = 0;
    this.spent = true;
    this.arms.blocking = false;
    this.arms.knock(V(0, -0.08, 0.08), 0.8);
    this.ctx.audio.effortGrunt(0.6);
  }

  private throwPunch(sd: 'l' | 'r'): void {
    if (!this.arms.punch(sd)) return;
    this.checked[sd] = false;
    const { audio } = this.ctx;
    audio.punchSwish();
    if (sd === 'r') audio.effortGrunt(0.5);
    // The shoulder into it
    this.rollV += sd === 'r' ? -0.5 : 0.3;
    this.flurry += 1;
    const free = this.bState === 'circle' || this.bState === 'step' || (this.bState === 'recover' && this.bT > 0.12);
    // Now and then he reads it and slips it: leans out of the way, left or right, and it goes past his ear
    if (free && this.dodgeCd <= 0 && Math.random() < Math.min(0.32, 0.16 + this.heat * 0.05)) {
      this.bState = 'dodge';
      this.bT = 0;
      this.dodgeCd = 1.1;
      // (mostly away from the hand coming: Ravi's left lands on his right)
      this.dodgeSide = (sd === 'l' ? -1 : 1) * (Math.random() < 0.25 ? -1 : 1);
      return;
    }
    // He sees it coming, more and more the more he's taking, and covers up
    const p = Math.min(0.75, 0.25 + this.heat * 0.14);
    if (free && Math.random() < p) {
      this.bState = 'block';
      this.bT = 0;
      this.absorbed = 0;
    }
  }

  private landPunch(sd: 'l' | 'r'): void {
    const { audio, bus } = this.ctx;
    const eye = this.cam.getWorldPosition(Level20Scene._a);
    const look = this.cam.getWorldDirection(Level20Scene._b);
    const head = this.boss.headWorld(new THREE.Vector3());
    const chest = head.clone().add(V(0, -0.42, 0));
    const toH = head.clone().sub(eye);
    const toC = chest.clone().sub(eye);
    const onHead = toH.length() < 1.3 && look.angleTo(toH) < 0.32;
    const onBody = !onHead && toC.length() < 1.3 && look.angleTo(toC) < 0.45;
    if (!onHead && !onBody) return;
    if (this.bState === 'dodge' && this.bT < 0.42) {
      // Slipped: nothing but air, and Ravi carried on after it
      this.vel.addScaledVector(look.clone().setY(0).normalize(), 0.7);
      this.rollV += sd === 'r' ? -0.4 : 0.4;
      if (Math.random() < 0.5) this.ctx.audio.crowdOoh(0.2);
      return;
    }
    // Covered up and facing him: it goes on the gloves... the forearms
    const facing = V(-Math.sin(this.bYaw), 0, -Math.cos(this.bYaw)).dot(eye.clone().sub(this.bp).setY(0).normalize()) > 0.4;
    const blocked = this.bState === 'block' && facing;
    let dmg = RAVI_DMG[sd][onHead ? 1 : 0];
    if (blocked) {
      dmg *= 0.15;
      this.absorbed++;
    }
    // Arms like lead after a flurry
    if (this.flurry > 4) dmg *= 0.55;
    // Caught him winding up: rocks him harder
    const counter = this.bState === 'windup';
    if (counter && !blocked) dmg *= 1.3;
    if (!blocked) this.heat += onHead ? 1 : 0.6;
    this.bHp = Math.max(0, this.bHp - dmg);
    this.lastHitT = this.time;
    // His hands pay for it too
    this.knuckK = Math.min(1, this.knuckK + (blocked ? 0.012 : onHead ? 0.045 : 0.025));
    audio.punchImpact(onHead && !blocked);
    if (!blocked) {
      bus.emit(Events.HitMarker, { lethal: this.bHp <= 0 });
      this.boss.flinch(onHead ? 1 : 0.6);
      // His head snapped round with it
      const side = sd === 'l' ? 1 : -1;
      this.bSnapV.add(V(onHead ? -3.5 : 1.5, side * (onHead ? 7 : 3), side * 2));
      this.bRock = Math.min(1, this.bRock + (onHead ? 0.45 : 0.25));
      const at = onHead ? head : chest;
      // Sea water and sweat off him, and later on, blood
      this.particles.spit(at.clone(), look.clone().add(V(0, 0.3, 0)), ground(at.x, at.z));
      if (onHead && this.bHp < BOSS_HP * 0.6 && Math.random() < 0.6) this.particles.bloodSpray(at.clone(), look.clone(), false, ground(at.x, at.z));
      if (onHead && Math.random() < 0.5) audio.enemyGrunt('oof');
      // Rocked back off his feet: a right hand to the head as he winds up, or now and then a clean one
      const rocked = this.staggerImmune <= 0 && onHead && sd === 'r' && (counter ? Math.random() < 0.7 : Math.random() < 0.25);
      if (rocked) {
        this.bState = 'stagger';
        this.bT = 0;
        this.bCombo = 0;
        this.staggerImmune = 2.2;
        this.bVel.addScaledVector(look.setY(0).normalize(), 2.2);
      }
      this.roar?.set(0.85);
      if (Math.random() < 0.35) this.ctx.audio.crowdOoh(0.25);
    } else {
      this.bSnapV.add(V(-1, 0, 0));
    }
    this.arms.knock(V(0, 0, 0.02));
    if (this.bHp <= 0) this.startFinish();
  }

  /** Never inside each other. */
  private keepApart(): void {
    const d = Level20Scene._a.subVectors(this.pos, this.bp).setY(0);
    const L = d.length();
    const MIN = 0.82;
    if (L < MIN && L > 1e-4) {
      d.multiplyScalar((MIN - L) / L);
      this.pos.addScaledVector(d, 0.6);
      this.bp.addScaledVector(d, -0.4);
    }
  }

  /** Back off the crowd: they shove you back in. */
  private keepInRing(p: THREE.Vector3, ravi: boolean): void {
    const d = Level20Scene._b.subVectors(p, C).setY(0);
    const L = d.length();
    if (L <= RING) return;
    p.addScaledVector(d, -(L - RING) / L);
    if (ravi) {
      this.vel.addScaledVector(d.normalize(), -2.5);
      if (this.shoveCd <= 0) {
        this.shoveCd = 1.2;
        this.knockV.add(d.clone().multiplyScalar(-0.6));
        this.ctx.audio.enemyShout(4);
      }
    }
  }

  private placeCamera(dt: number): void {
    // Knocked about, springing back
    this.knockV.addScaledVector(this.knock, -90 * dt).multiplyScalar(Math.max(0, 1 - dt * 9));
    this.knock.addScaledVector(this.knockV, dt);
    this.rollV += (-this.roll * 60 - this.rollV * 9) * dt;
    this.roll += this.rollV * dt;
    const speed = this.vel.length();
    this.bobT += dt * (2 + speed * 2.2);
    const bob = Math.sin(this.bobT * 2) * 0.012 * Math.min(1, speed / 2 + 0.3);
    const gy = ground(this.pos.x, this.pos.z);
    // Hurt, the world swims: slow, out of step, worse the less he has left; his head drifting, his balance going
    const dz = this.dizzy();
    const t = this.time;
    const sw = dz * (0.7 + 0.3 * Math.sin(t * 0.37));
    const lat = (Math.sin(t * 0.61 + 0.4) + 0.4 * Math.sin(t * 1.43)) * 0.055 * sw;
    this.cam.position.set(
      this.pos.x + this.knock.x * 0.3 + Math.cos(this.yaw) * lat,
      gy + EYE + bob + this.knock.y * 0.2 + Math.sin(t * 0.9) * 0.02 * sw,
      this.pos.z + this.knock.z * 0.3 - Math.sin(this.yaw) * lat
    );
    this.cam.rotation.order = 'YXZ';
    this.cam.rotation.set(
      this.pitch + this.knock.y + (Math.sin(t * 0.71) + 0.4 * Math.sin(t * 1.7 + 2)) * 0.04 * sw,
      this.yaw + this.knock.x + (Math.sin(t * 0.53 + 1) + 0.5 * Math.sin(t * 1.31 + 2)) * 0.06 * sw,
      this.roll + this.knock.z + (Math.sin(t * 0.83) + 0.5 * Math.sin(t * 0.29 + 0.5)) * 0.08 * sw
    );
  }

  // ================================================================ sand in his eyes

  private buildSand(): void {
    const N = 170;
    this.grains = new THREE.InstancedMesh(new THREE.BoxGeometry(0.011, 0.011, 0.011), new THREE.MeshStandardMaterial({ color: 0xd9c69c, roughness: 1 }), N);
    this.grains.frustumCulled = false;
    this.grains.visible = false;
    this.scene.add(this.grains);
    for (let i = 0; i < N; i++) this.grain.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 });
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshStandardMaterial({ color: 0x700707, roughness: 0.2 }), 24);
    this.drops.frustumCulled = false;
    this.drops.visible = false;
    this.scene.add(this.drops);
    for (let i = 0; i < 24; i++) this.drop.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, stopY: 0, shirt: false });
    this.kick = new DropKickViewmodel(this.cam);
    this.kick.onEvent = (e) => {
      const { audio } = this.ctx;
      if (e === 'launch') audio.kickWhoosh();
      else if (e === 'impact') {
        const d = this.bp.clone().sub(this.pos).setY(0);
        if (d.length() > 2.5) return;
        this.kick.hit = true;
        this.downDir.copy(d.normalize());
        this.startBossRag(this.downDir);
        // (the kick takes a lump out of him, but the fists have to finish it)
        this.bHp = Math.max(6, this.bHp - 12);
        this.heat += 2;
        audio.punchImpact(true);
        audio.knockoutHit(2.5);
        audio.enemyGrunt('oof');
        this.roar?.set(1);
        audio.crowdOoh(0.6);
        this.ctx.bus.emit(Events.HitMarker, { lethal: false });
        const at = this.boss.headWorld(new THREE.Vector3()).add(V(0, -0.45, 0));
        this.particles.spit(at, this.downDir.clone().add(V(0, 0.4, 0)), ground(at.x, at.z));
      } else if (e === 'land') audio.backLanding();
      else if (e === 'up') audio.scuff();
    };
  }

  private startSand(): void {
    this.phase = 'sand';
    this.sandUsed = true;
    this.sandT = 0;
    this.sandStep = 0;
    this.kickT = 0;
    this.promptEl.style.opacity = '0';
    this.arms.blocking = false;
    this.vel.set(0, 0, 0);
    this.bVel.set(0, 0, 0);
    this.ctx.audio.effortGrunt(0.4);
  }
  private kickT = 0;

  /**
   * Down on one knee, a hand through the sand and a fistful of it up into his face; he's
   * clawing at his eyes; Ravi's up and running, and both boots into his chest. Then both
   * of them up off the sand, and on.
   */
  private updateSand(dt: number): void {
    const { audio } = this.ctx;
    this.sandT += dt;
    const t = this.sandT;
    const b = this.boss;
    const h = this.bossHV;
    const gy = ground(this.pos.x, this.pos.z);
    const head = b.headWorld(new THREE.Vector3());
    const toB = this.bp.clone().sub(this.pos).setY(0);
    const dist = toB.length();
    toB.normalize();
    const eye = V(this.pos.x, gy + EYE, this.pos.z);
    const yp = yawPitchTo(eye, head);
    let wantPitch = yp.pitch;
    let dip = 0;
    // 1. Down to the sand, a hand through it, and up into his face
    if (this.sandStep <= 2 && t < 0.8) {
      const k = smooth(t / 0.22) * (1 - smooth((t - 0.55) / 0.25));
      dip = 0.62 * k;
      wantPitch = yp.pitch - 0.3 * k;
      this.arms.sweep(clamp01((t - 0.1) / 0.38));
      if (this.sandStep === 0 && t > 0.34) {
        this.sandStep = 1;
        this.throwSand(head);
        audio.punchSwish();
        audio.scuff();
      }
    } else this.arms.sweep(null);
    // It gets him: blind, clawing at his eyes, backing off
    if (this.sandStep === 1 && t > 0.52) {
      this.sandStep = 2;
      audio.enemyShout(1);
      audio.enemyGrunt('strain');
      audio.crowdOoh(0.5);
      this.roar?.set(1);
      b.flinch(1);
    }
    if (this.sandStep >= 2 && this.downT < 0) {
      const w = this.time;
      b.pose = {
        handL: V(-0.045 + Math.sin(w * 9) * 0.02, 1.56, -0.15),
        handR: V(0.045 + Math.sin(w * 8 + 1) * 0.02, 1.55, -0.14),
        curl: 0.45,
        lean: 0.32,
        crouch: 0.14,
        head: new THREE.Euler(0.38, Math.sin(w * 6) * 0.25, Math.sin(w * 4.3) * 0.12)
      };
      this.eyesTo(0.04);
      this.screamTo(0.6);
      if (t < 1.6) this.bp.addScaledVector(toB, 0.45 * dt);
    }
    // 2. Up, and at him
    if (this.sandStep === 2 && t > 0.8) {
      const step = Math.min(Math.max(0, dist - 1.75), 6.5 * dt);
      this.pos.addScaledVector(toB, step);
      this.stepAcc += step;
      if (this.stepAcc > 0.7) {
        this.stepAcc = 0;
        audio.footstep(false, false);
        this.particles.dust(V(this.pos.x, gy + 0.05, this.pos.z), 0.25, 0.3);
      }
      if (dist - step <= 1.8 || t > 1.9) {
        this.sandStep = 3;
        this.kickT = 0;
        this.kick.start();
        this.arms.hideArms(true);
      }
    }
    // 3. Both boots
    if (this.sandStep === 3) {
      this.kickT += dt;
      this.kick.update(dt);
      // (carried on into him till they land)
      if (this.kickT < DropKickViewmodel.IMPACT_T && dist > 1.05) this.pos.addScaledVector(toB, Math.min(dist - 1.05, 3.4 * dt));
      if (!this.kick.engaged) {
        this.sandStep = 4;
        this.arms.hideArms(false);
      }
    }
    if (this.getUp) {
      // (what he's getting up into: his guard, low)
      b.setWalk(0);
      b.pose = { ...this.guardPose(0.5), crouch: 0.22, lean: -0.18 };
      this.eyesTo(0.75);
      this.screamTo(0.3);
    } else if (this.rag) {
      this.eyesTo(0.15);
      this.screamTo(0.5);
    }
    // 4. Both up: back to it
    if (this.sandStep === 4 && this.downT < 0) {
      this.phase = 'fight';
      this.bState = 'circle';
      this.bT = 0;
      this.bCool = 1.1;
      b.root.rotation.x = 0;
    }
    b.yaw = this.bYaw;
    if (!this.rag) {
      b.root.rotation.set(0, this.bYaw, 0);
      b.root.position.set(this.bp.x, ground(this.bp.x, this.bp.z), this.bp.z);
    }
    // His eyes on the boss throughout (except where the kick takes them)
    if (this.sandStep < 3 || this.sandStep === 4) {
      this.yaw += wrapAngle(yp.yaw - this.yaw) * Math.min(1, dt * 6);
      this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * 6);
    }
    this.vel.set(0, 0, 0);
    this.keepInRing(this.pos, false);
    this.placeCamera(dt);
    this.cam.position.y -= dip;
    if (this.sandStep === 3) this.kick.applyCamera({ camera: this.cam, eyeHeight: EYE, pitch: this.pitch, yaw: this.yaw } as unknown as FPSPlayer);
    this.hud.setBoss('THE BOSS', this.bHp / BOSS_HP);
    this.hud.setHealth(Math.ceil(this.hp));
  }

  /** Both boots in his chest: off his feet and into the sand, all of him loose. */
  private startBossRag(dir: THREE.Vector3): void {
    const b = this.boss;
    b.root.updateMatrixWorld(true);
    const rag = new PoseRagdoll(b, groundBody(ground, this.bp.x, this.bp.z));
    // As far as the crowd lets him go
    const o = this.bp.clone().sub(C).setY(0);
    const bd = o.dot(dir);
    const room = -bd + Math.sqrt(Math.max(0, bd * bd - (o.lengthSq() - RING * RING)));
    const sp = THREE.MathUtils.clamp(room * 1.4, 1.6, 4.2);
    // His top half taken back harder than his feet: over backwards
    for (const [name, body] of rag.bodies) {
      const f = name.startsWith('shin') ? 0.4 : name.startsWith('leg') ? 0.6 : name === 'pelvis' ? 0.8 : 1.05;
      const up = name.startsWith('shin') ? 0.4 : name.startsWith('leg') ? 0.7 : name === 'pelvis' ? 1.0 : 1.6;
      body.velocity.set(dir.x * sp * f, up, dir.z * sp * f);
    }
    const tip = new THREE.Vector3().crossVectors(V(0, 1, 0), dir).normalize();
    rag.part('torso').angularVelocity.set(tip.x * 3.2, 0, tip.z * 3.2);
    this.rag = rag;
    this.ragThud = false;
    this.downT = 0;
    this.boss.setWalk(0);
  }

  /** (After his own update.) Loose in the sand; then up out of it, back into his own feet. */
  private updateBossRag(dt: number): void {
    const { audio } = this.ctx;
    if (this.rag) {
      const r = this.rag;
      this.downT += dt;
      r.step(dt);
      const pel = r.part('pelvis').position;
      this.bp.x = pel.x;
      this.bp.z = pel.z;
      const torso = r.part('torso').position;
      if (!this.ragThud && torso.y < ground(torso.x, torso.z) + 0.3) {
        this.ragThud = true;
        audio.bodyThud(2.5);
        this.particles.dust(V(torso.x, ground(torso.x, torso.z) + 0.05, torso.z), 0.9, 1.1);
        audio.crowdOoh(0.5);
      }
      if ((this.downT > 1.35 && r.motion() < 0.35) || this.downT > 2.6) this.beginGetUp();
      return;
    }
    if (!this.getUp) return;
    const g = this.getUp;
    g.t += dt;
    this.downT += dt;
    // From where the physics left him, through sitting up and a crouch with a hand in the sand, to his feet
    const T = [0, 0.45, 1.0, 1.6, 2.35];
    const keys = [g.from, g.k0, g.k1, g.k2, captureLimbs(this.boss)];
    let i = 0;
    while (i < T.length - 2 && g.t > T[i + 1]) i++;
    const k = smooth(clamp01((g.t - T[i]) / (T[i + 1] - T[i])));
    this.gPose = blendLimbs(keys[i], keys[i + 1], k, this.gPose);
    // (his hands back on what his update has them doing only as he's back on his feet)
    applyLimbs(this.boss, this.gPose, i === T.length - 2 ? k : 0);
    if (g.t > 0.5 && g.t - dt <= 0.5) audio.enemyGrunt('strain');
    if (g.t > 1.15 && g.t - dt <= 1.15) audio.scuff();
    if (g.t > 1.7 && g.t - dt <= 1.7) audio.enemyShout(1.4);
    if (g.t >= T[T.length - 1]) {
      this.getUp = null;
      this.downT = -1;
    }
  }

  private beginGetUp(): void {
    const from = this.rag!.current();
    this.rag = null;
    // Which way he lies: his head that way, his feet (and the way he'll get up facing) this
    const B = V(0, 1, 0).applyQuaternion(from.torso.q).setY(0);
    if (B.lengthSq() < 0.04) B.copy(this.downDir);
    B.normalize();
    const F = B.clone().negate();
    const U = V(0, 1, 0);
    const R = new THREE.Vector3().crossVectors(F, U);
    const P0 = from.pelvis.p.clone();
    const gy = ground(P0.x, P0.z);
    const d = (...v: [THREE.Vector3, number][]) => v.reduce((a, [w, k]) => a.addScaledVector(w, k), new THREE.Vector3()).normalize();
    const L = (hips: THREE.Vector3, parts: Omit<Layout, 'hips'>): LimbPose => layoutPose({ hips, ...parts } as Layout);
    // Flat on his back
    const k0 = L(P0.clone().setY(gy + 0.13), {
      pelvis: { along: B, front: U },
      torso: { along: B, front: U },
      head: { along: d([B, 1], [U, 0.15]), front: d([U, 1], [F, 0.2]) },
      armL: { along: d([F, 1], [R, -0.3]), front: U },
      armR: { along: d([F, 1], [R, 0.3]), front: U },
      foreL: { along: d([F, 1], [R, -0.2]), front: U },
      foreR: { along: d([F, 1], [R, 0.2]), front: U },
      legL: { along: d([F, 1], [R, -0.08]), front: U },
      legR: { along: d([F, 1], [R, 0.08]), front: U },
      shinL: { along: d([F, 1], [R, -0.06]), front: U },
      shinR: { along: d([F, 1], [R, 0.06]), front: U }
    });
    // Sat up, propped on his hands behind him, knees coming up
    const k1 = L(P0.clone().addScaledVector(F, 0.06).setY(gy + 0.1), {
      pelvis: { along: d([U, 0.5], [B, 0.9]), front: F },
      torso: { along: d([U, 0.85], [B, 0.5]), front: F },
      head: { along: d([U, 1], [F, 0.1]), front: F },
      armL: { along: d([B, 0.55], [U, -0.8], [R, -0.3]), front: F },
      armR: { along: d([B, 0.55], [U, -0.8], [R, 0.3]), front: F },
      foreL: { along: d([B, 0.25], [U, -1], [R, -0.15]), front: F },
      foreR: { along: d([B, 0.25], [U, -1], [R, 0.15]), front: F },
      legL: { along: d([F, 1], [U, 0.55], [R, -0.12]), front: d([U, 1], [F, -0.4]) },
      legR: { along: d([F, 1], [U, 0.45], [R, 0.12]), front: d([U, 1], [F, -0.4]) },
      shinL: { along: d([F, 1], [U, -0.7]), front: d([F, 1], [U, 0.8]) },
      shinR: { along: d([F, 1], [U, -0.6]), front: d([F, 1], [U, 0.8]) }
    });
    // Up into a crouch over his feet, his right hand pushing off the sand
    const k2 = L(P0.clone().addScaledVector(F, 0.5).setY(gy + 0.5), {
      pelvis: { along: d([U, 1], [F, 0.3]), front: F },
      torso: { along: d([U, 1], [F, 0.75]), front: F },
      head: { along: d([U, 1], [F, 0.1]), front: F },
      armL: { along: d([F, 0.45], [U, -0.85], [R, -0.1]), front: F },
      armR: { along: d([U, -0.9], [F, 0.25], [R, 0.35]), front: F },
      foreL: { along: d([F, 0.9], [U, -0.35], [R, 0.1]), front: U },
      foreR: { along: d([U, -1], [F, 0.2], [R, 0.25]), front: F },
      legL: { along: d([F, 0.95], [U, 0.08], [R, -0.2]), front: d([U, 1], [F, 0.3]) },
      legR: { along: d([F, 0.95], [U, 0.08], [R, 0.2]), front: d([U, 1], [F, 0.3]) },
      shinL: { along: d([U, -1], [F, -0.2], [R, -0.05]), front: F },
      shinR: { along: d([U, -1], [F, -0.2], [R, 0.05]), front: F }
    });
    // (on his feet where the crouch puts them, facing back the way he was kicked from)
    this.bp.x = P0.x + F.x * 0.5;
    this.bp.z = P0.z + F.z * 0.5;
    this.keepInRing(this.bp, false);
    this.bYaw = Math.atan2(-F.x, -F.z);
    this.getUp = { t: 0, from, k0, k1, k2 };
  }

  /** A fistful of the beach, from by his knee up into the boss's face. */
  private throwSand(head: THREE.Vector3): void {
    const fw = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const rt = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const from = this.pos.clone().addScaledVector(fw, 0.5).addScaledVector(rt, -0.05);
    from.y = ground(from.x, from.z) + 0.08;
    const T = 0.2;
    for (const g of this.grain) {
      const tgt = head.clone().add(V((Math.random() - 0.5) * 0.5, (Math.random() - 0.75) * 0.4, (Math.random() - 0.5) * 0.4));
      g.p.copy(from).add(V((Math.random() - 0.5) * 0.25, Math.random() * 0.05, (Math.random() - 0.5) * 0.25));
      const tt = T * (0.8 + Math.random() * 0.6);
      g.v.subVectors(tgt, g.p).divideScalar(tt);
      g.v.y += 0.5 * 9.8 * tt;
      g.life = 1.4;
    }
    this.grains.visible = true;
    this.particles.dust(from.clone(), 0.35, 0.8);
  }

  /** Off the end of his nose and his chin, down onto his shirt (or past it, into the sand); and the shirt soaking it up. */
  private updateDrops(dt: number): void {
    const bleeding = (this.phase === 'fight' || this.phase === 'sand' || (this.phase === 'finish' && this.impactT < 0)) && !this.rag && this.beatK > 0.28;
    const cap = clamp01(this.beatK * 1.3 - 0.22);
    if (bleeding) {
      this.dripT -= dt;
      if (this.dripT <= 0) {
        this.dripT = THREE.MathUtils.lerp(1.3, 0.3, clamp01((this.beatK - 0.28) / 0.55)) * (0.6 + Math.random() * 0.8);
        const d = this.drop.find((q) => q.life <= 0);
        if (d) {
          const fr = this.headFrame();
          const R = new THREE.Vector3().crossVectors(fr.fw, fr.up).normalize();
          const nose = Math.random() < 0.6;
          d.p.copy(fr.c).addScaledVector(fr.fw, nose ? 0.1 : 0.085).addScaledVector(fr.up, nose ? -0.1 : -0.15).addScaledVector(R, (Math.random() - 0.5) * 0.03);
          d.v.copy(this.bVel).multiplyScalar(0.8).addScaledVector(fr.fw, 0.12);
          d.life = 2;
          d.shirt = Math.random() < 0.65;
          d.stopY = d.p.y - (0.2 + Math.random() * 0.3);
          this.drops.visible = true;
        }
      }
      // (and it soaks in, slowly, on its own)
      if (this.stainK < cap) this.stainK = Math.min(cap, this.stainK + dt * 0.035);
      this.soakShirt();
    }
    if (!this.drops.visible) return;
    const m = new THREE.Matrix4();
    const sc = new THREE.Vector3();
    let alive = 0;
    this.drop.forEach((d, i) => {
      if (d.life > 0) {
        d.life -= dt;
        d.v.y -= 9.8 * dt;
        d.p.addScaledVector(d.v, dt);
        if (d.shirt && d.p.y < d.stopY) {
          d.life = 0;
          this.stainK = Math.min(Math.max(cap, this.stainK), this.stainK + 0.045);
        } else if (d.onEye) {
          if (d.life <= 0) {
            this.eyeBlood?.hit(d.onEye.x, d.onEye.y, d.onEye.size);
            d.onEye = undefined;
          }
        } else if (d.p.y < ground(d.p.x, d.p.z)) {
          d.life = 0;
          this.bed?.drop(d.p.x, d.p.z, 0.004, d.v);
        }
      }
      if (d.life > 0) {
        alive++;
        const st = Math.min(2.2, 1 + -d.v.y * 0.35);
        const w = d.onEye ? 0.0026 : 0.0055;
        m.compose(d.p, new THREE.Quaternion(), sc.set(w, w * st, w));
      } else m.makeScale(0, 0, 0);
      this.drops.setMatrixAt(i, m);
    });
    this.drops.instanceMatrix.needsUpdate = true;
    if (!alive) this.drops.visible = false;
  }

  private updateGrains(dt: number): void {
    if (!this.grains.visible) return;
    const m = new THREE.Matrix4();
    let alive = 0;
    this.grain.forEach((g, i) => {
      if (g.life > 0) {
        g.life -= dt;
        g.v.y -= 9.8 * dt;
        g.v.multiplyScalar(1 - dt * 0.6);
        g.p.addScaledVector(g.v, dt);
        if (g.p.y < ground(g.p.x, g.p.z)) g.life = 0;
      }
      if (g.life > 0) {
        alive++;
        m.makeTranslation(g.p.x, g.p.y, g.p.z);
      } else m.makeScale(0, 0, 0);
      this.grains.setMatrixAt(i, m);
    });
    this.grains.instanceMatrix.needsUpdate = true;
    if (!alive) this.grains.visible = false;
  }

  // ================================================================ how Ravi's doing

  /** Hurt: the picture goes soft and drained, darker at the edges, worse after every one that lands. */
  private updateHurtView(dt: number): void {
    this.hitBlur = Math.max(0, this.hitBlur - dt * 1.4);
    const fighting = this.phase === 'fight' || this.phase === 'sand';
    const hurt = fighting ? clamp01((1 - this.hp / MAX_HP - 0.25) / 0.7) : 0;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 1.7);
    const blur = fighting ? hurt * (1.5 + 1.3 * pulse) + this.hitBlur * 2.2 : 0;
    this.soft.blur = blur;
    this.soft.saturate = 1 - 0.45 * hurt;
    this.dizzyEl.style.opacity = fighting ? Math.min(1, hurt * (0.7 + 0.3 * pulse) + this.hitBlur * 0.25).toFixed(2) : '0';
  }

  /** How dizzy he is: nothing till he's a third down, all of it near the end. */
  private dizzy(): number {
    if (this.phase !== 'fight' && this.phase !== 'sand') return 0;
    return clamp01((1 - this.hp / MAX_HP - 0.25) / 0.5);
  }

  /** Ravi takes one. */
  private hurtRavi(dmg: number, from: THREE.Vector3): void {
    const { audio, bus } = this.ctx;
    const blocked = this.arms.blocking;
    const d = this.pos.clone().sub(from).setY(0).normalize();
    if (blocked) dmg *= 0.25;
    this.hp = Math.max(0, this.hp - dmg);
    audio.punchImpact(!blocked);
    // The head knocked back and round with it
    const k = blocked ? 0.35 : 1;
    this.knockV.add(V((Math.random() - 0.5) * 3, 1.2, (Math.random() - 0.5) * 2).multiplyScalar(k));
    this.vel.addScaledVector(d, 2.2 * k);
    this.arms.knock(V(0, -0.05, 0.12), k);
    if (blocked) {
      // Every one he takes on his arms takes it out of them
      this.stamina -= BLOCK.hit;
      if (this.stamina <= 0) this.guardGone();
    } else {
      this.hitBlur = Math.min(1.5, this.hitBlur + 1);
      bus.emit(Events.PlayerDamaged, { health: this.hp, maxHealth: MAX_HP });
      if (Math.random() < 0.5) audio.groan(0.6);
      this.ctx.audio.crowdOoh(0.3);
    }
    if (this.hp <= 0 && this.phase !== 'dead') this.die();
  }

  // ---------------------------------------------------------------- the boss in the fight

  /**
   * His guard: side on, left foot and left hand forward, the right by his chin, elbows
   * down over his ribs, and each fist straight on the end of its forearm.
   */
  private guardPose(k: number): NonNullable<Enemy['pose']> {
    const t = this.time;
    // (never still: up and down on his toes, the two hands not quite together)
    const bob = Math.sin(t * 4.4) * 0.012;
    const lead = Math.sin(t * 4.4 - 0.7) * 0.012;
    const L = turned('L', V(0.22, 0.75, -0.62), V(1, -0.1, 0.5));
    const R = turned('R', V(-0.25, 0.8, -0.55), V(-1, -0.1, 0.5));
    return {
      handL: V(-0.17, 1.46 + lead, -0.43 + lead),
      handR: V(0.14, 1.43 + bob, -0.27),
      palmL: L.palm,
      thumbL: L.thumb,
      palmR: R.palm,
      thumbR: R.thumb,
      elbowL: V(1, -0.85, 0.1),
      elbowR: V(1, -0.85, 0.1),
      curl: 2,
      stance: 0.75,
      crouch: 0.14 + k * 0.05 + bob * 0.6,
      lean: -0.1,
      twist: GUARD_TWIST,
      shift: V(Math.sin(t * 2.1) * 0.03, 0, 0)
    };
  }

  private updateBoss(dt: number): void {
    const b = this.boss;
    this.bT += dt;
    this.heat = Math.max(0, this.heat - dt * 0.7);
    this.flurry = Math.max(0, this.flurry - dt * 2.2);
    this.staggerImmune = Math.max(0, this.staggerImmune - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    this.bHitCd = Math.max(0, this.bHitCd - dt);
    this.wipeCd = Math.max(0, this.wipeCd - dt);
    const to = Level20Scene._a.subVectors(this.pos, this.bp).setY(0);
    const dist = to.length();
    const dir = to.clone().normalize();
    const tan = V(-dir.z, 0, dir.x);
    const hpK = this.bHp / BOSS_HP;
    let radial = 0;
    let side = 0;
    const pose = this.guardPose(0);
    switch (this.bState) {
      case 'circle': {
        const wantD = 2.0 + Math.sin(this.time * 0.7) * 0.25;
        radial = THREE.MathUtils.clamp((dist - wantD) * 2, -2, 2.2);
        this.bStrafeT -= dt;
        if (this.bStrafeT <= 0) {
          this.bStrafe = Math.random() < 0.5 ? -1 : 1;
          this.bStrafeT = 1 + Math.random() * 1.8;
        }
        side = this.bStrafe * 1.1;
        this.bCool -= dt * (dist < 1.4 ? 2.5 : 1);
        if (this.bCool <= 0 && dist < 3.4) {
          this.bState = 'step';
          this.bT = 0;
        }
        // Ravi backing off gives him a moment: the blood off his face, across his sleeve
        else if (this.wipeCd <= 0 && this.beatK > 0.15 && dist > 1.9 && this.vel.dot(dir) > 0.9 && Math.random() < dt * 2.5) {
          this.bState = 'wipe';
          this.bT = 0;
          this.wipeCd = 4 + Math.random() * 5;
          if (Math.random() < 0.5) this.ctx.audio.enemyGrunt('strain');
        }
        break;
      }
      case 'wipe': {
        // Up to the side of his face, the forearm across under his nose, and back to his guard
        const t = this.bT;
        const across = smooth((t - 0.13) / 0.22);
        const on = smooth(t / 0.13) * (1 - smooth((t - 0.42) / 0.18));
        pose.handR!.lerp(V(0.24 - 0.42 * across, 1.47 - 0.02 * across, -0.2 + 0.04 * across), on);
        pose.palmR!.lerp(V(-0.2, -0.2, 1), on).normalize();
        pose.thumbR!.lerp(V(0, 1, 0), on).normalize();
        pose.elbow = V(1, 0, 0.3);
        pose.twist = -0.12 * on;
        radial = -0.4;
        if (t > 0.62) {
          this.bState = 'circle';
          this.bCool = Math.min(this.bCool, 0.5);
        }
        break;
      }
      case 'step':
        radial = THREE.MathUtils.clamp((dist - 1.05) * 3, -1, 3.2);
        side = this.bStrafe * 0.4;
        if (dist < 1.3) {
          this.bCombo = 1 + Math.floor(Math.random() * (hpK < 0.5 ? 3 : 2.2));
          this.beginBlow();
        } else if (this.bT > 1.3) {
          this.bState = 'circle';
          this.bCool = 0.5;
        }
        break;
      case 'windup': {
        const B = BLOW[this.bAttack];
        const k = smooth(this.bT / B.wind);
        this.blowPose(pose, k, 0);
        radial = THREE.MathUtils.clamp((dist - 1.0) * 2, -1, 1.5);
        if (this.bT >= B.wind) {
          this.bState = 'strike';
          this.bT = 0;
          this.ctx.audio.punchSwish();
        }
        break;
      }
      case 'strike': {
        const B = BLOW[this.bAttack];
        const k = clamp01(this.bT / B.strike);
        this.blowPose(pose, 1, k * k * (3 - 2 * k));
        radial = 1.6;
        if (this.bT >= B.strike) {
          // Did it land? In reach, and he's in front of him
          const fwd = V(-Math.sin(this.bYaw), 0, -Math.cos(this.bYaw));
          if (dist < 1.45 && fwd.angleTo(dir) < 0.7) this.hurtRavi(B.dmg, this.bp);
          this.bState = 'recover';
          this.bT = 0;
        }
        break;
      }
      case 'recover': {
        const k = 1 - smooth(this.bT / 0.24);
        // (straight back into his guard, not by way of the wind-up)
        this.blowPose(pose, k, k);
        if (this.bT >= 0.24) {
          this.bCombo--;
          if (this.bCombo > 0 && dist < 1.8) this.beginBlow();
          else {
            this.bState = 'circle';
            this.bCool = (0.6 + Math.random() * 0.9) * (0.6 + 0.4 * hpK);
            this.bStrafe = Math.random() < 0.5 ? -1 : 1;
          }
        }
        break;
      }
      case 'block': {
        const k = smooth(this.bT / 0.12) * (1 - smooth((this.bT - 0.5) / 0.15));
        pose.handL!.lerp(V(-0.08, 1.68, -0.24), k);
        pose.handR!.lerp(V(0.08, 1.68, -0.24), k);
        for (const sd of ['L', 'R'] as const) {
          // (forearms up in front of his face, the backs of the fists to the room)
          const g = turned(sd, V(sd === 'L' ? 0.15 : -0.15, 1, -0.1), V(0, 0, 1));
          pose[`palm${sd}`]!.lerp(g.palm, k).normalize();
          pose[`thumb${sd}`]!.lerp(g.thumb, k).normalize();
          pose[`elbow${sd}`]!.lerp(V(0.35, -1, -0.2), k);
        }
        pose.twist = GUARD_TWIST * (1 - 0.7 * k);
        pose.lean = -0.1 - 0.06 * k;
        pose.crouch = 0.12 + 0.12 * k;
        radial = -0.8;
        // Took a couple on the arms: straight back at him
        if (this.absorbed >= 2 && this.bT > 0.2 && dist < 1.6) {
          this.absorbed = 0;
          this.bCombo = 1 + Math.floor(Math.random() * 2);
          this.beginBlow('cross');
          this.bT = BLOW.cross.wind * 0.45;
          break;
        }
        if (this.bT > 0.65) {
          this.bState = 'circle';
          this.bCool = Math.min(this.bCool, 0.35);
        }
        break;
      }
      case 'dodge': {
        // Head and shoulders out to one side and down, the hands going with them, then back
        const k = smooth(this.bT / 0.1) * (1 - smooth((this.bT - 0.36) / 0.18));
        const sx = this.dodgeSide;
        pose.shift = (pose.shift ?? V(0, 0, 0)).add(V(sx * 0.26 * k, -0.08 * k, 0.04 * k));
        pose.twist = GUARD_TWIST - sx * 0.3 * k;
        pose.crouch = (pose.crouch ?? 0) + 0.12 * k;
        pose.lean = -0.1 - 0.06 * k;
        pose.handL!.add(V(sx * 0.12 * k, -0.04 * k, 0));
        pose.handR!.add(V(sx * 0.12 * k, -0.04 * k, 0));
        radial = -0.3;
        side = sx * 0.7 * k;
        if (this.bT > 0.56) {
          // Out of it and straight back in, half the time
          if (dist < 1.6 && Math.random() < 0.45) {
            this.bCombo = 1;
            this.beginBlow(Math.random() < 0.5 ? 'hook' : 'cross');
            this.bT = BLOW.cross.wind * 0.3;
          } else {
            this.bState = 'circle';
            this.bCool = Math.min(this.bCool, 0.4);
          }
        }
        break;
      }
      case 'stagger':
        pose.lean = -0.1 + 0.32 * (1 - smooth(this.bT / 0.45));
        pose.handL!.add(V(-0.08, -0.15, 0.1));
        pose.handR!.add(V(0.08, -0.15, 0.1));
        if (this.bT > 0.45) {
          this.bState = 'circle';
          this.bCool = Math.min(this.bCool, 0.6);
        }
        break;
    }
    // Rocked: his legs go a bit, then come back
    this.bRock = Math.max(0, this.bRock - dt * 0.35);
    pose.crouch = (pose.crouch ?? 0) + this.bRock * 0.12;
    // His head, snapped round by what lands on it
    this.bSnapV.addScaledVector(this.bSnap, -120 * dt).multiplyScalar(Math.max(0, 1 - dt * 11));
    this.bSnap.addScaledVector(this.bSnapV, dt);
    pose.head = new THREE.Euler(this.bSnap.x * 0.4, this.bSnap.y * 0.4, this.bSnap.z * 0.4);
    if (this.bState === 'wipe') {
      // (his head down and turned into it)
      const on = smooth(this.bT / 0.13) * (1 - smooth((this.bT - 0.42) / 0.18));
      pose.head.x += 0.22 * on;
      pose.head.y += (0.3 - 0.5 * smooth((this.bT - 0.13) / 0.22)) * on;
    }
    if (this.bState === 'dodge') pose.head.z -= this.dodgeSide * 0.3 * smooth(this.bT / 0.1) * (1 - smooth((this.bT - 0.36) / 0.18));
    // Move
    const want = dir.clone().multiplyScalar(radial).addScaledVector(tan, side);
    this.bVel.lerp(want, Math.min(1, dt * 7));
    this.bp.addScaledVector(this.bVel, dt);
    this.keepApart();
    this.keepInRing(this.bp, false);
    // Facing him, always (less so mid-blow)
    const yawTo = Math.atan2(-to.x, -to.z);
    this.bYaw += wrapAngle(yawTo - this.bYaw) * Math.min(1, dt * (this.bState === 'strike' ? 3 : 9));
    b.yaw = this.bYaw;
    b.root.rotation.y = this.bYaw;
    b.root.position.set(this.bp.x, ground(this.bp.x, this.bp.z), this.bp.z);
    // On the move his feet come up off the sand and walk; stood still, they plant wide in his stance
    // (a planted stance takes the legs over from the walk entirely)
    const mv = smooth(clamp01((this.bVel.length() - 0.15) / 0.55));
    pose.stance = (pose.stance ?? 0) * (1 - mv);
    pose.crouch = (pose.crouch ?? 0) * (1 - 0.9 * mv);
    b.setWalk(Math.min(1, this.bVel.length() / 2.2));
    b.pose = pose;
  }

  private beginBlow(force?: Attack): void {
    const r = Math.random();
    this.bAttack = force ?? (this.bAttack === 'jab' && r < 0.6 ? 'cross' : r < 0.45 ? 'jab' : r < 0.8 ? 'cross' : 'hook');
    this.bState = 'windup';
    this.bT = 0;
    if (Math.random() < 0.4) this.ctx.audio.enemyGrunt('strain');
  }

  /** A blow on top of his guard: `w` how far it's drawn back, `s` how far it's thrown. */
  private blowPose(p: NonNullable<Enemy['pose']>, w: number, s: number): void {
    const a = this.bAttack;
    const to = (from: number, wind: number, hit: number): number => THREE.MathUtils.lerp(THREE.MathUtils.lerp(from, wind, w * (1 - s)), hit, s);
    // The fist turns over as it goes out, knuckles first, on a straight wrist
    const L = p.palmL && p.thumbL ? turned('L', V(0.08, 0, -1), V(0, -1, 0)) : null;
    if (a === 'jab') {
      p.handL!.lerp(V(-0.14, 1.45, -0.32), w * (1 - s)).lerp(V(-0.05, 1.54, -0.82), s);
      p.palmL!.lerp(L!.palm, s).normalize();
      p.thumbL!.lerp(L!.thumb, s).normalize();
      p.elbowL!.lerp(V(0.7, -0.7, 0), s);
      p.twist = to(GUARD_TWIST, GUARD_TWIST + 0.12, -0.55);
      p.lean = to(-0.1, -0.06, -0.24);
    } else if (a === 'cross') {
      const R = turned('R', V(-0.08, 0, -1), V(0, -1, 0));
      p.handR!.lerp(V(0.2, 1.4, -0.16), w * (1 - s)).lerp(V(0.03, 1.52, -0.86), s);
      p.palmR!.lerp(R.palm, s).normalize();
      p.thumbR!.lerp(R.thumb, s).normalize();
      p.elbowR!.lerp(V(0.7, -0.7, 0), s);
      p.twist = to(GUARD_TWIST, -0.5, 0.5);
      p.lean = to(-0.1, -0.04, -0.28);
    } else {
      // (round the side: the elbow up level with the fist, the forearm across)
      const R0 = turned('R', V(-0.3, 0.2, -0.9), V(-0.6, -0.8, 0));
      const R1 = turned('R', V(-0.85, 0, -0.5), V(0, -1, 0));
      p.handR!.lerp(V(0.42, 1.46, -0.26), w * (1 - s)).lerp(V(-0.06, 1.54, -0.62), s);
      p.palmR!.lerp(R0.palm, w * (1 - s)).lerp(R1.palm, s).normalize();
      p.thumbR!.lerp(R0.thumb, w * (1 - s)).lerp(R1.thumb, s).normalize();
      p.elbowR!.lerp(V(1, 0.1, 0.3), Math.max(w * (1 - s), s));
      p.twist = to(GUARD_TWIST, -0.6, 0.65);
      p.lean = to(-0.1, -0.08, -0.22);
    }
  }

  // ================================================================ Ravi down

  /** Ravi's body once he's down: legs, chest and head, the camera riding the head. */
  private rRag: { w: CANNON.World; legs: CANNON.Body; chest: CANNON.Body; head: CANNON.Body; off: THREE.Quaternion; thuds: number } | null = null;
  /** Down, the boss walking over to stand over him: where he's headed, and how far into the finger he is. */
  private overK = 0;
  /** Him right down over Ravi's face: how long he's been there, the finger coming up, how far his whole body's tipped. */
  private faceT = 0;
  private fingerK = 0;
  /** Up out of the top of his head and out of his face, in his head's own frame: had while he's stood straight. */
  private headIn: { up: THREE.Vector3; fw: THREE.Vector3 } | null = null;
  private tipK = 0;
  private sinkY = 0;
  private beatFloor = 0;
  private eyeBlood: EyeBlood | null = null;
  private eyeDripT = 0;
  private flipP = { ...this.guardPose(0) };

  private die(): void {
    this.phase = 'dead';
    this.promptEl.style.opacity = '0';
    this.deadT = 0;
    this.deadAt = performance.now();
    this.overK = this.faceT = this.fingerK = this.tipK = this.sinkY = 0;
    this.arms.root.visible = false;
    this.ctx.input.exitPointerLock();
    this.ctx.audio.stopBossMusic();
    this.boss.pose = this.guardPose(0);
    this.startRaviRag();
    // (he may have hardly been touched: there's Ravi's blood on him, then)
    this.beatFloor = 0.32;
    this.boss.root.rotation.order = 'YXZ';
    // The death every level has, but the boss has something to say first: the prompt waits for it
    // (and in colour, going a little dull: it's his blood that's to be seen)
    this.soft.blur = 0;
    this.ctx.death.start(document.getElementById('death-overlay'), { slowFor: 1.8, promptAt: 13500, look: 'saturate(0.86) contrast(1.06) brightness(0.94)' });
    this.ctx.bus.emit(Events.PlayerDied, { killer: 'THE BOSS' });
  }

  /**
   * Ravi goes down like a dropped coat: three bodies (legs, chest, head) on
   * the sand's own shape, his knees going, the punch taking his top half
   * back away from the boss. The camera is his eyes, fixed in his head.
   */
  private startRaviRag(): void {
    const gy = ground(this.pos.x, this.pos.z);
    const w = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
    w.addBody(groundBody(ground, this.pos.x, this.pos.z, 7, 0.2, 0.02));
    const yq = new CANNON.Quaternion().setFromAxisAngle(new CANNON.Vec3(0, 1, 0), this.yaw);
    const part = (shape: CANNON.Shape, y: number, mass: number, damp: number): CANNON.Body => {
      const b = new CANNON.Body({ mass, shape, position: new CANNON.Vec3(this.pos.x, gy + y, this.pos.z), quaternion: yq.clone(), angularDamping: damp, linearDamping: 0.05 });
      b.collisionFilterGroup = 2;
      b.collisionFilterMask = 1;
      w.addBody(b);
      return b;
    };
    const legs = part(new CANNON.Box(new CANNON.Vec3(0.15, 0.43, 0.1)), 0.45, 22, 0.4);
    const chest = part(new CANNON.Box(new CANNON.Vec3(0.18, 0.28, 0.11)), 1.18, 26, 0.4);
    const head = part(new CANNON.Box(new CANNON.Vec3(0.085, 0.11, 0.1)), 1.6, 5, 0.8);
    w.addConstraint(new CANNON.ConeTwistConstraint(legs, chest, { pivotA: new CANNON.Vec3(0, 0.44, 0), pivotB: new CANNON.Vec3(0, -0.29, 0), axisA: new CANNON.Vec3(0, 1, 0), axisB: new CANNON.Vec3(0, 1, 0), angle: 1.3, twistAngle: 0.3 }));
    w.addConstraint(new CANNON.ConeTwistConstraint(chest, head, { pivotA: new CANNON.Vec3(0, 0.3, 0), pivotB: new CANNON.Vec3(0, -0.13, 0), axisA: new CANNON.Vec3(0, 1, 0), axisB: new CANNON.Vec3(0, 1, 0), angle: 0.4, twistAngle: 0.4 }));
    // Away from him, and a little to one side
    const d = this.pos.clone().sub(this.bp).setY(0);
    if (d.lengthSq() < 1e-4) d.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    d.normalize();
    const side = V(-d.z, 0, d.x).multiplyScalar((Math.random() - 0.5) * 0.8);
    const push = d.clone().multiplyScalar(2.2).add(side);
    chest.velocity.set(push.x, 0.3, push.z);
    head.velocity.set(push.x * 1.1, 0.4, push.z * 1.1);
    legs.velocity.set(-d.x * 0.7, 0, -d.z * 0.7);
    // Tipping back: about up × away
    const tip = V(0, 1, 0).cross(d);
    chest.angularVelocity.set(tip.x * 2.5, (Math.random() - 0.5) * 1.5, tip.z * 2.5);
    head.angularVelocity.set(tip.x * 2 + side.x * 3, (Math.random() - 0.5) * 2, tip.z * 2 + side.z * 3);
    // Where the camera sits in the head
    const camQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    const hq = new THREE.Quaternion(yq.x, yq.y, yq.z, yq.w);
    const off = hq.invert().multiply(camQ);
    this.rRag = { w, legs, chest, head, off, thuds: 0 };
  }

  private static _rq = new THREE.Quaternion();
  private static _rq2 = new THREE.Quaternion();
  private static _rm = new THREE.Matrix4();

  static readonly FACE = FACE;

  private updateDead(dt: number): void {
    this.deadT += dt;
    const r = this.rRag;
    if (!r) return;
    r.w.step(1 / 120, dt, 6);
    // The thumps of him hitting the sand
    const hv = r.head.velocity.y;
    if (r.thuds < 2 && hv > -0.3 && this.deadT > 0.25 && this.deadT > (r.thuds ? 0.7 : 0.25) && r.head.position.y < ground(r.head.position.x, r.head.position.z) + 0.4) {
      r.thuds++;
      this.ctx.audio.punchImpact(false);
      if (r.thuds === 1) this.knockV.set(0, 0, 0);
    }
    // His eyes, where his head has gone
    const hq = Level20Scene._rq.set(r.head.quaternion.x, r.head.quaternion.y, r.head.quaternion.z, r.head.quaternion.w);
    const eye = V(0, 0.04, -0.09).applyQuaternion(hq).add(V(r.head.position.x, r.head.position.y, r.head.position.z));
    const floor = ground(eye.x, eye.z) + 0.12;
    if (eye.y < floor) eye.y = floor;
    // (his chin coming down onto his chest as he goes: less of the world upside down past the top of his head)
    const ragQ = hq.clone().multiply(r.off).multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -0.4 * smooth(this.deadT / 0.6)));
    // Which way along the sand he's lying: feet to head
    const u = V(r.head.position.x - r.legs.position.x, 0, r.head.position.z - r.legs.position.z);
    if (u.lengthSq() < 1e-4) u.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    u.normalize();
    // Once he's still: looking up at the sky, toward his chest, where the boss will be
    const s = smooth((this.deadT - 1.3) / 1.5);
    const look = V(0, Math.cos(0.72), 0).addScaledVector(u, -Math.sin(0.72));
    const lolled = u.clone().applyAxisAngle(look.clone().normalize(), 0.12 * Math.sin(this.deadT * 0.4));
    const m = Level20Scene._rm.lookAt(eye, eye.clone().add(look), lolled);
    const upQ = Level20Scene._rq2.setFromRotationMatrix(m);
    this.cam.position.copy(eye);
    this.cam.quaternion.copy(ragQ.slerp(upQ, s));

    if (!this.headIn && this.deadT > 0.8) {
      const q = this.headQuat()?.invert();
      const fr = this.headFrame();
      if (q) this.headIn = { up: fr.up.applyQuaternion(q), fw: fr.fw.applyQuaternion(q) };
    }

    // Him: a beat to watch him drop, then over to stand right on top of him
    const b = this.boss;
    const spot = V(r.head.position.x, 0, r.head.position.z).addScaledVector(u, -0.92);
    const to = spot.clone().sub(this.bp).setY(0);
    const dist = to.length();
    let face = Math.atan2(-(this.pos.x - this.bp.x), -(this.pos.z - this.bp.z));
    let walk = 0;
    if (this.overK <= 0) {
      if (this.deadT > 0.9 && dist > 0.05) {
        const step = Math.min(dist, dt * 1.3 * smooth((this.deadT - 0.9) / 0.5));
        this.bp.addScaledVector(to.normalize(), step);
        if (dist > 0.4) face = Math.atan2(-to.x, -to.z);
        walk = dist > 0.2 ? 0.6 : 0;
      }
      if (this.deadT > 0.9 && dist < 0.45) face = Math.atan2(-u.x, -u.z);
    } else face = Math.atan2(-u.x, -u.z);
    if (this.deadT > 1.6 && (dist < 0.2 || this.overK > 0)) this.overK = Math.min(1, this.overK + dt / 1.7);
    this.bYaw += wrapAngle(face - this.bYaw) * Math.min(1, dt * 5);

    // Bent right down till his face is all there is: hands on his knees, his head brought over to look
    // him in the eyes. (Where that comes to is measured off his face as it was drawn, and he's
    // tipped and moved the rest of the way.)
    const a = smooth(this.overK);
    const h = this.headFrame();
    const breath = Math.sin(this.time * 2.7);
    const want = eye.clone().add(V(0, Math.cos(FACE.at), 0).addScaledVector(u, -Math.sin(FACE.at)).multiplyScalar(FACE.far + FACE.back * smooth(this.fingerK) + 0.005 * breath));
    const off = want.clone().sub(h.c);
    const pull = Math.min(1, dt * 4) * smooth((a - 0.35) / 0.65);
    this.bp.addScaledVector(V(off.x, 0, off.z), pull);
    this.tipK = THREE.MathUtils.clamp(this.tipK - off.y * pull * 1.4, 0, FACE.tip);
    if (this.tipK >= FACE.tip || this.tipK <= 0) this.sinkY = THREE.MathUtils.clamp(this.sinkY + off.y * pull, -0.35, 0.25);
    b.yaw = this.bYaw;
    b.root.rotation.set(-this.tipK, this.bYaw, 0);
    b.root.position.set(this.bp.x, ground(this.bp.x, this.bp.z) + this.sinkY, this.bp.z);
    b.root.updateMatrixWorld(true);
    b.setWalk(walk);

    // Ravi's eyes find his, as he comes down into them
    const seen = h.c.clone().addScaledVector(h.up, FACE.aim * a).sub(eye).normalize();
    const toHim = Level20Scene._rq2.setFromRotationMatrix(m.lookAt(eye, eye.clone().add(seen), u.clone().applyAxisAngle(seen, 0.07 + 0.03 * Math.sin(this.time * 0.6))));
    this.cam.quaternion.slerp(toHim, smooth((a - 0.1) / 0.8));
    // (his eyes pulling in on the face over him)
    this.cam.fov = THREE.MathUtils.lerp(FOV, FACE.fov, smooth((a - 0.3) / 0.7));
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld(true);

    // A few seconds of just that; then the finger, brought up between them, an inch off his nose
    if (this.overK >= 1) this.faceT += dt;
    if (this.faceT > FACE_HOLD) this.fingerK = Math.min(1, this.fingerK + dt / 0.42);
    const f = smooth(this.fingerK);
    const rootQ = b.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const right = V(1, 0, 0).applyQuaternion(this.cam.quaternion);
    const up = V(0, 1, 0).applyQuaternion(this.cam.quaternion);
    const jab = this.fingerK >= 1 ? Math.max(0, Math.sin((this.faceT - FACE_HOLD - 0.42) * 5.2)) * 0.022 * Math.exp(-(this.faceT - FACE_HOLD) * 0.35) : 0;
    const finger = b.root.worldToLocal(
      eye
        .clone()
        .addScaledVector(seen, FACE.hand.z - jab)
        .addScaledVector(right, FACE.hand.x * THREE.MathUtils.clamp(this.cam.aspect / 1.7, 0.7, 1))
        .addScaledVector(up, FACE.hand.y - 0.17 * (1 - f) + jab * 0.5)
    );
    const P = this.flipP;
    const G = this.guardPose(0);
    P.handL = G.handL!.lerp(V(-0.27, 0.5, -0.32), a);
    P.handR = G.handR!.lerp(V(0.27, 0.5, -0.32), a).lerp(finger, f);
    P.palmL = G.palmL!.lerp(V(0.2, -1, 0), a).normalize();
    P.palmR = G.palmR!.lerp(V(-0.2, -1, 0), a).lerp(seen.clone().addScaledVector(up, 0.12).applyQuaternion(rootQ), f).normalize();
    P.elbowL = G.elbowL!.lerp(V(1, -0.3, 0.4), a);
    P.elbowR = G.elbowR!.lerp(V(1, -0.3, 0.4), a);
    P.twist = GUARD_TWIST * (1 - a);
    P.thumbL = G.thumbL!.lerp(V(0.3, 0, -1), a).normalize();
    P.thumbR = G.thumbR!.lerp(V(-0.3, 0, -1), a).lerp(right.clone().negate().applyQuaternion(rootQ), f).normalize();
    P.curl = 2 - 1.5 * a * (1 - f);
    P.stance = 0.8 + 0.2 * a;
    P.crouch = 0.12 + 0.68 * a;
    P.lean = -0.1 + (FACE.lean + 0.1) * a + 0.02 * breath * a;
    P.shift = FACE.shift.clone().multiplyScalar(a);
    // His face square to Ravi's, cocked over a little: sizing up what he's done
    const cock = (0.13 * Math.sin(this.time * 0.8) + 0.05) * a * (1 - 0.6 * f);
    const at = seen.clone().applyQuaternion(rootQ);
    const crown = up.clone().applyAxisAngle(seen, cock).applyQuaternion(rootQ);
    const hq2 = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(at, new THREE.Vector3(), crown));
    P.head = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().slerp(hq2, a));
    b.pose = P;
    b.setMiddleFingers(false, f > 0.25);
    if (a > 0.3) {
      // Blowing, his teeth showing; the eyes on him
      this.screamTo(0.3 + 0.07 * breath + 0.1 * f);
      this.eyesTo(0.9);
    }
    this.dripOnHim(dt, eye, a);
  }

  /** What's coming off the boss's face goes where he's bent over: down into Ravi's. */
  private dripOnHim(dt: number, eye: THREE.Vector3, over: number): void {
    if (!this.eyeBlood) {
      this.eyeBlood = new EyeBlood();
      this.scene.add(this.eyeBlood.mesh);
    }
    const E = this.eyeBlood;
    E.update(dt);
    E.shut = (0.97 - 0.77 * smooth(this.fingerK)) * smooth((over - 0.55) / 0.45);
    if (over < 0.9) return;
    this.eyeDripT -= dt;
    if (this.eyeDripT > 0 || E.landed > 11) return;
    this.eyeDripT = (E.landed < 3 ? 0.55 : 1.1) * (0.7 + Math.random() * 0.8) * (1.35 - 0.5 * this.beatK);
    const d = this.drop.find((q) => q.life <= 0);
    if (!d) return;
    const fr = this.headFrame();
    // Off his nose, his chin or his brow, to somewhere on the front of Ravi's eyes
    const from = Math.random();
    const R = new THREE.Vector3().crossVectors(fr.fw, fr.up).normalize();
    d.p.copy(fr.c).addScaledVector(fr.fw, 0.1).addScaledVector(fr.up, from < 0.5 ? -0.03 : from < 0.8 ? -0.1 : 0.05).addScaledVector(R, (Math.random() - 0.5) * 0.07);
    // (nowhere it'd be in the way of the finger, when that comes up on his left)
    const x = Math.random() < 0.25 ? 0.07 + Math.random() * 0.08 : 0.62 + Math.random() * 0.24;
    const y = 0.1 + Math.random() * 0.5;
    const near = 0.045;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) * near;
    const to = V((x * 2 - 1) * tan * this.cam.aspect, (1 - y * 2) * tan, -near).applyQuaternion(this.cam.quaternion).add(eye);
    const T = 0.2;
    d.v.copy(to).sub(d.p).multiplyScalar(1 / T);
    d.v.y += 0.5 * 9.8 * T;
    d.life = T;
    d.shirt = false;
    d.onEye = { x, y, size: 0.75 + Math.random() * 0.75 };
    this.drops.visible = true;
  }

  /** Back to the start of the fight: a click or a key, once he's been down a moment. */
  private retry(): void {
    if (this.handedOff || performance.now() - this.deadAt <= 1500) return;
    this.handedOff = true;
    this.ctx.bus.emit(Events.RestartLevel20, { checkpoint: 1 });
  }

  private onKey(e: KeyboardEvent): void {
    if (this.phase === 'dead') {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') this.retry();
      return;
    }
  }

  // ================================================================ the finish

  private startFinish(): void {
    this.phase = 'finish';
    this.fT = 0;
    this.fStep = 0;
    this.hud.hide();
    this.hud.setBoss(null, 0);
    this.letterbox.classList.add('open');
    this.ctx.input.exitPointerLock();
    this.ctx.audio.knockoutHit(5);
    this.ctx.audio.stopBossMusic();
    this.roar?.set(1);
    this.chantOn = false;
    this.arms.lowered = true;
    this.arms.blocking = false;
    this.boss.setWalk(0);
    this.bState = 'stagger';
    this.bVel.set(0, 0, 0);
    this.fWant = null;
    this.promptEl.style.opacity = '0';
  }

  private updateFinish(dt: number): void {
    const { audio } = this.ctx;
    this.fT += dt;
    this.dazeW += dt * this.slow;
    const f = this.fT;
    const b = this.boss;
    const h = this.bossHV;
    const head = b.headWorld(new THREE.Vector3());
    // --- He goes down on his knees, out on his feet (his face turned up to Ravi's, wherever Ravi goes)
    if (this.impactT < 0) {
      // (round to Ravi as he goes down; then he stays as he is, and so does Ravi, till it's done)
      if (this.fStep < 6) {
        const yawTo = Math.atan2(-(this.pos.x - this.bp.x), -(this.pos.z - this.bp.z));
        this.bYaw += wrapAngle(yawTo - this.bYaw) * Math.min(1, dt * 2.5);
      }
      b.root.rotation.y = b.yaw = this.bYaw;
      if (f < 0.45) {
        // (his guard gone: arms dropped, out in front of him a bit as he tips)
        const k = smooth(f / 0.3);
        const pose = { ...this.guardPose(0), ...blend({ ...this.guardPose(0), curlL: 2, curlR: 2 }, hanging(), k) };
        pose.handL!.add(V(0.02 * k, 0.06 * k, -0.08 * k));
        pose.handR!.add(V(-0.02 * k, 0.02 * k, -0.05 * k));
        pose.lean = -0.1 - 0.2 * k;
        pose.twist = GUARD_TWIST * (1 - k);
        b.pose = pose;
      } else {
        if (this.fStep === 0) {
          this.fStep = 1;
          b.setKneeling(true);
          audio.bodyThud(2);
          this.particles.dust(V(this.bp.x, ground(this.bp.x, this.bp.z) + 0.1, this.bp.z), 0.6, 0.8);
        }
        // Out on his knees: arms hanging, head lolling, swaying, his eyes barely open
        b.pose = this.dazedPose();
        this.dazedFace();
      }
    }
    // --- Ravi's eyes: on him, then round to the shout from the crowd, the bat up in the air, and back
    const eye = V(this.pos.x, ground(this.pos.x, this.pos.z) + EYE, this.pos.z);
    const toBoss = yawPitchTo(eye, head);
    const { input } = this.ctx;
    // Someone in the crowd behind him has a bat, and holds it up
    if (f > 1.2 && this.fStep === 1) {
      this.fStep = 2;
      const behind = this.pos.clone().sub(this.bp).setY(0).normalize();
      const spot = this.pos.clone().addScaledVector(behind, 4.5);
      let best = this.fans[0];
      for (const fan of this.fans) if (fan.home.distanceTo(C) < 4.9 && fan.home.distanceTo(spot) < best.home.distanceTo(spot)) best = fan;
      this.thrower = best;
      const bat = lucilleBat();
      const holder = new THREE.Group();
      bat.rotation.z = -Math.PI / 2;
      bat.position.x = -0.12;
      holder.add(bat);
      this.worldBat = holder;
      best.e.holdProp(holder, 0.02, 'R');
    }
    const tw = this.thrower;
    if (tw && this.fStep >= 2 && this.fStep < 4) {
      // (up over his head, shaken, till he throws it)
      const w = this.time;
      if (this.fStep === 2 || f < 2.5) tw.e.pose = { handR: V(0.22, 1.95 + Math.sin(w * 9) * 0.05, -0.05), handL: V(-0.25, 1.3, -0.2), curl: 1, lean: -0.05 };
    }
    if (f > 1.5 && this.fStep === 2) {
      this.fStep = 3;
      this.sub('SOMEONE IN THE CROWD', 'RAVI, TAKE THIS!', 2);
      audio.enemyShout(2);
      this.roar?.set(1);
    }
    let wantYaw = toBoss.yaw;
    let wantPitch = toBoss.pitch;
    let rate = 3;
    if (tw && this.fStep >= 3 && this.fStep < 5) {
      // Round to him
      const sh = tw.e.headWorld(new THREE.Vector3()).add(V(0, -0.1, 0));
      const yp = yawPitchTo(eye, sh);
      wantYaw = yp.yaw;
      wantPitch = yp.pitch;
      rate = 4;
      if (this.batFly || this.batDown) {
        // and after it, up and over, and down
        const yb = yawPitchTo(eye, this.worldBat!.position);
        wantYaw = yb.yaw;
        wantPitch = yb.pitch;
        rate = this.batDown ? 4 : 6;
      }
    }
    if (this.fStep >= 5) {
      // Looking at her, in his hands
      wantPitch = -0.12;
      rate = 3;
    }
    // The throw: his arm back and through, and she goes up, turning over, high over the ring
    if (tw && f > 2.5 && this.fStep === 3) {
      const k = clamp01((f - 2.5) / 0.5);
      const back = Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5) * (1 - smooth((k - 0.55) / 0.45));
      tw.e.pose = { handR: V(0.25, 1.75 + k * 0.35, 0.15 * back - 0.55 * smooth((k - 0.5) / 0.5)), lean: 0.1 + 0.2 * k, twist: 0.4 * back - 0.5 * k, curl: 1 };
      if (k >= 1) {
        this.fStep = 4;
        const wb = this.worldBat!;
        const p = wb.getWorldPosition(new THREE.Vector3());
        const q = wb.getWorldQuaternion(new THREE.Quaternion());
        this.scene.attach(wb);
        wb.position.copy(p);
        wb.quaternion.copy(q);
        const to = this.cam.localToWorld(V(0.02, -0.28, -0.45));
        this.batFly = { from: p, to, t: 0, q0: q, caught: false };
        audio.batWhoosh();
        this.ctx.audio.crowdOoh(0.5);
      }
    }
    if (this.batFly && this.worldBat) {
      const bf = this.batFly;
      bf.t += dt / BAT_AIR;
      const k = Math.min(1, bf.t);
      const wb = this.worldBat;
      wb.position.lerpVectors(bf.from, bf.to, k);
      wb.position.y += Math.sin(k * Math.PI) * 3.2;
      wb.quaternion.copy(bf.q0).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), k * Math.PI * 4));
      // F as she comes down: his hands up for her
      const open = !bf.caught && k > 0.5;
      this.batPrompt(open ? 'CATCH IT' : null);
      if (open && input.wasPressed('KeyF')) {
        bf.caught = true;
        this.arms.lowered = false;
      }
      if (k >= 1) {
        this.batFly = null;
        if (bf.caught) this.takeBat(f);
        else {
          // Missed: past his hands and into the sand at his feet
          const fw = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
          const rt = V(-fw.z, 0, fw.x);
          const land = this.pos.clone().addScaledVector(fw, 0.75).addScaledVector(rt, 0.3);
          land.y = ground(land.x, land.z) + 0.05;
          this.batDown = { from: wb.position.clone(), to: land, t: 0, q0: wb.quaternion.clone(), q1: new THREE.Quaternion().setFromUnitVectors(V(1, 0, 0), rt.clone().addScaledVector(fw, 0.4).normalize()), landed: false };
          audio.crowdOoh(0.6);
        }
      }
    }
    if (this.batDown && this.worldBat) {
      const bd = this.batDown;
      const wb = this.worldBat;
      if (!bd.landed) {
        bd.t += dt / 0.3;
        const k = Math.min(1, bd.t);
        wb.position.lerpVectors(bd.from, bd.to, k * k);
        wb.quaternion.slerpQuaternions(bd.q0, bd.q1, k);
        if (k >= 1) {
          bd.landed = true;
          audio.bodyThud(0.6);
          this.particles.dust(bd.to.clone(), 0.3, 0.5);
        }
      }
      // F to pick her up out of the sand
      this.batPrompt('PICK UP THE BAT');
      if (input.wasPressed('KeyF')) {
        this.batDown = null;
        this.takeBat(f);
      }
    }
    // Two seconds on her; then back round to him
    if (this.fStep === 5 && f > this.fLook + 2.55) {
      this.fStep = 6;
      this.arms.batTo_('ready', 0.6);
    }
    if (this.fStep >= 6) {
      wantYaw = toBoss.yaw;
      wantPitch = toBoss.pitch;
      rate = 3.5;
      // In to where she'll reach his head
      if (this.impactT < 0) {
        const away = this.pos.clone().sub(this.bp).setY(0);
        // (once: from there on Ravi stands his ground, whatever the boss's head does)
        this.fWant ??= this.headFrame().c.setY(0).addScaledVector(away.normalize(), REACH);
        const d = this.fWant.clone().sub(this.pos).setY(0);
        const step = Math.min(d.length(), 1.6 * dt);
        if (step > 1e-4) {
          this.pos.addScaledVector(d.normalize(), step);
          this.stepAcc += step;
          if (this.stepAcc > 0.6) {
            this.stepAcc = 0;
            audio.footstep(false, false);
          }
        }
      }
    }
    if (this.fStep === 6 && f > this.fLook + 3.4) {
      // Back round over his right shoulder, all of him turning after her
      this.fStep = 7;
      this.setSwing();
      this.arms.batToKey(this.swingKey(-SWING), 0.7);
      audio.crowdOoh(0.4);
      this.roar?.set(0.2);
    }
    if (this.fStep === 7) {
      this.setSwing();
      this.arms.retarget(this.swingKey(-SWING));
      wantYaw = toBoss.yaw - 0.16 * smooth((f - this.fLook - 3.4) / 0.7);
      if (f > this.fLook + 4.55) {
        this.fStep = 8;
        this.swing!.t = -SWING;
        audio.batWhoosh();
        audio.effortGrunt(0.9);
      }
    }
    if (this.fStep === 8) {
      const s = this.swing!;
      const was = s.t;
      s.t += dt * this.slow;
      rate = 14;
      if (s.t >= -CUT_IN && was < -CUT_IN) this.cutIn();
      if (s.t >= -CUT_IN) {
        // In close: she's coming, and he's seen her
        const k = 1 - clamp01(-s.t / CUT_IN);
        this.eyesTo(0.22 + 1.0 * smooth(k / 0.45));
        this.screamTo(0.14 + 0.2 * k);
        b.setGaze(-0.95 * smooth(k / 0.35), -0.1);
        this.faceShot(-1 + k, 0);
      }
      // (nailed to him: he's swaying on his knees yet)
      s.hit.copy(this.jawPoint());
      this.arms.setBat(this.swingKey(Math.min(0, s.t)));
      if (s.t >= 0) {
        this.fStep = 9;
        this.impact();
      }
    }
    if (this.impactT < 0) {
      this.yaw += wrapAngle(wantYaw - this.yaw) * Math.min(1, dt * rate);
      this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * rate);
      this.vel.set(0, 0, 0);
      this.placeCamera(dt);
      if (!this.shot) this.view = this.cam;
    } else this.updateImpact(dt);
  }
  private fLook = 0;
  /** Who in the crowd throws Ravi the bat. */
  private thrower: Fan | null = null;
  /** Missed it: in the sand at his feet (falling, then lying there). */
  private batDown: { from: THREE.Vector3; to: THREE.Vector3; t: number; q0: THREE.Quaternion; q1: THREE.Quaternion; landed: boolean } | null = null;

  /** The [F] prompt for the bat (null to hide it). */
  private batPrompt(what: string | null): void {
    if (what) {
      const html = `<b>F</b>${what}`;
      if (this.promptEl.innerHTML !== html) this.promptEl.innerHTML = html;
    }
    this.promptEl.style.opacity = what ? '1' : '0';
  }

  /** She's his: in his hands, and a look at her. */
  private takeBat(f: number): void {
    this.batPrompt(null);
    this.worldBat!.visible = false;
    this.arms.lowered = false;
    this.arms.holdBat(true, 'catch');
    this.arms.batTo_('look', 0.55);
    this.ctx.audio.batCatch();
    this.roar?.set(1);
    this.fStep = 5;
    this.fLook = f;
    if (this.thrower) this.thrower.e.pose = null;
  }

  /** On his knees and out on them: his arms hanging at his sides, his head rolling, swaying where he kneels. */
  private dazedPose(): NonNullable<Enemy['pose']> {
    const w = this.dazeW;
    const sway = Math.sin(w * 0.7);
    const lean = 0.08 + Math.sin(w * 0.5) * 0.04;
    const shift = sway * 0.03;
    // Hanging straight down from his shoulders (0.17 out, 0.97 up, kneeling; an arm's 0.56 long),
    // going where his sway takes them, swinging a touch
    const z = 0.05 - (lean - 0.1) * 0.47;
    return {
      handL: V(-0.225 + shift + Math.sin(w * 1.1 + 1) * 0.008, 0.42, z + Math.sin(w * 1.3) * 0.012),
      handR: V(0.225 + shift + Math.sin(w * 1.2) * 0.008, 0.42, z + Math.sin(w * 1.4 + 2) * 0.012),
      palmL: V(1, 0, 0),
      palmR: V(-1, 0, 0),
      thumbL: V(0, 0, -1),
      thumbR: V(0, 0, -1),
      curl: 0.25,
      head: new THREE.Euler(0.36 + Math.sin(w * 0.8) * 0.12, Math.sin(w * 0.55) * 0.22, Math.sin(w * 0.9) * 0.2 + sway * 0.08),
      lean,
      shift: V(shift, 0, 0)
    };
  }

  private eyesOv: number | null = null;
  private screamOv: number | null = null;
  /** The boss's eyes (1 open) and mouth for this frame, whatever his mood. */
  private eyesTo(v: number): void {
    this.eyesOv = v;
  }
  private screamTo(v: number): void {
    this.screamOv = v;
  }

  /** Lids heavy, a long slow blink now and then, his mouth hanging. */
  private dazedFace(): void {
    const ph = this.dazeW % 3.4;
    const blink = ph < 0.6 ? Math.sin((ph / 0.6) * Math.PI) : 0;
    this.eyesTo(0.22 * (1 - 0.85 * blink));
    this.screamTo(0.14);
  }

  /** Where on him she's to land: the left side of his jaw, out by her own thickness. */
  private jawPoint(): THREE.Vector3 {
    const fr = this.headFrame();
    const left = new THREE.Vector3().crossVectors(fr.up, fr.fw).normalize();
    return this.boss.faceWorld(JAW_AT, 0).addScaledVector(left, BARREL_R - 0.004);
  }

  /** The swing worked out from where he's standing and where that jaw is. */
  private setSwing(): void {
    const eye = V(this.pos.x, ground(this.pos.x, this.pos.z) + EYE, this.pos.z);
    const hit = this.jawPoint();
    const fw = this.headFrame().c.sub(eye).setY(0).normalize();
    this.swing = { eye, fw, rt: V(-fw.z, 0, fw.x), hit, t: -SWING };
  }

  /**
   * Lucille, `t` seconds from landing (Ravi's eyes' frame): from back over his right shoulder she comes
   * round level, faster all the way, the knob leading and her end whipping after it, till she's flat
   * along the side of his jaw; into it, dragging his face round with her, and off the end of it, on
   * round Ravi's left and up over that shoulder, all the way through.
   */
  private swingKey(t: number): BatKey {
    const s = this.swing!;
    const x = clamp01(-t / SWING);
    let a = WIND * (1 - (1 - x) * (1 - x));
    let back = 0;
    let up = 0;
    if (t > 0) {
      // (held up for an instant by the bone, then it's gone)
      const u = Math.max(0, t - 0.007);
      a = -0.05 * (1 - Math.exp(-t / 0.004)) - 2.35 * (1 - Math.exp(-u / 0.17));
      // (drawn in across the front of his face as she tears loose, not through the back of it)
      back = 0.13 * smooth(u / 0.03) * (1 - 0.6 * smooth((u - 0.08) / 0.2));
      up = smooth((-a - 0.7) / 1.6);
    }
    const round = (r: number, f: number, th: number): THREE.Vector3 => s.fw.clone().multiplyScalar(f * Math.cos(th) - r * Math.sin(th)).addScaledVector(s.rt, r * Math.cos(th) + f * Math.sin(th));
    // (as she lands: knob to jaw, exactly)
    const knob0 = s.eye.clone().add(round(KNOB.x, KNOB.z, 0)).add(V(0, KNOB.y, 0));
    const along = s.hit.clone().sub(knob0).normalize();
    knob0.copy(s.hit).addScaledVector(along, -SWEET);
    const kr = knob0.clone().sub(s.eye);
    const knob = s.eye.clone().add(round(kr.dot(s.rt), kr.dot(s.fw), a * 0.42)).add(V(0, kr.y + 0.16 * smooth(a / WIND) + 0.13 * up, 0));
    const axis = round(along.dot(s.rt), along.dot(s.fw), a).setY(along.y + 0.75 * smooth(a / WIND) + 0.62 * up);
    knob.addScaledVector(s.fw, -back);
    // Her name up and out, to be read as she comes
    const face = V(0, 0.8, 0).addScaledVector(s.rt, -0.6);
    const qi = this.cam.getWorldQuaternion(new THREE.Quaternion()).invert();
    return { p: this.cam.worldToLocal(knob), axis: axis.normalize().applyQuaternion(qi), face: face.applyQuaternion(qi) };
  }

  /** The cut to his face, and the world all but stopped. */
  private cutIn(): void {
    const fr = this.headFrame();
    const fw = fr.fw.clone().setY(0).normalize();
    this.shot = { c: fr.c.clone(), fw, r: new THREE.Vector3().crossVectors(fw, V(0, 1, 0)).normalize() };
    this.slow = SLOW_IN;
    this.baseFov = this.cam.fov;
    this.view = this.cine;
    this.focus.focus([this.bossHV!.model, this.arms.root, this.mess, ...this.motes]);
    this.wet.light = 1;
    this.ctx.audio.hushSfx(true, 0.12);
    this.ctx.audio.fistPast(-0.5);
    this.roar?.set(0);
  }

  private lookFrom(from: THREE.Vector3, at: THREE.Vector3, fov: number, roll = 0): void {
    this.cine.position.copy(from);
    this.cine.up.set(0, 1, 0);
    this.cine.lookAt(at);
    if (roll) this.cine.rotateZ(roll);
    if (Math.abs(this.cine.fov - fov) > 0.01) {
      this.cine.fov = fov;
      this.cine.updateProjectionMatrix();
    }
  }

  /** In on his face from in front: `k` from the cut (−1) to her landing (0) and on (seconds, real); `j` how hard it's shaken. */
  private faceShot(k: number, j: number): void {
    const s = this.shot!;
    const it = this.impactT >= 0 ? this.impactT : 0;
    const now = this.headFrame().c;
    const go = it / SHOT_FACE;
    const c = s.c.clone().lerp(now, 0.55);
    const out = 0.52 - 0.05 * (1 + Math.min(0, k)) - 0.05 * smooth(go);
    const side = 0.12 + 0.09 * smooth(go);
    const from = c.clone().addScaledVector(s.fw, out).addScaledVector(s.r, side).add(V(0, -0.045, 0));
    const at = c.clone().add(V(0, -0.012, 0)).addScaledVector(s.r, 0.025 + 0.045 * smooth(go * 2));
    const w = this.time;
    from.add(V(Math.sin(w * 71), Math.sin(w * 83 + 1), Math.sin(w * 64 + 2)).multiplyScalar(0.006 * j));
    this.lookFrom(from, at, 31, 0.03 + 0.05 * j * Math.sin(w * 52));
  }

  /** From his right and low, everything that was in his mouth on its way past. */
  private teethShot(k: number): void {
    const s = this.shot!;
    const c = s.c.clone().lerp(this.headFrame().c, 0.7);
    const from = c.clone().addScaledVector(s.r, 0.56 - 0.06 * k).addScaledVector(s.fw, 0.3 - 0.1 * k).add(V(0, -0.13 + 0.02 * k, 0));
    this.lookFrom(from, c.clone().add(V(0, 0.005, 0)).addScaledVector(s.r, 0.09), 38, -0.08);
  }

  /** She lands. */
  private impact(): void {
    const { audio } = this.ctx;
    this.impactT = 0;
    this.sT = 0;
    this.jolt = 1;
    audio.slowBlow(1.35);
    audio.skullCrush(true);
    bloodyBat(this.arms.bat);
    this.ring.scatter();
    this.bledT = 0;
    this.mouth?.show(true);
    this.jawV = 26;
    const s = this.shot!;
    const at = this.boss.faceWorld(MOUTH, 0.5);
    // What was in it: across to his right, most of it, and out at us
    const way = s.r.clone().addScaledVector(s.fw, 0.5).add(V(0, 0.12, 0)).normalize();
    this.mouth?.burst(this.mess, this.bits, at, way, 26, (_o, gold) => {
      if (gold) audio.clink();
    });
    const w = this.wet;
    // (a mist of it, mostly, and strings: hardly a drop big enough to be one)
    w.burst(at, way, 70, 3.8, 0.6, 'spit', 0.62, { lens: 0.02 });
    w.burst(at, way, 170, 3.4, 0.75, 'blood', 0.4, { lens: 0.02 });
    w.burst(at, way, 24, 2, 1.1, 'pink', 0.5);
    w.burst(this.boss.faceWorld(JAW_AT, 0.4), s.fw.clone().multiplyScalar(0.7).add(V(0, 0.5, 0)), 24, 1.6, 1.4, 'blood', 0.42);
    for (let i = 0; i < 18; i++) {
      const v = way.clone().multiplyScalar(1.6 + Math.random() * 2.4).add(V(Math.random() - 0.5, Math.random() * 0.9 - 0.1, Math.random() - 0.5).multiplyScalar(1.2));
      const from = this.boss.faceWorld(V((Math.random() - 0.5) * 0.034, 1.541, -0.08), 0.6);
      w.fling(from, v, 0.08 + Math.random() * 0.13, { r: 0.0008 + Math.random() * 0.0015, kind: i % 6 === 0 ? 'spit' : i % 6 === 1 ? 'pink' : 'blood', bead: 1.3 });
    }
    // and strings of it still on his lip
    for (let i = 0; i < 5; i++) {
      const lip = V(-0.018 + i * 0.009, 1.5335, -0.0795);
      const a = (): THREE.Vector3 => this.boss.faceWorld(lip, 1);
      const v = way.clone().multiplyScalar(1.2 + Math.random()).add(V(0, 0.2, 0));
      this.strings.push(w.rope(a, null, a(), a().addScaledVector(v, 0.006), { len: 0.045 + Math.random() * 0.07, r: 0.0011 + Math.random() * 0.0012, give: 6, v, whip: 1.2, life: 3 + Math.random() * 3, bead: 2.6, kind: i % 2 ? 'blood' : 'pink' }));
    }
    // His cap, left behind by his head
    const cap = this.bossHV?.model.getObjectByName('HitmanCap');
    if (cap) {
      this.mess.attach(cap);
      this.cap = { o: cap, v: s.r.clone().multiplyScalar(0.7).addScaledVector(s.fw, -0.5).add(V(0, 2.3, 0)), spin: V(3, 7, -5), down: false };
    }
  }

  private baseFov = 70;
  /** The hit, through the bat into his arms and his eyes. */
  private jolt = 0;
  /** His last little bit of physics, once he goes. */
  private phys: CANNON.World | null = null;
  private ragT = -1;
  private thudDone = false;
  /** Which way his face looks, in his head bone's frame (for once his head's no longer on the rig's terms). */
  private faceInHead: THREE.Vector3 | null = null;

  /** His face and his head, `u` (slowed) seconds after she landed: driven across to his right, all of the flesh of it after her. */
  private takeIt(u: number, sdt: number): void {
    const b = this.boss;
    const rise = clamp01(u / 0.011);
    const snap = 1 - Math.exp(-u / 0.034);
    const flesh = u < 0.011 ? rise : Math.exp(-(u - 0.011) / 0.095);
    const wave = Math.sin(u * Math.PI * 2 * 25) * Math.exp(-u / 0.1);
    b.mash(1.6 * flesh + 0.12 * snap, 0, 0, 1.9 * wave);
    this.jawK = smooth(u / 0.02);
    this.jawBlood = Math.max(this.jawBlood, smooth((u - 0.006) / 0.2));
    this.swingJaw(sdt, 0.25);
    if (this.phys) return;
    const p = this.dazedPose();
    const go = 1 - Math.exp(-u / 0.05);
    const B = p.head!;
    p.head = new THREE.Euler(B.x * (1 - go) + 0.1 * go, B.y * (1 - go) - 0.86 * go, B.z * (1 - go) + 0.46 * go, 'YXZ');
    const k = smooth((u - 0.02) / 0.22);
    p.twist = -0.75 * k;
    p.lean = p.lean! * (1 - k) + 0.1 * k;
    p.shift = V(0.2 * k, 0, 0.04 * k);
    // (his arms flung out after his shoulders)
    p.handL!.add(V(0.1, 0.16, -0.28).multiplyScalar(k));
    p.handR!.add(V(0.12, 0.2, 0.12).multiplyScalar(k));
    b.pose = p;
    this.eyesTo(0.35 + 0.95 * smooth(u / 0.03));
    this.screamTo(0.34 + 0.42 * snap);
    b.setGaze(0.5 * snap - 0.95 * (1 - snap), 0.95 * smooth((u - 0.05) / 0.1));
  }

  /** His jaw, loose: a weight on the end of what's left of it, hanging to `to` (his right +). */
  private swingJaw(dt: number, to: number): void {
    const n = Math.max(1, Math.ceil(dt / 0.004));
    for (let i = 0; i < n; i++) {
      this.jawV += ((to - this.jawX) * 900 - this.jawV * 9) * (dt / n);
      this.jawX += (this.jawV * dt) / n;
    }
    this.jawX = THREE.MathUtils.clamp(this.jawX, -0.9, 1.1);
    this.boss.breakJaw(this.jawK, this.jawX);
  }

  private updateImpact(dt: number): void {
    const { audio } = this.ctx;
    const was = this.impactT;
    this.impactT += dt;
    const it = this.impactT;
    const past = (t: number): boolean => it >= t && was < t;
    this.slow = it < SHOT_FACE ? SLOW_FACE : it < SHOT_TEETH ? SLOW_TEETH : Math.min(1, 0.3 + Math.max(0, it - SHOT_TEETH - 1.1) * 0.5);
    const sdt = dt * this.slow;
    this.sT += sdt;
    this.jolt = Math.max(0, this.jolt - dt * 1.6);
    const j = this.jolt * this.jolt;
    const b = this.boss;
    this.takeIt(this.sT, sdt);
    // More of it, as it opens
    if (this.sT < 0.2 && Math.floor(this.sT / 0.014) !== Math.floor((this.sT - sdt) / 0.014)) {
      const at = b.faceWorld(MOUTH, 0.8);
      const way = this.shot!.r.clone().addScaledVector(this.shot!.fw, 0.4).add(V(0, -0.05, 0));
      this.wet.burst(at, way, 8, 1.5, 0.9, 'blood', 0.4);
    }
    if (past(SHOT_FACE)) audio.neckCrack();
    if (it < SHOT_FACE) {
      this.faceShot(0, j);
      this.arms.setBat(this.swingKey(this.sT));
      return;
    }
    if (it < SHOT_TEETH) {
      this.arms.setBat(this.swingKey(this.sT));
      this.teethShot(smooth((it - SHOT_FACE) / (SHOT_TEETH - SHOT_FACE)));
      return;
    }
    if (past(SHOT_TEETH)) {
      // From down by the sand: he goes, round and round after his own jaw
      const s = this.shot!;
      this.spinFrom = V(this.bp.x, 0, this.bp.z).addScaledVector(s.fw, 2.05).addScaledVector(s.r, -0.35);
      this.spinFrom.y = ground(this.spinFrom.x, this.spinFrom.z) + 0.44;
      this.spinAt.copy(this.headFrame().c).add(V(0, -0.25, 0));
      this.arms.hideArms(true);
      this.focus.focus(null);
      this.lens.clear();
      audio.hushSfx(false, 0.5);
      audio.crowdOoh(0.8);
      for (let i = 0; i < 3; i++) audio.gullCry(9 + i * 5);
      this.ragdollBoss();
    }
    this.updateDown(dt, sdt, j);
  }

  /** Over he goes, at full speed; then in the sand, close to. */
  private updateDown(dt: number, sdt: number, j: number): void {
    const { audio } = this.ctx;
    const b = this.boss;
    const it = this.impactT;
    this.ragT += sdt;
    for (const c of this.knees) c.angle = THREE.MathUtils.lerp(2.75, 0.85, smooth(this.ragT / 0.7));
    this.phys!.step(1 / 120, sdt, 12);
    const torso = b.ragdollPart('torso');
    if (torso && !this.thudDone && this.ragT > 0.3 && torso.position.y < ground(torso.position.x, torso.position.z) + 0.38) {
      this.thudDone = true;
      audio.bodyThud(3);
      this.roar?.set(1);
    }
    // Wide awake to it as he goes round; and nobody there by the time he's down
    if (this.thudDone) this.goneT += sdt;
    const gone = smooth(this.goneT / 0.9);
    this.eyesTo(1.05 - 0.63 * gone);
    this.screamTo(0.8 - 0.25 * gone);
    b.setGaze(0.2, 0.95 * gone);
    const fr = this.headFrame();
    const eye = V(this.pos.x, ground(this.pos.x, this.pos.z) + EYE, this.pos.z);
    const look = fr.c.clone();
    if (torso) look.lerp(V(torso.position.x, torso.position.y, torso.position.z), 0.35);
    const yp = yawPitchTo(eye, look);
    this.yaw += wrapAngle(yp.yaw - this.yaw) * Math.min(1, dt * 3.2);
    this.pitch += (yp.pitch - 0.04 - this.pitch) * Math.min(1, dt * 3.2);
    this.knock.set(Math.sin(it * 61) * 0.012 * j, -0.03 * j + Math.sin(it * 47) * 0.01 * j, 0);
    this.knockV.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.placeCamera(0);
    if (this.ragT < SPIN_SHOT) {
      // (kept on him, a little behind him)
      if (torso) this.spinAt.lerp(V(torso.position.x, torso.position.y + 0.12, torso.position.z).lerp(fr.c, 0.35), Math.min(1, sdt * 9));
      const from = this.spinFrom.clone().add(V(0, 0, 0).copy(this.shot!.r).multiplyScalar(0.25 * smooth(this.ragT / SPIN_SHOT)));
      from.y += (this.thudDone && this.goneT < 0.2 ? 0.02 * Math.sin(it * 90) * (1 - this.goneT / 0.2) : 0);
      this.view = this.cine;
      this.lookFrom(from, this.spinAt.clone().add(V(0, -0.1 * smooth(this.ragT / 0.25), 0)), 50);
    } else if (this.ragT - sdt < SPIN_SHOT) {
      // Back in Ravi's head, her still up over his shoulder where the swing's left her
      this.view = this.cam;
      this.arms.hideArms(false);
      this.arms.setBat(THROUGH);
      this.arms.batTo_('ready', 1.2);
      this.yaw = yp.yaw + 0.16;
      this.pitch = yp.pitch;
    }
    if (this.ragT > DOWN_AT) this.sandShot(this.ragT - DOWN_AT);
    if (this.ragT > DOWN_AT + DOWN_HOLD) this.startCelebration();
  }

  /** Where the spin's watched from, and what at. */
  private spinFrom = new THREE.Vector3();
  private spinAt = new THREE.Vector3();
  /** How long he's been down (s). */
  private goneT = 0;
  /** Where it's in his clothes (see HitmanVisual.addBlood), and how far each goes. */
  private soaked: { slot: number; r: number; run: number; at: number; k: number }[] = [];

  private soakable(): boolean {
    const h = this.bossHV;
    if (!h) return false;
    if (this.soaked.length) return true;
    for (const [x, y, z, r, run, at] of [
      [0.02, 1.37, -0.13, 0.105, 0.32, 0],
      [0.13, 1.4, -0.09, 0.085, 0.24, 0.05],
      [0.27, 1.27, -0.04, 0.045, 0.2, 0.25],
      [-0.1, 1.24, -0.13, 0.06, 0.18, 0.3],
      [-0.28, 1.12, -0.04, 0.035, 0.16, 0.5],
      [0.06, 1.06, -0.13, 0.055, 0.2, 0.8],
      [-0.1, 0.72, -0.08, 0.045, 0.16, 1.2],
      [-0.01, 1.455, -0.12, 0.062, 0.16, 0]
    ])
      this.soaked.push({ slot: h.addBloodAt(V(x, y, z), 0.001), r, run, at, k: 0 });
    return true;
  }

  /** Still on his feet, and it's running off his chin: into his collar and the front of his shirt, and on down him the longer it goes on. */
  private soakShirt(): void {
    if (this.stainK <= 0.02 || !this.soakable()) return;
    // (which of them, from how far on, and how much of it there is of that before the end)
    for (const [i, from, most] of [[7, 0, 0.95], [0, 0.06, 0.85], [3, 0.25, 0.7], [1, 0.4, 0.6], [5, 0.55, 0.65]] as const) {
      const s = this.soaked[i];
      const k = most * Math.sqrt(clamp01((this.stainK - from) / (0.9 - from)));
      if (k <= s.k) continue;
      s.k = k;
      this.bossHV!.setBlood(s.slot, 0.001 + s.r * k, s.run * k);
    }
  }
  private bledT = -1;
  private bleedAcc = 0;
  private bleedWas = new Map<string, THREE.Vector3>();

  /**
   * It coming out of him and off him, all over: his mouth and nose and chin, his ear, his hair, down
   * his arms and off his fingers, off the front of his shirt. In the air it goes with whatever let go
   * of it, so spinning he slings it round the ring; lying there it drips off what's clear of the sand
   * and creeps out into it from what isn't.
   */
  private bleedOut(dt: number): void {
    const bed = this.bed;
    const h = this.bossHV;
    if (!bed || !h || this.bledT < 0 || dt <= 0) return;
    const b = this.boss;
    this.bledT += dt;
    const t = this.bledT;
    this.soakable();
    for (const s of this.soaked) {
      const k = 1 - (1 - s.k) * Math.exp(-Math.max(0, t - s.at) / 1.6);
      h.setBlood(s.slot, 0.001 + s.r * k, s.run * k);
    }
    const ease = 0.22 + 0.78 * Math.exp(-t / 5);
    // Lying there, it runs down his cheek and out into the sand under his head, and goes on doing
    if (this.goneT > 0.25) {
      const m = b.faceWorld(MOUTH, 0.8);
      const c = this.headFrame().c;
      bed.seep('under', c.x + (m.x - c.x) * 0.7, c.z + (m.z - c.z) * 0.7, dt, 0.25);
      bed.seep('neck', c.x + (m.x - c.x) * -0.4, c.z + (m.z - c.z) * -0.4, dt * 0.7, 0.17);
    }
    for (const [id, bone, at, share, max] of BLEEDS) {
      const p = at ? b.faceWorld(at, 0.8) : b.boneWorld(bone);
      if (!at && !bone.startsWith('Hand')) p.y -= 0.06;
      const was = this.bleedWas.get(id);
      const v = was ? p.clone().sub(was).divideScalar(dt) : V(0, 0, 0);
      this.bleedWas.set(id, p.clone());
      if (v.length() > 7) v.setLength(7);
      const over = p.y - bed.top(p.x, p.z);
      // Lying in it: straight in, and out through the grains
      if (over < 0.05) {
        bed.seep(id, p.x, p.z, dt * ease, max);
        continue;
      }
      // (slung off him, the faster he's going the more)
      this.bleedAcc += dt * 1.35 * share * ease * (1 + 2.2 * Math.min(1, v.length() / 2.5));
      while (this.bleedAcc >= 1) {
        this.bleedAcc--;
        const from = p.clone().add(V((Math.random() - 0.5) * 0.03, -0.008, (Math.random() - 0.5) * 0.03));
        const dv = v.clone().multiplyScalar(0.85 + 0.3 * Math.random());
        dv.add(V((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.35));
        const fast = v.length() > 1.6;
        if (fast && Math.random() < 0.16) this.wet.fling(from, dv, 0.07 + Math.random() * 0.1, { kind: 'blood', r: 0.0014 + Math.random() * 0.0016 });
        else this.wet.drop(from, dv, 0.0011 + 0.004 * Math.random() ** 3, 'blood', { life: 4 });
      }
    }
  }

  /** The sand under him: shoved about by whatever of him's on it, thrown up by whatever hits it or drags through it. */
  private shiftSand(dt: number): void {
    const bed = this.bed;
    if (!bed || dt <= 0) return;
    const b = this.boss;
    if (!this.phys) {
      // On his knees in it: they, his shins and his toes sunk in a little, swaying
      if (b.pose && this.fStep > 0)
        for (const sd of ['L', 'R']) {
          const knee = b.boneWorld(`LowerLeg_${sd}`);
          const foot = b.boneWorld(`Foot_${sd}`);
          for (const k of [0, 0.45, 0.95]) bed.press(knee.clone().lerp(foot, k).setY(bed.y(knee.x, knee.z) + 0.045), 0.075);
        }
      return;
    }
    for (const [name, half, r] of LIMBS_IN_SAND) {
      const p = b.ragdollPart(name);
      if (!p) continue;
      const q = SAND_Q.set(p.quaternion.x, p.quaternion.y, p.quaternion.z, p.quaternion.w);
      const v = p.velocity;
      const flat = Math.hypot(v.x, v.z);
      for (const [x, y] of half) {
        const c = V(x, y, 0).applyQuaternion(q).add(V(p.position.x, p.position.y, p.position.z));
        const under = bed.top(c.x, c.z) - (c.y - r);
        if (under < -0.01) continue;
        const m = bed.press(c, r, v);
        if (m <= 0) continue;
        const hit = Math.max(0, -v.y);
        if (flat + hit < 0.35) continue;
        // Up out of from under it: ahead and to the sides, higher the harder it's hit
        const dir = V(v.x, 0, v.z).multiplyScalar(0.55).add(V((Math.random() - 0.5) * 0.7, 0.45 + 0.5 * hit, (Math.random() - 0.5) * 0.7));
        const speed = Math.min(2.6, 0.6 + 0.55 * flat + 0.6 * hit);
        const at = c.clone().addScaledVector(dir.clone().setY(0).normalize(), r * 0.8);
        at.y = bed.top(at.x, at.z) + 0.004;
        bed.kick(at, dir.normalize(), Math.min(40, Math.ceil((flat + 1.5 * hit) * dt * 900)), speed, 0.5, 0.09);
      }
    }
    if (this.thudDone && !this.crown) {
      // The whole of him, flat: a skirt of it out all round
      this.crown = true;
      const o = b.ragdollPart('torso')!.position;
      for (let i = 0; i < 46; i++) {
        const a = (i / 46) * Math.PI * 2 + Math.random() * 0.1;
        const d = V(Math.cos(a), 0, Math.sin(a));
        const at = V(o.x, 0, o.z).addScaledVector(d, 0.24 + Math.random() * 0.14);
        at.y = bed.top(at.x, at.z) + 0.01;
        bed.kick(at, d.setY(0.75 + Math.random() * 0.6).normalize(), 40, 1.3 + Math.random() * 1.5, 0.35, 0.12);
      }
    }
  }
  private crown = false;
  /** His knees, which come undone as he goes round. */
  private knees: CANNON.ConeTwistConstraint[] = [];

  /** Down at the sand in front of his face: what's left of it, and what isn't there any more. */
  private sandShot(t: number): void {
    const b = this.boss;
    if (!this.downShot) {
      const m = b.faceWorld(MOUTH, 0.6);
      const fr = this.headFrame();
      // As near as can be to straight into his face, however he's ended up, with none of the rest of him in the way
      const rest = ['torso', 'pelvis', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR'].map((n) => b.ragdollPart(n)).filter((p): p is CANNON.Body => !!p);
      let out = fr.fw.clone().setY(0).normalize();
      let rise = 0.28;
      let best = -Infinity;
      for (let i = 0; i < 24; i++)
        for (const el of [0.28, 0.5, 0.75, 1]) {
          const a = (i / 24) * Math.PI * 2;
          const d = V(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
          let k = d.dot(fr.fw) - 0.12 * el;
          for (const p of rest) {
            const c = V(p.position.x, p.position.y, p.position.z).sub(fr.c);
            const along = clamp01(c.dot(d) / 0.7) * 0.7;
            const near = c.addScaledVector(d, -along).length();
            const [thick, soft] = p.mass > 9 ? [0.27, 0.12] : [0.16, 0.07];
            if (along > 0.08) k -= 1.2 * clamp01((thick - near) / soft);
          }
          if (k > best) {
            best = k;
            out = V(Math.cos(a), 0, Math.sin(a));
            rise = el;
          }
        }
      const side = V(-out.z, 0, out.x);
      const from = m.clone().addScaledVector(out, 0.62 * Math.cos(rise)).addScaledVector(side, 0.08);
      from.y = Math.max(ground(from.x, from.z) + 0.14, m.y + 0.62 * Math.sin(rise));
      this.downShot = { from, at: fr.c.clone().lerp(m, 0.6) };
      this.view = this.cine;
      this.arms.hideArms(true);
      this.wet.clear();
      this.lens.clear();
      // A few of them, and the gold one, in front of his nose
      const near = this.mouth?.loose.filter((o) => o !== this.mouth!.gold).slice(0, 7) ?? [];
      const lay = (o: THREE.Object3D, d: number, s: number): void => {
        o.position.copy(m).addScaledVector(out, d).addScaledVector(side, s);
        o.position.y = ground(o.position.x, o.position.z) + 0.004;
        o.rotation.set(Math.PI / 2 + (Math.random() - 0.5) * 0.7, Math.random() * 6.3, (Math.random() - 0.5) * 0.6);
      };
      near.forEach((o, i) => lay(o, 0.09 + ((i * 37) % 10) * 0.017, -0.12 + ((i * 53) % 11) * 0.023));
      if (this.mouth?.gold) lay(this.mouth.gold, 0.27, 0.055);
    }
    const s = this.downShot;
    const k = smooth(t / DOWN_HOLD);
    const from = s.from.clone().lerp(s.at, 0.14 * k);
    from.y = Math.max(from.y, ground(from.x, from.z) + 0.09);
    this.lookFrom(from, s.at.clone().add(V(0, -0.045, 0)), 40);
  }

  /** All that's in the air, on the world's slowed clock; his jaw, once he's down, hanging whichever way down is. */
  private updateMess(dt: number): void {
    if (this.phase === 'finish' && this.bed) {
      if (!this.bed.on && this.fStep > 0) this.bed.place(this.bp.x, this.bp.z);
      this.shiftSand(dt * this.slow);
      this.bleedOut(dt * this.slow);
      this.bed.update(dt * this.slow);
    }
    if (this.impactT < 0 && this.celebT < 0) return;
    const sdt = dt * this.slow;
    this.bits.update(sdt);
    this.wet.update(sdt);
    this.lens.update(dt);
    if (this.phys) {
      const fr = this.headFrame();
      const right = new THREE.Vector3().crossVectors(fr.fw, fr.up).normalize();
      this.swingJaw(Math.min(sdt, 0.03), THREE.MathUtils.clamp(-right.y * 0.7, -0.6, 0.6));
    }
    const c = this.cap;
    if (c && !c.down) {
      c.v.y -= 9.8 * sdt;
      c.o.position.addScaledVector(c.v, sdt);
      c.o.rotation.x += c.spin.x * sdt;
      c.o.rotation.y += c.spin.y * sdt;
      c.o.rotation.z += c.spin.z * sdt;
      const gy = ground(c.o.position.x, c.o.position.z) + 0.04;
      if (c.o.position.y < gy && c.v.y < 0) {
        c.o.position.y = gy;
        c.down = true;
        c.o.rotation.set(0.1, c.o.rotation.y, 0.05);
      }
    }
  }

  /** Lights out: he's a ragdoll, from the knees he was on, into the sand. */
  private ragdollBoss(): void {
    const b = this.boss;
    const w = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
    w.allowSleep = true;
    // The sand where he is, every rise and dip of it
    w.addBody(groundBody((x, z) => this.bed?.y(x, z) ?? ground(x, z), this.bp.x, this.bp.z, 6, 0.2, 0.004));
    this.phys = w;
    this.ragT = 0;
    // (his face, in his head's own frame, to keep the gore and the dent the right way round)
    const fr = this.headFrame();
    const qh = this.headQuat();
    if (qh) this.faceInHead = fr.fw.clone().applyQuaternion(qh.invert());
    b.ragdollFromPose = true;
    // Off his knees and round, the way she drove him: over to his right, and a little back
    const away = this.shot!.r.clone().addScaledVector(this.shot!.fw, -0.3).normalize();
    b.die(fr.c.clone(), away.clone().add(V(0, -0.25, 0)).normalize(), w, 'head', 0.3, { wound: false, keepWeapon: true, liveFace: true });
    // And all of him with it: up off his knees and right round after his own jaw, every bit of him going
    // about the middle of him, so his arms and legs are thrown out by it; over sideways as he comes down
    const parts = ['torso', 'pelvis', 'head', 'armL', 'armR', 'foreL', 'foreR', 'legL', 'legR', 'shinL', 'shinR'].map((n) => b.ragdollPart(n)).filter((p): p is CANNON.Body => !!p);
    const mid = new THREE.Vector3();
    let mass = 0;
    for (const p of parts) {
      mid.addScaledVector(V(p.position.x, p.position.y, p.position.z), p.mass);
      mass += p.mass;
    }
    mid.divideScalar(mass);
    const tipAxis = new THREE.Vector3().crossVectors(V(0, 1, 0), away).normalize();
    const turn = V(0, -SPIN.turn, 0).addScaledVector(tipAxis, SPIN.tip);
    for (const p of parts) {
      const arm = V(p.position.x, p.position.y, p.position.z).sub(mid);
      const v = turn.clone().cross(arm).addScaledVector(away, SPIN.away).add(V(0, SPIN.up, 0));
      // (his top half first, his legs dragged round after it)
      const k = p.position.y > mid.y ? 1 : 0.82;
      p.velocity.set(v.x * k, v.y, v.z * k);
      p.angularVelocity.set(turn.x * k, turn.y * k, turn.z * k);
      p.angularDamping = Math.min(p.angularDamping, 0.12);
      p.wakeUp();
    }
    // The sand off his knees and toes
    if (this.bed)
      for (const n of ['shinL', 'shinR']) {
        const p = b.ragdollPart(n);
        if (!p) continue;
        for (let i = 0; i < 9; i++) {
          const at = V(p.position.x, 0, p.position.z).add(V((Math.random() - 0.5) * 0.3, 0, (Math.random() - 0.5) * 0.3));
          at.y = this.bed.top(at.x, at.z) + 0.01;
          this.bed.kick(at, away.clone().multiplyScalar(0.5).add(V((Math.random() - 0.5) * 1.6, 0.9, (Math.random() - 0.5) * 1.6)).normalize(), 70, 2.1, 0.45, 0.1);
        }
      }
    // He was knelt: his knees folded right up, past what the joints let a standing man go to
    const legs = ['legL', 'legR'].map((k) => b.ragdollPart(k));
    const shins = ['shinL', 'shinR'].map((k) => b.ragdollPart(k));
    for (const c of w.constraints) {
      if (c instanceof CANNON.ConeTwistConstraint && legs.includes(c.bodyA) && shins.includes(c.bodyB)) {
        c.angle = 2.75;
        this.knees.push(c);
      }
    }
  }

  /** His head bone, turned in the world. */
  private headQuat(): THREE.Quaternion | null {
    const j = (this.bossHV as unknown as { byName?: Map<string, { bone: THREE.Object3D }> })?.byName?.get('Head');
    return j ? j.bone.getWorldQuaternion(new THREE.Quaternion()) : null;
  }

  // ---------------------------------------------------------------- they lift him

  private celebT = -1;

  private startCelebration(): void {
    this.celebT = 0;
    this.phase = 'finish';
    this.impactT = -2;
    this.view = this.cam;
    if (this.rig) this.rig.root.visible = false;
    // Lucille drops out of his hand into the sand in front of him
    if (this.cam.fov !== this.baseFov) {
      this.cam.fov = this.baseFov;
      this.cam.updateProjectionMatrix();
    }
    if (this.worldBat) {
      const wb = this.worldBat;
      // (out of the holder she was in for Sanjay's fist)
      const inner = wb.children[0] as THREE.Group;
      bloodyBat(inner);
      inner.rotation.set(0, 0, 0);
      inner.position.set(0, 0, 0);
      wb.visible = true;
      const fw = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const at = this.pos.clone().addScaledVector(fw, 0.45).add(V(0.15, 0, 0));
      wb.position.set(at.x, ground(at.x, at.z) + 0.04, at.z);
      wb.quaternion.setFromUnitVectors(V(0, 1, 0), V(fw.z, 0.02, -fw.x).normalize());
    }
    this.lens.clear();
    this.arms.holdBat(false);
    this.arms.lowered = true;
    this.arms.root.visible = true;
    this.pitch = -0.75;
    this.roar?.set(1);
    this.ctx.audio.crowdOoh(0.5);
    // Everyone in on him
    // (round the side of him away from the body)
    const away = Math.atan2(this.pos.z - this.bp.z, this.pos.x - this.bp.x);
    this.fans.forEach((f, i) => {
      const a = away + ((i / this.fans.length) - 0.5) * Math.PI * 0.95 + Math.random() * 0.12;
      const r = 0.85 + (i % 3) * 0.45;
      f.run = this.pos.clone().add(V(Math.cos(a) * r, 0, Math.sin(a) * r));
      f.e.setSerious();
    });
    // (the ones with smoke going stay out of it, where the breeze takes it off behind him)
    this.fans
      .filter((f) => f.mode === 'flare')
      .forEach((f, i) => f.run!.copy(this.pos).add(V(-3.1 + (i - 1) * 1.7, 0, -1.8 - (i - 1) * 2.9)));
  }

  private updateCelebration(dt: number): void {
    const { audio } = this.ctx;
    this.celebT += dt;
    const c = this.celebT;
    this.slow = 1;
    for (const f of this.fans) if (f.run) this.runFan(f, dt, 4.2);
    // Look up from him to them coming
    const gy = ground(this.pos.x, this.pos.z);
    let y = gy + EYE;
    let wantPitch = c < 1.2 ? -0.75 : c < 4 ? 0.05 : 0.55;
    const wantYaw = this.yaw + (c > 1.2 && c < 4 ? dt * 0.35 : 0);
    if (c > 3.2 && !this.chantOn) {
      this.chantOn = true;
      this.chantLevel = 0.75;
      this.beatT = 0;
    }
    // Up onto their hands, then up in the air, three times
    if (c > 4) {
      const lift = smooth((c - 4) / 0.7) * 0.75;
      y += lift;
      const tc = c - 4.9;
      const n = Math.floor(tc / 1.25);
      if (tc > 0 && n < 3) {
        const u = (tc - n * 1.25) / 1.25;
        const hgt = 1.6 + n * 0.5;
        y += 4 * hgt * u * (1 - u);
        if (u < dt / 1.25) {
          audio.effortGrunt(0.3);
          this.roar?.set(1);
        }
        wantPitch = 0.65 + Math.sin(u * Math.PI) * 0.45;
        this.roll = Math.sin(u * Math.PI) * 0.25 * (n % 2 ? 1 : -1);
      }
      if (c > 4.6 && c - dt <= 4.6) {
        this.big('RA-VI!');
        // His paperwork, up with them
        this.ring.fling(this.pos);
      }
      if (c > 7.4 && c - dt <= 7.4) this.big('RA-VI!');
      // And down again, onto his own feet
      if (c > DOWN_FROM) {
        y = gy + EYE + 0.75 * (1 - smooth((c - DOWN_FROM) / DOWN_IN));
        this.roll = 0;
        if (c - dt <= DOWN_FROM) this.letterbox.classList.add('open');
        if (c > DOWN_FROM + DOWN_IN + 0.35) {
          this.startHome();
          return;
        }
      }
    }
    this.yaw = wantYaw;
    this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * 2.2);
    this.cam.position.set(this.pos.x, y, this.pos.z);
    if (c > 4 && this.rig) {
      // From outside: up on their hands, then up in the air
      const rig = this.rig;
      this.view = this.cine;
      this.arms.hideArms(true);
      rig.root.visible = true;
      const set = smooth((c - DOWN_FROM) / DOWN_IN);
      const up = y - gy - EYE + smooth((c - 4) / 0.7) * 0.4 * (1 - set);
      rig.root.position.set(this.pos.x, gy + up, this.pos.z);
      const toB = V(this.bp.x - this.pos.x, 0, this.bp.z - this.pos.z).normalize();
      rig.root.rotation.set(Math.sin(c * 2.1) * 0.08 * (1 - set), Math.atan2(toB.x, toB.z), this.roll * 0.6);
      this.poseRavi('cheer', set);
      const side = V(-toB.z, 0, toB.x);
      const from = this.pos.clone().addScaledVector(toB, 6).addScaledVector(side, 1.6);
      from.y = gy + 1.0 + up * 0.2;
      this.cine.position.copy(from);
      // Him and the hands under him both in it, however high he goes
      this.cine.lookAt(this.pos.x, gy + 1.5 + up * 0.55, this.pos.z);
      if (this.cine.fov !== 56) {
        this.cine.fov = 56;
        this.cine.updateProjectionMatrix();
      }
    }
    this.cam.rotation.order = 'YXZ';
    this.cam.rotation.set(this.pitch, this.yaw, this.roll * (c > 4 ? 1 : 0));
  }

  /** On his feet again, the lot of them back a step, and Sanjay on his way over. */
  private startHome(): void {
    this.homeT = 0;
    this.line = -1;
    this.lineT = 0;
    this.chantOn = false;
    this.roll = 0;
    const f = V(this.bp.x - this.pos.x, 0, this.bp.z - this.pos.z).normalize();
    // (from whichever side of him there's more of the ring)
    const s = V(-f.z, 0, f.x);
    if (s.dot(C.clone().sub(this.pos)) < 0) s.negate();
    this.stage = { f, s, gap: 0.8 };
    // Round behind the two of them, a pace or two off
    let n = 0;
    for (const fan of this.fans) {
      if (fan === this.sanjay) continue;
      fan.run = null;
      if (fan.mode === 'drum') fan.mode = 'pump';
      const i = n++;
      const row = i % 3;
      const a = ((Math.floor(i / 3) + 0.5 + (row - 1) * 0.3) / Math.ceil((this.fans.length - 1) / 3) - 0.5) * 2.5;
      const r = 2.15 + row * 0.75 + (fan.mode === 'flare' ? 1.6 : 0);
      fan.home.copy(this.pos).addScaledVector(s, 0.45 + Math.sin(a) * r * 1.25).addScaledVector(f, -Math.cos(a) * r);
      fan.pos.copy(fan.home);
    }
    const sj = this.sanjay;
    sj.e.root.visible = false;
    sj.e = this.sanjayHome;
    sj.hv = hv(sj.e);
    sj.run = null;
    sj.pos.copy(this.pos).addScaledVector(s, 3.7).addScaledVector(f, -0.7);
    sj.e.root.position.set(sj.pos.x, ground(sj.pos.x, sj.pos.z), sj.pos.z);
    sj.e.yaw = Math.atan2(s.x, s.z);
    sj.e.root.rotation.y = sj.e.yaw;
    sj.e.root.visible = true;
  }

  /** The two of them talking it over; then home. */
  private updateHome(dt: number): void {
    const { audio } = this.ctx;
    const g = this.stage!;
    const h = (this.homeT += dt);
    const gy = ground(this.pos.x, this.pos.z);
    const sj = this.sanjay.pos;
    // ---- what's said
    this.lineT -= dt;
    if (h > 1.5 && this.lineT <= 0 && this.line < HOME.length) {
      this.line++;
      const l = HOME[this.line];
      if (l) {
        this.lineT = l.secs;
        this.sub(l.who, l.text, l.secs - 0.15);
      } else {
        this.outT = 0;
        this.chantOn = true;
        this.chantLevel = 0.75;
        this.beatT = 0;
        this.roar?.set(1);
      }
    }
    const l = this.line >= 0 ? HOME[this.line] : undefined;
    const on = l ? l.secs - this.lineT : 0;
    const talking = !!l && on < Math.min(l.secs - 0.5, 0.25 + l.text.length * 0.047);
    if (l && talking && Math.floor(on / 0.085) !== Math.floor((on - dt) / 0.085)) audio.dialogueBlip(l.who === 'RAVI' ? 1 : 0.88);
    this.sanjay.e.speaking = talking && l!.who === 'SANJAY';
    if (this.outT < 0) this.roar?.set(0.75 - 0.55 * smooth((h - 0.5) / 2));

    // ---- Ravi, turned to him
    const ease = Math.min(1, dt * 5);
    const m = this.manner;
    const mine = talking && l!.who === 'RAVI';
    const nod = l?.ravi === 'down' ? 1 : mine ? 0.22 * Math.max(0, Math.sin(on * 5.5)) : l ? 0.3 * Math.max(0, Math.sin(on * 3.2)) * smooth(on - 0.6) : 0;
    m.nod += (nod - m.nod) * ease;
    m.open += ((l?.ravi === 'open' && mine ? 1 : 0) - m.open) * ease;
    m.look = 2 * Math.sin(h * 0.8);
    const rig = this.rig;
    if (rig) {
      rig.root.visible = true;
      rig.root.position.set(this.pos.x, gy, this.pos.z);
      const to = this.outT >= 0 ? g.f.clone().addScaledVector(g.s, 0.15) : g.s.clone().addScaledVector(g.f, 0.28);
      rig.root.rotation.set(0, Math.atan2(to.x, to.z), 0);
      if (this.outT >= 0) this.poseRavi('cheer', 0);
      else this.poseRavi('talk', 0);
    }

    // ---- the picture
    const at = (p: THREE.Vector3, s: number, f: number, y: number): THREE.Vector3 => p.clone().setY(gy + y).addScaledVector(g.s, s).addScaledVector(g.f, f);
    const from = V(0, 0, 0);
    const look = V(0, 0, 0);
    let fov = 40;
    const drift = on * 0.025;
    const cut = this.outT >= 0 ? 'all' : l?.cut ?? 'two';
    if (cut === 'two') {
      from.copy(at(this.pos, 0.35 + drift, 2.9 - Math.min(h, 4) * 0.08, 1.5));
      look.copy(at(this.pos, 0.55, 0, 1.28));
    } else if (cut === 'sanjay') {
      // Past Ravi's shoulder
      from.copy(at(this.pos, -0.42 + drift, 0.62, 1.62));
      look.copy(at(sj, 0, 0.02, 1.44));
      fov = 43;
    } else if (cut === 'ravi') {
      from.copy(at(sj, 0.42 - drift, 0.62, 1.6));
      look.copy(at(this.pos, 0, 0.02, 1.47));
      fov = 40;
    } else {
      // The whole lot of them
      this.outT += dt;
      from.copy(at(this.pos, 0.5, 4.1 + this.outT * 0.14, 1.45 + this.outT * 0.1));
      look.copy(at(this.pos, 0.45, 0, 1.35));
      fov = 46;
      if (this.outT - dt <= 0.1 && this.outT > 0.1) this.big('RA-VI!');
      this.fadeEl.style.opacity = String(smooth((this.outT - 1.7) / 1.5));
      if (this.outT > 3.4) this.finishGame();
    }
    this.view = this.cine;
    this.cine.position.copy(from);
    this.cine.lookAt(look);
    if (this.cine.fov !== fov) {
      this.cine.fov = fov;
      this.cine.updateProjectionMatrix();
    }
  }

  /** Sanjay, in it: over to Ravi, and what he does with his hands. */
  private poseSanjay(f: Fan, dt: number): void {
    const g = this.stage!;
    const e = f.e;
    const t = this.time;
    const l = this.line >= 0 ? HOME[this.line] : undefined;
    const on = l ? l.secs - this.lineT : 0;
    const goal = this.pos.clone().addScaledVector(g.s, l?.sanjay === 'shoulder' ? 0.56 : g.gap);
    // (once he's there, where he stands goes with the cut)
    if (this.line > 0) f.pos.copy(goal);
    const d = goal.sub(f.pos).setY(0);
    const L = d.length();
    const walking = L > 0.04;
    if (walking) {
      f.pos.addScaledVector(d.normalize(), Math.min(L, 2.0 * dt));
      e.faceToward(f.pos.clone().add(d), dt, 8);
    } else if (this.outT >= 0) {
      // (the two of them, to all of us)
      e.yaw = Math.atan2(-g.f.x + g.s.x * 0.15, -g.f.z + g.s.z * 0.15);
      e.root.rotation.y = e.yaw;
    } else {
      // (square on to him with a hand on his shoulder, else a bit round to us)
      const at = this.pos.clone().addScaledVector(g.f, l?.sanjay === 'shoulder' ? 0 : 0.2);
      e.faceToward(at, dt, l && on < 0.1 ? 1000 : 7);
    }
    e.setWalk(walking ? 0.85 : 0);
    e.setRun(false);
    const act = this.outT >= 0 ? 'cheer' : l?.sanjay;
    const side = V(0, 1, 0);
    let pose: NonNullable<Enemy['pose']> = { handL: V(-0.24, 0.88, -0.06), handR: V(0.24, 0.88, -0.06), curl: 0.25 };
    if (act === 'cheer' || (!l && this.outT < 0)) {
      const up = 1.88 + 0.06 * Math.sin(t * 9);
      pose = { handL: V(-0.4, up, 0.06), handR: V(0.4, up, 0.06), curl: 1, lean: 0.05 };
    } else if (act === 'shoulder') {
      // A hand on Ravi's shoulder
      const pat = 0.02 * Math.max(0, Math.sin(on * 8)) * (on < 1.6 ? 1 : 0);
      const there = this.rig ? e.root.worldToLocal(this.rig.root.localToWorld(this.rig.at('upperarm_l')).add(V(0, 0.09 + pat, 0))) : V(0.13, 1.5, -0.6);
      pose = { handR: there, palmR: V(0, -1, 0), thumbR: V(-1, 0, -0.2), handL: V(-0.24, 0.9, -0.08), curl: 0.3, lean: -0.05 };
    } else if (act === 'shirt') {
      // Plucking at it
      const p = 0.015 * Math.sin(on * 9);
      pose = { handR: V(0.05, 1.12 + p, -0.2), palmR: V(-0.2, 0, 1), thumbR: side, handL: V(-0.32, 1.12, -0.24), palmL: V(0, 1, 0), thumbL: V(-1, 0, 0), curl: 0.35, head: new THREE.Euler(-0.32 * (1 - smooth((on - 1.2) / 0.5)), 0, 0) };
    } else if (act === 'away') {
      // Back over his shoulder with his thumb: the van
      pose = { handR: V(0.34, 1.42 + 0.02 * Math.sin(on * 8), -0.12), palmR: V(-1, 0, 0), thumbR: V(0.15, 0.35, 1), handL: V(-0.24, 0.88, -0.06), curl: 1 };
    } else if (act === 'open') {
      const b = 0.03 * Math.sin(on * 5);
      pose = { handR: V(0.27, 1.14 + b, -0.34), palmR: V(-0.3, 1, 0), thumbR: V(1, 0.2, 0), handL: V(-0.27, 1.14 + b, -0.34), palmL: V(0.3, 1, 0), thumbL: V(-1, 0.2, 0), curl: 0.2 };
    }
    e.pose = pose;
    e.fingerOut('R', act === 'away' ? 'Thumb' : null);
    e.setMood(act === 'cheer' ? 0.5 : 0, 1.05, 1, 0);
    e.setHeadLook(pose.head ? null : this.pos.clone().setY(ground(this.pos.x, this.pos.z) + EYE));
    e.root.position.set(f.pos.x, ground(f.pos.x, f.pos.z), f.pos.z);
    e.update(dt);
  }

  /** Home: the last level, and the credits over the end of it. */
  private finishGame(): void {
    if (this.handedOff) return;
    this.handedOff = true;
    this.ctx.bus.emit(Events.Level20Complete);
  }

  // ================================================================ the crowd

  /** A fan running somewhere (at the end): turned to it, legs going, stopped when there. */
  private runFan(f: Fan, dt: number, speed: number): void {
    if (!f.run) return;
    const d = Level20Scene._a.subVectors(f.run, f.pos).setY(0);
    const L = d.length();
    if (L > 0.08) {
      const step = Math.min(L, speed * dt);
      f.pos.addScaledVector(d.normalize(), step);
      // (round him, not through him)
      if (this.celebT >= 0) {
        const off = d.subVectors(f.pos, this.pos).setY(0);
        const near = off.length();
        if (near < 0.84) f.pos.addScaledVector(near > 0.01 ? off.divideScalar(near) : off.set(1, 0, 0), 0.84 - near);
      }
      f.e.faceToward(f.run, dt, 8);
      f.e.setWalk(1);
      f.e.setRun(speed > 3);
    } else {
      f.e.setWalk(0);
      f.e.setRun(false);
      if (this.celebT >= 0) f.e.faceToward(this.pos, dt, 6);
      if (f === this.sanjay && f.run.distanceTo(f.home) < 0.1) f.run = null;
    }
    f.e.root.position.set(f.pos.x, ground(f.pos.x, f.pos.z), f.pos.z);
  }

  private updateCrowd(dt: number): void {
    const t = (this.crowdT += dt * this.slow);
    // The chant: RA-VI, on the beat
    if (this.chantOn) {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        this.beatT += BEAT;
        this.beatN++;
        this.ctx.audio.chantRavi(this.chantLevel);
        this.ctx.audio.oilDrums(this.chantLevel * 0.55, BEAT);
        this.pulse = 1;
        if (this.phase === 'intro' && this.t < SHOT_B && this.beatN > 1) this.big('RA-VI!');
      }
    }
    this.pulse = Math.max(0, this.pulse - dt * 2.4);
    const mid = this.pos.clone().lerp(this.bp, 0.5);
    const celebrating = this.celebT >= 0;
    const lifting = celebrating && this.celebT > 4;
    // The two of them talking: the rest quieten down
    const calm = this.homeT >= 0 && this.outT < 0 ? smooth((this.homeT - 0.6) / 1.2) : 0;
    // What she did to him: the lot of them stopped dead, till he goes over
    const shock = this.phase === 'finish' && !celebrating && this.impactT >= 0 ? smooth(this.impactT / 0.5) * (1 - smooth((this.impactT - SHOT_TEETH - 0.5) / 0.7)) : 0;
    this.fans.forEach((f, i) => this.ring.man(i, f.e.root.position.x, f.e.root.position.y, f.e.root.position.z, f.e.root.rotation.y));
    const seen = !!this.rig?.root.visible;
    this.ring.man(this.fans.length, this.pos.x, ground(this.pos.x, this.pos.z), this.pos.z, this.yaw, !seen);
    for (const f of this.fans) {
      if (f === this.thrower && this.phase === 'finish' && this.fStep >= 2 && this.fStep < 4) {
        f.e.update(dt * this.slow);
        continue;
      }
      if (f === this.sanjay && this.homeT >= 0) {
        this.poseSanjay(f, dt);
        continue;
      }
      const ph = f.ph;
      const pump = Math.pow(Math.max(0, Math.sin((this.beatT / BEAT) * Math.PI * 2 + ph * 0.3)), 2);
      const k = this.pulse;
      let pose: NonNullable<Enemy['pose']>;
      const sway = Math.sin(t * 3.1 + ph) * 0.04;
      if (calm > 0.5 && f.mode !== 'sign' && f.mode !== 'flare') {
        // Clapping the two of them
        const w = 0.05 + 0.09 * Math.abs(Math.sin(t * (6.2 + (ph % 1)) + ph));
        pose = { handL: V(-w, 1.27, -0.3), handR: V(w, 1.27, -0.3), palmL: V(1, 0, 0), thumbL: V(0, 1, -0.4), palmR: V(-1, 0, 0), thumbR: V(0, 1, -0.4), curl: 0.1, lean: 0.02 };
      } else if (lifting && this.homeT < 0 && f.pos.distanceTo(this.pos) < 2.2) {
        // Hands up under him (and down with him)
        const sway = Math.sin(t * 3.1 + ph) * 0.04 - 0.75 * smooth((this.celebT - DOWN_FROM) / DOWN_IN);
        pose = { handL: V(-0.18, 2.0 + sway, -0.25), handR: V(0.18, 2.0 - sway, -0.25), palmL: V(0, 1, 0), thumbL: V(0, 0, -1), palmR: V(0, 1, 0), thumbR: V(0, 0, -1), curl: 0.2, lean: 0.05 };
      } else if (shock > 0.5 && f.mode !== 'sign' && f.mode !== 'flare') {
        // Hands to their heads, or their mouths; back a bit from it
        const w = Math.sin(ph * 5.1);
        pose =
          w > 0
            ? { handL: V(-0.19, 1.68, -0.07), handR: V(0.19, 1.68, -0.07), palmL: V(1, 0, 0), thumbL: V(0, 0, 1), palmR: V(-1, 0, 0), thumbR: V(0, 0, 1), curl: 0.25, lean: -0.12 }
            : { handL: V(-0.05, 1.5, -0.17), handR: V(0.06, 1.49, -0.18), curl: 0.3, lean: -0.08 };
      } else if (f.mode === 'sign' && f.prop) {
        // Both hands on the stick of it, up and down on the beat, waggled
        const y = 1.18 + pump * 0.16 + k * 0.06 + sway;
        pose = { handR: V(0.03, y + 0.3, -0.27), handL: V(-0.03, y, -0.25), curl: 1, lean: 0.06 };
        f.prop.position.set(0, y - 0.05, -0.29);
        f.prop.rotation.set(0.06, Math.sin(t * 2.1 + ph) * 0.16, Math.sin(t * 2.9 + ph) * 0.09);
      } else if (f.mode === 'flare' && f.prop) {
        const s = Math.sin(t * 1.7 + ph) * 0.09;
        pose = { handR: V(0.25 + s, 1.95 + sway, -0.1), handL: V(-0.3, 1.5 + pump * 0.4, -0.16), curl: 1, lean: 0.05 };
        f.prop.position.set(0.25 + s, 2.03 + sway, -0.12);
        f.prop.rotation.set(-0.2, 0, -s * 2.4 - 0.12);
      } else if (f.mode === 'drum' && !f.run) {
        // Left, right, on the head of it
        const b = 1 - this.beatT / BEAT;
        const hit = (at: number): number => Math.exp(-(((b - at) / 0.07) ** 2));
        const l = this.chantOn ? Math.max(hit(0.375), hit(0.75)) : 0;
        const r = this.chantOn ? Math.max(hit(0), hit(1), hit(0.5)) : 0;
        pose = { handL: V(-0.13, 1.24 - 0.33 * l, -0.4), handR: V(0.13, 1.24 - 0.33 * r, -0.4), curl: 0.85, lean: 0.24 + 0.05 * (l + r) };
      } else if (f.mode === 'pump' || (celebrating && f.mode === 'shove')) {
        pose = { handR: V(0.2, 1.55 + pump * 0.5 + k * 0.1, -0.12), handL: V(-0.22, 1.25, -0.28), curl: 1, lean: 0.15 + k * 0.05 };
      } else if (f.mode === 'both' || f.mode === 'jump') {
        pose = { handL: V(-0.3, 1.9 + sway + k * 0.1, -0.08), handR: V(0.3, 1.9 - sway + k * 0.1, -0.08), curl: 1, lean: 0.1 };
      } else {
        pose = { handL: V(-0.2, 1.32, -0.42 - k * 0.1), handR: V(0.2, 1.32, -0.42 - k * 0.1), curl: 0.6, lean: 0.25 + sway };
      }
      f.e.pose = pose;
      // In the mosh: jostling, bouncing; the jumpers up off the sand on the beat
      if (!f.run) {
        const jx = Math.sin(t * 2.3 + ph) * 0.15 + (f.mode === 'shove' ? Math.sin(t * 5.7 + ph * 2) * 0.17 : 0);
        const jz = Math.cos(t * 1.9 + ph * 1.3) * 0.15 + (f.mode === 'shove' ? Math.cos(t * 4.9 + ph) * 0.12 : 0);
        f.pos.set(f.home.x + jx, 0, f.home.z + jz);
        const hop = f.mode === 'drum' ? 0 : shock > 0.5 ? 0 : f.mode === 'jump' || celebrating ? Math.max(0, Math.sin((this.beatT / BEAT) * Math.PI * 2 + ph)) * 0.3 * (1 - calm) : Math.abs(Math.sin(t * 6.4 + ph)) * 0.06;
        f.e.root.position.set(f.pos.x, ground(f.pos.x, f.pos.z) + hop, f.pos.z);
        const look = celebrating ? this.pos : mid;
        f.e.yaw = Math.atan2(-(look.x - f.pos.x), -(look.z - f.pos.z)) + Math.sin(t * 0.7 + ph) * 0.15;
        f.e.root.rotation.y = f.e.yaw;
        f.e.setWalk(0);
      }
      // Yelling, mouths open on the beat
      f.hv?.setScream(Math.max(shock * 0.8, (0.25 + k * 0.6 * (this.chantOn ? 1 : 0.3)) * (1 - 0.85 * calm)));
      if (this.homeT >= 0) f.e.setMood(0, 1, 0.9, 0);
      f.e.setHeadLook(celebrating ? this.cam.position : mid.clone().setY(1.5));
      f.e.update(dt * this.slow);
    }
  }

  // ================================================================ frame

  /** Skippable: the walk down to the ring; and, once the bat’s in his hands, the rest. */
  get cutscene(): boolean {
    return (this.phase === 'intro' && this.t > 1) || (this.phase === 'finish' && (this.fStep >= 5 || this.celebT >= 0 || this.homeT >= 0));
  }

  /** The walk down: straight to the bell. The end of it: straight home. */
  skipCutscene(): boolean {
    if (this.phase === 'intro') this.startFight(true);
    else this.finishGame();
    return true;
  }

  update(dt: number): void {
    dt = Math.min(dt, 1 / 20);
    this.time += dt;
    this.t += dt;
    this.shoveCd = Math.max(0, this.shoveCd - dt);
    const { input } = this.ctx;
    if (this.bigT > 0) {
      this.bigT += dt;
      const k = this.bigT;
      const s = k < 0.12 ? 1.35 - k * 2.9 : 1;
      this.bigEl.style.opacity = String(k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.35));
      this.bigEl.style.transform = `translate(-50%,-50%) scale(${s.toFixed(3)})`;
      if (k > 1.1) this.bigT = 0;
    }
    if (this.subT > 0) {
      this.subT -= dt;
      if (this.subT <= 0) this.subEl.style.opacity = '0';
    }
    switch (this.phase) {
      case 'intro':
        this.updateIntro(dt);
        this.boss.root.position.set(this.bp.x, ground(this.bp.x, this.bp.z), this.bp.z);
        this.boss.root.rotation.y = this.boss.yaw = this.bYaw;
        break;
      case 'fight':
        this.updateFight(dt);
        break;
      case 'sand':
        this.updateSand(dt);
        break;
      case 'finish':
        if (this.homeT >= 0) this.updateHome(dt);
        else if (this.celebT >= 0) this.updateCelebration(dt);
        else this.updateFinish(dt);
        break;
      case 'dead':
        this.updateDead(dt);
        break;
    }
    if (this.phase !== 'fight') this.stamEl.style.opacity = '0';
    this.updateCrowd(dt);
    const bdt = dt * this.slow;
    this.boss.update(bdt);
    // (his face as the scene wants it this frame, over what his own mood says)
    if (this.eyesOv !== null) this.bossHV?.setEyes(this.eyesOv);
    if (this.screamOv !== null) this.bossHV?.setScream(this.screamOv);
    this.eyesOv = this.screamOv = null;
    this.updateBossRag(bdt);
    // His face, the more he's taken the worse it gets
    const beat = this.phase === 'intro' ? 0 : Math.max(this.beatFloor, 1 - this.bHp / BOSS_HP);
    this.beatK += (beat - this.beatK) * Math.min(1, dt * 3);
    this.updateDrops(dt);
    this.updateMess(dt);
    this.beaten?.update(this.beatK, this.stainK, this.jawBlood);
    this.arms.setKnuckles(this.knuckK);
    this.updateGrains(dt);
    this.updateHurtView(dt);
    this.arms.update(dt);
    this.particles.update(dt * this.slow);
    this.flareTips.forEach((f) => f.tip.getWorldPosition(f.at));
    this.ring.update(dt * this.slow, this.flareTips.map((f) => f.at), this.celebT >= 0 ? 1.5 : 1);
    this.beach.update(dt, this.time, this.view);
    input.endFrame();
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (!this.warmed) {
      // Everything the end will need, compiled now and not mid-swing
      this.warmed = true;
      const wb = lucilleBat();
      wb.position.copy(C).add(V(0, 1, 0));
      this.scene.add(wb);
      const bed = this.bed;
      if (bed) bed.mesh.visible = true;
      this.mouth?.show(true);
      this.lens.mesh.visible = true;
      renderer.compile(this.scene, this.view);
      // (and the close-up's own passes)
      this.focus.focus([this.bossHV!.model, this.mess]);
      this.focus.render(renderer, this.scene, this.view, 0.02);
      this.focus.focus(null);
      this.scene.remove(wb);
      if (bed) bed.mesh.visible = bed.on;
      this.mouth?.show(false);
      this.lens.mesh.visible = false;
      this.soft.warm(renderer);
    }
    this.lod.before(this.view);
    if (this.focus.on) {
      // (the shot's drawn twice over: not the half of the ring behind it as well)
      const at = this.view.position;
      const way = this.view.getWorldDirection(Level20Scene._a);
      const out = this.fans.filter((f) => f.e.root.visible && (f.pos.x - at.x) * way.x + (f.pos.z - at.z) * way.z < 1);
      for (const f of out) f.e.root.visible = false;
      this.focus.render(renderer, this.scene, this.view, 0.02);
      for (const f of out) f.e.root.visible = true;
    } else renderer.render(this.scene, this.view);
    this.lod.after();
    this.soft.render(renderer);
  }
}

/** Soaked: his clothes darker and shinier (his own copies of the materials). */
function wetten(rig: RaviRig, armsOnly: boolean): void {
  for (const m of rig.meshes) {
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!/Shirt|Trousers|Tie/.test(mat.name)) continue;
    if (armsOnly && !/Shirt/.test(mat.name)) continue;
    // (the sleeves already made the shirt its own copy)
    const own = mat.name === 'G_Shirt' ? mat : mat.clone();
    own.color.multiplyScalar(0.82);
    own.roughness = Math.min(own.roughness, 0.55);
    m.material = own;
  }
}
