import * as THREE from 'three';
import { Supplies } from '../core/Supplies';
import * as CANNON from 'cannon-es';
import { BrokenMouth } from '../fx/BrokenMouth';
import type { Fallen } from '../scenes/LaidOut';
import { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import { woundCanvas } from '../fx/BulletHoleArt';
import { RoundedBoxGeometry } from '../core/RoundedBoxGeometry';
import { HitmanVisual, type HandGoal, type HitmanDrive, type PoseSnapshot } from './HitmanVisual';
import { addLimbContacts } from './LimbContacts';
import type { LevelGunman } from './LevelGunman';

/** The joints an animator poses, all in the body's own frame (see Enemy.animator). */
export interface EnemyRig {
  pelvis: THREE.Object3D;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  foreL: THREE.Object3D;
  foreR: THREE.Object3D;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  shinL: THREE.Object3D;
  shinR: THREE.Object3D;
  /** What he's holding: a child of the right forearm. */
  weapon: THREE.Object3D;
  /** On his feet, his own man and with his gun still in his hand. */
  able: boolean;
  /** How flat on the floor each foot is, 0..1; set by the animator. */
  flatL: number;
  flatR: number;
  /** Put one of the block arms' hands on a point; `side` −1 left, 1 right, and `pole` which way the elbow goes (x outwards). */
  reach(arm: THREE.Object3D, fore: THREE.Object3D, hand: THREE.Vector3, side: number, pole: THREE.Vector3): void;
}

/** Something that poses the whole of a man in place of the ordinary animation. True while it has him. */
export interface EnemyAnimator {
  apply(dt: number, rig: EnemyRig): boolean;
}

const AMERICAN_NAMES = [
  'Chuck', 'Randy', 'Brad', 'Kyle', 'Dale', 'Hank', 'Wayne', 'Earl', 'Gary', 'Todd', 'Bubba', 'Cody'
];

/**
 * Enemy — an armed intruder. Primitive-built humanoid with walk/aim
 * animation hooks; on a fatal hit it becomes a cannon-es ragdoll body that
 * takes the bullet impulse and tumbles, limbs going limp.
 */
export class Enemy {
  readonly root = new THREE.Group();
  readonly name: string;
  /** Not yet dead (a man on his feet with a round in him included: see staggering). */
  private living = true;
  /**
   * Shot, and walking a little way with it before he drops (StaggerDeaths):
   * dead to everyone else — `alive` is false, so no AI, no target, no count —
   * but still on his feet and posed as a living man, till his legs go.
   */
  staggering = false;
  /** Dead or alive as the level sees it: a man staggering with a fatal wound is dead. */
  get alive(): boolean {
    return this.living && !this.staggering;
  }
  set alive(v: boolean) {
    this.living = v;
  }
  /** Still on his feet, whatever the level makes of him (a staggering man is). */
  get breathing(): boolean {
    return this.living;
  }
  /**
   * The scene's say over a death, for the length of one killing round: true
   * if it has taken this one over (he staggers first, and it calls die()
   * again when he goes down). Set and cleared round each shot by CombatScene.
   */
  static deferDeath:
    | ((e: Enemy, hitPoint: THREE.Vector3, bulletDir: THREE.Vector3, hitPart: string, impulseScale: number, opts: { wound?: boolean; keepWeapon?: boolean }) => boolean)
    | null = null;
  settled = false;

  /** Where he is: his feet while he's on them, the middle of him once he's down. */
  whereabouts(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(!this.living && this.ragdoll.length ? this.ragdoll[0].container.position : this.root.position);
  }
  /** Times he's been landed on, lying there. */
  private jolts = 0;

  /** A staggering man taken out of the level before he went down: dead, with no body to fall. */
  abandonStagger(): void {
    this.staggering = false;
    this.living = false;
  }

  /** Feet position in world space (alias of root.position while alive). */
  get position(): THREE.Vector3 {
    return this.root.position;
  }
  yaw = 0;

  readonly eyeHeight = 1.58;
  readonly parts: THREE.Mesh[] = [];

  private legL!: THREE.Group; // thigh, pivots at the hip
  private legR!: THREE.Group;
  private shinL!: THREE.Group; // shin + shoe, pivots at the knee
  private shinR!: THREE.Group;
  private armL!: THREE.Group;
  private armR!: THREE.Group;
  /** Forearm groups, pivoted at the elbows. */
  private foreL!: THREE.Group;
  private foreR!: THREE.Group;
  private static woundMats: THREE.Material[] = [];
  private head!: THREE.Mesh;
  private torso!: THREE.Mesh; // chest
  private pelvis!: THREE.Mesh;
  private rifle!: THREE.Group;
  private muzzle = new THREE.Object3D();

  private walkPhase = 0;
  /** Random per-person offset so idles do not run in lockstep. */
  private animPhase = Math.random() * 100;
  private animTime = 0;
  /** Eased walkSpeed, so strides start and stop smoothly. */
  private strideBlend = 0;
  private walkSpeed = 0; // 0 idle .. 1 full stride
  /** Running rather than walking (0..1, eased): a longer, quicker stride, knees up, leaning into it. */
  private runTarget = 0;
  private runBlend = 0;
  /** Radians the aim is tipped up (+) or down (−) from level: arms, rifle and head together, as far as he is aiming. */
  private aimPitch = 0;
  private aimBlend = 0; // 0 relaxed .. 1 weapon raised
  private world: CANNON.World | null = null;
  private deadTimer = 0;
  /** Jointed ragdoll pieces once dead. */
  private ragdoll: { body: CANNON.Body; container: THREE.Group }[] = [];
  private ragdollByName = new Map<string, CANNON.Body>();
  /** While a hurl is in the air, the limb speed cap is lifted to its speed. */
  private hurlT = 0;
  private hurlCap = 9;
  private gunBody: CANNON.Body | null = null;
  /** Picks the suit/hair/tie look. */
  private variant: number;
  /** A call-centre worker rather than an agent: shirt, chinos, cap, no weapon. */
  readonly civilian: boolean = false;
  /** 0..1 — hands raised. Only the civilian uses it. */
  private handsUp = 0;
  private handsUpTarget = 0;
  /** 0..1 — seated at a desk. */
  private sitBlend = 0;
  private sitTarget = 0;
  /** 0..1 — balled up on the floor with arms over the head. */
  /** 0..1 — down on both knees, pleading. */
  private kneelBlend = 0;
  private kneelTarget = 0;
  private earsBlend = 0;
  private earsTarget = 0;
  private slumpBlend = 0;
  private slumpTarget = 0;
  /** World point the head watches, or null to look straight ahead. */
  private headLook: THREE.Vector3 | null = null;
  private headYaw = 0;
  private headPitch = 0;
  /** Manning a vehicle turret: no personal weapon, hands on the spades. */
  private turret = false;
  /** In Ravi's grip for a knife takedown: rifle gone, fighting the hold, then the knife. */
  beingExecuted = false;
  /**
   * Off his feet in front of Ravi's fists (melee V3): his AI stands down, and
   * whatever the level goes on asking of him, this is how he's held.
   */
  hold: { pose: Enemy['pose']; walk: number; run: boolean } | null = null;
  private struggleTime = 0;
  // ---- Takedown reaction, reset by beginExecution
  /** Ravi's arms this frame in the body's own frame: two points along the forearm that has him, and the knife wrist. */
  private holdA = new THREE.Vector3();
  private holdB = new THREE.Vector3();
  private holdKnife = new THREE.Vector3();
  /** Further up the knife forearm: where his second hand goes when he catches it. */
  private holdKnife2 = new THREE.Vector3();
  private hasHold = false;
  private stabCount = 0;
  private punchCount = 0;
  /** Since the last stab or punch landed. */
  private sinceHit = 0;
  /** struggleTime when he caught the knife arm (the counter), -1 if he hasn't. */
  private caughtAt = -1;
  /** struggleTime of the first stab, -1 before it. */
  private firstStab = -1;
  /** 0 upright … 1 doubled over; eased toward wherever the last stab left him. */
  private fold = 0;
  private rifleDropped = false;
  private flashTime = 0;
  /** A shot's kick: 1 the frame he fires, gone in about a tenth of a second. */
  private kick = 0;
  /** The boss: heavier build, beard, cap, no weapon. */
  readonly boss: boolean = false;
  /**
   * The General: built like a wardrobe, olive dress uniform, peaked cap,
   * medals, no weapon. Not a boss — the boss's desk pose (chin on his
   * fists whenever both hands are posed) never touches him.
   */
  readonly general: boolean = false;
  /**
   * Airport security: an agent in every way that matters (armed, the same
   * brain), dressed as the airside team — pale blue short-sleeved shirt,
   * navy trousers, hi-vis vest, black peaked cap, a radio on his chest.
   */
  readonly security: boolean = false;
  /**
   * How fast the walk cycle turns over, as a multiple of the usual. A man
   * scaled up takes strides as many times longer, so at the same cadence his
   * feet would slide: scaled by S, walk him at about 1/S.
   */
  cadence = 1;
  /**
   * A foot has just come down, walking: called once per footfall, after the
   * frame's pose is done, so the foot is where it landed. A foot lands at the
   * far end of its swing, the moment the body is lowest.
   */
  onStep: ((side: 'l' | 'r') => void) | null = null;
  private stepPending: 'l' | 'r' | null = null;
  /**
   * 0..1: the face opened into a roar — the jaw dropped as far as it goes,
   * the eyes narrowed. Whatever he is wearing; it takes over from any smaller
   * opening of the mouth (talking, a flinch) while it is the bigger.
   */
  roar = 0;
  /** The face that was on before the roar, on the block build (which paints its faces). */
  private roarFace: THREE.Material | null = null;
  /** 0..1: how far the legs are planted this frame (a squat, a wide stance), for the model's feet. */
  private plantNow = 0;
  /**
   * Last frame's pose turned the chest and the arms (twist) or spread and
   * turned the legs (crouch, stance, a lifted foot). Those go on as whole
   * rotations, and the quaternion writes its Euler back: the walk only ever
   * sets X (and Z) on these joints, so the turn left in Y would be kept into
   * the next frame and compounded by the next twist — the chest wound round
   * half a turn a second — or kept after the pose let go, legs splayed for
   * good. Flagged, the next frame starts them from square.
   */
  private twisted = false;
  private legsPlanted = false;
  /** Half the span of the shoulders and of the hips — the boss is wider. */
  private shoulderX = 0.29;
  private hipX = 0.115;
  /** Where the support hand takes the weapon, in the weapon's own space. */
  private handguard = new THREE.Vector3(0, 0.02, -0.19);

  /**
   * The modelled man, worn over this rig: the agents in his suit, the staff
   * in the floor's uniform, the boss built heavy and bearded. Null until
   * built (or if the model never loaded, in which case the primitive build
   * stays on show).
   */
  private hitman: HitmanVisual | null = null;
  private drive: HitmanDrive | null = null;
  /** Holding the pistol from equipPistol() rather than the rifle. */
  private pistolOn = false;
  /** The pistol itself (on the forearm), once equipPistol() has given him one. */
  private pistolGun: THREE.Group | null = null;
  /** The model's own right shoulder joint, for lining its arm up with the pistol. */
  private modelShoulderR: THREE.Object3D | null = null;
  /**
   * Where the model's fists close on the weapon, in the weapon's own space.
   * The stand-in rifle is a bare box, so its right hand goes under the back
   * of it and its left under the front; a real model (equipWeapon) says
   * where its grip and handguard are.
   */
  private gripAt = new THREE.Vector3(0, -0.07, 0.125);
  private guardAt = new THREE.Vector3(0, -0.035, -0.19);

  constructor(
    spawn: THREE.Vector3,
    yaw: number,
    index: number,
    opts: { name?: string; civilian?: boolean; boss?: boolean; general?: boolean; security?: boolean } = {}
  ) {
    this.name = opts.name ?? AMERICAN_NAMES[index % AMERICAN_NAMES.length];
    this.civilian = opts.civilian ?? false;
    this.boss = opts.boss ?? false;
    this.general = !this.boss && (opts.general ?? false);
    this.security = !this.boss && !this.general && !this.civilian && (opts.security ?? false);
    if (this.boss) {
      this.shoulderX = 0.34;
      this.hipX = 0.135;
    }
    if (this.general) {
      // Wider again than the boss across the shoulders, and set wide at the hips
      this.shoulderX = 0.36;
      this.hipX = 0.14;
    }
    this.variant = index;
    this.root.position.copy(spawn);
    this.yaw = yaw;
    this.root.rotation.y = yaw;
    this.buildBody();
    if (HitmanVisual.ready) this.wearHitman();
  }

  private static unseen = new THREE.MeshBasicMaterial({ visible: false });

  /** The modelled man he's drawn as (out in the scene once he's dead), or null if he's the primitive build. */
  get model(): THREE.Object3D | null {
    return this.hitman?.model ?? null;
  }

  /** The modelled man himself (his bones, and the blood soaked into him), or null if he's the primitive build. */
  get visual(): HitmanVisual | null {
    return this.hitman;
  }

  /**
   * Dress an agent as the hitman: the primitive build stays as the skeleton
   * everything animates, but stops drawing, and the model is posed off it
   * every frame. Bullets go to the model's own hitboxes instead, so what gets
   * hit is what is drawn.
   */
  private wearHitman(): void {
    // The primitive parts stop drawing by their material, not by being made
    // invisible: an invisible object hides its children too, and things get
    // hung on these — the rifle, slung, rides the chest.
    const keep = new Set<THREE.Object3D>();
    this.rifle.traverse((o) => keep.add(o));
    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !keep.has(o)) (o as THREE.Mesh).material = Enemy.unseen;
    });
    const h = new HitmanVisual(
      HitmanVisual.lookFor(this.variant, this.general ? 'general' : this.boss ? 'boss' : this.civilian ? 'staff' : this.security ? 'security' : 'agent')
    );
    if (this.civilian) this.setMood(0, 1, 0.75, 0);
    this.hitman = h;
    this.root.add(h.model);
    this.parts.length = 0;
    for (const box of h.hitboxes) {
      box.userData.enemy = this;
      box.userData.surface = 'flesh';
      this.parts.push(box);
    }
    const hand = (): HandGoal => ({ w: 0, at: new THREE.Vector3(), thumb: null, palm: null, curl: 0 });
    this.drive = {
      pelvis: this.pelvis,
      torso: this.torso,
      head: this.head,
      armL: this.armL,
      armR: this.armR,
      foreL: this.foreL,
      foreR: this.foreR,
      legL: this.legL,
      legR: this.legR,
      shinL: this.shinL,
      shinR: this.shinR,
      kneel: 0,
      handL: hand(),
      handR: hand()
    };
  }

  /**
   * Where everyone's muzzle flashes come from. Each figure used to own a
   * PointLight it switched on to fire, which moved the scene's visible light
   * count and made three.js recompile every material in it — half a second,
   * mid-fight, every time a new number of guns went off at once. One shared
   * ring of always-on lights keeps the count still.
   */
  static flashPool: MuzzleFlashPool | null = null;

  private mat(color: number, rough = 0.85): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness: rough });
  }

  private addPart(mesh: THREE.Mesh, name: string): THREE.Mesh {
    mesh.userData.enemy = this;
    mesh.userData.part = name;
    mesh.userData.surface = 'flesh';
    this.parts.push(mesh);
    return mesh;
  }

  /** Shared face textures: one mean, one very dead, one frightened. */
  private static faceAngry: THREE.MeshStandardMaterial | null = null;
  private static faceDead: THREE.MeshStandardMaterial | null = null;
  private static faceDeadCivilian: THREE.MeshStandardMaterial | null = null;
  private static faceWorried: THREE.MeshStandardMaterial | null = null;
  private static faceCalm: THREE.MeshStandardMaterial | null = null;
  private static faceShaken: THREE.MeshStandardMaterial | null = null;
  private static faceConcerned: THREE.MeshStandardMaterial | null = null;
  private static faceScream: THREE.MeshStandardMaterial | null = null;

  /**
   * Stabbed. Brows knotted up in the middle — pain, not anger, which slants
   * them the other way — eyes screwed shut, and the mouth as wide as the face
   * allows with a band of top teeth. Same skin and stubble as the angry face
   * it replaces, so the swap reads as his expression changing and not as a
   * different head.
   */
  private static drawScreamFace(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c59a76';
    g.fillRect(0, 0, 64, 64);
    g.fillStyle = 'rgba(60,40,30,0.25)';
    for (let i = 0; i < 90; i++) g.fillRect(10 + Math.random() * 44, 36 + Math.random() * 22, 1, 1);
    g.strokeStyle = '#2a1d15';
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(11, 23);
    g.lineTo(27, 17);
    g.moveTo(53, 23);
    g.lineTo(37, 17);
    g.stroke();
    // Screwed shut: a chevron each, pointing in at the nose
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(14, 26);
    g.lineTo(25, 30);
    g.lineTo(14, 34);
    g.moveTo(50, 26);
    g.lineTo(39, 30);
    g.lineTo(50, 34);
    g.stroke();
    // The scream
    g.fillStyle = '#3a0f0e';
    g.beginPath();
    g.ellipse(32, 50, 11, 10, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ece6da';
    g.fillRect(24, 41, 16, 4);
    g.fillStyle = '#8c2f2a'; // tongue
    g.beginPath();
    g.ellipse(32, 57, 6, 3, 0, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  }

  /** The civilian at rest: level brows, normal eyes, a slight smile. */
  private static drawCalmFace(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#8a5c3b';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#1c120b';
    g.lineCap = 'round';
    // Level brows, sitting well above the eyes
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(13, 22);
    g.lineTo(27, 21);
    g.moveTo(51, 22);
    g.lineTo(37, 21);
    g.stroke();
    // Relaxed eyes — lids covering the top of the iris
    g.fillStyle = '#f6f4ef';
    g.beginPath();
    g.ellipse(21, 32, 6.5, 4.4, 0, 0, Math.PI * 2);
    g.ellipse(43, 32, 6.5, 4.4, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#17110c';
    g.beginPath();
    g.ellipse(21, 32, 2.6, 2.9, 0, 0, Math.PI * 2);
    g.ellipse(43, 32, 2.6, 2.9, 0, 0, Math.PI * 2);
    g.fill();
    // Faint smile
    g.strokeStyle = '#5a3020';
    g.lineWidth = 2.2;
    g.beginPath();
    g.arc(32, 44, 9, 0.22 * Math.PI, 0.78 * Math.PI);
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  }

  /**
   * After the shooting stops: no longer screaming, but not fine either.
   * Inner brow ends lifted, eyes normal but tired, mouth a flat line.
   */
  private static drawShakenFace(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#8a5c3b';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#1c120b';
    g.lineCap = 'round';
    // Brows level at the outside, lifted at the inside — the worry tell
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(13, 23);
    g.lineTo(27, 20);
    g.moveTo(51, 23);
    g.lineTo(37, 20);
    g.stroke();
    // Eyes back to a normal opening, pupils a touch small
    g.fillStyle = '#f6f4ef';
    g.beginPath();
    g.ellipse(21, 32, 6.8, 5.2, 0, 0, Math.PI * 2);
    g.ellipse(43, 32, 6.8, 5.2, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#17110c';
    g.beginPath();
    g.ellipse(21, 32, 2.7, 3, 0, 0, Math.PI * 2);
    g.ellipse(43, 32, 2.7, 3, 0, 0, Math.PI * 2);
    g.fill();
    // Shadow under each eye
    g.fillStyle = 'rgba(70,44,30,0.35)';
    g.fillRect(15, 38, 12, 2);
    g.fillRect(37, 38, 12, 2);
    // Flat mouth, corners just down
    g.strokeStyle = '#5a3020';
    g.lineWidth = 2.4;
    g.beginPath();
    g.moveTo(24, 47);
    g.lineTo(32, 46);
    g.lineTo(40, 47);
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  }

  /** The civilian's face: brows up, wide eyes, open mouth. */
  /**
   * Between calm and frightened: brows tipped IN rather than up, eyes their
   * normal size, mouth a flat line. The worried face has raised, out-tilted
   * brows and a wide mouth, which reads as startled — right for somebody who
   * has just been shouted at, wrong for somebody walking to the printer while
   * something is going on two floors down.
   */
  private static drawConcernedFace(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#8a5c3b';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#1c120b';
    g.lineCap = 'round';
    // Brows level but pulled down at the inner ends
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(13, 21);
    g.lineTo(27, 23);
    g.moveTo(51, 21);
    g.lineTo(37, 23);
    g.stroke();
    // Ordinary eyes
    g.fillStyle = '#1c120b';
    g.beginPath();
    g.arc(20, 31, 3.4, 0, Math.PI * 2);
    g.arc(44, 31, 3.4, 0, Math.PI * 2);
    g.fill();
    // A flat, slightly turned-down mouth
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(24, 46);
    g.quadraticCurveTo(32, 44, 40, 46);
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  }

  private static drawWorriedFace(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#8a5c3b';
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#1c120b';
    g.lineCap = 'round';
    // Brows raised and tilted OUT — the opposite slant to the angry face
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(13, 24);
    g.lineTo(27, 18);
    g.moveTo(51, 24);
    g.lineTo(37, 18);
    g.stroke();
    // Wide eyes, whites showing all round a small pupil
    g.fillStyle = '#f6f4ef';
    g.beginPath();
    g.ellipse(21, 31, 7.5, 7, 0, 0, Math.PI * 2);
    g.ellipse(43, 31, 7.5, 7, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#17110c';
    g.beginPath();
    g.ellipse(21, 31, 3, 3, 0, 0, Math.PI * 2);
    g.ellipse(43, 31, 3, 3, 0, 0, Math.PI * 2);
    g.fill();
    // Mouth open in a small O
    g.fillStyle = '#5a2b28';
    g.beginPath();
    g.ellipse(32, 49, 5, 6.5, 0, 0, Math.PI * 2);
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  }

  private static drawFace(dead: boolean, skinHex?: string): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = skinHex ?? (dead ? '#b9957a' : '#c59a76');
    g.fillRect(0, 0, 64, 64);
    // Stubble
    g.fillStyle = 'rgba(60,40,30,0.25)';
    for (let i = 0; i < 90; i++) g.fillRect(10 + Math.random() * 44, 36 + Math.random() * 22, 1, 1);
    g.strokeStyle = '#2a1d15';
    g.lineCap = 'round';
    if (!dead) {
      // Heavy brows slanted inward, narrowed eyes, hard frown
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(12, 20);
      g.lineTo(27, 26);
      g.moveTo(52, 20);
      g.lineTo(37, 26);
      g.stroke();
      g.fillStyle = '#f2efe9';
      g.fillRect(15, 28, 11, 5);
      g.fillRect(38, 28, 11, 5);
      g.fillStyle = '#1a1a1a';
      g.fillRect(19, 29, 4, 4);
      g.fillRect(42, 29, 4, 4);
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(22, 50);
      g.quadraticCurveTo(32, 43, 42, 50);
      g.stroke();
    } else {
      // X eyes, slack open mouth, a trickle from the nose
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(16, 26);
      g.lineTo(26, 35);
      g.moveTo(26, 26);
      g.lineTo(16, 35);
      g.moveTo(38, 26);
      g.lineTo(48, 35);
      g.moveTo(48, 26);
      g.lineTo(38, 35);
      g.stroke();
      g.fillStyle = '#3a0c0c';
      g.beginPath();
      g.ellipse(32, 50, 6, 7, 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#7a1010';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(30, 40);
      g.lineTo(28, 47);
      g.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  }

  /**
   * The boss's face: heavy brows dragged down at the middle, small hard
   * eyes, and a flat mouth under the moustache. The beard is its own mesh
   * over the jaw, so the texture stops at the mouth.
   */
  private static drawBossFace(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c08b66';
    g.fillRect(0, 0, 64, 64);
    // Ruddy cheeks
    g.fillStyle = 'rgba(170,70,50,0.22)';
    g.fillRect(8, 33, 14, 8);
    g.fillRect(42, 33, 14, 8);
    // Stubble creeping up above the beard line
    g.fillStyle = 'rgba(40,26,18,0.35)';
    for (let i = 0; i < 70; i++) g.fillRect(8 + Math.random() * 48, 38 + Math.random() * 8, 1, 1);
    g.strokeStyle = '#1d140e';
    g.lineCap = 'round';
    // Thick brows, slanted hard in towards the nose
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(11, 19);
    g.lineTo(28, 24);
    g.moveTo(53, 19);
    g.lineTo(36, 24);
    g.stroke();
    // Small, narrowed eyes
    g.fillStyle = '#f1ede6';
    g.fillRect(16, 27, 10, 4);
    g.fillRect(38, 27, 10, 4);
    g.fillStyle = '#16100b';
    g.fillRect(20, 27, 4, 4);
    g.fillRect(40, 27, 4, 4);
    // Heavy lids over them
    g.fillStyle = 'rgba(120,70,48,0.7)';
    g.fillRect(15, 26, 12, 2);
    g.fillRect(37, 26, 12, 2);
    // Nose, broad
    g.fillStyle = 'rgba(120,64,44,0.55)';
    g.fillRect(29, 30, 6, 9);
    g.fillRect(27, 37, 10, 3);
    // A flat, unimpressed mouth
    g.strokeStyle = '#5a2c1e';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(24, 47);
    g.lineTo(32, 46.5);
    g.lineTo(40, 47.5);
    g.stroke();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 });
  }

  /** Rough beard: near-black with lighter and darker flecks all through it. */
  private static beardTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#231913';
    g.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 520; i++) {
      const l = Math.random();
      g.fillStyle = l < 0.5 ? 'rgba(12,8,6,0.8)' : l < 0.85 ? 'rgba(62,44,32,0.75)' : 'rgba(110,92,80,0.6)';
      g.fillRect(Math.random() * 64, Math.random() * 64, 1 + Math.random(), 2 + Math.random() * 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return tex;
  }

  /** His skin with a day's growth through it, for the roll under the beard. */
  private static stubbleTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    g.fillStyle = '#b8835f';
    g.fillRect(0, 0, 32, 32);
    g.fillStyle = 'rgba(40,26,18,0.4)';
    for (let i = 0; i < 90; i++) g.fillRect(Math.random() * 32, Math.random() * 32, 1, 1);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.NearestFilter;
    return tex;
  }

  /** A club tie: broad gold and red stripes on the diagonal, fine dark rules between. */
  private static stripedTieTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = '#a3161c';
    g.fillRect(0, 0, 32, 128);
    g.save();
    g.translate(16, 64);
    g.rotate(-Math.PI / 4);
    for (let y = -120; y < 120; y += 22) {
      g.fillStyle = '#d6a72c';
      g.fillRect(-120, y, 240, 9);
      g.fillStyle = '#3a0a0c';
      g.fillRect(-120, y + 9, 240, 2);
      g.fillRect(-120, y - 2, 240, 2);
    }
    g.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /**
   * The boss. Same kit as everyone else — capsule limbs, a rounded box for a
   * head with a painted face — built heavy: a barrel of a chest with a belly
   * standing proud of the jacket below it, thick legs, and a neck that has
   * given up and become a second chin under a rough beard. Black suit, a tie
   * in gold and red stripes, and a red cap with a gold band round it.
   */
  private buildBoss(): void {
    const suit = this.mat(0x131316, 0.8);
    const shirt = this.mat(0xeeebe4, 0.9);
    const skin = this.mat(0xc08b66);
    const shoe = this.mat(0x0d0d10, 0.45);
    const capRed = this.mat(0xa3161c, 0.75);
    const gold = new THREE.MeshStandardMaterial({ color: 0xd4a52a, roughness: 0.35, metalness: 0.75 });
    const beard = new THREE.MeshStandardMaterial({ map: Enemy.beardTexture(), roughness: 0.95 });
    const tie = new THREE.MeshStandardMaterial({ map: Enemy.stripedTieTexture(), roughness: 0.6 });

    const mkLeg = (side: number): [THREE.Group, THREE.Group] => {
      const hip = new THREE.Group();
      hip.position.set(side * this.hipX, 0.82, 0);
      const thigh = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.24, 4, 12), suit), 'leg');
      thigh.position.set(0, -0.205, 0);
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.set(0, -0.41, 0);
      const shin = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.28, 4, 12), suit), 'leg');
      shin.position.set(0, -0.205, 0);
      knee.add(shin);
      const s = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.085, 0.29, 3, 0.035), shoe);
      s.position.set(0, -0.37, -0.04);
      knee.add(s);
      hip.add(knee);
      this.root.add(hip);
      return [hip, knee];
    };
    [this.legL, this.shinL] = mkLeg(-1);
    [this.legR, this.shinR] = mkLeg(1);

    // A barrel of a chest, and the belly pushing the jacket out under it
    const jacketGeo = new RoundedBoxGeometry(0.62, 0.52, 0.42, 5, 0.15);
    jacketGeo.translate(0, -0.06, 0);
    this.torso = this.addPart(new THREE.Mesh(jacketGeo, suit), 'torso');
    this.torso.position.set(0, 1.27, 0);
    this.root.add(this.torso);
    const belly = this.addPart(new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.34, 0.26, 5, 0.12), suit), 'torso');
    belly.position.set(0, -0.22, -0.12);
    this.torso.add(belly);
    this.pelvis = this.addPart(new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.3, 0.4, 4, 0.1), suit), 'torso');
    this.pelvis.position.set(0, 0.96, 0);
    this.root.add(this.pelvis);
    // Shirt front, the striped tie, lapels — skins on the chest face. They
    // are flat, so they have to stay on the flat of it: the jacket rounds
    // back hard above y 0.05 (a 0.15 radius on its edges), and anything
    // taller stood off the curve into thin air — the lapels' tops were two
    // black slabs hanging under his chin.
    const front = -0.2115;
    const shirtFront = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.2), shirt);
    shirtFront.position.set(0, -0.06, front);
    shirtFront.rotation.y = Math.PI;
    this.torso.add(shirtFront);
    const tieMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.065, 0.26), tie);
    tieMesh.position.set(0, -0.1, front - 0.001);
    tieMesh.rotation.y = Math.PI;
    this.torso.add(tieMesh);
    const knot = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.045), tie);
    knot.position.set(0, 0.018, front - 0.0015);
    knot.rotation.y = Math.PI;
    this.torso.add(knot);
    for (const side of [-1, 1]) {
      const lapel = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.2), suit);
      lapel.rotation.y = Math.PI;
      lapel.position.set(side * 0.095, -0.06, front - 0.0012);
      lapel.rotation.z = side * 0.2;
      this.torso.add(lapel);
    }

    // Head, a size up, with the gruff face on the front (-Z)
    const face = Enemy.drawBossFace();
    this.head = this.addPart(
      new THREE.Mesh(new RoundedBoxGeometry(0.27, 0.28, 0.26, 5, 0.08), [skin, skin, skin, skin, skin, face]),
      'head'
    );
    this.head.position.set(0, 1.585, 0);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.08, 12), skin);
    neck.position.set(0, -0.12, 0);
    this.head.add(neck);
    this.root.add(this.head);
    // The beard: over the chin and along the jaw as far as under the ears,
    // and no further — the back of his head and neck stay bare. Its top edge
    // rounds in to meet the face just under the mouth. A moustache over the
    // mouth.
    const jaw = new THREE.Mesh(new RoundedBoxGeometry(0.29, 0.11, 0.165, 4, 0.045), beard);
    jaw.position.set(0, -0.12, -0.066);
    this.head.add(jaw);
    const tache = new THREE.Mesh(new RoundedBoxGeometry(0.12, 0.028, 0.03, 2, 0.01), beard);
    tache.position.set(0, -0.043, -0.132);
    this.head.add(tache);
    // And under the beard, the second chin: bare, stubbled skin, a roll of
    // it sitting back behind the beard's front and hanging below it
    const chin2 = new THREE.Mesh(
      new RoundedBoxGeometry(0.21, 0.075, 0.15, 4, 0.034),
      new THREE.MeshStandardMaterial({ map: Enemy.stubbleTexture(), roughness: 0.85 })
    );
    chin2.position.set(0, -0.19, -0.056);
    this.head.add(chin2);
    // The cap: red crown, gold band all the way round its base, the peak
    const crown = new THREE.Mesh(new RoundedBoxGeometry(0.286, 0.1, 0.286, 4, 0.05), capRed);
    crown.position.set(0, 0.158, 0.006);
    this.head.add(crown);
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.292, 0.03, 0.292), gold);
    band.position.set(0, 0.122, 0.006);
    this.head.add(band);
    const peak = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.024, 0.13, 3, 0.011), capRed);
    peak.position.set(0, 0.118, -0.18);
    peak.rotation.x = 0.1;
    this.head.add(peak);
    const btn = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), gold);
    btn.position.set(0, 0.212, 0.006);
    this.head.add(btn);

    this.finishBody(suit, shirt, skin, this.mat(0x1a1c20, 0.5), 1.25);
  }

  /**
   * The General, as the block build has him — only ever seen if the model
   * fails to load. The same kit as everyone else, built like a wardrobe: a
   * broad, deep chest and no belly, thick limbs, an olive uniform with a
   * khaki shirt, gold on the shoulders and ribbons on the chest, dark
   * glasses and a peaked cap.
   */
  private buildGeneral(): void {
    const olive = this.mat(0x4a5236, 0.8);
    const oliveDark = this.mat(0x3d4430, 0.82);
    const khaki = this.mat(0xb8a67b, 0.85);
    const skin = this.mat(0xb58262);
    const shoe = this.mat(0x0d0d10, 0.45);
    const glove = this.mat(0x121214, 0.4);
    const band = this.mat(0x23271a, 0.85);
    const gold = new THREE.MeshStandardMaterial({ color: 0xd4a52a, roughness: 0.35, metalness: 0.6 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.15, metalness: 0.3 });
    if (!Enemy.faceAngry) Enemy.faceAngry = Enemy.drawFace(false);
    if (!Enemy.faceDead) Enemy.faceDead = Enemy.drawFace(true);
    if (!Enemy.faceScream) Enemy.faceScream = Enemy.drawScreamFace();

    const mkLeg = (side: number): [THREE.Group, THREE.Group] => {
      const hip = new THREE.Group();
      hip.position.set(side * this.hipX, 0.82, 0);
      const thigh = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.22, 4, 12), oliveDark), 'leg');
      thigh.position.set(0, -0.205, 0);
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.set(0, -0.41, 0);
      const shin = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.27, 4, 12), oliveDark), 'leg');
      shin.position.set(0, -0.205, 0);
      knee.add(shin);
      const s = new THREE.Mesh(new RoundedBoxGeometry(0.17, 0.085, 0.3, 3, 0.035), shoe);
      s.position.set(0, -0.37, -0.04);
      knee.add(s);
      hip.add(knee);
      this.root.add(hip);
      return [hip, knee];
    };
    [this.legL, this.shinL] = mkLeg(-1);
    [this.legR, this.shinR] = mkLeg(1);

    // A chest like a barrel of muscle, square at the shoulders, and the
    // waist under it no wider than the hips
    const coatGeo = new RoundedBoxGeometry(0.7, 0.54, 0.42, 5, 0.14);
    coatGeo.translate(0, -0.05, 0);
    this.torso = this.addPart(new THREE.Mesh(coatGeo, olive), 'torso');
    this.torso.position.set(0, 1.27, 0);
    this.root.add(this.torso);
    this.pelvis = this.addPart(new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.3, 0.34, 4, 0.1), oliveDark), 'torso');
    this.pelvis.position.set(0, 0.96, 0);
    this.root.add(this.pelvis);
    // Flat skins on the flat of the chest, as on the boss: the khaki shirt
    // and olive tie in the V, a rack of ribbons on his left breast
    const front = -0.2115;
    const skinOn = (w: number, h: number, x: number, y: number, m: THREE.Material, out = 0) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      p.rotation.y = Math.PI;
      p.position.set(x, y, front - out);
      this.torso.add(p);
    };
    skinOn(0.13, 0.2, 0, -0.04, khaki);
    skinOn(0.05, 0.22, 0, -0.07, this.mat(0x2c3322, 0.6), 0.001);
    const ribbonCols = [0x8c1a1a, 0xd8a821, 0x1a2d6b, 0x2e6b3a, 0x5a1f6b, 0xc8441a];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) skinOn(0.036, 0.014, -0.15 + (c - 1) * 0.038, 0.06 + r * 0.016, this.mat(ribbonCols[(r * 3 + c) % ribbonCols.length], 0.6), 0.001);
    }
    // Gold boards on the shoulders
    for (const side of [-1, 1]) {
      const ep = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.025, 0.12, 2, 0.01), gold);
      ep.position.set(side * 0.27, 0.205, 0);
      this.torso.add(ep);
    }

    // Head, a size up, on a thick neck; the mean face, behind dark glasses
    this.head = this.addPart(
      new THREE.Mesh(new RoundedBoxGeometry(0.26, 0.28, 0.25, 5, 0.08), [skin, skin, skin, skin, skin, Enemy.faceAngry]),
      'head'
    );
    this.head.position.set(0, 1.585, 0);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.08, 12), skin);
    neck.position.set(0, -0.12, 0);
    this.head.add(neck);
    this.root.add(this.head);
    for (const side of [-1, 1]) {
      const lens = new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.045, 0.012, 2, 0.006), black);
      lens.position.set(side * 0.05, 0.02, -0.128);
      this.head.add(lens);
    }
    // The cap: a dark band, the olive crown flaring out over it, a black
    // visor pitched down and a gold badge
    const capBand = new THREE.Mesh(new THREE.CylinderGeometry(0.143, 0.143, 0.05, 20), band);
    capBand.position.set(0, 0.13, 0.005);
    this.head.add(capBand);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.143, 0.05, 20), olive);
    crown.position.set(0, 0.18, 0.005);
    this.head.add(crown);
    const visor = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.014, 0.09, 2, 0.006), black);
    visor.position.set(0, 0.098, -0.165);
    visor.rotation.x = -0.35;
    this.head.add(visor);
    const badge = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), gold);
    badge.scale.set(1, 1, 0.4);
    badge.position.set(0, 0.17, -0.16);
    this.head.add(badge);

    this.finishBody(olive, olive, glove, this.mat(0x1a1c20, 0.5), 1.45);
  }

  private buildBody(): void {
    if (this.boss) return this.buildBoss();
    if (this.general) return this.buildGeneral();
    // The civilian wears what the floor staff wear: white shirt, blue
    // chinos, ball cap. Agents are in black suits.
    // (Airport security, should the model never load: navy trousers, a pale blue shirt)
    const suit = this.civilian ? this.mat(0x2f4a7a, 0.9) : this.security ? this.mat(0x1b2333, 0.85) : this.mat(0x15161a, 0.8);
    const torsoMat = this.civilian ? this.mat(0xf4f2ec, 0.92) : this.security ? this.mat(0xa9c8e4, 0.9) : suit;
    const sleeveMat = torsoMat;
    const shirt = this.mat(0xe9e6df, 0.9);
    // Floor staff share Ravi's complexion (same tone as the viewmodel hands)
    const skin = this.mat(this.civilian ? 0x8a5c3b : 0xc59a76);
    const shoe = this.mat(0x0d0d10, 0.45);
    const glove = this.mat(0x0f0f12, 0.9);
    const gunmetal = this.mat(0x1a1c20, 0.5);
    const tieColors = [0x8c1515, 0x111111, 0x1f2a6b, 0x5a1a6b, 0x8c1515, 0x2a2a2a];
    const tie = this.mat(tieColors[this.variant % tieColors.length], 0.7);
    const hairColors = [0x1b1410, 0x3a2a1c, 0x0d0d0d, 0x6b4a2b, 0x2b2b2b, 0x8a7a66];
    const hair = this.mat(this.civilian ? 0x120d0a : hairColors[this.variant % hairColors.length], 0.95);

    // Legs: suit trousers + polished shoes
    // (No clone(): Object3D.copy JSON-serializes userData, which holds a back-ref to this enemy.)
    // Thigh pivots at the hip; shin (+ shoe) pivots at the knee
    const mkLeg = (side: number): [THREE.Group, THREE.Group] => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.115, 0.82, 0);
      const thigh = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.28, 4, 12), suit), 'leg');
      thigh.position.set(0, -0.205, 0);
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.set(0, -0.41, 0);
      const shin = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.3, 4, 12), suit), 'leg');
      shin.position.set(0, -0.205, 0);
      knee.add(shin);
      const s = new THREE.Mesh(new RoundedBoxGeometry(0.16, 0.08, 0.27, 3, 0.035), shoe);
      s.position.set(0, -0.37, -0.04);
      knee.add(s);
      hip.add(knee);
      this.root.add(hip);
      return [hip, knee];
    };
    [this.legL, this.shinL] = mkLeg(-1);
    [this.legR, this.shinR] = mkLeg(1);

    // Torso: black jacket over a white shirt, tie, lapels, buttons
    // Two-piece torso: chest (shoulders/neck hang off it) and pelvis (hips hang
    // off it), joined at the stomach so the body can fold in the middle.
    // Jacket visual hangs below the chest body so it covers the waist seam;
    // the pelvis body underneath just shows as the trouser top.
    const jacketGeo = new RoundedBoxGeometry(0.46, 0.5, 0.26, 4, 0.09);
    jacketGeo.translate(0, -0.07, 0);
    this.torso = this.addPart(new THREE.Mesh(jacketGeo, torsoMat), 'torso');
    this.torso.position.set(0, 1.27, 0);
    this.root.add(this.torso);
    this.pelvis = this.addPart(new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.28, 0.22, 4, 0.07), suit), 'torso');
    this.pelvis.position.set(0, 0.96, 0);
    this.root.add(this.pelvis);
    // Shirt, tie and lapels are flush skins on the chest surface (z = -0.13),
    // not blocks. The tie starts at the collar — the top of the chest — and
    // runs down; the pelvis carries its tail so it reads as one piece.
    if (this.civilian) {
      // Open collar and a headset lanyard — no tie, no lapels
      for (const side of [-1, 1]) {
        const collar = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.09), torsoMat);
        collar.rotation.y = Math.PI;
        collar.position.set(side * 0.05, 0.16, -0.1325);
        collar.rotation.z = side * 0.5;
        this.torso.add(collar);
      }
      const lanyard = new THREE.Mesh(new THREE.PlaneGeometry(0.03, 0.26), this.mat(0x1d5f8a, 0.8));
      lanyard.position.set(0.03, 0.02, -0.1335);
      lanyard.rotation.y = Math.PI;
      this.torso.add(lanyard);
      const badge = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.08), this.mat(0xe8e4d8, 0.7));
      badge.position.set(0.03, -0.13, -0.1345);
      badge.rotation.y = Math.PI;
      this.torso.add(badge);
    } else {
      const shirtFront = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.34), shirt);
      shirtFront.position.set(0, 0, -0.1315);
      shirtFront.rotation.y = Math.PI;
      this.torso.add(shirtFront);
      const tieMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.3), tie);
      tieMesh.position.set(0, -0.005, -0.1325);
      tieMesh.rotation.y = Math.PI;
      this.torso.add(tieMesh);
      const knot = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.04, 1, 1), tie);
      knot.position.set(0, 0.16, -0.133);
      knot.rotation.y = Math.PI;
      this.torso.add(knot);
      for (const side of [-1, 1]) {
        const lapel = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.3), suit);
        lapel.rotation.y = Math.PI;
        lapel.position.set(side * 0.085, 0.01, -0.132);
        lapel.rotation.z = side * 0.18;
        this.torso.add(lapel);
      }
      for (const y of [-0.08, -0.16]) {
        const btn = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.01), shoe);
        btn.position.set(0.01, y, -0.145);
        this.torso.add(btn);
      }
    }

    // Head: face texture on the front (-Z), hair by variant
    if (!Enemy.faceAngry) Enemy.faceAngry = Enemy.drawFace(false);
    if (!Enemy.faceDead) Enemy.faceDead = Enemy.drawFace(true);
    if (!Enemy.faceDeadCivilian) Enemy.faceDeadCivilian = Enemy.drawFace(true, '#7d5233');
    if (!Enemy.faceWorried) Enemy.faceWorried = Enemy.drawWorriedFace();
    if (!Enemy.faceCalm) Enemy.faceCalm = Enemy.drawCalmFace();
    if (!Enemy.faceShaken) Enemy.faceShaken = Enemy.drawShakenFace();
    if (!Enemy.faceConcerned) Enemy.faceConcerned = Enemy.drawConcernedFace();
    if (!Enemy.faceScream) Enemy.faceScream = Enemy.drawScreamFace();
    // Staff start calm; the scared face is switched in when they panic
    const faceMat = this.civilian ? Enemy.faceCalm : Enemy.faceAngry;
    this.head = this.addPart(
      new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.27, 0.24, 5, 0.075), [skin, skin, skin, skin, skin, faceMat]),
      'head'
    );
    this.head.position.set(0, 1.585, 0); // sits on the collar, not hovering above it
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.08, 10), skin);
    neck.position.set(0, -0.12, 0);
    this.head.add(neck);
    this.root.add(this.head);
    const hairBox = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.4), hair);
      m.position.set(x, y, z);
      this.head.add(m);
    };
    if (this.civilian) {
      // Ball cap: crown sitting on the head, peak out over the face (-Z)
      const capMat = this.mat(0x1d3f6e, 0.9);
      const crown = new THREE.Mesh(new RoundedBoxGeometry(0.25, 0.09, 0.25, 4, 0.05), capMat);
      crown.position.set(0, 0.15, 0.005);
      this.head.add(crown);
      const peak = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.025, 0.12, 3, 0.012), capMat);
      peak.position.set(0, 0.115, -0.165);
      peak.rotation.x = 0.12;
      this.head.add(peak);
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), capMat);
      btn.position.set(0, 0.2, 0.005);
      this.head.add(btn);
      // A little hair showing under the back of the cap
      hairBox(0.235, 0.05, 0.06, 0, 0.09, 0.1);
      // Bare hands and shirt cuffs, and no weapon
      return this.finishBody(sleeveMat, sleeveMat, skin, gunmetal);
    }
    switch (this.variant % 6) {
      case 0: // buzz cut
        hairBox(0.245, 0.05, 0.245, 0, 0.135, 0);
        break;
      case 1: // side part — swept to one side with a fringe
        hairBox(0.25, 0.08, 0.25, 0, 0.14, 0.01);
        // Sat at brow height across the face and read as a solid unibrow;
        // moved up onto the hairline where a fringe belongs.
        hairBox(0.2, 0.04, 0.05, -0.02, 0.132, -0.101);
        break;
      case 2: // slicked back
        hairBox(0.25, 0.07, 0.2, 0, 0.145, 0.03);
        hairBox(0.25, 0.12, 0.05, 0, 0.09, 0.105);
        break;
      case 3: // bald (just a shine of stubble at the back)
        hairBox(0.245, 0.04, 0.03, 0, 0.06, 0.11);
        break;
      case 4: // mohawk
        hairBox(0.06, 0.11, 0.24, 0, 0.17, 0);
        break;
      default: // long, past the ears
        hairBox(0.26, 0.07, 0.26, 0, 0.14, 0);
        hairBox(0.03, 0.22, 0.24, -0.125, -0.01, 0);
        hairBox(0.03, 0.22, 0.24, 0.125, -0.01, 0);
        hairBox(0.26, 0.22, 0.03, 0, -0.01, 0.115);
        break;
    }
    this.finishBody(suit, shirt, glove, gunmetal);
  }

  /**
   * Arms and weapon — shared by both builds. Sleeves/cuffs/hands differ
   * (suit + gloves for an agent, shirt sleeves + bare hands for the
   * civilian), and the civilian's rifle group is left empty so it draws
   * nothing while the death code can still detach it unconditionally.
   */
  private finishBody(
    sleeveMat: THREE.Material,
    cuffMat: THREE.Material,
    handMat: THREE.Material,
    gunmetal: THREE.Material,
    thick = 1
  ): void {
    // Upper arm pivots at the shoulder; forearm (cuff + hand) pivots at the elbow
    const mkArm = (side: number): [THREE.Group, THREE.Group] => {
      const g = new THREE.Group();
      g.position.set(side * this.shoulderX, 1.4, 0);
      const upper = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.065 * thick, 0.2, 4, 12), sleeveMat), 'arm');
      upper.position.set(0, -0.145, 0);
      g.add(upper);
      const fore = new THREE.Group();
      fore.position.set(0, -0.29, 0); // elbow
      const lower = this.addPart(new THREE.Mesh(new THREE.CapsuleGeometry(0.055 * thick, 0.2, 4, 12), sleeveMat), 'arm');
      lower.position.set(0, -0.145, 0);
      fore.add(lower);
      const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.062 * thick, 0.062 * thick, 0.03, 14), cuffMat);
      cuff.position.set(0, -0.24, 0);
      fore.add(cuff);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), handMat);
      hand.position.set(0, -0.31, 0);
      fore.add(hand);
      g.add(fore);
      this.root.add(g);
      return [g, fore];
    };
    [this.armL, this.foreL] = mkArm(-1);
    [this.armR, this.foreR] = mkArm(1);

    // Rifle held by the right arm (the boss and the General leave the guns
    // to other people)
    this.rifle = new THREE.Group();
    if (!this.civilian && !this.boss && !this.general) {
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.62), gunmetal);
      this.rifle.add(receiver);
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.08), gunmetal);
      mag.position.set(0, -0.11, 0.05);
      mag.rotation.x = 0.3;
      this.rifle.add(mag);
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.16), this.mat(0x4d3a26));
      stock.position.set(0, -0.01, 0.34);
      this.rifle.add(stock);
    }
    this.muzzle.position.set(0, 0.01, -0.36);
    this.rifle.add(this.muzzle);
    this.rifle.position.set(-0.12, -0.21, -0.12); // held in the right hand (forearm frame, origin at the elbow)
    this.foreR.add(this.rifle);
  }

  /**
   * A pose held by a cutscene. While set it wins over every animated pose:
   * shoulders as rotations in the body's own frame, elbows as bends, and a
   * lean of the chest. Anything left out keeps animating as normal.
   */
  pose: {
    armR?: THREE.Quaternion;
    foreR?: number;
    armL?: THREE.Quaternion;
    foreL?: number;
    /**
     * The chest's tilt about the hips, radians. NEGATIVE bends him forward
     * (over a desk, into a duck); positive tips the chest back. (+X rotation
     * takes the top of the chest toward +Z, his back.)
     */
    lean?: number;
    /** Hand targets in the body's own frame, reached by bending the elbow. */
    handR?: THREE.Vector3;
    handL?: THREE.Vector3;
    /** How a placed hand is turned (model only), body frame: which way its palm faces and its thumb points. Both or neither. */
    palmR?: THREE.Vector3;
    thumbR?: THREE.Vector3;
    palmL?: THREE.Vector3;
    thumbL?: THREE.Vector3;
    /** 0 open .. 1 round something .. 2 a shut fist, held — rather than the fidget a placed hand otherwise has. */
    curl?: number;
    /** The same for one hand only, over `curl`: a fist in an open palm. */
    curlR?: number;
    curlL?: number;
    /** Which way the elbows go when the hands are placed; x is mirrored for the left. */
    elbow?: THREE.Vector3;
    /** The same for one arm only (x outwards for either), over `elbow`: a hand on the head and the other on a desk want different things. */
    elbowR?: THREE.Vector3;
    elbowL?: THREE.Vector3;
    /** Shoulders and head moved by this, in the body's frame: hunching over a desk. */
    shift?: THREE.Vector3;
    /** Head rotation, instead of whatever the head would otherwise be doing. */
    head?: THREE.Euler;
    /**
     * 0..1: down into a squat. The hips drop up to 0.42 and sit back a
     * little, the thighs come up and the shins tip forward over feet that
     * stay planted where they were; the chest, shoulders and head come down
     * with the hips. A standing pose: not for use with sitting or kneeling.
     */
    crouch?: number;
    /** 0..1: the feet set wide — each leg turned out 0.2 rad, toes with it — and the hips lowered to keep them on the floor. */
    stance?: number;
    /**
     * Radians: the chest turned about the spine, the shoulders and the head
     * carried round with it; positive turns him to his left. The arms the
     * animation hangs off the shoulders go round with the chest; arms the
     * pose sets (armR/armL, handR/handL) stay in the body's frame as always.
     */
    twist?: number;
    /** 0..1: that knee raised and the foot up off the floor, for a stomp; on up to 1.5, drawn right up to the chest (a tuck). Rides on top of the stance and the squat. */
    liftL?: number;
    liftR?: number;
  } | null = null;

  /**
   * Arms the way arms go, for whoever's hands are all over the place: an
   * elbow nobody has asked anything of hangs down and back of the line from
   * shoulder to hand, wherever that hand is (behind him with the hand at his
   * side, under it with the hand out in front, in front of it with the hand
   * up on his head), and a placed hand never folds back on its own wrist.
   */
  naturalArms = false;
  /** Where each elbow's been swung to so far, and how much of the rest of the way it goes this frame. */
  private poleR = new THREE.Vector3();
  private poleL = new THREE.Vector3();
  private poleK = 1;

  private static _ikW = new THREE.Vector3();
  private static _ikN = new THREE.Vector3();
  private static _ikE = new THREE.Vector3();
  private static _ikU = new THREE.Vector3();
  private static _ikF = new THREE.Vector3();
  private static _ikX = new THREE.Vector3();
  private static _ikY = new THREE.Vector3();
  private static _ikZ = new THREE.Vector3();
  private static _ikM = new THREE.Matrix4();

  /**
   * Two-bone reach: put this arm's hand on `hand` (body frame). The elbow
   * goes where the two bones meet, on the side `pole` asks for, and the
   * shoulder is turned about the upper arm so the elbow's hinge lies in the
   * plane of all three points — the forearm then folds straight onto the
   * target, as gripRifle does for the rifle.
   */
  private reachArm(arm: THREE.Group, fore: THREE.Group, hand: THREE.Vector3, side: number, pole?: THREE.Vector3): void {
    const UPPER = 0.29;
    const FORE = 0.31;
    const S = arm.position;
    const w = Enemy._ikW.copy(hand).sub(S);
    const d = THREE.MathUtils.clamp(w.length(), 0.08, (UPPER + FORE) * 0.999);
    w.normalize();
    const a = Math.acos(THREE.MathUtils.clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1));
    const n = Enemy._ikN.set((pole?.x ?? 0.3) * side, pole?.y ?? -1, pole?.z ?? -0.3);
    // (the quarter turn from the hand's direction, in the plane he faces along, and out and down a bit)
    if (this.naturalArms) {
      if (!pole) n.set(0.42 * side, w.z - 0.35, -w.y + 0.1);
      // Swung round to there, never flicked
      const was = side > 0 ? this.poleR : this.poleL;
      if (was.lengthSq() < 1e-6) was.copy(n.normalize());
      n.copy(was.lerp(n.normalize(), this.poleK));
    }
    n.addScaledVector(w, -n.dot(w));
    if (n.lengthSq() < 1e-6) n.set(0, -1, 0).addScaledVector(w, -w.y);
    n.normalize();
    const E = Enemy._ikE.copy(S).addScaledVector(w, Math.cos(a) * UPPER).addScaledVector(n, Math.sin(a) * UPPER);
    const u = Enemy._ikU.copy(E).sub(S).normalize();
    const f = Enemy._ikF.copy(S).addScaledVector(w, d).sub(E).normalize();
    // Upper arm hangs down its -Y; the elbow folds the forearm towards its -Z
    const Y = Enemy._ikY.copy(u).negate();
    const Z = Enemy._ikZ.copy(f).addScaledVector(u, -u.dot(f));
    if (Z.lengthSq() < 1e-6) Z.copy(n);
    Z.normalize().negate();
    const X = Enemy._ikX.crossVectors(Y, Z);
    arm.quaternion.setFromRotationMatrix(Enemy._ikM.makeBasis(X, Y, Z));
    fore.rotation.set(Math.acos(THREE.MathUtils.clamp(u.dot(f), -1, 1)), 0, 0);
  }

  /** The right shoulder's pivot, in the body's own frame — for aiming a pose. */
  shoulderR(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.armR.position);
  }

  /**
   * Put the rifle away and hold a pistol in the right hand instead, for a
   * close-quarters beat. The gun sits in the fist with its barrel running
   * on along the forearm and its slide on the back of the hand, so wherever
   * the arm points, the muzzle points.
   */
  equipPistol(): void {
    this.rifle.visible = false;
    const metal = this.mat(0x1a1c20, 0.5);
    // Lighter than the frame and the suit behind it: seen end-on, pointed
    // at the camera, a black slide on a black sleeve was just a dark blob
    const slideMat = new THREE.MeshStandardMaterial({ color: 0x5a5f66, roughness: 0.35, metalness: 0.7 });
    const bore = this.mat(0x050505, 0.9);
    const gun = new THREE.Group();
    // Forearm frame: -Y runs out through the hand, -Z is the back of the
    // fist (up, with the arm held out in front)
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.2, 0.042), slideMat);
    slide.position.set(0, -0.065, -0.05);
    gun.add(slide);
    // The hole it would come out of, and the sights along the top
    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.0085, 0.0085, 0.006, 12), bore);
    muzzle.position.set(0, -0.166, -0.052);
    gun.add(muzzle);
    this.pistolMuzzle = muzzle;
    const front = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.01, 0.012), metal);
    front.position.set(0, -0.155, -0.076);
    gun.add(front);
    const rear = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.01, 0.01), metal);
    rear.position.set(0, 0.025, -0.076);
    gun.add(rear);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.16, 0.03), metal);
    frame.position.set(0, -0.05, -0.02);
    gun.add(frame);
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.13), metal);
    grip.position.set(0, 0.02, 0.02);
    grip.rotation.x = -0.2;
    gun.add(grip);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.05, 0.008), metal);
    guard.position.set(0, -0.04, 0.012);
    gun.add(guard);
    gun.position.set(0, -0.31, 0);
    this.foreR.add(gun);
    this.pistolGun = gun;
    this.pistolOn = true;
  }

  private pistolMuzzle: THREE.Object3D | null = null;
  private static _psh = new THREE.Vector3();
  private static _pdir = new THREE.Vector3();
  private static _ploc = new THREE.Vector3();

  /**
   * The model's pistol arm, hung off the model's OWN shoulder: the rig's arm
   * (shoulder to fist) is carried over to it whole, scaled to the model's
   * reach, and the gun goes to where the model's hand then is.
   *
   * The hand used to go to the rig's hand point, but the model's shoulders
   * sit 0.12 in from the rig's: reaching across to the rig's point its elbow
   * jutted out and the forearm ran 30 to 44 degrees off the barrel — aiming,
   * the wrist kinked back in and the gun pointed across him; swinging it, the
   * hand folded down off the arm. Now within a few degrees held out, and
   * under 17 at the deepest bend of a swing.
   */
  private alignPistolArm(at: THREE.Vector3, _hq: THREE.Quaternion): void {
    const gun = this.pistolGun;
    if (!gun) return;
    gun.position.set(0, -0.31, 0);
    if (!this.hitman) return;
    if (!this.modelShoulderR) this.modelShoulderR = this.hitman.model.getObjectByName('UpperArm_R') ?? null;
    if (!this.modelShoulderR) return;
    const sh = this.modelShoulderR.getWorldPosition(Enemy._psh);
    const rs = this.armR.getWorldPosition(Enemy._pdir);
    // The goal is the grip in the fist, a hand's breadth past the wrist: the
    // rig's straight 0.58 out becomes 0.65, the model's 0.565 of arm straight
    // but not locked
    at.sub(rs).multiplyScalar(1.12).add(sh);
    const loc = this.foreR.worldToLocal(Enemy._ploc.copy(at));
    gun.position.set(loc.x, loc.y - 0.02, loc.z - 0.02);
  }

  /** What he's shooting with, for the sound of it. */
  get gunKind(): 'rifle' | 'pistol' {
    return this.pistolOn ? 'pistol' : 'rifle';
  }

  /** The end of the pistol's barrel, once equipPistol() has given him one; the rifle's otherwise. */
  pistolMuzzleWorld(out = new THREE.Vector3()): THREE.Vector3 {
    if (!this.pistolMuzzle) return this.muzzleWorld(out);
    this.pistolMuzzle.updateWorldMatrix(true, false);
    return this.pistolMuzzle.getWorldPosition(out);
  }

  /** Where his right hand is: the model's, if he wears it. */
  rightHandWorld(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.hitman) return this.hitman.boneWorld('Hand_R', out);
    this.foreR.updateWorldMatrix(true, false);
    return this.foreR.localToWorld(out.set(0, -0.31, 0));
  }

  /** Where his left hand is: the model's, if he wears it. */
  leftHandWorld(out = new THREE.Vector3()): THREE.Vector3 {
    if (this.hitman) return this.hitman.boneWorld('Hand_L', out);
    this.foreL.updateWorldMatrix(true, false);
    return this.foreL.localToWorld(out.set(0, -0.31, 0));
  }

  /**
   * The block build's chest, which everything above the hips is posed off
   * and the model follows: something placed off it leans and turns with him
   * (the General's launcher, slung across his back).
   */
  get chest(): THREE.Object3D {
    return this.torso;
  }

  /**
   * Something small held in the right fist — a phone, a drive. On the
   * model it is closed in the hand and rides it; on the block build it
   * hangs where the rig's hand is.
   */
  holdProp(o: THREE.Object3D, out = 0.03, side: 'L' | 'R' = 'R'): void {
    if (this.hitman) {
      this.hitman.holdInHand(side, o, out);
      return;
    }
    o.position.set(0, -0.31, 0);
    this.foreR.add(o);
  }

  /**
   * Carry `model` in place of the stand-in rifle: the real AK, say. `grip`
   * is where the right hand holds it and `handguard` where the left does,
   * and `muzzle` the end of the barrel — all in the model's own space, with
   * the barrel pointing down its −Z. The model is shifted so its grip sits
   * where the stand-in's did, and the support hand's reach is re-aimed at
   * its handguard.
   */
  equipWeapon(model: THREE.Object3D, grip: THREE.Vector3, handguard: THREE.Vector3, muzzle: THREE.Vector3): void {
    for (const c of [...this.rifle.children]) if (c !== this.muzzle) this.rifle.remove(c);
    const at = new THREE.Vector3(0, -0.02, 0.1).sub(grip);
    model.position.add(at);
    this.rifle.add(model);
    this.handguard.copy(handguard).add(at);
    this.muzzle.position.copy(muzzle).add(at);
    // A real gun has a grip and a handguard to hold, right where it says
    this.gripAt.copy(Enemy.RIFLE_GRIP);
    this.guardAt.copy(this.handguard);
    this.gunEquipped = true;
  }

  private gunEquipped = false;
  /**
   * One of the staff with a real gun in his hands (the crew): he holds it the
   * way Calamity Company's men do — fist on the grip, the other hand under the
   * handguard — rather than the unarmed staff's empty hands.
   */
  private get armedStaff(): boolean {
    return this.civilian && this.gunEquipped && this.rifle.visible;
  }

  /** In a plate carrier and a helmet: a man who will take a lot more stopping, and looks it. */
  armoured = false;

  wearArmour(): void {
    if (this.armoured) return;
    this.armoured = true;
    if (this.hitman) {
      this.hitman.addArmour();
      return;
    }
    // The block build: a dark slab over the front and back of the chest
    const vest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.3), this.mat(0x262b33));
    this.torso.add(vest);
  }

  /** Stop drawing whatever is in his hands — it has gone to somebody else. */
  hideWeapon(): void {
    this.rifle.visible = false;
  }

  /** Back in his hands after hideWeapon(): he's picked his gun up. */
  showWeapon(): void {
    if (!this.rifleDropped) this.rifle.visible = true;
  }

  private slung = false;

  /**
   * Weapon across his back, hands free — or back into his hands. Slung, it
   * rides the chest diagonally behind him, barrel up over his left shoulder,
   * so both hands can be used for something else without a rifle sticking
   * out of one of them.
   */
  slingWeapon(on: boolean): void {
    if (on === this.slung || this.rifleDropped) return;
    this.slung = on;
    this.rifle.removeFromParent();
    if (on) {
      this.torso.add(this.rifle);
      // Barrel up over his left shoulder (his left is -x in his own frame),
      // stock down by his right hip
      const barrel = new THREE.Vector3(-0.5, 0.86, 0).normalize();
      const Z = barrel.clone().negate(); // the weapon's barrel runs down its -Z
      const Y = new THREE.Vector3(0, 0, 1); // top of the gun away from his back
      const X = Y.clone().cross(Z);
      this.rifle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
      this.rifle.position.set(0.12, -0.2, 0.2);
    } else {
      this.foreR.add(this.rifle);
      this.rifle.position.set(-0.12, -0.21, -0.12);
    }
  }

  /** Where the rifle hangs off the right forearm when carried or aimed (elbow at the origin). */
  private static RIFLE_HELD = new THREE.Vector3(-0.12, -0.21, -0.12);
  /** The rifle's grip, in its own space — equipWeapon lines every model up on it. */
  private static RIFLE_GRIP = new THREE.Vector3(0, -0.02, 0.1);
  /**
   * At rest: the grip in front of his right hip (from the right shoulder),
   * the barrel down and across his front to the floor off his left foot,
   * and the elbows out and back. Low enough that nobody is being aimed at,
   * close enough in that the short left arm still gets to the handguard.
   * Mostly across rather than forward: pointed out towards whoever is in
   * front of him, it is end-on to them and reads as a stick held upright.
   */
  private static REST_GRIP = new THREE.Vector3(-0.19, -0.2, -0.26);
  private static REST_DIR = new THREE.Vector3(-0.66, -0.62, -0.42).normalize();
  private static REST_ELBOW = new THREE.Vector3(0.9, -0.6, 0.5);
  private restCarry = false;
  private restBlend = 0;
  /** Shouldered (the crew's aim): the grip from the right shoulder, and where each elbow goes. */
  private static AIM_GRIP = new THREE.Vector3(-0.1, -0.07, -0.26);
  private static AIM_ELBOW_R = new THREE.Vector3(1, -0.55, 0.15);
  private static AIM_ELBOW_L = new THREE.Vector3(0.25, -1, 0.1);
  private static _aimDir = new THREE.Vector3();
  private static _aimGrip = new THREE.Vector3();
  private static _rq = Array.from({ length: 8 }, () => new THREE.Quaternion());
  private static _rv = Array.from({ length: 5 }, () => new THREE.Vector3());
  private static _rm = new THREE.Matrix4();

  /**
   * Stand holding the rifle at rest — two hands on it, muzzle to the floor —
   * whenever not aiming, rather than carrying it one-handed at the hip.
   * `instant` skips the blend, for someone who was already stood like that.
   */
  setRestCarry(on: boolean, instant = false): void {
    this.restCarry = on;
    if (instant) this.restBlend = on ? 1 : 0;
  }

  /**
   * Put the rifle in the rest position and both hands on it, blended `k` of
   * the way over whatever the arms and the gun were doing. The right arm is
   * solved onto the grip, the gun hung in that fist, and then the left arm
   * solved onto the handguard wherever the gun has put it.
   */
  private holdAtRest(k: number, gripAt = Enemy.REST_GRIP, dir = Enemy.REST_DIR, elbowR = Enemy.REST_ELBOW, elbowL = Enemy.REST_ELBOW, guardBack = 0.2): void {
    const [armR0, foreR0, armL0, foreL0, gun0, gunRest, tmp, fore] = Enemy._rq;
    const [up, zb, xb, grip, guard] = Enemy._rv;
    up.set(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
    zb.copy(dir).negate(); // the barrel runs down the weapon's −Z
    xb.crossVectors(up, zb);
    gunRest.setFromRotationMatrix(Enemy._rm.makeBasis(xb, up, zb));

    // What the animation had, to blend from
    armR0.copy(this.armR.quaternion);
    foreR0.copy(this.foreR.quaternion);
    armL0.copy(this.armL.quaternion);
    foreL0.copy(this.foreL.quaternion);
    gun0.copy(armR0).multiply(foreR0).multiply(this.rifle.quaternion);

    // Right hand to the grip
    grip.copy(gripAt).add(this.armR.position);
    this.reachArm(this.armR, this.foreR, grip, 1, elbowR);
    this.armR.quaternion.copy(tmp.copy(armR0).slerp(this.armR.quaternion, k));
    this.foreR.quaternion.copy(tmp.copy(foreR0).slerp(this.foreR.quaternion, k));

    // The gun into that fist — the hand is the forearm's (0, -0.31, 0)
    fore.copy(this.armR.quaternion).multiply(this.foreR.quaternion);
    tmp.copy(gun0).slerp(gunRest, k);
    this.rifle.quaternion.copy(fore).invert().multiply(tmp);
    xb.copy(Enemy.RIFLE_GRIP).applyQuaternion(this.rifle.quaternion);
    zb.set(0, -0.31, 0).sub(xb);
    this.rifle.position.lerpVectors(Enemy.RIFLE_HELD, zb, k);

    // Left hand to the handguard, towards its back end, where a man holding
    // it low takes it — walked up the right arm into the body frame
    guard
      .copy(this.handguard)
      .lerp(Enemy.RIFLE_GRIP, guardBack)
      .applyQuaternion(this.rifle.quaternion)
      .add(this.rifle.position)
      .applyQuaternion(this.foreR.quaternion)
      .add(this.foreR.position)
      .applyQuaternion(this.armR.quaternion)
      .add(this.armR.position);
    this.reachArm(this.armL, this.foreL, guard, -1, elbowL);
    this.armL.quaternion.copy(tmp.copy(armL0).slerp(this.armL.quaternion, k));
    this.foreL.quaternion.copy(tmp.copy(foreL0).slerp(this.foreL.quaternion, k));
  }

  /** Civilian only: put your hands up. Also drops the calm face. */
  setHandsUp(on: boolean): void {
    this.handsUpTarget = on ? 1 : 0;
    if (on) this.setScared();
    else this.setCalm();
  }

  /**
   * How the modelled face sits for a civilian's mood: how far the mouth is
   * open and the brows up (the model's scream, a little of it), and how wide
   * the eyes are.
   */
  private mood = 0;
  private moodEyes = 1;
  private moodSmile = 0;
  private moodFrown = 0;
  setMood(open: number, eyes: number, smile = 0, frown = 0): void {
    this.mood = open;
    this.moodEyes = eyes;
    this.moodSmile = smile;
    this.moodFrown = frown;
  }
  private smileNow = 0;
  private frownNow = 0;

  /**
   * Back to the resting face.
   *
   * Putting the hands up swapped the face and nothing ever swapped it back,
   * so every civilian who calmed down went on wearing the frightened one for
   * the rest of the level — which is why staff strolling to the printer
   * looked permanently startled.
   */
  setCalm(): void {
    if (!this.civilian || !Enemy.faceCalm) return;
    this.setMood(0, 1, 0.75, 0);
    const mats = this.head.material;
    if (Array.isArray(mats)) mats[5] = Enemy.faceCalm;
  }

  /** Not frightened, but aware something is going on. */
  setConcerned(): void {
    if (!this.civilian || !Enemy.faceConcerned) return;
    this.setMood(0.14, 1.18, 0, 0.6);
    const mats = this.head.material;
    if (Array.isArray(mats)) mats[5] = Enemy.faceConcerned;
  }

  /** Swap the calm face for the frightened one. */
  setScared(): void {
    if (!this.civilian || !Enemy.faceWorried) return;
    this.setMood(0.82, 1.5, 0, 0.45);
    const mats = this.head.material;
    if (Array.isArray(mats)) mats[5] = Enemy.faceWorried;
  }

  /** Manning a mounted gun (setTurretGunner). */
  get gunner(): boolean {
    return this.turret;
  }

  /**
   * Man a mounted gun. The rifle goes away entirely and both arms come up
   * onto the spade grips in front — the weapon they are firing belongs to
   * the vehicle, not to them.
   */
  setTurretGunner(on: boolean): void {
    this.turret = on;
    this.rifle.visible = !on;
  }

  /** How high the middle of his hips is, knelt: over where his feet were. */
  static readonly KNELT_HIPS = 0.96 - 0.38;

  /** Down on both knees, hands up, begging. */
  setKneeling(on: boolean): void {
    this.kneelTarget = on ? 1 : 0;
    if (on) this.setScared();
  }

  /**
   * Hands clamped over the ears, head ducked. Unlike kneeling this is not a
   * planted pose — it rides on top of whatever the legs are doing, so they
   * keep running while they do it.
   */
  setCoveringEars(on: boolean): void {
    this.earsTarget = on ? 1 : 0;
    if (on) this.setScared();
  }

  /**
   * Watch a point without turning the body.
   *
   * A figure pinned in a pose still has to be able to look at whoever walked
   * in — turning the whole root would slide the pose round with it, so the
   * neck does the work instead, clamped to what a neck can actually do.
   * Pass null to let the head settle back to straight ahead.
   */
  setHeadLook(p: THREE.Vector3 | null): void {
    this.headLook = p;
  }

  /**
   * Sat on the floor with his back to a wall, legs straight out, one hand
   * clamped over his stomach and the other flat on the carpet beside him.
   * Wears the shaken face rather than the panicked one — he has had time to
   * get used to it.
   */
  setSlumped(on: boolean): void {
    this.slumpTarget = on ? 1 : 0;
    if (on) this.setShaken();
  }

  /**
   * Dead where he is, without the ragdoll: the dead face, the eyes half shut,
   * the jaw gone slack. For a body a scene poses itself (a pilot left
   * slumped in his seat).
   */
  setDeadFace(): void {
    const deadFace = this.civilian ? Enemy.faceDeadCivilian : Enemy.faceDead;
    const mats = this.head.material;
    if (Array.isArray(mats) && deadFace) mats[5] = deadFace;
    this.setMood(0.3, 0.12, 0, 0);
  }

  /**
   * Stick something on the shirt — a stain, in practice. Local to the chest,
   * so it rides every pose and the walk cycle without further thought.
   */
  addChestPatch(mesh: THREE.Object3D): void {
    const m = mesh as THREE.Mesh;
    if (this.hitman && m.isMesh) {
      // Soaked into the model's shirt instead, the same size and in the
      // same place on the chest
      const box = new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as THREE.BufferAttribute);
      const size = box.getSize(new THREE.Vector3()).multiply(m.scale);
      const color = (m.material as THREE.MeshStandardMaterial).color ?? new THREE.Color(0x8a1010);
      this.hitman.addStain(m.position.x, 1.27 + m.position.y, size.x, size.y, color);
      return;
    }
    this.torso.add(mesh);
  }

  /** Shaken but back on their feet — the face for after the shooting stops. */
  setShaken(): void {
    if (!this.civilian || !Enemy.faceShaken) return;
    this.setMood(0.2, 0.88, 0, 0.8);
    const mats = (this.head as THREE.Mesh).material;
    if (Array.isArray(mats)) mats[5] = Enemy.faceShaken;
  }

  /**
   * Out of every panic pose and back upright. Used when the floor goes quiet:
   * anyone still kneeling or covering their ears comes back to normal.
   */
  standDown(): void {
    this.kneelTarget = 0;
    this.earsTarget = 0;
    this.handsUpTarget = 0;
    this.slumpTarget = 0;
    this.setShaken();
  }

  /**
   * True while a pose pins them in place. Kneeling is a planted stance — an
   * AI that walks them anyway just slides the whole pose over the carpet.
   * Covering the ears is not: that one is meant to be run in.
   */
  get rooted(): boolean {
    return this.kneelTarget > 0 || this.kneelBlend > 0.05
      || this.slumpTarget > 0 || this.slumpBlend > 0.05;
  }

  /**
   * Sit down / stand up. Hips drop to seat height, thighs come forward to
   * horizontal and the shins fold back down so the feet stay on the floor.
   */
  setSitting(on: boolean, instant = false): void {
    this.sitTarget = on ? 1 : 0;
    if (instant) this.sitBlend = this.sitTarget;
  }

  /** Held part of the way down onto a seat, or up off it: 1 sat, 0 stood. */
  setSitAmount(k: number): void {
    this.sitTarget = this.sitBlend = k;
  }

  /** True once they're properly on their feet again. */
  get standing(): boolean {
    return this.sitBlend < 0.05;
  }

  /** Half the size of his weapon, for when it hits the floor: a rifle's, unless he's been given something else. */
  readonly gunHalf = new THREE.Vector3(0.03, 0.045, 0.31);

  /**
   * The rifle leaves their hands — becomes its own physics body and clatters
   * away along `dir`. Used by both death and the knife takedown.
   */
  private dropRifle(world: CANNON.World, dir: THREE.Vector3): void {
    if (this.rifleDropped) return;
    this.rifleDropped = true;
    // The General carries nothing, and his hands are a giant's: a body made
    // of the empty rifle group would be a box nobody can see, knocking about
    // under him
    if (this.general) {
      this.rifle.visible = false;
      return;
    }
    const parent = this.root.parent ?? this.root;
    this.rifle.updateWorldMatrix(true, false);
    const gunPos = this.rifle.getWorldPosition(new THREE.Vector3());
    const gunQ = this.rifle.getWorldQuaternion(new THREE.Quaternion());
    this.foreR.remove(this.rifle);
    this.rifle.position.copy(gunPos);
    this.rifle.quaternion.copy(gunQ);
    parent.add(this.rifle);
    this.gunBody = new CANNON.Body({
      mass: 3.5,
      shape: new CANNON.Box(new CANNON.Vec3(this.gunHalf.x, this.gunHalf.y, this.gunHalf.z)),
      position: new CANNON.Vec3(gunPos.x, gunPos.y, gunPos.z),
      linearDamping: 0.1,
      angularDamping: 0.3
    });
    this.gunBody.quaternion.set(gunQ.x, gunQ.y, gunQ.z, gunQ.w);
    this.gunBody.velocity.set(
      dir.x * 1.5 + (Math.random() - 0.5) * 2,
      1 + Math.random() * 1.5,
      dir.z * 1.5 + (Math.random() - 0.5) * 2
    );
    this.gunBody.angularVelocity.set((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    world.addBody(this.gunBody);
  }

  /** Grabbed for a knife takedown: gun hits the floor, hands go for the arm that has him. */
  beginExecution(world: CANNON.World): void {
    if (!this.alive || this.beingExecuted) return;
    this.beingExecuted = true;
    this.struggleTime = 0;
    this.stabCount = 0;
    this.punchCount = 0;
    this.sinceHit = 0;
    this.firstStab = -1;
    this.caughtAt = -1;
    this.fold = 0;
    this.hasHold = false;
    this.aimTarget = 0;
    this.walkSpeed = 0;
    // The gun tumbles out ahead of them, roughly toward their attacker
    this.dropRifle(world, this.forwardDir(new THREE.Vector3()).multiplyScalar(0.6));
  }

  /**
   * Where Ravi's arms are this frame, in world space: the wrist and the back
   * of the hand that has him, the knife wrist, and a point further up the
   * knife forearm. The scene pushes these every frame of a takedown and the
   * held pose reaches for them, so his hands stay on Ravi's arms however
   * either of them moves.
   */
  clutch(a: THREE.Vector3, b: THREE.Vector3, knife: THREE.Vector3, knife2: THREE.Vector3): void {
    const toBody = (w: THREE.Vector3, out: THREE.Vector3) =>
      out.copy(w).sub(this.root.position).applyAxisAngle(Enemy._up, -this.yaw);
    toBody(a, this.holdA);
    toBody(b, this.holdB);
    toBody(knife, this.holdKnife);
    toBody(knife2, this.holdKnife2);
    this.hasHold = true;
  }

  /**
   * He's got the knife arm before it gets there: both hands leave the grab
   * and clamp onto it, and he leans away from the blade holding it off.
   */
  catchKnife(): void {
    if (!this.alive || this.caughtAt >= 0) return;
    this.caughtAt = this.struggleTime;
  }

  /** A fist in the gut: the air goes out of him and he folds round it. */
  punched(): void {
    if (!this.alive) return;
    this.punchCount++;
    this.sinceHit = 0;
    const mats = this.head.material;
    if (Array.isArray(mats) && Enemy.faceScream) mats[5] = Enemy.faceScream;
  }

  /** The blade has gone in (again): the scream, and the jolt that folds him. */
  stabbed(): void {
    if (!this.alive) return;
    this.stabCount++;
    this.sinceHit = 0;
    if (this.firstStab < 0) this.firstStab = this.struggleTime;
    const mats = this.head.material;
    if (Array.isArray(mats) && Enemy.faceScream) mats[5] = Enemy.faceScream;
  }


  // Scratch for the held pose, which runs every frame someone is held
  private static _up = new THREE.Vector3(0, 1, 0);
  private static _qa = new THREE.Quaternion();
  private static _qb = new THREE.Quaternion();
  private static _qc = new THREE.Quaternion();
  private static _qd = new THREE.Quaternion();
  private static _eu = new THREE.Euler();
  private static _hc = new THREE.Vector3();
  private static _wp = new THREE.Vector3();
  private static _ha = new THREE.Vector3();
  private static _hb = new THREE.Vector3();
  private static _gut = new THREE.Vector3();

  /**
   * Held for a knife takedown.
   *
   * Before the blade he fights the arm across his chest: both hands on it,
   * prising, leaning away and bucking, feet scrabbling. Each stab is a jolt:
   * he screams, folds forward at the hips and the waist and curls round
   * toward the wound, his knees give, and the hand on that side lets go of
   * the grab and clamps onto the wrist doing it.
   *
   * The upper body is posed as one rigid bend about the ragdoll's own hip
   * and waist joints and kept inside their cones (hips 0.6, waist 0.45,
   * knees 0.55). That is what lets die() take the pose over at the release
   * instead of snapping him upright for a frame first.
   */
  private poseExecution(dt: number): void {
    this.struggleTime += dt;
    this.sinceHit += dt;
    const s = this.struggleTime;
    const hurt = this.stabCount + this.punchCount > 0;
    const caught = this.caughtAt >= 0;
    const c01 = (x: number) => Math.min(1, Math.max(0, x));
    const ease = (x: number) => x * x * (3 - 2 * x);

    // Two incommensurate sines so it reads as fighting, not vibrating. Once
    // the knife is in, the fight goes out of him and it's a shudder.
    // Holding the knife off is a strain, not a fight: a tremble.
    const buck = (Math.sin(s * 12.5) * 0.1 + Math.sin(s * 7.3 + 1.2) * 0.06) * (hurt ? 0.3 : caught ? 0.45 : 1);
    // A gut punch folds him most of the way a stab does.
    // Holding it off he hunches over the arm, forcing it aside — his arms
    // only reach 0.6m and the knife is that long again, so leaning back from
    // it would put Ravi's wrist out of his reach.
    const goal = this.stabCount >= 2 ? 1 : this.stabCount ? 0.72 : this.punchCount ? 1 : caught ? 0.25 : 0;
    this.fold += (goal - this.fold) * Math.min(1, dt * (hurt ? 11 : 4));
    const f = this.fold;
    const jolt = hurt ? Math.exp(-this.sinceHit * 10) : 0; // the instant it lands
    // Winded by the fist rather than stabbed: he doubles right over it, at the
    // hips as well, and it has to SHOW — his head drops a hand's width, into
    // the middle of the frame where the hook is going to find it
    const gut = this.punchCount && !this.stabCount ? f : 0;

    // Most of the fold is at the waist, with the seat pushed well back. Put it
    // in the hips instead and his head swings a quarter of a metre toward the
    // camera, filling the shot; this way it comes about 13cm.
    const hipFlex = 0.08 * f + 0.2 * gut;
    const waist = -0.12 * (1 - f) + 0.36 * f + 0.1 * jolt + buck * 0.35; // negative leans away from the grab
    // Round toward his left, where the blade goes in — a fist in the middle
    // just folds him straight
    const curl = this.stabCount ? 0.2 * f + Math.sin(s * 5.1) * 0.03 * f : 0;
    const knees = 0.26 * Math.max(0, f);
    const sag = 0.82 * (1 - Math.cos(knees)); // exactly what bent knees take off his height
    const hipsBack = 0.1 * Math.max(0, f) + 0.05 * gut;

    // Pelvis tips forward about the hip line and drops with the knees
    const hc = Enemy._hc.set(0, 0.82 - sag, hipsBack);
    const qp = Enemy._qa.setFromEuler(Enemy._eu.set(-hipFlex, 0, 0));
    this.pelvis.position.set(0, 0.14, 0).applyQuaternion(qp).add(hc);
    this.pelvis.quaternion.copy(qp);
    // Everything above the waist turns as one about the waist joint. The
    // shoulders and head hang off the root, not the chest, so they are
    // carried round by hand rather than riding along.
    const wp = Enemy._wp.set(0, 0.28, 0).applyQuaternion(qp).add(hc);
    const qu = Enemy._qb.copy(qp).multiply(Enemy._qc.setFromEuler(Enemy._eu.set(-waist, 0, curl)));
    const above = (x: number, y: number, out: THREE.Vector3) => out.set(x, y - 1.1, 0).applyQuaternion(qu).add(wp);
    above(0, 1.27, this.torso.position);
    this.torso.quaternion.copy(qu);
    above(-this.shoulderX, 1.4, this.armL.position);
    above(this.shoulderX, 1.4, this.armR.position);
    above(0, 1.585, this.head.position);
    // Head thrown back with the scream, then down to look at what's in him
    const scream = hurt ? Math.exp(-this.sinceHit * 3.5) : 0;
    // Holding the knife off, he watches it: chin down. Winded, the chin goes
    // right down on his chest — no scream, there's no air to do it with.
    const tilt = gut
      ? -0.3 - 0.12 * jolt
      : hurt
        ? 0.34 * scream - 0.34 * f * (1 - scream)
        : caught
          ? -0.3
          : 0.3 + buck * 0.35;
    const roll = Math.sin(s * 9) * 0.08 * (hurt ? 0.4 : 1);
    this.head.quaternion.copy(qu).multiply(Enemy._qd.setFromEuler(Enemy._eu.set(tilt, 0, roll)));

    // Legs: scrabbling for purchase, then the knees going
    this.legL.position.set(-this.hipX, 0.82 - sag, hipsBack);
    this.legR.position.set(this.hipX, 0.82 - sag, hipsBack);
    const scrabL = hurt ? Math.sin(s * 14) * 0.02 : 0.12 + Math.sin(s * 10.5) * 0.16;
    const scrabR = hurt ? Math.sin(s * 13 + 1) * 0.02 : 0.1 - Math.sin(s * 10.5 + 0.9) * 0.16;
    this.legL.rotation.set(knees + scrabL, 0, 0);
    this.legR.rotation.set(knees + scrabR, 0, 0);
    this.shinL.rotation.set(-2 * knees - (hurt ? 0 : Math.max(0, Math.sin(s * 10.5)) * 0.3), 0, 0);
    this.shinR.rotation.set(-2 * knees - (hurt ? 0 : Math.max(0, -Math.sin(s * 10.5 + 0.9)) * 0.3), 0, 0);

    if (!this.hasHold) {
      // No arms to hold on to (nothing pushed them this frame): claw at the air
      const claw = Math.sin(s * 15) * 0.14;
      this.armR.rotation.set(2.1 + claw, 0, -0.25 + buck * 0.5);
      this.armL.rotation.set(2.15 - claw * 0.8, 0, 0.3 - buck * 0.4);
      this.foreR.rotation.set(0.55, 0, 0);
      this.foreL.rotation.set(0.6, 0, 0);
      return;
    }
    // His right hand stays on Ravi's wrist the whole way. His left starts on
    // the hand gripping his chest, prising at it — then goes for the knife
    // wrist the moment the blade is in, because that's the side it went in on.
    // If he catches the knife instead, both hands go to that arm at once, one
    // at the wrist and one further up, and they stay there.
    const pry = hurt && !caught ? 0.006 : 0.022;
    const a = Enemy._ha.copy(this.holdA);
    const toKnife = caught
      ? ease(c01((s - this.caughtAt) / 0.09))
      : this.stabCount
        ? ease(c01((s - this.firstStab) / 0.16))
        : 0;
    if (caught) a.lerp(this.holdKnife2, toKnife);
    // Winded, his right hand comes off the knife arm for where the fist went
    // in, once the fist is out of the way
    const toGut = gut ? ease(c01((this.sinceHit - 0.12) / 0.2)) : 0;
    if (toGut > 0) {
      const g = Enemy._gut.set(0.07, -0.1, -0.17).applyQuaternion(this.torso.quaternion).add(this.torso.position);
      a.lerp(g, toGut);
    }
    a.x += Math.sin(s * 13) * pry;
    a.y += Math.sin(s * 11 + 1) * pry;
    const b = Enemy._hb.copy(this.holdB).lerp(this.holdKnife, toKnife);
    b.x += Math.sin(s * 12 + 2) * pry;
    b.y += Math.sin(s * 9.7) * pry;
    this.reachArm(this.armR, this.foreR, a, 1);
    this.reachArm(this.armL, this.foreL, b, -1);
  }

  // Scratch vectors — gripRifle runs every frame for every live enemy.
  private static _gripTarget = new THREE.Vector3();
  private static _gripLocal = new THREE.Vector3();
  private static _gripDir = new THREE.Vector3();
  private static _gripQuat = new THREE.Quaternion();
  private static _gripChain = new THREE.Vector3();
  private static _rifleQuat = new THREE.Quaternion();
  private static _rifleAim = new THREE.Quaternion();
  private static _rifleEuler = new THREE.Euler();

  /**
   * Two-bone IK putting the left hand on the rifle's handguard.
   *
   * The rifle hangs off the right forearm, so where the support hand needs to
   * be moves with the aim. Rather than guessing fixed rotations, solve the
   * left arm each frame: point the upper arm at the grip, then bend the elbow
   * by the angle the law of cosines gives for the remaining reach.
   * `blend` fades it in with the aim so the arm doesn't snap across.
   */
  private gripRifle(blend: number): void {
    const UPPER = 0.29; // shoulder to elbow
    const FORE = 0.31; // elbow to hand

    // Walk the handguard up the right arm's chain into root space by hand.
    // Going through world space would depend on matrixWorld, which is only
    // refreshed at render time and is a frame stale here.
    const local = Enemy._gripLocal.copy(this.handguard); // handguard, in rifle space
    local.applyQuaternion(this.rifle.quaternion).add(this.rifle.position); // → forearm
    local.applyQuaternion(this.foreR.quaternion).add(this.foreR.position); // → upper arm
    local.applyQuaternion(this.armR.quaternion).add(this.armR.position); // → root
    local.sub(this.armL.position); // → relative to the left shoulder

    let d = local.length();
    if (d < 1e-4) return;
    const maxReach = (UPPER + FORE) * 0.995;
    if (d > maxReach) d = maxReach;
    const dir = Enemy._gripDir.copy(local).normalize();

    // Elbow first: the interior angle that closes the triangle, applied as a
    // forward fold about the elbow's X axis.
    const cosB = (UPPER * UPPER + FORE * FORE - d * d) / (2 * UPPER * FORE);
    const bend = Math.PI - Math.acos(THREE.MathUtils.clamp(cosB, -1, 1));

    // With that fold, the shoulder-to-hand vector in the upper arm's own
    // frame is fixed. Rotating that onto the line to the grip puts the hand
    // exactly on target — no separate shoulder angle needed.
    const chain = Enemy._gripChain.set(0, -(UPPER + FORE * Math.cos(bend)), -FORE * Math.sin(bend)).normalize();
    const q = Enemy._gripQuat.setFromUnitVectors(chain, dir);

    this.armL.quaternion.slerp(q, blend);
    this.foreL.rotation.x = THREE.MathUtils.lerp(this.foreL.rotation.x, bend, blend);
  }

  muzzleWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.muzzle.getWorldPosition(out);
  }

  /**
   * The front of his stomach, off the torso's own frame so it goes wherever
   * the chest does — leaning back, folded over. The pit of the stomach, just
   * under the breastbone, and a little to his right: where a left hand thrown
   * by someone facing him lands. High for a gut punch on purpose: from as
   * close as the takedown camera is, anything lower lands in the tangle of
   * his hands on the knife arm, dark fist on dark suit at the bottom of the
   * frame, and it isn't seen. Here it lands on the white of his shirt.
   */
  bellyWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.torso.updateWorldMatrix(true, false);
    return this.torso.localToWorld(out.set(0.035, 0.03, -0.15));
  }

  /** Where the head actually is — kneeling, sitting, hunched — not a standing eye height. */
  headWorld(out = new THREE.Vector3()): THREE.Vector3 {
    this.head.updateWorldMatrix(true, false);
    return this.head.getWorldPosition(out);
  }

  eyePosition(out = new THREE.Vector3()): THREE.Vector3 {
    if (!this.alive) return this.head.getWorldPosition(out);
    return out.set(this.position.x, this.position.y + this.eyeHeight, this.position.z);
  }

  forwardDir(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  /**
   * Which way his steps take him: radians off straight ahead, in his own
   * frame — + to his right, π straight back. Back, the walk runs in reverse
   * (a step back is a step forward played backwards); to the side, the legs
   * swing out and in rather than to and fro. Whoever moves him moves him
   * that way.
   */
  walkDir = 0;
  private sideStepped = false;

  /** AI hooks. */
  setWalk(speed01: number): void {
    this.walkSpeed = speed01;
  }
  /** Run instead of walk: with setWalk(1), a proper run — longer and quicker strides, knees up, a lean, the arms pumping. */
  setRun(on: boolean): void {
    this.runTarget = on ? 1 : 0;
  }
  /** Aim up (+) or down (−) this many radians from level, at something above or below him. */
  setAimPitch(rad: number): void {
    this.aimPitch = THREE.MathUtils.clamp(rad, -0.6, 0.9);
  }
  setAiming(aiming: boolean): void {
    this.aimTarget = aiming ? 1 : 0;
  }
  private aimTarget = 0;
  /** What's been asked of him, for whatever poses him in the ordinary animation's place (LevelGunman). */
  get aiming(): boolean {
    return this.aimTarget > 0;
  }
  get aimTilt(): number {
    return this.aimPitch;
  }
  get walking(): number {
    return this.walkSpeed;
  }
  get neck(): [number, number] {
    return [this.headYaw, this.headPitch];
  }
  /** Stood up with a rifle in his hands, and nothing else asked of them. */
  get rifleInHand(): boolean {
    return (
      this.rifle.visible &&
      !this.pistolOn &&
      !this.turret &&
      !this.rooted &&
      this.sitTarget === 0 &&
      this.sitBlend < 0.05 &&
      this.handsUpTarget === 0 &&
      this.handsUp < 0.05 &&
      this.earsTarget === 0 &&
      this.earsBlend < 0.05 &&
      !(this.restCarry && this.aimTarget === 0)
    );
  }
  /** The range's moves, in a level (LevelGunman). */
  gunman: LevelGunman | null = null;

  /** Seen from across a room: drawn as one plain piece instead of nineteen (see farOff). */
  isFar = false;
  setFar(on: boolean): void {
    if (on === this.isFar || !this.hitman) return;
    this.isFar = on;
    this.hitman.far.set(on);
  }

  faceToward(target: THREE.Vector3, dt: number, turnRate = 7): void {
    if (this.hold) return;
    const desired = Math.atan2(-(target.x - this.position.x), -(target.z - this.position.z));
    let diff = desired - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, dt * turnRate);
    this.root.rotation.y = this.yaw;
  }

  flashMuzzle(): void {
    this.flashTime = 0.05;
    this.kick = 1;
    this.gunman?.fired();
    Enemy.flashPool?.flash(this.muzzleWorld());
  }

  // ------------------------------------------------------------------ death

  /**
   * Fatal hit: the figure becomes a jointed ragdoll — torso, head, two arms
   * and two legs as separate cannon bodies linked by ball joints — the
   * bullet impulse lands on whichever part was hit, and the whole thing
   * folds, flops and slides to rest on its own.
   */
  die(
    hitPoint: THREE.Vector3,
    bulletDir: THREE.Vector3,
    world: CANNON.World,
    hitPart: string = 'torso',
    impulseScale = 1,
    /** A fist, not a bullet: no hole. And a weapon that goes to his killer rather than the floor. */
    opts: { wound?: boolean; keepWeapon?: boolean; /** Nothing dropped where he fell (he's going down the road at sixty). */ noDrop?: boolean; /** Not dead yet (thrown about, screaming): the face he had. */ liveFace?: boolean } = {}
  ): void {
    if (!this.living) return;
    // Down behind cover: he goes over from there, not stood back up to do it
    if (this.gunman?.down) this.ragdollFromPose = this.ragdollKeepBends = true;
    if (!this.staggering && Enemy.deferDeath?.(this, hitPoint, bulletDir, hitPart, impulseScale, opts)) {
      this.staggering = true;
      return;
    }
    this.staggering = false;
    this.living = false;
    // (a one-in-five chance of a Deadbull where he fell)
    if (!opts.noDrop) Supplies.enemyDied(this.root.position, this.civilian);
    // The lights go out behind the eyes
    const mats = this.head.material as THREE.Material[];
    const deadFace = this.civilian ? Enemy.faceDeadCivilian : Enemy.faceDead;
    if (Array.isArray(mats) && deadFace && !opts.liveFace) mats[5] = deadFace;
    this.world = world;
    ((world as Fallen).fallen ??= []).push(this);
    this.deadTimer = 0;
    this.root.updateMatrixWorld(true);
    const parent = this.root.parent ?? this.root;
    const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    // The model goes where the limbs are about to go: out from under the root
    // and into the scene, stood where he fell. A scene hiding the root after
    // this hides nothing of the old corpse either.
    if (this.hitman) {
      this.rememberHolds();
      parent.attach(this.hitman.model);
    }

    // Each limb: visual node, its local centre (root space), body half-extents, mass.
    type Limb = { visual: THREE.Object3D; center: THREE.Vector3; half: THREE.Vector3; mass: number; sphere?: number };
    const limbs: Record<string, Limb> = {
      torso: { visual: this.torso, center: new THREE.Vector3(0, 1.27, 0), half: new THREE.Vector3(0.23, 0.18, 0.13), mass: 18 },
      pelvis: { visual: this.pelvis, center: new THREE.Vector3(0, 0.96, 0), half: new THREE.Vector3(0.22, 0.15, 0.12), mass: 14 },
      head: { visual: this.head, center: new THREE.Vector3(0, 1.585, 0), half: new THREE.Vector3(0.12, 0.13, 0.12), mass: 5, sphere: 0.13 },
      armL: { visual: this.armL, center: new THREE.Vector3(-0.29, 1.255, 0), half: new THREE.Vector3(0.06, 0.145, 0.07), mass: 2.5 },
      armR: { visual: this.armR, center: new THREE.Vector3(0.29, 1.255, 0), half: new THREE.Vector3(0.06, 0.145, 0.07), mass: 2.5 },
      foreL: { visual: this.foreL, center: new THREE.Vector3(-0.29, 0.965, 0), half: new THREE.Vector3(0.055, 0.145, 0.065), mass: 1.8 },
      foreR: { visual: this.foreR, center: new THREE.Vector3(0.29, 0.965, 0), half: new THREE.Vector3(0.055, 0.145, 0.065), mass: 2.5 },
      legL: { visual: this.legL, center: new THREE.Vector3(-0.115, 0.615, 0), half: new THREE.Vector3(0.085, 0.205, 0.095), mass: 6 },
      legR: { visual: this.legR, center: new THREE.Vector3(0.115, 0.615, 0), half: new THREE.Vector3(0.085, 0.205, 0.095), mass: 6 },
      shinL: { visual: this.shinL, center: new THREE.Vector3(-0.115, 0.205, 0), half: new THREE.Vector3(0.08, 0.205, 0.09), mass: 4 },
      shinR: { visual: this.shinR, center: new THREE.Vector3(0.115, 0.205, 0), half: new THREE.Vector3(0.08, 0.205, 0.09), mass: 4 }
    };

    // A man killed mid-takedown dies in the shape he's in — folded over the
    // blade, hands on Ravi's arms. Everyone else starts from the standing
    // layout, as they always have: sitting, kneeling and slumped poses are
    // outside what the joints allow, and the solver would wrench them straight.
    //
    // Read off matrixWorld up front, for every limb, before any of them is
    // re-parented below: a forearm is a child of its upper arm, and once the
    // upper arm has been reset and moved into its container, anything that
    // recomputed the forearm's world transform would get the wrong answer.
    const posed = new Map<string, { c: THREE.Vector3; q: THREE.Quaternion }>();
    if (this.beingExecuted || this.ragdollFromPose) {
      for (const [name, limb] of Object.entries(limbs)) {
        // Arm and leg groups pivot at the joint; their bodies sit below it
        const below = name.startsWith('arm') || name.startsWith('fore') ? 0.145 : name.startsWith('leg') || name.startsWith('shin') ? 0.205 : 0;
        const c = new THREE.Vector3(0, -below, 0).applyMatrix4(limb.visual.matrixWorld);
        const q = new THREE.Quaternion();
        limb.visual.matrixWorld.decompose(new THREE.Vector3(), q, new THREE.Vector3());
        posed.set(name, { c, q });
      }
    }

    for (const [name, limb] of Object.entries(limbs)) {
      const worldCenter = posed.get(name)?.c ?? this.root.localToWorld(limb.center.clone());
      const worldQuat = posed.get(name)?.q ?? yawQ;
      const body = new CANNON.Body({
        mass: limb.mass,
        shape: limb.sphere
          ? new CANNON.Sphere(limb.sphere)
          : new CANNON.Box(new CANNON.Vec3(limb.half.x, limb.half.y, limb.half.z)),
        position: new CANNON.Vec3(worldCenter.x, worldCenter.y, worldCenter.z),
        linearDamping: 0.04,
        // A body keeps some tone even in death — damp every limb so it swings
        // once and settles instead of flapping, legs hardest of all
        angularDamping:
          name.startsWith('leg') || name.startsWith('shin')
            ? 0.55
            : name.startsWith('arm') || name.startsWith('fore')
              ? 0.25
              : 0.2,
        // Ragdoll parts don't collide with EACH OTHER (group 2 only hits group 1:
        // the level, mags, guns). Thigh/shin and arm boxes overlap at every
        // joint, so self-collision was jamming the knees and elbows stiff.
        // What keeps his limbs out of each other is addLimbContacts, below.
        collisionFilterGroup: 2,
        collisionFilterMask: 1
      });
      body.quaternion.set(worldQuat.x, worldQuat.y, worldQuat.z, worldQuat.w);
      world.addBody(body);

      // Re-home the visual under a container that will track this body.
      const container = new THREE.Group();
      container.position.copy(worldCenter);
      container.quaternion.copy(worldQuat);
      parent.add(container);
      this.root.remove(limb.visual);
      limb.visual.position.set(0, 0, 0);
      limb.visual.rotation.set(0, 0, 0);
      // Arm groups pivot at the shoulder / elbow; their bodies are centred 0.145 below that
      if (name.startsWith('arm') || name.startsWith('fore')) limb.visual.position.y = 0.145;
      // Leg groups pivot at the hip / knee; their bodies are centred 0.205 below that
      if (name.startsWith('leg') || name.startsWith('shin')) limb.visual.position.y = 0.205;
      container.add(limb.visual);
      this.ragdoll.push({ body, container });
      this.ragdollByName.set(name, body);
    }

    // Joints: free ball joints for the shoulders/elbows, cone-limited for the
    // waist, hips and knees so the body can't fold flat like paper — `limit`
    // is the max bend angle (rad) between the two limbs, `twist` the max
    // roll around the limb's own axis.
    const joint = (a: string, b: string, pivot: THREE.Vector3, limit?: { angle: number; twist: number }) => {
      // Dying from a pose bent past what a joint allows (a hand clutched to his
      // chest, knees given way): that joint lets him stay as bent as he is,
      // rather than the solver wrenching the arm straight as he falls
      if (limit && this.ragdollKeepBends && posed.has(a) && posed.has(b)) {
        const ya = Enemy._ikY.set(0, 1, 0).applyQuaternion(posed.get(a)!.q);
        const yb = Enemy._ikZ.set(0, 1, 0).applyQuaternion(posed.get(b)!.q);
        const bent = Math.acos(THREE.MathUtils.clamp(ya.dot(yb), -1, 1));
        if (bent + 0.12 > limit.angle) limit = { angle: Math.min(2.6, bent + 0.12), twist: limit.twist };
      }
      const A = this.ragdollByName.get(a)!;
      const B = this.ragdollByName.get(b)!;
      const pa = pivot.clone().sub(limbs[a].center);
      const pb = pivot.clone().sub(limbs[b].center);
      let c: CANNON.Constraint;
      if (limit) {
        c = new CANNON.ConeTwistConstraint(A, B, {
          pivotA: new CANNON.Vec3(pa.x, pa.y, pa.z),
          pivotB: new CANNON.Vec3(pb.x, pb.y, pb.z),
          axisA: new CANNON.Vec3(0, 1, 0),
          axisB: new CANNON.Vec3(0, 1, 0),
          angle: limit.angle,
          twistAngle: limit.twist,
          maxForce: 1e4
        });
      } else {
        c = new CANNON.PointToPointConstraint(A, new CANNON.Vec3(pa.x, pa.y, pa.z), B, new CANNON.Vec3(pb.x, pb.y, pb.z), 1e4);
      }
      c.collideConnected = false; // free hinge — no contact between the two halves of a joint
      world.addConstraint(c);
    };
    // Neck: a cone-twist so the head nods/rolls but only swivels ±90° — no owl necks
    {
      const A = this.ragdollByName.get('torso')!;
      const B = this.ragdollByName.get('head')!;
      const pivot = new THREE.Vector3(0, 1.47, 0);
      const pa = pivot.clone().sub(limbs.torso.center);
      const pb = pivot.clone().sub(limbs.head.center);
      world.addConstraint(
        new CANNON.ConeTwistConstraint(A, B, {
          pivotA: new CANNON.Vec3(pa.x, pa.y, pa.z),
          pivotB: new CANNON.Vec3(pb.x, pb.y, pb.z),
          axisA: new CANNON.Vec3(0, 1, 0),
          axisB: new CANNON.Vec3(0, 1, 0),
          angle: 0.9, // nod / tilt range
          twistAngle: Math.PI / 2, // ±90° swivel = 180° total
          maxForce: 1e4,
          collideConnected: false
        })
      );
    }
    // Shoulders swing wide but not clean through the torso; elbows are elbows
    joint('torso', 'armL', new THREE.Vector3(-0.29, 1.4, 0), { angle: 1.4, twist: 0.6 });
    joint('torso', 'armR', new THREE.Vector3(0.29, 1.4, 0), { angle: 1.4, twist: 0.6 });
    joint('armL', 'foreL', new THREE.Vector3(-0.29, 1.11, 0), { angle: 1.0, twist: 0.3 }); // elbows
    joint('armR', 'foreR', new THREE.Vector3(0.29, 1.11, 0), { angle: 1.0, twist: 0.3 });
    // Waist still slumps but can't fold flat in half
    joint('torso', 'pelvis', new THREE.Vector3(0, 1.1, 0), { angle: 0.45, twist: 0.3 });
    // Hips swing but don't splay to the splits; knees bend part-way, not backwards flat
    joint('pelvis', 'legL', new THREE.Vector3(-0.115, 0.82, 0), { angle: 0.6, twist: 0.25 });
    joint('pelvis', 'legR', new THREE.Vector3(0.115, 0.82, 0), { angle: 0.6, twist: 0.25 });
    joint('legL', 'shinL', new THREE.Vector3(-0.115, 0.41, 0), { angle: 0.55, twist: 0.15 }); // knees
    joint('legR', 'shinR', new THREE.Vector3(0.115, 0.41, 0), { angle: 0.55, twist: 0.15 });
    // And his arms and legs stop against each other, and against the rest of him
    // (and somebody landing on him once he's lying still gets him moving again, a moment)
    addLimbContacts(
      world,
      this.ragdollByName,
      () => {
        // (a time or two: a heap of them would keep each other stirring)
        if (this.jolts++ >= 2) return false;
        this.settled = false;
        this.deadTimer = Math.min(this.deadTimer, 6);
        return true;
      },
      () => this.parked !== null
    );

    // The bullet's punch goes into whichever part it struck, plus a smaller
    // shove to the torso so the whole body goes with it.
    let struck = this.ragdollByName.get('torso')!;
    let best = Infinity;
    for (const { body } of this.ragdoll) {
      const d = body.position.distanceTo(new CANNON.Vec3(hitPoint.x, hitPoint.y, hitPoint.z));
      if (d < best) {
        best = d;
        struck = body;
      }
    }
    const punch = (body: CANNON.Body, scale: number) => {
      const mag = (125 + Math.random() * 65) * scale * impulseScale * (body.mass / 30);
      const impulse = new CANNON.Vec3(bulletDir.x * mag, bulletDir.y * mag * 0.4 + 12 * scale, bulletDir.z * mag);
      const rel = new CANNON.Vec3(hitPoint.x - body.position.x, hitPoint.y - body.position.y, hitPoint.z - body.position.z);
      body.applyImpulse(impulse, rel);
    };
    // Where the bullet landed decides how they go down. Nothing here SETS a
    // spin outright — the impulse is applied at the actual hit point (so an
    // off-centre hit already twists the body naturally) and these only add
    // a bias for the limb that was hit.
    const torsoB = this.ragdollByName.get('torso')!;
    const pelvisB = this.ragdollByName.get('pelvis')!;
    const headB = this.ragdollByName.get('head')!;
    const fwdDir = this.forwardDir(new THREE.Vector3());
    const rightDir = new THREE.Vector3(fwdDir.z === 0 && fwdDir.x === 0 ? 1 : -fwdDir.z, 0, fwdDir.x).normalize();
    const r = () => Math.random();
    const nudge = (b: CANNON.Body, v: THREE.Vector3) =>
      b.velocity.vadd(new CANNON.Vec3(v.x * impulseScale, v.y * impulseScale, v.z * impulseScale), b.velocity);
    const spin = (b: CANNON.Body, v: THREE.Vector3) =>
      b.angularVelocity.vadd(new CANNON.Vec3(v.x * impulseScale, v.y * impulseScale, v.z * impulseScale), b.angularVelocity);
    // Hit offset in the enemy's own frame: +side = their right, height above the feet
    const rel = hitPoint.clone().sub(this.root.position);
    const side = rel.dot(rightDir); // metres right (+) / left (−) of the spine
    const sideSign = Math.sign(side) || (r() < 0.5 ? -1 : 1);
    const lateral = Math.min(1, Math.abs(side) / 0.25); // 0 centre … 1 shoulder/hip edge
    // Does the bullet push them back (front hit) or forward (shot in the back)?
    const fromFront = bulletDir.dot(fwdDir) > 0 ? 1 : -1;

    if (hitPart === 'head') {
      // Head whips with the bullet, body follows it down
      punch(headB, 1.6);
      punch(torsoB, 0.25);
      nudge(torsoB, new THREE.Vector3(bulletDir.x * 1.2, -1.2, bulletDir.z * 1.2));
    } else if (hitPart === 'arm') {
      // Shoulder/arm: that side is yanked round and they go down onto it
      punch(struck, 1.3);
      punch(torsoB, 0.3);
      nudge(torsoB, new THREE.Vector3(bulletDir.x * 0.8, 0.3, bulletDir.z * 0.8));
    } else if (hitPart === 'leg') {
      // Leg: knee buckles, they drop and topple over that leg
      punch(struck, 1.2);
      nudge(struck, new THREE.Vector3(0, -2, 0));
      nudge(pelvisB, new THREE.Vector3(bulletDir.x * 0.3, -2.5, bulletDir.z * 0.3));
      nudge(torsoB, new THREE.Vector3(0, -1.5, 0));
    } else {
      // Body: knocked off their feet, folding around the wound
      punch(struck, 1);
      if (struck !== torsoB) punch(torsoB, 0.6);
      nudge(torsoB, new THREE.Vector3(bulletDir.x * (1.2 + r()), 0.4, bulletDir.z * (1.2 + r())));
      // Gut shots fold forward at the waist, high chest hits rock the chest back
      const gut = rel.y < 1.15 ? 1 : -0.5;
      spin(torsoB, new THREE.Vector3(rightDir.x * 4 * gut * fromFront, 0, rightDir.z * 4 * gut * fromFront));
    }

    // Side reaction, for every hit type: the struck side is driven back, the
    // body twists toward it and falls onto that side rather than straight back.
    if (lateral > 0.15) {
      const twist = -sideSign * fromFront * (3 + 5 * lateral); // yaw toward the hit side
      spin(torsoB, new THREE.Vector3(0, twist, 0));
      spin(pelvisB, new THREE.Vector3(0, twist * 0.6, 0));
      // Lean/fall toward that side (roll about the forward axis)
      spin(torsoB, new THREE.Vector3(fwdDir.x * sideSign * 2.5 * lateral, 0, fwdDir.z * sideSign * 2.5 * lateral));
      nudge(torsoB, rightDir.clone().multiplyScalar(sideSign * (0.8 + 1.2 * lateral)));
      nudge(pelvisB, rightDir.clone().multiplyScalar(sideSign * 0.5 * lateral));
    }
    // The wound itself: a bullet hole with blood, stuck to whichever limb was
    // hit, facing back along the bullet — it rides with the ragdoll.
    if (opts.wound !== false) this.addWound(hitPoint, bulletDir, struck);

    // The rifle leaves their hands: it becomes its own body and clatters away
    // — unless it is going to whoever killed him
    if (opts.keepWeapon) this.hideWeapon();
    else this.dropRifle(world, bulletDir);

    // Limbs just let go. Nothing is posed: every limb simply inherits a
    // share of the bullet's momentum (a bit more the closer it is to the
    // wound) plus a small random tumble, and the joints + physics do the rest.
    const hitV = new CANNON.Vec3(hitPoint.x, hitPoint.y, hitPoint.z);
    for (const { body } of this.ragdoll) {
      if (body === struck) continue;
      const near = Math.max(0.15, 1 - body.position.distanceTo(hitV) / 1.4);
      const carry = (0.6 + Math.random() * 1.4) * near * impulseScale;
      body.velocity.x += bulletDir.x * carry + (Math.random() - 0.5) * 0.9;
      body.velocity.y += bulletDir.y * carry * 0.5 + (Math.random() - 0.5) * 0.6;
      body.velocity.z += bulletDir.z * carry + (Math.random() - 0.5) * 0.9;
      const s = 2 + near * 5;
      body.angularVelocity.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    }
  }

  /** Poses him in place of the ordinary animation, if he's been given one (GunmanAnim: the testing range's, and by LevelGunman every level's). */
  animator: EnemyAnimator | null = null;
  private animRig: EnemyRig | null = null;

  private runAnimator(dt: number): void {
    const rig = (this.animRig ??= {
      pelvis: this.pelvis,
      torso: this.torso,
      head: this.head,
      armL: this.armL,
      armR: this.armR,
      foreL: this.foreL,
      foreR: this.foreR,
      legL: this.legL,
      legR: this.legR,
      shinL: this.shinL,
      shinR: this.shinR,
      weapon: this.rifle,
      able: true,
      flatL: 1,
      flatR: 1,
      reach: (arm, fore, hand, side, pole) => this.reachArm(arm as THREE.Group, fore as THREE.Group, hand, side, pole)
    });
    rig.able = !this.staggering && !this.beingExecuted && !this.hold && !this.rifleDropped && !this.slung && !this.pose;
    if (!this.animator!.apply(dt, rig)) return;
    // Feet flat, and the joints it turned squared up again once it lets go
    this.plantNow = 1;
    this.legsPlanted = true;
    this.twisted = true;
    this.animated = true;
  }
  /** An animator posed him this frame. */
  private animated = false;

  update(dt: number): void {
    const h = this.hold;
    if (h && this.living) {
      this.pose = h.pose;
      this.aimTarget = 0;
      this.walkSpeed = h.walk;
      this.runTarget = h.run ? 1 : 0;
    }
    this.animate(dt);
    this.animated = false;
    if (this.animator && this.living) this.runAnimator(dt);
    // The model is posed off the rig once the rig is done for the frame,
    // takedown and cutscene poses included. Dead, updateDead does it.
    if (this.living && this.hitman) this.poseHitman(dt);
    if (this.living) this.gunman?.settle(dt);
    // A footfall from the walk cycle, told once the whole of him is posed:
    // whoever is listening can ask where the foot is and get where it landed
    if (this.stepPending) {
      const side = this.stepPending;
      this.stepPending = null;
      if (this.alive) this.onStep?.(side);
    }
  }

  private curlL = 0.1;
  private curlR = 0.1;
  private static _hq = new THREE.Quaternion();
  /** Each hand's thumb and palm directions, this enemy's own: [thumbR, palmR, thumbL, palmL]. */
  private handDirs = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  /** What each hand was holding when he died, in its forearm's frame — let go of over a moment. */
  private lastHolds: { w: number; at: THREE.Vector3; thumb: THREE.Vector3 | null; palm: THREE.Vector3 | null }[] = [];

  /**
   * Called as he dies, before the limbs are handed to the ragdoll: whatever
   * his hands were closed on is written down relative to the forearm, so the
   * grip can ease off as he falls instead of the arms snapping to hang.
   */
  private rememberHolds(): void {
    const d = this.drive!;
    this.lastHolds = ([[d.handR, this.foreR], [d.handL, this.foreL]] as const).map(([g, fore]) => {
      fore.updateWorldMatrix(true, false);
      const inv = fore.getWorldQuaternion(new THREE.Quaternion()).invert();
      return {
        w: g.w,
        at: fore.worldToLocal(g.at.clone()),
        thumb: g.thumb ? g.thumb.clone().applyQuaternion(inv) : null,
        palm: g.palm ? g.palm.clone().applyQuaternion(inv) : null
      };
    });
  }

  /**
   * What the model's hands are doing this frame, then the model posed to
   * the rig. Wherever the rig's hands hold something — the weapon's grip and
   * handguard, the turret's spades, a knot, Ravi's arm — the model's arms are
   * solved onto it; anywhere else they just take the rig's joint angles.
   */
  private poseHitman(dt: number): void {
    const d = this.drive!;
    const R = d.handR;
    const L = d.handL;
    const [thumbR, palmR, thumbL, palmL] = this.handDirs;
    const at = this.animTime + this.animPhase;
    R.w = L.w = 0;
    R.thumb = R.palm = L.thumb = L.palm = null;
    R.onHead = L.onHead = null;
    let curlR = 0;
    let curlL = 0;
    // The rig was posed this frame; its world matrices are from the last one
    this.foreR.updateWorldMatrix(true, false);
    this.foreL.updateWorldMatrix(true, false);
    const onRig = (g: HandGoal, fore: THREE.Object3D) => {
      g.w = 1;
      g.thumb = g.palm = null;
      fore.localToWorld(g.at.set(0, -0.31, 0));
    };

    if (!this.living) {
      curlR = curlL = 0.35; // gone slack
      const hold = Math.max(0, 1 - this.deadTimer / 0.35);
      if (hold > 0) {
        this.lastHolds.forEach((h, i) => {
          if (h.w <= 0) return;
          const g = i === 0 ? R : L;
          const fore = i === 0 ? this.foreR : this.foreL;
          const q = fore.getWorldQuaternion(Enemy._hq);
          g.w = h.w * hold;
          fore.localToWorld(g.at.copy(h.at));
          g.thumb = h.thumb ? this.handDirs[i * 2].copy(h.thumb).applyQuaternion(q) : null;
          g.palm = h.palm ? this.handDirs[i * 2 + 1].copy(h.palm).applyQuaternion(q) : null;
        });
      }
    } else if (this.beingExecuted) {
      if (this.hasHold) {
        // Hands on the arm that has him
        onRig(R, this.foreR);
        onRig(L, this.foreL);
        curlR = curlL = 0.75;
      } else {
        curlR = 0.3 + 0.35 * Math.abs(Math.sin(at * 15));
        curlL = 0.3 + 0.35 * Math.abs(Math.sin(at * 13 + 1));
      }
    } else if (this.turret) {
      onRig(R, this.foreR);
      onRig(L, this.foreL);
      curlR = curlL = 1;
    } else {
      const hq = Enemy._hq;
      if (this.pistolOn) {
        // The pistol runs on down the forearm's -Y, slide on the back of the fist (-Z)
        R.w = 1;
        this.foreR.localToWorld(R.at.set(0, -0.29, 0.02));
        this.foreR.getWorldQuaternion(hq);
        R.thumb = thumbR.set(0, 0, -1).applyQuaternion(hq);
        R.palm = palmR.set(-1, 0, 0).applyQuaternion(hq);
        curlR = 1;
        this.alignPistolArm(R.at, hq);
      } else if ((!this.civilian || this.armedStaff) && !this.boss && !this.general && !this.rifleDropped && !this.slung && this.rifle.visible) {
        // Right fist round the grip, thumb up it (it rakes back a little)
        this.rifle.updateWorldMatrix(true, false);
        this.rifle.getWorldQuaternion(hq);
        R.w = 1;
        this.rifle.localToWorld(R.at.copy(this.gripAt));
        R.thumb = thumbR.set(0, 1, -0.3).normalize().applyQuaternion(hq);
        R.palm = palmR.set(-1, 0, 0).applyQuaternion(hq);
        curlR = 1;
        // Left palm-up under the handguard whenever the rig has it there
        const g = Math.max(this.aimBlend, this.restBlend);
        if (g > 0.001) {
          L.w = g;
          this.rifle.localToWorld(L.at.copy(this.guardAt));
          L.thumb = thumbL.set(0, 0, -1).applyQuaternion(hq);
          L.palm = palmL.set(0, 1, 0).applyQuaternion(hq);
          curlL = 0.85 * g;
        }
      }
      // A cutscene's hand target (working a knot, say) goes where it asked
      if (this.boss && !this.freeHands && this.pose?.handR && this.pose?.handL) {
        // His chin on his fists: under his own chin, wherever the model
        // has put it — the rig's head is not where the model's is
        R.w = L.w = 1;
        const show = THREE.MathUtils.clamp(this.bossShow, 0, 1);
        R.onHead = this.showAt.lerpVectors(Enemy.BOSS_FIST_R, Enemy.BOSS_SHOW_R, show);
        L.onHead = Enemy.BOSS_FIST_L;
        // Fists, knuckles out to the room, the chin on them (palms to him,
        // fingers up: the thumbs are then the outside of each hand)
        const q = this.root.quaternion;
        // Shown, the fist stands up — thumb to the ceiling, knuckles to the
        // room — so whatever is in it pokes up out of the top for Ravi
        R.thumb = thumbR
          .lerpVectors(Enemy._showThumb.set(1, 0.3, 0).normalize(), Enemy._showPalm.set(0.15, 1, -0.1).normalize(), show)
          .normalize()
          .applyQuaternion(q);
        R.palm = palmR
          .lerpVectors(Enemy._showThumb.set(0, 0, 1), Enemy._showPalm.set(-1, 0, 0.25).normalize(), show)
          .normalize()
          .applyQuaternion(q);
        L.thumb = thumbL.set(-1, 0.3, 0).normalize().applyQuaternion(q);
        L.palm = palmL.set(0, 0, 1).applyQuaternion(q);
        curlR = curlL = 1;
      } else {
        const p = this.pose;
        // Which way a placed hand is turned, if the pose says (body frame, into the world)
        const turn = p && (p.palmR || p.palmL) ? this.root.getWorldQuaternion(Enemy._hq) : null;
        if (p?.handR) {
          onRig(R, this.foreR);
          if (turn && p.palmR && p.thumbR) {
            R.palm = palmR.copy(p.palmR).normalize().applyQuaternion(turn);
            R.thumb = thumbR.copy(p.thumbR).normalize().applyQuaternion(turn);
          }
          curlR = p.curlR ?? p.curl ?? this.poseCurl ?? 0.45 + 0.2 * Math.sin(at * 11);
        }
        if (p?.handL) {
          onRig(L, this.foreL);
          if (turn && p.palmL && p.thumbL) {
            L.palm = palmL.copy(p.palmL).normalize().applyQuaternion(turn);
            L.thumb = thumbL.copy(p.thumbL).normalize().applyQuaternion(turn);
          }
          curlL = p.curlL ?? p.curl ?? this.poseCurl ?? 0.45 + 0.2 * Math.sin(at * 9 + 1);
        }
      }
    }
    const k = Math.min(1, dt * 12);
    this.curlR += (curlR - this.curlR) * k;
    this.curlL += (curlL - this.curlL) * k;
    R.curl = this.curlR;
    L.curl = this.curlL;
    const natural = this.naturalArms && this.living && !this.beingExecuted;
    R.wrist = L.wrist = natural ? Enemy.WRIST : undefined;
    R.pole = L.pole = null;
    if (natural && this.pose) {
      const q = this.root.getWorldQuaternion(Enemy._hq);
      if (this.pose.handR && this.poleR.lengthSq() > 1e-6) R.pole = Enemy._poleR.copy(this.poleR).applyQuaternion(q);
      if (this.pose.handL && this.poleL.lengthSq() > 1e-6) L.pole = Enemy._poleL.copy(this.poleL).applyQuaternion(q);
    }
    if (this.living)
      for (const sd of ['R', 'L'] as const) {
        const a = this.armGoal[sd];
        if (!a) continue;
        const g = sd === 'R' ? R : L;
        g.w = 1;
        g.at.copy(a.at);
        g.thumb = a.thumb;
        g.palm = a.palm;
        g.pole = a.pole;
        g.wrist = undefined;
        g.onHead = null;
        g.curl = a.curl;
        if (sd === 'R') this.curlR = a.curl;
        else this.curlL = a.curl;
      }
    d.kneel = this.kneelBlend;
    d.plant = this.plantNow;
    d.plantL = this.animated ? this.animRig!.flatL : undefined;
    d.plantR = this.animated ? this.animRig!.flatR : undefined;
    this.hitman!.sync(d);

    // His face, which the block build painted on and the model has to move:
    // a scream the instant the knife goes in or the punch lands, easing to a
    // pained open mouth while it lasts; teeth set while he fights the grip or
    // hangs on to the knife arm; and slack once he is dead.
    let face = this.mood;
    let eyes = this.moodEyes;
    let smile = this.moodSmile;
    let frown = this.moodFrown;
    // Frightened, the jaw trembles
    if (this.mood > 0.5) face += 0.07 * Math.sin(at * 11) + 0.04 * Math.sin(at * 17.3);
    // Talking
    if (this.speaking) face = Math.max(face, 0.05 + 0.16 * Math.abs(Math.sin(at * 12.5)) * (0.6 + 0.4 * Math.sin(at * 3.1)));
    // Hit
    if (this.flinchT > 0) {
      this.flinchT -= dt;
      face = Math.max(face, 0.62 * this.flinchK * Math.min(1, this.flinchT / 0.25));
      eyes = Math.min(eyes, 0.45);
    }
    // Roaring: the jaw as wide as it goes, the eyes screwed down to slits
    if (this.roar > 0) {
      const r = Math.min(1, this.roar);
      face = Math.max(face, r);
      eyes = Math.min(eyes, 1 - 0.6 * r);
    }
    if (!this.living) {
      face = this.suffering?.mouth ?? 0.3;
      eyes = this.suffering?.eyes ?? 0.35;
      smile = 0;
      frown = this.suffering ? 1 : 0.25;
    } else if (this.beingExecuted) {
      if (this.stabCount + this.punchCount > 0) face = Math.max(0.5, Math.exp(-this.sinceHit * 1.6));
      else face = (this.caughtAt >= 0 ? 0.28 : 0.16) + 0.08 * Math.abs(Math.sin(at * 7));
    }
    // Opens in a snap, closes slowly
    this.faceOpen += (face - this.faceOpen) * Math.min(1, dt * (face > this.faceOpen ? 28 : 5));
    this.hitman!.setScream(this.faceOpen);
    this.hitman!.setEyes(eyes);
    const km = Math.min(1, dt * 6);
    this.smileNow += (smile - this.smileNow) * km;
    this.frownNow += (frown - this.frownNow) * km;
    this.hitman!.setMouth(this.smileNow, this.frownNow);
  }
  /** As far as a wrist folds, radians. */
  private static readonly WRIST = 0.95;
  private static _poleR = new THREE.Vector3();
  private static _poleL = new THREE.Vector3();
  private faceOpen = 0;
  /** Talking: the jaw works while it is set. */
  speaking = false;
  /**
   * 0..1: the boss lifts his right fist off his chin and holds what is in
   * it out in front of his face, for whoever is sat opposite to see.
   */
  bossShow = 0;
  private showAt = new THREE.Vector3();
  /**
   * How closed the hands are when a scene poses them: 1 fists (a fight),
   * 0.2 open (over the ears). Null is working at something — a knot.
   */
  poseCurl: number | null = null;
  /**
   * Each hand put exactly somewhere by a scene that works out the arm
   * itself: the point the fist closes round, which way its thumb and its palm
   * face, which way the elbow goes and how shut it is, all in the world. Wins
   * over the pose's own placed hands, and is as quick as the scene is.
   */
  readonly armGoal: Partial<Record<'L' | 'R', { at: THREE.Vector3; thumb: THREE.Vector3; palm: THREE.Vector3; pole: THREE.Vector3; curl: number }>> = {};
  /**
   * Die in the shape he is in, rather than from the standing layout: for a
   * man already lying on the floor, who would otherwise be stood back up
   * by the ragdoll on the frame he died.
   */
  ragdollFromPose = false;

  /**
   * Flat on his face under something, hips at `hips`, along `dir`, both arms
   * thrown out past his head; and left there (whatever's on him isn't letting
   * him up). Every limb put where it goes, whatever shape he was in.
   */
  layUnder(hips: THREE.Vector3, dir: THREE.Vector3): void {
    const up = dir.clone().setY(0).normalize();
    // His front (−Z) to the floor
    const back = new THREE.Vector3(0, 1, 0);
    const lie = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, back), up, back));
    const Z = new THREE.Vector3(0, 0, 1);
    const p = new THREE.Vector3();
    const r = new THREE.Quaternion();
    for (const [name, body] of this.ragdollByName) {
      const side = name.endsWith('L') ? -1 : 1;
      r.identity();
      if (name === 'torso') p.set(0, 1.27, 0);
      else if (name === 'pelvis') p.set(0, 0.96, 0);
      else if (name === 'head') {
        p.set(0.02, 1.59, 0.02);
        r.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.9);
      } else if (name.startsWith('leg') || name.startsWith('shin')) {
        r.setFromAxisAngle(Z, side * 0.14);
        const l = name.startsWith('leg') ? 0.205 : 0.615;
        p.set(side * (0.115 + l * 0.14), 0.82 - l, 0);
      } else {
        // An arm hangs down its −Y: turned right over from the shoulder, one straighter than the other
        const out = side < 0 ? 0.28 : 0.55;
        r.setFromAxisAngle(Z, side * (Math.PI - out));
        const d = new THREE.Vector3(0, -1, 0).applyQuaternion(r);
        const e = new THREE.Vector3(side * 0.27, 1.4, -0.03).addScaledVector(d, 0.29);
        if (name.startsWith('arm')) p.copy(e).addScaledVector(d, -0.145);
        else {
          r.premultiply(new THREE.Quaternion().setFromAxisAngle(Z, side * (side < 0 ? 0.2 : 0.75)));
          p.copy(e).addScaledVector(d.set(0, -1, 0).applyQuaternion(r), 0.145);
        }
      }
      p.y -= 0.96;
      p.applyQuaternion(lie).add(hips);
      r.premultiply(lie);
      body.position.set(p.x, Math.max(0.065, p.y), p.z);
      body.quaternion.set(r.x, r.y, r.z, r.w);
      body.previousPosition.copy(body.position);
      body.interpolatedPosition.copy(body.position);
      body.previousQuaternion.copy(body.quaternion);
      body.interpolatedQuaternion.copy(body.quaternion);
      body.aabbNeedsUpdate = true;
      body.velocity.setZero();
      body.angularVelocity.setZero();
      body.sleep();
    }
    // (and nothing landing on him stirs him)
    this.jolts = 99;
  }

  /** Something big coming down on him, dead: no part of him any higher than `y`, going down at `speed` if it was. */
  pressUnder(y: number, speed: number): void {
    for (const { body } of this.ragdoll) {
      const top = Math.max(0.09, y);
      if (body.position.y <= top) continue;
      body.position.y = body.previousPosition.y = body.interpolatedPosition.y = top;
      body.velocity.y = Math.min(body.velocity.y, -speed);
      body.velocity.x *= 0.8;
      body.velocity.z *= 0.8;
    }
  }
  /** With ragdollFromPose: elbows and knees bent further than the joints allow keep their bend as he goes down. */
  ragdollKeepBends = false;

  /** Shot and dying on his feet: the jaw open with it, eyes screwed up, brows knotted. 0..1, how bad. */
  setAgony(k: number): void {
    this.setMood(0.12 + 0.4 * k, 0.55 - 0.25 * k, 0, 0.95);
  }

  /** The gun out of his hands while he's still on his feet, clattering away along dir. */
  dropGun(world: CANNON.World, dir: THREE.Vector3): void {
    // (kept, so the gun is taken out with him if he's cleared away before he's dead)
    if (!this.world) this.world = world;
    this.dropRifle(world, dir);
  }

  /** A bullet hole in him while he's still standing (the model only): it rides the bone under it, and goes down with him. */
  woundAlive(hitPoint: THREE.Vector3, bulletDir: THREE.Vector3): void {
    if (this.hitman) this.addWound(hitPoint, bulletDir, null);
  }
  private flinchT = 0;
  private flinchK = 0;

  /** Hit, but not hard enough to drop him: a pained face for a moment. */
  /**
   * The boss's two placed hands go where the pose puts them, like anyone's,
   * instead of to his chin (his fists-under-the-chin pose is otherwise what
   * a boss with both hands placed is doing).
   */
  freeHands = false;

  /** Middle fingers up out of his fists (left, right): the finger, one hand or both. */
  setMiddleFingers(left: boolean, right: boolean): void {
    if (!this.hitman) return;
    this.hitman.middleUp.L = left;
    this.hitman.middleUp.R = right;
  }

  /** Model only: one finger of a hand held out of the fist (pointing, a thumbs up), or null. */
  fingerOut(side: 'L' | 'R', which: 'Index' | 'Thumb' | null): void {
    if (this.hitman) this.hitman.fingerOut[side] = which;
  }

  /** Model only: where one of the model's bones is (his hand, if he's only the block build). */
  boneWorld(name: string, out = new THREE.Vector3()): THREE.Vector3 {
    return this.hitman ? this.hitman.boneWorld(name, out) : this.rightHandWorld(out);
  }

  flinch(strength = 1): void {
    this.flinchT = 0.4;
    this.flinchK = THREE.MathUtils.clamp(strength, 0, 1);
  }

  /** Staff (and the boss, whose whole face goes with it): teeth bared, brows down — fighting back, not running. */
  setFurious(): void {
    if (this.boss) this.hitman?.enrage();
    else if (!this.civilian) return;
    this.setMood(this.boss ? 0.38 : 0.3, 0.95, 0, 0.95);
  }

  /** Staff only: the mouth as far open as `open` (0..1), the eyes `eyes` open, brows down by `frown` (hard, by default) and a `smile`. */
  setRage(open: number, eyes = 0.55, frown = 1, smile = 0): void {
    if (!this.civilian) return;
    this.setMood(open, eyes, smile, frown);
  }

  /** Staff, model only: his brows down hard for good, whatever else his face does. */
  scowl(): void {
    if (this.civilian) this.hitman?.enrage(false);
  }

  /** Model only: his face can be hit (see mash), and with `jaw` his jaw broken (see breakJaw). */
  mashable(jaw = false, fists = !jaw): void {
    this.hitman?.mashable(jaw, fists);
  }

  /** Model only, after mashable(true): his chin driven up into his face from under it, 0..1. */
  crushJaw(k: number): void {
    this.hitman?.setCrush(k);
  }

  /** Model only, after mashable(true): what his mouth's like once his jaw's gone, hidden till it's shown. */
  brokenMouth(): BrokenMouth | null {
    return this.hitman ? new BrokenMouth(this.hitman) : null;
  }

  /** Limp, but not dead yet: how wide his mouth is and how far open his eyes, in place of a dead man's face. */
  suffering: { mouth: number; eyes: number } | null = null;

  /** Keep the ragdoll from being put to sleep a while longer: something's still moving it. */
  stir(): void {
    if (this.living || !this.ragdoll.length) return;
    this.settled = false;
    this.deadTimer = Math.min(this.deadTimer, 1);
    for (const { body } of this.ragdoll) if (body.sleepState !== CANNON.Body.AWAKE) body.wakeUp();
  }

  /** Model only, after mashable(true): how broken his jaw is (0..1), and which way it's swinging. */
  breakJaw(k: number, swing = 0): void {
    this.hitman?.setJaw(k, swing);
  }

  /** Model only: his face driven to his right, to his left, flattened, and rippling. */
  mash(right: number, left: number, flat = 0, wave = 0): void {
    this.hitman?.setMash(right, left, flat, wave);
  }

  /** Model only: where he's looking, in his eyes alone: across (+ his right) and up, −1..1. */
  setGaze(x: number, y: number): void {
    this.hitman?.setGaze(x, y);
  }

  /** Model only: a point of his face in the world, from the model's rest frame (`jaw`: how much it goes with the jaw). */
  faceWorld(rest: THREE.Vector3, jaw = 0, out = new THREE.Vector3()): THREE.Vector3 {
    return this.hitman ? this.hitman.faceWorld(rest, jaw, out) : this.headWorld(out);
  }

  /** Model only (after mashable()): blood for his face, and sweat on it; `bleed` lets it come, 0..1. */
  addGore(kind: 'nose' | 'lip', seed = 0): void {
    this.hitman?.addGore(kind);
    this.hitman?.addSweat(seed);
  }
  bleed(k: number): void {
    this.hitman?.setGore(k);
  }

  /** Model only: his glasses off his face and loose in `into`, to be thrown. */
  dropGlasses(into: THREE.Object3D): THREE.Object3D | null {
    return this.hitman?.dropGlasses(into) ?? null;
  }

  /**
   * His ragdoll drawn between its physics' steps, not on them (every man, while a
   * scene has the world running slow: a step is then several frames).
   */
  static between = false;

  /** Staff only: mouth shut, eyes narrowed, set hard — getting ready for it. */
  setSerious(): void {
    if (!this.civilian) return;
    this.setMood(0, 0.78, 0, 0.62);
  }

  /** Staff off shift, each his own man (model only): cap on or off, his own shirt, glasses. */
  restyleCrew(o: { cap?: boolean; shirt?: number; glasses?: boolean }): void {
    this.hitman?.restyleCrew(o);
  }

  /** Model only (staff): a scientist's white lab coat over his clothes, his badge on it. */
  wearLabCoat(): void {
    this.hitman?.addLabCoat();
  }

  /** Model only: wear something on a bone, placed in the model's rest space. */
  wear(o: THREE.Object3D, bone = 'Head'): void {
    this.hitman?.wear(o, bone);
  }

  /** Model only: one of the model's hairstyles, or a shaved head. */
  setHair(style: string | null): void {
    this.hitman?.setHair(style);
  }

  /** Model only: clothes and hands all one flat colour (the face left alone). */
  mannequin(color: number, face = false): void {
    this.hitman?.mannequin(color, face);
  }

  /** Index and middle fingers up out of his fists (left, right): a peace sign. */
  setPeace(left: boolean, right: boolean): void {
    if (!this.hitman) return;
    this.hitman.peaceUp.L = left;
    this.hitman.peaceUp.R = right;
  }

  /** The coworkers' kit for the fight (model only): a carrier that fits him, and a helmet in place of his cap. */
  wearCrewKit(): void {
    if (this.armoured) return;
    if (!this.hitman) {
      this.wearArmour();
      return;
    }
    this.armoured = true;
    this.hitman.addCrewKit();
  }
  /** The boss's fists, just under his chin either side of it, in the model's rest frame. */
  private static BOSS_FIST_R = new THREE.Vector3(0.04, 1.438, -0.1);
  private static BOSS_FIST_L = new THREE.Vector3(-0.04, 1.438, -0.1);
  /** Where he holds it up to be seen: out in front of his face, a little to his right. */
  private static BOSS_SHOW_R = new THREE.Vector3(0.09, 1.5, -0.37);
  private static _showThumb = new THREE.Vector3();
  private static _showPalm = new THREE.Vector3();

  private animate(dt: number): void {
    if (this.flashTime > 0) this.flashTime -= dt;

    if (!this.living) {
      this.updateDead(dt);
      return;
    }

    // ---- Walk cycle
    this.animTime += dt; // always runs, for idle motion while standing still
    const at = this.animTime + this.animPhase; // offset, so a room of people
    // typing does not all hit the same key on the same frame
    // Ease the stride in and out so starting and stopping isn't a snap
    this.strideBlend += (this.walkSpeed - this.strideBlend) * Math.min(1, dt * 6);
    const stride = this.strideBlend;
    this.runBlend += (this.runTarget - this.runBlend) * Math.min(1, dt * 5);
    const run = this.runBlend * stride;
    this.plantNow = 0;
    if (this.walkSpeed > 0.05 || stride > 0.02) {
      const was = this.walkPhase;
      // A run is longer strides, not a frantic cadence: at the old 1.5× the feet
      // went round faster than the ground went by and it read as cartoon wheels
      this.walkPhase += (Math.cos(this.walkDir) < -0.05 ? -1 : 1) * dt * 7.5 * (0.5 + this.walkSpeed) * this.cadence * (1 + 0.16 * this.runBlend);
      // A foot comes down at the far end of its swing — the left when the
      // phase passes π/2 (its thigh furthest forward), the right at 3π/2 —
      // which is where the bob below has the body lowest, its weight landing.
      // Not for the last shuffle of a stride easing out to nothing
      if (this.onStep && stride > 0.25) {
        const k0 = Math.floor((was - Math.PI / 2) / Math.PI);
        const k1 = Math.floor((this.walkPhase - Math.PI / 2) / Math.PI);
        if (k1 !== k0) this.stepPending = ((k1 % 2) + 2) % 2 === 0 ? 'l' : 'r';
      }
    }
    const swing = Math.sin(this.walkPhase) * (0.55 + 0.22 * this.runBlend) * stride;
    if (this.legsPlanted) {
      // Square again after a planted pose (see legsPlanted)
      this.legsPlanted = false;
      this.legL.rotation.set(0, 0, 0);
      this.legR.rotation.set(0, 0, 0);
    }
    // Running, the thighs work further in front than behind (the knee drives
    // up and forward; the leg only trails a little), which also sits the hips
    // under the forward lean instead of the legs swinging round behind it
    const drive = 0.16 * run;
    // Stepping off any way but ahead: to and fro as much as he's going ahead or back (backwards, the
    // phase runs the other way), out and in as much as he's going sideways — the inward swing kept
    // short, or the feet would cross
    const walkC = Math.cos(this.walkDir);
    const fro = this.walkDir === 0 ? 1 : Math.abs(walkC);
    this.legL.rotation.x = swing * fro + drive;
    this.legR.rotation.x = -swing * fro + drive;
    if (this.walkDir !== 0 || this.sideStepped) {
      this.sideStepped = this.walkDir !== 0;
      const out = swing * Math.sin(this.walkDir) * (walkC < -0.05 ? -1 : 1) * 0.85;
      this.legL.rotation.z = out > 0 ? out * 0.35 : out;
      this.legR.rotation.z = -out < 0 ? -out * 0.35 : -out;
    }
    // Knees bend BACKWARD (negative x — +x swings a limb forward) and only
    // while that leg is behind the body, heel coming up towards the seat.
    // Bending them forward on the front swing broke the leg the wrong way.
    // Running, the heel kicks up behind and the knee stays folded through the
    // forward swing, foot under it — not a straight leg flung out in front.
    this.shinL.rotation.x = -Math.max(0, -swing) * (1.05 + 1.0 * run) - Math.max(0, swing) * 0.7 * run - 0.25 * run;
    this.shinR.rotation.x = -Math.max(0, swing) * (1.05 + 1.0 * run) - Math.max(0, -swing) * 0.7 * run - 0.25 * run;

    // Body rise and fall, twice per cycle. Highest when a leg is directly
    // underneath (legs passing, swing ≈ 0) and lowest when they are split
    // widest. Keying this to cos put it exactly out of phase — the body sank
    // at the top of each step, which is what made the walk bounce wrongly.
    const bob = -Math.abs(Math.sin(this.walkPhase)) * (0.042 + 0.035 * run) * stride;
    const sway = Math.sin(this.walkPhase) * 0.018 * stride; // weight shifting side to side
    const lean = (0.13 + 0.2 * run) * stride * (this.walkDir === 0 ? 1 : Math.cos(this.walkDir)); // leaning into the walk, and further into a run

    // ---- Sitting: hips drop to seat height, thighs forward, shins back down
    this.sitBlend += (this.sitTarget - this.sitBlend) * Math.min(1, dt * 4.5);
    const sit = this.sitBlend;
    if (sit > 0.001) {
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 1.55, sit);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 1.55, sit);
      // Shins rotate back by the same amount, so the lower leg stays vertical
      this.shinL.rotation.x = THREE.MathUtils.lerp(this.shinL.rotation.x, -1.5, sit);
      this.shinR.rotation.x = THREE.MathUtils.lerp(this.shinR.rotation.x, -1.5, sit);
    }
    // ---- Slumped against a wall: hips on the carpet, legs straight out
    this.slumpBlend += (this.slumpTarget - this.slumpBlend) * Math.min(1, dt * 5);
    const slump = this.slumpBlend;
    if (slump > 0.001) {
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 1.5, slump);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 1.46, slump);
      this.legL.rotation.z = THREE.MathUtils.lerp(this.legL.rotation.z, -0.1, slump);
      this.legR.rotation.z = THREE.MathUtils.lerp(this.legR.rotation.z, 0.13, slump);
      this.shinL.rotation.x = THREE.MathUtils.lerp(this.shinL.rotation.x, -0.12, slump);
      this.shinR.rotation.x = THREE.MathUtils.lerp(this.shinR.rotation.x, -0.2, slump);
    }

    // ---- Kneeling: thighs near vertical, shins flat back along the floor behind the knees
    // (not folded up past flat: that kicks the feet up into the air, a jump, not a kneel)
    this.kneelBlend += (this.kneelTarget - this.kneelBlend) * Math.min(1, dt * 5);
    const kneel = this.kneelBlend;
    if (kneel > 0.001) {
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 0.15, kneel);
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 0.15, kneel);
      this.shinL.rotation.x = THREE.MathUtils.lerp(this.shinL.rotation.x, -1.68, kneel);
      this.shinR.rotation.x = THREE.MathUtils.lerp(this.shinR.rotation.x, -1.68, kneel);
    }
    // Hip height: seated on a chair, or down on the knees
    const drop = bob - 0.355 * sit - 0.38 * kneel - 0.66 * slump;

    // Hips ride with the pelvis, or the legs detach from it as it sways
    this.legL.position.set(-this.hipX + sway, 0.82 + drop, 0);
    this.legR.position.set(this.hipX + sway, 0.82 + drop, 0);
    this.pelvis.position.set(sway, 0.96 + drop, 0);
    this.pelvis.rotation.z = -sway * 1.6;
    // Shoulders and head hang off the root rather than the chest, so the
    // hip drop has to be carried up to them by hand.
    this.head.position.set(sway * 0.6, 1.585 + drop, 0);
    this.head.rotation.x = -lean * 0.25; // (the head isn't on the chest: it keeps looking ahead, a touch down)
    for (const [g, side] of [[this.armL, -1], [this.armR, 1]] as const) {
      g.position.set(side * this.shoulderX + sway * 0.7, 1.4 + drop, 0);
    }

    // Aim blend: arms swing while patrolling, raise the rifle when aiming
    this.aimBlend += (this.aimTarget - this.aimBlend) * Math.min(1, dt * 8);
    const armSwing = -swing * (0.7 + 0.25 * run);
    // (+x rotation swings a hanging arm FORWARD — the old negative sign put them behind the back)
    const raise = (1.25 + this.aimPitch) * this.aimBlend;
    if (this.twisted) {
      // Square again after a twist (see twisted): X and Z are set below
      this.twisted = false;
      this.armR.rotation.y = 0;
      this.armL.rotation.y = 0;
      this.torso.rotation.y = 0;
    }
    this.armR.rotation.x = raise + armSwing * (1 - this.aimBlend);
    this.armL.rotation.x = raise * 0.9 - armSwing * (1 - this.aimBlend);
    this.armL.rotation.z = 0.35 * this.aimBlend;
    // Elbows: bent to hold the rifle when aiming, loose swing while walking
    this.foreR.rotation.x = 0.45 * this.aimBlend + (Math.max(0, armSwing) * 0.6 + 1.1 * run) * (1 - this.aimBlend);
    this.foreL.rotation.x = 0.8 * this.aimBlend + (Math.max(0, -armSwing) * 0.6 + 1.1 * run) * (1 - this.aimBlend);
    // Bring the weapon in to the centreline as it comes up. Held out at the
    // right shoulder the handguard is 0.8m from the left shoulder — further
    // than the arm is long — so the support hand could never reach it.
    this.armR.rotation.z = -0.5 * this.aimBlend;
    // The General's arms can't hang straight down past a chest that size:
    // they stand off his sides, the way a strongman's do
    if (this.general) {
      this.armR.rotation.z += Enemy.GENERAL_FLARE;
      this.armL.rotation.z -= Enemy.GENERAL_FLARE;
    }
    // Rifle points forward whatever the arms are doing. Cancelling the arm
    // rotations one Euler axis at a time leaves a yaw behind, so undo the
    // whole parent rotation instead and set the pose we actually want.
    // (Skip all of it once the rifle is on the floor as its own body.)
    if (!this.rifleDropped && !this.slung) {
      Enemy._rifleEuler.set(-0.15 * (1 - this.aimBlend) + this.aimPitch * this.aimBlend, 0, 0); // muzzle dips when carried; tips with the aim
      // A shot kicks the muzzle up, and it comes straight back down (the
      // hands are solved onto the rifle, so they ride it)
      if (this.kick > 0) {
        Enemy._rifleEuler.x += 0.11 * this.kick * this.kick;
        this.kick = Math.max(0, this.kick - dt * 8);
      }
      Enemy._rifleQuat.copy(this.armR.quaternion).multiply(this.foreR.quaternion).invert();
      this.rifle.quaternion.copy(Enemy._rifleQuat).multiply(Enemy._rifleAim.setFromEuler(Enemy._rifleEuler));

      // Support hand: reach the left arm out to the handguard so it is actually
      // holding the weapon, instead of hanging in the air beside it.
      if (!this.civilian && !this.general && this.aimBlend > 0.01) {
        this.gripRifle(this.aimBlend);
      }
      // Or at rest: held low across the body, the arms solved onto it
      const restGoal = this.restCarry && this.aimTarget === 0 && (!this.civilian || this.armedStaff) && !this.general ? 1 : 0;
      this.restBlend += (restGoal - this.restBlend) * Math.min(1, dt * 6);
      if (this.armedStaff && this.aimBlend > 0.01 && this.aimBlend >= this.restBlend) {
        // The crew shoulder it properly: stock in the shoulder, fist on the grip
        // just in front of it, elbow out, the other hand forward on the
        // handguard — not held out at arm's length at the belt
        const aim = Enemy._aimDir.set(0, Math.sin(this.aimPitch), -Math.cos(this.aimPitch));
        Enemy._aimGrip.copy(Enemy.AIM_GRIP);
        Enemy._aimGrip.y += Math.sin(this.aimPitch) * 0.12;
        this.holdAtRest(this.aimBlend, Enemy._aimGrip, aim, Enemy.AIM_ELBOW_R, Enemy.AIM_ELBOW_L, -0.15);
      } else if (this.restBlend > 0.001) this.holdAtRest(this.restBlend);
      else this.rifle.position.copy(Enemy.RIFLE_HELD);
    } else if (this.gunBody) {
      // Dropped while still alive (takedown): the visual tracks the physics
      this.rifle.position.set(this.gunBody.position.x, this.gunBody.position.y, this.gunBody.position.z);
      this.rifle.quaternion.set(
        this.gunBody.quaternion.x,
        this.gunBody.quaternion.y,
        this.gunBody.quaternion.z,
        this.gunBody.quaternion.w
      );
    }

    // Held for execution: panic overrides everything
    if (this.beingExecuted) {
      this.poseExecution(dt);
      return; // the walk/idle chest pose below must not overwrite the struggle
    }

    // Seated and working: forearms out over the keyboard, hands ticking away
    // at slightly different rates so it reads as typing rather than a twitch.
    if (sit > 0.001 && this.handsUp < 0.5) {
      const tR = Math.sin(at * 9.2) * 0.07 + Math.sin(at * 14.3) * 0.03;
      const tL = Math.sin(at * 8.1 + 1.7) * 0.07 + Math.sin(at * 13.1 + 0.6) * 0.03;
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, 0.62, sit);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, 0.62, sit);
      this.armR.rotation.z = THREE.MathUtils.lerp(this.armR.rotation.z, -0.12, sit);
      this.armL.rotation.z = THREE.MathUtils.lerp(this.armL.rotation.z, 0.12, sit);
      this.foreR.rotation.x = THREE.MathUtils.lerp(this.foreR.rotation.x, 0.62 + tR, sit);
      this.foreL.rotation.x = THREE.MathUtils.lerp(this.foreL.rotation.x, 0.62 + tL, sit);
      // Leaning in at the screen, with a slow breathing sway
      this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, -0.14, sit);
      this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, 0.1, sit);
      this.head.rotation.y = THREE.MathUtils.lerp(this.head.rotation.y, Math.sin(at * 0.7) * 0.12, sit);
    }

    // Turret gunner: both hands forward and slightly apart on the grips,
    // shoulders squared, leaning into the recoil.
    if (this.turret) {
      const kick = Math.sin(this.animTime * 26) * 0.03 * (this.flashTime > 0 ? 1 : 0);
      this.armR.rotation.x = 1.42 + kick;
      this.armL.rotation.x = 1.42 + kick;
      this.armR.rotation.z = -0.2;
      this.armL.rotation.z = 0.2;
      this.foreR.rotation.x = -0.45;
      this.foreL.rotation.x = -0.45;
      this.torso.rotation.x = 0.22 + kick * 0.5;
      this.head.rotation.x = -0.12;
    }

    // Hands up — overrides the arm swing entirely as it blends in
    this.handsUp += (this.handsUpTarget - this.handsUp) * Math.min(1, dt * 6);
    if (this.handsUp > 0.001) {
      const h = this.handsUp;
      const tremble = Math.sin(at * 11) * 0.035 * h;
      // Z has to splay the arms OUTWARD from the shoulders. Rotating them
      // inward brought both hands together over the head, which read as a
      // dive rather than surrender.
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, 2.85 + tremble, h);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, 2.85 - tremble, h);
      this.armR.rotation.z = THREE.MathUtils.lerp(this.armR.rotation.z, 0.42, h);
      this.armL.rotation.z = THREE.MathUtils.lerp(this.armL.rotation.z, -0.42, h);
      // Elbows almost straight, so the hands clear the top of the head
      // Slightly bent, not locked straight back
      this.foreR.rotation.x = THREE.MathUtils.lerp(this.foreR.rotation.x, -0.18, h);
      this.foreL.rotation.x = THREE.MathUtils.lerp(this.foreL.rotation.x, -0.18, h);
    }

    // Hands clamped over the ears, elbows flared up and forward. Only the
    // arms and the chin are touched, so the run cycle carries on underneath.
    //
    // The angles are not eyeballed: getting a hand onto the ear needs all
    // three shoulder axes, because the arm's own X/Z alone can only swing it
    // in front of the face. These were solved against the actual rig so the
    // palm lands 0.125m out from the head centre and 0.03m below it — where
    // an ear is — with the elbow raised 0.26m above the shoulder and the
    // forearm running up 0.27m OUTBOARD of the head rather than across the
    // face. That last term is what matters: an earlier solve put the hand on
    // the ear but swept the forearm over the nose to get there, which read as
    // a salute — measurably correct, visibly wrong. The left arm is the
    // mirror: X the same, Y and Z negated.
    this.earsBlend += (this.earsTarget - this.earsBlend) * Math.min(1, dt * 6);
    if (this.earsBlend > 0.001) {
      const c = this.earsBlend;
      const flinch = Math.sin(at * 14) * 0.045 * c;
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -1.58, c);
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, -1.58, c);
      // Nothing else writes the shoulder's Y, so these scale straight off the
      // blend and unwind to zero on their own when the pose lets go.
      this.armR.rotation.y = -1.1 * c;
      this.armL.rotation.y = 1.1 * c;
      this.armR.rotation.z = THREE.MathUtils.lerp(this.armR.rotation.z, 1.56, c);
      this.armL.rotation.z = THREE.MathUtils.lerp(this.armL.rotation.z, -1.56, c);
      this.foreR.rotation.x = THREE.MathUtils.lerp(this.foreR.rotation.x, -2.35 + flinch, c);
      this.foreL.rotation.x = THREE.MathUtils.lerp(this.foreL.rotation.x, -2.35 - flinch, c);
      // Chin down into the shoulders, the way people do it
      this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, 0.26, c);
    }

    // Slumped: one hand pressed over the wound, the other flat on the floor
    // taking his weight, chest tipped back against the wall behind him.
    if (slump > 0.001) {
      const breathe = Math.sin(at * 2.6) * 0.03 * slump;
      // Right arm: upper arm hanging down at his side, elbow bent in toward
      // the ribs, forearm across the FRONT of the lower belly. Solved against
      // the rig — the previous angles swung the elbow 0.17m inboard and ran
      // the whole forearm through the torso to reach the wound.
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, 0.57 + breathe, slump);
      this.armR.rotation.y = 1.17 * slump;
      this.armR.rotation.z = THREE.MathUtils.lerp(this.armR.rotation.z, -0.44, slump);
      this.foreR.rotation.x = THREE.MathUtils.lerp(this.foreR.rotation.x, 0.93, slump);
      this.foreR.rotation.y = -1.77 * slump;
      // Left arm braced straight down and a little out, palm on the carpet
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, -0.22, slump);
      this.armL.rotation.z = THREE.MathUtils.lerp(this.armL.rotation.z, -0.5, slump);
      this.foreL.rotation.x = THREE.MathUtils.lerp(this.foreL.rotation.x, 0.12, slump);
      // Tipped back against the wall, head up, watching whoever just walked in
      this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, -0.2 + breathe, slump);
      this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, 0.12, slump);
      this.head.rotation.y = THREE.MathUtils.lerp(this.head.rotation.y, 0, slump);
    }

    // ---- Head tracking. Runs after every pose, because the poses each set
    // their own head rotation and this has to win. Clamped to a neck's range
    // so nobody ends up looking over their own shoulder.
    if (this.headLook) {
      const dx = this.headLook.x - this.root.position.x;
      const dz = this.headLook.z - this.root.position.z;
      // Body forward is (-sin yaw, 0, -cos yaw), so the same form gives the
      // heading to the target and the difference is the neck's share.
      let rel = Math.atan2(-dx, -dz) - this.yaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      const wantYaw = THREE.MathUtils.clamp(rel, -1.15, 1.15);
      const eyeY = this.root.position.y + 1.585 + drop;
      // A positive tilt about X lifts the face (it is on the head's −Z), so
      // this is the plain elevation. It used to be negated, which had people
      // looking up at the ceiling at anything below them and down at the
      // floor at anyone standing over them. Chin can go further down than up.
      const wantPitch = THREE.MathUtils.clamp(
        Math.atan2(this.headLook.y - eyeY, Math.hypot(dx, dz)),
        -0.85,
        0.6
      );
      this.headYaw += (wantYaw - this.headYaw) * Math.min(1, dt * 5);
      this.headPitch += (wantPitch - this.headPitch) * Math.min(1, dt * 5);
    } else {
      this.headYaw += (0 - this.headYaw) * Math.min(1, dt * 5);
      this.headPitch += (0 - this.headPitch) * Math.min(1, dt * 5);
    }
    // Assigned, not added. Nothing in the walk cycle writes head.rotation.y,
    // so adding the offset compounded it frame on frame: after a minute of
    // watching Ravi across the corridor the neck was screwed a full 58 round
    // and stayed there once the tracking let go. X does have a base from the
    // lean above, so that one is still an offset.
    this.head.rotation.y = this.headYaw;
    this.head.rotation.x += this.headPitch;

    // Chest: rides the bob, leans into the walk, breathes when still
    // (forward is negative: +X takes the top of the chest back)
    this.torso.position.set(sway * 0.85, 1.27 + drop + Math.sin(at * 2.2) * 0.008 * (1 - stride), 0);
    this.torso.rotation.x = -lean;
    this.torso.rotation.z = -sway * 2.2;

    // A cutscene's held pose goes on last, over everything above
    const p = this.pose;
    this.poleK = 1 - Math.exp(-dt * 16);
    if (!p?.handR) this.poleR.set(0, 0, 0);
    if (!p?.handL) this.poleL.set(0, 0, 0);
    if (p) {
      // Legs first: a squat or a wide stance moves the hips, and everything
      // above them goes with the hips
      const crouch = THREE.MathUtils.clamp(p.crouch ?? 0, 0, 1);
      const stance = THREE.MathUtils.clamp(p.stance ?? 0, 0, 1);
      // (1 is a knee raised; up to 1.5, a tuck: knee to the chest)
      const liftL = THREE.MathUtils.clamp(p.liftL ?? 0, 0, 1.5);
      const liftR = THREE.MathUtils.clamp(p.liftR ?? 0, 0, 1.5);
      if (crouch > 0 || stance > 0 || liftL > 0 || liftR > 0) this.plantLegs(crouch, stance, liftL, liftR);
      if (p.shift) {
        this.armL.position.add(p.shift);
        this.armR.position.add(p.shift);
        this.head.position.add(p.shift);
      }
      // The chest turned on the spine carries the shoulders and the head
      // round with it, and the arms the animation hung off them — before the
      // pose's own arms, which are solved from wherever the shoulders now are
      const twist = p.twist ?? 0;
      const yawQ = Enemy._twistQ.setFromAxisAngle(Enemy._up, twist);
      if (twist !== 0) {
        const c = Math.cos(twist);
        const s = Math.sin(twist);
        const cx = this.torso.position.x;
        const cz = this.torso.position.z;
        for (const o of [this.armL, this.armR, this.head]) {
          const x = o.position.x - cx;
          const z = o.position.z - cz;
          // About +Y: positive takes his front (−Z) round to his left (−X)
          o.position.x = cx + x * c + z * s;
          o.position.z = cz - x * s + z * c;
        }
        this.armL.quaternion.premultiply(yawQ);
        this.armR.quaternion.premultiply(yawQ);
        this.twisted = true;
      }
      if (p.armR) this.armR.quaternion.copy(p.armR);
      if (p.foreR !== undefined) this.foreR.rotation.set(p.foreR, 0, 0);
      if (p.armL) this.armL.quaternion.copy(p.armL);
      if (p.foreL !== undefined) this.foreL.rotation.set(p.foreL, 0, 0);
      if (p.handR) this.reachArm(this.armR, this.foreR, p.handR, 1, p.elbowR ?? p.elbow);
      if (p.handL) this.reachArm(this.armL, this.foreL, p.handL, -1, p.elbowL ?? p.elbow);
      if (p.head) this.head.rotation.copy(p.head);
      if (p.lean !== undefined) this.torso.rotation.x = p.lean;
      // And the chest itself, last, so the lean above leans him the way his
      // chest now faces
      if (twist !== 0) this.torso.quaternion.premultiply(yawQ);
    }

    // The block build paints its faces on: a roar is the scream's
    if (!this.hitman && Enemy.faceScream) {
      const mats = this.head.material;
      if (Array.isArray(mats)) {
        if (this.roar > 0.5 && !this.roarFace) {
          this.roarFace = mats[5];
          mats[5] = Enemy.faceScream;
        } else if (this.roar < 0.4 && this.roarFace) {
          if (mats[5] === Enemy.faceScream) mats[5] = this.roarFace;
          this.roarFace = null;
        }
      }
    }
  }

  /** How far the General's arms stand off his sides, radians. */
  private static GENERAL_FLARE = 0.12;
  private static _twistQ = new THREE.Quaternion();
  private static _legQ = new THREE.Quaternion();
  private static _legQ2 = new THREE.Quaternion();
  private static _legE = new THREE.Euler();

  /**
   * Stand with the feet planted, for pose.crouch and pose.stance: the hips
   * brought down (and, squatting, a little back), the legs solved so the
   * feet stay where they stood, and everything above the hips — pelvis,
   * chest, shoulders, head — brought down and back with them, as the sit
   * and the kneel bring theirs.
   *
   * Each leg is spread (about Z) and its toes turned out (about Y) first,
   * then folded in its own plane: thigh forward, shin back. That way the
   * knees go out over the toes in a wide squat the way they should, rather
   * than straight ahead with the feet splayed under them. The fold is the
   * two-bone solve for a 0.41 thigh and 0.41 shin reaching from the hip to
   * the foot.
   *
   * Planting takes over from the walk over the first 15% of either, so
   * easing in from a stride doesn't snap. A lifted foot (a stomp) rides on
   * top: that knee comes up and the shin folds under it.
   */
  private plantLegs(crouch: number, stance: number, liftL: number, liftR: number): void {
    const LEG = 0.41;
    const k = THREE.MathUtils.clamp(Math.max(crouch, stance) / 0.15, 0, 1);
    const spread = 0.2 * stance;
    const toes = 0.22 * stance;
    // The hips' height for the squat, then lowered by what spreading the
    // legs costs them; and how far the seat goes back
    const hipY = (0.82 - 0.42 * crouch) * Math.cos(spread);
    const lower = (0.82 - hipY) * k;
    const back = 0.06 * crouch * k;
    for (const o of [this.legL, this.legR, this.pelvis, this.torso, this.armL, this.armR, this.head]) {
      o.position.y -= lower;
      o.position.z += back;
    }
    this.plantNow = k;
    this.legsPlanted = true;
    // Wherever the hips are now (the walk's bob and anything else included)
    const hip = Math.max(0.2, this.legL.position.y);
    for (const [leg, shin, side, lift] of [
      [this.legL, this.shinL, -1, liftL],
      [this.legR, this.shinR, 1, liftR]
    ] as const) {
      if (k > 0) {
        const phi = side * spread; // about Z: + takes the right leg out to +X, − the left to −X
        const psi = -side * toes; // about Y: + turns the toes (−Z) to −X, out for the left
        // The foot, from the hip, in the leg's own plane before it is spread
        // and turned: straight down far enough to reach the floor, and
        // forward or back so that once turned it lands under where the hip
        // stood
        const down = hip / Math.cos(phi);
        const fwd = (-back + down * Math.sin(phi) * Math.sin(psi)) / Math.cos(psi);
        const m = Math.atan2(-fwd, down);
        const n = Math.acos(THREE.MathUtils.clamp(Math.hypot(fwd, down) / (2 * LEG), 0, 1));
        const q = Enemy._legQ
          .setFromAxisAngle(Enemy._up, psi)
          .multiply(Enemy._legQ2.setFromEuler(Enemy._legE.set(0, 0, phi)))
          .multiply(Enemy._legQ2.setFromEuler(Enemy._legE.set(m + n, 0, 0)));
        leg.quaternion.slerp(q, k);
        shin.rotation.x = THREE.MathUtils.lerp(shin.rotation.x, -2 * n, k);
      }
      if (lift > 0) {
        // Knee up, shin folded back under it: the foot off the floor
        leg.quaternion.multiply(Enemy._legQ2.setFromEuler(Enemy._legE.set(1.15 * lift, 0, 0)));
        shin.rotation.x -= 1.5 * lift;
      }
    }
  }

  /** Brought up to date since this was last put back to false (LaidOut: a body nobody's looking after hangs where it was). */
  seen = false;
  /** How fast what he's lying on is going: he's still if he's still on that. */
  readonly ground = new THREE.Vector3();

  private updateDead(dt: number): void {
    if (this.ragdoll.length === 0) return;
    this.seen = true;
    if (this.settled) {
      // Asleep; only sync if something woke them (a bullet, a body landing on them)
      if (!this.ragdoll.some((r) => r.body.sleepState !== CANNON.Body.SLEEPING)) return;
    }
    this.deadTimer += dt;
    this.hurlT -= dt;

    // Every limb's visual tracks its own physics body
    let speed = 0;
    // (dropping down a shaft, he falls as fast as a man does: held to the cap he'd float down it)
    const falling = (this.ragdollByName.get('torso')?.velocity.y ?? 0) < -6;
    for (const { body, container } of this.ragdoll) {
      // Cap limb speed: a huge impulse can tunnel a thin arm into a wall and jam it
      // (a hurled body gets its flight first)
      const cap = this.hurlT > 0 ? this.hurlCap : falling ? 17 : 9;
      const v = body.velocity.length();
      if (v > cap) body.velocity.scale(cap / v, body.velocity);
      const bp = Enemy.between ? body.interpolatedPosition : body.position;
      const bq = Enemy.between ? body.interpolatedQuaternion : body.quaternion;
      container.position.set(bp.x, bp.y, bp.z);
      container.quaternion.set(bq.x, bq.y, bq.z, bq.w);
      const g = this.ground;
      speed += Math.hypot(body.velocity.x - g.x, body.velocity.y - g.y, body.velocity.z - g.z) + body.angularVelocity.length() * 0.5;
    }
    if (this.gunBody) {
      const g = this.gunBody;
      this.rifle.position.set(g.position.x, g.position.y, g.position.z);
      this.rifle.quaternion.set(g.quaternion.x, g.quaternion.y, g.quaternion.z, g.quaternion.w);
    }
    if (this.hitman) this.poseHitman(dt);

    // Settle once the whole body has stopped moving (or after a hard cap)
    // (summed over a dozen limbs: 0.6 is a few centimetres a second each — still, to the eye. A
    // jittering heap left awake for the full eleven seconds kept every joint in the solver, and
    // a firefight's worth of them was most of a frame)
    // (never while he's still on his way down: that left him lying on the air, partway)
    if ((this.deadTimer > 2.5 && speed < 0.6) || (this.deadTimer > 8 && !falling) || this.deadTimer > 40) this.settle();
  }

  /**
   * Moved as he lies, asleep: a corpse on a lift's deck goes with the deck.
   * (Asleep, the physics won't carry him: he stays where he was.) `gun`: the
   * one he dropped as well, if that's on it with him.
   */
  carryCorpse(dy: number, dx = 0, dz = 0, gun = true): void {
    const d = new CANNON.Vec3(dx, dy, dz);
    const by = (body: CANNON.Body, o: THREE.Object3D): void => {
      for (const p of [body.position, body.previousPosition, body.interpolatedPosition]) p.vadd(d, p);
      body.aabbNeedsUpdate = true;
      o.position.x += dx;
      o.position.y += dy;
      o.position.z += dz;
    };
    for (const { body, container } of this.ragdoll) by(body, container);
    if (this.gunBody && gun) by(this.gunBody, this.rifle);
    if (this.hitman) this.poseHitman(0);
  }

  /**
   * Lying still on something that moves (LaidOut takes him along with it), or
   * not any more. The deck's a moving body to the physics, and one of those
   * wakes whatever's asleep on it, every step: carried by the one and pushed
   * by the other he hopped along above it. So it doesn't touch him till he's
   * stirred. `gun`: the one he dropped as well, if it's on it with him.
   */
  ride(on: boolean, gun = false): void {
    if (on === this.riding) return;
    this.riding = on;
    for (const { body } of this.ragdoll) {
      body.collisionFilterMask = on ? 0 : 1;
      if (on) body.sleep();
    }
    const g = this.gunBody;
    if (!g || (on && !gun)) return;
    g.collisionFilterMask = on ? 0 : -1;
    if (on) g.sleep();
    else g.wakeUp();
  }
  private riding = false;

  /** The gun he dropped, if he did. */
  get dropped(): CANNON.Body | null {
    return this.gunBody;
  }

  /** It can still be on its way down (a lift shaft's a long one) when he's lying still. */
  followGun(): void {
    const g = this.gunBody;
    if (!g || !this.settled || this.parked || g.sleepState === CANNON.Body.SLEEPING) return;
    if (g.position.y < -80) g.sleep();
    this.rifle.position.set(g.position.x, g.position.y, g.position.z);
    this.rifle.quaternion.set(g.quaternion.x, g.quaternion.y, g.quaternion.z, g.quaternion.w);
  }

  /** Whatever he was lying on has gone: up out of his sleep, to fall. */
  wakeCorpse(): void {
    if (!this.ragdoll.length) return;
    this.unpark();
    this.ride(false);
    for (const { body } of this.ragdoll) body.wakeUp();
    this.gunBody?.wakeUp();
    this.settled = false;
    this.deadTimer = 0;
  }

  /**
   * Throw the whole ragdoll at once, on top of whatever die() already did.
   *
   * die()'s impulse lands on ONE body and the ten joints then share it out
   * with the rest, so the assembly ends up at roughly a third of the speed
   * the struck part was given. That is why no bullet has ever thrown anybody
   * across a room however hard it hits. A boot is a different kind of event:
   * it puts the same momentum through every part of the man at once, which
   * both travels properly and leaves the solver nothing to fight, so the
   * joints stay together while he is in the air.
   */
  /**
   * Hit by a car's front: his legs taken away at the car's speed, his top
   * half left behind and thrown up, so he folds over the bonnet (call
   * straight after die(), with the car's velocity). `up` how hard he's
   * lifted (m/s).
   */
  runOver(v: THREE.Vector3, up: number, lift = 0, keep = [1.0, 0.78] as [number, number]): void {
    for (const [name, body] of this.ragdollByName) {
      // (picked up off his feet first, if the front that hits him is a tall one)
      body.position.y += lift;
      const low = name.startsWith('leg') || name.startsWith('shin') || name.startsWith('pelvis') || name.startsWith('hip');
      const k = low ? keep[0] : keep[1];
      body.wakeUp();
      body.velocity.set(v.x * k, low ? up * 0.7 : up, v.z * k);
    }
  }

  /** One part of his ragdoll (head, torso, …), if he has one: where it is. */
  ragdollPart(name: string): CANNON.Body | null {
    return this.ragdollByName.get(name) ?? null;
  }

  /** How he's lying (or stood) this moment, joint by joint; and coming out of that into the way he's posed now, `k` of the way. */
  snapshotPose(): PoseSnapshot | null {
    return this.hitman?.snapshot() ?? null;
  }
  blendPose(from: PoseSnapshot, k: number): void {
    this.hitman?.blendFrom(from, k);
  }

  /** Every ragdoll body, by name. */
  ragdollParts(): ReadonlyMap<string, CANNON.Body> {
    return this.ragdollByName;
  }

  /** A ragdoll a scene is holding up (hung out of a car's window): never settled, for as long as this is called. */
  keepLimp(dt: number): void {
    if (this.living) return;
    this.settled = false;
    this.deadTimer = Math.min(this.deadTimer, 1);
    // (dropped a little on his knees, alive: that eased out, or he'd ride that much low of his own ragdoll)
    this.kneelBlend *= Math.exp(-dt * 7);
  }

  /** Let the ragdoll go faster than a body thrown about a room ever does (up to `cap`), for `t` seconds. */
  unleash(t: number, cap: number): void {
    this.hurlT = t;
    this.hurlCap = cap;
  }

  /**
   * Throw the (freshly ragdolled) body: lifted `lift` off the floor, then flung at `target` at `speed`,
   * aimed high enough for gravity `g` to bring it in level, tumbling; `legsUp` kicks his legs up after
   * him so he goes flat, head first.
   */
  hurl(target: THREE.Vector3, speed: number, lift = 0, legsUp = 0, g = 19): void {
    const torso = this.ragdollByName.get('torso');
    if (!torso) return;
    this.hurlCap = speed + 1;
    const from = new THREE.Vector3(torso.position.x, torso.position.y + lift, torso.position.z);
    const fly = target.clone().sub(from);
    const t = fly.length() / speed;
    const v = fly.normalize().multiplyScalar(speed);
    v.y += 0.5 * g * t;
    this.hurlT = t + 0.1;
    for (const [name, body] of this.ragdollByName) {
      const low = name.startsWith('leg') || name.startsWith('shin') || name.startsWith('foot');
      body.position.y += lift;
      // (the legs go up as the top half goes down: he turns flat without rising)
      const up = name.startsWith('head') || name.startsWith('torso') || name.startsWith('arm') || name.startsWith('fore');
      body.velocity.set(v.x, v.y + (low ? legsUp : up ? -legsUp * 0.55 : 0), v.z);
      body.angularVelocity.set((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2);
      body.wakeUp();
    }
  }

  launch(v: THREE.Vector3, tumble = 0): void {
    // (`tumble`, rad/s: head over heels the way he's going, about his middle)
    const c = this.ragdollByName.get('torso')?.position;
    const h = Math.hypot(v.x, v.z) || 1;
    const wx = (tumble * v.z) / h;
    const wz = (-tumble * v.x) / h;
    for (const { body } of this.ragdoll) {
      body.wakeUp();
      body.velocity.x += v.x;
      body.velocity.y += v.y;
      body.velocity.z += v.z;
      if (!tumble || !c) continue;
      const rx = body.position.x - c.x;
      const ry = body.position.y - c.y;
      const rz = body.position.z - c.z;
      body.velocity.x -= wz * ry;
      body.velocity.y += wz * rx - wx * rz;
      body.velocity.z += wx * ry;
      body.angularVelocity.x += wx;
      body.angularVelocity.z += wz;
    }
  }

  /**
   * The strength goes out of his arms: each swings down from its shoulder at
   * `rate` rad/s, whatever it was holding up. (Gravity has them down soon
   * enough at full speed; in slow motion they'd hang in the air for seconds.)
   */
  slackArms(rate: number): void {
    const torso = this.ragdollByName.get('torso');
    if (!torso) return;
    for (const [side, arm, fore] of [[-1, 'armL', 'foreL'], [1, 'armR', 'foreR']] as const) {
      const upper = this.ragdollByName.get(arm);
      const lower = this.ragdollByName.get(fore);
      if (!upper || !lower) continue;
      // His shoulder, from the middle of his chest; the arm, from there to the hand
      const s = torso.pointToWorldFrame(new CANNON.Vec3(side * this.shoulderX, 0.15, 0));
      const along = lower.position.vsub(s);
      const axis = along.cross(new CANNON.Vec3(0, -1, 0));
      const n = axis.length();
      if (n < 0.03) continue;
      const w = axis.scale(rate / n);
      for (const b of [upper, lower]) {
        b.wakeUp();
        b.velocity.vadd(w.cross(b.position.vsub(s)), b.velocity);
        b.angularVelocity.vadd(w, b.angularVelocity);
      }
    }
    // And whatever was in his hands, out of them
    if (this.gunBody) this.gunBody.velocity.y = Math.min(this.gunBody.velocity.y, -1.1);
  }

  /** Corpse bottom in world space (for the blood pool decal). */
  corpseBase(): THREE.Vector3 {
    const torso = this.ragdollByName.get('torso');
    const p = torso
      ? new THREE.Vector3(torso.position.x, torso.position.y, torso.position.z)
      : this.root.position.clone();
    p.y -= 0.2;
    return p;
  }

  /**
   * The bullet-hole-and-blood patch stuck on a hit limb. Lit like the body it
   * sits on — unlit, it glowed in the dark floor with no torch on it.
   */
  static woundMaterial(which = 0): THREE.Material {
    return (Enemy.woundMats[which] ??= ((): THREE.Material => {
      const tex = new THREE.CanvasTexture(woundCanvas(which + 1));
      tex.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({
        roughness: 0.55,
        metalness: 0,
        map: tex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        side: THREE.DoubleSide
      });
    })());
  }

  private wounds = 0;
  private static readonly MAX_WOUNDS = 7;
  private static woundGeo = new THREE.PlaneGeometry(1, 1);
  /** Bullet hole + blood stuck to a limb at the hit point, riding with it. */
  private addWound(hitPoint: THREE.Vector3, bulletDir: THREE.Vector3, body: CANNON.Body | null): void {
    // On the model it's put into his own surface, in one side of him and out of the other
    if (this.hitman) {
      this.hitman.addHole(hitPoint, bulletDir);
      return;
    }
    const carrier = this.ragdoll.find((r) => r.body === body)?.container;
    // (a body emptied into by an SMG would otherwise grow a mesh, and a draw call, per round)
    if (!carrier || this.wounds >= Enemy.MAX_WOUNDS) return;
    this.wounds++;
    const wound = new THREE.Mesh(Enemy.woundGeo, Enemy.woundMaterial(Math.floor(Math.random() * 4)));
    wound.scale.set(0.14 + Math.random() * 0.08, 0.14 + Math.random() * 0.08, 1);
    const inward = bulletDir.clone().normalize();
    wound.position.copy(hitPoint).addScaledVector(inward, -0.012);
    wound.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), inward.clone().negate());
    wound.rotateZ(Math.random() * Math.PI * 2);
    carrier.updateWorldMatrix(true, false);
    carrier.attach(wound); // keeps its world pose, now rides with the limb
    wound.renderOrder = 3;
  }

  private parked: CANNON.Constraint[] | null = null;
  /** Out of the physics (see park). */
  get isParked(): boolean {
    return this.parked !== null;
  }

  /**
   * A body at rest that nobody can see: its limbs and its joints (and the
   * gun it dropped) taken out of the physics world, the model left lying as
   * it is. Asleep, they still cost every step: the broadphase sorts them and
   * every joint is worked out again, and a level that's left forty dead
   * behind it was spending more on them than on everything else. unpark()
   * puts it all back (asleep) when it can be seen again.
   */
  park(): void {
    if (this.parked || !this.world || !this.ragdoll.length || !this.settled) return;
    const mine = new Set<CANNON.Body>(this.ragdoll.map((r) => r.body));
    this.parked = this.world.constraints.filter((c) => mine.has(c.bodyA) || mine.has(c.bodyB));
    for (const c of this.parked) this.world.removeConstraint(c);
    for (const b of mine) this.world.removeBody(b);
    if (this.gunBody) this.world.removeBody(this.gunBody);
  }

  unpark(): void {
    if (!this.parked || !this.world) return;
    for (const { body } of this.ragdoll) {
      this.world.addBody(body);
      body.sleep();
    }
    for (const c of this.parked) this.world.addConstraint(c);
    if (this.gunBody) {
      this.world.addBody(this.gunBody);
      this.gunBody.sleep();
    }
    this.parked = null;
  }

  /**
   * Come to rest. The bodies STAY in the world (asleep, so they cost
   * nothing) — a corpse can still be shot and will jolt, bleed and shift.
   */
  settle(): void {
    this.settled = true;
    for (const { body } of this.ragdoll) body.sleep();
    if (this.gunBody && this.gunBody.velocity.length() < 0.4) this.gunBody.sleep();
  }

  /**
   * Gone for good — a level that keeps only so many bodies about takes the
   * oldest away: every limb and the dropped gun out of the physics world,
   * the model and the gun off the stage.
   */
  removeCorpse(): void {
    if (this.world) {
      const mine = new Set<CANNON.Body>(this.ragdoll.map((r) => r.body));
      for (const c of this.world.constraints.filter((k) => mine.has(k.bodyA) || mine.has(k.bodyB))) this.world.removeConstraint(c);
    }
    for (const { body, container } of this.ragdoll) {
      this.world?.removeBody(body);
      container.removeFromParent();
    }
    this.ragdoll = [];
    this.ragdollByName.clear();
    if (this.gunBody) {
      this.world?.removeBody(this.gunBody);
      this.gunBody = null;
    }
    this.rifle.removeFromParent();
    this.hitman?.model.removeFromParent();
    this.hitman?.dropHoles();
    this.root.removeFromParent();
  }

  /**
   * A bullet into an already-dead body: wake the nearest limb, shove it
   * along the bullet, and add another wound.
   */
  hitCorpse(hitPoint: THREE.Vector3, bulletDir: THREE.Vector3): void {
    if (this.ragdoll.length === 0) return;
    this.unpark();
    const hv = new CANNON.Vec3(hitPoint.x, hitPoint.y, hitPoint.z);
    let struck = this.ragdoll[0].body;
    let best = Infinity;
    for (const { body } of this.ragdoll) {
      const d = body.position.distanceTo(hv);
      if (d < best) {
        best = d;
        struck = body;
      }
    }
    for (const { body } of this.ragdoll) body.wakeUp();
    const mag = (95 + Math.random() * 55) * (struck.mass / 18);
    struck.applyImpulse(
      new CANNON.Vec3(bulletDir.x * mag, bulletDir.y * mag * 0.5 + 4, bulletDir.z * mag),
      new CANNON.Vec3(hitPoint.x - struck.position.x, hitPoint.y - struck.position.y, hitPoint.z - struck.position.z)
    );
    this.addWound(hitPoint, bulletDir, struck);
    // The whole corpse shifts with the round, not just the bit that was hit
    for (const { body } of this.ragdoll) {
      if (body === struck) continue;
      const near = Math.max(0.2, 1 - body.position.distanceTo(struck.position) / 1.2);
      body.velocity.x += bulletDir.x * 1.6 * near;
      body.velocity.y += 0.3 * near;
      body.velocity.z += bulletDir.z * 1.6 * near;
    }
    // Keep tracking the bodies until they come to rest again
    this.settled = false;
    this.deadTimer = 0;
  }
}
