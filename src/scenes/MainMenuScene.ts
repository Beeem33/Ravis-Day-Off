import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { GameScene } from '../core/GameEngine';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { MenuUI } from '../ui/MenuUI';
import { RaviVisual, RaviRig, HAND, type HandShape, type SeatPose } from '../entities/RaviVisual';
import { Enemy } from '../entities/Enemy';
import { BodyPile } from '../entities/BodyPile';
import { HitmanVisual } from '../entities/HitmanVisual';
import { withGlock } from '../entities/GunModels';
import { GRIP_R } from '../entities/WeaponViewmodel';
import { BACK, buildBathroom, floorTextures, type Bathroom } from '../environment/MenuBathroom';

const V3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * MainMenuScene — after. A black room, one light hanging high over the
 * middle of it, and him sat on a crate in the pool of it: the white suit,
 * his own face, tired, the pistol hanging
 * loose in his right hand between his knees. Round him on the wet,
 * cracked floor, in the blood, the ones who came for him. The beam is thick
 * with dust and smoke; the floor gives it all back. The camera's low, among
 * the bodies, and his head comes round to follow wherever you point.
 *
 * World frame: Y up, floor at 0, him at the origin facing +Z (the camera).
 * His model frame is the world's (his left is +X).
 */

/** The light: how high, and how wide its pool on the floor. */
const LIGHT_Y = 3.6;
/** It hangs a little in front of him, so his front's lit and his face catches it from above. */
const LIGHT_Z = 1.0;
const POOL_Z = 0.1;
const POOL_R = 1.6;
/** Phones and tablets: a lighter mirror under him. */
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** How fast the menu idles: breathing, drift, dust and smoke all run on t × this. */
const PACE = 0.65;
/** The crate he's sat on. */
const CRATE = { w: 0.58, h: 0.44, d: 0.44 };

/** Sat forward on the crate, knees wide, bare feet flat. */
const SEAT: Pick<SeatPose, 'hips' | 'lean' | 'legs'> & { twist: number[]; roll: number[] } = {
  // Slumped: sat back on the crate, his pelvis rolled under him, his back rounded over, his head
  // come up again out of his shoulders to look at you; a little off square, his weight to one side
  hips: V3(0, 0.53, -0.06),
  // (neck straight, head only a little up: bending them back against the hunch stretches his jaw down into his collar)
  lean: [2, 18, 18, 8, 0, -12],
  twist: [0, 2, 3, 2, 0, 0],
  roll: [2, 1, 2, 3, -2, -5],
  legs: {
    l: { ankle: V3(0.33, 0.088, 0.41), knee: V3(0.62, 0.25, 1), turn: -16 },
    r: { ankle: V3(-0.23, 0.088, 0.31), knee: V3(-0.6, 0.25, 1), turn: 10 }
  }
};

/** The right hand round the pistol's grip, the trigger finger laid along the frame. */
/**
 * Where his shooting hand's grip is measured from, in the gun's own frame
 * (muzzle −Z, slide +Y): the hand anchor WeaponViewmodel holds its Glock by.
 */
const GRIP_AT = V3(0, -0.055, 0.058);
const GRIP_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.22, 0, 0));
/** His wrist off the grip's anchor, in the gun's frame, when he holds it the way he does in the game (the hand's own size: not scaled with the gun). */
const GRIP_HAND = GRIP_R.wrist.clone().applyQuaternion(GRIP_Q);
/** The gun a touch smaller than the game's, and sat down into his fist (along its own −Y) rather than standing up out of it. */
const GUN_SCALE = 0.88;
const GUN_DOWN = 0.022;
const GRIP_WRIST = GRIP_HAND.clone().add(GRIP_AT.clone().multiplyScalar(GUN_SCALE)).add(V3(0, GUN_DOWN, 0));

/**
 * One of the dead. He falls on his own, out of the way (the way he faced,
 * the way he went down, where he was hit and how hard, flung and turned as
 * he went), and then he's laid where he belongs: his chest at `x, z`, his
 * head pointing `head` (radians round from +Z).
 */
interface Fallen {
  x: number;
  z: number;
  head: number;
  yaw: number;
  dir: number;
  part: string;
  push: number;
  seed: number;
  /** Turn on him as he goes (rad/s about the vertical), and how hard his arms and legs are thrown about. */
  spin: number;
  flail: number;
  /** His arms laid out on the floor beside him, where they'd otherwise end up hidden under him. */
  armsOut?: boolean;
  /** Laid exactly so, limb by limb (in place of where the fall left him). */
  pose?: DeadPose;
  /** His face put into something hard: blood all down it and down his shirt (see smashFace). */
  smashed?: boolean;
}

/**
 * A dead man laid out by hand: where his pelvis is on the floor, and for each
 * part of him which way it runs (`d`: from its joint out to its far end — for
 * the trunk, neck to waist; for the head, crown to neck) and which way its
 * front faces (`f`). The rest follows joint to joint, and the whole of him is
 * set down so the lowest of him is on the floor.
 */
interface DeadPose {
  at: [number, number];
  /** Parts laid further round than their joints let them go: left free of their limits while he settles, so they stay as laid. */
  loose?: string[];
  /**
   * How far his trunk, head and legs settle below the floor: their boxes are
   * bulkier than he is and would hold him up off it. His arms settle on the
   * floor itself, so a hand that's down on it stays on it.
   */
  drop?: number;
  /** His head let fall over this way once he's settled (further than his neck would hold it while he settles). */
  slump?: { d: THREE.Vector3; f: THREE.Vector3 };
  /** His arms let fall limp once he's settled, laid joint to joint out from where his shoulders ended up (free joints won't hold a laid arm while he settles). */
  limp?: Partial<Record<'armL' | 'foreL' | 'armR' | 'foreR', { d: THREE.Vector3; f: THREE.Vector3 }>>;
  parts: Record<'pelvis' | 'torso' | 'head' | 'armL' | 'foreL' | 'armR' | 'foreR' | 'legL' | 'shinL' | 'legR' | 'shinR', { d: THREE.Vector3; f: THREE.Vector3 }>;
}
/** The agents' ragdoll as it's built standing (Enemy.die): each part's centre and half-size, and the joints between them. */
const RAG = {
  c: {
    torso: V3(0, 1.27, 0), pelvis: V3(0, 0.96, 0), head: V3(0, 1.585, 0),
    armL: V3(-0.29, 1.255, 0), armR: V3(0.29, 1.255, 0), foreL: V3(-0.29, 0.965, 0), foreR: V3(0.29, 0.965, 0),
    legL: V3(-0.115, 0.615, 0), legR: V3(0.115, 0.615, 0), shinL: V3(-0.115, 0.205, 0), shinR: V3(0.115, 0.205, 0)
  } as Record<string, THREE.Vector3>,
  h: {
    torso: V3(0.23, 0.18, 0.13), pelvis: V3(0.22, 0.15, 0.12), head: V3(0.13, 0.13, 0.13),
    armL: V3(0.06, 0.145, 0.07), armR: V3(0.06, 0.145, 0.07), foreL: V3(0.055, 0.145, 0.065), foreR: V3(0.055, 0.145, 0.065),
    legL: V3(0.085, 0.205, 0.095), legR: V3(0.085, 0.205, 0.095), shinL: V3(0.08, 0.205, 0.09), shinR: V3(0.08, 0.205, 0.09)
  } as Record<string, THREE.Vector3>,
  // [parent, child, the joint]
  joints: [
    ['pelvis', 'torso', V3(0, 1.1, 0)], ['torso', 'head', V3(0, 1.47, 0)],
    ['torso', 'armL', V3(-0.29, 1.4, 0)], ['armL', 'foreL', V3(-0.29, 1.11, 0)],
    ['torso', 'armR', V3(0.29, 1.4, 0)], ['armR', 'foreR', V3(0.29, 1.11, 0)],
    ['pelvis', 'legL', V3(-0.115, 0.82, 0)], ['legL', 'shinL', V3(-0.115, 0.41, 0)],
    ['pelvis', 'legR', V3(0.115, 0.82, 0)], ['legR', 'shinR', V3(0.115, 0.41, 0)]
  ] as [string, string, THREE.Vector3][]
};
/** A part's turn for the way it's laid: running `d`, its front to `f`. */
function partTurn(s: { d: THREE.Vector3; f: THREE.Vector3 }): THREE.Quaternion {
  const y = s.d.clone().normalize().negate();
  // (the agents face −Z as they stand)
  const z = s.f.clone().addScaledVector(y, -s.f.dot(y)).normalize().negate();
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}
function layDead(e: Enemy, pose: DeadPose): void {
  const parts = e.ragdollParts();
  const q = new Map<string, THREE.Quaternion>();
  for (const [k, s] of Object.entries(pose.parts)) q.set(k, partTurn(s));
  // Joint to joint out from the pelvis
  const at = new Map<string, THREE.Vector3>([['pelvis', V3(0, 0, 0)]]);
  for (const [a, b, j] of RAG.joints) {
    const pivot = at.get(a)!.clone().add(j.clone().sub(RAG.c[a]).applyQuaternion(q.get(a)!));
    at.set(b, pivot.add(RAG.c[b].clone().sub(j).applyQuaternion(q.get(b)!)));
  }
  // Down onto the floor: the lowest corner of him on it
  let low = Infinity;
  for (const [k, c] of at) {
    const h = RAG.h[k];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) low = Math.min(low, c.y + V3(sx * h.x, sy * h.y, sz * h.z).applyQuaternion(q.get(k)!).y);
  }
  for (const [k, c] of at) {
    const b = parts.get(k);
    if (!b) continue;
    const qq = q.get(k)!;
    b.position.set(c.x + pose.at[0], c.y - low, c.z + pose.at[1]);
    b.quaternion.set(qq.x, qq.y, qq.z, qq.w);
    b.velocity.setZero();
    b.angularVelocity.setZero();
  }
}
/** Two of them: one shot, on his back; one put face first through the basin, slid down the wall under it. */
const FALLEN: Fallen[] = [
  // On his back off to the right, beside the toilet, his feet towards the wall and his head towards you in the blood:
  // one leg out straight, the other knee up and fallen out, an arm flung out towards Ravi, the other over his belly, his head turned
  {
    x: 1.05, z: 0.6, head: -0.15, yaw: Math.PI, dir: 0, part: 'head', push: 0.3, seed: 11, spin: 0.6, flail: 3.0,
    pose: {
      at: [0.9, 0.36],
      loose: ['armL', 'foreL'],
      parts: {
        pelvis: { d: V3(0.25, 0, -0.97), f: V3(0.14, 1, 0.05) },
        torso: { d: V3(0.25, 0, -0.97), f: V3(0.23, 0.97, 0.09) },
        head: { d: V3(0.25, 0.1, -0.97), f: V3(-0.74, 0.6, -0.18) },
        legR: { d: V3(0.72, 0.35, -0.6), f: V3(0.36, 0.8, 0.46) },
        shinR: { d: V3(0.39, -0.55, -0.74), f: V3(0.47, 0.8, 0.18) },
        legL: { d: V3(0.25, 0.02, -0.97), f: V3(-0.42, 0.89, -0.16) },
        shinL: { d: V3(0.31, -0.05, -0.95), f: V3(-0.42, 0.89, -0.16) },
        armL: { d: V3(-0.3, -0.1, 0.95), f: V3(0, 1, 0) },
        foreL: { d: V3(0.05, -0.05, 1), f: V3(0, 1, 0) },
        armR: { d: V3(0.97, -0.05, -0.2), f: V3(0, 1, 0) },
        foreR: { d: V3(0.4, -0.05, -0.92), f: V3(0, 1, 0) }
      }
    }
  },
  // Sat dead against the wall under the basin he was put through, slumped over to one side, his head gone over onto his shoulder:
  // one knee up, the other leg out, a hand in his lap and the other down on the floor
  {
    x: -0.8, z: 0.75, head: 0.6, yaw: 0, dir: 0, part: 'head', push: 0.25, seed: 13, spin: -1.2, flail: 2.6, smashed: true,
    pose: {
      at: [-0.85, -0.25],
      drop: 0.045,
      // (his chin dropped onto his chest, the head fallen over a little toward his right shoulder: no further, or his jaw goes into it)
      slump: { d: V3(0.34, -0.93, -0.1), f: V3(0.15, -0.12, 0.98) },
      limp: {
        // (his left: hung down by his side, the elbow come to rest by his hip, the forearm flopped out onto the floor, palm up)
        armL: { d: V3(0.2, -0.95, 0.2), f: V3(0, 0, 1) },
        foreL: { d: V3(0.45, -0.5, 0.74), f: V3(0, 1, 0) },
        // (his right: down by his side, the forearm lying along the top of his thigh, the hand in his lap)
        armR: { d: V3(-0.07, -0.78, 0.62), f: V3(0, 0, 1) },
        foreR: { d: V3(0.35, -0.32, 0.88), f: V3(0, 1, 0) }
      },
      parts: {
        pelvis: { d: V3(0, -0.7, 0.7), f: V3(0, 0.7, 0.7) },
        torso: { d: V3(-0.3, -0.75, 0.55), f: V3(0.15, 0.55, 0.8) },
        head: { d: V3(0.6, -0.6, -0.35), f: V3(-0.2, -0.25, 0.95) },
        legR: { d: V3(-0.25, 0.45, 0.86), f: V3(0, 1, 0) },
        shinR: { d: V3(-0.05, -0.5, 0.86), f: V3(0, 0.86, 0.5) },
        legL: { d: V3(0.28, 0, 0.96), f: V3(0.5, 0.85, 0) },
        shinL: { d: V3(0.2, -0.05, 0.98), f: V3(0.5, 0.85, 0) },
        armR: { d: V3(-0.3, -0.93, 0.1), f: V3(0, 0, 1) },
        foreR: { d: V3(-0.25, -0.75, 0.6), f: V3(0, 1, 0) },
        armL: { d: V3(0.15, -0.8, 0.55), f: V3(0, 0, 1) },
        foreL: { d: V3(-0.5, -0.35, 0.78), f: V3(0, 1, 0) }
      }
    }
  }
];

/**
 * A dead man's arms laid out on the floor beside him: each upper arm out from
 * its shoulder (round toward his head a little), the forearm on from the elbow
 * bent a touch further round, both flat on the floor. His trunk, head and legs
 * stay exactly where they fell.
 */
function layArmsOut(e: Enemy): void {
  const parts = e.ragdollParts();
  const torso = parts.get('torso');
  if (!torso) return;
  const tq = new THREE.Quaternion(torso.quaternion.x, torso.quaternion.y, torso.quaternion.z, torso.quaternion.w);
  const tp = V3(torso.position.x, torso.position.y, torso.position.z);
  const flat = (v: THREE.Vector3): THREE.Vector3 => v.setY(0).normalize();
  const toHead = flat(V3(0, 1, 0).applyQuaternion(tq));
  for (const [arm, fore, sx, out, bend] of [['armL', 'foreL', -1, 0.78, 0.5], ['armR', 'foreR', 1, 0.9, 0.25]] as const) {
    const a = parts.get(arm);
    const f = parts.get(fore);
    if (!a || !f) continue;
    const side = flat(V3(sx, 0, 0).applyQuaternion(tq));
    const shoulder = V3(sx * 0.29, 0.13, 0).applyQuaternion(tq).add(tp);
    const d1 = side.clone().multiplyScalar(out).addScaledVector(toHead, Math.sqrt(1 - out * out)).normalize();
    const d2 = side.clone().multiplyScalar(1 - bend).addScaledVector(toHead, bend).normalize();
    const elbow = shoulder.clone().addScaledVector(d1, 0.29).setY(0.06);
    const place = (b: typeof a, c: THREE.Vector3, d: THREE.Vector3, y: number): void => {
      // (the limb box's long axis is its −Y, shoulder to elbow; laid palm-down on the floor)
      const q = new THREE.Quaternion().setFromUnitVectors(V3(0, -1, 0), d);
      b.position.set(c.x, y, c.z);
      b.quaternion.set(q.x, q.y, q.z, q.w);
      b.velocity.setZero();
      b.angularVelocity.setZero();
    };
    place(a, shoulder.clone().addScaledVector(d1, 0.145), d1, 0.065);
    place(f, elbow.clone().addScaledVector(d2, 0.145), d2, 0.058);
  }
}

/** His left hand on his knee: loose like the rest, but the thumb lifted off the palm so it lies on the inside of the knee (curled in, it went down into it). */
const KNEE_HAND: HandShape = { ...HAND.relaxed, thumb: [-0.33, 0.22, 0.4] };

/** Dev builds: everything worth tuning live from the console. */
const TUNE = {
  cam: V3(0.1, 0.3, 3.6),
  look: V3(-0.3, 0.74, 0),
  fov: 34,
  // His right elbow out on his thigh, the forearm in across it to the hand hanging between his knees, his hand turned palm-back round the grip (as a forearm rests on a thigh), so the slide is up on his thumb side, the gun side on to you, its barrel angled down at his left foot
  // (the whole arm down: the elbow sat on the top of his right thigh, his shoulder let drop to it)
  armR: { wrist: V3(-0.05, 0.478, 0.36), elbow: V3(-1, 0.1, -0.4), elbowAt: V3(-0.218, 0.604, 0.212) },
  // His left hand on his knee: the palm flat on top of it, the fingers over the front
  armL: { wrist: V3(0.3, 0.572, 0.255), along: V3(0.05, -0.3, 0.95), palm: V3(0, -0.95, -0.3), elbow: V3(0.75, 0.2, -0.6) },
  seat: SEAT,
  // (the pool under the right-hand man's head; the streaks running off it across the floor, towards the camera on the left)
  puddle: { x: 1.0, z: 1.0, w: 2.1, turn: -2.5 },
  // (which way the barrel points: down at his left foot)
  gun: { aim: V3(0.68, -0.73, 0.09) },
  light: 16,
  focus: 4.4,
  aperture: 0.0032,
  maxblur: 0.011,
  bloom: 1.0
};
if (import.meta.env.DEV) (window as unknown as { __menu: unknown }).__menu = TUNE;

export class MainMenuScene implements GameScene {
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private ui: MenuUI | null = null;
  private unsubs: (() => void)[] = [];
  private musicRetry = 0;
  private mouse = { x: 0, y: 0 };
  /** Where his head's turned to: eased after the mouse, slowly. */
  private gaze = { x: 0, y: 0 };
  private camMouse = { x: 0, y: 0 };
  private mouseHandler = (e: MouseEvent): void => {
    this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
  };

  private rig: RaviRig | null = null;
  private pistol!: THREE.Group;
  private spot!: THREE.SpotLight;
  private faceLight!: THREE.SpotLight;
  private lapLight!: THREE.SpotLight;
  private mirror!: Reflector;
  private beamMats: THREE.ShaderMaterial[] = [];
  private motes!: THREE.Points;
  private haze: { s: THREE.Sprite; base: THREE.Vector3; ph: number; size: number }[] = [];
  private smoke: { s: THREE.Sprite; ph: number }[] = [];
  /** Everything see-through and glowing: kept out of the depth pass the depth of field works from. */
  private fx = new THREE.Group();
  private floorMat!: THREE.MeshStandardMaterial;
  /** The toilets round him: their neon and its lights, struck up and humming with the lamp. */
  private bathroom!: Bathroom;
  /** The dead and their blood: everything buildBodies put in the scene. */
  private bodyObjs: THREE.Object3D[] = [];
  /** Off the end of the gun: a drop now and then, falling, and the spot it's making on the floor. */
  private drip: { m: THREE.Mesh; y: number; v: number; at: number; falling: boolean; spot: THREE.Mesh; size: number } | null = null;

  private composer: EffectComposer | null = null;
  private bokeh!: BokehPass;
  private bloom!: UnrealBloomPass;
  private grade!: ShaderPass;
  private composedFor = new THREE.Vector2();
  private drawSize = new THREE.Vector2();
  private shadowsWere = false;

  /** The light coming on as the menu opens, and the odd stutter after. */
  private t = 0;
  private flickerAt = 9;
  private flickerT = -1;

  constructor(private ctx: GameContext) {
    this.camera = new THREE.PerspectiveCamera(TUNE.fov, window.innerWidth / window.innerHeight, 0.05, 60);
    this.camera.position.copy(TUNE.cam);
    this.camera.lookAt(TUNE.look);
    this.scene.add(this.fx);
    this.buildRoom();
    this.buildLight();
    this.buildAir();
    this.buildFigure();
    this.buildCasings();
    // The dead: once the agents' model is in (it loads behind the menu)
    if (import.meta.env.DEV) (window as unknown as { __menuBodies: unknown }).__menuBodies = (f?: Fallen[]) => this.buildBodies(f);
    HitmanVisual.load(`${import.meta.env.BASE_URL}models/hitman.glb`)
      .then(() => this.buildBodies())
      .catch(() => {});
  }

  // ------------------------------------------------------------------ room

  private buildRoom(): void {
    const s = this.scene;
    s.background = new THREE.Color(0x07030c);
    s.fog = new THREE.FogExp2(0x0a0414, 0.05);
    // The party's toilets: the stalls, the neon, the mess
    this.bathroom = buildBathroom(s, this.fx);
    // A breath of violet fill so the dark has shapes in it
    s.add(new THREE.HemisphereLight(0x3a2458, 0x0a0410, 0.18));
    const rim = new THREE.DirectionalLight(0xb070ff, 0.25);
    rim.position.set(0.5, 3, -6);
    s.add(rim);
    // And a breath from the front, so his chest's there under the light
    const fill = new THREE.DirectionalLight(0xd8b8e8, 0.5);
    fill.position.set(0.3, 2.2, 4);
    s.add(fill);
    // And a narrow, soft one on his face, so it's him under there and not a shadow
    const face = new THREE.SpotLight(0xf0dcf0, 2.3, 3, 0.26, 1, 2);
    face.position.set(0.25, 1.55, 1.4);
    face.target.position.set(-0.02, 1.14, 0.25);
    s.add(face, face.target);
    this.faceLight = face;
    // And one low off the floor in front, on his lap, so the gun hanging there shows against the crate
    const lap = new THREE.SpotLight(0xe8d4ec, 2.2, 3, 0.14, 1, 2);
    lap.position.set(0.35, 0.25, 1.7);
    lap.target.position.set(-0.06, 0.4, 0.42);
    s.add(lap, lap.target);
    this.lapLight = lap;

    // The floor: a black mirror under a skin of black tile, wet in pools
    const mirror = new Reflector(new THREE.PlaneGeometry(40, 40), {
      textureWidth: COARSE ? 512 : 1024,
      textureHeight: COARSE ? 512 : 1024,
      color: new THREE.Color(0x5a4a66),
      clipBias: 0.003
    });
    mirror.rotation.x = -Math.PI / 2;
    mirror.position.y = -0.001;
    s.add(mirror);
    this.mirror = mirror;
    const { map, rough } = floorTextures();
    this.floorMat = new THREE.MeshStandardMaterial({ map, roughnessMap: rough, roughness: 1, metalness: 0.1, transparent: true, depthWrite: true });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    s.add(floor);
    // Out past the tiles' edge, the same dark wet floor on into the black
    const far = new THREE.Mesh(
      new THREE.RingGeometry(6.9, 30, 48, 1),
      new THREE.MeshStandardMaterial({ color: 0x0c0810, roughness: 0.35, transparent: true, opacity: 0.85 })
    );
    far.rotation.x = -Math.PI / 2;
    far.position.y = 0.0005;
    s.add(far);
  }

  // ----------------------------------------------------------------- light

  private buildLight(): void {
    // (its pool on the floor runs out wider than the shaft you see in the air: the bodies round him lie in it)
    const spot = new THREE.SpotLight(0xffb8f0, TUNE.light, 0, Math.atan((POOL_R * 1.55) / LIGHT_Y), 0.85, 2);
    spot.position.set(0, LIGHT_Y, LIGHT_Z);
    spot.target.position.set(0, 0, POOL_Z);
    spot.castShadow = true;
    spot.shadow.mapSize.set(2048, 2048);
    spot.shadow.bias = -0.0003;
    spot.shadow.normalBias = 0.015;
    spot.shadow.camera.near = 0.5;
    spot.shadow.camera.far = 6;
    const beamDir = V3(0, -LIGHT_Y, POOL_Z - LIGHT_Z).normalize();
    const beamLen = Math.hypot(LIGHT_Y, POOL_Z - LIGHT_Z);
    this.scene.add(spot, spot.target);
    this.spot = spot;

    // The beam: two cones of lit air, the inner one brighter, dust churning in them
    for (const [r, k] of [
      [POOL_R * 1.05, 1],
      [POOL_R * 0.62, 0.8]
    ]) {
      const geo = new THREE.ConeGeometry(r, beamLen, 64, 1, true);
      geo.translate(0, -beamLen / 2, 0);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uT: { value: 0 }, uI: { value: 0 }, uK: { value: k * 0.85 } },
        vertexShader: /* glsl */ `
          varying vec3 vW;
          varying vec3 vN;
          varying float vH;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vW = w.xyz;
            vN = mat3(modelMatrix) * normal;
            vH = clamp(w.y / ${LIGHT_Y.toFixed(2)}, 0.0, 1.0);
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uT, uI, uK;
          varying vec3 vW;
          varying vec3 vN;
          varying float vH;
          ${NOISE}
          void main() {
            vec3 v = normalize(cameraPosition - vW);
            // Thick through the middle of it, nothing at its edges
            float face = pow(clamp(abs(dot(normalize(vN + vec3(1e-5)), v)), 0.0, 1.0), 1.6);
            float ang = atan(vW.x, vW.z);
            float dust = fbm(vec2(ang * 3.0 + uT * 0.05, vW.y * 1.4 - uT * 0.12)) * 0.6 + fbm(vec2(ang * 9.0 - uT * 0.08, vW.y * 4.0 + uT * 0.2)) * 0.4;
            float a = face * (0.25 + 0.75 * pow(vH, 1.2)) * smoothstep(0.02, 0.25, vH) * (0.35 + 1.0 * dust);
            a = clamp(a, 0.0, 2.0);
            if (a != a) a = 0.0;
            gl_FragColor = vec4(vec3(1.0, 0.55, 0.95) * a * 0.09 * uI * uK, 1.0);
          }`
      });
      const cone = new THREE.Mesh(geo, mat);
      cone.position.set(0, LIGHT_Y, LIGHT_Z);
      cone.quaternion.setFromUnitVectors(V3(0, -1, 0), beamDir);
      this.fx.add(cone);
      this.beamMats.push(mat);
    }
    // The lamp itself, up in the ceiling: a hot disc in a chrome can
    const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.09, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4.6, 5.8), toneMapped: false }));
    bulb.rotation.x = Math.PI / 2;
    bulb.position.set(0, 3.88, LIGHT_Z);
    this.fx.add(bulb);
    // (not in the wet floor, though: from down here its reflection's a hard white blot under his feet)
    const mirrorBefore = this.mirror.onBeforeRender.bind(this.mirror);
    this.mirror.onBeforeRender = (...a: Parameters<THREE.Object3D['onBeforeRender']>) => {
      bulb.visible = false;
      mirrorBefore(...a);
      bulb.visible = true;
    };
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xb8b8c8, side: THREE.DoubleSide, roughness: 0.2, metalness: 0.9 }));
    shade.position.set(0, 3.875, LIGHT_Z);
    this.scene.add(shade);
  }

  // -------------------------------------------------------------- the air

  private buildAir(): void {
    // Dust hanging in the beam: lit where it's in the light, gone outside it
    const N = 520;
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * POOL_R * 1.25;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = Math.random() * (LIGHT_Y - 0.5);
      pos[i * 3 + 2] = Math.sin(a) * r + POOL_Z;
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uI: { value: 0 }, uPx: { value: window.innerHeight } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uT, uPx;
        varying float vA;
        void main() {
          vec3 p = position;
          // Drifting: up and round, slowly, each its own way
          p.y = mod(p.y + uT * (0.02 + 0.05 * aSeed), ${(LIGHT_Y - 0.5).toFixed(2)});
          p.x += sin(uT * (0.2 + aSeed * 0.3) + aSeed * 40.0) * 0.18;
          p.z += cos(uT * (0.17 + aSeed * 0.25) + aSeed * 23.0) * 0.18;
          float rBeam = ${POOL_R.toFixed(2)} * (1.0 - p.y / ${LIGHT_Y.toFixed(2)});
          float r = length(p.xz - vec2(0.0, ${POOL_Z.toFixed(2)} + ${(LIGHT_Z - POOL_Z).toFixed(2)} * p.y / ${LIGHT_Y.toFixed(2)}));
          vA = smoothstep(rBeam, rBeam * 0.55, r) * (0.45 + 0.55 * sin(uT * (1.0 + aSeed * 3.0) + aSeed * 90.0) * 0.5 + 0.275);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = max(1.5, (0.006 + 0.011 * aSeed) * uPx / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uI;
        varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(0.2, 1.0, d)) * vA * uI;
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.98) * a * 0.8, 1.0);
        }`
    });
    this.motes = new THREE.Points(geo, mat);
    this.motes.frustumCulled = false;
    this.fx.add(this.motes);
    this.beamMats.push(mat);

    // Smoke low over the floor, pale where the light has it
    const puff = puffTexture();
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.3 + Math.random() * 2.4;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xc89ae8, transparent: true, depthWrite: false, opacity: 0 }));
      s.material.rotation = Math.random() * Math.PI * 2;
      const base = V3(Math.cos(a) * r, 0.06 + Math.random() * 0.3, Math.sin(a) * r * 0.8 - 0.1);
      const size = 0.9 + Math.random() * 1.4;
      this.fx.add(s);
      this.haze.push({ s, base, ph: Math.random() * 100, size });
    }
    // A thread of smoke still off the muzzle
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xd8dcd8, transparent: true, depthWrite: false, opacity: 0 }));
      this.fx.add(s);
      this.smoke.push({ s, ph: i / 7 });
    }
  }

  // ---------------------------------------------------------------- him

  private buildFigure(): void {
    RaviVisual.whenReady(() => {
      const rig = RaviVisual.rig('body');
      this.rig = rig;
      // Dressed for it: all in white, white tie (the shirt's cut away under it), his shoes; his own face and hair
      const white = new THREE.MeshStandardMaterial({ color: 0xe6e4dc, roughness: 0.78, metalness: 0 });
      // (theirs, on him: soaked in on his right, sprayed up across his chest)
      bloodyShirt(white);
      const whiteT = new THREE.MeshStandardMaterial({ color: 0xdcd9d0, roughness: 0.82, metalness: 0 });
      const tie = new THREE.MeshStandardMaterial({ color: 0xd2cfc6, roughness: 0.5, metalness: 0 });
      rig.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const name = (m.material as THREE.Material).name;
        if (/G_Shirt/.test(name)) {
          // (its pocket's normals are folded wrong: white, under this light, that shows as a dark smudge — smooth them, on a copy of his)
          m.material = white;
          m.geometry = m.geometry.clone();
          m.geometry.computeVertexNormals();
        } else if (/G_Button/.test(name)) m.material = white;
        else if (/G_Trousers|G_Belt/.test(name)) m.material = whiteT;
        else if (/G_Tie/.test(name)) m.material = tie;
        else if (name === 'SkinGame') m.material = skinUnderShirt(m.material as THREE.Material);
        else m.material = (m.material as THREE.Material).clone();
        m.castShadow = true;
        m.receiveShadow = true;
      });
      this.scene.add(rig.root);
      // His Glock, the same model he carries in the game, in the game's gun frame (muzzle −Z, slide +Y)
      this.pistol = new THREE.Group();
      this.pistol.scale.setScalar(GUN_SCALE);
      const model = new THREE.Group();
      model.rotation.y = Math.PI / 2;
      this.pistol.add(model);
      withGlock((glb) => {
        glb.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          m.castShadow = true;
          m.receiveShadow = true;
          // (with nothing round it to reflect, full metal renders black against the black crate)
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat.isMeshStandardMaterial && mat.metalness > 0.5) {
            m.material = mat.clone();
            (m.material as THREE.MeshStandardMaterial).metalness = 0.45;
          }
        });
        model.add(glb);
      });
      this.scene.add(this.pistol);
      this.pose(0);
    });
  }

  /** Put `obj` (built where it goes on him at rest, in his model frame) on bone `name`, to go where it goes. */
  private onBone(rig: RaviRig, name: string, obj: THREE.Object3D): void {
    const r = RaviVisual.restBone(name);
    const rest = new THREE.Matrix4().compose(r.modelP, r.modelQ, V3(1, 1, 1));
    obj.updateMatrix();
    obj.matrix.premultiply(rest.invert());
    obj.matrix.decompose(obj.position, obj.quaternion, obj.scale);
    rig.bones.get(name)!.add(obj);
  }

  /** His pose this frame: breathing; the head round after the mouse; the gun hanging. */
  private pose(time: number): void {
    const rig = this.rig;
    if (!rig) return;
    const breath = Math.sin(time * 0.85);
    const lean = [...SEAT.lean];
    // (slow and deep: his shoulders go up and down with it)
    lean[2] += breath * 1.8;
    lean[3] += breath * 1.2;
    lean[4] -= breath * 0.8;
    // His head comes round, slowly, to where you are pointing
    const gx = this.gaze.x;
    const gy = this.gaze.y;
    lean[4] += gy * 3;
    lean[5] += gy * 6 + Math.sin(time * 0.23) * 1.2;
    const twist = SEAT.twist.map((v, i) => v + [0, 0, gx * 2, gx * 4, gx * 11, gx * 16 + Math.sin(time * 0.17) * 1.5][i]);
    const roll = SEAT.roll.map((v, i) => v + [0, 0, 0, 0, -gx * 2, -gx * 3 + Math.sin(time * 0.29) * 1.2][i]);
    const sway = Math.sin(time * 0.6) * 0.012;
    const R = TUNE.armR;
    const L = TUNE.armL;
    const wristR = R.wrist.clone().add(V3(sway * 0.5, sway * 0.3, 0));
    // The gun first: barrel down at his left foot, slide up, its side to you
    const gz = TUNE.gun.aim.clone().normalize().negate();
    const sideX = V3(0, 0, 1).addScaledVector(gz, -gz.z).normalize();
    const gq = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(sideX, new THREE.Vector3().crossVectors(gz, sideX), gz));
    // Then his hand on it, exactly as he holds it in the game
    const hq = gq.clone().multiply(GRIP_Q);
    const along = GRIP_R.along.clone().applyQuaternion(hq);
    const palm = GRIP_R.palm.clone().applyQuaternion(hq);
    rig.seat({
      hips: SEAT.hips,
      lean,
      twist,
      roll,
      legs: SEAT.legs,
      arms: {
        // (the forearms take most of each hand's turn, so the wrists and elbows don't wring)
        l: { wrist: L.wrist.clone().add(V3(0, breath * 0.004, 0)), along: L.along.clone().normalize(), palm: L.palm.clone().normalize(), elbow: L.elbow.clone().normalize(), shape: KNEE_HAND, twist: 0.9 }
      }
    });
    // The gun arm: the elbow down on his thigh. With his shoulder where it sits the upper arm can't reach it,
    // so the shoulder's let drop to meet it (the collarbone moves, the rest of him stays as he is)
    {
      const S = rig.at('upperarm_r');
      const toward = R.elbowAt.clone().add(V3(0, sway * 0.2, 0)).sub(wristR).normalize();
      // Where the elbow lands, and the shoulder an upper arm's length back up from it toward where it was
      const E = wristR.clone().addScaledVector(toward, RaviRig.len('lowerarm_r', 'hand_r'));
      const S2 = E.clone().addScaledVector(S.clone().sub(E).normalize(), RaviRig.len('upperarm_r', 'lowerarm_r'));
      // (the collarbone moved by just that much, from where it is now: not from where it is standing up)
      rig.move('clavicle_r', S2.clone().sub(S));
      rig.apply();
      rig.reach('r', wristR, along, palm, toward, S2, 0.9, false).hand('r', GRIP_R.shape);
      rig.apply();
    }
    // The pistol hung off his hand from where his wrist really got to
    rig.root.updateMatrixWorld(true);
    const wristAt = rig.bones.get('hand_r')!.getWorldPosition(new THREE.Vector3());
    this.pistol.quaternion.copy(gq);
    this.pistol.position.copy(wristAt).sub(GRIP_WRIST.clone().applyQuaternion(gq));
  }

  // ---------------------------------------------------------- the debris

  /**
   * The brass: spent cases lying where they were thrown, out to his right and
   * in among the dead, on their sides at all angles, catching the light.
   */
  private buildCasings(): void {
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a050, roughness: 0.32, metalness: 0.6, emissive: 0x2a1c06, emissiveIntensity: 0.4 });
    const mouth = new THREE.MeshStandardMaterial({ color: 0x3a2a10, roughness: 0.6, metalness: 0.4 });
    const caseGeo = new THREE.CylinderGeometry(0.0048, 0.0048, 0.019, 12);
    const rimGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.0016, 12);
    let r = 7741;
    const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
    let n = 0;
    for (let tries = 0; n < 11 && tries < 80; tries++) {
      // (thrown out to his right and forward, as an ejector throws them, and a few further out)
      const x = -0.15 - rnd() * 1.35 + (rnd() < 0.3 ? 1.6 : 0);
      const z = -0.5 + rnd() * 1.6;
      // Not under the crate, not under his feet
      if (Math.abs(x) < CRATE.w / 2 + 0.06 && z > -0.3 && z < 0.25) continue;
      if (Math.hypot(x - 0.3, z - 0.41) < 0.14 || Math.hypot(x + 0.23, z - 0.31) < 0.14) continue;
      const g = new THREE.Group();
      const c = new THREE.Mesh(caseGeo, brass);
      c.castShadow = true;
      g.add(c);
      const rim = new THREE.Mesh(rimGeo, brass);
      rim.position.y = -0.0098;
      g.add(rim);
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.0038, 10), mouth);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.0096;
      g.add(m);
      // On its side, turned any way, the odd one stood up on its base
      if (rnd() < 0.12) g.position.set(x, 0.0095, z);
      else {
        g.rotation.set(0, rnd() * Math.PI * 2, Math.PI / 2, 'YXZ');
        g.position.set(x, 0.0048, z);
      }
      this.scene.add(g);
      n++;
    }
  }

  /** The drop off the end of the gun, and the spot under it. */
  private buildDrip(): void {
    const red = new THREE.MeshStandardMaterial({ color: 0x4a0408, roughness: 0.08, metalness: 0.1 });
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.0042, 10, 8), red);
    m.scale.set(1, 1.35, 1);
    m.visible = false;
    this.scene.add(m);
    const spot = new THREE.Mesh(
      new THREE.CircleGeometry(1, 20),
      new THREE.MeshStandardMaterial({ color: 0x3a0306, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })
    );
    spot.rotation.x = -Math.PI / 2;
    spot.renderOrder = 4;
    spot.scale.setScalar(0.012);
    this.scene.add(spot);
    this.drip = { m, y: 0, v: 0, at: 2.5, falling: false, spot, size: 0.012 };
  }

  // ------------------------------------------------------------ the dead

  /**
   * The ones who came for him, where they fell: each one let go limp in a
   * little physics world of the floor and the crate, and run on until they
   * lie still — then left as they lie, a pool of blood under each.
   */
  private buildBodies(fallen: Fallen[] = FALLEN): void {
    for (const o of this.bodyObjs) this.scene.remove(o);
    this.bodyObjs = [];
    const before = new Set(this.scene.children);
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
    world.solver = Object.assign(new CANNON.GSSolver(), { iterations: 12 });
    BodyPile.leaveOut(world);
    const ground = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    world.addBody(ground);
    world.addBody(new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(CRATE.w / 2, CRATE.h / 2, CRATE.d / 2)), position: new CANNON.Vec3(0, CRATE.h / 2, -0.05) }));
    const dead: Enemy[] = [];
    // (the same fall every load: their own randomness seeded while they go down)
    const random = Math.random;
    let rs = 1234567;
    Math.random = () => ((rs = (rs * 16807) % 2147483647) - 1) / 2147483646;
    fallen.forEach((f, i) => {
      // (each goes down off on his own, well clear of the crate and each other)
      const o = V3(20 + i * 6, 0, 20);
      // (agents: there's no level up for any of them to drop anything into)
      const e = new Enemy(o, f.yaw, f.seed, { name: 'AGENT' });
      this.scene.add(e.root);
      e.update(1 / 60);
      const d = V3(Math.sin(f.dir), 0, Math.cos(f.dir));
      e.die(o.clone().setY(1.25), d, world, f.part, f.push, { wound: true, keepWeapon: true });
      // Not straight over like a plank: turned as he goes, his arms and legs flung their own ways
      let r = f.seed * 9301 + 49297;
      const rnd = (): number => ((r = (r * 9301 + 49297) % 233280) / 233280) * 2 - 1;
      for (const [name, b] of e.ragdollParts()) {
        if (name === 'torso' || name === 'pelvis') b.angularVelocity.y += f.spin;
        const k = /arm|fore/.test(name) ? f.flail : /leg|shin/.test(name) ? f.flail * 0.7 : 0;
        b.velocity.x += rnd() * k;
        b.velocity.z += rnd() * k;
        b.velocity.y += Math.abs(rnd()) * k * 0.3;
      }
      dead.push(e);
    });
    for (let i = 0; i < 300; i++) world.step(1 / 60);
    Math.random = random;
    // Then laid where he belongs: turned about his chest so his head points the way it should, and moved there
    dead.forEach((e, i) => {
      const f = fallen[i];
      const parts = e.ragdollParts();
      const torso = parts.get('torso')!;
      const head = parts.get('head')!;
      const turn = f.head - Math.atan2(head.position.x - torso.position.x, head.position.z - torso.position.z);
      const q = new CANNON.Quaternion();
      q.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), turn);
      const pivot = torso.position.clone();
      for (const b of parts.values()) {
        const rel = b.position.vsub(pivot);
        const r = q.vmult(rel);
        b.position.set(f.x + r.x, b.position.y, f.z + r.z);
        b.quaternion.copy(q.mult(b.quaternion));
        b.velocity.setZero();
        b.angularVelocity.setZero();
      }
    });
    // (one of them fell with both arms under him, out of sight: they're laid out on the floor either side of him)
    dead.forEach((e, i) => {
      const f = fallen[i];
      if (f.pose) layDead(e, f.pose);
      else if (f.armsOut) layArmsOut(e);
    });
    // The laid ones let settle a moment under their own weight, so all of them that should be on the floor (or against the wall) is
    if (fallen.some((f) => f.pose)) {
      const wall = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), position: new CANNON.Vec3(0, 0, BACK), collisionFilterGroup: 32 });
      world.addBody(wall);
      // (a floor of their own under the floor for the bulky parts of any let down: they don't touch the real one; their arms do)
      dead.forEach((e, i) => {
        const drop = fallen[i].pose?.drop;
        if (!drop) return;
        const under = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), position: new CANNON.Vec3(0, -drop, 0), collisionFilterGroup: 16 });
        under.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
        world.addBody(under);
        for (const [k, p] of e.ragdollParts()) {
          if (/arm|fore/.test(k)) p.collisionFilterGroup = 64;
          else {
            p.collisionFilterGroup = 128;
            p.collisionFilterMask = ~1;
          }
        }
      });
      dead.forEach((e, i) => {
        for (const b of e.ragdollParts().values()) {
          if (fallen[i].pose) b.position.y += 0.02;
          b.linearDamping = 0.5;
          b.angularDamping = 0.6;
        }
      });
      const loose = new Set<CANNON.Body>();
      dead.forEach((e, i) => {
        for (const k of fallen[i].pose?.loose ?? []) {
          const b = e.ragdollParts().get(k);
          if (b) loose.add(b);
        }
      });
      for (const c of world.constraints) {
        if (c instanceof CANNON.ConeTwistConstraint && loose.has(c.bodyB)) {
          c.angle = Math.PI;
          c.twistAngle = Math.PI;
        }
      }
      for (let i = 0; i < 40; i++) world.step(1 / 60);
      dead.forEach((e, i) => {
        const slump = fallen[i].pose?.slump;
        const torso = e.ragdollPart('torso');
        const head = e.ragdollPart('head');
        if (slump && torso && head) {
          // (round his neck: the joint's at the top of his chest, the head's middle a little above it)
          const neck = torso.pointToWorldFrame(new CANNON.Vec3(RAG.joints[1][2].x - RAG.c.torso.x, RAG.joints[1][2].y - RAG.c.torso.y, 0));
          const hq = partTurn(slump);
          const c = RAG.c.head.clone().sub(RAG.joints[1][2]).applyQuaternion(hq);
          head.quaternion.set(hq.x, hq.y, hq.z, hq.w);
          head.position.set(neck.x + c.x, neck.y + c.y, neck.z + c.z);
        }
        const limp = fallen[i].pose?.limp;
        if (limp && torso) {
          for (const [arm, fore, sj, ej] of [['armL', 'foreL', 2, 3], ['armR', 'foreR', 4, 5]] as const) {
            const a = e.ragdollPart(arm);
            const fb = e.ragdollPart(fore);
            const la = limp[arm];
            const lf = limp[fore];
            if (!a || !fb || !la || !lf) continue;
            const sJ = RAG.joints[sj][2];
            const eJ = RAG.joints[ej][2];
            const s0 = torso.pointToWorldFrame(new CANNON.Vec3(sJ.x - RAG.c.torso.x, sJ.y - RAG.c.torso.y, sJ.z - RAG.c.torso.z));
            const shoulder = V3(s0.x, s0.y, s0.z);
            const qa = partTurn(la);
            const qf = partTurn(lf);
            const ac = shoulder.clone().add(RAG.c[arm].clone().sub(sJ).applyQuaternion(qa));
            const elbow = shoulder.clone().add(eJ.clone().sub(sJ).applyQuaternion(qa));
            const fc = elbow.clone().add(RAG.c[fore].clone().sub(eJ).applyQuaternion(qf));
            for (const [b, c, q] of [[a, ac, qa], [fb, fc, qf]] as const) {
              b.position.set(c.x, c.y, c.z);
              b.quaternion.set(q.x, q.y, q.z, q.w);
            }
          }
        }
      });
    }
    for (const e of dead) {
      e.update(1 / 60);
      // (they're still now: no more physics for them)
      for (const b of e.ragdollParts().values()) b.sleep();
    }
    dead.forEach((e, i) => {
      const model = e.model;
      if (fallen[i].smashed && model) smashFace(model);
    });
    // A pool under each, where the head and the chest lie
    const pool = bloodTexture();
    dead.forEach((e, i) => {
      const torso = e.ragdollPart('torso');
      const head = e.ragdollPart('head');
      if (!torso) return;
      const at = V3(torso.position.x, 0.0025 + i * 0.0001, torso.position.z);
      if (head) at.lerp(V3(head.position.x, at.y, head.position.z), 0.45);
      const r = 0.38 + i * 0.07;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(r * 2.2, r * 1.6),
        new THREE.MeshStandardMaterial({ color: 0x5a060c, roughness: 0.06, metalness: 0.1, alphaMap: pool, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
      );
      m.rotation.set(-Math.PI / 2, 0, i * 1.7);
      m.position.copy(at);
      m.receiveShadow = true;
      m.renderOrder = 2;
      this.scene.add(m);
    });
    // And the big one in front of him: a puddle, and the streaks where one of them was dragged and slid through it
    const P = TUNE.puddle;
    const puddle = new THREE.Mesh(
      new THREE.PlaneGeometry(P.w, P.w * 0.75),
      new THREE.MeshStandardMaterial({ map: puddleTexture(), roughness: 0.05, metalness: 0.1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })
    );
    puddle.rotation.set(-Math.PI / 2, 0, P.turn);
    puddle.position.set(P.x, 0.003, P.z);
    puddle.receiveShadow = true;
    puddle.renderOrder = 3;
    this.scene.add(puddle);
    for (const c of this.scene.children) {
      if (before.has(c)) continue;
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if (!m.material || !(m.material as THREE.Material & { alphaMap?: unknown }).alphaMap) m.castShadow = true;
        m.receiveShadow = true;
      });
      this.bodyObjs.push(c);
    }
  }

  // -------------------------------------------------------------- frame

  enter(): void {
    this.ui = new MenuUI(this.ctx.uiRoot, this.ctx.bus, this.ctx.audio);
    document.addEventListener('mousemove', this.mouseHandler);
    this.unsubs.push(
      this.ctx.bus.on(Events.Resize, () => {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
      })
    );
    this.ctx.audio.unlock();
    this.ctx.audio.startMenuMusic();
  }

  exit(): void {
    this.ui?.destroy();
    this.ui = null;
    document.removeEventListener('mousemove', this.mouseHandler);
    for (const u of this.unsubs) u();
    this.ctx.audio.stopMenuMusic();
    this.composer?.dispose();
    this.composer = null;
  }

  update(dt: number, time: number): void {
    this.musicRetry -= dt;
    if (this.musicRetry <= 0 && !this.ctx.audio.menuMusicPlaying) {
      this.musicRetry = 0.5;
      this.ctx.audio.startMenuMusic();
    }
    const d = Math.min(dt, 0.1);
    this.t += d;
    const t = this.t;
    /** The slow clock: breathing, drift, smoke, dust. */
    const tS = t * PACE;

    // ---- the light: dark, then striking — a stutter or two — then on; now and then it catches again
    let lamp = 1;
    if (t < 0.9) lamp = 0;
    else if (t < 2.1) {
      const k = t - 0.9;
      lamp = k < 0.08 ? 0.9 : k < 0.2 ? 0.05 : k < 0.27 ? 0.6 : k < 0.55 ? 0.1 : k < 0.62 ? 1 : k < 0.7 ? 0.3 : smooth(0.7, 1.2, k);
    }
    if (t > this.flickerAt && this.flickerT < 0) this.flickerT = 0;
    if (this.flickerT >= 0) {
      this.flickerT += d;
      const k = this.flickerT;
      lamp *= k < 0.05 ? 0.25 : k < 0.11 ? 0.95 : k < 0.15 ? 0.15 : k < 0.32 ? 0.7 + Math.random() * 0.3 : 1;
      if (k > 0.32) {
        this.flickerT = -1;
        this.flickerAt = t + 7 + Math.random() * 9;
      }
    }
    const hum = 1 + Math.sin(t * 50) * 0.008;
    this.spot.intensity = TUNE.light * lamp * hum;
    this.faceLight.intensity = 2.3 * lamp * hum;
    this.lapLight.intensity = 2.2 * lamp * hum;
    // The neon: struck up with it, humming; the sign catches now and then on its own
    const neon = 0.06 + 0.94 * lamp;
    const signOut = Math.sin(t * 0.7) > 0.985 && Math.sin(t * 31) > 0 ? 0.25 : 1;
    this.bathroom.neon.forEach((n, i) => n.m.color.copy(n.base).multiplyScalar(neon * (1 + Math.sin(t * 60 + i) * 0.015) * (i === this.bathroom.neon.length - 1 ? signOut : 1)));
    for (const b of this.bathroom.lights) b.l.intensity = b.base * neon * hum;
    this.bathroom.update(t);
    for (const m of this.beamMats) {
      m.uniforms.uT.value = tS;
      m.uniforms.uI.value = lamp;
    }
    (this.motes.material as THREE.ShaderMaterial).uniforms.uPx.value = this.drawSize.y || window.innerHeight;

    // ---- him: his head after the mouse, slowly
    this.gaze.x += (this.mouse.x - this.gaze.x) * Math.min(1, d * 0.7);
    this.gaze.y += (this.mouse.y - this.gaze.y) * Math.min(1, d * 0.7);
    // (the camera eases after the mouse too, rather than jumping with it)
    this.camMouse.x += (this.mouse.x - this.camMouse.x) * Math.min(1, d * 1.2);
    this.camMouse.y += (this.mouse.y - this.camMouse.y) * Math.min(1, d * 1.2);
    this.pose(tS);

    // ---- the smoke on the floor, pale in the light, all but gone outside it
    for (const h of this.haze) {
      const p = h.s.position.copy(h.base);
      p.x += Math.sin(tS * 0.07 + h.ph) * 0.4;
      p.z += Math.cos(tS * 0.05 + h.ph * 1.3) * 0.3;
      p.y += Math.sin(tS * 0.11 + h.ph) * 0.05;
      h.s.material.rotation += d * 0.03 * (h.ph % 2 > 1 ? 1 : -1);
      h.s.scale.setScalar(h.size * (1 + Math.sin(tS * 0.09 + h.ph) * 0.1));
      const lit = smooth(POOL_R * 1.5, POOL_R * 0.3, Math.hypot(p.x, p.z - POOL_Z));
      h.s.material.opacity = 0.028 * lit * lamp * smooth(0.5, 2.5, t);
    }
    // ---- the thread of smoke off the muzzle
    if (this.pistol) {
      const muzzle = this.pistol.localToWorld(V3(0, 0.025, -0.155));
      for (const s of this.smoke) {
        const u = (tS * 0.16 + s.ph) % 1;
        const curl = Math.sin(tS * 1.3 + s.ph * 9 + u * 7) * 0.04 * u;
        s.s.position.set(muzzle.x + curl + u * 0.05, muzzle.y + u * 0.75, muzzle.z + Math.cos(tS + s.ph * 5 + u * 6) * 0.03 * u);
        const sc = 0.05 + u * 0.3;
        s.s.scale.set(sc, sc * 1.6, 1);
        s.s.material.opacity = Math.sin(Math.PI * u) * 0.12 * lamp * smooth(0.22, 0.45, u);
        s.s.material.rotation = s.ph * 6 + u * 2;
      }
    }

    // ---- a drop off the end of the gun now and then: it swells, lets go, and the spot under it grows
    const D = this.drip;
    if (D && this.pistol) {
      const tip = this.pistol.localToWorld(V3(0, -0.006, -0.17));
      if (!D.falling) {
        D.at -= d;
        // Gathering on the end of the barrel
        const g = smooth(1.2, 0, D.at);
        D.m.visible = g > 0.05;
        D.m.position.set(tip.x, tip.y - 0.003 - g * 0.004, tip.z);
        D.m.scale.set(g, g * (1 + g * 0.6), g);
        if (D.at <= 0) {
          D.falling = true;
          D.y = D.m.position.y;
          D.v = 0;
        }
      } else {
        D.v += 9.8 * d;
        D.y -= D.v * d;
        D.m.position.y = D.y;
        D.m.scale.set(0.8, 1.6, 0.8);
        if (D.y <= 0.004) {
          // Down: the spot under the gun a little bigger each time, up to a point
          D.size = Math.min(0.055, D.size + 0.004);
          D.spot.position.set(tip.x, 0.0026, tip.z);
          D.spot.scale.setScalar(D.size);
          D.falling = false;
          D.at = 2.4 + Math.random() * 2.6;
          D.m.visible = false;
        }
      }
      D.spot.position.set(tip.x, 0.0026, tip.z);
    }

    // ---- the camera: in slowly from further off as it opens, then drifting, a touch of the mouse
    const cam = this.camera;
    const intro = 1 - smooth(0, 11, t);
    cam.position.set(
      TUNE.cam.x + Math.sin(tS * 0.07) * 0.07 + this.camMouse.x * 0.1,
      TUNE.cam.y + Math.sin(tS * 0.09 + 1) * 0.018 - this.camMouse.y * 0.04,
      TUNE.cam.z + intro * 0.9 + Math.sin(tS * 0.05) * 0.05
    );
    cam.lookAt(TUNE.look.x + this.camMouse.x * 0.05, TUNE.look.y - this.camMouse.y * 0.03, TUNE.look.z);
    cam.rotateZ(Math.sin(tS * 0.13) * 0.004);
    if (cam.fov !== TUNE.fov) {
      cam.fov = TUNE.fov;
      cam.updateProjectionMatrix();
    }
    if (this.grade) {
      this.grade.uniforms.uT.value = t;
      this.grade.uniforms.uFade.value = smooth(0.0, 1.2, t);
    }
    if (this.bokeh) {
      const u = this.bokeh.uniforms as Record<string, THREE.IUniform>;
      u.focus.value = cam.position.distanceTo(V3(0, 1, 0));
      u.aperture.value = TUNE.aperture;
      u.maxblur.value = TUNE.maxblur;
    }
    if (this.bloom) this.bloom.strength = TUNE.bloom;
  }

  render(renderer: THREE.WebGLRenderer): void {
    renderer.getSize(this.drawSize);
    const aspect = this.drawSize.y > 0 ? this.drawSize.x / this.drawSize.y : 0;
    if (aspect > 0 && !(Math.abs(this.camera.aspect - aspect) <= 1e-3)) {
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
    // Shadows: only this scene has any, and only while it's up
    if (!renderer.shadowMap.enabled) {
      this.shadowsWere = false;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    if (!this.composer) this.buildComposer(renderer);
    if (!this.composedFor.equals(this.drawSize)) {
      this.composedFor.copy(this.drawSize);
      this.composer!.setPixelRatio(renderer.getPixelRatio());
      this.composer!.setSize(this.drawSize.x, this.drawSize.y);
    }
    this.composer!.render();
    renderer.shadowMap.enabled = this.shadowsWere;
  }

  /** The look of it: bloom on the eyes and the lamp, the depth of field, then the grade, grain and vignette. */
  private buildComposer(renderer: THREE.WebGLRenderer): void {
    const c = new EffectComposer(renderer);
    c.addPass(new RenderPass(this.scene, this.camera));
    this.bokeh = new BokehPass(this.scene, this.camera, { focus: TUNE.focus, aperture: TUNE.aperture, maxblur: TUNE.maxblur });
    // (the depth it blurs by: without the beam, the smoke and the dust, which have none)
    const render = this.bokeh.render.bind(this.bokeh);
    this.bokeh.render = (r, w, rd, dt, mask) => {
      this.fx.visible = false;
      const bg = this.scene.background;
      render(r, w, rd, dt, mask);
      this.scene.background = bg;
      this.fx.visible = true;
    };
    c.addPass(this.bokeh);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), TUNE.bloom, 0.35, 1.2);
    c.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    c.addPass(this.grade);
    c.addPass(new OutputPass());
    this.composer = c;
  }
}

// ------------------------------------------------------------------ shaders

/**
 * His skin, less his chest: sat like this his body pokes out through the
 * front of the shirt in patches, so where it's his torso (as he stands at
 * rest, arms out: inside the shoulders, below the collar) it isn't drawn.
 * His neck, forearms and hands stay.
 */
function skinUnderShirt(base: THREE.Material): THREE.Material {
  const m = base.clone();
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <common>', '#include <common>\n' + NOISE + BLOOD)
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n  if (vRest.y < 1.43 && abs(vRest.x) < 0.22) discard;\n  vec2 bl = faceBlood(vRest);\n  diffuseColor.rgb = bloodColour(bl.x * 0.92, 0.0, diffuseColor.rgb, vRest.xy * 2.0) * mix(1.0, 0.72, smoothstep(0.2, 0.8, bl.x));'
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.28, smoothstep(0.3, 1.0, bl.x));');
  };
  m.customProgramCacheKey = () => 'menu-skin-under-shirt-bloodied';
  return m;
}

const NOISE = /* glsl */ `
  float h21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float a = 0.5;
    float s = 0.0;
    for (int i = 0; i < 4; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return s;
  }
`;

/**
 * Blood on him, worked out from where a point is on his body at rest (the
 * model's own frame, before it's posed: x his left, y up, z his front), so it
 * stays on the cloth and the skin however he sits or breathes. Drops land
 * round where they hit square on and drawn out into teardrops where they came
 * in at an angle; a soak goes dark in the middle and pinks the weave round
 * its edge; wet is glossy.
 */
const BLOOD = /* glsl */ `
  float bh(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float drop(vec2 p, vec2 c, float r, vec2 dir, float stretch) {
    vec2 d = p - c;
    float a = dot(d, dir);
    float b = dot(d, vec2(-dir.y, dir.x));
    // (the tail drawn out behind the head of it, the way it flew)
    float k = a < 0.0 ? stretch : 1.0;
    return 1.0 - smoothstep(r * 0.55, r, length(vec2(a / k, b)));
  }
  vec2 shirtBlood(vec3 p) {
    vec2 q = p.xy;
    float front = smoothstep(0.015, 0.05, p.z);
    float m = 0.0;
    // A soak on his right, low on the chest
    vec2 c = vec2(-0.105, 1.2);
    vec2 d = (q - c) * vec2(1.0, 0.8);
    float r = 0.06 + 0.035 * (fbm(q * 30.0 + 3.1) - 0.5) + 0.02 * (fbm(q * 9.0) - 0.5);
    float L = length(d);
    float soak = 1.0 - smoothstep(r - 0.018, r, L);
    float halo = (1.0 - smoothstep(r, r + 0.022, L)) * (1.0 - soak);
    m = max(m, soak);
    // Spray up and across his chest from it, strung out the way it flew
    vec2 dir = normalize(vec2(0.55, 0.83));
    vec2 side = vec2(-dir.y, dir.x);
    for (int i = 0; i < 26; i++) {
      float fi = float(i);
      float t = bh(fi + 1.3);
      vec2 cc = c + dir * (0.03 + t * 0.24) + side * (bh(fi + 7.7) - 0.5) * (0.05 + t * 0.14);
      float rr = mix(0.012, 0.0035, t) * (0.6 + 0.8 * bh(fi + 3.9));
      m = max(m, drop(q, cc, rr, dir, 2.2 + t * 2.0));
    }
    // A fine mist of it round the spray
    float mist = step(0.86, vnoise(q * 220.0)) * (1.0 - smoothstep(0.05, 0.2, length((q - c - dir * 0.08) * vec2(1.0, 0.7))));
    m = max(m, mist * 0.9);
    // Two runs down out of the soak, a bead at the foot of each
    for (int j = 0; j < 2; j++) {
      float fx = c.x - 0.025 + float(j) * 0.04 + 0.004 * sin(q.y * 60.0 + float(j));
      float top = c.y - 0.03;
      float len = 0.09 + 0.05 * float(j);
      float run = (1.0 - smoothstep(0.0015, 0.0045, abs(q.x - fx))) * step(top - len, q.y) * step(q.y, top);
      run = max(run, 1.0 - smoothstep(0.004, 0.007, length(q - vec2(fx, top - len))));
      m = max(m, run);
    }
    return vec2(m * front, halo * front);
  }
  vec2 faceBlood(vec3 p) {
    if (p.y < 1.55 || p.z < 0.02 || abs(p.x) > 0.1) return vec2(0.0);
    vec2 q = p.xy;
    float m = 0.0;
    // Spatter across his right cheek and up into the brow
    vec2 dir = normalize(vec2(0.45, 0.89));
    vec2 side = vec2(-dir.y, dir.x);
    vec2 c = vec2(-0.048, 1.572);
    for (int i = 0; i < 18; i++) {
      float fi = float(i);
      float t = bh(fi + 21.1);
      vec2 cc = c + dir * (t * 0.1) + side * (bh(fi + 5.3) - 0.5) * (0.02 + t * 0.05);
      float rr = mix(0.0045, 0.0018, t) * (0.6 + 0.8 * bh(fi + 9.1));
      m = max(m, drop(q, cc, rr, dir, 2.0 + t * 1.5));
    }
    // And a smear back across the cheekbone, where he's wiped at it
    vec2 sd = q - vec2(-0.05, 1.594);
    float band = 1.0 - smoothstep(0.003, 0.009, abs(sd.y + sd.x * 0.25));
    float span = smoothstep(-0.045, -0.02, sd.x) * (1.0 - smoothstep(0.02, 0.035, sd.x));
    m = max(m, band * span * (0.55 + 0.45 * vnoise(q * 400.0)) * 0.85);
    // (not in his eyes: the sockets kept clean)
    for (int e = 0; e < 2; e++) {
      vec2 eye = vec2(e == 0 ? -0.033 : 0.033, 1.622);
      m *= smoothstep(0.012, 0.02, length((q - eye) * vec2(0.8, 1.6)));
    }
    return vec2(m * smoothstep(0.02, 0.05, p.z), 0.0);
  }
  vec3 bloodColour(float m, float halo, vec3 base, vec2 q) {
    vec3 fresh = vec3(0.32, 0.012, 0.018);
    vec3 dry = vec3(0.17, 0.03, 0.025);
    vec3 col = mix(dry, fresh, smoothstep(0.4, 1.0, m) * (0.7 + 0.3 * vnoise(q * 90.0)));
    vec3 c = mix(base, col, smoothstep(0.0, 0.6, m));
    return mix(c, base * vec3(0.86, 0.6, 0.6), halo * 0.55);
  }
`;

/** His white shirt, with the blood worked into it (see BLOOD). */
function bloodyShirt(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\n' + NOISE + BLOOD)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  vec2 bl = shirtBlood(vRest);\n  diffuseColor.rgb = bloodColour(bl.x, bl.y, diffuseColor.rgb, vRest.xy);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.3, smoothstep(0.3, 1.0, bl.x));');
  };
  m.customProgramCacheKey = () => 'menu-shirt-blood';
}

/**
 * His face put into the basin, in the model's own rest frame (y up, his
 * front −Z, his right +X): the brow split open on his right at the hairline,
 * the blood welled out of it and run down over his eye and cheek in trickles
 * to the jaw; the nose broken, the lip and mouth and chin covered from it;
 * a smear across his other cheek where he went sideways off the edge; spatter
 * round all of it. Then off his chin, slumped as he is, onto his chest: the
 * collar soaked through, a soak down the front of the shirt and tie with runs
 * out of the bottom of it, drops fallen round it. x: how much (0..1), y: how
 * thick (a skin of it shows what's under it; a pool of it doesn't), z: the
 * pink round a soak's edge where the cloth has wicked it.
 *
 * How many times each loop goes round, and where every drop falls, are told to
 * it (uOne, uRolls) rather than written in. Windows' shader compiler works out
 * anything it can beforehand, and with it all written in that was every drop
 * of the hundred and more, one by one: two seconds for each of the ten things
 * he's made of, before the menu could be seen.
 */
const SMASH = /* glsl */ `
  uniform float uLens, uOnDark;
  uniform vec4 uRolls[56];
  uniform vec3 uRough[11];
  uniform vec4 uRun[16];
  uniform vec2 uRunOf[16];
  float roll(float n) {
    int k = int(n);
    return uRolls[k / 4][k % 4];
  }
  float trickle(vec2 q, float x0, float top, float len, float w, float sd) {
    float t = clamp((top - q.y) / len, 0.0, 1.0);
    float x = x0 + 0.003 * sin(q.y * 70.0 + sd * 7.0) + 0.009 * (vnoise(vec2(q.y * 38.0, sd * 13.0)) - 0.5);
    float ww = w * mix(1.0, 0.5, t) * (0.75 + 0.5 * vnoise(vec2(q.y * 90.0, sd * 5.0)));
    float body = (1.0 - smoothstep(ww * 0.55, ww, abs(q.x - x))) * smoothstep(top - len - 0.001, top - len + 0.001, q.y) * step(q.y, top);
    float bead = 1.0 - smoothstep(ww * 0.9, ww * 1.45, length((q - vec2(x, top - len)) * vec2(1.0, 0.8)));
    return max(body, bead);
  }
  vec3 smashBlood(vec3 p, float lens) {
    vec2 q = p.xy;
    float f = -p.z;
    float m = 0.0;
    float thick = 0.0;
    float halo = 0.0;
    // (all its roughness, and all the runs, each in one go: worked out where they're wanted, the
    // whole of the sum for each is in the shader a dozen times over)
    float F[11];
    for (int i = 0; i < 11 * uOne; i++) F[i] = fbm(q * uRough[i].xy + uRough[i].z);
    float runs = 0.0;
    float nose = 0.0;
    float hem = 0.0;
    for (int i = 0; i < 16 * uOne; i++) {
      float t = trickle(q, uRun[i].x, uRun[i].y, uRun[i].z, uRun[i].w, uRunOf[i].x) * (i < 8 ? 1.0 - lens : 1.0) * uRunOf[i].y;
      if (i < 12) runs = max(runs, t);
      if (i == 6 || i == 7) nose = max(nose, t);
      if (i >= 12) hem = max(hem, t);
    }
    // ---- the face, the neck
    float front = smoothstep(-0.015, 0.04, f);
    // (the edges of all of it wandered a little, so nothing's a clean shape)
    vec2 w = q + 0.007 * vec2(F[0] - 0.5, F[1] - 0.5);
    // The split: a ragged line across his right brow up into the hairline
    vec2 g = w - vec2(0.032, 1.688);
    float gash = (1.0 - smoothstep(0.0015, 0.0045, abs(g.y - 0.3 * g.x + 0.0025 * sin(g.x * 320.0)))) * (1.0 - smoothstep(0.02, 0.03, abs(g.x)));
    // What welled out of it and clotted round it, matted up into the hair over it
    float wr = 1.0 + 0.5 * (F[2] - 0.5);
    float well = 1.0 - smoothstep(wr * 0.8, wr, length((g - vec2(0.002, 0.008)) / vec2(0.036, 0.026)));
    m = max(m, well);
    thick = max(thick, max(gash, well * smoothstep(0.35, 0.7, F[3])));
    // A thin wash of it over that side of his face, smeared about, under the runs
    float side = smoothstep(-0.012, 0.012, w.x) * (1.0 - smoothstep(0.07, 0.095, w.x)) * smoothstep(1.47, 1.52, w.y) * (1.0 - smoothstep(1.69, 1.72, w.y));
    m = max(m, side * smoothstep(0.3, 0.75, F[4]) * mix(0.62, 0.4, lens));
    // Runs down out of it, each from its own place in the clot: over the brow, the eye, the cheek, to the jaw
    // (0-5). The broken nose: out of each nostril, over the lip, through the mouth, merging on the chin
    // (6, 7). And off his chin and down his throat into the collar (8-11).
    m = max(m, runs);
    thick = max(thick, nose * 0.85);
    float lip = 1.0 - smoothstep(0.8, 1.0, length((w - vec2(0.0, 1.548)) / vec2(0.034, 0.03)));
    float chin = 1.0 - smoothstep(0.7, 1.0, length((w - vec2(0.002, 1.488)) / vec2(0.036, 0.03)) + 0.3 * (F[5] - 0.5));
    m = max(m, max(lip, chin));
    thick = max(thick, max(lip, chin) * smoothstep(0.45, 0.75, F[6]));
    // Smeared back across his left cheek, where he went off the edge sideways
    vec2 sm = w - vec2(-0.045, 1.6);
    float smear = (1.0 - smoothstep(0.005, 0.016, abs(sm.y + sm.x * 0.35))) * (1.0 - smoothstep(0.018, 0.04, abs(sm.x)));
    m = max(m, smear * (0.35 + 0.5 * vnoise(q * vec2(420.0, 90.0))));
    // Spatter across all of it
    for (int i = 0; i < 26 * uOne; i++) {
      float fi = float(i);
      vec2 c = vec2(-0.07 + 0.14 * roll(fi + 40.0), 1.5 + 0.2 * roll(fi + 60.0));
      float r = mix(0.0015, 0.0045, roll(fi + 80.0) * roll(fi + 81.0));
      m = max(m, drop(q, c, r, normalize(vec2(roll(fi + 90.0) - 0.5, 1.0)), 1.6));
    }
    float face = step(1.44, p.y) * front;
    float neck = step(1.4, p.y) * (1.0 - step(1.44, p.y)) * smoothstep(0.0, 0.03, f);
    m *= max(face, neck);
    thick *= face;
    // ---- the shirt, the tie, the suit's front
    float chest = smoothstep(-0.005, 0.03, f) * (1.0 - step(1.5, p.y));
    // The collar soaked right through, all round the front of it
    vec2 cd = (q - vec2(0.005, 1.455)) / vec2(0.085, 0.05);
    float cr = 1.0 + 0.4 * (F[7] - 0.5);
    float collar = 1.0 - smoothstep(cr * 0.85, cr, length(cd));
    // Down the front from it, where it ran off his chin as he sat slumped
    vec2 sd2 = (q - vec2(0.012, 1.34)) / vec2(0.06, 0.12);
    float sr = 1.0 + 0.45 * (F[8] - 0.5) + 0.12 * (F[9] - 0.5);
    float soak = 1.0 - smoothstep(sr * 0.9, sr, length(sd2));
    float wet = max(collar, soak);
    halo = max(halo, (1.0 - smoothstep(sr, sr + 0.22, length(sd2))) * (1.0 - soak));
    halo = max(halo, (1.0 - smoothstep(cr, cr + 0.25, length(cd))) * (1.0 - collar));
    float cloth = wet;
    thick = max(thick, chest * smoothstep(0.55, 0.8, wet * F[10] * 1.6));
    // Runs out of the bottom of the soak (12-15)
    cloth = max(cloth, hem);
    // Drops come down off his chin round it
    for (int i = 0; i < 22 * uOne; i++) {
      float fi = float(i);
      vec2 c = vec2(-0.1 + 0.2 * roll(fi + 100.0), 1.15 + 0.33 * roll(fi + 120.0));
      float r = mix(0.002, 0.007, roll(fi + 140.0));
      cloth = max(cloth, 1.0 - smoothstep(r * 0.6, r, length(q - c) + 0.0015 * (vnoise(q * 900.0) - 0.5)));
    }
    m = max(m, cloth * chest);
    halo *= chest;
    return vec3(m, clamp(thick, 0.0, 1.0), halo);
  }
  vec3 smashColour(vec3 b, vec3 base, vec2 q, float onDark) {
    // A thin skin of it: a stain over what's under it. A pool of it: almost black-red. Browning where it's drying.
    vec3 thin = vec3(0.42, 0.025, 0.03);
    vec3 deep = vec3(0.13, 0.004, 0.008);
    vec3 dried = vec3(0.1, 0.028, 0.02);
    vec3 col = mix(thin, deep, b.y);
    col = mix(col, dried, 0.45 * smoothstep(0.35, 0.8, vnoise(q * 45.0 + 7.0)));
    vec3 stain = base * vec3(0.75, 0.1, 0.1);
    vec3 c = mix(stain, col, smoothstep(0.25, 0.85, b.x));
    c = mix(base, c, smoothstep(0.0, 0.3, b.x));
    // (on black cloth it only shows as wet and a little redder)
    c = mix(c, mix(base, base * vec3(1.6, 0.6, 0.6) + vec3(0.025, 0.0, 0.0), smoothstep(0.0, 0.3, b.x)), onDark);
    return mix(c, base * vec3(0.92, 0.55, 0.55), b.z * 0.6 * (1.0 - onDark));
  }
`;

/**
 * His right lens, the side that went into the basin: a hole knocked out of
 * it where it hit, jagged, and the rest of it crazed: cracks out from the
 * hole every way, and broken rings of them round it. (GLSL, in the colour
 * pass of the lens's material: sets `crack`.)
 */
const LENS_BROKEN = /* glsl */ `
  vec2 lc = vSmash.xy - vec2(0.046, 1.628);
  if (vSmash.x > 0.004) {
    float r = length(lc);
    float ang = atan(lc.y, lc.x);
    // The hole: ragged all round
    float hole = 0.0075 + 0.007 * vnoise(vec2(ang * 2.2 + 3.0, 0.5)) + 0.002 * vnoise(vec2(ang * 9.0, 4.0));
    if (r < hole) discard;
    // Cracks out from it, each wandering a little, running out at their own length
    for (int i = 0; i < 11 * uOne; i++) {
      float fi = float(i);
      float a = roll(fi + 200.0) * 6.2832 + 0.06 * (vnoise(vec2(r * 260.0, fi)) - 0.5) * 6.0;
      float da = abs(mod(ang - a + 3.1416, 6.2832) - 3.1416);
      float d = r * sin(min(da, 1.5));
      float len = 0.018 + 0.035 * roll(fi + 210.0);
      crack = max(crack, (1.0 - smoothstep(0.00025, 0.0007, d)) * step(da, 1.2) * (1.0 - smoothstep(len * 0.7, len, r)));
    }
    // And rings of them round it, broken up
    for (int k = 0; k < 2 * uOne; k++) {
      float R = k == 0 ? 0.013 : 0.021;
      float ring = 1.0 - smoothstep(0.0003, 0.0008, abs(r - R - 0.0025 * (vnoise(vec2(ang * 5.0, float(k) * 7.0)) - 0.5)));
      crack = max(crack, ring * step(0.45, vnoise(vec2(ang * 4.0 + float(k) * 11.0, 2.0))));
    }
    // (crazed glass round the hole: lighter, frosted)
    float craze = (1.0 - smoothstep(hole, hole + 0.004, r)) * 0.7;
    crack = max(crack, craze);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.6, 0.66), crack * 0.85);
  }
`;

/**
 * His face put through the basin: blood down his face and neck, the shirt
 * collar soaked through and down the front, on whichever of his face, hair,
 * glasses, shirt, tie and suit it reaches (see SMASH). His own copies of
 * those materials: the rest of them in the model share theirs.
 */
function smashFace(root: THREE.Object3D): void {
  // (bh's own numbers, as they come out in the precision a shader has)
  const rolls = Array.from({ length: 56 }, () => new THREE.Vector4());
  for (let i = 0; i < 224; i++) {
    const v = Math.fround(Math.fround(Math.sin(Math.fround(i * Math.fround(127.1)))) * Math.fround(43758.5453));
    rolls[i >> 2].setComponent(i & 3, v - Math.floor(v));
  }
  const roll = (n: number): number => rolls[n >> 2].getComponent(n & 3);
  // Each roughness: how fine, across and up, and how far along
  const rough = [[38, 38, 0], [38, 38, 5.2], [45, 45, 4], [80, 80, 0], [22, 11, 1.7], [60, 60, 9], [60, 60, 2], [40, 40, 1], [32, 32, 6], [110, 110, 0], [45, 45, 3]].map((a) => new THREE.Vector3(...a));
  // Each run: where across, from how high, how long, how wide; and its seed, and how strong
  const run: THREE.Vector4[] = [];
  const runOf: THREE.Vector2[] = [];
  const down = (x: number, top: number, len: number, w: number, seed: number, k = 1): void => {
    run.push(new THREE.Vector4(x, top, len, w));
    runOf.push(new THREE.Vector2(seed, k));
  };
  for (let i = 0; i < 6; i++)
    down(0.006 + 0.068 * roll(i + 2), 1.682 - 0.018 * roll(i + 3), 0.05 + 0.17 * roll(i + 5) * roll(i + 6) + 0.04 * roll(i + 7), 0.0025 + 0.005 * roll(i + 8), i, 0.8 + 0.2 * roll(i + 9));
  for (let i = 0; i < 2; i++) down(i ? 0.012 : -0.011, 1.586, 0.07 + 0.02 * i, 0.0075, i + 11);
  for (let i = 0; i < 4; i++) down(-0.022 + i * 0.014 + 0.006 * (roll(i + 31) - 0.5), 1.49, 0.06 + 0.04 * roll(i + 33), 0.004 + 0.003 * roll(i + 35), i + 20);
  for (let i = 0; i < 4; i++) down(-0.035 + i * 0.024 + 0.008 * (roll(i + 50) - 0.5), 1.24, 0.05 + 0.09 * roll(i + 52), 0.004 + 0.004 * roll(i + 54), i + 40);
  const dark: Record<string, number> = { HM_Suit: 1, HM_Tie: 0.6, HM_Lens: 0.5, HM_Hair: 0.35, HM_Brow: 0.3 };
  const reach = new Set(['HM_Skin', 'HM_Lip', 'HM_Teeth', 'HM_Brow', 'HM_Hair', 'HM_Lens', 'HM_Metal', 'HM_Shirt', 'HM_Tie', 'HM_Suit']);
  const made = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible || Array.isArray(mesh.material)) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    if (!reach.has(src.name)) return;
    let m = made.get(src);
    if (!m) {
      const c = src.clone();
      const onDark = dark[src.name] ?? 0;
      // (on the glasses: the spatter and a smear, not the runs: those went down the face behind them)
      const lens = src.name === 'HM_Lens' || src.name === 'HM_Metal' ? 1 : 0;
      if (src.name === 'HM_Lens') c.defines = { ...c.defines, SMASH_LENS: '' };
      c.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uOne: { value: 1 }, uRolls: { value: rolls }, uRough: { value: rough }, uRun: { value: run }, uRunOf: { value: runOf }, uLens: { value: lens }, uOnDark: { value: onDark } });
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vSmash;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSmash = position;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vSmash;\nuniform int uOne;\n' + NOISE.replace('i < 4;', 'i < 4 * uOne;') + BLOOD + SMASH)
          .replace('#include <color_fragment>', `#include <color_fragment>\n  vec3 sb = smashBlood(vSmash, uLens);\n  diffuseColor.rgb = smashColour(sb, diffuseColor.rgb, vSmash.xy, uOnDark);\n  float crack = 0.0;\n#ifdef SMASH_LENS\n${LENS_BROKEN}\n#endif`)
          .replace(
            '#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, mix(0.32, 0.16, sb.y), smoothstep(0.2, 0.7, sb.x) * (1.0 - 0.5 * smoothstep(0.35, 0.8, vnoise(vSmash.xy * 45.0 + 7.0))));\n  roughnessFactor = mix(roughnessFactor, 0.6, crack);'
          );
      };
      c.customProgramCacheKey = () => 'menu-smashed'; // (one for all of them, but for the glass)
      made.set(src, c);
      m = c;
    }
    mesh.material = m;
  });
}

/** The grade: the neon's colour kept, the shadows violet, a heavy vignette, film grain; up out of black as it opens. */
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uT: { value: 0 }, uFade: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uT, uFade;
    varying vec2 vUv;
    float rand(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      // A breath of fringing out at the edges
      float ca = dot(c, c) * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c * ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c * ca).b;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Drained of colour (the blood keeps a little), cold in the shadows
      float red = smoothstep(0.004, 0.05, col.r - max(col.g, col.b) * 1.2);
      col = mix(vec3(l), col, mix(0.85, 1.2, red));
      col *= mix(vec3(0.92, 0.82, 1.08), vec3(1.0, 0.97, 1.0), smoothstep(0.0, 0.6, l));
      // Crushed blacks
      col = max(col - 0.004, 0.0) * 1.03;
      // The vignette: heavy, the corners all but black
      float v = smoothstep(0.95, 0.2, length(c * vec2(1.2, 1.0)));
      col *= mix(0.12, 1.0, v);
      // Grain
      float g = rand(vUv * vec2(1931.0, 1213.0) + fract(uT * 7.13)) - 0.5;
      col += g * 0.035 * (0.35 + l);
      gl_FragColor = vec4(col * uFade, 1.0);
    }`
};

// ----------------------------------------------------------------- textures

/** The floor: dark concrete, stained, cracked, wet in pools (where it's see-through to the mirror, and glossy). */
function concreteTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = document.createElement('canvas');
  r.width = r.height = N;
  const rg = r.getContext('2d')!;
  // Base: mottled grey, more or less dark in patches
  const img = g.createImageData(N, N);
  const lat = (n: number, s: number): Float32Array => {
    const a = new Float32Array(n * n);
    for (let i = 0; i < a.length; i++) {
      const v = Math.sin((i + s * 977) * 12.9898) * 43758.5453;
      a[i] = v - Math.floor(v);
    }
    return a;
  };
  const oct = [8, 16, 32, 64, 128].map((n, i) => ({ n, l: lat(n, i + 3), w: 0.5 / Math.pow(1.8, i) }));
  const noise = (x: number, y: number): number => {
    let v = 0;
    for (const o of oct) {
      const fx = (x / N) * o.n;
      const fy = (y / N) * o.n;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const ux = fx - ix;
      const uy = fy - iy;
      const sx = ux * ux * (3 - 2 * ux);
      const sy = uy * uy * (3 - 2 * uy);
      const at = (i: number, j: number): number => o.l[((j + o.n) % o.n) * o.n + ((i + o.n) % o.n)];
      v += o.w * ((at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy);
    }
    return v;
  };
  const rimg = rg.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const n = noise(x, y);
      const k = (y * N + x) * 4;
      const grain = Math.random() * 14;
      const base = 62 + n * 70 + grain;
      img.data[k] = base * 0.96;
      img.data[k + 1] = base;
      img.data[k + 2] = base * 0.98;
      // Wet in the low patches: see-through to the mirror under it, and glossy
      const wet = Math.min(1, Math.max(0, (0.56 - noise(x * 0.7 + 311, y * 0.7 + 97)) * 4));
      img.data[k + 3] = 255 * (0.97 - wet * 0.72);
      const rough = 0.82 - wet * 0.7 - n * 0.1;
      rimg.data[k] = rimg.data[k + 1] = rimg.data[k + 2] = Math.max(0, Math.min(255, rough * 255));
      rimg.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  rg.putImageData(rimg, 0, 0);
  // Cracks: jagged, branching, darker, the wet in them
  const crack = (x: number, y: number, a: number, len: number, w: number, depth: number): void => {
    g.strokeStyle = `rgba(6,7,7,${0.55 + Math.random() * 0.35})`;
    g.lineWidth = w;
    rg.strokeStyle = 'rgba(40,40,40,0.9)';
    rg.lineWidth = w + 1;
    g.beginPath();
    rg.beginPath();
    g.moveTo(x, y);
    rg.moveTo(x, y);
    for (let i = 0; i < len; i++) {
      a += (Math.random() - 0.5) * 0.9;
      x += Math.cos(a) * 9;
      y += Math.sin(a) * 9;
      g.lineTo(x, y);
      rg.lineTo(x, y);
      if (depth < 2 && Math.random() < 0.06) crack(x, y, a + (Math.random() < 0.5 ? 1 : -1) * (0.6 + Math.random() * 0.7), len * 0.45, Math.max(1, w * 0.6), depth + 1);
    }
    g.stroke();
    rg.stroke();
  };
  for (let i = 0; i < 16; i++) crack(Math.random() * N, Math.random() * N, Math.random() * Math.PI * 2, 30 + Math.random() * 50, 1.5 + Math.random() * 2, 0);
  // Smears and drag marks of old blood, dark
  for (let i = 0; i < 10; i++) {
    const x = Math.random() * N;
    const y = Math.random() * N;
    const gr = g.createRadialGradient(x, y, 0, x, y, 30 + Math.random() * 70);
    gr.addColorStop(0, 'rgba(40,6,6,0.55)');
    gr.addColorStop(1, 'rgba(40,6,6,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, N, N);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const rough = new THREE.CanvasTexture(r);
  for (const t of [map, rough]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(2.4, 2.4);
    t.anisotropy = 8;
  }
  return { map, rough };
}

/** A pool of blood: a lobed, ragged blot (white where it is, for an alpha map). */
function bloodTexture(): THREE.Texture {
  const N = 256;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, N, N);
  g.fillStyle = '#fff';
  g.filter = 'blur(2px)';
  for (let i = 0; i < 16; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 55;
    g.beginPath();
    g.ellipse(N / 2 + Math.cos(a) * r, N / 2 + Math.sin(a) * r * 0.8, 22 + Math.random() * 38, 16 + Math.random() * 30, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // A few spots flung off it
  for (let i = 0; i < 22; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 85 + Math.random() * 35;
    g.beginPath();
    g.arc(N / 2 + Math.cos(a) * r, N / 2 + Math.sin(a) * r, 1.5 + Math.random() * 4, 0, Math.PI * 2);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

/**
 * The big puddle: a deep pool, darkest where it's thickest, and running out
 * of one side of it the streaks where something heavy was dragged through
 * it — broad smears with the thin parallel lines of fingers or cloth in
 * them, thinning and breaking up as they go. Colour and alpha both.
 */
function puddleTexture(): THREE.Texture {
  const W = 1024;
  const H = 768;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const red = (a: number): string => `rgba(92,6,10,${a})`;
  // The pool: lobes heaped round a centre left of middle
  g.filter = 'blur(3px)';
  g.fillStyle = red(1);
  const cx = W * 0.34;
  const cy = H * 0.52;
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 120;
    g.beginPath();
    g.ellipse(cx + Math.cos(a) * r * 1.3, cy + Math.sin(a) * r, 40 + Math.random() * 80, 30 + Math.random() * 60, Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // The streaks: out of the pool to the right, a little fanned, each a smear and the lines in it
  for (let k = 0; k < 4; k++) {
    const y0 = cy + (k - 1.5) * 46 + (Math.random() - 0.5) * 20;
    const ang = (k - 1.5) * 0.09 + (Math.random() - 0.5) * 0.06;
    const len = 330 + Math.random() * 260;
    const wide = 34 + Math.random() * 30;
    const curve = (Math.random() - 0.5) * 60;
    const at = (u: number): [number, number] => [cx + 90 + Math.cos(ang) * len * u, y0 + Math.sin(ang) * len * u + Math.sin(u * Math.PI) * curve];
    g.filter = 'blur(2px)';
    // the smear: in short pieces, thinning and fading as it goes, with gaps near the end
    for (let i = 0; i < 60; i++) {
      const u0 = i / 60;
      const u1 = (i + 1) / 60;
      if (u0 > 0.6 && Math.random() < 0.25) continue;
      const [x0, yA] = at(u0);
      const [x1, yB] = at(u1);
      g.strokeStyle = red(0.75 * (1 - u0 * 0.75));
      g.lineWidth = wide * (1 - u0 * 0.6);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(x0, yA);
      g.lineTo(x1, yB);
      g.stroke();
    }
    // the lines dragged through it: darker, thin, side by side
    g.filter = 'none';
    const lines = 3 + Math.floor(Math.random() * 3);
    for (let l = 0; l < lines; l++) {
      const off = (l / (lines - 1) - 0.5) * wide * 0.8;
      const reach = 0.55 + Math.random() * 0.45;
      g.strokeStyle = 'rgba(40,0,3,0.7)';
      g.lineWidth = 2 + Math.random() * 3;
      g.beginPath();
      for (let i = 0; i <= 40; i++) {
        const u = (i / 40) * reach;
        const [x, y] = at(u);
        const yy = y + off * (1 - u * 0.5);
        if (i === 0) g.moveTo(x, yy);
        else g.lineTo(x, yy);
      }
      g.stroke();
    }
  }
  // Thickest in the middle: darker there
  g.globalCompositeOperation = 'source-atop';
  const gr = g.createRadialGradient(cx, cy, 10, cx, cy, 190);
  gr.addColorStop(0, 'rgba(28,0,2,0.75)');
  gr.addColorStop(1, 'rgba(28,0,2,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  // Drops flung round it
  g.fillStyle = red(0.9);
  for (let i = 0; i < 40; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 180 + Math.random() * 160;
    g.beginPath();
    g.arc(cx + Math.cos(a) * r * 1.2, cy + Math.sin(a) * r * 0.8, 1.5 + Math.random() * 5, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A soft round puff, a few lumps in it, for smoke. */
function puffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 10; i++) {
    const x = 64 + (Math.random() - 0.5) * 44;
    const y = 64 + (Math.random() - 0.5) * 34;
    const r = 24 + Math.random() * 30;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.45)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.15)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// --------------------------------------------------------------- geometry
