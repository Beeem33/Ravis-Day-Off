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
import { ParticleManager } from '../fx/ParticleManager';
import { FPSHUD } from '../ui/FPSHUD';
import { buildBeach, sandY, type Beach } from '../environment/Level19Beach';
import { lucilleBat, rollableSleeves, headCave, bloodPool, type Sleeves, type HeadCave, type BloodPool } from '../environment/Level20Props';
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
 *     down the side of it. Two seconds looking at her; then up over his head,
 *     and down. Slow motion from the moment she lands: the skull gives, a U
 *     down the top of his head, blood from his eyes, his nose, his ears, his
 *     mouth. He goes over into the sand and it soaks red round him.
 *  4. They come in round Ravi cheering, pick him up and throw him in the air
 *     — RA-VI! RA-VI! — black, and the credits.
 *
 * Frame: the beach's (the sea toward +Z); the ring's middle is C, Ravi starts
 * on its +X side looking −X at the boss.
 */

type Phase = 'intro' | 'fight' | 'sand' | 'finish' | 'dead' | 'credits';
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
/** The bat on his head: the crown above the head frame's middle; her barrel's radius; how far it goes in. */
const HEAD_TOP = 0.13;
const BARREL_R = 0.034;
const PRESS = 0.1;
/** How far back from the top of his head Ravi stands to swing (horizontally). */
const REACH = 1.0;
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

interface Fan {
  e: Enemy;
  hv: HitmanVisual | null;
  home: THREE.Vector3;
  ph: number;
  mode: 'pump' | 'both' | 'shove' | 'jump';
  named: boolean;
  /** Where he's running to at the end (null: in his place in the ring). */
  run: THREE.Vector3 | null;
  pos: THREE.Vector3;
}

const hv = (e: Enemy): HitmanVisual | null => (e as unknown as { hitman: HitmanVisual | null }).hitman;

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
  private creditsEl!: HTMLElement;
  private rollEl!: HTMLElement;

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
  private cave: HeadCave | null = null;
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
  private filterNow = '';
  /** The boss's face, how far gone (0..1). */
  private beatK = 0;
  private tauntDone = false;
  /** Slipping one: which way he leans (+ his right), and not again till this runs out. */
  private dodgeSide = 1;
  private dodgeCd = 0;

  // ---- the crowd
  private fans: Fan[] = [];
  private sanjay!: Fan;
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
  private caveK = 0;
  private streams: { m: THREE.Mesh; len: number; at: number }[] = [];
  private gore = new THREE.Group();
  /** The broken skull and what's under it, in the trough she left. */
  private crush = new THREE.Group();
  private pool: BloodPool | null = null;
  /** His cap, knocked off his head by her. */
  private cap: { o: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; down: boolean } | null = null;
  private tossBase = 0;
  private creditsT = 0;

  private static _a = new THREE.Vector3();
  private static _b = new THREE.Vector3();

  constructor(private ctx: GameContext, private checkpoint = 0) {}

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
    this.scene.add(this.cam, this.cine);
    this.particles = new ParticleManager(this.scene, { lit: true });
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
    this.roar = audio.crowdRoar();
    this.roar.set(0.45);
    if (this.checkpoint >= 1) this.startFight(true);
    else this.letterbox.classList.add('open');
  }

  exit(): void {
    this.eyeBlood?.dispose();
    for (const u of this.unsubs) u();
    document.removeEventListener('keydown', this.keyHandler);
    document.removeEventListener('click', this.clickHandler);
    RaviVisual.dressArms = this.prevDress;
    this.hud.destroy();
    this.ui.remove();
    this.roar?.stop();
    this.ctx.audio.stopBossMusic();
    this.ctx.audio.hushSfx(false, 0.2);
    this.ctx.engine.timeScale = 1;
    this.ctx.engine.renderer.domElement.style.filter = '';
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
      for (const m of rig.meshes) m.frustumCulled = false;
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
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mm, i) => {
          const s = mm as THREE.MeshStandardMaterial;
          if (!/Suit|Shirt|Tie/.test(s.name)) return;
          const c = s.clone();
          c.color.multiplyScalar(0.72);
          c.roughness = Math.min(c.roughness, 0.5);
          if (Array.isArray(m.material)) m.material[i] = c;
          else m.material = c;
        });
      });
      this.cave = headCave(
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
  }

  private buildGore(): void {
    // Blood from his eyes, nose, ears and mouth: lines run down from each, on his head
    const mat = new THREE.MeshStandardMaterial({ color: 0x5c0303, roughness: 0.25, metalness: 0.1, emissive: 0x1a0000 });
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, -0.5, 0);
    const at: [number, number, number, number][] = [
      // x (his left −), y (up), z (forward), width
      [-0.034, 0.02, 0.098, 0.011],
      [0.034, 0.02, 0.098, 0.011],
      [-0.012, -0.03, 0.112, 0.008],
      [0.012, -0.03, 0.112, 0.008],
      [-0.022, -0.07, 0.1, 0.01],
      [0.02, -0.07, 0.1, 0.009],
      [-0.08, 0.0, 0.005, 0.012],
      [0.08, 0.0, 0.005, 0.012]
    ];
    for (const [x, y, z, w] of at) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.scale.set(w, 0.001, 0.006);
      m.visible = false;
      this.gore.add(m);
      this.streams.push({ m, len: 0.09 + Math.random() * 0.08, at: 0.05 + Math.random() * 0.4 });
    }
    // And where she went in: bits of his skull broken up along the edges of the trough, what
    // was under it pushed up into it and squeezed out of the ends (his head's frame: y up out
    // of the top, z out of his face; the trough's floor is about level with the middle)
    const boneM = new THREE.MeshStandardMaterial({ color: 0xe8ddc5, roughness: 0.45 });
    const brainM = new THREE.MeshStandardMaterial({ color: 0xc88884, roughness: 0.3 });
    const clotM = new THREE.MeshStandardMaterial({ color: 0x480202, roughness: 0.18, metalness: 0.1 });
    const shardG = new THREE.TetrahedronGeometry(1);
    const lumpG = new THREE.IcosahedronGeometry(1, 1);
    let seed = 11;
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // (the top of his head, before: a dome about 0.13 over the middle)
    const crown = (x: number, z: number): number => Math.sqrt(Math.max(0, 0.017 - x * x - z * z));
    for (let i = 0; i < 18; i++) {
      const sx = i % 2 ? 1 : -1;
      const m = new THREE.Mesh(shardG, boneM);
      const x = sx * (0.058 + rnd() * 0.024);
      const z = (rnd() - 0.5) * 0.15;
      m.position.set(x, crown(x, z) - 0.028 - rnd() * 0.012, z);
      m.rotation.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3);
      const k = 0.004 + rnd() * 0.006;
      m.scale.set(k * (0.7 + rnd()), k * 0.35, k * (0.9 + rnd() * 0.7));
      m.userData.s = m.scale.clone();
      this.crush.add(m);
    }
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(lumpG, i % 4 === 0 ? clotM : brainM);
      const z = (rnd() - 0.5) * 0.13;
      m.position.set((rnd() - 0.5) * 0.06, crown(0, z) - 0.115 + rnd() * 0.02, z);
      m.rotation.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3);
      const k = 0.006 + rnd() * 0.007;
      m.scale.set(k * (1 + rnd() * 0.8), k * 0.55, k * (1 + rnd() * 0.8));
      m.userData.s = m.scale.clone();
      this.crush.add(m);
    }
    this.crush.visible = false;
    this.gore.add(this.crush);
    this.gore.visible = false;
    this.gore.matrixAutoUpdate = false;
    this.scene.add(this.gore);
    this.pool = bloodPool(2.8);
    this.scene.add(this.pool.mesh);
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
        .l20-credits { position:absolute; inset:0; background:#000; overflow:hidden; display:none; color:#e8e4dc; text-align:center; font-family: 'Courier New', monospace; }
        .l20-roll { position:absolute; left:0; right:0; top:0; }
        .l20-roll h1 { font-family: Impact, 'Arial Black', sans-serif; font-size:72px; letter-spacing:8px; margin:0 0 10px; color:#fff; }
        .l20-roll h2 { font-size:15px; letter-spacing:6px; color:#9a948a; margin:70px 0 14px; font-weight:normal; }
        .l20-roll p { font-size:24px; letter-spacing:3px; margin:6px 0; font-weight:bold; }
        .l20-roll p i { font-weight:normal; color:#9a948a; font-style:normal; font-size:16px; }
        .l20-roll .end { margin-top:160px; font-family: Impact, 'Arial Black', sans-serif; font-size:44px; letter-spacing:6px; color:#fff; }
        .l20-skip { position:absolute; right:24px; bottom:20px; font-size:12px; letter-spacing:3px; color:#6d685f; }
      </style>
      <div class="l20-lb"></div>
      <div class="l20-dizzy"></div>
      <div class="l20-big"></div>
      <div class="l20-prompt"><b>F</b>SAND IN HIS EYES</div>
      <div class="l20-stam"><span>STAMINA</span><div><i></i></div></div>
      <div class="l20-sub"></div>
      <div class="l20-fade"></div>
      <div class="l20-credits"><div class="l20-roll">
        <h1>RAVI'S DAY OFF</h1>
        <h2>A GAME BY</h2><p>INCOMPATIBLE STUDIO</p>
        <h2>MUSIC</h2><p>FUZZEKE</p><p>ALEXANDER ZHELANOV</p>
        <h2>STARRING</h2>
        <p>RAVI <i>as himself, on his day off</i></p>
        <p>THE BOSS <i>as the boss (formerly)</i></p>
        <h2>AND THE NIGHT SHIFT</h2>
        <p>SANJAY</p><p>DEV</p><p>MARCUS</p><p>OWEN</p><p>NIKHIL</p><p>TOMMY</p><p>RAJ</p>
        <h2>SPECIAL GUEST</h2>
        <p>LUCILLE <i>as herself</i></p>
        <h2>THE VAN</h2>
        <p>IT FLOATS NOW <i>do not ask about the van</i></p>
        <h2>&nbsp;</h2>
        <p><i>No coworkers were harmed in the making of this game.</i></p>
        <p><i>The boss was.</i></p>
        <div class="end">THANKS FOR PLAYING</div>
      </div><div class="l20-skip">SPACE — SKIP</div></div>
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
    this.creditsEl = q('.l20-credits');
    this.rollEl = q('.l20-roll');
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
  private poseRavi(kind: 'idle' | 'roll' | 'guard' | 'bat' | 'cheer', k: number, side: 'l' | 'r' = 'l'): void {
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
      lean = [-4, -3, -2 + breath, -2, -6, -10];
      legs.l.ankle.set(0.13, 0.12, 0.12);
      legs.r.ankle.set(-0.13, 0.1, 0.06);
      arms = {
        l: { wrist: V(0.4, 1.86 + w, 0.08), along: V(0.18, 1, 0.05).normalize(), palm: V(0, 0, 1), elbow: V(1, 0, -0.3).normalize(), shape: fist },
        r: { wrist: V(-0.4, 1.86 - w, 0.08), along: V(-0.18, 1, 0.05).normalize(), palm: V(0, 0, 1), elbow: V(-1, 0, -0.3).normalize(), shape: fist }
      };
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
      const cut = THREE.MathUtils.lerp(1.0, 0.16, k);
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
    rig.seat({ hips, lean, legs, arms });
  }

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

  /** The boss, cracking his knuckles and his neck at him (c: seconds into the shot). */
  private bossCrack(c: number): void {
    const b = this.boss;
    const { audio } = this.ctx;
    const h = this.bossHV;
    const at = (x: number, y: number, z: number): THREE.Vector3 => V(x, y, z);
    if (c < 1.25) {
      // Fingers laced, palms out, pushed away from him till they pop
      const k = smooth(c / 0.5);
      const push = smooth((c - 0.55) / 0.45) * 1.3;
      b.pose = {
        handL: at(-0.18 + k * 0.15, 1.15 + k * 0.19, -0.18 - k * 0.08 - push * 0.24),
        handR: at(0.18 - k * 0.15, 1.15 + k * 0.19, -0.18 - k * 0.08 - push * 0.24),
        palmL: V(0, 0, -1),
        thumbL: V(0, 1, 0),
        palmR: V(0, 0, -1),
        thumbR: V(0, 1, 0),
        curl: 0.45,
        lean: 0.05,
        stance: 0.4
      };
      if (c > 0.98 && !this.crackDone[0]) {
        this.crackDone[0] = true;
        audio.knuckleCrack(6);
      }
    } else if (c < 2.5) {
      // A fist ground into the other palm: pop, pop
      const k = smooth((c - 1.25) / 0.35);
      const grind = Math.sin((c - 1.6) * 14) * 0.012 * (c > 1.6 ? 1 : 0);
      b.pose = {
        handL: at(0.04, 1.4, -0.38),
        handR: at(0.03 + grind, 1.41, -0.36 + grind),
        palmL: V(1, 0, 0),
        thumbL: V(0, 1, 0),
        palmR: V(-1, 0, 0).lerp(V(0, 0, 1), 0.3).normalize(),
        thumbR: V(0, 1, 0),
        curl: 0.55 + k * 0.2,
        lean: 0.08,
        stance: 0.4
      };
      if (c > 1.75 && !this.crackDone[1]) {
        this.crackDone[1] = true;
        audio.knuckleCrack(4);
      }
      if (c > 2.15 && !this.crackDone[2]) {
        this.crackDone[2] = true;
        audio.knuckleCrack(3);
      }
    } else {
      // The neck, one way and the other; then the stare
      const tiltL = smooth((c - 2.6) / 0.3) * (1 - smooth((c - 3.0) / 0.25));
      const tiltR = smooth((c - 3.2) / 0.3) * (1 - smooth((c - 3.6) / 0.25));
      b.pose = {
        handL: at(-0.3, 1.0, -0.12),
        handR: at(0.3, 1.0, -0.12),
        curl: 0.9,
        lean: 0.12 * smooth((c - 3.7) / 0.5),
        stance: 0.5,
        head: new THREE.Euler(-0.05, 0, (tiltL - tiltR) * 0.5)
      };
      if (c > 2.85 && !this.crackDone[3]) {
        this.crackDone[3] = true;
        audio.neckCrack();
      }
      if (c > 3.45 && !this.crackDone[4]) {
        this.crackDone[4] = true;
        audio.neckCrack();
      }
      h?.setMouth(c > 3.8 ? 0.35 : 0, 0.3);
    }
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
      b.pose = { ...this.guardPose(0.5), crouch: 0.22, lean: 0.18 };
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
    const cap = clamp01(this.beatK * 1.2 - 0.25);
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
      if (this.stainK < cap) this.stainK = Math.min(cap, this.stainK + dt * 0.012);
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
          this.stainK = Math.min(Math.max(cap, this.stainK), this.stainK + 0.025);
        } else if (d.onEye) {
          if (d.life <= 0) {
            this.eyeBlood?.hit(d.onEye.x, d.onEye.y, d.onEye.size);
            d.onEye = undefined;
          }
        } else if (d.p.y < ground(d.p.x, d.p.z)) d.life = 0;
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
    const f = blur > 0.05 ? `blur(${blur.toFixed(1)}px) saturate(${(1 - 0.45 * hurt).toFixed(2)})` : '';
    if (f !== this.filterNow) {
      this.filterNow = f;
      this.ctx.engine.renderer.domElement.style.filter = f;
    }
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

  private guardPose(k: number): NonNullable<Enemy['pose']> {
    const t = this.time;
    const bob = Math.sin(t * 4.4) * 0.015;
    return {
      handL: V(-0.15, 1.5 + bob, -0.3),
      handR: V(0.16, 1.46 + bob, -0.24),
      palmL: V(1, 0, 0),
      thumbL: V(0, 1, 0),
      palmR: V(-1, 0, 0),
      thumbR: V(0, 1, 0),
      curl: 1,
      stance: 0.8,
      crouch: 0.12 + k * 0.05,
      lean: 0.1,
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
        this.blowPose(pose, 1, k);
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
        pose.palmL!.lerp(V(0, 0, 1), k).normalize();
        pose.palmR!.lerp(V(0, 0, 1), k).normalize();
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
        pose.twist = -sx * 0.3 * k;
        pose.crouch = (pose.crouch ?? 0) + 0.12 * k;
        pose.lean = 0.1 + 0.1 * k;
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
        pose.lean = 0.1 - 0.35 * (1 - smooth(this.bT / 0.45));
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
    if (a === 'jab') {
      p.handL!.lerp(V(-0.12, 1.47, -0.16), w * (1 - s)).lerp(V(-0.05, 1.54, -0.82), s);
      p.palmL!.lerp(V(0, -1, 0), s).normalize();
      p.thumbL!.lerp(V(1, 0, 0), s).normalize();
      p.twist = 0.12 * w * (1 - s) - 0.3 * s;
      p.lean = 0.1 + 0.18 * s;
    } else if (a === 'cross') {
      p.handR!.lerp(V(0.22, 1.43, -0.08), w * (1 - s)).lerp(V(0.03, 1.52, -0.86), s);
      p.palmR!.lerp(V(0, -1, 0), s).normalize();
      p.thumbR!.lerp(V(-1, 0, 0), s).normalize();
      p.twist = -0.25 * w * (1 - s) + 0.5 * s;
      p.lean = 0.05 + 0.3 * s;
    } else {
      const hookOut = V(0.46, 1.52, -0.24);
      p.handR!.lerp(hookOut, w * (1 - s)).lerp(V(-0.06, 1.54, -0.62), s);
      p.palmR!.lerp(V(0, -1, 0), s).normalize();
      p.thumbR!.lerp(V(-1, 0, 0), s).normalize();
      p.elbow = V(1, 0.4, 0);
      p.twist = -0.4 * w * (1 - s) + 0.7 * s;
      p.lean = 0.12 + 0.2 * s;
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
    this.filterNow = '';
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
    P.palmL = V(1, 0, 0).lerp(V(0.2, -1, 0), a).normalize();
    P.palmR = V(-1, 0, 0).lerp(V(-0.2, -1, 0), a).lerp(seen.clone().addScaledVector(up, 0.12).applyQuaternion(rootQ), f).normalize();
    P.thumbL = V(0, 1, 0).lerp(V(0.3, 0, -1), a).normalize();
    P.thumbR = V(0, 1, 0).lerp(V(-0.3, 0, -1), a).lerp(right.clone().negate().applyQuaternion(rootQ), f).normalize();
    P.curl = 1 - 0.5 * a * (1 - f);
    P.stance = 0.8 + 0.2 * a;
    P.crouch = 0.12 + 0.68 * a;
    P.lean = 0.1 + (FACE.lean - 0.1) * a + 0.02 * breath * a;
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
      this.screamTo(0.13 + 0.07 * breath + 0.1 * f);
      this.eyesTo(0.8);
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

  private onKey(e: KeyboardEvent): void {
    if (this.phase === 'dead') {
      if (e.code === 'Escape') this.ctx.bus.emit(Events.ReturnToMenu);
      else if ((e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyR') && performance.now() - this.deadAt > 1500 && !this.handedOff) {
        this.handedOff = true;
        this.ctx.bus.emit(Events.RestartLevel20, { checkpoint: 1 });
      }
      return;
    }
    if (this.phase === 'intro' && (e.code === 'Space' || e.code === 'Enter') && this.t > 1) {
      e.preventDefault();
      this.startFight(true);
      return;
    }
    if (this.phase === 'credits' && (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape')) {
      e.preventDefault();
      this.finishGame();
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
        const pose = this.guardPose(0);
        pose.lean = -0.3;
        pose.handL = V(-0.25, 1.1, -0.15);
        pose.handR = V(0.25, 1.05, -0.12);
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
      this.fStep = 7;
      this.arms.batTo_('raise', 0.75);
      audio.crowdOoh(0.4);
      this.roar?.set(0.2);
    }
    if (this.fStep === 7) wantPitch = toBoss.pitch + 0.25;
    if (this.fStep === 7 && f > this.fLook + 4.6) {
      // Down: over the top and onto his head, faster all the way
      this.fStep = 8;
      this.arms.batToKey(this.strikeKey(0, 0), 0.16, true);
      audio.batWhoosh();
    }
    if (this.fStep === 8) {
      wantPitch = toBoss.pitch - 0.08;
      rate = 6;
      this.arms.retarget(this.strikeKey(0, 0));
      if (this.arms.batDone >= 1) {
        this.fStep = 9;
        this.impact();
      }
    }
    if (this.impactT < 0) {
      this.yaw += wrapAngle(wantYaw - this.yaw) * Math.min(1, dt * rate);
      this.pitch += (wantPitch - this.pitch) * Math.min(1, dt * rate);
      this.vel.set(0, 0, 0);
      this.placeCamera(dt);
      this.view = this.cam;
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

  /**
   * Lucille where she lands on him, in Ravi's eyes' frame: his hands down at his chest
   * and a little right, she lies from them up onto the top of his head, the way Ravi's
   * facing, her barrel on his crown, the lettered side up. `press` how far she's gone
   * down into it; `lift` how far she's come back up off him (0..1).
   */
  private strikeKey(press: number, lift: number): BatKey {
    const fr = this.headFrame();
    this.cam.updateMatrixWorld(true);
    const eye = this.cam.getWorldPosition(new THREE.Vector3());
    const top = fr.c.clone().addScaledVector(fr.up, HEAD_TOP);
    const fwH = top.clone().sub(eye).setY(0).normalize();
    const rt = V(-fwH.z, 0, fwH.x);
    const knob = eye.clone().addScaledVector(fwH, 0.3 - lift * 0.08).addScaledVector(rt, 0.13).add(V(0, -0.62 + lift * 0.2, 0));
    const centre = top.addScaledVector(fr.up, BARREL_R - press);
    const axis = centre.sub(knob).normalize();
    // Back up off him: tipped up, her end over his head
    if (lift > 0) axis.lerp(fwH.clone().multiplyScalar(0.45).add(V(0, 0.9, 0)), lift * 0.75).normalize();
    const face = V(0, 1, 0).addScaledVector(fwH, -0.4);
    const qi = this.cam.getWorldQuaternion(new THREE.Quaternion()).invert();
    return { p: this.cam.worldToLocal(knob), axis: axis.applyQuaternion(qi), face: face.applyQuaternion(qi) };
  }

  /** Lucille lands. */
  private impact(): void {
    const { audio } = this.ctx;
    this.impactT = 0;
    this.sT = 0;
    this.slow = 0.07;
    this.baseFov = this.cam.fov;
    this.jolt = 1;
    audio.skullCrush(true);
    audio.hushSfx(true, 0.15);
    this.roar?.set(0);
    // The blood, out of the top of him and up past the bat (hung in the air by the slow motion)
    const fr = this.headFrame();
    const top = fr.c.clone().addScaledVector(fr.up, HEAD_TOP);
    const gy = ground(top.x, top.z);
    const R = new THREE.Vector3().crossVectors(fr.fw, fr.up).normalize();
    for (let i = 0; i < 9; i++) {
      const sx = i % 2 ? 1 : -1;
      // (up and out to the sides, and away from Ravi more than at him)
      const d = fr.up.clone().multiplyScalar(0.7).addScaledVector(R, sx * (0.5 + Math.random() * 0.6)).addScaledVector(fr.fw, -0.35).add(V(Math.random() - 0.5, Math.random() * 0.3, Math.random() - 0.5).multiplyScalar(0.35));
      this.particles.bloodSpray(top.clone().addScaledVector(R, sx * 0.05), d.normalize(), true, gy);
    }
    this.gore.visible = true;
    // His cap off the back of his head
    const cap = this.bossHV?.model.getObjectByName('HitmanCap');
    if (cap) {
      this.scene.attach(cap);
      this.cap = { o: cap, v: fr.fw.clone().multiplyScalar(-1.4).addScaledVector(fr.up, 2.6), spin: V(6, 2, 9), down: false };
    }
  }

  private baseFov = 70;
  /** The hit, through the bat into his arms and his eyes. */
  private jolt = 0;
  /** His last little bit of physics, once he goes. */
  private phys: CANNON.World | null = null;
  private ragT = -1;
  private thudDone = false;
  private poolDone = false;
  /** Which way his face looks, in his head bone's frame (for once his head's no longer on the rig's terms). */
  private faceInHead: THREE.Vector3 | null = null;

  private updateImpact(dt: number): void {
    const { audio } = this.ctx;
    this.impactT += dt;
    const it = this.impactT;
    // Slow motion: three long seconds of it, then back up to speed
    this.slow = it < 3.4 ? 0.07 : Math.min(1, 0.07 + (it - 3.4) * 0.9);
    if (it > 3.4 && it - dt <= 3.4) audio.hushSfx(false, 1.2);
    const sdt = dt * this.slow;
    this.sT += sdt;
    this.caveK = smooth(this.sT / 0.12);
    const b = this.boss;
    const h = this.bossHV;
    if (!this.phys) {
      this.eyesTo(1.25);
      this.screamTo(0.55);
      // Still on his knees, his head driven down under it
      const pose = this.dazedPose();
      pose.head!.x += 0.12 * this.caveK;
      pose.lean! += 0.04 * this.caveK;
      b.pose = pose;
      // Lucille down into him as it gives; then, still slow, up off him to show what she's done
      const lift = smooth((this.sT - 0.15) / 0.09);
      this.arms.setBat(this.strikeKey(PRESS * this.caveK * (1 - lift), lift));
    }
    // Back up to speed: he goes
    if (it > 3.5 && !this.phys) {
      this.ragdollBoss();
      this.arms.batTo_('ready', 0.8);
    }
    if (this.phys) {
      this.ragT += sdt;
      this.phys.step(1 / 120, sdt, 12);
      const torso = b.ragdollPart('torso');
      const head = b.ragdollPart('head');
      if (torso && !this.thudDone && torso.position.y < ground(torso.position.x, torso.position.z) + 0.3) {
        this.thudDone = true;
        audio.bodyThud(3);
        this.particles.dust(V(torso.position.x, ground(torso.position.x, torso.position.z) + 0.05, torso.position.z), 0.7, 1);
      }
      if (head && !this.poolDone && (this.ragT > 1.1 || (this.thudDone && head.velocity.length() < 0.4))) {
        this.poolDone = true;
        this.pool!.at(head.position.x, head.position.z, ground);
      }
      if (this.poolDone) this.pool!.grow(smooth(this.ragT / 6));
      this.eyesTo(0.9);
      this.screamTo(0.35);
    }
    // Ravi's eyes: on the top of his head; then down after him as he goes
    const fr = this.headFrame();
    const eye = V(this.pos.x, ground(this.pos.x, this.pos.z) + EYE, this.pos.z);
    let look = fr.c.clone();
    if (this.phys) {
      const torso = b.ragdollPart('torso');
      if (torso) look = look.lerp(V(torso.position.x, torso.position.y, torso.position.z), 0.35);
    }
    const yp = yawPitchTo(eye, look);
    const rate = this.phys ? 2.2 : 6;
    this.yaw += wrapAngle(yp.yaw - this.yaw) * Math.min(1, dt * rate);
    this.pitch += (yp.pitch - 0.04 - this.pitch) * Math.min(1, dt * rate);
    // The jolt of it up his arms
    this.jolt = Math.max(0, this.jolt - dt * 1.6);
    const j = this.jolt * this.jolt;
    this.knock.set(Math.sin(it * 61) * 0.012 * j, -0.03 * j + Math.sin(it * 47) * 0.01 * j, 0);
    this.knockV.set(0, 0, 0);
    this.vel.set(0, 0, 0);
    this.placeCamera(0);
    this.view = this.cam;
    // As she comes up off him he leans in over what he's done; straightens up as he goes
    const lean = smooth((this.sT - 0.13) / 0.1) * (1 - smooth((it - 3.5) / 0.9));
    const fwH = fr.c.clone().sub(eye).setY(0).normalize();
    this.cam.position.addScaledVector(fwH, 0.3 * lean).add(V(0, -0.16 * lean, 0));
    // In close for the slow part, back out after
    const fov = this.baseFov * ((it < 3.4 ? 1 - 0.12 * smooth(it / 1.2) : 0.88 + 0.12 * smooth((it - 3.4) / 1.2)) - 0.14 * lean);
    if (Math.abs(this.cam.fov - fov) > 0.01) {
      this.cam.fov = fov;
      this.cam.updateProjectionMatrix();
    }
    if (this.cap && !this.cap.down) {
      const c = this.cap;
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
    if (this.ragT > 5.4) this.startCelebration();
    this.updateGore(sdt);
  }

  /** Lights out: he's a ragdoll, from the knees he was on, into the sand. */
  private ragdollBoss(): void {
    const b = this.boss;
    const w = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
    w.allowSleep = true;
    // The sand where he is, every rise and dip of it
    w.addBody(groundBody(ground, this.bp.x, this.bp.z));
    this.phys = w;
    this.ragT = 0;
    // (his face, in his head's own frame, to keep the gore and the dent the right way round)
    const fr = this.headFrame();
    const qh = this.headQuat();
    if (qh) this.faceInHead = fr.fw.clone().applyQuaternion(qh.invert());
    b.ragdollFromPose = true;
    // Back off his knees, away from Ravi, the way she drove him
    const away = this.bp.clone().sub(this.pos).setY(0).normalize();
    const side = V(-away.z, 0, away.x).multiplyScalar(0.35);
    b.die(fr.c.clone(), away.clone().multiplyScalar(0.5).add(side).add(V(0, -0.6, 0)).normalize(), w, 'head', 0.16, { wound: false, keepWeapon: true, liveFace: true });
    // And all of him with it: back off his heels and over, a little to one side
    const torso = b.ragdollPart('torso');
    const pelvis = b.ragdollPart('pelvis');
    const tipAxis = new THREE.Vector3().crossVectors(V(0, 1, 0), away).normalize();
    if (torso) {
      torso.velocity.vadd(new CANNON.Vec3(away.x * 1.5 + side.x, 0.2, away.z * 1.5 + side.z), torso.velocity);
      torso.angularVelocity.vadd(new CANNON.Vec3(tipAxis.x * 2.6, 0, tipAxis.z * 2.6), torso.angularVelocity);
    }
    if (pelvis) pelvis.velocity.vadd(new CANNON.Vec3(away.x * 0.6, 0.1, away.z * 0.6), pelvis.velocity);
    // He was knelt: his knees folded right up, past what the joints let a standing man go to
    const legs = ['legL', 'legR'].map((k) => b.ragdollPart(k));
    const shins = ['shinL', 'shinR'].map((k) => b.ragdollPart(k));
    for (const c of w.constraints) {
      if (c instanceof CANNON.ConeTwistConstraint && legs.includes(c.bodyA) && shins.includes(c.bodyB)) c.angle = 2.75;
    }
  }

  /** His head bone, turned in the world. */
  private headQuat(): THREE.Quaternion | null {
    const j = (this.bossHV as unknown as { byName?: Map<string, { bone: THREE.Object3D }> })?.byName?.get('Head');
    return j ? j.bone.getWorldQuaternion(new THREE.Quaternion()) : null;
  }

  /** The streams down his face, riding his head. */
  private updateGore(sdt: number): void {
    if (!this.gore.visible) return;
    const fr = this.headFrame();
    const R = new THREE.Vector3().crossVectors(fr.fw, fr.up).normalize();
    const F = new THREE.Vector3().crossVectors(fr.up, R).normalize();
    this.gore.matrix.makeBasis(R.negate(), fr.up, F).setPosition(fr.c);
    this.gore.matrixWorldNeedsUpdate = true;
    const ck = smooth((this.caveK - 0.25) / 0.5);
    this.crush.visible = ck > 0;
    if (ck > 0) for (const m of this.crush.children) m.scale.copy(m.userData.s as THREE.Vector3).multiplyScalar(ck);
    for (const s of this.streams) {
      s.at -= sdt;
      if (s.at > 0) continue;
      s.m.visible = true;
      const want = s.len * (0.15 + 0.85 * clamp01(-s.at / 2.5));
      s.m.scale.y = Math.max(0.002, want);
    }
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
    if (!this.poolDone && this.pool) {
      this.poolDone = true;
      const hd = this.boss.ragdollPart('head');
      const at = hd ? V(hd.position.x, 0, hd.position.z) : this.bp;
      this.pool.at(at.x, at.z, ground);
    }
    if (this.worldBat) {
      const wb = this.worldBat;
      // (out of the holder she was in for Sanjay's fist)
      const inner = wb.children[0];
      inner.rotation.set(0, 0, 0);
      inner.position.set(0, 0, 0);
      wb.visible = true;
      const fw = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
      const at = this.pos.clone().addScaledVector(fw, 0.45).add(V(0.15, 0, 0));
      wb.position.set(at.x, ground(at.x, at.z) + 0.04, at.z);
      wb.quaternion.setFromUnitVectors(V(0, 1, 0), V(fw.z, 0.02, -fw.x).normalize());
    }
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
      if (c > 4.6 && c - dt <= 4.6) this.big('RA-VI!');
      if (c > 7.4 && c - dt <= 7.4) this.big('RA-VI!');
      // Black, at the top of the third
      const fade = smooth((c - 7.9) / 1.3);
      this.fadeEl.style.opacity = String(fade);
      if (c > 9.4) this.startCredits();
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
      const up = y - gy - EYE + smooth((c - 4) / 0.7) * 0.4;
      rig.root.position.set(this.pos.x, gy + up, this.pos.z);
      const toB = V(this.bp.x - this.pos.x, 0, this.bp.z - this.pos.z).normalize();
      rig.root.rotation.set(Math.sin(c * 2.1) * 0.08, Math.atan2(toB.x, toB.z), this.roll * 0.6);
      this.poseRavi('cheer', 0);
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
    this.updateGore(dt);
    if (this.pool) this.pool.grow(Math.min(1, 0.5 + c * 0.05));
  }

  private startCredits(): void {
    if (this.phase === 'credits') return;
    this.phase = 'credits';
    this.creditsT = 0;
    this.creditsEl.style.display = 'block';
    this.letterbox.classList.remove('open');
    this.roar?.set(0);
    this.chantOn = false;
    this.ctx.audio.startMenuMusic();
  }

  private updateCredits(dt: number): void {
    this.creditsT += dt;
    const H = window.innerHeight;
    const rollH = this.rollEl.offsetHeight || 1600;
    // Up from below the screen until the last line is in the middle of it, then hold
    const y = Math.max(H / 2 - rollH + 30, H - this.creditsT * 62);
    this.rollEl.style.transform = `translateY(${y.toFixed(1)}px)`;
    if (y <= H / 2 - rollH + 30 + 0.5) {
      this.endHold = (this.endHold ?? 0) + dt;
      if (this.endHold > 4) this.finishGame();
    }
  }
  private endHold: number | null = null;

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
    const t = this.time;
    // The chant: RA-VI, on the beat
    if (this.chantOn && this.phase !== 'credits') {
      this.beatT -= dt;
      if (this.beatT <= 0) {
        this.beatT += BEAT;
        this.beatN++;
        this.ctx.audio.chantRavi(this.chantLevel);
        this.pulse = 1;
        if (this.phase === 'intro' && this.t < SHOT_B && this.beatN > 1) this.big('RA-VI!');
      }
    }
    this.pulse = Math.max(0, this.pulse - dt * 2.4);
    const mid = this.pos.clone().lerp(this.bp, 0.5);
    const celebrating = this.celebT >= 0;
    const lifting = celebrating && this.celebT > 4;
    for (const f of this.fans) {
      if (f === this.thrower && this.phase === 'finish' && this.fStep >= 2 && this.fStep < 4) {
        f.e.update(dt * this.slow);
        continue;
      }
      const ph = f.ph;
      const pump = Math.pow(Math.max(0, Math.sin((this.beatT / BEAT) * Math.PI * 2 + ph * 0.3)), 2);
      const k = this.pulse;
      let pose: NonNullable<Enemy['pose']>;
      const sway = Math.sin(t * 3.1 + ph) * 0.04;
      if (lifting && f.pos.distanceTo(this.pos) < 2.2) {
        // Hands up under him
        pose = { handL: V(-0.18, 2.0 + sway, -0.25), handR: V(0.18, 2.0 - sway, -0.25), palmL: V(0, 1, 0), thumbL: V(0, 0, -1), palmR: V(0, 1, 0), thumbR: V(0, 0, -1), curl: 0.2, lean: 0.05 };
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
        const hop = f.mode === 'jump' || celebrating ? Math.max(0, Math.sin((this.beatT / BEAT) * Math.PI * 2 + ph)) * 0.3 : Math.abs(Math.sin(t * 6.4 + ph)) * 0.06;
        f.e.root.position.set(f.pos.x, ground(f.pos.x, f.pos.z) + hop, f.pos.z);
        const look = celebrating ? this.pos : mid;
        f.e.yaw = Math.atan2(-(look.x - f.pos.x), -(look.z - f.pos.z)) + Math.sin(t * 0.7 + ph) * 0.15;
        f.e.root.rotation.y = f.e.yaw;
        f.e.setWalk(0);
      }
      // Yelling, mouths open on the beat
      f.hv?.setScream(0.25 + k * 0.6 * (this.chantOn ? 1 : 0.3));
      f.e.setHeadLook(celebrating ? this.cam.position : mid.clone().setY(1.5));
      f.e.update(dt * this.slow);
    }
  }

  // ================================================================ frame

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
        if (this.celebT >= 0) this.updateCelebration(dt);
        else this.updateFinish(dt);
        break;
      case 'dead':
        this.updateDead(dt);
        break;
      case 'credits':
        this.updateCredits(dt);
        break;
    }
    if (this.phase !== 'fight') this.stamEl.style.opacity = '0';
    if (this.phase !== 'credits') {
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
      this.cave?.update(this.caveK, this.beatK, this.stainK);
      this.arms.setKnuckles(this.knuckK);
      this.updateGrains(dt);
      this.updateHurtView(dt);
      this.arms.update(dt);
      this.particles.update(dt * this.slow);
      this.beach.update(dt, this.time, this.view);
    }
    input.endFrame();
  }

  render(renderer: THREE.WebGLRenderer): void {
    if (this.phase === 'credits') {
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      return;
    }
    if (!this.warmed) {
      // Everything the end will need, compiled now and not mid-swing
      this.warmed = true;
      const wb = lucilleBat();
      wb.position.copy(C).add(V(0, 1, 0));
      this.scene.add(wb);
      this.gore.visible = true;
      this.crush.visible = true;
      for (const s of this.streams) s.m.visible = true;
      this.pool!.mesh.visible = true;
      this.cave?.update(0.001);
      renderer.compile(this.scene, this.view);
      this.scene.remove(wb);
      this.gore.visible = false;
      this.crush.visible = false;
      for (const s of this.streams) s.m.visible = false;
      this.pool!.mesh.visible = false;
      this.cave?.update(0);
    }
    renderer.render(this.scene, this.view);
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
