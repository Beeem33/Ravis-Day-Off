import * as THREE from 'three';
import { TOUCH } from '../core/Touch';
import type { AudioManager } from '../core/AudioManager';
import type { FPSPlayer } from '../entities/FPSPlayer';
import type { ParticleManager } from '../fx/ParticleManager';
import type { BloodDecalSystem } from '../fx/BloodDecalSystem';
import type { Debris } from '../fx/Debris';
import type { LabTanks } from '../environment/LabTanks';
import { STAND, type Level14Data } from '../environment/Level14Builder';
import { Enemy } from '../entities/Enemy';
import { HAND, type HandShape } from '../entities/RaviVisual';
import { BrawlArms, upperL, type LegKeys } from '../entities/BrawlArms';
import { guardL, guardR, hookL, key, locked, mirrorKey, nk, SH } from '../entities/MeleeV3Arms';
import { HAND_HOOK, HAND_OPEN } from '../entities/WorldHandsViewmodel';
import { LensWet, Slobber, type Rope, type Wet } from '../fx/Slobber';
import * as CANNON from 'cannon-es';
import { AcidMelt } from '../fx/AcidMelt';
import type { BrokenMouth } from '../fx/BrokenMouth';
import { JawXray } from '../fx/JawXray';
import type { PoseSnapshot } from '../entities/HitmanVisual';
import { clamp01, smooth, track, wrapAngle, yawPitchTo } from './cutscene';

/** Where his hands go down on the floor, either side of Ravi's head (at x), once the syringe's gone. */
const PLANT_R = (x: number): THREE.Vector3 => new THREE.Vector3(x + 0.6, 0.07, 0.72);
const PLANT_L = (x: number): THREE.Vector3 => new THREE.Vector3(x - 0.6, 0.07, 0.72);
/** A hand braced on a shoulder: the palm flat on it, the fingers spread and hooked over the top. */
const HAND_BRACE: HandShape = { fingers: [[20, 26, 14], [24, 28, 14], [26, 30, 16], [28, 32, 18]], thumb: [0.05, 0.2, 0.15], spread: 7 };

/**
 * LabBrawl — the four scientists.
 *
 * The doors go, and the first of them's across the room and through Ravi
 * before he can use the gun: down on his back with a syringe coming at his
 * eye. He holds it off, gets his head out of the way of it, puts his
 * forehead through the man's nose and both feet into his chest. Up; the
 * second swings and he sways back from it and takes his jaw off with a hook;
 * the third throws a straight right and he leans out of the way of it and
 * brings his left up under the man's chin (and there's an x-ray of what that
 * does to a jaw); the fourth runs on to his boot, and goes back
 * into the first (just up) and the pair of them through the side of a specimen
 * tank, and what's in it comes down on them, and it's acid.
 *
 * All of it's in the first person, and the world nearly stops for the parts
 * worth looking at: this keeps the world's own time (`ts`), and everything
 * — flesh, spit, glass, fists — runs on that, so what a punch does to a face
 * is what it'd do, seen a fiftieth as fast.
 *
 * The scene lends it the camera while it's on (update), and lays out the
 * arms and the wet last thing in the frame (late).
 */

export type BrawlBeat = 'burst' | 'tackle' | 'floor' | 'up' | 'hook' | 'slip' | 'kick' | 'melt' | 'lull' | 'done';

export interface BrawlHost {
  scene: THREE.Scene;
  player: FPSPlayer;
  audio: AudioManager;
  particles: ParticleManager;
  decals: BloodDecalSystem;
  bits: Debris;
  world: CANNON.World;
  tanks: LabTanks;
  level: Level14Data;
  ui: HTMLElement;
  /** The quad-barrel, to be lying about in the world with. */
  gun: THREE.Object3D;
  shake(k: number): void;
  /** The gun out of his hands (or back in them). */
  disarm(): void;
  rearm(): void;
  alarm(): void;
  /** The syringe's in him. */
  lose(by: Enemy, at: THREE.Vector3): void;
}

type Job = (m: Man, dt: number) => boolean;

interface Man {
  e: Enemy;
  name: 'a' | 'b' | 'c' | 'd';
  mark: THREE.Vector3;
  /** What he's off doing on his own (getting to his mark, flying across the room), till it says it's done. */
  job: Job | null;
  jt: number;
  /** Mouth: strings of spit across it, one hanging off his lip. */
  webs: Rope[];
  drool: Rope | null;
  droolT: number;
  slaver: number;
  /** Seconds (the world's) since he was hit, and how. */
  hit: { t: number; kind: 'side' | 'flat' | 'gut' | 'butt' | 'upper'; dir: number; base: THREE.Euler } | null;
  syr: THREE.Group | null;
  /** How far he's been moved to get his head where it's wanted (pin). */
  off: THREE.Vector3;
  /** Down: the floor's still to be hit. */
  falling: boolean;
  sway: number;
}

interface Ask {
  code: string;
  t: number;
  win: number;
  state: 'live' | 'ok' | 'miss';
  /** The beat's clock doesn't pass this till it's answered. */
  hold: number;
  mash: boolean;
  ok: () => void;
  miss: () => void;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const KEYS = 'QERTYUIOPFGHJKLZXCVBN';
const EYE = 1.62;
/** Where he fights from, once he's up; and where his eyes are, on his back. */
const RING = V(0, 0, 1.6);
const DOWN = V(0, 0.27, 0.32);
/** Where the needle goes into the floor: where his head was. And how it stands there. */
const STUCK = V(0.05, 0, 0.35);
const STUCK_AXIS = V(0.12, 0.93, 0.3).normalize();
/** The tank the last two go through, and the way to it from there. */
const TANK = V(3.3, 0, 7.6);
const TO_TANK = TANK.clone().sub(RING).setY(0).normalize();
/** Where the first of them comes down when he's kicked off, and gets up again: on that same line. */
const LANDS = RING.clone().addScaledVector(TO_TANK, 4.05);
const DOOR = V(-4, 0, 9);
/** His face, in the model's rest frame. */
const LIP_LO = V(0, 1.535, -0.0775);
const MOUTH = V(0, 1.541, -0.082);
const NOSE = V(0, 1.58, -0.097);
const HEAD_MID = V(0, 1.6, -0.02);
/** Where a punch meets it: the left side of his jaw (a shade under the skin: it gives), and square on his mouth. */
const JAW_L = V(-0.056, 1.57, -0.054);
/** …and under the point of his chin. */
const CHIN = V(0.002, 1.5075, -0.0585);

const FIST_R = V(0.17, 1.4, -0.33);
const FIST_L = V(-0.13, 1.45, -0.38);

/** A syringe along Y: the needle down (−Y), its tip at the origin; purple stuff in it. */
export function labSyringe(): THREE.Group {
  const g = new THREE.Group();
  const glass = new THREE.MeshStandardMaterial({ color: 0xdde8ee, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.34, depthWrite: false });
  const serum = new THREE.MeshStandardMaterial({ color: 0x7a1cf0, emissive: 0x8a30ff, emissiveIntensity: 0.9, roughness: 0.2 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xd4d9dd, roughness: 0.18, metalness: 0.9 });
  const white = new THREE.MeshStandardMaterial({ color: 0xeef0f0, roughness: 0.5 });
  const ink = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.7 });
  const cyl = (r0: number, r1: number, h: number, y: number, m: THREE.Material, seg = 16): THREE.Mesh => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m);
    c.position.y = y;
    g.add(c);
    return c;
  };
  // Needle: long, and cut on the slant at the end
  cyl(0.0011, 0.0011, 0.082, 0.047, steel, 8);
  cyl(0.0011, 0.0001, 0.007, 0.0035, steel, 8);
  cyl(0.0032, 0.0022, 0.012, 0.092, steel, 10);
  cyl(0.0062, 0.0048, 0.014, 0.104, white, 12);
  // Barrel, the serum in it, the marks up its side
  cyl(0.0135, 0.0135, 0.118, 0.17, glass, 20);
  cyl(0.0118, 0.0118, 0.074, 0.15, serum, 18);
  cyl(0.0118, 0.0118, 0.009, 0.192, ink, 18);
  for (let i = 0; i < 9; i++) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(i % 2 ? 0.006 : 0.01, 0.0009, 0.0006), ink);
    t.position.set(0, 0.12 + i * 0.0085, -0.0137);
    g.add(t);
  }
  // Finger flange, plunger rod (a cross), thumb rest
  const fl = cyl(0.024, 0.024, 0.0035, 0.231, white, 20);
  fl.scale.z = 0.55;
  for (const r of [0, Math.PI / 2]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.092, 0.0018), white);
    b.position.y = 0.243;
    b.rotation.y = r;
    g.add(b);
  }
  cyl(0.0125, 0.0125, 0.004, 0.291, white, 18);
  return g;
}

export class LabBrawl {
  readonly men: Man[] = [];
  beat: BrawlBeat = 'burst';
  /** How fast the world's going. */
  ts = 1;
  private tsWant = 1;
  private tsRate = 12;
  /** The beat's clocks: the world's time, and the wall's. */
  bt = 0;
  private rt = 0;
  private t = 0;
  private gdt = 0;
  /** Things the beat's passed. */
  private at0: Record<string, number> = {};
  private asked: Ask | null = null;
  private lastKey = '';
  hits = 0;
  private lost = false;

  // ---- His head
  private eye = V(STAND.x, EYE, STAND.z);
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  /** Where his head's gone on its own (his own frame: right, up, back), leaving his shoulders mostly behind. */
  private slip = V(0, 0, 0);
  private slipRoll = 0;
  /** How much of that his shoulders don't go with. */
  private lag = 0.45;
  /** Whose picture it is: the lights are on him. */
  private star: Man | null = null;
  private spring = { p: V(0, 0, 0), v: V(0, 0, 0) };
  private fov = 74;
  private fovWant = 74;
  private fovKick = 0;
  private breath = 0.3;
  private breathT = 0;
  private camP = V(0, 0, 0);

  readonly arms: BrawlArms;
  readonly wet: Slobber;
  readonly lens = new LensWet();
  /** What's drawn instead of the world, while it's on. */
  readonly xray: JawXray;
  /** The third one's mouth, after. */
  private maw: BrokenMouth | null;
  private ownTeeth: THREE.Object3D | null = null;
  private breakMouth(): void {
    this.maw?.show(true);
    if (this.ownTeeth) this.ownTeeth.visible = false;
  }
  private ui: HTMLElement;
  private key: HTMLElement;
  private label: HTMLElement;
  private ring: SVGCircleElement;
  private bar: HTMLElement;
  private stuck: THREE.Group | null = null;
  private gunJob: ((dt: number) => boolean) | null = null;
  private push = 0.45;
  private heart = 0;
  private strain = 0;
  private stage = '';
  /** When the stage started: the beat's clock, and the wall's. */
  private fp = 0;
  private sr = 0;

  constructor(private h: BrawlHost) {
    const kinds: { hair: string | null; glasses: boolean; shirt: number; gore: 'nose' | 'lip'; seed: number }[] = [
      { hair: 'Horseshoe', glasses: false, shirt: 0x9fb4c8, gore: 'nose', seed: 528 },
      { hair: 'SidePart', glasses: true, shirt: 0xc9b48a, gore: 'lip', seed: 523 },
      { hair: 'Buzz', glasses: true, shirt: 0x7f9a88, gore: 'nose', seed: 525 },
      { hair: 'Slick', glasses: false, shirt: 0xa88a9c, gore: 'lip', seed: 526 }
    ];
    const marks = [LANDS, V(1.0, 0, 4.5), V(-1.2, 0, 4.4), V(0.0, 0, 6.2)];
    const make = (i: number): Enemy => {
      const k = kinds[i];
      const e = new Enemy(V(DOOR.x + (i % 2 ? 0.5 : -0.4), 0, DOOR.z + 0.9 + i * 0.8), 0, k.seed, { name: 'SCIENTIST', civilian: true });
      e.restyleCrew({ cap: false, shirt: k.shirt, glasses: k.glasses });
      e.setHair(k.hair);
      e.wearLabCoat();
      e.hideWeapon();
      e.setSerious();
      e.scowl();
      // (the third's jaw is going to be broken)
      e.mashable(i === 2, true);
      e.addGore(k.gore, i);
      h.scene.add(e.root);
      e.update(1 / 60);
      e.root.visible = false;
      return e;
    };
    // (the first of them gets kicked off his feet for real, and has to get up again after: the same man, to do it)
    this.again = make(0);
    kinds.forEach((_k, i) => {
      const e = make(i);
      const m: Man = { e, name: (['a', 'b', 'c', 'd'] as const)[i], mark: marks[i], job: null, jt: 0, webs: [], drool: null, droolT: 0.4 + Math.random(), slaver: 0, hit: null, syr: null, off: V(0, 0, 0), falling: false, sway: i * 1.7 };
      if (i === 0 || i === 3) {
        m.syr = labSyringe();
        m.syr.scale.setScalar(1.12);
        m.syr.visible = false;
        h.scene.add(m.syr);
      }
      this.men.push(m);
    });
    this.maw = this.man('c').e.brokenMouth();
    const c = this.man('c').e.model;
    this.ownTeeth = c?.getObjectByName('HitmanFace_4') ?? null;
    if (this.ownTeeth) this.ownTeeth.visible = true;
    this.xray = new JawXray((c?.getObjectByName('HitmanFace_1') as THREE.Mesh) ?? null, (c?.getObjectByName('HitmanLabCoat') as THREE.Mesh) ?? null);
    this.xray.onEvent = (what) => {
      const a = h.audio;
      if (what === 'touch') {
        a.slowBlow(1.1);
        a.knuckleCrack(2);
      } else if (what === 'crack') a.boneBreak('strain');
      else if (what === 'break') {
        a.boneBreak('break');
        a.neckCrack();
      } else a.xrayTube(false);
    };
    // Who the acid's for: the first of them (as he is once he's got up again) and the last
    this.melts = [this.again, this.man('d').e].map((e, i) => new AcidMelt(e, i + 1, this.wet));
    for (const m of this.melts) h.scene.add(m.group);
    this.arms = new BrawlArms(h.player.camera);
    this.wet = new Slobber(h.player.camera, 0);
    this.wet.light = 0.8;
    h.scene.add(this.wet.group, this.lens.mesh);
    this.wet.onLens = (x, y, size, kind) => {
      if (kind === 'blood') this.smear(x, y, size);
      else this.lens.hit(x, y, size, kind);
      if (size > 0.7) h.audio.spitSplat(size, true);
    };
    this.wet.onFloor = (at, r, kind) => {
      if (kind === 'blood' && r > 0.0026 && Math.random() < 0.3) h.decals.place('blood', V(at.x, 0.004, at.z), V(0, 1, 0), 0.05 + r * 26);
    };
    this.ui = this.buildUI();
    this.key = this.ui.querySelector('.k')!;
    this.label = this.ui.querySelector('.a')!;
    this.ring = this.ui.querySelector('.ring')! as unknown as SVGCircleElement;
    this.bar = this.ui.querySelector('.bar i')!;
    h.gun.removeFromParent();
    h.scene.add(h.gun);
    h.gun.visible = false;
  }

  /** Everybody there is to be kept going, seen or not. */
  get bodies(): Enemy[] {
    return [...this.men.map((m) => m.e), this.again];
  }
  private again: Enemy;
  /** The first man coming up off the floor: how he was lying, and how long since. */
  private rising: { from: PoseSnapshot; t: number } | null = null;

  private man(n: Man['name']): Man {
    return this.men.find((m) => m.name === n)!;
  }

  // ================================================================ the prompt

  private buildUI(): HTMLElement {
    const el = document.createElement('div');
    el.className = 'brawl-q';
    el.innerHTML = `
      <style>
        .brawl-q { position:absolute; left:50%; top:71%; transform:translate(-50%,-50%); display:none; flex-direction:column; align-items:center; pointer-events:none; z-index:5; }
        .brawl-q.on { display:flex; animation: bq-in .16s cubic-bezier(.2,1.6,.4,1); }
        .brawl-q .a { font: italic 900 30px/1 Impact, 'Arial Narrow', Arial, sans-serif; letter-spacing:3px; color:#fff; text-shadow: 0 0 14px rgba(0,0,0,.9), 2px 3px 0 rgba(150,0,0,.85); margin-bottom:12px; white-space:pre; text-align:center; }
        .brawl-q .box { position:relative; width:112px; height:112px; }
        .brawl-q svg { position:absolute; inset:0; transform:rotate(-90deg); }
        .brawl-q .k { position:absolute; inset:15px; border-radius:16px; background:rgba(10,10,14,.84); border:3px solid #fff; display:flex; align-items:center; justify-content:center; font:bold 50px Arial, sans-serif; color:#fff; box-shadow:0 0 26px rgba(255,255,255,.45); animation:bq-beat .3s infinite alternate; }
        .brawl-q .bar { display:none; width:230px; height:12px; margin-top:12px; border:2px solid #fff; border-radius:8px; background:rgba(0,0,0,.6); overflow:hidden; }
        .brawl-q .bar i { display:block; height:100%; width:50%; background:linear-gradient(90deg,#ff3b2a,#ffd24a 55%,#58e07a); background-size:230px 100%; }
        .brawl-q.mash .bar { display:block; }
        .brawl-q.mash .k { animation:bq-mash .11s infinite alternate; }
        .brawl-q.ok .k { background:rgba(40,200,90,.92); border-color:#bfffcf; animation:bq-hit .3s forwards; }
        .brawl-q.miss .k { background:rgba(220,30,30,.92); border-color:#ffb0b0; animation:none; }
        .brawl-q.ok .a { color:#c9ffd6; }
        @keyframes bq-in { from { transform:translate(-50%,-50%) scale(1.7); opacity:0; } to { transform:translate(-50%,-50%) scale(1); opacity:1; } }
        @keyframes bq-beat { from { transform:scale(1); } to { transform:scale(1.09); border-color:#ffd24a; color:#ffd24a; } }
        @keyframes bq-mash { from { transform:scale(.93) translateY(3px); } to { transform:scale(1.08); border-color:#ffd24a; color:#ffd24a; } }
        @keyframes bq-hit { 40% { transform:scale(1.3); } to { transform:scale(1.05); } }
        @media (max-height:480px) { .brawl-q { zoom:.74; top:74%; } }
      </style>
      <div class="a"></div>
      <div class="box">
        <svg viewBox="0 0 120 120" width="112" height="112"><circle cx="60" cy="60" r="56" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="6"/>
        <circle class="ring" cx="60" cy="60" r="56" fill="none" stroke="#ffd24a" stroke-width="6" stroke-dasharray="351.9" stroke-dashoffset="0"/></svg>
        <div class="k">E</div>
      </div>
      <div class="bar"><i></i></div>`;
    this.h.ui.appendChild(el);
    if (TOUCH) {
      // No keyboard on a phone: the key itself is the button
      const box = el.querySelector<HTMLElement>('.box')!;
      box.style.pointerEvents = 'auto';
      box.style.touchAction = 'none';
      box.addEventListener(
        'touchstart',
        (e) => {
          e.preventDefault();
          if (this.asked) this.press(this.asked.code);
        },
        { passive: false }
      );
    }
    return el;
  }

  private randomKey(): string {
    let k = this.lastKey;
    while (k === this.lastKey) k = KEYS[Math.floor(Math.random() * KEYS.length)];
    this.lastKey = k;
    return k;
  }

  /** Put a key up. `slow`: how fast the world goes on meanwhile; `hold`: where the beat's clock waits for him. */
  private ask(label: string, o: { win?: number; slow?: number; hold?: number; mash?: boolean; ok: () => void; miss?: () => void }): void {
    const k = this.randomKey();
    this.asked = { code: `Key${k}`, t: 0, win: o.win ?? 2.8, state: 'live', hold: o.hold ?? Infinity, mash: !!o.mash, ok: o.ok, miss: o.miss ?? ((): void => {}) };
    this.key.textContent = k;
    const how = TOUCH ? (o.mash ? 'TAP FAST' : 'TAP') : o.mash ? 'MASH' : '';
    this.label.textContent = (how ? how + (this.beat === 'floor' ? '\n' : ' — ') : '') + label;
    this.ring.setAttribute('stroke-dashoffset', '0');
    // On the floor his face is where it'd be: off to one side of it
    this.ui.style.left = this.beat === 'floor' ? '79%' : '50%';
    this.ui.style.top = this.beat === 'floor' ? '64%' : '';
    this.ui.classList.remove('ok', 'miss', 'on');
    this.ui.classList.toggle('mash', !!o.mash);
    void this.ui.offsetWidth;
    this.ui.classList.add('on');
    this.slowTo(o.slow ?? 0.05, 16);
    this.h.audio.uiBeep(true);
  }

  private answer(ok: boolean): void {
    const q = this.asked;
    if (!q || q.state !== 'live') return;
    q.state = ok ? 'ok' : 'miss';
    this.ui.classList.add(ok ? 'ok' : 'miss');
    window.setTimeout(() => {
      if (this.asked === q || !this.asked) this.ui.classList.remove('on');
    }, 330);
    if (ok) this.h.audio.uiBeep(false);
    (ok ? q.ok : q.miss)();
    if (this.asked === q) this.asked = null;
  }

  /** A key's gone down (or the prompt's been tapped). True if it was wanted. */
  press(code: string): boolean {
    const q = this.asked;
    if (!q || q.state !== 'live' || !code.startsWith('Key')) return false;
    if (q.mash) {
      if (code !== q.code) return true;
      this.shove();
      return true;
    }
    this.answer(code === q.code);
    return true;
  }

  /** The key that's up now, for the tests. */
  get wants(): { code: string; mash: boolean } | null {
    return this.asked?.state === 'live' ? { code: this.asked.code, mash: this.asked.mash } : null;
  }

  // ================================================================ small tools

  private slowTo(k: number, rate = 12): void {
    this.tsWant = k;
    this.tsRate = rate;
  }

  /** Did the beat's clock just go past `t`? */
  private passed(t: number): boolean {
    return this.bt >= t && this.bt - this.gdt < t;
  }

  /** The first time it's asked for this name: true, and the time's kept. */
  private once(name: string): boolean {
    if (this.at0[name] !== undefined) return false;
    this.at0[name] = this.bt;
    return true;
  }

  private go(b: BrawlBeat): void {
    this.beat = b;
    this.arms.touch('r', null);
    this.arms.touch('l', null);
    this.bt = 0;
    this.rt = 0;
    this.at0 = {};
    this.stage = '';
    this.fp = 0;
    this.sr = 0;
  }

  /** On to the next part of a beat. */
  private part(name: string): void {
    this.stage = name;
    this.fp = this.bt;
    this.sr = this.rt;
  }

  /** The way he's looking (his head where the beat has it, whatever it's being knocked about by): out, right, up. */
  private basis(): { f: THREE.Vector3; r: THREE.Vector3; u: THREE.Vector3 } {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    return { f: V(0, 0, -1).applyQuaternion(q), r: V(1, 0, 0).applyQuaternion(q), u: V(0, 1, 0).applyQuaternion(q) };
  }

  /** `m`'s been hit. */
  private strike(m: Man, kind: 'side' | 'flat' | 'gut' | 'butt' | 'upper'): void {
    const h = m.e.pose?.head;
    m.hit = { t: 0, kind, dir: 1, base: h ? new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(h), 'YXZ') : new THREE.Euler(0, 0, 0, 'YXZ') };
  }

  private faceYaw(from: THREE.Vector3, to: THREE.Vector3): number {
    return Math.atan2(-(to.x - from.x), -(to.z - from.z));
  }

  /** His head round to `p`, at `rate` (a second). */
  private look(p: THREE.Vector3, dt: number, rate = 9, pitchOff = 0): void {
    const w = yawPitchTo(this.eye, p);
    const k = 1 - Math.exp(-dt * rate);
    this.yaw += wrapAngle(w.yaw - this.yaw) * k;
    this.pitch += (w.pitch + pitchOff - this.pitch) * k;
  }

  /** The same, with his head well out to one side of his feet: turned so `p`'s in the middle of what he sees. */
  private lookOut(p: THREE.Vector3, dt: number, rate: number): void {
    const r = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.look(p.clone().addScaledVector(r, -this.slip.x).add(V(0, -this.slip.y, 0)), dt, rate);
  }

  /** A blow to his own head, or a jolt through him (rad: up, left, over). */
  private jolt(p: number, y: number, r: number): void {
    this.spring.v.x += p * 14;
    this.spring.v.y += y * 14;
    this.spring.v.z += r * 14;
  }

  /** A point of a man's face in the world. */
  private face(m: Man, rest: THREE.Vector3, jaw = 0): THREE.Vector3 {
    return m.e.faceWorld(rest, jaw, V(0, 0, 0));
  }

  private toBody(e: Enemy, w: THREE.Vector3): THREE.Vector3 {
    e.root.updateMatrixWorld(true);
    return e.root.worldToLocal(w.clone());
  }

  private stand(m: Man, x: number, z: number, yaw: number): void {
    m.e.position.set(x, 0, z);
    m.e.yaw = yaw;
    m.e.root.rotation.set(0, yaw, 0, 'YXZ');
  }

  /** Him on the end of a point in the air: his middle at `mid`, tipped back by `tilt`, turned, rolled. */
  private hang(m: Man, mid: THREE.Vector3, tilt: number, yaw: number, roll = 0, pivot = 0.95): void {
    const e = m.e;
    e.yaw = yaw;
    e.root.rotation.set(tilt, yaw, roll, 'YXZ');
    e.position.copy(mid).sub(V(0, pivot, 0).applyEuler(e.root.rotation));
  }

  /**
   * His head brought to `at`: he's all moved by however far out it'd
   * be. (Close to, it's his face the picture's of, and the rest of him
   * goes where that puts it.) Call it once he's been stood somewhere.
   */
  private pin(m: Man, at: THREE.Vector3, k = 0.8): void {
    // (measured from where he's just been stood, in the shape he was in last frame)
    m.off.lerp(at.clone().sub(this.face(m, HEAD_MID)), k);
    if (m.off.length() > 2.6) m.off.setLength(2.6);
    m.e.position.add(m.off);
  }

  /** His head turned to look at `p` (world), as far as his neck goes. */
  private gazeAt(m: Man, p: THREE.Vector3, roll = 0): THREE.Euler {
    const q = m.e.root.getWorldQuaternion(new THREE.Quaternion()).invert();
    const d = p.clone().sub(this.face(m, HEAD_MID)).applyQuaternion(q);
    return new THREE.Euler(THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -1.25, 1.15), THREE.MathUtils.clamp(Math.atan2(-d.x, -d.z), -0.8, 0.8), roll, 'YXZ');
  }

  /** Where he holds the syringe to have its point at `tip` and its length along `axis` (up it): his wrist, palm and thumb. */
  private stab(tip: THREE.Vector3, axis: THREE.Vector3, right: THREE.Vector3): { wrist: THREE.Vector3; palm: THREE.Vector3 } {
    const palm = right.clone().addScaledVector(axis, -right.dot(axis)).normalize();
    const along = palm.clone().cross(axis).normalize();
    return { wrist: tip.clone().addScaledVector(axis, 0.205).addScaledVector(along, -0.075).addScaledVector(palm, -0.03), palm };
  }

  private start(m: Man, job: Job | null): void {
    m.job = job;
    m.jt = 0;
  }

  // ---------------------------------------------------------------- how they carry themselves

  /** Fists up, bouncing, wanting a piece of him. */
  private guard(m: Man, k = 1): void {
    const s = this.t * 7 + m.sway * 2;
    const b = Math.sin(s) * 0.02;
    m.e.setRun(false);
    m.e.setWalk(0);
    m.e.pose = {
      handR: FIST_R.clone().add(V(0.01 * Math.sin(s * 0.7), b, 0.012 * Math.cos(s))),
      handL: FIST_L.clone().add(V(0.012 * Math.cos(s * 0.6), -b, 0.012 * Math.sin(s * 0.8))),
      palmR: V(-1, 0, 0.1),
      thumbR: V(0, 0.5, 0.86),
      palmL: V(1, 0, 0.1),
      thumbL: V(0, 0.5, 0.86),
      elbow: V(0.4, -1, 0.05),
      curl: 2,
      lean: -0.13 * k,
      stance: 0.5 * k,
      crouch: 0.12 * k + 0.03 * Math.sin(s),
      twist: 0.12 * Math.sin(s * 0.5),
      head: new THREE.Euler(-0.06, 0.05 * Math.sin(s * 0.37), 0.05 * Math.sin(s * 0.5))
    };
    m.e.setRage(0.12 + 0.1 * Math.max(0, Math.sin(this.t * 2.3 + m.sway)), 0.8, 1);
  }

  /** Running him down. */
  private sprint(m: Man, to: THREE.Vector3, dt: number, speed: number, stopAt = 0.1): boolean {
    const e = m.e;
    const d = to.clone().sub(e.position).setY(0);
    const len = d.length();
    if (len <= stopAt) return true;
    e.pose = null;
    e.setRun(true);
    e.setWalk(1);
    const want = Math.atan2(-d.x, -d.z);
    this.turn(m, want, dt, 12);
    e.position.addScaledVector(d.normalize(), Math.min(len - stopAt + 0.001, speed * dt));
    return false;
  }

  private turn(m: Man, yaw: number, dt: number, rate = 10): void {
    m.e.yaw += wrapAngle(yaw - m.e.yaw) * Math.min(1, dt * rate);
    m.e.root.rotation.set(0, m.e.yaw, 0, 'YXZ');
  }

  /** To his mark, then up on his toes there till he's wanted. */
  private toMark(m: Man, speed = 5): Job {
    return (_m, dt) => {
      if (this.sprint(m, m.mark, dt, speed, 0.12)) {
        this.turn(m, this.faceYaw(m.e.position, RING), dt, 9);
        this.guard(m);
      } else m.e.setRage(0.5, 0.7, 1);
      return false;
    };
  }

  /**
   * What the blow he's just had is doing to his head and face, `u` seconds
   * in: the flesh goes first, the skull after it, the shoulders last; the
   * shake in it dies away in a tenth of a second.
   */
  private struck(m: Man, dt: number): void {
    const h = m.hit;
    if (!h) return;
    h.t += dt;
    const u = h.t;
    const e = m.e;
    const p = (e.pose ??= {});
    const rise = clamp01(u / 0.011);
    const snap = 1 - Math.exp(-u / 0.034);
    const flesh = u < 0.011 ? rise : Math.exp(-(u - 0.011) / 0.085);
    const wave = Math.sin(u * TAU * 25) * Math.exp(-u / 0.085);
    // (the turn his head had when it landed, let go of as it's knocked out of it)
    const B = h.base;
    if (h.kind === 'side') {
      // `dir` +1: driven to his own right
      const s = h.dir;
      const go = 1 - Math.exp(-u / 0.05);
      const back = -0.25 * Math.exp(-u / 0.2) * Math.sin(u * 30);
      e.mash(s > 0 ? 1.5 * flesh + 0.12 * snap : back, s < 0 ? 1.5 * flesh + 0.12 * snap : back, 0, 1.6 * wave);
      p.head = new THREE.Euler(B.x * (1 - go) + 0.14 * go, B.y * (1 - go) - s * 0.86 * go, B.z * (1 - go) + s * 0.4 * go, 'YXZ');
      const b = smooth((u - 0.02) / 0.2);
      p.twist = (p.twist ?? 0) * (1 - b) - s * 0.75 * b;
      p.lean = 0.12 * b;
      p.shift = V(s * 0.16 * b, 0, 0.05 * b);
      e.setRage(0.4 + 0.45 * snap, 0.3 + 0.25 * Math.sin(u * 40) * Math.exp(-u * 8), 0.2);
      e.setGaze(s * 0.7 * snap, 0.9 * smooth((u - 0.07) / 0.12));
    } else if (h.kind === 'flat' || h.kind === 'butt') {
      e.mash(0.2 * wave, -0.2 * wave, 1.45 * flesh + 0.25 * snap, 1.5 * wave);
      const go = 1 - Math.exp(-u / 0.06);
      p.head = new THREE.Euler(B.x + (h.kind === 'butt' ? 0.95 : 0.66) * go, B.y * (1 - go) + 0.08 * wave, B.z * (1 - go) + 0.08 * snap, 'YXZ');
      const b = smooth((u - 0.02) / 0.18);
      if (h.kind === 'flat') p.lean = (p.lean ?? 0) * (1 - b) + 0.26 * b;
      e.setRage(0.55 + 0.25 * snap, 0.25 + 0.3 * smooth((u - 0.1) / 0.1), 0.1);
      e.setGaze(0.15 * Math.sin(u * 40) * Math.exp(-u * 6), 0.95 * smooth((u - 0.06) / 0.1));
      e.bleed(smooth((u - 0.012) / 0.35));
    } else if (h.kind === 'upper') {
      // Up under his chin: his teeth shut on it, the front of his jaw up into his face, his head
      // back as far as it goes; and what's left of his jaw comes down crooked
      e.mash(0.3 * wave, -0.3 * wave, 0.35 * flesh, 0.95 * wave);
      const off = smooth((u - 0.045) / 0.12);
      e.crushJaw(1.1 * flesh * (1 - off) + (0.75 - 0.3 * off) * snap);
      e.breakJaw(0.62 * off, 0.4 * Math.sin(u * 24) * Math.exp(-u * 4) * off);
      const go = 1 - Math.exp(-Math.max(0, u - 0.004) / 0.055);
      p.head = new THREE.Euler(B.x * (1 - go) + 1.05 * go, B.y * (1 - go) - 0.06 * go, B.z * (1 - go) + 0.12 * go, 'YXZ');
      const b = smooth((u - 0.02) / 0.2);
      p.lean = (p.lean ?? 0) * (1 - b) + 0.3 * b;
      p.shift = V(0, 0.05 * b, 0.07 * b);
      e.setRage(0.6 * Math.exp(-u / 0.004) + 0.5 * off, 0.2 + 1.1 * Math.exp(-u / 0.02) + 0.2 * off, 0.3);
      e.setGaze(0.1 * Math.sin(u * 40) * Math.exp(-u * 6), 0.95 * smooth((u - 0.03) / 0.1));
      e.bleed(smooth((u - 0.012) / 0.3));
    }
  }

  // ---------------------------------------------------------------- mouths

  /** Strings of spit between his lips, for as long as his mouth's open. */
  private web(m: Man, n = 5): void {
    for (const r of m.webs) r.gone ||= 1e-5;
    m.webs = [];
    for (let i = 0; i < n; i++) {
      const x = (-0.5 + (i + 0.5) / n) * 0.036 + (Math.random() - 0.5) * 0.004;
      const back = Math.random() * 0.007;
      const up = V(x, 1.5452 - Math.abs(x) * 0.12, -0.0772 + back);
      const lo = V(x + (Math.random() - 0.5) * 0.006, 1.5418 - Math.abs(x) * 0.05, -0.0768 + back);
      const a = (): THREE.Vector3 => this.face(m, up, 0);
      const b = (): THREE.Vector3 => this.face(m, lo, 1);
      m.webs.push(this.wet.rope(a, b, a(), b(), { len: 0.011 + Math.random() * 0.008, r: 0.00055 + Math.random() * 0.00075, give: 4, life: 60 }));
    }
  }
  private unweb(m: Man): void {
    for (const r of m.webs) if (r.live && r.gone === 0) r.gone = 1e-5;
    m.webs = [];
  }

  /** Drool off his bottom lip, let down slowly till it goes. */
  private hangDrool(m: Man, thick = 0.0016, off = 0): void {
    const at = V(LIP_LO.x + off, LIP_LO.y - Math.abs(off) * 0.05, LIP_LO.z + 0.0005);
    const a = (): THREE.Vector3 => this.face(m, at, 1);
    const s = a();
    m.drool = this.wet.rope(a, null, s, s.clone().add(V(0, -0.012, 0)), { len: 0.012, r: thick, give: 3.4, bead: 2.4, life: 60 });
  }

  /** A mouthful out of him, `dir` the way the blow went: a fan of it, ropes, a fine mist, and what else was in there. */
  private spray(m: Man, dir: THREE.Vector3, power: number, o: { blood?: number; ropes?: number; lens?: number; tooth?: number } = {}): void {
    const at = this.face(m, MOUTH, 0.5);
    const w = this.wet;
    w.burst(at, dir, Math.round(70 * power), 3.4 * power, 0.55, 'spit', 1, { lens: o.lens ?? 0 });
    w.burst(at, dir, Math.round(40 * power), 1.7 * power, 1.1, 'spit', 0.7);
    if (o.blood) {
      w.burst(at, dir, Math.round(60 * o.blood), 3.0 * power, 0.6, 'blood', 1.05, { lens: (o.lens ?? 0) * 0.6 });
      w.burst(at, dir, Math.round(24 * o.blood), 2.0 * power, 0.9, 'pink', 0.9);
    }
    for (let i = 0; i < (o.ropes ?? 5); i++) {
      const v = dir.clone().multiplyScalar((1.6 + Math.random() * 2.2) * power).add(V(Math.random() - 0.5, Math.random() * 0.9 - 0.1, Math.random() - 0.5).multiplyScalar(1.1));
      const from = this.face(m, V((Math.random() - 0.5) * 0.034, 1.541, -0.079), 0.6);
      if (i % 2) {
        // One end still on his lip
        const lip = V((Math.random() - 0.5) * 0.03, LIP_LO.y, LIP_LO.z);
        const a = (): THREE.Vector3 => this.face(m, lip, 1);
        w.rope(a, null, a(), a().addScaledVector(v, 0.006), { len: 0.03 + Math.random() * 0.05, r: 0.0011 + Math.random() * 0.0012, give: 4.5, v, whip: 1.2, life: 0.5 + Math.random() * 0.8, bead: 2.4, kind: o.blood && Math.random() < 0.4 ? 'pink' : 'spit' });
      } else w.fling(from, v, 0.09 + Math.random() * 0.12, { r: 0.001 + Math.random() * 0.0014, kind: o.blood && Math.random() < 0.4 ? 'pink' : 'spit' });
    }
    for (let i = 0; i < (o.tooth ?? 0); i++) this.tooth(at, dir.clone().multiplyScalar(2 + Math.random() * 1.4).add(V((Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8)));
  }

  /** Sweat jumped off his skin by it, every way at once. */
  private sweat(m: Man, dir: THREE.Vector3, n: number): void {
    for (let i = 0; i < n; i++) {
      const rest = V((Math.random() - 0.5) * 0.12, 1.6 + Math.random() * 0.11, -0.05 - Math.random() * 0.03);
      const p = this.face(m, rest);
      const out = p.clone().sub(this.face(m, V(0, 1.6, 0))).normalize();
      this.wet.drop(p, out.multiplyScalar(0.5 + Math.random() * 1.6).addScaledVector(dir, Math.random() * 1.8), 0.0006 + 0.0019 * Math.pow(Math.random(), 2.5), 'sweat');
    }
  }

  private static toothGeo: THREE.BufferGeometry | null = null;
  private static toothMat: THREE.Material | null = null;
  private tooth(at: THREE.Vector3, v: THREE.Vector3): void {
    if (!LabBrawl.toothGeo) {
      const g = new THREE.CapsuleGeometry(0.0034, 0.005, 3, 8);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setXYZ(i, p.getX(i) * 0.6, p.getY(i) * 1.5, p.getZ(i) * 0.6);
      g.computeVertexNormals();
      LabBrawl.toothGeo = g;
      LabBrawl.toothMat = new THREE.MeshStandardMaterial({ color: 0xf2ead2, roughness: 0.2 });
    }
    const m = new THREE.Mesh(LabBrawl.toothGeo, LabBrawl.toothMat!);
    m.position.copy(at);
    this.h.scene.add(m);
    this.h.bits.add({ obj: m, vel: v, spin: V(Math.random() * 30 - 15, Math.random() * 30 - 15, Math.random() * 30 - 15), size: 0.008, dull: true, onLand: () => this.h.audio.clink() });
  }

  private throwGlasses(m: Man, v: THREE.Vector3, w: THREE.Vector3): void {
    const g = m.e.dropGlasses(this.h.scene);
    if (g) this.h.bits.add({ obj: g, vel: v, spin: w, size: 0.03, dull: true, onLand: () => this.h.audio.clink() });
  }

  /** All of a man who's gone limp, off at `v`, turning at `w` about `mid`. */
  private send(m: Man, v: THREE.Vector3, w: THREE.Vector3, mid = m.e.boneWorld('Spine')): void {
    for (const b of m.e.ragdollParts().values()) {
      const r = V(b.position.x, b.position.y, b.position.z).sub(mid);
      const q = w.clone().cross(r).add(v);
      b.wakeUp();
      b.velocity.set(q.x, q.y, q.z);
      b.angularVelocity.set(w.x, w.y, w.z);
    }
  }

  /**
   * Knocked over backwards, `way` (flat): limp from here on, the floor and
   * his own weight do the rest. His head goes first and fastest and his feet
   * come out from under him the other way. `go`/`up` m/s, `tip` rad/s over
   * backwards, `turn` round on himself.
   */
  private topple(m: Man, way: THREE.Vector3, go: number, up: number, tip: number, turn = 0): void {
    const d = way.clone().setY(0).normalize();
    this.drop(m, d.clone().multiplyScalar(go).setY(up), V(0, 1, 0).cross(d).multiplyScalar(tip).add(V(0, turn, 0)));
  }

  /** Going through the air limp: his middle kept to the line from `from` along `way`, at `speed`; his arms and legs come as they like. */
  private carry(m: Man, from: THREE.Vector3, way: THREE.Vector3, speed: number, low: number): number {
    const parts = m.e.ragdollParts();
    const core = [parts.get('torso')!, parts.get('pelvis')!];
    let far = 0;
    for (const b of core) {
      const r = V(b.position.x, 0, b.position.z).sub(V(from.x, 0, from.z));
      const on = r.dot(way);
      const out = r.addScaledVector(way, -on);
      b.velocity.x = way.x * speed - out.x * 6;
      b.velocity.z = way.z * speed - out.z * 6;
      if (b.position.y < low) b.velocity.y = Math.max(b.velocity.y, (low - b.position.y) * 9);
      far += on / core.length;
    }
    return far;
  }

  /** Whoever's on his way down: heard, and seen, when it's his back or his head that finds the floor. */
  private landings(): void {
    for (const m of this.men) {
      if (!m.falling) continue;
      const b = m.e.ragdollParts().get('torso');
      if (!b) {
        m.falling = false;
        continue;
      }
      if (b.position.y > 0.3) continue;
      m.falling = false;
      this.h.audio.bodyThud(1);
      this.h.audio.enemyGrunt('oof');
      this.h.shake(0.3);
      this.h.particles.dust(V(b.position.x, 0.05, b.position.z), 0.5, 0.35);
      this.wet.burst(m.e.boneWorld('Head').add(V(0, 0.08, 0)), V(0, 1, 0), 26, 1.6, 1, 'pink');
    }
  }

  /** Out cold: the ragdoll takes over from how he is, going at `v` and turning at `w`. */
  private drop(m: Man, v: THREE.Vector3, w: THREE.Vector3): void {
    const e = m.e;
    if (!e.alive) return;
    m.job = null;
    m.falling = true;
    e.setKneeling(false);
    e.ragdollFromPose = true;
    e.ragdollKeepBends = true;
    const mid = e.boneWorld('Spine');
    const dir = v.clone().setY(0);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
    e.die(e.headWorld(V(0, 0, 0)), dir.normalize(), this.h.world, 'head', 0.01, { wound: false, liveFace: true });
    this.send(m, v, w, mid);
    if (m.syr) {
      this.h.bits.add({ obj: m.syr, vel: v.clone().multiplyScalar(0.6).add(V((Math.random() - 0.5) * 2, 2.2, (Math.random() - 0.5) * 2)), spin: V(11, 3, 8), size: 0.02, dull: true, onLand: () => this.h.audio.clink() });
      m.syr = null;
    }
  }

  // ================================================================ on, and off

  /** From the doors. `at`: where he's stood and how he's looking. */
  begin(): void {
    const p = this.h.player;
    this.yaw = p.yaw;
    this.pitch = p.pitch;
    this.eye.set(p.position.x, EYE, p.position.z);
    this.from.copy(this.eye);
    for (const m of this.men) m.e.root.visible = true;
    Enemy.between = true;
    this.go('burst');
  }
  private from = V(0, 0, 0);

  get active(): boolean {
    return this.beat !== 'done';
  }

  /** The real frame's gone by: how fast the world's to go for it. Before anything else moves. */
  step(dt: number): number {
    // (nothing moves while the x-ray's up)
    if (this.xray.on) return (this.ts = 0.0004);
    this.ts += (this.tsWant - this.ts) * (1 - Math.exp(-dt * this.tsRate));
    if (Math.abs(this.ts - this.tsWant) < 0.001) this.ts = this.tsWant;
    return this.ts;
  }

  /** `dt` real. Moves everybody, and his head; true once it's over. */
  update(dt: number): boolean {
    this.t += dt;
    this.rt += dt;
    if (this.xray.on && !this.xray.update(dt)) this.ts = 0.03;
    const q = this.asked;
    if (q?.state === 'live' && !q.mash) {
      q.t += dt;
      this.ring.setAttribute('stroke-dashoffset', String(351.9 * Math.min(1, q.t / q.win)));
      if (q.t >= q.win) this.answer(false);
    }
    let g = dt * this.ts;
    if (this.asked?.state === 'live' && Number.isFinite(this.asked.hold)) {
      // He's got a good while to find the key: the blow creeps in on him all through it, never quite there
      const a = this.asked;
      const left = Math.max(0, a.hold - this.bt);
      const creep = (left * dt) / (0.42 * a.win);
      g = Math.min(left, THREE.MathUtils.lerp(g, Math.min(g, creep), smooth(a.t / 0.09)));
    }
    this.gdt = g;
    this.bt += g;
    for (const m of this.men) {
      if (!m.job) continue;
      m.jt += g;
      if (m.job(m, g)) m.job = null;
    }
    switch (this.beat) {
      case 'burst':
        this.doBurst(dt, g);
        break;
      case 'tackle':
        this.doTackle(dt, g);
        break;
      case 'floor':
        this.doFloor(dt, g);
        break;
      case 'up':
        this.doUp(dt, g);
        break;
      case 'hook':
        this.doHook(dt, g);
        break;
      case 'slip':
        this.doSlip(dt, g);
        break;
      case 'kick':
        this.doKick(dt, g);
        break;
      case 'melt':
        this.doMelt(dt, g);
        break;
      case 'lull':
        this.doLull(dt, g);
        break;
    }
    this.burn(g);
    for (const m of this.men) this.mouths(m, g);
    this.landings();
    if (this.gunJob && this.gunJob(dt * this.ts)) this.gunJob = null;
    this.arms.step(dt * this.ts);
    this.lens.hurt = Math.max(0, this.lens.hurt - dt * 0.28);
    this.head(dt);
    return this.beat === 'done';
  }

  /** Whoever's mouth is open: what's running out of it. */
  private mouths(m: Man, g: number): void {
    if (m.slaver <= 0 || g <= 0) return;
    if (!m.drool || !m.drool.live) {
      m.droolT -= g * m.slaver;
      if (m.droolT <= 0) {
        m.droolT = 0.25 + Math.random() * 0.5;
        this.hangDrool(m, 0.0011 + 0.0011 * Math.random() * m.slaver, (Math.random() - 0.5) * 0.03);
      }
      return;
    }
    const r = m.drool;
    r.len += g * (0.05 + 0.75 * r.len) * (0.6 + m.slaver);
    if (r.len > 0.2 + 0.12 * Math.sin(m.sway + r.r * 9000) && r.a) {
      // Too long for itself: it lets go of him, and comes down
      Slobber.release(r, 'both');
      r.life = r.t + 0.5;
      m.drool = null;
    }
  }

  /** Put the camera where his head is: what the beat's asked for, and everything on top of it. */
  private head(dt: number): void {
    const p = this.h.player;
    const cam = p.camera;
    // Knocked about: a sprung neck (it goes on the world's time, never quite stopping)
    const s = this.spring;
    const h = Math.min(0.05, dt * Math.max(0.12, this.ts));
    for (const k of ['x', 'y', 'z'] as const) {
      s.v[k] += (-190 * s.p[k] - 17 * s.v[k]) * h;
      s.p[k] += s.v[k] * h;
    }
    this.breathT += dt * (0.5 + 0.5 * this.ts) * (1.6 + 2.4 * this.breath);
    const b = this.breath;
    const bt = this.breathT;
    this.fovKick *= Math.exp(-dt * 2.6);
    this.fov += (this.fovWant - this.fov) * (1 - Math.exp(-dt * 5));
    cam.fov = this.fov + this.fovKick;
    cam.updateProjectionMatrix();
    p.position.set(this.eye.x, 0, this.eye.z);
    p.yaw = this.yaw;
    p.pitch = THREE.MathUtils.clamp(this.pitch, -1.5, 1.5);
    const r = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const f = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.camP
      .copy(this.eye)
      .addScaledVector(r, this.slip.x + 0.004 * b * Math.sin(bt * 0.5))
      .addScaledVector(f, -this.slip.z)
      .add(V(0, this.slip.y + 0.011 * b * Math.sin(bt), 0));
    this.camP.y = Math.max(0.16, this.camP.y);
    cam.position.copy(this.camP);
    cam.rotation.set(
      this.pitch + s.p.x + 0.007 * b * Math.sin(bt + 0.8),
      this.yaw + s.p.y + 0.005 * b * Math.sin(bt * 0.63),
      this.roll + this.slipRoll + s.p.z + 0.006 * b * Math.sin(bt * 0.41),
      'YXZ'
    );
    cam.updateMatrixWorld(true);
  }

  /** Last thing in the frame, everybody posed and the camera where it's drawn from. */
  late(dt: number): void {
    if (this.rising) {
      const r = this.rising;
      r.t += dt * this.ts;
      if (r.t >= 0.7) this.rising = null;
      else this.man('a').e.blendPose(r.from, smooth(r.t / 0.7));
    }
    for (const m of this.men) this.placeSyringe(m);
    const f = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    // His body's own frame: his shoulders go some of the way with his head
    const at = this.camP.clone().addScaledVector(r, -this.slip.x * this.lag).addScaledVector(f, this.slip.z * 0.4).add(V(0, -this.slip.y * 0.5, 0));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch * (this.beat === 'floor' || this.beat === 'up' ? 1 : 0.75) + this.spring.p.x * 0.6, this.yaw + this.spring.p.y * 0.5, (this.roll + this.slipRoll) * 0.45, 'YXZ'));
    // On his back his hips are out along the floor from him, whichever way he's looking
    const lying = this.beat === 'floor';
    this.arms.pose(at, q, lying ? { at: this.camP.clone().add(V(0, -0.16, 0)), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(1.45, Math.PI, 0, 'YXZ')) } : undefined);
    this.lights(dt);
    this.burnt(dt * this.ts);
    this.wet.update(dt * this.ts);
    this.lens.update(dt);
  }
  /** The hallway's lamps, which nobody can see yet: a key over his shoulder, and one behind whoever he's fighting. */
  private lamps: { l: THREE.PointLight; p: THREE.Vector3; c: THREE.Color; i: number; d: number; k: number }[] = [];
  private lights(dt: number): void {
    if (!this.lamps.length) {
      for (const l of this.h.level.lights.hall.slice(0, 2)) this.lamps.push({ l, p: l.position.clone(), c: l.color.clone(), i: l.intensity, d: l.distance, k: l.decay });
      if (this.lamps.length < 2) return;
      this.lamps[0].l.color.set(0xffe6cc);
      this.lamps[1].l.color.set(0xa6d8ff);
      for (const o of this.lamps) {
        o.l.intensity = 0;
        o.l.distance = 5;
        o.l.decay = 1.5;
      }
    }
    const m = this.star;
    if (!m || this.lamps.length < 2) return;
    const [key, rim] = this.lamps;
    const at = m.e.alive ? this.face(m, HEAD_MID) : m.e.boneWorld('Head');
    const d = at.clone().sub(this.camP);
    const far = d.length();
    d.normalize();
    const side = V(d.z, 0, -d.x);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0);
    side.normalize();
    const up = side.clone().cross(d).multiplyScalar(-1).normalize();
    if (up.y < 0) up.negate();
    // (never nearer him than this: at his nose it'd burn him out)
    const kp = at.clone().addScaledVector(d, -Math.max(0.85, Math.min(far, 1.5))).addScaledVector(side, 0.75).addScaledVector(up, 0.55);
    // (nor so low it burns out the floor, once he's off him)
    const close = this.beat === 'tackle' || (this.beat === 'floor' && this.stage !== 'boot');
    kp.y = Math.max(close ? 0.3 : 1, kp.y);
    const rp = at.clone().addScaledVector(d, 0.75).addScaledVector(side, -0.6).addScaledVector(up, 0.6);
    rp.y = Math.max(close ? 0.3 : 0.9, rp.y);
    const k = 1 - Math.exp(-dt * 7);
    key.l.position.lerp(kp, key.l.intensity < 0.05 ? 1 : k);
    rim.l.position.lerp(rp, rim.l.intensity < 0.05 ? 1 : k);
    key.l.intensity += (1.9 - key.l.intensity) * k * 0.5;
    rim.l.intensity += (4.2 - rim.l.intensity) * k * 0.5;
  }
  /** And given back. */
  private lightsBack(): void {
    for (const o of this.lamps) {
      o.l.position.copy(o.p);
      o.l.color.copy(o.c);
      o.l.intensity = o.i;
      o.l.distance = o.d;
      o.l.decay = o.k;
    }
    this.lamps = [];
  }

  /** Whoever's got one: in his right fist, needle out of the bottom of it. */
  private placeSyringe(m: Man): void {
    if (!m.syr) return;
    const w = m.e.boneWorld('Hand_R');
    const k = m.e.boneWorld('Middle1_R');
    const i = m.e.boneWorld('Index1_R');
    const p = m.e.boneWorld('Pinky1_R');
    const down = p.sub(i).normalize();
    const mid = w.lerp(k, 0.82);
    // (held across the palm: a finger's breadth out from the knuckles' line)
    const side = k.clone().sub(m.e.boneWorld('Hand_R')).normalize();
    const palm = side.clone().cross(down).normalize();
    m.syr.quaternion.setFromUnitVectors(V(0, -1, 0), down);
    m.syr.position.copy(mid).addScaledVector(palm, 0.03).addScaledVector(down, 0.17 * m.syr.scale.x);
    m.syr.visible = m.e.root.visible;
  }

  // ================================================================ 1. the doors

  private doBurst(dt: number, g: number): void {
    const t = this.bt;
    const a = this.man('a');
    this.slowTo(1);
    if (this.once('doors')) {
      this.h.audio.doorBreach();
      this.h.audio.kickImpact();
      this.h.shake(0.55);
      this.h.alarm();
      this.stand(a, DOOR.x - 0.1, DOOR.z + 0.5, 0);
      this.start(this.man('b'), null);
      this.breath = 0.2;
    }
    this.openDoors(t / 0.1);
    // They come through it one after another, him in front flat out
    const lead = V(-0.12, 0, 3.75);
    if (t > 0.04) {
      const there = this.sprint(a, lead, g, 8.3, 0.05);
      a.e.setRage(0.35 + 0.65 * smooth((t - 0.5) / 0.4), 0.75, 1);
      if (there) {
        this.go('tackle');
        return;
      }
    }
    if (this.passed(0.3)) this.start(this.man('b'), this.toMark(this.man('b'), 5.4));
    if (this.passed(0.45)) this.start(this.man('c'), this.toMark(this.man('c'), 5.6));
    if (this.passed(0.75)) this.start(this.man('d'), this.toMark(this.man('d'), 4.8));
    if (this.passed(0.35)) this.h.audio.enemyShout(7);
    if (this.passed(0.7)) this.h.audio.enemyScream(0.8);
    // Round to it, and out to meet it, the gun coming up
    const walk = smooth((t - 0.34) / 0.72);
    this.eye.lerpVectors(this.from, V(0, EYE, 1.2), walk);
    this.eye.y = EYE - 0.02 * Math.abs(Math.sin(walk * Math.PI * 2));
    if (t > 0.1) this.look(a.e.headWorld(V(0, 0, 0)), dt, 13, -0.02);
    this.fovWant = 74;
  }

  private openDoors(k: number): void {
    const d = this.h.level.sciDoor;
    const o = smooth(k);
    d.leaves[0].rotation.y = -1.85 * o;
    d.leaves[1].rotation.y = Math.PI + 1.85 * o;
    if (o > 0.5) d.collider.disabled = true;
  }

  // ================================================================ 2. the tackle

  private doTackle(dt: number, g: number): void {
    const a = this.man('a');
    const e = a.e;
    const t = this.bt;
    const T1 = 0.37;
    const T2 = T1 + 0.46;
    this.star = a;
    if (this.once('leap')) {
      this.slowTo(0.15, 20);
      this.h.audio.timeSlow();
      this.h.audio.slowRoar(2.2, 1.2);
      this.web(a, 6);
      a.slaver = 0;
      e.setRun(true);
      this.fovWant = 68;
      e.setGaze(0, 0.1);
    }
    if (t < T1) {
      // Off his feet, arms out for him, all teeth
      const k = t / T1;
      // (up and over the top, and down on to his face: his own head's never lower than Ravi's eyes once he's off the floor)
      const mid = V(THREE.MathUtils.lerp(-0.12, 0.09, smooth(k)), track([[0, 0.95], [0.3, 1.27], [0.62, 1.5], [1, 1.42]], k), THREE.MathUtils.lerp(3.75, 1.98, k));
      const tilt = -0.2 - 0.98 * smooth(k * 1.1);
      this.hang(a, mid, tilt, this.faceYaw(mid, this.eye) * 0.6);
      const w = smooth(k * 1.4);
      e.setRun(k < 0.3);
      e.setWalk(k < 0.3 ? 1 : 0.35);
      e.pose = {
        handR: V(0.5, 1.45, -0.2).lerp(V(0.33, 1.9, -0.3), w),
        handL: V(-0.52, 1.4, -0.15).lerp(V(-0.34, 1.94, -0.24), w),
        palmR: V(-0.7, -0.1, -0.7).normalize(),
        thumbR: V(-0.6, 0.6, 0.5).normalize(),
        palmL: V(0.7, -0.1, -0.7).normalize(),
        thumbL: V(0.6, 0.6, 0.5).normalize(),
        elbow: V(1, -0.2, 0.2),
        curl: 0.2,
        lean: -0.12,
        head: this.gazeAt(a, this.eye, 0.05 * Math.sin(k * 5)),
        liftL: 0.75 * w,
        liftR: 0.2 * w
      };
      e.setRage(1, 0.95, 1);
      e.mash(0, 0, -0.12, 0.35 * Math.sin(t * 120));
      // It's coming off his lips and blowing on ahead of him
      if (Math.random() < g * 70) {
        const at = this.face(a, V((Math.random() - 0.5) * 0.03, 1.54, -0.08), 0.6);
        this.wet.drop(at, V((Math.random() - 0.5) * 0.9, 0.3 + Math.random() * 0.9, -5.2 - Math.random() * 2.4), 0.0009 + 0.0028 * Math.random() ** 2, 'spit', { lens: Math.random() < 0.6 });
      }
      if (this.passed(0.12) || this.passed(0.22)) {
        const at = this.face(a, V(0.012, 1.538, -0.08), 0.9);
        this.wet.fling(at, V(0.4 * (Math.random() - 0.5), 0.5, -5.4), 0.13, { r: 0.0017 });
      }
      this.look(this.face(a, NOSE), dt, 12);
      this.eye.z = THREE.MathUtils.lerp(1.2, 1.12, smooth(k));
      return;
    }
    const kneel = V(0.015, 0, 1.25);
    if (this.once('hit')) {
      a.off.copy(e.position).sub(kneel);
      this.pitch1 = this.pitch;
      // Shoulder into his ribs: the gun out of his hands, and over he goes
      this.slowTo(0.42, 40);
      this.h.audio.kickImpact();
      this.h.audio.punchImpact(false);
      this.h.audio.effortGrunt(1.1);
      this.h.audio.enemyGrunt('strain');
      this.h.shake(1.1);
      this.jolt(0.35, -0.16, 0.4);
      this.fovKick = 13;
      this.fovWant = 80;
      this.h.disarm();
      this.flingGun();
      this.unweb(a);
      e.setRun(false);
      e.setWalk(0);
      e.setKneeling(true);
      this.wet.burst(this.face(a, MOUTH, 0.5), V(0, 0.2, -1), 30, 3, 0.7, 'spit', 1, { lens: 0.4 });
      this.arms.play('r', [locked(key(0, V(0.34, -0.12, -0.36), V(0.1, 0.8, -0.55), V(-0.3, 0, -1), V(0.8, -0.8, 0.2), SH, HAND.open)), locked(key(0.3, V(0.4, 0.06, -0.3), V(0.3, 0.9, -0.2), V(-0.3, 0.1, -1), V(0.9, -0.5, 0.2), SH, HAND.open)), key(0.46, V(0.26, -0.1, -0.36), V(0, 0.8, -0.6), V(-0.6, 0, -0.8), V(0.8, -0.8, 0.2), SH, HAND.open)], 0);
      this.arms.play('l', [locked(key(0, V(-0.3, -0.18, -0.36), V(-0.1, 0.8, -0.55), V(0.3, 0, -1), V(-0.8, -0.8, 0.2), SH.clone().setX(-SH.x), HAND.open)), locked(key(0.3, V(-0.42, 0.0, -0.28), V(-0.3, 0.9, -0.2), V(0.3, 0.1, -1), V(-0.9, -0.5, 0.2), SH.clone().setX(-SH.x), HAND.open)), key(0.46, V(-0.26, -0.12, -0.36), V(0, 0.8, -0.6), V(0.6, 0, -0.8), V(-0.8, -0.8, 0.2), SH.clone().setX(-SH.x), HAND.open)], 0);
    }
    // Over backwards with the man on top of him, nose to nose: the ceiling comes round, the floor comes up
    const k = clamp01((t - T1) / (T2 - T1));
    this.eye.set(0.02 * Math.sin(k * 9), THREE.MathUtils.lerp(EYE, DOWN.y, k * k), THREE.MathUtils.lerp(1.12, DOWN.z, 1 - (1 - k) * (1 - k)));
    this.yaw += wrapAngle(Math.PI - this.yaw) * Math.min(1, g * 8);
    this.pitch = THREE.MathUtils.lerp(this.pitch1, 1.17, smooth(k * 1.1)) + 0.12 * Math.sin(Math.PI * k);
    this.roll = 0.3 * Math.sin(Math.PI * k);
    const { f, r, u } = this.basis();
    e.yaw = 0;
    e.root.rotation.set(track([[0, -1.16], [0.5, -1.4], [1, -0.9]], k), 0, 0.12 * Math.sin(k * 5), 'YXZ');
    e.position.copy(kneel);
    this.pin(a, this.eye.clone().addScaledVector(f, THREE.MathUtils.lerp(0.4, 0.5, k)).addScaledVector(u, -0.05).addScaledVector(r, 0.05 * Math.sin(k * 4)), 0.9);
    e.pose = {
      handR: V(0.36, 1.86, -0.3).lerp(V(0.3, 1.74, -0.5), smooth(k * 2)),
      handL: V(-0.4, 1.9, -0.22).lerp(V(-0.34, 1.7, -0.52), smooth(k * 2)),
      elbow: V(1, 0.1, 0.2),
      curl: 0.4,
      lean: -0.2,
      head: this.gazeAt(a, this.eye, 0.1 * Math.sin(k * 8)),
      liftL: 0.5,
      liftR: 0.3
    };
    e.setRage(0.95, 0.9, 1);
    if (t >= T2) {
      this.h.audio.backLanding();
      this.h.audio.bodyThud(0);
      this.h.audio.knockoutHit(2.2);
      this.h.shake(1.2);
      this.jolt(-0.3, 0.05, -0.2);
      this.lens.shut = 1;
      this.lens.hurt = 0.75;
      this.h.shake(0.9);
      this.slowTo(0.5, 6);
      this.go('floor');
    }
  }

  /** The quad-barrel off across the floor, spinning. */
  private flingGun(): void {
    const g = this.h.gun;
    const cam = this.h.player.camera;
    g.visible = true;
    const from = cam.localToWorld(V(0.16, -0.16, -0.5));
    const to = V(1.35, 0.055, -0.35);
    const q0 = cam.getWorldQuaternion(new THREE.Quaternion());
    const lie = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2 - 0.12, 'YXZ'));
    let t = 0;
    const T = 1.35;
    let knocked = 0;
    this.gunJob = (dt) => {
      t += dt;
      const k = Math.min(1, t / T);
      const go = 1 - Math.pow(1 - k, 2.2);
      g.position.lerpVectors(from, to, go);
      // Up a little, down, one bounce, and it slides
      const air = t < 0.55 ? Math.max(0.055, from.y + 1.4 * t - 4.9 * t * t) : 0.055 + 0.12 * Math.max(0, Math.sin(((t - 0.55) / 0.22) * Math.PI)) * (t < 0.77 ? 1 : 0);
      g.position.y = air;
      const spin = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), 9.5 * go + 0.5);
      const flat = smooth((t - 0.1) / 0.45);
      g.quaternion.copy(q0).slerp(spin.clone().multiply(lie), flat);
      if (t < 0.55) g.rotateX(4 * t * (1 - flat));
      for (const h of [0.52, 0.78]) if (t >= h && t - dt < h && knocked++ < 3) this.h.audio.pistolClatter(1.5);
      return k >= 1;
    };
  }

  // ================================================================ 3. on his back

  /** Knelt over him, all his weight on the syringe: `push` is how far off he's holding it (0 it's in his eye). */
  private straddle(m: Man, push: number): void {
    const e = m.e;
    const j = this.t;
    const shake = 0.5 + 0.8 * (1 - push);
    const wx = (Math.sin(j * 31) * 0.004 + Math.sin(j * 47) * 0.003) * shake;
    const wy = (Math.sin(j * 37 + 1) * 0.004 + Math.sin(j * 53) * 0.002) * shake;
    e.yaw = 0;
    e.root.rotation.set(-0.42, 0, 0, 'YXZ');
    e.position.set(0.015, 0, 1.25);
    const { f, r, u } = this.basis();
    // The needle's point, just off his right eye, and the line of it up to the fist
    this.tip = this.eye.clone().addScaledVector(f, 0.07 + 0.2 * push).addScaledVector(r, 0.02 + wx * 2).addScaledVector(u, 0.012 + wy * 2);
    this.axis = f.clone().multiplyScalar(0.62).addScaledVector(u, 0.56).addScaledVector(r, -0.5).normalize();
    // And his face right behind it
    this.pin(m, this.eye.clone().addScaledVector(f, 0.41 + 0.1 * push + 0.01 * Math.sin(j * 2.3)).addScaledVector(r, 0.075 + 0.012 * Math.sin(j * 1.7) + wx).addScaledVector(u, -0.045 + wy), 0.7);
    const s = this.stab(this.tip, this.axis, r);
    e.pose = {
      handR: this.toBody(e, s.wrist),
      palmR: s.palm,
      thumbR: this.axis,
      handL: this.toBody(e, V(-0.42, 0.07, 0.6)),
      palmL: V(0.1, -1, -0.1).normalize(),
      thumbL: V(0.9, 0.1, 0.3).normalize(),
      elbowR: V(1, 0.3, 0.2),
      elbowL: V(1, 0.1, 0.2),
      curl: 0.92,
      lean: -0.72 + 0.06 * push + wy * 2,
      head: this.gazeAt(m, this.eye, 0.1 * Math.sin(j * 2.4) + wx * 3)
    };
  }
  private pitch1 = 0;
  private tip0 = V(0, 0, 0);
  private axis0 = V(0, 1, 0);
  private tip = V(0, 0, 0);
  private axis = V(0, 1, 0);

  /** Both his hands on the man's wrist. */
  private holdWrist(): void {
    const e = this.man('a').e;
    const grip = (side: 'l' | 'r') => () => {
      const cam = this.h.player.camera;
      const f = cam.getWorldDirection(V(0, 0, 0));
      const r = V(1, 0, 0).applyQuaternion(cam.quaternion);
      const u = V(0, 1, 0).applyQuaternion(cam.quaternion);
      const w = e.boneWorld('Hand_R');
      const d = e.boneWorld('LowerArm_R').sub(w).normalize();
      const s = side === 'r' ? 1 : -1;
      const at = w.addScaledVector(d, side === 'r' ? 0.05 : 0.135);
      const palm = r.clone().multiplyScalar(-s).addScaledVector(d, -d.dot(r) * -s).normalize();
      const along = u.clone().multiplyScalar(0.8).addScaledVector(f, 0.45).addScaledVector(r, -0.3 * s);
      along.addScaledVector(d, -along.dot(d) * 0.85).addScaledVector(palm, -along.dot(palm)).normalize();
      return { p: at.addScaledVector(palm, -0.052).addScaledVector(along, -0.082), along, palm, pole: V(0.8 * s, -1, 0.1), shape: HAND_HOOK };
    };
    this.arms.grab('r', grip('r'), 0.12);
    this.arms.grab('l', grip('l'), 0.16);
  }

  private bracing = 0;
  /** A hand flat on the front of each of the man's shoulders, fingers up over the top of them, holding the weight of him off. */
  private holdShoulders(): void {
    const e = this.man('a').e;
    this.bracing = 0;
    const grip = (side: 'l' | 'r') => () => {
      const cam = this.h.player.camera;
      const r = V(1, 0, 0).applyQuaternion(cam.quaternion);
      const A = e.boneWorld('UpperArm_R');
      const B = e.boneWorld('UpperArm_L');
      // (his chest's own frame, whichever way it's leaning: across him, up him, and out of the front of him)
      const across = A.clone().sub(B).normalize();
      const up = e.boneWorld('Neck').sub(e.boneWorld('Chest'));
      up.addScaledVector(across, -up.dot(across)).normalize();
      const front = up.clone().cross(across).normalize();
      const s = side === 'r' ? 1 : -1;
      // (they're face to face: Ravi's right hand's on the shoulder that's to Ravi's right)
      const mine = A.clone().sub(B).dot(r) * s > 0 ? A : B;
      const inward = mine === A ? across.clone().negate() : across.clone();
      const j = this.t;
      const give = 0.004 * Math.sin(j * 29 + s) + 0.003 * Math.sin(j * 43);
      // (his arms come down past Ravi's either side as he drops in close: in from the points of them then, by his collar)
      const c = (this.bracing += ((this.stage === 'close' || this.stage === 'butt' ? 1 : 0) - this.bracing) * 0.05);
      const at = mine.clone().addScaledVector(front, 0.078 + 0.03 * c + give).addScaledVector(inward, 0.022 + 0.035 * c).addScaledVector(up, -0.012 + 0.02 * c);
      const palm = front.clone().negate().addScaledVector(inward, 0.16).normalize();
      const along = up.clone().addScaledVector(inward, -0.3);
      along.addScaledVector(palm, -along.dot(palm)).normalize();
      return { p: at.addScaledVector(palm, -0.03).addScaledVector(along, -0.082), along, palm, pole: V(0.95 * s, -0.8, 0.15), shape: HAND_BRACE };
    };
    this.arms.grab('r', grip('r'), 0.22);
    this.arms.grab('l', grip('l'), 0.26);
  }

  /** One good heave against it. */
  private shoved = false;
  private mashT = 0;
  private shove(): void {
    this.shoved = true;
    this.push = Math.min(1, this.push + 0.082 * (this.push > 0.8 ? 0.8 : 1));
    this.jolt(0.02, (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.07);
    if (--this.strain <= 0) {
      this.strain = 5;
      this.h.audio.effortGrunt(0.65);
    } else this.h.audio.scuff();
  }

  private doFloor(dt: number, g: number): void {
    const a = this.man('a');
    const e = a.e;
    if (this.once('in')) {
      this.stage = 'daze';
      this.star = a;
      this.push = 0.44;
      e.setKneeling(true);
      this.arms.off();
      this.breath = 1;
      a.slaver = 0;
    }
    const st = this.bt - this.fp;
    this.fovWant = 66;
    const shutWas = this.stage === 'daze' ? Math.max(0, 1 - this.rt / 0.75) : 0;
    this.lens.shut = Math.max(shutWas, 0);
    if (this.stage === 'daze' || this.stage === 'mash' || this.stage === 'drive') this.eye.lerp(DOWN, Math.min(1, dt * 9));
    this.yaw += wrapAngle(Math.PI - this.yaw) * Math.min(1, dt * 8);
    this.roll *= 1 - Math.min(1, dt * 5);

    if (this.stage === 'daze' || this.stage === 'mash') {
      this.pitch += (1.17 - this.pitch) * Math.min(1, dt * 7);
      this.straddle(a, this.push);
      e.setRage(0.5 + 0.12 * Math.sin(this.t * 6), 0.95, 1);
      e.setGaze(0, -0.35);
      if (this.stage === 'daze' && this.rt > 0.16 && this.once('grab')) this.holdWrist();
      if (this.stage === 'daze' && this.rt > 0.62) {
        this.stage = 'mash';
        this.shoved = false;
        this.mashT = 0;
        a.slaver = 1.6;
        a.droolT = 0;
        this.web(a, 5);
        this.ask('HOLD HIM OFF', {
          mash: true,
          slow: 0.6,
          ok: () => {},
          miss: () => {}
        });
      }
      if (this.stage === 'mash') {
        // It comes down on him, harder the longer it goes on, in heaves
        const surge = 1 + 0.9 * Math.max(0, Math.sin(this.rt * 2.7));
        // (hardly at all till he's found the key, up to a point)
        this.mashT += dt;
        const lean = this.shoved ? 1 : 0.12 + 0.88 * smooth((this.mashT - 2.6) / 0.8);
        this.push -= dt * (0.17 + 0.05 * Math.min(1, this.rt / 6)) * surge * lean;
        this.bar.style.width = `${Math.round(100 * clamp01(this.push))}%`;
        this.h.shake(0.12 * (1 - this.push));
        this.lens.hurt = Math.max(this.lens.hurt, 0.5 * (1 - this.push));
        this.heart -= dt;
        if (this.heart <= 0) {
          this.heart = 0.5 + 0.4 * this.push;
          this.h.audio.heartbeat();
          if (Math.random() < 0.6) this.h.audio.slaver();
        }
        // The drool: on to his face
        if (a.drool?.live && a.drool.a) this.droolOnLens(a);
        // A bead of what's in it, at the needle's end, and off
        if (Math.random() < g * 2.2) this.wet.drop(this.tip, V(0, -0.05, 0), 0.0021, 'serum', { lens: true });
        if (this.push <= 0.01) {
          this.answer(false);
          this.lose(a);
          return;
        }
        if (this.push >= 0.995) {
          this.answer(true);
          this.part('drive');
          this.tip0.copy(this.tip);
          this.axis0.copy(this.axis);
          this.slowTo(0.85, 14);
          this.h.audio.enemyScream(0.9);
          this.h.audio.effortGrunt(1);
          this.unweb(a);
          this.holdShoulders();
        }
      }
      return;
    }

    const face0 = (f: number, r: number, u: number): THREE.Vector3 => {
      const b = this.basis();
      return this.eye.clone().addScaledVector(b.f, f).addScaledVector(b.r, r).addScaledVector(b.u, u);
    };
    if (this.stage === 'drive') {
      // Wrenched up out of his hands, and down with all of him behind it
      const up = smooth(st / 0.26);
      const down = Math.pow(clamp01((st - 0.32) / 0.2), 1.6);
      const L = THREE.MathUtils.lerp;
      e.position.set(0.015, 0, 1.25);
      e.root.rotation.set(L(L(-0.42, -0.12, up), -0.5, down), 0, 0, 'YXZ');
      const { r } = this.basis();
      this.tip = this.tip0.clone().lerp(face0(0.66, -0.12, 0.36), up).lerp(STUCK, down);
      const b = this.basis();
      const high = b.f.clone().multiplyScalar(0.55).addScaledVector(b.u, 0.8).addScaledVector(b.r, -0.2).normalize();
      this.axis = this.axis0.clone().lerp(high, up).lerp(STUCK_AXIS, down).normalize();
      this.pin(a, face0(L(L(0.5, 0.74, up), 0.44, down), L(0.07, 0, up), L(L(-0.045, 0.02, up), -0.03, down)), 0.7);
      const s = this.stab(this.tip, this.axis, r);
      e.pose = {
        handR: this.toBody(e, s.wrist),
        palmR: s.palm,
        thumbR: this.axis,
        handL: this.toBody(e, V(-0.42, 0.07, 0.6)).lerp(V(-0.32, 1.35, -0.42), up * (1 - down)),
        palmL: V(0.2, -1, -0.1).normalize(),
        thumbL: V(0.9, 0.1, 0.3).normalize(),
        elbowR: V(1, 0.2, 0.3),
        elbowL: V(1, 0.1, 0.2),
        curl: 0.95,
        lean: L(L(-0.72, -0.3, up), -0.8, down),
        head: this.gazeAt(a, this.eye)
      };
      e.setRage(0.95, 0.85, 1);
      e.setGaze(0, 0);
      this.pitch += (1.17 - this.pitch) * Math.min(1, dt * 6);
      if (st > 0.39 && this.once('twist')) {
        this.h.audio.timeSlow();
        this.web(a, 5);
        this.ask('MOVE YOUR HEAD', {
          slow: 0.045,
          hold: this.fp + 0.475,
          win: 3,
          ok: () => {
            this.at0.dodged = this.bt;
            this.slowTo(0.3, 20);
          },
          miss: () => this.lose(a)
        });
      }
      const dg = this.at0.dodged;
      if (dg !== undefined) {
        const k = smooth((this.bt - dg) / 0.06);
        // (to his right: the needle goes in where his eye was)
        this.slip.x = 0.19 * k;
        this.slipRoll = -0.42 * k;
        if (st > 0.52 && this.once('floorhit')) {
          this.h.audio.needleSnap();
          this.h.audio.punchImpact(false);
          this.h.shake(0.6);
          this.slowTo(0.09, 30);
          this.stickNeedle(a, STUCK);
          // (that's where his head is now)
          this.eye.x -= this.slip.x;
          this.floorX = this.eye.x;
          this.slip.x = 0;
          this.part('close');
        }
      }
      return;
    }

    if (this.stage === 'close') {
      // All his weight's gone past him: the needle stood in the floor by his ear, and his face is right there
      const sr = this.rt - this.sr;
      const j = this.t;
      e.position.set(0.0, 0, 1.25);
      e.root.rotation.set(-0.5, 0, 0, 'YXZ');
      const near = V(this.floorX + 0.015 + 0.006 * Math.sin(j * 2), 0.655 + 0.008 * Math.sin(j * 1.6), 0.47);
      this.pin(a, near, 0.3);
      const s = this.stab(STUCK, STUCK_AXIS, V(-1, 0, 0));
      e.pose = {
        // (let go of it: both hands down on the floor, wide either side of Ravi's head, all his weight on Ravi's)
        handR: this.toBody(e, s.wrist.clone().lerp(PLANT_R(this.floorX), smooth(sr / 0.45))),
        palmR: s.palm.clone().lerp(V(0, -1, 0), smooth(sr / 0.45)).normalize(),
        thumbR: STUCK_AXIS.clone().lerp(V(-1, 0, 0), smooth(sr / 0.45)).normalize(),
        handL: this.toBody(e, V(-0.5, 0.07, 0.6).lerp(PLANT_L(this.floorX), smooth(sr / 0.45))),
        palmL: V(0, -1, 0),
        thumbL: V(1, 0, 0),
        elbow: V(1, 0.6, 0.2),
        curl: 0.85 - 0.5 * smooth(sr / 0.45),
        lean: -0.85,
        head: this.gazeAt(a, this.camP, 0.12 * Math.sin(j * 1.3))
      };
      e.setRage(0.5 + 0.1 * Math.sin(j * 7), 0.8, 1);
      e.setGaze(0, 0);
      a.slaver = 2.2;
      // A look at how near that was, and back up to him
      if (sr < 0.6) this.look(STUCK.clone().add(V(0, 0.13, 0.02)), dt, 16);
      else this.look(this.face(a, NOSE), dt, 11);
      this.slipRoll += ((sr < 0.6 ? -0.3 : 0.05) - this.slipRoll) * Math.min(1, dt * 6);
      if (a.drool?.live && a.drool.a && sr > 0.9) this.droolOnLens(a);
      if (sr > 1.15 && this.once('ask')) {
        this.h.audio.slaver();
        this.web(a, 5);
        this.ask('HEADBUTT', {
          slow: 0.09,
          hold: this.bt + 0.12,
          win: 3,
          ok: () => {
            this.part('butt');
            this.butt.copy(this.face(a, NOSE)).sub(this.eye);
            this.slowTo(0.4, 24);
            this.h.audio.effortGrunt(1);
          },
          miss: () => {
            // A fist in the face for his trouble, and the same again
            this.hurt(V(0.3, 0.1, 0), a);
            if (this.lost) return;
            delete this.at0.ask;
            this.slowTo(0.12, 3);
            this.sr = this.rt - 0.4;
          }
        });
      }
      return;
    }

    if (this.stage === 'butt') {
      // Up off the floor with it, forehead first
      const T = 0.075;
      const k = clamp01(st / T);
      const n = this.butt.clone();
      const reach = Math.max(0, n.length() - 0.15);
      n.normalize();
      const u = st - T;
      const out = k < 1 ? k * k : Math.max(0, 1 - smooth((u - 0.06) / 0.3));
      this.eye.set(this.floorX, DOWN.y, DOWN.z).addScaledVector(n, reach * out);
      const b = smooth((u - 0.03) / 0.36);
      const L = THREE.MathUtils.lerp;
      e.position.set(0, 0, 1.25);
      e.root.rotation.set(L(-0.5, 0.02, b), 0, 0, 'YXZ');
      this.pin(a, V(this.floorX + 0.015, 0.655, 0.47).lerp(V(-0.17, 1.06, 1.0), b), 0.6);
      e.pose = {
        handR: this.toBody(e, PLANT_R(this.floorX)).lerp(this.toBody(e, this.face(a, V(0.05, 1.5, -0.17))), b),
        handL: this.toBody(e, PLANT_L(this.floorX)).lerp(this.toBody(e, this.face(a, V(-0.06, 1.47, -0.18))), b),
        elbow: V(L(1, 0.8, b), L(0.6, -1, b), L(0.2, 0, b)),
        curl: 0.5,
        lean: L(-0.85, -0.1, b),
        head: this.gazeAt(a, this.eye)
      };
      if (st >= T && this.once('crack')) {
        this.strike(a, 'butt');
        this.slowTo(0.032, 60);
        this.h.audio.slowBlow(1.1);
        this.h.audio.punchImpact(true);
        this.h.audio.neckCrack();
        this.h.shake(1);
        this.jolt(0.12, 0, 0.05);
        this.fovKick = 14;
        this.fovWant = 78;
        a.slaver = 0;
        this.unweb(a);
        if (a.drool) a.drool.gone = 1e-5;
        const up = V(0.1, 0.5, 0.5);
        this.spray(a, up, 0.9, { blood: 0.8, ropes: 6, lens: 0.1, tooth: 1 });
        const nose = this.face(a, V(0, 1.572, -0.095));
        this.wet.burst(nose, V(0, -0.5, -0.4), 60, 1.5, 1.5, 'blood', 1.15, { lens: 0.25 });
        this.sweat(a, up, 50);
      }
      if (u < 0) {
        e.setRage(0.6, 1.2, 0.4);
        return;
      }
      if (u > 0.06) this.slowTo(0.2, 5);
      // Shoved off by the shoulders as he goes, and let go of once he's out at the end of Ravi's
      // arms: they come down either side of him, out of the way (never left stuck up in the air)
      if (u > 0.13 && this.once('letgo')) {
        const down = key(0.16, V(0.36, -0.36, -0.2), V(0.12, 0.35, -0.93), V(-0.35, -0.9, -0.2), V(1, -0.3, 0.4), SH, HAND.relaxed);
        this.arms.play('r', [down], 0.1);
        this.arms.play('l', [mirrorKey(down)], 0.1);
      }
      // His head goes back, and he goes after it: up off him, hands to his face
      this.struck(a, g);
      this.slipRoll *= 1 - Math.min(1, dt * 3);
      this.look(this.face(a, NOSE), dt, 5);
      if (u > 0.36) {
        this.part('boot');
        this.slowTo(0.45, 14);
        this.arms.play('r', [guardR(0), locked(key(0.3, V(0.42, -0.34, 0.02), V(0.3, -0.2, -0.9), V(0, -1, 0), V(1, 0, 0.3), SH, HAND.open))], 0.15);
        this.arms.play('l', [guardL(0), mirrorKey(locked(key(0.3, V(0.42, -0.34, 0.02), V(0.3, -0.2, -0.9), V(0, -1, 0), V(1, 0, 0.3), SH, HAND.open)))], 0.15);
        // Both knees to his chest, and both boots out (hung off his hips along the floor: 0 is straight up)
        const legs: LegKeys = {
          at: V(0.1, -0.44, -0.05),
          hip: [nk(0, -1.3), nk(0.13, 0.12, 'out'), nk(0.2, 0.08), nk(0.27, -0.72, 'in'), nk(0.42, -0.8, 'out'), nk(0.8, -1.4)],
          turn: [nk(0, 0), nk(0.8, 0)],
          knee: [nk(0, 0.6), nk(0.13, 1.85, 'out'), nk(0.2, 1.8), nk(0.27, 0.15, 'in'), nk(0.42, 0.1), nk(0.8, 0.6)]
        };
        this.arms.kick('r', legs, 0.8);
        this.arms.kick('l', { ...legs, at: V(-0.1, -0.44, -0.05) }, 0.8);
      }
      return;
    }

    if (this.stage === 'boot') {
      this.eye.lerp(V(this.floorX, DOWN.y + 0.03, DOWN.z), Math.min(1, g * 8));
      this.slipRoll *= 1 - Math.min(1, dt * 5);
      this.fovWant = 80;
      if (st < 0.25) {
        this.struck(a, g);
        e.bleed(1);
        e.position.set(0, 0, 1.25);
        e.root.rotation.set(0.02, 0, 0, 'YXZ');
        this.pin(a, V(-0.17, 1.08, 1.02).lerp(V(-0.05, 1.12, 1.5), smooth(st / 0.25)), 0.6);
        this.look(this.face(a, V(0, 1.45, 0)), dt, 6);
        return;
      }
      if (this.once('off')) {
        this.slowTo(0.12, 40);
        this.h.audio.slowBlow(1);
        this.h.audio.kickImpact();
        this.h.audio.effortGrunt(1.2);
        this.h.shake(0.7);
        this.jolt(-0.12, 0, 0);
        this.fovKick = 12;
        a.hit = null;
        a.off.set(0, 0, 0);
        e.mash(0, 0, 0.25, 0);
        this.spray(a, V(0.05, 0.4, -0.9), 0.8, { blood: 0.7, ropes: 5, lens: 0.2 });
        // Both soles flat on the front of him
        this.kickedOff(a);
      }
      this.look(e.boneWorld('Chest'), dt, 5);
      if (st > 0.36) this.slowTo(0.4, 4);
      if (st > 0.56) this.go('up');
    }
  }
  private floorX = 0;
  private butt = V(0, 0, 0);

  /** The syringe left stood in the floor, broken, bleeding purple. */
  private stickNeedle(a: Man, at: THREE.Vector3): void {
    if (!a.syr) return;
    const s = a.syr;
    a.syr = null;
    s.position.copy(at).add(V(0, -0.03, 0));
    s.quaternion.setFromUnitVectors(V(0, 1, 0), STUCK_AXIS);
    this.stuck = s;
    for (let i = 0; i < 2; i++) this.wet.burst(at.clone().add(V(0, 0.02, 0)), V(0.2, 0.9, 0.1), 34, 1.6, 1.5, 'serum', 1.2);
    for (let i = 0; i < 4; i++) this.wet.fling(at.clone().add(V(0, 0.03, 0)), V((Math.random() - 0.5) * 2.2, 1.3 + Math.random(), (Math.random() - 0.5) * 2.2), 0.08, { kind: 'serum', r: 0.0015 });
  }

  /** The end of it down as far as his face: it's on him. */
  private droolOnLens(m: Man): void {
    const r = m.drool!;
    const end = r.n[r.n.length - 1].p;
    const l = this.h.player.camera.worldToLocal(end.clone());
    if (l.z < -0.11 || !r.a) return;
    Slobber.release(r, 'both');
    r.gone = 1e-5;
    m.drool = null;
    m.droolT = 0.2;
    const k = Math.tan(THREE.MathUtils.degToRad(this.fov / 2)) * Math.max(0.05, -l.z);
    this.lens.hit(THREE.MathUtils.clamp(0.5 + l.x / (2 * k * this.h.player.camera.aspect), 0.12, 0.88), THREE.MathUtils.clamp(0.5 - l.y / (2 * k), 0.12, 0.8), 1.5 + Math.random() * 0.8, 'spit');
    this.h.audio.spitSplat(1.2, true);
  }

  /** Off Ravi's feet and across the room, limp, on to his back; there he stays, for now. */
  private kickedOff(m: Man): void {
    this.topple(m, LANDS.clone().add(V(0.75, 0, 0)).sub(m.e.boneWorld('Spine')), 7.8, 3.5, 1.1);
    m.e.unleash(0.9, 13);
  }

  /** The first of them, out of the heap he landed in: the same man, lying just as he is, who can get up. */
  private comeTo(m: Man): { at: THREE.Vector3; yaw: number } {
    const old = m.e;
    const hips = old.boneWorld('Hips');
    const up = old.boneWorld('Head').sub(hips).setY(0);
    const at = { at: hips.clone().setY(0.14), yaw: up.lengthSq() > 0.01 ? Math.atan2(up.x, up.z) : this.faceYaw(LANDS, RING) };
    const from = old.snapshotPose();
    const e = this.again;
    old.removeCorpse();
    m.e = e;
    m.off.set(0, 0, 0);
    m.hit = null;
    m.falling = false;
    e.root.visible = true;
    e.bleed(1);
    if (from) this.rising = { from, t: 0 };
    return at;
  }

  /** Back on his feet, holding his face, swaying. */
  private staggerUp(m: Man): Job {
    const yaw = this.faceYaw(LANDS, RING);
    let lay: { at: THREE.Vector3; yaw: number } | null = null;
    return () => {
      const s = m.jt;
      if (s < 0) return false;
      if (!m.e.alive) lay = this.comeTo(m);
      const k = smooth(s / 0.9);
      const e = m.e;
      const mid = LANDS.clone();
      if (lay) mid.lerpVectors(lay.at, LANDS, k);
      mid.x += 0.03 * Math.sin(s * 3) * k;
      mid.y = THREE.MathUtils.lerp(0.14, 0.95 - 0.16 * Math.sin(Math.PI * k), k);
      const y0 = lay ? yaw + wrapAngle(lay.yaw - yaw) * (1 - k) : yaw;
      this.hang(m, mid, 1.5 * (1 - smooth(s / 0.7)), y0, 0.09 * Math.sin(s * 2.3) * k);
      e.pose = {
        handR: V(0.16, 1.18, -0.24).lerp(V(0.03, 1.56, -0.2), k),
        handL: V(-0.02, 1.6, -0.2).lerp(V(-0.42, 1.2, -0.28), k),
        palmR: V(0.2, 0.2, 1).normalize(),
        thumbR: V(-0.6, 0.7, 0).normalize(),
        elbow: V(1, -0.6, 0.1),
        curl: 0.4,
        lean: -0.62 * Math.sin(Math.PI * k) - 0.26,
        crouch: 0.75 * Math.sin(Math.PI * k) + 0.16 * k,
        stance: 0.6 * k,
        head: new THREE.Euler(-0.18 + 0.1 * Math.sin(s * 2), 0.16 * Math.sin(s * 1.3), 0.12 * Math.sin(s * 1.9))
      };
      e.setRage(0.28, 0.55, 0.8);
      e.bleed(1);
      e.mash(0, 0, 0.15, 0);
      return false;
    };
  }

  // ================================================================ 4. up

  private doUp(dt: number, _g: number): void {
    const t = this.bt;
    if (this.once('in')) {
      this.slowTo(0.9, 5);
      this.h.audio.effortGrunt(0.9);
      this.arms.noLegs();
      this.breath = 1;
      this.fovWant = 74;
      // His left hand down flat on the floor, to push up off
      this.arms.grab('l', () => ({ p: V(0.46, 0.085, 0.66), along: V(0.5, -0.12, 0.86).normalize(), palm: V(0, -1, 0), pole: V(-1, 0.2, 0.5), shape: HAND_OPEN }), 0.18);
      this.arms.play('r', [guardR(0), guardR(3)], 0.3);
      for (const m of this.men) if (m.name !== 'a' && !m.job) this.start(m, this.toMark(m, 5));
    }
    const T = 1.2;
    const k = clamp01(t / T);
    // Over on his left side, up on the arm, a knee, and stood
    this.eye.set(
      track([[0, this.floorX], [0.32, 0.12], [0.62, 0.14], [1, 0]], k),
      track([[0, DOWN.y], [0.18, 0.34], [0.42, 0.7], [0.66, 1.02], [1, EYE]], k),
      track([[0, DOWN.z], [0.32, 0.52], [0.62, 0.98], [1, RING.z]], k)
    );
    this.pitch = track([[0, this.pitchFrom(1.0)], [0.26, 0.12], [0.5, -0.42], [0.74, -0.24], [1, -0.02]], k);
    this.roll = track([[0, 0], [0.3, 0.5], [0.6, 0.22], [1, 0]], k);
    const want = this.faceYaw(RING, V(0.3, 0, 5));
    this.yaw = Math.PI + wrapAngle(want - Math.PI) * smooth(k) + track([[0, 0], [0.4, 0.3], [0.8, -0.1], [1, 0]], k);
    this.slip.multiplyScalar(1 - Math.min(1, dt * 6));
    this.slipRoll *= 1 - Math.min(1, dt * 6);
    // His eyes going in and out
    this.lens.shut = 0.55 * Math.max(0, Math.sin(k * Math.PI * 3)) * (1 - k);
    if (this.passed(0.26)) this.h.audio.scuff();
    if (this.passed(0.62)) {
      this.h.audio.scuff();
      this.h.audio.effortGrunt(0.7);
    }
    if (k > 0.55 && this.once('hands')) this.arms.play('l', [guardL(0), guardL(3)], 0.28);
    if (this.passed(0.7)) this.h.audio.enemyShout(3);
    if (k >= 1) {
      this.lens.shut = 0;
      this.go('hook');
    }
  }
  private pitch0: number | null = null;
  private pitchFrom(d: number): number {
    if (this.bt - this.gdt <= 0 || this.pitch0 === null) this.pitch0 = this.pitch || d;
    return this.pitch0;
  }

  /** He's caught one: his head goes with it, blood on his eyes, and the third puts him down for good. */
  private hurt(way: THREE.Vector3, by: Man): void {
    this.hits++;
    this.slowTo(1, 60);
    this.h.audio.punchImpact(true);
    this.h.audio.knockoutHit(1.7);
    this.h.audio.groan(0.8);
    this.h.shake(1.3);
    this.jolt(way.x, way.y, way.z);
    this.lens.hurt = 1;
    this.fovKick = 10;
    for (let i = 0; i < 3; i++) this.smear(Math.random(), Math.random() * 0.8, 0.9 + Math.random() * 1.3);
    for (let i = 0; i < 4; i++) this.lens.hit(Math.random(), Math.random() * 0.7, 0.5 + Math.random() * 0.6, 'spit');
    const p = this.h.player;
    p.health = Math.max(1, p.health - 1);
    if (this.hits >= 3) this.lose(by);
  }

  /** Blood on his eyes: kept to the edges of what he can see, the middle's where it's all happening. */
  private smear(x: number, y: number, size: number): void {
    const d = Math.hypot((x - 0.5) * 1.6, y - 0.5) || 1;
    const out = Math.max(1, 0.5 / d);
    this.lens.hit(THREE.MathUtils.clamp(0.5 + (x - 0.5) * out, 0.03, 0.97), THREE.MathUtils.clamp(0.5 + (y - 0.5) * out, 0.03, 0.9), size * 0.72, 'blood');
  }

  /** The syringe is in him. */
  private lose(by: Man): void {
    if (this.lost) return;
    this.lost = true;
    this.star = by;
    this.lens.shut = 0;
    this.lens.hurt = 0;
    this.lens.clear();
    this.ui.classList.remove('on');
    this.asked = null;
    this.slowTo(1, 60);
    this.ts = 1;
    this.arms.off();
    this.arms.noLegs();
    this.arms.pose(this.camP, new THREE.Quaternion());
    this.unweb(by);
    // Everybody on their feet where they are, him in front with his hand out
    const at = V(this.eye.x, 0, this.eye.z);
    if (this.eye.y < 1) at.z = 0.9;
    for (const m of this.men) {
      m.slaver = 0;
      m.drool = null;
      if (!m.e.alive || m === by) continue;
      if (m.job) continue;
      this.start(m, this.toMark(m, 5));
    }
    by.job = null;
    by.hit = null;
    by.e.setKneeling(false);
    by.e.setRun(false);
    by.e.setWalk(0);
    by.e.mash(0, 0, 0, 0);
    const d = by.e.position.clone().sub(at).setY(0);
    if (d.length() < 0.2) d.set(0, 0, 1);
    d.normalize();
    this.stand(by, at.x + d.x * 0.85, at.z + d.z * 0.85, Math.atan2(d.x, d.z));
    by.e.setRage(0.3, 0.8, 0.2, 0.9);
    if (by.syr) by.syr.visible = false;
    by.syr = null;
    this.wet.clear();
    this.h.lose(by.e, at);
  }

  // ================================================================ 5. he sways, and hooks him

  /** The scientist's big right hand, `w` wound up, `s` through (0..1, his body's frame). */
  private haymaker(m: Man, w: number, s: number): void {
    const path = LabBrawl.swing;
    const p = FIST_R.clone().lerp(path.getPoint(0), w);
    if (s > 0) p.copy(path.getPoint(clamp01(s)));
    const tw = -0.62 * w + 1.5 * smooth(s);
    const round = smooth(s);
    m.e.setRun(false);
    m.e.setWalk(0);
    m.e.pose = {
      handR: p,
      palmR: V(-0.6, -0.8, 0).lerp(V(0.25, -1, 0.1), round).normalize(),
      thumbR: V(-0.2, 0.5, 0.8).lerp(V(-0.55, 0.15, 0.85), round).normalize(),
      handL: FIST_L.clone().lerp(V(-0.3, 1.25, -0.12), Math.max(w * 0.4, round)),
      palmL: V(1, 0, 0.1),
      thumbL: V(0, 0.5, 0.86),
      elbowR: V(1, 0.15 + 0.35 * round, 0.2),
      elbowL: V(0.6, -1, 0.1),
      curl: 2,
      lean: -0.1 - 0.16 * round,
      stance: 0.7,
      crouch: 0.14 + 0.06 * round,
      twist: tw,
      shift: V(-0.05 * round, 0, -0.05 * round),
      head: new THREE.Euler(-0.04, -0.1 * w + 0.45 * round, 0.06 - 0.2 * round)
    };
  }
  private static swing = new THREE.CatmullRomCurve3([V(0.5, 1.46, 0.16), V(0.56, 1.52, -0.22), V(0.34, 1.57, -0.56), V(0.0, 1.57, -0.68), V(-0.34, 1.5, -0.56), V(-0.5, 1.36, -0.28)], false, 'centripetal');

  private doHook(dt: number, g: number): void {
    const m = this.man('b');
    const e = m.e;
    const t = this.bt;
    this.star = m;
    if (this.once('in')) {
      this.lag = 0.45;
      this.slowTo(1, 10);
      this.start(m, null);
      m.hit = null;
      e.mash(0, 0, 0, 0);
      this.breath = 0.8;
      this.fovWant = 74;
      this.h.audio.enemyShout(2);
      // (the first of them gets up again while he's busy)
      const a = this.man('a');
      this.start(a, this.staggerUp(a));
      a.jt = -2.2;
    }
    const dir = m.mark.clone().sub(RING).setY(0).normalize();
    const at = RING.clone().addScaledVector(dir, 0.8);
    this.eye.lerp(V(RING.x, EYE, RING.z), Math.min(1, dt * 6));
    const L0 = 0.5; // wound up by
    const S0 = 0.74; // starts to swing
    const S1 = 0.93; // it'd be there
    const da = this.at0.dodge;
    const pn = this.at0.punch;

    // ---- He comes in
    if (this.stage === '') {
      const far = !this.sprint(m, at, g, 4.4, 0.03);
      this.turn(m, this.faceYaw(e.position, RING), g, 14);
      if (!far || t > 0.42) {
        const w = smooth((t - 0.22) / (L0 - 0.22));
        const s = clamp01((t - S0) / (S1 - S0)) * 0.6 + clamp01((t - S1) / 0.12) * 0.4;
        if (!far) this.haymaker(m, w, s);
        e.setRage(0.3 + 0.7 * smooth((t - 0.45) / 0.2), 0.7, 1);
      } else this.sprintGuard(m);
      this.look(e.headWorld(V(0, 0, 0)).lerp(e.boneWorld('Hand_R'), 0.3 * smooth((t - L0) / 0.3)), dt, 8);
      if (this.passed(0.55)) {
        this.h.audio.enemyGrunt('strain');
        this.web(m, 5);
      }
      if (t > S0 + 0.07 && this.once('askDodge')) {
        this.h.audio.timeSlow();
        this.h.audio.slowRoar(1.4, 0.9);
        this.ask('DODGE', {
          slow: 0.045,
          hold: S1 - 0.035,
          win: 3,
          ok: () => {
            this.at0.dodge = this.bt;
            this.stage = 'sway';
            this.slowTo(0.15, 24);
            this.h.audio.fistPast(0.4);
            this.h.audio.effortGrunt(0.5);
          },
          miss: () => {
            this.stage = 'caught';
            this.fp = this.bt;
            this.slowTo(1, 40);
          }
        });
      }
      return;
    }

    // ---- Didn't move: it lands, and he gets ready to do it again
    if (this.stage === 'caught') {
      const u = t - this.fp;
      const s = clamp01((t - S0) / (S1 - S0)) * 0.6 + clamp01((t - S1) / 0.12) * 0.4;
      this.haymaker(m, 1, Math.min(1, s + u));
      if (u > 0.04 && this.once('caughtIt')) this.hurt(V(-0.05, -0.62, -0.45), m);
      if (this.lost) return;
      if (u > 0.35) {
        const back = RING.clone().addScaledVector(dir, 1.9);
        e.position.lerp(back, Math.min(1, g * 5));
        this.guard(m);
        this.look(e.headWorld(V(0, 0, 0)), dt, 6);
      }
      if (u > 1.1) {
        this.unweb(m);
        this.go('hook');
        this.at0.in = 0;
      }
      return;
    }

    // ---- Back from it: the fist goes across in front of his nose
    if (this.stage === 'sway' && da !== undefined) {
      const u = t - da;
      const s = clamp01((t - S0) / (S1 - S0)) * 0.6 + clamp01((t - S1) / 0.14) * 0.4;
      const out = smooth(u / 0.085) * (1 - 0.8 * smooth((u - 0.2) / 0.16));
      this.slip.set(0.05 * out, -0.07 * out, 0.27 * out);
      this.slipRoll = -0.24 * out;
      const over = smooth((u - 0.24) / 0.12);
      this.haymaker(m, 1, s);
      // It's gone past, and taken him with it: he looks back round, and sees
      const p = e.pose!;
      if (over > 0) {
        const h = this.gazeAt(m, this.eye, -0.1);
        p.head = new THREE.Euler(0.02 * (1 - over) + h.x * over, 0.3 * (1 - over) + h.y * over, -0.1, 'YXZ');
      }
      p.twist = THREE.MathUtils.lerp(p.twist ?? 0, 0.5, over);
      e.setRage(THREE.MathUtils.lerp(0.85, 0.4, over), 0.75 + 0.75 * over, 1 - over);
      const fist = e.boneWorld('Hand_R');
      this.look(e.headWorld(V(0, 0, 0)).lerp(fist, 0.45 * out), dt, 10);
      // Sweat and spit off the end of it
      if (u < 0.2 && Math.random() < g * 260) {
        this.wet.drop(fist.clone().add(V((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08)), V(-3.4 + Math.random() * 1.5, Math.random() * 0.8, (Math.random() - 0.7) * 1.4), 0.0008 + 0.002 * Math.random() ** 2, 'sweat', { lens: Math.random() < 0.15 });
      }
      if (this.passed(da + 0.09)) this.spray(m, V(-0.5, 0.1, -0.8), 0.45, { ropes: 3, lens: 0.15 });
      if (u > 0.2 && this.once('cock')) {
        this.slowTo(0.3, 10);
        // The right cocked, level, elbow out behind it
        this.arms.play('r', [guardR(0), mirrorKey(hookL(0.13, 0.3, V(0, 0, 0), 0.5, 0.8)[0]), { ...mirrorKey(hookL(0.13, 0.3, V(0, 0, 0), 0.5, 0.8)[0]), t: 3 }], 0.05);
        this.jolt(0, -0.05, 0);
      }
      if (u > 0.32 && this.once('askPunch')) {
        this.ask('PUNCH', {
          slow: 0.05,
          hold: da + 0.42,
          win: 2.8,
          ok: () => {
            this.at0.punch = this.bt;
            this.stage = 'punch';
            this.slowTo(0.42, 24);
            this.h.audio.effortGrunt(1);
            this.h.audio.punchSwish();
            this.arms.play('r', this.hookR(m), 0.03);
            // (knuckles on his jaw as it lands, and they stay on it as it goes, till his head's knocked clear of them)
            this.arms.touch('r', () => {
              const u = this.bt - this.at0.punch;
              return { p: this.face(m, JAW_L), k: smooth((u - 0.055) / 0.05) * (1 - smooth((u - 0.11 - 0.06) / 0.07)) };
            });
            this.arms.play('l', [guardL(0), guardL(0.1, 'io', -0.26), guardL(3)], 0.05);
          },
          miss: () => {
            // Too slow: the back of the same hand
            this.stage = 'caught';
            this.fp = this.bt;
            this.slowTo(1, 30);
          }
        });
      }
      return;
    }

    // ---- And the hook
    if (pn === undefined) return;
    const u = t - pn;
    const HIT = 0.11;
    if (u < HIT) {
      // In to him behind it, his head going over to the left as his right comes round
      const k = smooth(u / HIT);
      const e4 = Math.min(1, g * 20);
      this.lag = 0.85;
      this.slip.x += (-0.16 * k - this.slip.x) * e4;
      this.slip.y += (-0.02 - this.slip.y) * e4;
      this.slip.z += (0 - this.slip.z) * e4;
      this.slipRoll += (0.14 * k - this.slipRoll) * e4;
      this.guardSlack(m);
      e.pose!.head = this.gazeAt(m, this.eye, -0.06);
      e.setRage(0.35, 1.3, 0);
      const d = this.face(m, HEAD_MID).sub(this.eye).setY(0).length();
      this.eye.addScaledVector(dir, Math.max(0, d - 0.5) * Math.min(1, g * 26));
      this.eye.y = THREE.MathUtils.lerp(EYE, 1.61, u / HIT);
      this.fovWant = 66;
      this.look(this.face(m, HEAD_MID), dt, 14);
      this.arms.retarget('r', this.hookR(m));
      return;
    }
    if (this.once('landed')) {
      this.strike(m, 'side');
      this.slowTo(0.034, 70);
      this.h.audio.slowBlow(1.15);
      this.h.audio.punchImpact(true);
      this.h.shake(0.9);
      this.jolt(0.02, 0.1, 0.08);
      this.fovKick = 15;
      this.fovWant = 62;
      this.unweb(m);
      const way = V(0.92, 0.12, -0.18);
      this.spray(m, way, 1.15, { blood: 0.75, ropes: 9, lens: 0.03, tooth: 2 });
      this.sweat(m, V(0.8, 0.2, 0.1), 80);
      this.throwGlasses(m, V(2.4, 0.9, -0.5), V(4, 13, 9));
      e.bleed(0.02);
    }
    // (his own head carries on round with it, so he's looking into the man's face as it goes)
    this.slip.x += (-0.27 - this.slip.x) * Math.min(1, g * 16);
    const w = u - HIT;
    this.guardSlack(m);
    this.struck(m, g);
    e.bleed(smooth((w - 0.02) / 0.3));
    this.look(this.face(m, HEAD_MID).add(V(0.04 * smooth(w / 0.1), 0, 0)), dt, 3);
    if (w > 0.075) this.slowTo(0.13, 4);
    // He goes round with it, and down
    if (e.alive) e.position.x += g * 0.55 * smooth(w / 0.15);
    if (w > 0.1 && this.once('down')) {
      // Out on his feet, and over backwards the way it knocked him
      this.topple(m, dir.clone().add(V(0.42, 0, 0)), 2.1, 0.9, 3.1, -1.6);
      this.slowTo(0.3, 4);
      this.start(this.man('c'), null);
    }
    if (w > 0.2) this.look(e.boneWorld('Head').lerp(V(0.4, 1.3, 3), 0.35), dt, 3);
    if (w > 0.2) this.fovWant = 74;
    if (w > 0.6) this.go('slip');
  }

  /** Standing there with nothing up, a moment before. */
  private guardSlack(m: Man): void {
    m.e.pose = {
      handR: V(-0.18, 1.18, -0.46),
      handL: V(-0.36, 1.12, -0.1),
      elbow: V(0.8, -0.8, 0.1),
      curl: 2,
      lean: -0.05,
      stance: 0.7,
      crouch: 0.14,
      twist: 0.4,
      head: new THREE.Euler(0.02, 0, -0.06)
    };
  }

  /** In, fists up, not running. */
  private sprintGuard(m: Man): void {
    const walk = m.e.pose;
    void walk;
    this.guard(m, 0.6);
    m.e.setWalk(1);
    m.e.pose!.stance = undefined;
    m.e.pose!.crouch = undefined;
  }

  /** The right hook, to the side of his head as it is this frame. */
  private hookR(m: Man): ReturnType<typeof hookL> {
    const h = this.inHold(this.face(m, V(0, 1.575, -0.045)));
    return hookL(0, 0.11, V(-h.x, h.y, h.z), 0.34, 0.6).map(mirrorKey);
  }

  /** A world point in his own frame (the arms'). */
  private inHold(p: THREE.Vector3): THREE.Vector3 {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.pitch * 0.75, this.yaw, 0, 'YXZ'));
    const f = V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const r = V(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const at = this.eye.clone().addScaledVector(r, this.slip.x * (1 - this.lag)).addScaledVector(f, -this.slip.z * 0.6).add(V(0, this.slip.y * 0.5, 0));
    return p.clone().sub(at).applyQuaternion(q.invert());
  }

  // ================================================================ 6. out of the way of it, and up under his chin

  /** His straight right: the same, off the other hand. */
  private straightR(m: Man, w: number, s: number, to: THREE.Vector3): void {
    this.straight(m, w, s, to);
    const e = m.e;
    const p = e.pose!;
    const r = smooth(s);
    p.handR = FIST_R.clone().lerp(V(0.27, 1.44, 0.02), w).lerp(this.toBody(e, to), s);
    p.palmR = V(-1, -0.1, 0).lerp(V(-0.1, -1, 0), r).normalize();
    p.thumbR = V(0, 0.6, 0.8).lerp(V(-1, 0, 0), r).normalize();
    p.handL = FIST_L.clone().lerp(V(-0.2, 1.3, -0.2), r);
    p.palmL = V(1, 0, 0.1);
    p.thumbL = V(0, 0.5, 0.86);
    p.elbowR = V(0.7, -0.8, 0.2);
    p.elbowL = V(0.5, -1, 0.1);
    p.twist = -0.4 * w * (1 - r) + 0.62 * r;
  }

  /** The scientist's straight left: `w` back, `s` out (his fist at `to`, world, at 1). */
  private straight(m: Man, w: number, s: number, to: THREE.Vector3): void {
    const e = m.e;
    const load = V(-0.27, 1.44, 0.02);
    const end = this.toBody(e, to);
    const p = FIST_L.clone().lerp(load, w).lerp(end, s);
    e.setRun(false);
    e.setWalk(0);
    const r = smooth(s);
    e.pose = {
      handL: p,
      palmL: V(1, -0.1, 0).lerp(V(0.1, -1, 0), r).normalize(),
      thumbL: V(0, 0.6, 0.8).lerp(V(1, 0, 0), r).normalize(),
      handR: FIST_R.clone().lerp(V(0.2, 1.3, -0.2), r),
      palmR: V(-1, 0, 0.1),
      thumbR: V(0, 0.5, 0.86),
      elbowL: V(0.7, -0.8, 0.2),
      elbowR: V(0.5, -1, 0.1),
      curl: 2,
      lean: -0.1 - 0.2 * r,
      stance: 0.75,
      crouch: 0.12 + 0.06 * r,
      twist: 0.4 * w * (1 - r) - 0.62 * r,
      shift: V(0, 0, -0.08 * r),
      head: this.gazeAt(m, this.eye, 0.05)
    };
  }

  private doSlip(dt: number, g: number): void {
    const m = this.man('c');
    const e = m.e;
    const t = this.bt;
    this.star = m;
    if (this.once('in')) {
      this.slowTo(0.9, 7);
      this.start(m, null);
      m.hit = null;
      e.mash(0, 0, 0, 0);
      this.fovWant = 74;
      this.h.audio.enemyShout(2);
      this.arms.play('r', [guardR(0), guardR(3)], 0.12);
      this.arms.play('l', [guardL(0), guardL(3)], 0.12);
    }
    const dir = m.mark.clone().sub(RING).setY(0).normalize();
    const at = RING.clone().addScaledVector(dir, 0.92);
    const E0 = V(RING.x, EYE, RING.z);
    const S0 = 0.62;
    const S1 = 0.78;
    // (he's punching at where his nose is — or was)
    const nose = E0.clone().add(V(0, -0.02, 0)).addScaledVector(dir, 0.02);

    if (this.stage === '') {
      this.eye.lerp(E0, Math.min(1, dt * 7));
      this.slip.multiplyScalar(1 - Math.min(1, dt * 8));
      this.slipRoll *= 1 - Math.min(1, dt * 8);
      const there = this.sprint(m, at, g, 6.2, 0.03);
      this.turn(m, this.faceYaw(e.position, RING), g, 14);
      const w = smooth((t - 0.34) / 0.24);
      const s = Math.pow(clamp01((t - S0) / (S1 - S0)), 1.3);
      if (there) this.straightR(m, w, s * 0.92, nose);
      else this.sprintGuard(m);
      e.setRage(0.3 + 0.7 * smooth((t - 0.5) / 0.15), 0.72, 1);
      this.look(e.headWorld(V(0, 0, 0)), dt, 9);
      if (this.passed(0.5)) this.web(m, 5);
      if (t > S0 + 0.055 && this.once('ask')) {
        this.h.audio.timeSlow();
        this.h.audio.slowRoar(1.4, 0.9, 0.3);
        this.ask('DODGE', {
          slow: 0.042,
          hold: S1 - 0.03,
          win: 2.8,
          ok: () => {
            // Out from in front of it, to his right, with all the time in the world; his left hand going down for it
            this.stage = 'dodge';
            this.fp = this.bt;
            this.slowTo(0.1, 24);
            this.h.audio.fistPast(-0.6);
            this.h.audio.effortGrunt(0.6);
            this.arms.play('l', [guardL(0), ...upperL(0.16, V(0, -0.1, -0.5)).slice(0, 1), guardL(9)], 0.06);
            this.arms.play('r', [guardR(0), guardR(0.12, 'io', -0.2), guardR(3)], 0.05);
          },
          miss: () => {
            this.stage = 'caught';
            this.sr = 0;
            this.fp = this.bt;
            this.slowTo(1, 40);
          }
        });
      }
      return;
    }

    if (this.stage === 'caught') {
      const u = t - this.fp;
      // (the one he didn't get out of the way of; or, if he did and then just stood there, the other hand)
      if (this.sr) {
        this.slip.multiplyScalar(1 - Math.min(1, dt * 7));
        this.slipRoll *= 1 - Math.min(1, dt * 7);
      }
      this[this.sr ? 'straight' : 'straightR'](m, 1, Math.min(1.05, 0.85 + u * 4) * (1 - smooth((u - 0.16) / 0.2)), nose);
      if (u > 0.03 && this.once('caughtIt')) this.hurt(V(this.sr ? 0.55 : 0.5, this.sr ? -0.1 : 0.1, -0.12), m);
      if (this.lost) return;
      if (u > 0.35) {
        e.position.lerp(RING.clone().addScaledVector(dir, 2.0), Math.min(1, g * 5));
        this.guard(m);
        this.look(e.headWorld(V(0, 0, 0)), dt, 6);
      }
      if (u > 1.1) {
        this.unweb(m);
        this.go('slip');
        this.at0.in = 0;
      }
      return;
    }

    // ---- Leaning out to the right of it, slowly, slowly: the whole length of the man's arm goes by his ear
    const past = nose.clone().addScaledVector(dir, -0.2).add(V(0, 0.01, 0));
    const u = t - this.fp;
    const lean = this.stage === 'dodge' ? smooth(u / 0.085) : 1;
    this.lag = 0.8;
    if (this.stage === 'dodge') {
      const s = Math.pow(clamp01((t - S0) / (S1 - S0)), 1.3) * 0.92 + 0.1 * smooth(u / 0.1);
      this.straightR(m, 1, Math.min(1.02, s), nose.clone().lerp(past, smooth(u / 0.08)));
      e.position.lerp(RING.clone().addScaledVector(dir, 0.84), Math.min(1, g * 14));
      // (it was going to land; now it isn't)
      e.setRage(0.95 - 0.35 * smooth((u - 0.05) / 0.08), 0.75 + 0.75 * smooth((u - 0.05) / 0.07), 1 - smooth((u - 0.05) / 0.08));
      this.slip.set(0.29 * lean, -0.075 * lean, 0.03 * Math.sin(Math.PI * lean));
      this.slipRoll = -0.36 * lean;
      this.fovWant = 68;
      this.lookOut(this.face(m, NOSE).add(V(0, -0.03, 0)), dt, 7);
      if (Math.random() < g * 260) this.wet.drop(e.boneWorld('Hand_R').add(V((Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.08, 0)), V((Math.random() - 0.5) * 0.8, 0.2, -4.5), 0.0008 + 0.0016 * Math.random() ** 2, 'sweat', { lens: Math.random() < 0.2 });
      if (u > 0.088 && this.once('ask2')) {
        this.ask('UPPERCUT', {
          slow: 0.03,
          hold: this.fp + 0.15,
          win: 3,
          ok: () => {
            this.stage = 'upper';
            this.fp = this.bt;
            this.slowTo(0.24, 24);
            this.h.audio.effortGrunt(1.2);
            this.h.audio.punchSwish();
            this.arms.play('l', this.upperAt(m), 0.03);
            // (his knuckles on the bone as they get there, and staying on it all the way up)
            this.arms.touch('l', () => {
              const v = this.bt - this.fp;
              const on = Math.max(0, v - 0.1);
              return { p: this.face(m, CHIN, 1).add(V(0, 0.004 + 0.011 * (1 - Math.exp(-on / 0.03)), 0)), k: smooth((v - 0.05) / 0.045) * (1 - smooth((on - 0.055) / 0.07)) };
            });
            this.arms.play('r', [guardR(0), guardR(0.1, 'io', -0.28), guardR(3)], 0.05);
          },
          miss: () => {
            this.stage = 'caught';
            this.sr = 1;
            this.fp = this.bt;
            this.slowTo(1, 40);
          }
        });
      }
      return;
    }

    // ---- And up: from down by his hip, through the point of the man's chin
    const HIT = 0.1;
    if (u < HIT) {
      const k = smooth(u / HIT);
      this.straightR(m, 1, 1.02, past);
      e.setRage(0.6, 1.5, 0);
      e.pose!.head = this.gazeAt(m, this.eye, 0.05);
      this.lookOut(this.face(m, NOSE).add(V(0, -0.045, 0)), dt, 9);
      const d = this.face(m, NOSE).sub(this.eye).setY(0).length();
      this.eye.addScaledVector(dir, Math.max(0, d - 0.42) * Math.min(1, g * 26));
      // (down into it, and up off his legs)
      this.eye.y = EYE - 0.07 * Math.sin(Math.PI * Math.min(1, k * 1.15));
      this.slip.set(0.29 - 0.07 * k, -0.075, 0);
      this.slipRoll = -0.36 + 0.12 * k;
      this.fovWant = 64;
      this.arms.retarget('l', this.upperAt(m));
      return;
    }
    if (this.once('landed')) {
      this.strike(m, 'upper');
      this.slowTo(0.028, 80);
      this.h.audio.slowBlow(1.2);
      this.h.audio.punchImpact(true);
      this.h.shake(1);
      this.jolt(0.05, -0.03, 0.03);
      this.fovKick = 15;
      this.fovWant = 60;
      this.unweb(m);
      this.sweat(m, V(0, 1.1, 0.2), 90);
      this.wet.burst(this.face(m, MOUTH, 0.2), V(0, 0.4, -0.8), 46, 1.9, 0.9, 'spit', 1, { lens: 0.05 });
    }
    const w = u - HIT;
    // The flesh of his face going up with it; then through to the bone; then back, and out it all comes
    if (w > 0.0125 && this.once('xray')) {
      this.h.audio.xrayTube(true);
      this.xray.start();
    }
    if (w > 0.0135 && this.once('out')) {
      this.slowTo(0.045, 30);
      this.breakMouth();
      this.h.audio.punchImpact(true);
      this.h.shake(0.6);
      this.fovKick = 9;
      const up = V(-dir.x * 0.25, 0.85, -dir.z * 0.25);
      this.wet.burst(this.face(m, MOUTH, 0.4), V(0, 0.55, -0.75), 110, 2.3, 1.1, 'blood', 0.62, { lens: 0.07 });
      this.spray(m, up, 0.8, { blood: 0.6, ropes: 5, lens: 0.04, tooth: 6 });
      // (most of it still in one piece: strings and rags of it, up off his teeth)
      for (let i = 0; i < 13; i++) {
        const v = up.clone().multiplyScalar(1.5 + 2.1 * Math.random()).add(V((Math.random() - 0.5) * 1.9, (Math.random() - 0.4) * 0.9, -0.9 * Math.random()));
        this.wet.fling(this.face(m, V((Math.random() - 0.5) * 0.036, 1.541, -0.08), 0.5), v, 0.06 + 0.13 * Math.random(), { r: 0.0009 + 0.0022 * Math.random() ** 1.6, kind: 'blood', whip: 1.3, bead: 2.8, life: 0.5 + Math.random() * 0.6 });
      }
      this.throwGlasses(m, V(-0.4, 2.1, 0.9), V(-9, 5, 6));
    }
    const limp = smooth((w - 0.02) / 0.22);
    this.straightR(m, 1, 1.02, past);
    const p = e.pose!;
    p.handL!.lerp(V(-0.4, 0.95, -0.06), limp);
    p.handR!.lerp(V(0.42, 0.95, -0.12), limp);
    p.palmR = p.thumbR = p.palmL = p.thumbL = undefined;
    p.curl = 2 - 1.6 * limp;
    p.stance = 0.75 * (1 - limp);
    p.crouch = 0.12 * (1 - limp);
    p.twist = 0.55 * (1 - smooth(w / 0.12));
    p.lean = -0.25 * (1 - smooth(w / 0.12));
    p.shift = undefined;
    this.struck(m, g);
    // (lifted by it, on to his toes and off them)
    if (e.alive) e.position.y = 0.07 * smooth(w / 0.12);
    this.eye.y += (EYE + 0.02 - this.eye.y) * Math.min(1, g * 16);
    this.slip.x = 0.22 * (1 - 0.7 * smooth(w / 0.5));
    this.slip.y = -0.075 * (1 - smooth(w / 0.2));
    this.slipRoll = -0.24 * (1 - smooth(w / 0.4));
    if (w > 0.08) this.slowTo(0.14, 4);
    if (w > 0.3) {
      this.slowTo(0.34, 5);
      this.fovWant = 74;
    }
    this.lookOut(this.face(m, HEAD_MID).add(V(0, -0.04, 0)), dt, w < 0.06 ? 6 : 3.5);
    // Dead before he's down: up off his feet, over backwards, all of him loose
    if (w > 0.12 && this.once('down')) this.topple(m, dir, 1.9, 2.5, 3.5, 0.4);
    if (w > 0.45 && this.once('home')) {
      this.arms.play('l', [guardL(0), guardL(3)], 0.25);
      this.h.audio.enemyScream(1);
    }
    if (w > 1.05) this.go('kick');
  }

  /** The left uppercut, to his chin as it is this frame. */
  private upperAt(m: Man): ReturnType<typeof upperL> {
    return upperL(0.1, this.inHold(this.face(m, CHIN, 1)));
  }

  // ================================================================ 7. the boot

  private doKick(dt: number, g: number): void {
    const m = this.man('d');
    const a = this.man('a');
    const e = m.e;
    const t = this.bt;
    const E0 = V(RING.x, EYE, RING.z);
    this.star = m;
    if (this.once('in')) {
      this.metAt = null;
      this.lag = 0.45;
      this.slowTo(1, 8);
      this.start(m, null);
      m.hit = null;
      m.e.root.rotation.set(0, e.yaw, 0, 'YXZ');
      if (!a.job || a.jt < 0.95) {
        this.start(a, this.staggerUp(a));
        a.jt = 0.95;
      }
      this.fovWant = 76;
      this.breath = 0.9;
      this.arms.play('r', [guardR(0), guardR(3)], 0.15);
      this.arms.play('l', [guardL(0), guardL(3)], 0.15);
      if (this.stage === '' && e.position.distanceTo(RING) < 3.2) this.stand(m, m.mark.x, m.mark.z, 0);
    }
    const at = RING.clone().addScaledVector(TO_TANK, 1.12);
    const ASK = 0.62;
    if (this.stage === '') {
      this.eye.lerp(E0, Math.min(1, dt * 6));
      this.slip.multiplyScalar(1 - Math.min(1, dt * 7));
      this.slipRoll *= 1 - Math.min(1, dt * 7);
      const d = e.position.distanceTo(at);
      this.sprint(m, at, g, 5.9, 0.02);
      this.turn(m, this.faceYaw(e.position, RING), g, 12);
      const up = smooth((t - 0.2) / 0.3);
      // The needle up over his head, screaming
      e.pose = {
        handR: V(0.28, 1.62, -0.1).lerp(V(0.3, 1.95, 0.0), up),
        palmR: V(-0.8, 0, -0.5).normalize(),
        thumbR: V(0, 0.6, 0.8).normalize(),
        handL: V(-0.2, 1.45, -0.5),
        palmL: V(0.3, -0.2, -1).normalize(),
        thumbL: V(0.5, 0.8, 0).normalize(),
        elbowR: V(1, 0.2, 0.3),
        elbowL: V(0.7, -0.7, 0),
        curl: 0.75,
        lean: -0.2,
        head: this.gazeAt(m, this.eye, 0.05 * Math.sin(t * 20))
      };
      e.setRage(0.4 + 0.6 * up, 0.95, 1);
      this.look(e.headWorld(V(0, 0, 0)), dt, 8);
      if (this.passed(0.2)) {
        this.h.audio.enemyScream(1);
        this.web(m, 5);
        m.slaver = 0;
      }
      if ((d < 1.0 || t > ASK + 0.6) && this.once('ask')) {
        this.h.audio.timeSlow();
        this.h.audio.slowRoar(1.4, 1);
        this.ask('KICK', {
          slow: 0.05,
          hold: this.bt + 0.09,
          win: 2.8,
          ok: () => {
            this.stage = 'leg';
            this.fp = this.bt;
            this.slowTo(0.34, 24);
            this.h.audio.effortGrunt(1.2);
            this.h.audio.punchSwish();
            this.kickFrom = e.position.clone();
            this.arms.kick('r', this.legKeys(0.2), 1.1);
            this.arms.play('r', [guardR(0), guardR(0.2, 'io', -0.3), guardR(0.5, 'io', -0.28), guardR(3)], 0.08);
            this.arms.play('l', [guardL(0), guardL(0.2, 'io', -0.29), guardL(3)], 0.08);
          },
          miss: () => {
            this.stage = 'caught';
            this.fp = this.bt;
            this.slowTo(1, 40);
          }
        });
      }
      return;
    }
    if (this.stage === 'caught') {
      const u = t - this.fp;
      const k = smooth(u / 0.16);
      e.position.lerp(RING.clone().addScaledVector(TO_TANK, 0.72), Math.min(1, g * 12));
      e.setRun(false);
      e.setWalk(0);
      e.pose = { handL: V(-0.2, 1.45, -0.5).lerp(V(0.02, 1.6, -0.6), k), palmL: V(0.3, -0.6, -0.4).normalize(), thumbL: V(0.8, 0, 0.3).normalize(), handR: V(0.34, 1.7, 0.0), curl: 1, lean: -0.25, stance: 0.5, twist: -0.5 * k };
      if (u > 0.12 && this.once('caughtIt')) this.hurt(V(0.1, 0.55, 0.35), m);
      if (this.lost) return;
      if (u > 0.4) {
        e.position.lerp(RING.clone().addScaledVector(TO_TANK, 2.4), Math.min(1, g * 5));
        this.guard(m);
        this.look(e.headWorld(V(0, 0, 0)), dt, 6);
      }
      if (u > 1.15) {
        this.unweb(m);
        this.go('kick');
        this.at0.in = 0;
      }
      return;
    }

    // ---- The knee up, and the leg out through him
    const u = t - this.fp;
    const HIT = 0.2;
    if (u < HIT) {
      const k = u / HIT;
      const spot = RING.clone().addScaledVector(TO_TANK, 1.16);
      e.position.lerpVectors(this.kickFrom, spot, smooth(k));
      this.turn(m, this.faceYaw(e.position, RING), g, 14);
      e.setRage(0.9, 0.9 + 0.6 * k, 1 - k);
      this.eye.copy(E0).addScaledVector(TO_TANK, -0.12 * smooth(k)).add(V(0, -0.04 * k, 0));
      this.roll = 0.05 * smooth(k);
      this.look(e.boneWorld('Chest').add(V(0, 0.06, 0)), dt, 8);
      return;
    }
    const w = u - HIT;
    if (this.once('landed')) {
      this.slowTo(0.035, 70);
      this.h.audio.slowBlow(1.3);
      this.h.audio.kickImpact();
      this.h.audio.enemyGrunt('oof');
      this.h.shake(1.1);
      this.jolt(-0.05, 0, 0.04);
      this.fovKick = 16;
      this.fovWant = 80;
      this.unweb(m);
      e.setRun(false);
      e.setWalk(0);
      this.kickFrom = e.position.clone();
      if (m.syr) {
        const s = m.syr;
        m.syr = null;
        this.h.bits.add({ obj: s, vel: V(-0.6, 2.4, -0.9), spin: V(9, 2, -7), size: 0.02, dull: true, onLand: () => this.h.audio.clink() });
      }
    }
    if (w > 0.02 && this.once('cough')) {
      // Everything he had in him, out over Ravi's boot
      this.spray(m, V(-TO_TANK.x * 0.8, 0.12, -TO_TANK.z * 0.8), 1.25, { blood: 0.7, ropes: 10, lens: 0.14 });
      this.sweat(m, V(0, 0.4, -0.5), 60);
    }
    if (w > 0.07) this.slowTo(0.16, 5);
    this.roll *= 1 - Math.min(1, dt * 2);
    // He comes down off it going forward, after them
    const step = smooth((w - 0.08) / 0.5);
    this.eye.lerp(E0.clone().addScaledVector(TO_TANK, 1.0 * step).add(V(-TO_TANK.z, 0, TO_TANK.x).multiplyScalar(0.85 * step)), Math.min(1, g * 9));
    if (w > 0.09) this.fovWant = 52;
    // ---- He folds up round it, and goes
    const fold = 1 - Math.exp(-w / 0.02);
    const s = Math.max(0, w - 0.04);
    const speed = 7.4;
    const gap = 0.62; // the two of them, one behind the other
    const run = RING.distanceTo(TANK) - 0.47 - 0.3;
    const start = 1.16;
    const meet = LANDS.distanceTo(RING) - gap;
    let far = start + speed * s;
    let farA = 0;
    // Folded round it a moment, and then he's nobody's: limp, all the way to the tank
    const LIMP = 0.07;
    if (e.alive && s > LIMP) {
      this.drop(m, TO_TANK.clone().multiplyScalar(speed).setY(2.6), V(0, 1, 0).cross(TO_TANK).multiplyScalar(1.4));
      e.unleash(1.2, speed + 3);
      m.falling = false;
    }
    if (!e.alive && this.smashAt === null) far = this.carry(m, RING, TO_TANK, this.metAt === null ? speed : speed * 0.8, 0.82);
    if (this.metAt === null && this.smashAt === null && far >= meet) this.metAt = s;
    const after = this.metAt === null ? 0 : Math.max(1e-4, s - this.metAt);
    const end = run - gap;
    const tank = this.h.level.tanks.find((q) => Math.hypot(q.x - TANK.x, q.z - TANK.z) < 0.3);
    if (e.alive) {
      far = Math.min(far, end);
      const y = 0.95 + 0.42 * Math.sin(clamp01(s / 0.75) * Math.PI) * 0.8 - 0.1 * fold;
      const mid = RING.clone().addScaledVector(TO_TANK, far).setY(y);
      this.hang(m, mid, 0.42 * smooth(s / 0.35), this.faceYaw(TANK, RING), 0.1 * Math.sin(s * 9));
      const fl = smooth(s / 0.3);
      e.pose = {
        // Bent double, everything he's got trailing out in front of him
        handR: V(0.3, 1.3, -0.3).lerp(V(0.36, 1.1, -0.74 + 0.1 * fl), fold).add(V(0.03 * Math.sin(s * 17), 0.05 * Math.sin(s * 13), 0)),
        handL: V(-0.3, 1.3, -0.3).lerp(V(-0.38, 1.0, -0.76 + 0.12 * fl), fold).add(V(0.03 * Math.sin(s * 15 + 1), 0.05 * Math.sin(s * 12 + 2), 0)),
        elbow: V(0.8, -0.7, 0),
        curl: 0.15,
        lean: -1.15 * fold,
        shift: V(0, -0.1 * fold, -0.16 * fold),
        head: new THREE.Euler(-0.5 * fold - 0.35 * fl, 0.1 * Math.sin(s * 11), 0.08, 'YXZ'),
        liftL: 1.05 * smooth((s + 0.03) / 0.12) + 0.1 * Math.sin(s * 15),
        liftR: 0.9 * smooth((s + 0.02) / 0.12) - 0.1 * Math.sin(s * 15)
      };
      e.setRage(1, 1.35 - 0.7 * smooth(s / 0.3), 0);
      e.mash(0, 0, -0.3 * Math.exp(-w / 0.1), 0.9 * Math.sin(w * TAU * 22) * Math.exp(-w / 0.1));
      e.bleed(smooth(w / 0.4));
    }
    this.look(this.smashAt === null ? e.boneWorld('Chest') : V(TANK.x, 1.1, TANK.z), dt, 4.5);
    if (after > 0 && this.once('meet')) {
      this.slowTo(0.09, 40);
      this.h.audio.slowBlow(1);
      this.h.audio.punchImpact(false);
      this.h.shake(0.5);
      this.start(a, null);
      a.e.setRage(0.9, 1.4, 0);
      this.spray(a, V(-0.2, 0.5, -0.4), 0.9, { blood: 0.8, ropes: 5 });
      this.sweat(a, V(0, 0.5, -0.4), 40);
      this.wet.burst(this.face(m, MOUTH, 0.5), V(0, 0.5, -0.6), 40, 2.6, 0.8, 'spit');
    }
    if (after > 0) this.fovWant = 46;
    if (after > 0.05) this.slowTo(0.24, 4);
    if (after > 0 && !a.e.alive && this.smashAt === null) farA = this.carry(a, RING, TO_TANK, speed * 0.8, 0.86);
    if (after > 0 && a.e.alive) {
      // And the first of them's gone with him: struck, and limp
      const d2 = Math.min(meet + gap + speed * 0.8 * after, run);
      const mid = RING.clone().addScaledVector(TO_TANK, d2).setY(0.98 + 0.12 * Math.sin(clamp01(after / 0.45) * Math.PI));
      this.hang(a, mid, 0.5 * smooth(after / 0.3), this.faceYaw(TANK, RING), -0.16 * smooth(after / 0.2));
      const o = smooth(after / 0.08);
      a.e.pose = {
        handR: V(0.12, 1.5, -0.3).lerp(V(0.42, 1.42, -0.52), o),
        handL: V(-0.42, 1.2, -0.28).lerp(V(-0.4, 1.36, -0.55), o),
        elbow: V(1, 0, 0.1),
        curl: 0.25,
        lean: -0.4 * o,
        head: new THREE.Euler(0.3 * o, 0.7 * o, 0.2 * o),
        liftL: 0.7 * o,
        liftR: 0.9 * o
      };
      if (after > 0.035) {
        this.drop(a, TO_TANK.clone().multiplyScalar(speed * 0.8).setY(1.7), V(0, 1, 0).cross(TO_TANK).multiplyScalar(2.2));
        a.e.unleash(1, speed + 3);
        a.falling = false;
      }
    }
    const deep = RING.distanceTo(TANK);
    if ((farA >= deep - 0.62 || far >= deep - 0.7 || s > 1.5) && after > 0 && this.once('tank')) {
      if (tank) {
        this.h.tanks.smash(tank, TO_TANK, false, true);
        this.openTank();
        const i = this.h.level.shootables.indexOf(tank.glass);
        if (i >= 0) this.h.level.shootables.splice(i, 1);
      }
      this.slowTo(0.1, 50);
      this.h.audio.slowBlow(1.3);
      this.h.audio.bodyThud(3);
      this.h.audio.splash(true);
      this.h.shake(1.1);
      this.fovKick = 9;
      // It hardly slows them: in through it, the pair of them, till there's the back of it behind them
      for (const [q, k, up, tip] of [[a, 5.2, 0.5, 1.2], [m, 5.0, 0.4, 0.8]] as const) {
        this.drop(q, TO_TANK.clone(), V(0, 0, 0));
        this.send(q, TO_TANK.clone().multiplyScalar(k).setY(up), V(0, 1, 0).cross(TO_TANK).multiplyScalar(tip));
        q.falling = false;
      }
      this.smashAt = t;
      this.burnT = 0;
    }
    if (this.smashAt !== null) {
      const z = t - this.smashAt;
      this.star = a;
      // (kept going in till they're in: it's a tight fit)
      if (z < 0.3) {
        const farOf = (q: Man): number => q.e.boneWorld('Spine').sub(RING).setY(0).dot(TO_TANK);
        this.carry(a, RING, TO_TANK, farOf(a) < deep - 0.02 ? 5 : 0.4, 0.96);
        this.carry(m, RING.clone().add(V(-0.12, 0, 0.07)), TO_TANK, farOf(m) < deep - 0.42 ? 4.6 : 0.2, 0.9);
      }
      this.look(V(TANK.x, 1.05, TANK.z), dt, 5);
      this.fovWant = 40;
      if (z > 0.1) this.slowTo(0.22, 4);
      if (z > 0.34) this.go('melt');
    }
  }
  private kickFrom = V(0, 0, 0);
  private smashAt: number | null = null;
  /** When he went into the other one. */
  private metAt: number | null = null;

  /** The tank's no longer a thing to bounce off: its plinth, the glass that's still stood round the back of it, and in between somewhere to be. */
  private openTank(): void {
    const w = this.h.world;
    for (const b of w.bodies.filter((q) => q.type === CANNON.Body.STATIC && Math.hypot(q.position.x - TANK.x, q.position.z - TANK.z) < 0.05)) w.removeBody(b);
    const put = (x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number): void => {
      const b = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3(hx, hy, hz)), position: new CANNON.Vec3(x, y, z) });
      b.quaternion.setFromEuler(0, yaw, 0);
      w.addBody(b);
    };
    const out = Math.atan2(TO_TANK.x, TO_TANK.z);
    for (const a of [0, Math.PI / 4]) put(TANK.x, 0.15, TANK.z, 0.47, 0.15, 0.47, out + a);
    for (let i = -3; i <= 3; i++) {
      const a = out + i * 0.5;
      put(TANK.x + Math.sin(a) * 0.52, 1.45, TANK.z + Math.cos(a) * 0.52, 0.15, 1.1, 0.05, a);
    }
    put(TANK.x, 2.66, TANK.z, 0.55, 0.16, 0.55, out);
  }

  // ================================================================ 8. acid

  private melts: AcidMelt[] = [];
  /** Since they went in (the world's seconds). */
  private burnT: number | null = null;
  private sizzle: { set(k: number, dist: number): void; stop(): void } | null = null;
  private screamT = [0.5, 0.95];
  private spasm = [{ t: 0, v: V(0, 0, 0), k: 0 }, { t: 0.2, v: V(0, 0, 0), k: 1 }];
  /** How long each of them lasts. */
  private static readonly LASTS = [7.4, 6.5];

  /** What it's doing to them. `dt` the world's. */
  private burn(dt: number): void {
    if (this.burnT === null || dt <= 0) return;
    const t = (this.burnT += dt);
    if (t > 40) return;
    [this.man('a'), this.man('d')].forEach((m, i) => {
      const e = m.e;
      const melt = this.melts[i];
      const s = Math.max(0, t - 0.06 - i * 0.12);
      const end = LabBrawl.LASTS[i];
      melt.wet = smooth(s / 0.4) * (1 - 0.72 * smooth((s - 3.5) / 6)) * (1 - smooth((s - 11) / 12));
      // (its bite first, and then the long work of it)
      melt.eat = Math.min(1, 0.3 * smooth((s - 0.45) / 1.9) + 0.56 * clamp01((s - 1.5) / 6.2) + 0.14 * smooth((s - 7) / 9));
      const left = 1 - clamp01((s - 1) / (end - 1));
      if (s >= end) {
        if (e.suffering) {
          e.suffering = null;
          this.h.audio.meltScream(0, i === 0);
        }
        // (and whatever he was holding up comes down)
        if (s < end + 2.6) {
          e.stir();
          const mid = e.boneWorld('Chest');
          for (const n of ['foreL', 'foreR', 'armL', 'armR']) {
            const b = e.ragdollParts().get(n);
            // (over to the side, if it's stood straight up on the end of his shoulder)
            if (!b || b.position.y < mid.y + 0.08) continue;
            const o = V(b.position.x - mid.x, 0, b.position.z - mid.z).normalize().multiplyScalar(dt * 9);
            b.velocity.x += o.x;
            b.velocity.y -= dt * 9;
            b.velocity.z += o.z;
          }
        }
        return;
      }
      const pain = smooth(s / 0.25);
      const cry = 0.5 + 0.5 * Math.sin(s * 7.3 + i * 2) * Math.sin(s * 3.1 + i);
      e.suffering = { mouth: pain * (0.62 + 0.38 * cry) * (0.45 + 0.55 * Math.min(1, left * 2.2)), eyes: 0.35 + 1.0 * (1 - pain) + 0.5 * cry * left };
      this.writhe(m, i, dt, s, pain * Math.min(1, left * 1.9 + 0.08));
      if ((this.screamT[i] -= dt) <= 0) {
        this.screamT[i] = 0.75 + 0.75 * Math.random() + 0.5 * (1 - left);
        this.h.audio.meltScream(Math.min(1, left * 1.25), i === 0);
      }
    });
    if (!this.sizzle && t < 30) this.sizzle = this.h.audio.acidLoop();
    const eye = this.h.player.position;
    const k = smooth(t / 0.7) * (1 - smooth((t - 9) / 17));
    this.sizzle?.set(k, Math.hypot(eye.x - TANK.x, eye.z - TANK.z));
    if (t > 28 && this.sizzle) {
      this.sizzle.stop();
      this.sizzle = null;
    }
  }

  /** The look of it, once they're drawn where they are. */
  private burnt(dt: number): void {
    if (this.burnT === null) return;
    [this.man('a'), this.man('d')].forEach((m, i) => this.melts[i].update(this.burnT! > 40 ? 0 : dt, m.e.suffering?.mouth ?? 0.3));
  }

  /**
   * Alive and with nothing under his own control: his hands at his face and his chest, tearing at
   * it; his back arching, his heels going, all in fits that come and let go of him. (He's limp: it's
   * his body that's pushed about, and how it falls is its own affair.)
   */
  private writhe(m: Man, i: number, dt: number, s: number, k: number): void {
    const e = m.e;
    if (k <= 0) return;
    e.stir();
    e.unleash(0.1, 5.5);
    const parts = e.ragdollParts();
    const P = (n: string): CANNON.Body | undefined => parts.get(n);
    const f = this.spasm[i];
    if ((f.t -= dt) <= 0) {
      f.t = 0.16 + 0.34 * Math.random();
      f.v.set(Math.random() - 0.5, Math.random() * 0.8 - 0.1, Math.random() - 0.5).normalize();
      f.k = 0.35 + 0.65 * Math.random();
    }
    const head = P('head');
    const torso = P('torso');
    if (!head || !torso) return;
    const grip = (b: CANNON.Body, to: THREE.Vector3, rate: number): void => {
      const h = Math.min(1, dt * 11) * k;
      b.velocity.x += ((to.x - b.position.x) * rate - b.velocity.x) * h;
      b.velocity.y += ((to.y - b.position.y) * rate - b.velocity.y + 1.2) * h;
      b.velocity.z += ((to.z - b.position.z) * rate - b.velocity.z) * h;
    };
    const face = e.faceWorld(V(0, 1.55, -0.16), 0, V(0, 0, 0));
    const chest = e.boneWorld('Chest');
    const front = face.clone().sub(e.boneWorld('Head')).setY(0).normalize();
    for (const [n, a] of [['foreL', 0], ['foreR', 1.7]] as const) {
      const b = P(n);
      if (!b) continue;
      // One at his face, the other at his chest; then out, clutching at nothing; and round again
      const c = (s * 0.62 + a * 0.6 + i * 0.4) % 2;
      const to = c < 0.95 ? face.clone() : c < 1.5 ? chest.clone().addScaledVector(front, 0.2) : chest.clone().addScaledVector(front, 0.55).add(V(0, 0.42, 0));
      to.add(V(0.06 * Math.sin(s * 19 + a), 0.05 * Math.sin(s * 23 + a * 2), 0.06 * Math.cos(s * 17 + a)));
      grip(b, to, 9);
    }
    const kick = dt * 26 * k * f.k;
    torso.angularVelocity.x += f.v.x * kick * 1.1;
    torso.angularVelocity.z += f.v.z * kick * 1.1;
    torso.velocity.y += dt * 9 * k * f.k * Math.max(0, f.v.y + 0.2);
    head.angularVelocity.x += f.v.z * kick * 1.5;
    head.angularVelocity.y += Math.sin(s * 13 + i) * kick * 1.6;
    for (const [n, a] of [['shinL', 0], ['shinR', 2.4]] as const) {
      const b = P(n);
      if (!b) continue;
      const go = Math.max(0, Math.sin(s * 8.3 + a + i));
      b.velocity.y += dt * 30 * k * go;
      b.velocity.x += dt * 14 * k * go * f.v.x;
      b.velocity.z += dt * 14 * k * go * f.v.z;
    }
  }

  /** Stood there watching it. */
  private doMelt(dt: number, _g: number): void {
    const t = this.bt;
    const a = this.man('a');
    const d = this.man('d');
    if (this.once('in')) {
      this.lullFrom = this.eye.clone();
      this.arms.noLegs();
      this.breath = 1.2;
      this.h.audio.splash(true);
      for (const [s, g] of [['r', guardR], ['l', guardL]] as const) {
        const down = key(1.5, V(0.27, -0.6, -0.1), V(0, 0.1, -1), V(-1, 0, 0), V(0.6, -1, 0.3), SH, HAND.relaxed);
        this.arms.play(s, [g(0), g(0.7), s === 'r' ? down : mirrorKey(down)], 0.2);
      }
    }
    // Over to it, a step at a time, no nearer than he has to be
    const side = V(-TO_TANK.z, 0, TO_TANK.x);
    const near = TANK.clone().addScaledVector(TO_TANK, -2.75).addScaledVector(side, 0.3).setY(EYE);
    const go = smooth((t - 0.15) / 1.9);
    this.eye.lerpVectors(this.lullFrom, near, go);
    this.eye.y = EYE - 0.018 * Math.abs(Math.sin(go * 9));
    this.roll *= 1 - Math.min(1, dt * 3);
    this.slip.multiplyScalar(1 - Math.min(1, dt * 3));
    this.slipRoll *= 1 - Math.min(1, dt * 3);
    if (t > 0.25) this.slowTo(0.45, 3);
    if (t > 0.9) this.slowTo(1, 2);
    const A = a.e.boneWorld('UpperChest').lerp(a.e.boneWorld('Head'), 0.6);
    const D = d.e.boneWorld('UpperChest').lerp(d.e.boneWorld('Head'), 0.6);
    // The two of them; the one; the other; and what's left of the pair of them
    const mid = A.clone().add(D).multiplyScalar(0.5);
    const on = t < 1.5 ? mid : t < 3.6 ? D : t < 6 ? A : mid;
    this.star = t < 3.6 && t > 1.5 ? d : a;
    this.look(on, dt, 3.2);
    this.fovWant = t < 1.5 ? 43 : t < 6 ? 36 - 4 * smooth((t - 2) / 3) : 50;
    if (this.passed(0.7) || this.passed(1.5)) this.h.audio.scuff();
    if (t > 7.5) this.go('lull');
  }

  /** The front kick: the knee up into the view, the leg out long into his breastbone at `t`, held there, and down. */
  private legKeys(t: number): LegKeys {
    return {
      at: V(0.15, -0.6, 0.02),
      hip: [nk(0, -1.45), nk(t - 0.09, 0.62, 'out'), nk(t - 0.05, 0.6), nk(t, 0.24), nk(t + 0.1, 0.2, 'out'), nk(t + 0.3, 0.1), nk(t + 0.6, -1.5)],
      turn: [nk(0, 0), nk(t - 0.09, 0.08), nk(t, 0.12), nk(t + 0.3, 0.1), nk(t + 0.6, 0)],
      knee: [nk(0, 0.4), nk(t - 0.09, 2.15, 'out'), nk(t - 0.05, 1.95), nk(t, 0.12), nk(t + 0.1, 0.06, 'out'), nk(t + 0.3, 0.5), nk(t + 0.6, 0.4)]
    };
  }

  // ================================================================ 9. and breathe

  private doLull(dt: number, _g: number): void {
    // (it's as far back to the gun as it is: the walk takes as long as it takes)
    const far = this.lullFar;
    const t = this.bt < 1.3 ? this.bt : Math.max(1.3, this.bt - far);
    if (this.once('in')) {
      this.slowTo(1, 5);
      this.breath = 1.6;
      this.fovWant = 74;
      this.arms.noLegs();
      this.lullFrom = this.eye.clone();
      this.lullFar = Math.max(0, (this.eye.distanceTo(this.h.gun.position) - 3) / 3.1);
      // His fists come down, and he has a look at them
      const look = (s: number): ReturnType<typeof key>[] => {
        const a = locked(key(0.55, V(0.13, -0.2, -0.34), V(-0.35, 0.62, -0.7), V(-0.25, 0.2, 0.95), V(0.8, -0.9, 0.1), SH, HAND.fist), 0.3);
        const b = locked(key(1.2, V(0.14, -0.19, -0.35), V(-0.35, 0.62, -0.7), V(-0.2, 0.25, 0.95), V(0.8, -0.9, 0.1), SH, HAND.relaxed), 0.3);
        const c = key(1.62, V(0.3, -0.56, -0.12), V(0, -0.2, -1), V(-1, 0, 0), V(0.6, -1, 0.3), SH, HAND.relaxed);
        const ks = [guardR(0), a, b, c];
        return s > 0 ? ks : ks.map(mirrorKey);
      };
      this.arms.play('r', look(1), 0.1);
      this.arms.play('l', look(-1), 0.1);
    }
    if (this.passed(1.0)) this.h.audio.groan(0.3);
    const back = V(STAND.x, EYE, STAND.z);
    const mess = V(TANK.x - 0.6, 0.5, TANK.z - 0.8);
    const gun = this.h.gun.position;
    if (t < 0.5) this.look(mess, dt, 4);
    else if (t < 1.15) this.look(this.lullFrom.clone().add(V(TO_TANK.x, -0.72, TO_TANK.z)), dt, 6);
    else if (t < 1.5) this.look(this.man('c').e.boneWorld('Head'), dt, 5);
    else if (t < 2.45) this.look(gun, dt, 7);
    else this.look(V(-1.2, 1.35, 8.5), dt, 5);
    // Over to the gun, down for it, and back up with it
    const near = gun.clone().add(V(-0.25, 0, 0.5)).setY(EYE);
    const go = smooth((this.bt - 1.3) / (0.75 + far));
    const on = smooth((t - 2.35) / 0.7);
    this.eye.lerpVectors(this.lullFrom, near, go).lerp(back, on);
    const dip = Math.sin(Math.PI * clamp01((t - 1.75) / 0.85));
    this.eye.y = EYE - 0.86 * dip * dip - 0.02 * Math.abs(Math.sin(go * 7)) - 0.02 * Math.abs(Math.sin(on * 6));
    if (t > 1.72 && this.bt > 1.72 + far && this.once('reach')) {
      const g = this.h.gun;
      this.arms.grab('r', () => {
        const p = g.getWorldPosition(V(0, 0, 0));
        return { p: p.add(V(-0.02, 0.1, 0.1)), along: V(0.15, -0.55, -0.8).normalize(), palm: V(0.05, -0.8, 0.55).normalize(), pole: V(1, -0.2, 0.4), shape: t < 2 ? HAND_OPEN : HAND_HOOK };
      }, 0.32);
    }
    if (t > 2.16 && this.once('up')) {
      this.h.gun.visible = false;
      this.arms.off();
      this.h.audio.clink();
      this.h.rearm();
    }
    if (t > 3.15) {
      this.beat = 'done';
      this.lightsBack();
      this.ui.classList.remove('on');
      Enemy.between = false;
      this.fovKick = 0;
      this.h.player.camera.fov = 74;
      this.h.player.camera.updateProjectionMatrix();
    }
  }
  private lullFrom = V(0, 0, 0);
  private lullFar = 0;

  // ================================================================ the rest

  /** Restarted from after it: how it was left. */
  aftermath(): void {
    this.beat = 'done';
    const spots: [Man['name'], number, number, number][] = [
      ['a', TANK.x, TANK.z, this.faceYaw(TANK, RING)],
      ['b', 1.25, 2.9, 1.0],
      ['c', -0.7, 3.9, -0.3],
      ['d', TANK.x - 0.55, TANK.z - 0.55, this.faceYaw(TANK, RING) + 2.6]
    ];
    this.openTank();
    // (the first of them, as he was once he'd got up again)
    this.man('a').e.removeCorpse();
    this.man('a').e = this.again;
    for (const [n, x, z, y] of spots) {
      const m = this.man(n);
      m.e.root.visible = true;
      this.stand(m, x, z, y);
      if (n === 'a') {
        // Sat down in it, his back to what's left of the glass and his legs out over the front
        m.e.position.y = -0.34;
        m.e.pose = { handR: V(0.34, 0.95, -0.25), handL: V(-0.36, 0.92, -0.12), elbow: V(1, 0, 0.4), curl: 0.3, liftL: 1.32, liftR: 1.18, lean: 0.12, head: new THREE.Euler(-0.3, 0.35, 0.2) };
        m.e.ragdollFromPose = m.e.ragdollKeepBends = true;
      }
      m.e.bleed(1);
      if (n === 'c') {
        m.e.crushJaw(1);
        this.breakMouth();
      }
      m.e.update(1 / 60);
      const way = n === 'a' ? TO_TANK.clone() : V(Math.random() - 0.5, 0.1, Math.random() - 0.5).normalize();
      m.e.die(m.e.headWorld(V(0, 0, 0)), way, this.h.world, 'head', 0.5, { wound: false });
      if (m.syr) {
        m.syr.removeFromParent();
        m.syr = null;
      }
    }
    for (const m of this.melts) m.eat = 1;
    this.burnT = 60;
    this.openDoors(1);
    const tank = this.h.level.tanks.find((q) => Math.hypot(q.x - TANK.x, q.z - TANK.z) < 0.3);
    if (tank) {
      this.h.tanks.smash(tank, TO_TANK, true, true);
      const i = this.h.level.shootables.indexOf(tank.glass);
      if (i >= 0) this.h.level.shootables.splice(i, 1);
    }
  }

  /** After it's over: what's still wet, and still running down his face. */
  after(dt: number, sdt: number): void {
    this.burn(sdt);
    this.burnt(sdt);
    this.wet.update(sdt);
    this.lens.update(dt);
  }

  /** Straight to a beat (the tests): everyone it needs, where it needs them. */
  jump(b: BrawlBeat): void {
    this.asked = null;
    this.ui.classList.remove('on');
    this.ts = this.tsWant = 1;
    this.arms.off();
    this.arms.noLegs();
    this.h.disarm();
    this.h.gun.visible = true;
    this.h.gun.position.set(1.35, 0.055, -0.35);
    this.openDoors(1);
    this.smashAt = null;
    this.slip.set(0, 0, 0);
    this.slipRoll = this.roll = 0;
    const order: BrawlBeat[] = ['burst', 'tackle', 'floor', 'up', 'hook', 'slip', 'kick', 'melt', 'lull'];
    const n = order.indexOf(b);
    for (const m of this.men) {
      m.e.root.visible = true;
      if (m.e.alive && n >= 2) {
        this.stand(m, m.mark.x, m.mark.z, this.faceYaw(m.mark, RING));
        this.start(m, this.toMark(m));
      }
    }
    if (n >= 2) this.eye.copy(DOWN);
    this.yaw = Math.PI;
    this.pitch = n === 2 || n === 3 ? 1.17 : 0;
    if (n >= 3) {
      const a = this.man('a');
      if (a.syr) {
        a.syr.removeFromParent();
        a.syr = null;
      }
      a.e.bleed(1);
      a.e.update(1 / 60);
      this.kickedOff(a);
    }
    if (n >= 4) this.eye.set(RING.x, EYE, RING.z);
    if (n >= 5) this.drop(this.man('b'), V(1, 0.4, 0.6), V(0, -5, 0));
    if (n >= 6) this.drop(this.man('c'), V(-0.3, 0.2, 1.4), V(1.6, 0, 0));
    this.go(b);
  }

  dispose(): void {
    Enemy.between = false;
    this.ui.remove();
    this.wet.dispose();
    this.lens.dispose();
    this.arms.dispose();
    this.sizzle?.stop();
    for (const m of this.melts) m.dispose();
    this.xray.dispose();
    this.maw?.dispose();
    this.stuck?.removeFromParent();
  }
}

/** (so a kind of wet can be named by whoever's drawing it) */
export type { Wet };
