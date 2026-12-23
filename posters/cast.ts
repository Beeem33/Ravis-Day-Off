import * as THREE from 'three';
import { V, shoot, Ravi, Boss, man, settle, reception, stillRavi, stillMan, stillHer, kit, type Rig, type Shot } from './studio';
import * as paint from './paint';
import type { InkOpts } from './ink';
import { rifle } from './props';

/** Everybody on the posters, posed once and kept as stills. `f` is which way they face down z. */
export interface Still { g: THREE.Group; head: THREE.Vector3; f: 1 | -1; tip?: THREE.Vector3 }
const { HAND } = kit;

const raviBlood = (g: paint.G): void => {
  paint.soak(g, -0.125, 1.185, 0.058, 0.066, 5);
  ([[-0.15, 0.13, 0.007], [-0.115, 0.2, 0.009], [-0.09, 0.09, 0.006]] as const).forEach(([x, l, w], i) => paint.run(g, x, 1.14, l, w, i + 15));
  paint.spatter(g, -0.1, 1.2, 1.0, 0.4, 0.9, 420, 0.0075, 3);
  paint.spatter(g, 0.05, 1.35, 2.6, 0.25, 1.4, 120, 0.004, 17);
  paint.spatter(g, -0.1, 1.15, -1.4, 0.25, 0.9, 90, 0.005, 23);
};
/** Thrown across him rather than soaked through: for when his side's in plain view. */
const spray = (g: paint.G): void => {
  ([[-0.135, 1.2, 0.1, 0.005], [-0.112, 1.23, 0.2, 0.0075], [-0.094, 1.19, 0.13, 0.0055], [-0.06, 1.25, 0.09, 0.0045], [0.03, 1.3, 0.12, 0.005]] as const).forEach(([x, y, l, w], i) => paint.run(g, x, y, l, w, i + 15));
  paint.spatter(g, -0.12, 1.2, 0.9, 1.4, 0.25, 260, 0.013, 31);
  paint.spatter(g, -0.1, 1.2, 1.0, 0.6, 0.9, 520, 0.008, 3);
  paint.spatter(g, 0.05, 1.35, 2.6, 0.25, 1.4, 120, 0.004, 17);
  paint.spatter(g, -0.1, 1.15, -1.4, 0.25, 0.9, 90, 0.005, 23);
};
const bossBlood = (g: paint.G): void => {
  paint.soak(g, 0.0, 1.36, 0.05, 0.06, 3);
  ([[-0.02, 0.13, 0.008], [0.012, 0.2, 0.01], [0.035, 0.1, 0.007], [-0.045, 0.08, 0.006]] as const).forEach(([x, l, w], i) => paint.run(g, x, 1.33, l, w, i + 5));
  paint.spatter(g, 0, 1.35, -1.57, 0.34, 1.5, 420, 0.008, 9);
};

const ravi = (dress: 'menu' | 'work', p: Parameters<Ravi['pose']>[0]): Still => {
  const r = new Ravi(dress);
  r.pose(p);
  return { g: stillRavi(r, dress === 'menu' ? raviBlood : null), head: r.head().add(V(0, 0.07, 0)), f: 1 };
};
/** An agent doing something with his AK in one hand: `pose` as the rest, `loud` his mouth. */
const gunman = (seed: number, armour: boolean, pose: NonNullable<Parameters<typeof settle>[1]>, loud: number, both = false): Still => {
  const e = man({ kind: 'agent', seed, armour });
  e.freeHands = true;
  e.hideWeapon();
  const h = new THREE.Group();
  const r = rifle();
  // Fist frame: +X out past the thumb, +Y out of the back of the hand, so down the barrel is +Z
  r.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 1, 0), V(1, 0, 0), V(0, 0, -1)));
  r.position.set(0.075, 0, 0.0);
  h.add(r);
  e.visual!.holdInHand('R', h, 0);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.041, -0.606);
  r.add(muzzle);
  settle(e, pose);
  // His other hand under the guard, wherever that's come to
  if (both) for (let i = 0; i < 3; i++) {
    e.root.updateMatrixWorld(true);
    const at = r.localToWorld(V(0, -0.005, -0.3));
    const q = r.getWorldQuaternion(new THREE.Quaternion());
    settle(e, { ...pose, handL: at, palmL: V(0, 1, 0).applyQuaternion(q), thumbL: V(0, 0, -1).applyQuaternion(q), elbowL: V(0.8, -1, 0.1) });
  }
  e.visual!.setScream(loud);
  e.root.updateMatrixWorld(true);
  return { g: stillMan(e, { seed }), head: e.headWorld(), f: -1, tip: muzzle.getWorldPosition(V(0, 0, 0)) };
};
const boss = (p: Parameters<Boss['pose']>[0], open: number, cap = true): Still => {
  const b = new Boss(cap);
  b.pose(p, 0, 0, open);
  return { g: stillMan(b.e, { boss: true, age: 1, stubble: 0, blood: bossBlood }), head: b.headFrame().c, f: -1 };
};
let LUCK = 5;
export const luck = (n: number): void => { LUCK = n; had.clear(); };
const her = (which: 0 | 1, act: Parameters<typeof reception>[1], eye: THREE.Vector3, secs = 3.2): Still => {
  // (the same roll of the dice every time, or now and then she's caught mid-blink)
  const dice = Math.random;
  Math.random = paint.rng(LUCK);
  const r = reception(which, act, eye, false, secs);
  Math.random = dice;
  return { g: stillHer(r, which), head: r.e.headWorld(), f: -1 };
};
const agent = (seed: number, armour = false): Still => {
  const e = settle(man({ kind: 'agent', seed, ak: true, armour }), null, (q) => q.setAiming(true));
  return { g: stillMan(e, { seed }), head: e.headWorld(), f: -1 };
};
const staff = (o: Parameters<typeof man>[0], pose: Parameters<typeof settle>[1], rage: [number, number, number], bat = false): Still => {
  const e = man(o);
  if (bat) {
    const b = kit.lucilleBat();
    const h = new THREE.Group();
    // The bat's own up is its barrel; the fist wants +X running along the knuckles to the thumb
    b.rotation.z = -Math.PI / 2;
    b.position.x = -0.12;
    h.add(b);
    e.visual!.holdInHand('R', h, 0);
  }
  settle(e, pose, (q) => q.setRage(...rage));
  return { g: stillMan(e, { staff: true, seed: o.seed, age: 0.35, stubble: 0.5 }), head: e.headWorld(), f: -1 };
};

const ROLES: Record<string, () => Still> = {
  // White suit, Glock up by his shoulder
  gun: () => ravi('menu', {
    lean: [0, 2, 3, 1, 0, -3], twist: [0, 3, 4, 4, 2, 2],
    r: { kind: 'glock', at: V(-0.16, 1.42, 0.3), aim: V(0.05, 1, 0.12), up: V(0.1, 0.1, -1), elbow: V(-0.5, -1, 0) },
    l: { wrist: V(0.27, 0.9, 0.05), along: V(0.02, -1, 0.15), palm: V(-1, 0, 0.1), elbow: V(0.4, 0, -1) }
  }),
  // ...and levelled, down past the camera, the other hand low
  aim: () => ravi('menu', {
    lean: [0, 3, 4, 2, 0, -3], twist: [0, 6, 8, 8, -6, -10],
    r: { kind: 'glock', at: V(-0.1, 1.42, 0.62), aim: V(0.12, -0.02, 1), up: V(0.18, 1, 0), elbow: V(-1, -0.7, 0) },
    l: { wrist: V(0.3, 0.92, 0.02), along: V(0.05, -1, 0.2), palm: V(-1, 0, 0.1), elbow: V(0.5, 0, -1), shape: HAND.fist }
  }),
  // AR up in his right hand, Uzi out in his left, a cigar on the go
  both: () => {
    const r = new Ravi('menu');
    r.pose({
      lean: [0, 1, 2, 0, -1, -4], twist: [0, 2, 3, 3, -3, -4], roll: [0, 0, 1, 1, 0, 0],
      r: { kind: 'ar', at: V(-0.3, 1.36, 0.26), aim: V(-0.13, 1, 0.2), up: V(-0.1, 0.2, -1), elbow: V(-0.8, -1, -0.1) },
      l: { kind: 'uzi', dark: true, at: V(0.3, 1.3, 0.5), aim: V(0.24, 0.02, 1), up: V(0.16, 1, 0), elbow: V(1, -0.8, 0) }
    });
    const tip = r.smoke(V(0.014, 1.5465, 0.098), V(0.42, -0.1, 1));
    r.root.updateMatrixWorld(true);
    return { g: stillRavi(r, spray), head: r.head().add(V(0, 0.07, 0)), f: 1, tip: tip.getWorldPosition(V(0, 0, 0)) };
  },
  // Both Uzis
  uzis: () => ravi('menu', {
    lean: [0, 3, 4, 2, 0, -3],
    r: { kind: 'uzi', at: V(-0.3, 1.32, 0.5), aim: V(-0.25, 0.05, 1), up: V(-0.1, 1, 0), elbow: V(-1, -0.7, 0) },
    l: { kind: 'uzi', at: V(0.26, 1.46, 0.28), aim: V(0.3, 1, 0.25), up: V(0.1, 0.2, -1), elbow: V(0.6, -1, 0) }
  }),
  // His own shirt, LUCILLE over his shoulder
  bat: () => ravi('work', {
    lean: [0, 2, 2, 1, 0, -3], twist: [0, -3, -4, -4, 2, 6],
    r: { kind: 'bat', at: V(-0.27, 1.22, 0.24), aim: V(0.12, 0.72, -0.62), up: V(0, 0.6, 0.8), elbow: V(-0.6, -1, -0.1) },
    l: { wrist: V(0.27, 0.9, 0.05), along: V(0.02, -1, 0.15), palm: V(-1, 0, 0.1), elbow: V(0.4, 0, -1), shape: HAND.fist }
  }),
  // ...or hanging down by his side
  low: () => ravi('work', {
    lean: [0, 1, 2, 1, 1, 0],
    legs: { l: { ankle: V(0.2, 0.078, 0.06), knee: V(0.25, 0, 1), turn: 18 }, r: { ankle: V(-0.2, 0.078, -0.06), knee: V(-0.25, 0, 1), turn: -18 } },
    r: { kind: 'bat', at: V(-0.36, 0.84, 0.1), aim: V(-0.28, -1, 0.2), up: V(0, 0.2, 1), elbow: V(-0.5, 0, -1) },
    l: { wrist: V(0.29, 0.88, 0.05), along: V(0.05, -1, 0.15), palm: V(-1, 0, 0.1), elbow: V(0.5, 0, -1), shape: HAND.fist }
  }),
  // The white suit, and LUCILLE
  walk: () => ravi('menu', {
    lean: [0, 2, 3, 2, 2, -2], twist: [0, 2, 3, 3, -4, -6],
    legs: { l: { ankle: V(0.2, 0.078, 0.1), knee: V(0.25, 0, 1), turn: 16 }, r: { ankle: V(-0.2, 0.078, -0.1), knee: V(-0.25, 0, 1), turn: -20 } },
    r: { kind: 'bat', at: V(-0.37, 0.86, 0.12), aim: V(-0.3, -1, 0.22), up: V(0, 0.2, 1), elbow: V(-0.5, 0, -1) },
    l: { wrist: V(0.3, 0.88, 0.05), along: V(0.05, -1, 0.15), palm: V(-1, 0, 0.1), elbow: V(0.5, 0, -1), shape: HAND.fist }
  }),
  square: () => boss({ handL: V(-0.24, 1.12, -0.4), handR: V(0.22, 1.2, -0.4), palmL: V(1, 0, 0), thumbL: V(0, 1, 0), palmR: V(-1, 0, 0), thumbR: V(0, 1, 0), curl: 1, stance: 0.75, lean: -0.08 }, 0.4),
  // Fist cocked back by his ear, the other hand out to grab
  charge: () => boss({ handL: V(-0.25, 1.72, -0.26), handR: V(0.3, 1.25, -0.62), palmL: V(1, 0, -0.4), thumbL: V(0, 0, 1), palmR: V(-0.2, -0.3, -1), thumbR: V(-1, 0.4, 0), curl: 1, elbowL: V(1, -0.3, 0.3), stance: 1, crouch: 0.2, lean: -0.24, twist: -0.2 }, 1),
  // Firing from the hip: one to our left, one to our right
  hip: () => gunman(5, true, { handR: V(0.12, 1.15, -0.36), palmR: V(-0.84, 0, 0.54), thumbR: V(0, 1, 0), curl: 1, elbowR: V(1, -0.4, 0.8), stance: 1, crouch: 0.3, lean: -0.25, twist: -0.15 }, 1, true),
  spray: () => gunman(2, false, { handR: V(0.14, 1.15, -0.34), palmR: V(-0.99, 0, 0.14), thumbR: V(0, 1, 0), curl: 1, elbowR: V(1, -0.4, 0.8), stance: 1, crouch: 0.25, lean: -0.22, twist: 0.2 }, 1, true),
  fists: () => boss({ handL: V(-0.2, 1.15, -0.42), handR: V(0.2, 1.2, -0.4), palmL: V(1, 0, 0), thumbL: V(0, 1, 0), palmR: V(-1, 0, 0), thumbR: V(0, 1, 0), curl: 1, stance: 0.8, crouch: 0.1, lean: -0.12 }, 0.35),
  roar: () => boss({ handL: V(-0.62, 1.5, -0.3), handR: V(0.62, 1.42, -0.32), palmL: V(0.5, 0.1, -1), thumbL: V(0.3, 1, 0), palmR: V(-0.5, 0.1, -1), thumbR: V(-0.3, 1, 0), curl: 0.45, stance: 1, crouch: 0.12, lean: -0.16 }, 1),
  stand: () => boss({ handL: V(-0.4, 0.86, -0.12), handR: V(0.4, 0.86, -0.12), palmL: V(1, 0, 0), thumbL: V(0, 0.2, -1), palmR: V(-1, 0, 0), thumbR: V(0, 0.2, -1), curl: 1, stance: 1, lean: -0.1 }, 0.4),
  blonde: () => her(0, 'hip', V(0.2, 1.55, -2)),
  blondeLaugh: () => her(0, 'laugh', V(-0.4, 1.55, -2)),
  dark: () => her(1, 'hair', V(-0.2, 1.55, -2)),
  darkWave: () => her(1, 'wave', V(0.2, 1.55, -2)),
  ag1: () => agent(2),
  ag2: () => agent(5, true),
  ag3: () => agent(8),
  sanjay: () => staff({ kind: 'staff', seed: 6, shirt: 0x6b2f3a, headset: true }, { handR: V(0.34, 1.62, -0.2), palmR: V(-0.6, 0, -1), thumbR: V(0, 1, 0), handL: V(-0.25, 1.2, -0.4), curl: 1 }, [0.9, 1, 0.8], true),
  dev: () => staff({ kind: 'staff', seed: 4, shirt: 0x41618a, glasses: true, headset: true }, { handR: V(0.26, 1.95, -0.1), handL: V(-0.3, 1.25, -0.35), curl: 1 }, [1, 0.6, 1]),
  dev2: () => staff({ kind: 'staff', seed: 4, shirt: 0x41618a, glasses: true, headset: true }, { handR: V(0.17, 1.93, -0.16), handL: V(-0.3, 1.25, -0.35), curl: 1 }, [1, 0.6, 1]),
  marcus: () => staff({ kind: 'staff', seed: 9, shirt: 0xc9b27a }, { handL: V(-0.26, 1.95, -0.1), handR: V(0.26, 1.98, -0.1), curl: 1 }, [0.9, 0.8, 1]),
  owen: () => staff({ kind: 'staff', seed: 7, shirt: 0x3d6b4a, headset: true }, { handL: V(-0.28, 1.9, -0.15), handR: V(0.3, 1.2, -0.35), curl: 1 }, [0.8, 1, 0.9])
};
const had = new Map<string, Still>();
export function still(n: string): Still {
  let s = had.get(n);
  if (!s) had.set(n, (s = ROLES[n]()));
  return s;
}

export interface Frame {
  w: number;
  h: number;
  /** Round to his left as we look (degrees), how far above eye level we are, how far off. */
  yaw?: number;
  pitch?: number;
  dist?: number;
  /** Metres top to bottom of the frame where he stands; where his head is in it (fraction from the middle, x right y up). */
  span: number;
  x?: number;
  y?: number;
  roll?: number;
  rig?: Rig;
  ink?: InkOpts;
  with?: THREE.Object3D[];
}
/** The shot `port` takes. */
export function shotOf(n: string | Still, f: Frame): [Still, Shot] {
  const s = typeof n === 'string' ? still(n) : n;
  const d = f.dist ?? 2.4;
  const a = THREE.MathUtils.degToRad(f.yaw ?? 0) + (s.f < 0 ? Math.PI : 0);
  const p = THREE.MathUtils.degToRad(f.pitch ?? 0);
  const at = s.head.clone().add(V(Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)).multiplyScalar(d));
  const fov = THREE.MathUtils.radToDeg(2 * Math.atan(f.span / 2 / d));
  return [s, {
    w: f.w, h: f.h, at, to: s.head, fov, roll: f.roll, rig: f.rig, ink: f.ink, focus: s.head.clone().add(V(0, -0.35, 0)), reach: 1.35,
    shift: [-(f.x ?? 0), f.y ?? 0]
  }];
}
/** Photograph one of them. */
export function port(n: string | Still, f: Frame): HTMLCanvasElement {
  const [s, shot] = shotOf(n, f);
  return shoot([s.g, ...(f.with ?? [])], shot);
}
Object.assign((window as unknown as { P: object }).P, { still, port, shotOf, luck, gunman, boss });
