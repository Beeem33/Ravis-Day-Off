import { farOff } from '../entities/FarBody';
import * as THREE from 'three';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { Controls, keyName } from '../core/Controls';
import { CombatScene } from './CombatScene';
import { IntroOfficeBuilder, type IntroLevelData } from '../environment/IntroOfficeBuilder';
import { PrologueBuilder, type PrologueData, type Gate, type Seat } from '../environment/PrologueBuilder';
import type { Collider } from '../environment/OfficeLevelBuilder';
import { FPSPlayer } from '../entities/FPSPlayer';
import { Enemy } from '../entities/Enemy';
import { DialogueBox, type DialogueLine } from '../ui/DialogueBox';
import { LightBudget } from '../fx/LightBudget';
import { flatTopMullet } from './OfficePhotos';
import { PrologueRager, RAGE_HOLD } from './PrologueRager';
import type { VoicePlayer } from '../core/AudioManager';
import { Receptionist, RECEPTION_LOOKS, type StandAct } from '../entities/Receptionist';
import { Sandstorm } from '../environment/Sandstorm';
import { PrologueStreet } from './PrologueStreet';
import { StreetLife } from '../environment/StreetLife';
import { foldRig } from '../environment/mergeStatic';
import { doneInPose, Flurry, listTexture, PaperDesk, rowPose, shoutPose, throwPose } from './CallFloorChaos';
import { ACT_LEN, deskActPose, mixPose, typingPose, type DeskAct, type Pose } from './StaffPoses';

export { typingPose };

/**
 * The prologue: Ravi's walk in to work, the morning it all happens.
 *
 * Maheer meets him in the lobby and takes him through to the back — the
 * gates, the corridor with its jammed shutter and the delivery nobody's
 * moved, and down the call floor, everyone on their headsets — to his own
 * office, where the new terms are waiting on his screen. The controls come
 * up one at a time as the walk needs them: look, move, the badge, sprint,
 * crouch, vault. At his desk it fades, and the story picks up at his
 * computer (IntroLevelScene).
 *
 * Nothing here can hurt him and there are no guns: the quick attack and the
 * drinks are switched off for it.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const WALK = 2.6;
const RUN = 5.4;
const DESK = V(-5, 0, -1.3);
const P_MAHEER = 0.92;
/** The desk by the office door the man losing it on a call sits at, and what he's shouting. */
const RAGER_AT = V(20.6, 0, 3.0);
const RAGE_CLIP = 'audio/do-not-redeem.mp3';

/** One stop on Maheer's way: where to, how, and what has to have happened before he goes on from it. */
interface Node {
  at: THREE.Vector3;
  run?: boolean;
  /** Ducking under the shutter on the way to it. */
  duck?: boolean;
  /** A hop over the pallet on the way to it. */
  hop?: boolean;
  /** Seconds to stand there once he's arrived. */
  pause?: number;
  /** Once there, he doesn't go on until this says so. */
  hold?: () => boolean;
  /** As he arrives. */
  arrive?: () => void;
  /** As he sets off from the one before. */
  leave?: () => void;
}

interface Person {
  e: Enemy;
  seat?: Seat;
  /** What they're doing. */
  job: 'type' | 'call' | 'read' | 'lean' | 'chat' | 'copy' | 'guard' | 'lead' | 'priya' | 'rage' | 'papers' | 'shout' | 'spin' | 'done' | 'row' | 'run';
  phase: number;
  /** For the team lead: where he's pacing between, and where he is in it. */
  beat?: { a: THREE.Vector3; b: THREE.Vector3; k: number; dir: number; rest: number };
  /** Round and round the floor with a list for somebody: the way, and which corner's next. */
  round?: { way: THREE.Vector3[]; i: number; v: number };
  /** Seconds into throwing something (undefined when not), and whether that's a plane. */
  toss?: number;
  plane?: boolean;
  /** Seconds before the next burst of typing from this desk. */
  clatter: number;
  /** Updated last at, for the far ones (they're drawn every frame, posed less often). */
  idle: number;
  looking: boolean;
  /** At a desk: something they break off to do for a few seconds, and when the next one comes. */
  act?: DeskAct;
  actT?: number;
  nextAct?: number;
}

type Tip = 'look' | 'move' | 'badge' | 'sprint' | 'crouch' | 'vault' | 'flirt';

/**
 * Ravi trying his luck at the front desk: each line, and what the two of them
 * (the one on the left, the one on the right) are doing while it's said.
 */
const FLIRT: { who: 'RAVI' | 'AMBER' | 'JADE'; text: string; left?: StandAct; right?: StandAct }[] = [
  { who: 'RAVI', text: 'Morning, ladies. Is the air con broken, or is it just you two?' },
  { who: 'AMBER', text: 'Ravi! We were just talking about you.', left: 'listen', right: 'lean' },
  { who: 'JADE', text: "You've walked past this desk for two years, and that's your line?", left: 'laugh', right: 'hip' },
  { who: 'RAVI', text: "I've been working on it for two years.", left: 'laugh', right: 'laugh' },
  { who: 'AMBER', text: "Aw. He's cute when he's nervous.", left: 'hair', right: 'hip' },
  { who: 'JADE', text: 'So are you going to ask us, or just stand there?', left: 'hair', right: 'listen' },
  { who: 'RAVI', text: "Six o'clock, right out front. I'm taking you both out on a date.", left: 'lean', right: 'hair' }
];
const PITCH: Record<string, number> = { RAVI: 1.0, AMBER: 1.5, JADE: 1.32 };
/** Where he stands for it, in front of the middle of the desk. */
const FLIRT_AT = V(86, 0, -4.75);

export class PrologueScene extends CombatScene<PrologueData> {
  /**
   * A phone, for somebody sat looking at one: its body-frame spot between
   * their hands (the 'read' pose), screen lit and tipped up toward their face.
   */
  static heldPhone(): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.009, 0.148), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.4 }));
    g.add(body);
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const x = c.getContext('2d')!;
    const grd = x.createLinearGradient(0, 0, 0, 128);
    grd.addColorStop(0, '#3b6fb6');
    grd.addColorStop(1, '#1d2d55');
    x.fillStyle = grd;
    x.fillRect(0, 0, 64, 128);
    x.fillStyle = 'rgba(255,255,255,0.85)';
    for (let i = 0; i < 6; i++) x.fillRect(8, 22 + i * 16, 30 + ((i * 17) % 18), 6);
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.136), new THREE.MeshBasicMaterial({ map: tx }));
    screen.rotation.x = -Math.PI / 2;
    screen.rotation.z = Math.PI;
    screen.position.y = 0.0051;
    g.add(screen);
    // Between the hands, tipped up toward his face
    g.position.set(0, 1.02, -0.33);
    g.rotation.x = 0.75;
    return g;
  }

  /** No quick attack, no drinks machine wheel: he's not armed yet. */
  static noQuickMelee = true;
  static noVending = true;

  private intro!: IntroLevelData;
  private colliders: Collider[] = [];
  private lamps!: LightBudget;
  private maheer!: Enemy;
  private people: Person[] = [];
  private everyone: Enemy[] | null = null;
  /** The two on the front desk. */
  private reception: Receptionist[] = [];
  /** Out through the glass: the market's people and the traffic. */
  private street!: StreetLife;
  /** And what's blowing down it. */
  private storm!: Sandstorm;
  /** The three it's got the better of. */
  private blown!: PrologueStreet;
  private shoutEl!: HTMLElement;
  private wind: { set(k: number): void; stop(): void } | null = null;
  private dialogue!: DialogueBox;
  private room: { set(k: number): void; stop(): void } | null = null;
  /** The man at the desk by the office door, losing it at whoever's on his line; and him, on loop. */
  private rager: Person | null = null;
  private ragerCtl: PrologueRager | null = null;
  private rageVoice: VoicePlayer | null = null;
  /** The desk by the fan, with two feet of call lists on it. */
  private papers: PaperDesk | null = null;
  private flurry = new Flurry();
  private tossIn = 2;
  /** Ravi's been onto the call floor: the man's clip goes on past its hold. */
  private raviOnFloor = false;
  /** Seconds into his clip (kept to the clip itself once it's playing); below 0 till Ravi's on the floor. */
  private rageT = -1;

  private nodes: Node[] = [];
  private node = 0;
  private from = new THREE.Vector3();
  private seg = 0;
  private segLen = 1;
  private moving = false;
  private dwell = 0;
  private talked = new Set<string>();

  private t = 0;
  private fade = 1;
  private leaving = false;
  private done = false;
  /** Under way: `out` is seconds since the last word, below 0 till then. It only happens the once. */
  private flirt: { t: number; out: number; from: THREE.Vector3; yaw: number; pitch: number; fov: number; look: number } | null = null;
  private flirted = false;
  private bars!: HTMLElement;
  private tip: Tip | null = null;
  private tipsDone = new Set<Tip>();
  private lookAccum = 0;
  private sprintT = 0;
  private ringIn = 3;
  private liftT = 0;
  private doorOpen = 0;
  private doorPivot: THREE.Group | null = null;

  private ui!: HTMLElement;
  private tipEl!: HTMLElement;
  private objective!: HTMLElement;
  private fadeEl!: HTMLElement;
  private unsubs: (() => void)[] = [];
  private clickHandler = (): void => {
    if (!this.ctx.input.pointerLocked && !this.leaving) this.ctx.input.requestPointerLock();
  };

  constructor(ctx: GameContext) {
    super(ctx);
  }

  // -------------------------------------------------------------- lifecycle

  enter(): void {
    const { bus, input, audio } = this.ctx;
    this.scene.background = new THREE.Color(0xc79a63);
    this.scene.fog = new THREE.Fog(0xc79a63, 62, 190);

    this.level = new PrologueBuilder().build();
    this.intro = new IntroOfficeBuilder().build();
    this.scene.add(this.level.group, this.intro.group);
    this.street = new StreetLife(this.level.street);
    this.scene.add(this.street.group);
    this.storm = new Sandstorm(this.level.street.x0, 32);
    this.scene.add(this.storm.group);
    this.blown = new PrologueStreet(this.level.street.x0, this.staff(V(this.level.street.x0 + 2, 0, -30), Math.PI, 1207, 'STREET'), audio);
    this.scene.add(this.blown.group);
    this.colliders = [...this.level.colliders, ...this.intro.colliders];
    // The side door in the office is shut this morning
    this.colliders.push({ box: new THREE.Box3(V(2.45, 0, -3.15), V(3.95, 2.25, -2.85)) });
    this.world = this.createPhysicsWorld(this.colliders);
    // The ceiling lights of both: a handful of real lights, given to the nearest
    this.lamps = new LightBudget(this.scene, 10);
    this.lamps.adopt(this.level.group, () => 0);
    this.lamps.adopt(this.intro.group, () => 0);
    // The office's door out, put on a hinge so it can be opened from this side
    {
      const [leaf, handle] = this.intro.exitDoor;
      const pivot = new THREE.Group();
      pivot.position.set(13.84, 0, -0.85);
      this.intro.group.add(pivot);
      pivot.attach(leaf);
      pivot.attach(handle);
      this.doorPivot = pivot;
    }

    this.player = new FPSPlayer(this.level.playerSpawn.clone(), this.level.playerSpawnYaw, input, audio, bus);
    this.player.pitch = -0.04;
    this.scene.add(this.player.camera);

    this.buildPeople();
    this.buildRoute();
    this.buildUI();
    this.dialogue = new DialogueBox(this.ctx.uiRoot, audio);
    this.room = audio.officeRoom();
    this.wind = audio.sandWind();

    this.unsubs.push(
      bus.on(Events.Resize, () => {
        this.player.camera.aspect = window.innerWidth / window.innerHeight;
        this.player.camera.updateProjectionMatrix();
      })
    );
    document.addEventListener('click', this.clickHandler);
    input.requestPointerLock();
  }

  exit(): void {
    for (const u of this.unsubs) u();
    document.removeEventListener('click', this.clickHandler);
    this.room?.stop();
    this.papers?.dispose();
    this.wind?.stop();
    this.storm.dispose();
    this.rageVoice?.stop();
    this.dialogue.destroy();
    this.ui.remove();
    this.lamps.dispose();
    this.street.dispose();
    this.blown.dispose();
    this.ctx.input.exitPointerLock();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  protected killEnemy(): void {
    /* nobody dies on the way in */
  }

  // ------------------------------------------------------------------ people

  private staff(at: THREE.Vector3, yaw: number, seed: number, name = 'STAFF'): Enemy {
    const e = new Enemy(at.clone(), yaw, seed, { name, civilian: true });
    e.naturalArms = true;
    const shirts = [0x2f4a6b, 0xe8e6df, 0x6b2f3a, 0x3b5a3a, 0x5b5f66, 0x8a6a4a, 0x1f2a44, 0xb8c4d0, 0x4a3b5e];
    e.restyleCrew({ cap: false, shirt: shirts[seed % shirts.length], glasses: seed % 4 === 1 });
    e.hideWeapon();
    e.setCalm();
    this.scene.add(e.root);
    return e;
  }

  /** A headset as worn: the band over the top of the head, a cup on each ear, the mic round to the mouth (model rest space). */
  static wornHeadset(): THREE.Group {
    const g = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x1b1c1f, roughness: 0.5 });
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.106, 0.008, 6, 20, Math.PI), dark);
    band.position.set(0, 1.62, 0.0);
    g.add(band);
    for (const s of [-1, 1]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.022, 14), dark);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(s * 0.104, 1.6, 0.005);
      g.add(cup);
    }
    const from = V(-0.11, 1.585, -0.01);
    const to = V(-0.035, 1.5, -0.1);
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, from.distanceTo(to), 6), dark);
    boom.position.copy(from).add(to).multiplyScalar(0.5);
    boom.quaternion.setFromUnitVectors(V(0, 1, 0), to.clone().sub(from).normalize());
    g.add(boom);
    const mic = new THREE.Mesh(new THREE.SphereGeometry(0.009, 8, 6), dark);
    mic.position.copy(to);
    g.add(mic);
    // (one thing to draw, not six: there's one on everybody)
    foldRig([g]);
    return g;
  }

  private buildPeople(): void {
    // Maheer: the haircut
    this.maheer = new Enemy(V(84.6, 0, 1.4), -Math.PI / 2, 877, { name: 'MAHEER', civilian: true });
    this.maheer.naturalArms = true;
    this.maheer.restyleCrew({ cap: false, shirt: 0x1f1f24, glasses: false });
    this.maheer.setHair('Buzz');
    this.maheer.wear(flatTopMullet());
    this.maheer.hideWeapon();
    this.maheer.setCalm();
    this.scene.add(this.maheer.root);

    // Everyone sitting down: at the desks, on reception, on the sofas
    let seed = 300;
    this.level.seats.forEach((s, i) => {
      if (s.kind === 'reception') {
        const k = this.reception.length;
        const r = new Receptionist(s.pos, s.yaw, RECEPTION_LOOKS[k % RECEPTION_LOOKS.length], k * 2.4, s.chair);
        this.scene.add(r.e.root);
        this.reception.push(r);
        return;
      }
      const e = this.staff(s.pos, s.yaw, seed++);
      e.setSitting(true, true);
      const job: Person['job'] = s.kind === 'sofa' ? (i % 2 ? 'read' : 'lean') : i % 3 === 1 ? 'call' : 'type';
      if (s.kind === 'desk') e.wear(PrologueScene.wornHeadset());
      if (job === 'read') e.root.add(PrologueScene.heldPhone());
      this.people.push({ e, seat: s, job, phase: Math.random() * 10, clatter: Math.random() * 2, idle: 0, looking: false });
    });
    // The one nearest the office door, in the grey shirt: whoever's on his line, he's had enough of them
    {
      let best: Person | null = null;
      for (const p of this.people) {
        if (p.seat?.kind !== 'desk') continue;
        if (!best || p.seat.pos.distanceTo(RAGER_AT) < best.seat!.pos.distanceTo(RAGER_AT)) best = p;
      }
      if (best?.seat) {
        best.job = 'rage';
        best.e.setRage(0.5);
        this.rager = best;
        this.ragerCtl = new PrologueRager(best.e, best.seat.pos, best.seat.yaw, best.seat.chair, this.level.ragerDesk, this.ctx.audio);
      }
    }
    this.uproar();
    // Priya at her desk, in the office at the end
    {
      const cw = this.intro.coworkerSpawn;
      const e = new Enemy(cw.pos.clone(), cw.yaw, 0, { name: 'PRIYA', civilian: true });
      e.naturalArms = true;
      e.setSitting(true, true);
      this.scene.add(e.root);
      this.people.push({ e, job: 'priya', phase: 2, clatter: 1, idle: 0, looking: false });
    }
    // Standing about: the guard by the gates, two at the cooler, one at the copier, the floor's team lead
    const guard = this.staff(V(76.3, 0, -2.35), -Math.PI / 2 - 0.5, 41, 'SECURITY');
    guard.restyleCrew({ cap: true, shirt: 0x1d2330, glasses: false });
    this.people.push({ e: guard, job: 'guard', phase: 0, clatter: 99, idle: 0, looking: false });
    const c = this.level.cooler;
    const a = this.staff(V(c.x - 0.55, 0, c.z + 1.0), -Math.PI / 2 + 0.6, 52);
    const b = this.staff(V(c.x + 0.6, 0, c.z + 1.05), Math.PI / 2 - 0.6, 57);
    this.people.push({ e: a, job: 'chat', phase: 0, clatter: 99, idle: 0, looking: false }, { e: b, job: 'chat', phase: 1.7, clatter: 99, idle: 0, looking: false });
    const cp = this.level.copier;
    const copier = this.staff(V(cp.x, 0, cp.z - 0.85), Math.PI, 63);
    this.people.push({ e: copier, job: 'copy', phase: 0, clatter: 99, idle: 0, looking: false });
    const lead = this.staff(V(20, 0, -7.1), -Math.PI / 2, 71, 'TEAM LEAD');
    lead.restyleCrew({ cap: false, shirt: 0xe8e6df, glasses: true });
    this.people.push({ e: lead, job: 'lead', phase: 0, clatter: 99, idle: 0, looking: false, beat: { a: V(24.4, 0, -7.1), b: V(41, 0, -7.1), k: 0, dir: 1, rest: 0 } });
  }

  /** The floor this morning: who's shouting, who's given up, who's running about, and the man by the fan. */
  private uproar(): void {
    this.scene.add(this.flurry.group);
    const desks = this.people.filter((p) => p.seat?.kind === 'desk' && p.job !== 'rage');
    const pd = this.level.paperDesk;
    const his = pd && desks.find((p) => p.seat === pd.seat);
    if (pd && his) {
      his.job = 'papers';
      this.papers = new PaperDesk(his.e, pd, this.ctx.audio, his.phase);
      this.scene.add(this.papers.group);
    }
    desks.filter((p) => p !== his).forEach((p, i) => {
      if (i % 6 === 2) {
        // Up on his feet, the chair shoved back behind him
        p.job = 'shout';
        p.e.setSitting(false, true);
        const back = p.seat!.yaw === 0 ? 1 : -1;
        const ch = p.seat!.chair;
        if (ch) {
          ch.position.z += back * 0.5;
          ch.position.x += i % 4 ? 0.2 : -0.2;
          ch.rotation.y += 0.9;
        }
        p.e.position.z -= back * 0.02;
      } else if (i % 9 === 4) p.job = 'done';
      else if (i === 7 || i === 21) p.job = 'spin';
    });
    // A row in the gap between the desks
    const add = (p: Omit<Person, 'clatter' | 'idle' | 'looking'>): void => {
      this.people.push({ clatter: 99, idle: 0, looking: false, ...p });
    };
    // (each with a call list in the left hand)
    const withList = (e: Enemy): Enemy => {
      const list = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.003, 0.21), new THREE.MeshLambertMaterial({ map: listTexture(5) }));
      e.holdProp(list, 0.1, 'L');
      return e;
    };
    add({ e: this.staff(V(29.5, 0, -2.35), -0.35, 82), job: 'row', phase: 0 });
    add({ e: withList(this.staff(V(29.2, 0, -3.25), Math.PI - 0.35, 85)), job: 'row', phase: 1.6 });
    // And two with lists to get to somebody, round and round
    add({ e: withList(this.staff(V(35.95, 0, 1.4), 0, 91)), job: 'run', phase: 0, round: { way: [V(35.95, 0, 7.1), V(42.6, 0, 7.1), V(42.6, 0, 1.4), V(35.95, 0, 1.4)], i: 0, v: 2.7 } });
    add({ e: withList(this.staff(V(15.7, 0, -7.1), 0, 95)), job: 'run', phase: 2, round: { way: [V(22.55, 0, -7.1), V(22.55, 0, -1.4), V(15.9, 0, -1.4), V(15.9, 0, -7.1)], i: 0, v: 2.5 } });
  }

  /** Somebody's thrown something: off it goes from their hand to a desk or the carpet a way off. */
  private fling(p: Person): void {
    const from = p.e.rightHandWorld();
    const yaw = p.e.yaw + (Math.random() - 0.5) * 1.3;
    const far = p.plane ? 5 + Math.random() * 5 : 2.5 + Math.random() * 3;
    const to = V(THREE.MathUtils.clamp(from.x - Math.sin(yaw) * far, 15.2, 43), 0.03, THREE.MathUtils.clamp(from.z - Math.cos(yaw) * far, -8.9, 8.9));
    // (not into the middle of the screens between two desks)
    if (Math.abs(Math.abs(to.z) - 4.2) < 0.9) to.z += Math.sign(Math.abs(to.z) - 4.2 || 1) * Math.sign(to.z) * 1.3;
    this.flurry.toss(from, to, !!p.plane);
  }

  // -------------------------------------------------------------- Maheer's way

  /** Lines waiting for the box (one exchange doesn't talk over another). */
  private queue: { lines: DialogueLine[]; auto: number; then?: () => void }[] = [];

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
      // the next exchange, once this one's finished
      setTimeout(() => this.nextLines(), 0);
    }, q.auto);
  }

  private get ravi(): THREE.Vector3 {
    return this.player.position;
  }

  private buildRoute(): void {
    const L = this.level;
    const M = (x: number, z: number, o: Omit<Node, 'at'> = {}): Node => ({ at: V(x, 0, z), ...o });
    const ga = L.gates.a;
    const greeted = (): boolean => this.talked.has('greet') && !this.dialogue.isActive;
    this.nodes = [
      M(84.6, 1.4, { hold: greeted }),
      M(77.6, -0.72),
      M(L.gates.a.mouth.x - 0.55, ga.mouth.z, {
        pause: 0.5,
        arrive: () => {
          this.ctx.audio.gateOpen();
          this.openGate(ga, 2.2);
        }
      }),
      M(72.2, -0.4, {
        hold: () => this.ravi.x < 74.2,
        arrive: () => this.say('badge', [{ speaker: 'MAHEER', text: 'Badge.', pitch: P_MAHEER }], 1.6)
      }),
      M(63.0, 0, {
        run: true,
        leave: () => this.say('run', [{ speaker: 'MAHEER', text: "Briefing's already started. Come on.", pitch: P_MAHEER }], 2.0)
      }),
      M(59.2, 0.25, {
        duck: true,
        hold: () => this.ravi.x < L.shutterX - 0.35,
        arrive: () => this.say('shutter', [{ speaker: 'MAHEER', text: "That shutter's been stuck for a week. Get under it.", pitch: P_MAHEER }], 2.4)
      }),
      M(53.4, 0),
      M(50.2, 0.3, {
        hop: true,
        hold: () => this.ravi.x < L.palletX0 - 0.1,
        arrive: () => this.say('pallet', [{ speaker: 'MAHEER', text: "Chairs. Nobody's moved them since Friday. Over you go.", pitch: P_MAHEER }], 2.4)
      }),
      M(44.4, 0),
      M(30.0, 0, {
        pause: 1.0,
        arrive: () => this.say('floor', [{ speaker: 'MAHEER', text: "Everyone's on already. He'll want you on the phones the second you're signed.", pitch: P_MAHEER }], 2.6)
      }),
      M(15.2, 0),
      M(9.0, 0),
      M(4.7, -0.55, {
        pause: 0.6,
        arrive: () =>
          this.say('priya', [
            { speaker: 'MAHEER', text: 'Morning, Priya.', pitch: P_MAHEER },
            { speaker: 'PRIYA', text: 'Morning. Nice hair.', pitch: 1.25 },
            { speaker: 'MAHEER', text: 'Thank you.', pitch: P_MAHEER }
          ], 1.6)
      }),
      M(0.9, 0.95, {
        hold: () => {
          if (this.dialogue.isActive) return false;
          if (!this.talked.has('desk') && this.ravi.distanceTo(V(0.9, 0, 0.95)) < 3.4)
            this.say('desk', [
              { speaker: 'MAHEER', text: 'The new terms are up on your screen. Sign them before the briefing — he wants everyone done today.', pitch: P_MAHEER },
              { speaker: 'MAHEER', text: "I'll save you a seat.", pitch: P_MAHEER }
            ], 2.4, () => this.setObjective('GO TO YOUR DESK'));
          return this.talked.has('desk') && !this.dialogue.isActive;
        }
      }),
      M(12.5, 0, { arrive: () => (this.maheer.root.visible = false) })
    ];
    // He's stood at the first already
    this.from.copy(this.maheer.position);
    this.node = 1;
    this.moving = false;
  }

  /** When each open gate's to shut. */
  private gateShut = new Map<Gate, number>();

  private openGate(g: Gate, closeAfter: number): void {
    g.target = 1;
    this.gateShut.set(g, this.t + closeAfter);
  }

  /**
   * The gates only want a badge on the way in. Coming back out to the lobby
   * they open by themselves as he walks up to them, and shut behind him; and
   * neither way does one shut on him.
   */
  private updateGates(): void {
    const r = this.ravi;
    const L = this.level;
    // (heading out: that way he's going, or that way he's looking)
    const out = -Math.sin(this.player.yaw) > 0.25;
    for (const g of [L.gates.a, L.gates.b]) {
      const from = r.x - (g.mouth.x - 1.2);
      const lane = Math.abs(r.z - g.mouth.z) < 0.72;
      if (out && lane && from < 0.1 && from > -2.4) {
        if (g.target === 0) this.ctx.audio.gateOpen();
        this.openGate(g, 0.5);
      }
      if (g.target > 0 && this.t > (this.gateShut.get(g) ?? 0) && !(lane && Math.abs(from) < 0.8)) g.target = 0;
    }
  }

  /** Maheer, a frame: on to the next stop if he can, or stood waiting for Ravi. */
  private updateMaheer(dt: number): void {
    const m = this.maheer;
    const n = this.nodes[this.node];
    if (!n) {
      m.setWalk(0);
      return;
    }
    const eye = this.player.eyePosition();
    if (this.flirt) {
      // (he can wait)
      m.setWalk(0);
      m.setRun(false);
      m.faceToward(this.ravi, dt, 4);
      m.setHeadLook(eye);
      return;
    }
    const behind = m.position.distanceTo(this.ravi);
    if (!this.moving) {
      // Stood at the last stop: Ravi's the one he's looking at
      m.setWalk(0);
      m.setRun(false);
      m.faceToward(this.ravi, dt, 5);
      m.setHeadLook(eye);
      this.dwell -= dt;
      if (this.dwell > 0) return;
      const here = this.nodes[this.node - 1];
      if (here?.hold && !here.hold()) return;
      // And off
      this.from.copy(m.position);
      this.segLen = Math.max(0.01, this.from.distanceTo(n.at));
      this.seg = 0;
      this.moving = true;
      n.leave?.();
      return;
    }
    // Too far ahead of him (and he's behind): wait up
    const ahead = n.at.clone().sub(m.position).setY(0);
    const toRavi = this.ravi.clone().sub(m.position).setY(0);
    if (behind > 9 && toRavi.dot(ahead) < 0) {
      m.setWalk(0);
      m.faceToward(this.ravi, dt, 4);
      m.setHeadLook(eye);
      return;
    }
    m.setHeadLook(null);
    // Ravi's gone on ahead of him: he hurries to catch up
    const hurry = behind > 6 && toRavi.dot(ahead) > 0;
    const speed = n.run || hurry ? RUN : n.duck ? 1.9 : WALK;
    this.seg = Math.min(this.segLen, this.seg + speed * dt);
    const u = this.seg / this.segLen;
    const p = this.from.clone().lerp(n.at, u);
    // The hop: up and over in the middle of the stretch, legs tucked
    let lift = 0;
    m.pose = null;
    if (n.hop) {
      const x0 = this.level.palletX1 + 0.55;
      const x1 = this.level.palletX0 - 0.55;
      const k = THREE.MathUtils.clamp((x0 - p.x) / (x0 - x1), 0, 1);
      lift = 4 * 1.05 * k * (1 - k);
      if (k > 0 && k < 1) m.pose = { crouch: 0.55 * Math.sin(k * Math.PI), lean: -0.25 }; // (negative is forward)
    }
    if (n.duck) {
      const d = Math.abs(p.x - this.level.shutterX);
      const k = THREE.MathUtils.clamp(1 - (d - 0.4) / 1.2, 0, 1);
      if (k > 0) m.pose = { crouch: 0.85 * k, lean: -0.5 * k };
    }
    p.y = lift;
    m.position.copy(p);
    m.faceToward(n.at, dt, 8);
    m.setWalk(1);
    m.setRun(!!n.run || hurry);
    if (u >= 1) {
      this.moving = false;
      m.pose = null;
      m.position.y = 0;
      this.dwell = n.pause ?? 0;
      n.arrive?.();
      this.node++;
    }
  }

  // ------------------------------------------------------------------ the floor

  /**
   * A desk worker's base pose (typing, on a call), broken now and then by
   * one of the little things people do: a stretch, a hand to the headset, a
   * chin on a hand, eyes rubbed, a word to the next desk, a finger at the
   * screen. Eased in and out of; never started while he's right there.
   */
  private withAct(p: Person, dt: number, look: boolean, base: Pose): Pose {
    if (p.seat?.kind !== 'desk') return base;
    if (!p.act) {
      p.nextAct = (p.nextAct ?? 2 + ((p.phase * 7.3) % 12)) - dt;
      if (p.nextAct > 0 || look) return base;
      const acts: DeskAct[] = p.job === 'call' ? ['ear', 'ear', 'chin', 'stretch', 'scratch', 'point'] : ['stretch', 'chin', 'rub', 'scratch', 'neighbour', 'neighbour', 'point'];
      p.act = acts[Math.floor(Math.random() * acts.length)];
      p.actT = 0;
    }
    const act = p.act;
    const len = ACT_LEN[act];
    const u = (p.actT = (p.actT ?? 0) + dt);
    if (u >= len) {
      p.act = undefined;
      p.nextAct = 7 + Math.random() * 14;
      return base;
    }
    const r = Math.min(1, u / 0.45, (len - u) / 0.45);
    const k = r * r * (3 - 2 * r);
    const pose = mixPose(base, deskActPose(act, u, p.phase), k);
    // Looking at Ravi wins over whatever the head was doing
    if (look) pose.head = undefined;
    return pose;
  }

  private updatePeople(dt: number): void {
    const eye = this.player.eyePosition();
    const t = this.t;
    // (nobody on the call floor can see the front desk)
    if (this.ravi.x > 44) {
      const f = this.flirt;
      const line = f && f.out < 0 ? this.dialogue.line : -1;
      this.reception.forEach((r, i) => {
        let act: StandAct | undefined;
        if (f && f.out >= 0) act = f.out < 1.5 + i * 0.25 ? 'wave' : undefined;
        else if (line > 0) act = (i ? FLIRT[line].right : FLIRT[line].left) ?? 'listen';
        const speaking = line > 0 && this.dialogue.typing && this.dialogue.speaker === (i ? 'JADE' : 'AMBER');
        r.update(dt, t, eye, r.e.position.distanceTo(this.ravi) < 4.2, act, speaking);
      });
    }
    const floor = this.ravi.x < 50;
    if (floor) {
      this.papers?.update(dt, this.ravi);
      this.flurry.update(dt);
      this.tossIn -= dt;
      if (this.tossIn <= 0) {
        this.tossIn = 0.7 + Math.random() * 1.6;
        const can = this.people.filter((p) => (p.job === 'type' || p.job === 'call') && p.seat?.kind === 'desk' && p.toss === undefined && !p.act);
        const p = can[Math.floor(Math.random() * can.length)];
        if (p) {
          p.toss = 0;
          p.plane = Math.random() < 0.5;
        }
      }
    }
    for (const p of this.people) {
      const e = p.e;
      const d = e.position.distanceTo(this.ravi);
      // Anyone he walks right past looks up at him for a moment
      const look = d < 2.6 && p.job !== 'priya' && p.job !== 'rage' && p.job !== 'papers';
      if (look !== p.looking) {
        p.looking = look;
        e.setHeadLook(look ? eye : null);
      } else if (look) e.setHeadLook(eye);
      const ph = p.phase;
      switch (p.job) {
        case 'type':
        case 'priya': {
          e.pose = this.withAct(p, dt, look, typingPose(t, ph, p.job === 'priya' ? 'office' : 'desk'));
          p.clatter -= dt;
          if (p.clatter <= 0) {
            p.clatter = 0.6 + Math.random() * 2.2;
            if (d < 4) this.ctx.audio.keyClatter(d);
          }
          break;
        }
        case 'call': {
          // On a call: talking it through with the hands, the other on the desk
          const g = Math.sin(t * 1.3 + ph);
          e.pose = this.withAct(p, dt, look, {
            handR: V(0.2 + 0.06 * Math.sin(t * 2.2 + ph), 1.08 + 0.05 * g, -0.36),
            handL: V(-0.14, 0.8, -0.46),
            palmL: V(0, -1, 0),
            thumbL: V(1, 0, 0),
            curl: 0.15,
            head: look ? undefined : new THREE.Euler(0.05 * Math.sin(t * 2.6 + ph), 0.15 * Math.sin(t * 0.7 + ph), 0)
          });
          // Swinging the chair a little side to side while they talk
          if (p.seat?.chair) {
            const sw = 0.2 * Math.sin(t * 0.45 + ph) + 0.06 * Math.sin(t * 1.3 + ph * 2);
            e.yaw = p.seat.yaw + sw;
            e.root.rotation.y = e.yaw;
            p.seat.chair.rotation.y = p.seat.yaw + sw;
          }
          break;
        }
        case 'read': {
          // Head down over his phone, a hand either side of it, a thumb going now and then
          const thumb = Math.sin(t * 2.3 + ph) > 0.4 ? 0.006 * Math.sin(t * 14) : 0;
          e.pose = {
            handR: V(0.05, 1.0 + thumb, -0.31),
            handL: V(-0.05, 1.0, -0.31),
            palmR: V(-1, 0.3, 0.2),
            thumbR: V(0, 0.4, -1),
            palmL: V(1, 0.3, 0.2),
            thumbL: V(0, 0.4, -1),
            curl: 0.55,
            head: look ? undefined : new THREE.Euler(-0.5, 0, 0)
          };
          break;
        }
        case 'rage':
          // (all his: PrologueRager, on his clip's clock)
          this.ragerCtl?.update(dt, this.rageT, this.rageVoice?.level() ?? 0, this.player.camera.getWorldPosition(new THREE.Vector3()));
          break;
        case 'lean':
        case 'papers':
          break;
        case 'shout':
          e.pose = shoutPose(t, ph);
          e.speaking = Math.sin(t * 1.1 + ph) > -0.5;
          e.setRage(0.3 + 0.4 * Math.max(0, Math.sin(t * 6.2 + ph)));
          if (look) e.pose.head = undefined;
          break;
        case 'row':
          e.pose = rowPose(t, ph);
          // (one at a time, more or less)
          e.speaking = Math.sin(t * 0.9 + (ph ? Math.PI : 0)) > -0.35;
          e.setRage(e.speaking ? 0.5 : 0.1);
          if (look) e.pose.head = undefined;
          break;
        case 'done':
          e.pose = doneInPose(t, ph);
          if (look) e.pose.head = undefined;
          break;
        case 'spin': {
          // Round in the chair, feet up; a kick of the floor, and round again
          const T = 5.2;
          const c = (t + ph) % T;
          const u = 1 - (1 - Math.min(1, c / 4.6)) ** 2;
          const sw = u * Math.PI * 4;
          e.yaw = p.seat!.yaw + sw;
          e.root.rotation.y = e.yaw;
          if (p.seat?.chair) p.seat.chair.rotation.y = e.yaw;
          e.pose = { handR: V(0.3, 0.98, -0.12), handL: V(-0.3, 0.98, -0.12), curl: 0.5, shift: V(0, -0.02, 0.05), head: new THREE.Euler(0.42, 0, 0) };
          break;
        }
        case 'run': {
          const w = p.round!;
          const to = w.way[w.i];
          const left = to.clone().sub(e.position).setY(0);
          const gone = left.length();
          // (Ravi in the way: they pull up and wait for him to move)
          const ahead = this.ravi.clone().sub(e.position).setY(0);
          const blocked = ahead.length() < 1.3 && ahead.dot(left) > 0;
          e.setWalk(blocked ? 0 : 1);
          e.setRun(!blocked);
          if (!blocked) {
            const step = Math.min(gone, w.v * dt);
            if (gone > 1e-3) e.position.addScaledVector(left, step / gone);
            if (gone - step < 0.02) w.i = (w.i + 1) % w.way.length;
            e.faceToward(to, dt, 9);
          }
          // The one hand going, a list held up in the other
          e.pose = { handL: V(-0.2, 1.22 + 0.04 * Math.sin(t * 11), -0.36), palmL: V(1, 0.1, 0.2), thumbL: V(0, 0.4, -1), curl: 0.5 };
          break;
        }
        case 'chat': {
          const g = Math.sin(t * 1.1 + ph);
          if (g > 0.2) e.pose = { handR: V(0.24, 1.18 + 0.06 * Math.sin(t * 3 + ph), -0.3), curl: 0.2 };
          else e.pose = null;
          break;
        }
        case 'copy':
          e.pose = { handR: V(0.15, 1.05, -0.45), handL: V(-0.2, 0.95, -0.25), curl: 0.3, head: look ? undefined : new THREE.Euler(-0.35, 0, 0) };
          break;
        case 'guard':
          // Arms folded
          e.pose = { handR: V(-0.12, 1.22, -0.18), handL: V(0.12, 1.2, -0.17), curl: 0.9 };
          if (d < 4 && !this.talked.has('guard')) this.say('guard', [{ speaker: 'SECURITY', text: 'Morning, Ravi.', pitch: 0.75 }], 1.4);
          break;
        case 'lead': {
          const b = p.beat!;
          if (b.rest > 0) {
            b.rest -= dt;
            e.setWalk(0);
            // Turned on the desks, telling the lot of them
            e.pose = rowPose(t, ph);
            if (look) e.pose.head = undefined;
            e.faceToward(V(e.position.x, 0, 0), dt, 6);
            e.speaking = true;
          } else {
            e.pose = null;
            e.speaking = false;
            const len = b.a.distanceTo(b.b);
            b.k += (b.dir * 1.2 * dt) / len;
            if (b.k >= 1 || b.k <= 0) {
              b.k = THREE.MathUtils.clamp(b.k, 0, 1);
              b.dir *= -1;
              b.rest = 2.5;
            } else if (Math.random() < dt * 0.08) b.rest = 2.2;
            const at = b.a.clone().lerp(b.b, b.k);
            e.position.copy(at);
            e.faceToward(b.dir > 0 ? b.b : b.a, dt, 6);
            e.setWalk(0.8);
          }
          break;
        }
      }
      if (p.toss !== undefined && e.pose) {
        // Something balled up or folded, and over the top with it
        const was = p.toss;
        p.toss += dt / 1.5;
        e.pose = throwPose(Math.min(1, p.toss), e.pose);
        if (was < 0.53 && p.toss >= 0.53) this.fling(p);
        if (p.toss >= 1) p.toss = undefined;
      }
      // The far ones are only posed a few times a second
      p.idle += dt;
      if (d < 20 || p.idle > 0.2 || p.job === 'rage' || p.job === 'papers') {
        e.update(p.idle);
        p.idle = 0;
      }
    }
  }

  // ---------------------------------------------------------------------- tips

  private buildUI(): void {
    const el = document.createElement('div');
    el.id = 'prologue-ui';
    el.innerHTML = `
      <div class="intro-letterbox open"><span class="lb-top"></span><span class="lb-bot"></span></div>
      <div class="intro-objective"></div>
      <div class="pro-tip"></div>
      <div class="pro-shout"></div>
      <div class="intro-fade" style="opacity:1"></div>
    `;
    this.ctx.uiRoot.appendChild(el);
    this.ui = el;
    this.bars = el.querySelector('.intro-letterbox')!;
    this.tipEl = el.querySelector('.pro-tip')!;
    this.shoutEl = el.querySelector('.pro-shout')!;
    this.objective = el.querySelector('.intro-objective')!;
    this.fadeEl = el.querySelector('.intro-fade')!;
  }

  private setObjective(text: string): void {
    if (this.objective.textContent === text) return;
    this.objective.textContent = text;
    this.objective.classList.remove('show');
    void this.objective.offsetWidth;
    this.objective.classList.add('show');
  }

  private showTip(t: Tip | null): void {
    if (t === this.tip) return;
    this.tip = t;
    if (!t) {
      this.tipEl.classList.remove('show');
      return;
    }
    const k = (id: string): string => `<span class="k">${keyName(Controls.key(id))}</span>`;
    const html: Record<Tip, string> = {
      look: '<span class="k wide">MOUSE</span><b>Look around</b>',
      move: `${k('forward')}${k('left')}${k('back')}${k('right')}<b>Move</b>`,
      badge: `${k('interact')}<b>Tap your badge</b>`,
      sprint: `<span class="hold">HOLD</span>${k('sprint')}<b>Sprint</b>`,
      crouch: `${k('crouch')}<b>Crouch</b>`,
      vault: `${k('jump')}<b>Vault</b>`,
      flirt: `${k('takedown')}<b>Flirt</b>`
    };
    this.tipEl.innerHTML = html[t];
    this.tipEl.classList.remove('show');
    void this.tipEl.offsetWidth;
    this.tipEl.classList.add('show');
  }

  private finishTip(t: Tip): void {
    if (this.tipsDone.has(t)) return;
    this.tipsDone.add(t);
    if (this.tip === t) {
      this.tipEl.classList.add('done');
      setTimeout(() => {
        this.tipEl.classList.remove('done');
        if (this.tip === t) this.showTip(null);
      }, 450);
    }
  }

  private updateTips(dt: number): void {
    const p = this.player;
    const r = this.ravi;
    const L = this.level;
    const locked = this.ctx.input.pointerLocked;
    // At the front desk, looking at the two of them
    if (this.canFlirt()) {
      this.showTip('flirt');
      if (this.ctx.input.wasPressed('KeyF') && locked) this.startFlirt();
      return;
    }
    if (this.tip === 'flirt') this.showTip(null);
    // Look, then move
    if (!this.tipsDone.has('look')) {
      if (locked) this.lookAccum += Math.abs(p.lastMouseDX) + Math.abs(p.lastMouseDY);
      if (this.lookAccum > 260) this.finishTip('look');
      else if (this.t > 0.8 && this.tip !== 'look') this.showTip('look');
    } else if (!this.tipsDone.has('move')) {
      if (r.distanceTo(L.playerSpawn) > 2.5) this.finishTip('move');
      else if (this.tip === null) this.showTip('move');
    }
    // The gates
    const g = this.nearGate();
    if (g && g.target === 0 && r.x > L.gates.a.mouth.x - 1.5) {
      this.showTip('badge');
      if (this.ctx.input.wasPressed('KeyE') && locked) {
        this.ctx.audio.gateOpen();
        this.openGate(g, 3.5);
        if (this.tipsDone.has('badge')) this.showTip(null);
        else this.finishTip('badge');
      }
    } else if (this.tip === 'badge' && !g) this.showTip(null);
    // Sprint, through the corridor
    if (r.x < 73.6 && r.x > 62 && !this.tipsDone.has('sprint')) {
      if (this.tip !== 'sprint' && this.tip !== 'badge') this.showTip('sprint');
      if (p.sprinting && p.currentSpeed > 5) this.sprintT += dt;
      if (this.sprintT > 0.9) this.finishTip('sprint');
    }
    // Under the shutter
    if (r.x < 65.5 && r.x > L.shutterX - 0.4) {
      if (!this.tipsDone.has('crouch') && this.tip !== 'crouch') {
        this.tipsDone.add('sprint');
        this.showTip('crouch');
      }
    } else if (r.x <= L.shutterX - 0.4) this.finishTip('crouch');
    // Over the pallet
    if (r.x < 56 && r.x > L.palletX0 - 0.2) {
      if (!this.tipsDone.has('vault') && this.tip !== 'vault') this.showTip('vault');
    } else if (r.x <= L.palletX0 - 0.2) this.finishTip('vault');
  }

  private canFlirt(): boolean {
    const r = this.ravi;
    if (this.flirted || !this.talked.has('greet') || this.dialogue.isActive || this.queue.length) return false;
    return Math.abs(r.x - FLIRT_AT.x) < 2.7 && r.z < -3.4 && r.z > -6.1 && Math.cos(this.player.yaw) > 0.5;
  }

  /** Once only: he tries his luck, they get up for it, he asks them out, and everybody goes back to work. */
  private startFlirt(): void {
    const p = this.player;
    this.flirted = true;
    this.showTip(null);
    this.bars.classList.remove('open');
    this.objective.classList.remove('show');
    p.cinematic = true;
    p.crouching = false;
    // (however many times he's been round: the short way back)
    this.flirt = { t: 0, out: -1, from: p.position.clone(), yaw: Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw)), pitch: p.pitch, fov: p.camera.fov, look: 0 };
    this.say('flirt', FLIRT.map((l) => ({ speaker: l.who, text: l.text, pitch: PITCH[l.who] })), 1.5, () => {
      if (this.flirt) this.flirt.out = 0;
    });
  }

  private updateFlirt(dt: number): void {
    const f = this.flirt;
    if (!f) return;
    const p = this.player;
    f.t += dt;
    if (f.out < 0 && (this.ctx.input.wasPressed('KeyE') || this.ctx.input.wasPressed('Space'))) this.dialogue.advance();
    if (f.out >= 0) f.out += dt;
    const ease = (a: number, b: number, x: number): number => THREE.MathUtils.smootherstep(x, a, b);
    const come = ease(0, 1.5, f.t);
    // Off again: a step back from the desk, then round toward the gates
    const go = ease(1.1, 2.9, f.out);
    const turn = ease(1.7, 3.3, f.out);
    // Whoever's talking, he looks at
    const who = f.out < 0 && this.dialogue.isActive ? this.dialogue.speaker : null;
    const to = who === 'AMBER' ? 0.17 : who === 'JADE' ? -0.17 : 0;
    f.look += (to - f.look) * Math.min(1, dt * 2.6);
    const sway = 0.006 * Math.sin(f.t * 0.9);
    p.position.set(
      THREE.MathUtils.lerp(f.from.x, FLIRT_AT.x, come) - 0.9 * go,
      p.position.y,
      THREE.MathUtils.lerp(f.from.z, FLIRT_AT.z, come) + 1.0 * go
    );
    p.yaw = THREE.MathUtils.lerp(f.yaw, 0, come) + f.look + sway + 1.35 * turn;
    p.pitch = THREE.MathUtils.lerp(f.pitch, -0.115, come) * (1 - turn) + 0.004 * Math.sin(f.t * 1.3);
    const cam = p.camera;
    cam.fov = THREE.MathUtils.lerp(f.fov, 44, come * (1 - go));
    cam.updateProjectionMatrix();
    if (f.out < 3.3) return;
    cam.fov = f.fov;
    cam.updateProjectionMatrix();
    p.cinematic = false;
    this.bars.classList.add('open');
    this.flirt = null;
    this.objective.textContent = '';
    this.setObjective('FOLLOW MAHEER');
  }

  /** The people the storm's got hold of, and what the one at the doors is shouting. */
  private updateBlown(dt: number): void {
    const seen = this.ravi.x > 44;
    this.blown.group.visible = seen;
    if (seen) {
      const cam = this.player.camera;
      const q = cam.getWorldQuaternion(new THREE.Quaternion());
      this.blown.update(dt, {
        eye: cam.getWorldPosition(new THREE.Vector3()),
        forward: V(0, 0, -1).applyQuaternion(q),
        right: V(1, 0, 0).applyQuaternion(q),
        inside: this.ravi.x > this.level.gates.a.mouth.x - 1 && !this.leaving,
        gust: this.storm.gust
      });
      const s = this.blown.shout;
      const at = s ? s.at.clone().project(cam) : null;
      const on = !!at && at.z < 1 && Math.abs(at.x) < 1.05;
      this.shoutEl.classList.toggle('show', on);
      if (on) {
        this.shoutEl.textContent = s!.text;
        this.shoutEl.style.left = `${(at!.x * 0.5 + 0.5) * 100}%`;
        this.shoutEl.style.top = `${Math.max(6, (0.5 - at!.y * 0.5) * 100)}%`;
        this.shoutEl.style.fontSize = `${THREE.MathUtils.clamp(150 / s!.at.distanceTo(this.player.eyePosition()), 15, 40)}px`;
      }
    } else {
      this.blown.hide();
      this.shoutEl.classList.remove('show');
    }
  }

  /** The gate lane he's standing at (lobby side, within reach of its reader), if any. */
  private nearGate(): Gate | null {
    const r = this.ravi;
    let best: Gate | null = null;
    let bd = 1.9;
    for (const g of [this.level.gates.a, this.level.gates.b]) {
      const d = Math.hypot(r.x - g.mouth.x, r.z - g.mouth.z);
      if (d < bd && r.x > g.mouth.x - 1.0) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  // ------------------------------------------------------------------ the world

  private updateWorld(dt: number): void {
    const L = this.level;
    // Gates: the flaps fold back into the cabinets
    this.updateGates();
    for (const g of [L.gates.a, L.gates.b]) {
      g.open += (g.target - g.open) * Math.min(1, dt * 7);
      for (const f of g.flaps) f.scale.z = Math.max(0.06, 1 - g.open);
      g.collider.disabled = g.open > 0.45;
      g.led.color.setHex(g.target > 0 ? 0x3aff6a : 0xff3a2a);
    }
    // The middle lift: a ding, its doors open on an empty car, and shut again
    this.liftT += dt;
    const lift = L.lifts[1];
    if (this.liftT > 7 && this.liftT - dt <= 7) {
      this.ctx.audio.elevatorDing();
      setTimeout(() => this.ctx.audio.elevatorDoors(1.0), 300);
      lift.target = 1;
    }
    if (this.liftT > 13 && this.liftT - dt <= 13) {
      this.ctx.audio.elevatorDoors(1.0);
      lift.target = 0;
    }
    for (const l of L.lifts) {
      l.open += Math.sign(l.target - l.open) * Math.min(Math.abs(l.target - l.open), dt * 1.1);
      l.doors.forEach((d, i) => (d.position.x = l.shut[i] + (i === 0 ? -1 : 1) * l.open * 0.52));
    }
    // Phones going off round the floor
    this.ringIn -= dt;
    if (this.ringIn <= 0) {
      this.ringIn = 0.7 + Math.random() * 1.7;
      const ph = L.phones[Math.floor(Math.random() * L.phones.length)];
      if (ph) this.ctx.audio.phoneRing(ph.distanceTo(this.ravi));
    }
    // The office door, opened as Maheer gets to it
    if (this.doorPivot) {
      const want = this.maheer.position.x < 17 || this.ravi.x < 15.5 ? 1 : 0;
      this.doorOpen += (want - this.doorOpen) * Math.min(1, dt * 3);
      this.doorPivot.rotation.y = -1.45 * this.doorOpen;
    }
    // How much of the floor he can hear
    const x = this.ravi.x;
    const k = x > 74 ? 0.12 : x > 44 ? 0.3 : x > 14 ? 1 : 0.35;
    this.room?.set(k);
    this.updateRageVoice(dt);
  }

  /**
   * The man by the office door's call: playing from the start of the level,
   * faint through the walls till Ravi's out on the call floor, held in the
   * quiet after his "Okay?" till Ravi is, and louder the nearer Ravi gets
   * to him. And the clock his acting runs to: the clip's own.
   */
  private updateRageVoice(dt: number): void {
    const r = this.rager;
    if (!r) return;
    if (!this.rageVoice) {
      this.rageVoice = this.ctx.audio.voiceLoop(RAGE_CLIP, false);
      this.rageT = 0;
    }
    const v = this.rageVoice;
    const ct = v.time();
    this.rageT = ct >= 0 ? ct : this.rageT;
    if (!this.raviOnFloor && this.ravi.x < this.level.floorDoorX + 0.5) {
      this.raviOnFloor = true;
      v.resume();
    }
    if (!this.raviOnFloor && this.rageT >= RAGE_HOLD) v.pause();
    const head = r.e.position.clone().setY(1.25);
    const cam = this.player.camera;
    const eye = cam.getWorldPosition(new THREE.Vector3());
    let g: number;
    let lp = 20000;
    const past = this.ravi.x - this.level.floorDoorX;
    if (past > 0) {
      // Out in the corridor or the lobby: through the doors and the walls
      g = 0.02 + 0.1 * THREE.MathUtils.clamp(1 - past / 40, 0, 1);
      lp = 700 + 2500 * THREE.MathUtils.clamp(1 - past / 12, 0, 1);
    } else {
      const d = eye.distanceTo(head);
      const near = 1 - THREE.MathUtils.clamp((d - 1.5) / 28, 0, 1);
      g = 0.12 + 1.0 * Math.pow(near, 1.6);
      // Through the office wall
      if (this.ravi.x < 14) {
        g *= 0.45;
        lp = 2500;
      }
    }
    if (this.leaving) g *= 1 - this.fade;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.getWorldQuaternion(new THREE.Quaternion()));
    const to = head.sub(eye).setY(0).normalize();
    v.set(g, to.dot(right) * 0.75, lp);
    void dt;
  }


  // ---------------------------------------------------------------- update

  /** Skippable: trying his luck at the front desk. */
  get cutscene(): boolean {
    return this.flirt !== null;
  }

  update(dt: number): void {
    const { input } = this.ctx;
    this.t += dt;
    // In from black
    if (!this.leaving && this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt * 0.7);
      this.fadeEl.style.opacity = String(this.fade);
    }
    // The greeting, once he's close enough or has had a moment
    if (!this.talked.has('greet') && (this.ravi.distanceTo(this.maheer.position) < 6 || this.t > 4)) {
      this.say('greet', [
        { speaker: 'MAHEER', text: 'Ravi. There you are.', pitch: P_MAHEER },
        { speaker: 'MAHEER', text: "He's been asking for you since eight.", pitch: P_MAHEER },
        { speaker: 'RAVI', text: 'What happened to your hair?', pitch: 1.0 },
        { speaker: 'MAHEER', text: "Don't. Come on, I'll walk you up.", pitch: P_MAHEER }
      ], 1.8, () => this.setObjective('FOLLOW MAHEER'));
    }
    if (!this.talked.has('greet') || this.dialogue.isActive) {
      // Waving him over until they're talking
      if (this.node === 1 && !this.moving && this.t < 4.5) this.maheer.pose = { handR: V(0.32, 1.75, -0.12 + 0.1 * Math.sin(this.t * 9)), curl: 0 };
      else if (this.node === 1 && !this.moving) this.maheer.pose = null;
    }

    this.updateFlirt(dt);
    this.player.update(dt, this.colliders);
    this.updateMaheer(dt);
    this.maheer.update(dt);
    this.updatePeople(dt);
    farOff((this.everyone ??= this.people.map((p) => p.e)), this.player.camera);
    // The street's only seen from the lobby and the corridor up to it
    this.street.setVisible(this.ravi.x > 44);
    this.street.wind = 0.7 + 0.4 * this.storm.gust;
    this.street.quiet = this.blown.inRoad;
    this.storm.lull = this.blown.inRoad ? 1 : 0;
    this.street.update(dt, this.player.camera);
    const near = this.ravi.x - 60;
    this.storm.group.visible = this.ravi.x > 44;
    if (this.ravi.x > 44) this.storm.update(dt);
    this.updateBlown(dt);
    // (louder by the glass, gone by the time they're through to the back)
    this.wind?.set(this.leaving ? 0 : THREE.MathUtils.clamp(near / 34, 0, 1) ** 1.5 * (0.45 + 0.6 * this.storm.gust));
    this.updateWorld(dt);
    if (!this.leaving && !this.flirt) this.updateTips(dt);
    this.dialogue.update(dt);
    this.lamps.update(dt, this.player.camera.getWorldPosition(new THREE.Vector3()), () => true);
    this.world.step(1 / 60, dt, 2);

    // At his desk: the walk's over
    if (!this.leaving && this.talked.has('desk') && Math.hypot(this.ravi.x - DESK.x, this.ravi.z - DESK.z) < 1.1) {
      this.leaving = true;
      this.showTip(null);
      this.setObjective('');
    }
    if (this.leaving) {
      this.fade = Math.min(1, this.fade + dt * 0.9);
      this.fadeEl.style.opacity = String(this.fade);
      this.room?.set(0);
      if (this.fade >= 1 && !this.done) {
        this.done = true;
        this.ctx.bus.emit(Events.PrologueComplete);
      }
    }
    if (!input.pointerLocked && input.mouseHeld && !this.leaving) input.requestPointerLock();
    input.endFrame();
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.render(this.scene, this.player.camera);
  }
}
